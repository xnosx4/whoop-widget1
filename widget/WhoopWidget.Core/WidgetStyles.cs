using System.Text.Json;

namespace WhoopWidget;

/// <summary>Lock-screen looks. Text is the original Adaptive Card. The others are drawn images.</summary>
public enum WidgetVisualStyle
{
    Glossy,
    Glass,
    Dial,
    Pills,
    Text,
    Steps,
}

public static class WidgetStyles
{
    public const string FileName = "widget-style.json";

    public static WidgetVisualStyle Parse(string? value) => value?.Trim().ToLowerInvariant() switch
    {
        "glass" => WidgetVisualStyle.Glass,
        "dial" => WidgetVisualStyle.Dial,
        "pills" or "pill" => WidgetVisualStyle.Pills,
        "text" or "classic" => WidgetVisualStyle.Text,
        "steps" or "step" => WidgetVisualStyle.Steps,
        _ => WidgetVisualStyle.Glossy,
    };

    public static string Name(WidgetVisualStyle style) => style switch
    {
        WidgetVisualStyle.Glass => "glass",
        WidgetVisualStyle.Dial => "dial",
        WidgetVisualStyle.Pills => "pills",
        WidgetVisualStyle.Text => "text",
        WidgetVisualStyle.Steps => "steps",
        _ => "glossy",
    };

    public static WidgetVisualStyle Read(string directory)
    {
        try
        {
            var path = Path.Combine(directory, FileName);
            if (!File.Exists(path)) return WidgetVisualStyle.Glossy;
            using var document = JsonDocument.Parse(File.ReadAllText(path));
            if (document.RootElement.TryGetProperty("style", out var style) && style.ValueKind == JsonValueKind.String)
                return Parse(style.GetString());
        }
        catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException)
        {
            return WidgetVisualStyle.Glossy;
        }
        return WidgetVisualStyle.Glossy;
    }

    public static void Write(string directory, WidgetVisualStyle style)
    {
        Directory.CreateDirectory(directory);
        var path = Path.Combine(directory, FileName);
        var json = JsonSerializer.Serialize(new Dictionary<string, string> { ["style"] = Name(style) });
        var tmp = path + ".tmp";
        File.WriteAllText(tmp, json + "\n");
        File.Move(tmp, path, overwrite: true);
    }
}
