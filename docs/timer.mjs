export const ranges = { workMin: 16, workMax: 35, restMin: 3, restMax: 8 };

const emptyTotals = () => ({ work: 0, rest: 0 });
const idle = () => ({ phase: "work", mode: "idle" });

export function initialState() {
  return { timer: idle(), totals: emptyTotals(), projectOpen: false, completedProjects: [], events: [] };
}

function log(state, type, at, phase, details, uuid) {
  const event = { type, at, phase, ...details };
  const { timer } = state;
  if (type === "start" || type === "resume") {
    event.id = uuid();
    event.run = { left: timer.left, planned: timer.planned };
    state = { ...state, timer: { ...timer, runId: event.id } };
  }
  return { ...state, events: [...(state.events ?? []), event] };
}

export function remaining(timer, now) {
  if (timer.mode === "paused") return timer.left;
  if (timer.mode !== "running") return 0;
  return Math.min(timer.left, timer.until - now);
}

function record(state, now) {
  const { timer } = state;
  if (timer.mode !== "running") return state;
  const elapsed = timer.left - remaining(timer, now);
  return { ...state, totals: { ...state.totals, [timer.phase]: state.totals[timer.phase] + elapsed } };
}

function stopDetails(timer, now) {
  if (timer.mode !== "running" || !timer.runId) return {};
  return { ends: timer.runId, spent: timer.left - remaining(timer, now) };
}

function completeInterval(state, type, now) {
  const { timer } = state;
  if (timer.mode !== "running" && timer.mode !== "paused") return state;
  const roll = state.events?.findLast(({ type }) => type === "roll");
  const planned = timer.planned ?? (roll?.phase === timer.phase ? roll.left : undefined);
  const details = Number.isFinite(planned)
    ? { planned, actual: planned - remaining(timer, now) }
    : undefined;
  return log(record(state, now), type, now, timer.phase, { ...details, ...stopDetails(timer, now) });
}

// Keep the storage format stable: overtime is a running timer with expired set.
const running = {
  primary: "pause", pause: "pause", "project-switch": "pause",
  self: "pause", external: "pause", finish: "finish"
};
const transitions = {
  idle: {},
  running: { ...running, elapsed: "expire" },
  overtime: running,
  paused: { primary: "resume", finish: "finish" }
};

export function timerState(timer) {
  return timer.mode === "running" && timer.expired ? "overtime" : timer.mode;
}

// One set of guards for the command handler and both interfaces.
export function timerTransition(timer, action) {
  if (action === "roll-work" || action === "roll-rest") {
    return canRoll(timer, action.slice(5)) ? "roll" : null;
  }
  if ((action === "self" || action === "external") && timer.phase !== "work") return null;
  const row = transitions[timerState(timer)];
  return row && Object.hasOwn(row, action) ? row[action] : null;
}

export function advance(state, now) {
  const { timer } = state;
  if (!timerTransition(timer, "elapsed") || remaining(timer, now) > 0) return state;
  return log({ ...state, timer: { ...timer, expired: true } }, "elapsed", timer.until, timer.phase);
}

export function displayedTotals(state, now) {
  return record(state, now).totals;
}

export function canRoll(timer, phase) {
  return timer.phase !== phase || timer.mode === "idle" || Boolean(timer.canReroll);
}

export function updateRanges(state, previous, next) {
  const { timer } = state;
  const { phase } = timer;
  if (timer.mode !== "running" && timer.mode !== "paused") return state;
  if (timer.canReroll) return state;
  if (previous[phase + "Min"] === next[phase + "Min"] && previous[phase + "Max"] === next[phase + "Max"]) return state;
  return { ...state, timer: { ...timer, canReroll: true } };
}

export function change(state, action, now, settings = ranges, random = Math.random, uuid = () => crypto.randomUUID()) {
  const { timer } = state;
  const operation = action === "project" ? "project" : timerTransition(timer, action);
  switch (operation) {
    case "roll": {
      const phase = action === "roll-work" ? "work" : "rest";
      const min = settings[phase + "Min"];
      const max = settings[phase + "Max"];
      const left = (min + Math.floor(random() * (max - min + 1))) * 60_000;
      const next = completeInterval(state, timer.phase === phase ? "reroll" : "switch", now);
      const rolled = log(next, "roll", now, phase, { left });
      const started = { ...rolled, projectOpen: true, timer: { phase, mode: "running", left, planned: left, until: now + left } };
      return log(started, "start", now, phase, undefined, uuid);
    }
    case "resume": {
      const { phase, left, expired, canReroll } = timer;
      const next = { ...state, projectOpen: true, timer: { phase, mode: "running", left, planned: timer.planned, until: now + left, expired, canReroll } };
      return log(next, "resume", now, phase, undefined, uuid);
    }
    case "pause":
      if (action === "primary") action = "pause";
      return log({
        ...record(state, now),
        timer: { ...timer, mode: "paused", left: remaining(timer, now), reason: action }
      }, action, now, timer.phase, stopDetails(timer, now));
    case "finish": {
      const next = completeInterval(state, "finish", now);
      if (next === state) return state;
      return { ...next, timer: { mode: "idle", phase: timer.phase === "work" ? "rest" : "work" } };
    }
    case "project": {
      if (!state.projectOpen) return state;
      const completed = completeInterval(state, "project", now);
      const { totals, events } = completed === state ? log(state, "project", now) : completed;
      return {
        ...initialState(),
        completedProjects: [...state.completedProjects, { ...totals, events }]
      };
    }
    default:
      return state;
  }
}
