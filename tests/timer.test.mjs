import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { initialState, change, advance, remaining, displayedTotals, updateRanges, ranges } from '../docs/timer.mjs';
import { loadWorkspace, activeState, updateActive, addProject, selectProject, finishProject } from '../docs/projects.mjs';
globalThis.crypto ??= webcrypto;
const minute = 60_000;
const roll = (state, phase, now = 0, random = () => 0, settings = ranges) => change(state, `roll-${phase}`, now, settings, random);

test('rolls both inclusive boundaries and fixed ranges independently', () => {
  for (const [phase, min, max] of [['work',16,35], ['rest',3,8]]) {
    assert.equal(roll(initialState(), phase).timer.left, min * minute);
    assert.equal(roll(initialState(), phase, 0, () => 0.999999).timer.left, max * minute);
    const fixed = { ...ranges, [`${phase}Min`]: 7, [`${phase}Max`]: 7 };
    assert.equal(roll(initialState(), phase, 0, () => 0.5, fixed).timer.left, 7 * minute);
  }
});

test('pause and resume count actual time, excluding pause and including overtime', () => {
  let s = roll(initialState(), 'work');
  s = change(s, 'pause', 2 * minute);
  assert.equal(s.totals.work, 2 * minute);
  s = change(s, 'primary', 10 * minute);
  assert.equal(remaining(s.timer, 26 * minute), -2 * minute);
  s = change(s, 'finish', 26 * minute);
  assert.equal(s.totals.work, 18 * minute);
  assert.equal(s.events.at(-1).actual, 18 * minute);
  assert.equal(s.totals.rest, 0);
});

test('zero expires once and continues below zero', () => {
  let s = roll(initialState(), 'work');
  assert.equal(advance(s, 16 * minute - 1), s);
  s = advance(s, 16 * minute);
  assert.equal(s.events.at(-1).type, 'elapsed');
  assert.equal(advance(s, 17 * minute), s);
  assert.equal(remaining(s.timer, 17 * minute), -minute);
});

test('early phase switch and permitted reroll record separate totals', () => {
  let s = roll(initialState(), 'work');
  assert.equal(roll(s, 'work', minute), s);
  s = roll(s, 'rest', 2 * minute);
  assert.equal(s.totals.work, 2 * minute);
  s = updateRanges(s, ranges, { ...ranges, restMin: 4 });
  s = roll(s, 'rest', 3 * minute);
  assert.equal(s.totals.rest, minute);
  assert.equal(s.events.filter(e => e.type === 'reroll').length, 1);
  assert.equal(displayedTotals(s, 4 * minute).rest, 2 * minute);
});

test('backward clock movement cannot create negative elapsed time', () => {
  let s = roll(initialState(), 'work', 10 * minute);
  assert.equal(remaining(s.timer, 9 * minute), 16 * minute);
  assert.equal(displayedTotals(s, 9 * minute).work, 0);
  s = change(s, 'pause', 9 * minute);
  assert.equal(s.totals.work, 0);
});

test('workspace recovery and project switching preserve and archive elapsed time', () => {
  let w = loadWorkspace();
  w = updateActive(w, roll(activeState(w), 'work'));
  w = addProject(w, 'p', 'Project', 2 * minute);
  assert.equal(w.projects[0].state.timer.reason, 'project-switch');
  w = updateActive(w, roll(activeState(w), 'rest', 2 * minute));
  w = finishProject(w, 3 * minute);
  assert.equal(w.archive.at(-1).rest, minute);
  w = selectProject(w, 'quick', 4 * minute);
  const restored = loadWorkspace({ workspace: JSON.parse(JSON.stringify(w)) });
  assert.equal(activeState(restored).totals.work, 2 * minute);
  assert.equal(activeState(restored).timer.mode, 'paused');
});
