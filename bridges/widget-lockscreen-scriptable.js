/**
 * GYMPRO ELITE — ווידג'ט מסך הנעילה (Scriptable, iOS 16+)
 * ----------------------------------------------------------------------------
 * סקריפט נפרד מ-bridges/widget-scriptable.js (ווידג'ט מסך הבית). מושך את אותו
 * snapshot מאותו גשר (bridges/widget-bridge.gs).
 *
 * ✅ אין מה לערוך — הסקריפט מאתר לבד את ה-URL וה-token מסקריפט הווידג'ט של
 *    מסך הבית שכבר מוגדר אצלך ב-Scriptable, ושומר אותם ב-Keychain של המכשיר.
 *    (רק אם אין סקריפט כזה — מלא ידנית את שתי השורות המסומנות למטה.)
 *
 * למה סקריפט נפרד: ווידג'טי מסך נעילה ("accessory") הם עולם רינדור אחר —
 *   • הם זעירים (עיגול ~72pt, מלבן ~160×72pt, שורה אחת מעל השעון);
 *   • iOS מרנדר אותם ב-vibrancy מונוכרומטי — **צבע נזרק**, רק ה-alpha נשמר.
 *     לכן אין כאן ירוק/אדום סמנטי, אין גרדיאנט וצבעי מאקרו — ההיררכיה נבנית
 *     מעוצמת שקיפות (מלא / בינוני / עמום) ומגודל פונט בלבד.
 *   • אין רקע — הווידג'ט שקוף מעל התמונה של מסך הנעילה.
 *
 * ── שלוש הפריסות (הסקריפט מזהה לבד לפי גודל הווידג'ט) ─────────────────────
 *   accessoryCircular    — טבעת התקדמות קלוריות + קק"ל שנותרו במרכז.
 *   accessoryRectangular — קק"ל/יעד + פס התקדמות + מאקרו מול היעדים.
 *   accessoryInline      — שורת טקסט מעל השעון: קק"ל שנותרו · חלבון · משקל.
 *
 * המלבן הוא מסך תזונה טהור: מבט של חצי שנייה לא קורא שני תחומי דאטה, ולכן
 * הרוחב מוקדש ליעדי המאקרו ("145/170" ולא "145"). המשקל חי בשורת ה-inline
 * ובווידג'ט מסך הבית, שם הוא מקבל ספארקליין ומגמה שבועית.
 *
 * ── התקנה (חד-פעמי) ────────────────────────────────────────────────────────
 * 1. Scriptable → + → הדבק את כל הקובץ הזה. קרא לסקריפט "GYMPRO Lock".
 * 2. לחץ ▶ — התצוגה המקדימה תופיע והאישורים ייקלטו וייכנסו ל-Keychain.
 * 3. מסך הנעילה → לחיצה ארוכה → Customize → מסך הנעילה → הקש על אזור
 *    הווידג'טים (מתחת לשעון, או השורה הצרה מעליו) → בחר Scriptable.
 * 4. הקש על הווידג'ט שנוסף → Script: "GYMPRO Lock", When Interacting: Run Script.
 *
 * ── שני עיצובים ────────────────────────────────────────────────────────────
 * ▶ פותח תפריט: "קיים" (ברירת המחדל) או "חדש" — מספרים גדולים, שמות מאקרו
 * בעברית, ועיגול משקל בגודל הטבעת. אפשר גם לקבוע לווידג'ט מסוים בשדה
 * Parameter: new / classic, ובעיגול המשקל: weight new / weight classic.
 * שורת ה-inline ומלבן המשקל זהים בשני העיצובים.
 *
 * אפשר להוסיף את שלוש הפריסות במקביל — אותו סקריפט משרת את כולן.
 * iOS מרענן ווידג'טים כל ~15-30 דק'; הנתונים טריים כמו השימוש האחרון באפליקציה.
 * ==========================================================================*/

// ⬇️ להשאיר ריק אם ווידג'ט מסך הבית כבר מוגדר — הסקריפט ימשוך משם לבד.
//    למלא רק אם האיתור האוטומטי נכשל (הווידג'ט יגיד לך).
const BRIDGE_URL = '';
const TOKEN = '';

// רקע מערכת לווידג'ט העגול (העיגול המעומעם של iOS). false = רק הטבעת שלנו.
const ACCESSORY_BG = false;

// מעל כמה שעות ה-snapshot נחשב "ישן" ומוצגת שעת העדכון (מלבן בלבד).
const STALE_HOURS = 6;

// תצוגה מקדימה בעורך (▶) בלבד — בווידג'ט האמיתי הכל נקבע לפי הגודל וה-Parameter.
// 'rect' (תזונה) | 'ring' (טבעת קלוריות) | 'weight' (ריבוע משקל) | 'inline'
const PREVIEW = 'rect';

