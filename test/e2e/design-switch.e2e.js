/* מתג העיצוב (v19.25.0): אותן לחיצות בשני העיצובים חייבות להשאיר בדיוק אותו אחסון.
 * הרצה: שרת על 8765 ו-PW=נתיב ל-playwright */
const { chromium } = require(process.env.PW || 'playwright');
let bad = 0; const ok = (c, n, i) => { if (!c) bad++; console.log(`${c ? '✓' : '✗'} ${n}${c ? '' : ' ' + JSON.stringify(i)}`); };
const dump = p => p.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter(k => k !== 'gympro_design').sort().map(k => [k, localStorage.getItem(k)])));
const diff = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k]);
async function open(b, design, width) {
  const ctx = await b.newContext({ viewport: { width, height: 800 }, serviceWorkers: 'block', hasTouch: true, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  ctx.setDefaultTimeout(5000);
  await ctx.clock.install({ time: new Date('2027-01-05T16:45:00+02:00') });
  const p = await ctx.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && /design-apple/.test(m.text())) errs.push(m.text()); });
  await p.goto('http://localhost:8765/', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);
  if (design) { await p.evaluate(d => localStorage.setItem('gympro_design', d), design); await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900); }
  return { ctx, p, errs };
}
const tap = async (p, sel) => { await p.click(sel); await p.waitForTimeout(250); };
const snapLog = p => p.evaluate(() => JSON.stringify(state.log.map(({ exName, w, r, rir, skip, note, isCluster }) => ({ exName, w, r, rir, skip, note, isCluster }))));
async function flow(p) {
  const out = {};
  await p.evaluate(() => { selectWeek(1); selectWorkout(Object.keys(state.workouts).find(k => state.workouts[k][0] && !state.workouts[k][0].type)); });
  await p.waitForTimeout(400);
  await tap(p, '#ui-confirm .cf-start');
  if (await p.evaluate(() => _activeScreenId()) === 'ui-1rm') { await p.evaluate(() => save1RM()); await p.waitForTimeout(400); }
  // Live: כל שלושת הפיקרים, ואז הקלדה ישירה, ושמירה מהגיליון
  await p.evaluate(() => openLiveEditSheet()); await p.waitForTimeout(400);
  for (const [f, d, n] of [['weight', 1, 2], ['weight', -1, 1], ['reps', 1, 2], ['rir', -1, 1]])
    for (let i = 0; i < n; i++) await tap(p, `#live-edit-sheet [onclick="_liveStepPicker('${f}',${d})"]`);
  out.picked = await p.evaluate(() => ['weight', 'reps', 'rir'].map(k => document.getElementById(`live-edit-${k}-disp`).textContent.trim()).join('|'));
  await tap(p, `#live-edit-sheet [onclick="cycleWeightMode()"]`); out.mode = await p.textContent('#live-weight-mode-lbl');
  await p.fill('#live-edit-notes', 'הערה'); await tap(p, '#live-edit-log-btn');
  out.live = await snapLog(p);
  // המסך המפורט: אותם פיקרים
  await p.evaluate(() => toggleClassicScreen(true)); await p.evaluate(() => toggleLiveMode(false)); await p.waitForTimeout(300);
  await p.evaluate(() => nextStep()); await p.waitForTimeout(250);
  out.main = await snapLog(p);
  await p.evaluate(() => skipCurrentExercise && finishCurrentExercise()); await p.waitForTimeout(400);
  out.screen = await p.evaluate(() => _activeScreenId());
  await p.evaluate(() => minimizeWorkout()); await p.waitForTimeout(400);
  // שקילה
  await p.evaluate(() => openBodyEntryModal()); await p.waitForTimeout(300);
  await p.fill('#bl-entry-weight', '82.4'); await p.evaluate(() => saveBodyEntry()); await p.waitForTimeout(300);
  out.body = await p.evaluate(() => JSON.stringify(StorageManager.getBodyLog().map(({ date, weight }) => ({ date, weight }))));
  out.keys = Object.keys(await dump(p)).join();
  return out;
}
(async () => {
  const b = await chromium.launch();
  // מתג: ברירת המחדל קיים, הלוך וחזור בלי לגעת בדאטה
  let { ctx, p, errs } = await open(b, null, 390);
  const attr = () => p.evaluate(() => document.documentElement.getAttribute('data-design'));
  ok(await attr() === null, 'בלי בחירה: העיצוב הקיים');
  await p.evaluate(() => applyColorTheme('emerald')); const before = await dump(p);
  await p.evaluate(() => openSettings()); await p.waitForTimeout(400);
  await p.click('#design-seg [data-design="apple"]'); await p.waitForTimeout(1600);
  ok(await attr() === 'apple' && await p.isVisible('#ap-head'), 'לחיצה על "חדש" מחליפה עיצוב');
  await p.evaluate(() => openSettings()); await p.waitForTimeout(400);
  await p.click('#design-seg [data-design="classic"]'); await p.waitForTimeout(1600);
  const after = await dump(p);
  ok(await attr() === null && await p.evaluate(() => document.documentElement.getAttribute('data-theme')) === 'emerald', 'חזרה לקיים מחזירה גם את ערכת הצבע');
  ok(!diff(before, after).length, 'הלוך וחזור: האחסון זהה', diff(before, after));
  ok(!errs.length, 'בלי שגיאות', errs); await ctx.close();
  // אותן פעולות בשני העיצובים
  const run = async (d, w) => { const o = await open(b, d, w); const r = await flow(o.p); ok(!o.errs.length, `${d} ${w}: בלי שגיאות`, o.errs); await o.ctx.close(); return r; };
  const [c, ...news] = await Promise.all([run('classic', 390), run('apple', 360), run('apple', 430)]);
  ok(JSON.parse(c.live).length === 1 && JSON.parse(c.live)[0].note === 'הערה' && JSON.parse(c.main).length === 2, 'התסריט באמת רושם סטים', c);
  news.forEach((n, i) => Object.keys(c).forEach(k => ok(n[k] === c[k], `חדש #${i + 1}: ${k} זהה לקיים`, [c[k], n[k]])));
  await b.close(); console.log(bad ? `${bad} נכשלו` : 'הכל עבר'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e.message); process.exit(1); });
