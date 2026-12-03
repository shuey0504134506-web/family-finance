/** Bundled with the app (including iPhone/PWA), so notes describe the code actually installed.
 * Update both lists together whenever a release changes user-visible behavior. */
export const currentReleaseNotes = {
  he: [
    'השלמת תרגום הממשק בעברית ובאנגלית, כולל רישום, הודעות, פרטיות וניהול.',
    'שיפור רישום פעולות באמצעות AI, זיהוי מקומי ואישור פעולות מרובות, גם באנגלית.',
    'הוראות התקנה באייפון ותצוגת מה חדש לפי השפה הנבחרת.',
  ],
  en: [
    'Completed Hebrew and English interface translations, including registration, notifications, privacy and management.',
    'Improved AI action capture, local parsing and batch confirmation, including English.',
    'iPhone installation instructions and release notes in the selected language.',
  ],
} as const;
