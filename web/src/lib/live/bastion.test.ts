import assert from "node:assert/strict";
import { domainToASCII } from "node:url";
import { describe, it } from "node:test";
import { english, generateMnemonic } from "viem/accounts";
import { ibanValid, luhn, redactPii } from "./pii.ts";
import { scanSecrets, validMnemonic } from "./secrets.ts";
import { analyzeUrl } from "./url-risk.ts";

describe("secret scan", () => {
  it("validates BIP-39 checksums", () => {
    assert.equal(validMnemonic(`${"abandon ".repeat(11)}about`.split(" ")), true);
    assert.equal(validMnemonic(`${"abandon ".repeat(23)}art`.split(" ")), true);
    assert.equal(validMnemonic("abandon ".repeat(12).trim().split(" ")), false);
    for (let i = 0; i < 20; i++) assert.equal(validMnemonic(generateMnemonic(english, i % 2 ? 256 : 128).split(" ")), true);
  });

  it("finds keys, tokens and seed phrases and redacts them", () => {
    const seed = generateMnemonic(english);
    const text = `words: ${seed}. private key: 0x${"ab".repeat(32)} token sk-ant-api03-${"x".repeat(30)} AKIAIOSFODNN7EXAMPLE password=hunter22`;
    const r = scanSecrets(text);
    assert.equal(r.verdict, "secrets_found");
    assert.deepEqual(
      r.findings.map((f) => [f.type, f.confidence]),
      [
        ["seed_phrase", "high"],
        ["private_key_hex", "high"],
        ["anthropic_api_key", "high"],
        ["aws_access_key", "high"],
        ["credential_assignment", "medium"],
      ],
    );
    assert.ok(!r.redacted.includes(seed.split(" ")[3]) || !r.redacted.includes(seed));
    assert.ok(!r.redacted.includes("hunter22") && !r.redacted.includes("AKIAIOSFODNN7EXAMPLE"));
  });

  it("leaves transaction hashes and ordinary prose alone", () => {
    const r = scanSecrets(`Paid in tx 0x${"cd".repeat(32)}. The abandon ability able about above absent absorb abstract absurd abuse access accident plan.`);
    assert.equal(r.findings.filter((f) => f.confidence === "high").length, 0);
    assert.ok(r.redacted.includes(`0x${"cd".repeat(32)}`));
    assert.equal(scanSecrets("Nothing to see here.").verdict, "clean");
  });
});

describe("url risk", () => {
  it("passes official domains and flags look-alikes", () => {
    assert.equal(analyzeUrl("https://app.uniswap.org/swap")!.verdict, "low");
    const typo = analyzeUrl("https://metamsk.io/connect")!;
    assert.equal(typo.verdict, "high");
    assert.equal(typo.imitates, "metamask.io");
    assert.equal(analyzeUrl("https://rnetamask.io")!.imitates, "metamask.io");
    assert.equal(analyzeUrl("https://metamask-wallet-claim.xyz/airdrop")!.score, 1);
  });

  it("catches mixed alphabets, hidden hosts and dangerous schemes", () => {
    const homograph = analyzeUrl(`https://${domainToASCII("metamаsk.io")}/`)!;
    assert.ok(homograph.signals.some((s) => s.signal === "mixed-script"));
    assert.equal(homograph.verdict, "high");
    assert.ok(analyzeUrl("https://google.com@evil.example/login")!.signals.some((s) => s.signal === "userinfo"));
    assert.equal(analyzeUrl("javascript:alert(1)")!.verdict, "high");
    assert.equal(analyzeUrl("https://docs.python.org/3/")!.verdict, "low");
    assert.equal(analyzeUrl("http://"), null);
  });
});

describe("pii redaction", () => {
  it("checks card and IBAN checksums", () => {
    assert.equal(luhn("4111111111111111"), true);
    assert.equal(luhn("4111111111111112"), false);
    assert.equal(ibanValid("DE89 3704 0044 0532 0130 00"), true);
    assert.equal(ibanValid("DE89 3704 0044 0532 0130 01"), false);
  });

  it("masks personal data and keeps dates, prices and order numbers", () => {
    const r = redactPii(
      "Rina (rina.s@example.co.id, +62 812-3456-7890). Card 4111 1111 1111 1111, order #1234567890123456. IBAN DE89 3704 0044 0532 0130 00. NIK 3171234506890001. Server 10.0.0.12. Price 1,250,000 on 2026-10-10.",
    );
    assert.equal(
      r.redacted,
      "Rina ([EMAIL], [PHONE]). Card [CARD], order #1234567890123456. IBAN [IBAN]. NIK [NATIONAL_ID]. Server [IP]. Price 1,250,000 on 2026-10-10.",
    );
    assert.deepEqual(r.counts, { email: 1, phone: 1, card: 1, iban: 1, national_id: 1, ip: 1 });
  });

  it("only masks the requested types", () => {
    assert.equal(redactPii("mail a@b.co or call +62 812 3456 7890", ["email"]).redacted, "mail [EMAIL] or call +62 812 3456 7890");
  });
});
