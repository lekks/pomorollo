import { loadWorkspace, quickId, selectProject } from "./projects.mjs";
import { initialState, ranges, updateRanges } from "./timer.mjs";

const uuid = () => crypto.randomUUID();

function groups(workspace) {
  return [
    ...workspace.projects.map(({ id, name, profileId, state }) => ({
      id, name, profileId: profileId ?? "", events: state.events, totals: state.totals
    })),
    ...workspace.archive.map(({ id, name, events, work, rest }) => ({
      id, name, events, totals: { work, rest }, archived: true
    }))
  ];
}

function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// Each project has one local timer slot. A shared quick slot can be occupied
// on both sides, in which case the guest workspace must stay intact.
export function importGuest(account, guest, records, now) {
  const projects = new Map(account.workspace.projects.map(project => [project.id, project]));
  for (const project of guest.workspace.projects) {
    const saved = projects.get(project.id);
    if (saved && project.state.timer.mode === "idle") continue;
    if (saved && saved.state.timer.mode !== "idle") return null;
    projects.set(project.id, project);
  }
  upgradeTimers(guest.workspace);
  const empty = { workspace: loadWorkspace(), profiles: [], defaultRanges: ranges };
  const patch = changes(empty, guest, {});
  const combined = merge(records, patch);
  const workspace = { ...account.workspace, projects: [...projects.values()] };
  const local = restore(combined, {
    ...account, workspace, profiles: [...account.profiles, ...guest.profiles]
  });
  const running = workspace.projects.find(project => project.state.timer.mode === "running");
  const guestActive = guest.workspace.projects.find(project => project.id === guest.workspace.activeId);
  if (guestActive.state.timer.mode === "running") {
    const switched = selectProject(local.workspace, guestActive.id, now);
    const next = { ...local, workspace: switched };
    Object.assign(patch, changes(local, next, combined));
    return { patch, next };
  }
  if (!running) local.workspace.activeId = guestActive.id;
  return { patch, next: local };
}

// Only the device that owns a pre-upgrade timer knows which start is still open.
export function upgradeTimers(workspace) {
  const patch = {};
  for (const { id, state } of workspace.projects) {
    const { timer, events } = state;
    if (timer.mode !== "running" || timer.runId || !events) continue;
    const index = events.findLastIndex(event =>
      (event.type === "start" || event.type === "resume") &&
      event.phase === timer.phase && event.at === timer.until - timer.left
    );
    if (index < 0) continue;
    const event = events[index];
    event.id ??= uuid();
    timer.runId = event.id;
    timer.planned ??= events.slice(0, index).findLast(item =>
      item.type === "roll" && item.phase === timer.phase
    )?.left;
    event.run = { left: timer.left, planned: timer.planned };
    patch["event-" + event.id] = { project: id, index, event };
  }
  return patch;
}

// A completed run carries its own elapsed time. Only older data needs a separate balance.
export function changes(before, after, records) {
  const patch = {};
  const oldGroups = new Map(groups(before.workspace).map(group => [group.id, group]));
  const oldProfiles = new Map(before.profiles.map(profile => [profile.id, profile]));
  if (!same(before.defaultRanges, after.defaultRanges)) patch.defaults = after.defaultRanges;
  for (const profile of after.profiles) {
    if (!same(oldProfiles.get(profile.id), profile)) patch["profile-" + profile.id] = profile;
    oldProfiles.delete(profile.id);
  }
  for (const id of oldProfiles.keys()) patch["profile-" + id] = null;

  for (const archive of after.workspace.archive) archive.id ??= uuid();
  for (const group of groups(after.workspace)) {
    const { id, events, totals, ...metadata } = group;
    const old = oldGroups.get(id);
    oldGroups.delete(id);
    // A delayed edit cannot create a project or change its archived state.
    if (!old || old.archived !== group.archived) {
      patch["project-" + id] = metadata;
      if (group.archived && old) patch["edit-" + id] = null;
    } else if (old.name !== group.name || old.profileId !== group.profileId) {
      patch["edit-" + id] = { name: group.name, profileId: group.profileId };
    }
    const previous = old?.events ?? [];
    // Closing a quick session moves its journal to a new archive ID.
    const reset = id === quickId && old && !events?.length && previous.length > 0;
    if (reset) {
      for (const [key, value] of Object.entries(records)) {
        if (value.project === id) patch[key] = null;
      }
      continue;
    }
    const balance = {
      work: totals.work - (old?.totals.work ?? 0),
      rest: totals.rest - (old?.totals.rest ?? 0)
    };
    for (const [index, event] of (events ?? []).entries()) {
      if (event === previous[index]) continue;
      event.id ??= uuid();
      if (event.ends) balance[event.phase] -= event.spent;
      patch["event-" + event.id] = { project: id, index, event };
    }
    if (balance.work || balance.rest) {
      const key = events?.at(-1)?.id ?? id;
      patch["time-" + key] = { project: id, ...balance };
    }
  }
  for (const id of oldGroups.keys()) {
    patch["project-" + id] = null;
    patch["edit-" + id] = null;
    for (const [key, value] of Object.entries(records)) {
      if (value.project === id && !Object.hasOwn(patch, key)) patch[key] = null;
    }
  }
  return patch;
}

