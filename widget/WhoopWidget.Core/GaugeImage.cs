using SkiaSharp;

namespace WhoopWidget;

/// <summary>
/// Draws the lock-screen body. The Windows widget host accepts PNG data URIs on Adaptive Card
/// images (schema 1.2+) and does not reliably load ms-appx or file paths from another package,
/// so each refresh embeds these bytes as a data URI.
/// Small lock-screen content is wide and short: 300×100 at 1x, under the host's own header.
/// </summary>
public static class GaugeImage
{
    public const int SmallWidth = 300;
    public const int SmallHeight = 100;
    public const int MediumWidth = 620;
    public const int MediumHeight = 240;
    /// <summary>Widget bitmaps are this many times the on-screen size so Windows can downscale them.</summary>
    public const int RenderScale = 4;

    static readonly SKColor StrainColor = new(32, 196, 255);
    static readonly SKColor SleepColor = new(176, 168, 255);
    static readonly SKColor Ink = new(244, 247, 248);
    static readonly SKColor Muted = new(186, 196, 206);
    static readonly SKColor Footer = new(36, 42, 52);
    static readonly SKTypeface Face = LoadFace();

    public static byte[] Png(WidgetVisualStyle style, ArtModel model, int width, int height)
    {
        var info = new SKImageInfo(width, height, SKColorType.Rgba8888, SKAlphaType.Premul);
        using var surface = SKSurface.Create(info);
        var canvas = surface.Canvas;
        canvas.Clear(SKColors.Transparent);
        switch (style)
        {
            case WidgetVisualStyle.Glass:
                DrawGlass(canvas, width, height, model);
                break;
            case WidgetVisualStyle.Dial:
                DrawDial(canvas, width, height, model);
                break;
            case WidgetVisualStyle.Pills:
                DrawPills(canvas, width, height, model);
                break;
            default:
                DrawGlossy(canvas, width, height, model);
                break;
        }
        using var image = surface.Snapshot();
        using var data = image.Encode(SKEncodedImageFormat.Png, 100);
        return data.ToArray();
    }

    public static string DataUri(byte[] png) => "data:image/png;base64," + Convert.ToBase64String(png);

    static void DrawGlossy(SKCanvas canvas, int width, int height, ArtModel model)
    {
        var s = height / 100f;
        var caption = height > 160 ? 13f * s : 10.5f * s;
        var updated = height > 160 ? 12f * s : 9f * s;
        var bottom = updated + 8f * s;
        var radius = Math.Min((height - bottom - 8 * s) / 2f, (width / 3f - 10 * s) / 2f);
        var thickness = radius * 0.22f;
        var cy = 6 * s + radius;
        var span = width / 3f;
        Ring(canvas, span * 0.5f, cy, radius, thickness, model.Recovery, ZoneColor(model.Zone), model.RecoveryValue, "REC", true, caption);
        Ring(canvas, span * 1.5f, cy, radius, thickness, model.Strain, StrainColor, model.StrainValue, "STRAIN", true, caption);
        Ring(canvas, span * 2.5f, cy, radius, thickness, model.Sleep, SleepColor, model.SleepValue, model.SleepCaption, true, caption);
        Caption(canvas, width / 2f, height - 4 * s, updated, model.Updated, Footer);
    }

    static void DrawGlass(SKCanvas canvas, int width, int height, ArtModel model)
    {
        var s = height / 100f;
        var updated = height > 160 ? 11f * s : 8.2f * s;
        var footer = updated + 3.5f * s;
        var span = width / 3f;
        var radius = Math.Min(span * 0.5f - s, (height - footer) * 0.5f);
        var cy = radius + 0.5f * s;
        GlassRing(canvas, span * 0.5f, cy, radius, model.Recovery, ZoneColor(model.Zone));
        GlassRing(canvas, span * 1.5f, cy, radius, model.Strain, StrainColor);
        GlassRing(canvas, span * 2.5f, cy, radius, model.Sleep, SleepColor);
        Caption(canvas, width / 2f, height - 1.2f * s, updated, model.Updated, Footer);
    }

