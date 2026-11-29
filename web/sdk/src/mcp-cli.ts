#!/usr/bin/env node
// `merx-mcp`: runs Merx Agent's MCP server over stdio (one JSON-RPC message per line).
//   MERX_AGENT_KEY       private key of the agent wallet that pays (optional; without it only search works)
//   MERX_MAX_PER_CALL    largest single payment in USDG (default 0.05)
//   MERX_MAX_PER_DAY     daily budget in USDG (default 1)
//   MERX_BASE_URL        catalog to use (default https://merxagent.com)

import { createInterface } from "node:readline";
import { privateKeyToAccount } from "viem/accounts";
import { Merx } from "./client.ts";
import { handleMcpMessage } from "./mcp.ts";

const key = process.env.MERX_AGENT_KEY?.trim();
if (key && !/^0x[0-9a-fA-F]{64}$/.test(key)) {
  process.stderr.write("merx-mcp: MERX_AGENT_KEY must be a 0x-prefixed 32-byte hex private key\n");
  process.exit(1);
}
const limits = { maxPerCall: process.env.MERX_MAX_PER_CALL?.trim() || "0.05", maxPerDay: process.env.MERX_MAX_PER_DAY?.trim() || "1" };
const merx = new Merx({
  signer: key ? privateKeyToAccount(key as `0x${string}`) : undefined,
  policy: limits,
  baseUrl: process.env.MERX_BASE_URL?.trim() || undefined,
  onBudgetAlert: (a) => process.stderr.write(`merx-mcp: ${Math.round(a.share * 100)}% of today's budget spent\n`),
});

// Logs go to stderr; stdout carries protocol messages only.
const lines = createInterface({ input: process.stdin });
lines.on("line", async (line) => {
  if (!line.trim()) return;
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\n");
    return;
  }
  const response = await handleMcpMessage(message, { merx, limits, canPay: !!key });
  if (response) process.stdout.write(JSON.stringify(response) + "\n");
});
