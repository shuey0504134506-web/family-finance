import { AiCard } from '../ai/AiCard';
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
      <AiCard title="יצירת פעולות באמצעות AI" description="בקול, בהקלדה או בטלפון"
        disabled={loading} onClick={openEntry} />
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
