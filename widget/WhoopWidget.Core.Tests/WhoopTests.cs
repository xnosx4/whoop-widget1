using System.Net;
using System.Text;
using System.Text.Json;
using Xunit;

namespace WhoopWidget.Tests;

public sealed class PrefixProtector : IShareProtector
{
    public byte[] Protect(byte[] plain)
    {
        var output = new byte[plain.Length + 1];
        output[0] = 1;
        plain.CopyTo(output, 1);
        return output;
    }

    public byte[] Unprotect(byte[] cipher)
    {
        if (cipher.Length == 0 || cipher[0] != 1) throw new InvalidOperationException("bad share");
        return cipher[1..];
    }
}

public class ShareTests
{
    [Fact]
    public void Header_matches_the_desktop_blob()
    {
        var encoded = ShareCodec.Encode([9, 8, 7]);
        Assert.Equal(Encoding.ASCII.GetBytes("WWSH"), encoded[..4]);
        Assert.Equal(1, encoded[4]);
        Assert.Equal(new byte[] { 9, 8, 7 }, ShareCodec.Decode(encoded));
    }

    [Fact]
    public async Task Round_trip_keeps_tokens_and_cache()
    {
        var now = DateTimeOffset.Parse("2026-04-02T12:00:00.000Z");
        var doc = new ShareDocument(
            1,
            "2026-04-02T12:00:00.000Z",
            4,
            "client-id",
            "super-secret-value",
            false,
            15,
            new TokenSet("access", "refresh", 1_700_000_000_000, "offline", "bearer"),
            new CachedMetrics("2026-04-02T11:00:00.000Z", WhoopData.Demo with { Recovery = 44, ProfileName = "Jo hn" }));
        var parsed = ShareCodec.Parse(ShareCodec.Serialize(doc));
        Assert.NotNull(parsed);
        Assert.Equal("refresh", parsed!.Tokens!.RefreshToken);
        Assert.Equal("super-secret-value", parsed.ClientSecret);
        Assert.Equal(44, parsed.Cache!.Metrics.Recovery);
        Assert.Equal("Jo hn", parsed.Cache.Metrics.ProfileName);
        Assert.False(parsed.DemoMode);
        Assert.Equal("own", parsed.AuthMode);
        Assert.Equal("", parsed.WorkerUrl);

        var dir = Path.Combine(Path.GetTempPath(), "whoop-share-" + Guid.NewGuid().ToString("N"));
        var store = new ShareStore(dir, new PrefixProtector());
        await store.ExclusiveAsync(async () =>
        {
            store.WriteUnlocked(doc);
            var loaded = store.ReadUnlocked();
            Assert.Equal(4, loaded!.TokenGeneration);
            await Task.CompletedTask;
            return 0;
        });
        _ = now;
    }

    [Fact]
    public async Task Lock_serializes_two_callers()
    {
        var dir = Path.Combine(Path.GetTempPath(), "whoop-lock-" + Guid.NewGuid().ToString("N"));
        var store = new ShareStore(dir, new PrefixProtector());
        var inside = 0;
        var max = 0;
        async Task Hold()
        {
            await store.ExclusiveAsync(async () =>
            {
                inside++;
                max = Math.Max(max, inside);
                await Task.Delay(40);
                inside--;
                return 0;
            });
        }
        await Task.WhenAll(Hold(), Hold());
        Assert.Equal(1, max);
    }

    [Fact]
    public void Old_share_with_a_secret_stays_on_the_owner_app()
    {
        var parsed = ShareCodec.Parse("""
            {"version":1,"writtenAt":"2026-04-02T12:00:00.000Z","tokenGeneration":2,"clientId":"client-id","clientSecret":"super-secret-value","demoMode":false,"refreshIntervalMinutes":15,"tokens":null,"cache":null}
            """);
        Assert.NotNull(parsed);
        Assert.Equal("own", parsed!.AuthMode);
        Assert.Equal("super-secret-value", parsed.ClientSecret);
        Assert.Equal("", parsed.WorkerUrl);
    }

