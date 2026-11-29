// Submits MerxRegistry to Sourcify for verification on Robinhood Chain (chain 4663):
//   node scripts/verify.mjs <address> <creationTx>
import { readFileSync } from "node:fs";

const [address, creationTransactionHash] = process.argv.slice(2);
const stdJsonInput = JSON.parse(readFileSync("out/MerxRegistry.input.json", "utf8"));
const { compiler } = JSON.parse(readFileSync("out/MerxRegistry.json", "utf8"));
const compilerVersion = compiler.replace(".Emscripten.clang", "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const res = await fetch(`https://sourcify.dev/server/v2/verify/4663/${address}`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ stdJsonInput, compilerVersion, contractIdentifier: "src/MerxRegistry.sol:MerxRegistry", creationTransactionHash }),
});
const body = await res.json();
console.log("submitted:", res.status, JSON.stringify(body));
if (!body.verificationId) process.exit(1);

for (let i = 0; i < 30; i++) {
  await sleep(4000);
  const job = await (await fetch(`https://sourcify.dev/server/v2/verify/${body.verificationId}`)).json();
  if (job.isJobCompleted) {
    console.log("result:", JSON.stringify({ match: job.contract?.match, creationMatch: job.contract?.creationMatch, runtimeMatch: job.contract?.runtimeMatch, error: job.error }));
    process.exit(job.contract?.match ? 0 : 1);
  }
}
console.log("still running; check https://repo.sourcify.dev/4663/" + address);
