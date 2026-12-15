import { connect, emulated } from "./backend.mjs";
import { changes, importGuest, merge, restore, upgradeTimers } from "./sync.mjs";
import { loadWorkspace } from "./projects.mjs";
import { ranges } from "./timer.mjs";
import { accountSnapshot, createBackup, parseBackup, restoreBackup } from "./backup.mjs";

const guest = "pomorollo.prototype.v1" + (emulated ? ".demo" : "");
const active = guest + ".account";
const button = document.getElementById("account");
const status = document.getElementById("sync-status");
const panel = document.getElementById("account-panel");
const form = document.getElementById("credentials");
const feedback = document.getElementById("auth-feedback");
const linkPassword = document.getElementById("link-password");
const submit = document.getElementById("submit-auth");
const { email, password } = form.elements;
const toggle = document.getElementById("account-toggle");
function tell(message, pending = true) {
  status.textContent = (emulated ? "Тест · " : "") + message;
  toggle.textContent = user ? "Аккаунт" : "Войти";
  toggle.title = status.textContent;
  toggle.classList.toggle("pending", pending);
}
const empty = () => ({ workspace: loadWorkspace(), profiles: [], defaultRanges: ranges });

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

let user = read(active);
const key = () => user ? guest + "." + user.id : guest;
const pendingPrefix = () => key() + ".pending.";

// Separate keys prevent a second tab from overwriting an offline journal.
function readSnapshot() {
  const saved = read(key());
  if (!user) return { local: saved, records: {}, pending: {} };
  const pending = { ...saved?.pending };
  for (const id of saved?.pendingIds ?? []) pending[id] = saved.records[id] ?? null;
  const prefix = pendingPrefix();
  try {
    for (const name of Object.keys(localStorage)) {
      if (name.startsWith(prefix)) pending[name.slice(prefix.length)] = JSON.parse(localStorage.getItem(name));
    }
  } catch {
    storageFailed = true;
  }
  const local = saved?.local ?? empty();
  local.defaultRanges ??= saved.records.defaults ?? ranges;
  local.profiles ??= Object.entries(saved.records).filter(([id]) => id.startsWith("profile-")).map(([, profile]) => profile);
  Object.assign(pending, upgradeTimers(local.workspace));
  const records = merge(saved?.records ?? {}, pending);
  return { local: { ...local, ...restore(records, local) }, records, pending };
}

let storageFailed = false;
const cached = readSnapshot();
export const stored = cached.local;
let { records, pending } = cached;
let unsaved = { ...pending };
let backend;
let local;
let display;
let unsubscribe;
let sending = false;
let generation = 0;
let ready = false;
let reconnect;

function persist() {
  const snapshot = user ? accountSnapshot(records, local) : local;
  try {
    for (const [id, value] of Object.entries(unsaved)) {
      localStorage.setItem(pendingPrefix() + id, JSON.stringify(value));
    }
    unsaved = {};
    localStorage.setItem(key(), JSON.stringify(snapshot));
    storageFailed = false;
  } catch {
    storageFailed = true;
    report();
  }
}

export function saveLocal(next) {
  const closed = user && next.workspace.archive.length > local.workspace.archive.length;
  if (user) {
    const patch = changes(local, next, records);
    records = merge(records, patch);
    Object.assign(pending, patch);
    Object.assign(unsaved, patch);
  }
  local = closed ? { ...next, ...restore(records, next) } : next;
  if (closed) display(local);
  persist();
  if (user) flush();
}

function report() {
  if (storageFailed) return tell("Не удалось сохранить данные в браузере.");
  if (!user) return tell("Данные в этом браузере", false);
  let message = "Синхронизировано";
  if (!navigator.onLine) message = "Нет сети · сохранено на устройстве";
  else if (reconnect) message = "Связь потеряна · повтор через 15 секунд";
  else if (Object.keys(pending).length) message = "Ожидает отправки";
  else if (!ready) message = "Подключение…";
  tell(user.email + " · " + message, !ready || !navigator.onLine || Boolean(Object.keys(pending).length));
}

async function flush() {
  report();
  if (!ready || sending || !Object.keys(pending).length) return;
  sending = true;
  const version = generation;
  const patch = { ...pending };
  try {
    await backend.write(user.id, JSON.parse(JSON.stringify(patch)));
    if (version !== generation) return;
    for (const [id, value] of Object.entries(patch)) {
      if (pending[id] !== value) continue;
      const name = pendingPrefix() + id;
      if (localStorage.getItem(name) === JSON.stringify(value)) localStorage.removeItem(name);
      delete unsaved[id];
      delete pending[id];
    }
    persist();
    sending = false;
    flush();
  } catch {
    if (version !== generation) return;
    sending = false;
    tell("Ошибка отправки. Повторим через 15 секунд.");
    setTimeout(() => { if (version === generation) flush(); }, 15000);
  }
}