    static void DrawDial(SKCanvas canvas, int width, int height, ArtModel model)
    {
        var s = height / 100f;
        var updated = height > 160 ? 12f * s : 9f * s;
        var radius = Math.Min((height - updated - 10 * s) / 2f, width * 0.22f);
        var cx = 8 * s + radius;
        var cy = (height - updated) / 2f;
        Ring(canvas, cx, cy, radius, radius * 0.2f, model.Recovery, ZoneColor(model.Zone), model.RecoveryValue, "REC", true, height > 160 ? 14f * s : 11f * s);
        var mini = radius * 0.42f;
        var mx = cx + radius + mini + 18 * s;
        var gap = (height - updated - mini * 4f) / 3f;
        Mini(canvas, mx, gap + mini, mini, model.Strain, StrainColor, model.StrainValue, "Strain");
        Mini(canvas, mx, gap * 2 + mini * 3, mini, model.Sleep, SleepColor, model.SleepValue, model.SleepCaption);
        Caption(canvas, width / 2f, height - 4 * s, updated, model.Updated, Footer);
    }

    static void DrawPills(SKCanvas canvas, int width, int height, ArtModel model)
    {
        var s = height / 100f;
        var updated = height > 160 ? 12f * s : 9f * s;
        var pad = 6f * s;
        var gap = 5f * s;
        var pillH = (height - updated - pad * 2 - gap * 2) / 3f;
        Pill(canvas, pad, pad, width - pad * 2, pillH, model.Recovery, ZoneColor(model.Zone), "REC", model.RecoveryValue);
        Pill(canvas, pad, pad + pillH + gap, width - pad * 2, pillH, model.Strain, StrainColor, "STRAIN", model.StrainValue);
        Pill(canvas, pad, pad + (pillH + gap) * 2, width - pad * 2, pillH, model.Sleep, SleepColor, "SLEEP", model.SleepValue + "  " + model.SleepCaption);
        Caption(canvas, width / 2f, height - 3 * s, updated, model.Updated, Footer);
    }

    static void Ring(SKCanvas canvas, float cx, float cy, float radius, float thickness, double progress, SKColor color, string value, string caption, bool glossy, float captionSize)
    {
        using var shadow = new SKPaint
        {
            IsAntialias = true,
            Color = new SKColor(0, 0, 0, 110),
            MaskFilter = SKMaskFilter.CreateBlur(SKBlurStyle.Normal, thickness * 0.55f),
        };
        canvas.DrawCircle(cx, cy + thickness * 0.18f, radius * 0.92f, shadow);

        using (var well = new SKPaint
        {
            IsAntialias = true,
            Shader = SKShader.CreateRadialGradient(
                new SKPoint(cx - radius * 0.28f, cy - radius * 0.34f),
                radius,
                [new SKColor(62, 70, 82), new SKColor(14, 16, 22)],
                [0f, 1f],
                SKShaderTileMode.Clamp),
        })
        {
            canvas.DrawCircle(cx, cy, radius, well);
        }

        var rect = SKRect.Create(cx - radius + thickness / 2f, cy - radius + thickness / 2f, (radius - thickness / 2f) * 2f, (radius - thickness / 2f) * 2f);
        using (var track = new SKPaint
        {
            IsAntialias = true,
            Style = SKPaintStyle.Stroke,
            StrokeWidth = thickness,
            StrokeCap = SKStrokeCap.Round,
            Color = new SKColor(255, 255, 255, 32),
        })
        {
            canvas.DrawArc(rect, 120, 300, false, track);
        }

        var sweep = 300f * (float)Math.Clamp(progress, 0, 1);
        if (sweep > 1f)
        {
            using var glow = new SKPaint
            {
                IsAntialias = true,
                Style = SKPaintStyle.Stroke,
                StrokeWidth = thickness * 1.65f,
                StrokeCap = SKStrokeCap.Round,
                Color = color.WithAlpha(80),
                MaskFilter = SKMaskFilter.CreateBlur(SKBlurStyle.Normal, thickness * 0.42f),
            };
            canvas.DrawArc(rect, 120, sweep, false, glow);
            using var arc = new SKPaint
            {
                IsAntialias = true,
                Style = SKPaintStyle.Stroke,
                StrokeWidth = thickness,
                StrokeCap = SKStrokeCap.Round,
                Shader = SKShader.CreateLinearGradient(
                    new SKPoint(rect.Left, rect.Top),
                    new SKPoint(rect.Right, rect.Bottom),
                    [Lighten(color, 0.28f), color],
                    [0f, 1f],
                    SKShaderTileMode.Clamp),
            };
            canvas.DrawArc(rect, 120, sweep, false, arc);
        }

        using (var spec = new SKPaint
        {
            IsAntialias = true,
            Style = SKPaintStyle.Stroke,
            StrokeWidth = thickness * 0.22f,
            StrokeCap = SKStrokeCap.Round,
            Color = new SKColor(255, 255, 255, glossy ? (byte)90 : (byte)50),
        })
        {
            canvas.DrawArc(rect, 200, 70, false, spec);
        }

    }

