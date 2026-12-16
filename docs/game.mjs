// The game consumes accepted timer commands. Its durable inputs are the timer
// and totals, so restoring a project never needs to replay encounters.
const work = {
  primary: "interrupted", self: "interrupted", external: "interrupted",
  finish: "camp", "roll-rest": "resting", "roll-work": "exploring"
};
const rest = { primary: "restPaused", finish: "camp", "roll-work": "exploring", "roll-rest": "resting" };
const transitions = {
  camp: { "roll-work": "exploring", "roll-rest": "resting" },
  exploring: work,
  interrupted: { ...work, primary: "exploring" },
  resting: rest,
  restPaused: { ...rest, primary: "resting" }
};

function recover(timer) {
  if (timer.mode === "idle") return "camp";
  if (timer.mode === "paused") return timer.phase === "work" ? "interrupted" : "restPaused";
  return timer.phase === "work" ? "exploring" : "resting";
}

export function gameTransition({ projects, archive }, timer, previous, command) {
  const target = transitions[previous]?.[command];
  const mode = target ?? recover(timer);
  const leavingWork = previous === "exploring" || previous === "interrupted";
  const effect = leavingWork && (target === "camp" || target === "resting") ? "battle" : null;
  const closed = archive.reduce((sum, item) => sum + item.work, 0);
  const workMs = projects.reduce((sum, item) => sum + item.state.totals.work, closed);
  return { state: Object.freeze({ mode, workMs }), effect };
}
