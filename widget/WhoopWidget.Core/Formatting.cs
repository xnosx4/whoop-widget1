using System.Globalization;

namespace WhoopWidget;

public static class Formatting
{
    public const double StrainMax = 21;

    public static int? RoundRecovery(double? score)
    {
        if (score is null || !double.IsFinite(score.Value)) return null;
        var rounded = (int)Math.Round(score.Value, MidpointRounding.AwayFromZero);
        return Math.Max(0, Math.Min(100, rounded));
    }

    public static string RecoveryZone(double? score)
    {
        var rounded = RoundRecovery(score);
        if (rounded is null) return "unknown";
        if (rounded >= 67) return "green";
        if (rounded >= 34) return "yellow";
        return "red";
    }

    public static string FormatStrain(double? value)
    {
        var clamped = ClampStrain(value);
        if (clamped is null) return "\u2014";
        var rounded = Math.Round(clamped.Value * 10, MidpointRounding.AwayFromZero) / 10;
        return rounded.ToString("0.0", CultureInfo.InvariantCulture);
    }

    public static string FormatSleepEnded(string? iso)
    {
        if (string.IsNullOrWhiteSpace(iso)) return "";
        if (!DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var parsed))
            return "";
        var local = parsed.ToLocalTime();
        var clock = local.ToString("h:mm tt", CultureInfo.InvariantCulture);
        if (local.Date == DateTimeOffset.Now.Date) return "ended " + clock;
        return "ended " + local.ToString("MMM d", CultureInfo.InvariantCulture) + ", " + clock;
    }

    public static string FormatSleep(double? ms)
    {
        if (ms is null || !double.IsFinite(ms.Value) || ms < 0) return "\u2014";
        var totalMinutes = (int)Math.Round(ms.Value / 60_000d, MidpointRounding.AwayFromZero);
        var hours = totalMinutes / 60;
        var minutes = totalMinutes % 60;
        return hours.ToString(CultureInfo.InvariantCulture) + "h " + minutes.ToString("00", CultureInfo.InvariantCulture) + "m";
    }

    public static string FormatPercent(double? value)
    {
        if (value is null || !double.IsFinite(value.Value)) return "\u2014";
        var rounded = (int)Math.Round(value.Value, MidpointRounding.AwayFromZero);
        return Math.Max(0, Math.Min(100, rounded)).ToString(CultureInfo.InvariantCulture) + "%";
    }

    public static string FormatWhole(double? value)
    {
        if (value is null || !double.IsFinite(value.Value)) return "\u2014";
        return ((int)Math.Round(value.Value, MidpointRounding.AwayFromZero)).ToString(CultureInfo.InvariantCulture);
    }

    public static string FormatRespiratory(double? value)
    {
        if (value is null || !double.IsFinite(value.Value)) return "\u2014";
        var rounded = Math.Round(value.Value * 10, MidpointRounding.AwayFromZero) / 10;
        return rounded.ToString("0.0", CultureInfo.InvariantCulture);
    }

    public static string FormatUpdated(string? iso, DateTimeOffset now)
    {
        if (string.IsNullOrEmpty(iso) || !DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var then))
            return "Not updated yet";
        var delta = (now - then).TotalMilliseconds;
        if (delta < 10_000) return "Updated just now";
        var seconds = (int)Math.Floor(delta / 1000);
        if (seconds < 60) return "Updated " + seconds.ToString(CultureInfo.InvariantCulture) + "s ago";
        var minutes = seconds / 60;
        if (minutes < 60) return "Updated " + minutes.ToString(CultureInfo.InvariantCulture) + "m ago";
        var hours = minutes / 60;
        if (hours < 24) return "Updated " + hours.ToString(CultureInfo.InvariantCulture) + "h ago";
        return "Updated " + iso[..Math.Min(10, iso.Length)];
    }

    public static double? KilojoulesToCalories(double? kilojoules)
    {
        if (kilojoules is null || !double.IsFinite(kilojoules.Value) || kilojoules < 0) return null;
        return (int)Math.Round(kilojoules.Value / 4.184, MidpointRounding.AwayFromZero);
    }

    private static double? ClampStrain(double? value)
    {
        if (value is null || !double.IsFinite(value.Value)) return null;
        return Math.Max(0, Math.Min(StrainMax, value.Value));
    }
}
