// utils/notification.ts

export const requestNotificationPermission = async () => {
  // Browsers without notification support simply skip them; an alert() here would be noise.
  if (!("Notification" in window)) return false;
  
  const permission = await Notification.requestPermission();
  return permission === "granted";
};

// Android Chrome throws "Illegal constructor" for `new Notification()`. A notification is a nicety,
// so a browser that refuses it must not break whatever the user was doing.
export const showNotification = (title: string, body: string) => {
  try {
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification(title, { body, icon: "/icons/icon-192x192.png" });
    }
  } catch (error) {
    console.warn("Notification not shown:", error);
  }
};
