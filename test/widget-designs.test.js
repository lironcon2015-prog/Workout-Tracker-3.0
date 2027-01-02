/* ============================================================================
 * test/widget-designs.test.js — שני עיצובים לווידג'טים של Scriptable
 * הרצה: node test/widget-designs.test.js   (ללא תלויות, ללא build)
 *
 * הסקריפטים רצים רק באייפון, ושגיאה בהם נראית כווידג'ט ריק. הבדיקה מריצה אותם
 * בסביבה מדומה ומוודאת: העיצוב הקיים הוא ברירת המחדל, המעבר עובד בתפריט
 * וב-Parameter, שני העיצובים מציגים את אותו מידע, ומצבי קצה אינם זורקים.
 * ==========================================================================*/
const path = require('path');
const { runWidget, texts } = require('./helpers/scriptable-stub.js');
const HOME = path.join(__dirname, '..', 'bridges', 'widget-scriptable.js');
const LOCK = path.join(__dirname, '..', 'bridges', 'widget-lockscreen-scriptable.js');
let failed = 0;
const ok = (c, name) => { console.log(`${c ? '✓' : '✗'} ${name}`); if (!c) failed++; };

const creds = () => ({ gympro_widget_bridge_url: 'https://example.test/exec', gympro_widget_bridge_token: 'tok-123' });
const snap = () => ({
    generated: new Date().toISOString(),
    nutrition: { calories: 1218, protein: 125, carbs: 101, fat: 34, kcalTarget: 2150, proteinTarget: 180, carbsTarget: 210, fatTarget: 65, state: 'cut' },
    weight: { current: 81.9, weekDelta: -0.4, points: [82.6, 82.4, 82.5, 82.1, 82.2, 82, 81.9] },
    workout: { type: 'רגליים - גב', timestamp: Date.now() - 3 * 86400000, sets: 18, volume: 15445 }
});
const run = (f, o) => runWidget(f, Object.assign({ snapshot: snap(), keychain: creds() }, o));
const txt = async (f, o) => texts((await run(f, o)).widget).join(' | ');
const RECT = { family: 'accessoryRectangular' }, CIRC = { family: 'accessoryCircular' }, MED = { family: 'medium' };

