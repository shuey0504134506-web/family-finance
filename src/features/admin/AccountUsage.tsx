import { useEffect, useState } from 'react';
import { loadAiUsage } from '../../services/adminService';

export function AccountUsage({ uid }: { uid: string }) {
  const [usage, set] = useState<{ requests: number; tokens: number }>();
  useEffect(() => {
    let active = true;
    void loadAiUsage(uid)
      .then((result) => {
        if (active) set(result);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [uid]);
  if (!usage) return null;
  return (
    <div>
      <dt>שימוש ב־AI החודש</dt>
      <dd>
        {usage.requests} בקשות · {usage.tokens.toLocaleString()} טוקנים שדווחו
      </dd>
    </div>
  );
}
