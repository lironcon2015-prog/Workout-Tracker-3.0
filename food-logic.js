/**
 * GymPro Elite — Food Diary (יומן מזון מובנה)
 * מקור דאטה: Open Food Facts (חינמי, CORS ישיר). תיעוד מזון פנימי שמסכם כל יום
 * וכותב ל-KEY_NUTRITION_DAILY (דרך StorageManager.recomputeNutritionDay) — כך
 * כל הצינור הקיים (כרטיס בית, Composition, TDEE, AI) נדלק אוטומטית.
 *
 * עדיפות בהתנגשות: MFP מנצח — ראה recomputeNutritionDay ב-storage.js.
 */

// ── State ────────────────────────────────────────────────────────────
let _fdDate = null;           // יום היומן הנוכחי 'YYYY-MM-DD'
let _fdMeal = null;           // הארוחה שנבחרה לזרימת ההוספה
let _fdEditEntryId = null;    // עריכת רשומה קיימת (null = הוספה חדשה)
let _fdSelectedFood = null;   // המזון שנמצא בעורך המנה
let _fdSearchTimer = null;
let _fdSearchSeq = 0;         // מזהה רצף — מתעלם מתוצאות של בקשות שעבר זמנן
let _fdTab = 'recent';
let _fdFoodCache = {};        // id → food עבור הפריטים המוצגים כרגע
let _fdLastQuery = '';        // השאילתה האחרונה שהוצגה (עבור fallback של AI)
let _fdLastFoods = [];        // התוצאות שהוצגו אחרונות (כדי לשרשר מעליהן הערכת AI)
let _fdMoreFoods = [];        // תוצאות מעבר לקאפ התצוגה — נחשפות ב"הצג עוד" (v16.88)
let _fdPhotoMode = 'label';   // 'label' = ברקוד/תווית | 'meal' = הערכת מנה מצילום
let _fdMealComponents = [];   // Meal Builder — מרכיבי המנה {name, grams, per100}
let _fdMealEditId = null;     // עריכת רשומת composite קיימת
let _fdMealMode = 'log';      // מצב ה-Meal Builder: 'log' = כתיבה ליומן | 'saved' = עריכת ארוחה שמורה במאגר
let _fdMealSavedId = null;    // id הארוחה השמורה הנערכת (מצב 'saved'; null = יצירה חדשה)
let _fdMealSrcId = null;      // id ארוחה שמורה שממנה מולא ה-Builder (מצב 'log') — לעדכון דירוג שימוש
let _fdMealSaveToDb = false;  // טוגל "שמור גם במותאמים" במצב 'log'
let _fdCompPickMode = false;  // מצב "בחירת מרכיב מהמאגר" — בחירה בחיפוש מוסיפה כמרכיב במקום לפתוח עורך
let _fdEditCustomFoodId = null;  // עריכת מזון קיים במאגר (null = יצירת מזון מותאם חדש)
let _fdEditCustomFoodSrc = null; // המקור המקורי של המזון הנערך ('custom'/'gemini'/'off') — נשמר בעריכה
let _fdReturnToPortion = false;  // עורך המזון נפתח מתוך עורך המנה — חזרה אליו אחרי שמירה
let _fdReturnEntryId = null;     // רשומת היומן שהייתה פתוחה בעורך המנה (אם הייתה)

// ── Utils ────────────────────────────────────────────────────────────
function _fdNowTime() { const d = new Date(), p = x => String(x).padStart(2, '0'); return `${p(d.getHours())}:${p(d.getMinutes())}`; }
function _fdNum(v) { const n = Number(v); return isFinite(n) ? n : null; }
function _fdR(v) { const n = Number(v); return isFinite(n) ? Math.round(n * 10) / 10 : 0; }
// _fdRn — כמו _fdR אבל **משמר "חסר"**: ערך שאינו מספר מחזיר undefined ולא 0.
// קריטי לסיבים: רוב המקורות והרשומות ההיסטוריות פשוט לא נושאים את השדה, ואפס
// כברירת מחדל היה מציג "יש 0 גרם סיבים" במקום "לא ידוע" (באג ה-00:00 של השינה,
// בתחפושת אחרת). אפס אמיתי (שמן זית) עובר כאן כ-0 לגיטימי ונספר ככיסוי מלא.
function _fdRn(v) { if (v == null || v === '') return undefined; const n = Number(v); return isFinite(n) ? Math.round(n * 10) / 10 : undefined; }
// _fdFbOf — ערך הסיבים של אובייקט (per100 / רשומה), או undefined כשאין. שדה יחיד: fb.
function _fdFbOf(o) { return o && o.fb != null && isFinite(o.fb) ? Number(o.fb) : undefined; }
// בדיקת התאמה בין קלוריות מוצהרות לחישוב מאקרו (Atwater: חלבון/פחמימה=4, שומן=9)
// מחזיר null אם אין סטייה משמעותית, או יחס הסטייה (0–1+) אם יש
function _fdKcalMismatch(kcal, p, c, f) {
    const calc = p * 4 + c * 4 + f * 9;
    if (kcal < 30 || calc < 30) return null;   // רף מוחלט — מונע רעש מעיגול בכמויות/ערכים זעירים
    const ratio = Math.abs(kcal - calc) / Math.max(kcal, calc);
    return ratio > 0.15 ? ratio : null;
}
function _fdEsc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
const _FD_DEFAULT_MEALS = ['בוקר', 'צהריים', 'ערב', 'נשנוש'];
const _FD_MEAL_ICONS = { 'בוקר': 'wb_twilight', 'צהריים': 'lunch_dining', 'ערב': 'dinner_dining', 'נשנוש': 'cookie' };
// גוון אקצנט עדין (saturation נמוך) לכל ארוחת ברירת מחדל — לאבחנה ויזואלית. ארוחה מותאמת → var(--accent).
const _FD_MEAL_ACCENT = { 'בוקר': '#E0A93A', 'צהריים': '#5CC48A', 'ערב': '#6E84E0', 'נשנוש': '#B06EE0' };
function _fdMealIcon(m) { return _FD_MEAL_ICONS[m] || 'restaurant'; }
function _fdMealLabels() { return (getAnalyticsPrefs().mealLabels && getAnalyticsPrefs().mealLabels.length) ? getAnalyticsPrefs().mealLabels.slice() : _FD_DEFAULT_MEALS.slice(); }

// שורת צ'יפים של ארוחות — לארוחות מותאמות (לא ברירת מחדל) מתווסף × למחיקה
function _fdMealChipsHTML(curMeal) {
    const meals = _fdMealLabels();
    if (curMeal && meals.indexOf(curMeal) < 0) meals.push(curMeal);
    return meals.map(m => {
        const x = _FD_DEFAULT_MEALS.indexOf(m) < 0
            ? `<span class="fd-chip-x" onclick="event.stopPropagation();fdDeleteMeal(this)">×</span>` : '';
        return `<button class="fd-chip ${m === curMeal ? 'active' : ''}" data-meal="${_fdEsc(m)}" onclick="_fdPickMeal(this)">${_fdEsc(m)}${x}</button>`;
    }).join('') + `<button class="fd-chip fd-chip--add" onclick="_fdShowMealNamePrompt()">+</button>`;
}

// מחיקת ארוחה מותאמת מרשימת הארוחות (לא מוחק רשומות קיימות).
// el = הכפתור/× עצמו (data-meal), או צאצא של אלמנט עם data-meal (צ'יפ/כותרת ארוחה).
function fdDeleteMeal(el) {
    const host = (el.dataset && el.dataset.meal) ? el : el.closest('[data-meal]');
    const name = host ? host.dataset.meal : null;
    if (!name || _FD_DEFAULT_MEALS.indexOf(name) >= 0) return;
    showConfirm(`למחוק את הארוחה "${name}" מהרשימה? (רשומות קיימות יישמרו)`, () => {
        const prefs = getAnalyticsPrefs();
        prefs.mealLabels = (prefs.mealLabels || _FD_DEFAULT_MEALS.slice()).filter(m => m !== name);
        saveAnalyticsPrefs(prefs);
        if (_fdMeal === name) _fdMeal = _fdMealLabels()[0];
        document.querySelectorAll('.fd-meal-chips').forEach(w => { w.innerHTML = _fdMealChipsHTML(_fdMeal); });
        if (typeof fdRender === 'function') fdRender();
        haptic('light');
    });
}

// פירוק גודל מנה (גרם) משדות OFF: serving_quantity מספרי, או "30 g" מתוך serving_size
function _fdParseServingGrams(qty, sizeStr) {
    const q = _fdNum(qty);
    if (q && q > 0) return q;
    const m = String(sizeStr || '').match(/([\d.]+)\s*(g|גרם|ml|מ"ל|מל)/i);
    if (m) { const n = parseFloat(m[1]); if (isFinite(n) && n > 0) return n; }
    return null;
}

// ── מיפוי מוצר OFF → אובייקט מזון מנורמל ─────────────────────────────
// OFFMAP-START — נטען כבלוק ע"י test/off-map.test.js (מקור אמת אחד)
// OFF הוא ויקי: רשומות רבות חלקיות. שלושה חורים הפילו בשקט מוצרים שכן קיימים,
// בעיקר חטיפי/משקאות חלבון — הקטגוריה שנופלת בכל השלושה:
//   1. שם — קיים לעיתים רק באנגלית/גנרי, לא ב-product_name_he/product_name.
//   2. ערכים — נרשמים לפי **מנה** (nutrition_data_per: serving) ולא ל-100 גרם.
//   3. רשומה בלי ערכים כלל — הוחזר null, וגם השם האמיתי נזרק.
// סדר השמות: עברית → ראשי → גנרי → מקוצר → אנגלי. הראשון שאינו ריק מנצח.
function _offName(p) {
    const cand = [p.product_name_he, p.product_name, p.generic_name_he, p.generic_name,
                  p.abbreviated_product_name, p.product_name_en, p.generic_name_en];
    for (const c of cand) { const v = String(c || '').trim(); if (v) return v; }
    return '';
}

// ערכים ל-100 גרם משדות OFF. קודם שדות _100g; אם אין שם קלוריות — שדות _serving
// מוכפלים ב-100/גודל המנה. בלי גודל מנה בגרמים אין המרה — ולא מנחשים.
// מחזיר null כשאין קלוריות בשום צורה (רשומה בלי ערכים).
function _offPer100(n, servingGrams) {
    const kJ = v => (v == null ? null : v / 4.184);
    let kcal = _fdNum(n['energy-kcal_100g']);
    if (kcal == null) kcal = kJ(_fdNum(n['energy_100g']));
    if (kcal != null) {
        return { kcal: Math.round(kcal), p: _fdR(n.proteins_100g), c: _fdR(n.carbohydrates_100g),
                 f: _fdR(n.fat_100g), fb: _fdRn(n.fiber_100g) };
    }
    if (!servingGrams || servingGrams <= 0) return null;
    let sKcal = _fdNum(n['energy-kcal_serving']);
    if (sKcal == null) sKcal = kJ(_fdNum(n['energy_serving']));
    if (sKcal == null) return null;
    const f = 100 / servingGrams;
    const sc = v => { const x = _fdNum(v); return x == null ? undefined : _fdR(x * f); };
    return { kcal: Math.round(sKcal * f), p: sc(n.proteins_serving), c: sc(n.carbohydrates_serving),
             f: sc(n.fat_serving), fb: sc(n.fiber_serving) };
}

// allowPartial: להחזיר גם רשומה שיש לה שם אך אין ערכים, מסומנת partial:true —
// כדי שנתיב ה-OCR יבנה את המזון בשם האמיתי במקום "מזון מהתמונה".
// חיפוש קורא בלי הדגל (רשומה בלי ערכים חסרת תועלת ברשימת תוצאות).
function _offToFood(p, allowPartial) {
    if (!p) return null;
    const name = _offName(p);
    if (!name) return null;
    const grams = _fdParseServingGrams(p.serving_quantity, p.serving_size);
    const per100 = _offPer100(p.nutriments || {}, grams);
    if (!per100 && !allowPartial) return null;
    const servings = [{ label: '100 גרם', grams: 100 }];
    if (grams) servings.unshift({ label: `מנה (${grams} ג')`, grams });
    const food = {
        id: p.code ? 'off:' + p.code : 'off:' + name.replace(/[^\wא-ת]/g, '_'),
        name,
        brand: String(p.brands || '').split(',')[0].trim(),
        barcode: p.code || null,
        source: 'off',
        per100: per100 || { kcal: 0, p: 0, c: 0, f: 0 },
        servings
    };
    if (!per100) food.partial = true;
    return food;
}
// OFFMAP-END

// ── מאגר חומרי גלם ישראלי מובנה (offline) ────────────────────────────
// fb = סיבים תזונתיים (ג'/100ג'), USDA SR Legacy — אותו מקור שממנו נבנו k/p/c/f.
// אפס בבשר/דגים/חלב/שמן הוא אפס אמיתי (אין בהם סיבים), ולכן נספר ככיסוי מלא
// ולא כ"חסר" — זו ההבחנה שכל מנגנון הסיבים בנוי עליה.
// Open Food Facts הוא מאגר מוצרים ארוזים — חסרים בו חומרי גלם בסיסיים.
// ערכים ל-100 גרם (חלק אכיל). s = מנה נפוצה אופציונלית (יחידה/כוס).
// FDBASIC-START — נטען ב-test/free-text-match.test.js (אל תסיר את הסמנים)
const _BASIC_RAW = [
    // עוף / בשר / דגים (נא, חלק אכיל)
    { n: 'חזה עוף', k: 120, p: 23, c: 0, f: 2.6, fb: 0 },
    { n: 'שוקיים עוף', k: 172, p: 18, c: 0, f: 10.5, fb: 0 },
    { n: 'כרעיים עוף', k: 177, p: 18, c: 0, f: 11, fb: 0 },
    { n: 'שניצל עוף (נא)', k: 120, p: 23, c: 0, f: 2.6, fb: 0 },
    { n: 'חזה הודו', k: 115, p: 24, c: 0, f: 1.7, fb: 0 },
    { n: 'הודו טחון', k: 150, p: 21, c: 0, f: 7, fb: 0 },
    { n: 'בשר בקר טחון 5%', k: 137, p: 21, c: 0, f: 5, fb: 0 },
    { n: 'בשר בקר טחון 15%', k: 215, p: 18, c: 0, f: 15, fb: 0 },
    { n: 'אנטריקוט בקר', k: 250, p: 19, c: 0, f: 19, fb: 0 },
    { n: 'סלמון', k: 208, p: 20, c: 0, f: 13, fb: 0 },
    { n: 'טונה (טרי)', k: 130, p: 28, c: 0, f: 1, fb: 0 },
    { n: 'טונה בשימור במים', k: 116, p: 26, c: 0, f: 1, fb: 0 },
    { n: 'ביצה', k: 143, p: 13, c: 1.1, f: 9.5, fb: 0, s: [{ label: 'ביצה (M, 50 ג\')', grams: 50 }] },
    { n: 'חלבון ביצה', k: 52, p: 11, c: 0.7, f: 0.2, fb: 0, s: [{ label: 'חלבון אחד (33 ג\')', grams: 33 }] },
    // חלב ומוצריו
    { n: 'חלב 3%', k: 60, p: 3.3, c: 4.7, f: 3, fb: 0, s: [{ label: 'כוס (240 מ"ל)', grams: 240 }] },
    { n: 'חלב 1%', k: 42, p: 3.4, c: 5, f: 1, fb: 0, s: [{ label: 'כוס (240 מ"ל)', grams: 240 }] },
    { n: 'יוגורט טבעי', k: 61, p: 3.5, c: 4.7, f: 3.3, fb: 0 },
    { n: 'גבינה לבנה 5%', k: 90, p: 10, c: 4, f: 5, fb: 0 },
    { n: 'גבינה לבנה 3%', k: 70, p: 10, c: 4, f: 3, fb: 0 },
    { n: 'קוטג\' 5%', k: 98, p: 11, c: 3, f: 5, fb: 0 },
    { n: 'גבינה צהובה', k: 350, p: 25, c: 2, f: 27, fb: 0 },
    { n: 'גבינת בולגרית 5%', k: 100, p: 13, c: 4, f: 5, fb: 0 },
    // פחמימות / דגנים (מבושל אלא אם צוין)
    { n: 'אורז לבן (מבושל)', k: 130, p: 2.7, c: 28, f: 0.3, fb: 0.4, s: [{ label: 'כוס (158 ג\')', grams: 158 }] },
    { n: 'אורז מלא (מבושל)', k: 112, p: 2.6, c: 24, f: 0.9, fb: 1.8 },
    { n: 'פסטה (מבושלת)', k: 131, p: 5, c: 25, f: 1.1, fb: 1.8 },
    { n: 'קוסקוס (מבושל)', k: 112, p: 3.8, c: 23, f: 0.2, fb: 1.4 },
    { n: 'קינואה (מבושלת)', k: 120, p: 4.4, c: 21, f: 1.9, fb: 2.8 },
    { n: 'שיבולת שועל (יבש)', k: 389, p: 17, c: 66, f: 7, fb: 10.6 },
    { n: 'תפוח אדמה (מבושל)', k: 87, p: 2, c: 20, f: 0.1, fb: 1.8 },
    { n: 'בטטה', k: 86, p: 1.6, c: 20, f: 0.1, fb: 3 },
    { n: 'לחם לבן', k: 265, p: 9, c: 49, f: 3.2, fb: 2.7, s: [{ label: 'פרוסה (28 ג\')', grams: 28 }] },
    { n: 'לחם מלא', k: 247, p: 13, c: 41, f: 3.4, fb: 6.8, s: [{ label: 'פרוסה (32 ג\')', grams: 32 }] },
    // קטניות
    { n: 'עדשים (מבושל)', k: 116, p: 9, c: 20, f: 0.4, fb: 7.9 },
    { n: 'חומוס גרגרים (מבושל)', k: 164, p: 9, c: 27, f: 2.6, fb: 7.6 },
    { n: 'שעועית לבנה (מבושל)', k: 127, p: 9, c: 23, f: 0.5, fb: 6.3 },
    { n: 'טופו', k: 76, p: 8, c: 1.9, f: 4.8, fb: 0.3 },
    { n: 'אדממה', k: 121, p: 12, c: 9, f: 5, fb: 5.2 },
    // ירקות (נא)
    { n: 'מלפפון', k: 15, p: 0.7, c: 3.6, f: 0.1, fb: 0.5 },
    { n: 'עגבנייה', k: 18, p: 0.9, c: 3.9, f: 0.2, fb: 1.2 },
    { n: 'חסה', k: 15, p: 1.4, c: 2.9, f: 0.2, fb: 1.3 },
    { n: 'גזר', k: 41, p: 0.9, c: 10, f: 0.2, fb: 2.8 },
    { n: 'בצל', k: 40, p: 1.1, c: 9, f: 0.1, fb: 1.7 },
    { n: 'פלפל אדום', k: 31, p: 1, c: 6, f: 0.3, fb: 2.1 },
    { n: 'ברוקולי', k: 34, p: 2.8, c: 7, f: 0.4, fb: 2.6 },
    { n: 'כרובית', k: 25, p: 1.9, c: 5, f: 0.3, fb: 2 },
    { n: 'קישוא', k: 17, p: 1.2, c: 3.1, f: 0.3, fb: 1 },
    { n: 'חציל', k: 25, p: 1, c: 6, f: 0.2, fb: 3 },
    { n: 'תרד', k: 23, p: 2.9, c: 3.6, f: 0.4, fb: 2.2 },
    { n: 'פטריות', k: 22, p: 3.1, c: 3.3, f: 0.3, fb: 1 },
    { n: 'אבוקדו', k: 160, p: 2, c: 9, f: 15, fb: 6.7, s: [{ label: 'חצי בינוני (100 ג\')', grams: 100 }] },
    // פירות
    { n: 'תפוח', k: 52, p: 0.3, c: 14, f: 0.2, fb: 2.4, s: [{ label: 'בינוני (180 ג\')', grams: 180 }] },
    { n: 'בננה', k: 89, p: 1.1, c: 23, f: 0.3, fb: 2.6, s: [{ label: 'בינונית (118 ג\')', grams: 118 }] },
    { n: 'תפוז', k: 47, p: 0.9, c: 12, f: 0.1, fb: 2.4 },
    { n: 'ענבים', k: 69, p: 0.7, c: 18, f: 0.2, fb: 0.9 },
    { n: 'תות', k: 32, p: 0.7, c: 7.7, f: 0.3, fb: 2 },
    { n: 'אבטיח', k: 30, p: 0.6, c: 8, f: 0.2, fb: 0.4 },
    { n: 'מלון', k: 34, p: 0.8, c: 8, f: 0.2, fb: 0.9 },
    { n: 'אגס', k: 57, p: 0.4, c: 15, f: 0.1, fb: 3.1 },
    { n: 'תמר', k: 282, p: 2.5, c: 75, f: 0.4, fb: 8, s: [{ label: 'תמר אחד (24 ג\')', grams: 24 }] },
    // אגוזים / שמנים / ממרחים
    { n: 'שקדים', k: 579, p: 21, c: 22, f: 50, fb: 12.5 },
    { n: 'אגוזי מלך', k: 654, p: 15, c: 14, f: 65, fb: 6.7 },
    { n: 'בוטנים', k: 567, p: 26, c: 16, f: 49, fb: 8.5 },
    { n: 'חמאת בוטנים', k: 588, p: 25, c: 20, f: 50, fb: 6, s: [{ label: 'כף (16 ג\')', grams: 16 }] },
    { n: 'טחינה גולמית', k: 595, p: 17, c: 21, f: 53, fb: 9.3, s: [{ label: 'כף (15 ג\')', grams: 15 }] },
    { n: 'שמן זית', k: 884, p: 0, c: 0, f: 100, fb: 0, s: [{ label: 'כף (14 ג\')', grams: 14 }] },
    { n: 'חמאה', k: 717, p: 0.9, c: 0.1, f: 81, fb: 0, s: [{ label: 'כף (14 ג\')', grams: 14 }] },
    { n: 'דבש', k: 304, p: 0.3, c: 82, f: 0, fb: 0.2, s: [{ label: 'כף (21 ג\')', grams: 21 }] },
    { n: 'סוכר', k: 387, p: 0, c: 100, f: 0, fb: 0, s: [{ label: 'כפית (4 ג\')', grams: 4 }] }
];
const BASIC_FOODS = _BASIC_RAW.map((x, i) => ({
    id: 'basic:' + i,
    name: x.n, brand: 'חומר גלם', barcode: null, source: 'basic',
    per100: { kcal: x.k, p: x.p, c: x.c, f: x.f, fb: x.fb },
    servings: (x.s || []).concat([{ label: '100 גרם', grams: 100 }])
}));
// FDBASIC-END

// FDSCORE-START — נטען ב-test/free-text-match.test.js (אל תסיר את הסמנים)
// נרמול לחיפוש — trim + הסרת ניקוד/טעמים עבריים
function _fdNorm(s) { return String(s || '').trim().replace(/[֑-ׇ]/g, ''); }

// ─── דירוג רלוונטיות (v16.88) ────────────────────────────────────────
// פירוק שם למילים — לזיהוי התאמת מילה-שלמה מול substring ("חלב" ≠ "חלבון")
function _fdWords(s) { return _fdNorm(s).toLowerCase().split(/[^\w֐-׿%.]+/).filter(Boolean); }

// ציון התאמה בין טקסט (שם+מותג) לשאילתה. 0 = לא רלוונטי (מוסתר).
// סמנטיקת AND: ריבוי מילים דורש את כולן. ≥50 = התאמה מלאה ("חזקה"),
// 0<ציון<50 = התאמה חלקית ("חלשה") שמוצגת רק מאחורי "הצג עוד".
function _fdScore(text, q) {
    const n = _fdNorm(text).toLowerCase();
    const s = _fdNorm(q).toLowerCase();
    if (!n || !s) return 0;
    if (n === s) return 100;                                   // זהות מלאה
    const qToks = s.split(/\s+/).filter(t => t.length >= 2);
    if (!qToks.length) return n.indexOf(s) >= 0 ? 50 : 0;      // שאילתת תו-בודד
    const nWords = _fdWords(n);
    const wordHits   = qToks.filter(t => nWords.some(w => w === t)).length;
    const prefixHits = qToks.filter(t => nWords.some(w => w.indexOf(t) === 0)).length;
    const subHits    = qToks.filter(t => n.indexOf(t) >= 0).length;
    let score = 0;
    // מילים שלמות גוברות תמיד על תחיליות — "חלב" חייב להעדיף "חלב 3%" על "חלבון ביצה"
    if (wordHits === qToks.length) score = 85 + (n.indexOf(s) === 0 ? 5 : 0); // כל הטוקנים כמילים שלמות
    else if (n.indexOf(s) === 0) score = 75;                   // הטקסט מתחיל בשאילתה (הקלדה הדרגתית)
    else if (prefixHits === qToks.length) score = 70;          // כל הטוקנים כתחיליות מילים
    else if (n.indexOf(s) >= 0) score = 60;                    // השאילתה המלאה כרצף בטקסט
    else if (subHits === qToks.length) score = 50;             // כל הטוקנים כ-substring
    else if (subHits > 0) score = Math.round(10 * subHits / qToks.length); // חלקי — חלש
    if (!score) return 0;
    // בונוס קטן לשם קצר (התאמה ממוקדת) — שובר שוויון בתוך אותה דרגה
    return score + Math.max(0, 5 - Math.min(5, Math.floor(n.length / 12)));
}

// FDSCORE-END

// ציון לאובייקט מזון — שם + מותג (מותג נכלל כדי ש"קוטג' תנובה" ימצא לפי המותג)
function _fdFoodScore(f, q) { return _fdScore((f.name || '') + ' ' + (f.brand || ''), q); }

function _fdDedup(list) {
    const seen = {}, out = [];
    list.forEach(f => { if (f && !seen[f.id]) { seen[f.id] = 1; out.push(f); } });
    return out;
}

// ── Open Food Facts: חיפוש + ברקוד ───────────────────────────────────
const _OFF_FIELDS = 'code,product_name,product_name_he,product_name_en,generic_name,generic_name_he,' +
    'generic_name_en,abbreviated_product_name,brands,nutriments,serving_size,serving_quantity';

// fetch עם timeout (AbortController) — מונע תקיעה שנראית כמו כשל
function _fdFetch(url, ms) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms || 12000);
    return fetch(url, { signal: ctrl.signal, headers: { 'Accept': 'application/json' } })
        .finally(() => clearTimeout(t));
}

// חיפוש מאוחד: Open Food Facts (מוצרים ארוזים) + USDA (חומרי גלם/גנרי, אם הוגדר מפתח),
// במקביל. מחזיר רשימה ממוזגת; זורק רק אם כל המקורות נכשלו וגם אין תוצאות.
// חיפוש מאוחד: צמ"ת (גנרי עברי רשמי) + Open Food Facts (מוצרים ארוזים) +
// USDA (אם הוגדר מפתח), במקביל. מחזיר רשימה ממוזגת; זורק רק אם כל המקורות נכשלו וגם אין תוצאות.
async function searchFoods(q) {
    const [tzRes, offRes, usdaRes] = await Promise.allSettled([searchTzameret(q), _searchOFF(q), searchUSDA(q)]);
    const tz   = tzRes.status   === 'fulfilled' ? tzRes.value   : [];
    const off  = offRes.status  === 'fulfilled' ? offRes.value  : [];
    const usda = usdaRes.status === 'fulfilled' ? usdaRes.value : [];
    // צמ"ת בראש (גנרי עברי מדויק), אחריו OFF (ארוזים), אחריו USDA
    const merged = _fdDedup(tz.concat(off).concat(usda));
    if (merged.length) return merged;
    // כולם ריקים: זרוק רק אם המקורות שניסו נכשלו (לא סתם 0 תוצאות)
    if (offRes.status === 'rejected' && tzRes.status === 'rejected' && (usdaRes.status === 'rejected' || !StorageManager.getUsdaKey())) {
        throw (offRes.reason || tzRes.reason || new Error('SEARCH_FAILED'));
    }
    return [];
}

// ── צמ"ת (מאגר משרד הבריאות) — מקור גנרי עברי דרך CKAN data.gov.il ──
// טבלת המזונות, ערכים per-100g. מקור רשמי פתוח; cache ל-KEY_FOOD_DB → offline בפעם הבאה.
const _TZ_RESOURCE = 'c3cb0630-0650-46c1-a068-82d575c094b2';
// _tzFiber — הבקשה לצמ"ת אינה מגבילה fields, ולכן **כל** עמודות הטבלה חוזרות
// ברשומה. שם עמודת הסיבים אינו מתועד ואינו יציב בין גרסאות הטבלה, ולכן במקום
// לנחש שם אחד סורקים את הרשומה אחר מפתח שנראה כמו סיבים. תת-קטגוריות (מסיס/
// בלתי-מסיס) מוחרגות — הן אינן הסך הכולל. מפתח עם "total"/"dietary" מועדף.
const _TZ_FIB_KEY  = /fib(er|re)|סיב/i;
const _TZ_FIB_SKIP = /soluble|insoluble|מסיס/i;
let _tzFibLogged = false;
function _tzFiber(r) {
    const keys = Object.keys(r || {}).filter(k => _TZ_FIB_KEY.test(k) && !_TZ_FIB_SKIP.test(k));
    if (!keys.length) {
        // עזר איתור חד-פעמי: אם הטבלה תשנה שוב שמות, העמודות הזמינות יודפסו פעם אחת
        if (!_tzFibLogged) { _tzFibLogged = true; console.debug('[tzameret] לא נמצאה עמודת סיבים. עמודות:', Object.keys(r || {}).join(', ')); }
        return undefined;
    }
    keys.sort((a, b) => (/total|dietary|תזונתי/i.test(b) ? 1 : 0) - (/total|dietary|תזונתי/i.test(a) ? 1 : 0));
    for (const k of keys) { const v = _fdRn(r[k]); if (v != null) return v; }
    return undefined;
}

function _tzToFood(r) {
    if (!r) return null;
    const name = String(r.shmmitzrach || '').trim();   // שם המזון בעברית
    const kcal = Number(r.food_energy);
    if (!name || !isFinite(kcal)) return null;
    return {
        id: 'tz:' + (r.smlmitzrach || r._id || name),
        name, brand: 'צמ"ת', barcode: null, source: 'tzameret',
        per100: { kcal: Math.round(kcal), p: _fdR(r.protein), c: _fdR(r.carbohydrates), f: _fdR(r.total_fat),
                  fb: _tzFiber(r) },
        servings: [{ label: '100 גרם', grams: 100 }]
    };
}

// lookupTzameret — שליפת רשומת צמ"ת בודדת לפי הקוד (smlmitzrach), להשלמת סיבים
// למזון שכבר בקאש. datastore_search תומך ב-filters על עמודה מדויקת.
async function lookupTzameret(sml) {
    const url = `https://data.gov.il/api/3/action/datastore_search?resource_id=${_TZ_RESOURCE}` +
        `&filters=${encodeURIComponent(JSON.stringify({ smlmitzrach: String(sml) }))}&limit=1`;
    const resp = await _fdFetch(url);
    if (!resp.ok) throw new Error('TZ_' + resp.status);
    const data = await resp.json();
    const rec = data && data.result && (data.result.records || [])[0];
    return rec ? _tzToFood(rec) : null;
}
async function searchTzameret(q) {
    const url = `https://data.gov.il/api/3/action/datastore_search?resource_id=${_TZ_RESOURCE}` +
        `&q=${encodeURIComponent(q)}&limit=20`;
    const resp = await _fdFetch(url);
    if (!resp.ok) throw new Error('TZ_' + resp.status);
    const data = await resp.json();
    if (!data || data.success !== true || !data.result) return [];
    return (data.result.records || []).map(_tzToFood).filter(Boolean);
}

// _searchOFF (v16.88): שני שלבים — קודם מוצרים המתויגים לישראל (ממוינים לפי
// פופולריות סריקות), ואם חזרו מעט (<5) — השלמה גלובלית (מוצרים שנמכרים בארץ
// אך לא תויגו). זורק רק אם שני השלבים נכשלו לגמרי.
async function _searchOFF(q) {
    let il = [];
    try { il = await _offQuery(q, true); } catch (e) { /* ממשיכים לשלב הגלובלי */ }
    if (il.length >= 5) return il;
    let global = [];
    try { global = await _offQuery(q, false); }
    catch (e) { if (!il.length) throw e; }
    return _fdDedup(il.concat(global));
}

