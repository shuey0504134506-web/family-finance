/** Only data that affects the selected month's actual totals may block them. */
export function homeMonthLoading(isBusiness: boolean, countedBusinessCount: number, householdLoading: boolean, businessLoading: boolean): boolean {
  return isBusiness ? businessLoading : householdLoading || (countedBusinessCount > 0 && businessLoading);
}
