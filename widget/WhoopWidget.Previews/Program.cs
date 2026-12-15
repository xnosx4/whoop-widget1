using SkiaSharp;
using WhoopWidget;

var output = args.Length > 0 ? args[0] : Path.Combine("docs", "previews");
Directory.CreateDirectory(output);

var low = Sample(18, 5.6, 51, (6 * 60 + 15) * 60_000);
var high = Sample(78, 12.4, 91, (7 * 60 + 42) * 60_000);
var styles = new[]
{
    WidgetVisualStyle.Glossy,
    WidgetVisualStyle.Glass,
    WidgetVisualStyle.Dial,
    WidgetVisualStyle.Pills,
};

foreach (var (label, model) in new[] { ("18", low), ("78", high) })
{
    var frames = new List<byte[]>();
    foreach (var style in styles)
    {
        if (style == WidgetVisualStyle.Glass) continue;
        foreach (var scale in new[] { 1, 2 })
        {
            var art = GaugeImage.Png(style, model, GaugeImage.SmallWidth * GaugeImage.RenderScale, GaugeImage.SmallHeight * GaugeImage.RenderScale);
            var framed = Frame(art, scale, lightCard: true);
            var name = WidgetStyles.Name(style) + "-" + label + "-" + scale + "x.png";
            File.WriteAllBytes(Path.Combine(output, name), framed);
            if (scale == 2) frames.Add(framed);
        }
    }
    foreach (var scale in new[] { 1, 2 })
    {
        var art = GaugeImage.Png(WidgetVisualStyle.Glass, model, GaugeImage.SmallWidth * GaugeImage.RenderScale, GaugeImage.SmallHeight * GaugeImage.RenderScale);
        var framed = Frame(art, scale, lightCard: true);
        File.WriteAllBytes(Path.Combine(output, "glass-" + label + "-" + scale + "x.png"), framed);
        if (scale == 2) frames.Insert(1, framed);
    }
    File.WriteAllBytes(Path.Combine(output, "comparison-" + label + ".png"), Row(frames, styles));
}

Console.WriteLine("Wrote previews to " + Path.GetFullPath(output));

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
