import { connect, emulated } from "./backend.mjs";
import { changes, merge, restore } from "./sync.mjs";
import { loadWorkspace } from "./projects.mjs";
import { ranges } from "./timer.mjs";

const guest = "pomorollo.prototype.v1" + (emulated ? ".demo" : "");
const active = guest + ".account";
const button = document.getElementById("account");
const status = document.getElementById("sync-status");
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
const cached = read(key());
export const stored = cached?.local ?? cached;
let records = cached?.records ?? {};
let pending = cached?.pending ?? {};
let device = cached?.device ?? crypto.randomUUID();
let backend;
let local;
let display;
let unsubscribe;
let sending = false;
let generation = 0;
let ready = false;
let storageFailed = false;

function persist() {
  const snapshot = user ? { records, pending, device, local } : local;
  try {
    localStorage.setItem(key(), JSON.stringify(snapshot));
    storageFailed = false;
  } catch {
    storageFailed = true;
    report();
  }
}

export function saveLocal(next) {
  if (user) {
    const patch = changes(local, next, records, device);
    records = merge(records, patch);
    Object.assign(pending, patch);
  }
  local = next;
  persist();
  if (user) flush();
}

function report() {
  if (storageFailed) return tell("Не удалось сохранить данные в браузере.");
  if (!user) return tell("Данные в этом браузере", false);
  let message = "Синхронизировано";
  if (!navigator.onLine) message = "Нет сети · сохранено на устройстве";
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
      if (pending[id] === value) delete pending[id];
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
  unsubscribe?.();
  generation++;
  sending = ready = false;
  const previous = user;
  user = account;
  if (previous?.id !== account?.id) {
    document.getElementById("account-panel").hidePopover();
    const saved = read(key());
    const volume = local.settings.volume;
    device = saved?.device ?? crypto.randomUUID();
    records = saved?.records ?? {};
    pending = saved?.pending ?? {};
    const transfer = account && !previous && read(guest) && confirm(
      "Перенести проекты, архив, журнал и профили из этого браузера в " + account.email +
      "? Локальные диапазоны «Без профиля» заменят облачные, если ты их менял."
    );
    let next = saved?.local ?? saved ?? {};
    if (transfer) {
      device = crypto.randomUUID();
      const patch = changes(empty(), local, {}, device);
      records = merge(records, patch);
      Object.assign(pending, patch);
      next = restore(records, local);
    }
    local = { ...empty(), ...next, workspace: loadWorkspace(next), settings: { volume } };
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
  report();
  if (!user) return;
  const version = generation;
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
  }, () => tell("Нет доступа к данным. Проверь подключение и обнови страницу."));
}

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
