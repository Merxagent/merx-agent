// Deploys a compiled contract to Robinhood Chain. Run on the server, where the relayer key lives:
//   MERX_RELAYER_PRIVATE_KEY=0x… node scripts/deploy.mjs <Name> <constructor args…>
// The relayer pays the gas. Arguments are passed in order; 0x addresses are checksummed.
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, defineChain, encodeDeployData, getAddress, http, isAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const robinhood = defineChain({
  id: 4663,
  name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.mainnet.chain.robinhood.com"] } },
});

const [name, ...raw] = process.argv.slice(2);
const args = raw.map((a) => (isAddress(a) ? getAddress(a) : a));
const { abi, bytecode } = JSON.parse(readFileSync(`out/${name}.json`, "utf8"));
const account = privateKeyToAccount(process.env.MERX_RELAYER_PRIVATE_KEY);
const client = createPublicClient({ chain: robinhood, transport: http() });
const wallet = createWalletClient({ account, chain: robinhood, transport: http() });

const gas = await client.estimateGas({ account, data: encodeDeployData({ abi, bytecode, args }) });
const price = await client.getGasPrice();
console.log(`${name}: deployer ${account.address}; estimated gas ${gas} = ${Number(gas * price) / 1e18} ETH`);

const hash = await wallet.deployContract({ abi, bytecode, args });
const receipt = await client.waitForTransactionReceipt({ hash });
console.log(JSON.stringify({ name, address: receipt.contractAddress, creationTx: hash, gasUsed: receipt.gasUsed.toString(), status: receipt.status }));
