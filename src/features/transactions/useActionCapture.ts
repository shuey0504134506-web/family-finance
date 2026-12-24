import { transcribeAction } from '../../services/actionRequests';
import { useSessionProviders } from '../../services/sessionAi';
import { useEngines } from '../settings/AiEngines';
import { useState, useRef, useEffect } from 'react';
import { auth } from '../../firebase/config';
import { getLang } from '../../i18n/lang';
import { tr } from '../../i18n/translate';
import { describeAiError } from '../../services/aiService';

import { readAiActionPermissions, subscribeAiActionPermissions } from './aiActionPermissions';

import type { Dispatch, SetStateAction, MutableRefObject } from 'react';
export const noPermissions = { text: false, recording: false, dictation: false };

type Speech = {
  lang: string;
  onresult: null | ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void);
  onerror: null | (() => void);
  onend: null | (() => void);
  start(): void;
  abort(): void;
};
type SpeechConstructor = new () => Speech;

export function useActionCapture(
  uid: string,
  lock: MutableRefObject<boolean>,
  setText: Dispatch<SetStateAction<string>>,
  busy: boolean,
  setBusy: (busy: boolean) => void,
  setError: (error: string) => void,
  setReplacement: (value: null) => void,
) {
  const [dictationFailed, setDictationFailed] = useState(false);
  const [recorded, setRecorded] = useState<Blob | null>(null);
  const [permissions, setPermissions] = useState(() => readAiActionPermissions(uid));
  const [permissionDraft, setPermissionDraft] = useState(() => permissions ?? noPermissions);
  const [showPermissions, setShowPermissions] = useState(() => !permissions?.text);
  const [listening, setListening] = useState(false);
  const speech = useRef<Speech | null>(null);
  const consentRevision = useRef(0);
  const mounted = useRef(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number>();
  const browser = (typeof window === 'undefined' ? {} : window) as {
    SpeechRecognition?: SpeechConstructor;
    webkitSpeechRecognition?: SpeechConstructor;
  };
  const SpeechApi = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const temp = useSessionProviders(uid);
  const groq = useEngines()?.providers.includes('groq') || temp.includes('groq');
  const canRecord =
    !!groq && typeof MediaRecorder !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function';
  const voice =
    SpeechApi && permissions?.dictation ? 'dictation' : canRecord && permissions?.recording ? 'recording' : null;
  useEffect(() => {
    mounted.current = true;
    const stopCapture = () => {
      if (speech.current) {
        speech.current.onresult = null;
        speech.current.onerror = null;
        speech.current.onend = null;
        speech.current.abort();
      }
      window.clearTimeout(timer.current);
      if (recorder.current && recorder.current.state !== 'inactive') {
        recorder.current.onstop = null;
        recorder.current.ondataavailable = null;
        recorder.current.stop();
        lock.current = false;
      }
      stream.current?.getTracks().forEach((track) => track.stop());
    };
    const stopWatching = subscribeAiActionPermissions(uid, () => {
      const next = readAiActionPermissions(uid);
      consentRevision.current++;
      stopCapture();
      setRecorded(null);
      setReplacement(null);
      setListening(false);
      setPermissions(next);
      setPermissionDraft(next ?? noPermissions);
      setShowPermissions(!next?.text);
    });
    return () => {
      mounted.current = false;
      stopWatching();
      stopCapture();
    };
  }, [uid, lock, setReplacement]);
  const allowed = (field: keyof typeof noPermissions, revision: number) =>
    mounted.current &&
    consentRevision.current === revision &&
    auth.currentUser?.uid === uid &&
    readAiActionPermissions(uid)?.[field] === true;
  function dictate() {
    const revision = consentRevision.current;
    if (!SpeechApi || !allowed('dictation', revision) || listening || lock.current) return;
    setError('');
    setDictationFailed(false);
    const recognition = new SpeechApi();
    speech.current = recognition;
    recognition.lang = getLang() === 'en' ? 'en-US' : 'he-IL';
    recognition.onresult = (e) => {
      if (!allowed('dictation', revision)) return;
      const transcript = Array.from(e.results)
        .map((r) => r[0]?.transcript ?? '')
        .join(' ');
      setText((previous) => [previous, transcript].filter(Boolean).join(' ').slice(0, 3000));
    };
    recognition.onerror = () => {
      setDictationFailed(true);
      setError(tr('ההכתבה נכשלה'));
      setListening(false);
    };
    recognition.onend = () => setListening(false);
    try {
      setListening(true);
      recognition.start();
    } catch {
      setDictationFailed(true);
      setListening(false);
      setError(tr('ההכתבה נכשלה'));
    }
  }
  async function record() {
    const revision = consentRevision.current;
    if (!allowed('recording', revision) || busy || !canRecord) return;
    if (recorder.current?.state === 'recording') {
      recorder.current.stop();
      return;
    }
    if (lock.current) return;
    lock.current = true;
    setError('');
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      });
      if (!allowed('recording', revision)) {
        media.getTracks().forEach((track) => track.stop());
        lock.current = false;
        return;
      }
      stream.current = media;
      const mime = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((x) => MediaRecorder.isTypeSupported(x));
      if (!mime) throw Error('unsupported');
      const rec = new MediaRecorder(media, { mimeType: mime, audioBitsPerSecond: 32000 });
      recorder.current = rec;
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onstop = async () => {
        window.clearTimeout(timer.current);
        media.getTracks().forEach((t) => t.stop());
        setListening(false);
        lock.current = false;
        if (!allowed('recording', revision)) return;
        const blob = new Blob(chunks, { type: mime });
        if (!blob.size || blob.size > 1200000) setError(tr('ההכתבה נכשלה'));
        else setRecorded(blob);
      };
      rec.start();
      setListening(true);
      timer.current = window.setTimeout(() => {
        if (rec.state === 'recording') rec.stop();
      }, 30000);
    } catch {
      stream.current?.getTracks().forEach((t) => t.stop());
      lock.current = false;
      setListening(false);
      setError(tr('ההכתבה נכשלה'));
    }
  }
  async function sendRecording() {
    const revision = consentRevision.current;
    if (!recorded || !allowed('recording', revision) || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const encoded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(recorded);
      });
      if (!allowed('recording', revision)) return;
      const result = await transcribeAction(encoded, recorded.type);
      if (!allowed('recording', revision)) return;
      setText((previous) => [previous, result.data.text].filter(Boolean).join(' ').slice(0, 3000));
      setRecorded(null);
    } catch (e) {
      setError(describeAiError(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function toggleVoice() {
    if (recorder.current?.state === 'recording' || voice === 'recording') void record();
    else if (listening) speech.current?.abort();
    else dictate();
  }
  return {
    listening,
    dictationFailed,
    recorded,
    setRecorded,
    permissions,
    setPermissions,
    permissionDraft,
    setPermissionDraft,
    showPermissions,
    setShowPermissions,
    consentRevision,
    mounted,
    allowed,
    SpeechApi,
    canRecord,
    voice,
    record,
    toggleVoice,
    sendRecording,
  };
}
