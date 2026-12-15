import { advance, change, ranges } from "./timer.mjs";
import { loadWorkspace, quickId } from "./projects.mjs";
import { changes, restore, upgradeTimers } from "./sync.mjs";

// The journal and archive already live in records. Keep only device state beside them.
export function accountSnapshot(records, local) {
  const { activeId, projects } = local.workspace;
  return {
    records,
    local: {
      settings: local.settings,
      workspace: {
        activeId,
        projects: projects.map(({ id, profileId, state }) => ({ id, profileId, state: { timer: state.timer } }))
      }
    }
  };
}

export function createBackup(local, now = Date.now()) {
  const { workspace, profiles, defaultRanges, settings } = structuredClone(local);
  upgradeTimers(workspace);
  for (const project of workspace.projects) {
    if (project.state.timer.mode === "running") {
      project.state = change(advance(project.state, now), "pause", now);
    }
  }
  return JSON.stringify({
    format: "pomorollo", version: 1, savedAt: now,
    data: { workspace, profiles, defaultRanges, settings: { volume: settings.volume, sound: settings.sound ?? true } }
  }, null, 2);
}

function check(valid) {
  if (!valid) throw new Error("Invalid Pomorollo backup");
}

function checkRanges(value) {
  for (const phase of ["work", "rest"]) {
    const min = value[phase + "Min"];
    const max = value[phase + "Max"];
    check(Number.isInteger(min) && Number.isInteger(max) && min >= 1 && min <= max && max <= 240);
  }
}

function checkId(id, ids) {
  check(typeof id === "string" && /^[a-zA-Z0-9_-]{1,120}$/.test(id) && !ids.has(id));
  ids.add(id);
}

function checkTime(value) {
  check(Number.isSafeInteger(value) && value >= 0);
}

function checkName(value) {
  check(typeof value === "string" && value.trim() && value.length <= 60);
}

const eventTypes = new Set(["roll", "start", "resume", "pause", "project-switch", "self",
  "external", "elapsed", "switch", "reroll", "finish", "remote-close", "project"]);

function checkJournal(totals, events = [], ids) {
  checkTime(totals.work);
  checkTime(totals.rest);
  check(Array.isArray(events));
  const runs = new Set();
  for (const event of events) {
    check(eventTypes.has(event.type) && Number.isFinite(new Date(event.at).getTime()));
    checkTime(event.at);
    if (event.id !== undefined) checkId(event.id, ids);
    if (event.phase !== undefined) check(["work", "rest"].includes(event.phase));
    if (event.run) {
      check(event.id && event.phase && Number.isSafeInteger(event.run.left));
      runs.add(event.id);
    }
    if (event.left !== undefined) check(Number.isSafeInteger(event.left));
    if (event.actual !== undefined) checkTime(event.actual);
    if (event.planned !== undefined) checkTime(event.planned);
  }
  for (const event of events) {
    if (event.ends !== undefined) {
      check(runs.delete(event.ends));
      checkTime(event.spent);
    }
  }
}

export function parseBackup(text) {
  const { format, version, savedAt, data } = JSON.parse(text);
  check(format === "pomorollo" && version === 1);
  checkTime(savedAt);
  check(Number.isFinite(new Date(savedAt).getTime()));
  const { workspace, profiles, defaultRanges, settings } = data;
  checkRanges(defaultRanges);
  checkTime(settings.volume);
  check(settings.volume <= 100 && Array.isArray(profiles));
  check(settings.sound === undefined || typeof settings.sound === "boolean");
  const profileIds = new Set();
  for (const profile of profiles) {
    checkId(profile.id, profileIds);
    checkName(profile.name);
    checkRanges(profile.ranges);
  }
  const projects = new Set();
  const events = new Set();
  check(Array.isArray(workspace.projects) && Array.isArray(workspace.archive));
  for (const { id, name, profileId, state } of workspace.projects) {
    checkId(id, projects);
    checkName(name);
    check(!profileId || profileIds.has(profileId));
    checkJournal(state.totals, state.events, events);
    const { timer } = state;
    check(["work", "rest"].includes(timer.phase) && ["idle", "paused"].includes(timer.mode));
    if (timer.mode === "paused") check(Number.isSafeInteger(timer.left));
  }
  check(projects.has(quickId) && projects.has(workspace.activeId));
  for (const archived of workspace.archive) {
    if (archived.id !== undefined) checkId(archived.id, projects);
    if (archived.name !== undefined) checkName(archived.name);
    checkJournal(archived, archived.events, events);
  }
  return { savedAt, data: { workspace, profiles, defaultRanges, settings: { volume: settings.volume, sound: settings.sound ?? true } } };
}

export function restoreBackup(data, current) {
  const empty = { workspace: loadWorkspace(), profiles: [], defaultRanges: ranges };
  const records = changes(empty, data, {});
  const local = { ...restore(records, data), settings: data.settings };
  const patch = {};
  for (const id of Object.keys(current)) {
    if (!Object.hasOwn(records, id)) patch[id] = null;
  }
  for (const [id, value] of Object.entries(records)) {
    if (JSON.stringify(value) !== JSON.stringify(current[id])) patch[id] = value;
  }
  return { records, local, patch };
}
