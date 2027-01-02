/**
 * GYMPRO ELITE — ווידג'ט מסך הבית (Scriptable, iOS)
 * ----------------------------------------------------------------------------
 * מציג: תזונה היום (קלוריות מול יעד + מאקרו + פס התקדמות), משקל אחרון
 * + מגמה שבועית + ספארקליין, והאימון האחרון. נאמן לפריסת "גרסה 2" מהמוקאפ
 * (docs/mockups/mockup-widget.html), עיצוב Liquid Obsidian.
 *
 * ── התקנה (חד-פעמי) ────────────────────────────────────────────────────────
 * 1. ודא שגשר הווידג'ט פרוס (bridges/widget-bridge.gs) ושהאפליקציה דחפה snapshot
 *    (הגדרות → ווידג'ט אייפון → "דחוף snapshot עכשיו").
 * 2. התקן את Scriptable מה-App Store (חינם).
 * 3. Scriptable → + → הדבק את כל הקובץ הזה → שנה למטה את BRIDGE_URL ו-TOKEN.
 *    קרא לסקריפט "GYMPRO Widget".
 * 4. מסך הבית → לחיצה ארוכה → + → Scriptable → גודל Medium → הוסף.
 *    לחיצה ארוכה על הווידג'ט → Edit Widget → Script: "GYMPRO Widget".
 *
 * ── שני עיצובים ────────────────────────────────────────────────────────────
 * ▶ פותח תפריט: "קיים" (ברירת המחדל) או "חדש" (Apple Fitness). אפשר גם לקבוע
 * לווידג'ט מסוים בשדה Parameter: new / classic. הקוד של שניהם נשאר כאן.
 *
 * ── למה אין כאן מצב "זכוכית" ──────────────────────────────────────────────
 * נוסה ונפסל: ווידג'ט של צד שלישי שאינו צובע את עצמו אינו מקבל Liquid Glass
 * אלא את מיכל המערכת — לוח לבן אטום שבולע את הטיפוגרפיה. אין ב-Scriptable API
 * לחומר עצמו, ולכן הכרטיס הכהה נשאר הפתרון היחיד שנראה כמו האפליקציה.
 *
 * iOS מרענן ווידג'טים כל ~15-30 דק'; הנתונים טריים כמו השימוש האחרון באפליקציה.
 * ==========================================================================*/

// 🔐 הדבק את ה-URL וה-token של גשר הווידג'ט (אותם ערכים כמו בהגדרות GYMPRO).
//    אם ווידג'ט כלשהו של GYMPRO כבר רץ במכשיר — אפשר להשאיר כמו שזה: הערכים
//    נקראים מה-Keychain של Scriptable, שם סקריפט מסך הנעילה שומר אותם.
const BRIDGE_URL = 'PASTE_WEB_APP_URL_HERE';
const TOKEN = 'PASTE_SECRET_TOKEN_HERE';

// לחיצה על הווידג'ט: iOS אינו מאפשר לפתוח PWA מבחוץ (web clip אינו ברשימת
// "Open App" של Shortcuts, וקישורים לכתובת נפתחים בספארי — אחסון נפרד!).
// לכן הווידג'ט הוא תצוגה בלבד. אם בעתיד iOS יפתח קישורי scope באפליקציה
// המותקנת — הצב כאן את כתובת האפליקציה והלחיצה תעבוד.
const TAP_URL = '';

// ── טוקני Liquid Obsidian ──
const C = {
    bg: '#161619', track: '#26262c', sep: '#ffffff',
    text: '#e2e2e2', dim: '#8E8E93',
    accent: '#0A84FF', success: '#30D158', danger: '#ff453a',
    p: '#8FB0C9', c: '#C3A874', f: '#C594A6'
};
// ── טוקני העיצוב החדש (docs/plans/APPLE_FITNESS_REDESIGN.md) ──
const N = {
    bg: '#1C1C1E', text: '#FFFFFF', dim: '#98989F', line: '#FFFFFF',
    food: '#FF2D55', food2: '#FF5C7C', weight: '#409CFF', workout: '#B5FF2B',
    success: '#30D158', danger: '#FF453A'
};
const col = (h, a) => a === undefined ? new Color(h) : new Color(h, a);

