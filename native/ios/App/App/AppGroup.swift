import Foundation

// מזהה ה-App Group המשותף לאפליקציה ולווידג'ט. חייב להיות זהה ל-entitlements של שני
// ה-targets ולקבוצה שנרשמה ב-developer.apple.com (שלב S0).
enum AppGroup {
    static let id = "group.com.gymproelite.personal"
    static let snapshotKey = "widgetSnapshot"
}
