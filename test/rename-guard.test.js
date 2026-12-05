/* ============================================================================
 * test/rename-guard.test.js — שינוי שם חסום רק באימון שהתחיל בפועל
 * הרצה: node test/rename-guard.test.js   (ללא תלויות, ללא build)
 *
 * באג (v19.21.1): החסימה נשענה על hasActiveSession — קיום מפתח session. העורך עצמו
 * שומר session בלי workoutStartTime, ולכן שינוי שם מתוך העורך נחסם ב"באמצע אימון".
 * בלוק SESSIONWORKOUT ב-storage.js.
 * ==========================================================================*/
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'storage.js'), 'utf8');
const block = src.split('SESSIONWORKOUT-START')[1]?.split('SESSIONWORKOUT-END')[0]?.replace(/^[^\n]*\n/, '');
if (!block) { console.error('✗ בלוק SESSIONWORKOUT לא נמצא ב-storage.js'); process.exit(1); }
const _sessionIsWorkout = new Function(block + '\nreturn _sessionIsWorkout;')();

let failed = 0;
function ok(cond, name) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}`); }

ok(_sessionIsWorkout({ state: { workoutStartTime: 1733400000000, log: [] } }) === true, 'אימון שהתחיל — חסום');
ok(_sessionIsWorkout({ state: { historyStack: ['ui-editor'] } }) === false, 'session של עורך בלבד — לא אימון');
ok(_sessionIsWorkout(null) === false, 'אין session');
ok(_sessionIsWorkout({}) === false, 'session פגום');

const ed = fs.readFileSync(path.join(root, 'editor-logic.js'), 'utf8');
const guard = ed.split('\n').find(l => l.includes('אי אפשר לשנות שם תרגיל באמצע אימון'));
ok(!!guard && guard.includes('hasWorkoutInProgress') && !guard.includes('hasActiveSession'), 'שינוי השם בודק אימון בפועל, לא קיום session');

if (failed) { console.log(`\n${failed} בדיקות נכשלו`); process.exit(1); }
console.log('\nכל הבדיקות עברו');
