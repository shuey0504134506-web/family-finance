import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collection, collectionGroup, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { expect, vi, afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

/**
 * בדיקות ל-firestore.rules. דורשות את האמולטור של Firestore:
 *   npm run test:rules
 * (הפקודה מפעילה את האמולטור, מריצה את הבדיקות ומכבה אותו. נדרש Java.)
 */

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-family-finance',
    firestore: { rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8') },
  });
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  // כל הבדיקות הרגילות מניחות חשבונות שאושרו על ידי המנהל
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (const uid of ['alice', 'bob']) {
      await setDoc(doc(ctx.firestore(), `approvals/${uid}`), { status: 'approved', createdAt: 1 });
    }
  });
});

const alice = () => env.authenticatedContext('alice').firestore();
const bob = () => env.authenticatedContext('bob').firestore();
const anonymous = () => env.unauthenticatedContext().firestore();

function transaction(overrides: Record<string, unknown> = {}, id = 'tx1') {
  return {
    id,
    type: 'expense',
    amountAgorot: 12550,
    date: '2026-10-07',
    yearMonth: '2026-10',
    year: 2026,
    month: 10,
    counterparty: 'סופר',
    categoryId: 'household-expense-food',
    categoryName: 'מזון',
    paymentMethod: 'credit',
    note: '',
    titheStatus: 'liable',
    isTithePayment: false,
    createdAt: 1_790_000_000_000,
    updatedAt: 1_790_000_000_000,
    ...overrides,
  };
}

const userProfile = {
  privacyPolicyVersion: 1,
  firstName: 'דנה',
  lastName: 'כהן',
  email: 'dana@example.com',
  businessName: 'סטודיו',
  accountMode: 'both',
  createdAt: 1,
  updatedAt: 1,
};

describe('בידוד בין משתמשים', () => {
  it('משתמש יכול לכתוב ולקרוא את הפרופיל של עצמו', async () => {
    const profile = doc(alice(), 'users/alice');
    const { privacyPolicyVersion, ...withoutConsent } = userProfile;
    await assertFails(setDoc(profile, withoutConsent));
    await assertFails(setDoc(profile, { ...userProfile, privacyPolicyVersion: privacyPolicyVersion + 1 }));
    await assertSucceeds(setDoc(profile, userProfile));
    await assertFails(setDoc(profile, withoutConsent));
    await assertSucceeds(getDoc(doc(alice(), 'users/alice')));
  });

  it('אפשר לעדכן פרופיל שנוצר לפני הוספת אישור מדיניות הפרטיות', async () => {
    const legacyProfile: Partial<typeof userProfile> = { ...userProfile };
    delete legacyProfile.privacyPolicyVersion;
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users/alice'), legacyProfile);
    });
    await assertSucceeds(updateDoc(doc(alice(), 'users/alice'), { firstName: 'דינה', updatedAt: 2 }));
  });

  it('משתמש אחר לא יכול לקרוא את הפרופיל', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users/alice'), userProfile);
    });
    await assertFails(getDoc(doc(bob(), 'users/alice')));
  });

  it('משתמש לא מחובר לא יכול לקרוא או לכתוב', async () => {
    await assertFails(getDoc(doc(anonymous(), 'users/alice')));
    await assertFails(setDoc(doc(anonymous(), 'users/alice'), userProfile));
  });

  it('משתמש אחר לא יכול לקרוא או לכתוב פעולות של alice', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users/alice/businessTransactions/tx1'), transaction());
    });
    await assertFails(getDoc(doc(bob(), 'users/alice/businessTransactions/tx1')));
    await assertFails(setDoc(doc(bob(), 'users/alice/businessTransactions/tx2'), transaction({}, 'tx2')));
    await assertFails(deleteDoc(doc(bob(), 'users/alice/businessTransactions/tx1')));
  });

  it('אי אפשר לעקוף דרך collection group', async () => {
    await assertFails(getDocs(collectionGroup(bob(), 'businessTransactions')));
    await assertFails(getDocs(collectionGroup(bob(), 'householdTransactions')));
  });

  it('נתיבים אחרים חסומים לגמרי', async () => {
    await assertFails(setDoc(doc(alice(), 'somethingElse/x'), { a: 1 }));
    await assertFails(getDoc(doc(alice(), 'somethingElse/x')));
  });
});

describe('אימות פעולות כספיות', () => {
  const path = 'users/alice/householdTransactions/tx1';

  it('פעולה תקינה מתקבלת, בעסק ובמשק בית', async () => {
    await assertSucceeds(setDoc(doc(alice(), path), transaction()));
    await assertSucceeds(
      setDoc(doc(alice(), 'users/alice/businessTransactions/tx2'), transaction({ type: 'income' }, 'tx2')),
    );
  });

  it('סכום לא חיובי נדחה', async () => {
    await assertFails(setDoc(doc(alice(), path), transaction({ amountAgorot: 0 })));
    await assertFails(setDoc(doc(alice(), path), transaction({ amountAgorot: -100 })));
  });

  it('סכום שאינו שלם נדחה (אגורות חייבות להיות מספר שלם)', async () => {
    await assertFails(setDoc(doc(alice(), path), transaction({ amountAgorot: 100.5 })));
  });

  it('סכום מעל התקרה נדחה', async () => {
    await assertFails(setDoc(doc(alice(), path), transaction({ amountAgorot: 100_000_000_001 })));
  });

  it('תאריך לא תקין נדחה', async () => {
    await assertFails(setDoc(doc(alice(), path), transaction({ date: '2026-13-01', yearMonth: '2026-13' })));
    await assertFails(setDoc(doc(alice(), path), transaction({ date: '07/10/2026' })));
  });

  it('yearMonth שלא תואם לתאריך נדחה', async () => {
    await assertFails(setDoc(doc(alice(), path), transaction({ yearMonth: '2026-09' })));
  });

  it('סוג או אמצעי תשלום לא מוכרים נדחים', async () => {
    await assertFails(setDoc(doc(alice(), path), transaction({ type: 'transfer' })));
    await assertFails(setDoc(doc(alice(), path), transaction({ paymentMethod: 'bitcoin' })));
  });

  it('שדה לא מוכר או שדה חסר נדחים', async () => {
    await assertFails(setDoc(doc(alice(), path), transaction({ extra: 'x' })));
    const { note: _omitted, ...withoutNote } = transaction();
    void _omitted;
    await assertFails(setDoc(doc(alice(), path), withoutNote));
  });

  it('id שלא תואם למזהה המסמך נדחה', async () => {
    await assertFails(setDoc(doc(alice(), path), transaction({}, 'other-id')));
  });

  it('אי אפשר לשנות createdAt בעדכון, אבל אפשר לשנות הערה', async () => {
    await assertSucceeds(setDoc(doc(alice(), path), transaction()));
    await assertFails(updateDoc(doc(alice(), path), { createdAt: 5 }));
    await assertSucceeds(updateDoc(doc(alice(), path), { note: 'עודכן', updatedAt: 1_790_000_000_001 }));
  });

  it('אפשר למחוק פעולה של עצמך', async () => {
    await assertSucceeds(setDoc(doc(alice(), path), transaction()));
    await assertSucceeds(deleteDoc(doc(alice(), path)));
  });
});

