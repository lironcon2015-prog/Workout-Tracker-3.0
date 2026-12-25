/* ============================================================================
 * test/rest-beep.test.js — צפצוף סוף המנוחה (v19.23.3)
 * הרצה: node test/rest-beep.test.js   (ללא תלויות, ללא build)
 *
 * הרקע: הטיימר בודק עשר פעמים בשנייה, והצפצוף הותנה ב"השנייה המוצגת שווה ליעד". לכן הוא
 * ניגן עשר פעמים, ולא ניגן כלל כשהטלפון ישן בדיוק באותה שנייה.
 * ==========================================================================*/
const { read, fns } = require('./helpers/source');
let failed = 0;
function ok(cond, name, info) { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond || info === undefined ? '' : '\n    ' + JSON.stringify(info)}`); }

function rest(target, sound = true) {
    const G = { now: 1e12, tick: null, beeps: [], sound };
    new Function('G', `const state = { currentEx: {}, exIdx: 1 }, StorageManager = { saveSessionState() {} };
        const document = { getElementById: () => null, body: { classList: { contains: () => false } } };
        const Date = { now: () => G.now }, setInterval = f => { G.tick = f; return 1; }, clearInterval = () => {};
        const playBeep = () => G.beeps.push(Math.floor((G.now - state.startTime) / 1000));
        Object.defineProperty(globalThis, 'soundEnabled', { get: () => G.sound, configurable: true });
        ${fns(read('workout-core.js'), ['resetAndStartTimer', 'stopRestTimer'])}
        resetAndStartTimer(${target});`)(G);
    G.run = secs => { for (let i = 0; i < secs * 10; i++) { G.now += 100; G.tick(); } };   // הטלפון ער
    G.sleep = secs => { G.now += secs * 1000; };                                            // הטיימר קפוא
    return G;
}

let r = rest(90); r.run(120);
ok(r.beeps.length === 1 && r.beeps[0] === 90, 'מנוחה של 90 שניות: צפצוף אחד, בשנייה ה-90', r.beeps);
r = rest(90); r.run(89); r.sleep(3); r.run(20);
ok(r.beeps.length === 1, 'הטלפון ישן ברגע הסיום: הצפצוף מגיע מיד כשהוא מתעורר', r.beeps);
r = rest(90); r.run(10); r.sleep(600); r.run(20);
ok(!r.beeps.length, 'חזרה לאפליקציה הרבה אחרי הסוף: בלי צפצוף', r.beeps);
r = rest(90, false); r.run(95); r.sound = true; r.run(20);
ok(!r.beeps.length, 'הצליל כבוי ברגע הסיום, והודלק אחריו: אין צפצוף באיחור', r.beeps);
r = rest(90); r.run(60);
ok(!r.beeps.length, 'לפני הסוף: שקט', r.beeps);

console.log(failed ? `\n${failed} בדיקות נכשלו` : '\nכל הבדיקות עברו');
process.exit(failed ? 1 : 0);
