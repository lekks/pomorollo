export const ranges = { workMin: 16, workMax: 35, restMin: 3, restMax: 8 };

const emptyTotals = () => ({ work: 0, rest: 0 });
const idle = () => ({ phase: "work", mode: "idle" });

export function initialState() {
  return { timer: idle(), totals: emptyTotals(), projectOpen: false, completedProjects: [], events: [] };
}

function log(state, type, at, phase, left) {
  return { ...state, events: [...(state.events ?? []), { type, at, phase, left }] };
}

export function remaining(timer, now) {
  if (timer.mode === "paused" || timer.mode === "ready") return timer.left;
  if (timer.mode !== "running") return 0;
  return Math.max(0, Math.min(timer.left, timer.until - now));
}

function record(state, now) {
  const { timer } = state;
  if (timer.mode !== "running") return state;
  const elapsed = timer.left - remaining(timer, now);
  return { ...state, totals: { ...state.totals, [timer.phase]: state.totals[timer.phase] + elapsed } };
}

function endInterval(state, now) {
  return {
    ...record(state, now),
    timer: { mode: "idle", phase: state.timer.phase === "work" ? "rest" : "work" }
  };
}

export function advance(state, now) {
  const { timer } = state;
  if (timer.mode !== "running" || remaining(timer, now) !== 0) return state;
  return log(endInterval(state, now), "elapsed", timer.until, timer.phase);
}

export function displayedTotals(state, now) {
  return record(state, now).totals;
}

export function canRoll(timer, phase) {
  return timer.phase !== phase || timer.mode === "idle" || (timer.mode === "ready" && timer.canReroll);
}

export function updateRanges(state, previous, next) {
  const { timer } = state;
  const { phase } = timer;
  if (timer.mode !== "ready") return state;
  if (previous[phase + "Min"] === next[phase + "Min"] && previous[phase + "Max"] === next[phase + "Max"]) return state;
  return { ...state, timer: { ...timer, canReroll: true } };
}

export function change(state, action, now, settings = ranges, random = Math.random) {
  const { timer } = state;
  switch (action) {
    case "roll-work":
    case "roll-rest": {
      const phase = action === "roll-work" ? "work" : "rest";
      if (!canRoll(timer, phase)) return state;
      const min = settings[phase + "Min"];
      const max = settings[phase + "Max"];
      const left = (min + Math.floor(random() * (max - min + 1))) * 60_000;
      let next = record(state, now);
      if (timer.mode === "running" || timer.mode === "paused") {
        next = log(next, "switch", now, timer.phase);
      }
      return log({ ...next, timer: { phase, mode: "ready", left } }, "roll", now, phase, left);
    }
    case "primary": {
      if (timer.mode === "running") return change(state, "pause", now);
      if (timer.mode !== "ready" && timer.mode !== "paused") return state;
      const { phase, left } = timer;
      const next = { ...state, projectOpen: true, timer: { phase, mode: "running", left, until: now + left } };
      return log(next, timer.mode === "paused" ? "resume" : "start", now, phase);
    }
    case "pause":
    case "project-switch":
    case "self":
    case "external":
      if (timer.mode !== "running" || (timer.phase !== "work" && (action === "self" || action === "external"))) return state;
      return log({
        ...record(state, now),
        timer: { phase: timer.phase, mode: "paused", left: remaining(timer, now), reason: action }
      }, action, now, timer.phase);
    case "finish":
      if (timer.phase !== "work" || (timer.mode !== "running" && timer.mode !== "paused")) return state;
      return log(endInterval(state, now), "finish", now, timer.phase);
    case "project": {
      if (!state.projectOpen) return state;
      const { totals, events } = log(record(state, now), "project", now);
      return {
        ...initialState(),
        completedProjects: [...state.completedProjects, { ...totals, events }]
      };
    }
    default:
      return state;
  }
}
