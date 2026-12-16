// A deep link (for example, a weekly backup notification) has no list entry behind it.
// Replace it when returning to the list so the next Back reaches the original screen.
export function sectionNavigation(id:string|null){
  return {replace:id===null,state:id?{fromList:true}:undefined};
}
