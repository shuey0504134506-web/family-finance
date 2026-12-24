import { AiCard } from './AiCard';
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { AI_SUPPORTED, useAiAccess } from "../../services/aiService";
import { useReadyAuth } from "../auth/AuthContext";
import { useSpace } from "../spaces/SpaceRoute";
import { useAiActivity } from "./aiSession";

/** כפתור "סקירת AI" במסך הבית: שורה בסגנון הכרטיסים, מתחת לכפתורי ההוספה. מוצג רק למשתמש שהגדיר מפתח אישי. */
export function AiEntryButton() {
  const navigate = useNavigate();
  const { user } = useReadyAuth();
  const space = useSpace();
  const allowed = useAiAccess(user.uid, (user as { offlineOnly?: boolean }).offlineOnly === true);
  const activity = useAiActivity(user.uid);
  useEffect(() => {
    if (!AI_SUPPORTED || !allowed) return;
    // Download only the UI code, after the home screen has had a chance to paint.
    // No AI calls or financial data are prefetched here.
    const preload = () => { void import('./AiReviewScreen').catch(() => undefined); };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(preload, { timeout: 1500 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(preload, 200);
    return () => window.clearTimeout(id);
  }, [allowed]);
  if (!AI_SUPPORTED || !allowed) return null;
  const hint =
    activity === "busy"
      ? "חושב על השאלה…"
      : activity === "unread"
        ? "יש תשובה חדשה"
        : "שאל שאלות על הנתונים שלך";
  return <AiCard title="סקירת AI" description={hint} activity={activity}
    onClick={() => navigate(`/${space.key}/ai`)} />;
}
