/* ============================================================================
 * test/exercise-rename.test.js — שינוי שם תרגיל מעביר את ההיסטוריה וה-TM
 * הרצה: node test/exercise-rename.test.js   (ללא תלויות, ללא build)
 *
 * באג (עד v19.21.0): שינוי שם במאגר ("Overhead Press (Main)" → "Overhead Press") עדכן
 * תוכניות ומשקל אחרון בלבד. הארכיון וה-TM נשארו על השם הישן: "ביצוע קודם" ריק,
 * הגרפים התפצלו, וה-Main ביקש 1RM — בלי שגיאה. בלוק EXNAME ב-archive-logic.js.
 * ==========================================================================*/
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'archive-logic.js'), 'utf8');
const block = src.split('EXNAME-START')[1]?.split('EXNAME-END')[0]?.replace(/^[^\n]*\n/, '');
if (!block) { console.error('✗ בלוק EXNAME לא נמצא ב-archive-logic.js'); process.exit(1); }
let api;
try {
    api = new Function(block + '\nreturn { _exRenameEntry, _exRenameKeyed, _exCanonEntry, _lastPerformancesIn };')();
} catch (e) { console.error('✗ פונקציות שינוי השם לא קיימות: ' + e.message); process.exit(1); }
const { _exRenameEntry, _exRenameKeyed, _exCanonEntry, _lastPerformancesIn } = api;

let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || !info ? '' : '\n    ' + info}`); }

const OLD = 'Overhead Press (Main)', NEW = 'Overhead Press';
const entry = {
    date: '28.11.26',
    exOrder: [OLD, 'Lateral Raises'],
    details: { [OLD]: { sets: ['52.5kg x 5 (RIR 2)'], vol: 262.5 }, 'Lateral Raises': { sets: ['10kg x 12'], vol: 120 } },
    log: [{ exName: OLD, w: 52.5, r: 5 }, { exName: 'Lateral Raises', w: 10, r: 12 }],
    summary: `GYMPRO ELITE SUMMARY\n\n${OLD} (Main, TM: 60kg) (Vol: 262.5kg):\n52.5kg x 5 (RIR 2)\n\nLateral Raises (Vol: 120kg):\n10kg x 12`,
};
const r = _exRenameEntry(entry, OLD, NEW);
ok(r.changed, 'רשומה עם השם הישן משתנה');
ok(r.entry.details[NEW] && !r.entry.details[OLD], 'details עובר לשם החדש');
ok(r.entry.exOrder[0] === NEW, 'סדר התרגילים מעודכן');
ok(r.entry.log[0].exName === NEW && r.entry.log[1].exName === 'Lateral Raises', 'יומן הסטים מעודכן, תרגיל אחר לא נגוע');
ok(r.entry.summary.includes(`\n${NEW} (Main, TM: 60kg) (Vol:`) && !r.entry.summary.includes(OLD), 'כותרת בסיכום מעודכנת עם התגית', r.entry.summary);
ok(entry.details[OLD], 'הרשומה המקורית לא שונתה (פונקציה טהורה)');
ok(_lastPerformancesIn([r.entry], NEW, 5).length === 1, '"ביצוע קודם" מוצא את ההיסטוריה בשם החדש');
ok(!_exRenameEntry({ details: { 'Squat': { sets: [] } } }, OLD, NEW).changed, 'רשומה בלי התרגיל — ללא שינוי');
ok(_exRenameEntry({ details: { 'overhead press (main)': { sets: ['x'] } } }, OLD, NEW).entry.details[NEW], 'וריאנט רישיות של השם הישן עובר גם הוא');

const tms = { [OLD]: 60, 'Bench Press': 115 };
const k = _exRenameKeyed(tms, OLD, NEW);
ok(k.changed && k.obj[NEW] === 60 && !(OLD in k.obj) && k.obj['Bench Press'] === 115, 'TM עובר לשם החדש', JSON.stringify(k.obj));
const k2 = _exRenameKeyed({ [OLD]: 60, [NEW]: 40 }, OLD, NEW);
ok(k2.obj[NEW] === 60, 'ערך ישן לשם החדש — הנתון של השם הישן גובר');
ok(!_exRenameKeyed({ 'Bench Press': 1 }, OLD, NEW).changed, 'מפה בלי השם — ללא שינוי');

// האיחוד הקיים עדיין עובד אחרי הפיצול ל-_exApplyMap
const c = _exCanonEntry({ details: { 'leg press': { sets: ['1'] } } }, ['Leg Press']);
ok(c.changed && c.entry.details['Leg Press'], 'איחוד שמות (canonicalize) לא נשבר');

if (failed) { console.log(`\n${failed} בדיקות נכשלו`); process.exit(1); }
console.log('\nכל הבדיקות עברו');
