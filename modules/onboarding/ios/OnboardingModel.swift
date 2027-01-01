import ExpoModulesCore
import SwiftUI

/// What React Native sends: one JSON `state` (see `OnboardingState`), and the one event every choice
/// comes back on.
final class OnboardingProps: ExpoSwiftUI.ViewProps {
  @Field var state: String = "{}"
  /// `{ type, value }`: see `OnboardingModel.send` for the types.
  var onAction = EventDispatcher()
}

/// The setup's screens, in order. Which notifications, and the athan's voice, only once notifications
/// are on; the voice only with the athan on.
enum OnboardingStep: String, CaseIterable {
  case welcome
  case location
  case times
  case notifications
  /// Which notifications the user wants, one switch for each kind.
  case kinds
  case athan
  case bismillah
}

// MARK: - The state the app sends

struct OnboardingColors: Decodable {
  var text: String?
  var secondary: String?
  var accent: String?
  var onAccent: String?
  /// The filled surface a row or face sits on, over the sky.
  var veil: String?
}

struct OnboardingLocation: Decodable {
  /// "idle", "loading", "ready", "error"
  var status: String?
  /// Location is off for the app (asked before and refused).
  var off: Bool?
  /// A place is set: the phone's, or a city chosen.
  var located: Bool?
  var byKaaba: Bool?
  var city: String?
  /// "4,790 km", in the user's units.
  var distance: String?
  /// The same, as its figure and its unit ("4,790", "km").
  var distanceValue: String?
  var distanceUnit: String?
}

struct OnboardingTime: Decodable, Identifiable {
  var id: String
  var label: String
  var time: String
}

struct OnboardingSample: Decodable {
  var title: String
  var body: String
  /// "now", or a clock.
  var when: String
}

struct OnboardingVoice: Decodable, Identifiable {
  var id: String
  var name: String
  var region: String?
}

/// One kind of notification, with its switch: "Before each prayer", "10 min".
struct OnboardingKind: Decodable, Identifiable {
  var id: String
  var label: String
  /// Its value, beside the label: a time, or the minutes before.
  var detail: String?
  var on: Bool
}

/// The app's rating on the App Store, for the card on the welcome step.
struct OnboardingRating: Decodable {
  /// 0 to 5, for the stars.
  var average: Double?
  /// "4.3"
  var averageLabel: String?
  /// "6 ratings", "1.2K ratings"
  var countLabel: String?
}

struct OnboardingState: Decodable {
  var mode: String?
  var insetTop: Double?
  var insetBottom: Double?
  /// How far down (pt from the top) each screen's words and content may reach: above the sky's open
  /// band, where the sun or moon sits. The lists (the kinds, the voices) reach lower (their own floor).
  var contentFloor: Double?
  var listFloor: Double?
  var colors: OnboardingColors?
  var location: OnboardingLocation?
  /// Today's five prayers where the user is, with both Asr times.
  var times: [OnboardingTime]?
  var asrStandard: String?
  var asrHanafi: String?
  var asr: String?
  /// The place the times are for ("Lawndale", or "Mecca" until a city is set).
  var timesLine: String?
  /// "unknown", "undetermined", "asking", "granted", "denied"
  var notif: String?
  var samples: [OnboardingSample]?
  var voices: [OnboardingVoice]?
  /// The athan chosen: a voice's id, or "silent".
  var sound: String?
  /// The voice whose preview is playing.
  var playing: String?
  var previewsOff: Bool?
  /// The kinds of notification, each with its switch.
  var kinds: [OnboardingKind]?
  /// The athan is on for at least one prayer: its voice is asked.
  var athanOn: Bool?
  var readyLine: String?
  /// The next prayer where the user is (its id, "dhuhr"), its name, its time, and the label over
  /// them ("Next prayer").
  var readyId: String?
  var readyPrayer: String?
  var readyTime: String?
  var readyLabel: String?
  /// The App Store rating, once one has been seen (none before the app has ratings).
  var rating: OnboardingRating?
  /// The app's icon as a file the bundle holds (assets/icon.png), for the App Store card.
  var appIcon: String?
}

// MARK: - The model

/// The setup's own state: the screen on show, the way it moved, and the choices as the app last sent
/// them (with the Asr choice echoed at once, before the app answers).
final class OnboardingModel: ObservableObject {
  @Published private(set) var step: OnboardingStep = .welcome
  /// Moving on (true) or back: the screens slide the way they go.
  @Published private(set) var forward = true
  @Published private(set) var state = OnboardingState()
  /// Begin or Close pressed: everything fades as the app takes over.
  @Published private(set) var ending = false
  /// The Asr choice, at once; the app's own value takes over when it arrives.
  @Published var asr = "Standard"
  /// A place was already set, and notifications already on, as their screens came in: only then do
  /// they show it (a place found or notifications allowed on the screen moves on at once instead).
  @Published private(set) var locatedOnArrival = false
  @Published private(set) var grantedOnArrival = false

