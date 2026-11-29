// Submits a deployed contract to Sourcify for verification on Robinhood Chain (chain 4663):
//   node scripts/verify.mjs <Name> <address> <creationTx>
import { readFileSync } from "node:fs";

const [name, address, creationTransactionHash] = process.argv.slice(2);
if (!/^[A-Za-z][A-Za-z0-9]*$/.test(name ?? "") || !/^0x[0-9a-fA-F]{40}$/.test(address ?? "") || !/^0x[0-9a-fA-F]{64}$/.test(creationTransactionHash ?? "")) {
  console.error("usage: node scripts/verify.mjs <ContractName> <0x address> <0x creation tx hash>");
  process.exit(1);
}
const stdJsonInput = JSON.parse(readFileSync(`out/${name}.input.json`, "utf8"));
const { compiler } = JSON.parse(readFileSync(`out/${name}.json`, "utf8"));
const compilerVersion = compiler.replace(".Emscripten.clang", "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const res = await fetch(`https://sourcify.dev/server/v2/verify/4663/${address}`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ stdJsonInput, compilerVersion, contractIdentifier: `src/${name}.sol:${name}`, creationTransactionHash }),
});
const body = await res.json();
console.log("submitted:", res.status, JSON.stringify(body));
// The job id comes from Sourcify's response; only a plain id is put into the next URL.
const jobId = typeof body.verificationId === "string" && /^[A-Za-z0-9-]{1,100}$/.test(body.verificationId) ? body.verificationId : null;
if (!jobId) process.exit(1);

for (let i = 0; i < 30; i++) {
  await sleep(4000);
  const job = await (await fetch(`https://sourcify.dev/server/v2/verify/${encodeURIComponent(jobId)}`)).json();
  if (job.isJobCompleted) {
    console.log("result:", JSON.stringify({ match: job.contract?.match, creationMatch: job.contract?.creationMatch, runtimeMatch: job.contract?.runtimeMatch, error: job.error }));
    process.exit(job.contract?.match ? 0 : 1);
  }
}
console.log("still running; check https://repo.sourcify.dev/4663/" + address);