function switchAccount(account) {
  clearTimeout(reconnect);
  reconnect = undefined;
  unsubscribe?.();
  generation++;
  sending = ready = false;
  const previous = user;
  user = account;
  if (previous?.id !== account?.id) {
    panel.hidePopover();
    const saved = readSnapshot();
    const { volume, sound = true } = local.settings;
    records = saved.records;
    pending = saved.pending;
    unsaved = { ...pending };
    const requested = account && !previous && read(guest) && confirm(
      "Перенести проекты, архив, журнал и профили из этого браузера в " + account.email +
      "? Локальные диапазоны «Без профиля» заменят облачные, если ты их менял."
    );
    const transfer = requested && importGuest(saved.local, local, records, Date.now());
    if (requested && !transfer) {
      alert("В обоих режимах есть незавершённый интервал без проекта. Гостевые данные сохранены отдельно. Заверши один из интервалов и войди снова для переноса.");
    }
    let next = saved.local ?? {};
    if (transfer) {
      const { patch } = transfer;
      records = merge(records, patch);
      Object.assign(pending, patch);
      Object.assign(unsaved, patch);
      next = transfer.next;
    }
    local = { ...empty(), ...next, workspace: loadWorkspace(next), settings: { volume, sound } };
    if (account) persist();
    if (transfer && !storageFailed) localStorage.removeItem(guest);
    display(local);
  }
  try {
    localStorage.setItem(active, JSON.stringify(account));
  } catch {
    storageFailed = true;
  }
  button.textContent = user ? "Выйти" : "Войти через Google";
  button.disabled = false;
  showMode("login");
  report();
  if (user) subscribe(generation);
}

function subscribe(version) {
  reconnect = undefined;
  unsubscribe = backend.subscribe(user.id, remote => {
    if (version !== generation) return;
    ready = true;
    const next = merge(remote, pending);
    if (Object.keys(records).length === Object.keys(next).length &&
        Object.keys(next).every(id => JSON.stringify(next[id]) === JSON.stringify(records[id]))) {
      flush();
      return;
    }
    records = next;
    local = { ...local, ...restore(records, local) };
    persist();
    display(local);
    flush();
  }, () => {
    if (version !== generation) return;
    ready = false;
    reconnect = setTimeout(() => subscribe(version), 15000);
    report();
  });
}

const labels = {
  login: "Войти", register: "Зарегистрироваться", reset: "Отправить ссылку", link: "Задать пароль"
};
let mode = "login";

function showMode(next) {
  mode = next;
  feedback.textContent = "";
  linkPassword.hidden = !user?.email || user.hasPassword || mode === "link";
  form.hidden = Boolean(user) && mode !== "link";
  if (user) email.value = user.email ?? "";
  email.readOnly = mode === "link";
  password.value = "";
  password.disabled = mode === "reset";
  password.parentElement.hidden = password.disabled;
  const creating = mode === "register" || mode === "link";
  password.autocomplete = creating ? "new-password" : "current-password";
  password.minLength = creating ? 6 : 1;
  password.placeholder = creating ? "Минимум 6 символов" : "";
  submit.textContent = labels[mode];
  for (const control of form.querySelectorAll("[data-mode]")) {
    control.hidden = mode === "login" ? control.dataset.mode === "login" : control.dataset.mode !== "login";
  }
}

panel.addEventListener("toggle", event => {
  if (event.newState === "closed") {
    form.reset();
    showMode("login");
  }
});
linkPassword.onclick = () => {
  showMode("link");
  password.focus();
};
for (const control of form.querySelectorAll("[data-mode]")) {
  control.onclick = () => {
    showMode(control.dataset.mode);
    if (!form.hidden) email.focus();
  };
}

