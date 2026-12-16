import { connect, emulated } from "./backend.mjs";
import { parseBackup } from "./backup.mjs";
import { user, generation, startSession, observe, hasPending, exportBackup, canImport, importBackup } from "./account-service.mjs";
export { stored, saveLocal } from "./account-service.mjs";

let backend;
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
  startSession(initial, render, {
    tell, retry: initialize,
    close: () => panel.hidePopover(),
    confirm: message => window.confirm(message),
    alert: message => window.alert(message),
    changed() {
      button.textContent = user ? "Выйти" : "Войти через Google";
      button.disabled = false;
      showMode("login");
    }
  });
  async function initialize() {
    button.disabled = true;
    try {
      backend = await connect();
      observe(backend);
    } catch (error) {
      tell(error.message === "Missing Firebase configuration"
        ? "Вход пока не настроен" : "Нет подключения. Нажми для повтора.");
      button.disabled = false;
    }
  }
  button.onclick = async () => {
    if (!backend) return initialize();
    if (user && hasPending() && !confirm("Изменения ждут отправки. Они отправятся при следующем входе. Выйти?")) return;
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
  initialize();
}

const backupStatus = document.getElementById("backup-status");
const backupFile = document.getElementById("backup-file");

document.getElementById("export-data").onclick = () => {
  const now = Date.now();
  const file = new Blob([exportBackup(now)], { type: "application/json" });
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
  if (!canImport(version)) {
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

  if (!importBackup(backup)) {
    backupStatus.textContent = "Браузер не смог сохранить копию. Проверь свободное место.";
    return;
  }
  backupStatus.textContent = user ? "Копия восстановлена локально. Проверь статус синхронизации в аккаунте." : "Копия восстановлена.";
};