// לחיצה על הווידג'ט: iOS אינו מאפשר לפתוח PWA מבחוץ (web clip אינו ברשימת
// "Open App" של Shortcuts, וקישור לכתובת נפתח בספארי — אחסון נפרד!).
// לכן הווידג'ט הוא תצוגה בלבד, כמו זה של מסך הבית.
const TAP_URL = '';

// ── שכבות בהירות (במקום צבעים — vibrancy זורק צבע ומשאיר alpha) ──
const A = { full: 1, mid: 0.72, soft: 0.5, dim: 0.38, track: 0.2 };
const w_ = a => new Color('#ffffff', a);

// ── שני עיצובים, בחירה בלי לערוך קוד ──
// 'classic' = העיצוב הקיים (ברירת המחדל). 'new' = העיצוב בשפת Apple Fitness.
// סדר: שדה Parameter של הווידג'ט ("new" / "classic") ← הבחירה מהתפריט שנפתח
// ב-▶ (נשמרת ב-Keychain, שורדת הדבקה של גרסה חדשה) ← classic.
const KC_DESIGN = 'gympro_widget_design_lock';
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

// מפתחות ה-Keychain שבהם נשמרים אישורי הגשר אחרי איתור מוצלח.
// חייבים להיות מוגדרים לפני קריאת resolveCreds() — const אינו hoisted (TDZ).
const KC_URL = 'gympro_widget_bridge_url';
const KC_TOK = 'gympro_widget_bridge_token';

// ── אישורי הגשר ──
const creds = await resolveCreds();

// ── משיכת ה-snapshot מהגשר, עם נפילה למטמון מקומי ──
// בלי המטמון, כישלון רשת חד-פעמי מרוקן את הווידג'ט לגמרי עד הרענון הבא —
// וזה בדיוק מה שקורה בבוקר, כשה-iPhone מרענן ווידג'טים אחרי לילה של רשת
// רדומה. עדיף להציג נתוני אתמול עם חותמת זמן מאשר מסך ריק שמאשים את המשתמש.
// timeoutInterval=8 קריטי: iOS נותן לווידג'ט ~15 שניות בלבד. Apps Script ב-cold
// start יכול לענות לאיטיות ל-30+ שניות — בלי timeout מפורש הסקריפט כולו נהרג
// עם "Received timeout when running script" והמטמון לא נטען.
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

// הודעת המצב הריק — מבדילה בין "אין חיבור" ל"אין נתונים בגשר".
// הקוד הישן הציג "פתח את האפליקציה ודחוף snapshot" גם על כשל רשת, כלומר
// שלח את המשתמש לפעולה שאינה מתקנת דבר.
const EMPTY_MSG = netFail ? 'אין חיבור — ננסה ברענון הבא'
                          : 'פתח את האפליקציה ודחוף snapshot';

// ── בחירת התוכן: לפי גודל הווידג'ט + שדה Parameter בהגדרות הווידג'ט ──
// אותו סקריפט משרת את כל הריבועים; "weight" בשדה Parameter הופך את הריבוע
// לריבוע משקל במקום טבעת הקלוריות. ריק/כל ערך אחר = תזונה.
let family = config.widgetFamily;
let isWeight = PARAMS.includes('weight') || PARAMS.includes('משקל');
if (!family) {                                  // בעורך אין family — לפי PREVIEW
    family = (PREVIEW === 'ring' || PREVIEW === 'weight') ? 'accessoryCircular'
           : PREVIEW === 'inline' ? 'accessoryInline' : 'accessoryRectangular';
    isWeight = (PREVIEW === 'weight');
}

const widget = new ListWidget();
if (TAP_URL) widget.url = TAP_URL;
widget.setPadding(0, 0, 0, 0);
// בקשת רענון צפופה (5 דק') — iOS לא מתחייב אבל מתקרב אליה כשיש תקציב.
widget.refreshAfterDate = new Date(Date.now() + 5 * 60000);

if (!creds) {
    buildNoCreds(widget, family);
} else if (family === 'accessoryCircular') {
    if (isWeight) (DESIGN === 'new' ? buildWeightCircularNew : buildWeightCircular)(widget, snap);
    else {
        if (ACCESSORY_BG) widget.addAccessoryWidgetBackground = true;
        buildCircular(widget, snap, DESIGN === 'new' ? circularImageNew : circularImage);
    }
} else if (family === 'accessoryInline') {
    buildInline(widget, snap);
} else {
    // accessoryRectangular — וגם fallback אם הווידג'ט הוסף בטעות למסך הבית
    if (family === 'small' || family === 'medium' || family === 'large') {
        widget.backgroundColor = new Color('#161619');
        widget.setPadding(12, 14, 12, 14);
    }
    if (isWeight) buildWeightRectangular(widget, snap);
    else (DESIGN === 'new' && snap ? buildRectangularNew : buildRectangular)(widget, snap);
}

