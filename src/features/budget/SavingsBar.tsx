import {Amount} from '../../components/Amount';
import {savingsProgress} from '../../domain/budget';

export function SavingsBar({goal, balance}: {goal: number; balance: number}) {
  const progress = savingsProgress(goal, balance);
  return <>
    <div className="budget-bar budget-ok" role="progressbar" aria-label="יעד חיסכון חודשי"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent}>
      <div style={{width: `${progress.percent}%`}} />
    </div>
    <div className="row-between small savings-details">
      <span>יתרת החודש <Amount agorot={balance} className={balance < 0 ? 'tone-expense' : undefined}/> ({progress.percent}%)</span>
      {progress.status === 'exceeded' ? (
        <span className="tone-income">עברנו את יעד החיסכון ב-<Amount agorot={progress.exceededAgorot}/></span>
      ) : progress.status === 'reached' ? (
        <span className="tone-income">הגענו ליעד החיסכון החודשי</span>
      ) : (
        <span className="muted">עוד <Amount agorot={progress.missingAgorot}/> ליעד החיסכון</span>
      )}
    </div>
  </>;
}
