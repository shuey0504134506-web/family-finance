import {ChoiceSelector} from '../../components/ChoiceSelector';
import { CURRENCY_CODES, CURRENCY_NAMES, CURRENCY_SYMBOLS, type CurrencyCode } from '../../domain/currency';
import { changeLang, getLang, type Lang } from '../../i18n/lang';
import { saveSettings } from '../../services/accountService';
import { useReadyAuth } from '../auth/AuthContext';
import { useSyncNotice } from '../sync/SyncNotice';
import { useSettings } from './SettingsContext';
import { useManualRate } from '../../components/ManualRateDialog';
import { todayIso } from '../../domain/dates';

/** שפת הממשק (במכשיר הזה) והמטבע הראשי של החשבון. */
export function LanguageCurrencySection() {
  const { user } = useReadyAuth();
  const settings = useSettings();
  const { reportFailure } = useSyncNotice();
  const manualRate=useManualRate(user.uid,(user as {offlineOnly?:boolean}).offlineOnly===true);

  const changeMainCurrency = async (currency: CurrencyCode) => {
    if (currency !== settings.currency && !await manualRate.ensure(todayIso(),settings.currency,currency,true)) return;
    saveSettings(user.uid, {
      titheBps: settings.titheBps,
      countBusinessTithePayments: settings.countBusinessTithePayments,
      businessTransferMode: settings.businessTransferMode,
      annualMode: settings.annualMode,
      currency,
      currencyChangedAt: currency === settings.currency ? settings.currencyChangedAt : Date.now(),
    }).catch(() => reportFailure('לא הצלחנו לסנכרן את ההגדרות. יש לנסות שוב.'));
  };

  return (
    <form className="settings-form" onSubmit={(e) => e.preventDefault()} noValidate>
      <div className="field">
        <ChoiceSelector<Lang> label="שפה" value={getLang()} options={['he','en']}
          render={lang=>lang==='he'?<span lang="he">עברית</span>:<span lang="en">English</span>}
          onChange={changeLang}/>
        <div className="field-hint">נשמר במכשיר הזה בלבד.</div>
      </div>

      <div className="field">
        <ChoiceSelector label="מטבע ראשי" value={settings.currency} options={CURRENCY_CODES}
          render={code=><>{CURRENCY_NAMES[code]} ({CURRENCY_SYMBOLS[code]})</>}
          onChange={changeMainCurrency}/>
        <div className="field-hint">
          בו מוצגים היתרה המרכזית, התקציב והמעשרות. פעולות במטבע אחר מומרות אליו אוטומטית לפי שער יום הפעולה,
          וגם נתונים מהעבר.
        </div>
      </div>

      <p className="muted small">
        החלפת המטבע משנה רק את התצוגה. הסכום והמטבע המקוריים נשמרים. את מטבע ההזנה קובעים בברירות המחדל להוספה.
      </p>
      {manualRate.dialog}
    </form>
  );
}
