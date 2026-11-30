// Property-based tests (fuzzing with fast-check) for every way input reaches Merx: the 23 paid skills' input checks,
// Studio drafts, news feeds, Priors answers, package manifests and x402 payments. None may throw on bad input, and a
// signed payment changed in any field must never verify.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import fc from "fast-check";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createPaymentPayload } from "../../sdk/src/eip3009.ts";
import { verifyExactPayment } from "../../sdk/src/facilitator.ts";
import { ROBINHOOD } from "../../sdk/src/networks.ts";
import { createPermit2Payload, MERX_TOKEN, verifyPermit2Payment } from "../../sdk/src/permit2.ts";
import { buildRequirements } from "../../sdk/src/server.ts";
import type { Address, PaymentRequirements } from "../../sdk/src/types.ts";
import { parseFeed } from "./live/herald.ts";
import { baseVersion, packagesFromManifest } from "./live/patch.ts";
import { parseCredit } from "./live/priors.ts";
import { LIVE_SKILLS } from "./live/skills.ts";
import { checkRule, exportCode, parseFixed, readPath, validateDraft } from "./studio.ts";
import { STUDIO_SKILLS } from "./studio-server.ts";

const runs = { numRuns: 500 };
const text = fc.oneof(fc.string(), fc.string({ unit: "binary", maxLength: 200 }));
// Inputs shaped like what each skill expects, with every field possibly wrong: the common way bad input arrives.
const fieldValue = fc.oneof(fc.anything(), text, fc.integer(), fc.double(), fc.constant("0x944df824e87964fb3e46e245c626147d15404ac7"), fc.array(fc.anything(), { maxLength: 5 }));
const inputLike = fc.dictionary(fc.constantFrom("text", "token", "address", "url", "tx", "hash", "query", "manifest", "ecosystem", "name", "collateral", "amount", "borrow", "market", "days", "limit", "handles", "deep", "symbol", "ids", "sort", "language", "value", "__proto__", "constructor"), fieldValue, { maxKeys: 6 });

describe("fuzz: every paid skill's input check", () => {
  it("answers ok or a plain error for any input, before anyone pays", () => {
    const keys = Object.keys(LIVE_SKILLS);
    assert.ok(keys.length >= 23, `${keys.length} skills`);
    fc.assert(
      fc.property(fc.constantFrom(...keys), fc.oneof(fc.anything(), inputLike), (key, input) => {
        const r = LIVE_SKILLS[key].validate(input);
        assert.equal(typeof r.ok, "boolean");
        if (!r.ok) assert.ok(typeof r.error === "string" && r.error.length > 0 && r.error.length < 500, `${key}: ${JSON.stringify(r.error)}`);
      }),
      { numRuns: 5_000 },
    );
  });
});

describe("fuzz: Merx Studio", () => {
  const step = fc.record(
    { kind: fc.constantFrom("skill", "rule", "end", "x"), skill: fc.oneof(fc.constantFrom(...Object.keys(STUDIO_SKILLS)), fc.string()), inputs: fc.anything(), op: fc.anything(), path: fc.anything(), value: fc.anything() },
    { requiredKeys: [] },
  );
  const draft = fc.record({ name: fc.anything(), description: fc.anything(), price: fc.anything(), inputs: fc.oneof(fc.anything(), fc.array(fc.string(), { maxLength: 5 })), steps: fc.oneof(fc.anything(), fc.array(step, { maxLength: 8 })) }, { requiredKeys: [] });

  it("checks any draft without throwing", () => {
    fc.assert(
      fc.property(fc.oneof(fc.anything(), draft), (raw) => {
        const r = validateDraft(raw, STUDIO_SKILLS);
        if (!r.ok) assert.equal(typeof r.error, "string");
        else assert.ok(r.value.inputs.every((f) => /^[a-z][a-zA-Z0-9_]{0,31}$/.test(f)));
      }),
      { numRuns: 3_000 },
    );
  });

  it("reads paths, fixed values and rules on any data without throwing or writing", () => {
    fc.assert(
      fc.property(fc.anything(), fc.oneof(fc.string(), fc.constantFrom("__proto__", "constructor.prototype", "a.__proto__.x")), text, fc.constantFrom("eq", "neq", "gt", "lt", "contains", "not_contains"), (value, path, expected, op) => {
        readPath(value, path);
        parseFixed(expected);
        assert.equal(typeof checkRule(value, op as never, expected), "boolean");
      }),
      runs,
    );
    assert.equal(({} as Record<string, unknown>).polluted, undefined, "no rule or path reached Object.prototype");
  });
});

