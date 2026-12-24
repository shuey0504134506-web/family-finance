import { phoneDefaults } from './phoneDefaults';
import { requestPhoneTicket as call } from './phoneTicket';

export type PairingAction =
  | { mode: 'refresh' | 'cancelCode' }
  | { mode: 'business'; lineId: string; businessAccess: boolean }
  | { mode: 'disconnect'; lineId: string }
  | { mode: 'issue'; consent: boolean }
  | { mode: 'direct'; consent: boolean; number: string };

export async function updatePairing(uid: string, action: PairingAction) {
  switch (action.mode) {
    case 'issue':
    case 'direct':
      return call(uid, {
        consent: action.consent,
        additional: true,
        defaults: phoneDefaults(),
        ...(action.mode === 'direct' ? { addNumber: action.number } : {}),
      });
    case 'business':
      await call(uid, { lineId: action.lineId, businessAccess: action.businessAccess });
      break;
    case 'disconnect':
      await call(uid, { cancel: true, lineId: action.lineId });
      break;
    case 'cancelCode':
      await call(uid, { cancelCode: true });
      break;
  }
  return call(uid, { status: true });
}
