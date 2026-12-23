// Order alerts on the phone, through Firebase Cloud Messaging.
// VITE_PUSH_ENABLED is set by the GitHub build only when the Firebase settings file was added;
// without that file, Android would close the app when asked to register for alerts.
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { Preferences } from '@capacitor/preferences';
import { api } from './api';

const PUSH_BUILT_IN = import.meta.env.VITE_PUSH_ENABLED === 'true';
const TOKEN_KEY = 'ace-admin-push-token';

export const alertsAvailable = () => Capacitor.isNativePlatform() && PUSH_BUILT_IN;

export const savedPushToken = async () => (await Preferences.get({ key: TOKEN_KEY })).value || null;

let listenersReady = false;

// Sets up what happens when an alert arrives or is tapped. Call once at start.
export const listenForAlerts = async ({ onOrderTapped, onAlertWhileOpen }) => {
  if (!alertsAvailable() || listenersReady) return;
  listenersReady = true;
  await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
    const orderId = action.notification?.data?.orderId;
    if (orderId) onOrderTapped(orderId);
  });
  // Android doesn't show the alert itself while the app is open, so the app shows it.
  await PushNotifications.addListener('pushNotificationReceived', (notification) => {
    onAlertWhileOpen(notification);
  });
};

const waitForToken = () =>
  new Promise((resolve, reject) => {
    const handles = [];
    const done = (fn, value) => {
      handles.forEach((h) => h.then((x) => x.remove()));
      clearTimeout(timer);
      fn(value);
    };
    const timer = setTimeout(() => done(reject, new Error('The phone took too long to set up alerts. Try again.')), 20000);
    handles.push(PushNotifications.addListener('registration', ({ value }) => done(resolve, value)));
    handles.push(
      PushNotifications.addListener('registrationError', (error) =>
        done(reject, new Error(error?.error || 'The phone could not set up alerts.'))
      )
    );
    PushNotifications.register();
  });

// Asks Android for permission, gets this phone's alert address and gives it to the store server.
export const turnOnAlerts = async () => {
  if (!alertsAvailable()) return { status: 'unavailable' };

  let permission = await PushNotifications.checkPermissions();
  if (permission.receive !== 'granted') permission = await PushNotifications.requestPermissions();
  if (permission.receive !== 'granted') return { status: 'denied' };

  await PushNotifications.createChannel({
    id: 'orders',
    name: 'New orders',
    description: 'An alert for each new order on the website',
    importance: 5,
    // Private: when the phone is set to hide sensitive alerts, the lock screen shows only "ACE Admin".
    visibility: 0,
    vibration: true
  });

  const token = await waitForToken();
  await api.registerDevice(token, 'Android phone');
  await Preferences.set({ key: TOKEN_KEY, value: token });
  return { status: 'on' };
};

// After signing in again, tells the store server this phone still wants alerts. The server
// only sends alerts to phones with a current sign-in, so this keeps them coming.
export const renewAlerts = async () => {
  try {
    if (!alertsAvailable() || !(await savedPushToken())) return;
    const permission = await PushNotifications.checkPermissions();
    if (permission.receive !== 'granted') return;
    const token = await waitForToken();
    await api.registerDevice(token, 'Android phone');
    await Preferences.set({ key: TOKEN_KEY, value: token });
  } catch {
    // Settings shows how to turn alerts back on if this didn't work.
  }
};

export const forgetPushToken = () => Preferences.remove({ key: TOKEN_KEY });
