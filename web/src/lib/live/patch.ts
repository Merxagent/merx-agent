// Patch · software supply-chain checks for coding agents. Vulnerability data comes from OSV.dev (the open database that
// aggregates GitHub, PyPI, Go, RustSec and other advisories); package facts come from the npm and PyPI registries.

import { cached, fetchJson, levenshtein, mapLimit } from "./net.ts";

export const ECOSYSTEMS = ["npm", "PyPI", "Go", "crates.io", "Maven", "RubyGems", "NuGet", "Packagist", "Pub", "Hex"] as const;
export type Ecosystem = (typeof ECOSYSTEMS)[number];
export const MAX_PACKAGES = 50;
const MAX_VULN_DETAILS = 60;

export interface PackageRef {
  ecosystem: Ecosystem;
  name: string;
  version: string;
  assumedFromRange?: boolean;
}

interface OsvVuln {
  id: string;
  summary?: string;
  details?: string;
  aliases?: string[];
  database_specific?: { severity?: string };
  severity?: { type: string; score: string }[];
  affected?: { package?: { name?: string; ecosystem?: string }; ranges?: { events?: Record<string, string>[] }[] }[];
}

export interface Vulnerability {
  id: string;
  aliases: string[];
  summary: string;
  severity: "critical" | "high" | "moderate" | "low" | "unknown";
  fixedIn: string[];
  url: string;
}

export interface AuditResult {
  scanned: number;
  vulnerable: number;
  totals: Record<Vulnerability["severity"], number>;
  packages: (PackageRef & { vulnerabilities: Vulnerability[] })[];
  source: string;
}

/** Turns a version or range ("^4.17.15", ">=2.0", "~1.2") into the lowest version it allows. */
export function baseVersion(raw: string): { version: string; ranged: boolean } | null {
  const v = raw.trim();
  const m = v.match(/\d+(?:\.\d+){0,3}(?:[-+][0-9A-Za-z.-]+)?/);
  if (!m) return null;
  return { version: m[0], ranged: m[0] !== v.replace(/^v/, "") };
}

/** Reads npm dependencies from a package.json (object or JSON text). */
export function packagesFromManifest(manifest: unknown): PackageRef[] | string {
  let doc = manifest;
  if (typeof doc === "string") {
    try {
      doc = JSON.parse(doc);
    } catch {
      return "manifest is not valid JSON";
    }
  }
  if (!doc || typeof doc !== "object") return "manifest must be a package.json object";
  const deps = { ...((doc as Record<string, unknown>).dependencies as object), ...((doc as Record<string, unknown>).devDependencies as object) } as Record<string, unknown>;
  const out: PackageRef[] = [];
  for (const [name, range] of Object.entries(deps)) {
    if (typeof range !== "string") continue;
    const base = baseVersion(range);
    if (base) out.push({ ecosystem: "npm", name, version: base.version, ...(base.ranged ? { assumedFromRange: true } : {}) });
  }
  return out;
}

function severityOf(v: OsvVuln): Vulnerability["severity"] {
  const s = v.database_specific?.severity?.toLowerCase();
  if (s === "critical" || s === "high" || s === "low") return s;
  if (s === "moderate" || s === "medium") return "moderate";
  return "unknown";
}

function fixedVersions(v: OsvVuln, pkg: PackageRef): string[] {
  const fixed = new Set<string>();
  for (const a of v.affected ?? []) {
    if (a.package?.name && a.package.name.toLowerCase() !== pkg.name.toLowerCase()) continue;
    for (const r of a.ranges ?? []) for (const e of r.events ?? []) if (e.fixed) fixed.add(e.fixed);
  }
  return [...fixed].slice(0, 5);
}

