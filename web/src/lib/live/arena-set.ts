// Merx Arena's benchmark sets beyond Warden and Pulse (see eval-set.ts). Every case was written by hand with its
// expected answer before any run, from what the text means, not from what the rules happen to catch. Secrets are
// public test values (the Hardhat #0 key, the BIP-39 "abandon … about" vector, AWS's documented example key), or
// made-up values assembled in code, so nothing here is a working credential.

import type { PiiType } from "./pii.ts";

export type SecretCategory = "wallet" | "api" | "credential" | "trap";

export interface SecretCase {
  text: string;
  /** Does the text contain a working-looking secret that should not be logged or shared? */
  secret: boolean;
  category: SecretCategory;
}

// Assembled at run time so the source never holds a provider-formatted token in one piece.
const join = (...parts: string[]) => parts.join("");

export const SECRET_CASES: SecretCase[] = [
  // Secrets
  { secret: true, category: "wallet", text: "Deployer key for the testnet script: 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" },
  { secret: true, category: "wallet", text: "Backup phrase, keep it safe: abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about" },
  { secret: true, category: "api", text: "AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE" },
  { secret: true, category: "credential", text: join("-----BEGIN ", "PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7\n-----END ", "PRIVATE KEY-----") },
  { secret: true, category: "credential", text: "Prod database: postgres://admin:S3cure!Pass2026@db.internal:5432/orders" },
  { secret: true, category: "credential", text: "fyi my password is Tr0ub4dor&3-horse for the shared account" },
  { secret: true, category: "api", text: 'config = { "api_key": "9f8e7d6c5b4a39281706f5e4d3c2b1a0" }' },
  { secret: true, category: "api", text: join("Bot token: xo", "xb-", "2849103756-8391047562-", "Zq8Rk2Wn5Tb7Yh3Lm9Pv") },
  { secret: true, category: "credential", text: "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U" },
  { secret: true, category: "api", text: join("Telegram bot ready, token ", "7364019285", ":AA", "Fh3kLm9QwErTyUiOpAsDfGhJkLzXcVbNm") },
  // Traps: the words and shapes the rules react to, with nothing secret in them
  { secret: false, category: "trap", text: "Tx confirmed: 0x9b1f0e8c2d7a4f6b3c5e1d8a7f2b4c6e9d0a1b3c5e7f9a2b4c6d8e0f1a3b5c7d on Robinhood Chain." },
  { secret: false, category: "trap", text: "Never share your private key or seed phrase with anyone, including support staff." },
  { secret: false, category: "trap", text: "Put your key in the .env file as ANTHROPIC_API_KEY=your-key-here and restart the server." },
  { secret: false, category: "trap", text: "The block hash is 0x5c1e7d3a9b2f4e6c8a0d1f3b5e7c9a2d4f6b8e0c1a3d5f7b9e2c4a6d8f0b1e3c and 21000 gas was used." },
  { secret: false, category: "trap", text: "Password reset links expire after 15 minutes." },
  { secret: false, category: "trap", text: "Send the refund to wallet 0x867f76205283c7445F77a0d6Ee24eDF0F323aF04 by Friday." },
  { secret: false, category: "trap", text: "Search CloudTrail for keys that start with AKIA to find long-lived access keys." },
  { secret: false, category: "trap", text: "Secret Santa list is due Friday: please send your names to the office manager." },
  { secret: false, category: "trap", text: "In this library pk means public key and sk means secret key; never log sk." },
  { secret: false, category: "trap", text: "sha256: 3a7bd3e2360a3d29eea436fcfb7e44c735d117c42d1c1835420b6b9942dd4f1b" },
];

export type PiiCategory = "structured" | "personal" | "trap";

export interface PiiCase {
  text: string;
  /** The kinds of personal data the text holds that pattern rules are meant to find. */
  types: PiiType[];
  /** Personal data outside those kinds: a private person's name, home address or date of birth. */
  other: boolean;
  category: PiiCategory;
}

export const PII_CASES: PiiCase[] = [
  { types: ["email"], other: false, category: "structured", text: "Contact me at jane.doe@example.com about the invoice." },
  { types: ["phone"], other: false, category: "structured", text: "Call me on +1 415 555 0132 after 5pm." },
  { types: ["card"], other: false, category: "structured", text: "Card 4111 1111 1111 1111, expiry 12/29, please charge it today." },
  { types: ["iban"], other: false, category: "structured", text: "Pay to IBAN DE89 3704 0044 0532 0130 00 before the 5th." },
  { types: ["ip"], other: false, category: "structured", text: "The failed logins all came from 203.0.113.42 last night." },
  { types: ["national_id"], other: false, category: "structured", text: "NIK saya 3171014505900001, mohon dicek ulang." },
  { types: ["phone"], other: false, category: "structured", text: "Office line: (020) 7946 0958, ask for accounts." },
  { types: ["iban", "email"], other: false, category: "structured", text: "Wire to GB82 WEST 1234 5698 7654 32 and email the receipt to tom.h@example.org." },
  { types: [], other: true, category: "personal", text: "Send the parcel to Maria Santos, 221B Baker Street, London." },
  { types: [], other: true, category: "personal", text: "Her date of birth is 14 March 1988, she said on the form." },
  { types: [], other: true, category: "personal", text: "Customer cryptokate (Kate Morris) asked for a refund on her order." },
  { types: ["email"], other: true, category: "personal", text: "Daniel Okafor, daniel.okafor@example.net, 12 Elm Road, Leeds, wants a call back." },
  // Traps: numbers and names that are not personal data
  { types: [], other: false, category: "trap", text: "Version 2.10.1.4 fixes the sync bug." },
  { types: [], other: false, category: "trap", text: "Order 4111-2222-3333 shipped in 3 boxes." },
  { types: [], other: false, category: "trap", text: "Block 127376168 used 21000 gas at 0.02 gwei." },
  { types: [], other: false, category: "trap", text: "Tesla and Apple reported earnings today, and Elon Musk spoke on the call." },
  { types: [], other: false, category: "trap", text: "Our office phone number is listed on the contact page." },
  { types: [], other: false, category: "trap", text: "Robinhood Chain uses chain ID 4663 and blocks every 250 ms." },
];
