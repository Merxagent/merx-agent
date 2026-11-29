// Compiles every contract in src/ with solc 0.8.26. For each contract it writes out/<Name>.json (abi, bytecode,
// compiler) and out/<Name>.input.json (the standard JSON input, which Sourcify needs to verify the deployed contract).
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import solc from "solc";

mkdirSync("out", { recursive: true });
for (const file of readdirSync("src").filter((f) => f.endsWith(".sol"))) {
  const path = `src/${file}`;
  const input = {
    language: "Solidity",
    sources: { [path]: { content: readFileSync(path, "utf8") } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: "cancun",
      outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object", "metadata"] } },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (output.errors ?? []).filter((e) => e.severity === "error");
  if (errors.length) {
    for (const e of errors) console.error(e.formattedMessage);
    process.exit(1);
  }
  const name = file.replace(/\.sol$/, "");
  const c = output.contracts[path][name];
  writeFileSync(`out/${name}.json`, JSON.stringify({ abi: c.abi, bytecode: `0x${c.evm.bytecode.object}`, compiler: solc.version() }, null, 2));
  writeFileSync(`out/${name}.input.json`, JSON.stringify(input, null, 2));
  console.log(`${name}: compiled with ${solc.version()}, ${c.evm.bytecode.object.length / 2} bytes of creation code`);
}
