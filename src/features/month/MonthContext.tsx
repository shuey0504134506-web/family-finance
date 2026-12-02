import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  addMonths,
  currentYearMonth,
  monthStatus,
  todayIso,
  type MonthStatus,
  type YearMonth,
} from '../../domain/dates';

interface MonthContextValue {
  /** החודש שהמשתמש צופה בו. כל הנתונים באפליקציה מתייחסים אליו. */
  selected: YearMonth;
  /** החודש הנוכחי האמיתי (מתעדכן אם האפליקציה נשארת פתוחה בחצות) */
  current: YearMonth;
  today: string;
  status: MonthStatus;
  goPrevious: () => void;
  goNext: () => void;
  backToCurrent: () => void;
  setMonth: (ym: YearMonth) => void;
}

const MonthContext = createContext<MonthContextValue | null>(null);

export function MonthProvider({ children }: { children: ReactNode }) {
  const [today, setToday] = useState(todayIso);
  const current = today.slice(0, 7);
  const [selected, setSelected] = useState<YearMonth>(() => currentYearMonth());

  // אם האפליקציה נשארת פתוחה במעבר בין חודשים, "החודש הנוכחי" מתעדכן.
  // מי שצפה בחודש הנוכחי הישן ממשיך אוטומטית לחודש החדש.
  useEffect(() => {
    const refresh = () => {
      const date = todayIso();
      const nextMonth = date.slice(0, 7);
      setToday(date);
      if (nextMonth !== current) setSelected(m => m === current ? nextMonth : m);
    };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [current]);

  const goPrevious = useCallback(() => setSelected((m) => addMonths(m, -1)), []);
  const goNext = useCallback(() => setSelected((m) => addMonths(m, 1)), []);
  const backToCurrent = useCallback(() => setSelected(current), [current]);

  const value = useMemo<MonthContextValue>(
    () => ({
      selected,
      current,
      today,
      status: monthStatus(selected, current),
      goPrevious,
      goNext,
      backToCurrent,
      setMonth: setSelected,
    }),
    [selected, current, today, goPrevious, goNext, backToCurrent],
  );

  return <MonthContext.Provider value={value}>{children}</MonthContext.Provider>;
}

export function useMonth(): MonthContextValue {
  const value = useContext(MonthContext);
  if (!value) throw new Error('useMonth must be used inside MonthProvider');
  return value;
}
