self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const home = new URL(self.registration.scope);
    const index = new URL("index.html", home);
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const page = windows.find(({ url }) => {
      const { pathname } = new URL(url);
      return pathname === home.pathname || pathname === index.pathname;
    });
    if (page) {
      try {
        await page.focus();
        return;
      } catch {
        // The tab may have closed while the browser was handling the click.
      }
    }
    await self.clients.openWindow(home.href);
  })());
});
