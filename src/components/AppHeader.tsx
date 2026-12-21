import {ProfileButton} from "./ProfileButton";
import { useContext } from 'react';
import { WideLayoutContext } from '../features/shell/WideLayoutContext';
import { InstallOfferButton } from '../features/install/InstallOffers';
import { NotificationBell } from "../features/notifications/Notifications";
import { useNavigate } from 'react-router-dom';
import { formatMonthYear } from '../domain/dates';
import { useMonth } from '../features/month/MonthContext';
import { useOptionalSpace } from '../features/spaces/SpaceRoute';
import { useSpaces } from '../features/spaces/SpacesContext';
import { ChevronLeft, ChevronRight, GearIcon, MenuIcon, SearchIcon } from './icons';

/**
 * שורת כותרת קבועה (sticky): הגדרות בצד שמאל, חודש במרכז.
 * השורה מוגדרת LTR בכוונה כדי שהמיקום הפיזי של הכפתורים יהיה קבוע ויתאים
 * לאפיון (הגדרות משמאל), והטקסט שבתוכה ממשיך להיות RTL.
 *
 * חץ "חודש קודם" מימין ו"חודש הבא" משמאל, כמו ציר זמן בעברית.
 * הכותרת מכבדת את אזור ה-Status Bar של אנדרואיד (safe-area).
 */
export function AppHeader() {
  const navigate = useNavigate();
  const wide = useContext(WideLayoutContext);
  const current = useOptionalSpace();
  const { defaultSpace } = useSpaces();
  // התפריט שייך למרחב שבו נמצאים. במסך בלי מרחב (סיכומים, חיפוש) משתמשים בברירת המחדל.
  const spaceKey = (current ?? defaultSpace).key;
  const { selected, status, goPrevious, goNext, backToCurrent } = useMonth();

  const searchButton = (
    <button
      type="button"
      className="icon-btn"
      aria-label="חיפוש"
      data-header-search
      onClick={() => navigate('/search')}
    >
      <SearchIcon />
    </button>
  );

  return (
    <header className="app-header">
      <div className="header-row">
        <div className="header-side header-side-start">
          <span className="header-profile"><ProfileButton key={spaceKey}/></span>
          <button
            type="button"
            className="icon-btn"
            aria-label="הגדרות"
            onClick={() => navigate('/settings')}
          >
            <GearIcon />
          </button>
          <NotificationBell />
          <InstallOfferButton header />
          {wide && searchButton}
        </div>

        <div className="month-nav">
          <button type="button" className="icon-btn" aria-label="לחודש הבא" onClick={goNext}>
            <ChevronLeft />
          </button>
          <div className="month-label" aria-live="polite">
            {formatMonthYear(selected)}
          </div>
          <button type="button" className="icon-btn" aria-label="לחודש הקודם" onClick={goPrevious}>
            <ChevronRight />
          </button>
        </div>

        {!wide && (
          <div className="header-side header-side-end">
            <button
              type="button"
              className="icon-btn"
              aria-label="תפריט"
              onClick={() => navigate(`/${spaceKey}/menu`)}
            >
              <MenuIcon />
            </button>
            {searchButton}
          </div>
        )}
      </div>

      {status !== 'current' && (
        <div className="back-to-current">
          <button type="button" className="chip-btn" onClick={backToCurrent}>
            חזרה לחודש הנוכחי
          </button>
        </div>
      )}
    </header>
  );
}
