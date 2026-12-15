"""Build Store tile PNGs from assets/icon.png. No third-party logos."""
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[1]
icon = Image.open(root / "assets" / "icon.png").convert("RGBA")
out = root / "build" / "appx"
out.mkdir(parents=True, exist_ok=True)
dark = (12, 14, 18, 255)
scales = {"scale-100": 1, "scale-125": 1.25, "scale-150": 1.5, "scale-200": 2, "scale-400": 4}

squares = {
    "Square44x44Logo": 44,
    "SmallTile": 71,
    "Square150x150Logo": 150,
    "LargeTile": 310,
    "StoreLogo": 50,
    "BadgeLogo": 24,
}
wides = {
    "Wide310x150Logo": (310, 150),
    "SplashScreen": (620, 300),
}


def save_square(name: str, base: int) -> None:
    for label, factor in scales.items():
        size = max(1, round(base * factor))
        image = icon.resize((size, size), Image.Resampling.LANCZOS)
        image.save(out / f"{name}.{label}.png")
    icon.resize((base, base), Image.Resampling.LANCZOS).save(out / f"{name}.png")


def save_wide(name: str, base_w: int, base_h: int) -> None:
    for label, factor in scales.items():
        width = max(1, round(base_w * factor))
        height = max(1, round(base_h * factor))
        canvas = Image.new("RGBA", (width, height), dark)
        side = max(1, round(height * 0.72))
        mark = icon.resize((side, side), Image.Resampling.LANCZOS)
        canvas.paste(mark, ((width - side) // 2, (height - side) // 2), mark)
        canvas.save(out / f"{name}.{label}.png")
    canvas = Image.new("RGBA", (base_w, base_h), dark)
    side = max(1, round(base_h * 0.72))
    mark = icon.resize((side, side), Image.Resampling.LANCZOS)
    canvas.paste(mark, ((base_w - side) // 2, (base_h - side) // 2), mark)
    canvas.save(out / f"{name}.png")


for name, base in squares.items():
    save_square(name, base)
for name, (width, height) in wides.items():
    save_wide(name, width, height)
print(f"Wrote Store tiles to {out}")
