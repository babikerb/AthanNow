import ExpoModulesCore
import UIKit

/// UIKit's own search bar (the Settings app's, the minimal style): a rounded field with the
/// magnifying glass, its clear button, and Cancel while it's in use. It reports what's typed; the app
/// does the searching.
final class SearchBarView: ExpoView, UISearchBarDelegate {
  let bar = UISearchBar()
  let onChangeText = EventDispatcher()
  let onSubmit = EventDispatcher()
  let onFocusChange = EventDispatcher()

  /// Empties the field each time it changes (a result chosen, the tab changed).
  var clearNonce = 0 {
    didSet {
      guard clearNonce != oldValue, !(bar.text ?? "").isEmpty else { return }
      bar.text = ""
      onChangeText(["text": ""])
    }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    bar.searchBarStyle = .minimal
    bar.returnKeyType = .search
    bar.autocorrectionType = .no
    bar.delegate = self
    addSubview(bar)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    bar.frame = bounds
  }

  func searchBar(_ searchBar: UISearchBar, textDidChange searchText: String) {
    onChangeText(["text": searchText])
  }

  func searchBarTextDidBeginEditing(_ searchBar: UISearchBar) {
    searchBar.setShowsCancelButton(true, animated: true)
    onFocusChange(["focused": true])
  }

  func searchBarTextDidEndEditing(_ searchBar: UISearchBar) {
    if (searchBar.text ?? "").isEmpty { searchBar.setShowsCancelButton(false, animated: true) }
    onFocusChange(["focused": false])
  }

  func searchBarSearchButtonClicked(_ searchBar: UISearchBar) {
    searchBar.resignFirstResponder()
    onSubmit(["text": searchBar.text ?? ""])
  }

  func searchBarCancelButtonClicked(_ searchBar: UISearchBar) {
    searchBar.text = ""
    searchBar.setShowsCancelButton(false, animated: true)
    searchBar.resignFirstResponder()
    onChangeText(["text": ""])
  }
}