// ── שני עיצובים, בחירה בלי לערוך קוד ──
// 'classic' = העיצוב הקיים (ברירת המחדל). 'new' = העיצוב בשפת Apple Fitness.
// סדר: שדה Parameter של הווידג'ט ("new" / "classic") ← הבחירה מהתפריט שנפתח
// ב-▶ (נשמרת ב-Keychain, שורדת הדבקה של גרסה חדשה) ← classic.
const KC_DESIGN = 'gympro_widget_design_home';
const PARAMS = (args.widgetParameter || '').trim().toLowerCase().split(/\s+/);
if (config.runsInApp) await chooseDesign();
const DESIGN = activeDesign();

function activeDesign() {
    if (PARAMS.includes('new') || PARAMS.includes('חדש')) return 'new';
    if (PARAMS.includes('classic') || PARAMS.includes('קיים')) return 'classic';
    return Keychain.contains(KC_DESIGN) && Keychain.get(KC_DESIGN) === 'new' ? 'new' : 'classic';
}
async function chooseDesign() {
    const a = new Alert();
    a.title = 'עיצוב הווידג\'ט';
    a.message = 'פעיל עכשיו: ' + (activeDesign() === 'new' ? 'חדש' : 'קיים');
    a.addAction('קיים');
    a.addAction('חדש');
    a.addCancelAction('בלי שינוי');
    const i = await a.presentAlert();
    if (i >= 0) Keychain.set(KC_DESIGN, i === 1 ? 'new' : 'classic');
}

// מפתחות זהים לאלה של סקריפט מסך הנעילה — חיבור אחד לשני הווידג'טים.
const KC_URL = 'gympro_widget_bridge_url';
const KC_TOK = 'gympro_widget_bridge_token';
const creds = bridgeCreds();
function bridgeCreds() {
    if (BRIDGE_URL.indexOf('http') === 0 && TOKEN && TOKEN.indexOf('PASTE_') !== 0) {
        try { Keychain.set(KC_URL, BRIDGE_URL); Keychain.set(KC_TOK, TOKEN); } catch (e) {}
        return { url: BRIDGE_URL, token: TOKEN };
    }
    if (Keychain.contains(KC_URL) && Keychain.contains(KC_TOK)) {
        return { url: Keychain.get(KC_URL), token: Keychain.get(KC_TOK) };
    }
    return null;
}

// ── משיכת ה-snapshot מהגשר, עם נפילה למטמון מקומי ──
// בלי המטמון, כישלון רשת חד-פעמי מרוקן את הווידג'ט עד הרענון הבא — וזה בדיוק
// מה שקורה בבוקר, כשה-iPhone מרענן ווידג'טים אחרי לילה של רשת רדומה. ה-snapshot
// לא נמחק מהגשר; רק הבקשה נכשלה. עדיף להציג נתוני אתמול עם חותמת זמן.
// timeoutInterval=8 קריטי: iOS נותן לווידג'ט ~15 שניות בלבד. Apps Script ב-cold
// start יכול לענות לאיטיות ל-30+ שניות — בלי timeout מפורש הסקריפט כולו נהרג
// עם "Received timeout when running script" והמטמון לא נטען. עם timeout, ה-catch
// תופס וה-fallback ל-cache מציג נתונים ישנים במקום ווידג'ט לבן שבור.
let snap = null;
let netFail = false;
if (creds) {
    try {
        const req = new Request(creds.url + '?token=' + encodeURIComponent(creds.token));
        req.timeoutInterval = 8;
        const j = await req.loadJSON();
        if (j && j.ok && j.snapshot) snap = j.snapshot;
        else if (!j || !j.ok) netFail = true;      // BAD_TOKEN / תשובה לא תקינה
    } catch (e) { netFail = true; }
}
if (snap) writeSnapCache(snap);
else { const cached = readSnapCache(); if (cached) snap = cached; }
snap = normalizeForToday(snap);