Script.setWidget(widget);
if (config.runsInApp) {                       // ▶ בעורך = תצוגה מקדימה
    if (family === 'accessoryCircular') widget.presentAccessoryCircular();
    else if (family === 'accessoryInline') widget.presentAccessoryInline();
    else widget.presentAccessoryRectangular();
}
Script.complete();

// ═══════════════ איתור ה-URL וה-token ═══════════════
// סדר: קבועים למעלה ← Keychain ← סריקת סקריפטי Scriptable אחרים במכשיר.
// הסריקה מוצאת את ווידג'ט מסך הבית (או כל סקריפט GYMPRO אחר) וקוראת ממנו את
// שני הערכים. בעורך סורקים תמיד — כך שינוי token בסקריפט המקורי נקלט מיד.
// בהקשר הווידג'ט מעדיפים את ה-Keychain: גישה לקבצי iCloud שם אינה מובטחת.
async function resolveCreds() {
    if (BRIDGE_URL && TOKEN && BRIDGE_URL.indexOf('http') === 0) {
        return cacheCreds({ url: BRIDGE_URL, token: TOKEN });
    }
    if (config.runsInApp) {
        const fresh = await scanScripts();
        if (fresh) return cacheCreds(fresh);
    }
    if (Keychain.contains(KC_URL) && Keychain.contains(KC_TOK)) {
        return { url: Keychain.get(KC_URL), token: Keychain.get(KC_TOK) };
    }
    const found = await scanScripts();
    return found ? cacheCreds(found) : null;
}

function cacheCreds(c) {
    try { Keychain.set(KC_URL, c.url); Keychain.set(KC_TOK, c.token); } catch (e) {}
    return c;
}

// סריקת תיקיית הסקריפטים של Scriptable אחר קובץ שמכיל URL של Apps Script + token.
async function scanScripts() {
    const RX_URL = /BRIDGE_URL\s*=\s*['"](https:\/\/script\.google\.com\/[^'"]+)['"]/;
    const RX_TOK = /\bTOKEN\s*=\s*['"]([^'"]{6,})['"]/;
    const managers = [];
    try { managers.push(FileManager.iCloud()); } catch (e) {}
    try { managers.push(FileManager.local()); } catch (e) {}

    for (const fm of managers) {
        let dir, names;
        try { dir = fm.documentsDirectory(); names = fm.listContents(dir); }
        catch (e) { continue; }
        for (const name of names) {
            if (!name.endsWith('.js')) continue;
            const path = fm.joinPath(dir, name);
            try {
                if (fm.isFileStoredIniCloud(path) && !fm.isFileDownloaded(path)) {
                    await fm.downloadFileFromiCloud(path);
                }
                const src = fm.readString(path);
                const u = RX_URL.exec(src), t = RX_TOK.exec(src);
                if (u && t && t[1].indexOf('PASTE_') !== 0) return { url: u[1], token: t[1] };
            } catch (e) { /* קובץ לא קריא/לא זמין — ממשיכים לבא */ }
        }
    }
    return null;
}

// ═══════════════ מצב: לא נמצאו אישורים ═══════════════
function buildNoCreds(w, fam) {
    if (fam === 'accessoryInline') { w.addText('GYMPRO — חסר חיבור לגשר'); return; }
    w.addSpacer();
    const t = centeredText(w, 'GYMPRO');
    t.font = Font.blackSystemFont(fam === 'accessoryCircular' ? 10 : 12); t.textColor = w_(A.mid);
    const m = centeredText(w, fam === 'accessoryCircular' ? 'הרץ ▶' : 'הרץ ▶ בעורך Scriptable');
    m.font = Font.mediumSystemFont(fam === 'accessoryCircular' ? 8 : 9.5);
    m.textColor = w_(A.soft); m.lineLimit = 2;
    w.addSpacer();
}

// ═══════════════ פריסה 1: עיגול — טבעת קלוריות ═══════════════
// 🔴 הטבעת חייבת להיות תמונת foreground, לא backgroundImage.
// מ-iOS 17 WidgetKit דורש containerBackground, ו**מסיר אותו לגמרי** בווידג'טי
// accessory (מסך נעילה) — שם הרקע נקבע ע"י המערכת. widget.backgroundImage של
// Scriptable ממופה לאותו container background, ולכן פשוט לא צויר: הטקסט הופיע
// והטבעת נעלמה. הפתרון: הכל תמונה אחת (טבעת + טקסט) שנוספת ב-addImage.
// תמונות foreground כן מרונדרות — ה-alpha שלהן משמש כמסכת vibrancy.
function buildCircular(w, s, draw) {
    const n = (s && s.nutrition) || {};
    const target = n.kcalTarget || 0;
    const kcal = n.calories || 0;
    const pct = target > 0 ? Math.min(1, kcal / target) : 0;
    const big = s ? (target > 0 ? fmtNum(Math.abs(target - kcal)) : fmtNum(kcal)) : '—';
    const lbl = !s ? 'אין נתונים' : target > 0 ? (kcal <= target ? 'נותרו' : 'מעל') : 'קק"ל';

    const SZ = circWidgetSize();
    w.addSpacer();
    const row = w.addStack();
    row.layoutHorizontally();
    row.addSpacer();
    const im = row.addImage(draw(pct, big, lbl, SZ));
    im.imageSize = new Size(SZ, SZ);
    row.addSpacer();
    w.addSpacer();
}

