import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { Merx, MerxError } from "../src/client.ts";
import { handleMcpMessage } from "../src/mcp.ts";
import { SDK_VERSION } from "../src/version.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("release", () => {
  it("package.json, the MCP server, the README and the site all name the same version", async () => {
    assert.equal(JSON.parse(read("../package.json")).version, SDK_VERSION);
    const readme = read("../README.md");
    const tarballs = [...readme.matchAll(/merxagent-sdk-(\d+\.\d+\.\d+)\.tgz/g)].map((m) => m[1]);
    assert.ok(tarballs.length > 0);
    assert.deepEqual([...new Set(tarballs)], [SDK_VERSION]);
    assert.match(read("../../src/lib/site.ts"), new RegExp(`SDK_VERSION = "${SDK_VERSION.replace(/\./g, "\\.")}"`));
    const reply = (await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }, { merx: new Merx(), limits: {}, canPay: false })) as { result: { serverInfo: { version: string } } };
    assert.equal(reply.result.serverInfo.version, SDK_VERSION);
  });
});

describe("reputation", () => {
  const seller = "0x867f76205283c7445F77a0d6Ee24eDF0F323aF04";
  const body = {
    address: seller,
    network: "eip155:4663",
    version: 1,
    score: 71,
    max: 100,
    asOf: "2026-12-02T00:00:00.000Z",
    kind: "merx",
    components: [{ key: "income", label: "Income", points: 20, max: 25, value: "80 USDG", measured: true }],
    flags: [],
    methodology: "https://merxagent.com/methodology#reputation",
    sources: { income: "https://merxagent.com/api/v1/income?address=" + seller, loans: null },
  };
  const merxWith = (respond: (url: string) => Response, seen: string[] = []) =>
    new Merx({
      fetch: (async (url: string | URL | Request) => {
        seen.push(String(url));
        return respond(String(url));
      }) as typeof fetch,
    });

  it("returns the score for a checksummed address, whatever case it was given in", async () => {
    const seen: string[] = [];
    const r = await merxWith(() => Response.json(body), seen).reputation(seller.toLowerCase());
    assert.equal(r.score, 71);
    assert.equal(seen[0], `https://merxagent.com/api/v1/reputation?address=${seller}`);
  });

  it("refuses a bad address before any request", async () => {
    const seen: string[] = [];
    await assert.rejects(merxWith(() => Response.json(body), seen).reputation("0x123"), (e: MerxError) => e.code === "invalid_address");
    assert.equal(seen.length, 0);
  });

  it("rejects errors, malformed bodies and an answer about another address", async () => {
    const cases: (() => Response)[] = [
      () => new Response("down", { status: 503 }),
      () => new Response("not json", { status: 200 }),
      () => Response.json({ ...body, score: "71" }),
      () => Response.json({ ...body, address: "0x0000000000000000000000000000000000000001" }),
    ];
    for (const respond of cases) {
      await assert.rejects(merxWith(respond).reputation(seller), (e: MerxError) => e.code === "reputation_unavailable");
    }
  });
});
