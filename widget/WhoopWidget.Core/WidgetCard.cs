using System.Globalization;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace WhoopWidget;

public sealed record CardModel(string TemplateJson, string DataJson, bool Placeholder, string CustomState);

public static class WidgetCard
{
    public const string Template = """
    {
      "$schema": "http://adaptivecards.io/schemas/adaptive-card.json",
      "type": "AdaptiveCard",
      "version": "1.5",
      "speak": "${speak}",
      "body": [
        {
          "type": "TextBlock",
          "text": "${message}",
          "wrap": true,
          "weight": "bolder",
          "$when": "${mode == \"connect\"}"
        },
        {
          "type": "Image",
          "url": "${art}",
          "altText": "${speak}",
          "width": "300px",
          "height": "100px",
          "$when": "${mode == \"art\" && $host.widgetSize == \"small\"}"
        },
        {
          "type": "Image",
          "url": "${artMedium}",
          "altText": "${speak}",
          "width": "620px",
          "height": "240px",
          "$when": "${mode == \"art\" && $host.widgetSize != \"small\"}"
        },
        {
          "type": "ColumnSet",
          "spacing": "none",
          "$when": "${mode == \"text\"}",
          "columns": [
            {
              "type": "Column",
              "width": "auto",
              "items": [
                { "type": "TextBlock", "text": "${recovery}", "size": "large", "weight": "bolder", "color": "good", "spacing": "none", "$when": "${zone == \"green\"}" },
                { "type": "TextBlock", "text": "${recovery}", "size": "large", "weight": "bolder", "color": "warning", "spacing": "none", "$when": "${zone == \"yellow\"}" },
                { "type": "TextBlock", "text": "${recovery}", "size": "large", "weight": "bolder", "color": "attention", "spacing": "none", "$when": "${zone == \"red\"}" },
                { "type": "TextBlock", "text": "${recovery}", "size": "large", "weight": "bolder", "spacing": "none", "$when": "${zone == \"unknown\"}" }
              ]
            },
            {
              "type": "Column",
              "width": "stretch",
              "verticalContentAlignment": "center",
              "items": [
                { "type": "TextBlock", "text": "Recovery", "weight": "bolder", "spacing": "none", "wrap": true },
                { "type": "TextBlock", "text": "${subtitle}", "size": "small", "isSubtle": true, "spacing": "none", "wrap": true }
              ]
            }
          ]
        },
        { "type": "TextBlock", "text": "${strain}", "wrap": true, "spacing": "small", "$when": "${mode == \"text\"}" },
        { "type": "TextBlock", "text": "${sleep}", "wrap": true, "spacing": "none", "$when": "${mode == \"text\"}" },
        { "type": "TextBlock", "text": "${extra}", "wrap": true, "size": "small", "isSubtle": true, "spacing": "none", "$when": "${mode == \"text\" && $host.widgetSize != \"small\"}" },
        { "type": "TextBlock", "text": "${detail}", "wrap": true, "size": "small", "isSubtle": true, "spacing": "none", "$when": "${mode == \"text\" && $host.widgetSize != \"small\"}" },
        {
          "type": "TextBlock",
          "text": "Choose a look. It is saved on this PC for the lock screen.",
          "wrap": true,
          "spacing": "none",
          "$when": "${mode == \"customize\"}"
        },
        { "type": "ActionSet", "$when": "${mode == \"customize\"}", "actions": [
          { "type": "Action.Execute", "title": "Glossy rings", "verb": "style-glossy" },
          { "type": "Action.Execute", "title": "Glass gauges", "verb": "style-glass" },
          { "type": "Action.Execute", "title": "Recovery dial", "verb": "style-dial" },
          { "type": "Action.Execute", "title": "3D pills", "verb": "style-pills" },
          { "type": "Action.Execute", "title": "Text", "verb": "style-text" }
        ] },
        { "type": "TextBlock", "text": "${updated}", "wrap": true, "size": "small", "isSubtle": true, "spacing": "small", "$when": "${mode != \"art\"}" }
      ]
    }
    """;

    public static CardModel Connect(string message) =>
        Build("connect", message, "\u2014", "unknown", "", "", "", "", "", "Not updated yet", placeholder: true, customState: "", art: "", artMedium: "");

