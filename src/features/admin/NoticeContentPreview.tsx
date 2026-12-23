import type { Content } from '../../../functions/notice-content.mjs';
import './noticeExtras.css';
export function NoticeContentPreview({ content }: { content: Content }) {
  const { buttons, poll } = content;
  return (
    <div className="stack notice-extras">
      {buttons.map(({ label, target }, i) => {
        const external = target.startsWith('https://');
        const caption = (
          <span>
            {label}
            {external && <small dir="ltr">{new URL(target).host} ↗</small>}
          </span>
        );
        const style = 'btn btn-' + (i ? 'outline' : 'primary');
        return (
          <span className={style} key={i}>
            {caption}
          </span>
        );
      })}
      {poll && (
        <section className="stack">
          <strong>{poll.question}</strong>

          <small>בחירה אחת לחשבון. לחיצה שולחת את התשובה.</small>
          {poll.options.map((option, i) => (
            <button type="button" className="btn btn-outline" key={i} disabled>
              {option}
            </button>
          ))}
        </section>
      )}
    </div>
  );
}
