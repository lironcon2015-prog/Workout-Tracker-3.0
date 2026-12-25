/* ============================================================================
 * test/set-delete.test.js — מחיקת סט שיש לו דרופ (v19.23.3)
 * הרצה: node test/set-delete.test.js   (ללא תלויות, ללא build)
 *
 * הרקע: מחיקת סט הסירה מה-log רק את השורה שלו. הדרופ שאחריו נשאר יתום, וכל מסך ספר
 * אותו כסט רגיל — במשקל המופחת. המחיקה קיימת בשני מקומות (אימון/סיכום, ארכיון); הבדיקה
 * מריצה את שתי הפונקציות האמיתיות.
 * ==========================================================================*/
const { read, fns } = require('./helpers/source');
const core = read('workout-core.js'), arch = read('archive-logic.js');

let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || info === undefined ? '' : '\n    ' + info}`); }

const L = (exName, w, x) => Object.assign({ exName, w, r: 8, rir: '2', note: '', isCluster: false, round: null }, x || {});
const LOG = () => [L('A', 100), L('A', 80, { drop: 1 }), L('A', 60, { drop: 2 }), L('A', 90), L('B', 50), L('B', 40, { drop: 1 }), L('A', 70)];
const show = log => log.map(e => `${e.exName}${e.w}${e.drop ? 'd' : ''}${e.skip ? 's' : ''}`).join(' ');

const SHARED = `const DROP_ARROW = '⤵', PLATE_KG = 2.5, isUnilateral = () => false;
    const document = { getElementById: () => ({ style: {}, value: '' }) };
    const showConfirm = (msg, onOk) => { G.confirms.push(msg); if (G.answer) onOk(); };\n` +
    fns(core, ['_fmtW', '_groupSetsWithDrops', '_setLineText', '_setStrVol', '_setStrVolOne', '_archiveDetailsFromLog',
               '_dropsOf', '_removeSetWithDrops', '_confirmSetDelete']) + '\n';

// ── אימון / מסך סיכום ─────────────────────────────────────────────────────
function delLive(log, realIdx, answer = true, st = {}) {
    const G = { confirms: [], answer, advanced: 0, saved: 0 };
    const state = Object.assign({ log, currentExName: 'A' }, st);
    new Function('G', 'state', 'idx', SHARED +
        `let _editFromArchive = false, _editSetRealIdx = idx, _editFromLog = true, _editFromSummary = false;
         const closeEditModal = () => {}, openSessionLog = () => {}, _saveSummaryEdit = () => {}, _saveToArchive = () => true, buildSummaryUI = () => {};
         const _advanceAfterSet = () => { G.advanced++; }, StorageManager = { saveSessionState: () => { G.saved++; } };\n` +
        fns(core, ['deleteSetFromLog']) + '\ndeleteSetFromLog();')(G, state, realIdx);
    return Object.assign(G, { log: state.log });
}
let r = delLive(LOG(), 0);
ok(show(r.log) === 'A90 B50 B40d A70', 'אימון: מחיקת סט אב מוחקת גם את שני הדרופים שלו', show(r.log));
ok(r.confirms.length === 1 && /2 דרופים/.test(r.confirms[0]), 'ורק אחרי אישור שאומר זאת', r.confirms.join());
r = delLive(LOG(), 0, false);
ok(show(r.log) === show(LOG()) && r.saved === 0, 'ביטול — לא נמחק כלום', show(r.log));
r = delLive(LOG(), 3);
ok(show(r.log) === 'A100 A80d A60d B50 B40d A70' && !r.confirms.length, 'סט בלי דרופ: נמחק מיד, בלי שאלה', show(r.log));
r = delLive(LOG(), 1);
ok(show(r.log) === 'A100 A60d A90 B50 B40d A70' && !r.confirms.length, 'מחיקת דרופ בודד: רק הוא', show(r.log));
r = delLive([L('B', 50), L('A', 100), L('A', 0, { skip: true }), L('B', 40, { drop: 1 })], 1);
ok(show(r.log) === 'B50 A0s B40d', 'דרופ של תרגיל אחר אינו שלו', show(r.log));
// דרופ פתוח (עוד לא נרשם) על הסט שנמחק — יוצאים ממצב הדרופ, אחרת הדרופ הבא יירשם יתום
r = delLive([L('A', 100), L('A', 90)], 1, true, { dropMode: true });
ok(r.advanced === 1, 'דרופ פתוח על הסט שנמחק — מתבטל');
r = delLive([L('A', 100), L('A', 90)], 0, true, { dropMode: true });
ok(r.advanced === 0, 'ומחיקת סט אחר לא נוגעת בדרופ הפתוח');

// ── ארכיון ────────────────────────────────────────────────────────────────
function delArch(item, logIdx, ex, answer = true) {
    const G = { confirms: [], answer, item };
    new Function('G', 'logIdx', 'ex', SHARED +
        `let _archiveEditItem = G.item, _archiveEditSetLogIdx = logIdx, _archiveEditSetExName = ex ? ex.name : null,
             _archiveEditSetExIdx = ex ? ex.idx : -1, _archiveEditDropTail = ex ? ex.tail : '', _editFromArchive = true;
         const _renderArchiveEditView = () => {};\n` +
        fns(arch, ['_recalcArchiveDetails', '_recalcExVolume', '_closeArchiveSetEdit', 'deleteArchiveSet']) + '\ndeleteArchiveSet();')(G, logIdx, ex);
    return G;
}
let a = delArch({ log: LOG(), details: {} }, 0);
ok(show(a.item.log) === 'A90 B50 B40d A70', 'ארכיון: מחיקת סט אב מוחקת גם את הדרופים', show(a.item.log));
ok(a.item.details.A.sets.length === 2 && a.item.details.A.vol === (90 + 70) * 8, 'ומספר הסטים והנפח מחושבים מחדש', JSON.stringify(a.item.details.A));
a = delArch({ log: LOG(), details: {} }, 0, null, false);
ok(show(a.item.log) === show(LOG()), 'ארכיון: ביטול — לא נמחק כלום');
const oldItem = () => ({ exOrder: ['A'], details: { A: { sets: ['100kg x 8 (RIR 2) ⤵ 80kg x 8 (RIR 2)', '90kg x 8 (RIR 2)'], vol: 2160 } } });
a = delArch(oldItem(), -1, { name: 'A', idx: 0, tail: '⤵ 80kg x 8 (RIR 2)' });
ok(a.item.details.A.sets.join() === '90kg x 8 (RIR 2)' && a.confirms.length === 1, 'ארכיון ישן בלי log: אותה שאלה, והשורה כולה נמחקת', a.confirms.join());
a = delArch({ exOrder: ['A'], details: { A: { sets: ['90kg x 8 (RIR 2)'], vol: 720 } } }, -1, { name: 'A', idx: 0, tail: '' });
ok(!a.item.details.A && a.item.exOrder.length === 0 && !a.confirms.length, 'ארכיון ישן: מחיקת הסט היחיד מסירה את התרגיל');

if (failed) { console.log(`\n${failed} בדיקות נכשלו`); process.exit(1); }
console.log('\nכל הבדיקות עברו');
