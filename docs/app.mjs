import { advance, canRoll, change, displayedTotals, ranges, remaining, updateRanges } from "./timer.mjs";
import { activeState, addProject, finishProject, loadWorkspace, quickId, renameProject, selectProject, updateActive } from "./projects.mjs";
import { stored, saveLocal, startAccount } from "./account.mjs";
import { notifyInterval } from "./notifications.mjs";

const get = (id) => document.getElementById(id);
const form = get("settings");
const volume = get("volume");
const sound = get("sound");
const testSound = get("test-sound");
const soundStatus = get("sound-status");
const status = get("status");
const settingsStatus = get("settings-status");
const rollControls = ["roll-work", "roll-rest"];
const controls = [...rollControls, "primary", "finish", "self", "external", "project"];

let workspace = loadWorkspace(stored);
let state = activeState(workspace);
let defaultRanges = stored?.defaultRanges ?? ranges;
let profiles = stored?.profiles ?? [];
const profileSelect = get("timer-profile");
const mainProfileSelect = get("project-profile");
let settings = { ...effectiveRanges(), volume: stored?.settings?.volume ?? 40, sound: stored?.settings?.sound ?? true };
let audio;

function save() {
  workspace = updateActive(workspace, state);
  saveLocal(snapshot());
}

function duration(ms) {
  const seconds = Math.floor(Math.abs(ms) / 1000);
  const clock = [Math.floor(seconds / 60), seconds % 60].map((part) => String(part).padStart(2, "0")).join(":");
  return ms < 0 ? "-" + clock : clock;
}

const eventLabels = {
  roll: "Бросок",
  start: "Запуск",
  resume: "Продолжение",
  pause: "Пауза",
  "project-switch": "Пауза при переключении проекта",
  self: "Отвлёкся сам",
  external: "Отвлекли",
  elapsed: "Время вышло",
  switch: "Интервал завершён при переключении",
  reroll: "Интервал завершён повторным броском",
  finish: "Интервал завершён вручную",
  "remote-close": "Интервал завершён при закрытии проекта",
  project: "Проект завершён"
};
const eventDate = new Intl.DateTimeFormat("ru", { dateStyle: "short", timeStyle: "medium" });
let renderedEvents;
let renderedArchive;

function renderEvents(list, events) {
  list.replaceChildren(...events.slice().reverse().map(({ type, at, phase, left, actual, planned }) => {
    const item = document.createElement("li");
    const time = document.createElement("time");
    time.dateTime = new Date(at).toISOString();
    time.textContent = eventDate.format(at);
    const work = phase === "work";
    let label = eventLabels[type];
    if (actual !== undefined && planned !== undefined) {
      label += " · " + (work ? "Поработали " : "Отдохнули ") + duration(actual) + " из " + duration(planned);
    } else {
      if (phase) label += work ? " · работа" : " · отдых";
      if (left) label += " · " + duration(left);
    }
    item.append(time, " — " + label);
    return item;
  }));
}

