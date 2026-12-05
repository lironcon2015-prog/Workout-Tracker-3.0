/* ============================================================================
 * test/tm-derived.test.js — תרגיל "נגזר מ-TM" (v19.21)
 * הרצה: node test/tm-derived.test.js   (ללא תלויות, ללא build)
 *
 * משקל = TM של המקור × אחוז, מעוגל ל-2.5 (כמו Main). בלי TM למקור — אין משקל (לא 0,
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
const { _tmDerivedResolve, _tmDerivedTag, _tmDerivedSources, _tmLookup } =
    new Function(block + '\nreturn { _tmDerivedResolve, _tmDerivedTag, _tmDerivedSources, _tmLookup };')();

let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || !info ? '' : '\n    ' + info}`); }

const TMS = { 'Bench Press': 115, 'Squat': '140', 'OHP': '', 'Deadlift': null };
const r = _tmDerivedResolve({ tmDerived: { src: 'Bench Press', pct: 70 } }, TMS);
ok(r && r.w === 80 && r.tm === 115, '115 × 70% = 80.5 → 80', JSON.stringify(r));
ok(_tmDerivedResolve({ tmDerived: { src: 'Bench Press', pct: 65 } }, TMS).w === 75, '115 × 65% = 74.75 → 75');
ok(_tmDerivedResolve({ tmDerived: { src: 'Squat', pct: 75 } }, TMS).w === 105, 'TM שנשמר כמחרוזת נקרא כמספר');
const noTm = _tmDerivedResolve({ tmDerived: { src: 'OHP', pct: 70 } }, TMS);
ok(noTm && noTm.w === null && noTm.tm === null, 'מקור בלי TM: w=null, לא 0', JSON.stringify(noTm));
ok(_tmDerivedResolve({ sets: 3 }, TMS) === null, 'פריט רגיל — לא נגזר');
ok(_tmDerivedResolve({ tmDerived: { src: 'Bench Press', pct: 0 } }, TMS) === null, 'אחוז לא תקין — לא נגזר');
ok(_tmLookup(TMS, ' bench press ') === 115, 'שם מקור לא תואם באותיות/רווחים עדיין נמצא');

ok(_tmDerivedTag(r) === ' (TM-derived: 70% of Bench Press, TM: 115kg)', 'תגית בסיכום', _tmDerivedTag(r));
ok(_tmDerivedTag(noTm) === ' (TM-derived: 70% of OHP)', 'תגית בלי TM');
ok(_tmDerivedTag(null) === '', 'לא נגזר — בלי תגית');

const srcs = _tmDerivedSources(TMS).map(x => x.name).join(',');
ok(srcs === 'Bench Press,Squat', 'מקורות לעורך: רק תרגילים עם TM מספרי', srcs);

// עריכה בארכיון: הרגקס ב-_rebuildArchiveSummary משמר את התגית
const arch = fs.readFileSync(path.join(root, 'archive-logic.js'), 'utf8');
const line = arch.split('\n').find(l => l.includes('_origSummary.match(new RegExp('));
const reSrc = line && line.match(/new RegExp\('\^' \+ esc \+ '(.*)', 'm'\)/);
ok(!!reSrc, 'נמצא הרגקס של שימור התגיות ב-archive-logic.js');
if (reSrc) {
    const pattern = new Function(`return '${reSrc[1]}';`)();
    const summary = 'GYMPRO ELITE SUMMARY\n\nBench Press (Main, TM: 115kg) (Vol: 3.1t):\nClose-Grip Bench (TM-derived: 70% of Bench Press, TM: 115kg) (Vol: 1.8t):\n' +
        'Shrugs (TM-derived: 70% of Overhead Press (Main), TM: 60kg) (צד אחד) (Vol: 640kg):\nPaused Bench (TM-derived: 65% of OHP) (Vol: 1t):\n';
    const esc = n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tagOf = name => { const m = summary.match(new RegExp('^' + esc(name) + pattern, 'm')); return m ? m[1] : ''; };
    ok(tagOf('Bench Press') === ' (Main, TM: 115kg)', 'Main נשמר');
    ok(tagOf('Close-Grip Bench') === ' (TM-derived: 70% of Bench Press, TM: 115kg)', 'תגית נגזר נשמרת בעריכה', tagOf('Close-Grip Bench'));
    ok(tagOf('Shrugs') === ' (TM-derived: 70% of Overhead Press (Main), TM: 60kg)', 'מקור עם סוגריים בשם + צד אחד', tagOf('Shrugs'));
    ok(tagOf('Paused Bench') === ' (TM-derived: 65% of OHP)', 'תגית בלי TM נשמרת', tagOf('Paused Bench'));
}

if (failed) { console.log(`\n${failed} בדיקות נכשלו`); process.exit(1); }
console.log('\nכל הבדיקות עברו');
