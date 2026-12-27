/* ============================================================================
 * test/session-plan.test.js — החלפת תרגיל והחלפת סדר חלות על הסשן בלבד (חובות 19–23)
 * הרצה: node test/session-plan.test.js   (ללא תלויות, ללא build)
 *
 * חמישה כשלים שקטים: תרגיל מתוכנן שנעלם כי בוצע תחליף שלו, סדר שדלף לתוכנית השמורה,
 * יעדי תוכנית שנפלו כשהמסך נפתח לפי שם, מחליף של Main שקיבל סטים של 5/3/1, וגיליון
 * שהציג את המקור במקום את מה שבוצע. הבדיקה מריצה את checkFlow האמיתי.
 * ==========================================================================*/
const { read, fn, block } = require('./helpers/source');
const src = read('workout-core.js');

let failed = 0;
const ok = (c, n, i) => { if (!c) failed++; console.log(`${c ? '✓' : '✗'} ${n}${c || i === undefined ? '' : '\n    ' + JSON.stringify(i)}`); };
const names = l => l.map(x => x.type === 'cluster' ? '[' + x.exercises.map(e => e.name).join('+') + ']' : x.name).join();

const NAMES = ['_rawPlan', '_sessionPlan', '_resetSessionPlan', '_setPlanSlot', '_swapSessionOrder', '_planItemFor', 'checkFlow', 'finishCluster'];
const PLAN = () => [
    { name: 'Bench', isMain: true, sets: 5, restTime: 180, targetWeight: 80 },
    { name: 'Arnold Press', sets: 4, restTime: 75, repMin: 6, repMax: 9, targetWeight: 22 },
    { type: 'cluster', rounds: 3, exercises: [{ name: 'A' }, { name: 'B', restTime: 20 }] },
    { name: 'Dumbbell Shoulder Press', sets: 3, restTime: 60 },
];
function app(over) {
    const state = Object.assign({ type: 'P', workouts: { P: PLAN() }, exIdx: 0, completedExInSession: [], planOrder: null, planSlots: {}, log: [] }, over);
    const shown = [];
    const body = block(src, 'SESSIONPLAN') + '\n' + NAMES.map(n => fn(src, n)).join('\n') + '\n' + fn(src, 'isExOrVariationDone');
    const ret = NAMES.map(n => `${n}: typeof ${n} === 'function' ? ${n} : null`).join(',');
    const api = new Function('state', 'showConfirmScreen', 'navigate', 'StorageManager', 'deepClone', 'getSubstitutes', 'document', 'finish',
        `${body}\nreturn {${ret}};`)(state, () => shown.push(state.exIdx), s => shown.push(s), { saveSessionState() {} },
        o => JSON.parse(JSON.stringify(o)),
        n => ({ 'Arnold Press': ['Machine Press'], 'Dumbbell Shoulder Press': ['Machine Press'] }[n] || []),
        { getElementById: () => ({ classList: { remove() {} } }) }, () => {});
    return { state, shown, ...api };
}

/* ── 20: תחליף מכסה רק את המשבצת שבה בוצע ── */
let a = app({ exIdx: 3, completedExInSession: ['Machine Press'] });
a.checkFlow();
ok(a.state.exIdx === 3, 'Arnold הוחלף ב-Machine Press → Dumbbell Shoulder Press לא נעלם', a.state.exIdx);
a = app({ exIdx: 3, completedExInSession: ['Dumbbell Shoulder Press'] });
a.checkFlow();
ok(a.shown[0] === 'ui-ask-extra', 'תרגיל שבוצע בשמו עדיין מדולג');

if (!a._sessionPlan) { console.log('✗ אין תוכנית סשן'); process.exit(1); }

/* ── 21: סדר על הסשן בלבד ── */
a = app();
const before = JSON.stringify(a.state.workouts);
a._swapSessionOrder(0, 1);
ok(names(a._sessionPlan()) === 'Arnold Press,Bench,[A+B],Dumbbell Shoulder Press', 'הסדר מתחלף באימון', names(a._sessionPlan()));
ok(JSON.stringify(a.state.workouts) === before, 'התוכנית השמורה לא משתנה');
a.state.exIdx = 1; a._swapSessionOrder(1, 3);
ok(names(a._sessionPlan()) === 'Arnold Press,Dumbbell Shoulder Press,[A+B],Bench', 'החלפה שנייה נבנית על הראשונה', names(a._sessionPlan()));
const revived = app(JSON.parse(JSON.stringify(a.state)));
ok(names(revived._sessionPlan()) === names(a._sessionPlan()), 'הסדר שורד שמירה ושחזור');
ok(a._sessionPlan()[3] === a.state.workouts.P[0], 'הפריטים הם של התוכנית, לא עותקים');
a.state.workouts.P.pop();
ok(names(a._sessionPlan()) === 'Bench,Arnold Press,[A+B]', 'התוכנית נערכה באמצע → סדר ישן לא מוחל');
a._resetSessionPlan();
ok(a.state.planOrder === null && !Object.keys(a.state.planSlots).length, 'איפוס');
for (const f of ['selectWorkout', 'startFreestyle', '_abandonWorkout', 'startCardio'])
    ok(fn(src, f).includes('_resetSessionPlan()'), `${f} מאפס סדר והחלפות`);