describe('הגדרות וקטגוריות', () => {
  const settings = {
    titheBps: 1000,
    countBusinessTithePayments: true,
    businessTransferMode: 'positive-only',
    updatedAt: 1,
  };

  it('הגדרות תקינות מתקבלות', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/settings/main'), settings));
  });

  it('מטבע מוכר מתקבל, מטבע לא מוכר נדחה', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/settings/main'), { ...settings, currency: 'USD' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/settings/main'), { ...settings, currency: 'XXX' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/settings/main'), { ...settings, currency: 5 }));
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/settings/main'), { ...settings, annualMode: 'from-start' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/settings/main'), { ...settings, annualMode: 'x' }));
  });

  it('אחוז מעשר מחוץ לטווח נדחה', async () => {
    await assertFails(setDoc(doc(alice(), 'users/alice/settings/main'), { ...settings, titheBps: 20000 }));
    await assertFails(setDoc(doc(alice(), 'users/alice/settings/main'), { ...settings, titheBps: -1 }));
  });

  it('מצב העברה לא מוכר נדחה', async () => {
    await assertFails(
      setDoc(doc(alice(), 'users/alice/settings/main'), { ...settings, businessTransferMode: 'all' }),
    );
  });

  const category = {
    id: 'c1',
    scope: 'business',
    type: 'expense',
    name: 'ציוד',
    active: true,
    isDefault: false,
    sortOrder: 0,
    createdAt: 1,
    updatedAt: 1,
  };

  it('קטגוריה תקינה מתקבלת ושם ריק נדחה', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/categories/c1'), category));
    await assertFails(setDoc(doc(alice(), 'users/alice/categories/c1'), { ...category, name: '' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/categories/c1'), { ...category, scope: 'other' }));
  });
});

describe('תקציבים', () => {
  const budget = {
    id: 'household-expense-food',
    scope: 'household',
    categoryId: 'household-expense-food',
    amountAgorot: 150000,
    createdAt: 1,
    updatedAt: 1,
  };
  const path = 'users/alice/budgets/household-expense-food';

  it('תקציב תקין מתקבל', async () => {
    await assertSucceeds(setDoc(doc(alice(), path), budget));
  });

  it('סכום אפס, שלילי, לא שלם או גדול מדי נדחה', async () => {
    for (const amountAgorot of [0, -5, 10.5, 200000000000]) {
      await assertFails(setDoc(doc(alice(), path), { ...budget, amountAgorot }));
    }
  });

  it('מזהה שלא תואם לקטגוריה, או תחום לא מוכר, נדחה', async () => {
    await assertFails(setDoc(doc(alice(), path), { ...budget, categoryId: 'other' }));
    await assertFails(setDoc(doc(alice(), path), { ...budget, scope: 'x' }));
  });

  it('תקציב לחודש או לשנה: period ומזהה categoryId@period', async () => {
    const month = { ...budget, id: 'household-expense-food@2026-10', period: '2026-10' };
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/budgets/household-expense-food@2026-10'), month));
    const year = { ...budget, id: 'household-expense-food@2026', period: '2026' };
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/budgets/household-expense-food@2026'), year));
    const fromStart = { ...budget, id: 'household-expense-food@2026-03y', period: '2026-03y' };
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/budgets/household-expense-food@2026-03y'), fromStart));
    // תקופה לא תקינה, או מזהה שלא תואם לתקופה
    await assertFails(setDoc(doc(alice(), 'users/alice/budgets/household-expense-food@2026-13'), { ...month, id: 'household-expense-food@2026-13', period: '2026-13' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/budgets/household-expense-food@2026-11'), month));
    await assertFails(setDoc(doc(alice(), path), { ...budget, period: '2026-10' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/budgets/household-expense-food@2026-10'), { ...month, period: 5 }));
  });

  it('אי אפשר לשנות createdAt, אבל אפשר לשנות סכום', async () => {
    await assertSucceeds(setDoc(doc(alice(), path), budget));
    await assertFails(setDoc(doc(alice(), path), { ...budget, createdAt: 99 }));
    await assertSucceeds(setDoc(doc(alice(), path), { ...budget, amountAgorot: 200000, updatedAt: 2 }));
  });

  it('משתמש אחר לא קורא ולא כותב תקציב', async () => {
    await assertSucceeds(setDoc(doc(alice(), path), budget));
    await assertFails(getDoc(doc(bob(), path)));
    await assertFails(setDoc(doc(bob(), path), budget));
  });
});

describe('משימות ורשימת קניות', () => {
  const task = {
    id: 't1',
    scope: 'business',
    title: 'להתקשר ללקוח',
    done: false,
    remind: 'date',
    remindDate: '2026-10-10',
    createdAt: 1,
    updatedAt: 1,
  };
  const item = { id: 'i1', scope: 'household', name: 'חלב', bought: false, createdAt: 1, updatedAt: 1 };

  it('משימה תקינה מתקבלת, ולא תקינה נדחית', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/tasks/t1'), task));
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/tasks/t2'), { ...task, id: 't2', remind: 'daily', remindDate: '' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/tasks/t3'), { ...task, id: 't3', title: '' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/tasks/t4'), { ...task, id: 't4', scope: 'x' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/tasks/t5'), { ...task, id: 't5', remind: 'weekly' }));
    // תזכורת מתאריך חייבת תאריך, ותזכורת אחרת חייבת להישאר בלי תאריך
    await assertFails(setDoc(doc(alice(), 'users/alice/tasks/t6'), { ...task, id: 't6', remindDate: '' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/tasks/t7'), { ...task, id: 't7', remind: 'daily' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/tasks/t8'), { ...task, id: 't8', extra: 1 }));
  });

  it('אפשר לסמן בוצע, אבל לא לשנות createdAt', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/tasks/t1'), task));
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/tasks/t1'), { ...task, done: true, updatedAt: 2 }));
    await assertFails(setDoc(doc(alice(), 'users/alice/tasks/t1'), { ...task, createdAt: 99 }));
  });

  it('פריט קניות תקין מתקבל, ולא תקין נדחה', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/shoppingItems/i1'), item));
    await assertFails(setDoc(doc(alice(), 'users/alice/shoppingItems/i2'), { ...item, id: 'i2', name: '' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/shoppingItems/i3'), { ...item, id: 'i3', bought: 'yes' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/shoppingItems/i4'), { ...item, id: 'wrong' }));
  });

  it('משתמש אחר לא קורא ולא כותב', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/tasks/t1'), task));
    await assertFails(getDoc(doc(bob(), 'users/alice/tasks/t1')));
    await assertFails(setDoc(doc(bob(), 'users/alice/shoppingItems/i1'), item));
  });
});

