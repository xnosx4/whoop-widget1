using System.Collections.Concurrent;
using Microsoft.Windows.Widgets.Providers;
using WhoopWidget;

namespace WhoopWidget.Provider;

static class AppRuntime
{
    public static readonly ManualResetEvent Stop = new(false);
    public static readonly AutoResetEvent Wake = new(false);
    public static readonly ConcurrentQueue<Action> Work = new();
    static int locks;
    static int widgets;
    static int seen;

    public static void Post(Action action)
    {
        Work.Enqueue(action);
        Wake.Set();
    }

    public static void NoteWidgets(int count)
    {
        Interlocked.Exchange(ref widgets, count);
        if (count > 0) Interlocked.Exchange(ref seen, 1);
        Signal();
    }

    public static void LockServer(bool hold)
    {
        if (hold) Interlocked.Increment(ref locks);
        else Interlocked.Decrement(ref locks);
        Interlocked.Exchange(ref seen, 1);
        Signal();
    }

    static void Signal()
    {
        if (Volatile.Read(ref seen) == 1 && Volatile.Read(ref widgets) == 0 && Volatile.Read(ref locks) <= 0)
            Stop.Set();
    }
}

public sealed class WidgetProvider : IWidgetProvider
{
    readonly object gate = new();
    readonly Dictionary<string, bool> widgets = new();
    readonly ShareStore store;
    readonly HttpClient http = new() { Timeout = TimeSpan.FromSeconds(15) };
    int busy;
    long ignoreUntil;
    CardModel? last;

    public int IntervalMinutes { get; private set; } = 15;

    public WidgetProvider()
    {
        var roaming = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "WHOOP Widget");
        store = new ShareStore(roaming, new DpapiProtector());
        try
        {
            foreach (var info in WidgetManager.GetDefault().GetWidgetInfos())
            {
                var id = info.WidgetContext.Id;
                if (!string.IsNullOrEmpty(id)) widgets[id] = true;
            }
        }
        catch (Exception)
        {
            ProviderLog.Write("Couldn't list pinned widgets.");
        }
        AppRuntime.NoteWidgets(widgets.Count);
        TryWatch(roaming);
    }

    public bool HasWidgets
    {
        get { lock (gate) return widgets.Count > 0; }
    }

    public void CreateWidget(WidgetContext widgetContext)
    {
        var id = widgetContext.Id;
        lock (gate) widgets[id] = true;
        AppRuntime.NoteWidgets(Count());
        PushFromDisk();
        Kick();
    }

    public void DeleteWidget(string widgetId, string customState)
    {
        lock (gate) widgets.Remove(widgetId);
        AppRuntime.NoteWidgets(Count());
    }

    public void OnActionInvoked(WidgetActionInvokedArgs actionInvokedArgs)
    {
    }

    public void OnWidgetContextChanged(WidgetContextChangedArgs contextChangedArgs)
    {
        var id = contextChangedArgs.WidgetContext.Id;
        lock (gate) widgets[id] = true;
        if (last is not null) Push(last);
    }

    public void Activate(WidgetContext widgetContext)
    {
        var id = widgetContext.Id;
        lock (gate) widgets[id] = true;
        Kick();
    }

    public void Deactivate(string widgetId)
    {
    }

    public void Kick()
    {
        if (Interlocked.Exchange(ref busy, 1) == 1) return;
        _ = Task.Run(async () =>
        {
            CardModel card;
            try
            {
                card = await Refresh().ConfigureAwait(false);
            }
            catch (Exception)
            {
                ProviderLog.Write("Refresh failed. Showing the last saved numbers.");
                card = WidgetCard.Connect("Couldn't reach WHOOP. The numbers will show after the next update.");
            }
            finally
            {
                Interlocked.Exchange(ref busy, 0);
            }
            AppRuntime.Post(() => Push(card));
        });
    }

    public void PushFromDisk()
    {
        _ = Task.Run(async () =>
        {
            try
            {
                var now = DateTimeOffset.UtcNow;
                var doc = await store.ReadAsync().ConfigureAwait(false) ?? ShareDocument.Empty(now);
                var card = WidgetCard.From(doc, now, stale: false, signedOut: false);
                AppRuntime.Post(() => Push(card));
            }
            catch (Exception)
            {
                ProviderLog.Write("Couldn't read the saved WHOOP numbers.");
            }
        });
    }

    async Task<CardModel> Refresh()
    {
        return await store.ExclusiveAsync(async () =>
        {
            var now = DateTimeOffset.UtcNow;
            var doc = store.ReadUnlocked() ?? ShareDocument.Empty(now);
            var outcome = await WhoopData.RefreshAsync(doc, http, now, CancellationToken.None).ConfigureAwait(false);
            if (outcome.WriteBack)
            {
                store.WriteUnlocked(outcome.Document);
                Interlocked.Exchange(ref ignoreUntil, Environment.TickCount64 + 1_500);
            }
            IntervalMinutes = Math.Max(5, outcome.Document.RefreshIntervalMinutes);
            var label = outcome.Card.Placeholder ? "placeholder" : "numbers";
            ProviderLog.Write("Updated the widget with " + label + ".");
            return outcome.Card;
        }).ConfigureAwait(false);
    }

    void Push(CardModel card)
    {
        last = card;
        string[] ids;
        lock (gate) ids = widgets.Keys.ToArray();
        foreach (var id in ids)
        {
            try
            {
                var options = new WidgetUpdateRequestOptions(id)
                {
                    Template = card.TemplateJson,
                    Data = card.DataJson,
                    CustomState = card.CustomState,
                    IsPlaceholderContent = card.Placeholder,
                };
                WidgetManager.GetDefault().UpdateWidget(options);
            }
            catch (Exception)
            {
                ProviderLog.Write("The widget host rejected an update.");
            }
        }
    }

    int Count()
    {
        lock (gate) return widgets.Count;
    }

    void TryWatch(string directory)
    {
        try
        {
            var watcher = new FileSystemWatcher(directory, "widget-share.bin")
            {
                NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite | NotifyFilters.Size,
                EnableRaisingEvents = true,
            };
            FileSystemEventHandler changed = (_, _) =>
            {
                if (Environment.TickCount64 < Interlocked.Read(ref ignoreUntil)) return;
                Kick();
            };
            watcher.Changed += changed;
            watcher.Created += changed;
            watcher.Renamed += (sender, _) => changed(sender, new FileSystemEventArgs(WatcherChangeTypes.Renamed, directory, "widget-share.bin"));
        }
        catch (Exception)
        {
            ProviderLog.Write("Couldn't watch the share file.");
        }
    }
}
