import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readJson, resetMemoryStore, updateDoc } from "./store.ts";

describe("document store (memory mode)", () => {
  it("creates, updates and reads documents", async () => {
    resetMemoryStore();
    assert.deepEqual(await readJson("a.json", { n: 0 }), { n: 0 });
    await updateDoc("a.json", { n: 0 }, (c) => ({ n: c.n + 1 }));
    await updateDoc("a.json", { n: 0 }, (c) => ({ n: c.n + 1 }));
    assert.deepEqual(await readJson("a.json", { n: 0 }), { n: 2 });
  });

  it("never loses an update when writers race", async () => {
    resetMemoryStore();
    await Promise.all(Array.from({ length: 20 }, () => updateDoc("count.json", { n: 0 }, (c) => ({ n: c.n + 1 }), 50)));
    assert.equal((await readJson("count.json", { n: 0 })).n, 20);
  });

  it("leaves the document untouched when the change returns null", async () => {
    resetMemoryStore();
    await updateDoc("b.json", { v: 1 }, () => ({ v: 5 }));
    await updateDoc("b.json", { v: 1 }, () => null);
    assert.deepEqual(await readJson("b.json", { v: 0 }), { v: 5 });
  });
});

describe("document store (file mode)", () => {
  it("persists documents on disk, keeps racing writers safe and refuses paths outside DATA_DIR", async () => {
    const { mkdtemp, readFile, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = await mkdtemp(join(tmpdir(), "store-test-"));
    process.env.DATA_DIR = dir;
    try {
      await Promise.all(Array.from({ length: 20 }, () => updateDoc("sales/count.json", { n: 0 }, (c) => ({ n: c.n + 1 }), 50)));
      assert.equal((await readJson("sales/count.json", { n: 0 })).n, 20);
      assert.deepEqual(JSON.parse(await readFile(join(dir, "robinhood", "sales", "count.json"), "utf8")), { n: 20 });
      await assert.rejects(updateDoc("../escape.json", { n: 0 }, () => ({ n: 1 })), /invalid document path/);
      assert.deepEqual(await readJson("../../escape.json", { n: 7 }), { n: 7 });
    } finally {
      delete process.env.DATA_DIR;
      await rm(dir, { recursive: true, force: true });
    }
  });
});
