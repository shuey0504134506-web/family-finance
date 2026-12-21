import { Link, useSearchParams } from 'react-router-dom';

import { useReadyAuth } from '../auth/AuthContext';
import { useSpace } from '../spaces/SpaceRoute';
import { useSpaces } from '../spaces/SpacesContext';
import { ScreenHeader } from '../../components/ScreenHeader';
import { todayIso } from '../../domain/dates';
import { useTransactionsUpTo } from '../../hooks/useTransactionsUpTo';
import { FutureTransactionsCard } from './FutureTransactionsCard';
import { ChequeScreen } from './ChequeScreen';
export { ChequeHost } from './ChequeHost';
export { ChequeSettings } from './ChequeSettings';

export function FutureScreen() {
  const [params] = useSearchParams();
  const { user } = useReadyAuth();
  const space = useSpace();
  const { nameOf } = useSpaces();
  const today = todayIso();
  const checks = params.get('checks') === '1';
  const feed = useTransactionsUpTo(user.uid, space.scope, today.slice(0, 7), !checks);
  if (checks) return <ChequeScreen />;
  return (
    <div className="app-shell">
      <ScreenHeader title={`הוצאות והכנסות עתידיות · ${nameOf(space)}`} />
      <main className="content stack">
        <Link className="btn btn-secondary" to="?checks=1">
          הצגת צ׳קים עתידיים
        </Link>
        <FutureTransactionsCard
          expanded
          uid={user.uid}
          space={space}
          records={feed.all}
          today={today}
          loading={feed.loading}
          error={!!feed.error}
        />
      </main>
    </div>
  );
}