    public static CardModel Customize() =>
        Build("customize", "Choose a look", "", "unknown", "", "", "", "", "", "", placeholder: false, customState: "customize", art: "", artMedium: "");

    public static CardModel From(
        ShareDocument document,
        DateTimeOffset now,
        bool stale,
        bool signedOut,
        WidgetVisualStyle style = WidgetVisualStyle.Text,
        bool medium = false)
    {
        _ = medium;
        if (signedOut) return Connect("The WHOOP sign-in expired. Connect again in the WHOOP Widget app.");
        if (document.DemoMode)
            return FromMetrics(WhoopData.Demo, "Demo", document.WrittenAt, now, placeholder: false, style);
        if (document.Cache is null)
        {
            if (document.Tokens is null || document.ClientId.Length == 0 || document.ClientSecret.Length == 0)
                return Connect("Connect your account in the WHOOP Widget app on this PC.");
            return Connect("Updating from WHOOP.");
        }
        var subtitle = stale
            ? "Saved"
            : document.Cache.Metrics.Calibrating
                ? "Calibrating"
                : document.Cache.Metrics.Pending && Formatting.RoundRecovery(document.Cache.Metrics.Recovery) is null
                    ? "Scoring"
                    : "Today";
        return FromMetrics(document.Cache.Metrics, subtitle, document.Cache.UpdatedAt, now, placeholder: false, style);
    }

    private static CardModel FromMetrics(Metrics metrics, string subtitle, string? updatedAt, DateTimeOffset now, bool placeholder, WidgetVisualStyle style)
    {
        var recovery = Formatting.RoundRecovery(metrics.Recovery);
        var recoveryText = recovery is null ? "\u2014" : recovery.Value.ToString(CultureInfo.InvariantCulture) + "%";
        var zone = Formatting.RecoveryZone(metrics.Recovery);
        var strain = "Strain " + Formatting.FormatStrain(metrics.Strain);
        var sleep = "Sleep " + Formatting.FormatPercent(metrics.SleepPerformance) + " \u00b7 " + Formatting.FormatSleep(metrics.SleepDurationMs);
        var extra = "HRV " + Formatting.FormatWhole(metrics.HrvMs) + " ms \u00b7 RHR " + Formatting.FormatWhole(metrics.RestingHeartRate) + " bpm";
        var detail = "Resp. " + Formatting.FormatRespiratory(metrics.RespiratoryRate) + " rpm \u00b7 " + Formatting.FormatWhole(metrics.Calories) + " kcal";
        var updated = Formatting.FormatUpdated(updatedAt, now);
        if (style == WidgetVisualStyle.Text)
            return Build("text", "", recoveryText, zone, subtitle, strain, sleep, extra, detail, updated, placeholder, updatedAt ?? "", "", "");
        var art = ArtModel.From(metrics, updated);
        var smallPng = GaugeImage.Png(style, art, GaugeImage.SmallWidth * GaugeImage.RenderScale, GaugeImage.SmallHeight * GaugeImage.RenderScale);
        var mediumPng = GaugeImage.Png(style, art, GaugeImage.MediumWidth * GaugeImage.RenderScale, GaugeImage.MediumHeight * GaugeImage.RenderScale);
        return Build("art", "", recoveryText, zone, subtitle, strain, sleep, extra, detail, updated, placeholder, updatedAt ?? "", GaugeImage.DataUri(smallPng), GaugeImage.DataUri(mediumPng));
    }

    private static CardModel Build(
        string mode,
        string message,
        string recovery,
        string zone,
        string subtitle,
        string strain,
        string sleep,
        string extra,
        string detail,
        string updated,
        bool placeholder,
        string customState,
        string art,
        string artMedium)
    {
        var data = JsonSerializer.Serialize(new Dictionary<string, string>
        {
            ["mode"] = mode,
            ["message"] = message,
            ["recovery"] = recovery,
            ["zone"] = zone,
            ["subtitle"] = subtitle,
            ["strain"] = strain,
            ["sleep"] = sleep,
            ["extra"] = extra,
            ["detail"] = detail,
            ["updated"] = updated,
            ["art"] = art,
            ["artMedium"] = artMedium,
            ["speak"] = mode == "connect" || mode == "customize" ? message : "Recovery " + recovery + ". " + strain + ". " + sleep + ". " + updated + ".",
        }, new JsonSerializerOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
        return new CardModel(Template, data, placeholder, customState);
    }
}