(async () => {
    /* ── ברירת המחדל ומעבר ─────────────────────────────── */
    ok((await txt(HOME, MED)).includes('GYMPRO ELITE'), 'בית: בלי בחירה מוצג העיצוב הקיים');
    ok((await txt(LOCK, RECT)).includes('| P'), 'נעילה: בלי בחירה מוצג העיצוב הקיים');
    for (const [f, fam, mark, name] of [[HOME, MED, '15.4 טון', 'בית'], [LOCK, RECT, 'חלבון', 'נעילה']]) {
        const kc = creds();
        await run(f, { keychain: kc, choose: 1 });
        ok((await txt(f, { ...fam, keychain: kc })).includes(mark), name + ': בחירה בתפריט נשמרת ומגיעה לווידג\'ט');
        await run(f, { keychain: kc });
        ok((await txt(f, { ...fam, keychain: kc })).includes(mark), name + ': "בלי שינוי" לא משנה');
        ok(!(await txt(f, { ...fam, keychain: kc, param: 'classic' })).includes(mark), name + ': Parameter classic גובר על הבחירה');
        await run(f, { keychain: kc, choose: 0 });
        ok(!(await txt(f, { ...fam, keychain: kc })).includes(mark), name + ': חזרה לעיצוב הקיים');
        ok((await txt(f, { ...fam, param: 'New' })).includes(mark), name + ': Parameter new');
    }
    ok((await txt(LOCK, { ...CIRC, param: 'weight' })).includes('משקל'), 'נעילה: Parameter weight ממשיך לעבוד');
    ok((await txt(LOCK, { ...CIRC, param: 'weight new' })).includes('\u22120.4'), 'נעילה: weight new');

    /* ── אותו מידע בעיצוב החדש ─────────────────────────── */
    const h = await txt(HOME, { ...MED, param: 'new' });
    ['1,218', '/ 2,150', '125', '101', '34', '81.9', '▾0.4', 'רגליים - גב', '18 סטים', '15.4 טון', 'לפני 3 ימים']
        .forEach(x => ok(h.includes(x), 'בית, חדש: מציג ' + x));
    const l = await txt(LOCK, { ...RECT, param: 'new' });
    ['1,218', '/2,150', 'חלבון 125', 'פחמימה 101', 'שומן 34'].forEach(x => ok(l.includes(x), 'נעילה, חדש: מציג ' + x));
    ok((await txt(LOCK, { ...CIRC, param: 'new' })).includes('932'), 'נעילה, חדש: טבעת עם מה שנותר');

    // עמודה קבועה שרוחבה נגזר מהערכת רוחב הווידג'ט חותכת מידע; עמודת המשקל נגזרת מהספרות בלבד
    const walk = (n, f) => { f(n); (n.kids || []).forEach(k => walk(k, f)); };
    const colsAt = async width => {
        const c = [];
        walk((await run(HOME, { ...MED, param: 'new', screen: width })).widget, n => { if (n.kids && n.size && n.size.width > 1 && !n.backgroundGradient) c.push(n.size.width); });
        return c.join();
    };
    ok(await colsAt(440) === await colsAt(375) && await colsAt(440) === '76', 'בית, חדש: רוחב העמודות לא תלוי במכשיר');

    // שלושת חלקי מסך הנעילה יושבים בשורה אחת: אותם גדלים בנקודות ואותו גופן
    const scale = async (param, fam) => {
        const set = new Set();
        walk((await run(LOCK, { ...fam, param })).widget, n => {
            if (n.kind === 'text') set.add(n.font.font + ' ' + n.font.size);
            if (n.image) n.image.ops.filter(o => o.f).forEach(o => set.add(o.f.font + ' ' + o.f.size * n.imageSize.width / n.image.size.width));
        });
        return [...set].sort().join(', ');
    };
    const scales = [await scale('new', RECT), await scale('new', CIRC), await scale('weight new', CIRC)];
    ok(scales[0] === scales[1] && scales[1] === scales[2] && scales[0].split(', ').length === 2,
        'נעילה, חדש: אותם שני גדלים בשלושת החלקים (' + scales[0] + ')');

    // עיגולים שקופים חופפים מצטברים ללבן, ואז הטבעת נראית מלאה בכל אחוז
    for (const [p, name] of [['classic', 'קיים'], ['new', 'חדש']]) {
        const ring = (function find(n) { return n.image || (n.kids || []).map(find).find(Boolean); })((await run(LOCK, { ...CIRC, param: p })).widget);
        ok(ring.ops.filter(o => o.o === 'ellipse' && o.c.alpha < 1).length === 0 && ring.ops.some(o => o.ell && o.c.alpha < 0.5),
            'נעילה, ' + name + ': מסלול הטבעת הוא קו אחד ולא נצבר ללבן');
    }

    /* ── חיבור ─────────────────────────────────────────── */
    const r = await run(HOME, MED);
    ok(r.requests[0] === 'https://example.test/exec?token=tok-123', 'בית: בלי ערכים בקוד החיבור נקרא מה-Keychain');
    ok((await txt(HOME, { ...MED, keychain: {} })).includes('חסר חיבור'), 'בית: אין חיבור — ההודעה אומרת זאת');

    /* ── מצבי קצה: אף שילוב לא זורק ─────────────────────── */
    const s = snap();
    const cases = {
        'בלי snapshot': null,
        'בלי משקל ואימון': { ...s, weight: null, workout: null },
        'בלי יעדים': { ...s, nutrition: { calories: 900, protein: 50, carbs: 0, fat: 0, state: 'maintenance' } },
        'מעל היעד': { ...s, nutrition: { ...s.nutrition, calories: 2600 } },
        'snapshot מאתמול': { ...s, generated: new Date(Date.now() - 86400000).toISOString() },
        'אירובי, שקילה אחת': { ...s, weight: { current: 100.5, weekDelta: 0, points: [100.5] }, workout: { type: 'ריצה', timestamp: Date.now(), sets: 0, volume: 0 } }
    };
    for (const [name, c] of Object.entries(cases)) {
        try {
            const out = [];
            for (const p of ['new', 'classic']) {
                out.push(await txt(HOME, { ...MED, param: p, snapshot: c }));
                for (const fam of [RECT, CIRC, { family: 'accessoryInline' }])
                    for (const q of [p, 'weight ' + p]) out.push(await txt(LOCK, { ...fam, param: q, snapshot: c }));
            }
            ok(!/undefined|NaN|Infinity|null/.test(out.join()), 'קצה: ' + name);
        } catch (e) { ok(false, 'קצה: ' + name + ' — ' + e.message); }
    }
    ok(!(await txt(HOME, { ...MED, param: 'new', snapshot: cases['אירובי, שקילה אחת'] })).includes('סטים'), 'אירובי: בלי "0 סטים"');
    if (failed) { console.error(`\n${failed} בדיקות נכשלו`); process.exit(1); }
    console.log('\nכל הבדיקות עברו');
})().catch(e => { console.error('✗', e); process.exit(1); });
