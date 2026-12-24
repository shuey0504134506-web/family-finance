import {useSearchParams} from 'react-router-dom';
import {ChequeSettings} from '../home/ChequeSettings';
import {DataSection} from './DataSection';
import {FormulasSection} from './FormulasSection';

export function ManageSection(){
  const [params]=useSearchParams();
  const panel=params.get('panel')??'cheques';
  return <div className="stack" key={panel}>
    <details className="settings-group" open={panel==='cheques'}>
      <summary>מועד רישום צ׳קים</summary><ChequeSettings/>
    </details>
    <details className="settings-group" open={panel==='formulas'}>
      <summary>מעשרות וחישובים</summary><FormulasSection/>
    </details>
    <details className="settings-group" open={panel==='backup'}>
      <summary>גיבוי ושחזור</summary><DataSection/>
    </details>
  </div>;
}
