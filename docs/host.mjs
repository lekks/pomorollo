import classic from "./skins/classic.mjs";

const registry = new Map([
  ["classic", { name: classic.name, load: () => classic }],
  ["dice", { name: "Кубики", load: async () => (await import("./skins/dice.mjs")).default }]
]);
const key = "pomorollo.skin";

function openPanel(id) {
  const panels = { settings: "timer-settings", journal: "journal", backup: "backup" };
  if (!Object.hasOwn(panels, id)) return;
  const panel = document.getElementById(panels[id]);
  panel.open = true;
  panel.querySelector("summary").focus();
}

export function startHost(controller, dispatch) {
  const select = document.getElementById("skin");
  const screen = document.getElementById("screen");
  const message = document.getElementById("skin-message");
  const profile = document.querySelector(".profile-badge");
  const slot = document.getElementById("profile-slot");
  for (const [id, skin] of registry) select.add(new Option(skin.name, id));
  let current;
  let pending;
  let version = 0;

  async function switchTo(id, remember = true) {
    const request = ++version;
    pending?.abort();
    pending = undefined;
    message.textContent = "";
    select.value = id;
    function rememberSelection() {
      if (!remember) return;
      try { localStorage.setItem(key, id); } catch { /* Session-only selection. */ }
    }
    if (current?.id === id) return rememberSelection();
    const lifetime = new AbortController();
    const { signal } = lifetime;
    pending = lifetime;
    const container = document.createElement("div");
    function bind(unsubscribe) {
      if (signal.aborted) unsubscribe();
      else signal.addEventListener("abort", unsubscribe, { once: true });
      return unsubscribe;
    }
    const app = {
      getState: controller.getState, openPanel,
      dispatch: command => !signal.aborted && dispatch(command),
      subscribe: listener => bind(controller.subscribe(listener)),
      on: (type, listener) => bind(controller.on(type, listener))
    };
    try {
      const skin = id === "classic" ? classic : await registry.get(id)?.load();
      if (signal.aborted) return;
      if (skin?.apiVersion !== 1 || skin.id !== id) throw new Error("Unsupported skin");
      const mounted = skin.mount(container, app, signal);
      const cleanup = mounted instanceof Promise ? await mounted : mounted;
      if (cleanup) bind(cleanup);
      if (request !== version) return;
      current?.lifetime.abort();
      current = { id, lifetime };
      pending = undefined;
      (container.querySelector("[data-profile-slot]") ?? slot).append(profile);
      screen.replaceChildren(container);
      rememberSelection();
    } catch (error) {
      lifetime.abort();
      if (request !== version) return;
      console.error(error);
      if (id === "classic") throw error;
      await switchTo("classic");
      if (current?.id === "classic") message.textContent = "Не удалось открыть интерфейс. Включён Classic.";
    }
  }

  select.addEventListener("change", () => switchTo(select.value));
  let preferred;
  try { preferred = localStorage.getItem(key); } catch { /* Use Classic. */ }
  switchTo("classic", false);
  if (preferred && preferred !== "classic") switchTo(preferred);
}