    [Fact]
    public void Hosted_share_never_keeps_a_client_secret()
    {
        var parsed = ShareCodec.Parse("""
            {"version":1,"writtenAt":"2026-04-02T12:00:00.000Z","tokenGeneration":2,"clientId":"public-id","clientSecret":"super-secret-value","authMode":"hosted","workerUrl":"https://oauth.example.test","demoMode":false,"refreshIntervalMinutes":15,"tokens":null,"cache":null}
            """);
        Assert.NotNull(parsed);
        Assert.Equal("hosted", parsed!.AuthMode);
        Assert.Equal("", parsed.ClientSecret);
        Assert.Equal("https://oauth.example.test", parsed.WorkerUrl);
        var serialized = ShareCodec.Serialize(parsed);
        Assert.DoesNotContain("super-secret-value", serialized);
        Assert.Equal("", ShareCodec.Parse(serialized)!.ClientSecret);
    }
}

public class CardTests
{
    [Fact]
    public void Small_card_uses_recovery_strain_sleep_and_updated()
    {
        var now = DateTimeOffset.Parse("2026-04-02T15:00:00.000Z");
        var doc = ShareDocument.Empty(now) with
        {
            DemoMode = false,
            Tokens = new TokenSet("a", "r", now.ToUnixTimeMilliseconds() + 60_000, "offline", "bearer"),
            ClientId = "client",
            ClientSecret = "secret",
            Cache = new CachedMetrics("2026-04-02T12:00:00.000Z", WhoopData.Demo),
        };
        var card = WidgetCard.From(doc, now, stale: true, signedOut: false);
        Assert.Contains("\"small\"", WidgetCard.Template, StringComparison.Ordinal);
        Assert.Contains("78%", card.DataJson, StringComparison.Ordinal);
        Assert.Contains("Strain 12.4", card.DataJson, StringComparison.Ordinal);
        Assert.Contains("Sleep 91% · 7h 42m", card.DataJson, StringComparison.Ordinal);
        Assert.Contains("Saved", card.DataJson, StringComparison.Ordinal);
        Assert.Contains("Updated 3h ago", card.DataJson, StringComparison.Ordinal);
        Assert.False(card.Placeholder);
    }

    [Fact]
    public void Demo_card_matches_the_desktop_sample_day()
    {
        var now = DateTimeOffset.Parse("2026-04-02T15:00:00.000Z");
        var card = WidgetCard.From(ShareDocument.Empty(now), now, stale: false, signedOut: false);
        Assert.Contains("78%", card.DataJson, StringComparison.Ordinal);
        Assert.Contains("Demo", card.DataJson, StringComparison.Ordinal);
        Assert.Equal("green", Formatting.RecoveryZone(66.6));
        Assert.Equal("red", Formatting.RecoveryZone(33.4));
        Assert.Equal("7h 42m", Formatting.FormatSleep(WhoopData.Demo.SleepDurationMs));
    }

    [Fact]
    public void Glossy_card_embeds_a_png_and_leaves_the_profile_name_out()
    {
        var now = DateTimeOffset.Parse("2026-04-02T15:00:00.000Z");
        var metrics = WhoopData.Demo with { Recovery = 18, Strain = 5.6, SleepPerformance = 51, ProfileName = "Not Shown" };
        var doc = ShareDocument.Empty(now) with
        {
            DemoMode = false,
            Tokens = new TokenSet("a", "r", now.ToUnixTimeMilliseconds() + 60_000, "offline", "bearer"),
            ClientId = "client",
            ClientSecret = "secret",
            Cache = new CachedMetrics(now.ToString("o"), metrics),
        };
        var card = WidgetCard.From(doc, now, stale: false, signedOut: false, WidgetVisualStyle.Glossy);
        Assert.Contains("data:image/png;base64,", card.DataJson, StringComparison.Ordinal);
        Assert.DoesNotContain("Not Shown", card.DataJson, StringComparison.Ordinal);
        Assert.Contains("style-glossy", WidgetCard.Template, StringComparison.Ordinal);
        Assert.Contains("\"color\": \"light\"", WidgetCard.Template, StringComparison.Ordinal);
        Assert.DoesNotContain("\"color\": \"dark\"", card.DataJson, StringComparison.Ordinal);
    }

