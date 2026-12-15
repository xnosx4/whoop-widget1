using SkiaSharp;
using WhoopWidget;

var output = args.Length > 0 ? args[0] : Path.Combine("docs", "previews");
Directory.CreateDirectory(output);

var low = Sample(18, 5.6, 51, (6 * 60 + 15) * 60_000);
var high = Sample(78, 12.4, 91, (7 * 60 + 42) * 60_000);
using var face = SKTypeface.FromFile("widget/WhoopWidget.Core/Fonts/Inter-SemiBold.ttf") ?? SKTypeface.Default;

foreach (var (label, model) in new[] { ("18", low), ("78", high) })
{
    var card = SimulateHost(model, face);
    File.WriteAllBytes(Path.Combine(output, "glass-" + label + "-1x.png"), card);
    File.WriteAllBytes(Path.Combine(output, "glass-" + label + "-crop.png"), Crop(card, 8, 28, 100, 100));
    File.WriteAllBytes(Path.Combine(output, "glass-" + label + "-2x.png"), Magnify(card, 2));
}

var storeDir = Path.GetFullPath(Path.Combine(output, "..", "store", "screenshots"));
Directory.CreateDirectory(storeDir);
WriteStoreShot(Path.Combine(output, "glass-78-1x.png"), Path.Combine(output, "glass-18-1x.png"), 1920, 1080, Path.Combine(storeDir, "lock-screen-1920x1080.png"), face);
WriteStoreShot(Path.Combine(output, "glass-78-1x.png"), Path.Combine(output, "glass-18-1x.png"), 1366, 768, Path.Combine(storeDir, "lock-screen-1366x768.png"), face);

Console.WriteLine("Wrote previews to " + Path.GetFullPath(output));

static void WriteStoreShot(string primaryPath, string secondaryPath, int width, int height, string dest, SKTypeface face)
{
    var info = new SKImageInfo(width, height, SKColorType.Rgba8888, SKAlphaType.Premul);
    using var surface = SKSurface.Create(info);
    var canvas = surface.Canvas;
    canvas.Clear(new SKColor(16, 20, 28));
    using (var wash = new SKPaint
    {
        Shader = SKShader.CreateLinearGradient(
            new SKPoint(0, 0),
            new SKPoint(width, height),
            [new SKColor(28, 36, 48), new SKColor(12, 14, 18)],
            SKShaderTileMode.Clamp),
    })
    {
        canvas.DrawRect(SKRect.Create(width, height), wash);
    }
    using var caption = new SKPaint { IsAntialias = true, Color = new SKColor(232, 236, 240), Typeface = face, TextSize = Math.Max(28, width / 48f) };
    canvas.DrawText("Lock screen", 48, 72, caption);
    using var sub = new SKPaint { IsAntialias = true, Color = new SKColor(168, 176, 186), Typeface = face, TextSize = Math.Max(16, width / 80f) };
    canvas.DrawText("The tile uses the same sign-in as the desktop window.", 48, 108, sub);
    DrawCard(canvas, primaryPath, width * 0.08f, height * 0.28f, Math.Min(2.4f, width / 700f));
    DrawCard(canvas, secondaryPath, width * 0.52f, height * 0.42f, Math.Min(2.4f, width / 700f));
    using var image = surface.Snapshot();
    using var data = image.Encode(SKEncodedImageFormat.Png, 100);
    File.WriteAllBytes(dest, data.ToArray());
}

static void DrawCard(SKCanvas canvas, string path, float x, float y, float scale)
{
    using var bitmap = SKBitmap.Decode(path);
    var dest = SKRect.Create(x, y, bitmap.Width * scale, bitmap.Height * scale);
    using var paint = new SKPaint { FilterQuality = SKFilterQuality.High, IsAntialias = true };
    canvas.DrawBitmap(bitmap, dest, paint);
}

