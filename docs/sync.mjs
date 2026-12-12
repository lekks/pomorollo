import { loadWorkspace, quickId } from "./projects.mjs";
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

// A device owns only its contribution to the totals. Replaying a write is safe.
export function changes(before, after, records, device) {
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
    if (!old || old.name !== group.name || old.profileId !== group.profileId || old.archived !== group.archived) {
      patch["project-" + id] = metadata;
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
    for (const [index, event] of (events ?? []).entries()) {
      if (event === previous[index]) continue;
      event.id ??= uuid();
      patch["event-" + event.id] = { project: id, index, event };
    }
    const work = totals.work - (old?.totals.work ?? 0);
    const rest = totals.rest - (old?.totals.rest ?? 0);
    if (work || rest) {
      const key = "time-" + id + "-" + device;
      const base = records[key] ?? { work: 0, rest: 0 };
      patch[key] = { project: id, work: base.work + work, rest: base.rest + rest };
    }
  }
  for (const id of oldGroups.keys()) {
    patch["project-" + id] = null;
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

export function restore(records, local) {
  const workspace = loadWorkspace();
  const profiles = [];
  const projects = new Map([[quickId, workspace.projects[0]]]);
  const journals = new Map();
  const defaultRanges = records.defaults ?? ranges;
  for (const [key, value] of Object.entries(records)) {
    if (key.startsWith("profile-")) profiles.push(value);
    if (key.startsWith("project-")) {
      const id = key.slice(8);
      projects.set(id, { id, ...value, state: initialState() });
    }
    if (value.project) {
      if (!journals.has(value.project)) journals.set(value.project, []);
      journals.get(value.project).push(value);
    }
  }
  workspace.projects = [];
  for (const project of projects.values()) {
    const { id, name, state, archived } = project;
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
    if (archived) {
      workspace.archive.push({ id, name, ...state.totals, events: state.events });
      continue;
    }
    if (!profiles.some(profile => profile.id === project.profileId)) project.profileId = "";
    if (prior) {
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