    public const int SmallRing = 88;
    public const int MediumRing = 160;

    public static byte[] RingPng(WidgetVisualStyle style, double progress, SKColor color, int size)
    {
        var info = new SKImageInfo(size, size, SKColorType.Rgba8888, SKAlphaType.Premul);
        using var surface = SKSurface.Create(info);
        var canvas = surface.Canvas;
        canvas.Clear(SKColors.Transparent);
        var radius = size / 2f - 4f;
        if (style == WidgetVisualStyle.Glass)
            GlassRing(canvas, size / 2f, size / 2f, radius, progress, color);
        else
            Ring(canvas, size / 2f, size / 2f, radius, Math.Max(5f, radius * 0.18f), progress, color, "", "", true, 1f);
        using var image = surface.Snapshot();
        using var data = image.Encode(SKEncodedImageFormat.Png, 100);
        return data.ToArray();
    }

    public static byte[] PillPng(double progress, SKColor color, int width, int height)
    {
        var info = new SKImageInfo(width, height, SKColorType.Rgba8888, SKAlphaType.Premul);
        using var surface = SKSurface.Create(info);
        var canvas = surface.Canvas;
        canvas.Clear(SKColors.Transparent);
        Pill(canvas, 1, 1, width - 2, height - 2, progress, color, "", "");
        using var image = surface.Snapshot();
        using var data = image.Encode(SKEncodedImageFormat.Png, 100);
        return data.ToArray();
    }

    public static SKColor ColorForZone(string zone) => ZoneColor(zone);
    public static SKColor StrainPaint => StrainColor;
    public static SKColor SleepPaint => SleepColor;
    public static SKColor StepsPaint => new(236, 242, 255);
    public const int SmallIcon = 26;
    public const int MediumIcon = 48;
    public const int StepRingFull = 10_000;

    public static byte[] IconPng(string name, int size)
    {
        var info = new SKImageInfo(size, size, SKColorType.Rgba8888, SKAlphaType.Premul);
        using var surface = SKSurface.Create(info);
        var canvas = surface.Canvas;
        canvas.Clear(SKColors.Transparent);
        DrawLineIcon(canvas, name, size);
        using var image = surface.Snapshot();
        using var data = image.Encode(SKEncodedImageFormat.Png, 100);
        return data.ToArray();
    }

    static float IconX(float unit, int size)
    {
        var expanded = 8f + (unit - 8f) * 1.28f;
        return MathF.Round(expanded / 16f * size * 2f) / 2f;
    }

    static float IconR(float radius, int size) =>
        MathF.Max(1f, MathF.Round(radius * 1.28f / 16f * size * 2f) / 2f);

