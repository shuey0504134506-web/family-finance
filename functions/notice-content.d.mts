export type Poll = {question: string; options: string[]};
export type Content = {buttons: {label: string; target: string}[]; poll?: Poll};
export const destinations: Record<string,string>;
export function parseContent(value: unknown): Content;
export function parseTemplate(source: string): {title:string; text:string; content:Content};
