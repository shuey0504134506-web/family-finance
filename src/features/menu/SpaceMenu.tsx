import { Link } from 'react-router-dom';
import { ChevronLeft } from '../../components/icons';
import { ScreenHeader } from '../../components/ScreenHeader';
import type { Space } from '../../domain/spaces';
import { menuRows,menuGroups } from './menuRows';

export function SpaceMenu({ space, name, allowAi, allowAiActions, onLogout }: {
  space: Space; name: string; allowAi?: boolean; allowAiActions?: boolean; onLogout?: () => void;
}) {
  const rows = menuRows(space, { allowAi, allowAiActions, allowRecovery: !!onLogout });
  return (
    <div className="app-shell">
      <ScreenHeader title={`תפריט · ${name}`} />
      <main className="content">
        <nav className="stack" aria-label="תפריט">
          {menuGroups(rows).map(g=><section key={g.title}><h2 className="subhead">{g.title}</h2><div className="acc-list">{g.items.map((row) => (
            <Link key={row.to} className="acc-trigger acc-link" to={row.to} state={row.state}>
              <span>{row.label}</span>
              <span className="acc-chevron" aria-hidden="true">
                <ChevronLeft />
              </span>
            </Link>
          ))}</div></section>)}
        </nav>
        {onLogout && <p className="auth-footer-link">
          <button type="button" className="link-btn" onClick={onLogout}>
            יציאה מהחשבון
          </button>
        </p>}
      </main>
    </div>
  );
}
