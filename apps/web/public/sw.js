// Receipty's service worker. It shows a notification when someone sends a slip
// (lib/household/push-notifications.ts), and opens or focuses the slip's group when tapped.
// It caches nothing, so every page still comes from the server.

self.addEventListener("push", (event) => {
  if (!event.data) return;
  let notification;
  try {
    notification = event.data.json();
  } catch {
    return;
  }
  if (!notification || typeof notification.title !== "string") return;
  event.waitUntil(
    self.registration.showNotification(notification.title, {
      body: typeof notification.body === "string" ? notification.body : undefined,
      icon: "/app-icons/receipty/192",
      data: { url: typeof notification.url === "string" ? notification.url : "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url ?? "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          if (client.url === target) return client.focus();
          return client
            .navigate(target)
            .then((navigated) => (navigated ?? client).focus())
            .catch(() => self.clients.openWindow(target));
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