    static void DrawLineIcon(SKCanvas canvas, string name, int size)
    {
        using var pen = new SKPaint
        {
            IsAntialias = false,
            Style = SKPaintStyle.Stroke,
            StrokeWidth = size <= 26 ? 1.5f : 3f,
            StrokeCap = SKStrokeCap.Butt,
            StrokeJoin = SKStrokeJoin.Miter,
            Color = SKColors.White,
        };
        switch (name)
        {
            case "strain":
                DrawPullUp(canvas, pen, size);
                break;
            case "sleep":
                DrawMoon(canvas, pen, size);
                break;
            case "steps":
                DrawShoe(canvas, pen, size);
                break;
            default:
                DrawMeditation(canvas, pen, size);
                break;
        }
    }

    static void DrawMoon(SKCanvas canvas, SKPaint pen, int size)
    {
        using var outer = new SKPath();
        outer.AddCircle(IconX(7.1f, size), IconX(8f, size), IconR(5.1f, size));
        using var bite = new SKPath();
        bite.AddCircle(IconX(10.1f, size), IconX(6.5f, size), IconR(4.5f, size));
        using var moon = outer.Op(bite, SKPathOp.Difference);
        if (moon is null) return;
        canvas.DrawPath(moon, pen);
    }

    static void DrawMeditation(SKCanvas canvas, SKPaint pen, int size)
    {
        canvas.DrawCircle(IconX(8f, size), IconX(3.3f, size), IconR(1.5f, size), pen);
        canvas.DrawLine(IconX(8f, size), IconX(4.9f, size), IconX(8f, size), IconX(7.6f, size), pen);
        canvas.DrawLine(IconX(8f, size), IconX(6.1f, size), IconX(4.2f, size), IconX(8.6f, size), pen);
        canvas.DrawLine(IconX(8f, size), IconX(6.1f, size), IconX(11.8f, size), IconX(8.6f, size), pen);
        canvas.DrawLine(IconX(4.2f, size), IconX(8.6f, size), IconX(11.6f, size), IconX(12.4f, size), pen);
        canvas.DrawLine(IconX(11.8f, size), IconX(8.6f, size), IconX(4.4f, size), IconX(12.4f, size), pen);
    }

    static void DrawPullUp(SKCanvas canvas, SKPaint pen, int size)
    {
        using var bold = new SKPaint
        {
            IsAntialias = pen.IsAntialias,
            Style = SKPaintStyle.Stroke,
            StrokeWidth = Math.Max(pen.StrokeWidth * 1.45f, size <= 26 ? 2f : 3.2f),
            StrokeCap = SKStrokeCap.Round,
            StrokeJoin = SKStrokeJoin.Round,
            Color = pen.Color,
        };
        canvas.DrawLine(IconX(1.2f, size), IconX(2f, size), IconX(14.8f, size), IconX(2f, size), bold);
        canvas.DrawLine(IconX(4.6f, size), IconX(2f, size), IconX(4.6f, size), IconX(4.4f, size), bold);
        canvas.DrawLine(IconX(11.4f, size), IconX(2f, size), IconX(11.4f, size), IconX(4.4f, size), bold);
        canvas.DrawCircle(IconX(8f, size), IconX(6.2f, size), IconR(1.7f, size), bold);
        canvas.DrawLine(IconX(8f, size), IconX(8f, size), IconX(8f, size), IconX(11f, size), bold);
        canvas.DrawLine(IconX(8f, size), IconX(11f, size), IconX(5.4f, size), IconX(14.6f, size), bold);
        canvas.DrawLine(IconX(8f, size), IconX(11f, size), IconX(10.6f, size), IconX(14.6f, size), bold);
    }

