import type {ReactNode} from 'react';

type Props<T extends string> = {
  label: string;
  value: T;
  options: readonly T[];
  render: (option:T)=>ReactNode;
  onChange: (option:T)=>void;
  stacked?: boolean;
};

export function ChoiceSelector<T extends string>({label,value,options,render,onChange,stacked}:Props<T>){
  return <>
    <span className="field-label">{label}</span>
    <div role="group" aria-label={label} className={stacked?'segmented segmented-stack':'segmented choice-grid'}>
      {options.map(option=><button key={option} type="button" aria-pressed={option===value}
        onClick={()=>{if(option!==value)onChange(option);}}>
        {render(option)}
      </button>)}
    </div>
  </>;
}
