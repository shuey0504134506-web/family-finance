const active = new Set<string>();

/** Serialize backup work per account. Scheduling requires cross-tab coordination. */
export async function withBackupLock<T>(uid: string, job: () => Promise<T>, automatic = false): Promise<T | undefined> {
  if (active.has(uid)) return;
  const locks = navigator.locks;
  if (automatic && !locks) throw new Error('Cross-tab backup lock unavailable');
  active.add(uid);
  try {
    return locks
      ? await locks.request(`ff.backup.${uid}`, { ifAvailable: true }, lock => lock ? job() : undefined)
      : await job();
  } finally {
    active.delete(uid);
  }
}