// בקשה אחת ל-OFF: ה-API המודרני (search-a-licious, בנוי ל-CORS) → legacy search.pl.
// israelOnly: המודרני מסנן בתחביר Lucene בתוך q; ה-legacy בפרמטרי tagtype.
async function _offQuery(q, israelOnly) {
    const enc = encodeURIComponent(q);
    // 1) Search-a-licious. תגובה: { hits: [...] }. סינון מדינה כביטוי בשאילתה —
    //    אם התחביר לא ייתמך יחזרו 0 תוצאות וניפול ל-legacy שנתמך בוודאות.
    try {
        const qq = israelOnly ? enc + encodeURIComponent(' countries_tags:"en:israel"') : enc;
        const url = `https://search.openfoodfacts.org/search?q=${qq}&page_size=25&` +
            `fields=${_OFF_FIELDS}&lang=he`;
        const resp = await _fdFetch(url);
        if (resp.ok) {
            const data = await resp.json();
            const arr = data.hits || data.products || [];
            const foods = arr.map(_offToFood).filter(Boolean);
            if (foods.length) return foods;
        }
    } catch (e) { /* נופל ל-legacy */ }
    // 2) Legacy search.pl. תגובה: { products: [...] }. sort_by=unique_scans_n = פופולריות.
    const ilParams = israelOnly ? '&tagtype_0=countries&tag_contains_0=contains&tag_0=israel' : '';
    const url2 = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${enc}` +
        `&search_simple=1&action=process&json=1&page_size=25&fields=${_OFF_FIELDS}&lc=he` +
        `&sort_by=unique_scans_n${ilParams}`;
    const resp2 = await _fdFetch(url2);
    if (!resp2.ok) throw new Error('OFF_' + resp2.status);
    const data2 = await resp2.json();
    return (data2.products || []).map(_offToFood).filter(Boolean);
}

// שליפת מוצר לפי ברקוד. timeout קצר (OFF_BC_TIMEOUT) ולא 12ש' — כאן המצלמה
// כבר נסגרה והמשתמש ממתין מול "טוען מוצר…"; עדיף להיכשל מהר ולהציע תווית.
// allowPartial=true: רשומה בלי ערכים מוחזרת עם partial:true, בשביל השם.
const _OFF_BC_TIMEOUT = 6000;
// OFFBC-START — בלוק טהור, נבדק ב-test/off-barcode-status.test.js (אל תסיר את הסמנים)
// classifyOffBarcode — מה באמת קרה בחיפוש הברקוד. Open Food Facts מחזיר
// **404 למוצר שאינו במאגר** — זו תשובה, לא תקלה. בלי ההבחנה הזו כל ברקוד לא
// מוכר דווח למשתמש כ"שגיאת רשת", ושני מסלולי ההצלה (צילום תווית / הזנת ערכים)
// נחסמו יחד איתו — כי שניהם מותנים ב"לא נמצא" ולא ב"נכשל".
// 'missing' = אין מוצר · 'error' = תקלה אמיתית (5xx/429/רשת) · 'ok' = יש גוף לקרוא
function classifyOffBarcode(httpStatus, payloadStatus) {
    const s = Number(httpStatus);
    if (s === 404 || s === 400) return 'missing';   // לא במאגר / ברקוד לא תקין
    if (!(s >= 200 && s < 300)) return 'error';     // שרת/הגבלת קצב/חסימה — שווה לנסות שוב
    return (payloadStatus === 1 || payloadStatus === '1') ? 'ok' : 'missing';
}
// OFFBC-END

async function lookupBarcode(code) {
    const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${_OFF_FIELDS}`;
    const resp = await _fdFetch(url, _OFF_BC_TIMEOUT);
    let d = null;
    if (resp.ok) { try { d = await resp.json(); } catch (e) { d = null; } }
    const outcome = classifyOffBarcode(resp.status, d && d.status);
    if (outcome === 'error') throw new Error('OFF_' + resp.status);
    if (outcome !== 'ok' || !d || !d.product) return null;
    return _offToFood(Object.assign({ code }, d.product), true);
}

// lookupUsdaFood — שליפת פריט USDA בודד לפי fdcId, להשלמת סיבים למזון שכבר בקאש.
// ה-fdcId שמור על המזון בתוך ה-id ("usda:<fdcId>"), ולכן ניתן לשלוף אותו שוב.
async function lookupUsdaFood(fdcId) {
    const key = StorageManager.getUsdaKey && StorageManager.getUsdaKey();
    if (!key) return null;
    const url = `https://api.nal.usda.gov/fdc/v1/food/${encodeURIComponent(fdcId)}?api_key=${encodeURIComponent(key)}`;
    const resp = await _fdFetch(url);
    if (!resp.ok) throw new Error('USDA_' + resp.status);
    return _usdaToFood(await resp.json());
}

// ── USDA FoodData Central — שכבת חומרי גלם/גנרי (אופציונלי, דורש מפתח) ──
// מחזיר ערכים ל-100 גרם מסוגי Foundation / SR Legacy (חומרי גלם איכותיים).
function _usdaToFood(it) {
    if (!it) return null;
    const nut = {};
    (it.foodNutrients || []).forEach(n => {
        const id = n.nutrientId != null ? n.nutrientId : (n.nutrient && n.nutrient.id);
        const v = n.value != null ? n.value : n.amount;
        if (v == null) return;
        if (id === 1008) nut.kcal = v;        // Energy (kcal)
        else if (id === 1003) nut.p = v;      // Protein
        else if (id === 1005) nut.c = v;      // Carbohydrate
        else if (id === 1004) nut.f = v;      // Total fat
        else if (id === 1079) nut.fb = v;     // Fiber, total dietary
    });
    if (nut.kcal == null) return null;
    const name = String(it.description || '').trim();
    if (!name) return null;
    return {
        id: 'usda:' + it.fdcId,
        name, brand: String(it.brandName || it.foodCategory || 'USDA'), barcode: null, source: 'usda',
        per100: { kcal: Math.round(nut.kcal), p: _fdR(nut.p), c: _fdR(nut.c), f: _fdR(nut.f), fb: _fdRn(nut.fb) },
        servings: [{ label: '100 גרם', grams: 100 }]
    };
}

// מילון עברית→אנגלית למונחי מזון נפוצים — USDA הוא אנגלי בלבד, ושאילתה עברית
// לא תתאים. תרגום קצר פותח את הכיסוי הגנרי המצוין של USDA (חומרי גלם/יסוד).
const _FD_HE_EN = {
    'תירס': 'corn', 'פופקורן': 'popcorn', 'גרעיני תירס': 'popcorn kernels',
    'אורז': 'rice', 'קוסקוס': 'couscous', 'בורגול': 'bulgur', 'קינואה': 'quinoa',
    'כוסמת': 'buckwheat', 'שיבולת שועל': 'oats', 'שיבולת': 'oats', 'קוואקר': 'oats',
    'עדשים': 'lentils', 'חומוס': 'chickpeas', 'גרגרי חומוס': 'chickpeas',
    'שעועית': 'beans', 'אפונה': 'peas', 'פול': 'fava beans', 'סויה': 'soybeans',
    'פסטה': 'pasta', 'אטריות': 'noodles', 'לחם': 'bread', 'קמח': 'flour',
    'תפוח אדמה': 'potato', 'תפוחי אדמה': 'potato', 'בטטה': 'sweet potato',
    'עוף': 'chicken', 'חזה עוף': 'chicken breast', 'הודו': 'turkey',
    'בקר': 'beef', 'בשר בקר': 'beef', 'טחון': 'ground', 'בשר טחון': 'ground beef',
    'דג': 'fish', 'סלמון': 'salmon', 'טונה': 'tuna', 'ביצה': 'egg', 'ביצים': 'eggs',
    'חלב': 'milk', 'יוגורט': 'yogurt', 'גבינה': 'cheese', 'קוטג': 'cottage cheese',
    'גבינת קוטג': 'cottage cheese', 'חמאה': 'butter', 'שמן': 'oil', 'שמן זית': 'olive oil',
    'אגוזים': 'nuts', 'שקדים': 'almonds', 'אגוז': 'walnut', 'בוטנים': 'peanuts',
    'חמאת בוטנים': 'peanut butter', 'טחינה': 'tahini', 'דבש': 'honey', 'סוכר': 'sugar',
    'מלח': 'salt', 'עגבניה': 'tomato', 'עגבניות': 'tomato', 'מלפפון': 'cucumber',
    'בצל': 'onion', 'שום': 'garlic', 'גזר': 'carrot', 'חסה': 'lettuce', 'תרד': 'spinach',
    'ברוקולי': 'broccoli', 'כרובית': 'cauliflower', 'כרוב': 'cabbage', 'פלפל': 'pepper',
    'חציל': 'eggplant', 'קישוא': 'zucchini', 'דלעת': 'pumpkin', 'אבוקדו': 'avocado',
    'פטריות': 'mushrooms', 'תפוח': 'apple', 'בננה': 'banana', 'תפוז': 'orange',
    'ענבים': 'grapes', 'תות': 'strawberry', 'אבטיח': 'watermelon', 'מלון': 'melon',
    'אגס': 'pear', 'תמר': 'dates', 'תמרים': 'dates', 'שוקולד': 'chocolate'
};
// מתרגם שאילתה עברית למונח USDA אם קיים תרגום; אחרת מחזיר את המקור.
function _fdTranslateForUsda(q) {
    const s = _fdNorm(q);
    if (!/[֐-׿]/.test(s)) return q;   // לא עברית — השאר כמו שהוא
    if (_FD_HE_EN[s]) return _FD_HE_EN[s];      // התאמה מלאה
    // התאמה לפי טוקן: אם מילה בשאילתה מופיעה במילון, תרגם אותה
    const toks = s.split(/\s+/).filter(Boolean);
    const mapped = toks.map(t => _FD_HE_EN[t]).filter(Boolean);
    return mapped.length ? mapped.join(' ') : q;
}

