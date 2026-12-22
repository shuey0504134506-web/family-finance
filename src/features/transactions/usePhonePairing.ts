import { useEffect, useRef, useState } from 'react';
import type { Ticket } from '../../services/phoneTicket';
import { updatePairing, type PairingAction } from '../../services/phonePairing';
import { reconcilePairingStatus } from './phonePairingStatus';

export function usePhonePairing(uid: string) {
  const inFlight = useRef(false);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, notify] = useState('');
  const [consent, approve] = useState(false);
  const [phone, setPhone] = useState('');
  const [byCode, setByCode] = useState(false);
  const number = phone.replace(/[ ()-]/g, '').replace(/^\+972/, '0');
  const validNumber = /^0(?:[57]\d{8}|[23489]\d{7})$/.test(number);
  const direct = ticket?.directSupported && !byCode;
  const [allowLine, setAllowLine] = useState('');
  const [disconnect, setDisconnect] = useState('');
  useEffect(() => {
    if (busy) return;
    let active = true;
    let timer: number | undefined;
    async function refresh() {
      try {
        const r = await updatePairing(uid, { mode: 'refresh' });
        if (!active) return;
        notify('');
        setTicket((old) => reconcilePairingStatus(old, r, Date.now()));
        if (r.pending) timer = window.setTimeout(refresh, 7000);
      } catch {
        if (active) notify('לא ניתן לבדוק את השיוך. בדקו את החיבור ואת הרשאת הפעולות בחשבון ונסו שוב.');
      }
    }
    if (!ticket) void refresh();
    else if (ticket.pending)
      timer = window.setTimeout(
        refresh,
        Math.min(7000, Math.max(500, (ticket.until ?? Date.now() + 7000) - Date.now())),
      );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [busy, ticket, uid]);
  async function request(action: PairingAction) {
    const { mode } = action;
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    notify('');
    try {
      const r = await updatePairing(uid, action);
      if (mode === 'issue' || mode === 'direct') {
        setTicket(r);
        approve(false);
        setPhone('');
      } else {
        setTicket((old) => reconcilePairingStatus(old, r, Date.now()));
        if (mode === 'disconnect') notify('המספר נותק והקוד בוטל.');
      }
      setAllowLine('');
      setDisconnect('');
    } catch {
      notify(
        mode === 'direct'
          ? 'לא ניתן לחבר את המספר כרגע. בדקו את המספר או נסו חיבור בקוד.'
          : mode === 'issue'
            ? 'לא ניתן להפיק קוד כעת.'
            : 'לא ניתן לבדוק את השיוך. בדקו את החיבור ואת הרשאת הפעולות בחשבון ונסו שוב.',
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function switchMode() {
    setByCode(!byCode);
    approve(false);
    notify('');
  }
  return {
    ticket,
    busy,
    message,
    consent,
    approve,
    phone,
    setPhone,
    validNumber,
    direct,
    allowLine,
    setAllowLine,
    disconnect,
    setDisconnect,
    number,
    request,
    switchMode,
  };
}