const vulnDetails = (id: string) =>
  cached(`osv:${id}`, 6 * 3600_000, async () => (await fetchJson<OsvVuln>(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`, { maxBytes: 1_500_000 }))!);

export async function auditPackages(packages: PackageRef[]): Promise<AuditResult> {
  const batch = await fetchJson<{ results: { vulns?: { id: string }[] }[] }>("https://api.osv.dev/v1/querybatch", {
    body: { queries: packages.map((p) => ({ package: { name: p.name, ecosystem: p.ecosystem }, version: p.version })) },
    timeoutMs: 12_000,
  });
  const idsPer = batch!.results.map((r) => (r.vulns ?? []).map((v) => v.id));
  const unique = [...new Set(idsPer.flat())].slice(0, MAX_VULN_DETAILS);
  const details = new Map((await mapLimit(unique, 8, async (id) => [id, await vulnDetails(id)] as const)).map(([id, d]) => [id, d]));

  const totals: AuditResult["totals"] = { critical: 0, high: 0, moderate: 0, low: 0, unknown: 0 };
  const rank = { critical: 0, high: 1, moderate: 2, low: 3, unknown: 4 } as const;
  const result = packages.map((p, i) => {
    const vulnerabilities = idsPer[i].map((id) => {
      const d = details.get(id);
      const severity = d ? severityOf(d) : "unknown";
      totals[severity]++;
      return {
        id,
        aliases: (d?.aliases ?? []).slice(0, 4),
        summary: (d?.summary ?? d?.details ?? "").split("\n")[0].slice(0, 240),
        severity,
        fixedIn: d ? fixedVersions(d, p) : [],
        url: `https://osv.dev/vulnerability/${id}`,
      };
    });
    vulnerabilities.sort((a, b) => rank[a.severity] - rank[b.severity]);
    return { ...p, vulnerabilities };
  });
  return { scanned: packages.length, vulnerable: result.filter((p) => p.vulnerabilities.length).length, totals, packages: result, source: "OSV.dev" };
}

// ---------- Package trust ----------

// Widely installed names that typo-squatters imitate.
const POPULAR: Record<"npm" | "PyPI", string[]> = {
  npm: [
    "react", "react-dom", "next", "vue", "angular", "svelte", "express", "lodash", "axios", "moment", "dayjs", "chalk", "commander", "debug",
    "dotenv", "typescript", "webpack", "vite", "rollup", "esbuild", "babel-core", "eslint", "prettier", "jest", "mocha", "chai", "uuid",
    "request", "node-fetch", "cross-env", "rimraf", "glob", "minimist", "yargs", "colors", "async", "bluebird", "underscore", "jquery",
    "socket.io", "mongoose", "mongodb", "mysql", "mysql2", "pg", "redis", "ioredis", "sequelize", "prisma", "zod", "joi", "ws", "jsonwebtoken",
    "bcrypt", "bcryptjs", "cors", "body-parser", "nodemon", "pm2", "puppeteer", "playwright", "tailwindcss", "postcss", "autoprefixer",
    "ethers", "web3", "viem", "wagmi", "@solana/web3.js", "bignumber.js", "bn.js", "crypto-js", "elliptic", "tweetnacl", "bs58", "openai",
    "@anthropic-ai/sdk", "langchain", "discord.js", "telegraf", "electron", "react-router", "redux", "zustand", "graphql", "apollo-server",
    "fastify", "koa", "hapi", "nestjs", "rxjs", "three", "d3", "chart.js", "sharp", "multer", "nodemailer", "winston", "pino", "semver",
    "inquirer", "ora", "execa", "fs-extra", "mkdirp", "classnames", "styled-components", "@emotion/react", "framer-motion", "swr",
  ],
  PyPI: [
    "requests", "numpy", "pandas", "scipy", "matplotlib", "seaborn", "scikit-learn", "tensorflow", "torch", "keras", "flask", "django",
    "fastapi", "uvicorn", "pydantic", "sqlalchemy", "psycopg2", "pymongo", "redis", "celery", "boto3", "botocore", "urllib3", "certifi",
    "setuptools", "pip", "wheel", "six", "python-dateutil", "pytz", "pyyaml", "jinja2", "click", "rich", "typer", "tqdm", "pillow",
    "beautifulsoup4", "lxml", "selenium", "scrapy", "httpx", "aiohttp", "websockets", "cryptography", "pyjwt", "paramiko", "openai",
    "anthropic", "langchain", "transformers", "datasets", "web3", "eth-account", "solana", "colorama", "pytest", "black", "flake8", "mypy",
    "python-dotenv", "jsonschema", "attrs", "packaging", "idna", "charset-normalizer", "discord.py", "python-telegram-bot", "opencv-python",
  ],
};

export interface TrustReport {
  ecosystem: "npm" | "PyPI";
  name: string;
  exists: boolean;
  latestVersion: string | null;
  license: string | null;
  maintainers: number | null;
  weeklyDownloads: number | null;
  firstRelease: string | null;
  lastRelease: string | null;
  releases: number | null;
  deprecated: string | null;
  installScripts: string[];
  repository: string | null;
  typosquatOf: string | null;
  knownVulnerabilities: number | null;
  malwareReports: string[];
  verdict: "trusted" | "caution" | "risky";
  reasons: string[];
}