// ═══════════════ פריסה 2: מלבן — תזונה בלבד (קלוריות + מאקרו מול יעד) ═══════
// כלל RTL ב-Scriptable: ה-stacks הם LTR; "יישור לימין" = spacer גמיש ראשון,
// והרכיב הימני-ויזואלית נוסף אחרון.
function buildRectangular(w, s) {
    if (!s) {
        w.addSpacer();
        const t = w.addText('GYMPRO — אין נתונים');
        t.font = Font.semiboldSystemFont(11); t.textColor = w_(A.mid);
        const m = w.addText(EMPTY_MSG);
        m.font = Font.mediumSystemFont(9); m.textColor = w_(A.soft); m.lineLimit = 2;
        w.addSpacer();
        return;
    }
    const n = s.nutrition || {};
    const target = n.kcalTarget || 0;
    const kcal = n.calories || 0;
    const pct = target > 0 ? Math.min(1, kcal / target) : 0;

    w.addSpacer();   // מרכוז אנכי בתוך אזור ה-72pt

    // ── שורה 1: קק"ל/יעד מימין, שעת עדכון משמאל אם ה-snapshot ישן ──
    // היחידה חייבת להיות מחוברת למחרוזת היעד ולא רכיב נפרד אחרי המספר הגדול:
    // ב-RTL הרכיב הימני-ביותר נקרא ראשון, ו-"קק"ל" בסוף השורה גרם ל-
    // "קק"ל 2,100 / 2,610". כך זה נקרא "2,100 / 2,610 קק"ל".
    const top = w.addStack();
    top.layoutHorizontally(); top.bottomAlignContent();
    if (isStale(s.generated)) {
        const st = top.addText(fmtTime(s.generated));
        st.font = Font.mediumSystemFont(8); st.textColor = w_(A.dim);
    }
    top.addSpacer();
    const suffix = top.addText(target > 0 ? '/ ' + fmtNum(target) + ' קק"ל' : 'קק"ל');
    suffix.font = Font.semiboldRoundedSystemFont(10); suffix.textColor = w_(A.soft);
    suffix.lineLimit = 1;
    const big = top.addText(fmtNum(kcal));
    big.font = Font.blackRoundedSystemFont(15); big.textColor = w_(A.full);
    big.minimumScaleFactor = 0.7; big.lineLimit = 1;

    w.addSpacer(4);
    addBar(w, pct);
    w.addSpacer(5);

    // ── שורה 3: מאקרו מול היעדים, מיושר לימין ──
    const bottom = w.addStack();
    bottom.layoutHorizontally(); bottom.bottomAlignContent();
    bottom.addSpacer();
    const macros = bottom.addStack();
    macros.layoutHorizontally(); macros.spacing = 7; macros.bottomAlignContent();
    addMacro(macros, 'F', n.fat, n.fatTarget);          // LTR: נוסף ראשון = שמאל קיצוני
    addMacro(macros, 'C', n.carbs, n.carbsTarget);
    addMacro(macros, 'P', n.protein, n.proteinTarget);

    w.addSpacer();
}

