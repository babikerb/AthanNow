import AVFoundation
import ExpoModulesCore

/// Says when the volume changes (the buttons at the side, or Control Centre), by watching the audio
/// session's output volume, which is what the system itself reports. Nothing is changed: it only
/// listens, and only while JavaScript has a listener.
public class VolumeButtonsModule: Module {
  private var observation: NSKeyValueObservation?

  public func definition() -> ModuleDefinition {
    Name("VolumeButtons")
    Events("onVolumeChange")

    OnStartObserving {
      self.observation = AVAudioSession.sharedInstance().observe(\.outputVolume, options: [.new]) { [weak self] _, change in
        guard let volume = change.newValue else { return }
        self?.sendEvent("onVolumeChange", ["volume": volume])
      }
    }

    OnStopObserving {
      self.observation?.invalidate()
      self.observation = nil
    }
  }
}
