import { retryScreen } from '../../components/retryScreen';
import { Suspense, useLayoutEffect, useRef, type ComponentProps } from 'react';
import { ScreenHeader } from '../../components/ScreenHeader';
import type { AiActionEntry as Composer } from './ActionComposer';

const ActionComposer = retryScreen<Props>(() => import('./ActionComposer').then(module => ({ default: module.AiActionEntry })));

type Props = ComponentProps<typeof Composer>;

function LoadingComposer({ inline, onClose }: Pick<Props, 'inline' | 'onClose'>) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    return () => modal?.close();
  }, []);
  const body = <>
    <ScreenHeader title="הוספת פעולות באמצעות AI" onBack={onClose} titleId="ai-loading-title" />
    <main className="content" role="status">טוען…</main>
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
