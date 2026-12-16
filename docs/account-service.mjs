import { emulated } from "./backend.mjs";
import { changes, importGuest, merge, restore, upgradeTimers } from "./sync.mjs";
import { loadWorkspace } from "./projects.mjs";
import { ranges } from "./timer.mjs";
import { accountSnapshot, createBackup, restoreBackup } from "./backup.mjs";

const guest = "pomorollo.prototype.v1" + (emulated ? ".demo" : "");
const active = guest + ".account";
let ui;
const tell = (message, pending) => ui.tell(message, pending);

const empty = () => ({ workspace: loadWorkspace(), profiles: [], defaultRanges: ranges });

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

export let user = read(active);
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
export let generation = 0;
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
    ui.close();
    const saved = readSnapshot();
    const { volume, sound = true } = local.settings;
    records = saved.records;
    pending = saved.pending;
    unsaved = { ...pending };
    const requested = account && !previous && read(guest) && ui.confirm(
      "Перенести проекты, архив, журнал и профили из этого браузера в " + account.email +
      "? Локальные диапазоны «Без профиля» заменят облачные, если ты их менял."
    );
    const transfer = requested && importGuest(saved.local, local, records, Date.now());
    if (requested && !transfer) {
      ui.alert("В обоих режимах есть незавершённый интервал без проекта. Гостевые данные сохранены отдельно. Заверши один из интервалов и войди снова для переноса.");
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
  ui.changed();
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

export function startSession(initial, render, callbacks) {
  local = initial;
  display = render;
  ui = callbacks;
  report();
  window.addEventListener("offline", report);
  window.addEventListener("online", () => backend ? flush() : ui.retry());
}

export function observe(connection) {
  backend = connection;
  backend.observeAccount(switchAccount);
}

export const hasPending = () => Object.keys(pending).length > 0;
export const exportBackup = now => createBackup(local, now);
export const canImport = version => version === generation &&
  (!user || (ready && navigator.onLine && !sending && !hasPending()));

export function importBackup(backup) {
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
    return false;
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
  return true;
}
