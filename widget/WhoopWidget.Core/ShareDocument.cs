using System.Globalization;
using System.Text;
using System.Text.Json;

namespace WhoopWidget;

public sealed record TokenSet(string AccessToken, string RefreshToken, long ExpiresAt, string Scope, string TokenType);

public sealed record Metrics(
    string? ProfileName,
    double? Recovery,
    double? Strain,
    double? SleepPerformance,
    double? SleepDurationMs,
    double? HrvMs,
    double? RestingHeartRate,
    double? RespiratoryRate,
    double? Calories,
    bool Calibrating,
    bool Pending,
    int? Steps = null,
    string? SleepId = null,
    string? SleepStart = null,
    string? SleepEnd = null);

public sealed record CachedMetrics(string UpdatedAt, Metrics Metrics);

/// <summary>
/// JSON shape shared with src/shared/widget-share.ts. Both the desktop app and this provider read it.
/// </summary>
public sealed record ShareDocument(
    int Version,
    string WrittenAt,
    int TokenGeneration,
    string ClientId,
    string ClientSecret,
    bool DemoMode,
    int RefreshIntervalMinutes,
    TokenSet? Tokens,
    CachedMetrics? Cache,
    string AuthMode = "own",
    string WorkerUrl = "")
{
    public const int LockStaleMs = 120_000;

    public static ShareDocument Empty(DateTimeOffset now) => new(
        1,
        now.ToString("o", CultureInfo.InvariantCulture),
        0,
        "",
        "",
        true,
        15,
        null,
        null,
        "hosted",
        "");

    public static int NormalizeInterval(int minutes) => minutes is 5 or 15 or 30 or 60 ? minutes : 15;
}

public interface IShareProtector
{
    byte[] Protect(byte[] plain);
    byte[] Unprotect(byte[] cipher);
}

public static class ShareCodec
{
    public static byte[] Encode(byte[] protectedPayload)
    {
        var output = new byte[5 + protectedPayload.Length];
        Encoding.ASCII.GetBytes("WWSH").CopyTo(output, 0);
        output[4] = 1;
        protectedPayload.CopyTo(output, 5);
        return output;
    }

    public static byte[]? Decode(ReadOnlySpan<byte> blob)
    {
        if (blob.Length < 5) return null;
        if (blob[0] != (byte)'W' || blob[1] != (byte)'W' || blob[2] != (byte)'S' || blob[3] != (byte)'H') return null;
        if (blob[4] != 1) return null;
        return blob[5..].ToArray();
    }

    public static string Serialize(ShareDocument doc)
    {
        using var stream = new MemoryStream();
        using (var writer = new Utf8JsonWriter(stream))
        {
            writer.WriteStartObject();
            writer.WriteNumber("version", 1);
            writer.WriteString("writtenAt", doc.WrittenAt);
            writer.WriteNumber("tokenGeneration", doc.TokenGeneration);
            writer.WriteString("clientId", doc.ClientId);
            writer.WriteString("clientSecret", doc.AuthMode == "hosted" ? "" : doc.ClientSecret);
            writer.WriteString("authMode", doc.AuthMode == "hosted" ? "hosted" : "own");
            writer.WriteString("workerUrl", doc.AuthMode == "hosted" ? doc.WorkerUrl : "");
            writer.WriteBoolean("demoMode", doc.DemoMode);
            writer.WriteNumber("refreshIntervalMinutes", doc.RefreshIntervalMinutes);
            if (doc.Tokens is null) writer.WriteNull("tokens");
            else WriteToken(writer, doc.Tokens);
            if (doc.Cache is null) writer.WriteNull("cache");
            else WriteCache(writer, doc.Cache);
            writer.WriteEndObject();
        }
        return Encoding.UTF8.GetString(stream.ToArray());
    }