const w = new ListWidget();
w.backgroundColor = col(DESIGN === 'new' ? N.bg : C.bg);
if (TAP_URL) w.url = TAP_URL;
w.setPadding(13, 15, 13, 15);
// בקשת רענון צפופה (5 דק') — iOS לא מתחייב אבל מתקרב אליה כשיש תקציב.
// אין דרך לכפות רענון מבחוץ: לא מה-PWA, לא מאוטומציה — הציור בשליטת iOS בלבד.
w.refreshAfterDate = new Date(Date.now() + 5 * 60000);

if (!snap) {
    w.addSpacer();
    const t = w.addText('GYMPRO ELITE');
    t.font = Font.blackSystemFont(12); t.textColor = col(C.dim); t.centerAlignText();
    w.addSpacer(6);
    // הבחנה בין כשל רשת לבין גשר ריק: הנוסח הישן שלח את המשתמש לדחוף snapshot
    // גם כשהבעיה הייתה חיבור, כלומר לפעולה שאינה מתקנת דבר.
    const m = w.addText(!creds
        ? 'חסר חיבור לגשר — מלא BRIDGE_URL ו-TOKEN בראש הסקריפט'
        : netFail
        ? 'אין חיבור לגשר — הווידג\'ט ינסה שוב ברענון הבא'
        : 'אין נתונים — פתח את האפליקציה ולחץ "דחוף snapshot עכשיו"');
    m.font = Font.mediumSystemFont(11); m.textColor = col(C.text); m.centerAlignText();
    w.addSpacer();
} else if (DESIGN === 'new') {
    buildWidgetNew(w, snap);
} else {
    buildWidget(w, snap);
}

Script.setWidget(w);
if (config.runsInApp) w.presentMedium();   // ▶ בעורך = תצוגה מקדימה
Script.complete();
// רענון: iOS מרענן את הווידג'ט לבד כל ~15-30 דק'. רענון ידני בהקשה נפסל —
// "Run Script" פותח את אפליקציית Scriptable (התנהגות iOS), והמשתמש ויתר.

