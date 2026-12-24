import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SeedQueue } from "../src/seed-queue.js";

async function setup(respond: (body: string) => Promise<number>) {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", async () => {
      res.writeHead(await respond(body), { "Content-Type": "application/json" });
      res.end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const path = join(await mkdtemp(join(tmpdir(), "seed-queue-")), "queue.jsonl");
  const queue = new SeedQueue(path, `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  const titles = async () =>
    (await readFile(path, "utf-8")).split("\n").filter(Boolean).map((line) => JSON.parse(line).title as string);
  return { queue, titles, close: () => server.close() };
}

test("an item queued while a drain is running is kept", async () => {
  let queue!: SeedQueue;
  let added = false;
  const env = await setup(async () => {
    if (!added) {
      added = true;
      await queue.enqueue("late body", "late");
    }
    return 200;
  });
  queue = env.queue;
  try {
    await queue.enqueue("first body", "first");
    const result = await queue.drain();
    assert.equal(result.succeeded, 1);
    assert.equal(result.remaining, 1);
    assert.deepEqual(await env.titles(), ["late"]);
  } finally {
    env.close();
  }
});

test("items that fail stay queued in order, and concurrent writes are not lost", async () => {
  const env = await setup(async () => 500);
  try {
    await Promise.all(Array.from({ length: 20 }, (_, i) => env.queue.enqueue(`body ${i}`, `t${i}`)));
    const before = await env.titles();
    assert.equal(before.length, 20);
    assert.deepEqual(await env.queue.drain(), { succeeded: 0, remaining: 20, dropped: 0 });
    assert.deepEqual(await env.titles(), before);
  } finally {
    env.close();
  }
});
