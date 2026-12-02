(() => {
  const $ = (id) => document.getElementById(id);
  const sessionKey = "rb_secret";
  let config = null;
  let current = null;
  let walletReadyFor = null;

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

  const uploadWallet = async () => {
    if (!current?.tenantUrl) throw new Error("sign in before preparing the studio wallet");
    const secret = sessionStorage.getItem(sessionKey);
    if (!secret) throw new Error("the sign-in key is no longer in this tab");
    const password = $("wallet-password").value;
    if (password.length < 8) throw new Error("use at least 8 characters for the studio wallet password");
    const keystore = JSON.parse(await RBWallet.encryptKeystore(secret, password));
    const response = await fetch("/api/wallet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: current.address, keystore }),
    }).then(async (r) => ({ ok: r.ok, data: await r.json() }));
    if (!response.ok) throw new Error(response.data.error || "wallet handoff failed");
    walletReadyFor = current.address;
    $("wallet-password").value = "";
    $("session-key-state").textContent =
      `Wallet encrypted for tenant ${current.address}. Open the studio and enter the password once.`;
  };

  const networkById = (id) => config?.networks?.find((network) => network.id === id) || null;

  const updateFaucet = () => {
    const network = networkById($("network").value);
    const available = Boolean(network?.writable && network?.faucet);
    $("faucet").hidden = !available;
    $("faucet-note").hidden = !available;
    $("faucet-note").textContent = available
      ? `The ${network.label} faucet can send test REV to the loaded key.`
      : "";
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
    updateFaucet();
  };

  const validateStart = () => {
    setError("");
    const loaded = setKeyState();
    if (!loaded) {
      setError("Generate or paste a secp256k1 key first.");
      return null;
    }
    if ($("wallet-password").value.length < 8) {
      setError("Use at least 8 characters for the studio wallet password.");
      return null;
    }
    return loaded;
  };

  const signIn = async () => {
    setError("");
    const loaded = validateStart();
    if (!loaded) return false;
    const network = $("network").value;
    const button = $("sign-in");
    const faucetButton = $("faucet");
    button.disabled = true;
    faucetButton.disabled = true;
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
      const source = login.data.balanceSource === "faucet" ? " (faucet; finality pending)" : "";
      $("balance-note").textContent = `${login.data.balance} drops on ${login.data.network}${source}`;
      $("balance-note").className = "tag";
      await loadSession();
      await uploadWallet();
      return true;
    } catch (error) {
      setError(error.message);
      return false;
    } finally {
      button.disabled = false;
      faucetButton.disabled = false;
      button.textContent = "Sign the challenge";
    }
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

  $("network").addEventListener("change", updateFaucet);

  $("faucet").addEventListener("click", async () => {
    setError("");
    const loaded = validateStart();
    if (!loaded) return;
    const network = $("network").value;
    const selected = networkById(network);
    if (!selected?.writable || !selected?.faucet) {
      setError(`${selected?.label || network} has no faucet configured.`);
      return;
    }
    const button = $("faucet");
    button.disabled = true;
    button.textContent = "Requesting test REV…";
    try {
      const response = await fetch("/api/faucet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ network, address: loaded.address }),
      }).then(async (r) => ({ ok: r.ok, data: await r.json() }));
      if (!response.ok) throw new Error(response.data.error || "faucet refused");
      const amount = Number(response.data.amount || 0).toLocaleString();
      $("balance-note").textContent = `Faucet sent ${amount} drops; signing in…`;
      $("balance-note").className = "tag";
      await signIn();
    } catch (error) {
      setError(error.message);
    } finally {
      button.disabled = false;
      button.textContent = "Get test REV";
    }
  });

  $("sign-in").addEventListener("click", signIn);

  $("wallet-password").addEventListener("input", () => {
    walletReadyFor = null;
  });

  $("open-studio").addEventListener("click", async (event) => {
    if (walletReadyFor === current?.address) return;
    event.preventDefault();
    setError("");
    const popup = window.open("about:blank", "_blank");
    try {
      await uploadWallet();
      if (popup) popup.location = current.tenantUrl;
      else setError("Allow the studio tab, then open the studio again.");
    } catch (error) {
      if (popup) popup.close();
      setError(error.message);
    }
  });

  $("sign-out").addEventListener("click", async () => {
    await fetch("/api/logout", { method: "POST" }).catch(() => {});
    sessionStorage.removeItem(sessionKey);
    $("secret").value = "";
    $("wallet-password").value = "";
    walletReadyFor = null;
    current = null;
    $("session-card").hidden = true;
    $("balance-note").textContent = "No key loaded";
    $("balance-note").className = "tag warn";
    setKeyState();
  });

  Promise.all([loadConfig(), loadSession()])
    .then(() => {
      setKeyState();
      updateFaucet();
    })
    .catch((error) => setError(error.message));
})();