async function searchUSDA(q) {
    const key = StorageManager.getUsdaKey();
    if (!key) return [];   // ללא מפתח — שכבה כבויה
    const term = _fdTranslateForUsda(q);
    const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(key)}` +
        `&query=${encodeURIComponent(term)}&dataType=${encodeURIComponent('Foundation,SR Legacy')}&pageSize=15`;
    const resp = await _fdFetch(url);
    if (!resp.ok) throw new Error('USDA_' + resp.status);
    const data = await resp.json();
    return (data.foods || []).map(_usdaToFood).filter(Boolean);
}

// ── Gemini Vision: קריאת תווית/ברקוד מתמונה (מיחזור התשתית מ-bodylog) ──
async function _callGeminiFood(base64, mimeType) {
    const config = StorageManager.getAIConfig();
    if (!config.apiKey) throw new Error('API_KEY_MISSING');
    const prompt = 'אתה קורא תווית ערך תזונתי או ברקוד ממוצר מזון בתמונה. החזר JSON בלבד: ' +
        '{"barcode": string|null, "name": string|null, "kcal": number|null, "protein": number|null, "carbs": number|null, "fat": number|null, "fiber": number|null, "per": "100g"|"serving"|null}. ' +
        'אם רואים ברקוד (EAN/UPC) — החזר אותו ב-barcode (ספרות בלבד). אחרת קרא את ערכי התזונה: ' +
        'kcal/protein/carbs/fat, וציין ב-per אם הם ל-100 גרם או למנה. ' +
        'fiber = סיבים תזונתיים (dietary fiber) — רק אם מופיע מפורשות בתווית; אם לא מופיע החזר null ואל תנחש. ' +
        'ערך לא קריא = null. אל תוסיף טקסט.';
    const parts = [{ text: prompt }, { inlineData: { mimeType, data: base64 } }];
    // תחבורה דרך השכבה המשותפת (workout-core) — thinking מותאם-מודל + מודל מועדף
    return _geminiRequest({
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 200, responseMimeType: 'application/json' }
    }, { feature: 'קריאת תווית / ברקוד מתמונה', json: true, timeoutMs: 45000 });
}

// _callGeminiMeal — הערכת מנה מתוך תמונת אוכל אמיתי (לא תווית): זיהוי + הערכת משקל ומאקרו לכל המנה
async function _callGeminiMeal(base64, mimeType) {
    const config = StorageManager.getAIConfig();
    if (!config.apiKey) throw new Error('API_KEY_MISSING');
    const prompt = 'אתה תזונאי. בתמונה יש מנת אוכל אמיתית (צלחת/מנה). זהה כל מרכיב בנפרד והערך עבורו ' +
        'משקל בגרמים וערכים תזונתיים (סך הכל למרכיב — לא ל-100 גרם). ' +
        'החזר JSON בלבד: {"name": string, "items": [{"name": string, "grams": number, "kcal": number, "protein": number, "carbs": number, "fat": number, "fiber": number|null}, ...]}. ' +
        'fiber = סיבים תזונתיים; אם אינך בטוח לגבי מרכיב מסוים החזר null עבורו במקום לנחש. ' +
        'name = תיאור קצר בעברית של המנה כולה. items = רשימת המרכיבים שזוהו (למשל חזה עוף, אורז, שמן), כל אחד עם ההערכה שלו. ' +
        'אם לא בטוח — תן הערכה סבירה ביותר. אל תוסיף טקסט.';
    const parts = [{ text: prompt }, { inlineData: { mimeType, data: base64 } }];
    return _geminiRequest({
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 400, responseMimeType: 'application/json' }
    }, { feature: 'זיהוי מנה מתמונה', json: true, timeoutMs: 45000 });
}

// ════════ DIARY OVERLAY ════════
// ניקוי חד-פעמי (v16.88) של רשומות cache שנשמרו אוטומטית מחיפושי עבר ומעולם לא שימשו.
// דגל ב-localStorage מונע ריצה חוזרת; מותאמים/מועדפים/מתועדים לא נמחקים (ראה storage.js).
function _fdPruneCacheOnce() {
    try {
        if (localStorage.getItem('gympro_fd_cache_pruned')) return;
        const n = StorageManager.pruneUnusedFoodCache();
        localStorage.setItem('gympro_fd_cache_pruned', '1');
        if (n > 0) _fdSyncCloud();
    } catch (e) {}
}

// _fdEnsureDate — היום של היומן חייב להיות תקין לפני כל כתיבה. עד v19.7.3 מסלולים
// שנפתחו מחוץ ליומן (טופס המזון של המאמן) רצו עם _fdDate=null, וכתיבה כזו יצרה
// יום 'null' ביומן ורשומת סיכום בלי תאריך — שהפילה את כל מסך התזונה בחריגה.
function _fdEnsureDate() {
    if (!_fdDate || !/^\d{4}-\d{2}-\d{2}$/.test(_fdDate)) _fdDate = _blTodayStr();
    return _fdDate;
}

function openFoodDiary(date) {
    _fdPruneCacheOnce();
    _fdDate = date || _blTodayStr();
    _fdWkbalMerged = false;   // תמיד נפתח בתצוגת "נותרו" של היום בלבד
    const ov = document.getElementById('food-diary');
    if (!ov) return;
    ov.style.display = 'flex';
    document.body.classList.add('fd-open');
    _fdInitSwipeDelete();
    _fdInitBatchSelect();
    _fdInitDaySwipe();
    fdRender();
    haptic('light');
}

function closeFoodDiary() {
    const ov = document.getElementById('food-diary');
    if (ov) ov.style.display = 'none';
    document.body.classList.remove('fd-open');
    _fdSelClear();
    _fdToastHide();
    // ריענון הצרכנים של הסיכום היומי
    try { if (typeof renderHomeTodayCards === 'function') renderHomeTodayCards(); } catch (e) {}
    try { if (typeof _refreshActiveView === 'function') _refreshActiveView(); } catch (e) {}
}

// fdOnNewDay — היום התחלף כשהיומן פתוח. עד v19.23.2 הוא נשאר על אתמול תחת הכותרת "היום", ואוכל חדש
// נרשם לאתמול. עובר רק מי שעמד על "היום"; יום עבר שנבחר, או מנה פתוחה לעריכה — נשארים, והכותרת מתעדכנת.
function fdOnNewDay(prevDay) {
    const ov = document.getElementById('food-diary');
    if (!ov || ov.style.display === 'none') return;
    const editing = ['fd-portion-sheet', 'fd-meal-sheet'].some(id => { const el = document.getElementById(id); return !!el && el.classList.contains('open'); });
    const move = _fdDate === prevDay && !editing;
    if (move) _fdDate = _blTodayStr();
    fdRender();
    if (move) _fdToast('התחיל יום חדש — היומן עבר להיום');
}

function fdShiftDay(n) {
    const next = _addDays(_fdDate, n);
    if (next > _blTodayStr()) return;
    _fdDate = next; fdRender(); haptic('light');
}
function fdSetDate(v) { if (v && v <= _blTodayStr()) { _fdDate = v; fdRender(); } }

// ── לוח שנה לבחירת יום (bottom sheet, ראשון–שבת) ────────────────────
let _fdCalYM = null;   // {y, m} — החודש המוצג בלוח (m: 0-11)
function fdOpenDatePicker() {
    const p = _fdDate.split('-');
    _fdCalYM = { y: +p[0], m: +p[1] - 1 };
    _fdCalRender();
    const ov = document.getElementById('fd-cal-overlay');
    const sheet = document.getElementById('fd-cal-sheet');
    if (!ov || !sheet) return;
    ov.style.display = 'block';
    sheet.classList.add('open');
    haptic('light');
}
function fdCloseCal() {
    const ov = document.getElementById('fd-cal-overlay');
    const sheet = document.getElementById('fd-cal-sheet');
    if (ov) ov.style.display = 'none';
    if (sheet) sheet.classList.remove('open');
}
function fdCalShiftMonth(n) {
    let m = _fdCalYM.m + n, y = _fdCalYM.y;
    if (m < 0) { m = 11; y--; } else if (m > 11) { m = 0; y++; }
    _fdCalYM = { y, m };
    _fdCalRender();
    haptic('light');
}
function fdCalPick(ds) {
    fdSetDate(ds);
    fdCloseCal();
    haptic('light');
}
// רינדור בתאי לוח הארכיון (cal-day-active/empty, cal-dots-row) — שפה ויזואלית אחידה
function _fdCalRender() {
    const grid = document.getElementById('fd-cal-days');
    const title = document.getElementById('fd-cal-title');
    if (!grid || !title || !_fdCalYM) return;
    const { y, m } = _fdCalYM;
    title.innerText = `‏${MONTH_NAMES_HE[m]} ${y}`;
    const today = _blTodayStr();
    // חסימת ניווט לחודש עתידי
    const nextBtn = document.getElementById('fd-cal-next');
    const tp = today.split('-');
    if (nextBtn) nextBtn.disabled = y > +tp[0] || (y === +tp[0] && m >= +tp[1] - 1);
    // ימים עם תיעוד תזונה — נקודה ירוקה זוהרת (שאילתה אחת לרינדור)
    const logged = new Set((StorageManager.getNutritionDaily() || []).map(d => d.date));
    const firstDow = new Date(y, m, 1).getDay();   // 0=ראשון — תואם לשבוע הישראלי
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const mm = String(m + 1).padStart(2, '0');
    let html = '';
    for (let i = 0; i < firstDow; i++) html += '<div class="cal-day-placeholder"></div>';
    for (let d = 1; d <= daysInMonth; d++) {
        const ds = `${y}-${mm}-${String(d).padStart(2, '0')}`;
        const hasLog = logged.has(ds);
        const future = ds > today;
        const cls = [hasLog ? 'cal-day-active' : 'cal-day-empty'];
        if (ds === today) cls.push('cal-today');
        if (ds === _fdDate) cls.push('fd-cal-sel');
        if (future) cls.push('fd-cal-future');
        const num = `<span class="cal-day-num${hasLog ? '' : ' cal-day-num-dim'}">${d}</span>`;
        const dots = hasLog ? '<div class="cal-dots-row"><div class="cal-dot fd-cal-dot"></div></div>' : '<div class="cal-dot-ph"></div>';
        html += `<div class="${cls.join(' ')}"${future ? '' : ` onclick="fdCalPick('${ds}')"`}>${num}${dots}</div>`;
    }
    grid.innerHTML = html;
}

function _fdDateLabel(d) {
    const today = _blTodayStr();
    if (d === today) return 'היום';
    if (d === _addDays(today, -1)) return 'אתמול';
    const p = d.split('-');
    return `${p[2]}.${p[1]}`;
}

// ── יתרה שבועית — Σ(יעד − בפועל) על השבוע הישראלי (ראשון–שבת) של היום
// המוצג, בלי היום השוטף. ימים ללא תיעוד או ללא יעד קלורי מדולגים.
// היעד לכל יום הוא היעד שהיה בתוקף בו (getTargetsForDate), לא היעד הנוכחי.
function _fdWeeklyBalance(dateStr) {
    const today = _blTodayStr();
    const sunday = _addDays(dateStr, -new Date(_blDTs(dateStr)).getDay());
    const byDate = {};
    (StorageManager.getNutritionDaily() || []).forEach(r => { byDate[r.date] = r; });
    let bal = 0, days = 0;
    for (let i = 0; i < 7; i++) {
        const d = _addDays(sunday, i);
        if (d >= today) continue;              // בלי היום השוטף ובלי עתיד
        const rec = byDate[d];
        if (!rec) continue;                    // יום לא מתועד — לא נספר
        const kcalT = Number(StorageManager.getTargetsForDate(d).kcal) || 0;
        if (!kcalT) continue;                  // יום בלי יעד — אין ממה לגזור הפרש
        bal += kcalT - (rec.calories || 0);
        days++;
    }
    return { bal: Math.round(bal), days };
}

// טוגל תצוגה: המספר הגדול בטבעת כולל את היתרה השבועית (אינדיגו) או לא (רגיל).
// משנה תצוגה בלבד — לא נוגע בנתונים; הקשת עצמה ממשיכה לשקף את היום בלבד.
let _fdWkbalMerged = false;
let _fdSkipRingAnim = false;
function fdToggleWkbal() {
    _fdWkbalMerged = !_fdWkbalMerged;
    _fdSkipRingAnim = true;   // בלי לנגן מחדש את אנימציית מילוי הקשת בכל טוגל
    fdRender();
    haptic('light');
}

// ── רינדור היומן ─────────────────────────────────────────────────────
const _FD_DOW = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
function fdRender() {
    const lbl = document.getElementById('fd-date-label');
    if (lbl) lbl.textContent = _fdDateLabel(_fdDate);
    const dow = document.getElementById('fd-date-dow');
    if (dow) { const p = _fdDate.split('-'); dow.textContent = `יום ${_FD_DOW[_blDTs ? new Date(_blDTs(_fdDate)).getDay() : 0]} · ${p[2]}.${p[1]}`; }
    const nextBtn = document.getElementById('fd-day-next');
    if (nextBtn) nextBtn.disabled = _fdDate >= _blTodayStr();
    const back = document.getElementById('fd-backtoday');
    if (back) back.hidden = _fdDate >= _blTodayStr();

    const scroll = document.getElementById('fd-scroll');
    if (!scroll) return;
    const entries = StorageManager.getFoodLogDay(_fdDate);
    const daily = (StorageManager.getNutritionDaily() || []).find(d => d.date === _fdDate);
    const mfpOwned = daily && (daily.src == null || daily.src === 'mfp');

    // ── סיכום: מ-MFP אם הוא הבעלים, אחרת מסכום הרשומות ──
    const sum = entries.reduce((a, e) => { a.kcal += +e.kcal || 0; a.p += +e.p || 0; a.c += +e.c || 0; a.f += +e.f || 0; return a; }, { kcal: 0, p: 0, c: 0, f: 0 });
    const totals = mfpOwned
        ? { kcal: daily.calories || 0, p: daily.protein || 0, c: daily.carbs || 0, f: daily.fat || 0 }
        : sum;

    const note = StorageManager.getNutritionNote(_fdDate);
    // יעדי היום המוצג — לפי הלוג האפקטיבי-מתאריך: יום עבר מציג את היעד שהיה בתוקף בו (v16.91)
    const targets = StorageManager.getTargetsForDate(_fdDate);
    _fdSwipeOpen = null;   // ה-DOM נבנה מחדש — הפניה לשורה פתוחה מתיישנת
    // סיבים — תמיד מהרשומות הפנימיות, גם ביום שבבעלות MFP: ימי MFP אינם נושאים
    // סיבים ב-NUTRITION_DAILY, ולכן אין מה לגבור עליו (בניגוד לקלוריות/מאקרו).
    const fib = _fdFiberOfDay(entries);
    if (_fdSel && _fdSelDate !== _fdDate) _fdSelClear();   // מעבר יום מבטל בחירה
    scroll.innerHTML = _fdSummaryHTML(totals, mfpOwned, targets, fib) + _fdNoteHTML(note) + _fdMealsHTML(entries, mfpOwned);
    _fdAnimateRing(scroll);
    _fdSelSync();
}

// אנימציית מילוי הטבעת — מ-"ריק" (היקף מלא) לערך היעד, דרך transition של ה-CSS
function _fdAnimateRing(scope) {
    if (_fdSkipRingAnim) { _fdSkipRingAnim = false; return; }
    const prog = scope.querySelector('.fd-ring-prog');
    if (!prog) return;
    const target = prog.getAttribute('stroke-dashoffset');
    const circ = prog.getAttribute('stroke-dasharray');
    prog.style.strokeDashoffset = circ;       // התחל ריק
    requestAnimationFrame(() => {
        prog.style.transition = 'stroke-dashoffset 0.9s cubic-bezier(0.22,1,0.36,1)';
        prog.style.strokeDashoffset = target;
    });
}

// פורמט מספר עם פסיקי אלפים (1,835)
function _fdFmt(n) { return (Math.round(Number(n) || 0)).toLocaleString('en-US'); }

// טבעת קלוריות (SVG) — stroke כ-gradient עדין (accent→accent-dim), צבעי ה-stops ב-CSS.
function _fdRingSVG(consumed, target) {
    const r = 54, circ = 2 * Math.PI * r;
    const pct = target > 0 ? Math.min(consumed / target, 1) : (consumed > 0 ? 1 : 0);
    const over = target > 0 && consumed > target;
    const off = circ * (1 - pct);
    return `<svg class="fd-ring" viewBox="0 0 120 120" aria-hidden="true">
        <defs><linearGradient id="fdRingGrad" x1="0" y1="0" x2="1" y2="1">
            <stop class="fd-rg0" offset="0"/><stop class="fd-rg1" offset="1"/></linearGradient></defs>
        <circle class="fd-ring-track" cx="60" cy="60" r="${r}"/>
        <circle class="fd-ring-prog${over ? ' over' : ''}" cx="60" cy="60" r="${r}"
            stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" stroke-linecap="round"/>
    </svg>`;
}

// סטט מאקרו — ערך בלבן, הצבע רק בקו הדק (ריסון יוקרתי)
// sub = תת-שורה אופציונלית מתחת לפס (משמשת לסיבים בעמודת הפחמימה)
function _fdMacroStat(lbl, val, target, cls, sub) {
    const pct = target > 0 ? Math.min(100, Math.round(val / target * 100)) : 0;
    const tgt = target > 0 ? `<small>/${target}</small>` : '';
    return `<div class="fd-mstat">
        <span class="fd-mstat-lbl">${lbl}</span>
        <span class="fd-mstat-val">${Math.round(val)}${tgt}</span>
        <span class="fd-mline ${cls}"><span style="width:${pct}%"></span></span>
        ${sub || ''}
    </div>`;
}

// _fdFiberSubHTML — תת-שורת הסיבים בתוך עמודת הפחמימה (הסיבים הם תת-קבוצה של
// הפחמימות, ולכן זה מקומם). מוצגת רק כשיש יעד או שיש נתון — אחרת אין מה לומר.
// "+" = כיסוי חלקי: יש רשומות ביום בלי נתון סיבים, אז המספר הוא רצפה ולא סכום מלא.
// חשוב: ימי MFP אינם נושאים סיבים כלל (הוחלט לא לחלץ מה-CSV) — שם השורה תיעלם.
function _fdFiberSubHTML(fib, target) {
    if (!fib) return '';
    const has = fib.sum != null;
    if (!has && !(target > 0)) return '';
    const partial = has && fib.complete < fib.total;
    const val = has ? `${_fdR(fib.sum)}${partial ? '+' : ''}` : '—';
    const tgt = target > 0 ? `/${Math.round(target)}` : '';
    const title = partial ? ` title="${fib.complete} מתוך ${fib.total} רשומות נושאות נתון סיבים"` : '';
    return `<span class="fd-fiber-sub"${title}>סיבים <b>${val}${tgt}</b></span>`;
}

// tg = יעדי היום המוצג ({kcal,p,c,f} מ-getTargetsForDate) — לא ההגדרות החיות,
// כדי ששינוי יעד לא יחול רטרואקטיבית על ימי עבר
function _fdSummaryHTML(t, mfpOwned, tg, fib) {
    tg = tg || StorageManager.getTargetsForDate(_fdDate);
    const kcalT = Number(tg.kcal) || 0;
    const consumed = Math.round(t.kcal);
    // יתרה שבועית — chip בתוך הטבעת; מוצג רק כשיש יעד וגם ימים שנספרו
    const wk = kcalT > 0 ? _fdWeeklyBalance(_fdDate) : null;
    const hasWk = !!(wk && wk.days > 0);
    const merged = hasWk && _fdWkbalMerged;
    const shown = (kcalT - t.kcal) + (merged ? wk.bal : 0);
    const over = kcalT > 0 && shown < 0;
    const big = kcalT > 0 ? Math.abs(Math.round(shown)) : consumed;
    const lbl = kcalT > 0 ? (over ? 'מעל היעד' : 'נותרו') : 'נצרכו';
    // במצב ממוזג המספר באינדיגו (מצב תצוגה, לא טוב/רע) — גובר על צבע החריגה
    const numCls = merged ? ' merged' : (over ? ' over' : '');
    const wkChip = hasWk
        ? `<button class="fd-wkbal-ring${merged ? ' active' : ''}" onclick="fdToggleWkbal()" aria-label="שלב את היתרה השבועית במספר הנותרות" aria-pressed="${merged}">שבועי<b class="${wk.bal >= 0 ? 'pos' : 'neg'}">‎${wk.bal >= 0 ? '+' : '−'}${_fdFmt(Math.abs(wk.bal))}‎</b></button>`
        : '';
    const caption = kcalT > 0
        ? `<div class="fd-kcap"><span class="fd-kcap-lbl">נצרכו</span><span class="fd-kcap-val accent">${_fdFmt(consumed)}</span></div>
           <span class="fd-kcap-sep"></span>
           <div class="fd-kcap"><span class="fd-kcap-lbl">יעד</span><span class="fd-kcap-val">${_fdFmt(kcalT)}</span></div>`
        : `<div class="fd-kcap"><span class="fd-kcap-lbl">קלוריות</span><span class="fd-kcap-val accent">${_fdFmt(consumed)}</span></div>`;
    return `<div class="fd-summary" data-no-tab-swipe data-no-swipe-back>
        <div class="fd-ring-wrap">
            ${_fdRingSVG(t.kcal, kcalT)}
            <div class="fd-ring-center">
                <span class="fd-ring-num${numCls}">${_fdFmt(big)}</span>
                <span class="fd-ring-lbl">${lbl}</span>
                ${wkChip}
            </div>
        </div>
        <div class="fd-kcal-caption">${caption}</div>
        <div class="fd-macros">
            ${_fdMacroStat('חלבון', t.p, Number(tg.p) || 0, 'macro-p')}
            ${_fdMacroStat('פחמימה', t.c, Number(tg.c) || 0, 'macro-c', _fdFiberSubHTML(fib, Number(tg.fb) || 0))}
            ${_fdMacroStat('שומן', t.f, Number(tg.f) || 0, 'macro-f')}
        </div>
        ${mfpOwned ? '<div class="fd-mfp-note"><span class="material-symbols-outlined">info</span>הסיכום היומי מקורו ב-MyFitnessPal וגובר על תיעוד פנימי</div>' : ''}
    </div>`;
}

// שורת הערה יומית — עצמאית מ-NUTRITION_DAILY, קיימת גם ביום בלי שום רשומת תזונה
function _fdNoteHTML(note) {
    if (note) {
        return `<div class="fd-note-row" onclick="_fdShowNoteForm()">
            <span class="material-symbols-outlined">sticky_note_2</span>
            <span class="fd-note-text">${_fdEsc(note)}</span>
            <span class="material-symbols-outlined fd-note-edit">edit</span>
        </div>`;
    }
    return `<div class="fd-note-row fd-note-row--empty" onclick="_fdShowNoteForm()">
        <span class="material-symbols-outlined">add_circle</span>
        <span class="fd-note-text">הוסף הערה יומית</span>
    </div>`;
}

// FD-SPLIT-START
// אחוז הקלוריות מכל מאקרו — מחושב מגרמי המאקרו (4/4/9) ולא מהקלוריות שעל התווית,
// כדי שהסכום יהיה תמיד 100%. עיגול בשיטת השארית הגדולה. אין מאקרו → null.
function _fdMacroSplit(p, c, f) {
    const k = [(+p || 0) * 4, (+c || 0) * 4, (+f || 0) * 9].map(v => Math.max(0, v));
    const tot = k[0] + k[1] + k[2];
    if (!(tot > 0)) return null;
    const raw = k.map(v => v / tot * 100);
    const pct = raw.map(Math.floor);
    let left = 100 - pct[0] - pct[1] - pct[2];
    raw.map((v, i) => [v - pct[i], i]).sort((a, b) => b[0] - a[0])
        .forEach(([, i]) => { if (left > 0) { pct[i]++; left--; } });
    return { pct, kcal: k.map(Math.round) };
}
// FD-SPLIT-END

// ── תצוגת חלוקת הקלוריות — שלושה סגנונות, נבחר בהגדרות (analytics prefs: macroSplitStyle) ──
const _FD_SPLIT_STYLES = ['rows', 'bar', 'ring'];
function _fdSplitStyle() {
    const st = (getAnalyticsPrefs() || {}).macroSplitStyle;
    return _FD_SPLIT_STYLES.indexOf(st) >= 0 ? st : 'rows';
}
// opts.style — דריסת הסגנון (תצוגה מקדימה בהגדרות); opts.eyebrow — שורת "חלוקת קלוריות" (בארוחה);
// opts.still — בלי אנימציית בנייה (רינדור חוזר בזמן הקלדת כמות / רענון יומן)
// opts.ctx — 'meal' | 'item': מאפשר החלפה בלחיצה בין אחוזים ראשיים לגרמים ראשיים (נשמר לכל הקשר בנפרד).
//   ברירת מחדל: בארוחה אחוזים, בעורך המנה גרמים. בלי ctx (תצוגה מקדימה בהגדרות) — אחוזים, בלי החלפה.
const _FD_SPLIT_PRIMARY_DEFAULT = { meal: 'pct', item: 'g' };
function _fdSplitPrimary(ctx) {
    if (!ctx) return 'pct';
    const v = ((getAnalyticsPrefs() || {}).macroSplitPrimary || {})[ctx];
    return v === 'pct' || v === 'g' ? v : (_FD_SPLIT_PRIMARY_DEFAULT[ctx] || 'pct');
}
function _fdSplitHTML(p, c, f, opts) {
    const sp = _fdMacroSplit(p, c, f);
    if (!sp) return '';
    const o = opts || {};
    const style = _FD_SPLIT_STYLES.indexOf(o.style) >= 0 ? o.style : _fdSplitStyle();
    const g = [p, c, f].map(v => `${_fdR(+v || 0)}g`);
    const names = ['חלבון', 'פחמימה', 'שומן'], cls = ['p', 'c', 'f'];
    const totKcal = sp.kcal[0] + sp.kcal[1] + sp.kcal[2];
    const gPrimary = _fdSplitPrimary(o.ctx) === 'g';
    // ערך ראשי (גדול) ומשני (קטן) לפי ההקשר: אחוז או גרמים
    const big = i => gPrimary
        ? `<span class="fd-ms-pct">${_fdR(+[p, c, f][i] || 0)}<i>g</i></span>`
        : `<span class="fd-ms-pct">${sp.pct[i]}<i>%</i></span>`;
    const small = i => gPrimary
        ? `<span class="fd-ms-g fd-ms-g--pct">${sp.pct[i]}%</span>`
        : `<span class="fd-ms-g">${g[i]}</span>`;
    const mod = (k, i) => `fd-ms--${k}${sp.pct[i] ? '' : ' is-zero'}`;
    let body;
    if (style === 'rows') {
        body = `<div class="fd-ms-rows">${cls.map((k, i) => `<div class="fd-ms-row ${mod(k, i)}">
            <span class="fd-ms-nm">${names[i]}${small(i)}</span>${big(i)}
            <span class="fd-ms-track">${sp.pct[i] ? `<i style="width:${sp.pct[i]}%"></i>` : ''}</span></div>`).join('')}</div>`;
    } else if (style === 'bar') {
        const segs = cls.map((k, i) => sp.pct[i] ? `<i class="fd-ms--${k}" style="width:calc(${sp.pct[i]}% - 2px)"></i>` : '').join('');
        body = `<div class="fd-ms-seg">${segs}</div><div class="fd-ms-cols">${cls.map((k, i) => `<div class="fd-ms-col ${mod(k, i)}">
            <span class="fd-ms-nm">${names[i]}</span>${big(i)}${small(i)}</div>`).join('')}</div>`;
    } else {
        // טבעת: קשתות SVG עם קצוות מעוגלים; הכובע העגול מוסיף רוחב-קו לאורך, ולכן מנוכה מהקשת
        const r = 40, C = 2 * Math.PI * r, sw = 7, gap = 0.035 * C;
        const live = sp.pct.map((v, i) => [v, i]).filter(([v]) => v > 0);
        let off = 0, arcs = '';
        live.forEach(([v, i]) => {
            const seg = v / 100 * C;
            const multi = live.length > 1;
            const len = multi ? Math.max(seg - gap - sw, 0.01) : C;
            const start = off + (multi ? (gap + sw) / 2 : 0);
            arcs += `<circle class="fd-ms-arc fd-ms--${cls[i]}" cx="50" cy="50" r="${r}" stroke-dasharray="${len.toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-start).toFixed(2)}" style="--len:${len.toFixed(2)}"></circle>`;
            off += seg;
        });
        body = `<div class="fd-ms-ringrow"><div class="fd-ms-ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="fd-ms-ring-trk" cx="50" cy="50" r="${r}"></circle>${arcs}</svg>
            <div class="fd-ms-ring-mid"><b>${totKcal}</b><small>קק״ל</small></div></div>
            <div class="fd-ms-legend">${cls.map((k, i) => `<div class="fd-ms-lr ${mod(k, i)}"><span class="fd-ms-dot"></span>
                <span class="fd-ms-nm">${names[i]}${small(i)}</span>${big(i)}</div>`).join('')}</div></div>`;
    }
    const eyebrow = o.eyebrow ? `<div class="fd-ms-eyebrow">חלוקת קלוריות<b>${totKcal} קק״ל ממאקרו</b></div>` : '';
    const swap = (o.ctx === 'meal' || o.ctx === 'item')
        ? ` data-ctx="${o.ctx}" data-p="${+p || 0}" data-c="${+c || 0}" data-f="${+f || 0}"${o.eyebrow ? ' data-eyebrow="1"' : ''} role="button" tabindex="0" aria-label="החלף בין אחוזים לגרמים" onclick="fdToggleSplitPrimary(event,this)" onkeydown="if(event.key==='Enter'||event.key===' '){fdToggleSplitPrimary(event,this)}"`
        : '';
    return `<div class="fd-ms fd-ms-style-${style}${o.still ? ' fd-ms--still' : ''}${o.swapped ? ' fd-ms--swapped' : ''}"${swap}>${eyebrow}${body}</div>`;
}

// לחיצה על התצוגה: החלפת הערך הראשי (אחוז ↔ גרם) לכל התצוגות מאותו הקשר, ושמירה בהעדפות
function fdToggleSplitPrimary(ev, el) {
    if (ev) { ev.preventDefault(); ev.stopPropagation(); }
    const ctx = el && el.dataset.ctx;
    if (ctx !== 'meal' && ctx !== 'item') return;
    const prefs = getAnalyticsPrefs();
    const cur = _fdSplitPrimary(ctx);
    prefs.macroSplitPrimary = Object.assign({}, prefs.macroSplitPrimary || {}, { [ctx]: cur === 'g' ? 'pct' : 'g' });
    saveAnalyticsPrefs(prefs);
    document.querySelectorAll(`.fd-ms[data-ctx="${ctx}"]`).forEach(node => {
        const d = node.dataset;
        node.outerHTML = _fdSplitHTML(+d.p, +d.c, +d.f, { ctx, eyebrow: d.eyebrow === '1', still: true, swapped: true });
    });
    if (typeof haptic === 'function') haptic('light');
}

// הגדרות → יומן תזונה: בחירת סגנון + תצוגה מקדימה חיה
function syncMacroSplitSetting() {
    const st = _fdSplitStyle();
    document.querySelectorAll('#macro-split-seg .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.style === st));
    const prev = document.getElementById('macro-split-preview');
    if (prev) prev.innerHTML = _fdSplitHTML(55.3, 58.4, 17.4, { style: st });
}
function setMacroSplitStyle(style) {
    if (_FD_SPLIT_STYLES.indexOf(style) < 0) return;
    const prefs = getAnalyticsPrefs();
    prefs.macroSplitStyle = style;
    saveAnalyticsPrefs(prefs);
    syncMacroSplitSetting();
    if (typeof haptic === 'function') haptic('light');
    if (_fdDate && typeof fdRender === 'function') fdRender();
}

// ארוחות שפס הפיצול שלהן פתוח — נשמר בזיכרון בלבד כדי לשרוד רינדור מחדש של היומן
const _fdOpenSplits = new Set();
function fdToggleMealSplit(hdr) {
    const meal = hdr.dataset.meal;
    const box = hdr.nextElementSibling;
    if (!box || !box.classList.contains('fd-meal-split')) return;
    const open = box.hidden;
    box.hidden = !open;
    if (open) box.querySelectorAll('.fd-ms--still').forEach(el => el.classList.remove('fd-ms--still'));
    hdr.classList.toggle('is-open', open);
    hdr.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) _fdOpenSplits.add(meal); else _fdOpenSplits.delete(meal);
}

function _fdMealsHTML(entries, mfpOwned) {
    // קיבוץ לפי ארוחה: קודם הארוחות המוגדרות, אחר כך ארוחות חופשיות שהופיעו
    const order = _fdMealLabels();
    const used = Array.from(new Set(entries.map(e => e.meal)));
    used.forEach(m => { if (order.indexOf(m) < 0) order.push(m); });

    let html = '';
    order.forEach((meal, mi) => {
        const items = entries.filter(e => e.meal === meal);
        if (!items.length && used.indexOf(meal) < 0 && order.indexOf(meal) >= _fdMealLabels().length) return;
        const mt = items.reduce((s, e) => s + (+e.kcal || 0), 0);
        const mp = items.reduce((s, e) => s + (+e.p || 0), 0);
        const mc = items.reduce((s, e) => s + (+e.c || 0), 0);
        const mf = items.reduce((s, e) => s + (+e.f || 0), 0);
        const mealJs = _fdEsc(meal).replace(/'/g, '');
        // מחיקת ארוחה מותאמת ריקה (לא ברירת מחדל, ללא רשומות היום) ישירות מהיומן
        const delBtn = (_FD_DEFAULT_MEALS.indexOf(meal) < 0 && !items.length)
            ? `<button class="fd-meal-del" data-meal="${_fdEsc(meal)}" onclick="event.stopPropagation();fdDeleteMeal(this)" aria-label="מחק ארוחה"><span class="material-symbols-outlined">delete</span></button>`
            : '';
        const splitOpen = items.length > 0 && _fdOpenSplits.has(meal);
        const splitHTML = items.length ? _fdSplitHTML(mp, mc, mf, { ctx: 'meal', eyebrow: true, still: splitOpen }) : '';
        // שמירת הארוחה כולה כארוחה שמורה (v19.18): בתוך פאנל הפירוט הנפתח, לא בכותרת.
        // ארוחה בלי פאנל (כל המאקרו אפס) — הכפתור נשאר בכותרת, אחרת לא היה לו מקום.
        const saveAttrs = `data-meal="${_fdEsc(meal)}" onclick="event.stopPropagation();fdSaveMealAsCustom(this.dataset.meal)"`;
        const saveBtn = (items.length && !splitHTML)
            ? `<button class="fd-meal-savebtn" ${saveAttrs} title="שמור את הארוחה במותאמים לשימוש חוזר">שמור</button>`
            : '';
        const saveFoot = splitHTML ? `<div class="fd-meal-split-foot"><button class="fd-meal-saveas" ${saveAttrs}>שמור כארוחה קבועה</button></div>` : '';
        const chev = splitHTML ? '<span class="material-symbols-outlined fd-meal-chev" aria-hidden="true">expand_more</span>' : '';
        const accVar = _FD_MEAL_ACCENT[meal] ? `--fd-meal-accent:${_FD_MEAL_ACCENT[meal]};` : '';
        // ארוחה ריקה = שורה אחת (כותרת + "+") — בלי שורת סיכום ובלי "הוסף מזון" כפול (v19.18)
        html += `<div class="fd-meal${items.length ? '' : ' fd-meal--empty'}" style="${accVar}animation-delay:${mi * 0.04}s">
            <div class="fd-meal-hdr${splitHTML && splitOpen ? ' is-open' : ''}" data-meal="${_fdEsc(meal)}"${splitHTML ? ` role="button" tabindex="0" aria-expanded="${splitOpen}" onclick="fdToggleMealSplit(this)" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();fdToggleMealSplit(this)}"` : ''}>
                <span class="fd-meal-icon"><span class="material-symbols-outlined">${_fdMealIcon(meal)}</span></span>
                <div class="fd-meal-titles">
                    <span class="fd-meal-name${chev ? ' fd-meal-name--chev' : ''}">${_fdEsc(meal)}${chev}</span>
                    ${items.length ? `<span class="fd-meal-kcal">${mt
                        ? `${_fdFmt(mt)} קלוריות <span class="fd-meal-pcf"><i class="macro-p">ח ${Math.round(mp)}</i><i class="macro-c">פ ${Math.round(mc)}</i><i class="macro-f">ש ${Math.round(mf)}</i></span>`
                        : '—'}</span>` : ''}
                </div>
                ${delBtn}${saveBtn}
                <button class="fd-meal-add" onclick="event.stopPropagation();fdOpenAdd('${mealJs}')" aria-label="הוסף מזון"><span class="material-symbols-outlined">add</span></button>
            </div>
            ${splitHTML ? `<div class="fd-meal-split"${splitOpen ? '' : ' hidden'}>${splitHTML}${saveFoot}</div>` : ''}
            ${items.length ? '<div class="fd-meal-body">' : ''}`;
        if (items.length) {
            html += items.map(e => {
                const badge = (e.components && e.components.length)
                    ? `<span class="fd-entry-badge"><span class="material-symbols-outlined">lunch_dining</span>${e.components.length}</span>` : '';
                const sub = (e.components && e.components.length)
                    ? `${e.components.length} מרכיבים${e.time ? ' · ' + _fdEsc(e.time) : ''}`
                    : `${_fdEsc(_fdPortionLabel(e))}${e.time ? ' · ' + _fdEsc(e.time) : ''}`;
                // עטיפת סוויפ — גרירה שמאלה חושפת "מחק" (ראה _fdInitSwipeDelete)
                return `<div class="fd-swipe" data-no-tab-swipe data-no-swipe-back>
                    <button class="fd-swipe-del" onclick="event.stopPropagation();fdSwipeDelete('${e.id}')" aria-label="מחק רשומה">מחק</button>
                    <div class="fd-swipe-content">
                    <button class="fd-entry" data-id="${e.id}" onclick="fdEditEntry('${e.id}')">
                        <span class="fd-sel-ck" aria-hidden="true"></span>
                        <div class="fd-entry-main">
                            <span class="fd-entry-name">${_fdEsc(e.name)}${badge}</span>
                            <span class="fd-entry-sub">${sub}</span>
                        </div>
                        <div class="fd-entry-macros">
                            <span class="fd-entry-kcal">${_fdFmt(e.kcal)}<small>kcal</small></span>
                            <span class="fd-entry-pcf"><i class="macro-p">ח ${Math.round(e.p)}</i><i class="macro-c">פ ${Math.round(e.c)}</i><i class="macro-f">ש ${Math.round(e.f)}</i>${_fdFbOf(e) != null ? `<i class="macro-fb">סיב ${_fdR(_fdFbOf(e))}${e.fbPartial ? '+' : ''}</i>` : ''}</span>
                        </div>
                    </button>
                    </div>
                </div>`;
            }).join('');
            html += '</div>';
        }
        html += '</div>';
    });
    // הוספת ארוחה חופשית חדשה
    html += `<button class="fd-add-meal" onclick="fdAddCustomMeal()"><span class="material-symbols-outlined">add_circle</span>הוסף ארוחה חדשה</button>`;
    return html;
}

function _fdPortionLabel(e) {
    if (e.unit === 'serving') {
        // שם היחידה שנבחרה בתיעוד (סקופ/פרוסה...) — תוויות גנריות נשארות בנוסח הישן
        const lbl = (e.unitLabel && e.unitLabel !== '100 גרם' && e.unitLabel !== '1 יחידה') ? e.unitLabel : null;
        if (lbl) return `${_fdR(e.qty)} ${lbl}`;
        return `${_fdR(e.qty)} ${e.baseUnit === 'unit' ? 'יחידות' : 'מנות'}`;
    }
    return `${_fdR(e.qty)} ${e.unit === 'ml' ? 'מ"ל' : 'ג\''}`;
}

// ── סוויפ שמאלה למחיקת רשומה ביומן ────────────────────────────────────
// הרשומה נגררת שמאלה וחושפת כפתור "מחק" הצמוד לקצה הימני שלה. מעבר לחצי הרוחב
// בשחרור — נשארת פתוחה; אחרת חוזרת למקומה. נגיעה כלשהי בזמן ששורה פתוחה סוגרת אותה
// (ואינה נחשבת כלחיצה על הרשומה — כמו ב-iOS).
const _FD_SWIPE_W = 84;
let _fdSwipeBound = false;
let _fdSwipeOpen = null;                 // אלמנט .fd-swipe הפתוח כרגע
let _fdSwipeRow = null, _fdSwipeX0 = 0, _fdSwipeY0 = 0, _fdSwipeDx = 0, _fdSwipeHoriz = false;
let _fdSwipeSuppressClick = false;

function _fdCloseSwipe(row) {
    if (!row) return;
    row.classList.remove('open', 'dragging');
    row.style.removeProperty('--fd-sw-x');
    if (_fdSwipeOpen === row) _fdSwipeOpen = null;
}

function _fdInitSwipeDelete() {
    const scroll = document.getElementById('fd-scroll');
    if (!scroll || _fdSwipeBound) return;
    _fdSwipeBound = true;

    scroll.addEventListener('touchstart', (e) => {
        _fdSwipeRow = null; _fdSwipeHoriz = false; _fdSwipeDx = 0; _fdSwipeSuppressClick = false;
        if (e.touches.length !== 1 || _fdSel) return;   // במצב בחירה — אין סוויפ
        const onDel = !!e.target.closest('.fd-swipe-del');
        if (_fdSwipeOpen && !onDel) { _fdCloseSwipe(_fdSwipeOpen); _fdSwipeSuppressClick = true; }
        if (onDel) return;
        const row = e.target.closest('.fd-swipe');
        if (!row) return;
        _fdSwipeRow = row;
        _fdSwipeX0 = e.touches[0].clientX;
        _fdSwipeY0 = e.touches[0].clientY;
    }, { passive: true });

    // לא-passive: אחרי נעילת כיוון אופקי חוסמים גלילה/ניווט-קצה של הדפדפן
    scroll.addEventListener('touchmove', (e) => {
        if (!_fdSwipeRow) return;
        const t = e.touches[0];
        const dx = t.clientX - _fdSwipeX0, dy = t.clientY - _fdSwipeY0;
        if (!_fdSwipeHoriz) {
            if (Math.abs(dy) > Math.abs(dx) + 6) { _fdSwipeRow = null; return; }   // גלילה אנכית — שחרר
            if (Math.abs(dx) < 10) return;
            if (dx > 0) { _fdSwipeRow = null; return; }                            // ימינה — לא רלוונטי
            _fdSwipeHoriz = true;
            _fdSwipeRow.classList.add('dragging');
        }
        if (e.cancelable) e.preventDefault();
        // התנגדות מעבר לרוחב אזור המחיקה (גומי)
        let x = Math.min(0, dx);
        if (x < -_FD_SWIPE_W) x = -_FD_SWIPE_W + (x + _FD_SWIPE_W) * 0.25;
        _fdSwipeDx = x;
        _fdSwipeRow.style.setProperty('--fd-sw-x', x + 'px');
    }, { passive: false });

    const endDrag = () => {
        const row = _fdSwipeRow;
        _fdSwipeRow = null;
        if (!row || !_fdSwipeHoriz) return;
        _fdSwipeSuppressClick = true;
        row.classList.remove('dragging');
        row.style.removeProperty('--fd-sw-x');
        if (_fdSwipeDx <= -_FD_SWIPE_W / 2) {
            row.classList.add('open');
            _fdSwipeOpen = row;
            haptic('light');
        } else {
            row.classList.remove('open');
            if (_fdSwipeOpen === row) _fdSwipeOpen = null;
        }
    };
    scroll.addEventListener('touchend', endDrag, { passive: true });
    scroll.addEventListener('touchcancel', endDrag, { passive: true });
    scroll.addEventListener('scroll', () => { if (_fdSwipeOpen) _fdCloseSwipe(_fdSwipeOpen); }, { passive: true });
}

// ── בחירה מרובה לשינוי שעה ──────────────────────────────────────────
// לחיצה ארוכה על רשומה פותחת מצב בחירה ומסמנת אותה; הקשה רגילה מסמנת/מבטלת.
// "החל" נותן לכל הנבחרות את אותה שעה. הבחירה שייכת ליום אחד — מעבר יום/סגירה מבטלים.
const _FD_LP_MS = 480;
let _fdSel = null;               // Set של מזהי רשומות, או null מחוץ למצב בחירה
let _fdSelDate = null;
let _fdLpTimer = null, _fdLpX0 = 0, _fdLpY0 = 0, _fdLpSuppressClick = false, _fdBatchBound = false;
let _fdBatchToastTimer = null;

function _fdInitBatchSelect() {
    const scroll = document.getElementById('fd-scroll');
    if (!scroll || _fdBatchBound) return;
    _fdBatchBound = true;
    const cancel = () => { if (_fdLpTimer) { clearTimeout(_fdLpTimer); _fdLpTimer = null; } };
    scroll.addEventListener('touchstart', (e) => {
        cancel(); _fdLpSuppressClick = false;
        if (e.touches.length !== 1 || _fdSel) return;
        const btn = e.target.closest('.fd-entry[data-id]');
        if (!btn) return;
        _fdLpX0 = e.touches[0].clientX; _fdLpY0 = e.touches[0].clientY;
        _fdLpTimer = setTimeout(() => {
            _fdLpTimer = null;
            // שורת סוויפ שנפתחה בינתיים — לא נכנסים לבחירה
            if (btn.closest('.fd-swipe.open, .fd-swipe.dragging')) return;
            _fdLpSuppressClick = true;
            _fdSelToggle(btn.dataset.id);
            haptic('medium');
        }, _FD_LP_MS);
    }, { passive: true });
    scroll.addEventListener('touchmove', (e) => {
        if (!_fdLpTimer) return;
        const t = e.touches[0];
        if (Math.abs(t.clientX - _fdLpX0) > 8 || Math.abs(t.clientY - _fdLpY0) > 8) cancel();
    }, { passive: true });
    scroll.addEventListener('touchend', cancel, { passive: true });
    scroll.addEventListener('touchcancel', cancel, { passive: true });
    // דסקטופ: קליק ימני כתחליף ללחיצה ארוכה
    scroll.addEventListener('contextmenu', (e) => {
        const btn = e.target.closest('.fd-entry[data-id]');
        if (!btn) return;
        e.preventDefault();
        if (!_fdSel) _fdSelToggle(btn.dataset.id);
    });
}

function _fdSelToggle(id) {
    if (!_fdSel) { _fdSel = new Set(); _fdSelDate = _fdDate; }
    const wasEmpty = !_fdSel.size;
    if (_fdSel.has(id)) _fdSel.delete(id); else _fdSel.add(id);
    if (!_fdSel.size) { _fdSelClear(); return; }
    if (wasEmpty) {
        // שעת ברירת המחדל — של הרשומה הראשונה שסומנה
        const entry = StorageManager.getFoodLogDay(_fdDate).find(e => e.id === id);
        const inp = document.getElementById('fd-batch-time');
        if (inp) inp.value = (entry && entry.time) || _fdNowTime();
    }
    _fdSelSync();
}

function _fdSelClear() {
    _fdSel = null; _fdSelDate = null;
    _fdSelSync();
}

// סנכרון ה-DOM למצב הבחירה בלי רינדור מחדש (שומר גלילה ולא מריץ שוב אנימציות כניסה)
function _fdSelSync() {
    const scroll = document.getElementById('fd-scroll');
    const on = !!(_fdSel && _fdSel.size);
    if (scroll) {
        scroll.classList.toggle('fd-selmode', on);
        scroll.querySelectorAll('.fd-entry[data-id]').forEach(b => b.classList.toggle('is-sel', on && _fdSel.has(b.dataset.id)));
    }
    const bar = document.getElementById('fd-batch-bar');
    if (bar) { bar.classList.toggle('is-on', on); bar.setAttribute('aria-hidden', on ? 'false' : 'true'); }
    // העתקה להיום — רק כשהבחירה ביום עבר (ביום הנוכחי אין לאן להעתיק)
    const copy = on && (_fdSelDate || _fdDate) < _blTodayStr();
    if (bar) bar.classList.toggle('has-copy', copy);
    if (scroll) scroll.classList.toggle('fd-selmode--copy', copy);
    const cnt = document.getElementById('fd-batch-cnt');
    if (cnt && on) cnt.textContent = `${_fdSel.size} נבחרו`;
}

function fdBatchCancel() { _fdSelClear(); haptic('light'); }

// fdBatchCopyToday — עותק של הרשומות שנבחרו ביום עבר אל היום, באותה ארוחה ובאותה שעה.
// הרשומות המקוריות נשארות במקומן. העותקים מקבלים id חדש; "בטל" מוחק את העותקים בלבד.
function fdBatchCopyToday() {
    if (!_fdSel || !_fdSel.size) return;
    const src = _fdSelDate || _fdDate, today = _blTodayStr();
    if (src >= today) return;
    const picked = StorageManager.getFoodLogDay(src).filter(e => _fdSel.has(e.id));
    if (!picked.length) { _fdSelClear(); return; }
    const added = picked.map(e => {
        const c = JSON.parse(JSON.stringify(e));
        delete c.id;
        return StorageManager.addFoodEntry(today, c);
    });
    _fdSelClear();
    _fdAfterLogChange();
    haptic('success');
    // אישור בלבד, בלי "בטל" (החלטת משתמש): ביטול הוספה נדיר ופשוט — מוחקים את הרשומה
    _fdBatchToast(`הועתקו להיום ${added.length === 1 ? 'פריט אחד' : added.length + ' פריטים'}`);
}

function fdBatchApply() {
    if (!_fdSel || !_fdSel.size) return;
    const inp = document.getElementById('fd-batch-time');
    const time = inp && inp.value;
    if (!/^\d{2}:\d{2}$/.test(time || '')) { if (inp) inp.focus(); return; }
    const date = _fdSelDate || _fdDate;
    const existing = new Set(StorageManager.getFoodLogDay(date).map(e => e.id));
    const ids = Array.from(_fdSel).filter(id => existing.has(id));
    ids.forEach(id => StorageManager.updateFoodEntry(date, id, { time }));
    _fdSelClear();
    _fdSyncCloud();
    fdRender();
    const scroll = document.getElementById('fd-scroll');
    if (scroll) ids.forEach(id => {
        const sub = scroll.querySelector(`.fd-entry[data-id="${id}"] .fd-entry-sub`);
        if (sub) { sub.classList.add('fd-time-flash'); setTimeout(() => sub.classList.remove('fd-time-flash'), 1400); }
    });
    _fdBatchToast(`השעה עודכנה ל-${time} · ${ids.length === 1 ? 'פריט אחד' : ids.length + ' פריטים'}`);
    haptic('success');
}

function _fdBatchToast(msg) {
    const t = document.getElementById('fd-batch-toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('is-on');
    if (_fdBatchToastTimer) clearTimeout(_fdBatchToastTimer);
    _fdBatchToastTimer = setTimeout(() => { t.classList.remove('is-on'); _fdBatchToastTimer = null; }, 1800);
}

function fdSwipeDelete(id) {
    _fdSwipeOpen = null;
    _fdDeleteWithUndo(_fdDate, id);
    haptic('warning');
}

// _fdDeleteWithUndo — מחיקה מיידית + הודעה עם "בטל" ל-5 שניות (v19.18). במקום דיאלוג אישור,
// שהיה מאט כל מחיקה. הביטול מחזיר את הרשומה עם אותו id ובאותו מקום בארוחה.
function _fdDeleteWithUndo(date, id) {
    const day = StorageManager.getFoodLogDay(date);
    const idx = day.findIndex(e => e.id === id);
    if (idx < 0) return;
    const entry = day[idx];
    StorageManager.deleteFoodEntry(date, id);
    _fdAfterLogChange();
    _fdToast(`<b>${_fdEsc(entry.name)}</b> נמחק${entry.meal ? ' מ' + _fdEsc(entry.meal) : ''}`, () => {
        StorageManager.insertFoodEntry(date, entry, idx);
        _fdAfterLogChange();
    });
}

// רענון אחרי כל שינוי ביומן שלא עובר דרך fdSavePortion: היומן, כרטיסי הבית והענן
function _fdAfterLogChange() {
    fdRender();
    try { if (typeof renderHomeTodayCards === 'function') renderHomeTodayCards(); } catch (e) {}
    _fdSyncCloud();
}

// ── הודעה עם "בטל" (מחיקה / הוספה מהירה / העתקה) ──────────────────────
// אלמנט אחד קבוע (#fd-undo-toast) מעל כל השיטים. הודעה חדשה מחליפה את הקודמת —
// והביטול של הקודמת פג, כמו בכל מערכת undo בת-פעולה-אחת.
const _FD_TOAST_MS = 5000;
let _fdToastTimer = null, _fdToastUndoFn = null;
function _fdToast(html, onUndo) {
    const t = document.getElementById('fd-undo-toast');
    if (!t) return;
    clearTimeout(_fdToastTimer);
    _fdToastUndoFn = onUndo || null;
    t.querySelector('.fd-toast-txt').innerHTML = html;
    t.querySelector('.fd-toast-undo').hidden = !onUndo;
    // שיט ההוספה פתוח — ההודעה עולה מעל הפוטר שלו (מזון מותאם / טקסט חופשי / סיום)
    const add = document.getElementById('fd-add-sheet');
    t.classList.toggle('fd-toast--sheet', !!(add && add.classList.contains('open')));
    const bar = t.querySelector('.fd-toast-bar');
    if (bar) { bar.classList.remove('run'); void bar.offsetWidth; bar.classList.add('run'); }
    t.classList.add('is-on');
    t.setAttribute('aria-hidden', 'false');
    _fdToastTimer = setTimeout(_fdToastHide, _FD_TOAST_MS);
}
function _fdToastHide() {
    clearTimeout(_fdToastTimer);
    _fdToastUndoFn = null;
    const t = document.getElementById('fd-undo-toast');
    if (t) { t.classList.remove('is-on'); t.setAttribute('aria-hidden', 'true'); }
}
function fdToastUndo() {
    const fn = _fdToastUndoFn;
    _fdToastHide();
    if (fn) { fn(); haptic('light'); }
}

// "שמור" בכותרת ארוחה ביומן — אוסף את כל רשומות הארוחה של היום לארוחה שמורה אחת
// ופותח את ה-Meal Builder במצב מאגר לאישור שם/מרכיבים. רשומות מורכבות נפרסות למרכיביהן;
// מזון בודד הופך למרכיב (רשומות "יחידה" מנורמלות מטריק ×100 לערך אמיתי ליחידה).
function fdSaveMealAsCustom(meal) {
    const entries = StorageManager.getFoodLogDay(_fdDate).filter(e => e.meal === meal);
    if (!entries.length) return;
    const comps = [];
    entries.forEach(e => {
        if (e.components && e.components.length) {
            e.components.forEach(c => comps.push({ name: c.name, grams: c.grams, per100: Object.assign({}, c.per100), baseUnit: c.baseUnit || 'g' }));
            return;
        }
        const p = e.per100 || {};
        if ((e.baseUnit || 'g') === 'unit') {
            comps.push({
                name: e.name, grams: e.qty || 1, baseUnit: 'unit',
                per100: { kcal: (p.kcal || 0) / 100, p: (p.p || 0) / 100, c: (p.c || 0) / 100, f: (p.f || 0) / 100,
                          fb: _fdFbOf(p) == null ? undefined : _fdRn(_fdFbOf(p) / 100) }
            });
            return;
        }
        const grams = e.unit === 'serving' ? (e.qty || 0) * (e.gramsPerUnit || 100) : (e.qty || 0);
        // אין per100 (רשומה ישנה/מיובאת) — נגזר מסך הרשומה לפי המשקל
        const per100 = (p.kcal != null) ? Object.assign({}, p)
            : (grams > 0 ? { kcal: (e.kcal || 0) / grams * 100, p: (e.p || 0) / grams * 100, c: (e.c || 0) / grams * 100, f: (e.f || 0) / grams * 100 }
                : { kcal: 0, p: 0, c: 0, f: 0 });
        comps.push({ name: e.name, grams, baseUnit: 'g', per100 });
    });
    _fdOpenMealBuilder({ mode: 'saved', savedId: null, name: meal, components: comps });
}

// הוספת שם ארוחה חופשי (ארוחת ביניים) — input inline בתוך שיט קטן
function fdAddCustomMeal() {
    _fdMeal = '';
    _fdEditEntryId = null;
    _fdShowMealNamePrompt();
}

// ════════ ADD SHEET ════════
function fdOpenAdd(meal) {
    _fdMeal = meal || _fdMealLabels()[0];
    _fdEditEntryId = null;
    const s = document.getElementById('fd-search'); if (s) s.value = '';
    document.getElementById('fd-add-overlay').style.display = 'block';
    document.getElementById('fd-add-sheet').classList.add('open');
    _fdRenderAddMeals();
    _fdQuickTally = { n: 0, k: 0 };
    _fdSyncTally();
    _fdAttachScrollBlur();
    _fdBindKeyboardLift();
    fdSetTab('recent');
    haptic('light');
}

// קיצור דרך לניהול מזונות מותאמים — פותח את שיט ההוספה ישר על טאב "מותאמים"
function fdOpenCustomFoodsManager() {
    fdOpenAdd(_fdMeal);
    fdSetTab('custom', document.querySelector('#fd-tabs [data-fdtab="custom"]'));
}

// הרמת שיט החיפוש מעל המקלדת ב-iOS — visualViewport מצמצם את הגובה הנראה כשהמקלדת עולה.
// מרימים את השיט בגובה המקלדת ומגבילים את גובהו לאזור הנראה, כך שהתוצאות תמיד מעליה.
let _fdVVHandler = null;
function _fdBindKeyboardLift() {
    const vv = window.visualViewport;
    const sheet = document.getElementById('fd-add-sheet');
    if (!vv || !sheet || _fdVVHandler) return;
    _fdVVHandler = () => {
        const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
        sheet.style.bottom = kb + 'px';
        // משאירים רצועה לחיצה בראש המסך לסגירת השיט (overlay) ומונעים שהשיט יחרוג מעבר
        // לאזור הנראה (top מתחת לשורת הסטטוס) — מגבילים לגובה הנראה פחות מרווח.
        const gap = 72;
        sheet.style.maxHeight = Math.max(220, Math.round(vv.height - gap)) + 'px';
    };
    vv.addEventListener('resize', _fdVVHandler);
    vv.addEventListener('scroll', _fdVVHandler);
    _fdVVHandler();
}
function _fdUnbindKeyboardLift() {
    const vv = window.visualViewport;
    const sheet = document.getElementById('fd-add-sheet');
    if (vv && _fdVVHandler) {
        vv.removeEventListener('resize', _fdVVHandler);
        vv.removeEventListener('scroll', _fdVVHandler);
    }
    _fdVVHandler = null;
    if (sheet) { sheet.style.bottom = ''; sheet.style.maxHeight = ''; }
}

// הסתרת המקלדת בעת גלילת רשימת התוצאות — חשוב ל-UI במובייל
function _fdAttachScrollBlur() {
    const box = document.getElementById('fd-results');
    if (!box || box.dataset.blurBound) return;
    // מסתיר מקלדת בגלילה — תוך שימור מיקום הגלילה כדי שהמסך לא "יקפוץ" כשהמקלדת יורדת
    const blur = () => {
        const s = document.getElementById('fd-search');
        if (s && document.activeElement === s) {
            const top = box.scrollTop;
            s.blur();
            requestAnimationFrame(() => { box.scrollTop = top; });
            setTimeout(() => { box.scrollTop = top; }, 60);  // אחרי שינוי ה-viewport ב-iOS
        }
    };
    box.addEventListener('scroll', blur, { passive: true });
    box.addEventListener('touchmove', blur, { passive: true });
    box.dataset.blurBound = '1';
}
function closeFoodAdd() {
    _fdUnbindKeyboardLift();
    document.getElementById('fd-add-overlay').style.display = 'none';
    document.getElementById('fd-add-sheet').classList.remove('open');
    _fdCompPickMode = false;
    document.body.classList.remove('fd-comp-pick');
}

function fdSetTab(tab, el) {
    _fdTab = tab;
    document.querySelectorAll('#fd-tabs .fd-tab').forEach(b => b.classList.toggle('active', b.dataset.fdtab === tab));
    fdRenderTab();
}

function fdRenderTab() {
    const box = document.getElementById('fd-results');
    if (!box) return;
    let foods = [];
    // מועדפים/אחרונים מדורגים לפי הארוחה הנוכחית (_fdMeal) — מזונות הארוחה קודם
    if (_fdTab === 'recent') foods = StorageManager.recentFoods(30, _fdMeal);
    else if (_fdTab === 'fav') foods = StorageManager.favoriteFoods(_fdMeal);
    else if (_fdTab === 'custom') foods = StorageManager.customFoods();
    if (!foods.length) {
        box.innerHTML = _fdTab === 'recent' ? emptyStateHtml('history', 'אין עדיין מזונות אחרונים', 'חפש מוצר למעלה')
            : _fdTab === 'fav' ? emptyStateHtml('star', 'אין מועדפים', 'סמן מזון בכוכב כדי שיופיע כאן')
            : emptyStateHtml('edit_note', 'אין מזונות מותאמים', 'צור באמצעות הכפתור למטה');
        return;
    }
    // טאב מותאמים — ארוחות שמורות בסקציה נפרדת מעל המזונות
    if (_fdTab === 'custom') {
        const meals = foods.filter(f => f.components && f.components.length);
        if (meals.length) {
            const others = foods.filter(f => !(f.components && f.components.length));
            _fdFoodCache = {};
            box.innerHTML = '<div class="fd-list-sec">ארוחות שמורות</div>';
            _fdRenderFoodList(meals, box, true);
            if (others.length) {
                box.insertAdjacentHTML('beforeend', '<div class="fd-list-sec">מזונות</div>');
                _fdRenderFoodList(others, box, true);
            }
            return;
        }
    }
    _fdRenderFoodList(foods, box);
}

function fdOnSearchInput(q) {
    clearTimeout(_fdSearchTimer);
    q = (q || '').trim();
    if (!q) { fdRenderTab(); return; }
    if (q.length < 2) {  // תו בודד — לא מחפשים עדיין (מונע 400 ורעש)
        const box = document.getElementById('fd-results');
        if (box) box.innerHTML = '<div class="fd-empty">הקלד לפחות 2 תווים…</div>';
        return;
    }
    _fdSearchTimer = setTimeout(() => fdDoSearch(q), 350);
}

// fdDoSearch (v16.88) — כל המקורות עוברים סינון+דירוג (_fdScore), והתואמים מסודרים
// בשכבות (החלטת משתמש): תועדו-בארוחה-הנוכחית → מועדפים → תועדו-אי-פעם → חומרי גלם
// → רשת מדורגת (צמ"ת>OFF>USDA) → cache לא-מתועד. התאמות חלקיות — רק מאחורי "הצג עוד".
async function fdDoSearch(q) {
    const box = document.getElementById('fd-results');
    if (!box) return;
    const seq = ++_fdSearchSeq;   // הבקשה הנוכחית; תוצאה ישנה תזוהה ותידחה
    _fdLastQuery = q; _fdLastFoods = []; _fdMoreFoods = [];

    // ── שלב מקומי (מיידי, offline) ──
    // "המזונות שלך" = תועדו אי-פעם או מועדפים, בהתאמה מלאה בלבד (≥50).
    const localScored = StorageManager.getFoodDb()
        .map(f => ({ f, sc: f.name ? _fdFoodScore(f, q) : 0 })).filter(x => x.sc > 0);
    const mine = StorageManager.sortUsedForSearch(
        localScored.filter(x => x.sc >= 50 && (x.f.lastUsed || x.f.favorite)).map(x => x.f), _fdMeal);
    const cacheStrong = localScored.filter(x => x.sc >= 50 && !(x.f.lastUsed || x.f.favorite))
        .sort((a, b) => b.sc - a.sc).map(x => x.f);
    const weakLocal = localScored.filter(x => x.sc < 50).sort((a, b) => b.sc - a.sc).map(x => x.f);
    const basics = BASIC_FOODS.map(f => ({ f, sc: _fdScore(f.name, q) })).filter(x => x.sc >= 50)
        .sort((a, b) => b.sc - a.sc).map(x => x.f);

    const strongNow = _fdDedup(mine.concat(basics).concat(cacheStrong));
    if (strongNow.length) _fdRenderSearchResults(strongNow, weakLocal, box);
    else box.innerHTML = '<div class="fd-loading">מחפש…</div>';

    try {
        const foods = await searchFoods(q);
        if (seq !== _fdSearchSeq) return;   // בקשה חדשה יותר כבר רצה — התעלם
        // דירוג תוצאות רשת: ציון רלוונטיות; שוברי שוויון — עדיפות מקור ואורך שם.
        // ציון 0 (התאמה על שדה צדדי בלבד, למשל רעש full-text של צמ"ת) — מוסתר לגמרי.
        // הערה: תוצאות רשת כבר לא נשמרות ל-DB כאן — קאש רק בבחירה בפועל (fdSelectFoodById).
        const srcPri = { tzameret: 0, off: 1, usda: 2 };
        const netScored = foods.map(f => ({ f, sc: _fdFoodScore(f, q) })).filter(x => x.sc > 0)
            .sort((a, b) => (b.sc - a.sc)
                || ((srcPri[a.f.source] != null ? srcPri[a.f.source] : 1) - (srcPri[b.f.source] != null ? srcPri[b.f.source] : 1))
                || ((a.f.name || '').length - (b.f.name || '').length));
        const netStrong = netScored.filter(x => x.sc >= 50).map(x => x.f);
        const netWeak = netScored.filter(x => x.sc < 50).map(x => x.f);

        const strong = _fdDedup(mine.concat(basics).concat(netStrong).concat(cacheStrong));
        const weak = _fdDedup(netWeak.concat(weakLocal));
        if (strong.length || weak.length) _fdRenderSearchResults(strong, weak, box);
        else if (!strongNow.length) {
            // אין תוצאות כלל → fallback יזום ל-AI (אם זמין), אחרת הודעה
            if (_fdAiAvailable()) { fdAiLookup(); return; }
            box.innerHTML = emptyStateHtml('search_off', 'לא נמצאו תוצאות', 'נסה שם אחר או צור מזון מותאם.');
        }
    } catch (e) {
        if (seq !== _fdSearchSeq) return;   // כשל של בקשה ישנה — אל תדרוס תוצאות חדשות
        if (!strongNow.length) {
            const offline = (typeof navigator !== 'undefined' && navigator.onLine === false);
            box.innerHTML = `<div class="fd-empty">${offline ? 'אין חיבור לרשת — חבר רשת ונסה שוב' : 'החיפוש נכשל — נסה שוב, או הוסף מזון מותאם'}</div>`;
        }
        // אם כבר מוצגות תוצאות מקומיות — הן נשארות כמות שהן (כולל שורת ה-AI)
    }
}

// ── רינדור תוצאות עם קאפ + "הצג עוד" ─────────────────────────────────
const _FD_SHOW_LIMIT = 12;
function _fdRenderSearchResults(strong, weak, box) {
    const head = strong.slice(0, _FD_SHOW_LIMIT);
    const shown = {};
    head.forEach(f => { shown[f.id] = 1; });
    const rest = strong.slice(_FD_SHOW_LIMIT).concat(weak).filter(f => !shown[f.id]);
    _fdLastFoods = head;
    _fdMoreFoods = rest;
    _fdRenderFoodList(head, box);
    if (rest.length) {
        box.insertAdjacentHTML('beforeend',
            `<button class="fd-more-row" onclick="fdShowMoreResults()">
                <span class="material-symbols-outlined">expand_more</span>
                <span>הצג עוד תוצאות (${rest.length})</span>
            </button>`);
    }
    _fdAppendAiAction(box);
}

function fdShowMoreResults() {
    const box = document.getElementById('fd-results');
    if (!box || !_fdMoreFoods.length) return;
    const btn = box.querySelector('.fd-more-row'); if (btn) btn.remove();
    const ai = box.querySelector('.fd-ai-row'); if (ai) ai.remove();
    _fdRenderFoodList(_fdMoreFoods, box, true);   // append — לא מאפס את _fdFoodCache
    _fdLastFoods = _fdLastFoods.concat(_fdMoreFoods);
    _fdMoreFoods = [];
    _fdAppendAiAction(box);
    haptic('light');
}

// זמינות ה-fallback של AI: יש מפתח Gemini ואנחנו לא offline
function _fdAiAvailable() {
    return !!StorageManager.getAIConfig().apiKey && !(typeof navigator !== 'undefined' && navigator.onLine === false);
}

// שורת "הערכת AI" קבועה מתחת לתוצאות — יזומה: לחיצה כשהתוצאות לא מתאימות.
// (משתמש ב-_fdLastQuery במקום inline ב-onclick כדי להימנע מבעיות escaping)
function _fdAppendAiAction(box) {
    if (!_fdAiAvailable() || !_fdLastQuery) return;
    box.insertAdjacentHTML('beforeend',
        `<button class="fd-ai-row" onclick="fdAiLookup()">
            <span class="material-symbols-outlined">auto_awesome</span>
            <span>לא מצאת? <b>הערכת&nbsp;AI</b> ל"${_fdEsc(_fdLastQuery)}"</span>
        </button>`);
}

// בקשת ערכים תזונתיים סטנדרטיים מ-Gemini (מזון גנרי = ערכים ידועים ואמינים)
async function _fdAiNutrition(q) {
    const config = StorageManager.getAIConfig();
    if (!config.apiKey) throw new Error('API_KEY_MISSING');
    const prompt = 'אתה מסד נתונים תזונתי. החזר ערכים תזונתיים סטנדרטיים ל-100 גרם של המזון: "' + q + '". ' +
        'החזר JSON בלבד: {"found": boolean, "name": string, "kcal": number, "protein": number, "carbs": number, "fat": number, "fiber": number|null}. ' +
        'fiber = סיבים תזונתיים ל-100 גרם; אם אינך בטוח החזר null במקום לנחש. ' +
        'name = שם תקני קצר בעברית. אם המחרוזת אינה מזון מוכר — found=false. אל תוסיף טקסט.';
    return _geminiRequest({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 150, responseMimeType: 'application/json' }
    }, { feature: 'הערכת AI למזון', json: true });
}

// ממיר תשובת AI לאובייקט מזון ושומר ב-DB (קאש → פעם הבאה מיידי + offline)
async function _fdAiFood(q) {
    const res = await _fdAiNutrition(q);
    if (!res || res.found === false || res.kcal == null) return null;
    const food = {
        id: 'ai:' + _fdNorm(q), name: res.name || q, brand: 'הערכת AI',
        barcode: null, source: 'gemini',
        per100: { kcal: Math.round(res.kcal), p: _fdR(res.protein), c: _fdR(res.carbs), f: _fdR(res.fat), fb: _fdRn(res.fiber) },
        servings: [{ label: '100 גרם', grams: 100 }]
    };
    StorageManager.upsertFoodToDb(food);
    return food;
}

// יזום ע"י המשתמש (או אוטומטית ב-0 תוצאות) — הערכת AI לשאילתה הנוכחית
async function fdAiLookup() {
    const box = document.getElementById('fd-results');
    const q = _fdLastQuery;
    if (!box || !q) return;
    if (!StorageManager.getAIConfig().apiKey) { showAlert('להערכת AI נדרש מפתח Gemini (הגדרות → AI Coach).'); return; }
    const seq = _fdSearchSeq;
    box.innerHTML = '<div class="fd-loading"><span class="material-symbols-outlined">auto_awesome</span> מעריך תזונה עם AI…</div>';
    try {
        const food = await _fdAiFood(q);
        if (seq !== _fdSearchSeq) return;   // המשתמש המשיך להקליד — התעלם
        if (food) { _fdRenderFoodList([food].concat(_fdLastFoods), box); return; }
        _fdRenderFoodList(_fdLastFoods, box);
        box.insertAdjacentHTML('beforeend', '<div class="fd-empty">ה-AI לא זיהה מזון מוכר בשם זה. נסה ניסוח אחר או צור מזון מותאם.</div>');
    } catch (e) {
        if (seq !== _fdSearchSeq) return;
        _fdRenderFoodList(_fdLastFoods, box);
        box.insertAdjacentHTML('beforeend', '<div class="fd-empty">הערכת ה-AI נכשלה — נסה שוב או צור מזון מותאם.</div>');
    }
}

const _FD_SRC_LABEL = { off: 'OFF', usda: 'USDA', basic: 'בסיסי', custom: 'מותאם', gemini: 'AI', tzameret: 'צמ"ת', meal: 'ארוחה' };
function _fdSrcChip(f) {
    const s = (f.source === 'basic' || f.brand === 'חומר גלם') ? 'basic' : (f.source || 'off');
    const lbl = _FD_SRC_LABEL[s] || '';
    return lbl ? `<span class="fd-src-chip src-${s}">${lbl}</span>` : '';
}
function _fdRenderFoodList(foods, box, append) {
    if (!append) _fdFoodCache = {};
    foods.forEach(f => { _fdFoodCache[f.id] = f; });
    const dbMap = new Map(StorageManager.getFoodDb().map(x => [x.id, x]));
    const dbIds = new Set(dbMap.keys());
    const html = foods.map(f => {
        const p = f.per100 || {};
        // מזון "יחידה" מאוחסן ב-per100 מוכפל ×100 (טריק התאמה למודל הפנימי) — לתצוגה יש לחלק חזרה
        const isUnit = f.baseUnit === 'unit';
        const dKcal = isUnit ? (p.kcal || 0) / 100 : (p.kcal || 0);
        const dP = isUnit ? (p.p || 0) / 100 : (p.p || 0);
        const dC = isUnit ? (p.c || 0) / 100 : (p.c || 0);
        const dF = isUnit ? (p.f || 0) / 100 : (p.f || 0);
        // ארוחה שמורה — מזון "יחידה" עם components; מוצגת כ"מנה" עם מספר מרכיבים
        const isMeal = !!(f.components && f.components.length);
        const per100Lbl = isMeal ? 'מנה' : isUnit ? 'יחידה' : f.baseUnit === 'ml' ? '100 מ"ל' : '100 ג\'';
        // כל חלק בתוך <bdi>: רצף "130 kcal · 100 ג'" (ספרות + לטינית) היה נבלע ברצף LTR אחד
        // ומוצג הפוך בשורה עברית — "ג' kcal · 100 130"
        const subParts = [isMeal ? f.components.length + ' מרכיבים' : '', (f.brand && f.brand !== 'חומר גלם') ? _fdEsc(f.brand) : '',
            `${_fdFmt(dKcal)} kcal`, per100Lbl].filter(Boolean);
        // עריכה: מזון מותאם/ארוחה שמורה, וגם מוצר סרוק (gemini) או OFF שכבר שמור במאגר — תיקון שם/ערכים או מחיקה
        const editable = f.source === 'custom' || f.source === 'meal' || ((f.source === 'gemini' || f.source === 'off') && dbIds.has(f.id));
        const editBtn = editable
            ? `<span class="fd-food-edit" role="button" aria-label="ערוך מזון" onclick="event.stopPropagation();fdEditCustomFood('${_fdEsc(f.id)}')"><span class="material-symbols-outlined">edit</span></span>` : '';
        // הוספה בלחיצה אחת — רק למזון שתועד בעבר (יש לו כמות אחרונה), ולא בבחירת מרכיב למנה
        const dbF = dbMap.get(f.id);
        const quick = (!_fdCompPickMode && _fdQuickPortion(f, dbF && dbF.lastPortion))
            ? `<span class="fd-quick" role="button" onclick="event.stopPropagation();fdQuickAdd('${_fdEsc(f.id)}',this)">הוסף</span>` : '';
        return `<button class="fd-food-row" onclick="fdSelectFoodById('${_fdEsc(f.id)}')">
            <div class="fd-food-main">
                <span class="fd-food-name">${_fdSrcChip(f)}${_fdEsc(f.name)}</span>
                <span class="fd-food-sub">${subParts.map(x => `<bdi>${x}</bdi>`).join(' · ')}</span>
                <span class="fd-entry-pcf"><i class="macro-p">ח ${Math.round(dP)}</i><i class="macro-c">פ ${Math.round(dC)}</i><i class="macro-f">ש ${Math.round(dF)}</i></span>
            </div>
            ${editBtn}
            <span class="fd-food-star ${f.favorite ? 'on' : ''}" role="button" onclick="event.stopPropagation();fdToggleFav('${_fdEsc(f.id)}',this)"><span class="material-symbols-outlined">star</span></span>
            ${quick}
        </button>`;
    }).join('');
    box.innerHTML = (append ? box.innerHTML : '') + html;
}

// ── 1 · הוספה בלחיצה אחת ─────────────────────────────────────────────
// _fdQuickPortion — מנת "הוספה מהירה": הכמות והיחידה של התיעוד האחרון, מתורגמות לגרמים
// באותו מיפוי של עורך הכמות (_fdComputeGrams). null = אין כמות אחרונה, או שהיחידה שלה כבר
// לא קיימת במזון (נערך בינתיים) — אז אין כפתור, והמשתמש עובר דרך עורך הכמות.
function _fdQuickPortion(food, last) {
    if (!food || !food.id || !food.per100 || (food.components && food.components.length)) return null;
    if (!last || !(Number(last.qty) > 0)) return null;
    const qty = Number(last.qty);
    const baseUnit = food.baseUnit || 'g';
    if (last.unit === 'g' || last.unit === 'ml') {
        if (baseUnit === 'unit') return null;   // מזון נספר — "גרם" גולמי אינו משקל אמיתי
        return { grams: qty, unit: last.unit, qtyVal: qty };
    }
    const servings = (food.servings && food.servings.length) ? food.servings : [{ label: '100 גרם', grams: 100 }];
    const sv = last.unitLabel ? servings.find(x => x && x.label === last.unitLabel) : servings[0];
    if (!sv) return null;
    return { grams: (sv.grams || 100) * qty, unit: 'serving', qtyVal: qty, gramsPerUnit: sv.grams, label: sv.label || null };
}

let _fdQuickTally = { n: 0, k: 0 };   // מה נוסף בהוספה מהירה מאז שהשיט נפתח
function _fdSyncTally() {
    const st = document.getElementById('fd-add-status');
    const done = document.getElementById('fd-add-done');
    const on = _fdQuickTally.n > 0;
    if (st) st.innerHTML = on ? `נוספו <b>${_fdQuickTally.n}</b> · <bdi><b>${_fdFmt(_fdQuickTally.k)}</b> kcal</bdi>` : 'נתוני מזון: Open Food Facts';
    if (st) st.classList.toggle('on', on);
    if (done) done.hidden = !on;
}

// הקשה על "הוסף" מתעדת; הקשה חוזרת על "נוסף" מבטלת את אותה הוספה. אין הודעת "בטל" על הוספה
// (החלטת משתמש) — הכפתור והמונה הם המשוב
const _fdQuickAdded = {};   // entryId → { date, entry } — הוספות מהירות שעוד ניתנות לביטול מהכפתור
function fdQuickAdd(id, el) {
    if (el && el.classList.contains('done')) { _fdQuickRemove(el.dataset.eid, el); haptic('light'); return; }
    const food = _fdFoodCache[id] || StorageManager.getFoodDb().find(f => f.id === id);
    if (!food) return;
    const g = _fdQuickPortion(food, StorageManager.getFoodLastPortion(food.id));
    if (!g) { fdSelectFoodById(id); return; }
    _fdEnsureDate();
    const date = _fdDate;
    const meal = _fdMeal || _fdMealLabels()[0];
    StorageManager.upsertFoodToDb(food);   // כמו fdSelectFoodById — מזון מהרשת נשמר רק בבחירה
    const entry = StorageManager.addFoodEntry(date, _fdBuildEntry(food, g, _fdNowTime(), meal));
    StorageManager.bumpFoodUsage(food.id, meal);
    _fdQuickAdded[entry.id] = { date, entry };
    _fdQuickTally.n++; _fdQuickTally.k += entry.kcal || 0;
    _fdSyncTally();
    if (el) { el.classList.add('done'); el.textContent = 'נוסף'; el.dataset.eid = entry.id; el.setAttribute('aria-label', 'בטל הוספה'); }
    _fdAfterLogChange();
    haptic('medium');
}
function _fdQuickRemove(eid, el) {
    const rec = eid && _fdQuickAdded[eid];
    if (!rec) return;
    delete _fdQuickAdded[eid];
    StorageManager.deleteFoodEntry(rec.date, eid);
    _fdQuickTally.n = Math.max(0, _fdQuickTally.n - 1);
    _fdQuickTally.k = Math.max(0, _fdQuickTally.k - (rec.entry.kcal || 0));
    _fdSyncTally();
    if (el && el.isConnected && el.dataset.eid === eid) {
        el.classList.remove('done'); el.textContent = 'הוסף'; delete el.dataset.eid; el.removeAttribute('aria-label');
    }
    _fdAfterLogChange();
}
function fdAddDone() { closeFoodAdd(); haptic('light'); }

// ── 4 · בחירת ארוחה בתוך שיט ההוספה ─────────────────────────────────
function _fdRenderAddMeals() {
    const box = document.getElementById('fd-add-meals');
    if (!box) return;
    const meals = _fdMealLabels();
    if (_fdMeal && meals.indexOf(_fdMeal) < 0) meals.push(_fdMeal);
    box.innerHTML = '<span class="fd-add-meals-lbl">הוספה ל</span>' + meals.map(m =>
        `<button class="fd-chip${m === _fdMeal ? ' active' : ''}" data-meal="${_fdEsc(m)}" onclick="fdPickAddMeal(this)">${_fdEsc(m)}</button>`).join('');
}
function fdPickAddMeal(el) {
    if (!el || el.dataset.meal === _fdMeal) return;
    _fdMeal = el.dataset.meal;
    _fdRenderAddMeals();
    // אחרונים/מועדפים מדורגים לפי הארוחה — רענון רק כשלא מוצגות תוצאות חיפוש
    const s = document.getElementById('fd-search');
    if (!s || !s.value.trim()) fdRenderTab();
    haptic('light');
}


// ── 14 · ניווט ימים: חזרה להיום + סוויפ על כרטיס הסיכום ─────────────
// הסוויפ רק על כרטיס הסיכום — על שורות הרשומות סוויפ שמאלה שמור למחיקה.
// כיוון RTL: גרירה ימינה = היום הבא (כמו החץ השמאלי), שמאלה = היום הקודם.
function fdGoToday() { fdSetDate(_blTodayStr()); haptic('light'); }
let _fdDaySwipeBound = false;
function _fdInitDaySwipe() {
    const scroll = document.getElementById('fd-scroll');
    if (!scroll || _fdDaySwipeBound) return;
    _fdDaySwipeBound = true;
    let x0 = 0, y0 = 0, on = false;
    scroll.addEventListener('touchstart', (e) => {
        on = e.touches.length === 1 && !_fdSel && !!e.target.closest('.fd-summary') && !e.target.closest('button');
        if (on) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }
    }, { passive: true });
    scroll.addEventListener('touchend', (e) => {
        if (!on) return;
        on = false;
        const t = e.changedTouches[0];
        const dx = t.clientX - x0, dy = t.clientY - y0;
        if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        fdShiftDay(dx > 0 ? 1 : -1);
    }, { passive: true });
    scroll.addEventListener('touchcancel', () => { on = false; }, { passive: true });
}

function fdToggleFav(id, el) {
    const on = StorageManager.toggleFavoriteFood(id);
    if (_fdFoodCache[id]) _fdFoodCache[id].favorite = on;
    if (el) { el.classList.toggle('on', on); }
    _fdSyncCloud();
    haptic('light');
}

function fdSelectFoodById(id) {
    const food = _fdFoodCache[id] || StorageManager.getFoodDb().find(f => f.id === id);
    if (!food) return;
    StorageManager.upsertFoodToDb(food);
    // ארוחה שמורה (יש components) — נפתחת ב-Meal Builder עם המרכיבים, לא בעורך כמות
    if (food.components && food.components.length) {
        const comps = food.components.map(c => ({ name: c.name, grams: c.grams, per100: Object.assign({}, c.per100), baseUnit: c.baseUnit || 'g' }));
        if (_fdCompPickMode) {
            // נבחרה כמרכיב למנה אחרת — פורס את מרכיביה במקום שורה אטומה אחת
            comps.forEach(c => _fdMealComponents.push(c));
            _fdCompPickMode = false;
            closeFoodAdd();
            _fdRenderComponents();
            haptic('medium');
            return;
        }
        _fdOpenMealBuilder({ name: food.name, components: comps, meal: _fdMeal, time: _fdNowTime(), editId: null, srcId: food.id });
        return;
    }
    if (_fdCompPickMode) { _fdAddComponentFromFood(food); return; }   // בחירת מרכיב למנה
    _fdOpenPortion(food, null);
}

// הוספת מזון שנבחר בחיפוש כמרכיב ב-Meal Builder (במקום פתיחת עורך הכמות)
function _fdAddComponentFromFood(food) {
    const per = food.per100 || { kcal: 0, p: 0, c: 0, f: 0 };
    // מזון "יחידה" מאוחסן ×100 פנימית (טריק per100) — מנרמלים לערך אמיתי ליחידה לפני הכנסה לרכיב המנה
    const isUnit = food.baseUnit === 'unit';
    const scale = isUnit ? 100 : 1;
    // ברירת מחדל גרמים: גודל מנה אם מוגדר (לא 100), אחרת 100
    const serv = (food.servings || []).find(s => s.grams && s.grams !== 100);
    _fdMealComponents.push({
        name: food.name, grams: serv ? serv.grams : 100, baseUnit: food.baseUnit || 'g',
        per100: { kcal: (per.kcal || 0) / scale, p: (per.p || 0) / scale, c: (per.c || 0) / scale, f: (per.f || 0) / scale,
                  fb: _fdFbOf(per) == null ? undefined : _fdRn(_fdFbOf(per) / scale) }
    });
    _fdCompPickMode = false;
    closeFoodAdd();          // סוגר את שיט החיפוש — ה-Meal Builder נשאר פתוח מתחתיו
    _fdRenderComponents();
    haptic('medium');
}

// ════════ PORTION EDITOR ════════
// _fdUnitToPickerVal — ממפה יחידה שמורה (רשומה או "נעשה בו שימוש לאחרונה") לערך
// ב-select. 'serving' נפתר לפי **התווית** ולא לפי אינדקס קבוע: למזון יכולות להיות
// כמה מנות (סקופ / 100 גרם), ו-'s0' עיוור היה מציג את הראשונה במקום זו שנבחרה.
function _fdUnitToPickerVal(servings, unit, unitLabel, fallbackUnit) {
    if (unit === 'serving') {
        const i = (servings || []).findIndex(sv => sv && sv.label === unitLabel);
        return 's' + (i >= 0 ? i : 0);
    }
    return unit || fallbackUnit || 's0';
}

// חשיפת "הוסף ליומן" כשמקלדת iOS עולה מעל שדה הכמות — השיט נדחף למעלה אבל הכפתור נשאר
// מעט מתחת לקצה הנראה. ממתינים שהמקלדת תתייצב (resize של visualViewport, עם גיבוי בזמן)
// וגוללים רק אם הכפתור באמת מוסתר — כך שדה הכמות והתצוגה המקדימה נשארים גלויים.
function _fdRevealSaveBtn() {
    const vv = window.visualViewport;
    let done = false;
    const reveal = () => {
        if (done) return;
        done = true;
        const btn = document.querySelector('#fd-portion-body .fd-save-btn');
        if (!btn) return;
        const visibleBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
        if (btn.getBoundingClientRect().bottom > visibleBottom - 8) {
            btn.scrollIntoView({ block: 'end', behavior: 'smooth' });
        }
    };
    if (vv) vv.addEventListener('resize', () => setTimeout(reveal, 60), { once: true });
    setTimeout(reveal, 450);
}

function _fdOpenPortion(food, entry) {
    _fdEnsureDate();           // עורך המנה נפתח גם מחוץ ליומן (צ'אט המאמן) — יום חייב להיות
    _fdCompPickMode = false;   // נתיב עורך כמות — לא מצב בחירת מרכיב
    _fdSelectedFood = food;
    _fdEditEntryId = entry ? entry.id : null;
    const sheet = document.getElementById('fd-portion-sheet');
    const body = document.getElementById('fd-portion-body');
    if (!sheet || !body) return;

    const servings = (food.servings && food.servings.length) ? food.servings : [{ label: '100 גרם', grams: 100 }];
    // יחידת הבסיס קובעת את אפשרות ה-fallback (כמות גולמית בלי "מנה"): גרם/מ"ל מאפשרים הזנה חופשית,
    // "יחידה" (מזון מותאם נפרד-ספירה, למשל ביצה) לא — כי הזנת "גרם" גולמי על מזון כזה תיתן ערך שגוי.
    // תמיד לפי המזון עצמו — אחרי "עריכת ערכי המוצר" ייתכן שהרשומה נושאת baseUnit ישן שכבר לא נכון.
    const baseUnit = food.baseUnit || 'g';
    const fallbackUnit = baseUnit === 'unit' ? null : (baseUnit === 'ml' ? 'ml' : 'g');
    const fallbackOpt = fallbackUnit ? `<option value="${fallbackUnit}">${fallbackUnit === 'ml' ? 'מ"ל' : 'גרם'}</option>` : '';
    const unitOpts = servings.map((s, i) => `<option value="s${i}">${_fdEsc(s.label)}</option>`).join('') + fallbackOpt;
    // ברירת מחדל לתיעוד חדש: הכמות והיחידה שבהן המזון תועד לאחרונה. אין היסטוריה
    // (מזון חדש) → ההתנהגות הישנה: מנה מוגדרת אם יש, אחרת 100 גרם.
    // בעריכת רשומה קיימת — תמיד ערכי הרשומה עצמה, לא ה"אחרון".
    const last = (!entry && food.id && typeof StorageManager.getFoodLastPortion === 'function')
        ? StorageManager.getFoodLastPortion(food.id) : null;
    const qty = entry ? entry.qty
        : (last ? last.qty : (servings[0].grams && servings[0].grams !== 100 ? 1 : 100));
    const unit = entry ? _fdUnitToPickerVal(servings, entry.unit, entry.unitLabel, fallbackUnit)
        : (last ? _fdUnitToPickerVal(servings, last.unit, last.unitLabel, fallbackUnit)
                : (servings[0].grams && servings[0].grams !== 100 ? 's0' : (fallbackUnit || 's0')));
    const time = entry ? entry.time : _fdNowTime();
    const curMeal = entry ? entry.meal : _fdMeal;

    // מזון שנוצר מ-AI (סריקת תווית/ברקוד לא מזוהה) — השם ניתן לעריכה ונשמר גם למאגר
    const nameEditable = food.source === 'gemini';
    // עריכת ערכי המוצר זמינה כבר כאן (סרוק/OFF/מותאם) — בלי לעבור דרך טאב "אחרונים"
    const canEditFood = food.source === 'gemini' || food.source === 'off' || food.source === 'custom';
    body.innerHTML = `
        <div class="fd-portion-title">${nameEditable
            ? `<input type="text" id="fd-portion-name" class="fd-portion-name-input" value="${_fdEsc(food.name)}" maxlength="80" placeholder="שם המוצר" aria-label="שם המוצר"><small class="fd-portion-name-hint"><span class="material-symbols-outlined">edit</span> ניתן לערוך את השם</small>`
            : _fdEsc(food.name)}${food.brand ? `<small>${_fdEsc(food.brand)}</small>` : ''}</div>
        ${canEditFood ? `<button type="button" class="fd-edit-food-btn" onclick="fdEditFromPortion()"><span class="material-symbols-outlined">edit</span>עריכת ערכי המוצר</button>` : ''}
        <div class="fd-portion-row">
            <label class="fd-field fd-field--qty"><span>כמות</span><input type="number" id="fd-qty" inputmode="decimal" min="0" step="any" value="${qty}" oninput="_fdUpdatePreview()" onfocus="_fdRevealSaveBtn()"></label>
            <label class="fd-field fd-field--unit"><span>יחידה</span><select id="fd-unit" onchange="_fdRenderQrow();_fdUpdatePreview()">${unitOpts}</select></label>
            <label class="fd-field fd-field--time"><span>שעה</span><input type="time" id="fd-time" value="${time}"></label>
        </div>
        <div class="fd-qrow" id="fd-qrow"></div>
        <div class="fd-meal-chips" id="fd-meal-chips">${_fdMealChipsHTML(curMeal)}</div>
        <div class="fd-preview" id="fd-preview"></div>
        <div class="fd-portion-actions">
            ${_fdEditEntryId ? `<button class="fd-del-btn" onclick="fdDeleteCurrentEntry()"><span class="material-symbols-outlined">delete</span></button>` : ''}
            <button class="fd-save-btn" onclick="fdSavePortion()">${_fdEditEntryId ? 'עדכן' : 'הוסף ליומן'}</button>
        </div>`;
    // unit ברירת מחדל; אם יחידת הרשומה כבר לא קיימת (המזון נערך בינתיים) — איפוס לכמות 1
    const us = document.getElementById('fd-unit');
    if (us) {
        us.value = unit;
        if (us.value !== unit) { us.selectedIndex = 0; const q = document.getElementById('fd-qty'); if (q) q.value = 1; }
    }
    _fdRenderQrow();
    _fdMeal = curMeal;
    document.getElementById('fd-portion-overlay').style.display = 'block';
    sheet.classList.add('open');
    _fdUpdatePreview();
    _fdBackfillFiber(food);
}

// _fdBackfillFiber — השלמת סיבים למזון מהקאש שנשמר לפני שהשדה היה קיים.
// הטאבים "אחרונים"/"מועדפים" קוראים ישירות מ-KEY_FOOD_DB ואינם עוברים ברשת, ולכן
// בלי זה המזונות השכיחים ביותר היו ממשיכים להיכתב ליומן בלי סיבים גם אחרי v19.6.0.
// מכוון — קדימה בלבד: משלים את **המזון** במאגר, לא רשומות עבר. רשומות שכבר תועדו
// שומרות על ה-per100 המוקפא שלהן.
// מכוסה כל מקור בעל מזהה יציב:
//   basic:<i>  — הטבלה המובנית, פתרון מקומי מיידי בלי רשת
//   off:<ברקוד> — משיכה חוזרת מ-Open Food Facts
//   tz:<sml>   — datastore_search עם filters על smlmitzrach
//   usda:<fdcId> — שליפת פריט בודד (דורש מפתח USDA; בלעדיו פשוט מדולג)
// לא מכוסים במכוון: custom/gemini (ערכים של המשתמש או של הסריקה — לא נדרסים),
// ו-meal (ארוחה שמורה — הסיבים נגזרים מהמרכיבים ב-fdSaveMeal).
// אחת למזון (_fdFbTried), ובכשל/אופליין פשוט לא קורה כלום.
const _fdFbTried = {};
async function _fdBackfillFiber(food) {
    if (!food || _fdFbOf(food.per100) != null) return;
    if (food.edited) return;   // תוקן ידנית — לא נדרס בשום מקרה

    const id = String(food.id || '');

    // מקור מקומי — פתרון מיידי, בלי רשת: הטבלה המובנית כבר נושאת סיבים מאז v19.6.1,
    // אבל עותקים שנשמרו לקאש לפני כן לא. משווים לפי id ומשלימים במקום.
    if (id.indexOf('basic:') === 0) {
        const src = BASIC_FOODS.find(f => f.id === id);
        const fb = src && _fdFbOf(src.per100);
        if (fb == null) return;
        food.per100 = Object.assign({}, food.per100, { fb });
        StorageManager.upsertFoodToDb({ id: food.id, per100: food.per100 });
        if (_fdSelectedFood === food && document.getElementById('fd-preview')) _fdUpdatePreview();
        return;
    }

    let key = null, fetchFresh = null;
    // ברקוד = מזהה מוצר, לא מזהה מקור. מוצר שנקלט מסריקת תווית (source:'gemini') אך
    // נושא ברקוד הוא אותו מוצר בדיוק שב-OFF, ולכן ניתן להשלמה. ההגבלה הקודמת
    // ל-source:'off' בלבד חסמה בדיוק את המקרה הזה — מוצר שנסרק מתווית שלא פירטה
    // סיבים נשאר בלי סיבים לנצח. בטוח: מדובר במילוי שדה **חסר** בלבד — הפונקציה
    // יוצאת מיד כשקיים ערך, ו-edited (תיקון ידני) חסום ממילא. kcal/מאקרו לא נוגעים.
    if (food.barcode && food.source !== 'custom' && food.source !== 'meal') {
        key = 'off:' + food.barcode;
        fetchFresh = () => lookupBarcode(String(food.barcode));
    } else if (food.source === 'tzameret' && /^tz:(.+)$/.test(id)) {
        const sml = id.slice(3);
        key = 'tz:' + sml;
        fetchFresh = () => lookupTzameret(sml);
    } else if (food.source === 'usda' && /^usda:(.+)$/.test(id)) {
        const fdc = id.slice(5);
        key = 'usda:' + fdc;
        fetchFresh = () => lookupUsdaFood(fdc);
    }
    if (!key || _fdFbTried[key]) return;
    _fdFbTried[key] = 1;

    // כותבים רק למזון שכבר במאגר — upsert על מזון שאינו שם היה יוצר רשומה חלקית ללא שם
    const inDb = StorageManager.getFoodDb().some(f => f.id === food.id
        || (f.barcode && food.barcode && String(f.barcode) === String(food.barcode)));
    try {
        const fresh = await fetchFresh();
        const fb = fresh && _fdFbOf(fresh.per100);
        if (fb == null) return;
        food.per100 = Object.assign({}, food.per100, { fb });
        if (inDb) StorageManager.upsertFoodToDb({ id: food.id, barcode: food.barcode || null, per100: food.per100 });
        // רענון רק אם המשתמש עדיין על אותו מזון — אחרת נדרוס תצוגה של מזון אחר
        if (_fdSelectedFood === food && document.getElementById('fd-preview')) _fdUpdatePreview();
    } catch (e) { /* אופליין/כשל רשת — הסיבים פשוט לא מושלמים הפעם */ }
}

// ── שורת כמות מהירה (v19.18): ערכים מוכנים לפי היחידה, ומינוס/פלוס בקצוות ──
// גרם/מ"ל: 50–200, צעד 10 · מנה: ½–2, צעד ½ · מזון נספר (ביצה): 1–4, צעד 1
function _fdQKind() {
    const us = document.getElementById('fd-unit');
    if (!us) return null;
    if (us.value === 'g' || us.value === 'ml') return { vals: [50, 100, 150, 200], step: 10 };
    if (_fdSelectedFood && _fdSelectedFood.baseUnit === 'unit') return { vals: [1, 2, 3, 4], step: 1 };
    return { vals: [0.5, 1, 1.5, 2], step: 0.5 };
}
function _fdRenderQrow() {
    const row = document.getElementById('fd-qrow');
    const k = _fdQKind();
    if (!row || !k) return;
    row.innerHTML = `<button type="button" class="fd-qstep" onclick="fdQStep(-1)" aria-label="הפחת">−</button>`
        + k.vals.map(v => `<button type="button" class="fd-qchip" data-q="${v}" onclick="fdQSet(${v})">${v === 0.5 ? '½' : v}</button>`).join('')
        + `<button type="button" class="fd-qstep" onclick="fdQStep(1)" aria-label="הוסף">+</button>`;
    _fdSyncQrow();
}
function _fdSyncQrow() {
    const row = document.getElementById('fd-qrow'), q = document.getElementById('fd-qty');
    if (!row || !q) return;
    const v = Number(q.value);
    row.querySelectorAll('.fd-qchip').forEach(c => c.classList.toggle('active', Number(c.dataset.q) === v));
}
function fdQSet(v) {
    const q = document.getElementById('fd-qty');
    if (!q) return;
    q.value = v;
    _fdUpdatePreview();
    haptic('light');
}
function fdQStep(d) {
    const q = document.getElementById('fd-qty'), k = _fdQKind();
    if (!q || !k) return;
    const next = Math.max(0, Math.round(((Number(q.value) || 0) + d * k.step) * 100) / 100);
    q.value = next;
    _fdUpdatePreview();
    haptic('light');
}

// _fdAfterLine — "אחרי ההוספה": מה יישאר מהיעד היומי. ביום בבעלות MFP הרשומה לא משנה
// את הסיכום, ולכן השורה לא מוצגת. בעריכה — בלי הרשומה הנערכת עצמה.
function _fdAfterLine(m) {
    const tg = StorageManager.getTargetsForDate(_fdDate) || {};
    const kT = Number(tg.kcal) || 0;
    if (!kT) return '';
    const daily = (StorageManager.getNutritionDaily() || []).find(d => d.date === _fdDate);
    if (daily && (daily.src == null || daily.src === 'mfp')) return '';
    const day = StorageManager.getFoodLogDay(_fdDate).filter(e => e.id !== _fdEditEntryId);
    const k = day.reduce((a, e) => a + (+e.kcal || 0), 0) + (m.kcal || 0);
    const p = day.reduce((a, e) => a + (+e.p || 0), 0) + (m.p || 0);
    const leftK = Math.round(kT - k);
    const kTxt = leftK >= 0 ? `יישארו <bdi><b>${_fdFmt(leftK)}</b> kcal</bdi>` : `מעל היעד ב-<bdi><b>${_fdFmt(-leftK)}</b> kcal</bdi>`;
    const pT = Number(tg.p) || 0;
    const leftP = Math.round(pT - p);
    const pTxt = !pT ? '' : (leftP > 0 ? ` · חסרים <bdi><b>${leftP}</b> ג' חלבון</bdi>` : ' · יעד החלבון הושג');
    return `<div class="fd-preview-after">${_fdEditEntryId ? 'אחרי העדכון' : 'אחרי ההוספה'} ${kTxt}${pTxt}</div>`;
}

