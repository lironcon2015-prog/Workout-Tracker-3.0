# GymPro iOS — אפליקציית נייטיב (שימוש אישי, TestFlight)

> **סטטוס: S1–S5 נכתבו (v19.23.0); ממתין ל-S0 ולבדיקה על מכשיר.**
> הפצה: TestFlight, בודקים פנימיים בלבד (אין App Review). חשבון מפתח: אצל האח (Account Holder).
> **אין מק בתהליך:** המק של האח הוא Intel ולא יוכל לבנות לאחר אפריל — כל הבנייה ב-GitHub Actions (`macos-26`),
> ו-S0 כולו בדפדפן. פרומפט לקלוד של האח: `docs/plans/IOS_S0_BROTHER_PROMPT.md`.
> טכנולוגיה: Capacitor (עטיפת קוד ה-JS הקיים) + Swift נייטיב ל-HealthKit ול-WidgetKit.
> מקור אמת אחד: קבצי האפליקציה בשורש הריפו. ה-PWA ממשיכה לעבוד במקביל, בלי שינוי בזרימה שלה.

## טבלת סטטוס

| שלב | תוכן | סטטוס |
|-----|------|-------|
| S0 | הגדרה חד-פעמית בחשבון המפתח (האח, בדפדפן) | ⏳ ממתין לאח |
| S1 | מעטפת Capacitor + ביטול קוד מרוחק | 🟡 קוד נכתב — טרם קומפל/נבדק על מכשיר |
| S2 | יכולות נייטיב: Keychain, Haptics, התראות, אחסון עמיד | 🟡 קוד נכתב — טרם קומפל/נבדק על מכשיר |
| S3 | HealthKit — מחליף את גשר Apple Health | 🟡 קוד נכתב — טרם קומפל/נבדק על מכשיר |
| S4 | WidgetKit — מחליף את Scriptable + גשר הווידג'ט | 🟡 קוד נכתב — טרם קומפל/נבדק על מכשיר |
| S5 | CI: בנייה והעלאה אוטומטית ל-TestFlight | 🟡 קוד נכתב — טרם קומפל/נבדק על מכשיר |

---

## עקרונות

1. **הקוד ארוז באפליקציה (Guideline 2.5.2).** שום JS לא נטען מהרשת בזמן ריצה. עדכון = build חדש ב-TestFlight.
2. **אותו קוד, שני ערוצים.** הבדלי התנהגות רק דרך `window.Capacitor?.isNativePlatform()`, בנקודות מעטות ומסומנות.
3. **סודות ב-Keychain, לא ב-localStorage** (בגרסת iOS).
4. **כללי גבולות הדאטה של CLAUDE.md חלים במלואם** — HealthKit ו-App Group הם גבולות חדשים: תאריכים ב-ISO, בדיקת Node ב-`test/` לכל המרה.

---

## S0 — הגדרה חד-פעמית (האח, ~30 דק', בדפדפן — מפורט בפרומפט)

- [ ] Apple Developer Program פעיל.
- [ ] App ID: `com.<team>.gympro` + Capabilities: **HealthKit**, **App Groups** (`group.com.<team>.gympro`).
- [ ] App ID לווידג'ט: `com.<team>.gympro.widget` + אותו App Group.
- [ ] יצירת אפליקציה ב-App Store Connect (שם פרטי, לא מתפרסמת).
- [ ] **הוספת המשתמש כ-User ב-App Store Connect** (תפקיד Developer/Marketing) → ואז כבודק פנימי ב-TestFlight.
      בודק פנימי חייב להיות User בצוות; בודק חיצוני מחייב Beta Review — לא משתמשים בזה.
- [ ] App Store Connect API Key (Users and Access → Integrations, תפקיד App Manager) → קובץ `.p8`, Key ID, Issuer ID.
      נשמרים כ-GitHub Secrets בלבד (S5). **לא בריפו, לא בצ'אט.**
- [ ] Team ID — נכתב ב-`capacitor.config` / פרויקט Xcode (לא סוד).

---

## S1 — מעטפת Capacitor + ביטול קוד מרוחק

**מבנה (בפועל):** פרויקט Xcode נוצר ב-XcodeGen מ-`native/ios/App/project.yml` ולא נשמר בריפו.
```
native/
  package.json            # @capacitor/core, @capacitor/ios, @capacitor/cli + plugins
  capacitor.config.json   # appId, webDir: "www", ios.contentInset, server: אין (לא נטען מ-URL)
  scripts/build-web.sh    # מעתיק את קבצי האפליקציה מהשורש ל-native/www (www ב-.gitignore)
  ios/App/...             # פרויקט Xcode (נוצר ב-cap add ios, נשמר בריפו)
```