ok(!/state\.workouts\[state\.type\]\[[^\]]+\]\s*=[^=]/.test(src), 'אף מקום באימון לא כותב לתוכנית');

/* ── 22: יעדים כשהמסך נפתח לפי שם ── */
a = app({ exIdx: 1 });
ok(a._planItemFor('Arnold Press') === a.state.workouts.P[1], 'אותו שם → פריט התוכנית במלואו');
const sub = a._planItemFor('Machine Press');
ok(sub.restTime === 75 && sub.repMin === 6 && sub.repMax === 9 && sub.sets === 4, 'מחליף: מנוחה, טווח וסטים עוברים', sub);
ok(!('targetWeight' in sub), 'מחליף: משקל יעד לא עובר');
ok(/currentPlanItem = _planItemFor\(exName\)/.test(fn(src, 'showConfirmScreen') || src), 'showConfirmScreen מחיל יעדים גם כשקיבל שם');
for (const f of ['isFreestyle', 'isExtraPhase', 'isInterruption'])
    ok(app({ exIdx: 1, [f]: true })._planItemFor('Arnold Press') === null, `${f} → בלי יעדי תוכנית`);
ok(app({ exIdx: 2 })._planItemFor('A') === null, 'פריט סבב שעוד לא נפתח אינו פריט תרגיל');
const cl = app({ exIdx: 2, clusterMode: true, clusterIdx: 1, activeCluster: PLAN()[2] });
ok(cl._planItemFor('B').restTime === 20, 'בתוך סבב: היעדים מהסבב הפעיל');

/* ── 23: מחליף של Main ── */
a = app();
const ms = a._planItemFor('Machine Press');
ok(!ms.isMain && ms.sets === 3 && ms.restTime === 180, 'מחליף של Main: תרגיל רגיל, 3 סטים', ms);
ok(/const planItem = _planItemFor\(state\.currentExName\)/.test(fn(src, 'confirmExercise')), 'confirmExercise קובע Main לפי התרגיל שמתבצע');

/* ── 19: המשבצת מציגה את מה שבוצע ── */
a = app({ exIdx: 1 });
a._setPlanSlot(['Machine Press']);
ok(names(a._sessionPlan()) === 'Bench,Machine Press,[A+B],Dumbbell Shoulder Press', 'המחליף במקום המקור', names(a._sessionPlan()));
a._setPlanSlot(['Arnold Press']);
ok(a._sessionPlan()[1] === a.state.workouts.P[1], 'חזרה למקור מחזירה את הפריט המלא');
a._setPlanSlot(['Machine Press']); a._swapSessionOrder(1, 3);
ok(names(a._sessionPlan()) === 'Bench,Dumbbell Shoulder Press,[A+B],Arnold Press', 'החלפת סדר מבטלת החלפת תרגיל שטרם בוצעה', names(a._sessionPlan()));
a = app({ exIdx: 2, clusterMode: true, activeCluster: { type: 'cluster', rounds: 3, exercises: [{ name: 'B', restTime: 20 }, { name: 'X' }] } });
a.finishCluster();
ok(names(a._sessionPlan()) === 'Bench,Arnold Press,[B+X],Dumbbell Shoulder Press' && a.state.exIdx === 3, 'סבב נרשם כפי שבוצע', names(a._sessionPlan()));
ok(a._sessionPlan()[2].exercises[0].restTime === 20, 'תרגיל סבב שנשאר שומר את יעדיו');
ok(/const plan = _sessionPlan\(\)/.test(src.slice(src.indexOf('_buildPayload()'), src.indexOf('_hash(p)'))), 'השעון מקבל את תוכנית הסשן');

console.log(failed ? `\n${failed} נכשלו` : '\nהכול עבר');
process.exit(failed ? 1 : 0);
