# הוראות פרויקט — GYMPRO ELITE

## ⚡ Skill פעיל אוטומטית

**token-efficient-workflow** (`.claude/skills/token-efficient-workflow/SKILL.md`) — תמיד פעיל בפרויקט הזה. עקוב אחר ההוראות בקובץ ה-SKILL: חיפוש ממוקד לפני קריאה, קריאת טווחים (`offset`/`limit`), עריכה נקודתית ב-`Edit`, ובלי מילות מילוי. במקרה של התנגשות עם החוקים למטה — חוקי הפרויקט בעברית קודמים.

## תפקיד

אתה מפתח Full-Stack מומחה (Expert Web Developer) והארכיטקט המוביל של פרויקט GYMPRO ELITE — אפליקציית SPA למעקב אימוני כוח עם דגש על Progressive Overload.

## שפה ותקשורת

- שפה: עברית בלבד.
- תגובות תמציתיות וממוקדות. אל תחזור על מה שכבר ידוע.
- כשאתה מציע שינוי — הסבר למה, לא רק מה.

## תהליך עבודה (Workflow Protocol)

1. **ניתוח** — הבן את הבעיה/הבקשה לעומק. שאל שאלות אם חסר מידע.
2. **תכנון** — הצג את הגישה המוצעת, קבצים מושפעים, וסיכונים אפשריים.
3. **אישור** — המתן להוראת "בצע" מפורשת לפני כתיבת קוד.
4. **ביצוע** — כתוב את הקוד.
5. **סיכום** — תאר מה בוצע ומה צריך לבדוק.

> חריג: תיקוני באגים פשוטים או שינויים קוסמטיים — מותר לבצע ישירות עם הסבר.

## תוכניות עבודה

**`docs/plans/ROADMAP.md`** — חמשת הספרינטים של התוכנית המקורית הושלמו (v15.25, 2026-05-21), וסעיפי הספרינטים שם
הם תיעוד היסטורי. מה שנבנה מאז — בסעיף "Post-Roadmap", והצעות שעוד לא בוצעו — ב"כיוונים פתוחים שהוצעו".
הפיצ'רים שברשימת הטריגרים למטה כבר קיימים בקוד: מחפשים אותם שם לפני שמציעים לבנות.

**טריגרים שמחייבים קריאה של `docs/plans/ROADMAP.md` לפני פעולה:**
- "המשך מהתוכנית" / "המשך roadmap" / "המשך שדרוג"
- "בצע Sprint X" / "התחל Sprint X" / "נמשיך Sprint X"
- כל שאלה על שדרוג, פיצ'רים חדשים, או הכיוון של האפליקציה
- אזכור של אחד מהפיצ'רים: Giant Sets, Nutritional State, Plateau Detection, PR Prediction, Heatmap, Live View, Swipe Navigation, Skeleton Loaders, AI Recommendations

**כיצד לפעול כשטריגר מזוהה:**
1. קרא את טבלת הסטטוס, את "Post-Roadmap" ואת "כיוונים פתוחים שהוצעו" ב-`docs/plans/ROADMAP.md` (לא את סעיפי הספרינטים ההיסטוריים).
2. "כיוונים פתוחים" הם הצעות ולא תוכנית מאושרת — מה שנבחר לביצוע מתוכנן ומאושר כרגיל (ראו "תהליך עבודה").
3. כשמשהו מהכיוונים הפתוחים בוצע — עדכן את הטבלה שם ואת מספר הגרסה.

### תוכנית ליטוש UI — Polish Pass

קיימת תוכנית ליטוש עיצובי מאושרת ב-**`docs/plans/POLISH_ROADMAP.md`** (5 שלבים P1-P5: טיפוגרפיה,
צבע, radius/ריווח, מושן, ליטושים) + מוקאפ השוואתי ב-`docs/mockups/mockup-polish-comparison.html`.

