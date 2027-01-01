import ExpoModulesCore

/// First-run setup, drawn in SwiftUI over the app's own sky (which React Native keeps drawing under
/// it). The app sends what it knows as one JSON `state`; every choice comes back as an `onAction`, and
/// the app writes it to the same settings the React Native setup used.
public class OnboardingModule: Module {
  public func definition() -> ModuleDefinition {
    Name("Onboarding")

    View(OnboardingHostView.self)
  }
}