  /// Sends `{ type, value }` to the app. Types: step, requestLocation, openCity, skipLocation, asr,
  /// requestNotifications, openSettings, notify ("<kind>:on" or "<kind>:off"), sound, skip, finish.
  var send: (String, String) -> Void = { _, _ in }
  var reduceMotion = false
  private var moving = false
  private var lastJSON = ""
  private var announced = false
  private var hadState = false

  /// The screens this run shows, in order.
  var steps: [OnboardingStep] { OnboardingStep.allCases.filter(isShown) }

  func isShown(_ s: OnboardingStep) -> Bool {
    switch s {
    case .kinds: return state.notif == "granted"
    case .athan: return state.notif == "granted" && (state.athanOn ?? true)
    default: return true
    }
  }

  /// Where the screen on show is in this run, never out of range.
  var safeIndex: Int {
    let list = steps
    if let i = list.firstIndex(of: step) { return i }
    let all = OnboardingStep.allCases
    let at = all.firstIndex(of: step) ?? 0
    return list.lastIndex { (all.firstIndex(of: $0) ?? 0) <= at } ?? 0
  }

  var isReplay: Bool { state.mode == "replay" }

  /// The place is set and was as its screen came in: the screen shows it, with Continue.
  var showsPlace: Bool { locatedOnArrival && (state.location?.located ?? false) }
  /// Notifications are on and were as their screen came in: the screen offers Continue.
  var showsGranted: Bool { grantedOnArrival && state.notif == "granted" }

  func apply(_ json: String) {
    guard json != lastJSON else { return }
    lastJSON = json
    guard let next = try? JSONDecoder().decode(OnboardingState.self, from: Data(json.utf8)) else { return }
    let wasGranted = state.notif == "granted"
    let wasLocated = state.location?.located ?? false
    let first = !hadState
    hadState = true
    state = next
    if let a = next.asr, a != asr { asr = a }
    if !announced {
      announced = true
      send("step", step.rawValue)
    }
    // A place just found (the phone's, or a city chosen), on its own screen: straight on to its
    // prayer times, which say where they're for. Not on the first state (a replay opens located).
    if !first && step == .location && !locatedOnArrival && !wasLocated && (next.location?.located ?? false) {
      advance(from: .location)
    }
    // Notifications just allowed, on their own screen: straight on to which ones.
    if step == .notifications && !grantedOnArrival && !wasGranted && next.notif == "granted" {
      advance(from: .notifications)
    }
  }

  /// On from `from` as soon as the screen can move (a move still under way finishes first).
  private func advance(from s: OnboardingStep) {
    guard step == s, !ending else { return }
    if moving {
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in self?.advance(from: s) }
      return
    }
    next()
  }

  func next() {
    let list = steps
    let i = safeIndex
    guard i + 1 < list.count else { return }
    go(list[i + 1])
  }

  func back() {
    let list = steps
    let i = safeIndex
    guard i > 0 else { return }
    go(list[i - 1])
  }

  /// Skip: the app keeps the usual choice for this screen, and the setup moves on.
  func skip() {
    guard !moving else { return }
    send("skip", step.rawValue)
    next()
  }

  func finish(complete: Bool) {
    guard !ending else { return }
    withAnimation(reduceMotion ? .easeOut(duration: 0.2) : .easeInOut(duration: 0.35)) { ending = true }
    send("finish", complete ? "complete" : "close")
  }

  private func go(_ target: OnboardingStep) {
    guard target != step, !moving, !ending else { return }
    let all = OnboardingStep.allCases
    let goingOn = (all.firstIndex(of: target) ?? 0) > (all.firstIndex(of: step) ?? 0)
    moving = true
    // The direction is set a frame ahead, so the screen leaving takes it with it.
    forward = goingOn
    if target == .location { locatedOnArrival = state.location?.located ?? false }
    if target == .notifications { grantedOnArrival = state.notif == "granted" }
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      withAnimation(self.reduceMotion ? .easeInOut(duration: 0.2) : .spring(response: 0.35, dampingFraction: 0.85)) {
        self.step = target
      }
      self.send("step", target.rawValue)
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in self?.moving = false }
    }
  }
}
