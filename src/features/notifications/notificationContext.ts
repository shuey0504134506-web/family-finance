import { type FileInfo } from '../../services/noticeAttachments';
import { type PhoneDraft } from '../transactions/PhoneExpense';
import { createContext } from 'react';
import { type UpdateInfo } from '../../native/appUpdate';
import type { NoticeSurvey } from '../../domain/noticeSurvey';
import type { NoticeLink } from '../../domain/noticeLinks';

export interface Notice {
  links?: NoticeLink[];
  survey?: NoticeSurvey;
  file?: FileInfo;
  id: string;
  title: string;
  body: string;
  date: number;
  to?: string;
  admin?: boolean;
  reply?: boolean;
  popup?: boolean;
  phoneDraft?: PhoneDraft;
  processingUntil?: number;
  reminderKey?: string;
  update?: UpdateInfo;
}
export type Flag = 'read' | 'shown' | 'hidden';
export type Flags = Partial<Record<Flag, boolean>>;
export const Context = createContext<{
  items: Notice[];
  flags: Record<string, Flags>;
  mark: (id: string, flag: Flag) => void;
}>({ items: [], flags: {}, mark: () => {} });
