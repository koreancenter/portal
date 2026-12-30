import { apiClient } from '../lib/apiClient';
import { base64UrlToBytes } from './webPush';

export type PushSupportState = 'unsupported' | 'denied' | 'enabled' | 'disabled';

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function isWebPushSupported(): boolean {
  return (
    isBrowserNotificationSupported() &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export async function getCurrentPushState(): Promise<PushSupportState> {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (!isWebPushSupported()) {
    return Notification.permission === 'granted' ? 'enabled' : 'disabled';
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) return 'enabled';
    return Notification.permission === 'granted' ? 'disabled' : 'disabled';
  } catch {
    return 'disabled';
  }
}

export async function enableDesktopAndMobilePush(): Promise<PushSupportState> {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'disabled';

  if (isWebPushSupported()) {
    try {
      const vapid = await apiClient.getVapidPublicKey();
      if (vapid.enabled && vapid.publicKey) {
        const reg =
          (await navigator.serviceWorker.getRegistration()) ||
          (await navigator.serviceWorker.ready);
        if (reg) {
          let sub = await reg.pushManager.getSubscription();
          if (!sub) {
            const appKey = base64UrlToBytes(vapid.publicKey);
            sub = await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: appKey.buffer as ArrayBuffer,
            });
          }
          const json = sub.toJSON();
          if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
            await apiClient.savePushSubscription({
              endpoint: json.endpoint,
              p256dh: json.keys.p256dh,
              auth: json.keys.auth,
              userAgent: navigator.userAgent.slice(0, 180),
            });
          }
        }
      }
    } catch {
      // Fall back gracefully to foreground/background-tab Notification API
    }
  }
  return 'enabled';
}

export async function disableDesktopAndMobilePush(): Promise<PushSupportState> {
  if (isWebPushSupported()) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await apiClient.deletePushSubscription(endpoint).catch(() => {});
      }
    } catch {
      // Non-fatal
    }
  }
  return 'disabled';
}

export function showLocalBrowserNotification(title: string, body: string, onClick?: () => void): void {
  if (!isBrowserNotificationSupported() || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: 'kcn-messenger',
    });
    if (onClick) {
      n.onclick = () => {
        window.focus();
        onClick();
        n.close();
      };
    }
  } catch {
    // Some mobile browsers require ServiceWorkerRegistration.showNotification
  }
}
