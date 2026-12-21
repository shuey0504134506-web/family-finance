import { useLocation as useOrderLocation } from 'react-router-dom';
import { useMemo, useState } from 'react';
import { ScreenHeader } from '../../components/ScreenHeader';
import { inSpace } from '../../domain/spaces';
import { useStandingOrders } from '../../hooks/useStandingOrders';
import { useRevealOpen } from '../../hooks/useRevealOpen';
import { AccordionItem } from '../settings/Accordion';
import { useReadyAuth } from '../auth/AuthContext';
import { useSpaces } from '../spaces/SpacesContext';
import { useSpace } from '../spaces/SpaceRoute';
import { OrderDetails } from './OrderDetails';
import { Suggestions } from './Suggestions';

/** "הוראות הקבע שלי": כל ההוראות של המרחב, פרטים ועריכה, והצעות להפוך פעולות שחוזרות להוראת קבע. */
export function StandingOrdersScreen() {
  const { user } = useReadyAuth();
  const space = useSpace();
  const { nameOf } = useSpaces();
  const { orders: all, loading, error } = useStandingOrders(user.uid);
  const orders = useMemo(() => all.filter((o) => inSpace(o, space)), [all, space]);
  const { hash } = useOrderLocation();
  const [openId, setOpenId] = useState<string | null>(() =>
    /^#tel_[a-f0-9]{32}$/.test(hash) ? hash.slice(1) : null,
  );
  useRevealOpen(openId);
  const toggle = (id: string) => setOpenId((cur) => (cur === id ? null : id));

  return (
    <div className={`app-shell scope-${space.scope}`}>
      <ScreenHeader title={`הוראות הקבע שלי · ${nameOf(space)}`} />
      <main className="content" aria-busy={loading}>
        <p className="setup-tip">
          הוראת קבע היא הכנסה או הוצאה שחוזרת כל חודש באותו תאריך ונרשמת אוטומטית. מסמנים אותה בטופס ההוספה, תחת
          &quot;פרטים נוספים&quot;.
        </p>

        {error ? (
          <div className="card error-card" role="alert">
            לא הצלחנו לטעון את הוראות הקבע. יש לבדוק את החיבור ולנסות שוב.
          </div>
        ) : loading ? (
          <div className="card notice-card" role="status">
            טוען…
          </div>
        ) : orders.length === 0 ? (
          <div className="card notice-card">
            עדיין אין הוראות קבע. אפשר לסמן &quot;הוראת קבע&quot; בהוספת הכנסה או הוצאה, או לאשר הצעה מהרשימה
            שלמטה.
          </div>
        ) : (
          <div className="acc-list">
            {orders.map((order) => (
              <AccordionItem
                key={order.id}
                id={order.id}
                title={`${order.name} · ${order.type === 'income' ? 'הכנסה' : 'הוצאה'}`}
                open={openId === order.id}
                onToggle={toggle}
              >
                <OrderDetails
                  uid={user.uid}
                  order={order}
                  spaceKey={space.key}
                  onDeleted={() => setOpenId(null)}
                />
              </AccordionItem>
            ))}
          </div>
        )}

        {/* ההצעות נטענות רק אחרי שההוראות הקיימות הוצגו, כדי שהמסך ייפתח מיד */}
        {!loading && !error && <Suggestions uid={user.uid} orders={orders} space={space} />}
      </main>
    </div>
  );
}