    public static ShareDocument? Parse(string json)
    {
        try
        {
            using var document = JsonDocument.Parse(json);
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return null;
            if (!root.TryGetProperty("version", out var version) || version.ValueKind != JsonValueKind.Number || version.GetInt32() != 1)
                return null;
            if (!root.TryGetProperty("writtenAt", out var written) || written.ValueKind != JsonValueKind.String)
                return null;
            var writtenAt = written.GetString() ?? "";
            if (!DateTimeOffset.TryParse(writtenAt, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out _))
                return null;
            if (!root.TryGetProperty("tokenGeneration", out var generation) || generation.ValueKind != JsonValueKind.Number || !generation.TryGetInt32(out var generationValue) || generationValue < 0)
                return null;
            var clientId = ReadString(root, "clientId") ?? "";
            var clientSecret = root.TryGetProperty("clientSecret", out var secret) && secret.ValueKind == JsonValueKind.String
                ? secret.GetString() ?? ""
                : "";
            if (clientId.Length > 200 || clientSecret.Length > 500) return null;
            var workerUrl = ReadWorkerUrl(root);
            var authMode = ReadAuthMode(root, clientSecret, workerUrl);
            if (authMode == "hosted") clientSecret = "";
            else workerUrl = "";
            var interval = 15;
            if (root.TryGetProperty("refreshIntervalMinutes", out var intervalValue) && intervalValue.ValueKind == JsonValueKind.Number && intervalValue.TryGetInt32(out var parsedInterval))
                interval = ShareDocument.NormalizeInterval(parsedInterval);
            TokenSet? tokens = null;
            if (root.TryGetProperty("tokens", out var tokenElement) && tokenElement.ValueKind != JsonValueKind.Null)
            {
                tokens = ReadToken(tokenElement);
                if (tokens is null) return null;
            }
            CachedMetrics? cache = null;
            if (root.TryGetProperty("cache", out var cacheElement) && cacheElement.ValueKind != JsonValueKind.Null)
            {
                cache = ReadCache(cacheElement);
                if (cache is null) return null;
            }
            var demo = root.TryGetProperty("demoMode", out var demoValue) && demoValue.ValueKind == JsonValueKind.True;
            return new ShareDocument(1, writtenAt, generationValue, clientId.Trim(), clientSecret, demo, interval, tokens, cache, authMode, workerUrl);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static void WriteToken(Utf8JsonWriter writer, TokenSet token)
    {
        writer.WritePropertyName("tokens");
        writer.WriteStartObject();
        writer.WriteString("accessToken", token.AccessToken);
        writer.WriteString("refreshToken", token.RefreshToken);
        writer.WriteNumber("expiresAt", token.ExpiresAt);
        writer.WriteString("scope", token.Scope);
        writer.WriteString("tokenType", token.TokenType);
        writer.WriteEndObject();
    }

    private static void WriteCache(Utf8JsonWriter writer, CachedMetrics cache)
    {
        writer.WritePropertyName("cache");
        writer.WriteStartObject();
        writer.WriteString("updatedAt", cache.UpdatedAt);
        writer.WritePropertyName("metrics");
        WriteMetrics(writer, cache.Metrics);
        writer.WriteEndObject();
    }

    private static void WriteMetrics(Utf8JsonWriter writer, Metrics metrics)
    {
        writer.WriteStartObject();
        WriteNullableString(writer, "profileName", metrics.ProfileName);
        WriteNullableNumber(writer, "recovery", metrics.Recovery);
        WriteNullableNumber(writer, "strain", metrics.Strain);
        WriteNullableNumber(writer, "sleepPerformance", metrics.SleepPerformance);
        WriteNullableNumber(writer, "sleepDurationMs", metrics.SleepDurationMs);
        WriteNullableNumber(writer, "hrvMs", metrics.HrvMs);
        WriteNullableNumber(writer, "restingHeartRate", metrics.RestingHeartRate);
        WriteNullableNumber(writer, "respiratoryRate", metrics.RespiratoryRate);
        WriteNullableNumber(writer, "calories", metrics.Calories);
        writer.WriteBoolean("calibrating", metrics.Calibrating);
        writer.WriteBoolean("pending", metrics.Pending);
        if (metrics.Steps is null) writer.WriteNull("steps");
        else writer.WriteNumber("steps", metrics.Steps.Value);
        WriteNullableString(writer, "sleepId", metrics.SleepId);
        WriteNullableString(writer, "sleepStart", metrics.SleepStart);
        WriteNullableString(writer, "sleepEnd", metrics.SleepEnd);
        writer.WriteEndObject();
    }

    private static void WriteNullableString(Utf8JsonWriter writer, string name, string? value)
    {
        if (value is null) writer.WriteNull(name);
        else writer.WriteString(name, value);
    }

    private static void WriteNullableNumber(Utf8JsonWriter writer, string name, double? value)
    {
        if (value is null) writer.WriteNull(name);
        else writer.WriteNumber(name, value.Value);
    }

    private static string ReadWorkerUrl(JsonElement root)
    {
        var text = ReadString(root, "workerUrl");
        if (text is null) return "";
        text = text.Trim();
        if (text.Length is < 12 or > 300) return "";
        if (!Uri.TryCreate(text, UriKind.Absolute, out var uri)) return "";
        if (uri.Scheme != Uri.UriSchemeHttps) return "";
        if (!string.IsNullOrEmpty(uri.UserInfo)) return "";
        if (uri.Query.Length > 0 || uri.Fragment.Length > 0) return "";
        if (uri.AbsolutePath is not "/" and not "") return "";
        return uri.GetLeftPart(UriPartial.Authority);
    }

    private static string ReadAuthMode(JsonElement root, string clientSecret, string workerUrl)
    {
        var raw = ReadString(root, "authMode");
        if (raw is "hosted" or "own") return raw;
        if (clientSecret.Length > 0) return "own";
        if (workerUrl.Length > 0) return "hosted";
        return "own";
    }

    private static TokenSet? ReadToken(JsonElement element)
    {
        if (element.ValueKind != JsonValueKind.Object) return null;
        var access = ReadString(element, "accessToken");
        var refresh = ReadString(element, "refreshToken");
        if (access is null || refresh is null || access.Length is < 1 or > 8192 || refresh.Length is < 1 or > 8192)
            return null;
        if (!element.TryGetProperty("expiresAt", out var expires) || expires.ValueKind != JsonValueKind.Number || !expires.TryGetInt64(out var expiresAt))
            return null;
        return new TokenSet(access, refresh, expiresAt, ReadString(element, "scope") ?? "", ReadString(element, "tokenType") ?? "bearer");
    }

    private static CachedMetrics? ReadCache(JsonElement element)
    {
        if (element.ValueKind != JsonValueKind.Object) return null;
        var updatedAt = ReadString(element, "updatedAt");
        if (updatedAt is null || !DateTimeOffset.TryParse(updatedAt, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out _))
            return null;
        if (!element.TryGetProperty("metrics", out var metricsElement)) return null;
        var metrics = ReadMetrics(metricsElement);
        return metrics is null ? null : new CachedMetrics(updatedAt, metrics);
    }

    private static Metrics? ReadMetrics(JsonElement element)
    {
        if (element.ValueKind != JsonValueKind.Object) return null;
        return new Metrics(
            CleanName(ReadString(element, "profileName")),
            ReadDouble(element, "recovery"),
            ReadDouble(element, "strain"),
            ReadDouble(element, "sleepPerformance"),
            ReadDouble(element, "sleepDurationMs"),
            ReadDouble(element, "hrvMs"),
            ReadDouble(element, "restingHeartRate"),
            ReadDouble(element, "respiratoryRate"),
            ReadDouble(element, "calories"),
            element.TryGetProperty("calibrating", out var calibrating) && calibrating.ValueKind == JsonValueKind.True,
            element.TryGetProperty("pending", out var pending) && pending.ValueKind == JsonValueKind.True,
            ReadInt(element, "steps"),
            ReadString(element, "sleepId"),
            ReadString(element, "sleepStart"),
            ReadString(element, "sleepEnd"));
    }

    private static string? ReadString(JsonElement element, string name)
    {
        if (!element.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.String) return null;
        var text = value.GetString();
        return string.IsNullOrEmpty(text) ? null : text;
    }

    private static double? ReadDouble(JsonElement element, string name)
    {
        if (!element.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.Number) return null;
        var number = value.GetDouble();
        return double.IsFinite(number) ? number : null;
    }

    private static int? ReadInt(JsonElement element, string name)
    {
        if (!element.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.Number || !value.TryGetDouble(out var number))
            return null;
        if (!double.IsFinite(number) || number < 0 || number > 1_000_000) return null;
        return (int)Math.Round(number);
    }

    private static string? CleanName(string? value)
    {
        if (value is null) return null;
        var cleaned = string.Join(" ", value.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        return cleaned.Length == 0 ? null : cleaned;
    }
}