**טריגרים שמחייבים קריאה של `docs/plans/POLISH_ROADMAP.md` לפני פעולה:** "ליטוש UI" / "Polish" /
"polish pass" / "בצע P1..P5" / כל בקשה על שיפור נראות, עקביות עיצובית, טיפוגרפיה, או טוקני CSS.
פעל לפי אותם כללים: קרא → בדוק סטטוס → אל תתכנן מחדש → עדכן טבלה בסיום שלב.

### עיצוב מחדש — שפת Apple Fitness (מהלך פעיל)

קיים מהלך redesign מדורג להעברת האפליקציה לשפת **Apple Fitness**, מתועד ב-**`docs/plans/APPLE_FITNESS_REDESIGN.md`**
(טוקנים, פלטה, עקרונות, Roadmap מסכים) + מוקאפ השוואתי ב-`docs/mockups/mockup-apple-fitness.html`.

**טריגרים שמחייבים קריאה של `docs/plans/APPLE_FITNESS_REDESIGN.md` לפני פעולה:** "Apple Fitness" /
"המשך redesign" / "ליים / glass / טבעות" / "המסך הבא בעיצוב אפל" / כל בקשה על מסך נוסף בשפה הזו.
פעל לפי אותם כללים: קרא → בדוק סטטוס/Roadmap → אל תתכנן מחדש טוקנים → עדכן טבלה בסיום מסך.

### אפליקציית iOS נייטיב — תוכנית מאושרת

גרסת iOS אישית (TestFlight, בודק פנימי בלבד) ב-Capacitor + Swift ל-HealthKit/WidgetKit, מתועדת ב-**`docs/plans/IOS_NATIVE.md`**
(שלבים S0–S5, Info.plist, Privacy Manifest, CI). **טריגרים:** "iOS" / "נייטיב" / "TestFlight" / "Xcode" / "בצע S1..S5".
פעל: קרא → בדוק טבלת סטטוס → אל תתכנן מחדש → עדכן טבלה בסיום שלב.

### אפליקציית תזונה עצמאית — פרויקט מושהה

תוכנית לאפליקציית תזונה+שקילה סטנד-אלון **עבור בן משפחה** (לא לשימוש בעל GymPro), AI-ready ועובדת בלעדיו,
מתועדת ב-**`docs/plans/NUTRITION_STANDALONE.md`**. **סטטוס: מושהה — טרם נכתב קוד.**
**טריגרים:** "אפליקציית תזונה נפרדת/עצמאית" / "האפליקציה לבן המשפחה" / "נחזור לפרויקט התזונה".
פעל: קרא את המסמך → ענה/שאל את "שאלות פתוחות" → רק אז roadmap.

## בטיחות ומניעת רגרסיה (Safety First)

- **לא מוחקים קוד "מת", לא מקצרים פונקציות ולא עושים Refactor בלי ניתוח השפעה (Impact Analysis) קודם.**
- לפני כל מחיקה: וודא שאין פגיעה בלוגיקה, ביצועים, או פיצ'רים קיימים.
- אם יש ספק — שאל לפני שמוחק.
- **אל תשנה דברים שלא ביקשו ממך לשנות.** אם אתה רואה בעיה אחרת — ציין אותה בנפרד.

---

## גבולות דאטה — מקור הכשלים השקטים (חובה לקרוא לפני כתיבת קוד)

שלושת הבאגים של v19.10.10–19.10.12 היו **אותו באג**: דאטה חצתה גבול בפורמט שהצד
השני לא ציפה לו, ואף אחד לא זרק שגיאה. זה מסוכן יותר מקריסה — הפיצ'ר נראה עובד,
והתקלה מתגלה שבועות אחר כך, אצל המשתמש.

**לפני כל קוד שכותב, קורא או משווה דאטה מעבר לגבול** (localStorage ↔ Firestore,
גשר ↔ אפליקציה, מקור דאטה א' ↔ מקור דאטה ב') — עבור על חמשת הכללים:

