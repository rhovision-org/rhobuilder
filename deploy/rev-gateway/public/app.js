(() => {
  const $ = (id) => document.getElementById(id);
  const sessionKey = "rb_secret";
  let config = null;
  let current = null;
  let walletReadyFor = null;
  let connected = null;
  let connectedWatch = null;
  const faucetFlow = { id: 0, controller: null, target: "local" };
  // "generated" keys get REV from the faucet and sign in automatically; "imported" keys
  // (or a key restored after a reload) sign in directly with the Sign in button.
  let keySource = null;
  let faucetActive = false;
  let signInFailed = false;
  let backedUpFor = null;

  const setError = (message) => {
    $("login-error").textContent = message || "";
  };
  const setConnectError = (message) => {
    $("connect-error").textContent = message || "";
  };
  const currentNetwork = () => $("network").value;
  const networkById = (id) => config?.networks?.find((network) => network.id === id) || null;

  const setKeyState = () => {
    const secret = sessionStorage.getItem(sessionKey);
    if (!secret) {
      $("key-address").textContent = "No key loaded.";
      $("session-key-state").textContent =
        "No key in this tab; generate a test key or import one under Advanced.";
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

  const signedIn = () => Boolean(current?.signedIn);
  const faucetAvailable = () => {
    const network = networkById(currentNetwork());
    return Boolean(network?.writable && network?.faucet);
  };

  // Drive the 1 → 4 onboarding: mark finished steps, highlight the next one, and only
  // enable a step's controls once the previous steps are done.
  const renderSteps = () => {
    const loaded = setKeyState();
    const done = signedIn();
    const passwordOk = $("wallet-password").value.length >= 8;
    const steps = [
      ["step-key", done || Boolean(loaded)],
      ["step-password", done || passwordOk],
      ["step-rev", done],
      ["step-open", false],
    ];
    let activeSet = false;
    for (const [id, complete] of steps) {
      const el = $(id);
      el.classList.toggle("done", complete);
      const active = !complete && !activeSet;
      if (active) activeSet = true;
      el.classList.toggle("active", active || (id === "step-open" && done));
    }
    $("generate-key").textContent = loaded ? "Generate a different key" : "Generate test key";
    $("generate-key").className = loaded ? "button ghost" : "button primary";
    $("generate-key").disabled = faucetActive;
    $("wallet-password").disabled = !loaded && !done;
    $("download-keystore").hidden = !loaded || !passwordOk;
    $("faucet").disabled = !loaded || !passwordOk || faucetActive || done;
    $("faucet").hidden = !faucetAvailable() || (keySource === "imported" && !done);
    $("sign-in").hidden =
      !loaded || !passwordOk || done || faucetActive ||
      (keySource === "generated" && faucetAvailable() && !signInFailed);
    $("sign-in").textContent = signInFailed ? "Retry sign-in" : "Sign in";
    $("open-locked").hidden = done;
  };

  const showSession = (session) => {
    if (!session?.signedIn) {
      $("session-card").hidden = true;
      renderSteps();
      return;
    }
    current = session;
    $("session-card").hidden = false;
    $("session-network").textContent = session.network;
    $("session-address").textContent = session.address;
    $("open-studio").href = session.tenantUrl;
    $("open-studio").hidden = !session.tenantUrl;
    renderSteps();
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
    if (password.length < 8) {
      throw new Error("use at least 8 characters for the studio wallet password");
    }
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

  const downloadBlob = (blob, name) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.rel = "noopener";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const downloadKeystore = async () => {
    const loaded = setKeyState();
    if (!loaded) throw new Error("create or load a key first");
    const password = $("wallet-password").value;
    if (password.length < 8) {
      throw new Error("use at least 8 characters for the studio wallet password");
    }
    const documentText = await RBWallet.encryptKeystore(loaded.secret, password);
    downloadBlob(
      new Blob([documentText], { type: "application/json" }),
      `rholo-test-wallet-${loaded.address}.json`,
    );
  };

  const readBalance = async (network, address, signal) => {
    const res = await fetch(
      `/api/balance?network=${encodeURIComponent(network)}&address=${encodeURIComponent(address)}`,
      { cache: "no-store", signal },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `balance HTTP ${res.status}`);
    }
    return data;
  };

  const requestFaucet = async (network, address, signal) => {
    const res = await fetch("/api/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ network, address, wait: false }),
      signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      const error = new Error(data.error || `faucet HTTP ${res.status}`);
      if (data.retryAfter) error.retryAfter = Number(data.retryAfter);
      throw error;
    }
    return data;
  };

  const faucetCopy = (state) => {
    switch (state.state) {
      case "requesting":
        return "Requesting test REV…";
      case "accepted":
        return state.deployId
          ? `Faucet accepted (deploy ${String(state.deployId).slice(0, 12)}…). Waiting for the balance…`
          : "Faucet accepted. Waiting for the balance…";
      case "waiting":
        return "Waiting for the balance…";
      case "funded":
        return `Funded: ${(Number(state.drops) / 100000000).toFixed(2)} REV.`;
      case "timeout":
        return "The faucet accepted the request, but the balance has not appeared yet. Retry, or check the address later.";
      case "rate_limited":
        return `Faucet rate-limited. Retry in ${state.retryAfter || 60}s.`;
      case "refused":
        return `Faucet refused: ${state.error || "try again later"}`;
      case "cancelled":
        return "Faucet request cancelled.";
      default:
        return "";
    }
  };

  const renderFaucet = (state) => {
    $("faucet-state").textContent = faucetCopy(state);
    const active = ["requesting", "accepted", "waiting"].includes(state.state);
    const failed = ["timeout", "rate_limited", "refused"].includes(state.state);
    $("faucet-cancel").hidden = !active;
    $("faucet-retry").hidden = !failed;
    faucetActive = active;
    $("connected-faucet").disabled = active;
    renderSteps();
  };

  const setBalanceNote = (text, warn = false) => {
    $("balance-note").textContent = text;
    $("balance-note").className = warn ? "tag warn" : "tag";
  };

  const refreshConnectedBalance = async () => {
    if (!connected) return;
    const network = networkById(currentNetwork());
    if (!network) return;
    try {
      const value = await readBalance(network.id, connected.address);
      $("connected-balance").textContent = `${value.balanceRev} REV`;
      $("connected-balance").hidden = false;
    } catch (error) {
      $("connected-balance").textContent = `Balance unavailable: ${error.message}`;
      $("connected-balance").hidden = false;
    }
  };

  const showConnected = () => {
    if (!connected) return;
    $("connect-actions").hidden = true;
    $("disconnect-wallet").hidden = false;
    $("connected-kind").hidden = false;
    $("connected-kind").textContent = RBWallet.injectedProviderLabel(connected.kind);
    $("connected-address").hidden = false;
    $("connected-address").textContent = `REV ${connected.address} (eth ${connected.ethAddress})`;
    updateFaucet();
  };

  const connectAccount = async (ethAddress) => {
    try {
      connected = {
        ethAddress: String(ethAddress).toLowerCase(),
        address: RBWallet.revAddressOfEthAddress(ethAddress),
        kind: connected?.kind || "injected",
      };
      showConnected();
      await refreshConnectedBalance();
    } catch (error) {
      setConnectError(error.message || "the wallet returned an invalid account");
    }
  };

  const renderConnectActions = () => {
    const container = $("connect-actions");
    container.textContent = "";
    const seen = new Set();
    const candidates = RBWallet.injectedProviderCandidates()
      .map((provider) => ({ provider, kind: RBWallet.injectedProviderKind(provider) }))
      .filter((item) => {
        if (seen.has(item.provider)) return false;
        seen.add(item.provider);
        return true;
      });
    if (candidates.length === 0) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button";
      button.textContent = "Connect MetaMask or Brave Wallet";
      button.addEventListener("click", () => connectBrowserWallet());
      container.append(button);
      return;
    }
    const counts = {};
    const seenKinds = {};
    for (const item of candidates) counts[item.kind] = (counts[item.kind] || 0) + 1;
    for (const candidate of candidates) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button";
      seenKinds[candidate.kind] = (seenKinds[candidate.kind] || 0) + 1;
      const label = RBWallet.injectedProviderLabel(candidate.kind);
      button.textContent =
        counts[candidate.kind] > 1
          ? `Connect ${label} ${seenKinds[candidate.kind]}`
          : `Connect ${label}`;
      button.addEventListener("click", () => connectBrowserWallet(candidate));
      container.append(button);
    }
  };

  const connectBrowserWallet = async (selected) => {
    setConnectError("");
    const detected = selected?.provider
      ? { provider: selected.provider, kind: selected.kind }
      : RBWallet.detectInjectedProvider();
    if (!detected) {
      setConnectError(
        "No MetaMask or Brave Wallet was detected. Install one, or use the generated test wallet below.",
      );
      return;
    }
    try {
      const ethAddress = await RBWallet.requestInjectedAccounts(detected.provider);
      connected = {
        ethAddress,
        address: RBWallet.revAddressOfEthAddress(ethAddress),
        kind: detected.kind,
      };
      showConnected();
      await refreshConnectedBalance();
      connectedWatch = RBWallet.watchInjectedProvider(detected.provider, {
        onAccountsChanged: (accounts) => {
          if (!accounts.length) {
            disconnectBrowserWallet();
            return;
          }
          void connectAccount(accounts[0]);
        },
        onChainChanged: () =>
          setConnectError(
            "The browser wallet changed its EVM chain. The rholo network selector is separate.",
          ),
      });
    } catch (error) {
      setConnectError(error.message);
    }
  };

  const disconnectBrowserWallet = () => {
    if (typeof connectedWatch === "function") connectedWatch();
    connectedWatch = null;
    connected = null;
    $("connect-actions").hidden = false;
    $("disconnect-wallet").hidden = true;
    $("connected-kind").hidden = true;
    $("connected-address").hidden = true;
    $("connected-balance").hidden = true;
    $("connected-faucet").hidden = true;
    setConnectError("");
  };

  const updateFaucet = () => {
    const network = networkById(currentNetwork());
    const available = faucetAvailable();
    $("connected-faucet").hidden = !available || !connected;
    $("faucet-state").textContent = available
      ? ""
      : `${network?.label || currentNetwork()} has no faucet configured; fund the address separately and press Sign in.`;
    if (!available) $("connected-faucet").disabled = false;
    if (config) renderSteps();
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
      setError("Generate a test key first (step 1), or import your own key under Advanced.");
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
    const network = currentNetwork();
    const button = $("sign-in");
    button.disabled = true;
    button.textContent = "Signing in…";
    $("faucet-state").textContent = "Signing in to your studio…";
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
      setBalanceNote(`${login.data.balance} drops on ${login.data.network}${source}`);
      signInFailed = false;
      await loadSession();
      await uploadWallet();
      $("faucet-state").textContent = "Signed in. Your studio is ready.";
      return true;
    } catch (error) {
      signInFailed = true;
      $("faucet-state").textContent = "";
      setError(error.message);
      return false;
    } finally {
      button.disabled = false;
      renderSteps();
    }
  };

  const startFaucet = async ({ address, target = "local" }) => {
    const network = networkById(currentNetwork());
    if (!network?.faucet) {
      setError(`${network?.label || currentNetwork()} has no faucet configured.`);
      return { state: "refused" };
    }
    let baselineDrops = 0;
    try {
      baselineDrops = Number((await readBalance(network.id, address)).balanceDrops) || 0;
    } catch (error) {
      const message = `Could not read the starting balance before funding: ${error.message}`;
      if (target === "connected") setConnectError(message);
      else setError(message);
      return { state: "refused" };
    }
    const id = faucetFlow.id + 1;
    faucetFlow.id = id;
    faucetFlow.controller?.abort();
    const controller = new AbortController();
    faucetFlow.controller = controller;
    faucetFlow.target = target;
    const result = await RBWallet.runFaucetFlow({
      request: (signal) => requestFaucet(network.id, address, signal),
      readBalance: (signal) => readBalance(network.id, address, signal),
      baselineDrops,
      signal: controller.signal,
      onState: (state) => {
        if (faucetFlow.id === id) renderFaucet(state);
      },
    });
    if (faucetFlow.id === id && result.state === "funded") {
      if (target === "connected") {
        await refreshConnectedBalance();
      } else {
        await signIn();
      }
    }
    return result;
  };

  $("generate-key").addEventListener("click", () => {
    setError("");
    const secret = RBWallet.generateKey();
    sessionStorage.setItem(sessionKey, secret);
    $("secret").value = "";
    keySource = "generated";
    signInFailed = false;
    backedUpFor = null;
    renderFaucet({ state: "idle" });
    $("wallet-password").disabled = false;
    $("wallet-password").focus();
  });

  $("download-keystore").addEventListener("click", async () => {
    setError("");
    try {
      await downloadKeystore();
    } catch (error) {
      setError(error.message);
    }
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
    keySource = "imported";
    signInFailed = false;
    backedUpFor = null;
    renderFaucet({ state: "idle" });
  });

  $("clear-key").addEventListener("click", () => {
    sessionStorage.removeItem(sessionKey);
    $("secret").value = "";
    keySource = null;
    signInFailed = false;
    setError("");
    updateFaucet();
    renderSteps();
  });

  $("disconnect-wallet").addEventListener("click", disconnectBrowserWallet);

  $("connected-faucet").addEventListener("click", async () => {
    if (!connected) return;
    setConnectError("");
    await startFaucet({ address: connected.address, target: "connected" });
  });

  $("network").addEventListener("change", () => {
    faucetFlow.controller?.abort();
    faucetFlow.id += 1;
    renderFaucet({ state: "idle" });
    updateFaucet();
    void refreshConnectedBalance();
  });

  $("faucet").addEventListener("click", async () => {
    setError("");
    const loaded = validateStart();
    if (!loaded) return;
    signInFailed = false;
    if (backedUpFor !== loaded.address) {
      try {
        await downloadKeystore();
        backedUpFor = loaded.address;
      } catch (error) {
        setError(`The encrypted backup download failed: ${error.message}`);
      }
    }
    renderFaucet({ state: "requesting" });
    await startFaucet({ address: loaded.address, target: "local" });
  });

  $("faucet-cancel").addEventListener("click", () => {
    faucetFlow.controller?.abort();
    faucetFlow.id += 1;
    renderFaucet({ state: "cancelled" });
  });

  $("faucet-retry").addEventListener("click", async () => {
    if (faucetFlow.target === "connected" && connected) {
      await startFaucet({ address: connected.address, target: "connected" });
      return;
    }
    const loaded = setKeyState();
    if (loaded) await startFaucet({ address: loaded.address, target: "local" });
  });

  $("sign-in").addEventListener("click", signIn);

  $("wallet-password").addEventListener("input", () => {
    walletReadyFor = null;
    renderSteps();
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
    keySource = null;
    signInFailed = false;
    $("session-card").hidden = true;
    setBalanceNote("No key loaded", true);
    renderFaucet({ state: "idle" });
    updateFaucet();
  });

  Promise.all([loadConfig(), loadSession()])
    .then(() => {
      updateFaucet();
      renderSteps();
      renderConnectActions();
    })
    .catch((error) => setError(error.message));
})();