function _fdPickMeal(el) {
    _fdMeal = el.dataset.meal;
    const wrap = el.closest('.fd-meal-chips') || document;
    wrap.querySelectorAll('.fd-chip').forEach(c => c.classList.toggle('active', c === el));
}

function _fdComputeGrams() {
    const qty = Number(document.getElementById('fd-qty').value) || 0;
    const unitSel = document.getElementById('fd-unit').value;
    if (unitSel === 'g' || unitSel === 'ml') return { grams: qty, unit: unitSel, qtyVal: qty };
    const idx = parseInt(unitSel.slice(1), 10);
    const serv = (_fdSelectedFood.servings || [])[idx] || { grams: 100 };
    return { grams: (serv.grams || 100) * qty, unit: 'serving', qtyVal: qty, gramsPerUnit: serv.grams, label: serv.label || null };
}

function _fdMacrosFor(grams, food) {
    const p100 = (food || _fdSelectedFood).per100;
    const f = grams / 100;
    const fb100 = _fdFbOf(p100);
    // סיבים נגררים רק כשהמזון נושא ערך. אין ערך → השדה נשאר undefined, לא 0.
    return { kcal: Math.round(p100.kcal * f), p: _fdR(p100.p * f), c: _fdR(p100.c * f), f: _fdR(p100.f * f),
             fb: fb100 == null ? undefined : _fdRn(fb100 * f) };
}