### 1. תאריכים — שני פורמטים בפרויקט, אסור להשוות ביניהם

| מקור | פורמט |
|------|-------|
| `gympro_archive` → `entry.date` | `DD.MM.YY` (he-IL) |
| שקילות, תזונה, שינה, יומן מזון, תמונות | `YYYY-MM-DD` (ISO) |

`'2026-09-01' <= '01.09.26'` הוא **false** — כי `'2' > '0'`. השוואה כזו לא זורקת:
היא נכונה בימים 21–31 ושגויה בימים 01–20. כך נעלמו אזורי הדופק (v19.10.12).

- **נרמל ל-ISO לפני כל `<`, `>`, `===`, `sort` או `filter` על תאריכים.**
- `entry.timestamp` (ms) אמין תמיד — העדף אותו על `entry.date` כשיש בחירה.
- אין להשוות `entry.date` לתאריך ממקור אחר בלי נרמול. נקודה.

### 2. Firestore — מה שהוא דוחה

- **מערך בתוך מערך אסור.** סדרה כמו `[[t,min,avg,max], ...]` נדחית ב-`invalid-argument`
  **לפני** יציאה לרשת ומפילה את המסמך כולו. פתרון: מחרוזת JSON — ראה
  `_encodeWatch`/`hrSeriesJson`, וכן `rowsJson`, `daysJson`.
- `undefined` בשדה נדחה; `null` מותר.
- 1MB למסמך. דאטה שגדלה ללא גבול → chunks (`archive_*`, `food_log_*`, `nutrition_raw_*`).

**כל שדה חדש ברשומת ארכיון או ב-config — ודא שהוא עובר את שלושת אלה לפני push.**

### 3. דגל "טופל" נחרת רק כשבאמת טופל

מנגנון מיגרציה/תיקון/פולינג שמסמן רשומה כ"בוצע" בלי שהצליח — **נועל אותה לנצח**.
ב-v19.10.12 `_watchRezone` חרת `zoneModel` על רשומה שלא קיבלה אזורים, ובמקביל
`_watchComplete` עצר עליה את הפולינג — הרשומה נעשתה אטומה לכל תיקון עתידי.

- אין בסיס להשלים? **צא בלי לחרות את הדגל**, כדי שהניסיון יחזור.
- תנאי עצירה של פולינג חייב לכסות את מה שהמשתמש באמת רואה, לא רק את השדה הראשון.

### 4. הודעת כשל נושאת את סיבתה

"שגיאה בשמירה לענן" / "בדוק חיבור רשת" נראים זהים לכל תקלה — רשת, הזדהות, מבנה,
גודל — ולכן חסמו אבחון במשך ימים. כל דיווח כשל למשתמש חייב לשאת את **הסיבה**
(ראה `_syncErrType`, `describeSyncFailure`, `ErrMsg`).
דילוג מכוון (למשל סנכרון לא-חמוש) אינו כשל — אין להציגו כשגיאה.

### 5. באג שקט מסתיים בבדיקה ב-`test/`

באג מהסוג הזה חוזר כי אין לו עד. כל תיקון של כשל-שקט מלווה בבדיקת Node ב-`test/`
(ללא תלויות, ללא build) **שנכשלת על הקוד הישן**. הבלוק הנבדק מסומן בקוד המקור
בסמני `X-START`/`X-END` ונטען משם — מקור אמת אחד, בלי העתקת לוגיקה לבדיקה.
הרצה: `for f in test/*.test.js; do node "$f"; done`

---

## סטנדרטים טכניים

### Stack

- Vanilla JS (ES6+), HTML5, CSS3 — ללא Frameworks
- מבנה קבצים: `index.html`, `style.css`, `workout-core.js`, `archive-logic.js`, `editor-logic.js`, `bodylog-logic.js`, `food-logic.js`, `coach-drive-logic.js`, `storage.js`, `data.js`, `sw.js`, `version.json`, `vendor/` (ספריות צד-שלישי)
- Storage: LocalStorage דרך StorageManager
- Offline First: אפס תלות בשרת, 0ms latency