static byte[] SimulateHost(ArtModel model, SKTypeface face)
{
    const int width = 300;
    const int height = 146;
    var info = new SKImageInfo(width, height, SKColorType.Rgba8888, SKAlphaType.Premul);
    using var surface = SKSurface.Create(info);
    var canvas = surface.Canvas;
    DrawWallpaper(canvas, width, height, 1);
    var plate = new SKRoundRect(SKRect.Create(0, 0, width, height), 16, 16);
    using (var fill = new SKPaint { IsAntialias = true, Color = new SKColor(214, 220, 228, 214) })
        canvas.DrawRoundRect(plate, fill);
    using (var edge = new SKPaint { IsAntialias = true, Style = SKPaintStyle.Stroke, StrokeWidth = 1, Color = new SKColor(255, 255, 255, 170) })
        canvas.DrawRoundRect(plate, edge);
    using var title = new SKPaint { IsAntialias = true, Color = new SKColor(24, 28, 34), TextSize = 13, Typeface = face, HintingLevel = SKPaintHinting.Full };
    canvas.DrawCircle(16, 20, 4.5f, new SKPaint { Color = new SKColor(47, 224, 154), IsAntialias = true });
    canvas.DrawText("WHOOP", 26, 25, title);

    var rings = new (string icon, double progress, SKColor color, string value)[]
    {
        ("recovery", model.Recovery, GaugeImage.ColorForZone(model.Zone), WithPercent(model.RecoveryValue)),
        ("strain", model.Strain, GaugeImage.StrainPaint, model.StrainValue),
        ("sleep", model.Sleep, GaugeImage.SleepPaint, WithPercent(model.SleepValue)),
    };
    for (var i = 0; i < rings.Length; i++)
    {
        var png = GaugeImage.RingPng(WidgetVisualStyle.Glass, rings[i].progress, rings[i].color, GaugeImage.SmallRing);
        using var bitmap = SKBitmap.Decode(png);
        var x = 12 + i * 96;
        const int y = 32;
        canvas.DrawBitmap(bitmap, x, y);
        var icon = GaugeImage.IconPng(rings[i].icon, GaugeImage.SmallIcon);
        using var iconBitmap = SKBitmap.Decode(icon);
        canvas.DrawBitmap(iconBitmap, x + 44 - 13, y + 22);
        DrawHostText(canvas, face, rings[i].value, x + 44, y + 60, 13, SKColors.White);
    }
    DrawHostText(canvas, face, model.Updated, width / 2f, 136, 13, new SKColor(24, 28, 34));
    using var image = surface.Snapshot();
    using var data = image.Encode(SKEncodedImageFormat.Png, 100);
    return data.ToArray();
}

static void DrawHostText(SKCanvas canvas, SKTypeface face, string text, float x, float baseline, float size, SKColor color)
{
    using var paint = new SKPaint
    {
        IsAntialias = true,
        HintingLevel = SKPaintHinting.Full,
        Color = color,
        Typeface = face,
        TextSize = size,
        TextAlign = SKTextAlign.Center,
        FakeBoldText = false,
    };
    canvas.DrawText(text, x, baseline, paint);
}

static byte[] Crop(byte[] png, int x, int y, int width, int height)
{
    using var bitmap = SKBitmap.Decode(png);
    using var subset = new SKBitmap(width, height);
    bitmap.ExtractSubset(subset, SKRectI.Create(x, y, width, height));
    using var image = SKImage.FromBitmap(subset);
    using var data = image.Encode(SKEncodedImageFormat.Png, 100);
    return data.ToArray();
}

static byte[] Magnify(byte[] png, int factor)
{
    using var bitmap = SKBitmap.Decode(png);
    var info = new SKImageInfo(bitmap.Width * factor, bitmap.Height * factor);
    using var surface = SKSurface.Create(info);
    surface.Canvas.DrawBitmap(bitmap, SKRect.Create(0, 0, info.Width, info.Height), new SKPaint { FilterQuality = SKFilterQuality.None, IsAntialias = false });
    using var image = surface.Snapshot();
    using var data = image.Encode(SKEncodedImageFormat.Png, 100);
    return data.ToArray();
}

static string WithPercent(string value) => value == "\u2014" ? value : value + "%";

static ArtModel Sample(double recovery, double strain, double sleep, double sleepMs) =>
    ArtModel.From(new Metrics(null, recovery, strain, sleep, sleepMs, 42, 58, 15.2, 1800, false, false), "Updated just now");

