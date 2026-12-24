import { Link, useLocation } from 'react-router-dom';
import { noticeDestination, type NoticeLink } from '../../domain/noticeLinks';
import { useSpaces } from '../spaces/SpacesContext';

export function NoticeLinks({ links, onOpen }: { links: readonly NoticeLink[]; onOpen?: () => void }) {
  const { spaces, defaultSpace } = useSpaces();
  const key = useLocation().pathname.split('/')[1];
  const space = spaces.find(item => item.key === key) ?? defaultSpace;
  return <div className="stack notice-links">
    {links.map(({ label, target }, index) => {
      const destination = noticeDestination(target, space.key);
      const className = 'btn btn-' + (index ? 'outline' : 'primary');
      if (!destination) return null;
      if (destination.kind === 'app') {
        return <Link key={index} className={className} to={destination.to} onClick={onOpen}>{label}</Link>;
      }
      return <a key={index} className={className} href={destination.href} target="_blank" rel="noopener noreferrer" onClick={onOpen}>
        <span>{label}<small dir="ltr">{destination.host} ↗</small></span>
      </a>;
    })}
  </div>;
}