describe("fuzz: Studio's exported code", () => {
  // Found by fuzzing: {"toString": null} is valid JSON a skill can return, and Number() of it threw.
  it("checks each rule exactly as Studio's test runs do, on any value a skill returns", () => {
    const skills = { "warden/injection-scan": { price: 0.002, input: { text: "string" }, output: { verdict: "string" } } };
    const ops = ["eq", "neq", "gt", "lt", "contains", "not_contains"] as const;
    let checked = 0;
    const json = fc.oneof(fc.jsonValue(), fc.constant({ toString: null }), fc.constant({ valueOf: null, toString: null }), text, fc.double(), fc.constant(""), fc.constant(" 5 "));
    fc.assert(
      fc.property(fc.constantFrom(...ops), fc.oneof(text, fc.constantFrom("5", " 5 ", "", "clean", "-1", "1e3")), json, (op, expected, value) => {
        fc.pre(expected.length <= 500);
        const v = validateDraft(
          { name: "Rule check", description: "Checks one rule on one skill output.", price: "0.01", inputs: ["text"], steps: [{ kind: "skill", skill: "warden/injection-scan", inputs: { text: { from: "input", field: "text" } } }, { kind: "rule", step: 0, path: "verdict", op, value: expected }] },
          skills,
        );
        if (!v.ok) return;
        const code = exportCode(v.value, skills, "https://merxagent.com");
        const helpers = code.slice(code.indexOf("const $ruleText"), code.indexOf("export async function POST")).replace(/: (unknown|string|number)\b/g, "");
        const cond = code.match(/if \(!\((.*)\)\) return \{ stopped/)![1];
        const exported = new Function("s0", `${helpers}; return (${cond});`)({ output: { verdict: value } });
        checked++;
        assert.equal(exported, checkRule(value, op, v.value.steps[1].kind === "rule" ? v.value.steps[1].value : expected), `${op} ${JSON.stringify(expected)} on ${JSON.stringify(value)}`);
      }),
      { numRuns: 2_000 },
    );
    assert.ok(checked > 1_000, `only ${checked} drafts were valid, so the property tested little`);
  });
});

describe("fuzz: third-party answers", () => {
  it("parses any feed text into entries with http(s) links and valid dates", () => {
    const item = fc
      .record({ title: text, link: fc.oneof(fc.webUrl(), text), date: fc.oneof(fc.date({ noInvalidDate: false }).map((d) => (Number.isNaN(d.getTime()) ? "garbage" : d.toUTCString())), text) })
      .map((i) => `<item><title>${i.title}</title><link>${i.link}</link><pubDate>${i.date}</pubDate><description>${i.title}</description></item>`);
    fc.assert(
      fc.property(fc.oneof(text, fc.array(item, { maxLength: 6 }).map((items) => `<rss><channel>${items.join("")}</channel></rss>`)), (xml) => {
        for (const e of parseFeed(xml)) {
          assert.match(e.url, /^https?:\/\//);
          assert.ok(e.published === null || !Number.isNaN(Date.parse(e.published)));
          assert.ok(e.summary.length <= 280);
        }
      }),
      runs,
    );
  });

  it("reads any Priors answer as a record or nothing", () => {
    const agent = fc.record({ address: fc.anything(), loansRepaid: fc.anything(), loansDefaulted: fc.anything(), verdict: fc.anything() }, { requiredKeys: [] });
    fc.assert(
      fc.property(fc.oneof(fc.anything(), fc.record({ verdict: fc.oneof(fc.constantFrom("repaid", "defaulted", "no record", "active"), fc.anything()), agents: fc.oneof(fc.anything(), fc.array(agent)), block: fc.anything() }, { requiredKeys: [] })), (body) => {
        const r = parseCredit(body, "https://priors.trade/api/check?address=0x0");
        if (r) assert.ok(["repaid", "defaulted", "no record", "active"].includes(r.verdict) || typeof r.verdict === "string");
      }),
      runs,
    );
  });

  it("reads any manifest and version string without throwing", () => {
    const manifest = fc.oneof(
      fc.anything(),
      fc.record({ dependencies: fc.dictionary(fc.string(), fc.anything()), devDependencies: fc.dictionary(fc.string(), fc.anything()) }, { requiredKeys: [] }),
      text,
    );
    fc.assert(
      fc.property(manifest, text, (m, v) => {
        const r = packagesFromManifest(m);
        assert.ok(typeof r === "string" || Array.isArray(r));
        baseVersion(v);
      }),
      runs,
    );
  });
});

describe("fuzz: x402 payments", () => {
  const PAY_TO: Address = "0x1111111111111111111111111111111111111111";
  const NOW = 1_800_000_000;
  const throwing = {
    readContract: async () => Promise.reject(new Error("rpc down")),
    simulateContract: async () => Promise.reject(new Error("rpc down")),
  };
  // A chain where every payer is funded, nothing is used and every simulation passes: only the payload can fail.
  const generous = {
    readContract: async (a: { functionName: string }) => (a.functionName === "authorizationState" ? false : a.functionName === "nonceBitmap" ? BigInt(0) : BigInt(10) ** BigInt(40)),
    simulateContract: async () => ({ request: {} }),
  };
  // Every field a buyer signs, or that must match the quote.
  const PATHS_3009 = ["x402Version", "accepted.scheme", "accepted.network", "accepted.amount", "accepted.asset", "accepted.payTo", "payload.signature", "payload.authorization.from", "payload.authorization.to", "payload.authorization.value", "payload.authorization.validAfter", "payload.authorization.validBefore", "payload.authorization.nonce"];
  const PATHS_PERMIT2 = ["x402Version", "accepted.scheme", "accepted.network", "accepted.amount", "accepted.asset", "accepted.payTo", "payload.signature", "payload.permit2Authorization.from", "payload.permit2Authorization.spender", "payload.permit2Authorization.nonce", "payload.permit2Authorization.deadline", "payload.permit2Authorization.permitted.token", "payload.permit2Authorization.permitted.amount", "payload.permit2Authorization.witness.to", "payload.permit2Authorization.witness.validAfter"];
  const replacement = fc.oneof(
    fc.anything(),
    fc.constantFrom("0x2222222222222222222222222222222222222222", "1", "0", "999999999999999999999999", `0x${"ab".repeat(32)}`, `0x${"cd".repeat(65)}`, "eip155:1", "upto"),
    fc.bigInt({ min: BigInt(0), max: BigInt(2) ** BigInt(260) }).map(String),
  );
  const setPath = (obj: unknown, path: string, value: unknown) => {
    const copy = structuredClone(obj) as Record<string, unknown>;
    const parts = path.split(".");
    let cur = copy;
    for (const p of parts.slice(0, -1)) cur = cur[p] as Record<string, unknown>;
    const before = cur[parts.at(-1)!];
    cur[parts.at(-1)!] = value;
    return { copy, changed: JSON.stringify(before) !== JSON.stringify(value) };
  };

  it("EIP-3009: never throws, and a payment changed in any field never verifies", async () => {
    const requirements = buildRequirements({ price: "0.002", payTo: PAY_TO, network: ROBINHOOD });
    const payload = await createPaymentPayload(privateKeyToAccount(generatePrivateKey()), requirements, { now: NOW });
    const opts = (client: object) => ({ client: client as never, simulateFrom: PAY_TO, now: () => NOW * 1000 });
    assert.equal((await verifyExactPayment(payload, requirements, opts(generous))).isValid, true, "the untouched payment verifies");
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...PATHS_3009), replacement, async (path, value) => {
        const { copy, changed } = setPath(payload, path, value);
        assert.equal((await verifyExactPayment(copy, requirements, opts(throwing))).isValid, false);
        if (changed) assert.equal((await verifyExactPayment(copy, requirements, opts(generous))).isValid, false, `${path} = ${JSON.stringify(value)}`);
      }),
      { numRuns: 400 },
    );
    await fc.assert(
      fc.asyncProperty(fc.anything(), async (p) => {
        assert.equal((await verifyExactPayment(p, requirements, opts(generous))).isValid, false);
      }),
      runs,
    );
  });

  it("Permit2: never throws, and a payment changed in any field never verifies", async () => {
    const requirements: PaymentRequirements = { scheme: "exact", network: "eip155:4663", amount: "55000000000000000000", asset: MERX_TOKEN, payTo: PAY_TO, maxTimeoutSeconds: 600, extra: { assetTransferMethod: "permit2" } };
    const payload = await createPermit2Payload(privateKeyToAccount(generatePrivateKey()), requirements, { now: NOW });
    const opts = (client: object) => ({ client: client as never, simulateFrom: PAY_TO, now: () => NOW * 1000 });
    assert.equal((await verifyPermit2Payment(payload, requirements, opts(generous))).isValid, true, "the untouched payment verifies");
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...PATHS_PERMIT2), replacement, async (path, value) => {
        const { copy, changed } = setPath(payload, path, value);
        assert.equal((await verifyPermit2Payment(copy, requirements, opts(throwing))).isValid, false);
        if (changed) assert.equal((await verifyPermit2Payment(copy, requirements, opts(generous))).isValid, false, `${path} = ${JSON.stringify(value)}`);
      }),
      { numRuns: 400 },
    );
    await fc.assert(
      fc.asyncProperty(fc.anything(), async (p) => {
        assert.equal((await verifyPermit2Payment(p, requirements, opts(generous))).isValid, false);
      }),
      runs,
    );
  });
});