describe('כמה עסקים', () => {
  const now = 1_790_000_000_000;
  const business = { id: 'b2', name: 'עסק שני', sortOrder: 1, createdAt: now, updatedAt: now };

  it('עסק תקין מתקבל, ולא תקין נדחה', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/businesses/b2'), business));
    await assertFails(setDoc(doc(alice(), 'users/alice/businesses/b3'), { ...business, id: 'b3', name: '' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/businesses/b4'), { ...business, id: 'wrong' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/businesses/b5'), { ...business, id: 'b5', extra: 1 }));
    await assertFails(setDoc(doc(alice(), 'users/alice/businesses/b6'), { ...business, id: 'b6', sortOrder: 'x' }));
  });

  it('אפשר לשנות שם עסק, אבל לא createdAt', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/businesses/b2'), business));
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/businesses/b2'), { ...business, name: 'שם חדש', updatedAt: now + 1 }));
    await assertFails(setDoc(doc(alice(), 'users/alice/businesses/b2'), { ...business, createdAt: 5 }));
  });

  it('משתמש אחר לא קורא ולא כותב עסקים', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/businesses/b2'), business));
    await assertFails(getDoc(doc(bob(), 'users/alice/businesses/b2')));
    await assertFails(setDoc(doc(bob(), 'users/alice/businesses/b9'), { ...business, id: 'b9' }));
  });

  it('מזהה עסק אופציונלי בפעולה, בקטגוריה, בתקציב, במשימה ובפריט קניות', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/businessTransactions/tx1'), transaction({ businessId: 'b2' })));
    await assertFails(setDoc(doc(alice(), 'users/alice/businessTransactions/tx2'), transaction({ businessId: '' }, 'tx2')));
    await assertFails(setDoc(doc(alice(), 'users/alice/businessTransactions/tx3'), transaction({ businessId: 5 }, 'tx3')));

    const category = {
      id: 'business-b2-expense-fuel', scope: 'business', type: 'expense', name: 'דלק', active: true,
      isDefault: true, sortOrder: 0, createdAt: now, updatedAt: now,
    };
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/categories/business-b2-expense-fuel'), { ...category, businessId: 'b2' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/categories/c2'), { ...category, id: 'c2', businessId: '' }));

    const budget = { id: 'overall-business-b2', scope: 'business', categoryId: 'overall-business-b2', amountAgorot: 1000, createdAt: now, updatedAt: now };
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/budgets/overall-business-b2'), { ...budget, businessId: 'b2' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/budgets/x1'), { ...budget, id: 'x1', categoryId: 'x1', businessId: 7 }));

    const task = { id: 't1', scope: 'business', title: 'לשלם', done: false, remind: 'none', remindDate: '', createdAt: now, updatedAt: now };
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/tasks/t1'), { ...task, businessId: 'b2' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/tasks/t2'), { ...task, id: 't2', businessId: '' }));

    const item = { id: 'i1', scope: 'business', name: 'נייר', bought: false, createdAt: now, updatedAt: now };
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/shoppingItems/i1'), { ...item, businessId: 'b2' }));
    await assertFails(setDoc(doc(alice(), 'users/alice/shoppingItems/i2'), { ...item, id: 'i2', businessId: '' }));
  });

  it('פעולה בלי מזהה עסק (נתון ישן) עדיין מתקבלת', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/businessTransactions/old'), transaction({}, 'old')));
  });
});