// ═══════════════ בניית הפריסה (גרסה 2 — נאמן למוקאפ) ═══════════════
// כלל RTL ב-Scriptable: ה-stacks הם LTR; "יישור לימין" = spacer גמיש ראשון בשורה,
// והרכיב הימני-ויזואלית נוסף אחרון.
function buildWidget(w, s) {
    const n = s.nutrition || {};

    // ── כותרת: שעה משמאל, לוגו מימין ──
    const head = w.addStack();
    head.layoutHorizontally(); head.centerAlignContent();
    const time = head.addText('עודכן ' + fmtStamp(s.generated));
    time.font = Font.mediumSystemFont(8); time.textColor = col(C.dim, 0.75);
    head.addSpacer();
    const title = head.addText('GYMPRO ELITE');
    title.font = Font.blackSystemFont(9); title.textColor = col(C.dim);

    w.addSpacer(8);

    // ── שורת קלוריות: מאקרו משמאל, קלוריות/יעד מימין ──
    const kRow = w.addStack();
    kRow.layoutHorizontally(); kRow.bottomAlignContent();
    const macros = kRow.addStack();
    macros.layoutHorizontally(); macros.spacing = 11; macros.bottomAlignContent();
    addMacro(macros, 'F', n.fat, C.f);       // LTR: נוסף ראשון = שמאל קיצוני
    addMacro(macros, 'C', n.carbs, C.c);
    addMacro(macros, 'P', n.protein, C.p);
    kRow.addSpacer();
    const kcal = kRow.addStack();
    kcal.layoutHorizontally(); kcal.bottomAlignContent(); kcal.spacing = 4;
    if (n.kcalTarget > 0) {
        const tgt = kcal.addText('/ ' + fmtNum(n.kcalTarget) + ' קק"ל');
        tgt.font = Font.semiboldRoundedSystemFont(10); tgt.textColor = col(C.dim);
    }
    const big = kcal.addText(fmtNum(n.calories));
    big.font = Font.blackRoundedSystemFont(24); big.textColor = col(C.text);
    big.minimumScaleFactor = 0.8;

    w.addSpacer(6);

    // ── פס התקדמות קלוריות — גרדיאנט כחול→ירוק, מילוי מעוגן ימין (RTL) ──
    const pct = n.kcalTarget > 0 ? Math.min(1, n.calories / n.kcalTarget) : 0;
    addProgressBar(w, pct);

    w.addSpacer();   // ריווח גמיש — השורה התחתונה נדחפת למטה

    // ── שורה תחתונה: [אימון | מפריד | ספארקליין | משקל] — משקל בקצה הימני ──
    const bottom = w.addStack();
    bottom.layoutHorizontally(); bottom.centerAlignContent();

    // אימון (עמודה שמאלית, טקסט מיושר ימינה כמו RTL)
    const wo = bottom.addStack();
    wo.layoutVertically(); wo.spacing = 3;
    if (s.workout) {
        // 🔴 שורה = אלמנט טקסט אחד. שני אלמנטים בשורה אחת ("שם" + "· לפני X
        // ימים") נכשלו פעמיים: המפריד הוא תו נייטרלי, ו-bidi מכריע את מקומו
        // לפי האלמנט שהוא יושב בו ולא לפי הסדר בסטאק — ולכן הנקודה נדדה;
        // ובנוסף הזמן גזל מהשם את הרוחב והשם נחתך ("כתפיים -...").
        // הפתרון: שם האימון מקבל שורה שלמה לעצמו, והזמן יורד לשורת המטא —
        // שם המפרידים יושבים **בתוך** מחרוזת עברית אחת, בדיוק כמו "11 סטים ·
        // 3,838 ק"ג נפח" שתמיד נראה נכון.
        const nameRow = wo.addStack();
        nameRow.layoutHorizontally();
        nameRow.addSpacer();
        const name = nameRow.addText(s.workout.type);
        name.font = Font.heavySystemFont(12.5); name.textColor = col(C.text);
        name.lineLimit = 1; name.minimumScaleFactor = 0.6;
        const metaRow = wo.addStack();
        metaRow.layoutHorizontally();
        metaRow.addSpacer();
        const meta = metaRow.addText(agoText(s.workout.timestamp) + ' · ' +
            s.workout.sets + ' סטים · ' + fmtNum(s.workout.volume) + ' ק"ג נפח');
        meta.font = Font.mediumSystemFont(9.5); meta.textColor = col('#b9b9be');
        meta.lineLimit = 1; meta.minimumScaleFactor = 0.7;
    } else {
        const noneRow = wo.addStack();
        noneRow.layoutHorizontally(); noneRow.addSpacer();
        const none = noneRow.addText('אין אימונים עדיין');
        none.font = Font.mediumSystemFont(10); none.textColor = col(C.dim);
    }

    bottom.addSpacer(9);

    // מפריד אנכי עדין — כמו במוקאפ
    const sep = bottom.addStack();
    sep.size = new Size(1, 44);
    sep.backgroundColor = col(C.sep, 0.08);

    bottom.addSpacer(9);

    // ספארקליין + עמודת משקל (קצה ימין)
    if (s.weight) {
        const sp = bottom.addImage(sparkline(s.weight.points || []));
        sp.imageSize = new Size(64, 26);   // צומצם מ-74 — הרוחב עובר לשם האימון
        bottom.addSpacer(7);
        const wcol = bottom.addStack();
        wcol.layoutVertically(); wcol.spacing = 1;
        // שורת ערך: המספר בקצה הימני, היחידה משמאלו
        const wrow = wcol.addStack();
        wrow.layoutHorizontally(); wrow.bottomAlignContent(); wrow.spacing = 3;
        wrow.addSpacer();
        const unit = wrow.addText('ק"ג');
        unit.font = Font.semiboldSystemFont(9); unit.textColor = col(C.dim);
        const val = wrow.addText(String(s.weight.current));
        val.font = Font.blackRoundedSystemFont(19); val.textColor = col(C.text);
        // דלתא — שורה נפרדת, צבע סמנטי, מיושרת ימינה (כמו במוקאפ)
        const dRow = wcol.addStack();
        dRow.layoutHorizontally(); dRow.addSpacer();
        const delta = dRow.addText(deltaText(s.weight.weekDelta));
        delta.font = Font.heavyRoundedSystemFont(10);
        delta.textColor = col(deltaColor(s.weight.weekDelta, (s.nutrition || {}).state));
        // תווית
        const lRow = wcol.addStack();
        lRow.layoutHorizontally(); lRow.addSpacer();
        const lbl = lRow.addText('מגמה שבועית');
        lbl.font = Font.mediumSystemFont(8); lbl.textColor = col(C.dim);
    } else {
        const none = bottom.addText('אין שקילות');
        none.font = Font.mediumSystemFont(10); none.textColor = col(C.dim);
    }
}

