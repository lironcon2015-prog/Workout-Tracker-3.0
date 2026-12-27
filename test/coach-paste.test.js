/* ============================================================================
 * test/coach-paste.test.js — הדבקת כל פרומפטי המאמן במכה (v19.24.0)
 * הרצה: node test/coach-paste.test.js   (ללא תלויות, ללא build)
 *
 * הכשל השקט: נוסח שחסר בו שדה, או פורמט שהקוד מפענח, נשלח למודל ונראה תקין — ורק
 * הנתון לא הגיע, או ההצעה לא נקלטה. לכן הבדיקה מריצה את ההעתקה האמיתית, מדביקה
 * אותה חזרה, ומוודאת שהכול זהה ושנוסח שבור נחסם לבדו.
 * ==========================================================================*/
const { read, fn, block } = require('./helpers/source');
const core = read('workout-core.js'), arch = read('archive-logic.js'), stor = read('storage.js');

let failed = 0;
const ok = (c, n, i) => { if (!c) failed++; console.log(`${c ? '✓' : '✗'} ${n}${c || i === undefined ? '' : '\n    ' + JSON.stringify(i)}`); };
const konst = (src, n) => (src.match(new RegExp('const ' + n + ' =\\s*`[\\s\\S]*?[^\\\\]`;')) || [''])[0];

const store = {};
const smSrc = stor.slice(stor.indexOf('    COACH_RELIABILITY_BLOCK:'), stor.indexOf('    getAIHistory() {'));
const SM = new Function(`return {\n${smSrc}\nKEY_COACH_PROMPTS:'k'}`)();
SM.getData = k => store[k] ? JSON.parse(store[k]) : null;
SM.saveData = (k, v) => { store[k] = JSON.stringify(v); return true; };

let copied = '';
const SECRET = 'נתון-אישי-סודי';
const src = [
    konst(core, 'COACH_SET_REC_TPL'), konst(core, 'COACH_REFINE_TPL'), konst(core, 'COACH_MEMORY_TPL'), konst(core, 'COACH_CHAT_INSTRUCTIONS'), konst(arch, 'COACH_PLATEAU_TPL'),
    block(core, 'COACHPASTE'), ...['_coachPromptDefault', '_coachTpl', '_coachPromptDraft', 'coachPromptBook', 'copyAllCoachPrompts'].map(n => fn(core, n))
].join('\n');
const A = new Function('StorageManager', 'state', 'document', 'window', '_copyText', 'buildSystemPrompt', '_buildRecommendationPrompt', '_coachMemoryBatch', 'showAlert',
    src + '\nreturn { COACH_PROMPT_IDS, _coachPromptDefault, _coachTpl, coachPromptBook, copyAllCoachPrompts, _coachPasteParse, _coachPastePlan, _coachPromptsMerge, _coachPromptStatus, _coachPromptProblem };')(
    Object.assign(SM, { getCoachMemory: () => null }), { currentExName: 'X' }, { getElementById: () => null }, {}, t => { copied = t; },
    () => 'מוגמר ' + SECRET, () => 'rec ' + SECRET, () => null, m => { throw new Error(m); });

const book = () => A.coachPromptBook().map(p => ({ id: p.id, title: p.title, def: A._coachPromptDefault(p.id), cur: A._coachTpl(p.id) }));
const save = patch => { const d = {}; Object.keys(patch).forEach(i => d[i] = A._coachPromptDefault(i)); SM.saveCoachPrompts(A._coachPromptsMerge(SM.getData('k'), patch, d)); };
const by = (plan, id) => plan.find(x => x.id === id);

ok(A.coachPromptBook().map(p => p.id).join() === A.COACH_PROMPT_IDS.join(), 'הספר מכסה את כל 9 המזהים');
A.COACH_PROMPT_IDS.forEach(id => { const w = A._coachPromptProblem(id, A._coachPromptDefault(id), A._coachPromptDefault(id)); ok(!w, `ברירת המחדל של ${id} עומדת בחוזה`, w); });

/* ── העתקה והדבקה ── */
for (const [mode, only] of [['מלאה', false], ['תבניות בלבד', true]]) {
    A.copyAllCoachPrompts(only);
    const plan = A._coachPastePlan(copied, book());
    ok(plan.length === 9 && plan.every(x => x.state === 'same'), `העתקה ${mode} → הדבקה: 9 פרומפטים זהים`, plan.filter(x => x.state !== 'same').map(x => [x.title, x.why]));
    ok(copied.includes(SECRET) === !only, only ? 'תבניות בלבד: בלי נתונים אישיים' : 'העתקה מלאה כוללת את הנתונים');
    ok(!JSON.stringify(plan).includes(SECRET), 'הנתונים האישיים לא נכנסים לתבנית');
    ok(A._coachPastePlan(copied.replace(/\n/g, '\r\n').replace(/תבנית/g, '\u200fתבנית'), book()).every(x => x.state === 'same'), 'שורות CRLF וסימני כיוון לא משנים');
}
// פורמט ההעתקה מגרסאות קודמות — בלי שורת הסיום
A.copyAllCoachPrompts(false);
const legacy = copied.split('\n').filter(l => l !== '--- סוף התבנית ---').join('\n');
ok(A._coachPastePlan(legacy, book()).every(x => x.state === 'same'), 'העתקה מגרסה קודמת נקלטת');

