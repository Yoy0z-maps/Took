import unicodedata
from collections.abc import Iterable


def normalize(text: str) -> str:
    """비교용 정규화. 한국어 띄어쓰기 차이와 문장부호는 무시한다."""
    folded = unicodedata.normalize("NFC", text).casefold()
    return "".join(c for c in folded if c.isalnum())


def is_correct(guess: str, prompt: str, aliases: Iterable[str]) -> bool:
    return normalize(guess) in {normalize(prompt), *map(normalize, aliases)}


def reveals(hint: str, prompt: str) -> bool:
    return normalize(prompt) in normalize(hint)
