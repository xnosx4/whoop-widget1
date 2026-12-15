using System.Globalization;
using System.Text.Encodings.Web;
using System.Text.Json;
using SkiaSharp;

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
          "$when": "${mode == \"rings\" && $host.widgetSize == \"small\"}",
          "columns": [
            { "type": "Column", "width": "88px", "items": [ { "type": "Container", "minHeight": "88px", "verticalContentAlignment": "center", "backgroundImage": { "url": "${ring1}", "fillMode": "cover", "horizontalAlignment": "center", "verticalAlignment": "center" }, "items": [
              { "type": "Image", "url": "${icon1}", "width": "26px", "height": "26px", "horizontalAlignment": "center", "altText": "Recovery" },
              { "type": "TextBlock", "text": "${value1}", "size": "default", "weight": "bolder", "horizontalAlignment": "center", "color": "light", "spacing": "none", "wrap": false }
            ] } ] },
            { "type": "Column", "width": "88px", "items": [ { "type": "Container", "minHeight": "88px", "verticalContentAlignment": "center", "backgroundImage": { "url": "${ring2}", "fillMode": "cover", "horizontalAlignment": "center", "verticalAlignment": "center" }, "items": [
              { "type": "Image", "url": "${icon2}", "width": "26px", "height": "26px", "horizontalAlignment": "center", "altText": "Strain" },
              { "type": "TextBlock", "text": "${value2}", "size": "default", "weight": "bolder", "horizontalAlignment": "center", "color": "light", "spacing": "none", "wrap": false }
            ] } ] },
            { "type": "Column", "width": "88px", "items": [ { "type": "Container", "minHeight": "88px", "verticalContentAlignment": "center", "backgroundImage": { "url": "${ring3}", "fillMode": "cover", "horizontalAlignment": "center", "verticalAlignment": "center" }, "items": [
              { "type": "Image", "url": "${icon3}", "width": "26px", "height": "26px", "horizontalAlignment": "center", "altText": "Sleep" },
              { "type": "TextBlock", "text": "${value3}", "size": "default", "weight": "bolder", "horizontalAlignment": "center", "color": "light", "spacing": "none", "wrap": false }
            ] } ] }
          ]
        },
        {
          "type": "ColumnSet",
          "spacing": "none",
          "$when": "${mode == \"rings\" && $host.widgetSize != \"small\"}",
          "columns": [
            { "type": "Column", "width": "160px", "items": [ { "type": "Container", "minHeight": "160px", "verticalContentAlignment": "center", "backgroundImage": { "url": "${ring1m}", "fillMode": "cover", "horizontalAlignment": "center", "verticalAlignment": "center" }, "items": [
              { "type": "Image", "url": "${icon1m}", "width": "48px", "height": "48px", "horizontalAlignment": "center", "altText": "Recovery" },
              { "type": "TextBlock", "text": "${value1}", "size": "default", "weight": "bolder", "horizontalAlignment": "center", "color": "light", "spacing": "none", "wrap": false }
            ] } ] },
            { "type": "Column", "width": "160px", "items": [ { "type": "Container", "minHeight": "160px", "verticalContentAlignment": "center", "backgroundImage": { "url": "${ring2m}", "fillMode": "cover", "horizontalAlignment": "center", "verticalAlignment": "center" }, "items": [
              { "type": "Image", "url": "${icon2m}", "width": "48px", "height": "48px", "horizontalAlignment": "center", "altText": "Strain" },
              { "type": "TextBlock", "text": "${value2}", "size": "default", "weight": "bolder", "horizontalAlignment": "center", "color": "light", "spacing": "none", "wrap": false }
            ] } ] },
            { "type": "Column", "width": "160px", "items": [ { "type": "Container", "minHeight": "160px", "verticalContentAlignment": "center", "backgroundImage": { "url": "${ring3m}", "fillMode": "cover", "horizontalAlignment": "center", "verticalAlignment": "center" }, "items": [
              { "type": "Image", "url": "${icon3m}", "width": "48px", "height": "48px", "horizontalAlignment": "center", "altText": "Sleep" },
              { "type": "TextBlock", "text": "${value3}", "size": "default", "weight": "bolder", "horizontalAlignment": "center", "color": "light", "spacing": "none", "wrap": false },
              { "type": "TextBlock", "text": "${sleepNote}", "size": "small", "horizontalAlignment": "center", "color": "light", "spacing": "none", "wrap": false, "$when": "${sleepNote != \"\"}" }
            ] } ] }
          ]
        },
        {
          "type": "ColumnSet",
          "spacing": "none",
          "$when": "${mode == \"dial\" && $host.widgetSize == \"small\"}",
          "columns": [
            { "type": "Column", "width": "88px", "items": [ { "type": "Container", "minHeight": "88px", "verticalContentAlignment": "center", "backgroundImage": { "url": "${ring1}", "fillMode": "cover", "horizontalAlignment": "center", "verticalAlignment": "center" }, "items": [
              { "type": "Image", "url": "${icon1}", "width": "26px", "height": "26px", "horizontalAlignment": "center", "altText": "Recovery" },
              { "type": "TextBlock", "text": "${value1}", "size": "default", "weight": "bolder", "horizontalAlignment": "center", "color": "light", "spacing": "none", "wrap": false }
            ] } ] },
            { "type": "Column", "width": "stretch", "verticalContentAlignment": "center", "items": [
              { "type": "ColumnSet", "spacing": "none", "columns": [
                { "type": "Column", "width": "40px", "items": [ { "type": "Container", "minHeight": "40px", "verticalContentAlignment": "center", "backgroundImage": { "url": "${ring2}", "fillMode": "cover", "horizontalAlignment": "center", "verticalAlignment": "center" }, "items": [
                  { "type": "Image", "url": "${icon2}", "width": "14px", "height": "14px", "horizontalAlignment": "center", "altText": "Strain" }
                ] } ] },
                { "type": "Column", "width": "stretch", "verticalContentAlignment": "center", "items": [
                  { "type": "TextBlock", "text": "${value2}", "weight": "bolder", "spacing": "none", "wrap": false }
                ] }
              ] },
              { "type": "ColumnSet", "spacing": "small", "columns": [
                { "type": "Column", "width": "40px", "items": [ { "type": "Container", "minHeight": "40px", "verticalContentAlignment": "center", "backgroundImage": { "url": "${ring3}", "fillMode": "cover", "horizontalAlignment": "center", "verticalAlignment": "center" }, "items": [
                  { "type": "Image", "url": "${icon3}", "width": "14px", "height": "14px", "horizontalAlignment": "center", "altText": "Sleep" }
                ] } ] },
                { "type": "Column", "width": "stretch", "verticalContentAlignment": "center", "items": [
                  { "type": "TextBlock", "text": "${value3}", "weight": "bolder", "spacing": "none", "wrap": false }
                ] }
              ] }
            ] }
          ]
        },
        {
          "type": "Container",
          "spacing": "none",
          "minHeight": "28px",
          "verticalContentAlignment": "center",
          "$when": "${mode == \"pills\"}",
          "backgroundImage": { "url": "${ring1}", "fillMode": "cover", "horizontalAlignment": "center", "verticalAlignment": "center" },
          "items": [ { "type": "ColumnSet", "columns": [
            { "type": "Column", "width": "auto", "items": [ { "type": "Image", "url": "${icon1}", "width": "16px", "height": "16px", "altText": "Recovery" } ] },
            { "type": "Column", "width": "stretch" },
            { "type": "Column", "width": "auto", "items": [ { "type": "TextBlock", "text": "${value1}", "color": "light", "weight": "bolder", "horizontalAlignment": "right", "spacing": "none" } ] }
          ] } ]
        },
        {
          "type": "Container",
          "spacing": "small",
          "minHeight": "28px",
          "verticalContentAlignment": "center",
          "$when": "${mode == \"pills\"}",
          "backgroundImage": { "url": "${ring2}", "fillMode": "cover", "horizontalAlignment": "center", "verticalAlignment": "center" },
          "items": [ { "type": "ColumnSet", "columns": [
            { "type": "Column", "width": "auto", "items": [ { "type": "Image", "url": "${icon2}", "width": "16px", "height": "16px", "altText": "Strain" } ] },
            { "type": "Column", "width": "stretch" },
            { "type": "Column", "width": "auto", "items": [ { "type": "TextBlock", "text": "${value2}", "color": "light", "weight": "bolder", "horizontalAlignment": "right", "spacing": "none" } ] }
          ] } ]
        },
        {
          "type": "Container",
          "spacing": "small",
          "minHeight": "28px",
          "verticalContentAlignment": "center",
          "$when": "${mode == \"pills\"}",
          "backgroundImage": { "url": "${ring3}", "fillMode": "cover", "horizontalAlignment": "center", "verticalAlignment": "center" },
          "items": [ { "type": "ColumnSet", "columns": [
            { "type": "Column", "width": "auto", "items": [ { "type": "Image", "url": "${icon3}", "width": "16px", "height": "16px", "altText": "Sleep" } ] },
            { "type": "Column", "width": "stretch" },
            { "type": "Column", "width": "auto", "items": [ { "type": "TextBlock", "text": "${value3}", "color": "light", "weight": "bolder", "horizontalAlignment": "right", "spacing": "none" } ] }
          ] } ]
        },
        {
          "type": "ColumnSet",
          "spacing": "none",
          "$when": "${mode == \"steps\" && $host.widgetSize == \"small\"}",
          "columns": [
            { "type": "Column", "width": "stretch" },
            { "type": "Column", "width": "88px", "items": [ { "type": "Container", "minHeight": "88px", "verticalContentAlignment": "center", "backgroundImage": { "url": "${ring1}", "fillMode": "cover", "horizontalAlignment": "center", "verticalAlignment": "center" }, "items": [
              { "type": "Image", "url": "${icon1}", "width": "26px", "height": "26px", "horizontalAlignment": "center", "altText": "Steps" },
              { "type": "TextBlock", "text": "${value1}", "size": "small", "weight": "bolder", "horizontalAlignment": "center", "color": "light", "spacing": "none", "wrap": false }
            ] } ] },
            { "type": "Column", "width": "stretch" }
          ]
        },
        {
          "type": "ColumnSet",
          "spacing": "none",
          "$when": "${mode == \"steps\" && $host.widgetSize != \"small\"}",
          "columns": [
            { "type": "Column", "width": "stretch" },
            { "type": "Column", "width": "160px", "items": [ { "type": "Container", "minHeight": "160px", "verticalContentAlignment": "center", "backgroundImage": { "url": "${ring1m}", "fillMode": "cover", "horizontalAlignment": "center", "verticalAlignment": "center" }, "items": [
              { "type": "Image", "url": "${icon1m}", "width": "48px", "height": "48px", "horizontalAlignment": "center", "altText": "Steps" },
              { "type": "TextBlock", "text": "${value1}", "size": "default", "weight": "bolder", "horizontalAlignment": "center", "color": "light", "spacing": "none", "wrap": false }
            ] } ] },
            { "type": "Column", "width": "stretch" }
          ]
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
          { "type": "Action.Execute", "title": "Text", "verb": "style-text" },
          { "type": "Action.Execute", "title": "Steps", "verb": "style-steps" }
        ] },
        { "type": "TextBlock", "text": "${sleepEnded}", "wrap": true, "size": "small", "horizontalAlignment": "center", "spacing": "small", "isSubtle": true, "$when": "${sleepEnded != \"\" && mode != \"customize\" && mode != \"connect\"}" },
        { "type": "TextBlock", "text": "${updated}", "wrap": false, "size": "small", "horizontalAlignment": "center", "spacing": "none", "$when": "${mode != \"customize\"}" }
      ]
    }
    """;

    public static CardModel Connect(string message) =>
        Build("connect", message, "\u2014", "unknown", "", "", "", "", "", "Not updated yet", placeholder: true, customState: "");

    public static CardModel Customize() =>
        Build("customize", "Choose a look", "", "unknown", "", "", "", "", "", "", placeholder: false, customState: "customize");

    public static CardModel From(
        ShareDocument document,
        DateTimeOffset now,
        bool stale,
        bool signedOut,
        WidgetVisualStyle style = WidgetVisualStyle.Text,
        bool medium = false)
    {
        _ = medium;
        if (signedOut) return Connect("The WHOOP sign-in expired. Connect again in Strap Stats.");
        if (document.DemoMode)
            return FromMetrics(WhoopData.Demo, "Demo", document.WrittenAt, now, placeholder: false, style);
        if (document.Cache is null)
        {
            if (document.Tokens is null || document.ClientId.Length == 0 || document.ClientSecret.Length == 0)
                return Connect("Connect your account in Strap Stats on this PC.");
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
        var ended = Formatting.FormatSleepEnded(metrics.SleepEnd);
        var sleep = "Sleep " + Formatting.FormatPercent(metrics.SleepPerformance) + " \u00b7 " + Formatting.FormatSleep(metrics.SleepDurationMs);
        if (ended.Length > 0) sleep += " \u00b7 " + ended;
        var extra = "HRV " + Formatting.FormatWhole(metrics.HrvMs) + " ms \u00b7 RHR " + Formatting.FormatWhole(metrics.RestingHeartRate) + " bpm";
        var detail = "Resp. " + Formatting.FormatRespiratory(metrics.RespiratoryRate) + " rpm \u00b7 " + Formatting.FormatWhole(metrics.Calories) + " kcal";
        var updated = Formatting.FormatUpdated(updatedAt, now);
        var art = ArtModel.From(metrics, updated);
        if (style == WidgetVisualStyle.Text)
            return Build("text", "", recoveryText, zone, subtitle, strain, sleep, extra, detail, updated, placeholder, updatedAt ?? "", art, empty: true);
        var mode = style switch
        {
            WidgetVisualStyle.Pills => "pills",
            WidgetVisualStyle.Dial => "dial",
            WidgetVisualStyle.Steps => "steps",
            _ => "rings",
        };
        return Build(mode, "", recoveryText, zone, subtitle, strain, sleep, extra, detail, updated, placeholder, updatedAt ?? "", art, empty: false, style);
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
        ArtModel? art = null,
        bool empty = true,
        WidgetVisualStyle style = WidgetVisualStyle.Text)
    {
        var model = art ?? ArtModel.From(WhoopData.Demo, updated);
        string Uri(byte[] png) => empty ? "" : GaugeImage.DataUri(png);
        string Icon(string name, int size) => empty ? "" : GaugeImage.DataUri(GaugeImage.IconPng(name, size));
        var ringStyle = style is WidgetVisualStyle.Glass or WidgetVisualStyle.Steps ? WidgetVisualStyle.Glass : style;
        byte[] Ring(double progress, SKColor color, int size) =>
            empty ? [] : GaugeImage.RingPng(ringStyle, progress, color, size);
        byte[] Bar(double progress, SKColor color, int width, int height) =>
            empty ? [] : GaugeImage.PillPng(progress, color, width, height);
        var recoveryColor = GaugeImage.ColorForZone(model.Zone);
        string ring1, ring2, ring3, ring1m, ring2m, ring3m;
        if (style == WidgetVisualStyle.Pills && !empty)
        {
            ring1 = Uri(Bar(model.Recovery, recoveryColor, 280, 28));
            ring2 = Uri(Bar(model.Strain, GaugeImage.StrainPaint, 280, 28));
            ring3 = Uri(Bar(model.Sleep, GaugeImage.SleepPaint, 280, 28));
            ring1m = Uri(Bar(model.Recovery, recoveryColor, 600, 36));
            ring2m = Uri(Bar(model.Strain, GaugeImage.StrainPaint, 600, 36));
            ring3m = Uri(Bar(model.Sleep, GaugeImage.SleepPaint, 600, 36));
        }
        else if (style == WidgetVisualStyle.Dial && !empty)
        {
            ring1 = Uri(Ring(model.Recovery, recoveryColor, GaugeImage.SmallRing));
            ring2 = Uri(Ring(model.Strain, GaugeImage.StrainPaint, 40));
            ring3 = Uri(Ring(model.Sleep, GaugeImage.SleepPaint, 40));
            ring1m = Uri(Ring(model.Recovery, recoveryColor, GaugeImage.MediumRing));
            ring2m = Uri(Ring(model.Strain, GaugeImage.StrainPaint, 72));
            ring3m = Uri(Ring(model.Sleep, GaugeImage.SleepPaint, 72));
        }
        else if (style == WidgetVisualStyle.Steps && !empty)
        {
            ring1 = Uri(Ring(model.Steps, GaugeImage.StepsPaint, GaugeImage.SmallRing));
            ring2 = "";
            ring3 = "";
            ring1m = Uri(Ring(model.Steps, GaugeImage.StepsPaint, GaugeImage.MediumRing));
            ring2m = "";
            ring3m = "";
        }
        else
        {
            ring1 = Uri(Ring(model.Recovery, recoveryColor, GaugeImage.SmallRing));
            ring2 = Uri(Ring(model.Strain, GaugeImage.StrainPaint, GaugeImage.SmallRing));
            ring3 = Uri(Ring(model.Sleep, GaugeImage.SleepPaint, GaugeImage.SmallRing));
            ring1m = Uri(Ring(model.Recovery, recoveryColor, GaugeImage.MediumRing));
            ring2m = Uri(Ring(model.Strain, GaugeImage.StrainPaint, GaugeImage.MediumRing));
            ring3m = Uri(Ring(model.Sleep, GaugeImage.SleepPaint, GaugeImage.MediumRing));
        }
        var percent = (string value) => value == "\u2014" ? value : value + "%";
        var spoken = mode == "connect" || mode == "customize"
            ? message
            : mode == "steps"
                ? "Steps " + model.StepsValue + ". " + updated + "."
                : "Recovery " + model.RecoveryValue + " percent. Strain " + model.StrainValue + ". Sleep " + model.SleepValue + " percent, " + model.SleepCaption + ". " + (model.SleepEnded.Length > 0 ? model.SleepEnded + ". " : "") + updated + ".";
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
            ["sleepEnded"] = model.SleepEnded,
            ["value1"] = mode == "steps" ? model.StepsValue : percent(model.RecoveryValue),
            ["value2"] = model.StrainValue,
            ["value3"] = percent(model.SleepValue),
            ["sleepNote"] = model.SleepCaption is "SLEEP" or "\u2014" ? "" : model.SleepCaption,
            ["icon1"] = Icon(mode == "steps" ? "steps" : "recovery", GaugeImage.SmallIcon),
            ["icon2"] = Icon("strain", style == WidgetVisualStyle.Dial ? 14 : GaugeImage.SmallIcon),
            ["icon3"] = Icon("sleep", style == WidgetVisualStyle.Dial ? 14 : GaugeImage.SmallIcon),
            ["icon1m"] = Icon(mode == "steps" ? "steps" : "recovery", GaugeImage.MediumIcon),
            ["icon2m"] = Icon("strain", GaugeImage.MediumIcon),
            ["icon3m"] = Icon("sleep", GaugeImage.MediumIcon),
            ["ring1"] = ring1,
            ["ring2"] = ring2,
            ["ring3"] = ring3,
            ["ring1m"] = ring1m,
            ["ring2m"] = ring2m,
            ["ring3m"] = ring3m,
            ["speak"] = spoken,
        }, new JsonSerializerOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
        return new CardModel(Template, data, placeholder, customState);
    }
}
