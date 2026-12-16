import { test } from "node:test";
import assert from "node:assert/strict";
import { createController } from "../docs/controller.mjs";

function setup(stored, start = 0) {
  let now = start;
  let id = 0;
  const trace = [];
  const app = createController(stored, {
    clock: () => now, uuid: () => String(++id), random: () => 0,
    save: () => trace.push("save"), signal: phase => trace.push("signal:" + phase)
  });
  const send = (type, options) => app.dispatch({ type, ...options });
  return { app, send, trace, at: ms => { now = ms; } };
}

test("a roll is saved and published before the effect, with no replay on subscribe", () => {
  const { app, send, trace } = setup();
  const off = app.subscribe(({ timer }) => trace.push(timer.mode));
  app.on("dice.rolled", event => trace.push(event));
  assert.ok(send("roll-work"));
  assert.equal(app.getState().timer.runId, "1");
  assert.equal(send("roll-work"), false);
  off();
  app.subscribe(view => trace.push(view.left));
  assert.deepEqual(trace, ["idle", "save", "running",
    { type: "dice.rolled", phase: "work", min: 16, max: 35, minutes: 16 }, 960000]);
  assert.throws(() => { app.getState().timer.mode = "idle"; }, TypeError);
  assert.throws(() => { app.getState().projects[0].name = "changed"; }, TypeError);
});

test("late tick, reload and pause at the deadline do not duplicate signals", () => {
  const { app, send, at, trace } = setup();
  send("roll-work");
  const restored = setup(structuredClone(app.snapshot()), 961000);
  restored.app.tick(false);
  restored.app.tick();
  assert.deepEqual(restored.trace, ["save"]);
  assert.equal(restored.app.getState().left, -1000);
  at(960000);
  send("external");
  send("primary");
  at(970000);
  app.tick();
  assert.deepEqual(trace.filter(entry => entry.startsWith("signal")), ["signal:work"]);
  assert.equal(app.getState().left, -10000);
});

test("game time comes from accounted work across projects without duplicate effects on restore", () => {
  const { app, send, at } = setup();
  let battles = 0;
  const off = app.on("battle", () => battles++);
  send("roll-work");
  at(30000);
  send("self");
  assert.equal(app.getState().game.workMs, 30000);
  assert.equal(battles, 0);
  at(50000);
  send("primary");
  at(60000);
  send("roll-rest");
  assert.equal(battles, 1);
  at(90000);
  send("finish");
  send("project");
  assert.equal(app.getState().game.workMs, 40000);
  send("add-project", { name: "Test" });
  send("roll-work");
  at(100000);
  send("finish");
  assert.equal(battles, 2);
  send("project");
  app.restore(structuredClone(app.snapshot()));
  assert.equal(battles, 2);
  assert.equal(app.getState().game.workMs, 50000);
  off();
  send("roll-work");
  send("finish");
  assert.equal(battles, 2);
  send("delete-archive", { id: 0 });
  assert.equal(app.getState().game.workMs, 10000);
});

test("shared profiles apply valid phases, allow reroll and preserve independent default settings", () => {
  const { app, send } = setup();
  send("add-profile", { name: "Shared" });
  const id = app.getState().profileId;
  assert.equal(send("add-profile", { name: "shared" }), false);
  send("roll-work");
  send("add-project", { name: "Two" });
  send("select-profile", { id });
  send("ranges", { value: { workMin: 12, workMax: 12, restMin: 241, restMax: 242 } });
  assert.equal(app.getState().ranges.restMin, 3);
  send("select-project", { id: "quick" });
  assert.ok(app.getState().allowed["roll-work"]);
  send("roll-work");
  assert.equal(app.getState().left, 720000);
  send("remove-profile");
  assert.equal(app.getState().profileId, "");
  assert.equal(app.getState().ranges.workMin, 16);
  assert.ok(app.getState().allowed["roll-work"]);
});