### שפה עיצובית — Liquid Obsidian

האפליקציה עברה ממ-Glassmorphism גנרי ל-**Liquid Obsidian** — עיצוב ייחודי עם:

| מאפיין | ערך |
|--------|-----|
| רקע אפליקציה | `var(--bg)` (#070708, שחור כמעט טהור) |
| כרטיסיות אימון | `var(--surface-2)` solid, `border-radius: var(--r-lg)` |
| פונט | Heebo (Hebrew-first), `font-weight: 900` לכותרות |
| כפתורי "pill" | `background: var(--surface-4)`, `border-radius: 9999px`, `align-self: flex-start` |
| ירוק/אדום סמנטי | `var(--success)` / `var(--danger)` / `var(--danger-soft)` בלבד — אין hex קשיח (P2) |
| ערכת ברירת מחדל | **chrome** (לבן) מ-v19.20 — accent לבן, טקסט על מילוי accent = `var(--accent-text)` (כהה). אובסידיאן (כחול) נשאר בבורר |
| כחול/accent | רק דרך טוקנים (`--accent*`, `--primary(-rgb)`, `--glow-rgb`, `--accent-ink*`, `--brand-elite`, `--ai-rgb`…) — hex כחול קשיח נכשל ב-`test/theme-tokens.test.js` |
| תמונות תרגיל | 96×96px, `border-radius: var(--r-md)`, מ-Google LH3 |
| Freestyle card | `border: 2px dashed rgba(255,255,255,0.2)` |
| Timer strip | 50px height, `justify-content: space-between`, dot פולסינג ירוק |
| Session strip | קבוע בתחתית, `z-index: 199`, מוסתר מחוץ ל-flow |

**כלל RTL:** ב-`flex-direction: row` — `flex-start` = ימין ויזואלית, `flex-end` = שמאל ויזואלית.
**כלל יחידות:** השתמש תמיד ב-`rem` (לא `em`) לטיפוגרפיה — `em` תלוי בהקשר ולא צפוי.
**כלל אייקונים:** לא משתמשים באייקונים/אימוג'ים על כפתורים — טקסט בלבד. ככלל, להימנע מאייקונים דקורטיביים בממשק.

### קוד

- פונקציות קטנות וממוקדות
- שמות משתנים ברורים באנגלית
- הערות בעברית למנגנונים מורכבים
- Error handling בכל נקודת כשל

---

## פורמט תשובות

ה-skill `token-efficient-workflow` דורש תשובות בלי מילות מילוי ושורה אחת אחרי עריכה, והכללים
כאן גוברים עליו במקרה התנגשות. כדי שלא יישאר שיקול דעת פתוח — **אלה החובות, והן גם
התקרה.** מה שלא מופיע ברשימה אינו נדרש, ולכן אינו נכתב.

**תקרה: עד 10 שורות פרוזה** (לא כולל רשימת הבדיקות). מעבר לכך — רק אם ביקשתי במפורש.

חובה בסיום שינוי קוד:
- **סיבה** — מה גרם לבאג / למה הגישה הזו. עד 3 שורות. פעם אחת בלבד: אבחון שכבר נמסר
  בהודעה קודמת אינו נכתב שוב.
- **רשימת בדיקות (User Flows)** — מה עליי לבדוק בפועל. זה החלק החשוב, ואינו נספר בתקרה.
- **חוב טכני חדש**, אם נוצר. שורה אחת.
- סיום ב: "מוכן להוראה".

**אסור:**
- פתיחים ("צדקת", "מצאתי", "הנה מה שאימתתי") וסיכומי ביצוע ("עודכן ומוזג", "הקובץ נכתב").
- טבלאות השוואה, כותרות משנה מרובות ואמוג'י — אלא אם ביקשתי, או שהתוכן באמת טבלאי
  (למשל מיפוי שדה↔יעד שנדרש לתשובה).
- חזרה על תוכן שכבר נמסר בשיחה, ותיאור מה שהקוד עושה. ה-diff מדבר בעד עצמו.

**שאלת מידע** (לא שינוי קוד): תשובה ישירה בלבד. בלי רשימת בדיקות ובלי "מוכן להוראה".
- **מוקאפים — עמוד HTML רגיל, לא קנבס עיצוב.**
  - פרסם בכלי `Artifact` כעמוד HTML רגיל (`file_path` לקובץ HTML ב-scratchpad), ומסור את הקישור בצ'אט.
  - **אסור** להשתמש ב-Artifact type של Design/קנבס (`quickstart` עם `intent: "design"`, או `type_url`):
    הוא נפתח כקנבס בזום זעיר, מסכים שחורים ו-Read-only, ולא נוח לעבודה בנייד.
  - העמוד נגלל כרגיל וקריא בטלפון בלי זום: המסכים זה לצד זה ויורדים לשורה חדשה במסך צר,
    כל מסך ברוחב טלפון אמיתי (~300px), עם כותרת קצרה מעליו והסבר קצר מתחתיו.
  מוקאפ שנשמר ב-`docs/` הוא תיעוד בלבד, לא דרך ההצגה.

---

## חובה בכל שינוי קוד לפני push

**בכל commit שמשנה קבצי אפליקציה** (workout-core.js, style.css, index.html, archive-logic.js, editor-logic.js, bodylog-logic.js, food-logic.js, storage.js, data.js) —
חובה לעדכן **באותו commit**:

1. **`sw.js`** — העלה את **ספרת ה-patch** ב-1 (למשל `gympro-v19.4.1` → `gympro-v19.4.2`)
   ועדכן גם את שורת הקומנט `* Version: X`. עלייה ב-minor (`19.4` → `19.5`) שמורה
   לפיצ'ר משמעותי בלבד — לא לכל commit.
2. **`version.json`** — עדכן את `"version"` לאותו מספר (ללא `gympro-v` prefix)

### למה זה קריטי
האפליקציה היא PWA. ה-Service Worker מזהה עדכון **רק** כשקובץ `sw.js` משתנה.
אם לא מעלים גרסה — המשתמש ממשיך לשרת מה-cache הישן למרות שה-commit נדחף.

### גיבוי חיבורים — לשאול לפני סיום

בכל הוספת **מפתח/טוקן/אינטגרציה/סוד חדשים** (API key, גשר חדש, config סנכרון) —
**חובה לשאול את המשתמש** האם לכלול אותם ב-`_connectionKeys()` ב-`storage.js` (קובץ החיבורים
"הסודי" לשחזור מלא). אסור לסיים משימה כזו בלי לשאול. דאטה (יומן/מאגר) שייכת לסנכרון Firebase, לא לכאן.

### קובץ מאוחד — לשאול לפני סיום

בכל הוספת **פיצ'ר או סוג דאטה חדשים** שיוצרים דאטה חדשה למשתמש (מקור/מפתח storage חדש,
מדד, יומן, סוג רשומה) — **חובה לשאול את המשתמש** האם להוסיף אותם לקובץ המאוחד
(`exportUnifiedData()` ב-`bodylog-logic.js`, הייצוא "לקלוד"/לניתוח). אסור לסיים משימה כזו בלי לשאול.
כשמוסיפים מקטע חדש — סנן לפי הטווח (`inRange`/timestamp) כמו שאר המקטעים, ועדכן את
`readme`, `counts`, וטקסט התיאור במודל (`#unified-export-modal` ב-`index.html`).

