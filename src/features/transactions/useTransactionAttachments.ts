import { useEffect, useState } from 'react';
import { getAttachments, saveAttachments } from '../../services/attachmentService';

type LoadStatus = 'loading' | 'failed' | 'ready';
type AttachmentDraft = {
  key: string;
  status: LoadStatus;
  saved: string[];
  images: string[];
};

function emptyDraft(key: string, editing: boolean): AttachmentDraft {
  return { key, status: editing ? 'loading' : 'ready', saved: [], images: [] };
}

export function useTransactionAttachments(
  uid: string,
  transactionId: string,
  editing: boolean,
  revealDetails: (visible: boolean) => void,
  reportFailure: (message: string) => void,
) {
  const key = JSON.stringify([uid, transactionId, editing]);
  const [state, setState] = useState(() => emptyDraft(key, editing));
  const draft = state.key === key ? state : emptyDraft(key, editing);

  useEffect(() => {
    if (!editing) {
      setState((previous) => previous.key === key ? previous : emptyDraft(key, false));
      return;
    }
    let cancelled = false;
    getAttachments(uid, transactionId)
      .then((images) => {
        if (cancelled) return;
        setState({ key, status: 'ready', saved: images, images });
        if (images.length > 0) revealDetails(true);
      })
      .catch(() => {
        if (!cancelled) setState({ ...emptyDraft(key, editing), status: 'failed' });
      });
    return () => { cancelled = true; };
  }, [uid, transactionId, editing, key, revealDetails]);

  const [pending, setPending] = useState<Record<string, number>>({});
  function setProcessing(start: boolean) {
    setPending(old => ({ ...old, [key]: Math.max(0, (old[key] ?? 0) + (start ? 1 : -1)) }));
  }

  function setImages(images: string[] | ((previous: string[]) => string[])) {
    setState((previous) => {
      if (previous.key !== key || previous.status !== 'ready') return previous;
      return { ...previous, images: typeof images === 'function' ? images(previous.images) : images };
    });
  }

  function queueSave() {
    // An empty array means deletion. Do not infer it from a failed or incomplete read.
    if (draft.status !== 'ready') return;
    if (draft.images.length === draft.saved.length && draft.images.every((image, index) => image === draft.saved[index])) return;
    void saveAttachments(uid, transactionId, draft.images).catch(() =>
      reportFailure('לא הצלחנו לשמור את התמונות המצורפות. יש לנסות שוב.'),
    );
  }

  return {
    images: draft.images,
    setImages,
    processing: !!pending[key],
    setProcessing,
    loading: draft.status === 'loading',
    failed: draft.status === 'failed',
    queueSave,
  };
}