    [Fact]
    public void Low_recovery_is_redder_than_a_high_recovery_ring()
    {
        var low = ArtModel.From(WhoopData.Demo with { Recovery = 18 }, "Updated just now");
        var high = ArtModel.From(WhoopData.Demo with { Recovery = 78 }, "Updated just now");
        var lowPng = GaugeImage.RingPng(WidgetVisualStyle.Glass, low.Recovery, GaugeImage.ColorForZone(low.Zone), GaugeImage.SmallRing);
        var highPng = GaugeImage.RingPng(WidgetVisualStyle.Glass, high.Recovery, GaugeImage.ColorForZone(high.Zone), GaugeImage.SmallRing);
        Assert.Equal(GaugeImage.SmallRing, SkiaSharp.SKBitmap.Decode(lowPng).Width);
        Assert.True(Reddish(lowPng) > Reddish(highPng));
        Assert.True(Greenish(highPng) > Greenish(lowPng));
    }

    [Fact]
    public void Style_file_round_trips()
    {
        var dir = Path.Combine(Path.GetTempPath(), "whoop-style-" + Guid.NewGuid().ToString("N"));
        WidgetStyles.Write(dir, WidgetVisualStyle.Dial);
        Assert.Equal(WidgetVisualStyle.Dial, WidgetStyles.Read(dir));
        Assert.Equal(WidgetVisualStyle.Glass, WidgetStyles.Parse("glass"));
        Assert.Equal(WidgetVisualStyle.Steps, WidgetStyles.Parse("steps"));
        Assert.Equal(GaugeImage.SmallIcon, SkiaSharp.SKBitmap.Decode(GaugeImage.IconPng("sleep", GaugeImage.SmallIcon)).Width);
        Assert.Equal(WidgetVisualStyle.Glossy, WidgetStyles.Read(dir + "-missing"));
    }

    static int Reddish(byte[] png) => Count(png, pixel => pixel.Red > pixel.Green + 40 && pixel.Alpha > 80);
    static int Greenish(byte[] png) => Count(png, pixel => pixel.Green > pixel.Red + 40 && pixel.Alpha > 80);

    static int Count(byte[] png, Func<SkiaSharp.SKColor, bool> match)
    {
        using var bitmap = SkiaSharp.SKBitmap.Decode(png);
        var hits = 0;
        for (var y = 0; y < bitmap.Height; y++)
        for (var x = 0; x < bitmap.Width / 3; x++)
            if (match(bitmap.GetPixel(x, y))) hits++;
        return hits;
    }
}

