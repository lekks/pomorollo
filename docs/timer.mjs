export const ranges = { workMin: 16, workMax: 35, restMin: 3, restMax: 8 };

const emptyTotals = () => ({ work: 0, rest: 0 });
const idle = () => ({ phase: "work", mode: "idle" });

export function initialState() {
  return { timer: idle(), totals: emptyTotals(), projectOpen: false, completedProjects: [] };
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
  return timer.mode === "running" && remaining(timer, now) === 0 ? endInterval(state, now) : state;
}

export function displayedTotals(state, now) {
  return record(state, now).totals;
}

export function change(state, action, now, settings = ranges, random = Math.random) {
  const { timer } = state;
  switch (action) {
    case "roll": {
      if (timer.mode !== "idle") return state;
      const { phase } = timer;
      const min = settings[phase + "Min"];
      const max = settings[phase + "Max"];
      const left = (min + Math.floor(random() * (max - min + 1))) * 60_000;
      return { ...state, timer: { phase, mode: "ready", left } };
    }
    case "primary": {
      if (timer.mode === "running") return change(state, "pause", now);
      if (timer.mode !== "ready" && timer.mode !== "paused") return state;
      const { phase, left } = timer;
      return { ...state, projectOpen: true, timer: { phase, mode: "running", left, until: now + left } };
    }
    case "pause":
    case "self":
    case "external":
      if (timer.mode !== "running" || (timer.phase !== "work" && action !== "pause")) return state;
      return {
        ...record(state, now),
        timer: { phase: timer.phase, mode: "paused", left: remaining(timer, now), reason: action }
      };
    case "finish":
      if (timer.phase !== "work" || (timer.mode !== "running" && timer.mode !== "paused")) return state;
      return endInterval(state, now);
    case "switch-phase":
      return endInterval(state, now);
    case "project":
      if (!state.projectOpen) return state;
      return {
        ...initialState(),
        completedProjects: [...state.completedProjects, record(state, now).totals]
      };
    default:
      return state;
  }
}