// ═══════════════ העיצוב החדש ═══════════════
// הפריסה של ווידג'ט Fitness: טבעת אחת, ולידה שלוש שורות — אכילה, משקל, אימון.
// 🔴 אין כאן רוחב מחושב. הגרסה הראשונה חילקה את המאקרו לעמודות קבועות לפי
// mediumWidgetWidth(), שהיא הערכה: כשהווידג'ט האמיתי צר ממנה התוכן גולש ונחתך.
// כאן רק הטבעת בגודל קבוע; השורות נמתחות לרוחב שנשאר, ובכל שורה הערך צמוד
// לטבעת והפרט המשני לקצה השני — שני קווי יישור בלבד.
function buildWidgetNew(w, s) {
    const n = s.nutrition || {};
    const H = Math.min(Device.screenSize().width, Device.screenSize().height) >= 428 ? 120 : 108;
    // גופן אחד (Rounded) ושני תפקידים: ערך, וטקסט משני שתמיד באותו גודל
    const sub = Font.mediumRoundedSystemFont(13);
    w.setPadding(16, 16, 16, 16);
    w.addSpacer();
    const row = w.addStack();
    row.layoutHorizontally(); row.centerAlignContent();
    const info = row.addStack();
    info.layoutVertically(); info.size = new Size(0, H);   // גובה הטבעת, כדי שהקצוות יתיישרו

    // ── אכילה ──
    const k = info.addStack();
    k.layoutHorizontally(); k.bottomAlignContent(); k.addSpacer();
    put(onBaseline(k, 25, 13), (n.kcalTarget > 0 ? '\u200F/' + fmtNum(n.kcalTarget) + ' ' : '') + 'קק"ל', sub, N.food, 0.7);
    k.addSpacer(3);
    put(k, fmtNum(n.calories), Font.boldRoundedSystemFont(25), N.food);
    // מחרוזת עברית אחת: bidi מסדר אותה לבד, והיא מתכווצת כיחידה במקום להיחתך
    putRight(info, s.staleDay ? 'עודכן ' + fmtStamp(s.generated) : macroLine(n), sub, N.dim, 0.7);
    info.addSpacer();

    // ── משקל ──
    const wt = info.addStack();
    wt.layoutHorizontally(); wt.bottomAlignContent();
    const delta = s.weight ? s.weight.weekDelta : 0;
    if (delta) {
        // אותו כלל סמנטי של העיצוב הקיים (deltaColor), בגווני הפלטה החדשה
        const c = deltaColor(delta, n.state);
        put(onBaseline(wt, 20, 13), 'בשבוע', sub, N.dim);
        wt.addSpacer(3);
        put(onBaseline(wt, 20, 13), signed(delta), sub, c === C.success ? N.success : c === C.danger ? N.danger : N.dim);
    }
    wt.addSpacer();
    if (s.weight) {
        put(onBaseline(wt, 20, 13), 'ק"ג', sub, N.weight);
        wt.addSpacer(3);
        put(wt, String(s.weight.current), Font.boldRoundedSystemFont(20), N.weight);
    } else put(wt, 'אין שקילות', sub, N.dim);
    info.addSpacer();

    // ── אימון אחרון ──
    const wo = info.addStack();
    wo.layoutHorizontally(); wo.centerAlignContent();
    if (s.workout) {
        put(wo, agoText(s.workout.timestamp), sub, N.dim);
        wo.addSpacer();
        wo.addSpacer(8);
        put(wo, s.workout.type, Font.semiboldRoundedSystemFont(17), N.workout, 0.7);
    } else { wo.addSpacer(); put(wo, 'אין אימונים עדיין', sub, N.dim); }

    row.addSpacer(16);
    row.addImage(ringImage(n.calories || 0, n.kcalTarget || 0)).imageSize = new Size(H, H);
    w.addSpacer();
}
// Scriptable מיישר לתחתית התיבה ולא לקו הבסיס, ולכן טקסט קטן נראה שקוע ליד מספר
// גדול. ההפרש הוא הפרש ה-descent של שני הגדלים.
function onBaseline(stack, big, small) {
    const c = stack.addStack();
    c.setPadding(0, 0, (big - small) * 0.21, 0);
    return c;
}
function macroLine(n) {
    return [['חלבון', n.protein], ['פחמימה', n.carbs], ['שומן', n.fat]]
        .map(m => m[0] + ' ' + Math.round(m[1] || 0)).join('\u2002');
}
function put(stack, str, font, hex, minScale) {
    const t = stack.addText(str);
    t.font = font; t.textColor = col(hex); t.lineLimit = 1;
    if (minScale) t.minimumScaleFactor = minScale;
    return t;
}
function putRight(stack, str, font, hex, minScale) {
    const row = stack.addStack();
    row.layoutHorizontally(); row.addSpacer();
    return put(row, str, font, hex, minScale);
}
// LRM: בלעדיו הסימן עלול לקפוץ לצד השני של המספר בשורה עברית
function signed(d) { return '\u200E' + (d > 0 ? '+' : '\u2212') + Math.abs(d).toFixed(1) + '\u200E'; }
// הקשת = שרשרת עיגולים מלאים (ל-Path ב-Scriptable אין addArc). בלי יעד אין
// אחוז להציג, ולכן הטבעת נשארת ריקה עם קו.
function ringImage(kcal, target) {
    const S = 660, LW = 84, R = (S - LW) / 2 - 2;
    const ctx = new DrawContext();
    ctx.size = new Size(S, S); ctx.opaque = false; ctx.respectScreenScale = false;
    const arc = (deg, colorAt) => {
        for (let a = 0; a <= deg; a += 1.2) {
            const t = (a - 90) * Math.PI / 180;
            ctx.setFillColor(colorAt(a / 360));
            ctx.fillEllipse(new Rect(S / 2 + R * Math.cos(t) - LW / 2, S / 2 + R * Math.sin(t) - LW / 2, LW, LW));
        }
    };
    const pct = target > 0 ? kcal / target : 0;
    arc(360, () => col('#4A2029'));              // אטום: עיגולים חופפים עם alpha היו מצטברים
    if (pct > 0) arc(360 * Math.min(1, pct), t => col(mix(N.food, N.food2, t)));
    const left = target - kcal;
    const num = (str, y, h, font, hex) => {
        ctx.setFont(font); ctx.setTextColor(col(hex));
        ctx.drawTextInRect(str, new Rect(LW, y, S - 2 * LW, h));
    };
    ctx.setTextAlignedCenter();
    if (target > 0) {
        const big = fmtNum(Math.abs(left));
        num(big, 212, 170, Font.boldRoundedSystemFont(big.length > 3 ? 138 : 160), N.text);
        num(left >= 0 ? 'נותרו' : 'מעל היעד', 386, 90, Font.mediumRoundedSystemFont(left >= 0 ? 72 : 62), N.dim);
    } else num('בלי יעד', 285, 100, Font.mediumRoundedSystemFont(72), N.dim);
    return ctx.getImage();
}
function mix(a, b, t) {
    const ch = (h, i) => parseInt(h.substr(1 + i * 2, 2), 16);
    return '#' + [0, 1, 2].map(i => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, '0')).join('');
}