    static void DrawShoe(SKCanvas canvas, SKPaint pen, int size)
    {
        using var shoe = new SKPath();
        shoe.MoveTo(IconX(2.2f, size), IconX(11.6f, size));
        shoe.LineTo(IconX(13.8f, size), IconX(11.6f, size));
        shoe.LineTo(IconX(13.2f, size), IconX(9.3f, size));
        shoe.QuadTo(IconX(10.6f, size), IconX(7.2f, size), IconX(8f, size), IconX(7.6f, size));
        shoe.LineTo(IconX(6.4f, size), IconX(5.2f, size));
        shoe.QuadTo(IconX(4.2f, size), IconX(5f, size), IconX(3.2f, size), IconX(7.4f, size));
        shoe.LineTo(IconX(2.2f, size), IconX(11.6f, size));
        canvas.DrawPath(shoe, pen);
        canvas.DrawLine(IconX(7.4f, size), IconX(8.3f, size), IconX(8.6f, size), IconX(10.4f, size), pen);
    }

    static void GlassRing(SKCanvas canvas, float cx, float cy, float radius, double progress, SKColor color)
    {
        var tight = radius < 70f;
        var arcRadius = MathF.Round(radius * 0.86f);
        var thickness = tight ? 6f : MathF.Round(radius * 0.12f);
        var disc = arcRadius - thickness * 0.55f;
        var blur = tight ? 2.2f : 3.2f;
        using (var well = new SKPaint { IsAntialias = true, Color = new SKColor(14, 14, 16) })
            canvas.DrawCircle(cx, cy, disc, well);

        using (var track = new SKPaint
        {
            IsAntialias = true,
            Style = SKPaintStyle.Stroke,
            StrokeWidth = Math.Max(1.5f, thickness * 0.22f),
            Color = new SKColor(255, 255, 255, 55),
        })
        {
            canvas.DrawCircle(cx, cy, arcRadius, track);
        }

        var sweep = 300f * (float)Math.Clamp(progress, 0, 1);
        var arcRect = SKRect.Create(cx - arcRadius, cy - arcRadius, arcRadius * 2f, arcRadius * 2f);
        if (sweep > 0.8f)
        {
            using var wide = new SKPaint
            {
                IsAntialias = true,
                Style = SKPaintStyle.Stroke,
                StrokeWidth = thickness + blur * 2f,
                StrokeCap = SKStrokeCap.Round,
                Color = color.WithAlpha(tight ? (byte)200 : (byte)170),
                MaskFilter = SKMaskFilter.CreateBlur(SKBlurStyle.Normal, blur),
            };
            canvas.DrawArc(arcRect, 120, sweep, false, wide);
            using var arc = new SKPaint
            {
                IsAntialias = true,
                Style = SKPaintStyle.Stroke,
                StrokeWidth = thickness,
                StrokeCap = SKStrokeCap.Round,
                Shader = SKShader.CreateSweepGradient(
                    new SKPoint(cx, cy),
                    [Darken(color, 0.05f), color, Lighten(color, 0.55f)],
                    [0f, 0.62f, 1f],
                    SKShaderTileMode.Clamp,
                    120,
                    120 + sweep),
            };
            canvas.DrawArc(arcRect, 120, sweep, false, arc);
            var end = (120f + sweep) * Math.PI / 180d;
            var ex = cx + (float)Math.Cos(end) * arcRadius;
            var ey = cy + (float)Math.Sin(end) * arcRadius;
            using var capGlow = new SKPaint
            {
                IsAntialias = true,
                Color = Lighten(color, 0.35f).WithAlpha(230),
                MaskFilter = SKMaskFilter.CreateBlur(SKBlurStyle.Normal, thickness * 0.45f),
            };
            canvas.DrawCircle(ex, ey, thickness * 0.72f, capGlow);
            using var cap = new SKPaint { IsAntialias = true, Color = new SKColor(255, 255, 255, 235) };
            canvas.DrawCircle(ex, ey, Math.Max(1.5f, thickness * 0.22f), cap);
        }
    }

    static void Mini(SKCanvas canvas, float cx, float cy, float radius, double progress, SKColor color, string value, string caption)
    {
        Ring(canvas, cx, cy, radius, Math.Max(3f, radius * 0.22f), progress, color, "", "", true, 1f);
        Text(canvas, value, cx + radius + 8f + radius * 0.9f, cy - radius * 0.05f, radius * 0.95f, Ink, true);
        Text(canvas, caption, cx + radius + 8f + radius * 0.9f, cy + radius * 0.55f, radius * 0.42f, Muted, false);
    }

