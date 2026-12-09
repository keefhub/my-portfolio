self.addEventListener("install", () => { self.skipWaiting(); });
self.addEventListener("activate", (event) => { event.waitUntil(self.clients.claim()); });

const BOARD = "/bright-warm-greenhouse/";

self.addEventListener("push", (event) => {
  let title = "Tasks are due";
  let body = "";
  try {
    const message = event.data ? event.data.json() : null;
    if (message && typeof message.title === "string" && message.title !== "") title = message.title.slice(0, 120);
    if (message && typeof message.body === "string") body = message.body.slice(0, 600);
  } catch (error) {
    title = "Tasks are due";
    body = "";
  }
  event.waitUntil(self.registration.showNotification(title, { body: body, tag: "daily-task-reminder", data: { url: BOARD } }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (let i = 0; i < windows.length; i++) {
        if (windows[i].url.indexOf(BOARD) !== -1 && typeof windows[i].focus === "function") return windows[i].focus();
      }
      return self.clients.openWindow(BOARD);
    })
  );
});