public class RefreshTests
{
    [Fact]
    public async Task Live_refresh_maps_recovery_and_skips_naps()
    {
        var now = DateTimeOffset.Parse("2026-04-02T15:00:00.000Z");
        var calls = 0;
        var handler = new StubHandler(request =>
        {
            calls++;
            var path = request.RequestUri!.AbsolutePath;
            if (path.EndsWith("/cycle", StringComparison.Ordinal) || path.Contains("/cycle", StringComparison.Ordinal))
                return Json(new { records = new[] { new { id = 1, score_state = "SCORED", step_count = 8234, score = new { strain = 10.5, kilojoule = 8288.297 } } } });
            if (path.Contains("/recovery", StringComparison.Ordinal))
                return Json(new { records = new[] { new { cycle_id = 1, score_state = "SCORED", score = new { recovery_score = 44, resting_heart_rate = 64, hrv_rmssd_milli = 31.813562, user_calibrating = false } } } });
            if (path.Contains("/sleep", StringComparison.Ordinal))
                return Json(new
                {
                    records = new object[]
                    {
                        new { id = "nap", nap = true, score_state = "SCORED", score = new { sleep_performance_percentage = 10, respiratory_rate = 12 } },
                        new
                        {
                            id = "night",
                            nap = false,
                            score_state = "SCORED",
                            score = new
                            {
                                sleep_performance_percentage = 98,
                                respiratory_rate = 16.11328125,
                                stage_summary = new
                                {
                                    total_light_sleep_time_milli = 14_905_851,
                                    total_slow_wave_sleep_time_milli = 6_630_370,
                                    total_rem_sleep_time_milli = 5_879_573,
                                },
                            },
                        },
                    },
                });
            if (path.Contains("/profile", StringComparison.Ordinal))
                return Json(new { first_name = "Jo\nhn", user_id = 7, email = "person@example.com" });
            return new HttpResponseMessage(HttpStatusCode.NotFound);
        });
        var doc = SignedIn(now) with
        {
            Tokens = new TokenSet("access", "refresh", now.ToUnixTimeMilliseconds() + 3_600_000, "offline", "bearer"),
        };
        var outcome = await WhoopData.RefreshAsync(doc, new HttpClient(handler), now, CancellationToken.None);
        Assert.True(outcome.WriteBack);
        Assert.Equal(44, outcome.Document.Cache!.Metrics.Recovery);
        Assert.Equal(10.5, outcome.Document.Cache.Metrics.Strain);
        Assert.Equal(98, outcome.Document.Cache.Metrics.SleepPerformance);
        Assert.Equal("Jo hn", outcome.Document.Cache.Metrics.ProfileName);
        Assert.Equal(Math.Round(8288.297 / 4.184), outcome.Document.Cache.Metrics.Calories);
        Assert.Equal(8234, outcome.Document.Cache.Metrics.Steps);
        Assert.Contains("44%", outcome.Card.DataJson, StringComparison.Ordinal);
        Assert.True(calls >= 4);
    }

    [Fact]
    public async Task Unauthorized_refreshes_once_then_loads()
    {
        var now = DateTimeOffset.Parse("2026-04-02T15:00:00.000Z");
        var cycleAuth = new List<string>();
        var handler = new StubHandler(request =>
        {
            if (request.RequestUri!.AbsoluteUri == WhoopData.TokenUrl)
                return Json(new { access_token = "new-access", refresh_token = "new-refresh", expires_in = 3600, scope = "offline" });
            var auth = request.Headers.Authorization?.Parameter ?? "";
            var path = request.RequestUri.AbsolutePath;
            if (path.Contains("/cycle", StringComparison.Ordinal))
            {
                cycleAuth.Add(auth);
                if (cycleAuth.Count == 1) return new HttpResponseMessage(HttpStatusCode.Unauthorized);
            }
            if (path.Contains("/recovery", StringComparison.Ordinal))
                return Json(new { records = new[] { new { score_state = "SCORED", score = new { recovery_score = 70, hrv_rmssd_milli = 55, resting_heart_rate = 50 } } } });
            if (path.Contains("/sleep", StringComparison.Ordinal)) return Json(new { records = Array.Empty<object>() });
            if (path.Contains("/profile", StringComparison.Ordinal)) return Json(new { first_name = "John" });
            if (path.Contains("/cycle", StringComparison.Ordinal))
                return Json(new { records = new[] { new { score_state = "SCORED", score = new { strain = 8, kilojoule = 4184 } } } });
            return new HttpResponseMessage(HttpStatusCode.NotFound);
        });
        var doc = SignedIn(now) with { Tokens = new TokenSet("old", "old-refresh", now.ToUnixTimeMilliseconds() + 3_600_000, "offline", "bearer") };
        var outcome = await WhoopData.RefreshAsync(doc, new HttpClient(handler), now, CancellationToken.None);
        Assert.Equal(new[] { "old", "new-access" }, cycleAuth);
        Assert.Equal("new-refresh", outcome.Document.Tokens!.RefreshToken);
        Assert.Equal(doc.TokenGeneration + 1, outcome.Document.TokenGeneration);
        Assert.Equal(70, outcome.Document.Cache!.Metrics.Recovery);
        Assert.Equal(1000, outcome.Document.Cache.Metrics.Calories);
    }

