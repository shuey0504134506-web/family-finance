import { useSyncExternalStore } from 'react';
import { getLang, subscribeLang } from './lang';

export function useLang() {
  return useSyncExternalStore(subscribeLang, getLang, getLang);
}
