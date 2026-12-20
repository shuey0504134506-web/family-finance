type PairingState = { pending?: boolean; until?: number; pin?: string };
type Reconciled<T> = Omit<T, 'pin' | 'pending'> & Pick<PairingState, 'pin' | 'pending'>;

export function pairingStillPending(state: PairingState | null, now: number): boolean {
  return state?.pending === true && typeof state.until === 'number' &&
    Number.isFinite(state.until) && state.until > now;
}

export function withoutPairingCode<T extends PairingState>(state: T): Reconciled<T> {
  const copy: Reconciled<T> = { ...state, pending: false };
  delete copy.pin;
  return copy;
}

/** A read can retain only the still-valid code returned by an earlier issue call. */
export function reconcilePairingStatus<T extends PairingState>(previous: PairingState | null, read: T, now: number): Reconciled<T> {
  const result: Reconciled<T> = { ...read };
  delete result.pin;
  if (!pairingStillPending(result, now)) return withoutPairingCode(read);
  if (pairingStillPending(previous, now) && previous?.until === result.until && previous?.pin) {
    result.pin = previous.pin;
  }
  return result;
}
