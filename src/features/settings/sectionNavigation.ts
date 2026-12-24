export const SECTION_PARAM = 's';

export function sectionParams(previous: URLSearchParams, id: string | null): URLSearchParams {
  const next = new URLSearchParams(previous);
  next.delete('panel');
  if (id) next.set(SECTION_PARAM, id);
  else next.delete(SECTION_PARAM);
  return next;
}

export function sectionNavigation(id: string | null) {
  return { replace: id === null, state: id ? { fromList: true } : undefined };
}


export function sectionBack(index:number|undefined,fromList?:boolean){
  return (index??0)>0||fromList===true;
}
