import { getLang } from '../i18n/lang';
import type { SaveOutcome } from './saveFile';

let timer: ReturnType<typeof setTimeout> | undefined;

export function listNotice(outcome: SaveOutcome) {
  if (outcome === 'cancelled') return;
  const english = getLang() === 'en';
  const notice = document.getElementById('list-download-status') ?? document.createElement('div');
  notice.id = 'list-download-status';
  notice.setAttribute('role', 'status');
  document.body.append(notice);
  notice.textContent = outcome === 'shared' ? (english ? 'List shared' : 'הרשימה שותפה')
    : outcome === 'downloaded' ? (english ? 'List download started' : 'הורדת הרשימה התחילה')
    : (english ? 'List saved' : 'הרשימה נשמרה במכשיר');
  clearTimeout(timer);
  timer = setTimeout(() => notice.remove(), 3500);
}
