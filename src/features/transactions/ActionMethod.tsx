type Props = {
  phone: boolean;
  disabled: boolean;
  voice: boolean;
  phoneReady: boolean;
  onChange: (phone: boolean) => void;
};

export function ActionMethod({ phone, disabled, voice, phoneReady, onChange }: Props) {
  return (
    <div className="stack ai-action-method">
      <div role="group" aria-label="הוספת פעולות באמצעות AI" className="segmented ai-action-method-choices">
        <button type="button" aria-pressed={!phone} disabled={disabled} onClick={() => onChange(false)}>באמצעות האפליקציה</button>
        <button type="button" aria-pressed={phone} disabled={disabled} onClick={() => onChange(true)}>באמצעות הטלפון</button>
      </div>
      <div className="setup-tip" role="status" aria-atomic="true">
        {phone ? (phoneReady ? <>
          <p><strong>בפעם הראשונה</strong> חברו את מספר הטלפון שלכם לקו לפי ההנחיות למטה.</p>
          <p><strong>לרישום פעולה</strong> חייגו מהמספר המחובר, הקישו 1 ופעלו לפי ההנחיות. בסיום הקישו 1 לאישור.</p>
        </> : <p>לחיבור הקו יש להוסיף מפתח Groq בהגדרות מנועי AI.</p>) : <>
          <p><strong>הזנת פעולות</strong> {voice ? 'הקלידו או הכתיבו כל פעולה בשורה נפרדת. ציינו סכום, שם ואמצעי תשלום.' : 'הקלידו כל פעולה בשורה נפרדת. ציינו סכום, שם ואמצעי תשלום.'}</p>
          <p><strong>לפני השמירה</strong> לחצו על ״זיהוי פעולות״, בדקו את הפרטים ואשרו.</p>
        </>}
      </div>
    </div>
  );
}
