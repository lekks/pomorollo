import { test } from "node:test";
import assert from "node:assert/strict";

let fixtureId = 0;

async function browser(t, { savedMode = null, permission = "granted", register, send } = {}) {
  const sent = [];
  function control() {
    const listeners = new Map();
    return {
      textContent: "",
      addEventListener(name, listener) { listeners.set(name, listener); },
      dispatch(name) { return listeners.get(name)?.(); }
    };
  }
  const mode = control();
  const button = control();
  const status = control();
  const elements = { "notification-mode": mode, notify: button, "notification-status": status };
  const document = { ...control(), hidden: false, getElementById: (id) => elements[id] };
  const registration = async (_title, options) => {
    sent.push(options);
    await send?.();
  };
  const globals = {
    document,
    localStorage: { getItem: () => savedMode },
    navigator: { serviceWorker: {
      register: register ?? (async () => {}),
      ready: Promise.resolve({ showNotification: registration })
    } },
    window: { ...control(), isSecureContext: true, Notification: {
      permission
    } }
  };
  for (const [name, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
  }
  const { notifyInterval } = await import("../docs/notifications.mjs?test=" + ++fixtureId);
  return { document, mode, button, status, sent, notifyInterval };
}

test("New browsers send timer notifications from visible and hidden tabs", async (t) => {
  const { document, mode, sent, notifyInterval } = await browser(t);
  assert.equal(mode.value, "always");
  await notifyInterval("work");
  document.hidden = true;
  await notifyInterval("rest");
  assert.deepEqual(sent, [
    { body: "Время работы вышло.", tag: "pomorollo-timer" },
    { body: "Время отдыха вышло.", tag: "pomorollo-timer" }
  ]);
});

test("Hidden mode skips late timer callbacks after returning and still allows a separate test", async (t) => {
  const { document, button, mode, status, sent, notifyInterval } = await browser(t, { savedMode: "hidden" });
  assert.equal(mode.value, "hidden");
  document.hidden = true;
  await notifyInterval("work");
  document.hidden = false;
  await notifyInterval("rest");
  await button.dispatch("click");
  assert.deepEqual(sent.map(({ tag }) => tag), ["pomorollo-timer", "pomorollo-test"]);
  assert.match(status.textContent, /только из скрытой вкладки/);
});

test("Off mode skips timer notifications and disables the test button", async (t) => {
  const { document, button, mode, status, sent, notifyInterval } = await browser(t, { savedMode: "off" });
  assert.equal(mode.value, "off");
  assert.equal(button.disabled, true);
  await notifyInterval("work");
  document.hidden = true;
  await notifyInterval("rest");
  await button.dispatch("click");
  assert.deepEqual(sent, []);
  assert.match(status.textContent, /не будут отправляться/);
});

test("Notification delivery retries a failed worker registration", async (t) => {
  let attempts = 0;
  const { sent, notifyInterval } = await browser(t, { register: async () => {
    if (++attempts === 1) throw new Error("Offline");
  } });
  await notifyInterval("work");
  assert.equal(attempts, 2);
  assert.equal(sent.length, 1);
});

test("A timed-out test unlocks the button with an unconfirmed status", async (t) => {
  let finish;
  const { button, status } = await browser(t, {
    send: () => new Promise((resolve) => { finish = resolve; })
  });
  await button.dispatch("click");
  assert.equal(button.disabled, false);
  assert.match(status.textContent, /не подтвердил показ/);
  finish();
});
