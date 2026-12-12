# פרומפט לקלוד של בעל חשבון המפתח — שלב S0 (הגדרה חד-פעמית)

> להעתיק את כל מה שמתחת לקו ולהדביק בשיחה חדשה עם קלוד.
> אין צורך במק: הכול נעשה בדפדפן. הבנייה עצמה רצה ב-GitHub Actions על מכונת Apple Silicon.

---

אני בעל חשבון Apple Developer Program (בתשלום, Account Holder). אחי בנה אפליקציית iOS אישית בשם GymPro
(Capacitor + Swift: HealthKit וווידג'ט WidgetKit). היא מופצת **רק לו, דרך TestFlight, כבודק פנימי** —
לא ב-App Store ולא לבודקים חיצוניים, ולכן אין Beta App Review. הבנייה וההעלאה אוטומטיות ב-GitHub Actions
עם App Store Connect API Key. אין לי מק זמין לבנייה (המק שלי Intel ולא ייתמך בכלי הבנייה בקרוב), ולא צריך אותו.

תדריך אותי צעד-צעד, מסך אחר מסך, בממשקי developer.apple.com ו-App Store Connect כפי שהם היום. אחרי כל צעד
חכה שאאשר שעבר, ואם משהו נראה אחרת ממה שתיארת — עזור לי למצוא את המקביל. אל תבקש ממני להדביק בשיחה
את תוכן קובץ ה-.p8 או כל סוד אחר.

**המזהים — חייבים להיות בדיוק כך (הם כבר כתובים בקוד):**
- App Group: `group.com.gymproelite.personal`
- Bundle ID של האפליקציה: `com.gymproelite.personal`
- Bundle ID של הווידג'ט: `com.gymproelite.personal.widget`

אם אחד המזהים תפוס — עצור ותגיד לי, ואעביר לאחי מזהה חלופי (הוא צריך לשנות אותו בקוד במקום אחד).

**הצעדים:**

1. **developer.apple.com → Certificates, Identifiers & Profiles → Identifiers:**
   - App Groups → `+` → רישום `group.com.gymproelite.personal`.
   - App IDs → `+` → App → Explicit Bundle ID `com.gymproelite.personal`.
     Capabilities: **HealthKit** (בלי Clinical Health Records, בלי Background Delivery), **App Groups** → Configure →
     לסמן את הקבוצה מלמעלה.
   - App IDs → `+` → Explicit Bundle ID `com.gymproelite.personal.widget`. Capabilities: **App Groups** →
     אותה קבוצה.
   - לא צריך ליצור Certificates או Provisioning Profiles ידנית: ה-CI משתמש בחתימה אוטומטית (cloud signing).

2. **App Store Connect → Apps → `+` → New App:** Platform iOS, שם ייחודי (למשל "GymPro Elite Personal" —
   שם אפליקציה חייב להיות ייחודי בכל ה-App Store, גם אם לא מתפרסמת), שפה ראשית עברית,
   Bundle ID `com.gymproelite.personal`, SKU כלשהו (למשל `gympro-personal`), User Access: Full Access.
   לא למלא מטא-דאטה של חנות, צילומי מסך או App Privacy — לא נדרשים לבדיקה פנימית.

3. **Users and Access → `+`:** להזמין את ה-Apple ID של אחי (הוא ייתן לי את הכתובת) בתפקיד **Developer**,
   עם גישה לאפליקציה הזו. בודק פנימי חייב להיות משתמש בצוות. הוא צריך לאשר את ההזמנה במייל.

4. **אחרי שהוא אישר — האפליקציה → TestFlight → Internal Testing → `+`:** קבוצה בשם "Personal",
   להוסיף אותו, ולהדליק **Enable automatic distribution** כדי שכל build חדש יגיע אליו בלי פעולה ממני.

5. **Users and Access → Integrations → App Store Connect API → Team Keys → `+`:**
   - שם: `GymPro CI`, Access: **Admin**. (חתימה אוטומטית בענן צריכה לנהל תעודת הפצה; תפקיד נמוך יותר
     נכשל בשלב ה-archive. אם תרצה תפקיד מצומצם יותר — App Manager עם הרשאה לתעודות הפצה בניהול ענן — תבדוק
     אם הממשק מציע אותה, ואם לא, Admin.)
   - להוריד את קובץ `AuthKey_XXXX.p8` — **אפשר להוריד אותו פעם אחת בלבד**.
   - לרשום בצד: **Key ID** ו-**Issuer ID** (מופיע מעל הטבלה).

6. **developer.apple.com → Membership details:** לרשום את ה-**Team ID** (10 תווים).

7. **מסירה לאחי — לא בצ'אט ולא במייל רגיל.** הוא בעל הריפו ב-GitHub, ורק הוא יכול להזין שם סודות.
   הוא צריך ארבעה ערכים, ב-GitHub → הריפו → Settings → Secrets and variables → Actions → New repository secret:
   - `APPLE_TEAM_ID` — ה-Team ID.
   - `ASC_KEY_ID` — ה-Key ID.
   - `ASC_ISSUER_ID` — ה-Issuer ID.
   - `ASC_KEY_P8_BASE64` — תוכן קובץ ה-.p8 בקידוד base64, בשורה אחת:
     במק/לינוקס `base64 -i AuthKey_XXXX.p8 | tr -d '\n'`; בווינדוס (PowerShell)
     `[Convert]::ToBase64String([IO.File]::ReadAllBytes("AuthKey_XXXX.p8"))`.
   עזור לי לבחור דרך מסירה בטוחה (שיתוף בתוכנת ניהול סיסמאות, או שאני מקליד אותם בעצמי במסך שלו).
   אחרי המסירה — למחוק את קובץ ה-.p8 מהמחשב שלי. אם הוא דלף: Revoke למפתח ב-App Store Connect ויצירת חדש.

8. **בדיקה:** אחי מריץ ב-GitHub → Actions → "iOS TestFlight" → Run workflow על `main`. כשהריצה ירוקה,
   ה-build מופיע ב-App Store Connect → TestFlight אחרי 10–30 דקות עיבוד. אם מופיעה שאלת Export Compliance —
   לענות "None of the algorithms mentioned above" (האפליקציה משתמשת רק ב-HTTPS). ה-Info.plist כבר מצהיר
   על כך, ולכן בדרך כלל השאלה לא מופיעה.

**מה לא לעשות:** לא לשלוח ל-Beta App Review, לא להוסיף בודקים חיצוניים, לא למלא "Submit for Review".

**תחזוקה:** המנוי השנתי חייב להישאר פעיל, אחרת ה-build ב-TestFlight מפסיק לעבוד. build פג אחרי 90 יום,
וה-CI בונה מחדש פעם בחודש כדי שזה לא יקרה.
