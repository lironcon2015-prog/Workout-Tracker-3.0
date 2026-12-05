/* ============================================================================
 * test/confirm-target.test.js — כרטיס "היום" במסך הביניים (הצעה B, v19.20.1)
 * הרצה: node test/confirm-target.test.js   (ללא תלויות, ללא build)
 *
 * הכרטיס מציג רק מה שידוע לפני שהתרגיל התחיל: ל-Main — הסט העליון מה-TM ומהשבוע,
 * באותו עיגול כמו applyRMAndStart (ו-Cut מגביל ל-4 סטים); לתרגיל רגיל — משקל רק אם
 * התוכנית קובעת אותו. "פעם קודמת" = הסט הכבד, בלי מקטעי דרופ.
 * בלוק CONFIRMTARGET ב-workout-core.js.
 * ==========================================================================*/
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'workout-core.js'), 'utf8');
const block = src.split('CONFIRMTARGET-START')[1]?.split('CONFIRMTARGET-END')[0]?.replace(/^[^\n]*\n/, '');
if (!block) { console.error('✗ בלוק CONFIRMTARGET לא נמצא ב-workout-core.js'); process.exit(1); }
const { _confirmTargetModel, _histTopSet, _fmtRest } =
    new Function(block + '\nreturn { _confirmTargetModel, _histTopSet, _fmtRest };')();

let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || !info ? '' : '\n    ' + info}`); }

const W1 = { pct: [0.65, 0.75, 0.85, 0.75, 0.65] };
const main = _confirmTargetModel({ isMain: true }, { tm: 115, scheme: W1, restSec: 180 });
ok(main.big === 97.5 && main.line.includes('5 סטים'), 'Main: סט עליון = 85% × 115 מעוגל ל-2.5', JSON.stringify(main));
const cut = _confirmTargetModel({ isMain: true }, { tm: 100, scheme: { pct: [0.5, 0.6, 0.7, 0.8, 0.9] }, cutCap: 4 });
ok(cut.big === 80 && cut.line.includes('4 סטים'), 'Main ב-Cut: רק 4 הסטים הראשונים', JSON.stringify(cut));
const noTm = _confirmTargetModel({ isMain: true }, { tm: null, scheme: W1 });
ok(noTm.big === null && /1RM/.test(noTm.line), 'Main בלי TM: בלי מספר מנוחש');

const plain = _confirmTargetModel({ sets: 3 }, { rangeLabel: '8–12', restSec: 90 });
ok(plain.big === 3 && plain.unit === 'סטים' && plain.line.includes('8–12'), 'רגיל בלי משקל בתוכנית: מספר סטים, לא משקל', JSON.stringify(plain));
const tw = _confirmTargetModel({ sets: 4, targetWeight: 60 }, { rangeLabel: '6–8' });
ok(tw.big === 60 && tw.unit === 'ק״ג' && tw.line === '4 סטים × 6–8', 'משקל מהתוכנית מוצג', JSON.stringify(tw));
const bw = _confirmTargetModel({ sets: 3, targetWeight: 0, weightMode: 'bw' }, { rangeLabel: '10' });
ok(bw.unit === 'סטים', 'משקל גוף: לא מוצג "0 ק״ג"');
const pl = _confirmTargetModel({ sets: 3, targetWeight: 5, weightMode: 'plates' }, { rangeLabel: '10' });
ok(pl.unit === 'פלטות', 'פלטות מוצגות כפלטות');

ok(JSON.stringify(_histTopSet(['82.5kg x 8 (RIR 2)', '85kg x 6 (RIR 1) | Note: x', '85kg x 7 (RIR 0)'])) === '{"w":85,"r":7}', 'פעם קודמת: הכבד, ובשוויון — יותר חזרות');
ok(JSON.stringify(_histTopSet(['60kg x 10 ⤵ 100kg x 3'])) === '{"w":60,"r":10}', 'דרופ: רק המקטע הראשון נספר');
ok(_histTopSet(['BW x 12', '5 פלטות x 8']) === null, 'בלי סט בק"ג — אין "פעם קודמת"');
ok(_fmtRest(90) === '1:30' && _fmtRest(45) === '45 ש׳' && _fmtRest(180) === '3:00', 'פורמט מנוחה');

if (failed) { console.log(`\n${failed} בדיקות נכשלו`); process.exit(1); }
console.log('\nכל הבדיקות עברו');
