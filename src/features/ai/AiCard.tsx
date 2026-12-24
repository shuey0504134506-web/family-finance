/** Shared presentation; the two entry points keep independent access and navigation. */
export function AiCard({title, description, activity, disabled, onClick}: {
  title: string;
  description: string;
  activity?: 'busy' | 'unread' | null;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="card ai-card"
      data-activity={activity ?? undefined}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="ai-card-icon" aria-hidden="true">
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
          <path d="M19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z" />
        </svg>
      </span>
      <span className="ai-card-text">
        <b>{title}</b>
        <span>{description}</span>
      </span>
      <span className="ai-card-chevron" aria-hidden="true">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M9 5l7 7-7 7" />
        </svg>
      </span>
    </button>
  );
}
