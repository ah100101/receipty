// Receipty's service worker. It shows a notification when someone sends a slip
// (lib/household/push-notifications.ts), and opens the slip's group when it is tapped.
// It caches nothing, so every page still comes from the server.

self.addEventListener("push", (event) => {
  const notification = event.data.json();
  event.waitUntil(
    self.registration.showNotification(notification.title, {
      body: notification.body,
      icon: "/app-icons/receipty/192",
      data: { url: notification.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(new URL(event.notification.data.url, self.location.origin).href));
});
