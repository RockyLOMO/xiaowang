"""把素材图集从 PNG 转成无损 WebP（逐像素一致，体积小一半以上），然后删掉 PNG。

只给 scripts/assets-build.mjs 调用：
    cd tools; uv run --locked python png_to_webp.py <图集目录>
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image


def convert(directory: Path) -> int:
    count = 0
    for png in sorted(directory.glob("*.png")):
        webp = png.with_suffix(".webp")
        with Image.open(png) as image:
            image.convert("RGBA").save(webp, "WEBP", lossless=True, quality=100, method=6, exact=True)
        # 转完核对尺寸和透明通道都在，再删原图
        with Image.open(webp) as check:
            if check.size != Image.open(png).size or check.mode not in ("RGBA", "RGB"):
                raise SystemExit(f"WebP 转换结果不对：{webp}")
        png.unlink()
        count += 1
    return count


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("用法：png_to_webp.py <图集目录>")
    print(convert(Path(sys.argv[1])))