function renderJournal() {
  if (renderedEvents !== state.events) {
    renderedEvents = state.events;
    const events = state.events ?? [];
    get("journal-empty").hidden = events.length > 0;
    renderEvents(get("journal-events"), events);
  }
  if (renderedArchive === state.completedProjects) return;
  renderedArchive = state.completedProjects;
  get("archive-empty").hidden = renderedArchive.length > 0;
  get("journal-archive").replaceChildren(...renderedArchive.slice().reverse().map((project, index) => {
    const archiveIndex = renderedArchive.length - index - 1;
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = (project.name ?? "Проект " + (renderedArchive.length - index))
      + " · работа " + duration(project.work) + " · отдых " + duration(project.rest);
    details.append(summary);
    if (project.events?.length) {
      const list = document.createElement("ol");
      renderEvents(list, project.events);
      details.append(list);
    } else {
      const note = document.createElement("p");
      note.textContent = "Для этого проекта сохранены только итоги времени.";
      details.append(note);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Удалить запись";
    remove.addEventListener("click", () => {
      const name = project.name ?? "Проект " + (archiveIndex + 1);
      if (!window.confirm("Удалить из архива «" + name + "» вместе с журналом и итогами?")) return;
      state = {
        ...state,
        completedProjects: state.completedProjects.filter((_, position) => position !== archiveIndex)
      };
      save();
      render(Date.now());
      get("journal-archive").parentElement.querySelector("summary").focus();
    });
    details.append(remove);
    return details;
  }));
}

function render(now) {
  renderJournal();
  const { timer } = state;
  const work = timer.phase === "work";
  const running = timer.mode === "running";
  const paused = timer.mode === "paused";
  const idle = timer.mode === "idle";
  const phase = work ? "Работа" : "Отдых";
  const left = remaining(timer, now);
  const clock = idle ? "—:—" : duration(Math.ceil(left / 1000) * 1000);
  const lastEvent = state.events?.at(-1);
  let heading = phase;
  if (idle) {
    heading = "Выбери интервал";
    if (lastEvent?.type === "finish" || lastEvent?.type === "elapsed") {
      heading = lastEvent.phase === "work" ? "Работа завершена" : "Отдых завершён";
    }
  } else if (paused) {
    heading = { self: "Отвлёкся сам", external: "Тебя отвлекли" }[timer.reason] ?? phase + " · пауза";
  }
  get("phase").textContent = heading;
  get("clock").textContent = clock;
  document.title = running ? clock + " · " + phase + " — Pomorollo" : "Pomorollo";

  get("roll-work").disabled = !canRoll(timer, "work");
  get("roll-rest").disabled = !canRoll(timer, "rest");
  get("primary").disabled = idle;
  get("primary").textContent = paused ? "Продолжить" : "Пауза";
  get("finish").disabled = !(running || paused);
  get("finish").textContent = idle || work ? "Закончить работу" : "Закончить отдых";
  get("self").disabled = !work || !running;
  get("external").disabled = !work || !running;
  get("project").disabled = workspace.activeId === quickId && !state.projectOpen;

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

  const totals = displayedTotals(state, now);
  get("stats").textContent = "Всего поработали " + duration(totals.work) + " · отдохнули " + duration(totals.rest);
  const last = get("last-project");
  const lastProject = state.completedProjects.at(-1);
  last.hidden = !lastProject;
  if (lastProject) {
    last.textContent = "Предыдущий проект завершён. Работа " + duration(lastProject.work)
      + " · отдых " + duration(lastProject.rest);
  }
}

async function unlockAudio() {
  try {
    audio ??= new AudioContext();
    if (audio.state !== "running") await audio.resume();
    return audio.state === "running";
  } catch {
    return false;
  }
}

function playSignal() {
  if (audio?.state !== "running" || !settings.sound || settings.volume <= 0) return;
  const start = audio.currentTime;
  const level = settings.volume / 250;
  [660, 880].forEach((frequency, index) => {
    const at = start + index * 0.26;
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + 0.015);
    gain.gain.setValueAtTime(level, at + 0.18);
    gain.gain.linearRampToValueAtTime(0, at + 0.23);
    tone.connect(gain).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 0.23);
  });
}

function signal(phase) {
  notifyInterval(phase).catch((error) => console.error("Не удалось отправить уведомление Pomorollo.", error));
  playSignal();
}

function synchronize(now, announce = true) {
  const next = advance(state, now);
  if (next === state) return;
  const { phase } = state.timer;
  state = next;
  save();
  if (announce) signal(phase);
}

function renderProjects() {
  const active = workspace.projects.find(({ id }) => id === workspace.activeId);
  get("journal-title").textContent = "Журнал · " + active.name;
  get("rename-project").hidden = active.id === quickId;
  get("project-list").replaceChildren(...workspace.projects.map(({ id, name }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.projectId = id;
    button.textContent = name;
    button.setAttribute("aria-pressed", String(id === active.id));
    button.addEventListener("click", () => {
      if (id === workspace.activeId) return;
      const now = Date.now();
      synchronize(now);
      showWorkspace(selectProject(workspace, id, now), now);
    });
    return button;
  }));
}

function showWorkspace(next, now) {
  workspace = next;
  state = activeState(workspace);
  renderProfileSettings();
  save();
  renderProjects();
  render(now);
  get("project-list").querySelector('[aria-pressed="true"]').focus();
}

