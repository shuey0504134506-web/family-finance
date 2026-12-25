import { retryScreen } from '../../components/retryScreen';
import { Suspense, useLayoutEffect, useRef, type ComponentProps } from 'react';
import { ScreenHeader } from '../../components/ScreenHeader';
import type { AiActionEntry as Composer } from './ActionComposer';

const ActionComposer = retryScreen<Props>(
  () => import('./ActionComposer').then(module => ({ default: module.AiActionEntry })),
  (props, retry, busy) => <LoadingComposer inline={props.inline} onClose={props.onClose} retry={retry} busy={busy} />,
);

type Props = ComponentProps<typeof Composer>;

function LoadingComposer({ inline, onClose, retry, busy }: Pick<Props, 'inline' | 'onClose'> & { retry?: () => void; busy?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    return () => modal?.close();
  }, []);
  const body = <>
    <ScreenHeader title="הוספת פעולות באמצעות AI" onBack={onClose} titleId="ai-loading-title" />
    <main className="content" role={retry ? 'alert' : 'status'}>
      {retry ? <>
        <p>המסך לא נטען. בדקו את החיבור ונסו שוב.</p>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={retry}>ניסיון חוזר</button>
      </> : 'טוען…'}
    </main>
  </>;
  if (inline) return <section className="app-shell ai-action-panel" aria-labelledby="ai-loading-title"
    onKeyDown={event => { if (event.key === 'Escape' && !event.defaultPrevented) onClose(); }}>{body}</section>;
  return <dialog ref={dialog} className="ai-action-screen" aria-labelledby="ai-loading-title"
    onCancel={event => { event.preventDefault(); onClose(); }}>{body}</dialog>;
}

export function AiActionEntry(props: Props) {
  return <Suspense fallback={<LoadingComposer inline={props.inline} onClose={props.onClose} />}>
    <ActionComposer {...props} />
  </Suspense>;
}
