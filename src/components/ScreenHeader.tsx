import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronRight, SearchIcon } from './icons';

/**
 * כותרת למסכים פנימיים: חץ חזרה (בצד ימין, כמקובל ב-RTL) וכותרת.
 * חזרה = חזרה לאחור בהיסטוריה, כמו כפתור Back של אנדרואיד. אם אין לאן
 * לחזור (פתיחה ישירה של המסך), חוזרים למסך הבית.
 */
export function ScreenHeader({ title, backTo, search, onBack }: { title: string; backTo?: string; search?: boolean; onBack?: () => void }) {
  const navigate = useNavigate();
  const location = useLocation();
  const fromSearch = (location.state as { fromSearch?: boolean } | null)?.fromSearch === true;

  const goBack = () => {
    if (onBack) {
      onBack();
    } else if (backTo) {
      navigate(backTo, { replace: true });
    } else if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/', { replace: true });
    }
  };

  return (
    <header className="app-header screen-header">
      <div className="screen-header-row">
        <button type="button" className="icon-btn" aria-label="חזרה" onClick={goBack}>
          <ChevronRight />
        </button>
        <h1 className="screen-title">{title}</h1>
        {search ? (
          <button type="button" className="icon-btn" aria-label="חיפוש" onClick={() => fromSearch ? navigate(-1) : navigate('/search')}>
            <SearchIcon />
          </button>
        ) : (
          <span className="screen-header-spacer" aria-hidden="true" />
        )}
      </div>
    </header>
  );
}