// _fdFiberOfDay — סכום הסיבים של היום + כיסוי. חסר אינו אפס: רשומה בלי fb אינה
// תורמת 0 אלא מסמנת שהתמונה חלקית — ומכאן ה-"+" ליד המספר בכרטיס הסיכום.
function _fdFiberOfDay(entries) {
    let sum = 0, complete = 0, any = false;
    (entries || []).forEach(e => {
        const v = _fdFbOf(e);
        if (v == null) return;
        sum += v; any = true;
        if (!e.fbPartial) complete++;
    });
    return { sum: any ? Math.round(sum * 10) / 10 : null, complete, total: (entries || []).length };
}

// תווית סיכום הכמות בעורך המנה — מציגה משקל/נפח כולל למזון רגיל, אך לא ל"יחידה"
// (מזון נספר, כמו ביצה) — כי gramsPerUnit=1 שם הוא טריק פנימי בלבד ולא משקל אמיתי.
function _fdQtyDisplayLabel(g) {
    const baseUnit = (_fdSelectedFood && _fdSelectedFood.baseUnit) || 'g';
    if (g.unit === 'serving' && baseUnit === 'unit') {
        const lbl = (g.label && g.label !== '1 יחידה') ? g.label : 'יחידות';
        return `${_fdR(g.qtyVal)} ${lbl}`;
    }
    if (g.unit === 'ml') return `${Math.round(g.grams)} מ"ל`;
    return `${Math.round(g.grams)} ${baseUnit === 'ml' ? 'מ"ל' : 'גרם'}`;
}

function _fdUpdatePreview() {
    const prev = document.getElementById('fd-preview');
    if (!prev || !_fdSelectedFood) return;
    const g = _fdComputeGrams();
    const m = _fdMacrosFor(g.grams);
    const mismatch = _fdKcalMismatch(m.kcal, m.p, m.c, m.f);
    // סיבים חסרים מוצגים כ-"—" רק כשהוגדר יעד סיבים (סימן שהמדד מעניין את המשתמש).
    // בלי זה מוצר שאינו ב-OFF — נפוץ במוצרים ישראליים — נשאר בלי סיבים בלי שום חיווי,
    // והמשתמש אינו יודע שהפתרון הוא "עריכת ערכי המוצר" כאן ממש מעל.
    const _fbTgt = Number((StorageManager.getTargetsForDate(_fdDate) || {}).fb) || 0;
    const fbTxt = m.fb != null ? ` · סיבים ${m.fb}g`
        : (_fbTgt > 0 ? ' · <span class="fd-preview-miss">סיבים — הוסף בעריכת ערכי המוצר</span>' : '');
    // פיצול אחוזי הקלוריות מחליף את שורת הגרמים (הגרמים במקרא); בלי מאקרו — השורה הישנה
    // רינדור חוזר (הקלדת כמות) — בלי לבנות את הפס מחדש באנימציה בכל הקשה
    const split = _fdSplitHTML(m.p, m.c, m.f, { ctx: 'item', still: !!prev.querySelector('.fd-ms') });
    const fbLine = m.fb != null ? `סיבים ${m.fb}g`
        : (_fbTgt > 0 ? '<span class="fd-preview-miss">סיבים — הוסף בעריכת ערכי המוצר</span>' : '');
    prev.innerHTML = `<span class="fd-preview-kcal">${m.kcal}<small>kcal</small></span>
        ${split ? `<div class="fd-preview-split">${split}</div>${fbLine ? `<span class="fd-preview-pcf">${fbLine}</span>` : ''}`
            : `<span class="fd-preview-pcf">חלבון ${m.p}g · פחמימה ${m.c}g · שומן ${m.f}g${fbTxt}</span>`}
        <span class="fd-preview-g">${_fdQtyDisplayLabel(g)}</span>
        ${mismatch ? `<div class="fd-kcal-warn"><span class="material-symbols-outlined inline-arrow">warning</span> הקלוריות לא תואמות את פירוט המאקרו (סטייה ${Math.round(mismatch * 100)}%) — ייתכן נתון מקור שגוי</div>` : ''}
        ${_fdAfterLine(m)}`;
    _fdSyncQrow();
}

function fdSavePortion() {
    if (!_fdSelectedFood) return;
    const g = _fdComputeGrams();
    const time = document.getElementById('fd-time').value || _fdNowTime();
    const food = _fdSelectedFood;
    // שם ערוך (מזון מסריקת תווית/AI) — עדכון האובייקט וגם רשומת המאגר (לפי id/ברקוד),
    // כך שסריקת ברקוד עתידית תחזיר את השם המתוקן
    const nameInput = document.getElementById('fd-portion-name');
    if (nameInput) {
        const newName = nameInput.value.trim();
        if (newName && newName !== food.name) {
            food.name = newName;
            const inDb = StorageManager.getFoodDb().some(f => f.id === food.id || (f.barcode && food.barcode && f.barcode === food.barcode));
            if (inDb) StorageManager.upsertFoodToDb({ id: food.id, barcode: food.barcode || null, name: newName });
        }
    }
    const entry = _fdBuildEntry(food, g, time, _fdMeal || _fdMealLabels()[0]);
    if (_fdEditEntryId) {
        StorageManager.updateFoodEntry(_fdDate, _fdEditEntryId, entry);
    } else {
        StorageManager.addFoodEntry(_fdDate, entry);
        if (food.id) StorageManager.bumpFoodUsage(food.id, entry.meal);
    }
    // ברירת המחדל לפעם הבאה — נשמרת גם בעדכון רשומה, כי תיקון כמות הוא בדיוק
    // האינדיקציה החזקה ביותר למה שהמשתמש באמת אוכל
    if (food.id && typeof StorageManager.setFoodLastPortion === 'function') {
        StorageManager.setFoodLastPortion(food.id, { qty: entry.qty, unit: entry.unit, unitLabel: entry.unitLabel });
    }
    closeFoodPortion();
    closeFoodAdd();
    fdRender();
    // תיעוד יכול להגיע גם כשהיומן עצמו סגור (טופס המזון של המאמן) — ואז closeFoodDiary
    // לא ירוץ ולא ירענן את כרטיסי הבית
    try { if (typeof renderHomeTodayCards === 'function') renderHomeTodayCards(); } catch (e) {}
    _fdSyncCloud();
    haptic('medium');
}

// _fdBuildEntry — רשומת יומן ממזון + כמות מחושבת (g כמו ב-_fdComputeGrams). מקור אחד לשלושת
// מסלולי התיעוד: עורך הכמות, הוספה מהירה, ופריטים נפרדים מטקסט חופשי.
function _fdBuildEntry(food, g, time, meal) {
    const m = _fdMacrosFor(g.grams, food);
    return {
        name: food.name, brand: food.brand || '', source: food.source || 'off', barcode: food.barcode || null,
        meal, time,
        // ל"יחידה" ללא משקל gramsPerUnit=1 הוא טריק פנימי — לא נשמר, כדי שלא ידלוף לתצוגה כ"1 גרם".
        // unitLabel — שם היחידה שנבחרה (סקופ/פרוסה...) לשחזור נאמן בעריכה ובתצוגת היומן.
        qty: g.qtyVal, unit: g.unit, gramsPerUnit: (food.baseUnit === 'unit') ? null : (g.gramsPerUnit || null),
        unitLabel: g.unit === 'serving' ? (g.label || null) : null, baseUnit: food.baseUnit || 'g',
        per100: food.per100, kcal: m.kcal, p: m.p, c: m.c, f: m.f,
        // fb נכתב רק כשידוע — רשומה בלי השדה = "לא ידוע", לא "אפס סיבים"
        ...(m.fb != null ? { fb: m.fb } : {}),
        // ארוחה שמורה שחלק ממרכיביה ללא נתון — הרצפה ממשיכה להיות מסומנת
        ...(m.fb != null && food.fbPartial ? { fbPartial: true } : {})
    };
}

// _fdSyncCloud — מעלה את הקונפיג (כולל יומן/מאגר המזון) לענן אחרי כל שינוי תזונה.
// debounced לאיחוד עריכות מהירות; autoSaveConfigToCloud מדלג בשקט ללא Firebase.
let _fdCloudTimer = null;
function _fdSyncCloud() {
    if (typeof autoSaveConfigToCloud !== 'function') return;
    if (_fdCloudTimer) clearTimeout(_fdCloudTimer);
    _fdCloudTimer = setTimeout(() => { _fdCloudTimer = null; autoSaveConfigToCloud(); }, 1200);
}

function closeFoodPortion() {
    document.getElementById('fd-portion-overlay').style.display = 'none';
    document.getElementById('fd-portion-sheet').classList.remove('open');
}

function fdEditEntry(id) {
    // נגיעה שסגרה שורת סוויפ פתוחה (או סיימה גרירה) — לא נחשבת כלחיצה על הרשומה
    if (_fdSwipeSuppressClick) { _fdSwipeSuppressClick = false; return; }
    if (_fdLpSuppressClick) { _fdLpSuppressClick = false; return; }   // הקשה שסיימה לחיצה ארוכה
    if (_fdSel) { _fdSelToggle(id); return; }
    const entry = StorageManager.getFoodLogDay(_fdDate).find(e => e.id === id);
    if (!entry) return;
    // רשומת מנה מורכבת → Meal Builder (עריכת מרכיבים)
    if (entry.components && entry.components.length) {
        _fdOpenMealBuilder({
            name: entry.name,
            components: entry.components.map(c => ({ name: c.name, grams: c.grams, per100: c.per100, baseUnit: c.baseUnit || 'g' })),
            meal: entry.meal, time: entry.time, editId: entry.id
        });
        return;
    }
    // שחזור אובייקט מזון מתוך הרשומה — baseUnit נשמר על הרשומה עצמה (ברירת מחדל 'g' לרשומות ישנות)
    const baseUnit = entry.baseUnit || 'g';
    let servings;
    if (baseUnit === 'unit') {
        // מזון נספר (טריק ×100) — יחידה בלבד, ללא אפשרות גרמים (grams=1 פנימי, לא משקל אמיתי)
        servings = [{ label: entry.unitLabel || '1 יחידה', grams: 1 }];
    } else if (entry.gramsPerUnit && entry.gramsPerUnit !== 100) {
        servings = [{ label: entry.unitLabel || `מנה (${entry.gramsPerUnit} ג')`, grams: entry.gramsPerUnit }, { label: '100 גרם', grams: 100 }];
    } else {
        servings = [{ label: baseUnit === 'ml' ? '100 מ"ל' : '100 גרם', grams: 100 }];
    }
    const food = { id: entry.barcode ? 'off:' + entry.barcode : 'log:' + id, name: entry.name, brand: entry.brand, barcode: entry.barcode, source: entry.source, per100: entry.per100, servings, baseUnit };
    _fdOpenPortion(food, entry);
}

function fdDeleteCurrentEntry() {
    if (!_fdEditEntryId) return;
    const id = _fdEditEntryId;
    closeFoodPortion();
    _fdDeleteWithUndo(_fdDate, id);
    haptic('warning');
}

// ── מזון מותאם (custom) ──────────────────────────────────────────────
// תווית שדה הקלוריות לפי יחידת הבסיס שנבחרה
function _fdCustomKcalLabel(unit) {
    return unit === 'ml' ? 'קלוריות / 100 מ"ל' : unit === 'unit' ? 'קלוריות ליחידה' : 'קלוריות / 100 גרם';
}
function _fdCustomUnitChanged() {
    const sel = document.getElementById('fd-c-unit');
    const lbl = document.getElementById('fd-c-kcal-label');
    if (sel && lbl) lbl.textContent = _fdCustomKcalLabel(sel.value);
    const extra = document.getElementById('fd-c-unit-extra');
    if (extra && sel) extra.style.display = sel.value === 'unit' ? 'block' : 'none';
}
function _fdCustomCheckMismatch() {
    const warnEl = document.getElementById('fd-c-warn');
    if (!warnEl) return;
    const kcal = Number(document.getElementById('fd-c-kcal').value) || 0;
    const p = Number(document.getElementById('fd-c-p').value) || 0;
    const c = Number(document.getElementById('fd-c-c').value) || 0;
    const f = Number(document.getElementById('fd-c-f').value) || 0;
    const mismatch = _fdKcalMismatch(kcal, p, c, f);
    warnEl.innerHTML = mismatch ? `<span class="material-symbols-outlined inline-arrow">warning</span> הקלוריות שהוזנו לא תואמות את חלבון/פחמימה/שומן (סטייה ${Math.round(mismatch * 100)}%) — בדוק את הערכים` : '';
}

// food=null → יצירת מזון מותאם חדש; food קיים → עריכה במקום (אותו id, משמר היסטוריית שימוש/מועדפים)
function _fdShowCustomFoodForm(food) {
    _fdEnsureDate();           // "שמור ותעד" מכאן מגיע ל-addFoodEntry — גם כשהיומן מעולם לא נפתח
    const sheet = document.getElementById('fd-portion-sheet');
    const body = document.getElementById('fd-portion-body');
    if (!sheet || !body) return;
    _fdEditEntryId = null;
    _fdSelectedFood = null;
    _fdReturnToPortion = false;   // מאותחל כאן; fdEditFromPortion מדליק מחדש אחרי הקריאה
    _fdReturnEntryId = null;
    _fdEditCustomFoodId = food ? food.id : null;
    _fdEditCustomFoodSrc = food ? (food.source || 'custom') : null;
    const editMode = !!food;
    const isScanned = editMode && food.source === 'gemini';
    const isOff = editMode && food.source === 'off';
    const storedUnit = editMode ? (food.baseUnit || 'g') : 'g';
    const hasUnitW = editMode && Number(food.unitGrams) > 0;
    // מצב "יחידה" בטופס: מזון unit ותיק (טריק ×100) או מזון עם משקל יחידה מוגדר (per100 אמיתי + serving)
    const baseUnit = (storedUnit === 'unit' || hasUnitW) ? 'unit' : storedUnit;
    const p = editMode ? (food.per100 || {}) : {};
    // הצגה ליחידה: טריק ×100 → חלוקה ב-100; משקל יחידה ידוע → per100 אמיתי × משקל/100
    const factor = storedUnit === 'unit' ? 0.01 : hasUnitW ? Number(food.unitGrams) / 100 : 1;
    const vKcal = editMode ? _fdR((p.kcal || 0) * factor) : '';
    const vP = editMode ? _fdR((p.p || 0) * factor) : '';
    const vC = editMode ? _fdR((p.c || 0) * factor) : '';
    const vF = editMode ? _fdR((p.f || 0) * factor) : '';
    // סיבים — ריק כשאין ערך במזון (ולא 0), כדי שעריכה לא תמציא נתון שלא היה
    const vFb = (editMode && _fdFbOf(p) != null) ? _fdR(_fdFbOf(p) * factor) : '';
    const vUnitName = editMode ? (food.unitName || '') : '';
    const vUnitGrams = hasUnitW ? Number(food.unitGrams) : '';
    if (!editMode) { const meals = _fdMealLabels(); _fdMeal = meals[0]; }
    body.innerHTML = `
        <div class="fd-portion-title">${isScanned ? 'עריכת מוצר סרוק' : isOff ? 'עריכת מוצר' : editMode ? 'עריכת מזון מותאם' : 'מזון מותאם'}${
            editMode && food.barcode ? `<small>ברקוד: ${_fdEsc(food.barcode)}</small>`
            : (!editMode && _fdPendingBarcode ? `<small>ברקוד ${_fdEsc(_fdPendingBarcode)} — יישמר עם המזון, והסריקה הבאה תמצא אותו</small>` : '')}</div>
        ${editMode ? '' : `<button type="button" class="fd-paste-toggle" onclick="_fdTogglePasteBox()">
            <span class="material-symbols-outlined">content_paste</span>הדבקת ערכים תזונתיים מטקסט
        </button>
        <div class="fd-paste-box" id="fd-paste-box" style="display:none">
            <textarea id="fd-paste-text" rows="4" placeholder="הדבק טקסט תווית תזונתית — המערכת תזהה קלוריות, חלבון, פחמימה ושומן"></textarea>
            <button type="button" class="fd-paste-parse" onclick="fdParsePastedNutrition()"><span class="material-symbols-outlined">auto_fix_high</span>זהה ומלא</button>
            <div class="fd-paste-msg" id="fd-paste-msg"></div>
        </div>`}
        <label class="fd-field fd-field--full"><span>שם</span><input type="text" id="fd-c-name" value="${_fdEsc(editMode ? food.name : '')}" placeholder="לדוגמה: חביתה ביתית"></label>
        <label class="fd-field fd-field--full"><span>יחידת מידה</span>
            <select id="fd-c-unit" onchange="_fdCustomUnitChanged()">
                <option value="g" ${baseUnit === 'g' ? 'selected' : ''}>גרם</option>
                <option value="ml" ${baseUnit === 'ml' ? 'selected' : ''}>מ"ל</option>
                <option value="unit" ${baseUnit === 'unit' ? 'selected' : ''}>יחידה</option>
            </select>
        </label>
        <div id="fd-c-unit-extra" style="display:${baseUnit === 'unit' ? 'block' : 'none'}">
            <div class="fd-portion-row">
                <label class="fd-field"><span>שם היחידה</span><input type="text" id="fd-c-unit-name" value="${_fdEsc(vUnitName)}" maxlength="30" placeholder="סקופ / פרוסה / כף"></label>
                <label class="fd-field"><span>משקל יחידה בגרמים</span><input type="number" id="fd-c-unit-grams" inputmode="decimal" min="0" step="any" value="${vUnitGrams}" placeholder="אופציונלי"></label>
            </div>
            <small class="fd-unit-hint">בהזנת משקל, ערכי 100 גרם יחושבו אוטומטית ויתאפשר תיעוד גם לפי גרמים</small>
        </div>
        <div class="fd-portion-row">
            <label class="fd-field"><span id="fd-c-kcal-label">${_fdCustomKcalLabel(baseUnit)}</span><input type="number" id="fd-c-kcal" inputmode="decimal" min="0" value="${vKcal}" oninput="_fdCustomCheckMismatch()"></label>
            <label class="fd-field"><span>חלבון</span><input type="number" id="fd-c-p" inputmode="decimal" min="0" value="${vP}" oninput="_fdCustomCheckMismatch()"></label>
        </div>
        <div class="fd-portion-row">
            <label class="fd-field"><span>פחמימה</span><input type="number" id="fd-c-c" inputmode="decimal" min="0" value="${vC}" oninput="_fdCustomCheckMismatch()"></label>
            <label class="fd-field"><span>שומן</span><input type="number" id="fd-c-f" inputmode="decimal" min="0" value="${vF}" oninput="_fdCustomCheckMismatch()"></label>
        </div>
        <div class="fd-portion-row">
            <label class="fd-field"><span>סיבים <small class="fd-field-opt">אופציונלי</small></span><input type="number" id="fd-c-fb" inputmode="decimal" min="0" value="${vFb}" placeholder="—"></label>
            <div class="fd-field fd-field--hint"><small>הסיבים כלולים בפחמימות ואינם משפיעים על הקלוריות. השאר ריק אם אינו ידוע.</small></div>
        </div>
        <div class="fd-kcal-warn" id="fd-c-warn"></div>
        ${editMode ? '' : `<div class="fd-meal-chips" id="fd-meal-chips">${_fdMealChipsHTML(_fdMeal)}</div>`}
        <div class="fd-portion-actions">
            ${editMode ? `<button class="fd-del-btn" onclick="fdDeleteCustomFood()"><span class="material-symbols-outlined">delete</span></button>
            <button class="fd-save-btn" onclick="fdSaveCustomFood()">שמור</button>`
            : `<button class="fd-save-btn" onclick="fdSaveCustomFood(true)">שמור ותעד</button>
            <button class="fd-save-btn fd-save-btn--quiet" onclick="fdSaveCustomFood(false)">שמור בלבד</button>`}
        </div>`;
    document.getElementById('fd-portion-overlay').style.display = 'block';
    sheet.classList.add('open');
    _fdCustomCheckMismatch();
}