/** True when b is a with two neighbouring letters swapped ("lodahs" for "lodash"). */
function swapsOneAdjacentPair(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const diff = [...a].flatMap((ch, i) => (ch === b[i] ? [] : [i]));
  return diff.length === 2 && diff[1] === diff[0] + 1 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]];
}

function typosquat(ecosystem: "npm" | "PyPI", name: string): string | null {
  const n = name.toLowerCase();
  const norm = (s: string) => s.replace(/[-_.]/g, "");
  for (const p of POPULAR[ecosystem]) {
    if (p === n) return null;
  }
  for (const p of POPULAR[ecosystem]) {
    if (p.length < 4) continue;
    if (norm(p) === norm(n) || levenshtein(n, p) === 1 || swapsOneAdjacentPair(n, p) || (n.startsWith(`${p}-`) && /-(?:js|node|dev|lib|pkg|official|v2|utils?)$/.test(n))) return p;
  }
  return null;
}

const CODE_HOSTS = ["github.com", "gitlab.com", "bitbucket.org", "codeberg.org"];

/** Whether a link points at a code host, read from its hostname so "https://evil.example/?github.com" does not pass. */
export function isCodeHost(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    const host = hostname.toLowerCase();
    return (protocol === "https:" || protocol === "http:") && CODE_HOSTS.some((h) => host === h || host === `www.${h}`);
  } catch {
    return false;
  }
}

const daysSince = (iso: string | null) => (iso ? Math.floor((Date.now() - Date.parse(iso)) / 86_400_000) : null);

/** Advisory ids for a version; MAL-… ids are reports of malicious packages. */
async function osvIds(ecosystem: Ecosystem, name: string, version: string | null): Promise<string[] | null> {
  const r = await fetchJson<{ vulns?: { id: string }[] }>("https://api.osv.dev/v1/query", { body: version ? { package: { name, ecosystem }, version } : { package: { name, ecosystem } } });
  return (r?.vulns ?? []).map((v) => v.id);
}

type Facts = Omit<TrustReport, "typosquatOf" | "verdict" | "reasons" | "knownVulnerabilities" | "malwareReports">;

async function npmTrust(name: string): Promise<Facts> {
  const enc = name.startsWith("@") ? `@${encodeURIComponent(name.slice(1))}` : encodeURIComponent(name);
  type Manifest = {
    version?: string;
    license?: string | { type?: string };
    maintainers?: unknown[];
    deprecated?: string;
    scripts?: Record<string, string>;
    repository?: string | { url?: string };
  };
  const latest = await fetchJson<Manifest>(`https://registry.npmjs.org/${enc}/latest`, { allow404: true });
  const empty = { ecosystem: "npm" as const, name, latestVersion: null, license: null, maintainers: null, weeklyDownloads: null, firstRelease: null, lastRelease: null, releases: null, deprecated: null, installScripts: [], repository: null };
  if (!latest) return { ...empty, exists: false };
  const [week, year, abbreviated] = await Promise.all([
    fetchJson<{ downloads?: number }>(`https://api.npmjs.org/downloads/point/last-week/${enc}`, { allow404: true }),
    fetchJson<{ downloads?: { day: string; downloads: number }[] }>(`https://api.npmjs.org/downloads/range/last-year/${enc}`, { allow404: true, maxBytes: 200_000 }),
    fetchJson<{ modified?: string; versions?: Record<string, unknown> }>(`https://registry.npmjs.org/${enc}`, {
      headers: { accept: "application/vnd.npm.install-v1+json" },
      maxBytes: 12_000_000,
      timeoutMs: 10_000,
    }),
  ]);
  const firstDay = year?.downloads?.find((d) => d.downloads > 0)?.day ?? null;
  const fullYear = year?.downloads?.length && year.downloads[0].downloads > 0;
  const repo = typeof latest.repository === "string" ? latest.repository : latest.repository?.url ?? null;
  return {
    ...empty,
    exists: true,
    latestVersion: latest.version ?? null,
    license: typeof latest.license === "string" ? latest.license : latest.license?.type ?? null,
    maintainers: Array.isArray(latest.maintainers) ? latest.maintainers.length : null,
    weeklyDownloads: week?.downloads ?? null,
    // Download history covers a year; older packages report "over a year ago".
    firstRelease: fullYear ? "over a year ago" : firstDay,
    lastRelease: abbreviated?.modified ?? null,
    releases: abbreviated?.versions ? Object.keys(abbreviated.versions).length : null,
    deprecated: latest.deprecated ?? null,
    installScripts: Object.keys(latest.scripts ?? {}).filter((s) => ["preinstall", "install", "postinstall"].includes(s)),
    repository: repo ? repo.replace(/^git\+/, "").replace(/\.git$/, "") : null,
  };
}

