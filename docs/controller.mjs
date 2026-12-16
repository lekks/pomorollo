import { advance, timerState, timerTransition, change, displayedTotals, ranges, remaining, updateRanges } from "./timer.mjs";
import { activeState, addProject, finishProject, loadWorkspace, quickId, renameProject, selectProject, updateActive } from "./projects.mjs";
import { gameTransition } from "./game.mjs";

function actions({ timer, projectOpen }, activeId) {
  const available = { project: activeId !== quickId || projectOpen };
  for (const action of ["roll-work", "roll-rest", "primary", "finish", "self", "external"]) {
    available[action] = Boolean(timerTransition(timer, action));
  }
  return Object.freeze(available);
}

function profileRanges(data, id) {
  return data.profiles.find(profile => profile.id === id)?.ranges ?? data.defaultRanges;
}

function applyProfile(project, id, data) {
  const before = profileRanges(data, project.profileId);
  const state = updateRanges(project.state, before, profileRanges(data, id));
  return { ...project, profileId: id, state };
}

function editRanges(data, id, values) {
  const before = profileRanges(data, id);
  const next = { ...before };
  for (const phase of ["work", "rest"]) {
    const min = values[phase + "Min"];
    const max = values[phase + "Max"];
    if (Number.isInteger(min) && Number.isInteger(max) && min >= 1 && min <= max && max <= 240) {
      next[phase + "Min"] = min;
      next[phase + "Max"] = max;
    }
  }
  if (Object.keys(ranges).every(key => next[key] === before[key])) return data;
  const projects = data.workspace.projects.map(project => (project.profileId ?? "") === id
    ? { ...project, state: updateRanges(project.state, before, next) } : project);
  return {
    ...data, workspace: { ...data.workspace, projects },
    defaultRanges: id ? data.defaultRanges : next,
    profiles: id ? data.profiles.map(p => p.id === id ? { ...p, ranges: next } : p) : data.profiles
  };
}

function normalize(stored) {
  return {
    workspace: loadWorkspace(stored), profiles: stored?.profiles ?? [],
    defaultRanges: stored?.defaultRanges ?? ranges,
    settings: { volume: stored?.settings?.volume ?? 40, sound: stored?.settings?.sound ?? true }
  };
}

