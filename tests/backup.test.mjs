import { test } from "node:test";
import assert from "node:assert/strict";
import { accountSnapshot, createBackup, parseBackup, restoreBackup } from "../docs/backup.mjs";
import { activeState, loadWorkspace, updateActive } from "../docs/projects.mjs";
import { merge, restore } from "../docs/sync.mjs";
import { change, ranges } from "../docs/timer.mjs";

function example() {
  const workspace = loadWorkspace();
  workspace.archive.push({ work: 4000, rest: 3000 });
  workspace.projects[0].profileId = "easy";
  const running = change(activeState(workspace), "roll-work", 0, ranges, () => 0);
  return {
    workspace: updateActive(workspace, running),
    profiles: [{ id: "easy", name: "Лёгкий", ranges }],
    defaultRanges: ranges,
    settings: { volume: 0, sound: false },
    account: { email: "private@example.com" }
  };
}

test("Backup freezes overdue time without pausing the original or exporting account details", () => {
  const original = example();
  const text = createBackup(original, 965000);
  const { data } = parseBackup(text);
  assert.equal(activeState(original.workspace).timer.mode, "running");
  assert.equal(activeState(data.workspace).timer.left, -5000);
  assert.equal(activeState(data.workspace).timer.mode, "paused");
  assert.equal(activeState(data.workspace).totals.work, 965000);
  assert.equal(data.settings.volume, 0);
  assert.equal(data.settings.sound, false);
  assert(!text.includes("private@example.com"));
});

test("Replacement removes stale records and replay keeps a single copy of each interval", () => {
  const { data } = parseBackup(createBackup(example(), 5000));
  const old = { "project-stale": { name: "Старый" } };
  const { records, patch, local } = restoreBackup(data, old);
  assert.deepEqual(merge(merge(old, patch), patch), records);
  const snapshot = accountSnapshot(records, local);
  assert(!JSON.stringify(snapshot.local).includes("events"));
  assert.equal(snapshot.local.workspace.archive, undefined);
  const reloaded = restore(snapshot.records, { ...data, workspace: snapshot.local.workspace });
  assert.equal(activeState(reloaded.workspace).totals.work, 5000);
  assert.equal(activeState(reloaded.workspace).events.length, 3);
  assert.equal(reloaded.workspace.archive[0].rest, 3000);
  assert.equal(reloaded.workspace.projects[0].profileId, "easy");
});

test("Older backups without a sound flag keep sound enabled", () => {
  const copy = JSON.parse(createBackup(example(), 1000));
  delete copy.data.settings.sound;
  const { data } = parseBackup(JSON.stringify(copy));
  assert.equal(data.settings.sound, true);
});

test("Invalid and incompatible files are rejected before restore", () => {
  const raw = createBackup(example(), 1000);
  for (const corrupt of [
    copy => copy.version++,
    copy => copy.data.workspace.activeId = "missing",
    copy => copy.data.profiles[0].ranges.workMax = -1,
    copy => copy.data.workspace.projects[0].state.events[0].at = "bad",
    copy => copy.data.workspace.projects.push(copy.data.workspace.projects[0]),
    copy => copy.data.workspace.archive[0].work = -10,
    copy => copy.data.settings.sound = "yes"
  ]) {
    const copy = JSON.parse(raw);
    corrupt(copy);
    assert.throws(() => parseBackup(JSON.stringify(copy)));
  }
  assert.throws(() => parseBackup(raw.slice(0, -2)));
});
