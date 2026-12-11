import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { AuthBar } from '../../components/AuthBar';
import { Modal } from '../../components/Modal';
import { ChevronLeft, ChevronRight } from '../../components/icons';
import { usePrivacyLabel } from '../privacy/privacyLabel';
import { detectDevice, isMobileKind } from '../../domain/device';
import { InstallOfferButton } from '../install/InstallOffers';
import { useIsWide } from '../../hooks/useIsWide';
import { useLang } from '../../i18n/useLang';

const SHOTS: Array<{ id: string; title: string; text: string }> = [
  { id: 'home', title: 'מסך הבית', text: 'מאזן החודש במבט אחד: כמה נכנס, כמה יצא וכמה נשאר, בלי חישובים. מכאן מוסיפים הכנסה או הוצאה בלחיצה.' },
  { id: 'business', title: 'ניהול העסק', text: 'חשבון עסקי עם הכנסות, הוצאות ורווח נטו בנפרד מהבית.' },
  { id: 'income-list', title: 'רשימת הכנסות', text: 'ריכוז ההכנסות של החודש לפי תאריך, מקור וסכום.' },
  { id: 'expenses', title: 'רשימת ההוצאות', text: 'כל ההוצאות של החודש לפי תאריך, עם קטגוריה וסכום. לוחצים על פעולה כדי לערוך או למחוק.' },
  { id: 'add', title: 'הוספת הוצאה', text: 'רישום הוצאה חדשה עם סכום, קטגוריה ופרטים נוספים.' },
  { id: 'income', title: 'הוספת הכנסה', text: 'רישום ההכנסות מכל מקור, בצורה מסודרת.' },
  { id: 'budget', title: 'תקציב', text: 'קובעים תקציב לכל קטגוריה ורואים בזמן אמת כמה נוצל ממנו.' },
  { id: 'summary', title: 'סיכומים והשוואות', text: 'סיכום החודש והשנה והשוואה לתקופות קודמות, כדי להבין לאן הולך הכסף.' },
  { id: 'comparison', title: 'השוואה בין חודשים', text: 'השוואת הוצאות והכנסות בין חודשים לפי קטגוריה.' },
  { id: 'tithes', title: 'מעשרות', text: 'חישוב מעשרות אוטומטי לפי ההכנסות, עם מעקב אחרי מה ששולם ומה שנשאר.' },
  { id: 'debts', title: 'חובות', text: 'רישום חובות ומעקב אחר פירעון.' },
  { id: 'standing', title: 'הוראות הקבע שלי', text: 'הוצאות והכנסות שחוזרות כל חודש נרשמות מעצמן, והמערכת מציעה לזהות פעולות קבועות שעוד לא סומנו.' },
  { id: 'search', title: 'חיפוש מהיר', text: 'מוצאים כל פעולה לפי שם, קטגוריה, הערה, סכום או תאריך, עם סינון להכנסות או להוצאות.' },
  { id: 'import', title: 'ייבוא נתונים מהבנק', text: 'מעלים קובץ תנועות מהבנק או מחברת האשראי, והאפליקציה מזהה את מבנה הקובץ ומסווגת את הקטגוריות.' },
  { id: 'tasks', title: 'רשימת משימות', text: 'משימות עם תזכורת אופציונלית שקופצת בכניסה לאפליקציה, ומסמנים "בוצע" בלחיצה.' },
  { id: 'shopping', title: 'רשימת קניות', text: 'רשימת פריטים לקנייה, ומסמנים "נקנה" תוך כדי הקנייה.' },
  { id: 'backup', title: 'גיבוי ושחזור', text: 'כלי גיבוי ושחזור מתוך הגדרות האפליקציה.' },
  { id: 'settings', title: 'הגדרות', text: 'התאמה אישית של חשבון, שפה, אבטחה ורקע.' },
  { id: 'help', title: 'מרכז העזרה', text: 'הדרכות והסברים על הפונקציות באפליקציה.' },
  { id: 'notifications', title: 'התראות והודעות', text: 'ריכוז הודעות ועדכונים בתוך האפליקציה.' },
];

const SHOT_REVISION = 'welcome-13';

const ABOUT =
  'ראו מה נכנס, מה יצא ומה נשאר, בבית ובעסק.';

