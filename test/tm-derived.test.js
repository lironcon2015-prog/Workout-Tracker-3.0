/* ============================================================================
 * test/tm-derived.test.js — תרגיל "נגזר מ-TM" (v19.21)
 * הרצה: node test/tm-derived.test.js   (ללא תלויות, ללא build)
 *
 * משקל = TM של התרגיל עצמו × אחוז, מעוגל ל-2.5 (כמו Main). בלי TM למקור — אין משקל (לא 0,
 * שהיה נכנס לפיקר כיעד). התגית בסיכום חורטת את ה-TM של יום האימון, ועריכה בארכיון
 * (_rebuildArchiveSummary) חייבת לשמר אותה — אחרת המידע נמחק בשקט, כי אין לו שדה ברשומה.
 * בלוק TMDERIVED ב-workout-core.js.
 * ==========================================================================*/
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

const src = fs.readFileSync(path.join(root, 'workout-core.js'), 'utf8');
const block = src.split('TMDERIVED-START')[1]?.split('TMDERIVED-END')[0]?.replace(/^[^\n]*\n/, '');
if (!block) { console.error('✗ בלוק TMDERIVED לא נמצא ב-workout-core.js'); process.exit(1); }
const { _tmDerivedResolve, _tmDerivedTag, _tmLookup } =
    new Function(block + '\nreturn { _tmDerivedResolve, _tmDerivedTag, _tmLookup };')();

let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || !info ? '' : '\n    ' + info}`); }

// v19.21.1: ה-TM הוא של התרגיל עצמו — לא של תרגיל אחר באותו יום
const TMS = { 'Close-Grip Bench': 115, 'Bench Press': 140, 'Paused Squat': '120', 'Shrugs': '' };
const r = _tmDerivedResolve({ name: 'Close-Grip Bench', tmDerived: { pct: 70 } }, TMS);
ok(r && r.w === 80 && r.tm === 115, 'TM של התרגיל עצמו: 115 × 70% = 80.5 → 80', JSON.stringify(r));
const legacy = _tmDerivedResolve({ name: 'Close-Grip Bench', tmDerived: { src: 'Bench Press', pct: 70 } }, TMS);
ok(legacy && legacy.tm === 115, 'src ישן (TM של תרגיל אחר) — מתעלמים ממנו', JSON.stringify(legacy));
ok(_tmDerivedResolve({ name: 'Close-Grip Bench', tmDerived: { pct: 65 } }, TMS).w === 75, '115 × 65% = 74.75 → 75');
ok(_tmDerivedResolve({ name: 'Paused Squat', tmDerived: { pct: 75 } }, TMS).w === 90, 'TM שנשמר כמחרוזת נקרא כמספר');
const noTm = _tmDerivedResolve({ name: 'Shrugs', tmDerived: { pct: 70 } }, TMS);
ok(noTm && noTm.w === null && noTm.tm === null, 'בלי TM לתרגיל: w=null, לא 0', JSON.stringify(noTm));
ok(_tmDerivedResolve({ name: 'X', sets: 3 }, TMS) === null, 'פריט רגיל — לא נגזר');
ok(_tmDerivedResolve({ name: 'Bench Press', isMain: true, tmDerived: { pct: 70 } }, TMS) === null, 'Main גובר על שארית tmDerived');
ok(_tmDerivedResolve({ name: 'Close-Grip Bench', tmDerived: { pct: 0 } }, TMS) === null, 'אחוז לא תקין — לא נגזר');
// v19.22: tmFrom — קישור מכוון ל-TM של Main אחר (שני שמות, TM אחד)
const linked = _tmDerivedResolve({ name: 'Bench Volume', tmDerived: { pct: 70, tmFrom: 'Bench Press' } }, TMS);
ok(linked && linked.tm === 140 && linked.w === 97.5 && linked.from === 'Bench Press', 'tmFrom: 140 × 70% = 98 → 97.5', JSON.stringify(linked));
const linkedNo = _tmDerivedResolve({ name: 'Close-Grip Bench', tmDerived: { pct: 70, tmFrom: 'Deleted Ex' } }, TMS);
ok(linkedNo && linkedNo.tm === null && linkedNo.w === null, 'מקור בלי TM — אין משקל, לא נופל ל-TM של התרגיל עצמו', JSON.stringify(linkedNo));
ok(_tmDerivedResolve({ name: 'Close-Grip Bench', tmDerived: { pct: 70, tmFrom: '  ' } }, TMS).tm === 115, 'tmFrom ריק — TM עצמי');
ok(_tmDerivedTag(linked) === ' (TM-derived: 70% of Bench Press, TM: 140kg)', 'תגית עם מקור', _tmDerivedTag(linked));
ok(_tmLookup(TMS, ' close-grip bench ') === 115, 'שם שונה באותיות/רווחים עדיין נמצא');

ok(_tmDerivedTag(r) === ' (TM-derived: 70%, TM: 115kg)', 'תגית בסיכום', _tmDerivedTag(r));
ok(_tmDerivedTag(noTm) === ' (TM-derived: 70%)', 'תגית בלי TM');
ok(_tmDerivedTag(null) === '', 'לא נגזר — בלי תגית');

// עריכה בארכיון: הרגקס ב-_rebuildArchiveSummary משמר את התגית
const arch = fs.readFileSync(path.join(root, 'archive-logic.js'), 'utf8');
const line = arch.split('\n').find(l => l.includes('_origSummary.match(new RegExp('));
const reSrc = line && line.match(/new RegExp\('\^' \+ esc \+ '(.*)', 'm'\)/);
ok(!!reSrc, 'נמצא הרגקס של שימור התגיות ב-archive-logic.js');
if (reSrc) {
    const pattern = new Function(`return '${reSrc[1]}';`)();
    const summary = 'GYMPRO ELITE SUMMARY\n\nBench Press (Main, TM: 115kg) (Vol: 3.1t):\nClose-Grip Bench (TM-derived: 70%, TM: 115kg) (Vol: 1.8t):\n' +
        'Shrugs (TM-derived: 70% of Overhead Press (Main), TM: 60kg) (צד אחד) (Vol: 640kg):\nPaused Bench (TM-derived: 65% of OHP) (Vol: 1t):\n';
    const esc = n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tagOf = name => { const m = summary.match(new RegExp('^' + esc(name) + pattern, 'm')); return m ? m[1] : ''; };
    ok(tagOf('Bench Press') === ' (Main, TM: 115kg)', 'Main נשמר');
    ok(tagOf('Close-Grip Bench') === ' (TM-derived: 70%, TM: 115kg)', 'תגית נגזר נשמרת בעריכה', tagOf('Close-Grip Bench'));
    ok(tagOf('Shrugs') === ' (TM-derived: 70% of Overhead Press (Main), TM: 60kg)', 'מקור עם סוגריים בשם + צד אחד', tagOf('Shrugs'));
    ok(tagOf('Paused Bench') === ' (TM-derived: 65% of OHP)', 'תגית בלי TM נשמרת', tagOf('Paused Bench'));
}

if (failed) { console.log(`\n${failed} בדיקות נכשלו`); process.exit(1); }
console.log('\nכל הבדיקות עברו');
