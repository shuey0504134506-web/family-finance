import { type UpdateInfo } from '../../native/appUpdate';
import { ReleaseChanges, UpdateAction, useUpdateRunner } from '../../native/updateControls';

export function NotificationUpdate({ info, onStart }: { info: UpdateInfo; onStart: () => void }) {
  const runner = useUpdateRunner(info);
  return (
    <>
      <ReleaseChanges changes={info.changes} changesEn={info.changesEn} />
      <UpdateAction info={info} runner={runner} onStart={onStart} />
    </>
  );
}
