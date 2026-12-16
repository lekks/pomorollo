import { createNotificationService } from "./notification-service.mjs";
const modeKey = "pomorollo.notifications.mode";
const mode = document.getElementById("notification-mode");
const button = document.getElementById("notify");
const status = document.getElementById("notification-status");
const NotificationAPI = window.isSecureContext ? window.Notification : undefined;
let lastPermission;
let checking = false;

const savedMode = (value) => value === "hidden" || value === "off" ? value : "always";

try {
  mode.value = savedMode(localStorage.getItem(modeKey));
} catch {
  // The selector still works for the current page if browser storage is blocked.
}

mode.addEventListener("change", () => {
  try {
    localStorage.setItem(modeKey, mode.value);
    status.textContent = "";
    showStatus();
  } catch {
    status.textContent = "Не удалось запомнить режим уведомлений после перезагрузки.";
  }
});

window.addEventListener("storage", (event) => {
  if (event.storageArea !== localStorage || (event.key !== modeKey && event.key !== null)) return;
  mode.value = savedMode(event.newValue);
  status.textContent = "";
  showStatus();
});

function showStatus(message) {
  const permission = NotificationAPI?.permission ?? "unavailable";
  const off = mode.value === "off";
  button.disabled = checking || off || (permission !== "default" && permission !== "granted");
  button.textContent = off ? "Уведомления отключены" : {
    default: "Включить уведомления",
    granted: "Проверить уведомление",
    denied: "Уведомления заблокированы",
    unavailable: "Уведомления недоступны"
  }[permission];
  if (message !== undefined || lastPermission !== permission || !status.textContent) {
    status.textContent = message ?? (off
      ? "Уведомления таймера не будут отправляться."
      : {
        default: "",
        granted: "Уведомления разрешены.",
        denied: "Уведомления заблокированы. Разрешите их в настройках сайта в браузере.",
        unavailable: window.isSecureContext
          ? "Системные уведомления недоступны в этом браузере."
          : "Для показа уведомлений откройте сайт через HTTPS или localhost."
      }[permission]);
  }
  lastPermission = permission;
}

const { prepareWorker, showNotification } = createNotificationService(showStatus);

export async function notifyInterval(phase) {
  if (mode.value === "off") return;
  if (mode.value === "hidden" && !document.hidden) return;
  const body = phase === "work" ? "Время работы вышло." : "Время отдыха вышло.";
  await showNotification(body, "pomorollo-timer");
}

button.addEventListener("click", async () => {
  if (mode.value === "off") return;
  checking = true;
  showStatus();
  try {
    if (NotificationAPI.permission === "default") await NotificationAPI.requestPermission();
    else if (await showNotification("Это тестовое уведомление.", "pomorollo-test")) {
      const timerBehavior = mode.value === "hidden"
        ? "Таймер отправит уведомление только из скрытой вкладки."
        : "Таймер отправит уведомление и в открытой вкладке, и в фоне.";
      showStatus("Тестовое уведомление отправлено. " + timerBehavior);
    }
  } catch {
    showStatus("Не удалось запросить разрешение на уведомления.");
  } finally {
    checking = false;
    showStatus();
  }
});

window.addEventListener("focus", () => showStatus());
document.addEventListener("visibilitychange", () => showStatus());
if (NotificationAPI) {
  navigator.permissions?.query({ name: "notifications" })
    .then((permission) => {
      permission.addEventListener("change", () => showStatus());
      showStatus();
    })
    .catch(() => {});
}
prepareWorker();
showStatus();
