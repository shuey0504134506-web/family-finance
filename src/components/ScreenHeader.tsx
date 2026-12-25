import { listNotice } from '../native/listNotice';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronRight, SearchIcon } from './icons';

/**
 * כותרת למסכים פנימיים: חץ חזרה (בצד ימין, כמקובל ב-RTL) וכותרת.
 * חזרה = חזרה לאחור בהיסטוריה, כמו כפתור Back של אנדרואיד. אם אין לאן
 * לחזור (פתיחה ישירה של המסך), חוזרים למסך הבית.
 */
export function ScreenHeader({ actions, rows, title, backTo, search, onBack, backDisabled, titleId, titleRef }: { actions?: React.ReactNode; rows?: string[][]; title: string; backTo?: string; search?: boolean | {type:"income"|"expense";scope:string}; onBack?: () => void; backDisabled?: boolean; titleId?: string; titleRef?: React.Ref<HTMLHeadingElement> }) {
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
        {actions}
        {rows ? <ExportList rows={rows} title={title}/> : search ? (
          <button type="button" className="icon-btn" aria-label="חיפוש" onClick={() => typeof search==='object' ? navigate('/search',{state:search}) : fromSearch ? navigate(-1) : navigate('/search')}>
            <SearchIcon />
          </button>
        ) : (
          <span className="screen-header-spacer" aria-hidden="true" />
        )}
      </div>
    </header>
  );
}

function ExportList({rows,title}:{rows:string[][];title:string}){
  async function download(){
    try{
      const {saveFile}=await import('../native/saveFile');
      const content=[title,...rows.map(row=>row.join(' · '))].join('\r\n');
      listNotice(await saveFile(title.replace(/[^\p{L}\p{N} -]/gu,'_').slice(0,70)+'.txt','\uFEFF'+content,'text/plain'));
    }catch{window.alert('שמירת הרשימה נכשלה. נסו שוב.');}
  }
  return <button type="button" className="icon-btn" disabled={!rows.length} aria-label="ייצוא רשימה" title="ייצוא רשימה" onClick={download}>
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>
  </button>;
}
