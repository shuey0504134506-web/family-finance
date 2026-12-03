export type AiActionPermissions = { text: boolean; recording: boolean; dictation: boolean };

const key = (uid: string) => `ff.ai.actions.permissions.v1.${uid}`;
const session = new Map<string, AiActionPermissions>();

export function readAiActionPermissions(uid: string): AiActionPermissions | null {
  const current = session.get(uid);
  if (current) return current;
  try {
    const stored = localStorage.getItem(key(uid));
    if (!stored) return null;
    const value = JSON.parse(stored);
    return { text: value?.text === true, recording: value?.recording === true, dictation: value?.dictation === true };
  } catch {
    return null;
  }
}

export function saveAiActionPermissions(uid: string, value: AiActionPermissions): void {
  try {
    localStorage.setItem(key(uid), JSON.stringify(value));
    session.delete(uid);
  } catch {
    session.set(uid, value);
  }
}