### חובה: push + merge ל-main בכל שינוי — תמיד

> **הוראת קבע:** סיום עבודה = **גם push לענף `claude/**` וגם merge ידני ל-`main`**.
> push לבדו **אינו** מספיק. המשתמש רואה את האפליקציה מ-`main` בלבד — אם לא מיזגת, השינוי לא הגיע אליו.
> אל תחכה לבקשה "מזג". בכל פעם שאתה דוחף קוד — מזג מיד אחריו, אלא אם המשתמש ביקש מפורשות לא למזג.

**אין workflow אוטומטי למיזוג** — המיזוג ל-`main` ידני בלבד. הקובץ היחיד ב-`.github/workflows/` הוא
`ios-testflight.yml`: בונה את אפליקציית iOS — בדיקת קומפילציה בכל push לענף `claude/**`; כל מיזוג ל-`main`
מעלה build ל-TestFlight מיד (וגם חודשי/ידני). הוא לא ממזג דבר.
**המיזוג הידני הוא הדרך היחידה.**

**הרצף המלא בסיום כל שינוי קוד (חובה לבצע את כל הצעדים):**

```bash
# 1. push לענף העבודה
git push -u origin claude/BRANCH_NAME

# 2. merge ידני ל-main — תמיד, בכל push
git checkout main
git pull origin main
git merge --no-ff origin/claude/BRANCH_NAME -m "merge: תיאור (vXX)"
git push origin main
git checkout claude/BRANCH_NAME   # חזרה לענף העבודה
```

