import { useSpaces } from '../../../src/features/spaces/SpacesContext';
import { useSpace } from '../../../src/features/spaces/SpaceRoute';
import { SpaceMenu } from '../../../src/features/menu/SpaceMenu';
import { useController } from './useController';

/** תפריט מקומי בטלפון: כולל שחזור סיסמה ויציאה. */
export function PhoneMenu() {
  const space = useSpace();
  const { nameOf } = useSpaces();
  const controller = useController();
  return <SpaceMenu space={space} name={nameOf(space)} onLogout={() => void controller.logout()} />;
}
