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
if (!body.verificationId) process.exit(1);

// Poll the contract itself rather than the job, so no URL is built from Sourcify's response.
for (let i = 0; i < 30; i++) {
  await sleep(4000);
  const contract = await (await fetch(`https://sourcify.dev/server/v2/contract/4663/${address}`)).json();
  if (contract.match) {
    console.log("result:", JSON.stringify({ match: contract.match, creationMatch: contract.creationMatch, runtimeMatch: contract.runtimeMatch }));
    process.exit(0);
  }
}
console.log("still running; check https://repo.sourcify.dev/4663/" + address);
