// Push-Benachrichtigungen: an-/abmelden, Einstellungen pro Gerät.
// Am iPhone geht das nur in der Home-Bildschirm-App (iOS 16.4+) und nach einem Tipp auf den Button.
import { api, DEMO } from './api.js';
import { VAPID_PUBLIC } from './config.js';

const PREFS_KEY = 'fbteam.pushPrefs';
export const DEFAULT_PREFS = { vote: true, start: true, news: true };

export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && location.protocol === 'https:';

export function prefs() {
  try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { return { ...DEFAULT_PREFS }; }
}

/** 'demo' | 'ios-browser' | 'unsupported' | 'denied' | 'on' | 'off' */
export async function status() {
  if (DEMO) return 'demo';
  if (!supported()) return isIOS() && !standalone() ? 'ios-browser' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? 'on' : 'off';
}

const keyBytes = (b64) => {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

export async function enable(auth, player, p = prefs()) {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw Object.assign(new Error('denied'), { code: 'push-denied' });
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC) });
  await api.pushSubscribe(auth, player, sub.toJSON(), p);
  localStorage.setItem(PREFS_KEY, JSON.stringify(p));
}

export async function disable(auth) {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) { await api.pushUnsubscribe(auth, sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
}

/** Nach Personenwechsel oder geänderten Schaltern: Server auf Stand bringen (still). */
export async function resync(auth, player, p = prefs()) {
  if (DEMO || !supported() || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) { await api.pushSubscribe(auth, player, sub.toJSON(), p); localStorage.setItem(PREFS_KEY, JSON.stringify(p)); }
}
