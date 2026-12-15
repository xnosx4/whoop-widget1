using System.Text;

namespace WhoopWidget;

/// <summary>
/// File format and lock match the desktop app in src/main/widget-share-store.ts.
/// Call ReadUnlocked and WriteUnlocked only from inside ExclusiveAsync.
/// </summary>
public sealed class ShareStore
{
    private static readonly AsyncLocal<int> Depth = new();
    private readonly string _filePath;
    private readonly string _lockPath;
    private readonly IShareProtector _protector;

    public ShareStore(string directory, IShareProtector protector)
    {
        Directory.CreateDirectory(directory);
        _filePath = Path.Combine(directory, "widget-share.bin");
        _lockPath = Path.Combine(directory, "widget-share.lock");
        _protector = protector;
    }

    public string FilePath => _filePath;

    public async Task<T> ExclusiveAsync<T>(Func<Task<T>> action, CancellationToken cancellationToken = default)
    {
        if (Depth.Value > 0) return await action().ConfigureAwait(false);
        await AcquireAsync(cancellationToken).ConfigureAwait(false);
        Depth.Value = 1;
        try
        {
            return await action().ConfigureAwait(false);
        }
        finally
        {
            Depth.Value = 0;
            TryDelete(_lockPath);
        }
    }

    public Task<ShareDocument?> ReadAsync(CancellationToken cancellationToken = default) =>
        ExclusiveAsync(() => Task.FromResult(ReadUnlocked()), cancellationToken);

    public ShareDocument? ReadUnlocked()
    {
        try
        {
            if (!File.Exists(_filePath)) return null;
            var encoded = File.ReadAllBytes(_filePath);
            var payload = ShareCodec.Decode(encoded);
            if (payload is null) return null;
            var json = Encoding.UTF8.GetString(_protector.Unprotect(payload));
            return ShareCodec.Parse(json);
        }
        catch (Exception)
        {
            return null;
        }
    }

    public void WriteUnlocked(ShareDocument document)
    {
        var protectedBytes = _protector.Protect(Encoding.UTF8.GetBytes(ShareCodec.Serialize(document)));
        var tmp = _filePath + "." + Environment.ProcessId + ".tmp";
        File.WriteAllBytes(tmp, ShareCodec.Encode(protectedBytes));
        File.Move(tmp, _filePath, overwrite: true);
    }

    private async Task AcquireAsync(CancellationToken cancellationToken)
    {
        var started = Environment.TickCount64;
        while (true)
        {
            cancellationToken.ThrowIfCancellationRequested();
            try
            {
                using var stream = new FileStream(_lockPath, FileMode.CreateNew, FileAccess.Write, FileShare.None);
                var payload = Encoding.UTF8.GetBytes("{\"pid\":" + Environment.ProcessId + ",\"at\":" + DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + "}");
                stream.Write(payload);
                return;
            }
            catch (IOException) when (File.Exists(_lockPath))
            {
                if (LockIsStale())
                {
                    TryDelete(_lockPath);
                    continue;
                }
                if (Environment.TickCount64 - started > ShareDocument.LockStaleMs + 5_000)
                    throw new TimeoutException("Timed out waiting for the WHOOP lock screen data file.");
                await Task.Delay(40, cancellationToken).ConfigureAwait(false);
            }
        }
    }

    private bool LockIsStale()
    {
        try
        {
            using var document = System.Text.Json.JsonDocument.Parse(File.ReadAllText(_lockPath));
            if (document.RootElement.TryGetProperty("at", out var at) && at.TryGetInt64(out var stamp))
                return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - stamp > ShareDocument.LockStaleMs;
        }
        catch
        {
            // Use the file timestamp when the lock contents are unreadable.
        }
        try
        {
            return DateTime.UtcNow - File.GetLastWriteTimeUtc(_lockPath) > TimeSpan.FromMilliseconds(ShareDocument.LockStaleMs);
        }
        catch
        {
            return true;
        }
    }

    private static void TryDelete(string path)
    {
        try
        {
            File.Delete(path);
        }
        catch (IOException)
        {
            // The next waiter treats a leftover lock as stale after the timeout.
        }
    }
}
