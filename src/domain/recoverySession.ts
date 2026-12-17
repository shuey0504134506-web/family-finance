// Only a non-exportable, domain-separated wrapping key lives in memory for this login.
let session: { uid: string; key: Promise<CryptoKey> } | undefined;
const bytes = new TextEncoder();
export function clearRecoverySession() { session = undefined; }
export function beginRecoverySession(uid: string, password: string) {
  const key = recoveryKey(uid, password);
  session = { uid, key };
  void key.catch(() => { if (session?.key === key) clearRecoverySession(); });
}
function recoveryKey(uid: string, password: string) {
  return crypto.subtle.importKey('raw', bytes.encode(password), 'PBKDF2', false, ['deriveKey'])
    .then(material => crypto.subtle.deriveKey({
      name: 'PBKDF2', hash: 'SHA-256', iterations: 600000,
      salt: bytes.encode('family-finance/recovery/v1/' + uid),
    }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']));
}
export function hasRecoverySession(uid: string) { return session?.uid === uid; }
export type RecoveryBox = { iv: string; ciphertext: string; createdAt: number };
// Persisted AES-GCM associated-data format used by both login and rotation.
// Changing the tuple or its encoding would make older recovery boxes unreadable.
function recoveryRecordContext(uid: string, id: string) {
  return bytes.encode(JSON.stringify([uid, id]));
}
function context(uid: string, id: string) {
  if (!session || session.uid !== uid) throw Error('Sign in again');
  return { key: session.key, data: recoveryRecordContext(uid, id) };
}
export async function wrapRecovery(uid: string, id: string, password: string): Promise<RecoveryBox> {
  const { key, data } = context(uid, id);
  return encryptRecovery(await key, data, password);
}
async function encryptRecovery(key: CryptoKey, data: Uint8Array, password: string): Promise<RecoveryBox> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const raw = bytes.encode(password);
  if (raw.length > 2048) throw Error('Recovery password too long');
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: data }, key, raw);
  return { iv: btoa(String.fromCharCode(...iv)), ciphertext: btoa(String.fromCharCode(...new Uint8Array(encrypted))), createdAt: Date.now() };
}
export async function unwrapRecovery(uid: string, id: string, box: RecoveryBox) {
  const { key, data } = context(uid, id);
  const password = await decryptRecovery(await key, data, box);
  if (session?.key !== key) throw Error('Session changed');
  return password;
}
async function decryptRecovery(key: CryptoKey, data: Uint8Array, box: RecoveryBox) {
  const decode = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(box.iv), additionalData: data }, key, decode(box.ciphertext));
  return new TextDecoder().decode(raw);
}

// Prepare encrypted replacements without changing the active login session.
export async function rewrapRecoveryBoxes(uid: string, currentPassword: string, newPassword: string, rows: readonly { id: string; box: RecoveryBox }[]) {
  if (!rows.length) return [];
  const [oldKey, newKey] = await Promise.all([recoveryKey(uid, currentPassword), recoveryKey(uid, newPassword)]);
  return Promise.all(rows.map(async ({ id, box }) => {
    const data = recoveryRecordContext(uid, id);
    const password = await decryptRecovery(oldKey, data, box).catch(() => null);
    const replacement = password === null ? null : { ...await encryptRecovery(newKey, data, password), createdAt: box.createdAt };
    return { id, box, replacement };
  }));
}
