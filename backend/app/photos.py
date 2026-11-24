import base64
import binascii
from io import BytesIO

from fastapi import HTTPException
from PIL import Image, ImageOps, UnidentifiedImageError

PHOTO_LIMIT = 4 * 1024 * 1024
BODY_LIMIT = 4 * ((PHOTO_LIMIT + 2) // 3) + 320_000


def clean_photo(encoded: str) -> str:
    """JPEG를 실제 디코딩하고 픽셀만 새 이미지에 담아 메타데이터를 제거한다."""
    try:
        data = base64.b64decode(encoded, validate=True)
        if len(data) > PHOTO_LIMIT:
            raise HTTPException(413, "사진 크기는 4 MiB까지 지원해요.")
        with Image.open(BytesIO(data), formats=["JPEG"]) as source:
            if max(source.size) > 2560:
                raise HTTPException(422, "사진의 긴 변을 2560픽셀 이하로 줄여 주세요.")
            pixels = ImageOps.exif_transpose(source).convert("RGB")
            pixels.info.clear()
            clean = BytesIO()
            pixels.save(clean, format="JPEG", quality=92, subsampling=0)
        if clean.tell() > PHOTO_LIMIT:
            raise HTTPException(413, "문제 영역만 잘라 다시 보내 주세요.")
        return base64.b64encode(clean.getvalue()).decode("ascii")
    except (ValueError, OSError, binascii.Error, UnidentifiedImageError, Image.DecompressionBombError):
        raise HTTPException(422, "읽을 수 있는 JPEG 사진을 선택해 주세요.") from None