form.onsubmit = async event => {
  event.preventDefault();
  if (!backend || submit.disabled) return;
  const action = mode;
  const version = generation;
  const controls = panel.querySelectorAll("button");
  for (const control of controls) control.disabled = true;
  feedback.textContent = "Подождите…";
  try {
    if (action === "link") await backend.link(password.value);
    else if (action === "reset") await backend.reset(email.value.trim());
    else await backend[action](email.value.trim(), password.value);
    if (version !== generation) return;
    if (action === "link") {
      user.hasPassword = true;
      showMode("login");
      feedback.textContent = "Пароль задан. Теперь можно входить обоими способами.";
    } else if (action === "reset") {
      showMode("login");
      feedback.textContent = "Если аккаунт существует, ссылка для смены пароля придёт на почту.";
    }
  } catch (error) {
    if (version !== generation) return;
    const messages = {
      "auth/too-many-requests": "Слишком много попыток. Попробуй позже.",
      "auth/network-request-failed": "Проверь подключение к сети.",
      "auth/requires-recent-login": "Войди через Google ещё раз, чтобы задать пароль.",
      "auth/weak-password": "Выбери более сложный пароль.",
      "auth/email-already-in-use": "Попробуй войти через Google или восстановить пароль."
    };
    feedback.textContent = messages[error.code] ?? (action === "login"
      ? "Не удалось войти. Проверь email и пароль."
      : "Не удалось выполнить запрос. Проверь данные и попробуй снова.");
  } finally {
    for (const control of controls) control.disabled = false;
  }
};

export function startAccount(initial, render) {
  local = initial;
  display = render;
  report();
  async function initialize() {
    button.disabled = true;
    try {
      backend = await connect();
      backend.observeAccount(switchAccount);
    } catch (error) {
      tell(error.message === "Missing Firebase configuration"
        ? "Вход пока не настроен" : "Нет подключения. Нажми для повтора.");
      button.disabled = false;
    }
  }
  button.onclick = async () => {
    if (!backend) return initialize();
    if (user && Object.keys(pending).length && !confirm("Изменения ждут отправки. Они отправятся при следующем входе. Выйти?")) return;
    button.disabled = true;
    try {
      if (user) await backend.signOut();
      else await backend.signIn();
    } catch {
      tell("Не удалось сменить аккаунт. Попробуй ещё раз.");
    } finally {
      button.disabled = false;
    }
  };
  window.addEventListener("offline", report);
  window.addEventListener("online", () => backend ? flush() : initialize());
  initialize();
}

const backupStatus = document.getElementById("backup-status");
const backupFile = document.getElementById("backup-file");

document.getElementById("export-data").onclick = () => {
  const now = Date.now();
  const file = new Blob([createBackup(local, now)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "pomorollo-" + new Date(now).toISOString().slice(0, 19).replaceAll(":", "-") + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  backupStatus.textContent = "Копия подготовлена. Проверь загрузки браузера.";
};

document.getElementById("import-data").onclick = () => backupFile.click();
backupFile.onchange = async () => {
  const file = backupFile.files[0];
  if (!file) return;
  backupFile.value = "";
  const version = generation;
  let backup;
  try {
    backup = parseBackup(await file.text());
  } catch {
    backupStatus.textContent = "Файл повреждён или имеет неподдерживаемый формат.";
    return;
  }
  if (version !== generation || (user && (!ready || !navigator.onLine || sending || Object.keys(pending).length))) {
    backupStatus.textContent = "Дождись синхронизации и выбери файл ещё раз.";
    return;
  }
  const { workspace, profiles } = backup.data;
  const target = user ? "в аккаунте " + user.email + " на всех устройствах" : "в гостевом режиме этого браузера";
  const date = new Date(backup.savedAt).toLocaleString("ru");
  const summary = "Копия от " + date + ". Проектов " + (workspace.projects.length - 1)
    + ", в архиве " + workspace.archive.length + ", профилей " + profiles.length + ".";
  if (!confirm(summary + "\nЗаменить текущие данные " + target + ", включая таймер?")) {
    backupStatus.textContent = "Восстановление отменено.";
    return;
  }

  let next = backup.data;
  let replacement;
  let snapshot = next;
  if (user) {
    replacement = restoreBackup(next, records);
    next = replacement.local;
    snapshot = accountSnapshot(replacement.records, next);
    // Persist the replacement and its retry list atomically before any network writes.
    snapshot.pendingIds = Object.keys(replacement.patch);
  }
  try {
    localStorage.setItem(key(), JSON.stringify(snapshot));
  } catch {
    backupStatus.textContent = "Браузер не смог сохранить копию. Проверь свободное место.";
    return;
  }
  storageFailed = false;
  if (replacement) {
    records = replacement.records;
    pending = replacement.patch;
    unsaved = { ...pending };
  }
  local = next;
  display(local);
  report();
  if (user) flush();
  backupStatus.textContent = user ? "Копия восстановлена локально. Проверь статус синхронизации в аккаунте." : "Копия восстановлена.";
};