// יצירה "נקייה" מהתפריט — ברקוד תלוי מסריקה נטושה לא נדבק למזון החדש
function fdNewCustomFood() { _fdPendingBarcode = null; _fdShowCustomFoodForm(null); }

// fdCreateFromBarcode — "הזן ערכים ידנית" אחרי ברקוד שלא נמצא. הברקוד נצמד
// למזון שיישמר, ולכן הסריקה הבאה של אותו מוצר תמצא אותו בקאש — מיידית וגם
// אופליין. זהו המסלול שנחסם כשכל "לא נמצא" דווח כשגיאת רשת.
function fdCreateFromBarcode(code) {
    const bc = String(code || _fdPendingBarcode || '').replace(/\D/g, '');
    _fdPendingBarcode = bc || null;
    _fdShowCustomFoodForm(null);
}

// fdOpenFoodFromProposal — נקודת הנחיתה של <propose-food> מצ'אט המאמן.
// מכוון: לא נפתח מסלול שמירה חדש. נפתח **טופס המזון המותאם הקיים** מלא-מראש,
// והמשתמש מאשר/מתקן ולוחץ "שמור בלבד" או "שמור ותעד" — בדיוק כמו כל מזון מותאם.
// עקבי עם תיבת הזיכרון: המאמן מציע, המשתמש מאשר, המערכת כותבת.
function fdOpenFoodFromProposal(f) {
    if (!f || !f.name || f.kcal == null) return;
    _fdShowCustomFoodForm(null);
    const set = (id, v) => { const el = document.getElementById(id); if (el && v != null) el.value = v; };
    const nameEl = document.getElementById('fd-c-name');
    if (nameEl) nameEl.value = f.name;
    // יחידה — 'unit' פותח גם את שדות שם היחידה/משקל היחידה דרך _fdCustomUnitChanged
    const unitSel = document.getElementById('fd-c-unit');
    if (unitSel && (f.unit === 'g' || f.unit === 'ml' || f.unit === 'unit')) {
        unitSel.value = f.unit;
        if (typeof _fdCustomUnitChanged === 'function') _fdCustomUnitChanged();
    }
    set('fd-c-kcal', Math.round(f.kcal));
    set('fd-c-p', f.p); set('fd-c-c', f.c); set('fd-c-f', f.f);
    if (f.fb != null) set('fd-c-fb', f.fb);            // ריק = לא ידוע, לא אפס
    if (f.unit === 'unit' && f.serving > 0) set('fd-c-unit-grams', f.serving);
    if (typeof _fdCustomCheckMismatch === 'function') _fdCustomCheckMismatch();
    // חיווי מקור — כדי שיהיה ברור שהערכים הם הערכה של המאמן וטעונים בדיקה
    const msg = document.getElementById('fd-paste-msg');
    const box = document.getElementById('fd-paste-box');
    if (msg && box) {
        box.style.display = 'block';
        msg.innerHTML = '<span class="material-symbols-outlined inline-arrow">auto_awesome</span> הערכים מהמאמן — בדוק ותקן לפני שמירה. כלום לא נשמר עד שתלחץ "שמור".';
    }
    if (typeof haptic === 'function') haptic('success');
}

// _fdCoachTextToFood — נפילה לאחור לשיחות שהתקיימו לפני שהמאמן ידע לפלוט בלוק:
// מזרים את טקסט הבועה לאותו זיהוי מלל של יוצר המזון (מקומי, ובכשל — AI).
async function _fdCoachTextToFood(text) {
    _fdShowCustomFoodForm(null);
    const box = document.getElementById('fd-paste-box');
    const ta = document.getElementById('fd-paste-text');
    if (box) box.style.display = 'block';
    if (ta) ta.value = String(text || '').slice(0, 2000);
    if (typeof fdParsePastedNutrition === 'function') await fdParsePastedNutrition();
}

// fdCreateFoodFromCoachBubble — נקרא מהשבב בבועת הצ'אט (ראה _createBubble)
function fdCreateFoodFromCoachBubble(btn) {
    const txt = btn && btn.dataset ? btn.dataset.text : '';
    if (txt) _fdCoachTextToFood(txt);
}

function fdEditCustomFood(id) {
    const food = _fdFoodCache[id] || StorageManager.getFoodDb().find(f => f.id === id);
    if (!food) return;
    // ארוחה שמורה — עריכה ב-Meal Builder (מצב מאגר), לא בטופס מזון מותאם
    if (food.components && food.components.length) {
        _fdOpenMealBuilder({
            mode: 'saved', savedId: food.id, name: food.name,
            components: food.components.map(c => ({ name: c.name, grams: c.grams, per100: Object.assign({}, c.per100), baseUnit: c.baseUnit || 'g' }))
        });
        return;
    }
    _fdShowCustomFoodForm(food);
}

// עריכת המוצר מתוך עורך המנה — פותח את עורך המזון המלא, ואחרי שמירה חוזר לעורך המנה
function fdEditFromPortion() {
    const f = _fdSelectedFood;
    if (!f) return;
    // איתור רשומת המאגר (id / ברקוד / שם+מקור); אם אינה קיימת — נוצרת, כדי שהתיקון יישמר לסריקות עתידיות
    const db = StorageManager.getFoodDb();
    let rec = db.find(x => x.id === f.id || (x.barcode && f.barcode && x.barcode === f.barcode))
        || db.find(x => x.name === f.name && x.source === f.source);
    if (!rec) {
        rec = {
            id: f.id, name: f.name, brand: f.brand || '', barcode: f.barcode || null,
            source: f.source || 'off', per100: f.per100, servings: f.servings, baseUnit: f.baseUnit || 'g'
        };
        StorageManager.upsertFoodToDb(rec);
    }
    const entryId = _fdEditEntryId;   // נשמר לפני שהטופס מאפס אותו
    _fdShowCustomFoodForm(rec);
    _fdReturnToPortion = true;
    _fdReturnEntryId = entryId;
}

// ── יצירת מוצר מטקסט ערכים תזונתיים (הדבקה) ─────────────────────────
function _fdTogglePasteBox() {
    const box = document.getElementById('fd-paste-box');
    if (!box) return;
    const open = box.style.display !== 'none';
    box.style.display = open ? 'none' : 'block';
    if (!open) { const ta = document.getElementById('fd-paste-text'); if (ta) setTimeout(() => ta.focus(), 60); }
}

