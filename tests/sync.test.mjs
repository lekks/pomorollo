import { test } from "node:test";
import assert from "node:assert/strict";
import { activeState, finishProject, loadWorkspace, updateActive } from "../docs/projects.mjs";
import { advance, change, ranges } from "../docs/timer.mjs";
import { changes, merge, restore } from "../docs/sync.mjs";

const empty = () => ({ workspace: loadWorkspace(), profiles: [], defaultRanges: ranges });

function act(data, action, at) {
  const state = advance(activeState(data.workspace), at);
  const next = change(state, action, at, ranges, () => 0);
  return { ...data, workspace: updateActive(data.workspace, next) };
}

test("Two offline devices can replay writes and keep local timers", () => {
  const home = act(empty(), "roll-work", 0);
  const paused = act(home, "primary", 1000);
  const office = act(act(empty(), "roll-rest", 1500), "finish", 3500);
  const first = changes(empty(), paused, {}, "home");
  const second = changes(empty(), office, {}, "office");
  const records = merge(merge(first, second), first);
  const combined = restore(records, paused);
  const state = activeState(combined.workspace);
  assert.equal(state.timer.mode, "paused");
  assert.deepEqual(state.totals, { work: 1000, rest: 2000 });
  assert.equal(state.events.length, 6);
  assert.equal(activeState(restore(records, office).workspace).timer.mode, "idle");
  const finished = act(act(combined, "primary", 4000), "finish", 964000);
  const result = activeState(finished.workspace);
  assert.equal(result.events.at(-1).actual, 961000);
  assert.equal(result.events.at(-1).planned, 960000);
  assert.equal(result.events.at(-2).type, "elapsed");
  assert.deepEqual(result.totals, { work: 961000, rest: 2000 });
});

test("Quick archive moves events and time once and supports deletion", () => {
  const work = act(empty(), "roll-work", 0);
  const records = changes(empty(), work, {}, "home");
  const done = { ...work, workspace: finishProject(work.workspace, 1000) };
  const closed = merge(records, changes(work, done, records, "home"));
  const restored = restore(closed, empty());
  assert.equal(restored.workspace.archive[0].events.length, 3);
  assert.equal(restored.workspace.archive[0].work, 1000);
  assert.equal(activeState(restored.workspace).totals.work, 0);
  assert.deepEqual(merge(closed, changes(restored, empty(), closed, "office")), {});
});

test("Legacy archives without events preserve totals", () => {
  const data = empty();
  data.workspace.archive.push({ work: 3000, rest: 1000 });
  const result = restore(changes(empty(), data, {}, "home"), empty());
  assert.equal(result.workspace.archive[0].work, 3000);
  assert.equal(result.workspace.archive[0].rest, 1000);
});
