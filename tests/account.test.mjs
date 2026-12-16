import { test } from "node:test";
import assert from "node:assert/strict";
import { createController } from "../docs/controller.mjs";
import { merge } from "../docs/sync.mjs";

test("account transfer, archive and reconnect preserve time without replaying effects", async t => {
  const values = {};
  const globals = {
    location: new URL("http://localhost/?emulator"),
    window: new EventTarget(),
    navigator: { onLine: true },
    localStorage: {
      getItem: key => values[key] ?? null,
      setItem: (key, value) => { values[key] = value; },
      removeItem: key => { delete values[key]; }
    }
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }

  const account = await import("../docs/account-service.mjs");
  const user = { id: "demo", email: "demo@example.com" };
  let now = Date.now();
  const app = createController(null, { save: account.saveLocal, clock: () => now });
  let login, receive;
  let records = {};
  let effects = 0;
  app.on("dice.rolled", () => effects++);
  account.startSession(app.snapshot(), app.restore, {
    confirm: () => true, close() {}, tell() {}, changed() {}, alert: assert.fail
  });
  account.observe({
    observeAccount: callback => { login = callback; },
    subscribe(id, callback) {
      receive = callback;
      receive(records);
      return () => {};
    },
    async write(id, patch) { records = merge(records, patch); }
  });
  app.dispatch({ type: "roll-work" });
  now += 45000;
  app.dispatch({ type: "primary" });
  login(user);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.getState().timer.mode, "paused");
  assert.equal(app.getState().game.workMs, 45000);
  app.dispatch({ type: "project" });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(account.hasPending(), false);
  receive(records);
  login(null);
  assert.equal(app.getState().game.workMs, 0);
  login(user);
  assert.equal(app.snapshot().workspace.archive.length, 1);
  assert.equal(app.getState().game.workMs, 45000);
  assert.equal(effects, 1);
});