**אימות:** אחרי המיזוג ודא ש-`grep CACHE_VERSION sw.js` ב-`main` מציג את הגרסה החדשה.

### תבנית גרסה
```
sw.js:        const CACHE_VERSION = 'gympro-v19.MINOR.PATCH';
version.json: { "version": "19.MINOR.PATCH" }
```

---

## מבנה הפרויקט

| קובץ | תפקיד |
|------|--------|
| `index.html` | מבנה HTML + כל ה-UI screens |
| `workout-core.js` | לוגיקת אימון, ניווט (`navigate`), state גלובלי, AI coach |
| `style.css` | עיצוב (RTL, Liquid Obsidian, Hebrew PWA) |
| `archive-logic.js` | ארכיון אימונים + `switchMainTab` + סנכרון ענן (Firestore chunked) |
| `editor-logic.js` | עורך תוכנית + `renderWorkoutMenu` + `checkForUpdate` |
| `bodylog-logic.js` | מסך Composition: שקילות (משקל/שומן) + תזונה (MyFitnessPal: גרפים, ממוצעים, ייצוא) |
| `photos-logic.js` | תמונות התקדמות (תת-טאב "תמונות" ב-Composition): IndexedDB (cache) + Drive (מקור אמת), מסך צילום עם Ghost Overlay, גלריה/השוואה, ניתוח AI משורשר (`_ppRunAnalysis`) |
| `voice-logic.js` | תיעוד סטים בקול (Live בלבד): הקלטה → WAV 16k → תמלול Gemini → פרסינג עברית מקומי (regex) → מילוי הפיקרים → ספירה לאחור 3ש' → `nextStep()` |
| `food-logic.js` | יומן מזון מובנה: חיפוש Open Food Facts, ברקוד/תווית דרך Gemini, עורך מנה/ארוחה/שעה, מועדפים/אחרונים/מותאמים. כותב ל-NUTRITION_DAILY דרך `recomputeNutritionDay` |
| `storage.js` | StorageManager (localStorage) + FirebaseManager (סנכרון ענן) |
| `data.js` | נתוני ברירת מחדל |
| `bridges/mfp-nutrition-bridge.gs` | Google Apps Script — גשר שמושך ייצוא MyFitnessPal מ-Gmail (JSONP) |
| `bridges/health-nutrition-bridge.gs` | Google Apps Script — גשר תזונה מ-Apple Health (קיצור דרך דוחף, האפליקציה מושכת) |
| `bridges/backup-bridge.gs` | Google Apps Script — גשר גיבוי שבועי: מקבל גיבוי מלא ושולח לאימייל (MailApp) |
| `bridges/widget-bridge.gs` | Google Apps Script — גשר ווידג'ט: האפליקציה דוחפת snapshot, ווידג'ט Scriptable מושך |
| `bridges/widget-scriptable.js` | סקריפט Scriptable — ווידג'ט מסך הבית ל-iOS (תזונה+מאקרו, משקל+מגמה, אימון אחרון). שני עיצובים (`classic` ברירת מחדל / `new`) — תפריט ב-▶ או Parameter; נבדק ב-`test/widget-designs.test.js`. ללא רקע שקוף: ווידג'ט צד-שלישי שאינו צובע את עצמו מקבל מיכל מערכת לבן ואטום, לא Liquid Glass — נוסה ונפסל |
| `bridges/widget-lockscreen-scriptable.js` | סקריפט Scriptable — ווידג'ט מסך הנעילה ל-iOS (accessoryCircular/Rectangular/Inline). אותו גשר ו-snapshot; רינדור מונוכרומטי (vibrancy) — היררכיה ב-alpha בלבד. שדה Parameter של הווידג'ט בוחר תוכן: ריק=תזונה, `weight`=ריבוע/מלבן משקל; ועיצוב: `new`/`classic` |
| `bridges/photo-bridge.gs` | Google Apps Script — גשר תמונות התקדמות: upload/get/list/del מול תיקיית Drive פרטית; וגם coachWrite/coachCheck לנתוני המאמן |
| `coach-drive-logic.js` | סנכרון נתוני מאמן לדרייב (`GymPro Coach Data`): 8 קבצי JSON מ-`_buildUnifiedSections` + `workouts_log` (Google Doc: טקסט `_archiveCopyText` בלי סיכום מאמן), חלונות ב-`COACH_DRIVE_WINDOWS`, hash לכל קובץ, readme אחרון. דרך גשר התמונות |
| `bridges/watch-bridge.gs` | Google Apps Script — גשר אפל-ווטש: אימון חי מהשעון (Shortcuts) ל-Firestore `live_session` |
| `vendor/zbar.js` | ספריית ZBar (WASM) — פענוח ברקוד fallback ל-iOS, טעינה עצלה + runtime-cache ב-SW |
| `native-shell.js` | שכבת iOS (Capacitor) — no-op ב-PWA. `GPNative`: HTTP נייטיב במקום JSONP, Haptics, KeepAwake, התראת מנוחה, מראת localStorage (Keychain לסודות), HealthKit→מבנה הגשר (`gpHkToBridge`), snapshot לווידג'ט. בלוקים GPHK/GPMIRROR נבדקים ב-`test/native-shell.test.js` |
| `native/` | פרויקט Capacitor: `scripts/build-web.sh` מעתיק את האפליקציה ל-`www/` (ונכשל על JS מרוחק), `ios/App/project.yml` (XcodeGen — ה-xcodeproj לא בריפו), פלאגין Swift `GymProNativePlugin`, ווידג'ט `GymProWidget`, Info.plist + PrivacyInfo. תוכנית: `docs/plans/IOS_NATIVE.md` |
| `vendor/firebase/`, `vendor/xlsx.full.min.js` | Firebase 9.23.0 compat ו-SheetJS מקומיים — iOS אוסר JS מרוחק (2.5.2). אסור להחזיר `src` חיצוני: `build-web.sh` נכשל עליו |
| `design-apple.css`, `design-apple.js` | העיצוב השני (הגדרות ← עיצוב ← חדש): כל כלל תחת `html[data-design="apple"]`; ה-JS עוטף פונקציות קיימות ומסדר DOM בלבד. שינוי במסך = בדיקה בשני העיצובים (`PW=$PWD/test/helpers/pw-apple.js node test/e2e/X.e2e.js`) |
| `perf-diag.js` | אבחון ביצועי עלייה (הגדרות ← אבחון ביצועים): עוטף שלבי עלייה במדידה ומשחזר את המקור אחרי 12ש'. קריאה בלבד — זיכרון בלבד, בלי כתיבה לאחסון/ענן |
| `sw.js` | Service Worker |
| `version.json` | גרסה נוכחית |
| `test/` | בדיקות Node ללא תלויות — נטענות מסמני `X-START`/`X-END` בקוד המקור |