const projectForm = get("project-form");
const projectDialog = get("project-dialog");
const nameInput = projectForm.elements.name;
let editingId = null;

function openProjectDialog(project) {
  editingId = project?.id ?? null;
  get("project-dialog-title").textContent = project ? "Переименовать проект" : "Новый проект";
  get("project-submit").textContent = project ? "Сохранить" : "Создать";
  nameInput.value = project?.name ?? "";
  nameInput.setCustomValidity("");
  projectDialog.showModal();
  nameInput.select();
}

get("new-project").addEventListener("click", () => openProjectDialog());
get("rename-project").addEventListener("click", () => {
  openProjectDialog(workspace.projects.find(({ id }) => id === workspace.activeId));
});
get("project-cancel").addEventListener("click", () => projectDialog.close());
nameInput.addEventListener("input", () => nameInput.setCustomValidity(""));
projectForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = nameInput.value.trim();
  if (!name) {
    nameInput.setCustomValidity("Введи название проекта.");
    nameInput.reportValidity();
    return;
  }
  const now = Date.now();
  synchronize(now);
  projectDialog.close();
  const next = editingId
    ? renameProject(workspace, editingId, name)
    : addProject(workspace, crypto.randomUUID(), name, now);
  showWorkspace(next, now);
});

for (const id of controls) {
  get(id).addEventListener("click", () => {
    unlockAudio();
    const now = Date.now();
    synchronize(now);
    if (id === "project") {
      showWorkspace(finishProject(workspace, now), now);
      return;
    }
    state = change(state, id, now, settings);
    save();
    render(now);
  });
}

function activeProfileId() {
  return workspace.projects.find(({ id }) => id === workspace.activeId).profileId ?? "";
}

function effectiveRanges() {
  return rangesForProfile(activeProfileId());
}

function rangesForProfile(profileId) {
  return profiles.find(({ id }) => id === profileId)?.ranges ?? defaultRanges;
}

function fillProfileSelect(select, selectedId = "") {
  select.replaceChildren(
    new Option("Без профиля", ""),
    ...profiles.map(({ id, name }) => new Option(name, id))
  );
  select.value = profiles.some(({ id }) => id === selectedId) ? selectedId : "";
}

function renderProfileSettings() {
  settings = { ...settings, ...effectiveRanges() };
  fillProfileSelect(profileSelect, activeProfileId());
  fillProfileSelect(mainProfileSelect, activeProfileId());
  get("remove-profile").hidden = !profileSelect.value;
  for (const field of Object.keys(ranges)) form.elements[field].value = settings[field];
  settingsStatus.textContent = "";
}

function withProfile(next, profileId) {
  return {
    ...next,
    projects: next.projects.map((project) => {
      if (project.id !== next.activeId || (project.profileId ?? "") === profileId) return project;
      const state = updateRanges(project.state, rangesForProfile(project.profileId), rangesForProfile(profileId));
      return { ...project, profileId, state };
    })
  };
}

function chooseProfile(profileId) {
  workspace = withProfile(workspace, profileId);
  state = activeState(workspace);
  renderProfileSettings();
  save();
  render(Date.now());
}

profileSelect.addEventListener("change", () => chooseProfile(profileSelect.value));
mainProfileSelect.addEventListener("change", () => chooseProfile(mainProfileSelect.value));
get("remove-profile").addEventListener("click", () => {
  const profile = profiles.find(({ id }) => id === activeProfileId());
  if (!profile) return;
  const message = "Удалить профиль «" + profile.name + "»? Его проекты перейдут на вариант «Без профиля».";
  if (!window.confirm(message)) return;
  profiles = profiles.filter(({ id }) => id !== profile.id);
  workspace = {
    ...workspace,
    projects: workspace.projects.map((project) => project.profileId === profile.id
      ? { ...project, profileId: "", state: updateRanges(project.state, profile.ranges, defaultRanges) }
      : project)
  };
  state = activeState(workspace);
  renderProfileSettings();
  save();
  render(Date.now());
  profileSelect.focus();
});

