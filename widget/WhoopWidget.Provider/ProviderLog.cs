namespace WhoopWidget.Provider;

static class ProviderLog
{
    static readonly object Gate = new();

    public static void Write(string message)
    {
        try
        {
            var directory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "WHOOP Widget");
            Directory.CreateDirectory(directory);
            var path = Path.Combine(directory, "lock-screen.log");
            lock (Gate)
            {
                var info = new FileInfo(path);
                if (info.Exists && info.Length > 100_000) File.Delete(path);
                File.AppendAllText(path, DateTimeOffset.Now.ToString("o") + " " + message + Environment.NewLine);
            }
        }
        catch
        {
            // Logging must not take down the widget host callback.
        }
    }
}
