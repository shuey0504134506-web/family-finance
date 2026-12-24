const WRITE_DEADLINE_MS = 8_000;

/** Bound the caller's wait; this does not cancel the underlying pending writes. */
export async function awaitPendingWritesDeadline(
  waitForWrites: () => Promise<void>,
  timeoutError: () => Error,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      waitForWrites(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(timeoutError()), WRITE_DEADLINE_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
