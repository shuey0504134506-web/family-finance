import { HashRouter } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { firebaseReady } from './firebase/config';
import { AuthProvider } from './features/auth/AuthContext';
import { OfflineBanner } from './features/sync/OfflineBanner';
import { SyncNoticeProvider } from './features/sync/SyncNotice';
import { MonthProvider } from './features/month/MonthContext';
import { NotConfiguredScreen } from './features/setup/NotConfiguredScreen';
import { AppRoutes } from './routes';
import { UpdatePrompt } from './native/UpdatePrompt';
import { useLang } from './i18n/useLang';

/**
 * HashRouter: עובד בכל אחסון סטטי וגם כשהאפליקציה תיארז כאפליקציית אנדרואיד,
 * בלי הגדרות שרת מיוחדות.
 */
export default function App() {
  useLang();
  if (!firebaseReady) return <NotConfiguredScreen />;

  return (
    <ErrorBoundary>
      <AuthProvider>
        <MonthProvider>
          <SyncNoticeProvider>
            <OfflineBanner />
            <UpdatePrompt />
            <HashRouter>
              <AppRoutes />
            </HashRouter>
          </SyncNoticeProvider>
        </MonthProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
