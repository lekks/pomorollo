import { createController } from "./controller.mjs";
import { activeState, quickId } from "./projects.mjs";
import { duration } from "./format.mjs";
import { startHost } from "./host.mjs";
import { stored, saveLocal, startAccount } from "./account.mjs";
import { notifyInterval } from "./notifications.mjs";

const get = (id) => document.getElementById(id);
const form = get("settings");
const volume = get("volume");
const sound = get("sound");
const testSound = get("test-sound");
const soundStatus = get("sound-status");
const settingsStatus = get("settings-status");
const profileSelect = get("timer-profile");
const mainProfileSelect = get("project-profile");
let audio;

const controller = createController(stored, { save: saveLocal, signal });
function dispatch(command) {
  if (Object.hasOwn(controller.getState().allowed, command.type)) unlockAudio();
  return controller.dispatch(command);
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

function renderJournal(state) {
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
      dispatch({ type: "delete-archive", id: archiveIndex });
      get("journal-archive").parentElement.querySelector("summary").focus();
    });
    details.append(remove);
    return details;
  }));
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
  const { settings } = controller.getState();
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

function renderProjects(workspace) {
  const active = workspace.projects.find(({ id }) => id === workspace.activeId);
  get("journal-title").textContent = "Журнал · " + active.name;
  get("rename-project").hidden = active.id === quickId;
  get("project-list").replaceChildren(...workspace.projects.map(({ id, name }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.projectId = id;
    button.textContent = name;
    button.setAttribute("aria-pressed", String(id === active.id));
    button.addEventListener("click", () => dispatch({ type: "select-project", id }));
    return button;
  }));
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
  const workspace = controller.getState();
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
  projectDialog.close();
  dispatch({ type: editingId ? "rename-project" : "add-project", id: editingId, name });
});

function renderProfiles({ profiles, profileId, ranges }) {
  for (const select of [profileSelect, mainProfileSelect]) {
    select.replaceChildren(new Option("Без профиля", ""), ...profiles.map(p => new Option(p.name, p.id)));
    select.value = profileId;
  }
  get("remove-profile").hidden = !profileSelect.value;
  for (const [field, value] of Object.entries(ranges)) form.elements[field].value = value;
  settingsStatus.textContent = "";
}

for (const select of [profileSelect, mainProfileSelect]) {
  select.addEventListener("change", () => dispatch({ type: "select-profile", id: select.value }));
}
get("remove-profile").addEventListener("click", () => {
  const name = profileSelect.selectedOptions[0].textContent;
  if (!window.confirm("Удалить профиль «" + name + "»? Его проекты перейдут на вариант «Без профиля».")) return;
  dispatch({ type: "remove-profile" });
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
  if (!dispatch({ type: "add-profile", name })) {
    profileName.setCustomValidity("Введи новое название профиля.");
    profileName.reportValidity();
    return;
  }
  profileDialog.close();
  profileSelect.focus();
});

volume.addEventListener("input", () => {
  dispatch({ type: "volume", value: Number(volume.value) });
  soundStatus.textContent = "";
});
sound.addEventListener("change", () => dispatch({ type: "sound", value: sound.checked }));

testSound.addEventListener("click", async () => {
  const { settings } = controller.getState();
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
  const value = Object.fromEntries([...form.querySelectorAll("input")].map(input => [input.name, input.valueAsNumber]));
  const invalid = !form.checkValidity() || value.workMin > value.workMax || value.restMin > value.restMax;
  dispatch({ type: "ranges", value });
  settingsStatus.textContent = invalid
    ? "Введите целые минуты от 1 до 240. Минимум не больше максимума. Пока действует последний допустимый диапазон."
    : "";
});

startAccount(controller.snapshot(), controller.restore);
controller.tick(false);
controller.subscribe((view, cause) => {
  const phase = view.timer.phase === "work" ? "Работа" : "Отдых";
  document.title = view.timer.mode === "running"
    ? duration(Math.ceil(view.left / 1000) * 1000) + " · " + phase + " — Pomorollo" : "Pomorollo";
  renderJournal(activeState(controller.snapshot().workspace));
  if (cause === "tick") return;
  const switched = ["add-project", "rename-project", "select-project", "project"].includes(cause);
  if (switched || cause === "init" || cause === "restore") renderProjects(view);
  if (switched || ["init", "restore", "select-profile", "add-profile", "remove-profile"].includes(cause)) renderProfiles(view);
  if (switched) get("project-list").querySelector('[aria-pressed="true"]').focus();
  volume.value = view.settings.volume;
  sound.checked = view.settings.sound;
  testSound.disabled = !view.settings.sound;
});

startHost(controller, dispatch);
setInterval(() => controller.tick(), 250);
document.addEventListener("visibilitychange", () => controller.tick());
