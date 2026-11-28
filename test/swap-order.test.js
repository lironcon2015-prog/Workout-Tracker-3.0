/* ============================================================================
 * test/swap-order.test.js — מסך ההחלפה לא נופל על סבב/אירובי בלי name
 * הרצה: node test/swap-order.test.js   (ללא תלויות, ללא build)
 *
 * באג: "החלף סדר עם תרגיל אחר" עבר על כל הפריטים אחרי התרגיל הנוכחי.
 * סבב ואירובי אין להם name, ו-getExInitials זרק לפני navigate — הכפתור
 * נראה מת. המקרה: Leg Curl, אחריו תרגיל רגיל, ואחריו סבב.
 * ==========================================================================*/
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'workout-core.js'), 'utf8');
const block = src.split('SWAP-ORDER-START')[1]?.split('SWAP-ORDER-END')[0]?.replace(/^[^\n]*\n/, '');
if (!block) { console.error('✗ בלוק SWAP-ORDER לא נמצא'); process.exit(1); }
const { _swapOrderCandidates } = new Function(block + '\nreturn { _swapOrderCandidates };')();

const initialsBlock = src.slice(src.indexOf('function getExInitials'), src.indexOf('function getMuscleBadge'));
const getExInitials = new Function(initialsBlock + '\nreturn getExInitials;')();

let failed = 0;
function ok(cond, name) {
    console.log(`${cond ? '✓' : '✗'} ${name}`);
    if (!cond) failed++;
}

const cluster = { type: 'cluster', rounds: 3, exercises: [{ name: 'A' }, { name: 'B' }] };
const cardio = { type: 'cardio', mode: 'open', targetSec: 600 };
const plan = [
    { name: 'Squat' },
    { name: 'Lying Leg Curl (Double)' },
    { name: 'Romanian Deadlift' },
    cluster,
    { name: 'Seated Calf Raise' },
    cardio
];

const after = _swapOrderCandidates(plan, 1);
let crashed = false;
try { after.forEach(({ item }) => getExInitials(item.name)); }
catch (e) { crashed = true; }
ok(!crashed, 'הכרטיסים שנבנים לא מגיעים ל-getExInitials בלי שם');

let bareThrows = false;
try { getExInitials(undefined); } catch (e) { bareThrows = true; }
ok(bareThrows, 'getExInitials בלי שם עדיין זורק — סבב ברשימה היה מפיל את המסך');

ok(after.map(x => x.item.name).join() === 'Romanian Deadlift,Seated Calf Raise',
   'אחרי Leg Curl: תרגיל רגיל נשאר, הסבב שאחריו והאירובי לא נכנסים');

ok(after.map(x => x.idx).join() === '2,4', 'האינדקס המקורי נשמר (לא אינדקס אחרי הסינון)');

ok(_swapOrderCandidates(plan, 0).map(x => x.item.name).join() === 'Lying Leg Curl (Double),Romanian Deadlift,Seated Calf Raise',
   'תוכנית מעורבת: רק תרגילים עם שם');

ok(_swapOrderCandidates([{ name: 'A' }, { name: 'B' }, { name: 'C' }], 0).map(x => x.item.name).join() === 'B,C',
   'בלי סבב — אותה רשימה כמו קודם');

ok(_swapOrderCandidates(plan, 5).length === 0, 'אין מה שאחרי האימון');
ok(_swapOrderCandidates([{ name: 'Only' }, cluster], 0).length === 0, 'רק סבב אחרי הנוכחי → אין מקטע סדר');
ok(_swapOrderCandidates(null, 0).length === 0, 'רשימה חסרה');
ok(_swapOrderCandidates([{ name: '' }, { name: 'Ok' }], -1).map(x => x.item.name).join() === 'Ok', 'שם ריק לא כרטיס');

ok(getExInitials('Lying Leg Curl (Double)') === 'LL', 'ראשי תיבות של תרגיל רגיל לא השתנו');
ok(getExInitials('Bench Press (Main)') === 'BP', 'סוגריים עדיין יורדים');

console.log(failed ? `\n${failed} נכשלו` : '\nהכול עבר');
process.exit(failed ? 1 : 0);
