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
          "type": "ColumnSet",
          "spacing": "none",
          "$when": "${mode == \"stats\"}",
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
        { "type": "TextBlock", "text": "${strain}", "wrap": true, "spacing": "small", "$when": "${mode == \"stats\"}" },
        { "type": "TextBlock", "text": "${sleep}", "wrap": true, "spacing": "none", "$when": "${mode == \"stats\"}" },
        { "type": "TextBlock", "text": "${extra}", "wrap": true, "size": "small", "isSubtle": true, "spacing": "none", "$when": "${showMore == \"yes\" && $host.widgetSize != \"small\"}" },
        { "type": "TextBlock", "text": "${detail}", "wrap": true, "size": "small", "isSubtle": true, "spacing": "none", "$when": "${showMore == \"yes\" && $host.widgetSize != \"small\"}" },
        { "type": "TextBlock", "text": "${updated}", "wrap": true, "size": "small", "isSubtle": true, "spacing": "small" }
      ]
    }
    """;

    public static CardModel Connect(string message) =>
        Build("connect", message, "\u2014", "unknown", "", "", "", "", "", "Not updated yet", placeholder: true, customState: "");

    public static CardModel From(ShareDocument document, DateTimeOffset now, bool stale, bool signedOut)
    {
        if (signedOut) return Connect("The WHOOP sign-in expired. Connect again in the WHOOP Widget app.");
        if (document.DemoMode)
        {
            return FromMetrics(WhoopData.Demo, "Demo", document.WrittenAt, now, placeholder: false);
        }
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
                    : document.Cache.Metrics.ProfileName ?? "Today";
        return FromMetrics(document.Cache.Metrics, subtitle, document.Cache.UpdatedAt, now, placeholder: false);
    }

    private static CardModel FromMetrics(Metrics metrics, string subtitle, string? updatedAt, DateTimeOffset now, bool placeholder)
    {
        var recovery = Formatting.RoundRecovery(metrics.Recovery);
        var recoveryText = recovery is null ? "\u2014" : recovery.Value.ToString(CultureInfo.InvariantCulture) + "%";
        var zone = Formatting.RecoveryZone(metrics.Recovery);
        var strain = "Strain " + Formatting.FormatStrain(metrics.Strain);
        var sleep = "Sleep " + Formatting.FormatPercent(metrics.SleepPerformance) + " \u00b7 " + Formatting.FormatSleep(metrics.SleepDurationMs);
        var extra = "HRV " + Formatting.FormatWhole(metrics.HrvMs) + " ms \u00b7 RHR " + Formatting.FormatWhole(metrics.RestingHeartRate) + " bpm";
        var detail = "Resp. " + Formatting.FormatRespiratory(metrics.RespiratoryRate) + " rpm \u00b7 " + Formatting.FormatWhole(metrics.Calories) + " kcal";
        var updated = Formatting.FormatUpdated(updatedAt, now);
        return Build("stats", "", recoveryText, zone, subtitle, strain, sleep, extra, detail, updated, placeholder, updatedAt ?? "");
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
        string customState)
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
            ["showMore"] = mode == "stats" ? "yes" : "no",
            ["speak"] = mode == "connect" ? message : "Recovery " + recovery + ". " + strain + ". " + sleep + ". " + updated + ".",
        }, new JsonSerializerOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
        return new CardModel(Template, data, placeholder, customState);
    }
}