describe('אישור חשבונות', () => {
  const as = (uid: string) => env.authenticatedContext(uid).firestore();
  const seed = (uid: string, status: string) =>
    env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `approvals/${uid}`), { status, createdAt: 1 });
    });

  it('משתמש חדש יכול ליצור בקשה ממתינה לעצמו בלבד', async () => {
    await assertSucceeds(setDoc(doc(as('carol'), 'approvals/carol'), { status: 'pending', createdAt: 5 }));
    await assertFails(setDoc(doc(as('dave'), 'approvals/carol2'), { status: 'pending', createdAt: 5 }));
  });

  it('אי אפשר ליצור בקשה כבר מאושרת, או לשנות אותה', async () => {
    await assertFails(setDoc(doc(as('carol'), 'approvals/carol'), { status: 'approved', createdAt: 5 }));
    await assertFails(updateDoc(doc(alice(), 'approvals/alice'), { status: 'approved' }));
    await assertFails(deleteDoc(doc(alice(), 'approvals/alice')));
  });

  it('משתמש קורא רק את הרשומה של עצמו', async () => {
    await assertSucceeds(getDoc(doc(alice(), 'approvals/alice')));
    await assertFails(getDoc(doc(bob(), 'approvals/alice')));
  });

  it('בלי רשומת אישור אין גישה לנתונים', async () => {
    await assertFails(setDoc(doc(as('carol'), 'users/carol'), userProfile));
    await assertFails(getDoc(doc(as('carol'), 'users/carol')));
  });

  const setRequired = (required: boolean) =>
    env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'config/approval'), { required, updatedAt: 1 });
    });

  it('ממתין כשדרישת האישור מופעלת: יכול לכתוב את רשומות ההרשמה ולקרוא את הפרופיל, אבל לא נתונים', async () => {
    await setRequired(true);
    await seed('carol', 'pending');
    const pending = as('carol');
    const registration = writeBatch(pending);
    registration.set(doc(pending, 'users/carol'), userProfile);
    registration.set(doc(pending, 'users/carol/settings/firstRun'), {completed: false});
    await assertSucceeds(registration.commit());
    await assertFails(updateDoc(doc(pending, 'users/carol/settings/firstRun'), {completed: true}));
    await assertSucceeds(getDoc(doc(as('carol'), 'users/carol')));
    await assertFails(setDoc(doc(as('carol'), 'users/carol/householdTransactions/tx1'), transaction()));
    await assertFails(setDoc(doc(as('carol'), 'users/carol/settings/paymentMethods'), { income: [], expense: [], updatedAt: 2 }));
    await assertFails(getDoc(doc(as('carol'), 'users/carol/householdTransactions/tx1')));
    await assertFails(getDocs(collectionGroup(as('carol'), 'householdTransactions')));
  });

  it('דרישת האישור כבויה כברירת מחדל: חשבון חדש (ממתין) נכנס ועובד כרגיל', async () => {
    await seed('carol', 'pending');
    await assertSucceeds(setDoc(doc(as('carol'), 'users/carol'), userProfile));
    await assertSucceeds(setDoc(doc(as('carol'), 'users/carol/householdTransactions/tx1'), transaction()));
    await assertSucceeds(getDoc(doc(as('carol'), 'users/carol/householdTransactions/tx1')));
  });

  it('דרישת האישור כבויה במפורש: אותו דבר; חסום נשאר חסום; בלי רשומה נשאר סגור', async () => {
    await setRequired(false);
    await seed('carol', 'pending');
    await assertSucceeds(getDoc(doc(as('carol'), 'users/carol')));
    await seed('dave', 'blocked');
    await assertFails(getDoc(doc(as('dave'), 'users/dave')));
    await assertFails(getDoc(doc(as('erin'), 'users/erin')));
  });

  it('אפשר להפעיל את הדרישה בכל עת: ממתינים נעצרים, מאושרים ממשיכים', async () => {
    await seed('carol', 'pending');
    await assertSucceeds(setDoc(doc(as('carol'), 'users/carol/householdTransactions/tx1'), transaction()));
    await assertSucceeds(getDoc(doc(as('carol'), 'users/carol/householdTransactions/tx1')));
    await setRequired(true);
    await assertFails(getDoc(doc(as('carol'), 'users/carol/householdTransactions/tx1')));
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/householdTransactions/tx1'), transaction()));
  });

  it('הגדרת הדרישה: כל מחובר קורא, רק המנהל כותב', async () => {
    const admin = () => env.authenticatedContext('boss', { email: 'shuey0504134506@gmail.com', email_verified: true }).firestore();
    const unverified = env.authenticatedContext('boss', { email: 'shuey0504134506@gmail.com', email_verified: false }).firestore();
    await assertFails(setDoc(doc(unverified, 'config/approval'), { required: true, updatedAt: 5 }));
    await assertSucceeds(setDoc(doc(admin(), 'config/approval'), { required: true, updatedAt: 5 }));
    await assertSucceeds(getDoc(doc(as('carol'), 'config/approval')));
    await assertFails(getDoc(doc(anonymous(), 'config/approval')));
    await assertFails(setDoc(doc(as('carol'), 'config/approval'), { required: false, updatedAt: 6 }));
    await assertFails(setDoc(doc(admin(), 'config/approval'), { required: 'כן', updatedAt: 6 }));
    await assertFails(setDoc(doc(admin(), 'config/approval'), { required: true, updatedAt: 6, extra: 1 }));
    await assertFails(setDoc(doc(admin(), 'config/other'), { required: true, updatedAt: 6 }));
  });

  it('חסום: אין קריאה ואין כתיבה', async () => {
    await seed('carol', 'blocked');
    await assertFails(setDoc(doc(as('carol'), 'users/carol'), userProfile));
    await assertFails(getDoc(doc(as('carol'), 'users/carol')));
  });

  it('מאושר: גישה מלאה', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/householdTransactions/tx1'), transaction()));
    await assertSucceeds(getDoc(doc(alice(), 'users/alice/householdTransactions/tx1')));
  });

  it('דרישת תשלום שהמועד שלה עדיין לא הגיע: גישה רגילה', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'approvals/carol'), {
        status: 'approved',
        createdAt: 1,
        payment: { dueAt: Date.now() + 86_400_000, amountText: '50', url: '', message: '' },
      });
    });
    await assertSucceeds(setDoc(doc(as('carol'), 'users/carol'), userProfile));
    await assertSucceeds(getDoc(doc(as('carol'), 'users/carol')));
  });

  it('דרישת תשלום שהמועד שלה עבר: נעול, אבל אפשר לקרוא את רשומת האישור עצמה', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'approvals/carol'), {
        status: 'approved',
        createdAt: 1,
        payment: { dueAt: Date.now() - 1000, amountText: '50', url: '', message: '' },
      });
      await setDoc(doc(ctx.firestore(), 'users/carol/householdTransactions/tx1'), transaction());
    });
    await assertFails(getDoc(doc(as('carol'), 'users/carol')));
    await assertFails(getDoc(doc(as('carol'), 'users/carol/householdTransactions/tx1')));
    await assertFails(setDoc(doc(as('carol'), 'users/carol/householdTransactions/tx2'), transaction({}, 'tx2')));
    await assertSucceeds(getDoc(doc(as('carol'), 'approvals/carol')));
  });

  it('ספירת שימוש: מאושר כותב לעצמו, אי אפשר לקרוא, וחסום לא כותב', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'usage/alice'), { days: { '2026-10-12': 1 }, updatedAt: 5 }));
    await assertFails(getDoc(doc(alice(), 'usage/alice')));
    await assertFails(setDoc(doc(alice(), 'usage/bob'), { days: {}, updatedAt: 5 }));
    await assertFails(setDoc(doc(alice(), 'usage/alice'), { days: {}, updatedAt: 5, extra: 1 }));
    await seed('carol', 'blocked');
    await assertFails(setDoc(doc(as('carol'), 'usage/carol'), { days: {}, updatedAt: 5 }));
  });

  it('הודעות למנהל: מאושר או ממתין שולחים בשמם בלבד, וקוראים רק את שלהם', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'messages/m1'), { uid: 'alice', text: 'שלום', createdAt: 5 }));
    await assertFails(setDoc(doc(alice(), 'messages/m2'), { uid: 'bob', text: 'שלום', createdAt: 5 }));
    await assertFails(setDoc(doc(alice(), 'messages/m3'), { uid: 'alice', text: '', createdAt: 5 }));
    await assertFails(setDoc(doc(alice(), 'messages/m4'), { uid: 'alice', text: 'x', createdAt: 5, reply: 'מזויף' }));
    await assertSucceeds(getDoc(doc(alice(), 'messages/m1')));
    await assertFails(getDoc(doc(bob(), 'messages/m1')));
    await assertFails(updateDoc(doc(alice(), 'messages/m1'), { text: 'שינוי' }));
    await seed('carol', 'pending');
    await assertSucceeds(setDoc(doc(as('carol'), 'messages/m5'), { uid: 'carol', text: 'שלום', createdAt: 5 }));
    await seed('dave', 'blocked');
    await assertFails(setDoc(doc(as('dave'), 'messages/m6'), { uid: 'dave', text: 'שלום', createdAt: 5 }));
  });

  it('הודעות: אימייל בהודעה חייב להתאים לשולח, והמנהל קורא הכול', async () => {
    const admin = () =>
      env.authenticatedContext('boss', { email: 'shuey0504134506@gmail.com', email_verified: true }).firestore();
    const carol = () => env.authenticatedContext('carol', { email: 'carol@example.com' }).firestore();
    await seed('carol', 'approved');
    await assertSucceeds(
      setDoc(doc(carol(), 'messages/a1'), { uid: 'carol', email: 'carol@example.com', text: 'שלום', createdAt: 5 }),
    );
    await assertFails(
      setDoc(doc(carol(), 'messages/a2'), { uid: 'carol', email: 'other@example.com', text: 'שלום', createdAt: 5 }),
    );
    const unverified = env.authenticatedContext('boss', { email: 'shuey0504134506@gmail.com', email_verified: false }).firestore();
    await assertFails(getDoc(doc(unverified, 'messages/a1')));
    await assertSucceeds(getDoc(doc(admin(), 'messages/a1')));
    await assertSucceeds(getDocs(collection(admin(), 'messages')));
    await assertFails(getDoc(doc(bob(), 'messages/a1')));
  });
});