export function createController(stored, {
  clock = Date.now, random = Math.random, uuid = () => crypto.randomUUID(),
  save = () => {}, signal = () => {}
} = {}) {
  let data = normalize(stored);
  const listeners = new Set();
  const events = new Map();
  let base;
  let state;

  function refresh(command) {
    state = activeState(data.workspace);
    const { projects, activeId, archive } = data.workspace;
    const profileId = projects.find(p => p.id === activeId).profileId ?? "";
    const game = gameTransition(data.workspace, state.timer, base?.game.mode, command);
    base = Object.freeze({
      activeId, profileId, timer: Object.freeze({ ...state.timer }), timerState: timerState(state.timer),
      projects: Object.freeze(projects.map(({ id, name }) => Object.freeze({ id, name }))),
      profiles: Object.freeze(data.profiles.map(({ id, name }) => Object.freeze({ id, name }))),
      ranges: Object.freeze({ ...profileRanges(data, profileId) }),
      settings: Object.freeze({ ...data.settings }), allowed: actions(state, activeId),
      lastEvent: state.events?.at(-1)?.type, lastPhase: state.events?.at(-1)?.phase,
      lastProject: archive.length ? Object.freeze({ work: archive.at(-1).work, rest: archive.at(-1).rest }) : null,
      game: game.state
    });
    return game.effect;
  }
  refresh();

  function view(now) {
    return Object.freeze({ ...base, left: remaining(state.timer, now), totals: Object.freeze(displayedTotals(state, now)) });
  }

  function publish(now, cause) {
    const snapshot = view(now);
    for (const listener of listeners) listener(snapshot, cause);
  }

  function synchronize(now, announce) {
    const next = advance(state, now);
    if (next === state) return;
    data = { ...data, workspace: updateActive(data.workspace, next) };
    refresh();
    save(data);
    if (announce) signal(next.timer.phase);
  }

  function tick(announce = true) {
    const now = clock();
    synchronize(now, announce);
    publish(now, "tick");
  }

  function emit(type, payload) {
    const event = Object.freeze({ type, ...payload });
    for (const listener of events.get(type) ?? []) listener(event);
  }

  function dispatch({ type, id, name, value }) {
    const now = clock();
    synchronize(now, true);
    const { workspace, profiles, settings } = data;
    const { activeId, profileId } = base;
    let next = data;
    let updated = workspace;
    let roll;
    if (Object.hasOwn(base.allowed, type)) {
      if (!base.allowed[type]) return false;
      if (type === "project") updated = finishProject(workspace, now);
      else {
        const result = change(state, type, now, base.ranges, random, uuid);
        updated = updateActive(workspace, result);
        if (type.startsWith("roll-")) {
          const phase = result.timer.phase;
          roll = { phase, min: base.ranges[phase + "Min"], max: base.ranges[phase + "Max"],
            minutes: result.timer.planned / 60000 };
        }
      }
    } else switch (type) {
      case "select-project":
        if (id === activeId || !workspace.projects.some(p => p.id === id)) return false;
        updated = selectProject(workspace, id, now);
        break;
      case "add-project":
      case "rename-project":
        if (!name?.trim()) return false;
        if (type === "rename-project" && (id !== activeId || id === quickId)) return false;
        updated = type === "add-project" ? addProject(workspace, uuid(), name.trim(), now)
          : renameProject(workspace, id, name.trim());
        break;
      case "delete-archive":
        if (!Number.isInteger(id) || !workspace.archive[id]) return false;
        updated = { ...workspace, archive: workspace.archive.filter((_, i) => i !== id) };
        break;
      case "add-profile":
      case "select-profile": {
        if (type === "add-profile") {
          if (!name?.trim() || profiles.some(p => p.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase())) return false;
          id = uuid();
          next = { ...data, profiles: [...profiles, { id, name: name.trim(), ranges: base.ranges }] };
        } else if (id !== "" && !profiles.some(p => p.id === id)) return false;
        updated = { ...workspace, projects: workspace.projects.map(p => p.id === activeId ? applyProfile(p, id, next) : p) };
        break;
      }
      case "remove-profile":
        if (!profileId) return false;
        next = { ...data, profiles: profiles.filter(p => p.id !== profileId) };
        updated = { ...workspace, projects: workspace.projects.map(p => p.profileId === profileId ? applyProfile(p, "", data) : p) };
        break;
      case "ranges":
        next = editRanges(data, profileId, value);
        break;
      case "volume":
      case "sound":
        if (type === "volume" ? !Number.isFinite(value) || value < 0 || value > 100 : typeof value !== "boolean") return false;
        next = { ...data, settings: { ...settings, [type]: value } };
        break;
      default: return false;
    }
    if (updated !== workspace) next = { ...next, workspace: updated };
    if (next === data) return false;
    data = next;
    const effect = refresh(type);
    save(data);
    publish(now, type);
    if (effect) emit(effect);
    if (roll) emit("dice.rolled", roll);
    return true;
  }

  return {
    dispatch, tick,
    // Only the shell and storage adapters receive the underlying journal.
    snapshot: () => data,
    restore(saved) {
      data = normalize(saved);
      refresh();
      const now = clock();
      synchronize(now, true);
      publish(now, "restore");
    },
    getState: () => view(clock()),
    subscribe(listener) {
      listener(view(clock()), "init");
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    on(type, listener) {
      if (!events.has(type)) events.set(type, new Set());
      const set = events.get(type);
      set.add(listener);
      return () => set.delete(listener);
    }
  };
}
