import { ScreenHeader } from '../../components/ScreenHeader';
import { useState, useContext } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { WideLayoutContext } from '../shell/WideLayoutContext';
import { useSpace } from '../spaces/SpaceRoute';
import { useReadyAuth } from '../auth/AuthContext';
import { useCategories } from '../../hooks/useCategories';
import { AI_SUPPORTED, useAiActionAccess } from '../../services/aiService';

import { AiActionEntry } from './LazyActionComposer';
export { AiActionEntry } from './LazyActionComposer';

function useAiActionEntryContext() {
  const { user } = useReadyAuth();
  const space = useSpace();
  const allowed = useAiActionAccess(user.uid, (user as { offlineOnly?: boolean }).offlineOnly === true);
  const { categories, loading } = useCategories(user.uid, space);
  return { user, space, allowed, categories, loading };
}

export function AiActionEntryButton() {
  const { user, space, allowed, categories, loading } = useAiActionEntryContext();
  const wide = useContext(WideLayoutContext);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  if (!AI_SUPPORTED || !allowed) return null;
  const openEntry = () =>
    wide ? navigate(`/${space.key}/ai-actions`, { state: { fromAiActionHome: true } }) : setOpen(true);
  return (
    <>
      <button type="button" className="card ai-card" disabled={loading} onClick={openEntry}>
        <span className="ai-card-icon" aria-hidden="true">
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
            <path d="M19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z" />
          </svg>
        </span>
        <span className="ai-card-text">
          <b>יצירת פעולות באמצעות AI</b>
          <span>בקול, בהקלדה או בטלפון</span>
        </span>
        <span className="ai-card-chevron" aria-hidden="true">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M9 5l7 7-7 7" />
          </svg>
        </span>
      </button>
      {open && (
        <AiActionEntry
          key={user.uid}
          uid={user.uid}
          space={space}
          categories={categories}
          onClose={() => setOpen(false)}
          onSaved={() => setOpen(false)}
        />
      )}
    </>
  );
}

export function AiActionPage() {
  const { user, space, allowed, categories, loading } = useAiActionEntryContext();
  const wide = useContext(WideLayoutContext);
  const location = useLocation();
  const navigate = useNavigate();
  const back = () => {
    const origin = location.state as { fromAiActionHome?: boolean; fromAiActionMenu?: boolean } | null;
    if (origin?.fromAiActionHome || origin?.fromAiActionMenu) navigate(-1);
    else navigate(`/${space.key}`, { replace: true });
  };
  if (!AI_SUPPORTED || !allowed || loading) {
    return (
      <div className="app-shell">
        <ScreenHeader title="הוספת פעולות באמצעות AI" onBack={back} />
        <main className="content">
          <p className="card notice-card" role="status">
            {loading ? 'טוען…' : 'אין הרשאה.'}
          </p>
        </main>
      </div>
    );
  }
  return (
    <AiActionEntry
      key={`${user.uid}:${space.key}`}
      inline={wide}
      uid={user.uid}
      space={space}
      categories={categories}
      onClose={back}
      onSaved={back}
    />
  );
}
