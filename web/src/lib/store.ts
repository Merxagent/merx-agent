// Small JSON document store on the server's disk. Each document is one JSON file under DATA_DIR. Falls back to
// process memory when DATA_DIR is not set, which is what tests and local runs use.
// Writes are conditional (ETag = content hash) and serialized per document, so concurrent updates never lose data.
// This assumes one Node.js process owns DATA_DIR, which is how a Hostinger Node.js app runs.

import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const memory = new Map<string, { body: string; etag: number }>();
let memoryEtag = 0;

const dataDir = () => process.env.DATA_DIR?.trim() || "";

/** Every document lives under this prefix, so records from another chain in the same DATA_DIR are never read. */
export const NAMESPACE = "robinhood/";

interface Entry<T> {
  value: T;
  etag: string;
}

const hash = (body: string) => createHash("sha256").update(body).digest("hex");

/** Maps a document path to its file, refusing any path that would leave DATA_DIR (ids come from requests). */
function fileFor(doc: string) {
  const root = path.resolve(dataDir(), NAMESPACE);
  const file = path.resolve(root, doc);
  if (!file.startsWith(root + path.sep)) throw new Error(`invalid document path: ${doc}`);
  return file;
}

async function readFileDoc(doc: string): Promise<string | null> {
  try {
    return await readFile(fileFor(doc), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

/** Reads a document. Returns null when it does not exist; throws on storage errors so callers never overwrite blindly. */
export async function readDoc<T>(path: string): Promise<Entry<T> | null> {
  if (!dataDir()) {
    const m = memory.get(path);
    return m ? { value: JSON.parse(m.body) as T, etag: String(m.etag) } : null;
  }
  const text = await readFileDoc(path);
  return text === null ? null : { value: JSON.parse(text) as T, etag: hash(text) };
}

export async function readJson<T>(path: string, fallback: T): Promise<T> {
  try {
    return (await readDoc<T>(path))?.value ?? fallback;
  } catch {
    return fallback;
  }
}

// One write at a time per document, so the ETag check and the write cannot interleave.
const locks = new Map<string, Promise<unknown>>();
function withLock<R>(key: string, fn: () => Promise<R>): Promise<R> {
  const run = (locks.get(key) ?? Promise.resolve()).catch(() => {}).then(fn);
  locks.set(key, run);
  run.finally(() => {
    if (locks.get(key) === run) locks.delete(key);
  }).catch(() => {});
  return run;
}

async function write(doc: string, body: string, etag: string | null) {
  if (!dataDir()) {
    const m = memory.get(doc);
    if ((etag === null && m) || (etag !== null && (!m || String(m.etag) !== etag))) throw new Conflict();
    memory.set(doc, { body, etag: ++memoryEtag });
    return;
  }
  const file = fileFor(doc);
  await withLock(file, async () => {
    const current = await readFileDoc(doc);
    if ((etag === null && current !== null) || (etag !== null && (current === null || hash(current) !== etag))) {
      throw new Conflict();
    }
    await mkdir(path.dirname(file), { recursive: true });
    // Write to a temporary file first and rename it over the document, so a crash never leaves half a file.
    const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
    await writeFile(tmp, body, "utf8");
    await replaceFile(tmp, file);
  });
}

// On Windows a rename over a file that a reader has open fails for a moment (EPERM/EBUSY); Linux never does this.
async function replaceFile(from: string, to: string) {
  for (let i = 0; ; i++) {
    try {
      return await rename(from, to);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (i >= 20 || (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")) throw e;
      await new Promise((r) => setTimeout(r, 10 + i * 10));
    }
  }
}

class Conflict extends Error {}

const isConflict = (e: unknown) => e instanceof Conflict;

/**
 * Read-modify-write with optimistic concurrency. `change` gets the current value (or the fallback when missing)
 * and returns the new value, or null to leave the document untouched.
 */
export async function updateDoc<T>(path: string, fallback: T, change: (current: T) => T | null, attempts = 6): Promise<T> {
  for (let i = 0; i < attempts; i++) {
    try {
      // A read can also hit a conflict while another writer is mid-update, so both steps retry.
      const current = await readDoc<T>(path);
      const next = change(current ? current.value : structuredClone(fallback));
      if (next === null) return current ? current.value : fallback;
      await write(path, JSON.stringify(next), current ? current.etag : null);
      return next;
    } catch (e) {
      if (!isConflict(e)) throw e;
      await new Promise((r) => setTimeout(r, 50 + Math.random() * 150 * (i + 1)));
    }
  }
  throw new Error("The store is busy; please try again.");
}

/** Test helper: forget everything kept in memory. */
export function resetMemoryStore() {
  memory.clear();
}
