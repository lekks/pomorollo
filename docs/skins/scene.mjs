// The destination follows the game immediately. The screen may briefly be
// playing a transition on the way there. Nothing here writes back to the game.
export function createSceneMachine(enter) {
  let destination;
  let scene;
  let project;
  let pendingRest = false;
  let revision = 0;
  let cancel;

  function move(next) {
    const current = ++revision;
    cancel?.();
    scene = next;
    cancel = enter(next, () => {
      if (revision !== current) return;
      if (scene === "combat") move("victory");
      else if (scene === "victory" && pendingRest) {
        pendingRest = false;
        move("rollingRest");
      } else skip();
    });
  }

  function skip() {
    pendingRest = false;
    if (scene !== destination) move(destination);
  }

  function sync({ activeId, game }, cause) {
    const changed = project !== activeId || destination !== game.mode;
    project = activeId;
    destination = game.mode;
    // A user may start a break while the preceding finish animation is playing.
    if (cause === "roll-rest" && (scene === "combat" || scene === "victory")) return;
    if (changed || cause === "restore" || cause === "project") skip();
  }

  function battle() {
    pendingRest = false;
    move("combat");
  }

  function roll({ phase }) {
    if (phase === "rest" && (scene === "combat" || scene === "victory")) {
      pendingRest = true;
      return;
    }
    pendingRest = false;
    move(phase === "work" ? "rollingWork" : "rollingRest");
  }

  function dispose() {
    revision++;
    cancel?.();
  }

  return { sync, battle, roll, skip, dispose };
}
