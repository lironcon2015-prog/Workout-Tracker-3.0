import WidgetKit
import SwiftUI

// מחליף את ווידג'טי Scriptable + גשר הווידג'ט: האפליקציה כותבת snapshot ל-App Group
// (StorageManager.buildWidgetSnapshot → GymProNative.widgetWrite) ומבקשת רענון.
// המבנה כאן חייב להישאר תואם ל-buildWidgetSnapshot ב-storage.js.

enum AppGroup {
    static let id = "group.com.gymproelite.personal"
    static let snapshotKey = "widgetSnapshot"
}

struct Snapshot: Decodable {
    struct Nutrition: Decodable {
        var calories = 0, protein = 0, carbs = 0, fat = 0
        var kcalTarget = 0, proteinTarget = 0, carbsTarget = 0, fatTarget = 0
    }
    struct Weight: Decodable { var current: Double; var date: String; var weekDelta: Double; var points: [Double] }
    struct Workout: Decodable { var type: String; var timestamp: Double; var sets: Int; var volume: Int }
    var generated: String
    var nutrition: Nutrition
    var weight: Weight?
    var workout: Workout?

    static func load() -> Snapshot? {
        guard let json = UserDefaults(suiteName: AppGroup.id)?.string(forKey: AppGroup.snapshotKey),
              let data = json.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(Snapshot.self, from: data)
    }
    /// snapshot מיום קודם — התזונה של "היום" כבר לא נכונה, מציגים אפס ולא ערך ישן.
    var isToday: Bool {
        let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let d = f.date(from: generated) else { return false }
        return Calendar.current.isDateInToday(d)
    }
}

struct Entry: TimelineEntry { let date: Date; let snap: Snapshot? }

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: .now, snap: nil) }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) { completion(Entry(date: .now, snap: Snapshot.load())) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        // רענון בחצות — כדי שהתזונה תתאפס גם בלי פתיחת האפליקציה
        let midnight = Calendar.current.startOfDay(for: Calendar.current.date(byAdding: .day, value: 1, to: .now)!)
        completion(Timeline(entries: [Entry(date: .now, snap: Snapshot.load())], policy: .after(midnight)))
    }
}

private let lime = Color(red: 0.69, green: 1.0, blue: 0.0)

struct KcalRing: View {
    let value: Int, target: Int
    var body: some View {
        let p = target > 0 ? min(Double(value) / Double(target), 1) : 0
        ZStack {
            Circle().stroke(lime.opacity(0.25), lineWidth: 8)
            Circle().trim(from: 0, to: p).stroke(lime, style: StrokeStyle(lineWidth: 8, lineCap: .round)).rotationEffect(.degrees(-90))
            VStack(spacing: 0) {
                Text("\(value)").font(.system(size: 20, weight: .heavy, design: .rounded)).minimumScaleFactor(0.6)
                Text(target > 0 ? "מתוך \(target)" : "קק״ל").font(.system(size: 10, weight: .semibold)).foregroundStyle(.secondary)
            }
        }
    }
}

struct NutritionView: View {
    @Environment(\.widgetFamily) var family
    let entry: Entry
    var body: some View {
        let n = (entry.snap?.isToday ?? false) ? entry.snap!.nutrition : Snapshot.Nutrition()
        switch family {
        case .accessoryCircular:
            Gauge(value: Double(min(n.calories, max(n.kcalTarget, 1))), in: 0...Double(max(n.kcalTarget, 1))) {
                Text("קק״ל")
            } currentValueLabel: { Text("\(n.calories)") }
            .gaugeStyle(.accessoryCircular)
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 2) {
                Text("\(n.calories) / \(n.kcalTarget) קק״ל").font(.headline).widgetAccentable()
                Text("חלבון \(n.protein)/\(n.proteinTarget) ג׳").font(.caption)
                Text("פחמ׳ \(n.carbs) · שומן \(n.fat)").font(.caption).foregroundStyle(.secondary)
            }
        case .accessoryInline:
            Text("\(n.calories) קק״ל · חלבון \(n.protein)")
        case .systemMedium:
            HStack(spacing: 14) {
                KcalRing(value: n.calories, target: n.kcalTarget).frame(width: 96, height: 96)
                VStack(alignment: .leading, spacing: 6) {
                    macro("חלבון", n.protein, n.proteinTarget)
                    macro("פחמימה", n.carbs, n.carbsTarget)
                    macro("שומן", n.fat, n.fatTarget)
                    if let w = entry.snap?.weight {
                        Text(String(format: "%.1f ק״ג · %@%.1f", w.current, w.weekDelta > 0 ? "+" : "", w.weekDelta))
                            .font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
        default:
            VStack(spacing: 6) {
                KcalRing(value: n.calories, target: n.kcalTarget)
                Text("חלבון \(n.protein)/\(n.proteinTarget)").font(.caption2.weight(.semibold))
            }
        }
    }
    private func macro(_ name: String, _ v: Int, _ t: Int) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack { Text(name).font(.caption2); Spacer(); Text(t > 0 ? "\(v)/\(t)" : "\(v)").font(.caption2.monospacedDigit()) }
            ProgressView(value: Double(min(v, max(t, 1))), total: Double(max(t, 1))).tint(lime)
        }
    }
}

struct WeightView: View {
    @Environment(\.widgetFamily) var family
    let entry: Entry
    var body: some View {
        if let w = entry.snap?.weight {
            let delta = String(format: "%@%.1f", w.weekDelta > 0 ? "+" : "", w.weekDelta)
            switch family {
            case .accessoryInline: Text(String(format: "%.1f ק״ג (%@)", w.current, delta))
            case .accessoryCircular:
                VStack(spacing: 0) { Text(String(format: "%.1f", w.current)).font(.headline); Text(delta).font(.caption2) }
            default:
                VStack(alignment: .leading, spacing: 2) {
                    Text(String(format: "%.1f ק״ג", w.current)).font(.headline).widgetAccentable()
                    Text("שבוע: \(delta)").font(.caption)
                    Text(w.date).font(.caption2).foregroundStyle(.secondary)
                }
            }
        } else {
            Text("אין שקילה").font(.caption)
        }
    }
}

struct NutritionWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "GymProNutrition", provider: Provider()) { entry in
            NutritionView(entry: entry)
                .environment(\.layoutDirection, .rightToLeft)
                .containerBackground(for: .widget) { Color.black }
        }
        .configurationDisplayName("תזונה היום")
        .description("קלוריות ומאקרו מול היעד.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

struct WeightWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "GymProWeight", provider: Provider()) { entry in
            WeightView(entry: entry)
                .environment(\.layoutDirection, .rightToLeft)
                .containerBackground(for: .widget) { Color.black }
        }
        .configurationDisplayName("משקל")
        .description("שקילה אחרונה ומגמה שבועית.")
        .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

@main
struct GymProWidgets: WidgetBundle {
    var body: some Widget {
        NutritionWidget()
        WeightWidget()
    }
}
