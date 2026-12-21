import { useCallback, useEffect, useState } from 'react';
import {
  approveExistingAccounts,
  deleteAccountByAdmin,
  loadAdminOverview,
  setAccountStatus,
  setApprovalRequired,
  subscribeApprovalRequired,
  type AdminOverview,
  type AdminUserRow,
} from '../../services/adminService';

export function useAdminAccounts() {
  const [needsVerification, setNeedsVerification] = useState(false);
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [confirmBlock, setConfirmBlock] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [approvalRequired, setApprovalRequiredState] = useState<boolean | null>(null);
  const [approvalBusy, setApprovalBusy] = useState(false);
  useEffect(() => subscribeApprovalRequired(setApprovalRequiredState), []);
  const toggleApproval = async () => {
    if (approvalRequired === null) return;
    setApprovalBusy(true);
    setActionError(null);
    try {
      await setApprovalRequired(!approvalRequired);
    } catch {
      setActionError(
        'השינוי נכשל. אם כללי האבטחה החדשים עוד לא פורסמו, יש לפרוס אותם קודם. אחרת, לבדוק חיבור ולנסות שוב.',
      );
    } finally {
      setApprovalBusy(false);
    }
  };

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    setNeedsVerification(false);
    loadAdminOverview()
      .then(setData)
      .catch((e: { code?: string }) => {
        if (e.code === 'functions/permission-denied' || e.code === 'functions/unauthenticated')
          setNeedsVerification(true);
        setError(
          e.code === 'functions/permission-denied'
            ? 'אין הרשאה.'
            : e.code === 'functions/not-found' || e.code === 'functions/unavailable'
              ? 'פונקציות השרת עוד לא פורסמו. יש לבצע את ההוראות בקובץ docs/ADMIN_SETUP.md.'
              : 'לא הצלחנו לטעון את הנתונים. יש לבדוק חיבור ולנסות שוב.',
        );
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  const change = async (row: AdminUserRow, status: 'approved' | 'pending' | 'blocked') => {
    setBusyUid(row.uid);
    setActionError(null);
    setConfirmBlock(null);
    try {
      await setAccountStatus(row.uid, status);
      load();
    } catch {
      setActionError('הפעולה נכשלה. יש לבדוק חיבור ולנסות שוב.');
    } finally {
      setBusyUid(null);
    }
  };

  const remove = async (row: AdminUserRow) => {
    setBusyUid(row.uid);
    setActionError(null);
    setConfirmDelete(null);
    try {
      await deleteAccountByAdmin(row.uid);
      setNotice('החשבון נמחק.');
      load();
    } catch {
      setActionError('המחיקה נכשלה. יש לבדוק חיבור ולנסות שוב.');
    } finally {
      setBusyUid(null);
    }
  };

  const approveAll = async () => {
    setConfirmAll(false);
    setActionError(null);
    try {
      const n = await approveExistingAccounts();
      setNotice(`אושרו ${n} חשבונות.`);
      load();
    } catch {
      setActionError('הפעולה נכשלה. יש לבדוק חיבור ולנסות שוב.');
    }
  };

  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  return {
    needsVerification,
    data,
    error,
    loading,
    busyUid,
    confirmBlock,
    setConfirmBlock,
    confirmAll,
    setConfirmAll,
    confirmDelete,
    setConfirmDelete,
    actionError,
    setActionError,
    notice,
    setNotice,
    approvalRequired,
    approvalBusy,
    toggleApproval,
    load,
    change,
    remove,
    approveAll,
  };
}