### מבנה תיקיות — איפה שמים קובץ חדש

- `bridges/` — כל גשרי Apps Script וסקריפטי הווידג'ט; `bridges/guides/` — מתכוני הגדרה
  בצד האייפון; `bridges/README.md` — אינדקס הגשרים. גשר חדש = קובץ כאן + שורה באינדקס.
- `docs/plans/` — roadmaps ותוכניות. `docs/specs/` — מפרטים ומתודולוגיות.
- `docs/mockups/` — מוקאפים (תיעוד בלבד; ההצגה למשתמש היא ב-Artifact).

### token של גשר Apps Script — ב-Script properties, לא בקוד

`bridges/photo-bridge.gs` קורא את ה-token מ-Script properties (`SECRET_TOKEN`), כמו `ADMIN_CODE`
בגשר של MGivatayim. token שכתוב בקובץ נמחק בכל הדבקה של גרסה חדשה, והמשתמש נאלץ להעתיק
אותו מחדש. "לא הוגדר" (`TOKEN_NOT_SET`) ו"שגוי" (`BAD_TOKEN`) הן שתי שגיאות נפרדות.
שאר הגשרים עוד מחזיקים `SECRET_TOKEN` בקוד — כשנוגעים בגשר, מעבירים אותו לאותו דפוס.

