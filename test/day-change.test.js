/* ============================================================================
 * test/day-change.test.js — מעברי שעון ומעבר יום (v19.23.3)
 * הרצה: node test/day-change.test.js   (ללא תלויות, ללא build)
 *
 * הרקע:
 *   1. "מחר" חושב כ-24 שעות. ביום המעבר לשעון חורף (25.10.2026) יש 25 שעות, ולכן מחר יצא
 *      אותו יום: יצוא ה-TDEE נכנס ללולאה אינסופית, וחץ "יום הבא" ביומן נתקע. מאותה סיבה
 *      מפת הנפח הציגה בדצמבר את אימוני אוקטובר שבוע מוקדם מדי.
 *   2. יומן מזון שנשאר פתוח בלילה נשאר על אתמול תחת הכותרת "היום".
 * ==========================================================================*/
process.env.TZ = 'Asia/Jerusalem';
const { read, fns } = require('./helpers/source');
const body = read('bodylog-logic.js'), archive = read('archive-logic.js'), food = read('food-logic.js'), core = read('workout-core.js');

let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || info === undefined ? '' : '\n    ' + JSON.stringify(info)}`); }

// שעון מדומה: new Date() ו-Date.now() מחזירים את now
const clock = now => class extends Date { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } };
const at = (y, m, d, h = 12, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();
const days = now => new Function('Date', `${fns(body, ['_blDTs', '_blLocalDateStr', '_blTodayStr', '_blCutoff', '_addDays'])}
    return { _addDays, _blCutoff, _blTodayStr };`)(clock(now));

ok(new Date(2026, 9, 25, 12).getTimezoneOffset() !== new Date(2026, 9, 24, 12).getTimezoneOffset(), 'הבדיקה רצה בשעון ישראל, עם מעבר ב-25.10.2026');

// ── 1. חשבון ימים, שלוש שנים קדימה ───────────────────────────────────────────
const utc = (s, n) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const { _addDays } = days(at(2026, 12, 25));
const wrong = [];
for (const n of [-30, -7, -1, 1, 7, 30]) for (let d = '2026-01-01'; d < '2029-01-01'; d = utc(d, 1)) if (_addDays(d, n) !== utc(d, n)) wrong.push(`${d} ${n > 0 ? '+' : ''}${n} → ${_addDays(d, n)}`);
ok(!wrong.length, 'יום קדימה/אחורה נכון בכל יום בשלוש שנים', wrong.slice(0, 4));
ok(_addDays('2026-10-25', 1) === '2026-10-26', 'אחרי 25.10 בא 26.10', _addDays('2026-10-25', 1));
ok(days(at(2026, 3, 30, 0, 30))._blCutoff(7) === '2026-03-23', 'גבול "7 ימים" נכון גם דקות אחרי חצות, אחרי מעבר לשעון קיץ', days(at(2026, 3, 30, 0, 30))._blCutoff(7));

// ── 2. מפת הנפח: כל אימון בתא של התאריך שלו ──────────────────────────────────
const heat = now => new Function('Date', 'state', `const HEATMAP_MAIN_MUSCLES = [];
    ${fns(archive, ['_startOfWeek', '_aggregateDailyByMuscle'])} return _aggregateDailyByMuscle;`)(clock(now), { exercises: [] });
const dm = d => `${d.getDate()}.${d.getMonth() + 1}`;
for (const [now, name, dates] of [
    [at(2026, 12, 25), 'בחורף, על אימוני הקיץ', [[2026, 10, 6], [2026, 10, 13], [2026, 10, 24], [2026, 10, 25], [2026, 10, 26], [2026, 11, 3]]],
    [at(2026, 4, 20), 'בקיץ, על אימוני החורף', [[2026, 3, 10], [2026, 3, 26], [2026, 3, 27], [2026, 3, 28], [2026, 4, 5]]]
]) {
    const items = dates.map(([y, m, d]) => ({ timestamp: at(y, m, d, 18), details: { x: { vol: 100, sets: [1] } } }));
    const shown = heat(now)(items, 12, 'all').flat().filter(c => c.vol).map(c => dm(c.date));
    ok(JSON.stringify(shown) === JSON.stringify(dates.map(([, m, d]) => `${d}.${m}`)), `מפת הנפח ${name}: כל אימון ביום שלו`, shown);
}

// ── 3. היום התחלף כשהיומן פתוח ───────────────────────────────────────────────
function diary({ date, openSheet = '', screen = 'ui-week' }) {
    const G = { renders: [], toasts: [], home: 0, day: '2026-12-25' };
    const el = id => ({ style: { display: id === 'food-diary' ? 'flex' : '' }, classList: { contains: c => (c === 'open' && id === openSheet) || (c === 'active' && id === screen) } });
    const M = new Function('G', 'document', `let _fdDate = ${JSON.stringify(date)}, _shownDay = '';
        const _blTodayStr = () => G.day, fdRender = () => G.renders.push(_fdDate), _fdToast = t => G.toasts.push(t);
        const renderHomeTodayCards = () => { G.home++; }, renderHeroCard = () => {}, _refreshActiveView = () => {};
        ${fns(food, ['fdOnNewDay'])}
        ${fns(core, ['_checkNewDay'])}
        return { check: typeof _checkNewDay === 'function' ? _checkNewDay : () => {}, date: () => _fdDate };`)(G, { getElementById: el });
    M.check(); const quiet = !G.renders.length && !G.home;
    M.check();
    G.day = '2026-12-26'; M.check(); M.check();
    return { date: M.date(), quiet, G };
}
let r = diary({ date: '2026-12-25' });
ok(r.date === '2026-12-26' && r.G.renders.join() === '2026-12-26' && r.G.toasts.length === 1, 'היומן עמד על "היום": עובר ליום החדש, פעם אחת, עם הודעה', r);
ok(r.G.home === 1, 'וכרטיסי "היום" בבית מתרעננים');
ok(r.quiet, 'באותו יום — שום דבר לא זז');
r = diary({ date: '2026-12-20' });
ok(r.date === '2026-12-20' && !r.G.toasts.length, 'יום עבר שנבחר בכוונה נשאר', r);
r = diary({ date: '2026-12-25', openSheet: 'fd-portion-sheet' });
ok(r.date === '2026-12-25' && r.G.renders.length === 1, 'מנה פתוחה לעריכה: היום לא מתחלף מתחתיה, רק הכותרת', r);

console.log(failed ? `\n${failed} בדיקות נכשלו` : '\nכל הבדיקות עברו');
process.exit(failed ? 1 : 0);
