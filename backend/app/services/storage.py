"""그림 저장소. 지금은 로컬 폴더이고, 배포할 때 같은 두 함수를 Supabase Storage로 바꾼다."""

import io
from pathlib import Path

from PIL import Image, UnidentifiedImageError

from app.core.errors import DomainError, invalid

MAX_BYTES = 5 * 1024 * 1024
MAX_SIDE = 1080


def clean_drawing(data: bytes) -> bytes:
    """업로드를 검증하고 메타데이터 없는 PNG로 다시 만든다."""
    if len(data) > MAX_BYTES:
        raise DomainError(413, "FILE_TOO_LARGE", "그림 파일이 너무 커요.")
    try:
        with Image.open(io.BytesIO(data), formats=["PNG", "JPEG", "WEBP"]) as image:
            if max(image.size) > MAX_SIDE:
                raise invalid(f"그림은 {MAX_SIDE}px 이하여야 해요.")
            rgba = image.convert("RGBA")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as e:
        raise invalid("그림 파일을 읽을 수 없어요.") from e
    canvas = Image.new("RGBA", rgba.size, "white")
    canvas.alpha_composite(rgba)
    flat = canvas.convert("RGB")
    if all(low == high for low, high in flat.getextrema()):
        raise invalid("빈 그림은 보낼 수 없어요.", "EMPTY_DRAWING")
    out = io.BytesIO()
    flat.save(out, "PNG", optimize=True)
    return out.getvalue()


def blurred(png: bytes) -> bytes:
    """내용을 알아볼 수 없는 미리보기. 원본을 24px로 줄였다 키우므로 되돌릴 수 없다."""
    with Image.open(io.BytesIO(png), formats=["PNG"]) as image:
        size = image.size
        tiny = image.convert("RGB")
    tiny.thumbnail((24, 24), Image.Resampling.BOX)
    out = io.BytesIO()
    tiny.resize(size, Image.Resampling.BICUBIC).save(out, "PNG", optimize=True)
    return out.getvalue()


def save(root: Path, key: str, data: bytes) -> None:
    path = root / key
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def load(root: Path, key: str) -> bytes:
    return (root / key).read_bytes()