// ═══════════════ פריסה 4: ריבוע משקל (Parameter = weight) ═══════════════
// המשקל שירד מהמלבן חוזר כאן — בריבוע משלו. אין טבעת: למשקל אין יעד
// ב-snapshot, וטבעת שמתמלאת בלי יעד היא קישוט שמעמיד פנים שהוא מדד. במקומה
// רקע ה-accessory של המערכת, שנותן לריבוע צורה מוגדרת.
//
// הספארקליין ירד מכאן בכוונה: ב-46×12pt הוא היה קשקוש בלתי קריא, ושלושה
// רכיבים זעירים שנלחמים על 72pt הם מה שגרם לריבוע להיראות חיוור ליד הטבעת.
// שלוש שורות במקום ארבע → כל אחת גדלה, והמבנה נהיה זהה לטבעת (תווית, מספר
// ראשי, ערך משני). המגמה לא אבדה — ▾0.7 *הוא* השינוי השבועי במספרים,
// והעקומה המלאה חיה בווידג'ט מסך הבית.
function buildWeightCircular(w, s) {
    w.addAccessoryWidgetBackground = true;
    const wt = s && s.weight;
    w.addSpacer();
    if (!wt) {
        const t = centeredText(w, '—');
        t.font = Font.blackRoundedSystemFont(20); t.textColor = w_(A.mid);
        const m = centeredText(w, 'אין שקילות');
        m.font = Font.mediumSystemFont(8.5); m.textColor = w_(A.soft); m.lineLimit = 1;
        w.addSpacer();
        return;
    }
    const lbl = centeredText(w, 'משקל');
    lbl.font = Font.semiboldSystemFont(8.5); lbl.textColor = w_(A.soft); lbl.lineLimit = 1;

    const v = centeredText(w, String(wt.current));
    v.font = Font.blackRoundedSystemFont(21); v.textColor = w_(A.full);
    v.lineLimit = 1; v.minimumScaleFactor = 0.5;

    const d = centeredText(w, deltaText(wt.weekDelta));
    d.font = Font.heavyRoundedSystemFont(10); d.textColor = w_(A.mid); d.lineLimit = 1;
    w.addSpacer();
}

// גרסת מלבן של המשקל — למי שמעדיף לתת לו את הרוחב המלא במקום לתזונה.
function buildWeightRectangular(w, s) {
    const wt = s && s.weight;
    w.addSpacer();
    if (!wt) {
        const t = w.addText('אין שקילות');
        t.font = Font.semiboldSystemFont(11); t.textColor = w_(A.mid);
        w.addSpacer();
        return;
    }
    const r1 = w.addStack();
    r1.layoutHorizontally(); r1.bottomAlignContent(); r1.spacing = 3;
    r1.addSpacer();
    const u = r1.addText('ק"ג');
    u.font = Font.semiboldSystemFont(10); u.textColor = w_(A.soft);
    const v = r1.addText(String(wt.current));
    v.font = Font.blackRoundedSystemFont(20); v.textColor = w_(A.full);
    v.lineLimit = 1; v.minimumScaleFactor = 0.7;

    if ((wt.points || []).length >= 2) {
        w.addSpacer(3);
        const r2 = w.addStack();
        r2.layoutHorizontally();
        const im = r2.addImage(sparkline(wt.points, 330, 60));
        im.imageSize = new Size(110, 20);
        r2.addSpacer();
    }

    w.addSpacer(3);
    const r3 = w.addStack();
    r3.layoutHorizontally(); r3.spacing = 4; r3.centerAlignContent();
    r3.addSpacer();
    const lbl = r3.addText('מגמה שבועית');       // LTR: נוסף ראשון = שמאל
    lbl.font = Font.mediumSystemFont(8.5); lbl.textColor = w_(A.dim);
    const d = r3.addText(deltaText(wt.weekDelta));
    d.font = Font.heavyRoundedSystemFont(10); d.textColor = w_(A.soft);
    w.addSpacer();
}

