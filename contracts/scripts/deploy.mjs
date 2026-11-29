// Deploys MerxRegistry to Robinhood Chain. Run on the server, where the relayer key lives:
//   MERX_RELAYER_PRIVATE_KEY=0x… node scripts/deploy.mjs <owner> <recorder>
// The relayer pays the gas; ownership goes to <owner> (the market's pay-to wallet).
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, defineChain, encodeDeployData, getAddress, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const robinhood = defineChain({
  id: 4663,
  name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.mainnet.chain.robinhood.com"] } },
});

const [owner, recorder] = process.argv.slice(2).map((a) => getAddress(a));
const { abi, bytecode } = JSON.parse(readFileSync("out/MerxRegistry.json", "utf8"));
const account = privateKeyToAccount(process.env.MERX_RELAYER_PRIVATE_KEY);
const client = createPublicClient({ chain: robinhood, transport: http() });
const wallet = createWalletClient({ account, chain: robinhood, transport: http() });

const gas = await client.estimateGas({ account, data: encodeDeployData({ abi, bytecode, args: [owner, recorder] }) });
const price = await client.getGasPrice();
console.log(`deployer ${account.address}; estimated gas ${gas} at ${price} wei = ${Number(gas * price) / 1e18} ETH`);

const hash = await wallet.deployContract({ abi, bytecode, args: [owner, recorder] });
const receipt = await client.waitForTransactionReceipt({ hash });
console.log(JSON.stringify({ address: receipt.contractAddress, creationTx: hash, gasUsed: receipt.gasUsed.toString(), status: receipt.status }));
