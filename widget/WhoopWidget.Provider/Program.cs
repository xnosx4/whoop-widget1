using System.Runtime.InteropServices;

namespace WhoopWidget.Provider;

static class Program
{
    const uint ClsctxLocalServer = 4;
    const uint RegclsMultipleUse = 1;

    [DllImport("ole32.dll")]
    static extern int CoRegisterClassObject(
        [MarshalAs(UnmanagedType.LPStruct)] Guid rclsid,
        [MarshalAs(UnmanagedType.IUnknown)] object unk,
        uint context,
        uint flags,
        out uint register);

    [DllImport("ole32.dll")]
    static extern int CoRevokeClassObject(uint register);

    [STAThread]
    static void Main()
    {
        WinRT.ComWrappersSupport.InitializeComWrappers();
        var provider = new WidgetProvider();
        var factory = new WidgetProviderFactory(provider);
        var clsid = Guid.Parse(ComGuids.Provider);
        var hr = CoRegisterClassObject(clsid, factory, ClsctxLocalServer, RegclsMultipleUse, out var cookie);
        if (hr < 0)
        {
            ProviderLog.Write("COM registration failed: 0x" + hr.ToString("X8"));
            Marshal.ThrowExceptionForHR(hr);
        }

        if (provider.HasWidgets) provider.Kick();
        var started = DateTime.UtcNow;
        var next = DateTime.UtcNow.AddSeconds(3);
        var handles = new WaitHandle[] { AppRuntime.Stop, AppRuntime.Wake };
        try
        {
            while (true)
            {
                if (!provider.HasWidgets && DateTime.UtcNow - started > TimeSpan.FromMinutes(2)) break;
                var delay = next - DateTime.UtcNow;
                if (delay < TimeSpan.Zero) delay = TimeSpan.Zero;
                var which = WaitHandle.WaitAny(handles, delay);
                if (which == 0) break;
                while (AppRuntime.Work.TryDequeue(out var action))
                {
                    try
                    {
                        action();
                    }
                    catch (Exception)
                    {
                        ProviderLog.Write("A widget update failed.");
                    }
                }
                if (which == WaitHandle.WaitTimeout)
                {
                    provider.Kick();
                    next = DateTime.UtcNow.AddMinutes(provider.IntervalMinutes);
                }
            }
        }
        finally
        {
            CoRevokeClassObject(cookie);
            GC.KeepAlive(factory);
        }
    }
}
