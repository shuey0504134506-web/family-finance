import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronRight, SearchIcon } from './icons';

/**
 * כותרת למסכים פנימיים: חץ חזרה (בצד ימין, כמקובל ב-RTL) וכותרת.
 * חזרה = חזרה לאחור בהיסטוריה, כמו כפתור Back של אנדרואיד. אם אין לאן
 * לחזור (פתיחה ישירה של המסך), חוזרים למסך הבית.
 */
export function ScreenHeader({ title, backTo, search, onBack, backDisabled, titleId, titleRef }: { title: string; backTo?: string; search?: boolean; onBack?: () => void; backDisabled?: boolean; titleId?: string; titleRef?: React.Ref<HTMLHeadingElement> }) {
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
        <button type="button" className="icon-btn" aria-label="חזרה" data-local-back={onBack ? true : undefined} disabled={backDisabled} onClick={goBack}>
          <ChevronRight />
        </button>
        <h1 id={titleId} ref={titleRef} tabIndex={titleRef ? -1 : undefined} className="screen-title">{title}</h1>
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
