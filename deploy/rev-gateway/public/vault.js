(() => {
  const $ = (id) => document.getElementById(id);
  const sessionKey = "rb_secret";
  let session = null;
  let selectedWorkspace = null;
  let selectedVault = null;
  let workspacePaths = [];

  const error = (message) => { $("vault-error").textContent = message || ""; };
  const status = (message) => { $("vault-status").textContent = message || ""; };

  const api = async (path, options = {}) => {
    const res = await fetch(path, { cache: "no-store", ...options });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  };

  const secretOf = () => sessionStorage.getItem(sessionKey);

  const showKey = () => {
    const secret = secretOf();
    if (!secret) {
      $("key-address").textContent = "No key loaded.";
      return null;
    }
    try {
      const publicKey = RBWallet.publicKeyOf(secret);
      const address = RBWallet.revAddressOfPublicKey(publicKey);
      $("key-address").textContent = address;
      if (session?.address && session.address !== address) {
        error("This key does not match the signed-in REV address.");
        return null;
      }
      return { secret, publicKey, address };
    } catch (err) {
      $("key-address").textContent = `Invalid key: ${err.message}`;
      return null;
    }
  };

  const renderWorkspace = (files) => {
    const list = $("workspace-files");
    workspacePaths = files.map((file) => file.path);
    list.textContent = "";
    if (!files.length) {
      const li = document.createElement("li");
      li.textContent = "No workspace files yet. Save a design in the studio first.";
      list.append(li);
      return;
    }
    for (const file of files) {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = file.path;
      button.addEventListener("click", () => {
        selectedWorkspace = file.path;
        for (const row of list.querySelectorAll("li")) row.classList.remove("selected");
        li.classList.add("selected");
      });
      const meta = document.createElement("small");
      meta.textContent = `${file.size} B`;
      li.append(button, meta);
      list.append(li);
    }
  };

  const renderVault = (data) => {
    $("vault-registry").textContent = data.registry
      ? `registry ${data.registry} · nonce ${data.nonce}`
      : "";
    $("vault-network").textContent = `${data.network} · ${data.files.length} file(s)`;
    const list = $("vault-files");
    list.textContent = "";
    if (!data.files.length) {
      const li = document.createElement("li");
      li.textContent = "The signed registry slot is empty.";
      list.append(li);
      return;
    }
    for (const file of data.files) {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = file.path;
      button.addEventListener("click", () => {
        selectedVault = file.path;
        for (const row of list.querySelectorAll("li")) row.classList.remove("selected");
        li.classList.add("selected");
      });
      const meta = document.createElement("small");
      meta.textContent = file.bytes ? `${file.bytes} B` : "";
      li.append(button, meta);
      list.append(li);
    }
  };

  const refresh = async () => {
    error("");
    try {
      const [files, vault] = await Promise.all([
        api("/api/files"),
        api("/api/vault"),
      ]);
      renderWorkspace(files.files || []);
      renderVault(vault);
    } catch (err) {
      error(err.message);
    }
  };

  $("use-key").addEventListener("click", () => {
    error("");
    const value = $("secret").value.trim().replace(/^0x/, "");
    if (!/^[0-9a-fA-F]{64}$/.test(value)) {
      error("The key must be 64 hex characters.");
      return;
    }
    try {
      RBWallet.publicKeyOf(value);
    } catch (err) {
      error(`Invalid key: ${err.message}`);
      return;
    }
    sessionStorage.setItem(sessionKey, value.toLowerCase());
    $("secret").value = "";
    showKey();
  });

  $("refresh").addEventListener("click", refresh);

  const savePaths = async (paths, button, label) => {
    error("");
    status("");
    const loaded = showKey();
    if (!loaded) return error("Unlock the vault with the signing key first.");
    if (!paths.length) return error("Select a workspace file first.");
    button.disabled = true;
    button.textContent = "Preparing…";
    try {
      const prepared = await api("/api/vault/prepare", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(paths.length === 1 ? { path: paths[0] } : { paths }),
      });
      button.textContent = "Sign in your browser…";
      const signed = RBWallet.signDeployData(prepared.deployData, loaded.secret);
      button.textContent = "Submitting to rholo…";
      const result = await api("/api/vault/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          token: prepared.token,
          deployer: signed.deployer,
          signature: signed.signature,
        }),
      });
      const block = result.block?.blockNumber;
      const saved = result.paths || paths;
      const pending = result.verified === false ? " On-chain confirmation is still pending." : "";
      status(`Saved ${saved.length === 1 ? saved[0] : `${saved.length} files`} at nonce ${result.nonce}${block ? ` in block ${block}` : ""}.${pending}`);
      await refresh();
    } catch (err) {
      error(err.message);
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  };

  $("save-file").addEventListener("click", () => {
    if (!selectedWorkspace) return error("Select a workspace file first.");
    return savePaths([selectedWorkspace], $("save-file"), "Save selected to rholo");
  });

  $("save-all").addEventListener("click", () => {
    if (!workspacePaths.length) return error("There are no workspace files to save.");
    return savePaths(workspacePaths, $("save-all"), "Save all workspace files");
  });

  $("load-file").addEventListener("click", async () => {
    error("");
    status("");
    if (!selectedVault) return error("Select an on-chain file first.");
    const button = $("load-file");
    button.disabled = true;
    button.textContent = "Loading…";
    try {
      const result = await api("/api/vault/restore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path: selectedVault }),
      });
      status(`Restored ${result.path} into the studio workspace.`);
      await refresh();
    } catch (err) {
      error(err.message);
    } finally {
      button.disabled = false;
      button.textContent = "Load selected into workspace";
    }
  });

  api("/api/session")
    .then((value) => {
      session = value;
      if (!value.signedIn) {
        window.location.href = "/";
        return;
      }
      $("vault-address").textContent = `${value.address} · ${value.network}`;
      const stored = secretOf();
      if (stored) $("secret").value = stored;
      showKey();
      return refresh();
    })
    .catch((err) => error(err.message));
})();
