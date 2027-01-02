/* ============================================================================
 * test/design-switch.test.js — מתג העיצוב (v19.25.0): "קיים" הוא ברירת המחדל, ו"חדש" לא נוגע בו
 * הרצה: node test/design-switch.test.js   (ללא תלויות, ללא build)
 *
 * הסיכון: כלל CSS אחד בלי הקידומת html[data-design="apple"] משנה בשקט גם את העיצוב
 * הקיים; וקובץ שחסר ברשימת ה-cache או בבניית iOS משאיר מסך חצי-מעוצב בלי רשת.
 * ==========================================================================*/
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || !info ? '' : '\n    ' + info}`); }

const js = read('design-apple.js'), html = read('index.html');

// ── 1. ברירת המחדל, בליבה ובסקריפט המוקדם ──
const block = js.split('// DESIGNPREF-START')[1].split('// DESIGNPREF-END')[0].replace(/^.*\n/, '');
const api = new Function(block + '; return { designFromStored, DESIGN_KEY };')();
const head = (html.match(/<script>(\(function\(\)\{try\{if\(localStorage\.getItem\('gympro_design'\)[\s\S]*?)<\/script>/) || [])[1];
ok(!!head, 'הסקריפט המוקדם קיים ב-<head>');
const early = v => {
    const at = {};
    new Function('localStorage', 'document', head)({ getItem: k => (k === api.DESIGN_KEY ? v : null) },
        { documentElement: { setAttribute: (k, x) => { at[k] = x; } } });
    return at['data-design'] === 'apple' ? 'apple' : 'classic';
};
for (const [v, want] of [[null, 'classic'], ['', 'classic'], ['Apple', 'classic'], ['{"a":1}', 'classic'], ['classic', 'classic'], ['apple', 'apple']]) {
    ok(api.designFromStored(v) === want, `ליבה: ${JSON.stringify(v)} → ${want}`);
    ok(early(v) === want, `סקריפט מוקדם: ${JSON.stringify(v)} → ${want}`);
}

// ── 2. כל סלקטור בקובץ העיצוב מוגבל לעיצוב החדש ──
const css = read('design-apple.css').replace(/\/\*[\s\S]*?\*\//g, '');
const loose = [], stack = [];
let buf = '', rules = 0;
const splitTop = s => { const o = []; let d = 0, c = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { o.push(c); c = ''; } else c += ch; } return [...o, c]; };
for (const ch of css) {
    if (ch === '{') {
        const sel = buf.trim(); buf = '';
        if (!sel.startsWith('@') && !stack.some(s => /^@(-webkit-)?keyframes|^@font-face/.test(s))) {
            rules++;
            splitTop(sel).forEach(x => { if (!x.trim().startsWith('html[data-design="apple"]')) loose.push(x.trim()); });
        }
        stack.push(sel);
    } else if (ch === '}') { stack.pop(); buf = ''; } else if (ch === ';') buf = ''; else buf += ch;
}
ok(rules > 300, 'נסרקו כללים', String(rules));
ok(!loose.length, 'אין סלקטור שחל על העיצוב הקיים', loose.slice(0, 5).join(' | '));
ok(!stack.length, 'סוגריים מאוזנים');
ok(!/url\(\s*["']?https?:/.test(css), 'אין משאבים מהרשת');

// ── 3. הקבצים מגיעים לכל מקום ──
for (const f of ['design-apple.css', 'design-apple.js']) ok(read('sw.js').includes(`'./${f}'`), `${f} ברשימת ה-cache`);
ok(/design-apple\.css/.test(read('native/scripts/build-web.sh')), 'design-apple.css נכנס לבניית iOS');
ok(html.indexOf('design-apple.css') > html.indexOf('style.css'), 'נטען אחרי style.css');

console.log(failed ? `\n${failed} בדיקות נכשלו` : '\nכל הבדיקות עברו');
process.exit(failed ? 1 : 0);