describe('הוראות קבע', () => {
  const order = (overrides: Record<string, unknown> = {}, id = 'o1') => ({
    id,
    scope: 'household',
    type: 'expense',
    name: 'חברת חשמל',
    amountAgorot: 50000,
    categoryId: 'household-expense-bills',
    categoryName: 'חשבונות',
    paymentMethod: 'direct',
    note: '',
    titheStatus: 'liable',
    isTithePayment: false,
    dayOfMonth: 10,
    nextDue: '2026-11-10',
    active: true,
    createdAt: 1_790_000_000_000,
    updatedAt: 1_790_000_000_000,
    ...overrides,
  });

  it('בעל החשבון יוצר, קורא ומעדכן את שלו', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/standingOrders/o1'), order()));
    await assertSucceeds(getDoc(doc(alice(), 'users/alice/standingOrders/o1')));
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/standingOrders/o1'), order({ amountAgorot: 60000, updatedAt: 1_790_000_000_001 })));
  });

  it('allows a valid ending month and rejects an active order past it', async () => {
    const ref = doc(alice(), 'users/alice/standingOrders/o1');
    await assertFails(setDoc(ref, order({ lastDueMonth: '2026-13' })));
    await assertSucceeds(setDoc(ref, order({ lastDueMonth: '2026-11' })));
    await assertFails(setDoc(ref, order({ lastDueMonth: '2026-11', nextDue: '2026-12-10' })));
    await assertSucceeds(setDoc(ref, order({ lastDueMonth: '2026-11', nextDue: '2026-12-10', active: false })));
  });

  it('משתמש אחר ולא מחובר חסומים', async () => {
    await assertFails(setDoc(doc(bob(), 'users/alice/standingOrders/o1'), order()));
    await assertFails(getDoc(doc(anonymous(), 'users/alice/standingOrders/o1')));
  });

  it('דוחה נתונים לא תקינים', async () => {
    await assertFails(setDoc(doc(alice(), 'users/alice/standingOrders/o1'), order({ dayOfMonth: 32 })));
    await assertFails(setDoc(doc(alice(), 'users/alice/standingOrders/o1'), order({ amountAgorot: 0 })));
    await assertFails(setDoc(doc(alice(), 'users/alice/standingOrders/o1'), order({ nextDue: '10/11/2026' })));
    await assertFails(setDoc(doc(alice(), 'users/alice/standingOrders/o1'), order({ extra: 1 })));
    await assertFails(setDoc(doc(alice(), 'users/alice/standingOrders/o2'), order()));
  });

  it('פעולה יכולה לשאת מזהה הוראה, ורק מחרוזת תקינה', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/householdTransactions/tx1'), transaction({ standingOrderId: 'o1' })));
    await assertFails(setDoc(doc(alice(), 'users/alice/householdTransactions/tx2'), transaction({ standingOrderId: '' }, 'tx2')));
    await assertFails(setDoc(doc(alice(), 'users/alice/householdTransactions/tx3'), transaction({ standingOrderId: 5 }, 'tx3')));
  });
});