export function merge(records, patch) {
  const next = { ...records };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete next[key];
    else next[key] = value;
  }
  return next;
}

// An archive can arrive before the device running the timer reconnects.
// Rebuild its missing stop from the project close time on every device.
function accountForRuns(state, archived) {
  const close = archived && state.events.find(event => event.type === "project");
  const stops = new Map();
  for (const event of state.events) {
    if (event.ends && !stops.has(event.ends)) stops.set(event.ends, event);
  }
  const events = [];
  for (const event of state.events) {
    if (event.ends && stops.get(event.ends) !== event) continue;
    events.push(event);
    if (!event.run) continue;
    const stop = stops.get(event.id);
    if (stop && (!close || stop.at <= close.at)) {
      state.totals[event.phase] += stop.spent;
    } else if (close) {
      const spent = Math.max(0, close.at - event.at);
      state.totals[event.phase] += spent;
      const { planned, left } = event.run;
      events.push({
        type: "remote-close", at: close.at, phase: event.phase, planned,
        actual: Number.isFinite(planned) ? planned - left + spent : undefined,
        id: "closed-" + event.id, ends: event.id, spent
      });
    }
  }
  state.events = events;
  if (close) {
    state.events = events.filter(event => !event.ends || event.at <= close.at)
      .sort((a, b) => a.at - b.at || Number(a.type === "project") - Number(b.type === "project"));
  }
}

export function restore(records, local) {
  const workspace = loadWorkspace();
  const profiles = [];
  const projects = new Map([[quickId, { ...workspace.projects[0], ...records["edit-" + quickId] }]]);
  const journals = new Map();
  const defaultRanges = records.defaults ?? ranges;
  for (const [key, value] of Object.entries(records)) {
    if (key.startsWith("profile-")) profiles.push(value);
    if (key.startsWith("project-")) {
      const id = key.slice(8);
      const edit = value.archived ? undefined : records["edit-" + id];
      projects.set(id, { id, ...value, ...edit, state: initialState() });
    }
    if (value.project) {
      if (!journals.has(value.project)) journals.set(value.project, []);
      journals.get(value.project).push(value);
    }
  }
  workspace.projects = [];
  for (const project of projects.values()) {
    const { id, name, state } = project;
    const prior = local.workspace.projects.find(item => item.id === id);
    const entries = journals.get(id) ?? [];
    entries.sort((a, b) => (a.event?.at ?? 0) - (b.event?.at ?? 0) || a.index - b.index);
    for (const entry of entries) {
      if (entry.event) state.events.push(entry.event);
      else {
        state.totals.work += entry.work;
        state.totals.rest += entry.rest;
      }
    }
    // Older clients could queue a full project document when only its name changed.
    const archived = project.archived || (id !== quickId && state.events.some(event => event.type === "project"));
    accountForRuns(state, archived);
    if (archived) {
      workspace.archive.push({ id, name, ...state.totals, events: state.events });
      continue;
    }
    if (!profiles.some(profile => profile.id === project.profileId)) project.profileId = "";
    const runId = prior?.state.timer.runId;
    const moved = runId && records["event-" + runId]?.project !== id;
    const stopped = runId && state.events.some(event => event.ends === runId);
    if (prior && !moved && !(stopped && prior.state.timer.mode === "running")) {
      state.timer = prior.state.timer;
      const previous = local.profiles.find(p => p.id === prior.profileId)?.ranges ?? local.defaultRanges;
      const next = profiles.find(p => p.id === project.profileId)?.ranges ?? defaultRanges;
      state.timer = updateRanges(state, previous, next).timer;
    }
    state.projectOpen = state.events.length > 0 || state.timer.mode !== "idle";
    workspace.projects.push(project);
  }
  if (workspace.projects.some(project => project.id === local.workspace.activeId)) {
    workspace.activeId = local.workspace.activeId;
  }
  workspace.archive.sort((a, b) => (a.events.at(-1)?.at ?? 0) - (b.events.at(-1)?.at ?? 0));
  return { workspace, profiles, defaultRanges };
}