**קוד מרוחק שנטען היום — חייב לצאת:**

| מקום | מה נטען | פתרון |
|------|---------|-------|
| `index.html` `loadFirebaseSDK` | Firebase 9.23.0 compat מ-gstatic | העתקה ל-`vendor/firebase/` (גם ה-PWA מרוויחה offline) |
| `bodylog-logic.js` `_ensureSheetJS` | SheetJS מ-jsdelivr | העתקה ל-`vendor/xlsx.full.min.js` |
| `workout-core.js` `_jsonpRequest` (+ `food-logic.js`) | JSONP — הזרקת `<script>` מגשר Apps Script | בנייטיב: `CapacitorHttp` (fetch נייטיב, בלי CORS) → `JSON.parse`. ב-PWA נשאר JSONP |

**התנהגות שמושבתת בנייטיב:**
- רישום `sw.js` (שורה 17 ב-`index.html`) — לא נרשם; הקבצים כבר מקומיים.
- `checkForUpdate` (`editor-logic.js`) — לא בודק `version.json`; מציג גרסת build.

**Info.plist:**
- `CFBundleDevelopmentRegion = he`, תמיכה RTL.
- `ITSAppUsesNonExemptEncryption = NO` (HTTPS בלבד → פטור, חוסך שאלת export compliance בכל העלאה).
- ATS ברירת מחדל (HTTPS בלבד) — ללא חריגים.
- iOS מינימלי: 17.0. iPhone בלבד, Portrait.
- אייקון 1024×1024 **ללא alpha**, Launch Screen בצבע `--bg`.

**מחרוזות הרשאה (חובה — בלעדיהן קריסה):**
`NSCameraUsageDescription` (ברקוד, תמונות התקדמות), `NSMicrophoneUsageDescription` (תיעוד סטים בקול),
`NSPhotoLibraryUsageDescription` / `NSPhotoLibraryAddUsageDescription` (אם נבחר/נשמר לגלריה),
`NSHealthShareUsageDescription` / `NSHealthUpdateUsageDescription` (S3). טקסט בעברית, מה ולמה.

**`PrivacyInfo.xcprivacy` (נבדק בהעלאה, גם ל-TestFlight):**
- `NSPrivacyTracking = false`, אין tracking domains.
- Required Reason APIs: `UserDefaults` → `CA92.1` (אפליקציה) + `1C8F.1` (App Group, S4); `FileTimestamp` → `C617.1` אם נדרש.
- Collected Data Types: Health, Fitness, Photos, Audio — Linked to user: No, Tracking: No, Purpose: App Functionality.
- תוספים צד-שלישי חייבים privacy manifest משלהם — לבחור רק כאלה שמספקים.

---

## S2 — יכולות נייטיב

- **Keychain:** מפתח Gemini + tokens של הגשרים (`KEY_*_TOKEN`) + Firebase config. שכבת `SecureStore` ב-`storage.js`
  שבנייטיב כותבת ל-Keychain ובווב ל-localStorage — API זהה, בלי לגעת בקוראים.
  ⚠️ `_connectionKeys()` חייב להמשיך לייצא אותם (קריאה מ-SecureStore).
- **Haptics:** `navigator.vibrate` לא קיים ב-iOS בכלל → `@capacitor/haptics` בתוך פונקציית הרטט הקיימת (`workout-core.js` ~שורה 1000).
- **התראות מקומיות:** סיום טיימר מנוחה כשהאפליקציה ברקע (`@capacitor/local-notifications`). לא push, לא שרת.
- **Keep Awake** בזמן אימון פעיל.
- **אחסון עמיד:** localStorage ב-WKWebView יכול להימחק בלחץ אחסון. מראה (mirror) של מפתחות `gympro_*`
  לקובץ ב-Application Support בכל כתיבה (debounced), ושחזור בעלייה אם localStorage ריק.
  דגל "שוחזר" נחרת רק אחרי שחזור מלא (כלל 3). בדיקת Node ל-merge/restore.
- **Safe area / Status bar:** `env(safe-area-inset-*)` כבר בשימוש? לוודא בתחתית (session strip, tab bar).

---

## S3 — HealthKit (מחליף את `bridges/health-nutrition-bridge.gs` בנייטיב)

