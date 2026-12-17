import { privateStorage } from './devicePrivacy';
/**
 * זיכרון "מי המשתמש במכשיר הזה". נשמר רק אימייל ושם פרטי, לצורך הצגה
 * במסך הכניסה. הסיסמה לעולם לא נשמרת על ידי האפליקציה.
 */
const KEY = 'ff.deviceUser';

export interface DeviceUser {
  email: string;
  firstName: string;
}

function isDeviceUser(value: unknown): value is DeviceUser {
  return value !== null &&
    typeof value === 'object' &&
    'email' in value && typeof value.email === 'string' &&
    'firstName' in value && typeof value.firstName === 'string';
}

export function readDeviceUser(): DeviceUser | null {
  try {
    const raw = privateStorage.getItem(KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isDeviceUser(parsed) ? parsed : null;
  } catch {
    // אחסון חסום או נתון פגום: מתייחסים כמכשיר חדש.
    return null;
  }
}

export function saveDeviceUser(user: DeviceUser): void {
  try {
    privateStorage.setItem(KEY, JSON.stringify(user));
  } catch {
    // לא קריטי: המשתמש פשוט יקליד אימייל בכניסה הבאה.
  }
}

export function forgetDeviceUser(): void {
  try {
    privateStorage.removeItem(KEY);
  } catch {
    // התעלמות מכוונת.
  }
}
