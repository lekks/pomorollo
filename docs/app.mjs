import { advance, change, displayedTotals, initialState, ranges, remaining } from "./timer.mjs";

const key = "pomorollo.prototype.v1";
const get = (id) => document.getElementById(id);
const form = get("settings");
const volume = get("volume");
const status = get("status");
const settingsStatus = get("settings-status");
const controls = ["roll", "primary", "finish", "switch-phase", "self", "external", "project"];

let stored;
try {
  stored = JSON.parse(localStorage.getItem(key));
} catch {}

let state = stored?.state ?? initialState();
let settings = { ...ranges, volume: 40, ...stored?.settings };
let audio;

function save() {
  try {
    localStorage.setItem(key, JSON.stringify({ state, settings }));
  } catch {
    settingsStatus.textContent = "Браузер не смог сохранить данные. Они доступны до закрытия страницы.";
  }
}

function duration(ms) {
  const seconds = Math.floor(ms / 1000);
  return [Math.floor(seconds / 60), seconds % 60].map((part) => String(part).padStart(2, "0")).join(":");
}

function render(now) {
  const { timer } = state;
  const work = timer.phase === "work";
  const running = timer.mode === "running";
  const paused = timer.mode === "paused";
  const phase = work ? "Работа" : "Отдых";
  const clock = timer.mode === "idle" ? "—:—" : duration(Math.ceil(remaining(timer, now) / 1000) * 1000);
  get("phase").textContent = phase + (paused ? " · пауза" : "");
  get("clock").textContent = clock;
  document.title = running ? clock + " · " + phase + " — Pomorollo" : "Pomorollo";

  get("roll").disabled = timer.mode !== "idle";
  get("primary").disabled = timer.mode === "idle";
  get("primary").textContent = running ? "Пауза" : paused ? "Продолжить" : work ? "Начать работу" : "Начать отдых";
  get("finish").disabled = !work || !(running || paused);
  get("switch-phase").textContent = work ? "К отдыху" : "К работе";
  get("self").disabled = !work || !running;
  get("external").disabled = !work || !running;
  get("project").disabled = !state.projectOpen;

  let message = work ? "Брось кубик, чтобы узнать длительность работы." : "Брось кубик, чтобы узнать длительность отдыха.";
  if (timer.mode === "ready") message = "Выпало " + clock + ". Таймер готов к запуску.";
  if (running) message = work ? "Фокус идёт." : "Отдых идёт.";
  if (paused) {
    message = {
      self: "Отвлёкся сам. Убери то, что отвлекло, и нажми «Продолжить».",
      external: "Тебя отвлекли. Когда снова сможешь работать, нажми «Продолжить».",
      pause: "Продолжи с того же места, когда будешь готов."
    }[timer.reason];
  }
  if (status.textContent !== message) status.textContent = message;

  const totals = displayedTotals(state, now);
  get("stats").textContent = "Работа " + duration(totals.work) + " · отдых " + duration(totals.rest);
  const last = get("last-project");
  const lastProject = state.completedProjects.at(-1);
  last.hidden = !lastProject;
  if (lastProject) {
    last.textContent = "Предыдущий проект завершён. Работа " + duration(lastProject.work)
      + " · отдых " + duration(lastProject.rest);
  }
}

function unlockAudio() {
  try {
    audio ??= new AudioContext();
    audio.resume().catch(() => {});
  } catch {}
}

function signal(phase) {
  if (audio?.state === "running" && settings.volume > 0) {
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.frequency.value = 660;
    gain.gain.value = settings.volume / 500;
    tone.connect(gain).connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + 0.25);
  }

  if ("Notification" in window && Notification.permission === "granted" && document.hidden) {
    try {
      new Notification("Pomorollo", { body: phase === "work" ? "Фокус завершён." : "Отдых завершён." });
    } catch {
      settingsStatus.textContent = "Этот браузер не смог показать системное уведомление.";
    }
  }
}

function synchronize(now, announce = true) {
  const next = advance(state, now);
  if (next === state) return;
  const { phase } = state.timer;
  state = next;
  save();
  if (announce) signal(phase);
}

for (const id of controls) {
  get(id).addEventListener("click", () => {
    unlockAudio();
    const now = Date.now();
    const previous = state;
    synchronize(now);
    if (previous === state || id === "project") {
      state = change(state, id, now, settings);
      save();
    }
    render(now);
  });
}

for (const field of Object.keys(ranges)) form.elements[field].value = settings[field];
volume.value = settings.volume;
volume.addEventListener("input", () => {
  settings.volume = Number(volume.value);
  save();
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const next = Object.fromEntries(Object.keys(ranges).map((field) => [field, Number(form.elements[field].value)]));
  if (next.workMin > next.workMax || next.restMin > next.restMax) {
    settingsStatus.textContent = "Минимум должен быть не больше максимума.";
    return;
  }
  settings = { ...settings, ...next };
  settingsStatus.textContent = "Диапазоны применятся при следующем броске.";
  save();
});

const notify = get("notify");
function showNotificationStatus() {
  const permission = "Notification" in window ? Notification.permission : "unavailable";
  notify.disabled = permission !== "default";
  notify.textContent = {
    default: "Включить уведомления",
    granted: "Уведомления включены",
    denied: "Уведомления заблокированы",
    unavailable: "Уведомления недоступны"
  }[permission];
}

notify.addEventListener("click", async () => {
  try {
    await Notification.requestPermission();
  } catch {
    settingsStatus.textContent = "Не удалось запросить разрешение.";
  }
  showNotificationStatus();
});

function tick() {
  const now = Date.now();
  synchronize(now);
  render(now);
}

showNotificationStatus();
const now = Date.now();
synchronize(now, false);
render(now);
setInterval(tick, 250);
document.addEventListener("visibilitychange", tick);