// ═══════════════ עזרים ═══════════════
function addMacro(stack, tag, val, color) {
    const st = stack.addStack();
    st.layoutHorizontally(); st.spacing = 3; st.bottomAlignContent();
    const v = st.addText(String(Math.round(val || 0)));
    v.font = Font.boldRoundedSystemFont(12); v.textColor = col(C.text);
    const t = st.addText(tag);
    t.font = Font.blackSystemFont(10); t.textColor = col(color);
}

// רוחב ווידג'ט Medium לפי רוחב המסך (נקודות) — כדי שהפס יימתח מקצה לקצה.
// רוחב קבוע (292) השאיר פער רקע בקצה הימני במכשירים רחבים (Pro Max).
function mediumWidgetWidth() {
    const s = Device.screenSize();
    const sw = Math.min(s.width, s.height);
    const map = { 440: 373, 430: 364, 428: 364, 414: 348, 402: 338, 393: 338, 390: 338, 375: 329, 360: 329, 320: 292 };
    return map[sw] || Math.max(292, Math.min(364, sw - 62));
}

// פס התקדמות מ-stacks: track אפור + מילוי גרדיאנט כחול→ירוק, מעוגן ימין (RTL).
// ה-track ברוחב גמיש (Size עם 0) + spacer פנימי — נמתח מעצמו לכל רוחב הווידג'ט,
// בכל מכשיר, בלי לנחש מידות. רק אורך המילוי מחושב מהערכת הרוחב (אי-דיוק זניח).
// לא DrawContext — שם fillPath() ממלא רק path שנוסף ב-addPath (באג שקט אם שוכחים).
function addProgressBar(w, pct) {
    const BAR_H = 5;
    const estW = mediumWidgetWidth() - 30;   // הערכה לאורך המילוי בלבד
    const track = w.addStack();
    track.size = new Size(0, BAR_H);   // רוחב 0 = גמיש; ה-spacer שבפנים ממתח אותו עד הקצוות
    track.cornerRadius = BAR_H / 2;
    track.backgroundColor = col(C.track);
    track.layoutHorizontally();
    track.addSpacer();   // ממלא את הרוחב ומעגן את המילוי לקצה הימני — התקדמות RTL
    if (pct > 0) {
        const fill = track.addStack();
        fill.size = new Size(Math.max(BAR_H, Math.round(estW * pct)), BAR_H);
        fill.cornerRadius = BAR_H / 2;
        const g = new LinearGradient();
        g.colors = [col(C.accent), col(C.success)];
        g.locations = [0, 1];
        g.startPoint = new Point(0, 0);
        g.endPoint = new Point(1, 0);
        fill.backgroundGradient = g;
    }
}

