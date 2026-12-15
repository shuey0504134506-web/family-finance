import { useSpaces } from '../spaces/SpacesContext';
import { useSpace } from '../spaces/SpaceRoute';
import { useReadyAuth } from '../auth/AuthContext';
import { AI_SUPPORTED, useAiAccess, useAiActionAccess } from '../../services/aiService';
import { SpaceMenu } from './SpaceMenu';

/** תפריט ראשי: מסך מלא עם אותה כותרת וחזרה כמו בהגדרות ובחיפוש. */
export function MenuScreen() {
  const space = useSpace();
  const { nameOf } = useSpaces();
  const { user } = useReadyAuth();
  const offline = (user as { offlineOnly?: boolean }).offlineOnly === true;
  const aiAllowed = useAiAccess(user.uid, offline);
  const actionsAllowed = useAiActionAccess(user.uid, offline);
  return <SpaceMenu space={space} name={nameOf(space)} allowAi={AI_SUPPORTED && aiAllowed} allowAiActions={AI_SUPPORTED && actionsAllowed} />;
}
