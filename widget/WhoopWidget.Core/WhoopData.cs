using System.Globalization;
using System.Linq;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace WhoopWidget;

public static class WhoopData
{
    public const string TokenUrl = "https://api.prod.whoop.com/oauth/oauth2/token";
    public const string ApiBase = "https://api.prod.whoop.com/developer";
    public const string UserAgent = "WHOOPWidget/1.1";
    public const int RefreshSkewMs = 60_000;

    public static readonly Metrics Demo = new(
        null,
        78,
        12.4,
        91,
        (7 * 60 + 42) * 60 * 1000,
        64,
        49,
        14.8,
        2140,
        false,
        false,
        8432);

    public static async Task<RefreshOutcome> RefreshAsync(
        ShareDocument document,
        HttpClient http,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var strippedSecret = document.AuthMode == "hosted" && document.ClientSecret.Length > 0;
        if (strippedSecret) document = document with { ClientSecret = "" };
        if (document.DemoMode)
            return new RefreshOutcome(document, WidgetCard.From(document, now, stale: false, signedOut: false), strippedSecret);

        if (!CanRefresh(document))
            return new RefreshOutcome(document, WidgetCard.Connect("Connect your account in Strap Stats on this PC."), strippedSecret);

        var working = document;
        try
        {
            working = await EnsureAccessTokenAsync(working, http, now, force: false, cancellationToken).ConfigureAwait(false);
            Metrics metrics;
            try
            {
                metrics = await LoadMetricsAsync(http, working.Tokens!, retried: false, cancellationToken).ConfigureAwait(false);
            }
            catch (WhoopCallException ex) when (ex.RetryUnauthorized)
            {
                working = await EnsureAccessTokenAsync(working, http, now, force: true, cancellationToken).ConfigureAwait(false);
                metrics = await LoadMetricsAsync(http, working.Tokens!, retried: true, cancellationToken).ConfigureAwait(false);
            }
            var updatedAt = now.ToString("o", CultureInfo.InvariantCulture);
            working = working with
            {
                Cache = new CachedMetrics(updatedAt, metrics),
                WrittenAt = updatedAt,
            };
            return new RefreshOutcome(working, WidgetCard.From(working, now, stale: false, signedOut: false), true);
        }
        catch (WhoopCallException ex) when (ex.InvalidGrant)
        {
            var cleared = working with
            {
                Tokens = null,
                TokenGeneration = working.TokenGeneration + 1,
                WrittenAt = now.ToString("o", CultureInfo.InvariantCulture),
            };
            return new RefreshOutcome(cleared, WidgetCard.Connect("The WHOOP sign-in expired. Connect again in Strap Stats."), true, false, true);
        }
        catch (WhoopCallException)
        {
            var tokensChanged = !SameToken(document.Tokens, working.Tokens) || document.TokenGeneration != working.TokenGeneration;
            var card = working.Cache is null
                ? WidgetCard.Connect("Couldn't reach WHOOP. The numbers will show after the next update.")
                : WidgetCard.From(working, now, stale: true, signedOut: false);
            return new RefreshOutcome(working, card, tokensChanged || strippedSecret, working.Cache is not null, false);
        }
    }

    public static Metrics MapPayload(JsonElement? cycle, JsonElement? recovery, JsonElement? sleep, JsonElement? profile)
    {
        var cycleRecord = First(cycle);
        var recoveryRecord = First(recovery);
        var sleepRecord = SelectSleep(recovery, sleep);
        var cycleScore = Score(cycleRecord);
        var recoveryScore = Score(recoveryRecord);
        var sleepScore = Score(sleepRecord);
        JsonElement? stages = sleepScore is not null && sleepScore.Value.TryGetProperty("stage_summary", out var summary) && summary.ValueKind == JsonValueKind.Object
            ? summary
            : null;
        return new Metrics(
            profile is not null && profile.Value.ValueKind == JsonValueKind.Object ? CleanName(StringOf(profile.Value, "first_name")) : null,
            NumberOf(recoveryScore, "recovery_score"),
            NumberOf(cycleScore, "strain"),
            NumberOf(sleepScore, "sleep_performance_percentage"),
            SleepDuration(stages),
            NumberOf(recoveryScore, "hrv_rmssd_milli"),
            NumberOf(recoveryScore, "resting_heart_rate"),
            NumberOf(sleepScore, "respiratory_rate"),
            Formatting.KilojoulesToCalories(NumberOf(cycleScore, "kilojoule")),
            recoveryScore is not null && recoveryScore.Value.TryGetProperty("user_calibrating", out var calibrating) && calibrating.ValueKind == JsonValueKind.True,
            IsPending(cycleRecord) || IsPending(recoveryRecord) || IsPending(sleepRecord),
            IntOf(cycleRecord, "step_count"),
            IdOf(sleepRecord, "id"),
            TextOf(sleepRecord, "start"),
            TextOf(sleepRecord, "end"));
    }

