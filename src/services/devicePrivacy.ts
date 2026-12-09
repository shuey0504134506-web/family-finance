const key = 'ff.devicePrivacy.v1';
const memory = new Map<string, string>();

export function isSharedDevice(): boolean {
  try { return sessionStorage.getItem(key) === 'shared'; } catch { return false; }
}

export function chooseDevicePrivacy(shared: boolean): void {
  if (shared) sessionStorage.setItem(key, 'shared');
  else sessionStorage.removeItem(key);
}

export const privateStorage = {
  getItem(name: string): string | null {
    return isSharedDevice() ? memory.get(name) ?? null : localStorage.getItem(name);
  },
  setItem(name: string, value: string): void {
    if (isSharedDevice()) memory.set(name, value);
    else localStorage.setItem(name, value);
  },
  removeItem(name: string): void {
    if (isSharedDevice()) memory.delete(name);
    else localStorage.removeItem(name);
  },
};

export function clearPrivateSession(): void {
  if (isSharedDevice()) memory.clear();
}
