import { MAX_BACKUP_BYTES } from './restore';

const FORMAT = 'family-finance-encrypted-backup';
const ITERATIONS = 600_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const backupContext = encoder.encode('Family Finance backup v1');
const keyContext = encoder.encode('Family Finance recovery key v1');
export const MAX_ENCRYPTED_BACKUP_BYTES = Math.ceil((MAX_BACKUP_BYTES + 16) / 3) * 4 + 8192;
export const MIN_RECOVERY_PASSWORD_LENGTH = 12;

interface PasswordBox { salt: string; iv: string; data: string }
export interface BackupRecipient { publicKey: JsonWebKey; privateKey: PasswordBox }

function encode(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 24_576) chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24_576))));
  return chunks.join('');
}

function decode(value: string): Uint8Array {
  if (typeof value !== 'string' || !value.length) throw new Error('Invalid backup');
  const data = atob(value);
  return Uint8Array.from(data, char => char.charCodeAt(0));
}

async function passwordKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  if (salt.length !== 16) throw new Error('Invalid backup salt');
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function seal(key: CryptoKey, data: Uint8Array, additionalData: Uint8Array) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, data);
  return { iv: encode(iv), data: encode(new Uint8Array(ciphertext)) };
}

async function unseal(key: CryptoKey, box: Pick<PasswordBox, 'iv' | 'data'>, additionalData: Uint8Array) {
  const iv = decode(box.iv);
  if (iv.length !== 12) throw new Error('Invalid backup IV');
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData }, key, decode(box.data));
}

async function protectWithPassword(data: Uint8Array, password: string, context: Uint8Array): Promise<PasswordBox> {
  if (password.length < MIN_RECOVERY_PASSWORD_LENGTH) throw new Error('Recovery password is too short');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt: encode(salt), ...await seal(await passwordKey(password, salt), data, context) };
}

function openPasswordBox(box: PasswordBox, password: string, context: Uint8Array) {
  return passwordKey(password, decode(box.salt)).then(key => unseal(key, box, context));
}

const rsa = { name: 'RSA-OAEP', hash: 'SHA-256' };

export async function createBackupRecipient(password: string): Promise<BackupRecipient> {
  const pair = await crypto.subtle.generateKey({ ...rsa, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['encrypt', 'decrypt']);
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  try {
    return { publicKey: await crypto.subtle.exportKey('jwk', pair.publicKey), privateKey: await protectWithPassword(pkcs8, password, keyContext) };
  } finally {
    pkcs8.fill(0);
  }
}

export async function encryptBackup(json: string, credential: string | BackupRecipient): Promise<string> {
  const payload = encoder.encode(json);
  if (payload.length > MAX_BACKUP_BYTES) throw new Error('Backup is too large');
  if (typeof credential === 'string') {
    return JSON.stringify({ format: FORMAT, version: 1, mode: 'password', ...await protectWithPassword(payload, credential, backupContext) });
  }
  const publicKey = await crypto.subtle.importKey('jwk', credential.publicKey, rsa, false, ['encrypt']);
  const rawKey = crypto.getRandomValues(new Uint8Array(32));
  try {
    const aes = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
    const wrapped = await crypto.subtle.encrypt(rsa, publicKey, rawKey);
    return JSON.stringify({ format: FORMAT, version: 1, mode: 'recipient', wrappedKey: encode(new Uint8Array(wrapped)), privateKey: credential.privateKey, ...await seal(aes, payload, backupContext) });
  } finally {
    rawKey.fill(0);
  }
}

export function isEncryptedBackup(json: string): boolean {
  try { return JSON.parse(json)?.format === FORMAT; } catch { return false; }
}

export async function decryptBackup(json: string, password: string): Promise<string> {
  if (json.length > MAX_ENCRYPTED_BACKUP_BYTES) throw new Error('Backup is too large');
  const box = JSON.parse(json);
  if (box?.format !== FORMAT || box.version !== 1) throw new Error('Unsupported backup');
  if (box.mode === 'password') return decoder.decode(await openPasswordBox(box, password, backupContext));
  if (box.mode !== 'recipient' || typeof box.privateKey?.data !== 'string' || box.privateKey.data.length > 8192) throw new Error('Invalid backup');
  const pkcs8 = await openPasswordBox(box.privateKey, password, keyContext);
  try {
    const privateKey = await crypto.subtle.importKey('pkcs8', pkcs8, rsa, false, ['decrypt']);
    const raw = await crypto.subtle.decrypt(rsa, privateKey, decode(box.wrappedKey));
    try {
      const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
      return decoder.decode(await unseal(key, box, backupContext));
    } finally {
      new Uint8Array(raw).fill(0);
    }
  } finally {
    new Uint8Array(pkcs8).fill(0);
  }
}
