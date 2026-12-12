/* ============================================================================
 * test/native-shell.test.js — גבולות הדאטה של גרסת iOS
 * הרצה: node test/native-shell.test.js   (ללא תלויות, ללא build)
 *
 * GPHK: HealthKit → מבנה הגשר. גבול חדש — תאריכים, שיוך לילה ליום היקיצה,
 * כפילות טלפון+שעון, סדרת דופק בפורמט [sec,min,avg,max].
 * GPMIRROR: מראת localStorage — סודות ל-Keychain, שחזור לא דורס ערך קיים.
 * ==========================================================================*/
process.env.TZ = 'Asia/Jerusalem';
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'native-shell.js'), 'utf8');
const cut = tag => src.split(tag + '-START')[1]?.split(tag + '-END')[0]?.replace(/^[^\n]*\n/, '').replace(/\/\/ ─── *$/, '');
const hk = cut('GPHK'), mir = cut('GPMIRROR');
if (!hk || !mir) { console.error('✗ בלוקים GPHK/GPMIRROR לא נמצאו ב-native-shell.js'); process.exit(1); }
const { gpHkToBridge, gpLocalDate } = new Function(hk + '\nreturn { gpHkToBridge, gpLocalDate };')();
const { gpMirrorSplit, gpMirrorRestorePlan } = new Function(mir + '\nreturn { gpMirrorSplit, gpMirrorRestorePlan };')();

