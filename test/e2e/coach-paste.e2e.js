/* הדבקת כל פרומפטי המאמן (v19.24.0). הרצה: כמו minimize.e2e.js — שרת על 8765 ו-PW=נתיב ל-playwright */
const { chromium } = require(process.env.PW || 'playwright');
let bad = 0; const ok = (c, n, i) => { if (!c) bad++; console.log(`${c ? '✓' : '✗'} ${n}${c ? '' : ' ' + JSON.stringify(i)}`); };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  ctx.setDefaultTimeout(5000);
  const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  const go = async () => { await p.goto('http://localhost:8765/', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1200); await p.evaluate(() => { window._copyText = t => { window.__c = t; }; openCoachPromptsSheet(); }); await p.waitForTimeout(400); };
  const S = '#coach-prompts-sheet ';
  const rows = () => p.evaluate(() => [...document.querySelectorAll('#coach-paste-preview .cp-row')].map(r => r.querySelector('span').textContent));
  await go();
  ok((await p.textContent('#coach-prompt-status')).includes('כל 9'), 'מצב התחלתי: ברירת מחדל');
  await p.click(S + 'button:text-is("העתק תבניות בלבד")');
  const txt = await p.evaluate(() => window.__c);
  await p.click(S + 'button:text-is("הדבק את כולם")');
  await p.fill('#coach-paste-input', txt);
  ok((await rows()).join() === Array(9).fill('זהה').join() && !(await p.isVisible('#btn-coach-paste-save')), 'הדבקה בלי שינוי: 9 זהים, אין מה לשמור', await rows());
  await p.fill('#coach-paste-input', txt.replace('Recommend ONE next set', 'Recommend exactly ONE set').replace('ספק רק את התשובה הסופית', 'ספק את התשובה הסופית בלבד').replace('{conversation}', '{chat}'));
  let r = await rows();
  ok(r.filter(x => x.startsWith('ישתנה')).length === 2 && r.filter(x => x.startsWith('נחסם')).length === 1, 'שניים ישתנו ואחד נחסם', r);
  if (process.env.SHOT) { await p.evaluate(() => document.getElementById('coach-paste-preview').scrollIntoView()); await p.waitForTimeout(400); await p.screenshot({ path: process.env.SHOT }); }
  await p.click('#btn-coach-paste-save'); await p.waitForTimeout(400);
  const msg = await p.evaluate(() => (document.getElementById('custom-alert-modal') || document.body).innerText);
  ok(/נשמרו 2 פרומפטים/.test(msg), 'הודעת השמירה', msg.slice(0, 200));
  ok(await p.evaluate(() => buildSystemPrompt().includes('ספק את התשובה הסופית בלבד') && _buildRecommendationPrompt('Leg Press').includes('Recommend exactly ONE set')), 'הנוסח נשלח בפועל');
  await go();
  let st = await p.textContent('#coach-prompt-status');
  ok(st.includes("צ'אט המאמן") && st.includes('המלצת הסט הבא') && !st.includes('זיכרון'), 'אחרי פתיחה מחדש: שני נוסחים מותאמים', st);
  if (process.env.SHOT) { await p.evaluate(() => document.getElementById('coach-prompt-status').scrollIntoView()); await p.waitForTimeout(400); await p.screenshot({ path: process.env.SHOT.replace('.png', '2.png') }); }
  const yes = () => p.evaluate(() => { const m = [...document.querySelectorAll('button')].filter(e => e.offsetParent && /^(אישור|כן)$/.test(e.innerText.trim())); m[m.length - 1].click(); });
  await p.click('#coach-prompt-status .cp-row >> nth=1 >> button'); await p.waitForTimeout(300); await yes(); await p.waitForTimeout(300);
  st = await p.textContent('#coach-prompt-status'); ok(st.includes("צ'אט המאמן") && !st.includes('המלצת הסט הבא'), 'שחזור פרומפט אחד', st);
  await p.fill('#coach-prompt-week', 'הנוסח שלי {workoutText}'); await p.click(S + 'button:text-is("שמור פרומפטים")'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => StorageManager.getCoachPrompt('week') === 'הנוסח שלי {workoutText}' && buildSystemPrompt().includes('הסופית בלבד')), 'שמירה בעורך לא מוחקת את שאר הנוסחים');
  await go(); await p.click(S + 'button:text-is("שחזר הכול לברירת מחדל")'); await p.waitForTimeout(300); await yes(); await p.waitForTimeout(300);
  ok((await p.textContent('#coach-prompt-status')).includes('כל 9') && await p.evaluate(() => document.getElementById('coach-prompt-week').value === StorageManager.COACH_PROMPT_DEFAULTS.week), 'שחזור הכול');
  ok(!errs.length, 'בלי שגיאות', errs);
  await b.close(); console.log(bad ? `${bad} נכשלו` : 'הכל עבר'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e.message); process.exit(1); });
