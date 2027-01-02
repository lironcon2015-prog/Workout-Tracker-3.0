/* ליטוש העיצוב החדש (v19.25.1): גלילה, מה שצף מעל רשימות, בוררים ורוחב מסך.
 * הרצה: שרת על 8765 ו-PW=נתיב ל-playwright (העיצוב נבחר כאן, בלי pw-apple) */
const { chromium } = require(process.env.PW || 'playwright');
let bad = 0; const ok = (c, n, i) => { if (!c) bad++; console.log(`${c ? '✓' : '✗'} ${n}${c ? '' : ' ' + JSON.stringify(i)}`); };
async function open(b, width, height) {
  const ctx = await b.newContext({ viewport: { width, height }, serviceWorkers: 'block', hasTouch: true, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  ctx.setDefaultTimeout(5000); await ctx.addInitScript(() => localStorage.setItem('gympro_design', 'apple'));
  await ctx.clock.install({ time: new Date('2027-01-05T16:45:00+02:00') });
  const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://localhost:8765/', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);
  return { ctx, p, errs };
}
const ev = (p, f, a) => p.evaluate(f, a), w = (p, ms = 450) => p.waitForTimeout(ms);
const top = p => ev(p, () => Math.round(document.querySelector('.content-area').scrollTop));
const scroll = async (p, y) => { await ev(p, v => { const c = document.querySelector('.content-area'); c.scrollTop = v === 'end' ? c.scrollHeight : v; }, y); await w(p, 250); };
async function run(b, width, height) {
  const { ctx, p, errs } = await open(b, width, height), at = n => `${width}: ${n}`;
  // גלילה: מסך חדש מראשו, וחזרה למקום
  await ev(p, () => openExerciseDatabase()); await w(p); await scroll(p, 600);
  ok(await top(p) === 600, at('מאגר התרגילים נגלל'), await top(p));
  await ev(p, () => navigate('ui-settings')); await w(p); ok(await top(p) === 0, at('מסך חדש נפתח מראשו'), await top(p));
  await ev(p, () => handleBackClick()); await w(p); ok(await top(p) === 600, at('חזרה מחזירה למקום'), await top(p));
  await ev(p, () => { openSettings(); switchSettingsTab('training', document.querySelector('[onclick*="training"]')); }); await w(p);
  const extra = await ev(p, () => { const c = document.querySelector('.content-area'); return c.scrollHeight - c.clientHeight; });
  ok(extra <= 1, at('מסך קצר לא נגלל'), extra);
  // מה שצף לא מסתיר את סוף הרשימה
  await ev(p, () => { switchMainTab('workout'); selectWeek(1); const k = Object.keys(state.workouts).sort((x, y) => state.workouts[y].length - state.workouts[x].length)[0]; selectWorkout(k); }); await w(p, 600);
  await scroll(p, 'end');
  const gap = await ev(p, () => { const r = [...document.querySelectorAll('#ap-later .ap-later-row')].pop(), s = document.querySelector('#ui-confirm .cf-start'); return r && s && Math.round(s.getBoundingClientRect().top - r.getBoundingClientRect().bottom); });
  ok(gap > 0, at('סוף "בהמשך" גלוי מעל "התחל"'), gap);
  await ev(p, () => { confirmExercise(true); }); await w(p, 600); await ev(p, () => { if (_activeScreenId() === 'ui-1rm') save1RM(); }); await w(p);
  await ev(p, () => interruptWorkout()); await w(p); await scroll(p, 700);
  const q = await ev(p, () => { const a = document.querySelector('.content-area').getBoundingClientRect().top, i = document.getElementById('freestyle-search').getBoundingClientRect(); return [Math.round(i.top - a), Math.round(i.bottom - a)]; });
  ok(q[0] >= -2 && q[1] < 80, at('החיפוש נשאר בראש הרשימה בזמן גלילה'), q);
  await ev(p, () => resumeWorkout()); await w(p);
  // שום מסך לא גולש לרוחב
  for (const [n, f] of [['בית', () => switchMainTab('workout')], ['בריאות', () => switchMainTab('bodylog')], ['אנליטיקה', () => switchMainTab('analytics')], ['ארכיון', () => switchMainTab('archive')], ['הגדרות', () => openSettings()], ['תוכניות', () => openWorkoutManager()]]) {
    await ev(p, () => { if (typeof minimizeWorkout === 'function' && state.workoutStartTime && !document.body.classList.contains('ap-root')) minimizeWorkout(); }); await ev(p, f); await w(p);
    const over = await ev(p, () => { const c = document.querySelector('.content-area'); return c.scrollWidth - c.clientWidth; }); ok(over <= 1, at(`${n}: בלי גלישה לרוחב`), over);
  }
  ok(!errs.length, at('בלי שגיאות'), errs); await ctx.close();
}
async function prefs(b) {
  const { ctx, p, errs } = await open(b, 440, 956);
  await ev(p, () => { const a = getAnalyticsPrefs(); a.volumeRange = 12; a.microPoints = 8; a.consistencyRange = 8; StorageManager.saveAnalyticsPrefs(a); });
  await ev(p, () => switchMainTab('analytics')); await w(p, 700);
  const on = id => ev(p, i => [...document.querySelectorAll(`#${i} button.active`)].map(x => x.textContent.trim()).join(), id);
  ok(await on('vol-chips') === '12', 'הבורר מסמן את הטווח השמור ולא את ברירת המחדל', await on('vol-chips'));
  await p.click('#analytics-seg .seg-btn:nth-child(2)'); await ev(p, () => loadMicroData('Bench Press (Main)')); await w(p, 300);
  ok(await on('micro-pts-chips') === '8', 'וגם מספר התצפיות', await on('micro-pts-chips'));
  ok(!errs.length, 'אנליטיקה: בלי שגיאות', errs); await ctx.close();
}
(async () => {
  const b = await chromium.launch();
  await Promise.all([run(b, 375, 812), run(b, 440, 956), prefs(b)]);
  await b.close(); console.log(bad ? `${bad} נכשלו` : 'הכל עבר'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e.message); process.exit(1); });
