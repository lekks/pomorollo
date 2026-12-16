import { duration } from "../format.mjs";

export default {
  id: "classic", name: "Classic", apiVersion: 1,
  mount(container, app, signal) {
    container.append(document.getElementById("classic-template").content.cloneNode(true));
    const get = id => container.querySelector("#" + id);
    const status = get("status");
    for (const type of Object.keys(app.getState().allowed)) {
      get(type).addEventListener("click", () => app.dispatch({ type }), { signal });
    }
    app.subscribe(render);

    function render({ timer, left, totals, lastProject, allowed, lastEvent, lastPhase }) {
      const work = timer.phase === "work";
      const running = timer.mode === "running";
      const paused = timer.mode === "paused";
      const idle = timer.mode === "idle";
      const phase = work ? "Работа" : "Отдых";
      const clock = idle ? "—:—" : duration(Math.ceil(left / 1000) * 1000);
      let heading = phase;
      if (idle) {
        heading = "Выбери интервал";
        if (lastEvent === "finish" || lastEvent === "elapsed") {
          heading = lastPhase === "work" ? "Работа завершена" : "Отдых завершён";
        }
      } else if (paused) {
        heading = { self: "Отвлёкся сам", external: "Тебя отвлекли" }[timer.reason] ?? phase + " · пауза";
      }
      get("phase").textContent = heading;
      get("clock").textContent = clock;
      for (const [id, enabled] of Object.entries(allowed)) get(id).disabled = !enabled;
      get("primary").textContent = paused ? "Продолжить" : "Пауза";
      get("finish").textContent = idle || work ? "Закончить работу" : "Закончить отдых";

      let message = "Брось кубик на работу или отдых.";
      if (running) message = left <= 0 ? "Время вышло. Таймер продолжает отсчёт." : work ? "Работа идёт." : "Отдых идёт.";
      if (paused) {
        message = {
          self: "Убери то, что отвлекло, и нажми «Продолжить».",
          external: "Когда снова сможешь работать, нажми «Продолжить».",
          pause: "Продолжи с того же места, когда будешь готов.",
          "project-switch": "Таймер на паузе. Нажми «Продолжить», когда будешь готов."
        }[timer.reason];
      }
      if (status.textContent !== message) status.textContent = message;

      get("stats").textContent = "Всего поработали " + duration(totals.work) + " · отдохнули " + duration(totals.rest);
      const last = get("last-project");
      last.hidden = !lastProject;
      if (lastProject) {
        last.textContent = "Предыдущий проект завершён. Работа " + duration(lastProject.work)
          + " · отдых " + duration(lastProject.rest);
      }
    }
  }
};
