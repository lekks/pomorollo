// Browser notification delivery, independent of form elements.
export function createNotificationService(onStatus) {
  const NotificationAPI = window.isSecureContext ? window.Notification : undefined;
  const workers = NotificationAPI ? navigator.serviceWorker : undefined;
  const timedOut = Symbol("notification timeout");
  let ready;

  async function withTimeout(promise) {
    let timeout;
    try {
      return await Promise.race([
        promise,
        new Promise((resolve) => { timeout = setTimeout(() => resolve(timedOut), 3000); })
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }

  function prepareWorker() {
    ready ??= workers?.register(new URL("./notification-worker.js", import.meta.url))
      .then(() => workers.ready)
      .catch(() => {
        ready = undefined;
        return null;
      });
    return ready;
  }

  async function showNotification(body, tag) {
    if (NotificationAPI?.permission !== "granted") return false;
    const options = { body, tag };
    const workerReady = prepareWorker();
    if (workerReady) {
      try {
        const registration = await withTimeout(workerReady);
        if (registration && registration !== timedOut) {
          const result = await withTimeout(registration.showNotification("Pomorollo", options));
          if (result === timedOut) {
            onStatus("Браузер не подтвердил показ уведомления.");
            return false;
          }
          return true;
        }
      } catch {
        // Some desktop browsers can still show a notification from the page.
      }
    }
    try {
      const notification = new NotificationAPI("Pomorollo", options);
      notification.onclick = () => {
        window.focus();
        notification.close();
      };
      return true;
    } catch {
      onStatus("Не удалось показать системное уведомление. Проверьте настройки уведомлений браузера и системы.");
      return false;
    }
  }

  return { prepareWorker, showNotification };
}