const profileForm = get("profile-form");
const profileDialog = get("profile-dialog");
const profileName = profileForm.elements.name;
get("new-profile").addEventListener("click", () => {
  profileForm.reset();
  profileName.setCustomValidity("");
  profileDialog.showModal();
  profileName.focus();
});
get("profile-cancel").addEventListener("click", () => profileDialog.close());
profileName.addEventListener("input", () => profileName.setCustomValidity(""));
profileForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = profileName.value.trim();
  if (!name || profiles.some((profile) => profile.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    profileName.setCustomValidity("Введи новое название профиля.");
    profileName.reportValidity();
    return;
  }
  const id = crypto.randomUUID();
  profiles = [...profiles, { id, name, ranges: effectiveRanges() }];
  profileDialog.close();
  chooseProfile(id);
  profileSelect.focus();
});

volume.value = settings.volume;
volume.addEventListener("input", () => {
  settings.volume = Number(volume.value);
  soundStatus.textContent = "";
  save();
});

function renderSound() {
  sound.checked = settings.sound;
  testSound.disabled = !settings.sound;
}

sound.addEventListener("change", () => {
  settings.sound = sound.checked;
  renderSound();
  save();
});
renderSound();

testSound.addEventListener("click", async () => {
  if (!settings.sound) return;
  if (settings.volume <= 0) {
    soundStatus.textContent = "Увеличьте громкость сигнала.";
    return;
  }
  if (!(await unlockAudio())) {
    soundStatus.textContent = "Браузер не смог запустить звук.";
    return;
  }
  soundStatus.textContent = "";
  playSignal();
});

document.addEventListener("click", unlockAudio, { capture: true, once: true });

form.addEventListener("submit", (event) => event.preventDefault());
form.addEventListener("input", (event) => {
  if (!Object.hasOwn(ranges, event.target.name)) return;
  const next = { ...effectiveRanges() };
  let invalid = false;
  for (const phase of ["work", "rest"]) {
    const min = form.elements[phase + "Min"];
    const max = form.elements[phase + "Max"];
    if (!min.validity.valid || !max.validity.valid || min.valueAsNumber > max.valueAsNumber) {
      invalid = true;
      continue;
    }
    next[min.name] = min.valueAsNumber;
    next[max.name] = max.valueAsNumber;
  }
  const profileId = activeProfileId();
  const rangesChanged = Object.keys(ranges).some((field) => settings[field] !== next[field]);
  const updatedState = updateRanges(state, settings, next);
  let projectChanged = false;
  const projects = workspace.projects.map((project) => {
    if (project.id === workspace.activeId || (project.profileId ?? "") !== profileId) return project;
    const updated = updateRanges(project.state, settings, next);
    if (updated === project.state) return project;
    projectChanged = true;
    return { ...project, state: updated };
  });
  settings = { ...settings, ...next };
  if (rangesChanged && profileId) {
    profiles = profiles.map((profile) => profile.id === profileId ? { ...profile, ranges: next } : profile);
  } else if (rangesChanged) {
    defaultRanges = next;
  }
  settingsStatus.textContent = invalid
    ? "Введите целые минуты от 1 до 240. Минимум не больше максимума. Пока действует последний допустимый диапазон."
    : "";
  if (updatedState !== state || projectChanged || rangesChanged) {
    workspace = { ...workspace, projects };
    state = updatedState;
    save();
  }
  render(Date.now());
});

function tick() {
  const now = Date.now();
  synchronize(now);
  render(now);
}

function snapshot() {
  return { workspace, profiles, defaultRanges, settings: { volume: settings.volume, sound: settings.sound } };
}

startAccount(snapshot(), (data) => {
  workspace = data.workspace;
  state = activeState(workspace);
  settings.volume = data.settings.volume;
  settings.sound = data.settings.sound ?? true;
  volume.value = settings.volume;
  renderSound();
  profiles = data.profiles;
  defaultRanges = data.defaultRanges;
  renderProfileSettings();
  renderProjects();
  tick();
});

const now = Date.now();
synchronize(now, false);
renderProfileSettings();
renderProjects();
render(now);
setInterval(tick, 250);
document.addEventListener("visibilitychange", tick);