    static void Pill(SKCanvas canvas, float x, float y, float w, float h, double progress, SKColor color, string label, string value)
    {
        var rect = new SKRect(x, y, x + w, y + h);
        var rr = new SKRoundRect(rect, h / 2f, h / 2f);
        using (var shadow = new SKPaint
        {
            IsAntialias = true,
            Color = new SKColor(0, 0, 0, 100),
            MaskFilter = SKMaskFilter.CreateBlur(SKBlurStyle.Normal, h * 0.18f),
        })
        {
            var drop = new SKRect(rect.Left, rect.Top + h * 0.12f, rect.Right, rect.Bottom + h * 0.12f);
            canvas.DrawRoundRect(new SKRoundRect(drop, h / 2f, h / 2f), shadow);
        }
        using (var body = new SKPaint
        {
            IsAntialias = true,
            Shader = SKShader.CreateLinearGradient(
                new SKPoint(x, y),
                new SKPoint(x, y + h),
                [new SKColor(58, 66, 78), new SKColor(16, 18, 24)],
                [0f, 1f],
                SKShaderTileMode.Clamp),
        })
        {
            canvas.DrawRoundRect(rr, body);
        }
        var amount = Math.Clamp(progress, 0, 1);
        if (amount > 0.01)
        {
            canvas.Save();
            canvas.ClipRoundRect(rr, antialias: true);
            var fillW = Math.Max(h, (float)(w * amount));
            using var fill = new SKPaint
            {
                IsAntialias = true,
                Shader = SKShader.CreateLinearGradient(
                    new SKPoint(x, y),
                    new SKPoint(x, y + h),
                    [Lighten(color, 0.22f), color, Darken(color, 0.18f)],
                    [0f, 0.45f, 1f],
                    SKShaderTileMode.Clamp),
            };
            canvas.DrawRect(new SKRect(x, y, x + fillW, y + h), fill);
            using var sheen = new SKPaint { Color = new SKColor(255, 255, 255, 70) };
            canvas.DrawRect(new SKRect(x, y, x + fillW, y + h * 0.38f), sheen);
            canvas.Restore();
        }
        using (var edge = new SKPaint
        {
            IsAntialias = true,
            Style = SKPaintStyle.Stroke,
            StrokeWidth = Math.Max(1f, h * 0.045f),
            Color = new SKColor(255, 255, 255, 48),
        })
        {
            canvas.DrawRoundRect(rr, edge);
        }
        Text(canvas, label, x + h * 0.72f, y + h * 0.68f, h * 0.42f, Ink, false, SKTextAlign.Left);
        Text(canvas, value, x + w - h * 0.7f, y + h * 0.7f, h * 0.5f, Ink, true, SKTextAlign.Right);
    }

    static void Caption(SKCanvas canvas, float x, float baseline, float size, string text, SKColor color) =>
        Text(canvas, text, x, baseline, size, color, false);

    static void StackText(SKCanvas canvas, float cx, float cy, float maxWidth, string value, string caption)
    {
        var valueSize = FitSize(value, maxWidth * 0.92f, maxWidth * 0.34f);
        var captionSize = FitSize(caption, maxWidth * 0.96f, maxWidth * 0.16f);
        var gap = captionSize * 0.28f;
        var block = valueSize + gap + captionSize;
        var valueBaseline = cy - block / 2f + valueSize * 0.82f;
        var captionBaseline = valueBaseline + gap + captionSize * 0.82f;
        Text(canvas, value, cx, valueBaseline, valueSize, Ink, false);
        Text(canvas, caption, cx, captionBaseline, captionSize, new SKColor(214, 222, 230), false);
    }

    static float FitSize(string text, float maxWidth, float start)
    {
        if (string.IsNullOrEmpty(text)) return start;
        using var paint = TextPaint(start, Ink, false);
        var size = start;
        while (size > start * 0.45f && paint.MeasureText(text) > maxWidth)
        {
            size *= 0.92f;
            paint.TextSize = size;
        }
        return size;
    }

