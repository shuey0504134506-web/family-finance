import type {ReactNode} from 'react';

type Props<T extends string> = {
  label: string;
  value: T;
  options: readonly T[];
  render: (option:T)=>ReactNode;
  onChange: (option:T)=>void;
  bubbles?: boolean;
  stacked?: boolean;
};

export function ChoiceSelector<T extends string>({label,value,options,render,onChange,stacked,bubbles}:Props<T>){
  return <>
    <span className="field-label">{label}</span>
    <div role="group" aria-label={label} className={bubbles ? 'chip-group' : stacked?'segmented segmented-stack':'segmented choice-grid'}>
      {options.map(option=><button className={bubbles ? 'chip-option' : undefined} key={option} type="button" aria-pressed={option===value}
        onClick={()=>{if(option!==value)onChange(option);}}>
        {render(option)}
      </button>)}
    </div>
  </>;
}
