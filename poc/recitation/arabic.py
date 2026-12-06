"""Arabic text made comparable: what the model hears and what the mushaf says are written differently
(Uthmani spelling, vowel marks, small letters, alef forms), so both are brought to one plain skeleton
before they are matched."""
import re
from difflib import SequenceMatcher

# Vowel marks, shadda, sukun, the dagger alef and the Quran's small letters and pause marks.
_MARKS = re.compile('[ؐ-ًؚ-ٰٟۖ-ۭ࣓-ࣿـ]')
_MAP = str.maketrans({
    'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ٲ': 'ا', 'ٳ': 'ا',
    'ى': 'ي', 'ی': 'ي',
    'ئ': '', 'ؤ': '',  # a hamza's seat is spelt differently in the mushaf (often none at all)
    'ة': 'ه',
    'ء': '',
    'ك': 'ك', 'ک': 'ك',
})


def skeleton(word: str) -> str:
    """The word with its marks taken off and its letters reduced to one form each. Alef is dropped
    altogether: the Uthmani spelling leaves out many alefs that ordinary spelling writes."""
    w = _MARKS.sub('', word).translate(_MAP)
    w = re.sub('[^ء-ي]', '', w)
    return w.replace('ا', '')


def words(text: str) -> list[str]:
    return [w for w in (skeleton(t) for t in text.split()) if w]


def similarity(a: str, b: str) -> float:
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    return SequenceMatcher(None, a, b).ratio()
