// Only a non-exportable, domain-separated wrapping key lives in memory for this login.
let session: { uid: string; key: Promise<CryptoKey> } | undefined;
const bytes = new TextEncoder();
export function clearRecoverySession() { session = undefined; }
export function beginRecoverySession(uid: string, password: string) {
  const key = crypto.subtle.importKey('raw', bytes.encode(password), 'PBKDF2', false, ['deriveKey'])
    .then(material => crypto.subtle.deriveKey({
      name: 'PBKDF2', hash: 'SHA-256', iterations: 600000,
      salt: bytes.encode('family-finance/recovery/v1/' + uid),
    }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']));
  session = { uid, key };
  void key.catch(() => { if (session?.key === key) clearRecoverySession(); });
}
export function hasRecoverySession(uid: string) { return session?.uid === uid; }
export type RecoveryBox = { iv: string; ciphertext: string; createdAt: number };
function context(uid: string, id: string) {
  if (!session || session.uid !== uid) throw Error('Sign in again');
  return { key: session.key, data: bytes.encode(JSON.stringify([uid, id])) };
}
export async function wrapRecovery(uid: string, id: string, password: string): Promise<RecoveryBox> {
  const { key, data } = context(uid, id);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const raw = bytes.encode(password);
  if (raw.length > 2048) throw Error('Recovery password too long');
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: data }, await key, raw);
  return { iv: btoa(String.fromCharCode(...iv)), ciphertext: btoa(String.fromCharCode(...new Uint8Array(encrypted))), createdAt: Date.now() };
}
export async function unwrapRecovery(uid: string, id: string, box: RecoveryBox) {
  const { key, data } = context(uid, id);
  const decode = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(box.iv), additionalData: data }, await key, decode(box.ciphertext));
  if (session?.key !== key) throw Error('Session changed');
  return new TextDecoder().decode(raw);
}
