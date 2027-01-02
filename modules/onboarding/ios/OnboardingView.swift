import ExpoModulesCore
import SwiftUI

/// The view React Native mounts over its sky. It covers the screen and ignores the safe area (the app
/// sends the insets), so its points are the app's points.
struct OnboardingHostView: ExpoSwiftUI.View {
  @ObservedObject var props: OnboardingProps
  @StateObject private var model = OnboardingModel()

  init(props: OnboardingProps) {
    self.props = props
  }

  var body: some View {
    OnboardingContainer(model: model)
      .onAppear {
        let host = props
        model.send = { type, value in host.onAction(["type": type, "value": value]) }
        model.apply(props.state)
      }
      .onChange(of: props.state) { json in
        model.apply(json)
      }
  }
}

/// One fixed screen: Back and Skip at the top, the step's words in the upper third with its content
/// straight under them, and the actions pinned at the foot. Nothing scrolls, except the words of a
/// step under the accessibility text sizes, which fade at their edge.
struct OnboardingContainer: View {
  @ObservedObject var model: OnboardingModel
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    let s = model.state
    let palette = OnboardingPalette(s.colors)
    GeometryReader { geo in
      let top = CGFloat(s.insetTop ?? 0)
      let bottom = CGFloat(s.insetBottom ?? 0)
      let foot = bottom > 0 ? bottom + Theme.Space.md : Theme.Space.lg
      let footerH = foot + Theme.Control.button + Theme.Space.sm + Theme.Control.touch
      let regionTop = top + Theme.Control.touch
      let floorPt = contentFloor(for: model.step, height: geo.size.height, footerH: footerH)
      let regionH = max(0, floorPt - regionTop)
      let compact = geo.size.height < 700 || typeSize > .large
      // A size up for every step when the room over the sky's band is tall: measured from the flow's
      // one floor (not the lists' lower one), so all the steps agree and the titles never jump.
      let sharedH = contentFloor(for: .welcome, height: geo.size.height, footerH: footerH) - regionTop
      let large = !compact && sharedH >= Self.largeRoom
      let size = CGSize(width: geo.size.width, height: regionH)

      ZStack(alignment: .top) {
        VStack(spacing: 0) {
          Color.clear.frame(height: top)
          topBar(palette)
            .frame(height: Theme.Control.touch)
            .accessibilitySortPriority(0)
          ZStack(alignment: .top) {
            stepView(model.step, size: size, palette: palette, compact: compact)
              .environment(\.onboardingLarge, large)
              .id(model.step)
              .transition(transition)
          }
          .frame(width: geo.size.width, height: regionH, alignment: .top)
          .accessibilitySortPriority(2)
          Spacer(minLength: 0)
          footer(palette)
            .padding(.horizontal, Theme.Space.xxl)
            .padding(.bottom, foot)
            .accessibilitySortPriority(1)
        }
        // Read as: the step's words and content, then its actions, then Back and Skip.
        .accessibilityElement(children: .contain)
      }
      .frame(width: geo.size.width, height: geo.size.height)
      .opacity(model.ending ? 0 : 1)
    }
    .ignoresSafeArea()
    .environment(\.colorScheme, .dark)
    .onAppear { model.reduceMotion = reduceMotion }
    .onChange(of: reduceMotion) { model.reduceMotion = $0 }
  }

  /// The height of the room under the top bar, above the sky's band, from which every step is set a
  /// size up: about what a 6.1 inch iPhone has. Shorter screens (an SE) keep the usual sizes.
  private static let largeRoom: CGFloat = 440

  /// How far down this step's words and content may reach.
  private func contentFloor(for step: OnboardingStep, height: CGFloat, footerH: CGFloat) -> CGFloat {
    let s = model.state
    let limit = height - footerH - Theme.Space.lg
    // The lists (the kinds, the voices) reach down to the buttons: the sky's sun or moon is moved away for them.
    let wanted = step == .kinds || step == .athan ? (s.listFloor ?? s.contentFloor) : s.contentFloor
    guard let w = wanted, w > 0 else { return limit }
    return min(limit, CGFloat(w))
  }

  private var transition: AnyTransition {
    if reduceMotion { return .opacity }
    let shift = Theme.Space.xxl * (model.forward ? 1 : -1)
    return .asymmetric(
      insertion: .opacity.combined(with: .offset(x: shift)),
      removal: .opacity.combined(with: .offset(x: -shift))
    )
  }

  // MARK: The top bar

  @ViewBuilder private func topBar(_ palette: OnboardingPalette) -> some View {
    HStack(spacing: Theme.Space.xs) {
      if model.safeIndex > 0 {
        BackButton(palette: palette) { model.back() }
      } else {
        Color.clear.frame(width: Theme.Control.touch, height: Theme.Control.touch)
          .accessibilityHidden(true)
      }
      Spacer(minLength: 0)
      switch model.step {
      case .location where !model.showsPlace:
        TopTextButton(label: "Not now", hint: "Uses Mecca's times until you set your city", palette: palette) {
          model.send("skipLocation", "")
          model.next()
        }
      case .athan:
        TopTextButton(label: "Skip", hint: "Keeps the usual choice and moves on", palette: palette) { model.skip() }
      default:
        EmptyView()
      }
    }
    .padding(.horizontal, Theme.Space.sm)
  }

  // MARK: The actions

  private struct Action {
    let label: String
    var loading = false
    let run: () -> Void
  }

  private func actions() -> (primary: Action, secondary: Action?) {
    let s = model.state
    let m = model
    let next = Action(label: "Continue") { m.next() }
    switch model.step {
    case .welcome:
      return (Action(label: "Get started") { m.next() }, m.isReplay ? Action(label: "Close") { m.finish(complete: false) } : nil)
    case .location:
      let loc = s.location
      if m.showsPlace {
        return (next, Action(label: "Change city") { m.send("openCity", "") })
      }
      if loc?.off ?? false {
        return (Action(label: "Choose a city") { m.send("openCity", "") }, nil)
      }
      if loc?.status == "error" {
        return (Action(label: "Try again") { m.send("requestLocation", "") }, Action(label: "Choose a city") { m.send("openCity", "") })
      }
      return (Action(label: "Use my location", loading: loc?.status == "loading") { m.send("requestLocation", "") },
              Action(label: "Choose a city") { m.send("openCity", "") })
    case .times:
      return (next, Action(label: "Change city") { m.send("openCity", "") })
    case .notifications:
      if m.showsGranted { return (next, nil) }
      switch s.notif {
      case "denied":
        return (next, Action(label: "Open Settings") { m.send("openSettings", "") })
      default:
        let waiting = s.notif == "unknown" || s.notif == nil
        return (Action(label: "Turn on notifications", loading: waiting) { m.send("requestNotifications", "") },
                Action(label: "Not now") { m.next() })
      }
    case .kinds, .athan:
      return (next, nil)
    case .bismillah:
      return (Action(label: "Begin") { m.finish(complete: true) }, nil)
    }
  }

  @ViewBuilder private func footer(_ palette: OnboardingPalette) -> some View {
    let a = actions()
    VStack(spacing: Theme.Space.sm) {
      ZStack {
        if let second = a.secondary {
          SecondaryButton(label: second.label, palette: palette, action: second.run)
            .id(second.label)
            .transition(.opacity)
        }
      }
      .frame(height: Theme.Control.touch)
      PrimaryButton(label: a.primary.label, loading: a.primary.loading, palette: palette, action: a.primary.run)
    }
    .animation(reduceMotion ? nil : .easeInOut(duration: 0.25), value: a.primary.label)
    .animation(reduceMotion ? nil : .easeInOut(duration: 0.25), value: a.secondary?.label)
  }

  // MARK: The steps

  @ViewBuilder private func stepView(_ step: OnboardingStep, size: CGSize, palette: OnboardingPalette, compact: Bool) -> some View {
    let inner = Group {
      switch step {
      case .welcome: WelcomeStep(model: model, size: size, palette: palette, compact: compact)
      case .location: LocationStep(model: model, palette: palette, compact: compact)
      case .times: TimesStep(model: model, palette: palette, compact: compact)
      case .notifications: NotificationsStep(model: model, palette: palette, compact: compact)
      case .kinds: KindsStep(model: model, palette: palette, compact: compact)
      case .athan: AthanStep(model: model, palette: palette, compact: compact)
      case .bismillah: BismillahStep(model: model, palette: palette, compact: compact)
      }
    }
    .padding(.horizontal, Theme.Space.xxl)
    .padding(.top, compact ? Theme.Space.sm : Theme.Space.xl)

    if typeSize.isAccessibilitySize {
      // Only the accessibility text sizes may run past the room: the step scrolls, fading at its foot,
      // with more room than the screen has for its content to lay out in.
      ScrollView(.vertical) {
        inner.frame(width: size.width, height: size.height * 1.6, alignment: .top)
      }
      .scrollIndicators(.hidden)
      .frame(width: size.width, height: size.height)
      .mask(
        VStack(spacing: 0) {
          Rectangle().fill(Color.black)
          LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom)
            .frame(height: Theme.Fade.edge)
        }
      )
    } else {
      inner.frame(width: size.width, height: size.height, alignment: .top)
    }
  }
}

/// The room a step's content has under its words.
struct StepScaffold<Content: View>: View {
  let title: String
  let line: String?
  let palette: OnboardingPalette
  let compact: Bool
  @ViewBuilder let content: (CGSize) -> Content

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      TitleBlock(title: title, line: line, palette: palette, compact: compact)
        .accessibilitySortPriority(2)
      GeometryReader { g in
        content(g.size)
          .frame(width: g.size.width, alignment: .topLeading)
      }
      .padding(.top, compact ? Theme.Space.lg : Theme.Space.xxl)
      .accessibilitySortPriority(1)
    }
  }
}
