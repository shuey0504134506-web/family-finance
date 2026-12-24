/** מסלולים שהשרת רשאי לדחות לצמיתות (כללי אבטחה). אצלם כתיבה שנדחתה נזרקת ולא נתקעת בתור. */
export const DROP_ON_DENIED = (path: string) => path.startsWith('approvals/') || path.startsWith('usage/');

export const isPermanent = (e: unknown): boolean => {
  const code = (e as { code?: string } | null)?.code ?? '';
  return (
    code === 'permission-denied' ||
    code === 'invalid-argument' ||
    code === 'failed-precondition' ||
    code.endsWith('/permission-denied')
  );
};
export const isNetwork = (e: unknown): boolean => {
  const code = (e as { code?: string } | null)?.code ?? '';
  return (
    code === 'unavailable' ||
    code === 'network-request-failed' ||
    code === 'deadline-exceeded' ||
    code.endsWith('/unavailable') ||
    e instanceof TypeError
  );
};