static byte[] Frame(byte[] art, int scale, bool lightCard)
{
    var width = 300 * scale;
    var height = 146 * scale;
    var info = new SKImageInfo(width, height, SKColorType.Rgba8888, SKAlphaType.Premul);
    using var surface = SKSurface.Create(info);
    var canvas = surface.Canvas;
    DrawWallpaper(canvas, width, height, scale);
    var card = new SKRoundRect(SKRect.Create(0, 0, width, height), 16 * scale, 16 * scale);
    var plateColor = lightCard ? new SKColor(214, 220, 228, 214) : new SKColor(12, 18, 24, 168);
    var ink = lightCard ? new SKColor(24, 28, 34) : new SKColor(244, 247, 248);
    using (var plate = new SKPaint { IsAntialias = true, Color = plateColor })
        canvas.DrawRoundRect(card, plate);
    using (var edge = new SKPaint
    {
        IsAntialias = true,
        Style = SKPaintStyle.Stroke,
        StrokeWidth = Math.Max(1, scale),
        Color = new SKColor(255, 255, 255, lightCard ? (byte)160 : (byte)42),
    })
        canvas.DrawRoundRect(card, edge);
    using var title = new SKPaint
    {
        IsAntialias = true,
        Color = ink,
        TextSize = 13f * scale,
        Typeface = SKTypeface.FromFamilyName("sans-serif", SKFontStyle.Bold) ?? SKTypeface.Default,
        HintingLevel = SKPaintHinting.Full,
    };
    canvas.DrawCircle(16 * scale, 20 * scale, 4.5f * scale, new SKPaint { Color = new SKColor(47, 224, 154), IsAntialias = true });
    canvas.DrawText("WHOOP", 26 * scale, 25 * scale, title);
    using var decoded = SKBitmap.Decode(art);
    var dest = SKRect.Create(4 * scale, 32 * scale, width - 8 * scale, 104 * scale);
    using var blit = new SKPaint { FilterQuality = SKFilterQuality.High, IsAntialias = true };
    canvas.DrawBitmap(decoded, dest, blit);
    using var image = surface.Snapshot();
    using var data = image.Encode(SKEncodedImageFormat.Png, 100);
    return data.ToArray();
}

static void DrawWallpaper(SKCanvas canvas, int width, int height, int scale)
{
    canvas.Clear(new SKColor(7, 8, 16));
    var random = new Random(15);
    using var paint = new SKPaint { IsAntialias = true };
    for (var i = 0; i < 18; i++)
    {
        paint.Color = (i % 2 == 0 ? new SKColor(232, 168, 74) : new SKColor(47, 224, 168)).WithAlpha((byte)(28 + random.Next(40)));
        paint.MaskFilter = SKMaskFilter.CreateBlur(SKBlurStyle.Normal, 18f * scale);
        canvas.DrawCircle(random.Next(width), random.Next(height), random.Next(18, 70) * scale, paint);
    }
    paint.MaskFilter = null;
    paint.Style = SKPaintStyle.Stroke;
    paint.StrokeWidth = 2f * scale;
    for (var i = 0; i < 8; i++)
    {
        paint.Color = new SKColor(64, 220, 190, (byte)(50 + random.Next(70)));
        using var path = new SKPath();
        path.MoveTo(random.Next(width), random.Next(height));
        path.CubicTo(random.Next(width), random.Next(height), random.Next(width), random.Next(height), random.Next(width), random.Next(height));
        canvas.DrawPath(path, paint);
    }
}

static byte[] Row(IReadOnlyList<byte[]> frames, IReadOnlyList<WidgetVisualStyle> styles)
{
    var gap = 28;
    var label = 36;
    using var first = SKBitmap.Decode(frames[0]);
    var width = frames.Count * first.Width + (frames.Count + 1) * gap;
    var height = first.Height + label + gap * 2;
    var info = new SKImageInfo(width, height, SKColorType.Rgba8888, SKAlphaType.Premul);
    using var surface = SKSurface.Create(info);
    var canvas = surface.Canvas;
    canvas.Clear(new SKColor(10, 12, 16));
    using var caption = new SKPaint
    {
        IsAntialias = true,
        Color = SKColors.White,
        TextSize = 22,
        TextAlign = SKTextAlign.Center,
        Typeface = SKTypeface.FromFamilyName("sans-serif") ?? SKTypeface.Default,
    };
    var names = new[] { "1  Glossy rings", "2  Glass gauges", "3  Recovery dial", "4  3D pills" };
    for (var i = 0; i < frames.Count; i++)
    {
        using var bitmap = SKBitmap.Decode(frames[i]);
        var x = gap + i * (bitmap.Width + gap);
        canvas.DrawBitmap(bitmap, x, gap);
        canvas.DrawText(names[i], x + bitmap.Width / 2f, gap + bitmap.Height + 28, caption);
        _ = styles[i];
    }
    using var image = surface.Snapshot();
    using var data = image.Encode(SKEncodedImageFormat.Png, 100);
    return data.ToArray();
}
