"""Draw the widget icon: a dark tile with a recovery ring. Not the WHOOP logo."""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"


def render(size: int) -> Image.Image:
    image = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    margin = max(1, round(size * 0.06))
    radius = max(2, round(size * 0.22))
    draw.rounded_rectangle(
        [margin, margin, size - margin - 1, size - margin - 1],
        radius=radius,
        fill=(12, 14, 17, 255),
    )
    inset = size * 0.30
    bbox = [inset, inset, size - inset, size - inset]
    width = max(2, round(size * 0.055))
    draw.arc(bbox, 0, 360, fill=(255, 255, 255, 36), width=width)
    # 78% sweep starting at the top. Pillow measures degrees clockwise from 3 o'clock.
    sweep = round(360 * 0.78)
    draw.arc(bbox, 270, 270 + sweep, fill=(61, 220, 151, 255), width=width)
    return image


def main() -> None:
    ASSETS.mkdir(parents=True, exist_ok=True)
    icon = render(256)
    icon.save(ASSETS / "icon.png")
    render(64).save(ASSETS / "tray.png")
    sizes = [render(size) for size in (16, 32, 48, 64, 256)]
    sizes[-1].save(
        ASSETS / "icon.ico",
        format="ICO",
        sizes=[(image.width, image.height) for image in sizes],
        append_images=sizes[:-1],
    )


if __name__ == "__main__":
    main()