// ═══════════════ העיצוב החדש ═══════════════
// אותו מידע, אותן מסגרות. ההיררכיה עדיין ב-alpha ובגודל בלבד (vibrancy).
function buildRectangularNew(w, s) {
    const n = s.nutrition || {};
    const target = n.kcalTarget || 0, kcal = n.calories || 0;
    const put = (st, str, font, a) => {
        const t = st.addText(str);
        t.font = font; t.textColor = w_(a); t.lineLimit = 1; t.minimumScaleFactor = 0.7;
    };
    w.addSpacer();
    const top = w.addStack();
    top.layoutHorizontally(); top.bottomAlignContent();
    if (isStale(s.generated)) put(top, fmtTime(s.generated), Font.mediumSystemFont(9), A.soft);
    top.addSpacer();
    put(top, 'קק"ל', Font.semiboldSystemFont(11), A.full);
    top.addSpacer(4);
    put(top, fmtNum(kcal), Font.boldRoundedSystemFont(19), A.full);
    if (target > 0) put(top, '/' + fmtNum(target), Font.semiboldRoundedSystemFont(12), A.mid);
    w.addSpacer(2);
    addBar(w, target > 0 ? Math.min(1, kcal / target) : 0, 6);
    w.addSpacer(3);
    const row = w.addStack();
    row.layoutHorizontally();
    [['שומן', n.fat, n.fatTarget], ['פחמימה', n.carbs, n.carbsTarget], ['חלבון', n.protein, n.proteinTarget]]
        .forEach((m, i) => {                     // LTR: ראשון = שמאל
            if (i) row.addSpacer();
            const c = row.addStack();
            c.layoutVertically();
            // רוחב קבוע לפי התוכן: עמודות גמישות היו מקבלות שליש שווה, ו-"168/170" נחתך
            const chars = String(Math.round(m[1] || 0)).length, tch = m[2] > 0 ? 1 + String(Math.round(m[2])).length : 0;
            c.size = new Size(Math.max(38, Math.ceil(2 + 8 * chars + 6.3 * tch)), 0);
            const l = c.addStack(); l.layoutHorizontally(); l.addSpacer();
            put(l, m[0], Font.mediumSystemFont(10.5), 0.85);
            const v = c.addStack(); v.layoutHorizontally(); v.bottomAlignContent(); v.addSpacer();
            put(v, String(Math.round(m[1] || 0)), Font.boldRoundedSystemFont(13), A.full);
            if (m[2] > 0) put(v, '/' + Math.round(m[2]), Font.semiboldRoundedSystemFont(10), A.mid);
        });
    w.addSpacer();
}
function circularImageNew(pct, big, lbl, SZ) {
    return discImage(SZ, (ctx, S) => {
        const LW = Math.round(S * 0.11), R = (S - LW) / 2 - Math.round(S * 0.02);
        strokeTrack(ctx, S / 2, S / 2, R, LW, w_(0.28));
        if (pct > 0) strokeArc(ctx, S / 2, S / 2, R, LW, 360 * pct, w_(A.full));
        // "1,832" רחב ב-40% מ-"932" — בגודל אחד לשניהם הוא היה נוגע בטבעת
        discText(ctx, S, big, Font.boldRoundedSystemFont(Math.round(S * (big.length > 3 ? 0.215 : 0.27))), A.full, 0.27, 0.32);
        discText(ctx, S, lbl, Font.semiboldSystemFont(Math.round(S * (lbl.length > 6 ? 0.1 : 0.135))), 0.85, 0.57, 0.18);
    });
}
// עיגול המשקל מצויר כתמונה באותו קנבס של הטבעת, ולא עם רקע ה-accessory של
// המערכת: במכשיר הרקע יוצא 60pt ליד טבעת של 72pt, והשורה נראית לא אחידה.
function buildWeightCircularNew(w, s) {
    const wt = s && s.weight;
    const SZ = circWidgetSize();
    const im = discImage(SZ, (ctx, S) => {
        const P = Math.round(S * 0.02);
        ctx.setFillColor(w_(0.18));
        ctx.fillEllipse(new Rect(P, P, S - 2 * P, S - 2 * P));
        if (!wt) { discText(ctx, S, 'אין שקילות', Font.semiboldSystemFont(Math.round(S * 0.12)), 0.85, 0.42, 0.18); return; }
        const cur = String(wt.current), d = wt.weekDelta || 0;
        discText(ctx, S, cur, Font.boldRoundedSystemFont(Math.round(S * (cur.length > 4 ? 0.25 : 0.31))), A.full, 0.17, 0.36);
        discText(ctx, S, d ? (d > 0 ? '+' : '\u2212') + Math.abs(d).toFixed(1) : '0.0', Font.semiboldRoundedSystemFont(Math.round(S * 0.165)), 0.9, 0.51, 0.2);
        discText(ctx, S, 'ק"ג', Font.semiboldSystemFont(Math.round(S * 0.13)), 0.85, 0.69, 0.18);
    });
    w.addSpacer();
    const row = w.addStack();
    row.layoutHorizontally(); row.addSpacer();
    row.addImage(im).imageSize = new Size(SZ, SZ);
    row.addSpacer();
    w.addSpacer();
}
function discImage(SZ, draw) {
    const S = SZ * 6;                            // ראה circularImage: הקטנה תמיד חדה
    const ctx = new DrawContext();
    ctx.size = new Size(S, S); ctx.opaque = false; ctx.respectScreenScale = false;
    ctx.setTextAlignedCenter();
    draw(ctx, S);
    return ctx.getImage();
}
function discText(ctx, S, str, font, alpha, y, h) {
    ctx.setFont(font); ctx.setTextColor(w_(alpha));
    ctx.drawTextInRect(str, new Rect(0, S * y, S, S * h));
}

// ═══════════════ פריסה 3: שורה מעל השעון ═══════════════
// שורה אחת, ללא אייקון (כלל הפרויקט: בלי אייקונים דקורטיביים) וללא צבע.
function buildInline(w, s) {
    let txt = 'GYMPRO — ' + (netFail ? 'אין חיבור' : 'אין נתונים');
    if (s) {
        const n = s.nutrition || {};
        const target = n.kcalTarget || 0;
        const parts = [];
        parts.push(target > 0
            ? (n.calories <= target ? 'נותרו ' : 'מעל ') + fmtNum(Math.abs(target - (n.calories || 0))) + ' קק"ל'
            : fmtNum(n.calories) + ' קק"ל');
        if (n.protein) parts.push(Math.round(n.protein) + ' חלבון');
        if (s.weight) parts.push(s.weight.current + ' ק"ג');
        txt = parts.join(' · ');
    }
    w.addText(txt);   // ב-inline iOS קובע פונט וצבע — אין טעם להגדיר
}