describe('סקירת AI', () => {
  const alice = () => env.authenticatedContext('alice').firestore();
  const bob = () => env.authenticatedContext('bob').firestore();
  const chat = (over: Record<string, unknown> = {}) => ({ id: 'c1', title: 'שאלה', pinned: false, messages: [{ role: 'user', text: 'היי' }], createdAt: 1, updatedAt: 2, ...over });

  it('גישת AI: המשתמש קורא את שלו בלבד ואינו יכול לכתוב', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'aiAccess/alice'), { enabled: true, at: 1 });
    });
    await assertSucceeds(getDoc(doc(alice(), 'aiAccess/alice')));
    await assertFails(getDoc(doc(bob(), 'aiAccess/alice')));
    await assertFails(setDoc(doc(alice(), 'aiAccess/alice'), { enabled: true, at: 2 }));
    await assertFails(setDoc(doc(bob(), 'aiAccess/bob'), { enabled: true, at: 2 }));
  });

  it('הגדרות ומונים של ה-AI חסומים לגמרי ללקוח', async () => {
    await assertFails(getDoc(doc(alice(), 'aiConfig/main')));
    await assertFails(setDoc(doc(alice(), 'aiConfig/main'), { apiKey: 'x' }));
    await assertFails(setDoc(doc(alice(), 'aiUsage/alice'), { day: '2026-11-06', count: 0 }));
  });

  it('שיחות שמורות: תקינה נשמרת, לא תקינה נדחית, ורק הבעלים ניגש', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/aiChats/c1'), chat()));
    await assertFails(setDoc(doc(alice(), 'users/alice/aiChats/c1'), chat({ pinned: 'yes' })));
    await assertFails(setDoc(doc(alice(), 'users/alice/aiChats/c1'), chat({ extra: 1 })));
    await assertFails(setDoc(doc(alice(), 'users/alice/aiChats/c1'), chat({ messages: Array.from({ length: 41 }, () => ({ role: 'user', text: 'x' })) })));
    await assertFails(getDoc(doc(bob(), 'users/alice/aiChats/c1')));
    await assertSucceeds(deleteDoc(doc(alice(), 'users/alice/aiChats/c1')));
  });

  it('שאלות אחרונות: עד 20 במסמך recent בלבד', async () => {
    const items = (n: number) => Array.from({ length: n }, (_, i) => ({ q: `q${i}`, at: i }));
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/aiMeta/recent'), { items: items(20), updatedAt: 1 }));
    await assertFails(setDoc(doc(alice(), 'users/alice/aiMeta/recent'), { items: items(21), updatedAt: 1 }));
    await assertFails(setDoc(doc(alice(), 'users/alice/aiMeta/other'), { items: items(1), updatedAt: 1 }));
  });
});

it('isolates encrypted backup recovery records and rejects password fields', async () => {
  const path = 'users/alice/backupSecrets/' + 'a'.repeat(22);
  const box = { iv: 'x'.repeat(16), ciphertext: 'c'.repeat(44), createdAt: 1 };
  await assertSucceeds(setDoc(doc(alice(), path), box));
  await assertSucceeds(getDoc(doc(alice(), path)));
  await assertFails(getDoc(doc(bob(), path)));
  await assertFails(setDoc(doc(bob(), path), box));
  await assertFails(updateDoc(doc(alice(), path), { password: 'dummy' }));
  await assertFails(deleteDoc(doc(bob(), path)));
  await assertSucceeds(deleteDoc(doc(alice(), path)));
});

