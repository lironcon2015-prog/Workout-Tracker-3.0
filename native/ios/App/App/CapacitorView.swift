import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        GymProBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

// פלאגין מקומי (לא חבילת npm) — נרשם ידנית ברגע שה-bridge עולה.
final class GymProBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(GymProNativePlugin())
        webView?.isOpaque = false
        webView?.backgroundColor = UIColor(red: 7/255, green: 7/255, blue: 8/255, alpha: 1)
        webView?.scrollView.backgroundColor = webView?.backgroundColor
        // iOS 26 מצייר טשטוש בראש הגלילה. הכותרת של האפליקציה יושבת שם, ולכן הוא מכובה
        if #available(iOS 26.0, *) { webView?.scrollView.topEdgeEffect.isHidden = true }
    }
}