// ספארקליין — קו + נקודת קצה עם טבעת רקע (כמו במוקאפ, בלי מילוי שטח)
// הצבעים הם פרמטר: ברירת המחדל היא העיצוב הקיים
function sparkline(points, lineHex = C.accent, bgHex = C.bg) {
    const W = 222, H = 78, PAD = 12;   // 3x מגודל התצוגה (74x26pt)
    const ctx = new DrawContext();
    ctx.size = new Size(W, H); ctx.opaque = false; ctx.respectScreenScale = false;
    if (points.length >= 2) {
        const min = Math.min(...points), max = Math.max(...points);
        const span = (max - min) || 1;
        const x = i => PAD + (W - 2 * PAD) * (i / (points.length - 1));
        const y = v => PAD + (H - 2 * PAD) * (1 - (v - min) / span);
        // ציר הזמן משמאל לימין — כלל אוניברסלי לגרפים, כולל בממשק RTL

        const line = new Path();
        points.forEach((v, i) => {
            const pt = new Point(x(i), y(v));
            i === 0 ? line.move(pt) : line.addLine(pt);
        });
        ctx.addPath(line);
        ctx.setStrokeColor(col(lineHex)); ctx.setLineWidth(5.5);
        ctx.strokePath();

        // נקודת הערך האחרון (בצד ימין של הגרף) — עם טבעת בצבע הרקע
        const lx = x(points.length - 1), ly = y(points[points.length - 1]);
        ctx.setFillColor(col(bgHex));
        ctx.fillEllipse(new Rect(lx - 10, ly - 10, 20, 20));
        ctx.setFillColor(col(lineHex));
        ctx.fillEllipse(new Rect(lx - 6.5, ly - 6.5, 13, 13));
    }
    return ctx.getImage();
}

