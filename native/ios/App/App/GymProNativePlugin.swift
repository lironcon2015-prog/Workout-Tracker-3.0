import Foundation
import Capacitor
import HealthKit
import Security
import WidgetKit

/// GymProNative — יכולות נייטיב שאין להן פלאגין רשמי מתאים:
/// Keychain (מראת מפתחות החיבור), App Group (snapshot לווידג'ט), HealthKit (קריאה בלבד).
/// הפלט של healthQuery גולמי בכוונה — ההמרה למבנה הגשר נעשית ב-JS (gpHkToBridge),
/// שם היא נבדקת ב-test/native-shell.test.js.
@objc(GymProNativePlugin)
public class GymProNativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "GymProNativePlugin"
    public let jsName = "GymProNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "keychainSet", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keychainRemove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keychainAll", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "widgetWrite", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "healthQuery", returnType: CAPPluginReturnPromise)
    ]

    private let service = "gympro.connection-keys"
    private let health = HKHealthStore()

    // MARK: Keychain

    @objc func keychainSet(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), let value = call.getString("value") else {
            call.reject("keychainSet: חסר key/value"); return
        }
        let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                   kSecAttrService as String: service,
                                   kSecAttrAccount as String: key]
        let data = Data(value.utf8)
        var status = SecItemUpdate(base as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecItemNotFound {
            var add = base
            add[kSecValueData as String] = data
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            status = SecItemAdd(add as CFDictionary, nil)
        }
        status == errSecSuccess ? call.resolve() : call.reject("Keychain כתיבה נכשלה (OSStatus \(status))")
    }

    @objc func keychainRemove(_ call: CAPPluginCall) {
        guard let key = call.getString("key") else { call.reject("keychainRemove: חסר key"); return }
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                kSecAttrService as String: service,
                                kSecAttrAccount as String: key]
        let status = SecItemDelete(q as CFDictionary)
        (status == errSecSuccess || status == errSecItemNotFound) ? call.resolve()
            : call.reject("Keychain מחיקה נכשלה (OSStatus \(status))")
    }

    @objc func keychainAll(_ call: CAPPluginCall) {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                kSecAttrService as String: service,
                                kSecMatchLimit as String: kSecMatchLimitAll,
                                kSecReturnAttributes as String: true,
                                kSecReturnData as String: true]
        var out: CFTypeRef?
        let status = SecItemCopyMatching(q as CFDictionary, &out)
        if status == errSecItemNotFound { call.resolve(["items": [String: String]()]); return }
        guard status == errSecSuccess, let rows = out as? [[String: Any]] else {
            call.reject("Keychain קריאה נכשלה (OSStatus \(status))"); return
        }
        var items: [String: String] = [:]
        for row in rows {
            if let k = row[kSecAttrAccount as String] as? String,
               let d = row[kSecValueData as String] as? Data,
               let v = String(data: d, encoding: .utf8) { items[k] = v }
        }
        call.resolve(["items": items])
    }

    // MARK: Widget

    @objc func widgetWrite(_ call: CAPPluginCall) {
        guard let json = call.getString("json") else { call.reject("widgetWrite: חסר json"); return }
        guard let defaults = UserDefaults(suiteName: AppGroup.id) else {
            call.reject("App Group \(AppGroup.id) לא זמין — בדוק entitlements ורישום הקבוצה"); return
        }
        defaults.set(json, forKey: AppGroup.snapshotKey)
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }

    // MARK: HealthKit

    @objc func healthQuery(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else { call.reject("HealthKit לא זמין במכשיר הזה"); return }
        let days = max(1, min(call.getInt("days") ?? 30, 365))
        Task {
            do {
                let result = try await self.runHealthQuery(days: days)
                call.resolve(result)
            } catch {
                call.reject("HealthKit: \(error.localizedDescription)")
            }
        }
    }

    private func qType(_ id: HKQuantityTypeIdentifier) -> HKQuantityType { HKQuantityType(id) }

    private func runHealthQuery(days: Int) async throws -> [String: Any] {
        let nutritionIds: [HKQuantityTypeIdentifier] = [.dietaryEnergyConsumed, .dietaryProtein, .dietaryCarbohydrates, .dietaryFatTotal]
        let vitalIds: [HKQuantityTypeIdentifier] = [.restingHeartRate, .heartRateVariabilitySDNN, .respiratoryRate,
                                                    .appleSleepingWristTemperature, .heartRate, .activeEnergyBurned,
                                                    .basalEnergyBurned, .distanceWalkingRunning, .distanceCycling]
        var read = Set<HKObjectType>((nutritionIds + vitalIds).map { qType($0) })
        read.insert(HKCategoryType(.sleepAnalysis))
        read.insert(HKObjectType.workoutType())
        // הבקשה מוצגת למשתמש פעם אחת; בהמשך היא חוזרת מיד. HealthKit לא חושף אם הקריאה
        // נדחתה — במקרה כזה פשוט חוזרות רשימות ריקות.
        try await health.requestAuthorization(toShare: [], read: read)

        let cal = Calendar.current
        let end = Date()
        let start = cal.startOfDay(for: cal.date(byAdding: .day, value: -days, to: end)!)
        let range = HKQuery.predicateForSamples(withStart: start, end: end)

        // תזונה — סכום יומי לכל מאקרו, דלי = יום מקומי
        var byDay: [Date: [String: Double]] = [:]
        let nutritionUnits: [(HKQuantityTypeIdentifier, String, HKUnit)] = [
            (.dietaryEnergyConsumed, "kcal", .kilocalorie()), (.dietaryProtein, "protein", .gram()),
            (.dietaryCarbohydrates, "carbs", .gram()), (.dietaryFatTotal, "fat", .gram())]
        for (id, field, unit) in nutritionUnits {
            let desc = HKStatisticsCollectionQueryDescriptor(
                predicate: HKSamplePredicate.quantitySample(type: qType(id), predicate: range),
                options: .cumulativeSum, anchorDate: start, intervalComponents: DateComponents(day: 1))
            let coll = try await desc.result(for: health)
            coll.enumerateStatistics(from: start, to: end) { stat, _ in
                if let v = stat.sumQuantity()?.doubleValue(for: unit) {
                    byDay[stat.startDate, default: [:]][field] = v
                }
            }
        }
        let nutrition: [[String: Any]] = byDay.map { (day, v) in
            ["t": ms(day), "kcal": v["kcal"] ?? 0, "protein": v["protein"] ?? 0, "carbs": v["carbs"] ?? 0, "fat": v["fat"] ?? 0]
        }

        // שינה — דגימות גולמיות; הקיבוץ ללילות ב-JS
        let sleepDesc = HKSampleQueryDescriptor(
            predicates: [.categorySample(type: HKCategoryType(.sleepAnalysis), predicate: range)],
            sortDescriptors: [SortDescriptor(\.startDate)])
        let sleep: [[String: Any]] = try await sleepDesc.result(for: health).map {
            ["s": ms($0.startDate), "e": ms($0.endDate), "v": $0.value,
             "src": $0.sourceRevision.source.bundleIdentifier]
        }

        let perMin = HKUnit.count().unitDivided(by: .minute())
        let rhr = try await samples(.restingHeartRate, range, perMin)
        let hrv = try await samples(.heartRateVariabilitySDNN, range, .secondUnit(with: .milli))
        let resp = try await samples(.respiratoryRate, range, perMin)
        let wristTemp = try await samples(.appleSleepingWristTemperature, range, .degreeCelsius())

        // אימונים — 21 יום לכל היותר (כמו WORK_RETURN_DAYS בגשר) + דופק בתוך כל אימון
        let wStart = cal.date(byAdding: .day, value: -min(days, 21), to: end)!
        let wDesc = HKSampleQueryDescriptor(
            predicates: [.workout(HKQuery.predicateForSamples(withStart: wStart, end: end))],
            sortDescriptors: [SortDescriptor(\.startDate)])
        var workouts: [[String: Any]] = []
        for w in try await wDesc.result(for: health) {
            let wRange = HKQuery.predicateForSamples(withStart: w.startDate, end: w.endDate, options: .strictStartDate)
            let hr = try await samples(.heartRate, wRange, perMin).map { [$0["t"]!, $0["v"]!] }
            let active = w.statistics(for: qType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie()) ?? 0
            let basal = w.statistics(for: qType(.basalEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie()) ?? 0
            let distRun = w.statistics(for: qType(.distanceWalkingRunning))?.sumQuantity()?.doubleValue(for: .meterUnit(with: .kilo)) ?? 0
            let distBike = w.statistics(for: qType(.distanceCycling))?.sumQuantity()?.doubleValue(for: .meterUnit(with: .kilo)) ?? 0
            var rec: [String: Any] = ["s": ms(w.startDate), "e": ms(w.endDate), "type": Int(w.workoutActivityType.rawValue),
                                      "activeKcal": active, "totalKcal": active + basal,
                                      "distanceKm": max(distRun, distBike), "hr": hr]
            if let indoor = w.metadata?[HKMetadataKeyIndoorWorkout] as? Bool { rec["indoor"] = indoor }
            workouts.append(rec)
        }

        return ["nutrition": nutrition, "sleep": sleep, "rhr": rhr, "hrv": hrv, "resp": resp,
                "wristTemp": wristTemp, "workouts": workouts]
    }

    private func samples(_ id: HKQuantityTypeIdentifier, _ pred: NSPredicate, _ unit: HKUnit) async throws -> [[String: Double]] {
        let desc = HKSampleQueryDescriptor(predicates: [.quantitySample(type: qType(id), predicate: pred)],
                                           sortDescriptors: [SortDescriptor(\.startDate)])
        return try await desc.result(for: health).map { ["t": ms($0.startDate), "v": $0.quantity.doubleValue(for: unit)] }
    }

    private func ms(_ d: Date) -> Double { (d.timeIntervalSince1970 * 1000).rounded() }
}