    [Fact]
    public async Task Offline_keeps_the_cached_numbers_and_updated_time()
    {
        var now = DateTimeOffset.Parse("2026-04-02T15:00:00.000Z");
        var handler = new StubHandler(_ => throw new HttpRequestException("offline"));
        var doc = SignedIn(now) with
        {
            Cache = new CachedMetrics("2026-04-02T12:00:00.000Z", WhoopData.Demo),
        };
        var outcome = await WhoopData.RefreshAsync(doc, new HttpClient(handler), now, CancellationToken.None);
        Assert.False(outcome.WriteBack);
        Assert.Equal(78, outcome.Document.Cache!.Metrics.Recovery);
        Assert.Contains("Updated 3h ago", outcome.Card.DataJson, StringComparison.Ordinal);
        Assert.Contains("Saved", outcome.Card.DataJson, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Invalid_grant_clears_tokens()
    {
        var now = DateTimeOffset.Parse("2026-04-02T15:00:00.000Z");
        var handler = new StubHandler(_ => Json(new { error = "invalid_grant" }, HttpStatusCode.BadRequest));
        var doc = SignedIn(now) with { Tokens = new TokenSet("old", "old-refresh", 0, "offline", "bearer") };
        var outcome = await WhoopData.RefreshAsync(doc, new HttpClient(handler), now, CancellationToken.None);
        Assert.Null(outcome.Document.Tokens);
        Assert.True(outcome.WriteBack);
        Assert.Contains("Connect again", outcome.Card.DataJson, StringComparison.Ordinal);
        Assert.True(outcome.Card.Placeholder);
    }

    [Fact]
    public async Task Hosted_refresh_uses_the_worker_and_drops_a_client_secret()
    {
        var now = DateTimeOffset.Parse("2026-04-02T15:00:00.000Z");
        string? body = null;
        Uri? tokenUri = null;
        var handler = new StubHandler(request =>
        {
            var uri = request.RequestUri!;
            if (uri.AbsolutePath.EndsWith("/refresh", StringComparison.Ordinal))
            {
                tokenUri = uri;
                body = request.Content!.ReadAsStringAsync().GetAwaiter().GetResult();
                return Json(new { access_token = "new-access", refresh_token = "new-refresh", expires_in = 3600, scope = "offline" });
            }
            if (uri.AbsolutePath.Contains("/cycle", StringComparison.Ordinal))
                return Json(new { records = new[] { new { score_state = "SCORED", score = new { strain = 8, kilojoule = 4184 } } } });
            if (uri.AbsolutePath.Contains("/recovery", StringComparison.Ordinal))
                return Json(new { records = new[] { new { score_state = "SCORED", score = new { recovery_score = 70, hrv_rmssd_milli = 55, resting_heart_rate = 50 } } } });
            if (uri.AbsolutePath.Contains("/sleep", StringComparison.Ordinal)) return Json(new { records = Array.Empty<object>() });
            if (uri.AbsolutePath.Contains("/profile", StringComparison.Ordinal)) return Json(new { first_name = "John" });
            return new HttpResponseMessage(HttpStatusCode.NotFound);
        });
        var doc = SignedIn(now) with
        {
            AuthMode = "hosted",
            ClientSecret = "super-secret-value",
            WorkerUrl = "https://oauth.example.test",
        };
        var outcome = await WhoopData.RefreshAsync(doc, new HttpClient(handler), now, CancellationToken.None);
        Assert.Equal("https://oauth.example.test/refresh", tokenUri!.ToString());
        Assert.DoesNotContain("client_secret", body);
        Assert.DoesNotContain("super-secret-value", body);
        Assert.Contains("old-refresh", body);
        Assert.Equal("", outcome.Document.ClientSecret);
        Assert.Equal("new-refresh", outcome.Document.Tokens!.RefreshToken);
        Assert.Equal("hosted", outcome.Document.AuthMode);
        Assert.True(outcome.WriteBack);
    }

    private static ShareDocument SignedIn(DateTimeOffset now) => ShareDocument.Empty(now) with
    {
        DemoMode = false,
        AuthMode = "own",
        ClientId = "client-id",
        ClientSecret = "super-secret-value",
        TokenGeneration = 2,
        Tokens = new TokenSet("old", "old-refresh", 0, "offline", "bearer"),
    };

    private static HttpResponseMessage Json(object body, HttpStatusCode status = HttpStatusCode.OK)
    {
        var response = new HttpResponseMessage(status)
        {
            Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json"),
        };
        return response;
    }

    private sealed class StubHandler : HttpMessageHandler
    {
        private readonly Func<HttpRequestMessage, HttpResponseMessage> _respond;
        public StubHandler(Func<HttpRequestMessage, HttpResponseMessage> respond) => _respond = respond;
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(_respond(request));
    }
}

public class SleepSelectionTests
{
    [Fact]
    public void Recovery_sleep_id_beats_a_newer_nap()
    {
        using var recovery = JsonDocument.Parse("""
            {"records":[{"sleep_id":"night","score_state":"SCORED","score":{"recovery_score":18}}]}
            """);
        using var sleep = JsonDocument.Parse("""
            {"records":[
              {"id":"nap","nap":true,"end":"2026-12-15T10:00:00.000Z","score_state":"SCORED","score":{"sleep_performance_percentage":1}},
              {"id":"night","nap":false,"start":"2026-12-14T23:00:00.000Z","end":"2026-12-15T06:19:00.000Z","score_state":"SCORED","score":{"sleep_performance_percentage":64}}
            ]}
            """);
        var metrics = WhoopData.MapPayload(null, recovery.RootElement, sleep.RootElement, null);
        Assert.Equal("night", metrics.SleepId);
        Assert.Equal("2026-12-14T23:00:00.000Z", metrics.SleepStart);
        Assert.Equal("2026-12-15T06:19:00.000Z", metrics.SleepEnd);
        Assert.Equal(64, metrics.SleepPerformance);
        Assert.Equal(18, metrics.Recovery);
        var card = WidgetCard.From(ShareDocument.Empty(DateTimeOffset.Parse("2026-12-15T12:00:00.000Z")) with
        {
            DemoMode = false,
            Cache = new CachedMetrics("2026-12-15T12:00:00.000Z", metrics),
        }, DateTimeOffset.Parse("2026-12-15T12:00:00.000Z"), stale: false, signedOut: false);
        Assert.Contains("64%", card.DataJson);
        Assert.DoesNotContain("ended", card.DataJson);
    }

    [Fact]
    public void Pending_sleep_is_kept_and_unscorable_rows_are_skipped()
    {
        using var sleep = JsonDocument.Parse("""
            {"records":[
              {"id":"bad","nap":false,"end":"2026-12-15T08:00:00.000Z","score_state":"UNSCORABLE","score":{"sleep_performance_percentage":1}},
              {"id":"today","nap":false,"end":"2026-12-15T07:00:00.000Z","score_state":"PENDING_SCORE"},
              {"id":"yesterday","nap":false,"end":"2026-12-14T06:00:00.000Z","score_state":"SCORED","score":{"sleep_performance_percentage":88}}
            ]}
            """);
        var metrics = WhoopData.MapPayload(null, null, sleep.RootElement, null);
        Assert.Equal("today", metrics.SleepId);
        Assert.True(metrics.Pending);
        Assert.Null(metrics.SleepPerformance);
    }

    [Fact]
    public void Naps_first_page_uses_the_newest_scored_night()
    {
        using var sleep = JsonDocument.Parse("""
            {"records":[
              {"id":"nap","nap":true,"end":"2026-12-15T09:00:00.000Z","score_state":"SCORED","score":{"sleep_performance_percentage":1}},
              {"id":"old","nap":false,"end":"2026-12-13T06:00:00.000Z","score_state":"SCORED","score":{"sleep_performance_percentage":70}},
              {"id":"night","nap":false,"end":"2026-12-14T06:40:00.000Z","score_state":"SCORED","score":{"sleep_performance_percentage":91}}
            ]}
            """);
        var metrics = WhoopData.MapPayload(null, null, sleep.RootElement, null);
        Assert.Equal("night", metrics.SleepId);
        Assert.Equal(91, metrics.SleepPerformance);
    }
}
