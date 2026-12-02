(() => {
  const $ = (id) => document.getElementById(id);
  const sessionKey = "rb_secret";
  let config = null;
  let current = null;

  const setError = (message) => {
    $("login-error").textContent = message || "";
  };

  const setKeyState = () => {
    const secret = sessionStorage.getItem(sessionKey);
    if (!secret) {
      $("key-address").textContent = "No key loaded.";
      $("session-key-state").textContent = "No key in this tab; paste it below to sign a rholo save.";
      return null;
    }
    try {
      const publicKey = RBWallet.publicKeyOf(secret);
      const address = RBWallet.revAddressOfPublicKey(publicKey);
      $("key-address").textContent = `REV ${address}`;
      $("session-key-state").textContent = `Key loaded in this tab: ${address}`;
      return { secret, publicKey, address };
    } catch (error) {
      sessionStorage.removeItem(sessionKey);
      $("key-address").textContent = `Invalid key: ${error.message}`;
      return null;
    }
  };

  const showSession = (session) => {
    if (!session?.signedIn) {
      $("session-card").hidden = true;
      return;
    }
    current = session;
    $("session-card").hidden = false;
    $("session-network").textContent = session.network;
    $("session-address").textContent = session.address;
    $("open-studio").href = session.tenantUrl;
    $("open-studio").hidden = !session.tenantUrl;
    setKeyState();
  };

  const loadSession = async () => {
    const res = await fetch("/api/session", { cache: "no-store" });
    const data = await res.json();
    showSession(data);
    return data;
  };

  const loadConfig = async () => {
    config = await fetch("/api/config", { cache: "no-store" }).then((r) => r.json());
    const select = $("network");
    select.textContent = "";
    for (const network of config.networks) {
      const option = document.createElement("option");
      option.value = network.id;
      option.textContent = `${network.label}${network.writable ? "" : " (read-only)"}`;
      select.append(option);
    }
    if (!select.value && config.networks[0]) select.value = config.networks[0].id;
  };

  $("generate").addEventListener("click", () => {
    setError("");
    const secret = RBWallet.generateKey();
    sessionStorage.setItem(sessionKey, secret);
    $("secret").value = secret;
    setKeyState();
  });

  $("load-key").addEventListener("click", () => {
    setError("");
    const secret = $("secret").value.trim().replace(/^0x/, "");
    if (!/^[0-9a-fA-F]{64}$/.test(secret)) {
      setError("The key must be 64 hex characters.");
      return;
    }
    try {
      RBWallet.publicKeyOf(secret);
    } catch (error) {
      setError(`Invalid key: ${error.message}`);
      return;
    }
    sessionStorage.setItem(sessionKey, secret.toLowerCase());
    setKeyState();
  });

  $("clear-key").addEventListener("click", () => {
    sessionStorage.removeItem(sessionKey);
    $("secret").value = "";
    setError("");
    setKeyState();
  });

  $("sign-in").addEventListener("click", async () => {
    setError("");
    const loaded = setKeyState();
    if (!loaded) {
      setError("Generate or paste a secp256k1 key first.");
      return;
    }
    const network = $("network").value;
    const button = $("sign-in");
    button.disabled = true;
    button.textContent = "Waiting for the node…";
    try {
      const challenge = await fetch("/api/challenge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ network }),
      }).then(async (r) => ({ ok: r.ok, data: await r.json() }));
      if (!challenge.ok) throw new Error(challenge.data.error || "could not get a challenge");
      const signature = RBWallet.signChallenge(loaded.secret, challenge.data.challenge);
      const login = await fetch("/api/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: challenge.data.id,
          network,
          publicKey: loaded.publicKey,
          signature,
        }),
      }).then(async (r) => ({ ok: r.ok, data: await r.json() }));
      if (!login.ok) {
        const hint = login.data.balance != null ? ` (balance ${login.data.balance} drops)` : "";
        throw new Error((login.data.error || "sign-in refused") + hint);
      }
      $("balance-note").textContent = `${login.data.balance} drops on ${login.data.network}`;
      $("balance-note").className = "tag";
      await loadSession();
    } catch (error) {
      setError(error.message);
    } finally {
      button.disabled = false;
      button.textContent = "Sign the challenge";
    }
  });

  $("sign-out").addEventListener("click", async () => {
    await fetch("/api/logout", { method: "POST" }).catch(() => {});
    sessionStorage.removeItem(sessionKey);
    $("secret").value = "";
    current = null;
    $("session-card").hidden = true;
    $("balance-note").textContent = "No key loaded";
    $("balance-note").className = "tag warn";
    setKeyState();
  });

  Promise.all([loadConfig(), loadSession()])
    .then(() => {
      const secret = sessionStorage.getItem(sessionKey);
      if (secret) $("secret").value = secret;
      setKeyState();
    })
    .catch((error) => setError(error.message));
})();
