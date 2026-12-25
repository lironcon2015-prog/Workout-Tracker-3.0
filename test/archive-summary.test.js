/* ============================================================================
 * test/archive-summary.test.js — שמירה לארכיון ועריכה בארכיון (v19.23.3)
 * הרצה: node test/archive-summary.test.js   (ללא תלויות, ללא build)
 *
 * הרקע: טקסט הסיכום ו-details נבנו בשלושה מקומות. העותק של "עריכה בארכיון" לא הכיר
 * הערות תרגיל ותרגילים שדולגו — ולכן שינוי משקל של סט אחד מחק אותם מהרשומה בשקט, ועריכת
 * הערה של אימון אירובי השאירה רק את שורת הכותרת. בנוסף: תאריך הרשומה נגזר מרגע השמירה
 * האחרונה ולא מהאימון, וכשל כתיבה דווח כהצלחה (והסשן נמחק).
 * הבדיקה מריצה את הפונקציות האמיתיות מתוך קבצי האפליקציה.
 * ==========================================================================*/
const { read, fns } = require('./helpers/source');
const core = read('workout-core.js'), arch = read('archive-logic.js');

let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || info === undefined ? '' : '\n    ' + info}`); }

// ── סביבה: שעון ואחסון מדומים ──────────────────────────────────────────────
function makeEnv() {
    const env = { now: 0, archive: [], full: false, alerts: [], confirms: [], state: {} };
    class FakeDate extends Date {
        constructor(...a) { if (a.length) super(...a); else super(env.now); }
        static now() { return env.now; }
    }
    const write = next => { if (env.full) return false; env.archive = JSON.parse(JSON.stringify(next)); return true; };
    const StorageManager = {
        KEY_AI_HISTORY: 'gympro_ai_history',
        getArchive: () => env.archive,
        saveToArchive: e => write([e].concat(env.archive)),
        updateArchiveEntry(ts, patch) {
            const i = env.archive.findIndex(a => a.timestamp === ts);
            return i === -1 ? false : write(env.archive.map((a, k) => k === i ? Object.assign({}, a, patch) : a));
        },
        getNutritionalState: () => ({ state: 'cut' }), getCardioPrefs: () => ({ soundPack: 'boxing' }),
        pruneUnusedFoodCache: () => 0
    };
    const body = fns(core, ['_fmtW', '_groupSetsWithDrops', '_setLineText', '_setStrVol', '_setStrVolOne', '_tmDerivedTag',
        '_archiveDetailsFromLog', '_archiveSummaryText', '_archiveStamp', '_archiveUpsert', '_existingAiSummary', '_saveToArchive',
        'buildCardioArchiveEntry', '_cardioSummaryText', '_saveCardioToArchive']) + '\n' +
        fns(arch, ['isCardioEntry', '_recalcArchiveDetails', '_rebuildArchiveSummary']);
    env.api = new Function('Date', 'StorageManager', 'state', 'showAlert',
        `const DROP_ARROW = '⤵', PLATE_KG = 2.5; let _coachSummaryText = null, _archiveEditItem = null;
         const isUnilateral = n => n === 'Leg Curl', _displayTM = n => n === 'Bench Press' ? 100 : null;
         const _readinessAtSave = () => null, haptic = () => {};
         const _fmtClock = sec => String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(Math.round(sec % 60)).padStart(2, '0');
         ${body}
         return { _saveToArchive, _saveCardioToArchive, _rebuildArchiveSummary,
                  recalc(item) { _archiveEditItem = item; _recalcArchiveDetails(); return item; } };`
    )(FakeDate, StorageManager, env.state, m => env.alerts.push(m));
    return env;
}
const L = (exName, w, r, rir, x) => Object.assign({ exName, w, r, rir, note: '', isCluster: false, round: null, skip: false }, x || {});
const strengthState = () => ({
    type: 'חזה - גב', week: 3, workoutDurationMins: 67, rmUsed: {},
    workouts: { 'חזה - גב': [{ name: 'Bench Press', isMain: true }] },
    exNotes: { 'Bench Press': 'אחיזה רחבה', 'Face Pull': 'כתף כאבה' },
    log: [
        L('Bench Press', 80, 8, '2', { note: 'עצירה' }), L('Bench Press', 64, 6, '1', { drop: 1 }), L('Bench Press', 80, 7, '1.5'),
        L('Leg Curl', 30, 8, '2'), L('Leg Curl', 0, 0, '2', { skip: true }),
        L('Pull Ups', 0, 12, '3', { isCluster: true, round: 1, wm: 'bw' }), L('Y Raises', 9, 12, '1.5', { isCluster: true, round: 1 }),
        L('Face Pull', 0, 0, '2', { skip: true })
    ]
});
const clone = x => JSON.parse(JSON.stringify(x));

// ── 1. סיום אימון: הטקסט המלא ──────────────────────────────────────────────
const at = (d, h, m) => new Date(2026, 11, d, h, m).getTime();
const env = makeEnv();
Object.assign(env.state, strengthState(), { archivedTimestamp: at(24, 23, 50), finishedAt: at(24, 23, 50) });
env.now = at(24, 23, 50);
env.api._saveToArchive('יום טוב');
const saved = clone(env.archive[0]);
const expected = [
    'GYMPRO ELITE SUMMARY', 'חזה - גב | Week 3 | 24.12.2026 | 67m', '',
    'הערה: יום טוב', '',
    'Bench Press (Main, TM: 100kg) (Vol: 1.6t):', 'הערת תרגיל: אחיזה רחבה',
    '80kg x 8 (RIR 2) | Note: עצירה ⤵ 64kg x 6 (RIR 1)', '80kg x 7 (RIR 1.5)', '',
    'Leg Curl (צד אחד) (Vol: 480kg):', '30kg x 8 (RIR 2)', '(Skipped)', '',
    'Cluster סבב 1:', '  Pull Ups: BW x 12 (RIR 3)', '  Y Raises: 9kg x 12 (RIR 1.5)', '',
    'Face Pull: (Skipped)'
].join('\n');
ok(saved.summary === expected, 'סיכום בסיום אימון — הפורמט המלא', saved.summary);

// ── 2. נסגר אחרי חצות: הרשומה נשארת ביום של האימון ──────────────────────────
env.now = at(25, 0, 10);
env.api._saveToArchive('יום טוב');
ok(env.archive.length === 1, 'שמירה חוזרת מעדכנת את אותה רשומה');
ok(env.archive[0].date === '24.12.26', 'נגמר ב-23:50, נסגר ב-00:10 — התאריך הוא של האימון', env.archive[0].date);
ok(env.archive[0].time === '23:50', 'השעה היא שעת הסיום, לא שעת השמירה', env.archive[0].time);
ok(env.archive[0].summary.includes('| 24.12.2026 |'), 'גם התאריך בטקסט', env.archive[0].summary.split('\n')[1]);
// עם גשר השעון ה-timestamp הוא ההתחלה — אימון שחצה חצות שייך ליום ההתחלה, עם שעה מאותו יום
const cross = makeEnv();
Object.assign(cross.state, strengthState(), { archivedTimestamp: at(24, 23, 30), finishedAt: at(25, 0, 40) });
cross.now = at(25, 0, 45);
cross.api._saveToArchive('');
ok(cross.archive[0].date === '24.12.26' && cross.archive[0].time === '23:30', 'timestamp=התחלה: יום ושעה מאותו יום',
   `${cross.archive[0].date} ${cross.archive[0].time}`);

// ── 3. עריכת הערה בלבד: שום דבר אחר לא משתנה ───────────────────────────────
const noteOnly = clone(saved);
noteOnly.note = 'יום מצוין';
ok(env.api._rebuildArchiveSummary(noteOnly) === expected.replace('הערה: יום טוב', 'הערה: יום מצוין'),
   'עריכת הערה: הערות תרגיל ותרגילים שדולגו נשארים בטקסט', env.api._rebuildArchiveSummary(noteOnly));

// ── 4. עריכת סט ───────────────────────────────────────────────────────────
const setEdit = clone(saved);
setEdit.log[2].w = 82.5;
env.api.recalc(setEdit);
ok(setEdit.details['Bench Press'].note === 'אחיזה רחבה', 'עריכת סט: הערת התרגיל נשארת ב-details', JSON.stringify(setEdit.details['Bench Press']));
ok(setEdit.details['Face Pull'] && setEdit.details['Face Pull'].note === 'כתף כאבה', 'עריכת סט: תרגיל שדולג כולו נשאר ברשומה, עם ההערה');
ok(setEdit.details['Bench Press'].sets[1] === '82.5kg x 7 (RIR 1.5)' && setEdit.details['Bench Press'].vol === 80 * 8 + 64 * 6 + 82.5 * 7, 'והסט עצמו עודכן');
ok(env.api._rebuildArchiveSummary(setEdit) === expected.replace('80kg x 7 (RIR 1.5)', '82.5kg x 7 (RIR 1.5)'), 'ובטקסט השתנתה רק השורה שלו',
   env.api._rebuildArchiveSummary(setEdit));

// ── 5. אימון אירובי: עריכת הערה לא מוחקת את הסבבים ─────────────────────────
const cEnv = makeEnv();
Object.assign(cEnv.state, { type: 'שדו', week: 2, workoutDurationMins: 12, archivedTimestamp: at(24, 19, 0),
    cardio: { mode: 'interval', rounds: 3, workSec: 180, restSec: 60, prepSec: 10, targetSec: null,
              roundLog: [{ i: 1, workSec: 180, restSec: 60 }, { i: 2, workSec: 100, restSec: 0, skipped: true }] } });
cEnv.now = at(24, 19, 0);
cEnv.api._saveCardioToArchive('');
const cardio = clone(cEnv.archive[0]);
ok(/סבב 2: עבודה 01:40 \(נקטע\)/.test(cardio.summary), 'אירובי: סיכום בסיום', cardio.summary);
cardio.note = 'חם מדי';
const cText = cEnv.api._rebuildArchiveSummary(cardio);
ok(cText === cardio.summary.replace('\n\n', '\n\nהערה: חם מדי\n\n'), 'אירובי: עריכת הערה מוסיפה רק את ההערה', cText);

// ── 6. אימונים ישנים בלי log ───────────────────────────────────────────────
const old = { timestamp: at(1, 18, 0), type: 'רגליים', week: 1, duration: 50, note: 'חדש', exOrder: [],
    details: { Squat: { sets: ['120kg x 5 (RIR 2)'], vol: 600 }, 'Bench Press': { sets: ['100kg x 5 (RIR 1)'], vol: 500 } },
    summary: 'GYMPRO ELITE SUMMARY\nרגליים | Week 1 | 1.12.2026 | 50m\n\nSquat (Vol: 600kg):\n120kg x 5 (RIR 2)\n\nBench Press (Main, TM: 115kg) (Vol: 500kg):\n100kg x 5 (RIR 1)' };
const oldText = env.api._rebuildArchiveSummary(old);
ok(oldText === old.summary.replace('50m\n\n', '50m\n\nהערה: חדש\n\n'), 'רשומה ישנה: exOrder ריק ותגית Main לא מוחקים כלום', oldText);
const textOnly = { timestamp: at(1, 18, 0), type: 'רגליים', note: 'חדש', summary: 'GYMPRO ELITE SUMMARY\nרגליים | 1.12.2026\n\nSquat:\n120kg x 5' };
const t1 = env.api._rebuildArchiveSummary(textOnly);
ok(t1 === 'GYMPRO ELITE SUMMARY\nרגליים | 1.12.2026\n\nהערה: חדש\n\nSquat:\n120kg x 5', 'רשומה שיש בה רק טקסט: הטקסט נשאר, ההערה נוספת', t1);
const t2 = env.api._rebuildArchiveSummary(Object.assign({}, textOnly, { note: '', summary: t1 }));
ok(t2 === textOnly.summary, 'ומחיקת ההערה מחזירה את הטקסט המקורי', t2);

// ── 7. כשל כתיבה: מדווח ככשל, ולא משכפל ─────────────────────────────────────
const full = makeEnv();
Object.assign(full.state, strengthState(), { archivedTimestamp: at(24, 20, 0), finishedAt: at(24, 20, 0) });
full.now = at(24, 20, 0);
ok(full.api._saveToArchive('') === true && full.archive.length === 1, 'שמירה שהצליחה מחזירה true');
full.full = true;
ok(full.api._saveToArchive('x') === false, 'אחסון מלא: השמירה מחזירה false');
ok(full.archive.length === 1 && full.archive[0].note === '', 'והרשומה הקיימת נשארת כמו שהיא');
full.state.cardio = null;
ok(full.api._saveCardioToArchive('') === false, 'אירובי בלי נתונים — לא מדווח כהצלחה');

if (failed) { console.log(`\n${failed} בדיקות נכשלו`); process.exit(1); }
console.log('\nכל הבדיקות עברו');
