/* ============================================================================
 * test/sw-images.test.js — תמונות חיצוניות זמינות בלי רשת (v19.23.3)
 * הרצה: node test/sw-images.test.js   (ללא תלויות, ללא build)
 *
 * הרקע: ה-Service Worker שמר תמונה חיצונית רק אם response.ok. תשובה ל-<img> רגיל היא
 * "אטומה" (סטטוס 0, ok=false), ולכן שום תמונת תרגיל או רקע לא נשמרה מעולם, בלי שום שגיאה.
 * ==========================================================================*/
const { read } = require('./helpers/source');
let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || info === undefined ? '' : '\n    ' + JSON.stringify(info)}`); }

const IMG = 'https://images.unsplash.com/photo-1?w=900';

// הדפדפן בקטן: בלי CORS התשובה אטומה; עם CORS — סטטוס אמיתי, או כשל אם השרת לא מאפשר
function worker(server) {
    const store = new Map(), on = {}, G = { online: true, hits: 0, late: [] };
    const res = (status, type) => ({ status, type, ok: status >= 200 && status < 300, clone() { return res(status, type); } });
    const key = r => (typeof r === 'string' ? r : r.url);
    const cache = { match: async r => store.get(key(r)), put: async (r, v) => { store.set(key(r), v); } };
    const fetch = async (r, init) => {
        if (!G.online) throw new TypeError('Load failed');
        G.hits++;
        if (((init && init.mode) || r.mode || 'cors') === 'no-cors') return res(0, 'opaque');
        if (!server.cors) throw new TypeError('Load failed');
        return res(server.status, 'cors');
    };
    new Function('self', 'caches', 'fetch', 'Response', read('sw.js'))(
        { addEventListener: (t, f) => { on[t] = f; }, skipWaiting() {}, clients: { claim() {} } },
        { open: async () => cache, match: async () => undefined, keys: async () => [], delete: async () => true },
        fetch, class { constructor(b, o) { this.status = o.status; this.type = 'default'; } });
    const load = async () => {
        let answer; const waits = [];
        on.fetch({ request: { url: IMG, mode: 'no-cors', method: 'GET' }, respondWith: p => { answer = p; }, waitUntil: p => waits.push(p) });
        const r = await answer; await Promise.all(waits); await new Promise(z => setTimeout(z, 0));
        return r;
    };
    return { G, load, saved: () => store.size };
}

(async () => {
    for (const cors of [true, false]) {
        const w = worker({ cors, status: 200 }), who = cors ? 'שרת עם CORS' : 'שרת בלי CORS';
        await w.load();
        ok(w.saved() === 1, `${who}: התמונה נשמרת בטעינה הראשונה`);
        const hits = w.G.hits; await w.load();
        ok(w.G.hits === hits, `${who}: הטעינה השנייה לא יוצאת לרשת`);
        w.G.online = false;
        const r = await w.load();
        ok(r.status !== 503, `${who}: התמונה מוצגת גם בלי רשת`, r.status);
    }
    const bad = worker({ cors: true, status: 404 });
    ok((await bad.load()).status === 404 && bad.saved() === 0, 'תשובת שגיאה לא נשמרת במקום התמונה');
    const off = worker({ cors: true, status: 200 }); off.G.online = false;
    ok((await off.load()).status === 503, 'בלי רשת ובלי עותק — תשובה ריקה, לא חריגה');
    console.log(failed ? `\n${failed} בדיקות נכשלו` : '\nכל הבדיקות עברו');
    process.exit(failed ? 1 : 0);
})();
