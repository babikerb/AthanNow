require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'RecitationMic'
  s.version        = package['version']
  s.summary        = package['description']
  s.description    = package['description']
  s.license        = package['license']
  s.author         = 'AthanNow'
  s.homepage       = 'https://github.com/babikerb/AthanNow'
  s.platforms      = { ios: '15.1' }
  s.swift_version  = '5.4'
  s.source         = { git: 'https://github.com/babikerb/AthanNow.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # Only the module's own files at the top of ios/: the C headers inside Frameworks/ are not sources.
  # (Not exclude_files, which CocoaPods applies to vendored_frameworks too.)
  s.source_files = '*.{h,m,mm,swift}'

  # sherpa-onnx (Apache-2.0), the runtime the speech model runs on, fetched by
  # scripts/fetch-sherpa-onnx.mjs on npm install. A dynamic framework with onnxruntime inside it.
  # Without it the module still builds, and canHear() says so.
  sherpa = File.join(__dir__, 'Frameworks', 'SherpaOnnxC.xcframework')
  if File.exist?(sherpa)
    s.vendored_frameworks = 'Frameworks/SherpaOnnxC.xcframework'
    Pod::UI.puts "[RecitationMic] sherpa-onnx found: #{sherpa}"
  else
    Pod::UI.warn "[RecitationMic] sherpa-onnx missing at #{sherpa}: following along is off in this build"
  end
end
