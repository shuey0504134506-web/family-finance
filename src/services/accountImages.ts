import { useEffect, useSyncExternalStore } from 'react';
import { onSnapshot } from '../firebase/cacheFirst';
import { doc, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase/config';
import { privateStorage } from './devicePrivacy';
import { saveHomeBackground } from './homeBackground';
import { isLocalAccount } from './localAccount';

type Account = { uid: string };
type Kind = 'photo' | 'background';
const key = (uid: string) => 'profile-image-' + uid;
const event = 'ff-profile-change';
function subscribe(cb: () => void) {
  window.addEventListener(event, cb);
  return () => window.removeEventListener(event, cb);
}
export function usePhoto(uid: string) {
  return useSyncExternalStore(
    subscribe,
    () => {
      try {
        return privateStorage.getItem(key(uid)) || '';
      } catch {
        return '';
      }
    },
    () => '',
  );
}
function cache(uid: string, kind: Kind, value: string | null) {
  if (kind === 'background') return saveHomeBackground(uid, value);
  if (value) privateStorage.setItem(key(uid), value);
  else privateStorage.removeItem(key(uid));
  window.dispatchEvent(new Event(event));
}
const imageRef = (uid: string, kind: Kind) => doc(db, 'users', uid, 'appearance', kind);
export async function saveImage(user: Account, kind: Kind, value: string | null) {
  if (isLocalAccount(user)) return cache(user.uid, kind, value);
  if (auth.currentUser?.uid !== user.uid) throw Error('account');
  // A null value propagates removal to devices with a cached copy.
  await setDoc(imageRef(user.uid, kind), { value });
}
export function useAccountImages(user: Account) {
  const local = isLocalAccount(user);
  const uid = user.uid;
  useEffect(() => {
    if (local) return;
    let active = true;
    const stops = (['photo', 'background'] as const).map((kind) =>
      onSnapshot(
        imageRef(uid, kind),
        (snap) => {
          if (!active || auth.currentUser?.uid !== uid || !snap.exists()) return;
          const value = snap.data().value;
          if (
            value !== null &&
            (typeof value !== 'string' ||
              !(
                /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value) ||
                (kind === 'background' && /^preset:(desert|lake|forest)$/.test(value))
              ))
          )
            return;
          try {
            cache(uid, kind, value);
          } catch {
            console.warn('Image cache unavailable');
          }
        },
        () => console.warn('Image sync unavailable'),
      ),
    );
    return () => {
      active = false;
      stops.forEach((stop) => stop());
    };
  }, [local, uid]);
}
