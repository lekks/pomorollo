import { createSceneMachine } from "./scene.mjs";
import { duration } from "../format.mjs";

const css = new URL("./dice.css", import.meta.url).href;

// Only static, local artwork goes into the template. User data is rendered as text.
const landscape = `
<svg viewBox="0 0 600 148" aria-hidden="true" class="quest-scene" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="dusk" x2="0" y2="1">
      <stop stop-color="#181a32"/><stop offset=".62" stop-color="#755579"/><stop offset="1" stop-color="#ffad71"/>
    </linearGradient>
    <radialGradient id="halo">
      <stop stop-color="#ffcf85" stop-opacity=".75"/><stop offset="1" stop-color="#ffbea5" stop-opacity="0"/>
    </radialGradient>
    <path id="pine" d="M0 0l-7 16h4l-9 12h7l-11 13H16L5 28h7L3 16h4Z"/>
    <path id="spark" d="M0-5 1-1 5 0 1 1 0 5-1 1-5 0-1-1Z"/>
  </defs>
  <rect width="600" height="148" fill="url(#dusk)"/>
  <circle cx="300" cy="99" r="118" fill="url(#halo)"/>
  <circle cx="300" cy="99" r="36" fill="#ffe1a0"/>
  <g fill="#ffdfaa">
    <use href="#spark" x="195" y="33"/><use href="#spark" x="347" y="22"/><use href="#spark" x="433" y="45"/>
    <use href="#spark" x="65" y="46"/><use href="#spark" x="261" y="45"/>
    <path d="M35 21h2v2h-2zM118 36h2v2h-2zM162 15h2v2h-2zM224 53h2v2h-2zM305 29h2v2h-2zM400 18h2v2h-2zM510 44h2v2h-2zM564 26h2v2h-2z"/>
  </g>
  <path fill="#644968" d="M0 43 50 77 130 40 170 74 192 63 254 109 303 92 340 102 413 55 442 74 530 34 600 75V148H0Z"/>
  <path fill="#ce93a0" d="m105 52 25-12 29 24-25-13-8 7 3-10zm289 15 19-12 23 16-23-8-7 6 3-8z"/>
  <path fill="#36314e" d="M0 45 87 85 119 74 169 99 192 95 290 130 374 101 408 104 514 65 600 84V148H0Z"/>
  <g fill="#211f38">
    <use href="#pine" transform="translate(24 22) scale(2.4)"/><use href="#pine" transform="translate(63 52) scale(1.7)"/>
    <use href="#pine" transform="translate(111 76)"/><use href="#pine" transform="translate(490 65) scale(1.3)"/>
    <use href="#pine" transform="translate(538 44) scale(1.8)"/><use href="#pine" transform="translate(580 18) scale(2.7)"/>
  </g>
  <path fill="#151626" d="m0 85 95 16 53 16 77-3 66 8 77-7 78-3 154-30v66H0Z"/>
  <g class="quest-hero">
    <path fill="#713846" d="M214 75q-23 23-45 21l17 8-7 8 41-6Z"/>
    <path fill="#142032" stroke="#f8c776" stroke-width="2" d="M204 115l7-32 19 1 6 30-12-3-4-10-4 14Z"/>
    <path fill="#4a8f93" stroke="#f8c776" stroke-width="2" d="M203 78q0-20 17-24l14 17-4 13-21 2Z"/>
    <path fill="#12172c" d="M212 76q8-17 20-5l-2 10h-17Z"/>
    <path fill="#ffe4a0" d="M219 73h3v4h-3zm8-1h3v4h-3z"/>
    <path stroke="#e9b86c" stroke-width="3" d="m244 62-4 52m-14-26 16-4"/>
    <path fill="#fff5c3" d="m244 48 6 9-6 10-6-10Z"/>
  </g>
  <g class="quest-fire">
    <circle cx="312" cy="99" r="52" fill="url(#halo)"/>
    <path d="M296 119l33-6m-32 0 32 6" stroke="#975440" stroke-width="5" stroke-linecap="round"/>
    <path fill="#ff8b38" d="M312 115q-22-3-13-24l5 8q-2-14 10-26-2 14 6 21l5-6q5 24-13 27"/>
    <path fill="#fff3a7" d="M312 115q-11-3-5-14l3 5 4-14q13 20-2 23"/>
  </g>
  <g class="quest-shadow">
    <path fill="#28203e" stroke="#b48cd9" stroke-width="2" d="M353 106q10-6 6-24t14-27l-1 12q14-5 22-18 6 15-1 27 15-5 21-14 3 22-16 32l10 9-21-1 4 9-22-9Z"/>
    <path fill="#f3bfef" d="m364 80 10 5-7 2zm14 6 12-7-5 9Z"/>
  </g>
  <use class="quest-flash" href="#spark" fill="#fff1ba" transform="translate(339 82) scale(5)"/>
</svg>`;

const die = `
<svg viewBox="0 0 120 124" class="quest-die" aria-hidden="true">
  <path fill="#854e35" d="M60 3 111 33 115 89 60 121 5 89 9 33Z"/>
  <path fill="#daa057" d="M60 3 34 43 9 33ZM5 89l29-46 26 54zm55 8 26-54 29 46Z"/>
  <path fill="#ffd88b" d="M60 3 86 43H34ZM9 33 34 43 5 89Zm77 10 25-10 4 56Z"/>
  <path fill="#542f31" stroke="#ffe8ae" stroke-width="2" d="M34 43h52L60 97Z"/>
  <path fill="none" stroke="#ffe8ae" stroke-width="1.6" d="M60 3 111 33 115 89 60 121 5 89 9 33Z M60 3 34 43 9 33M60 3 86 43 111 33M5 89 34 43M115 89 86 43M5 89 60 97 115 89M60 97V121"/>
  <text x="60" y="65" text-anchor="middle" fill="#ffe5ab" font-size="18" font-weight="bold">✦</text>
</svg>`;