/** גלילה במגע, חצים והחלפה אוטומטית שאפשר לעצור. */
function Slides({ set, base }: { set: 'phone' | 'desktop'; base: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const countFormat = useLang() === 'he' ? 'he-IL' : 'en';
  const n = SHOTS.length;

  const go = useCallback((i: number) => {
    const el = track.current?.children[(i + n) % n] as HTMLElement | undefined;
    const viewport = track.current;
    if (!el || !viewport) return;
    // Scroll only the track: advancing a slide must never move the landing page.
    viewport.scrollBy({ left: el.getBoundingClientRect().left - viewport.getBoundingClientRect().left, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, [n]);

  useEffect(() => {
    const t = track.current;
    if (!t) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting && e.intersectionRatio > 0.6) setActive(Array.from(t.children).indexOf(e.target));
        }
      },
      { root: t, threshold: [0.6] },
    );
    Array.from(t.children).forEach((c) => io.observe(c));
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (paused || hovered || focused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => go(active + 1), 5200);
    return () => window.clearInterval(id);
  }, [paused, hovered, focused, active, go]);

  return (
    <section
      className={`slides slides-${set}`}
      aria-roledescription="carousel"
      aria-label="הצצה לתוכנה"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onTouchStart={() => setPaused(true)}
      onFocus={() => setFocused(true)}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
    >
      <div className="slides-track" ref={track} tabIndex={0}>
        {SHOTS.map((s, i) => {
          const imageSet = set;
          const updatedHome = imageSet === 'desktop' && s.id === 'home';
          return (
            <figure key={s.id} className="slide" aria-roledescription="slide" aria-label={`${i + 1} / ${n}`}>
              <div className="slide-box">
                <div className={`slide-frame slide-frame-${imageSet}`}>
                  <img
                    src={`${base}landing/${imageSet}/${s.id}.webp?v=${updatedHome ? 'welcome-14-home' : SHOT_REVISION}`}
                    alt={s.title}
                    loading={i === 0 ? 'eager' : 'lazy'}
                    width={imageSet === 'phone' ? 300 : updatedHome ? 1536 : 1363}
                    height={imageSet === 'phone' ? 650 : updatedHome ? 1055 : 936}
                    draggable={false}
                  />
                </div>
              </div>
              <figcaption>
                <strong>{s.title}</strong>
                <span>{s.text}</span>
              </figcaption>
            </figure>
          );
        })}
      </div>
      <div className="slides-nav">
        <button type="button" className="slides-arrow" aria-label="הקודם" onClick={() => go(active - 1)}>
          <ChevronRight />
        </button>
        <span className="slides-count" dir="ltr">{new Intl.NumberFormat(countFormat).format(active + 1)} / {n}</span>
        <button type="button" className="slides-arrow" aria-label="הבא" onClick={() => go(active + 1)}>
          <ChevronLeft />
        </button>
        <button type="button" className="slides-arrow" aria-label={paused ? 'הפעלת הקרוסלה' : 'השהיית הקרוסלה'} onClick={() => setPaused(value => !value)}>
          <span aria-hidden="true">{paused ? '▶' : 'Ⅱ'}</span>
        </button>
      </div>
    </section>
  );
}

/** דף הנחיתה הציבורי: כניסה, הרשמה, התקנה והצצה לתוכנה. */
export function LandingScreen() {
  useLang();
  const navigate = useNavigate();
  const { state } = useLocation();
  const privacyLabel = usePrivacyLabel();
  const wide = useIsWide();
  const compact = !useIsWide('(min-width: 481px)');
  const [tour, setTour] = useState(false);
  useEffect(() => { if (!compact) setTour(false); }, [compact]);
  const set = isMobileKind(detectDevice(navigator)) || !wide ? 'phone' : 'desktop';

  return (
    <main className="landing">
      <AuthBar controls={<InstallOfferButton landing />} />
      <div className="landing-body">
        <section className="landing-side" aria-label="כניסה והתקנה">
          <header className="landing-intro">
            <h1>הכסף שלכם.<br /><span>השליטה שלכם.</span></h1>
          </header>
          <p className="landing-about">{ABOUT}</p>
          <div className="landing-actions">
            <div className="landing-account-actions">
              <button type="button" className="btn btn-primary" onClick={() => navigate('/signup', { state })}>יצירת חשבון</button>
              <button type="button" className="btn btn-secondary" onClick={() => navigate('/login', { state })}>כניסה</button>
            </div>
            {compact && <button type="button" className="btn btn-secondary landing-tour-link" aria-haspopup="dialog" onClick={() => setTour(true)}>
              <span aria-hidden="true">▶</span><span>הצצה לאפליקציה</span>
            </button>}
          </div>
        </section>
        {!compact && <div className="landing-stage">
          <Slides key={set} set={set} base={import.meta.env.BASE_URL} />
        </div>}
      </div>
      <p className="auth-footer-link landing-footer">
        <Link to="/privacy">{privacyLabel}</Link> · <Link to="/accessibility">הצהרת נגישות</Link>
      </p>
      {compact && tour && <div className="landing-compact-tour">
        <Modal title="הצצה לאפליקציה" onClose={() => setTour(false)}>
          <div className="landing-stage">
            <Slides set="phone" base={import.meta.env.BASE_URL} />
          </div>
          <button type="button" className="btn btn-secondary" onClick={() => setTour(false)}>סגירה</button>
        </Modal>
      </div>}
    </main>
  );
}
