import { useEffect, useRef, useState, type ReactNode } from 'react';

/** חלון קופץ פשוט. נסגר ב-Escape ובלחיצה על הרקע, וממקד את החלון בפתיחה. */
export function Modal({
  title,
  onClose,
  children,
  animated = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode | ((close: () => void) => ReactNode);
  animated?: boolean;
}) {
  const [closing, setClosing] = useState(false);
  const close = () => animated && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? setClosing(true) : onClose();
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
      if (!event.defaultPrevented && event.key === 'Escape' && dialogs[dialogs.length - 1] === ref.current) {
        event.preventDefault();
        closeRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => onCloseRef.current(), 160);
    return () => window.clearTimeout(timer);
  }, [closing]);

  return (
    <div className={`modal-backdrop ${animated ? "notification-backdrop" : ""} ${closing ? "is-closing" : ""}`} onClick={close}>
      <div
        ref={ref}
        className={`modal ${animated ? "notification-modal" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="card-title">{title}</h2>
        {typeof children === "function" ? children(close) : children}
      </div>
    </div>
  );
}