describe('Personal setup and money moves',()=>{
  it('keeps vault and notification files server-only and scopes the first-run marker',async()=>{
    for(const path of ['aiVault/alice','noticeFiles/example']){
      await assertFails(getDoc(doc(alice(),path)));
      await assertFails(setDoc(doc(alice(),path),{data:'demo'}));
    }
    const path='users/alice/settings/firstRun';
    await assertSucceeds(setDoc(doc(alice(),path),{completed:false}));
    await assertSucceeds(setDoc(doc(alice(),path),{completed:true}));
    await assertFails(setDoc(doc(bob(),path),{completed:false}));
    await assertFails(setDoc(doc(alice(),path),{completed:true,extra:1}));
  });
  it('moves selected entries once, keeps the rest and rolls back collisions and stale previews',async()=>{
    const db=alice();
    vi.doMock('../src/firebase/config',()=>({auth:{currentUser:{uid:'alice'}},db}));
    const {loadHousehold,moveSelected}=await import('../src/services/moveTransactions');
    const target={id:'shop',name:'עסק',sortOrder:2,createdAt:1,updatedAt:1,excludeFromHousehold:true};
    const ref=(kind:string,id:string)=>doc(db,'users/alice/'+kind+'/'+id);
    await setDoc(ref('businesses','shop'),target);
    for(const id of ['first','second','third'])await setDoc(ref('householdTransactions',id),transaction({},id));
    const list=await loadHousehold('alice',false);
    const move=(rows:typeof list)=>moveSelected('alice',false,target,rows,()=>undefined);
    await move([list[0]!]);
    expect((await loadHousehold('alice',false)).length).toBe(2);
    await expect(move(list)).rejects.toThrow();
    const dest=ref('businessTransactions',list[0]!.id);
    const data=(await getDoc(dest)).data()!;
    expect(data).toMatchObject({id:list[0]!.id,businessId:'shop',amountAgorot:12550});
    expect((await getDoc(ref('categories',data.categoryId))).data()).toMatchObject({scope:'business',businessId:'shop',name:'מזון'});
    await setDoc(ref('householdTransactions',list[0]!.id),list[0]!);
    await expect(move(list)).rejects.toThrow();
    expect(await loadHousehold('alice',false)).toHaveLength(3);
    await deleteDoc(ref('householdTransactions',list[0]!.id));
    await updateDoc(ref('householdTransactions',list[1]!.id),{amountAgorot:9000});
    await expect(move(list.slice(1))).rejects.toThrow();
    expect(await loadHousehold('alice',false)).toHaveLength(2);
    await move(await loadHousehold('alice',false));
    expect(await loadHousehold('alice',false)).toHaveLength(0);
    expect((await getDocs(collection(db,'users/alice/businessTransactions'))).size).toBe(3);
    expect((await getDocs(collection(db,'users/alice/categories'))).size).toBe(1);
  });
});

describe('private records used by receipts and notifications', () => {
  it.each([
    ['attachments/synthetic-entry', { images: ['data:image/png;base64,aGVsbG8='], updatedAt: 1 }],
    ['notificationState/synthetic-notice', { read: true, shown: true }],
    ['notificationEvents/synthetic-event', {
      title: 'Synthetic event', body: 'Synthetic body', date: 1, to: '/household/edit/synthetic-entry',
    }],
  ] as const)('lets the owner manage %s without exposing the record to a different account', async (suffix, record) => {
    const path = 'users/alice/' + suffix;
    const owner = doc(alice(), path);
    await assertSucceeds(setDoc(owner, record));
    expect((await assertSucceeds(getDoc(owner))).data()).toEqual(record);
    await assertFails(getDoc(doc(bob(), path)));
    await assertFails(getDoc(doc(anonymous(), path)));
  });

  it('keeps receipt replacement and removal scoped to the owning account', async () => {
    const owner = doc(alice(), 'users/alice/attachments/synthetic-entry');
    const other = doc(bob(), 'users/bob/attachments/synthetic-entry');
    const first = { images: ['data:image/png;base64,YWxpY2U='], updatedAt: 1 };
    const second = { images: ['data:image/png;base64,Ym9i'], updatedAt: 2 };
    const replacement = { images: ['data:image/png;base64,cmVwbGFjZWQ='], updatedAt: 3 };

    await assertSucceeds(setDoc(owner, first));
    await assertSucceeds(setDoc(other, second));
    await assertSucceeds(updateDoc(owner, replacement));
    expect((await assertSucceeds(getDoc(owner))).data()).toEqual(replacement);
    await assertSucceeds(deleteDoc(owner));
    expect((await assertSucceeds(getDoc(owner))).exists()).toBe(false);
    expect((await assertSucceeds(getDoc(other))).data()).toEqual(second);
  });
});
it('isolates pending cheques and merge records by owner',async()=>{
  for(const [path,value] of [
    ['settings/cheque_tx1',{kind:'cheque',issued:'2026-10-01',scope:'household',transaction:transaction({paymentMethod:'check'})}],
    ['categoryMerges/m1',{id:'m1',space:'household',at:1,kind:'expense',items:['a','b']}],
  ] as const){
    const key='users/alice/'+path;
    await assertSucceeds(setDoc(doc(alice(),key),value));
    await assertFails(getDoc(doc(bob(),key)));
    await assertFails(deleteDoc(doc(bob(),key)));
    await assertSucceeds(deleteDoc(doc(alice(),key)));
  }
});

it('round trips a merge, clears a cheque once and posts only due interest once',async()=>{
  vi.resetModules();
  const db=alice();
  vi.doMock('../src/firebase/config',()=>({auth:{currentUser:{uid:'alice'}},db}));
  const {applyCategoryChange,mergeHistory,splitMerge}=await import('../src/services/categoryManagement');
  const {HOUSEHOLD_SPACE:space}=await import('../src/domain/spaces');
  const ref=(table:string,id:string)=>doc(db,'users/alice/'+table+'/'+id);
  const items=[{id:'c1',name:'Food'},{id:'c2',name:'Bread'}];
  for(const item of items){
    await setDoc(ref('categories',item.id),{...item,type:'expense',scope:'household',active:true,isDefault:false,sortOrder:1,createdAt:1,updatedAt:1});
    await setDoc(ref('householdTransactions',item.id),transaction({categoryId:item.id,categoryName:item.name},item.id));
    await setDoc(ref('budgets',item.id),{id:item.id,scope:'household',categoryId:item.id,amountAgorot:1000,createdAt:1,updatedAt:1});
  }
  await applyCategoryChange('alice',false,space,{kind:'expense',items,name:'Merged'});
  const [m]=await mergeHistory('alice',false,space);
  expect((await getDoc(ref('budgets','c1'))).data()?.amountAgorot).toBe(2000);
  await updateDoc(ref('householdTransactions','c2'),{note:'later'});
  await splitMerge('alice',false,space,m.id);
  expect((await getDoc(ref('householdTransactions','c2'))).data()).toMatchObject({categoryId:'c2',note:'later'});
  expect((await getDoc(ref('budgets','c2'))).data()?.amountAgorot).toBe(1000);
  const {settle}=await import('../src/services/cheques');
  const check={kind:'cheque',scope:'household',issued:'2026-10-01',transaction:transaction({paymentMethod:'check'})} as unknown as import('../src/domain/cheque').Cheque;
  await setDoc(ref('settings','cheque_tx1'),check);
  await settle('alice',false,check,'automatic','2026-10-07');
  expect((await getDoc(ref('householdTransactions','tx1'))).exists()).toBe(false);
  await settle('alice',false,check,'manual','2026-11-02');
  await settle('alice',false,check,'manual','2026-11-03');
  expect((await getDoc(ref('householdTransactions','tx1'))).data()?.date).toBe('2026-11-02');
  const {postDue}=await import('../src/services/repayment');
  const debt=ref('debts','demo');
  await setDoc(debt,{id:'demo',scope:'household',name:'demo',direction:'owe',amountAgorot:10000,category:'loan',paymentMethod:'cash',date:'2026-01-01',payments:[],note:'',createdAt:1,updatedAt:1,schedule:[{date:'2026-02-01',principal:5000,interest:200},{date:'2026-03-01',principal:5000,interest:100}]});
  for(let i=0;i<2;i++)await postDue('alice',false,'demo','2026-02-01');
  expect((await getDoc(debt)).data()?.payments).toHaveLength(1);
  expect((await getDoc(ref('householdTransactions','interest-demo-2026-02-01'))).data()?.amountAgorot).toBe(200);
},60000);

