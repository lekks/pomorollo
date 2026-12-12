import { test } from "node:test";
import assert from "node:assert/strict";
import { activeState, addProject, finishProject, loadWorkspace, renameProject, updateActive } from "../docs/projects.mjs";
import { advance, change, ranges } from "../docs/timer.mjs";
import { changes, importGuest, merge, restore, upgradeTimers } from "../docs/sync.mjs";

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
  const first = changes(empty(), paused, {});
  const second = changes(empty(), office, {});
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
  const records = changes(empty(), work, {});
  const done = { ...work, workspace: finishProject(work.workspace, 1000) };
  const closed = merge(records, changes(work, done, records));
  const restored = restore(closed, empty());
  assert.equal(restored.workspace.archive[0].events.length, 3);
  assert.equal(restored.workspace.archive[0].work, 1000);
  assert.equal(activeState(restored.workspace).totals.work, 0);
  assert.deepEqual(merge(closed, changes(restored, empty(), closed)), {});
});

test("Legacy archives without events preserve totals", () => {
  const data = empty();
  data.workspace.archive.push({ work: 3000, rest: 1000 });
  const result = restore(changes(empty(), data, {}), empty());
  assert.equal(result.workspace.archive[0].work, 3000);
  assert.equal(result.workspace.archive[0].rest, 1000);
});

function named() {
  return { ...empty(), workspace: addProject(loadWorkspace(), "p", "Дом", 0) };
}

function closeFromAnotherDevice(records, at, id = "p") {
  const office = restore(records, empty());
  office.workspace.activeId = id;
  const closed = { ...office, workspace: finishProject(office.workspace, at) };
  return merge(records, changes(office, closed, records));
}

test("Remote closure accounts for a running timer on both devices, even after replay", () => {
  const home = act(named(), "roll-work", 0);
  const closed = closeFromAnotherDevice(changes(empty(), home, {}), 50000);
  for (const local of [home, empty(), restore(closed, home)]) {
    const { workspace } = restore(closed, local);
    assert.equal(workspace.archive[0].work, 50000);
    assert.equal(workspace.archive[0].events.at(-2).actual, 50000);
    assert.equal(activeState(workspace).timer.mode, "idle");
  }
  const lateFinish = changes(home, act(home, "finish", 80000), closed);
  assert.equal(restore(merge(closed, lateFinish), home).workspace.archive[0].work, 50000);
});

test("Remote close excludes pauses and credits overtime after a resume", () => {
  const paused = act(act(named(), "roll-rest", 0), "primary", 10000);
  const records = changes(empty(), paused, {});
  const closed = closeFromAnotherDevice(records, 20000);
  assert.equal(restore(closed, paused).workspace.archive[0].rest, 10000);
  const resumed = act(paused, "primary", 30000);
  const updated = merge(records, changes(paused, resumed, records));
  const result = restore(closeFromAnotherDevice(updated, 220000), resumed);
  assert.equal(result.workspace.archive[0].rest, 200000);
  assert.equal(result.workspace.archive[0].events.at(-2).actual, 200000);
});

test("Delayed edits cannot reopen an archived or deleted project", () => {
  const home = named();
  const records = changes(empty(), home, {});
  const renamed = { ...home, workspace: renameProject(home.workspace, "p", "Офис") };
  const edit = changes(home, renamed, records);
  assert.equal(restore(merge(records, edit), home).workspace.projects[1].name, "Офис");
  const closed = closeFromAnotherDevice(records, 5000);
  const archive = restore(merge(closed, edit), empty());
  assert.equal(archive.workspace.archive.length, 1);
  assert.equal(archive.workspace.projects.length, 1);
  const deleted = merge(closed, changes(archive, empty(), closed));
  assert.deepEqual(restore(merge(deleted, edit), empty()).workspace.projects.map(p => p.id), ["quick"]);
});

test("Independent tabs add both intervals even if the device and start time match", () => {
  const first = changes(empty(), act(act(empty(), "roll-work", 0), "finish", 1000), {});
  const second = changes(empty(), act(act(empty(), "roll-work", 0), "finish", 2000), {});
  for (const records of [merge(first, second), merge(second, first), merge(merge(first, second), first)]) {
    const state = activeState(restore(records, empty()).workspace);
    assert.equal(state.totals.work, 3000);
    assert.equal(state.events.filter(event => event.type === "finish").length, 2);
  }
});

