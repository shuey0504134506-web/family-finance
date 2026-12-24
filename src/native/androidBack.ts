import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

/** מסכי שורש: Back בהם יוצא מהאפליקציה (אינו מוחק מידע ואינו מנתק מהחשבון). */
const ROOT_ROUTES = new Set(['', '/', '/business', '/household', '/welcome', '/login']);

export function isRootRoute(hash: string): boolean {
  const path = hash.replace(/^#/, '').split('?')[0];
  // מסך הבית של עסק נוסף: /business.<מזהה>
  return ROOT_ROUTES.has(path) || /^\/business\.[^/]+$/.test(path);
}

/** Modal handlers have priority over both routing and closing the app. */
function dispatchBackToModal(): boolean {
  const nativeDialogs = document.querySelectorAll<HTMLDialogElement>('dialog[open]');
  const dialog = nativeDialogs[nativeDialogs.length - 1];
  if (dialog) {
    if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
    return true;
  }

  if (!document.querySelectorAll('[role="dialog"][aria-modal="true"]').length) return false;
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  return true;
}

function handleBackButton(): void {
  if (dispatchBackToModal()) return;
  if (!isRootRoute(window.location.hash) && window.history.length > 1) {
    window.history.back();
  } else {
    void App.exitApp();
  }
}

/**
 * כפתור Back של אנדרואיד באפליקציה הארוזה: במסך פנימי חוזרים צעד אחורה, ובמסך שורש יוצאים.
 * בדפדפן רגיל אין לזה השפעה.
 */
export function installAndroidBackHandler(): void {
  if (!Capacitor.isNativePlatform()) return;
  void App.addListener('backButton', handleBackButton);
}