    static void Text(SKCanvas canvas, string text, float x, float baseline, float size, SKColor color, bool bold, SKTextAlign align = SKTextAlign.Center)
    {
        if (string.IsNullOrEmpty(text)) return;
        using var paint = TextPaint(size, color, bold);
        paint.TextAlign = align;
        canvas.DrawText(text, x, baseline, paint);
    }

    static SKPaint TextPaint(float size, SKColor color, bool bold) => new()
    {
        IsAntialias = true,
        SubpixelText = true,
        HintingLevel = SKPaintHinting.Full,
        Color = color,
        Typeface = Face,
        TextSize = size,
        TextAlign = SKTextAlign.Center,
        FakeBoldText = bold,
        IsAutohinted = true,
    };

    static SKColor ZoneColor(string zone) => zone switch
    {
        "green" => new SKColor(36, 232, 154),
        "yellow" => new SKColor(255, 198, 56),
        "red" => new SKColor(255, 72, 98),
        _ => new SKColor(154, 163, 173),
    };

    static SKColor Lighten(SKColor color, float amount)
    {
        byte Mix(byte channel) => (byte)(channel + (255 - channel) * amount);
        return new SKColor(Mix(color.Red), Mix(color.Green), Mix(color.Blue));
    }

    static SKColor Darken(SKColor color, float amount)
    {
        byte Mix(byte channel) => (byte)(channel * (1f - amount));
        return new SKColor(Mix(color.Red), Mix(color.Green), Mix(color.Blue));
    }

    static SKTypeface LoadFace()
    {
        var assembly = typeof(GaugeImage).Assembly;
        var name = Array.Find(assembly.GetManifestResourceNames(), resource => resource.EndsWith("Inter-SemiBold.ttf", StringComparison.Ordinal));
        if (name is null) return SKTypeface.Default;
        using var stream = assembly.GetManifestResourceStream(name);
        if (stream is null) return SKTypeface.Default;
        using var copy = new MemoryStream();
        stream.CopyTo(copy);
        return SKTypeface.FromData(SKData.CreateCopy(copy.ToArray()));
    }
}

public sealed record ArtModel(
    string RecoveryValue,
    double Recovery,
    string Zone,
    string StrainValue,
    double Strain,
    string SleepValue,
    double Sleep,
    string SleepCaption,
    string Updated,
    string StepsValue,
    double Steps)
{
    public static ArtModel From(Metrics metrics, string updated)
    {
        var recovery = Formatting.RoundRecovery(metrics.Recovery);
        var strain = metrics.Strain is null ? (double?)null : Math.Clamp(metrics.Strain.Value, 0, Formatting.StrainMax);
        var sleep = metrics.SleepPerformance is null ? (double?)null : Math.Clamp(metrics.SleepPerformance.Value, 0, 100);
        var duration = Formatting.FormatSleep(metrics.SleepDurationMs);
        return new ArtModel(
            recovery is null ? "\u2014" : recovery.Value.ToString(System.Globalization.CultureInfo.InvariantCulture),
            recovery is null ? 0 : recovery.Value / 100d,
            Formatting.RecoveryZone(metrics.Recovery),
            Formatting.FormatStrain(metrics.Strain),
            strain is null ? 0 : strain.Value / Formatting.StrainMax,
            sleep is null ? "\u2014" : Math.Round(sleep.Value).ToString(System.Globalization.CultureInfo.InvariantCulture),
            sleep is null ? 0 : sleep.Value / 100d,
            duration == "\u2014" ? "SLEEP" : duration,
            updated,
            metrics.Steps is null ? "\u2014" : metrics.Steps.Value.ToString("#,0", System.Globalization.CultureInfo.InvariantCulture),
            metrics.Steps is null ? 0 : Math.Clamp(metrics.Steps.Value / (double)GaugeImage.StepRingFull, 0, 1));
    }
}
