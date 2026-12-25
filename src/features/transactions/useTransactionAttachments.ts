import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getAttachments, saveAttachments } from '../../services/attachmentService';

type LoadStatus = 'loading' | 'failed' | 'ready';
type AttachmentDraft = {
  identity: symbol;
  status: LoadStatus;
  saved: string[];
  images: string[];
  pending: number;
};

function emptyDraft(identity: symbol, editing: boolean): AttachmentDraft {
  return { identity, status: editing ? 'loading' : 'ready', saved: [], images: [], pending: 0 };
}

export function useTransactionAttachments(
  uid: string,
  transactionId: string,
  editing: boolean,
  revealDetails: (visible: boolean) => void,
  reportFailure: (message: string) => void,
) {
  const key = JSON.stringify([uid, transactionId, editing]);
  const identity = useMemo(() => Symbol(key), [key]);
  const [state, setState] = useState(() => emptyDraft(identity, editing));
  const draft = state.identity === identity ? state : emptyDraft(identity, editing);
  // A callback suspended on a rate request must see live images and processing.
  const live = useRef<AttachmentDraft | null>(null);

  function change(update: (previous: AttachmentDraft) => AttachmentDraft) {
    const previous = live.current;
    if (!previous || previous.identity !== identity) return;
    const next = update(previous);
    live.current = next;
    setState(next);
  }

  useLayoutEffect(() => {
    let cancelled = false;
    const initial = emptyDraft(identity, editing);
    live.current = initial;
    setState(initial);
    if (editing) {
      getAttachments(uid, transactionId)
        .then((images) => {
          if (cancelled || live.current?.identity !== identity) return;
          const next: AttachmentDraft = { ...initial, status: 'ready', images, saved: images };
          live.current = next;
          setState(next);
          if (images.length > 0) revealDetails(true);
        })
        .catch(() => {
          if (cancelled || live.current?.identity !== identity) return;
          const next: AttachmentDraft = { ...initial, status: 'failed' };
          live.current = next;
          setState(next);
        });
    }
    return () => {
      cancelled = true;
      if (live.current?.identity === identity) live.current = null;
    };
  }, [uid, transactionId, editing, identity, revealDetails]);

  function setProcessing(start: boolean) {
    change(previous => ({ ...previous, pending: Math.max(0, previous.pending + (start ? 1 : -1)) }));
  }

  function setImages(images: string[] | ((previous: string[]) => string[])) {
    change(previous => previous.status !== 'ready' ? previous : {
      ...previous, images: typeof images === 'function' ? images(previous.images) : images,
    });
  }

  function canSave() {
    const current = live.current;
    return !!current && current.identity === identity && current.status !== 'loading' && !current.pending;
  }

  function queueSave() {
    const current = live.current;
    // An empty array means deletion. Do not infer it from a failed or incomplete read.
    if (!current || current.identity !== identity || current.status !== 'ready' || current.pending) return;
    if (current.images.length === current.saved.length && current.images.every((image, index) => image === current.saved[index])) return;
    void saveAttachments(uid, transactionId, current.images).catch(() =>
      reportFailure('לא הצלחנו לשמור את התמונות המצורפות. יש לנסות שוב.'),
    );
  }

  return {
    images: draft.images,
    setImages,
    processing: !!draft.pending,
    setProcessing,
    loading: draft.status === 'loading',
    failed: draft.status === 'failed',
    canSave,
    queueSave,
  };
}