// ═══════════════ עזרים ═══════════════

// גודל ווידג'ט accessoryCircular (נקודות). 72 ברוב המכשירים, 76 בגדולים.
// אם התמונה גדולה מהמסגרת iOS גוזר אותה למעגל — לכן הטבעת מוזחת פנימה בקנבס.
function circWidgetSize() {
    const sz = Device.screenSize();
    return Math.min(sz.width, sz.height) >= 428 ? 76 : 72;
}

// טבעת + טקסט בתמונה אחת. Path ב-Scriptable חסר addArc, ו-strokePath משאיר
// קצוות חדים — לכן הקשת מצוירת כשרשרת עיגולים מלאים בצפיפות (קצוות עגולים
// "בחינם").
//
// 🔴 הקנבס חייב להיות K פעמים גודל התצוגה, לא 1:1 מול פיקסלי המסך.
// קנבס 228px לווידג'ט 76pt במסך @3x הוא בדיוק 228 פיקסלים — יחס 1:1 — אבל
// כל היסט תת-פיקסלי במרכוז מכריח את iOS לדגום מחדש, והדגימה־מחדש בקנה מידה
// ~1:1 מטשטשת. קנבס גדול פי 6 יורד תמיד *כלפי מטה*, והקטנה עם אנטי-אליאסינג
// יוצאת חדה בכל היסט. כל המידות יחסיות ל-S כדי שהפרופורציות יישמרו.
function circularImage(pct, big, lbl, SZ) {
    const K = 6;                        // מכפיל הקנבס מעל גודל התצוגה
    const S = SZ * K;
    const LW = Math.round(S * 0.070);
    const R = (S - LW) / 2 - Math.round(S * 0.020);
    const ctx = new DrawContext();
    ctx.size = new Size(S, S); ctx.opaque = false; ctx.respectScreenScale = false;

    strokeTrack(ctx, S / 2, S / 2, R, LW, w_(A.track));
    if (pct > 0) strokeArc(ctx, S / 2, S / 2, R, LW, 360 * pct, w_(A.full));

    ctx.setTextAlignedCenter();
    ctx.setFont(Font.blackRoundedSystemFont(Math.round(S * 0.235)));
    ctx.setTextColor(w_(A.full));
    ctx.drawTextInRect(big, new Rect(S * 0.06, S * 0.285, S * 0.88, S * 0.30));
    ctx.setFont(Font.semiboldSystemFont(Math.round(S * 0.105)));
    ctx.setTextColor(w_(A.soft));
    ctx.drawTextInRect(lbl, new Rect(S * 0.06, S * 0.590, S * 0.88, S * 0.15));

    return ctx.getImage();
}
// המסלול המלא הוא קו אחד ולא strokeArc: שם עיגולים שקופים חופפים ומצטברים
// ללבן כמעט מלא, והטבעת נראית מלאה בכל אחוז.
function strokeTrack(ctx, cx, cy, r, width, color) {
    const p = new Path();
    p.addEllipse(new Rect(cx - r, cy - r, 2 * r, 2 * r));
    ctx.addPath(p);
    ctx.setStrokeColor(color); ctx.setLineWidth(width);
    ctx.strokePath();
}
function strokeArc(ctx, cx, cy, r, width, sweepDeg, color) {
    ctx.setFillColor(color);
    const STEP = 1.2;                       // צפוף מספיק כדי שהעיגולים ייראו כקו רציף
    for (let a = 0; a <= sweepDeg; a += STEP) {
        const rad = (a - 90) * Math.PI / 180;   // 0° = השעה 12, בכיוון השעון
        const x = cx + r * Math.cos(rad), y = cy + r * Math.sin(rad);
        ctx.fillEllipse(new Rect(x - width / 2, y - width / 2, width, width));
    }
}

// פס התקדמות מ-stacks: ה-track ברוחב גמיש (Size עם 0) נמתח לכל רוחב הווידג'ט
// בכל מכשיר; רק אורך המילוי מחושב מהערכת רוחב (אי-דיוק זניח). המילוי מעוגן ימין (RTL).
function addBar(w, pct, H = 5) {
    const estW = rectWidgetWidth();
    const track = w.addStack();
    track.size = new Size(0, H);
    track.cornerRadius = H / 2;
    track.backgroundColor = w_(A.track);
    track.layoutHorizontally();
    track.addSpacer();                      // מעגן את המילוי לקצה הימני
    if (pct > 0) {
        const fill = track.addStack();
        fill.size = new Size(Math.max(H, Math.round(estW * pct)), H);
        fill.cornerRadius = H / 2;
        fill.backgroundColor = w_(A.full);
    }
}

