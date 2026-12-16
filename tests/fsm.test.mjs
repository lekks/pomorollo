import { test } from "node:test";
import assert from "node:assert/strict";
import { createController } from "../docs/controller.mjs";
import { createSceneMachine } from "../docs/skins/scene.mjs";

function setup() {
  let now = 0;
  const app = createController(null, { clock: () => now, random: () => 0 });
  const history = [];
  let done;
  const scenes = createSceneMachine((name, finish) => {
    history.push(name);
    done = finish;
  });
  app.subscribe(scenes.sync);
  app.on("battle", scenes.battle);
  app.on("dice.rolled", scenes.roll);
  return {
    app, scenes, history, send: type => app.dispatch({ type }),
    at: ms => { now = ms; app.tick(); },
    finish: () => done(), callback: () => done
  };
}

test("the break runs during combat, then victory, then the roll", () => {
  const { app, send, finish, history, at } = setup();
  send("roll-work");
  finish();
  at(15000);
  send("roll-rest");
  at(16000);
  assert.equal(app.getState().left, 179000);
  assert.equal(app.getState().game.mode, "resting");
  assert.equal(history.at(-1), "combat");
  finish();
  finish();
  finish();
  assert.deepEqual(history.slice(-4), ["combat", "victory", "rollingRest", "resting"]);
  assert.equal(app.getState().game.workMs, 15000);
});

test("finish alone returns to camp, a break requested during victory queues one roll", () => {
  const { send, finish, history } = setup();
  send("roll-work");
  send("finish");
  finish();
  finish();
  assert.equal(history.at(-1), "camp");
  send("roll-work");
  send("finish");
  finish();
  send("roll-rest");
  assert.equal(history.at(-1), "victory");
  finish();
  finish();
  assert.deepEqual(history.slice(-4), ["combat", "victory", "rollingRest", "resting"]);
});

test("skip, pause, project switch, restore and disposal invalidate outstanding callbacks", () => {
  for (const action of ["skip", "pause", "project", "restore", "dispose"]) {
    const { app, scenes, send, history, callback } = setup();
    send("roll-work");
    send("roll-rest");
    const stale = callback();
    if (action === "pause") send("primary");
    if (action === "skip") scenes.skip();
    if (action === "project") app.dispatch({ type: "add-project", name: "Test" });
    if (action === "restore") app.restore(app.snapshot());
    if (action === "dispose") scenes.dispose();
    const before = history.slice();
    stale();
    assert.deepEqual(history, before);
    assert.equal(history.at(-1), { pause: "restPaused", skip: "resting", project: "camp",
      restore: "resting", dispose: "combat" }[action]);
  }
});

test("overtime survives interruption and resume, with no battle at zero", () => {
  const { app, send, at, finish, history } = setup();
  send("roll-work");
  finish();
  at(960000);
  assert.equal(app.getState().timerState, "overtime");
  assert.equal(history.at(-1), "exploring");
  send("external");
  assert.equal(app.getState().timerState, "paused");
  assert.equal(history.at(-1), "interrupted");
  send("primary");
  assert.equal(app.getState().timerState, "overtime");
  assert.equal(history.at(-1), "exploring");
  send("self");
  send("finish");
  assert.equal(history.at(-1), "combat");
  assert.equal(history.filter(scene => scene === "combat").length, 1);
});