function fmtNum(v) { return (Math.round(v || 0)).toLocaleString('he-IL'); }
function fmtTime(iso) {
    const d = iso ? new Date(iso) : new Date();
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}
// חותמת העדכון בכותרת. שעה לבדה מטעה כשה-snapshot מאתמול — "עודכן 22:40"
// נראה טרי. לכן היום מצוין במפורש כשהוא אינו היום.
function fmtStamp(iso) {
    if (!iso) return '—';
    const d = new Date(iso), now = new Date();
    if (isSameDay(iso, now)) return fmtTime(iso);
    const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (isSameDay(iso, yest)) return 'אתמול ' + fmtTime(iso);
    return d.getDate() + '.' + (d.getMonth() + 1) + ' ' + fmtTime(iso);
}

// ═══════════════ מטמון מקומי + גבול היום ═══════════════

// המטמון יושב ב-libraryDirectory (מוסתר מהמשתמש, שורד הפעלות) ומשותף לשני
// הווידג'טים — מסך הבית ומסך הנעילה. משיכה מוצלחת של אחד מרעננת לשניהם.
function snapCachePath() {
    const fm = FileManager.local();
    return fm.joinPath(fm.libraryDirectory(), 'gympro-widget-snapshot.json');
}
function readSnapCache() {
    try {
        const fm = FileManager.local(), p = snapCachePath();
        return fm.fileExists(p) ? JSON.parse(fm.readString(p)) : null;
    } catch (e) { return null; }
}
function writeSnapCache(s) {
    try { FileManager.local().writeString(snapCachePath(), JSON.stringify(s)); } catch (e) {}
}

// 🔴 מספרי התזונה ב-snapshot שייכים ליום שבו הוא נוצר.
// אחרי חצות הם כבר לא של היום — והצגתם משקרת בצורה משכנעת: ווידג'ט שמראה
// "2,220 קק"ל" בשבע בבוקר גורם לך להאמין שכבר אכלת את זה היום. זה גרוע יותר
// ממסך ריק, כי זה נראה אמין. לכן מאפסים את הנצרך ומשאירים את היעדים — מצב
// שהוא גם נכון עובדתית (יום חדש התחיל) וגם בטוח בכיוון הנכון.
// המשקל והאימון האחרון אינם תלויי-יום ונשארים כמו שהם.
function normalizeForToday(s) {
    if (!s || isSameDay(s.generated, new Date())) return s;
    const n = Object.assign({}, s.nutrition || {});
    n.calories = 0; n.protein = 0; n.carbs = 0; n.fat = 0;
    return Object.assign({}, s, { nutrition: n, staleDay: true });
}
function isSameDay(iso, d) {
    if (!iso) return false;
    const a = new Date(iso);
    return a.getFullYear() === d.getFullYear()
        && a.getMonth() === d.getMonth()
        && a.getDate() === d.getDate();
}
function agoText(ts) {
    if (!ts) return '';
    const days = Math.floor((startOfDay(new Date()) - startOfDay(new Date(ts))) / 86400000);
    if (days <= 0) return 'היום';
    if (days === 1) return 'אתמול';
    if (days === 2) return 'לפני יומיים';
    return 'לפני ' + days + ' ימים';
}
function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
function deltaText(d) { return (d > 0 ? '▴ ' : d < 0 ? '▾ ' : '· ') + Math.abs(d || 0).toFixed(1); }
// ירוק/אדום סמנטי לפי המצב התזונתי: ירידה בקאט = טוב; עלייה בסרפלוס = טוב
function deltaColor(d, state) {
    if (!d) return C.dim;
    if (state === 'cut')     return d < 0 ? C.success : C.danger;
    if (state === 'surplus') return d > 0 ? C.success : C.danger;
    return C.dim;   // maintenance — נייטרלי
}