    public static bool UsesWorker(ShareDocument document) =>
        document.AuthMode == "hosted" && IsWorkerOrigin(document.WorkerUrl);

    public static bool CanRefresh(ShareDocument document)
    {
        if (document.Tokens is null) return false;
        if (document.AuthMode == "hosted") return IsWorkerOrigin(document.WorkerUrl);
        return document.ClientId.Length > 0 && document.ClientSecret.Length > 0;
    }

    public static bool IsWorkerOrigin(string value)
    {
        if (string.IsNullOrWhiteSpace(value) || value.Length > 300) return false;
        if (!Uri.TryCreate(value.Trim(), UriKind.Absolute, out var uri)) return false;
        if (uri.Scheme != Uri.UriSchemeHttps) return false;
        if (!string.IsNullOrEmpty(uri.UserInfo)) return false;
        if (uri.Query.Length > 0 || uri.Fragment.Length > 0) return false;
        return uri.AbsolutePath is "/" or "";
    }

    private static async Task<ShareDocument> EnsureAccessTokenAsync(
        ShareDocument document,
        HttpClient http,
        DateTimeOffset now,
        bool force,
        CancellationToken cancellationToken)
    {
        var token = document.Tokens ?? throw new WhoopCallException(auth: true, invalidGrant: false, offline: false);
        var remaining = token.ExpiresAt - now.ToUnixTimeMilliseconds();
        if (!force && remaining > RefreshSkewMs) return document;
        Task<TokenSet> refreshedTask = UsesWorker(document)
            ? PostJsonAsync(http, document.WorkerUrl.TrimEnd('/') + "/refresh", new Dictionary<string, string>
            {
                ["refresh_token"] = token.RefreshToken,
            }, now, cancellationToken)
            : PostTokenAsync(http, new Dictionary<string, string>
            {
                ["grant_type"] = "refresh_token",
                ["refresh_token"] = token.RefreshToken,
                ["client_id"] = document.ClientId,
                ["client_secret"] = document.ClientSecret,
                ["scope"] = "offline",
            }, now, cancellationToken);
        var refreshed = await refreshedTask.ConfigureAwait(false);
        return document with
        {
            Tokens = refreshed,
            TokenGeneration = document.TokenGeneration + 1,
            WrittenAt = now.ToString("o", CultureInfo.InvariantCulture),
        };
    }

    private static async Task<Metrics> LoadMetricsAsync(HttpClient http, TokenSet token, bool retried, CancellationToken cancellationToken)
    {
        var cycle = GetJsonAsync(http, token, "/v2/cycle?limit=1", retried, cancellationToken);
        var recovery = GetJsonAsync(http, token, "/v2/recovery?limit=1", retried, cancellationToken);
        var profile = GetJsonOptionalAsync(http, token, retried, cancellationToken);
        await Task.WhenAll(cycle, recovery, profile).ConfigureAwait(false);
        var sleepId = RecoverySleepId(recovery.Result);
        var sleepPath = sleepId is null
            ? "/v2/activity/sleep?limit=25"
            : "/v2/activity/sleep/" + Uri.EscapeDataString(sleepId);
        var sleep = await GetJsonAsync(http, token, sleepPath, retried, cancellationToken).ConfigureAwait(false);
        return MapPayload(cycle.Result, recovery.Result, sleep, profile.Result);
    }

    private static async Task<JsonElement?> GetJsonOptionalAsync(HttpClient http, TokenSet token, bool retried, CancellationToken cancellationToken)
    {
        try
        {
            return await GetJsonAsync(http, token, "/v2/user/profile/basic", retried, cancellationToken).ConfigureAwait(false);
        }
        catch (WhoopCallException ex) when (!ex.Auth && !ex.RetryUnauthorized)
        {
            return null;
        }
    }

