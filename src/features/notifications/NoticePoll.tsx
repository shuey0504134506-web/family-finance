import { useRef, useState } from 'react';
import type { NoticeSurvey } from '../../domain/noticeSurvey';
import { useLang } from '../../i18n/useLang';
import { submitNoticeVote } from '../../services/noticeVoteService';

export function NoticePoll({ uid, survey }: { uid: string; survey: NoticeSurvey }) {
  // A reply belongs to this particular account and survey, never the next one shown.
  return <SurveyControls key={JSON.stringify([uid, survey.id])} uid={uid} survey={survey} />;
}

function SurveyControls({ uid, survey }: { uid: string; survey: NoticeSurvey }) {
  useLang();
  const [saved, setSaved] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const submitting = useRef(false);
  const answer = survey.choice ?? saved;

  async function send(choice: number) {
    if (submitting.current || answer !== undefined) return;
    submitting.current = true;
    setBusy(true);
    setFailed(false);
    try {
      setSaved(await submitNoticeVote(uid, survey.id, choice, survey.options.length));
    } catch {
      submitting.current = false;
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return <section className="stack notice-links" aria-label={survey.question} aria-busy={busy} translate="no">
    <strong translate="no">{survey.question}</strong>
    {answer === undefined ? <>
      <small>בחירה אחת לחשבון. לחיצה שולחת את התשובה.</small>
      {survey.options.map((option, index) => <button type="button" className="btn btn-outline" key={option}
        disabled={busy} translate="no" onClick={() => void send(index)}>{option}</button>)}
      {failed && <span role="alert">לא ניתן לשלוח את התשובה. אפשר לנסות שוב.</span>}
    </> : <p role="status">תודה על ההשתתפות! הבחירה שלך - <span translate="no">{survey.options[answer]}</span></p>}
  </section>;
}
