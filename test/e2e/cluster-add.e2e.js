/* הוספת תרגיל לפני סבב (v19.23.6). הרצה: כמו minimize.e2e.js — שרת על 8765 ו-PW=נתיב ל-playwright */
const { chromium } = require(process.env.PW || 'playwright');
let bad = 0; const ok = (c, n, i) => { if (!c) bad++; console.log(`${c ? '✓' : '✗'} ${n}${c ? '' : ' ' + JSON.stringify(i)}`); };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  ctx.setDefaultTimeout(5000);
  const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  const go = async () => { await p.goto('http://localhost:8765/', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1200); };
  const st = () => p.evaluate(() => ({ scr: _activeScreenId(), name: state.currentExName, eye: document.getElementById('confirm-ex-eyebrow').innerText, cl: state.clusterMode, idx: state.exIdx, intr: state.isInterruption, round: state.clusterRound, log: state.log.map(l => l.exName + (l.skip ? '-skip' : '') + (l.isCluster ? '-c' : '')), add: getComputedStyle(document.getElementById('btn-cluster-add')).display }));
  await go();
  const N = await p.evaluate(() => { const n = state.exercises.filter(e => !e.isCalc).slice(0, 4).map(e => e.name);
    state.workouts['בדיקה'] = [{ type: 'cluster', rounds: 2, clusterRest: 30, exercises: [{ name: n[0] }, { name: n[1] }] }, { name: n[3], sets: 1 }];
    StorageManager.saveData(StorageManager.KEY_DB_WORKOUTS, state.workouts); selectWeek(1); selectWorkout('בדיקה'); return n; });
  await p.waitForTimeout(400);
  const intro = async (label) => { const s = await st(); ok(s.scr === 'ui-confirm' && s.eye === 'הסבב הבא' && s.cl && s.idx === 0 && !s.intr && s.round === 1, label, s); return s; };
  await intro('מתחילים במסך המבוא של הסבב'); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await p.click('#btn-cluster-add'); await p.waitForTimeout(300);
  await p.click('#btn-var-resume'); await p.waitForTimeout(300); await intro('התחרטות דרך "חזור למסלול"');
  await p.click('#btn-cluster-add'); await p.waitForTimeout(300);
  await p.evaluate(() => handleBackClick()); await p.waitForTimeout(300); await intro('התחרטות דרך "חזור"');
  await p.click('#btn-cluster-add'); await p.waitForTimeout(300);
  await p.fill('#freestyle-search', N[2]); await p.click('#variation-options .ex-card >> nth=0'); await p.waitForTimeout(300);
  let s = await st(); ok(s.scr === 'ui-main' && s.name === N[2] && !s.cl, 'התרגיל שנבחר נפתח כתרגיל רגיל', s);
  await go(); // סגירה באמצע התוספת
  if (await p.isVisible('#custom-confirm-modal, #recovery-modal')) await p.evaluate(() => { const x = [...document.querySelectorAll('button')].find(e => e.offsetParent && /המשך|שחזר|כן/.test(e.innerText)); x && x.click(); });
  await p.waitForTimeout(500);
  s = await st(); ok(s.scr === 'ui-main' && s.name === N[2] && s.intr && s.idx === 0, 'סגירה ופתיחה באמצע התוספת — ממשיכים אותה', s);
  for (let i = 0; i < 12 && (await st()).scr === 'ui-main'; i++) { await p.evaluate(() => nextStep()); await p.waitForTimeout(200); }
  if ((await st()).scr !== 'ui-confirm') { await p.evaluate(() => finishCurrentExercise()); await p.waitForTimeout(300); }
  s = await intro('אחרי התרגיל — חוזרים לסבב'); ok(s.log.length > 0 && s.log.every(x => x === N[2]), 'הסטים נרשמו כתרגיל רגיל', s.log);
  await p.evaluate(() => confirmExercise(true)); await p.waitForTimeout(400); await p.evaluate(() => nextStep()); await p.waitForTimeout(300);
  s = await st(); ok(s.log[s.log.length - 1] === N[0] + '-c' && s.cl, 'הסבב מתחיל ונרשם כרגיל', s);
  ok(!errs.length, 'בלי שגיאות', errs);
  await b.close(); console.log(bad ? `${bad} נכשלו` : 'הכל עבר'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e.message); process.exit(1); });
