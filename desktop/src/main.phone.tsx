import { startDesktop } from './bootstrap';
import { installQuickActions } from '../../src/native/quickActions';

startDesktop(() => {
  installQuickActions();
  // מבקשים מהמערכת לא לפנות את הנתונים כשחסר מקום: זה חשבון שאין לו עותק בענן
  void navigator.storage?.persist?.();
});