/* ── עריכה ── */
A.copyAllCoachPrompts(true);
const full = copied, BOX = '<propose-food name="';
let edited = full.replace('You are a strength training coach. Recommend ONE', 'You are MY coach. Recommend ONE').replace('{existingMemory}', '{oldMemory}').replace(BOX, '<food name="').replace('{note}', 'הערה');
let plan = A._coachPastePlan(edited, book());
ok(by(plan, 'setRec').state === 'change', 'עריכה תקינה → ישתנה', by(plan, 'setRec'));
ok(by(plan, 'memory').state === 'blocked' && by(plan, 'memory').why.includes('{oldMemory}'), 'שדה לא מוכר נחסם ונקרא בשמו', by(plan, 'memory').why);
ok(by(plan, 'chat').state === 'blocked' && by(plan, 'chat').why.includes('propose-food'), 'הצ\'אט בלי פורמט ההצעה נחסם');
ok(by(plan, 'refine').state === 'blocked' && by(plan, 'refine').why.includes('{note}'), 'שדה חובה חסר נחסם');
ok(plan.filter(x => x.state === 'same').length === 5, 'השאר לא מושפעים');
ok(A._coachPastePlan(full.slice(0, full.length - 60), book()).pop().state === 'blocked', 'טקסט שנקטע בסוף נחסם');
ok(A._coachPastePlan(full.replace('8. עדכון זיכרון המאמן', '8. משהו אחר'), book()).some(x => x.why === 'כותרת לא מוכרת'), 'כותרת לא מוכרת מדווחת');
ok(A._coachPastePlan(full + '\n' + full, book()).every(x => x.state === 'blocked'), 'פרומפט שמופיע פעמיים נחסם');
ok(A._coachPastePlan('סתם טקסט', book()).length === 0, 'טקסט אחר → לא נמצא דבר');
const one = full.slice(full.indexOf('═'.repeat(56) + '\n7.'), full.indexOf('═'.repeat(56) + '\n8.'));
ok(A._coachPastePlan(one, book()).map(x => x.id + x.state).join() === 'setRecsame', 'אפשר להדביק פרומפט אחד');

/* ── שמירה ושימוש ── */
save({ setRec: by(plan, 'setRec').text });
ok(A._coachTpl('setRec').includes('You are MY coach'), 'הנוסח החדש בשימוש');
ok(Object.keys(SM.getData('k')).sort().join() === '_base,setRec', 'נשמר רק מה ששונה');
A.copyAllCoachPrompts(true);
ok(A._coachPastePlan(copied, book()).every(x => x.state === 'same'), 'העתקה אחרי עריכה מחזירה את הנוסח שלך');
ok(by(A._coachPastePlan(full, book()), 'setRec').why === 'חוזר לברירת המחדל', 'הדבקת ברירת המחדל מזוהה');
save({ chat: A._coachPromptDefault('chat').replace('# מתודולוגיה', '# השיטה') });
ok(/\n$/.test(A._coachTpl('chat')), 'שורת ההפרדה שאחרי הוראות הצ\'אט נשמרת');
save({ setRec: '' });
ok(A._coachTpl('setRec') === A._coachPromptDefault('setRec') && !SM.getData('k')._base.setRec, 'שחזור פרומפט אחד');
ok(A._coachTpl('chat').includes('# השיטה'), 'והאחרים נשארים');

/* ── גרסה חדשה של האפליקציה ── */
const d = 'a {x} b';
const old = A._coachPromptsMerge({}, { plateau: 'mine {x}' }, { plateau: d });
ok(A._coachPromptStatus('plateau', old, 'חדש').text.includes('שדה לא מוכר'), 'נוסח שהתיישן מדווח ולא נשלח');
const st = A._coachPromptsMerge({}, { reliability: 'שלי' }, { reliability: 'ישן' });
ok(!A._coachPromptStatus('reliability', st, 'ישן').text.includes('מעודכן') && A._coachPromptStatus('reliability', st, 'חדש').text.includes('מעודכן'), 'ברירת מחדל שהתעדכנה מאז → הודעה');

/* ── תאימות לאחור: נוסח סיכום שנשמר לפני הגרסה הזו ── */
store.k = JSON.stringify({ workout: 'הנוסח הישן שלי {workoutText}', week: '', block: SM.COACH_PROMPT_DEFAULTS.block });
ok(A._coachTpl('workout') === 'הנוסח הישן שלי {workoutText}' && SM.getCoachPrompt('workout') === A._coachTpl('workout'), 'נשלח כפי שהוא גם אם חסר בו שדה');
ok(A._coachTpl('week') === SM.COACH_PROMPT_DEFAULTS.week && !A._coachPromptStatus('block', SM.getData('k'), A._coachPromptDefault('block')).custom, 'ריק או זהה לברירת המחדל — אינו נוסח מותאם');

console.log(failed ? `\n${failed} נכשלו` : '\nהכול עבר');
process.exit(failed ? 1 : 0);