// רוחב ווידג'ט accessoryRectangular (נקודות) — משמש למילוי הפס בלבד; ה-track
// עצמו גמיש. נמדד מצילום מסך: 160pt במסך 440pt — כלומר iOS מקצה רוחב כמעט
// קבוע, לא פרופורציה. הנוסחה הקודמת (sw*0.41 → 175) ניפחה את המילוי ב-9%
// והפס נראה מלא ב-80% אמיתיים. עדיף לזלוג כלפי מטה: מילוי חסר קורא "עוד לא
// סיימת", מילוי עודף משקר "סיימת".
function rectWidgetWidth() {
    const sz = Device.screenSize();
    const sw = Math.min(sz.width, sz.height);
    const map = { 440: 160, 430: 160, 428: 160, 414: 160, 402: 158, 393: 158, 390: 158, 375: 157, 360: 157, 320: 141 };
    return map[sw] || Math.max(141, Math.min(160, Math.round(sw * 0.37)));
}

// ספארקליין מונוכרומטי — קו במגמה + נקודת קצה מלאה. ציר הזמן מימין לשמאל
// (RTL): הנקודה הישנה מימין, העדכנית משמאל. מצויר ב-3x ומוצג מוקטן.
function sparkline(points, W, H) {
    const ctx = new DrawContext();
    ctx.size = new Size(W, H); ctx.opaque = false; ctx.respectScreenScale = false;
    if (points.length >= 2) {
        const min = Math.min(...points), max = Math.max(...points);
        const span = (max - min) || 1;
        const PAD = Math.round(H * 0.2);
        const x = i => PAD + (W - 2 * PAD) * (i / (points.length - 1));
        const y = v => PAD + (H - 2 * PAD) * (1 - (v - min) / span);
        // ציר הזמן משמאל לימין — כלל אוניברסלי לגרפים

        const line = new Path();
        points.forEach((v, i) => {
            const pt = new Point(x(i), y(v));
            i === 0 ? line.move(pt) : line.addLine(pt);
        });
        ctx.addPath(line);
        ctx.setStrokeColor(w_(A.mid));
        ctx.setLineWidth(Math.max(2, H * 0.11));
        ctx.strokePath();

        const r = Math.max(2.5, H * 0.1);
        ctx.setFillColor(w_(A.full));
        ctx.fillEllipse(new Rect(x(points.length - 1) - r, y(points[points.length - 1]) - r, r * 2, r * 2));
    }
    return ctx.getImage();
}

function deltaText(d) { return (d > 0 ? '▴' : d < 0 ? '▾' : '·') + Math.abs(d || 0).toFixed(1); }

// "145/170P" — ערך מלא, יעד עמום, אות המאקרו. אותו תחביר "ערך / יעד" של
// שורת הקלוריות, כדי שהווידג'ט יקרא כסיפור אחד. בלי יעד מוגדר — רק הערך.
function addMacro(stack, tag, val, target) {
    const st = stack.addStack();
    st.layoutHorizontally(); st.spacing = 1; st.bottomAlignContent();
    const v = st.addText(String(Math.round(val || 0)));
    v.font = Font.boldRoundedSystemFont(10); v.textColor = w_(A.mid);
    v.lineLimit = 1; v.minimumScaleFactor = 0.8;
    if (target > 0) {
        const t = st.addText('/' + Math.round(target));
        t.font = Font.mediumRoundedSystemFont(8); t.textColor = w_(A.dim);
        t.lineLimit = 1; t.minimumScaleFactor = 0.8;
    }
    const g = st.addText(tag);
    g.font = Font.blackSystemFont(8); g.textColor = w_(A.dim);
}

function centeredText(w, str) {
    const row = w.addStack();
    row.layoutHorizontally();
    row.addSpacer();
    const t = row.addText(str);
    row.addSpacer();
    return t;
}

// ═══════════════ מטמון מקומי + גבול היום ═══════════════

// המטמון יושב ב-libraryDirectory (מוסתר מהמשתמש, שורד הפעלות) ומשותף לשני
// הווידג'טים — מסך הבית ומסך הנעילה. משיכה מוצלחת של אחד מהם מרעננת לשניהם.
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

// "ישן" = עברו STALE_HOURS, או שה-snapshot כלל לא מהיום (גם אם נדחף ב-23:50
// והשעה עכשיו 00:30 — הוא של אתמול, וזה מה שחשוב).
function isStale(iso) {
    if (!iso) return true;
    if (!isSameDay(iso, new Date())) return true;
    return (Date.now() - new Date(iso).getTime()) > STALE_HOURS * 3600000;
}
function fmtNum(v) { return (Math.round(v || 0)).toLocaleString('he-IL'); }
function fmtTime(iso) {
    const d = iso ? new Date(iso) : new Date();
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}