    private static async Task<JsonElement> GetJsonAsync(
        HttpClient http,
        TokenSet token,
        string path,
        bool retried,
        CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, ApiBase + path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token.AccessToken);
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        request.Headers.TryAddWithoutValidation("User-Agent", UserAgent);
        HttpResponseMessage response;
        try
        {
            response = await http.SendAsync(request, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            throw new WhoopCallException(auth: false, invalidGrant: false, offline: true);
        }
        using (response)
        {
            if (response.StatusCode == HttpStatusCode.Unauthorized && !retried)
                throw new WhoopCallException(auth: true, invalidGrant: false, offline: false, retryUnauthorized: true);
            if (response.StatusCode == HttpStatusCode.Unauthorized)
                throw new WhoopCallException(auth: true, invalidGrant: false, offline: false);
            if (!response.IsSuccessStatusCode)
                throw new WhoopCallException(auth: response.StatusCode == HttpStatusCode.Forbidden, invalidGrant: false, offline: false);
            try
            {
                await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken).ConfigureAwait(false);
                using var parsed = await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken).ConfigureAwait(false);
                return parsed.RootElement.Clone();
            }
            catch (JsonException)
            {
                throw new WhoopCallException(auth: false, invalidGrant: false, offline: false);
            }
        }
    }

    private static Task<TokenSet> PostJsonAsync(
        HttpClient http,
        string url,
        Dictionary<string, string> body,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json"),
        };
        return SendTokenAsync(http, request, now, cancellationToken);
    }

    private static Task<TokenSet> PostTokenAsync(
        HttpClient http,
        Dictionary<string, string> body,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, TokenUrl)
        {
            Content = new FormUrlEncodedContent(body),
        };
        return SendTokenAsync(http, request, now, cancellationToken);
    }

    private static async Task<TokenSet> SendTokenAsync(
        HttpClient http,
        HttpRequestMessage request,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        using (request)
        {
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        request.Headers.TryAddWithoutValidation("User-Agent", UserAgent);
        HttpResponseMessage response;
        try
        {
            response = await http.SendAsync(request, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            throw new WhoopCallException(auth: false, invalidGrant: false, offline: true);
        }
        using (response)
        {
            var text = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
            JsonDocument? parsed = null;
            try
            {
                if (text.Length > 0) parsed = JsonDocument.Parse(text);
            }
            catch (JsonException)
            {
                parsed = null;
            }
            using (parsed)
            {
                if (!response.IsSuccessStatusCode)
                {
                    var code = parsed is not null && parsed.RootElement.TryGetProperty("error", out var error) && error.ValueKind == JsonValueKind.String
                        ? error.GetString()
                        : "";
                    throw new WhoopCallException(auth: true, invalidGrant: code == "invalid_grant", offline: false);
                }
                if (parsed is null) throw new WhoopCallException(auth: true, invalidGrant: false, offline: false);
                return ReadTokenResponse(parsed.RootElement, now);
            }
        }
        }
    }

    private static TokenSet ReadTokenResponse(JsonElement body, DateTimeOffset now)
    {
        var access = body.TryGetProperty("access_token", out var accessValue) && accessValue.ValueKind == JsonValueKind.String ? accessValue.GetString() : null;
        var refresh = body.TryGetProperty("refresh_token", out var refreshValue) && refreshValue.ValueKind == JsonValueKind.String ? refreshValue.GetString() : null;
        double expiresIn = double.NaN;
        if (body.TryGetProperty("expires_in", out var expires))
        {
            if (expires.ValueKind == JsonValueKind.Number) expiresIn = expires.GetDouble();
            else if (expires.ValueKind == JsonValueKind.String && double.TryParse(expires.GetString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var parsed))
                expiresIn = parsed;
        }
        if (access is null || refresh is null || access.Length is < 1 or > 8192 || refresh.Length is < 1 or > 8192 || !double.IsFinite(expiresIn) || expiresIn <= 0)
            throw new WhoopCallException(auth: true, invalidGrant: false, offline: false);
        var scope = body.TryGetProperty("scope", out var scopeValue) && scopeValue.ValueKind == JsonValueKind.String ? scopeValue.GetString() ?? "" : "";
        var type = body.TryGetProperty("token_type", out var typeValue) && typeValue.ValueKind == JsonValueKind.String ? typeValue.GetString() ?? "bearer" : "bearer";
        return new TokenSet(access, refresh, now.ToUnixTimeMilliseconds() + (long)(expiresIn * 1000), scope, type);
    }

    private static bool SameToken(TokenSet? left, TokenSet? right) =>
        left?.RefreshToken == right?.RefreshToken && left?.AccessToken == right?.AccessToken && left?.ExpiresAt == right?.ExpiresAt;

    private static JsonElement? First(JsonElement? payload)
    {
        var records = Page(payload);
        return records.Count == 0 ? null : records[0];
    }

    private static string? RecoverySleepId(JsonElement? payload)
    {
        var record = First(payload);
        return IdOf(record, "sleep_id");
    }

    private static JsonElement? SelectSleep(JsonElement? recoveryPayload, JsonElement? sleepPayload)
    {
        var wanted = RecoverySleepId(recoveryPayload);
        var records = Page(sleepPayload).OrderByDescending(Stamp).ToList();
        if (wanted is not null)
        {
            foreach (var record in records)
            {
                if (IdOf(record, "id") == wanted) return record;
            }
        }
        foreach (var record in records)
        {
            if (record.TryGetProperty("nap", out var nap) && nap.ValueKind == JsonValueKind.True) continue;
            if (!record.TryGetProperty("score_state", out var state) || state.ValueKind != JsonValueKind.String) continue;
            var scoreState = state.GetString();
            if (scoreState == "UNSCORABLE") continue;
            if (scoreState is "PENDING_SCORE" or "SCORED") return record;
        }
        return null;
    }

    private static long Stamp(JsonElement record)
    {
        if (DateTimeOffset.TryParse(TextOf(record, "end"), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var end))
            return end.ToUnixTimeMilliseconds();
        if (DateTimeOffset.TryParse(TextOf(record, "start"), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var start))
            return start.ToUnixTimeMilliseconds();
        return 0;
    }

    private static List<JsonElement> Page(JsonElement? payload)
    {
        if (payload is null || payload.Value.ValueKind != JsonValueKind.Object) return [];
        var root = payload.Value;
        if (root.TryGetProperty("records", out var records) && records.ValueKind == JsonValueKind.Array)
            return records.EnumerateArray().Where(item => item.ValueKind == JsonValueKind.Object).Take(25).ToList();
        if (root.TryGetProperty("score_state", out _) || root.TryGetProperty("cycle_id", out _)) return [root];
        if (root.TryGetProperty("id", out _) && (root.TryGetProperty("start", out _) || root.TryGetProperty("end", out _) || root.TryGetProperty("nap", out _)))
            return [root];
        return [];
    }

    private static JsonElement? Score(JsonElement? record)
    {
        if (record is null || !record.Value.TryGetProperty("score", out var score) || score.ValueKind != JsonValueKind.Object) return null;
        return score;
    }

    private static bool IsPending(JsonElement? record) =>
        record is not null && record.Value.TryGetProperty("score_state", out var state) && state.ValueKind == JsonValueKind.String && state.GetString() == "PENDING_SCORE";

    private static double? SleepDuration(JsonElement? summary)
    {
        if (summary is null) return null;
        var light = NumberOf(summary, "total_light_sleep_time_milli");
        var slow = NumberOf(summary, "total_slow_wave_sleep_time_milli");
        var rem = NumberOf(summary, "total_rem_sleep_time_milli");
        if (light is null || slow is null || rem is null) return null;
        var total = light.Value + slow.Value + rem.Value;
        return total >= 0 ? total : null;
    }

    private static double? NumberOf(JsonElement? element, string name)
    {
        if (element is null || !element.Value.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.Number) return null;
        var number = value.GetDouble();
        return double.IsFinite(number) ? number : null;
    }

    private static int? IntOf(JsonElement? element, string name)
    {
        var number = NumberOf(element, name);
        if (number is null || number < 0 || number > 1_000_000) return null;
        return (int)Math.Round(number.Value);
    }

    private static string? StringOf(JsonElement element, string name)
    {
        if (!element.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.String) return null;
        return value.GetString();
    }

    private static string? TextOf(JsonElement? element, string name)
    {
        if (element is null) return null;
        var text = StringOf(element.Value, name);
        return string.IsNullOrWhiteSpace(text) ? null : text;
    }

    private static string? IdOf(JsonElement? element, string name)
    {
        if (element is null || !element.Value.TryGetProperty(name, out var value)) return null;
        if (value.ValueKind == JsonValueKind.String)
        {
            var text = value.GetString();
            return string.IsNullOrWhiteSpace(text) ? null : text.Trim();
        }
        if (value.ValueKind == JsonValueKind.Number && value.TryGetInt64(out var number))
            return number.ToString(CultureInfo.InvariantCulture);
        return null;
    }

    private static string? CleanName(string? value)
    {
        if (string.IsNullOrEmpty(value)) return null;
        var builder = new StringBuilder(value.Length);
        var pendingSpace = false;
        foreach (var ch in value)
        {
            if (ch < 32 || ch == 127)
            {
                pendingSpace = builder.Length > 0;
                continue;
            }
            if (char.IsWhiteSpace(ch))
            {
                pendingSpace = builder.Length > 0;
                continue;
            }
            if (pendingSpace) builder.Append(' ');
            pendingSpace = false;
            builder.Append(ch);
            if (builder.Length >= 40) break;
        }
        var cleaned = builder.ToString().Trim();
        return cleaned.Length == 0 ? null : cleaned;
    }
}

public sealed record RefreshOutcome(ShareDocument Document, CardModel Card, bool WriteBack, bool Stale = false, bool SignedOut = false);

public sealed class WhoopCallException : Exception
{
    public WhoopCallException(bool auth, bool invalidGrant, bool offline, bool retryUnauthorized = false)
    {
        Auth = auth;
        InvalidGrant = invalidGrant;
        Offline = offline;
        RetryUnauthorized = retryUnauthorized;
    }

    public bool Auth { get; }
    public bool InvalidGrant { get; }
    public bool Offline { get; }
    public bool RetryUnauthorized { get; }
}
