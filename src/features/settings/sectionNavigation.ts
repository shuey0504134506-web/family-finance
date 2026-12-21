export function sectionNavigation(id:string|null){
  return {replace:id===null,state:id?{fromList:true}:undefined};
}

export function sectionBack(index:number|undefined,fromList?:boolean){
  return (index??0)>0||fromList===true;
}
