export interface NoticeButton { label: string; target: string }
export interface NoticePollContent { question: string; options: string[] }
export interface Content { buttons: NoticeButton[]; poll?: NoticePollContent }
export interface NoticeTemplate { title: string; text: string; content: Content }
export const destinations: Readonly<Record<string, string>>;
export const MAX_TEMPLATE_LENGTH: number;
export const MAX_ATOMIC_NOTICE_GROUP: number;
export const MAX_NOTICE_GROUP_SELECTION: number;
export const noticeLimits: Readonly<{
  buttons: number; buttonLabel: number; target: number;
  minOptions: number; maxOptions: number; option: number; question: number;
}>;
export function normalizeNoticeTarget(value: unknown): string | undefined;
export function parseNoticeButtons(value: unknown): NoticeButton[];
export function parseNoticePoll(value: unknown): NoticePollContent;
export function parseContent(value: unknown): Content;
export function parseTemplate(source: string): NoticeTemplate;
