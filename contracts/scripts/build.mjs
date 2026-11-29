// Compiles src/MerxRegistry.sol with solc 0.8.26 and writes out/MerxRegistry.json (abi, bytecode) and
// out/MerxRegistry.input.json (the standard JSON input, which Sourcify needs to verify the deployed contract).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import solc from "solc";

const path = "src/MerxRegistry.sol";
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
const c = output.contracts[path].MerxRegistry;
mkdirSync("out", { recursive: true });
writeFileSync("out/MerxRegistry.json", JSON.stringify({ abi: c.abi, bytecode: `0x${c.evm.bytecode.object}`, compiler: solc.version() }, null, 2));
writeFileSync("out/MerxRegistry.input.json", JSON.stringify(input, null, 2));
console.log(`compiled with ${solc.version()}: ${c.evm.bytecode.object.length / 2} bytes of creation code`);
