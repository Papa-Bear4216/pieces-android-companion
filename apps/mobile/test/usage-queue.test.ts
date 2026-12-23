import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

const store = new Map<string, string>();
const localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => { store.set(key, value); },
  removeItem: (key: string) => { store.delete(key); },
};
// Capacitor's web Preferences plugin reads window.localStorage.
Object.assign(globalThis, { window: Object.assign(globalThis, {}) });
Object.defineProperty(globalThis, "localStorage", { value: localStorage, configurable: true });

const { clearSentEvents, peekQueue, recordEvent } = await import("../src/lib/usage.ts");
const view = (screen: "setup" | "status" | "recent" | "ask") =>
  ({ type: "screen_view", screen, timestamp: "2026-09-24T00:00:00Z" }) as const;

beforeEach(() => store.clear());

test("events recorded at the same moment are all kept", async () => {
  await Promise.all([recordEvent(view("setup")), recordEvent(view("status")), recordEvent(view("ask"))]);
  assert.equal((await peekQueue()).length, 3);
});

test("clearing sent events keeps one recorded while the send was running", async () => {
  await recordEvent(view("setup"));
  const sent = await peekQueue();
  await recordEvent(view("ask"));
  await clearSentEvents(sent);
  assert.deepEqual((await peekQueue()).map((event) => "screen" in event && event.screen), ["ask"]);
});

test("a full queue that drops its oldest event does not lose unsent ones", async () => {
  for (let i = 0; i < 500; i++) await recordEvent(view("setup"));
  const sent = await peekQueue();
  await recordEvent(view("ask"));
  await clearSentEvents(sent);
  assert.equal((await peekQueue()).length, 1);
});