// פרסר מקומי (offline) לטקסט תווית: מזהה קלוריות/חלבון/פחמימה/שומן + בסיס הערכים
// (100 גרם / 100 מ"ל / מנה בגודל ידוע — מנורמל ל-100). עמיד לשני הפורמטים:
// "חלבון 10 גרם" וגם "10 גרם חלבון" (מספר אחרי המילה עדיף, אחרת האחרון שלפניה).
function _fdParseNutritionText(text) {
    const t = String(text || '');
    const lines = t.split(/[\n\r]+/).map(l => l.trim()).filter(Boolean);
    const num = s => { const n = Number(String(s).replace(',', '.')); return isFinite(n) ? n : null; };
    const numNear = (line, kw) => {
        const m = line.match(kw);
        if (!m) return null;
        const after = line.slice(m.index + m[0].length).match(/\d+(?:[.,]\d+)?/);
        if (after) return num(after[0]);
        const before = line.slice(0, m.index).match(/\d+(?:[.,]\d+)?(?!.*\d)/);
        return before ? num(before[0]) : null;
    };
    const firstMatch = (kw, skip) => {
        for (const l of lines) {
            if (skip && skip.test(l)) continue;
            const v = numNear(l, kw);
            if (v != null) return v;
        }
        return null;
    };
    // קלוריות: עדיפות למספר צמוד ליחידה (מבדיל kcal מ-kJ באותה שורה), אחרת שורת אנרגיה ללא kJ
    let kcal = null;
    for (const l of lines) {
        const m = l.match(/(\d+(?:[.,]\d+)?)\s*(?:קק["״׳']?ל|kcal|קלוריות)/i);
        if (m) { kcal = num(m[1]); break; }
    }
    if (kcal == null) kcal = firstMatch(/קלוריות|אנרגיה|calories?|energy/i, /ג['׳]?אול|kj/i);
    // נו"ן סופית: "חלבונים"/"שומנים" נכתבים עם נ' רגילה — חייבים את שתי הצורות
    const p = firstMatch(/חלבו[נן]|protein/i);
    const c = firstMatch(/פחמימ|carb/i);
    // שומן: קודם שורה ללא רווי/טראנס; אם אין (הכל בשורה אחת) — המספר הצמוד ל"שומן" הוא הכללי
    let f = firstMatch(/שומ[נן]|fat/i, /רווי|טראנס|בלתי|כולסטרול|saturat|trans|unsaturat/i);
    if (f == null) f = firstMatch(/שומ[נן]|fat/i);
    // סיבים — לא מופיעים בכל תווית. null נשאר null (לא ידוע), לעולם לא 0.
    // "כשירים" (סיבים תזונתיים כשירים) מוחרג — הוא תת-קטגוריה ולא הסך.
    const fb = firstMatch(/סיבים\s*תזונתיים|סיבים|dietary\s*fib(?:re|er)|fib(?:re|er)/i, /כשיר|soluble|insoluble/i);
    // בסיס הערכים
    let unit = 'g', basis = 100;
    if (/100\s*(?:מ["״]?['׳]?ל|ml)/i.test(t)) unit = 'ml';
    else if (!/100\s*(?:גרם|ג['׳]|g\b)/i.test(t)) {
        const m = t.match(/(?:מנה|יחידה|serving|portion)[^\d]{0,20}(\d+(?:[.,]\d+)?)\s*(?:גרם|ג['׳]|g\b|מ["״]?['׳]?ל|ml)/i);
        if (m) { basis = num(m[1]) || 100; if (/מ["״]?['׳]?ל|ml/i.test(m[0])) unit = 'ml'; }
    }
    // שם מוצר: שורה פותחת ללא ספרות שאינה שורת ערכים/כותרת תווית
    let name = null;
    for (const l of lines.slice(0, 3)) {
        if (/\d/.test(l)) continue;
        if (/ערכים|תזונת|סימון|תווית|רכיבים|nutrition|facts|ingredients/i.test(l)) continue;
        if (/קלוריות|אנרגיה|חלבון|פחמימ|שומן|סוכר|נתרן|calor|protein|carb|fat|sodium/i.test(l)) continue;
        if (l.length >= 2 && l.length <= 40) { name = l; break; }
    }
    const scale = basis > 0 && basis !== 100 ? 100 / basis : 1;
    const sc = v => v == null ? null : _fdR(v * scale);
    return { name, kcal: sc(kcal), p: sc(p), c: sc(c), f: sc(f), fb: fb == null ? undefined : sc(fb), unit, basis };
}

// Gemini: ניתוח טקסט תווית חופשי — fallback כשהפרסר המקומי לא זיהה קלוריות
async function _fdAiParseLabelText(text) {
    const config = StorageManager.getAIConfig();
    if (!config.apiKey) throw new Error('API_KEY_MISSING');
    const prompt = 'הטקסט הבא הוא ערכים תזונתיים של מוצר מזון (הועתק מתווית או מאתר). נרמל את הערכים ל-100 גרם או 100 מ"ל. ' +
        'החזר JSON בלבד: {"found": boolean, "name": string|null, "kcal": number, "protein": number, "carbs": number, "fat": number, "fiber": number|null, "per": "100g"|"100ml"}. ' +
        'fiber = סיבים תזונתיים; אם לא מופיע בטקסט החזר null ואל תנחש. ' +
        'name = שם המוצר אם מופיע בטקסט, אחרת null. אם אין בטקסט ערכים תזונתיים — found=false. אל תוסיף טקסט.\n---\n' + String(text).slice(0, 2000);
    const res = await _geminiRequest({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 200, responseMimeType: 'application/json' }
    }, { feature: 'קריאת תווית מודבקת', json: true });
    if (!res || res.found === false || res.kcal == null) return null;
    return { name: res.name || null, kcal: _fdR(res.kcal), p: _fdR(res.protein), c: _fdR(res.carbs), f: _fdR(res.fat), fb: _fdRn(res.fiber), unit: res.per === '100ml' ? 'ml' : 'g', basis: 100, ai: true };
}

async function fdParsePastedNutrition() {
    const ta = document.getElementById('fd-paste-text');
    const msg = document.getElementById('fd-paste-msg');
    const text = ((ta && ta.value) || '').trim();
    const setMsg = h => { if (msg) msg.innerHTML = h; };
    if (!text) { setMsg('הדבק טקסט של ערכים תזונתיים ואז לחץ "זהה ומלא".'); return; }
    let r = _fdParseNutritionText(text);
    if (r.kcal == null && _fdAiAvailable()) {
        setMsg('מנתח את הטקסט עם AI…');
        try { r = await _fdAiParseLabelText(text); } catch (e) { r = null; }
    }
    if (!r || r.kcal == null) {
        setMsg('לא זוהו ערכים תזונתיים בטקסט.' + (_fdAiAvailable() ? ' נסה לכלול שורות כמו "אנרגיה 250 קק״ל, חלבון 10".' : ' (זיהוי חכם יותר זמין עם מפתח Gemini — הגדרות ← AI Coach.)'));
        return;
    }
    _fdApplyParsedNutrition(r);
}

// מילוי טופס המזון המותאם מתוצאת הניתוח (מקומי או AI) + חיווי מה זוהה
function _fdApplyParsedNutrition(r) {
    const set = (id, v) => { const el = document.getElementById(id); if (el && v != null) el.value = v; };
    const nameEl = document.getElementById('fd-c-name');
    if (nameEl && !nameEl.value.trim() && r.name) nameEl.value = r.name;
    const unitSel = document.getElementById('fd-c-unit');
    if (unitSel && (r.unit === 'g' || r.unit === 'ml')) { unitSel.value = r.unit; _fdCustomUnitChanged(); }
    set('fd-c-kcal', Math.round(r.kcal));
    set('fd-c-p', r.p); set('fd-c-c', r.c); set('fd-c-f', r.f);
    if (r.fb != null) set('fd-c-fb', r.fb);   // לא מאפסים שדה קיים כשהניתוח לא זיהה סיבים
    _fdCustomCheckMismatch();
    const msg = document.getElementById('fd-paste-msg');
    if (msg) {
        const basisLbl = r.unit === 'ml' ? '100 מ״ל' : '100 גרם';
        const from = (r.basis && r.basis !== 100) ? ` (הומר ממנה של ${r.basis} ${r.unit === 'ml' ? 'מ״ל' : 'גרם'})` : (r.ai ? ' (ניתוח AI)' : '');
        msg.innerHTML = `<span class="material-symbols-outlined inline-arrow">check</span> זוהה ל-${basisLbl}${from}: <b>${Math.round(r.kcal)}</b> קק״ל · ח ${r.p ?? 0} · פ ${r.c ?? 0} · ש ${r.f ?? 0} — בדוק ותקן במידת הצורך`;
    }
    haptic('light');
}

// logAfter=true → "שמור ותעד" (עורך מנה); false → "שמור בלבד"; undefined → עריכת מזון קיים
function fdSaveCustomFood(logAfter) {
    const name = (document.getElementById('fd-c-name').value || '').trim();
    const unit = document.getElementById('fd-c-unit').value;
    const kcal = _fdNum(document.getElementById('fd-c-kcal').value);
    if (!name) { showAlert('הזן שם למזון.'); return; }
    if (kcal == null) { showAlert('הזן ערך קלוריות.'); return; }
    const rawP = Number(document.getElementById('fd-c-p').value) || 0;
    const rawC = Number(document.getElementById('fd-c-c').value) || 0;
    const rawF = Number(document.getElementById('fd-c-f').value) || 0;
    // ריק = לא ידוע (undefined), לא 0. אפס מפורש שהוזן נשמר כאפס לגיטימי.
    const rawFb = _fdRn(document.getElementById('fd-c-fb') ? document.getElementById('fd-c-fb').value : '');
    const unitNameEl = document.getElementById('fd-c-unit-name');
    const unitGramsEl = document.getElementById('fd-c-unit-grams');
    const unitName = unit === 'unit' ? ((unitNameEl && unitNameEl.value) || '').trim() : '';
    const unitGrams = unit === 'unit' ? (_fdNum(unitGramsEl && unitGramsEl.value) || 0) : 0;
    let per100, servings, baseUnit;
    if (unit === 'unit' && unitGrams > 0) {
        // יחידה עם משקל ידוע — הערכים שהוזנו הם ליחידה אחת; המרה ל-100 ג' אמיתי + serving של היחידה,
        // כך שבתיעוד אפשר לבחור גם לפי יחידות וגם לפי גרמים
        const k = 100 / unitGrams;
        per100 = { kcal: Math.round(kcal * k), p: _fdR(rawP * k), c: _fdR(rawC * k), f: _fdR(rawF * k), fb: rawFb == null ? undefined : _fdRn(rawFb * k) };
        baseUnit = 'g';
        // המשקל מוצג ליד שם היחידה — "סקופ (33 גרם)"; התווית מתפשטת לפיקר, לרשומה וליומן
        servings = [{ label: `${unitName || 'יחידה'} (${unitGrams} גרם)`, grams: unitGrams }, { label: '100 גרם', grams: 100 }];
    } else if (unit === 'unit') {
        // יחידה ללא משקל — טריק ×100: per100 מאחסן את ערכי היחידה מוכפלים (הכל מחושב לפי /100)
        per100 = { kcal: Math.round(kcal * 100), p: _fdR(rawP * 100), c: _fdR(rawC * 100), f: _fdR(rawF * 100), fb: rawFb == null ? undefined : _fdRn(rawFb * 100) };
        baseUnit = 'unit';
        servings = [{ label: unitName || '1 יחידה', grams: 1 }];
    } else {
        per100 = { kcal: Math.round(kcal), p: _fdR(rawP), c: _fdR(rawC), f: _fdR(rawF), fb: rawFb };
        baseUnit = unit;
        servings = [{ label: unit === 'ml' ? '100 מ"ל' : '100 גרם', grams: 100 }];
    }
    // unitName/unitGrams נשמרים על המזון כדי שעריכה חוזרת תציג שוב ערכים ליחידה; מתאפסים במעבר לגרם/מ"ל
    const unitMeta = unit === 'unit'
        ? { unitName: unitName || null, unitGrams: unitGrams > 0 ? unitGrams : null }
        : { unitName: null, unitGrams: null };

    if (_fdEditCustomFoodId) {
        // upsert ממזג לפי id — ברקוד/מותג/מועדפים/היסטוריית שימוש נשמרים; המקור המקורי לא נדרס.
        // edited=true מסמן מוצר חיצוני (off/gemini) שתוקן ידנית — מציג אותו בטאב "מותאמים"
        const food = Object.assign({ id: _fdEditCustomFoodId, name, source: _fdEditCustomFoodSrc || 'custom', per100, servings, baseUnit, edited: true }, unitMeta);
        StorageManager.upsertFoodToDb(food);
        const savedId = _fdEditCustomFoodId;
        _fdEditCustomFoodId = null;
        _fdEditCustomFoodSrc = null;
        _fdSyncCloud();
        haptic('medium');
        // אם העריכה נפתחה מתוך עורך המנה — חזרה אליו עם הערכים המתוקנים (אותו sheet, רינדור מחדש)
        if (_fdReturnToPortion) {
            _fdReturnToPortion = false;
            const entryId = _fdReturnEntryId;
            _fdReturnEntryId = null;
            const updated = StorageManager.getFoodDb().find(f => f.id === savedId);
            const entry = entryId ? StorageManager.getFoodLogDay(_fdDate).find(e => e.id === entryId) : null;
            if (updated) { fdRenderTab(); _fdOpenPortion(updated, entry || null); return; }
        }
        closeFoodPortion();
        fdRenderTab();
        return;
    }
    // ברקוד שנסרק ולא נמצא — נשמר עם המזון (id לפי הברקוד), כך שהסריקה הבאה
    // פוגעת בקאש. ללא ברקוד ממתין ההתנהגות זהה לקודם.
    const _bc = _fdPendingBarcode || null;
    _fdPendingBarcode = null;
    const food = Object.assign({
        id: _bc ? 'off:' + _bc : 'custom:' + Date.now().toString(36),
        name, brand: '', barcode: _bc, source: 'custom',
        per100, servings, baseUnit
    }, unitMeta);
    StorageManager.upsertFoodToDb(food);
    _fdSyncCloud();   // המזון נשמר ל-DB כבר כאן — סנכרון מיידי גם ללא תיעוד ביומן
    if (logAfter) { _fdOpenPortion(food, null); return; }   // "שמור ותעד" — עורך המנה
    // "שמור בלבד" — סגירה ומעבר לטאב המותאמים כדי שהמזון החדש ייראה מיד
    closeFoodPortion();
    fdSetTab('custom', document.querySelector('#fd-tabs [data-fdtab="custom"]'));
    haptic('medium');
}

function fdDeleteCustomFood() {
    if (!_fdEditCustomFoodId) return;
    const id = _fdEditCustomFoodId;
    showConfirm('למחוק את המזון מהמאגר? רשומות יומן קיימות לא יימחקו. הפעולה אינה הפיכה.', () => {
        StorageManager.deleteFoodFromDb(id);
        _fdEditCustomFoodId = null;
        _fdEditCustomFoodSrc = null;
        _fdReturnToPortion = false;
        _fdReturnEntryId = null;
        closeFoodPortion();
        fdRenderTab();
        _fdSyncCloud();
        haptic('warning');
    });
}

// ── שם ארוחה חופשי (ארוחת ביניים) ───────────────────────────────────
function _fdShowMealNamePrompt() {
    const sheet = document.getElementById('fd-portion-sheet');
    const body = document.getElementById('fd-portion-body');
    if (!sheet || !body) return;
    body.innerHTML = `
        <div class="fd-portion-title">ארוחה חדשה</div>
        <label class="fd-field fd-field--full"><span>שם הארוחה</span><input type="text" id="fd-meal-name-input" placeholder="לדוגמה: ארוחת ביניים, לפני אימון"></label>
        <div class="fd-portion-actions">
            <button class="fd-save-btn" onclick="fdConfirmMealName()">המשך להוספת מזון</button>
        </div>`;
    document.getElementById('fd-portion-overlay').style.display = 'block';
    sheet.classList.add('open');
    setTimeout(() => { const i = document.getElementById('fd-meal-name-input'); if (i) i.focus(); }, 100);
}

function fdConfirmMealName() {
    const name = (document.getElementById('fd-meal-name-input').value || '').trim();
    if (!name) { showAlert('הזן שם לארוחה.'); return; }
    // שמירת התווית לרשימת הארוחות אם חדשה
    const prefs = getAnalyticsPrefs();
    const labels = (prefs.mealLabels && prefs.mealLabels.length) ? prefs.mealLabels : ['בוקר', 'צהריים', 'ערב', 'נשנוש'];
    if (labels.indexOf(name) < 0) { labels.push(name); prefs.mealLabels = labels; saveAnalyticsPrefs(prefs); }
    closeFoodPortion();
    fdOpenAdd(name);
}

// ── 6 · תיעוד בטקסט חופשי ────────────────────────────────────────────
// המשתמש כותב/מכתיב ("200 גרם אורז, 180 חזה עוף, כף טחינה"); Gemini מפרק לפריטים עם
// משקל והערכת ערכים ל-100ג'. כל פריט מותאם קודם למאגר (מזון שתועד / חומר גלם) — ושם
// הערכים מהמאגר גוברים על ההערכה. התוצאה נפתחת ב-Meal Builder לבדיקה לפני תיעוד.
function fdOpenFreeText() {
    const sheet = document.getElementById('fd-portion-sheet');
    const body = document.getElementById('fd-portion-body');
    if (!sheet || !body) return;
    _fdEditEntryId = null;
    body.innerHTML = `
        <div class="fd-portion-title">תיעוד בטקסט חופשי</div>
        <div class="fd-free-hint">כתוב או הכתב מה אכלת: כמות ושם, מופרדים בפסיקים.</div>
        <label class="fd-field fd-field--full fd-free-field"><textarea id="fd-free-input" class="fd-free-ta" placeholder="לדוגמה: 200 גרם אורז, 180 חזה עוף, כף טחינה"></textarea></label>
        <div class="fd-meal-chips" id="fd-meal-chips">${_fdMealChipsHTML(_fdMeal || _fdMealLabels()[0])}</div>
        <div class="fd-free-msg" id="fd-free-msg" aria-live="polite"></div>
        <div class="fd-portion-actions"><button class="fd-save-btn" id="fd-free-go" onclick="fdParseFreeText()">פענח</button></div>`;
    document.getElementById('fd-portion-overlay').style.display = 'block';
    sheet.classList.add('open');
    setTimeout(() => { const i = document.getElementById('fd-free-input'); if (i) i.focus(); }, 100);
}

async function _fdAiFreeText(text) {
    const prompt = 'אתה תזונאי. המשתמש תיאר בטקסט חופשי מה אכל. פרק את הטקסט לפריטי מזון. ' +
        'לכל פריט הערך משקל בגרמים (או מ"ל לנוזלים) לפי הכמות שנכתבה; כמות לא מפורשת = מנה סבירה אחת. ' +
        'לכל פריט החזר גם ערכים תזונתיים ל-100 גרם. החזר JSON בלבד: ' +
        '{"name": string, "items": [{"name": string, "grams": number, "kcal100": number, "protein100": number, "carbs100": number, "fat100": number, "fiber100": number|null}]}. ' +
        'name = שם קצר בעברית למנה כולה. items.name = שם המזון בעברית בלי הכמות (למשל "אורז לבן מבושל"). ' +
        'fiber100 — null אם אינך בטוח, אל תנחש. אל תוסיף טקסט. הטקסט: "' + String(text).replace(/"/g, "'") + '"';
    return _geminiRequest({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 900, responseMimeType: 'application/json' }
    }, { feature: 'טקסט חופשי — זיהוי מזון', json: true, timeoutMs: 45000 });
}

// התאמת פריט למאגר: קודם מזונות שתועדו בעבר, אחר כך חומרי הגלם. כל מילות הפריט חייבות
// להופיע בשם המזון כמילים שלמות (ציון ≥85) — "חלב שקדים" לא ייתפס כ"חלב".
// מזון נספר ("יחידה") וארוחות שמורות לא מותאמים: הפריט מגיע בגרמים.
function _fdFreeMatch(name) { return _fdFreeMatchLocal(name, true); }
function _fdFreeItemToComp(it) {
    const grams = Math.round(Number(it.grams) * 10) / 10;
    const f = _fdFreeMatch(it.name);
    if (f) return { name: f.name, grams, per100: JSON.parse(JSON.stringify(f.per100)), baseUnit: f.baseUnit || 'g', srcFood: f };
    return {
        name: String(it.name).trim(), grams, baseUnit: 'g', est: true,
        per100: { kcal: Math.round(Number(it.kcal100) || 0), p: _fdR(it.protein100), c: _fdR(it.carbs100), f: _fdR(it.fat100),
                  fb: it.fiber100 == null ? undefined : _fdRn(it.fiber100) }
    };
}
// סיבת הכשל בשפה פשוטה — "נכשל" לבדו לא מאפשר לדעת אם זו רשת, מפתח או המודל
function _fdAiErrText(e) {
    const m = String((e && e.message) || e || '');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'אין חיבור לרשת';
    if (m === 'API_KEY_MISSING') return 'חסר מפתח Gemini';
    if (m === 'ALL_MODELS_FAILED') return 'אף מודל לא ענה' + (e && e._details ? ` (${e._details})` : '');
    if (/^API_ERROR_/.test(m)) return 'שגיאת API ' + m.replace(/^API_ERROR_/, '');
    return m || 'שגיאה לא ידועה';
}
// FDFREEPARSE-START — בלוק טהור, נבדק ב-test/free-text-parse.test.js (אל תסיר את הסמנים)
// fdParseFreeItems — פירוק טקסט חופשי בעברית לפריטים: כמות, יחידה ושם. בלי רשת ובלי מאגר.
// "200 גרם אורז, 2 ביצים ו-3 פרוסות לחם" → [{qty:200,unit:'g'}, {qty:2}, {qty:3,unit:'פרוסה'}]
// unit: 'g' / 'ml' (עם mult לק"ג/ליטר), או שם מנה ('כף', 'כפית', 'כוס', 'פרוסה', 'יחידה'), או null.
// size: מילות גודל ("קטן", "גדול") — לא חלק מהשם להתאמה, כי שמות במאגר בלעדיהן.
const _FD_NUM_WORDS = { 'חצי': 0.5, 'רבע': 0.25, 'אחד': 1, 'אחת': 1, 'שתי': 2, 'שתיים': 2, 'שני': 2, 'שניים': 2,
    'שלוש': 3, 'שלושה': 3, 'ארבע': 4, 'ארבעה': 4, 'חמש': 5, 'חמישה': 5, 'שש': 6, 'שישה': 6 };
const _FD_UNIT_WORDS = [
    [/^(?:גרם|גר'?|ג'|ג|gr|g)$/i, 'g', 1], [/^(?:ק"ג|קג|קילו|kg)$/i, 'g', 1000],
    [/^(?:מ"ל|מל|ml)$/i, 'ml', 1], [/^(?:ליטר)$/, 'ml', 1000],
    [/^כפות$|^כף$/, 'כף'], [/^כפיות?$/, 'כפית'], [/^כוס(?:ות)?$/, 'כוס'], [/^פרוס(?:ה|ות)$/, 'פרוסה'], [/^יחיד(?:ה|ות)$/, 'יחידה']
];
const _FD_SIZE_WORDS = /^(?:קטן|קטנה|קטנים|קטנות|גדול|גדולה|גדולים|גדולות|בינוני|בינונית)$/;
function fdParseFreeItems(text) {
    const qtyStart = '(?=\\d|חצי|רבע|כף|כפית|כוס|פרוס|שתי|שני|שלוש|ארבע|חמש|שש)';
    // גרש/גרשיים עבריים (מקלדת iOS) → ' / " — כמו בשמות שבמאגר ("קוטג'", "מ"ל")
    const parts = String(text || '').replace(/׳/g, "'").replace(/״/g, '"')
        .split(/\s*(?:[,،;\n+]|\s+וגם\s+)\s*/)
        .reduce((acc, p) => acc.concat(p.split(new RegExp('\\s+ו-?' + qtyStart))), [])
        .map(x => x.trim()).filter(Boolean)
        // "1 וחצי כוסות" — ה"ו" כאן היא חלק מהכמות, לא פריט חדש: מאחדים חזרה
        .reduce((acc, p) => {
            if (acc.length && /^(?:חצי|רבע)(?:\s|$)/.test(p) && /\d$/.test(acc[acc.length - 1])) acc[acc.length - 1] += ' וחצי'.replace('חצי', p.split(/\s/)[0]) + p.slice(p.split(/\s/)[0].length);
            else acc.push(p);
            return acc;
        }, []);
    return parts.map(raw => {
        // "200ג" / "200גרם" → "200 ג"; "3%" נשאר צמוד (חלק משם: "חלב 3%")
        const toks = raw.replace(/(\d)([^\d\s.,%])/g, '$1 $2').replace(/[-–]/g, ' ').split(/\s+/).filter(Boolean);
        let qty = null, unit = null, mult = 1;
        const name = [], size = [];
        toks.forEach(t => {
            if (qty == null && /^\d+(?:[.,]\d+)?$/.test(t)) { qty = parseFloat(t.replace(',', '.')); return; }
            if (qty == null && _FD_NUM_WORDS[t] != null) { qty = _FD_NUM_WORDS[t]; return; }
            if (qty != null && (t === 'וחצי' || t === 'ורבע')) { qty += t === 'וחצי' ? 0.5 : 0.25; return; }
            if (!unit) {
                const u = _FD_UNIT_WORDS.find(x => x[0].test(t));
                if (u) { unit = u[1]; mult = u[2] || 1; return; }
            }
            if (t === 'של') return;
            if (_FD_SIZE_WORDS.test(t)) { size.push(t); return; }
            name.push(t);
        });
        if (qty == null && unit) qty = 1;   // "כף טחינה" = כף אחת
        return { raw, name: name.join(' '), qty, unit, mult, size: size.join(' ') };
    }).filter(it => it.name);
}
// FDFREEPARSE-END

// FDMATCH-START — בלוק טהור (תלוי רק ב-FDSCORE), נבדק ב-test/free-text-match.test.js
// וריאנטים לשם לצורך התאמה: כפי שנכתב, ויחיד של מילים ברבים ("ביצים" → "ביצה"/"ביצ")
function _fdNameVariants(name) {
    const w = String(name).split(/\s+/).filter(Boolean);
    const sing = rep => w.map(t => t.length > 3 && /(?:ים|ות)$/.test(t) ? t.slice(0, -2) + rep : t).join(' ');
    return Array.from(new Set([w.join(' '), sing('ה'), sing('')]));
}
// התאמה מקומית: מזונות שתועדו (כולל מזון נספר), אחר כך חומרי גלם. ציון ≥85 = כל המילים כמילים שלמות.
// מילות אופן הכנה — "חזה עוף צלוי" הוא "חזה עוף" לצורך התאמה (השמות במאגר בלעדיהן)
const _FD_PREP_WORDS = /^(?:צלוי|צלויה|צלויים|מבושל|מבושלת|מבושלים|אפוי|אפויה|אפויים|מטוגן|מטוגנת|מטוגנים|בגריל|גריל|קלוי|קלויה|מוקפץ|מוקפצת|מאודה|טרי|טרייה|טריים|ביתי|ביתית|בתנור|במחבת|בסיר|על|האש)$/;
// fdMatchFoodIn — המזון המתאים לשם מתוך רשימות לפי סדר עדיפות (הראשונה שיש בה התאמה גוברת).
// noUnit — מסלול ה-AI: התשובה בגרמים, ולכן מזון נספר לא מותאם
function fdMatchFoodIn(name, lists, noUnit) {
    // בלי גרשיים בשני הצדדים: "קוטג'" נחתך למילה "קוטג", ובלי זה לא היה נחשב כהתאמת מילה שלמה
    const unq = x => String(x || '').replace(/['"׳״]/g, '');
    const words = unq(name).split(/\s+/).filter(Boolean);
    const core = words.filter(w => !_FD_PREP_WORDS.test(w)).join(' ');
    const variants = Array.from(new Set(_fdNameVariants(words.join(' ')).concat(core ? _fdNameVariants(core) : [])));
    const qWords = new Set(variants.join(' ').split(/\s+/));
    const pick = list => {
        // 1. כל מילות הפריט כמילים שלמות בשם המזון (ציון ≥85)
        let best = null, bs = 0;
        list.forEach(f => variants.forEach(v => { const sc = _fdScore(unq(f.name), v); if (sc > bs) { bs = sc; best = f; } }));
        if (bs >= 85) return best;
        // 2. הפוך: כל מילות שם המזון (שתיים לפחות) מופיעות בפריט — "חזה עוף" בתוך "חזה עוף בגריל עם תבלינים".
        //    מילה אחת לא מספיקה: "חלב" בתוך "חלב שקדים" היה התאמה שגויה.
        let rb = null, rl = 0;
        list.forEach(f => {
            const fw = _fdWords(unq(f.name)).filter(w => !_FD_PREP_WORDS.test(w));
            if (fw.length >= 2 && fw.length > rl && fw.every(w => qWords.has(w))) { rb = f; rl = fw.length; }
        });
        return rb;
    };
    const ok = f => f && f.per100 && !(f.components && f.components.length) && (!noUnit || (f.baseUnit || 'g') !== 'unit');
    for (const list of lists) { const f = pick((list || []).filter(ok)); if (f) return f; }
    return null;
}
// FDMATCH-END

// מזונות שתועדו (כולל נספרים), אחר כך חומרי הגלם המובנים
function _fdFreeMatchLocal(name, noUnit) {
    return fdMatchFoodIn(name, [StorageManager.getFoodDb().filter(f => f.lastUsed), BASIC_FOODS], noUnit);
}
// _fdFreeResolve — פריט מפוענח → מרכיב ל-Meal Builder, או null כשאין מזון מתאים (→ "לא זוהו").
// מזון שזוהה בלי כמות שניתנת לתרגום (בלי מנה מוגדרת) — מופיע עם כמות משוערת ומסומן "בדוק כמות".
function _fdFreeResolve(it) {
    const food = _fdFreeMatchLocal(it.name);
    if (!food) return null;
    const p = food.per100 || {};
    const baseUnit = food.baseUnit || 'g';
    if (baseUnit === 'unit') {
        // מזון נספר (per100 מאוחסן ×100) — הכמות היא מספר יחידות
        if (it.unit === 'g' || it.unit === 'ml') return null;
        const last = food.lastPortion && food.lastPortion.unit === 'serving' ? Number(food.lastPortion.qty) : null;
        const count = it.qty != null ? it.qty : (last || 1);
        return { name: food.name, grams: count, baseUnit: 'unit', srcFood: food,
                 per100: { kcal: (p.kcal || 0) / 100, p: (p.p || 0) / 100, c: (p.c || 0) / 100, f: (p.f || 0) / 100,
                           fb: _fdFbOf(p) == null ? undefined : _fdRn(_fdFbOf(p) / 100) } };
    }
    const servs = (food.servings || []).filter(x => x && x.grams && x.grams !== 100);
    let grams = null, guess = false;
    if (it.unit === 'g' || it.unit === 'ml') grams = it.qty * (it.mult || 1);
    else if (it.unit) {
        const sv = (food.servings || []).find(x => x && x.label && x.label.indexOf(it.unit) >= 0);
        if (!sv) return null;
        grams = sv.grams * (it.qty || 1);
    } else if (it.qty != null && it.qty >= 20) grams = it.qty;            // "180 חזה עוף" — גרמים
    else if (it.qty != null) {                                             // "2 ביצים"
        if (servs[0]) grams = servs[0].grams * it.qty; else { grams = 100 * it.qty; guess = true; }
    } else {
        const q = _fdQuickPortion(food, food.lastPortion);                 // בלי כמות — הכמות האחרונה
        if (q) grams = q.grams; else if (servs[0]) grams = servs[0].grams; else { grams = 100; guess = true; }
    }
    if (!(grams > 0)) return null;
    return Object.assign({ name: food.name, grams: Math.round(grams * 10) / 10, baseUnit, srcFood: food, per100: JSON.parse(JSON.stringify(p)) },
        guess ? { qtyGuess: true } : {});
}

// פענוח: מה שזוהה בקוד נפתח מיד ב-Meal Builder; מה שלא — רשימה עם "זהה עם AI" שאינה חוסמת הוספה
function fdParseFreeText() {
    const inp = document.getElementById('fd-free-input');
    const msg = document.getElementById('fd-free-msg');
    const text = inp ? inp.value.trim() : '';
    if (!text) { if (inp) inp.focus(); return; }
    const items = fdParseFreeItems(text);
    if (!items.length) { if (msg) msg.textContent = 'לא זוהו פריטים בטקסט. כתוב כמות ושם לכל פריט, מופרדים בפסיקים.'; return; }
    const comps = [], unresolved = [];
    items.forEach(it => { const c = _fdFreeResolve(it); if (c) comps.push(c); else unresolved.push(it.raw); });
    const meal = _fdMeal || _fdMealLabels()[0];
    closeFoodPortion();
    _fdOpenMealBuilder({ name: comps.length === 1 ? comps[0].name : 'ארוחה', components: comps, meal, time: _fdNowTime(), editId: null, free: true, unresolved });
}

// ── פריטים שלא זוהו במאגר — זיהוי עם AI לבקשת המשתמש ─────────────────
let _fdFreeUnres = [];
let _fdUnresSeq = 0;   // מזהה בקשה — תשובה שמגיעה אחרי סגירת ה-Builder או בקשה חדשה נזרקת
function _fdRenderUnres(note) {
    const box = document.getElementById('fd-free-unres');
    if (!box) return;
    if (!_fdFreeUnres.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    const hasKey = !!StorageManager.getAIConfig().apiKey;
    box.innerHTML = `<div class="fd-unres-h">לא זוהו במאגר (${_fdFreeUnres.length})</div>
        <div class="fd-unres-list">${_fdFreeUnres.map((r, i) => `<span class="fd-unres-chip">${_fdEsc(r)}<button type="button" class="fd-unres-x" onclick="fdUnresRemove(${i})" aria-label="הסר">×</button></span>`).join('')}</div>
        ${hasKey ? '<button type="button" class="fd-unres-ai" id="fd-unres-ai" onclick="fdUnresAi()">זהה עם AI</button>'
                 : '<div class="fd-unres-msg">לזיהוי עם AI נדרש מפתח Gemini (הגדרות → AI Coach).</div>'}
        ${note ? `<div class="fd-unres-msg">${_fdEsc(note)}</div>` : ''}`;
}
function fdUnresRemove(i) { _fdFreeUnres.splice(i, 1); _fdRenderUnres(); haptic('light'); }
async function fdUnresAi() {
    if (!_fdFreeUnres.length) return;
    const btn = document.getElementById('fd-unres-ai');
    if (btn) { btn.disabled = true; btn.textContent = 'מזהה…'; }
    const seq = ++_fdUnresSeq;
    const asked = _fdFreeUnres.slice();
    const stillOpen = () => seq === _fdUnresSeq && _fdMealFree && document.getElementById('fd-meal-sheet')?.classList.contains('open');
    try {
        const res = await _fdAiFreeText(asked.join(', '));
        if (!stillOpen()) return;
        const items = (res && Array.isArray(res.items)) ? res.items.filter(it => it && it.name && Number(it.grams) > 0) : [];
        if (!items.length) { _fdRenderUnres('ה-AI לא זיהה מזון בפריטים האלה.'); return; }
        items.map(_fdFreeItemToComp).forEach(c => _fdMealComponents.push(c));
        _fdFreeUnres = _fdFreeUnres.filter(r => asked.indexOf(r) < 0);
        _fdRenderComponents();
        _fdRenderUnres();
        haptic('medium');
    } catch (e) {
        if (stillOpen()) _fdRenderUnres('הזיהוי נכשל: ' + _fdAiErrText(e));
    }
}

// ── הערה יומית ───────────────────────────────────────────────────────
function _fdShowNoteForm() {
    const sheet = document.getElementById('fd-portion-sheet');
    const body = document.getElementById('fd-portion-body');
    if (!sheet || !body) return;
    const note = StorageManager.getNutritionNote(_fdDate);
    body.innerHTML = `
        <div class="fd-portion-title">הערה יומית</div>
        <label class="fd-field fd-field--full"><span>הערה</span><textarea id="fd-note-input" placeholder="לדוגמה: יום חג, ארוחה בחוץ, תחושה כללית...">${_fdEsc(note)}</textarea></label>
        <div class="fd-portion-actions">
            <button class="fd-save-btn" onclick="fdSaveNote()">שמור</button>
        </div>`;
    document.getElementById('fd-portion-overlay').style.display = 'block';
    sheet.classList.add('open');
    setTimeout(() => { const i = document.getElementById('fd-note-input'); if (i) i.focus(); }, 100);
}

function fdSaveNote() {
    const input = document.getElementById('fd-note-input');
    if (!input) return;
    StorageManager.setNutritionNote(_fdDate, input.value);
    closeFoodPortion();
    fdRender();
    _fdSyncCloud();
}

// ════════ BARCODE / PHOTO ════════
// פורמטים נפוצים למוצרי מזון (1D)
const _FD_BC_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'];
// אילוצי מצלמה לסריקה חיה — רזולוציה גבוהה (ברקוד קטן/מזווית מתפענח טוב יותר) + מצלמה אחורית
const _FD_CAM_CONSTRAINTS = { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } };

let _fdPendingBarcode = null;   // ברקוד שנסרק וטרם זוהה — מוצמד למזון שייבנה מתווית (OCR)
// שם/מותג מרשומת OFF חלקית (קיימת, בלי ערכים) — מוצמד למזון שייבנה מתווית,
// כדי שיישמר בשם המוצר האמיתי ולא כ"מזון מהתמונה".
let _fdPendingOffMeta = null;
// כשל הרשת האחרון של resolveBarcode. resolveBarcode בולע את החריגה (היא מטופלת
// כ"לא נמצא"), ולכן בלי הדגל הזה כשל רשת מדווח למשתמש כ"לא נמצא ב-OFF" —
// סיבה שגויה שמובילה אותו לצלם תווית במקום לבדוק חיבור.
let _fdLastBcError = null;

// תחילית 729 = מוצר רשום ב-GS1 Israel (ברקוד ישראלי)
function _isIsraeliBarcode(code) { return /^729/.test(String(code || '')); }

// ניסוח סיבת הכשל אחרי resolveBarcode שהחזיר null — שלושה מצבים שונים לגמרי
// שנראו זהים למשתמש: רשת, רשומה חלקית, ופשוט לא במאגר.
function _fdBcMissReason(code) {
    if (_fdLastBcError === 'timeout') return 'החיפוש ב-Open Food Facts לא הספיק להגיב';
    if (_fdLastBcError) return 'שגיאת רשת בחיפוש המוצר';
    if (_fdPendingOffMeta) return `"${_fdPendingOffMeta.name}" רשום ב-Open Food Facts בלי ערכים תזונתיים`;
    return `${_isIsraeliBarcode(code) ? 'מוצר ישראלי ' : ''}(${code}) לא נמצא ב-Open Food Facts`;
}

// resolver מרוכז לברקוד: cache (נסרק בעבר — מיידי + offline) → OFF.
// מחזיר מזון שמיש בלבד. רשומת OFF חלקית אינה מזון שמיש (אין ערכים) ולכן
// מוחזר null, אבל השם נשמר ב-_fdPendingOffMeta לנתיב ה-OCR.
async function resolveBarcode(code) {
    const c = String(code || '');
    _fdPendingOffMeta = null; _fdLastBcError = null;
    const cached = StorageManager.getFoodDb().find(f => f.barcode && String(f.barcode) === c);
    if (cached) return cached;
    try {
        const food = await lookupBarcode(c);
        if (food && !food.partial) { StorageManager.upsertFoodToDb(food); return food; }
        if (food) _fdPendingOffMeta = { name: food.name, brand: food.brand || '' };
    } catch (e) { _fdLastBcError = (e && e.name === 'AbortError') ? 'timeout' : 'network'; }
    return null;
}

// פענוח ברקוד מקומי מתמונה — מיידי, ללא AI וללא רשת.
// BarcodeDetector המובנה (Android/Chrome) → ZBar (iOS) → null (נפילה ל-Gemini/תווית).
// מחזיר מחרוזת ספרות או null.
async function _fdDecodeBarcode(file) {
    try {
        if ('BarcodeDetector' in window) {
            const det = new BarcodeDetector({ formats: _FD_BC_FORMATS });
            let src = file;
            if (typeof createImageBitmap === 'function') {
                try { src = await createImageBitmap(file); } catch (e) { src = file; }
            }
            const codes = await det.detect(src);
            if (src && typeof src.close === 'function') src.close();
            const hit = (codes || []).map(c => String(c.rawValue || '').replace(/\D/g, '')).find(v => v.length >= 6);
            return hit || null;
        }
        // iOS — פענוח מקומי דרך ZBar במקום נפילה מיידית ל-OCR
        if (typeof createImageBitmap !== 'function') return null;
        try { await _fdLoadZBar(); } catch (e) { return null; }
        let bmp = null;
        try { bmp = await createImageBitmap(file); } catch (e) { return null; }
        const hit = await _fdZBarDecode(bmp, bmp.width, bmp.height);
        if (bmp && typeof bmp.close === 'function') bmp.close();
        return hit || null;
    } catch (e) { return null; }
}

// keepPending: הגעה מסריקה חיה שזיהתה ברקוד ולא מצאה מוצר — הברקוד (והשם
// מ-OFF, אם היה) חייבים לשרוד עד בניית המזון מה-OCR, אחרת המוצר לא נשמר
// לקאש תחת הברקוד והסריקה הבאה תיכשל שוב באותו אופן.
function fdScanPhoto(keepPending) {
    _fdPhotoMode = 'label';
    if (!keepPending) { _fdPendingBarcode = null; _fdPendingOffMeta = null; }
    document.getElementById('fd-cam-input').click();
}

// הערכת מנה מצילום האוכל עצמו — Gemini מעריך משקל ומאקרו, והמשתמש מכוון
function fdEstimateMeal() {
    if (!StorageManager.getAIConfig().apiKey) {
        showAlert('להערכת מנה מתמונה נדרש מפתח Gemini (הגדרות → AI Coach).');
        return;
    }
    _fdPhotoMode = 'meal';
    document.getElementById('fd-cam-input').click();
}

function fdOnPhoto(file) {
    if (!file) return;
    if (_fdPhotoMode === 'meal') { _fdOnMealPhoto(file); return; }
    const box = document.getElementById('fd-results');
    if (box) box.innerHTML = '<div class="fd-loading"><span class="material-symbols-outlined">photo_camera</span> קורא את התווית/ברקוד…</div>';
    // נתיב מהיר: פענוח ברקוד מקומי (ללא AI/רשת). הצליח → cache/OFF דרך resolveBarcode.
    // _fdPendingBarcode לא מאופס כאן — הוא עשוי להגיע מסריקה חיה (fdLiveSnapLabel).
    _fdDecodeBarcode(file).then(async code => {
        if (code) {
            const food = await resolveBarcode(code);
            if (food) { _fdOpenPortion(food, null); return true; }
            _fdPendingBarcode = code;   // לא נמצא — נצמיד לתווית שתצולם (OCR)
        }
        return false;
    }).then(done => {
        if (done) return;
        // אין ברקוד מקומי (iOS / תווית בלבד) → נפילה ל-Gemini לקריאת תווית
        if (!StorageManager.getAIConfig().apiKey) {
            if (box) box.innerHTML = '<div class="fd-empty">לא זוהה ברקוד. לקריאת <b>תווית ערכים</b> נדרש מפתח Gemini (הגדרות → AI Coach), או חפש ידנית.</div>';
            return;
        }
        _fdLabelViaGemini(file, box);
    });
}

// קריאת תווית ערך תזונתי דרך Gemini — נתיב הנפילה כשאין ברקוד מפוענח מקומית
function _fdLabelViaGemini(file, box) {
    if (box) box.innerHTML = '<div class="fd-loading"><span class="material-symbols-outlined">photo_camera</span> קורא את התווית…</div>';
    _fileToBase64(file).then(({ base64, mime }) => _callGeminiFood(base64, mime)).then(async res => {
        // אם זוהה ברקוד מהתווית — חיפוש דרך resolveBarcode (cache/OFF)
        if (res && res.barcode && /^\d{6,}$/.test(String(res.barcode))) {
            const food = await resolveBarcode(String(res.barcode).replace(/\D/g, ''));
            if (food) { _fdPendingBarcode = null; _fdOpenPortion(food, null); return; }
        }
        // אחרת — בניית מזון חד-פעמי מערכי התווית; הצמדת הברקוד שנסרק (אם יש) → נשמר ל-cache
        if (res && res.kcal != null) {
            const bc = _fdPendingBarcode || (res.barcode ? String(res.barcode).replace(/\D/g, '') : null);
            const meta = _fdPendingOffMeta;
            _fdPendingBarcode = null; _fdPendingOffMeta = null;
            const per100 = { kcal: Math.round(res.kcal), p: _fdR(res.protein), c: _fdR(res.carbs), f: _fdR(res.fat), fb: _fdRn(res.fiber) }; // מנה≈100g כברירת מחדל; המשתמש יתקן
            // שם רשום ב-OFF עדיף על מה ש-Gemini קרא מהאריזה — הוא שם המוצר, לא הכיתוב הגדול ביותר
            const food = { id: bc ? 'off:' + bc : 'gemini:' + Date.now().toString(36), name: (meta && meta.name) || res.name || 'מזון מהתמונה', brand: (meta && meta.brand) || '', barcode: bc, source: 'gemini', per100, servings: [{ label: '100 גרם', grams: 100 }] };
            StorageManager.upsertFoodToDb(food);
            _fdOpenPortion(food, null);
            return;
        }
        if (box) box.innerHTML = '<div class="fd-empty"><span class="material-symbols-outlined inline-arrow">warning</span> לא זוהו ערכים מהתמונה — חפש ידנית או צור מזון מותאם.</div>';
    }).catch(() => {
        if (box) box.innerHTML = '<div class="fd-empty"><span class="material-symbols-outlined inline-arrow">warning</span> קריאת התמונה נכשלה — חפש ידנית.</div>';
    });
}

// ════════ LIVE BARCODE SCAN ════════
// מצלמה חיה + פענוח בלולאה. BarcodeDetector מועדף (קל); ZBar (WASM) כ-fallback (iOS).
let _fdLiveStream = null, _fdLiveRAF = null, _fdLiveActive = false;
let _fdLiveTimer = null, _fdTorchTrack = null, _fdTorchOn = false;
let _fdLiveWatchdog = null;

// כיוון מצלמה אחרי פתיחת הסטרים — autofocus רציף + זיהוי תמיכת פנס. guarded: no-op בשקט כש-API חסר (iOS Safari).
async function _fdTuneCamera(stream) {
    _fdTorchTrack = null; _fdTorchOn = false;
    _fdLiveTorchBtn(false);
    try {
        const track = stream && stream.getVideoTracks && stream.getVideoTracks()[0];
        if (!track || !track.getCapabilities) return;
        const caps = track.getCapabilities() || {};
        if (caps.focusMode && caps.focusMode.indexOf && caps.focusMode.indexOf('continuous') >= 0) {
            try { await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (e) {}
        }
        if (caps.torch) { _fdTorchTrack = track; _fdLiveTorchBtn(true); }
    } catch (e) {}
}

function _fdLiveTorchBtn(show) { const b = document.getElementById('fd-live-torch'); if (b) b.style.display = show ? 'inline-flex' : 'none'; }

// הדלקה/כיבוי פנס המצלמה — לתאורה חלשה. נתמך בעיקר ב-Android/Chrome.
async function fdLiveToggleTorch() {
    if (!_fdTorchTrack) return;
    _fdTorchOn = !_fdTorchOn;
    try { await _fdTorchTrack.applyConstraints({ advanced: [{ torch: _fdTorchOn }] }); }
    catch (e) { _fdTorchOn = false; return; }
    const b = document.getElementById('fd-live-torch');
    if (b) b.classList.toggle('on', _fdTorchOn);
}

// טעינה עצלה של ZBar (WASM, wasm מוטמע) — מנוע הפענוח החזק ל-iOS.
// סורק את הפריים המלא → קורא ברקוד רחוק, לא-ממורכז, ומסובב 90°.
function _fdLoadZBar() {
    if (window.zbarWasm) return Promise.resolve(window.zbarWasm);
    return new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'vendor/zbar.js';
        s.onload = () => window.zbarWasm ? resolve(window.zbarWasm) : reject(new Error('ZBAR_LOAD'));
        s.onerror = () => reject(new Error('ZBAR_LOAD'));
        document.head.appendChild(s);
    });
}

// פענוח ברקוד מ-ImageBitmapSource (video/canvas) דרך ZBar → מחזיר ספרות או null.
// maxW: תקרת רוחב לפני הסריקה. פריים 1920×1080 = ~2MP → getImageData מקצה
// ~8MB לכל קריאה, ואיתם drawImage וסריקת WASM, הכל על ה-main thread. בלולאה
// חיה זה מגמגם את הווידאו ודוחף את ה-tick הרבה מעבר ל-160ms. הקטנה ל-960
// מורידה פי 4 את הפיקסלים ועדיין משאירה ~3px למודול ב-EAN-13 בפריים סביר.
// צילום סטילס (חד-פעמי) עובר בלי תקרה — שם ברקוד קטן במסגרת גדולה שכיח.
async function _fdZBarDecode(source, w, h, maxW) {
    if (!window.zbarWasm) return null;
    try {
        if (!w || !h) return null;
        const scale = (maxW && w > maxW) ? maxW / w : 1;
        const dw = Math.max(1, Math.round(w * scale)), dh = Math.max(1, Math.round(h * scale));
        const canvas = _fdZBarDecode._cv || (_fdZBarDecode._cv = document.createElement('canvas'));
        const ctx = _fdZBarDecode._ctx || (_fdZBarDecode._ctx = canvas.getContext('2d', { willReadFrequently: true }));
        // הצבה ל-width/height מנקה ומקצה את הקנבס מחדש — רק כשהמידות באמת השתנו
        if (canvas.width !== dw || canvas.height !== dh) { canvas.width = dw; canvas.height = dh; }
        ctx.drawImage(source, 0, 0, dw, dh);
        const img = ctx.getImageData(0, 0, dw, dh);
        const syms = await window.zbarWasm.scanImageData(img);
        return (syms || []).map(s => String(s.decode() || '').replace(/\D/g, '')).find(v => v.length >= 6) || null;
    } catch (e) { return null; }
}

function _fdLiveSetMsg(txt) { const el = document.getElementById('fd-live-msg'); if (el) el.textContent = txt; }
function _fdLiveRetry(show) { const b = document.getElementById('fd-live-retry'); if (b) b.style.display = show ? 'inline-flex' : 'none'; }
function _fdLiveLabelBtn(show) { const b = document.getElementById('fd-live-label'); if (b) b.style.display = show ? 'inline-flex' : 'none'; }
function _fdLiveManualBtn(show) { const b = document.getElementById('fd-live-manual'); if (b) b.style.display = show ? 'inline-flex' : 'none'; }
function _fdLiveValuesBtn(show) { const b = document.getElementById('fd-live-values'); if (b) b.style.display = show ? 'inline-flex' : 'none'; }

// "הזן ערכים" מתוך סריקה חיה שלא מצאה מוצר — סוגר את המצלמה ופותח טופס מזון
// מותאם עם הברקוד מוצמד.
function fdLiveEnterValues() { const bc = _fdPendingBarcode; fdLiveScanStop(); fdCreateFromBarcode(bc); }

// שומר הסף של הסריקה החיה. בלעדיו ברקוד שלא מתפענח כלל (עטיפת בר מתקמטת,
// בקבוק שייק מבריק ומעוגל) משאיר את המשתמש מול מצלמה פתוחה בלי הודעה ובלי
// מוצא — כי "צלם תווית" מוצג רק אחרי פענוח מוצלח שלא נמצא במאגר.
const _FD_LIVE_WATCHDOG_MS = 7000;
function _fdLiveArmWatchdog() {
    if (_fdLiveWatchdog) clearTimeout(_fdLiveWatchdog);
    _fdLiveWatchdog = setTimeout(() => {
        _fdLiveWatchdog = null;
        if (!_fdLiveActive) return;
        const hasAI = !!StorageManager.getAIConfig().apiKey;
        _fdLiveSetMsg(hasAI
            ? 'הברקוד לא נקרא — נסה להתקרב/להתרחק, או צלם תווית / הזן ידנית.'
            : 'הברקוד לא נקרא — נסה להתקרב/להתרחק, או הזן את הספרות ידנית.');
        _fdLiveLabelBtn(hasAI);
        _fdLiveManualBtn(true);
    }, _FD_LIVE_WATCHDOG_MS);
}

// הזנת ברקוד ידנית — עוקפת מצלמה בעייתית לגמרי: 13 הספרות מודפסות מתחת לפסים.
function fdLiveManualEntry() {
    fdLiveScanStop();
    fdManualBarcodePrompt();
}

function fdManualBarcodePrompt() {
    const sheet = document.getElementById('fd-portion-sheet');
    const body = document.getElementById('fd-portion-body');
    if (!sheet || !body) return;
    body.innerHTML = `
        <div class="fd-portion-title">הזנת ברקוד</div>
        <label class="fd-field fd-field--full"><span>ספרות הברקוד (מתחת לפסים)</span><input type="tel" inputmode="numeric" id="fd-manual-bc-input" placeholder="לדוגמה: 7290000066318"></label>
        <div class="fd-portion-actions">
            <button class="fd-save-btn" onclick="fdManualBarcodeGo()">חפש מוצר</button>
        </div>`;
    document.getElementById('fd-portion-overlay').style.display = 'block';
    sheet.classList.add('open');
    setTimeout(() => { const i = document.getElementById('fd-manual-bc-input'); if (i) i.focus(); }, 100);
}

async function fdManualBarcodeGo() {
    const el = document.getElementById('fd-manual-bc-input');
    const code = String((el && el.value) || '').replace(/\D/g, '');
    if (code.length < 6) { showAlert('ברקוד חייב להכיל לפחות 6 ספרות.'); return; }
    const btn = document.querySelector('#fd-portion-body .fd-save-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'מחפש…'; }
    const food = await resolveBarcode(code);
    if (food) { _fdOpenPortion(food, null); return; }
    _fdPendingBarcode = code;
    const hasAI = !!StorageManager.getAIConfig().apiKey;
    closeFoodPortion();
    const why = _fdBcMissReason(code);
    if (_fdLastBcError) { showAlert(why + '.'); return; }   // תקלה אמיתית — תווית לא תעזור, שווה לנסות שוב
    // לא נמצא = שתי דרכי המשך, שתיהן שומרות את הברקוד: תווית (AI) או ערכים ידניים
    if (hasAI) {
        showConfirm(`${why}. לצלם את תווית הערכים? ביטול — הזנת ערכים ידנית.`,
                    () => fdScanPhoto(true), () => fdCreateFromBarcode(code));
    } else {
        showAlert(`${why} — הזן את הערכים ידנית מהתווית.`, () => fdCreateFromBarcode(code));
    }
}

// "צלם תווית" מתוך סריקה חיה שלא מצאה מוצר — סוגר את המצלמה ופותח צילום תווית.
// _fdPendingBarcode כבר מוגדר → המזון שייבנה מה-OCR יישמר עם הברקוד (זיהוי חד-פעמי).
function fdLiveSnapLabel() { fdLiveScanStop(); fdScanPhoto(true); }
function _fdStopStream() {
    if (_fdLiveStream) { _fdLiveStream.getTracks().forEach(t => { try { t.stop(); } catch (e) {} }); _fdLiveStream = null; }
}
function _fdLiveTeardownCamera() {
    if (_fdLiveRAF) { cancelAnimationFrame(_fdLiveRAF); _fdLiveRAF = null; }
    if (_fdLiveTimer) { clearTimeout(_fdLiveTimer); _fdLiveTimer = null; }
    if (_fdLiveWatchdog) { clearTimeout(_fdLiveWatchdog); _fdLiveWatchdog = null; }
    // כיבוי פנס לפני עצירת ה-track (שלא יישאר דולק)
    if (_fdTorchTrack && _fdTorchOn) { try { _fdTorchTrack.applyConstraints({ advanced: [{ torch: false }] }); } catch (e) {} }
    _fdTorchTrack = null; _fdTorchOn = false; _fdLiveTorchBtn(false);
    _fdStopStream();
    const v = document.getElementById('fd-live-video');
    if (v) { try { v.pause(); } catch (e) {} v.srcObject = null; }
}

async function fdLiveScanStart() {
    const ov = document.getElementById('fd-live');
    if (!ov) return;
    ov.style.display = 'flex';
    _fdLiveActive = true;
    _fdLiveRetry(false);
    _fdLiveLabelBtn(false);
    _fdLiveManualBtn(false);
    _fdLiveValuesBtn(false);
    const video = document.getElementById('fd-live-video');
    if ('BarcodeDetector' in window) {
        _fdLiveSetMsg('מפעיל מצלמה…');
        try {
            _fdLiveStream = await navigator.mediaDevices.getUserMedia({ video: _FD_CAM_CONSTRAINTS });
        } catch (e) { _fdLiveSetMsg('אין גישה למצלמה — אשר הרשאה, או צלם/חפש ידנית.'); _fdLiveRetry(true); return; }
        if (!_fdLiveActive) { _fdStopStream(); return; }   // נסגר בזמן בקשת ההרשאה
        video.srcObject = _fdLiveStream;
        video.setAttribute('playsinline', '');
        await video.play().catch(() => {});
        await _fdTuneCamera(_fdLiveStream);
        _fdLiveSetMsg('כוון את הברקוד — לא חייב במרכז');
        _fdLiveArmWatchdog();
        _fdLiveDetectNative(video);
    } else {
        // iOS / ללא BarcodeDetector → ZBar (WASM). אנחנו מנהלים את המצלמה בעצמנו
        // (אותו getUserMedia + autofocus + פנס) וסורקים פריימים מלאים בלולאה.
        _fdLiveSetMsg('טוען סורק…');
        try { await _fdLoadZBar(); } catch (e) { _fdLiveSetMsg('טעינת הסורק נכשלה — צלם או חפש ידנית.'); _fdLiveRetry(true); return; }
        if (!_fdLiveActive) return;
        try {
            _fdLiveStream = await navigator.mediaDevices.getUserMedia({ video: _FD_CAM_CONSTRAINTS });
        } catch (e) { _fdLiveSetMsg('אין גישה למצלמה — אשר הרשאה, או צלם/חפש ידנית.'); _fdLiveRetry(true); return; }
        if (!_fdLiveActive) { _fdStopStream(); return; }   // נסגר בזמן בקשת ההרשאה
        video.srcObject = _fdLiveStream;
        video.setAttribute('playsinline', '');
        await video.play().catch(() => {});
        await _fdTuneCamera(_fdLiveStream);
        _fdLiveSetMsg('כוון את הברקוד — לא חייב במרכז');
        _fdLiveArmWatchdog();
        _fdLiveDetectZBar(video);
    }
}

// לולאת זיהוי ZBar (iOS) — פריים מלא (לא חתוך), אך מוקטן ל-960 ברוב הטיקים
// כדי שהלולאה תישאר חלקה. כל טיק רביעי רץ ברזולוציה מקורית, כדי לא לאבד
// ברקוד רחוק/קטן שההקטנה מוחקת. פריים מלא = אין צורך למרכז; ZBar קורא
// רחוק/בזווית/מסובב 90°.
const _FD_ZBAR_LIVE_W = 960;
function _fdLiveDetectZBar(video) {
    let n = 0;
    const tick = async () => {
        if (!_fdLiveActive) return;
        const vw = video.videoWidth, vh = video.videoHeight;
        if (vw && vh) {
            const cap = (n++ % 4 === 3) ? 0 : _FD_ZBAR_LIVE_W;
            const hit = await _fdZBarDecode(video, vw, vh, cap);
            if (hit) { _fdLiveOnHit(hit); return; }
        }
        if (_fdLiveActive) _fdLiveTimer = setTimeout(tick, 160);
    };
    _fdLiveTimer = setTimeout(tick, 200);
}

// לולאת זיהוי מקומית (BarcodeDetector) על פריימים של הווידאו
function _fdLiveDetectNative(video) {
    let det;
    try { det = new BarcodeDetector({ formats: _FD_BC_FORMATS }); }
    catch (e) { _fdLiveSetMsg('הסורק לא נתמך במכשיר — צלם או חפש ידנית.'); _fdLiveRetry(false); return; }
    // throttle ~120ms — detect ב-1080p בלי להחניק CPU, ונותן ל-autofocus זמן להתייצב
    const tick = async () => {
        if (!_fdLiveActive) return;
        try {
            const codes = await det.detect(video);
            const hit = (codes || []).map(c => String(c.rawValue || '').replace(/\D/g, '')).find(v => v.length >= 6);
            if (hit) { _fdLiveOnHit(hit); return; }
        } catch (e) {}
        if (_fdLiveActive) _fdLiveTimer = setTimeout(tick, 120);
    };
    _fdLiveTimer = setTimeout(tick, 120);
}

// זוהה ברקוד → עצור מצלמה → חפש ב-OFF → פתח עורך כמות
async function _fdLiveOnHit(code) {
    if (!_fdLiveActive) return;
    _fdLiveActive = false;   // מנע זיהויים כפולים בזמן ה-lookup
    haptic('medium');
    _fdLiveTeardownCamera();
    _fdLiveSetMsg('נמצא ' + code + ' — טוען מוצר…');
    try {
        const food = await resolveBarcode(code);
        if (food) { fdLiveScanStop(); _fdOpenPortion(food, null); return; }
        // לא נמצא — אם יש מפתח Gemini, להציע צילום תווית (זיהוי חד-פעמי שיישמר ל-cache)
        _fdPendingBarcode = code;
        // כשל רשת אינו "לא נמצא": צילום תווית לא יעזור, וכדאי פשוט לנסות שוב
        const missing = !_fdLastBcError;                       // "לא נמצא" ולא תקלה
        const hasAI = !!StorageManager.getAIConfig().apiKey && missing;
        const what = _fdBcMissReason(code);
        _fdLiveSetMsg(missing ? `${what} — ${hasAI ? 'צלם תווית, ' : ''}הזן ערכים ידנית, או סרוק שוב.` : `${what}.`);
        _fdLiveLabelBtn(hasAI);
        _fdLiveValuesBtn(missing);
    } catch (e) {
        _fdLiveSetMsg('שגיאת רשת בחיפוש המוצר.');
    }
    _fdLiveRetry(true);      // אפשר סריקה חוזרת
    _fdLiveManualBtn(true);  // ...או הזנה ידנית של ברקוד אחר
}

function fdLiveScanStop() {
    _fdLiveActive = false;
    _fdLiveTeardownCamera();
    const ov = document.getElementById('fd-live');
    if (ov) ov.style.display = 'none';
}

// בונה מרכיב Meal Builder מערכי הערכה (totals למרכיב) → per100 + grams
function _fdCompFromEstimate(it) {
    const g = (Number(it.grams) > 0) ? Number(it.grams) : 100;
    const f = 100 / g;
    return {
        name: it.name || 'מרכיב', grams: g,
        per100: {
            kcal: Math.round((Number(it.kcal) || 0) * f),
            p: _fdR((Number(it.protein) || 0) * f),
            c: _fdR((Number(it.carbs) || 0) * f),
            f: _fdR((Number(it.fat) || 0) * f),
            // סיבים — רק כשההערכה החזירה ערך. null/חסר נשאר undefined, לא 0.
            fb: it.fiber == null ? undefined : _fdRn(Number(it.fiber) * f)
        }
    };
}

// _fdOnMealPhoto — הערכת מנה מצולמת → Meal Builder עם מרכיבים ניתנים לעריכה
function _fdOnMealPhoto(file) {
    const box = document.getElementById('fd-results');
    if (box) box.innerHTML = '<div class="fd-loading"><span class="material-symbols-outlined">restaurant</span> מעריך את המנה מהתמונה…</div>';
    _fileToBase64(file).then(({ base64, mime }) => _callGeminiMeal(base64, mime)).then(res => {
        let comps = [];
        if (res && Array.isArray(res.items) && res.items.length && res.items[0] && res.items[0].kcal != null) {
            comps = res.items.filter(it => it && it.kcal != null).map(_fdCompFromEstimate);
        } else if (res && res.kcal != null) {
            // נפילה לאחור: הערכה מאוחדת → מרכיב יחיד
            comps = [_fdCompFromEstimate({ name: res.name || 'מנה', grams: res.grams, kcal: res.kcal, protein: res.protein, carbs: res.carbs, fat: res.fat, fiber: res.fiber })];
        }
        if (!comps.length) {
            if (box) box.innerHTML = '<div class="fd-empty"><span class="material-symbols-outlined inline-arrow">warning</span> לא הצלחתי להעריך את המנה — נסה תמונה ברורה יותר או חפש ידנית.</div>';
            return;
        }
        _fdOpenMealBuilder({ name: (res && res.name) || 'מנה מהתמונה', components: comps, meal: _fdMeal, time: _fdNowTime(), editId: null });
    }).catch(() => {
        if (box) box.innerHTML = '<div class="fd-empty"><span class="material-symbols-outlined inline-arrow">warning</span> הערכת המנה נכשלה — נסה שוב או חפש ידנית.</div>';
    });
}

// ════════ MEAL BUILDER — מנה מורכבת עם מרכיבים ניתנים לעריכה ════════
let _fdMealFree = false;    // ה-Builder נפתח מטקסט חופשי — מאפשר תיעוד כפריטים נפרדים
let _fdMealSplit = false;   // במצב טקסט חופשי: true = כל מרכיב רשומה נפרדת, false = מנה אחת
function _fdOpenMealBuilder(opts) {
    _fdCompPickMode = false;
    // est/srcFood/_open — שדות עבודה של ה-Builder בלבד; fdSaveMeal בונה את המרכיבים מחדש בלעדיהם
    _fdMealComponents = (opts.components || []).map(c => Object.assign(
        { name: c.name, grams: c.grams, per100: c.per100, baseUnit: c.baseUnit || 'g' },
        c.est ? { est: true } : {}, c.srcFood ? { srcFood: c.srcFood } : {}, c._open ? { _open: true } : {},
        c.qtyGuess ? { qtyGuess: true } : {}));
    _fdMealFree = !!opts.free;
    _fdMealSplit = _fdMealFree;
    _fdFreeUnres = (opts.unresolved || []).slice();
    _fdUnresSeq++;
    _fdMealEditId = opts.editId || null;
    _fdMealMode = opts.mode || 'log';
    _fdMealSavedId = opts.savedId || null;
    _fdMealSrcId = opts.srcId || null;
    _fdMealSaveToDb = false;
    const saved = _fdMealMode === 'saved';
    // במצב 'saved' לא נוגעים ב-_fdMeal — כדי לא לשבש את הארוחה שנבחרה בשיט ההוספה שמאחור
    if (!saved) _fdMeal = opts.meal || _fdMealLabels()[0];
    const sheet = document.getElementById('fd-meal-sheet');
    const body = document.getElementById('fd-meal-body');
    if (!sheet || !body) return;
    const time = opts.time || _fdNowTime();
    // מצב 'saved' — אין ארוחה/שעה/טוגל (כתיבה למאגר בלבד); מחיקה זמינה רק לארוחה שמורה קיימת
    const showDel = saved ? !!_fdMealSavedId : !!_fdMealEditId;
    const saveLbl = saved ? (_fdMealSavedId ? 'עדכן ארוחה שמורה' : 'שמור במותאמים') : (_fdMealEditId ? 'עדכן מנה' : 'הוסף ליומן');
    body.classList.toggle('fd-free-sep', _fdMealFree && _fdMealSplit);
    body.innerHTML = `
        ${_fdMealFree ? `<div class="fd-portion-title fd-free-title" id="fd-free-title"></div>
        <div class="fd-seg" id="fd-free-seg"><button type="button" class="active" onclick="fdFreeSplit(true)">פריטים נפרדים</button><button type="button" onclick="fdFreeSplit(false)">מנה אחת</button></div>` : ''}
        <input type="text" id="fd-meal-name-inp" class="fd-meal-name-inp" value="${_fdEsc(opts.name || 'מנה')}" placeholder="שם המנה">
        <div class="fd-meal-total">
            <span class="fd-meal-total-kcal" id="fd-meal-total-kcal">0</span><span class="fd-meal-total-unit">kcal</span>
            <span class="fd-meal-total-macros" id="fd-meal-total-macros"></span>
        </div>
        <div class="fd-comp-list" id="fd-comp-list"></div>
        ${_fdMealFree ? '<div class="fd-free-unres" id="fd-free-unres" hidden></div>' : ''}
        <div class="fd-comp-addrow">
            <button class="fd-comp-add" onclick="fdMealSearchComponent()"><span class="material-symbols-outlined">search</span>חפש מרכיב</button>
            <button class="fd-comp-add fd-comp-add--manual" onclick="fdMealAddComponent()"><span class="material-symbols-outlined">edit</span>ידני</button>
        </div>
        ${saved ? '' : `<div class="fd-meal-chips">${_fdMealChipsHTML(_fdMeal)}</div>
        <label class="fd-field fd-field--full" style="margin-bottom:14px;"><span>שעה</span><input type="time" id="fd-meal-time" value="${time}"></label>
        <button type="button" class="fd-savedb" id="fd-meal-savedb" aria-pressed="false" onclick="fdToggleMealSaveDb()">שמור גם במותאמים לשימוש חוזר<span id="fd-savedb-state">כבוי</span></button>`}
        <div class="fd-portion-actions">
            ${showDel ? `<button class="fd-del-btn" onclick="fdMealDeleteEntry()"><span class="material-symbols-outlined">delete</span></button>` : ''}
            <button class="fd-save-btn" id="fd-meal-save" onclick="fdSaveMeal()">${saveLbl}</button>
        </div>`;
    _fdRenderComponents();
    _fdRenderUnres();
    document.getElementById('fd-meal-overlay').style.display = 'block';
    sheet.classList.add('open');
    haptic('light');
}

function _fdRenderComponents() {
    const list = document.getElementById('fd-comp-list');
    if (!list) return;
    list.innerHTML = _fdMealComponents.map((c, i) => {
        const p = c.per100 || (c.per100 = { kcal: 0, p: 0, c: 0, f: 0 });
        const isUnit = c.baseUnit === 'unit';
        const kcal = Math.round((p.kcal || 0) * (isUnit ? c.grams : c.grams / 100));
        // מרכיב קומפקטי (v19.18): שם, כמות וסיכום. הערכים ל-100ג' ושדה השם נפתחים בהקשה על השם.
        // מזהי השדות נשמרו כמות שהם — _fdMealRecalc קורא מהם גם כשהם מוסתרים.
        return `<div class="fd-comp fd-comp--c${c.est ? ' fd-comp--est' : ''}${c._open ? ' is-open' : ''}">
            <div class="fd-comp-main" role="button" tabindex="0" onclick="fdToggleComp(${i})" aria-expanded="${!!c._open}">
                <span class="fd-comp-name"><span class="fd-comp-nm" id="fd-mc-nm-${i}">${_fdEsc(c.name) || 'מרכיב חדש'}</span><span class="material-symbols-outlined fd-comp-chev" aria-hidden="true">expand_more</span></span>
                <span class="fd-comp-kcal">${c.est ? '<span class="fd-src-chip src-est">AI</span>' : ''}${c.qtyGuess ? '<span class="fd-src-chip src-guess" id="fd-mc-guess-' + i + '">בדוק כמות</span>' : ''}<span><b id="fd-mc-kc-${i}">${_fdFmt(kcal)}</b> kcal<span id="fd-mc-sum-${i}"></span></span><span class="fd-comp-warn" id="fd-mc-warn-${i}" style="display:none" title=""> <span class="material-symbols-outlined inline-arrow">warning</span></span></span>
            </div>
            <div class="fd-comp-qty">
                <input type="number" id="fd-mc-g-${i}" inputmode="decimal" min="0" step="any" value="${_fdR(c.grams)}" oninput="_fdCompQtyEdited(${i})">
                <span class="fd-comp-unit">${isUnit ? 'יחידות' : 'גרם'}</span>
            </div>
            <button class="fd-comp-del" onclick="fdMealRemoveComp(${i})" aria-label="הסר מרכיב"><span class="material-symbols-outlined">close</span></button>
            <div class="fd-comp-more"${c._open ? '' : ' hidden'}>
                <input class="fd-comp-name-inp" id="fd-mc-n-${i}" value="${_fdEsc(c.name)}" oninput="_fdMealRecalc()" placeholder="שם המרכיב">
                <div class="fd-comp-per100"><span class="fd-comp-per100-lbl">${isUnit ? 'ליחידה:' : "ל-100ג':"}</span>
                    <span class="fd-comp-cell"><input id="fd-mc-k100-${i}" inputmode="decimal" step="any" value="${_fdR(p.kcal)}" oninput="_fdMealRecalc()"><small>קל'</small></span>
                    <span class="fd-comp-cell"><input id="fd-mc-p100-${i}" inputmode="decimal" step="any" value="${_fdR(p.p)}" oninput="_fdMealRecalc()"><small class="macro-p">ח</small></span>
                    <span class="fd-comp-cell"><input id="fd-mc-c100-${i}" inputmode="decimal" step="any" value="${_fdR(p.c)}" oninput="_fdMealRecalc()"><small class="macro-c">פ</small></span>
                    <span class="fd-comp-cell"><input id="fd-mc-f100-${i}" inputmode="decimal" step="any" value="${_fdR(p.f)}" oninput="_fdMealRecalc()"><small class="macro-f">ש</small></span>
                    <span class="fd-comp-cell"><input id="fd-mc-fb100-${i}" inputmode="decimal" step="any" placeholder="—" value="${_fdFbOf(p) != null ? _fdR(_fdFbOf(p)) : ''}" oninput="_fdMealRecalc()"><small>סיב</small></span>
                </div>
            </div>
        </div>`;
    }).join('') || '<div class="fd-meal-empty">אין מרכיבים — הוסף מרכיב</div>';
    _fdMealRecalc();
}

// MEALFIB-START — בלוק טהור, נבדק ב-test/meal-fiber.test.js (אל תסיר את הסמנים)
// mealFiberSum — הסיבים של מנה מורכבת: סכום המרכיבים שנושאים ערך בלבד.
// חסר אינו אפס — מרכיב בלי נתון מסמן partial, והמספר הוא רצפה ולא סכום מלא.
// מקור אמת אחד לשורת הסיכום בעורך המנה ולרשומה שנכתבת ליומן; שתי חזיתות
// שמחשבות את אותו מספר בנפרד הן באג שמחכה לקרות.
function mealFiberSum(fbList) {
    const list = Array.isArray(fbList) ? fbList : [];
    const known = list.filter(v => v != null && isFinite(v));
    if (!known.length) return { fb: null, partial: false };
    const sum = known.reduce((a, v) => a + Number(v), 0);
    return { fb: Math.round(sum * 10) / 10, partial: known.length < list.length };
}
// MEALFIB-END

function _fdMealRecalc() {
    let tot = { kcal: 0, p: 0, c: 0, f: 0 };
    const fbList = [];
    _fdMealComponents.forEach((c, i) => {
        const gEl = document.getElementById('fd-mc-g-' + i);
        if (gEl) c.grams = Number(gEl.value) || 0;
        const nEl = document.getElementById('fd-mc-n-' + i);
        if (nEl) c.name = nEl.value;
        const per = c.per100 || (c.per100 = { kcal: 0, p: 0, c: 0, f: 0 });
        const kEl = document.getElementById('fd-mc-k100-' + i); if (kEl) per.kcal = Number(kEl.value) || 0;
        const pEl = document.getElementById('fd-mc-p100-' + i); if (pEl) per.p = Number(pEl.value) || 0;
        const cEl = document.getElementById('fd-mc-c100-' + i); if (cEl) per.c = Number(cEl.value) || 0;
        const fEl = document.getElementById('fd-mc-f100-' + i); if (fEl) per.f = Number(fEl.value) || 0;
        // סיבים: שדה ריק = לא ידוע (undefined), לא אפס. אפס מפורש נשמר כאפס לגיטימי.
        const fbEl = document.getElementById('fd-mc-fb100-' + i);
        if (fbEl) { const v = _fdRn(fbEl.value); if (v == null) delete per.fb; else per.fb = v; }
        const f = c.baseUnit === 'unit' ? c.grams : c.grams / 100;
        const kcal = Math.round((per.kcal || 0) * f);
        tot.kcal += kcal; tot.p += (per.p || 0) * f; tot.c += (per.c || 0) * f; tot.f += (per.f || 0) * f;
        const fbPer = _fdFbOf(per);
        fbList.push(fbPer == null ? null : fbPer * f);
        const kcEl = document.getElementById('fd-mc-kc-' + i);
        if (kcEl) kcEl.textContent = _fdFmt(kcal);
        const smEl = document.getElementById('fd-mc-sum-' + i);
        if (smEl) smEl.textContent = ` · ח ${Math.round((per.p || 0) * f)} · פ ${Math.round((per.c || 0) * f)} · ש ${Math.round((per.f || 0) * f)}`;
        const nmEl = document.getElementById('fd-mc-nm-' + i);
        if (nmEl) nmEl.textContent = (c.name || '').trim() || 'מרכיב חדש';
        const warnEl = document.getElementById('fd-mc-warn-' + i);
        if (warnEl) {
            const mismatch = _fdKcalMismatch(kcal, per.p * f, per.c * f, per.f * f);
            warnEl.style.display = mismatch ? '' : 'none';
            warnEl.title = mismatch ? `קלוריות (${_fdR(per.kcal)} ל-${c.baseUnit === 'unit' ? 'יחידה' : "100ג'"}) לא תואמות מאקרו (סטייה ${Math.round(mismatch * 100)}%)` : '';
        }
    });
    const tk = document.getElementById('fd-meal-total-kcal');
    const tm = document.getElementById('fd-meal-total-macros');
    if (tk) tk.textContent = _fdFmt(tot.kcal);
    // סיבים בשורת הסיכום: "+" = כיסוי חלקי (יש מרכיב בלי נתון), ולכן המספר הוא
    // רצפה. בלי החיווי הזה מספר חלקי נראה כמו סכום מלא.
    const fib = mealFiberSum(fbList);
    const fibHtml = fib.fb == null ? ''
        : `<i class="fd-meal-fib"${fib.partial ? ' title="חלק מהמרכיבים ללא נתון סיבים — המספר הוא רצפה"' : ''}>סיבים ${fib.fb}${fib.partial ? '+' : ''}</i>`;
    if (tm) tm.innerHTML = `<i class="macro-p">חלבון ${Math.round(tot.p)}</i><i class="macro-c">פחמ' ${Math.round(tot.c)}</i><i class="macro-f">שומן ${Math.round(tot.f)}</i>${fibHtml}`;
    if (_fdMealFree) _fdSyncFreeUi();
}

// עריכת כמות מבטלת את סימון "בדוק כמות" (הכמות כבר לא משוערת)
function _fdCompQtyEdited(i) {
    const c = _fdMealComponents[i];
    if (c && c.qtyGuess) { delete c.qtyGuess; const g = document.getElementById('fd-mc-guess-' + i); if (g) g.remove(); }
    _fdMealRecalc();
}

// פתיחה/סגירה של ערכי מרכיב — בלי רינדור מחדש, כדי לא לאבד פוקוס/ערכים שבהקלדה
function fdToggleComp(i) {
    const c = _fdMealComponents[i];
    const el = document.querySelectorAll('#fd-comp-list .fd-comp')[i];
    if (!c || !el) return;
    c._open = !c._open;
    el.classList.toggle('is-open', c._open);
    const more = el.querySelector('.fd-comp-more');
    if (more) more.hidden = !c._open;
    const main = el.querySelector('.fd-comp-main');
    if (main) main.setAttribute('aria-expanded', String(c._open));
}

// מצב טקסט חופשי: כותרת, מקטע "פריטים נפרדים / מנה אחת" ותווית כפתור השמירה
function _fdSyncFreeUi() {
    const body = document.getElementById('fd-meal-body');
    if (body) body.classList.toggle('fd-free-sep', _fdMealSplit);
    const n = _fdMealComponents.filter(c => c.grams > 0).length;
    const t = document.getElementById('fd-free-title');
    const nc = _fdMealComponents.length;
    if (t) t.textContent = nc === 0 ? 'לא זוהו פריטים במאגר' : nc === 1 ? 'זוהה פריט אחד' : `זוהו ${nc} פריטים`;
    document.querySelectorAll('#fd-free-seg button').forEach((b, i) => b.classList.toggle('active', (i === 0) === _fdMealSplit));
    const sv = document.getElementById('fd-meal-save');
    if (sv) sv.textContent = _fdMealSplit ? (n === 1 ? 'הוסף פריט אחד ליומן' : `הוסף ${n} פריטים ליומן`) : 'הוסף כמנה אחת ליומן';
}
function fdFreeSplit(on) { _fdMealSplit = !!on; _fdSyncFreeUi(); haptic('light'); }

function fdMealRemoveComp(i) {
    _fdMealComponents.splice(i, 1);
    _fdRenderComponents();
    haptic('light');
}

// חיפוש מרכיב מהמאגר — פותח את שיט החיפוש במצב בחירה, מעל ה-Meal Builder
function fdMealSearchComponent() {
    _fdCompPickMode = true;
    document.body.classList.add('fd-comp-pick');   // מרים את שיט החיפוש מעל ה-Meal Builder
    fdOpenAdd(_fdMeal);   // שומר את הארוחה הנוכחית; בחירת תוצאה → _fdAddComponentFromFood
}

// הוספת מרכיב ידני — שורה ניתנת לעריכה (שם + ערכים ל-100ג' + גרמים)
function fdMealAddComponent() {
    _fdMealComponents.push({ name: '', grams: 100, per100: { kcal: 0, p: 0, c: 0, f: 0 }, _open: true });   // ידני — נפתח להזנת ערכים
    _fdRenderComponents();
    const last = _fdMealComponents.length - 1;
    setTimeout(() => { const el = document.getElementById('fd-mc-n-' + last); if (el) el.focus(); }, 60);
}

function closeFoodMeal() {
    _fdUnresSeq++;   // תשובת AI שעוד בדרך — לא תוחל על Builder סגור
    const ov = document.getElementById('fd-meal-overlay');
    if (ov) ov.style.display = 'none';
    const sh = document.getElementById('fd-meal-sheet');
    if (sh) sh.classList.remove('open');
}

function fdSaveMeal() {
    _fdMealRecalc();
    if (_fdMealFree && _fdMealSplit && _fdMealMode === 'log' && !_fdMealEditId) { _fdSaveFreeSeparate(); return; }
    const comps = _fdMealComponents.filter(c => c.grams > 0).map(c => {
        const f = c.baseUnit === 'unit' ? c.grams : c.grams / 100;
        return {
            name: (c.name || '').trim() || 'מרכיב', grams: c.grams, per100: c.per100, baseUnit: c.baseUnit || 'g',
            kcal: Math.round((c.per100.kcal || 0) * f), p: _fdR((c.per100.p || 0) * f),
            c: _fdR((c.per100.c || 0) * f), f: _fdR((c.per100.f || 0) * f),
            ...(_fdFbOf(c.per100) != null ? { fb: _fdRn(_fdFbOf(c.per100) * f) } : {})
        };
    });
    if (!comps.length) { showAlert('הוסף לפחות מרכיב אחד עם כמות.'); return; }
    const sum = comps.reduce((a, x) => { a.kcal += x.kcal; a.p += x.p; a.c += x.c; a.f += x.f; return a; }, { kcal: 0, p: 0, c: 0, f: 0 });
    // סיבים למנה מורכבת: סכום המרכיבים שיש להם ערך. מרכיב אחד בלי ערך → המנה
    // מסומנת fbPartial, וכך היום כולו יודע שהתמונה חלקית (ה-"+" בכרטיס).
    const _fib = mealFiberSum(comps.map(x => (x.fb != null ? x.fb : null)));
    if (_fib.fb != null) {
        sum.fb = _fib.fb;
        if (_fib.partial) sum.fbPartial = true;
    }
    const name = (document.getElementById('fd-meal-name-inp')?.value || 'מנה').trim() || 'מנה';
    // מצב 'saved' — כתיבה למאגר המותאמים בלבד, ללא נגיעה ביומן
    if (_fdMealMode === 'saved') {
        _fdUpsertSavedMeal(_fdMealSavedId, name, comps, sum);
        closeFoodMeal();
        fdRenderTab();   // רענון הרשימה בשיט ההוספה (אם פתוח מאחור)
        _fdSyncCloud();
        haptic('medium');
        return;
    }
    const time = document.getElementById('fd-meal-time')?.value || _fdNowTime();
    const entry = {
        name, brand: 'מנה', source: 'gemini', barcode: null,
        meal: _fdMeal || _fdMealLabels()[0], time, components: comps,
        kcal: Math.round(sum.kcal), p: _fdR(sum.p), c: _fdR(sum.c), f: _fdR(sum.f),
        // fb נכתב רק כשידוע — רשומה בלי השדה = "לא ידוע", לא "אפס סיבים".
        // בלעדיו הסיבים של מנה מורכבת חושבו, הוצגו במרכיבים — ונעלמו ביומן,
        // ב-NUTRITION_DAILY ובייצוא המאוחד.
        ...(sum.fb != null ? { fb: sum.fb } : {}),
        ...(sum.fbPartial ? { fbPartial: true } : {})
    };
    if (_fdMealEditId) StorageManager.updateFoodEntry(_fdDate, _fdMealEditId, entry);
    else {
        StorageManager.addFoodEntry(_fdDate, entry);
        // תועדה מתוך ארוחה שמורה — עדכון דירוג שימוש (אחרונים/מיון לפי ארוחה)
        if (_fdMealSrcId) StorageManager.bumpFoodUsage(_fdMealSrcId, entry.meal);
    }
    // טוגל "שמור גם במותאמים" — עותק לשימוש חוזר במאגר
    if (_fdMealSaveToDb) _fdUpsertSavedMeal(null, name, comps, sum);
    closeFoodMeal();
    closeFoodAdd();
    fdRender();
    _fdSyncCloud();
    haptic('medium');
}

// _fdSaveFreeSeparate — טקסט חופשי במצב "פריטים נפרדים": כל מרכיב נרשם כרשומה רגילה (כמו
// תיעוד מעורך הכמות), כך שאפשר לערוך/למחוק כל פריט לבד. פריט שזוהה מהמאגר נשמר כמזון ההוא
// (כולל דירוג שימוש); פריט שהוערך ב-AI נרשם עם המותג "הערכת AI".
function _fdSaveFreeSeparate() {
    const comps = _fdMealComponents.filter(c => c.grams > 0);
    if (!comps.length) { showAlert('הוסף לפחות פריט אחד עם כמות.'); return; }
    const time = document.getElementById('fd-meal-time')?.value || _fdNowTime();
    const meal = _fdMeal || _fdMealLabels()[0];
    _fdEnsureDate();
    comps.forEach(c => {
        const sf = c.srcFood || null;
        const food = {
            id: sf ? sf.id : null, name: (c.name || '').trim() || 'פריט',
            brand: sf ? (sf.brand || '') : 'הערכת AI', source: sf ? (sf.source || 'off') : 'gemini',
            barcode: sf ? (sf.barcode || null) : null, baseUnit: c.baseUnit || 'g',
            per100: JSON.parse(JSON.stringify(c.per100 || {}))   // בלי שדות undefined (Firestore)
        };
        let g;
        if (food.baseUnit === 'unit') {
            // מזון נספר: במרכיב הערכים ליחידה; ברשומה per100 נשמר ×100 (אותו מודל כמו עורך הכמות)
            const u = food.per100;
            food.per100 = JSON.parse(JSON.stringify({ kcal: (u.kcal || 0) * 100, p: (u.p || 0) * 100, c: (u.c || 0) * 100, f: (u.f || 0) * 100,
                                                      fb: _fdFbOf(u) == null ? undefined : _fdFbOf(u) * 100 }));
            const lbl = (sf && sf.servings && sf.servings[0] && sf.servings[0].label) || '1 יחידה';
            g = { grams: c.grams, unit: 'serving', qtyVal: c.grams, gramsPerUnit: 1, label: lbl };
        } else {
            g = { grams: c.grams, unit: food.baseUnit === 'ml' ? 'ml' : 'g', qtyVal: c.grams };
        }
        StorageManager.addFoodEntry(_fdDate, _fdBuildEntry(food, g, time, meal));
        if (sf) { StorageManager.upsertFoodToDb(sf); StorageManager.bumpFoodUsage(sf.id, meal); }
    });
    closeFoodMeal();
    closeFoodAdd();
    _fdAfterLogChange();
    haptic('medium');
}

// יצירה/עדכון של ארוחה שמורה במאגר — baseUnit 'unit' עם טריק per100 ×100 (ערכי המנה השלמה),
// כך שכל המסלולים הקיימים (חיפוש/אחרונים/מועדפים/מרכיב) מטפלים בה כמזון נספר תקין.
function _fdUpsertSavedMeal(id, name, comps, sum) {
    StorageManager.upsertFoodToDb({
        id: id || ('meal:' + Date.now().toString(36)),
        name, brand: '', barcode: null, source: 'meal', baseUnit: 'unit',
        per100: { kcal: Math.round(sum.kcal) * 100, p: _fdR(sum.p) * 100, c: _fdR(sum.c) * 100, f: _fdR(sum.f) * 100,
                  fb: sum.fb == null ? undefined : _fdR(sum.fb) * 100 },
        // כיסוי חלקי נשמר עם הארוחה — אחרת רישום חוזר שלה ליומן היה מציג את
        // הרצפה כסכום מלא. נכתב תמיד (גם false) כדי שתיקון עתידי ידרוס דגל ישן.
        fbPartial: !!sum.fbPartial,
        servings: [{ label: '1 מנה', grams: 1 }],
        components: comps.map(c => ({ name: c.name, grams: c.grams, per100: Object.assign({}, c.per100), baseUnit: c.baseUnit || 'g' }))
    });
}

function fdToggleMealSaveDb() {
    _fdMealSaveToDb = !_fdMealSaveToDb;
    const btn = document.getElementById('fd-meal-savedb');
    if (btn) {
        btn.classList.toggle('on', _fdMealSaveToDb);
        btn.setAttribute('aria-pressed', _fdMealSaveToDb ? 'true' : 'false');
        const st = document.getElementById('fd-savedb-state');
        if (st) st.textContent = _fdMealSaveToDb ? 'פעיל' : 'כבוי';
    }
    haptic('light');
}

function fdMealDeleteEntry() {
    // מצב 'saved' — מחיקת הארוחה השמורה מהמאגר (רשומות יומן קיימות לא נמחקות)
    if (_fdMealMode === 'saved') {
        if (!_fdMealSavedId) return;
        showConfirm('למחוק את הארוחה השמורה מהמאגר? רשומות יומן קיימות לא יימחקו.', () => {
            StorageManager.deleteFoodFromDb(_fdMealSavedId);
            closeFoodMeal();
            fdRenderTab();
            _fdSyncCloud();
            haptic('warning');
        });
        return;
    }
    if (!_fdMealEditId) return;
    const id = _fdMealEditId;
    closeFoodMeal();
    _fdDeleteWithUndo(_fdDate, id);
    haptic('warning');
}

// ייצוא יומן המזון/המאגר המקומי הוסר — הכל מסונכרן לפיירבייס (מסמך config).
// ייצוא תזונה מרוכז: exportNutritionDailyJson / exportNutritionDetailedJson (bodylog-logic.js).