let failed = 0;
function eq(a, e, name) {
    const A = JSON.stringify(a), E = JSON.stringify(e), ok = A === E;
    if (!ok) failed++;
    console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : `\n    צפוי:  ${E}\n    התקבל: ${A}`}`);
}
const T = s => new Date(s).getTime();   // זמן מקומי (Asia/Jerusalem)
const M = 60000;

// ── תאריכים: ISO מקומי, גם סביב חצות ──
eq(gpLocalDate(T('2026-09-01T00:30:00')), '2026-09-01', 'gpLocalDate: 00:30 מקומי → אותו יום (לא UTC של אתמול)');

// ── תזונה ──
const r1 = gpHkToBridge({ nutrition: [
    { t: T('2026-09-01T00:00:00'), kcal: 2100.4, protein: 160.6, carbs: 200, fat: 70 },
    { t: T('2026-09-02T00:00:00'), kcal: 0, protein: 0, carbs: 0, fat: 0 }
] });
eq(r1.ok, true, 'מבנה הגשר: ok=true');
eq(r1.days, [{ date: '2026-09-01', calories: 2100, protein: 161, carbs: 200, fat: 70 }], 'תזונה: יום ריק מושמט, ערכים מעוגלים');

// ── שינה: לילה שהתחיל 23:30 → תאריך היקיצה; שעון+טלפון → רק מקור השלבים ──
const night = [
    { s: T('2026-09-01T23:30:00'), e: T('2026-09-02T06:30:00'), v: 0, src: 'phone' },   // inBed
    { s: T('2026-09-01T23:40:00'), e: T('2026-09-02T06:20:00'), v: 1, src: 'phone' },   // asleep (טלפון) — לא נספר
    { s: T('2026-09-01T23:45:00'), e: T('2026-09-02T02:45:00'), v: 3, src: 'watch' },   // core 180
    { s: T('2026-09-02T02:45:00'), e: T('2026-09-02T03:45:00'), v: 4, src: 'watch' },   // deep 60
    { s: T('2026-09-02T03:45:00'), e: T('2026-09-02T05:15:00'), v: 5, src: 'watch' },   // rem 90
    { s: T('2026-09-02T05:15:00'), e: T('2026-09-02T05:25:00'), v: 2, src: 'watch' },   // awake 10
    { s: T('2026-09-02T05:25:00'), e: T('2026-09-02T06:15:00'), v: 3, src: 'watch' }    // core 50
];
const r2 = gpHkToBridge({ sleep: night,
    hrv:  [{ t: T('2026-09-02T02:00:00'), v: 40 }, { t: T('2026-09-02T04:00:00'), v: 50 }, { t: T('2026-09-02T14:00:00'), v: 20 }],
    resp: [{ t: T('2026-09-02T03:00:00'), v: 14.26 }],
    wristTemp: [{ t: T('2026-09-02T06:00:00'), v: 34.24 }],
    rhr:  [{ t: T('2026-09-02T00:00:00'), v: 52.4 }] });
eq(r2.sleep, [{ date: '2026-09-02', asleepMin: 380, inBedMin: 420, deepMin: 60, remMin: 90, coreMin: 230,
                awakeMin: 10, hrv: 45, respRate: 14.3, wristTempDev: 34.2, rhr: 52 }],
   'שינה: יום היקיצה, בלי כפילות טלפון, HRV רק מתוך הלילה (20 של אחה"צ לא נכלל)');

// ── RHR בלי לילה — vitals בלבד, לא אפסים ──
eq(gpHkToBridge({ rhr: [{ t: T('2026-09-05T00:00:00'), v: 55 }] }).sleep, [{ date: '2026-09-05', rhr: 55 }],
   'RHR בלי שינה: רשומת vitals, בלי asleepMin=0 שמרעיל baseline');

// ── אימון: id ISO, שם בסגנון HAE, סדרה [sec,min,avg,max] ──
const s0 = T('2026-09-03T18:00:00');
const r3 = gpHkToBridge({ workouts: [{ s: s0, e: s0 + 60 * M, type: 50, indoor: true, activeKcal: 312.6, totalKcal: 400,
    hr: [[s0 + 5000, 100], [s0 + 20000, 110], [s0 + 40000, 130], [s0 + 999 * M, 150]] },
    { s: s0, e: s0 + 30 * M, type: 37, indoor: false, distanceKm: 5.123, hr: [] }] });
const w = r3.workouts[0];
eq([w.id, w.wType, w.durMin, w.isIndoor, w.activeKcal], [new Date(s0).toISOString(), 'Traditional Strength Training', 60, 1, 313],
   'אימון כוח: id/שם/משך/מקורה/קלוריות');
eq(w.hrSeries, [[0, 100, 105, 110], [30, 130, 130, 130]], 'סדרת דופק: דלי 30ש\', דגימה מחוץ לאימון נזרקת');
eq([w.hrAvg, w.hrMax, w.hrMin], [113, 130, 100], 'אגרגטים רק מדגימות בתוך חלון האימון');
eq([r3.workouts[1].wType, r3.workouts[1].distanceKm, r3.workouts[1].hrSeries], ['Outdoor Run', 5.12, null],
   'ריצה בחוץ: "Outdoor Run" (תואם watchTypes), בלי סדרה → null ולא []');
eq(/strength|כוח|functional|core|hiit|cross/i.test(w.wType), true, 'השם עובר את WATCH_STRENGTH_RE (שיוך לארכיון)');

// ── מראה ──
const sp = gpMirrorSplit({ gympro_a: '1', gympro_gemini_key: 'K', other: 'x', gympro_n: 5 }, ['gympro_gemini_key']);
eq(sp, { secrets: { gympro_gemini_key: 'K' }, rest: { gympro_a: '1' } }, 'split: סוד ל-Keychain, זר/לא-מחרוזת מושמט');
eq(gpMirrorRestorePlan(['gympro_a'], { gympro_a: 'OLD', gympro_b: '2' }, { gympro_gemini_key: 'K', evil: 'x' }),
   { gympro_b: '2', gympro_gemini_key: 'K' }, 'restore: לא דורס ערך קיים, רק gympro_*');

// ── Firebase: authDomain מוסר רק בנייטיב, והקונפיג השמור לא משתנה ──
const stSrc = fs.readFileSync(path.join(__dirname, '..', 'storage.js'), 'utf8');
const fbBlk = stSrc.split('FBINIT-START')[1]?.split('FBINIT-END')[0]?.replace(/^[^\n]*\n/, '').replace(/\/\/ *$/, '');
if (!fbBlk) { console.error('✗ בלוק FBINIT לא נמצא ב-storage.js'); process.exit(1); }
const { _fbInitConfig } = new Function(fbBlk + '\nreturn { _fbInitConfig };')();
const stored = { apiKey: 'k', projectId: 'p', authDomain: 'p.firebaseapp.com', appId: 'a' };
eq(_fbInitConfig(stored, true), { apiKey: 'k', projectId: 'p', appId: 'a' },
   'נייטיב: בלי authDomain — Auth לא מאתחל redirect/iframe שתוקע את הכניסה האנונימית');
eq(_fbInitConfig(stored, false), stored, 'PWA: הקונפיג עובר כמו שהוא');
eq(stored.authDomain, 'p.firebaseapp.com', 'הקונפיג השמור לא שונה (העתק בלבד)');

console.log(failed ? `\n${failed} נכשלו` : '\nהכול עבר');
process.exit(failed ? 1 : 0);
