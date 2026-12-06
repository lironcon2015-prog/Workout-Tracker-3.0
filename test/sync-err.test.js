/* ============================================================================
 * test/sync-err.test.js — סיווג כשל כתיבה לענן
 * הרצה: node test/sync-err.test.js   (ללא תלויות, ללא build)
 *
 * באג (עד v19.22.1): כתיבה שלא אושרה תוך 15ש' (LIVE_TIMEOUT) סווגה 'other' והוצגה
 * כ"בדוק חיבור רשת". בפועל הכתיבה נשארת בתור של ה-SDK ומושלמת לבד — אזעקת שווא
 * שחזרה בכל חזרה מהרקע ב-iOS. בלוק SYNCERR ב-storage.js.
 * ==========================================================================*/
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'storage.js'), 'utf8');
const block = src.split('SYNCERR-START')[1]?.split('SYNCERR-END')[0]?.replace(/^[^\n]*\n/, '');
if (!block) { console.error('✗ בלוק SYNCERR לא נמצא ב-storage.js'); process.exit(1); }
const M = eval('({' + block + '\n})');

let failed = 0;
function ok(cond, name) {
    console.log(`${cond ? '✓' : '✗'} ${name}`);
    if (!cond) failed++;
}

const timeoutErr = new Error('LIVE_TIMEOUT');
ok(M._syncErrType(timeoutErr) === 'timeout', 'LIVE_TIMEOUT מסווג timeout, לא other');
ok(typeof M._describeErr === 'function' &&
   !/בדוק חיבור רשת/.test(M._describeErr('timeout', 'LIVE_TIMEOUT · 0.40MB · 15ש׳')),
   'timeout אינו מוצג כ"בדוק חיבור רשת"');
ok(M._describeErr && /0\.40MB/.test(M._describeErr('timeout', 'LIVE_TIMEOUT · 0.40MB · 15ש׳')),
   'timeout נושא את הפירוט (גודל/זמן)');
ok(M._syncErrType({ code: 'invalid-argument', message: 'exceeds the maximum allowed size 1048487' }) === 'size',
   'חריגת גודל נשארת size');
ok(M._syncErrType(new Error('Nested arrays are not supported')) === 'data', 'מבנה פסול נשאר data');
ok(M._syncErrType(new Error('permission-denied')) === 'other', 'כשל אחר נשאר other');
ok(M._describeErr && /בדוק חיבור רשת · x/.test(M._describeErr('other', 'x')), 'other עדיין נושא הודעה גולמית');

if (failed) { console.error(`\n${failed} בדיקות נכשלו`); process.exit(1); }
console.log('\nכל הבדיקות עברו');