export default {
  id: "dice", name: "Кубики", apiVersion: 1,
  async mount(container, app, signal) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = css;
    await new Promise((resolve, reject) => {
      link.onload = resolve;
      link.onerror = () => reject(new Error("Не удалось загрузить стили кубиков"));
      signal.addEventListener("abort", () => { link.remove(); resolve(); }, { once: true });
      document.head.append(link);
    });
    if (signal.aborted) return;
    container.innerHTML = `
      <section class="quest" aria-label="Игровой таймер">
        <div class="quest-world">
          ${landscape}
          <button class="quest-skip" hidden>Пропустить</button>
        </div>
        <div class="quest-body">
          <div class="quest-row">
            ${die}
            <div>
              <h2 class="quest-phase"></h2>
              <div class="quest-clock" role="timer"></div>
              <div class="quest-result" role="status"></div>
            </div>
          </div>
          <div class="quest-buttons">
            <button data-action="roll-work">Бросить на работу<small></small></button>
            <button data-action="roll-rest">Бросить на отдых<small></small></button>
            <button data-action="primary"></button>
            <button data-action="finish"></button>
            <button data-action="self">Отвлёкся сам</button>
            <button data-action="external">Отвлекли</button>
          </div>
          <div class="quest-stats"></div>
          <div class="quest-footer"><div class="quest-progress" title="Сумма учтённого времени работы по всем проектам. Шкала заполняется за час.">
            <span></span>
            <progress max="3600000" aria-label="Учтено работы за текущий час игрового пути"></progress>
          </div><button data-action="project">Закончить проект</button></div>
        </div>
      </section>`;
    const root = container.querySelector(".quest");
    const find = selector => root.querySelector(selector);
    const buttons = [...root.querySelectorAll("[data-action]")];
    const skip = find(".quest-skip");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const scenes = createSceneMachine((scene, done) => {
      root.dataset.scene = scene;
      const rolling = scene === "rollingWork" || scene === "rollingRest";
      const playing = rolling || scene === "combat" || scene === "victory";
      skip.hidden = !playing;
      if (!playing) return;
      const animations = rolling ? [find(".quest-die").animate([
        { transform: "rotate(-260deg) scale(.6)" }, { transform: "rotate(12deg) scale(1.04)", offset: .8 },
        { transform: "none" }
      ], { duration: 540, easing: "ease-out" })] : find(".quest-scene").getAnimations({ subtree: true });
      Promise.all(animations.map(animation => animation.finished)).then(done, done);
      return () => animations.forEach(animation => animation.cancel());
    });
    skip.addEventListener("click", scenes.skip, { signal });
    for (const button of buttons) {
      button.addEventListener("click", () => app.dispatch({ type: button.dataset.action }), { signal });
    }
    const canPlay = () => !reduced.matches && !document.hidden;
    app.on("battle", () => { if (canPlay()) scenes.battle(); });
    app.on("dice.rolled", event => { if (canPlay()) scenes.roll(event); });
    document.addEventListener("visibilitychange", scenes.skip, { signal });
    reduced.addEventListener("change", scenes.skip, { signal });
    app.subscribe((view, cause) => {
      scenes.sync(view, cause);
      const { timer, left, totals, game, ranges, allowed } = view;
      const idle = timer.mode === "idle";
      const paused = timer.mode === "paused";
      const work = timer.phase === "work";
      const phase = work ? "Работа" : "Отдых";
      const minutes = timer.planned / 60000;
      const label = paused ? { self: "Отвлёкся сам", external: "Отвлекли" }[timer.reason] ?? phase + " · пауза" : phase;
      const set = (selector, value) => {
        const node = find(selector);
        if (node.textContent !== value) node.textContent = value;
      };
      set(".quest-phase", idle ? "Выбери интервал" : label);
      set(".quest-clock", idle ? "—:—" : duration(Math.ceil(left / 1000) * 1000));
      set(".quest-result", idle ? "Бросок запустит таймер" : left <= 0 ? "Время вышло" :
        Number.isFinite(minutes) ? "Выпало " + minutes + " мин" : "Интервал");
      set(".quest-die text", !idle && Number.isFinite(minutes) ? String(minutes) : "✦");
      for (const name of ["work", "rest"]) {
        const min = ranges[name + "Min"], max = ranges[name + "Max"];
        set('[data-action="roll-' + name + '"] small', (min === max ? min : min + "–" + max) + " мин");
      }
      set('[data-action="primary"]', paused ? "Продолжить" : "Пауза");
      set('[data-action="finish"]', work || idle ? "Закончить работу" : "Закончить отдых");
      set(".quest-stats", "Работа " + duration(totals.work) + " · Отдых " + duration(totals.rest));
      const hours = Math.floor(game.workMs / 3600000);
      set(".quest-progress span", "✦ " + hours + " ч · " + duration(game.workMs % 3600000));
      find(".quest-progress progress").value = game.workMs % 3600000;
      for (const button of buttons) button.disabled = !allowed[button.dataset.action];
    });
    return scenes.dispose;
  }
};