פלאגין Swift קטן משלנו (`GymProHealth`) — שליטה מלאה, בלי תלות צד-שלישי:
- **קריאה:** אנרגיה תזונתית + חלבון/פחמימה/שומן (סכומים יומיים), משקל, אחוז שומן, דופק בזמן אימון.
- **כתיבה (אופציונלי):** אימון כוח כ-`HKWorkout` (משך, קלוריות).
- פלט: ימים ב-`YYYY-MM-DD` לפי אזור זמן מקומי → נכנס לאותו נתיב כמו הגשר היום (`NUTRITION_DAILY` / שקילות).
- הגשר נשאר ב-PWA; בנייטיב הוא מוסתר ו-HealthKit מחליף אותו.
- בדיקה ב-`test/`: המרת תשובת הפלאגין לרשומות היומיות (גבולות יום, ISO, יחידות kcal/g/kg).

---

## S4 — WidgetKit (מחליף את Scriptable + `bridges/widget-bridge.gs` בנייטיב)

- Widget Extension ב-SwiftUI: מסך בית (small/medium) + מסך נעילה (circular/rectangular/inline) — אותו תוכן כמו היום
  (תזונה+מאקרו, משקל+מגמה, אימון אחרון).
- האפליקציה כותבת את אותו snapshot (JSON) ל-`UserDefaults(suiteName: App Group)` דרך פלאגין קטן,
  ומבקשת `WidgetCenter.reloadAllTimelines()`. בלי רשת, בלי גשר, בלי token.
- ווידג'ט נייטיב מקבל רינדור מערכת אמיתי (כולל מצב accented / glass של iOS) — מה שנפסל ב-Scriptable.
- ה-snapshot נבנה מהקוד הקיים שבונה אותו לגשר — מקור אחד.

---

## S5 — CI: GitHub Actions → TestFlight

- `.github/workflows/ios-testflight.yml` על `macos-26`. push לענף `claude/**` = בדיקת קומפילציה בלבד.
  העלאה ל-TestFlight: **לילית** (רק אם קבצי האפליקציה ב-`main` השתנו ב-25 השעות האחרונות), **ידנית** (Run workflow),
  ו**חודשית** בכל מקרה — build פג אחרי 90 יום. כך הטלפון לא מקבל עדכון על כל מיזוג.
- צעדים: `build-web.sh` → `npm ci` → `npx cap sync ios` → build number = `github.run_number`,
  marketing version = `version.json` → `xcodebuild archive` עם חתימה אוטומטית דרך API Key
  (`-allowProvisioningUpdates -authenticationKey*`) → `exportArchive` → העלאה (`xcrun altool --upload-app` / `notarytool`-style API key).
- Secrets: `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` (base64). לא בקוד.
- כשלון בנייה מדווח עם הסיבה (כלל 4) — לא "build failed" ערום.
- ⚠️ CLAUDE.md קובע היום "אין workflow אוטומטי / `.github` לא קיימת" — לעדכן את הסעיף בסיום S5.
- גרסת iOS עולה עם `version.json`; כלל העלאת `sw.js` נשאר כמו שהוא (ה-PWA).

---

## סיכונים

| סיכון | מיתון |
|-------|-------|
| פיצול התנהגות PWA ↔ iOS | בדיקות `isNativePlatform` במקומות מעטים ומסומנים; אין fork של קבצים |
| getUserMedia (ברקוד/קול) ב-WKWebView | נתמך מ-iOS 14.3 עם מחרוזות הרשאה; לבדוק בפועל כבר ב-S1 |
| מחיקת localStorage | mirror לקובץ (S2) + סנכרון Firebase הקיים |
| תלות באח לכל build | CI עם API Key — אחרי S0 אין צורך במק |
| build פג אחרי 90 יום | cron חודשי ב-S5 |
| הגירת דאטה מה-PWA לאפליקציה | ייבוא קיים: קובץ חיבורים + שחזור מ-Firebase. אין העברה אוטומטית בין Safari לאפליקציה |

## מה נבדק ידנית על המכשיר בכל שלב

S1: כל המסכים, עלייה offline, ברקוד, קול, Firebase sync, גשרי MFP/תמונות דרך CapacitorHttp.
S2: מפתחות נשמרים אחרי מחיקה+התקנה מחדש? (Keychain שורד), רטט, התראת טיימר ברקע.
S3: הרשאת Health, השוואת ערכי יום מול אפליקציית Health. S4: ווידג'טים בבית ובנעילה מתעדכנים אחרי אימון/ארוחה.