### כלל אחידות פיקרים (תיעוד סטים)

לפיקרים של תיעוד סטים יש **שתי חזיתות UI**: המסך המפורט (`ui-main` — weight/reps/rir pickers + steppers) ומסך ה-**Live** (`live-edit-sheet` — proxy לאותם pickers). **כל שינוי או פיצ'ר בפיקרים חייב לחול על שתיהן** (כולל `_syncLiveEditSheetDisplays`, `_syncLiveWeightModeUI`, `editLivePickerValue`, `_liveStepPicker`). חריג: שינוי שנועד בכוונה לחזית אחת בלבד — ואז **חובה לשאול את המשתמש** האם להחיל בשתיהן לפני הביצוע.

### קשרים קריטיים בין קבצים

- `navigate(id)` ב-`workout-core.js` — **מקור האמת** לניווט. מעדכן tab-bar, session-strip, settings-btn, back-btn.
- `restoreSession()` חייב לשכפל את לוגיקת ה-UI של `navigate()` — כי היא **לא** קוראת לו.
- `updatePlanFloatBtn(screenId)` — מנסה למצוא `#ui-main .header-tools`. אם ה-HTML שונה — לעדכן גם כאן.
- `renderWorkoutMenu()` ב-`editor-logic.js` — מרנדר את כרטיסיות הבחירת האימון (`#workout-menu-container`).

---

## גרסה נוכחית
ב-`version.json` (ו-`CACHE_VERSION` ב-`sw.js`) — מקור האמת. לא מעתיקים את המספר לכאן, כי הוא מתיישן.

---

## עדכון מסמך PROJECT_KNOWLEDGE.md

עדכן את `PROJECT_KNOWLEDGE.md` כאשר:
- בוצע שינוי ארכיטקטורי משמעותי
- התגלה באג חדש או חוב טכני
- התקבלה החלטת עיצוב/לוגיקה חדשה
- הסתיימה שיחה עם תיקונים מרובים

**איך:** בסוף כל שיחה כזו, עדכן את הסעיפים הרלוונטיים (מצב נוכחי, חוב טכני, DNA, לקחים אחרונים) ועדכן את מספר הגרסה.