test("Closing a shared quick session clears the original device timer", () => {
  const home = act(empty(), "roll-work", 0);
  const closed = closeFromAnotherDevice(changes(empty(), home, {}), 50000, "quick");
  const { workspace } = restore(closed, home);
  assert.equal(activeState(workspace).timer.mode, "idle");
  assert.equal(workspace.archive[0].work, 50000);
});

test("Old time records accumulate alongside new runs", () => {
  const old = { "time-quick-device": { project: "quick", work: 4000, rest: 1000 } };
  const local = restore(old, empty());
  const next = act(act(local, "roll-work", 8000), "finish", 11000);
  const records = merge(old, changes(local, next, old));
  assert.deepEqual(activeState(restore(records, next).workspace).totals, { work: 7000, rest: 1000 });
});

test("Upgrade an already running legacy interval once and retain previous time", () => {
  const local = named();
  const state = local.workspace.projects.find(p => p.id === "p").state;
  state.events = [
    { type: "roll", phase: "work", at: 0, left: 60000 },
    { type: "start", phase: "work", at: 0 },
    { type: "pause", phase: "work", at: 5000 },
    { type: "resume", phase: "work", at: 8000 }
  ];
  state.totals.work = 5000;
  state.timer = { mode: "running", phase: "work", until: 63000, left: 55000 };
  const old = changes(empty(), local, {});
  const patch = upgradeTimers(local.workspace);
  assert.equal(Object.keys(patch).length, 1);
  assert.deepEqual(upgradeTimers(local.workspace), {});
  const closed = closeFromAnotherDevice(merge(old, patch), 11000);
  const archive = restore(closed, empty()).workspace.archive[0];
  assert.equal(archive.work, 8000);
  assert.equal(archive.events.at(-2).actual, 8000);
});

test("An old pending whole-document rename cannot hide project closure", () => {
  const home = named();
  const records = changes(empty(), home, {});
  const closed = closeFromAnotherDevice(records, 5000);
  const stale = { "project-p": { name: "Офис", profileId: "" } };
  const { workspace } = restore(merge(closed, stale), home);
  assert.equal(workspace.archive.length, 1);
  assert.equal(workspace.projects.length, 1);
});

test("Guest import keeps a running account timer when the guest is idle", () => {
  const account = act(named(), "roll-work", 0);
  const records = changes(empty(), account, {});
  const guest = act(act(empty(), "roll-rest", 100), "finish", 500);
  const { next, patch } = importGuest(account, guest, records, 1000);
  assert.deepEqual(activeState(next.workspace).timer, activeState(account.workspace).timer);
  const reloaded = restore(merge(records, patch), next);
  assert.equal(reloaded.workspace.projects[0].state.totals.rest, 400);
  assert.equal(activeState(reloaded.workspace).timer.mode, "running");
});

test("An incoming running guest timer pauses the previous project and saves its elapsed time", () => {
  const account = act(named(), "roll-work", 0);
  const records = changes(empty(), account, {});
  const guest = act(empty(), "roll-rest", 100);
  const { next, patch } = importGuest(account, guest, records, 1500);
  const { workspace } = restore(merge(records, patch), next);
  assert.deepEqual(activeState(workspace).timer, activeState(guest.workspace).timer);
  const saved = workspace.projects.find(p => p.id === "p");
  assert.equal(saved.state.timer.mode, "paused");
  assert.equal(saved.state.totals.work, 1500);
});

test("Two unfinished quick timers defer import without changing either workspace", () => {
  const account = act(act(empty(), "roll-work", 0), "primary", 100);
  const records = changes(empty(), account, {});
  const guest = act(empty(), "roll-rest", 200);
  const original = JSON.stringify([account, guest, records]);
  assert.equal(importGuest(account, guest, records, 500), null);
  assert.equal(JSON.stringify([account, guest, records]), original);
});
