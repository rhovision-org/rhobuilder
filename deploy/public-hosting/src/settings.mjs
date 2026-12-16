// Runtime launch settings. Only allowlisted keys with typed values may be overridden in
// the account database; an absent override falls back to the public config default.

const SETTINGS = {
  startingInterstitial: {
    type: "boolean",
    fallback: (config) => config.startingInterstitial === true,
  },
};

function definition(key) {
  if (!Object.hasOwn(SETTINGS, key)) {
    throw new Error(`unknown setting ${String(key)}`);
  }
  return SETTINGS[key];
}

function parseBoolean(value) {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new Error("setting value must be true or false");
}

export function settingKeys() {
  return Object.keys(SETTINGS);
}

// @state:SM-SET-001
export function resolveSetting(store, config, key) {
  const entry = definition(key);
  const stored = store.getSetting(key);
  if (stored === "true" || stored === "false") {
    return { key, value: stored === "true", source: "override" };
  }
  return { key, value: entry.fallback(config), source: "config" };
}

// @state:SM-SET-001
export function setSetting(store, config, key, rawValue) {
  definition(key);
  const value = parseBoolean(rawValue);
  store.setSetting(key, value ? "true" : "false");
  return resolveSetting(store, config, key);
}

// @state:SM-SET-001
export function resetSetting(store, config, key) {
  definition(key);
  store.deleteSetting(key);
  return resolveSetting(store, config, key);
}

export function allSettings(store, config) {
  const out = {};
  for (const key of settingKeys()) {
    out[key] = resolveSetting(store, config, key);
  }
  return out;
}
