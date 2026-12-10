// public/wallet.js is generated and gitignored. A missing or stale bundle leaves the
// REV access page without RBWallet, so every deployment build must verify the exports the
// page calls.
import { readFileSync } from "node:fs";

const url = new URL("../public/wallet.js", import.meta.url);
let text;
try {
  text = readFileSync(url, "utf8");
} catch {
  console.error("wallet bundle: public/wallet.js is missing; run `npm run build:wallet`");
  process.exit(1);
}
const required = [
  "RBWallet",
  "runFaucetFlow",
  "revAddressOfEthAddress",
  "injectedProviderCandidates",
  "injectedProviderLabel",
];
const missing = required.filter((symbol) => !text.includes(symbol));
if (missing.length > 0) {
  console.error(`wallet bundle: missing ${missing.join(", ")}; run \`npm run build:wallet\``);
  process.exit(1);
}
console.log("wallet bundle: ok");