async function pypiTrust(name: string): Promise<Facts> {
  type Pypi = {
    info: { version: string; license?: string | null; license_expression?: string | null; project_urls?: Record<string, string> | null; home_page?: string | null; yanked?: boolean; classifiers?: string[] };
    releases: Record<string, { upload_time_iso_8601?: string }[]>;
  };
  const doc = await fetchJson<Pypi>(`https://pypi.org/pypi/${encodeURIComponent(name)}/json`, { allow404: true, maxBytes: 8_000_000 });
  const empty = { ecosystem: "PyPI" as const, name, latestVersion: null, license: null, maintainers: null, weeklyDownloads: null, firstRelease: null, lastRelease: null, releases: null, deprecated: null, installScripts: [], repository: null };
  if (!doc) return { ...empty, exists: false };
  const times = Object.values(doc.releases)
    .flat()
    .map((f) => f.upload_time_iso_8601)
    .filter((t): t is string => !!t)
    .sort((a, b) => a.localeCompare(b));
  const stats = await fetchJson<{ data?: { last_week?: number } }>(`https://pypistats.org/api/packages/${encodeURIComponent(name.toLowerCase())}/recent`, { allow404: true }).catch(() => null);
  const urls = doc.info.project_urls ?? {};
  const repo = Object.values(urls).find(isCodeHost) ?? doc.info.home_page ?? null;
  const inactive = doc.info.classifiers?.some((c) => c.includes("Development Status :: 7 - Inactive"));
  return {
    ...empty,
    exists: true,
    latestVersion: doc.info.version,
    license: (doc.info.license_expression || doc.info.license || "").split("\n")[0].slice(0, 60) || null,
    weeklyDownloads: stats?.data?.last_week ?? null,
    firstRelease: times[0] ?? null,
    lastRelease: times[times.length - 1] ?? null,
    releases: Object.keys(doc.releases).length,
    deprecated: inactive ? "Marked inactive by its maintainers" : null,
    repository: repo,
  };
}

export async function packageTrust(ecosystem: "npm" | "PyPI", name: string): Promise<TrustReport> {
  const facts = ecosystem === "npm" ? await npmTrust(name) : await pypiTrust(name);
  // Malware reports can exist for names that were removed from the registry, so OSV is asked either way.
  const ids = (await osvIds(ecosystem, name, facts.latestVersion)) ?? [];
  const malwareReports = ids.filter((id) => id.startsWith("MAL-"));
  const base = { ...facts, knownVulnerabilities: facts.exists ? ids.length - malwareReports.length : null, malwareReports };
  const typosquatOf = typosquat(ecosystem, name);
  const reasons: string[] = [];
  let risk = 0;
  if (malwareReports.length) {
    reasons.push(`Reported as malicious (${malwareReports.slice(0, 3).join(", ")})`);
    risk += 3;
  }
  if (!base.exists) {
    reasons.push("No package by this name exists; an agent installing it would fail, or install a squatter's package if one appears later");
    risk += 2;
  }
  if (typosquatOf) {
    reasons.push(`Name is one edit away from the popular package "${typosquatOf}"`);
    risk += 2;
  }
  if (base.installScripts.length) {
    reasons.push(`Runs code on install (${base.installScripts.join(", ")})`);
    risk += 1;
  }
  if (base.deprecated) {
    reasons.push(`Deprecated: ${base.deprecated.slice(0, 160)}`);
    risk += 1;
  }
  const age = base.firstRelease && base.firstRelease !== "over a year ago" ? daysSince(base.firstRelease) : null;
  if (age !== null && age < 30) {
    reasons.push(`First published ${age} days ago`);
    risk += 1;
  }
  if (base.weeklyDownloads !== null && base.weeklyDownloads < 100 && base.exists) {
    reasons.push(`Only ${base.weeklyDownloads} downloads last week`);
    risk += 1;
  }
  if (base.knownVulnerabilities) {
    reasons.push(`${base.knownVulnerabilities} known vulnerabilities in the latest version`);
    risk += 1;
  }
  if (base.exists && !base.repository) {
    reasons.push("No source repository linked");
    risk += 0.5;
  }
  if (base.exists && !base.license) reasons.push("No license declared");
  if (!reasons.length) reasons.push("Established package: widely downloaded, linked source, no install scripts and no known vulnerabilities in the latest version");
  return { ...base, typosquatOf, verdict: risk >= 2 ? "risky" : risk >= 1 ? "caution" : "trusted", reasons };
}
