import { useEffect, type ReactNode } from 'react';
import { autoDetectLang, changeLang } from '../i18n/lang';
import { useLang } from '../i18n/useLang';

/**
 * שורת הכותרת של כל מסכי הכניסה (דף הנחיתה, כניסה, הרשמה, נעילה ועוד):
 * מצד ההתחלה הסימבל עם "ניהול כספים", ובצד הסוף כפתור החלפת שפה אחד.
 * הסימבל והשם מופיעים רק כאן, ולכן המסכים עצמם לא מציגים לוגו משלהם.
 */
export function AuthBar({ heading = false, controls }: { heading?: boolean; controls?: ReactNode }) {
  const lang = useLang();
  useEffect(() => {
    autoDetectLang();
  }, []);
  const Name = heading ? 'h1' : 'span';
  return (
    <header className={controls?"landing-bar":"landing-bar access-bar"}>
      <div className="landing-brand">
        <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" width={40} height={40} draggable={false} />
        <div><Name className="landing-brand-name">ניהול כספים</Name>{!controls&&<small style={{display:"block"}}>{lang==="he"?"הכסף שלכם. השליטה שלכם.":"Your money. Your control."}</small>}</div>
      </div>
      <div className="landing-bar-actions">
        {controls}
        <div className="landing-lang-options" role="group" aria-label="שפת הממשק">
          <button type="button" className="landing-lang" lang="he" aria-pressed={lang === 'he'} onClick={() => changeLang('he')}>עברית</button>
          <button type="button" className="landing-lang" lang="en" aria-pressed={lang === 'en'} onClick={() => changeLang('en')}>English</button>
        </div>
      </div>
    </header>
  );
}
