/* ============================================================================
 * test/html-escape.test.js — הערות, שמות וסיכום המאמן כטקסט ולא כ-HTML (v19.23.3)
 * הרצה: node test/html-escape.test.js   (ללא תלויות, ללא build)
 *
 * הרקע: הערת סט, שם אימון ושם תרגיל הוכנסו למסך כ-HTML גולמי. הערה כמו "RIR <2 & קל" נחתכה,
 * וקוד בתוך הערה היה רץ. וסיכום המאמן בארכיון הוצג עם סימני ‎## ו-‎** גלויים.
 * ==========================================================================*/
const { read, fns } = require('./helpers/source');
const core = read('workout-core.js'), archive = read('archive-logic.js');
let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || info === undefined ? '' : '\n    ' + JSON.stringify(info)}`); }

const M = new Function(`const state = { workoutMeta: {} };
    const getWorkoutVolume = () => 0, buildMetricsPaneHTML = () => '', _nutriStateLabel = () => '', isCardioEntry = () => false;
    ${fns(core, ['escapeHtml', 'escapeJsAttr', '_renderMarkdown', '_fmtW', '_groupSetsWithDrops', 'getExInitials', 'getMuscleBadge', 'buildExCardInner'])}
    ${fns(archive, ['_exNoteHtml', '_parseExOrderFromSummary', 'buildArchiveDetailHTML', '_buildArchiveEditHTML_withLog', '_buildArchiveEditHTML_detailsOnly'])}
    return { buildArchiveDetailHTML, _buildArchiveEditHTML_withLog, _buildArchiveEditHTML_detailsOnly, buildExCardInner };`)();

const BAD = '<img src=x onerror=run()>', SAFE = '&lt;img src=x onerror=run()&gt;';
const clean = html => !html.includes('<img') && html.includes(SAFE);
const set = (over = {}) => Object.assign({ exName: 'Row', w: 60, r: 8, rir: '2', note: BAD, isCluster: false, round: null }, over);
const entry = (log, more = {}) => Object.assign({ type: 'A', timestamp: 1, date: '25.12.26', summary: '', log, details: { Row: { sets: [`60kg x 8 (RIR 2) | Note: ${BAD}`], vol: 480 } }, exOrder: ['Row'] }, more);
const cluster = [set({ isCluster: true, round: 1 }), set({ isCluster: true, round: 1, exName: BAD, note: '' })];

ok(clean(M.buildArchiveDetailHTML(entry([set(), set({ drop: 1 })]))), 'פרטי אימון: הערת סט ודרופ');
ok(clean(M.buildArchiveDetailHTML(entry(cluster))), 'פרטי אימון: הערה ושם תרגיל בסבב');
ok(clean(M.buildArchiveDetailHTML(entry(undefined))), 'פרטי אימון: רשומה ישנה בלי לוג');
ok(clean(M._buildArchiveEditHTML_withLog(entry([set()]))), 'עריכת אימון: הערת סט');
ok(clean(M._buildArchiveEditHTML_withLog(entry(cluster))), 'עריכת אימון: סבב');
ok(clean(M._buildArchiveEditHTML_detailsOnly(entry(undefined))), 'עריכת אימון: רשומה ישנה בלי לוג');
ok(clean(M.buildExCardInner(BAD, [])), 'כרטיס תרגיל (החלפה, אימון חופשי): שם התרגיל');
ok(M.buildArchiveDetailHTML(entry([set({ note: 'RIR <2 & קל' })])).includes('RIR &lt;2 &amp; קל'), 'הערה עם < ו-& מוצגת במלואה');

const coach = M.buildArchiveDetailHTML(entry([set({ note: '' })], { aiSummary: `## סיכום\n- התקדמות **יפה**\n${BAD}` }));
ok(!/##|\*\*/.test(coach) && coach.includes('<strong>סיכום</strong>') && coach.includes('<strong>יפה</strong>') && clean(coach), 'סיכום המאמן: כותרות והדגשות, בלי ‎## ו-‎** — ועדיין בלי HTML זר');

console.log(failed ? `\n${failed} בדיקות נכשלו` : '\nכל הבדיקות עברו');
process.exit(failed ? 1 : 0);