it.each(['manual','cancel','return'] as const)('handles an immediate cheque once on %s',async action=>{
  vi.resetModules();
  const db=alice();
  vi.doMock('../src/firebase/config',()=>({auth:{currentUser:{uid:'alice'}},db}));
  const {settle,queueCheque,readMode}=await import('../src/services/cheques');
  const {cheque}=await import('../src/domain/cheque');
  const {writeBatch}=await import('firebase/firestore');
  const ledger=doc(db,'users/alice/householdTransactions/tx1');
  const pending=doc(db,'users/alice/settings/cheque_tx1');
  const mode=doc(db,'users/alice/settings/chequeMode');
  expect(await readMode('alice')).toBe('immediate');
  const c=cheque('household',transaction({paymentMethod:'check'}) as import('../src/domain/types').Transaction,'2026-11-17',true);
  const batch=writeBatch(db);
  queueCheque(batch,'alice',c);
  await batch.commit();
  expect((await getDoc(ledger)).data()?.date).toBe('2026-10-07');
  await setDoc(mode,{automatic:true});
  expect(await readMode('alice')).toBe('automatic');
  await settle('alice',false,c,'automatic','2026-11-17');
  expect((await getDoc(pending)).exists()).toBe(true);
  await settle('alice',false,c,'defer','2026-11-18');
  const next=(await getDoc(pending)).data() as typeof c;
  expect(next.transaction.date).toBe('2026-11-18');
  await settle('alice',false,next,action,'2026-11-19');
  if(action==='manual'){
    await settle('alice',false,next,action,'2026-11-20');
    expect((await getDoc(ledger)).data()?.date).toBe('2026-10-07');
  }else expect((await getDoc(ledger)).exists()).toBe(false);
  if(action==='return')expect((await getDoc(pending)).data()?.kind).toBe('returnedCheque');
  else expect((await getDoc(pending)).exists()).toBe(false);
  await setDoc(mode,{automatic:false});
  expect(await readMode('alice')).toBe('manual');
},30000);

it('isolates account appearance and rejects invalid image payloads and client access to admin drafts',async()=>{
  const owner=env.authenticatedContext('alice').firestore();
  const other=env.authenticatedContext('bob').firestore();
  const path='users/alice/appearance/';
  await assertSucceeds(setDoc(doc(owner,path+'background'),{value:'preset:lake'}));
  await assertSucceeds(setDoc(doc(owner,path+'photo'),{value:'data:image/jpeg;base64,/9j/'}));
  await assertFails(getDoc(doc(other,path+'photo')));
  await assertFails(setDoc(doc(other,path+'background'),{value:null}));
  await assertFails(setDoc(doc(owner,path+'photo'),{value:'preset:lake'}));
  await assertFails(setDoc(doc(owner,path+'background'),{value:'https://example.com/test.jpg'}));
  await assertSucceeds(setDoc(doc(owner,path+'background'),{value:null}));
  for(const area of ['adminDrafts','adminDevelopment']){
    await assertFails(getDoc(doc(owner,area+'/a')));
    await assertFails(setDoc(doc(owner,area+'/a'),{text:'x'}));
  }
});

it('propagates new images and explicit removal between independent clients of the same account',async()=>{
  const first=env.authenticatedContext('alice').firestore();
  const second=env.authenticatedContext('alice').firestore();
  for(const kind of ['photo','background']){
    const path='users/alice/appearance/'+kind;
    const value='data:image/jpeg;base64,/9j/'+ 'A'.repeat(kind==='photo'?60000:850000);
    await assertSucceeds(setDoc(doc(first,path),{value}));
    expect((await getDoc(doc(second,path))).get('value')).toBe(value);
    await assertSucceeds(setDoc(doc(second,path),{value:null}));
    expect((await getDoc(doc(first,path))).get('value')).toBeNull();
  }
});

it('denies ledger access and new support messages even if an inconsistent approval retains deletionPending', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(),'approvals/alice'),{status:'approved',deletionPending:true});
    await setDoc(doc(ctx.firestore(),'users/alice/householdTransactions/tx1'),transaction());
  });
  await assertFails(getDoc(doc(alice(),'users/alice/householdTransactions/tx1')));
  await assertFails(setDoc(doc(alice(),'users/alice/householdTransactions/tx2'),transaction({},'tx2')));
  await assertFails(setDoc(doc(alice(),'messages/closed'),{uid:'alice',text:'synthetic',createdAt:Date.now()}));
  await assertFails(setDoc(doc(alice(),'users/alice'),userProfile));
  await assertSucceeds(setDoc(doc(bob(),'users/bob/householdTransactions/tx1'),transaction()));
});
