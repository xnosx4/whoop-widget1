using System.Runtime.InteropServices;
using Microsoft.Windows.Widgets.Providers;
using WinRT;

namespace WhoopWidget.Provider;

static class ComGuids
{
    public const string IClassFactory = "00000001-0000-0000-C000-000000000046";
    public const string Provider = "7B6E2A14-9C31-4F08-B5D2-1E8A6C4F90D3";
}

[ComImport]
[ComVisible(false)]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
[Guid(ComGuids.IClassFactory)]
interface IClassFactory
{
    [PreserveSig]
    int CreateInstance(IntPtr outer, ref Guid riid, out IntPtr instance);

    [PreserveSig]
    int LockServer(bool @lock);
}

[ComVisible(true)]
sealed class WidgetProviderFactory : IClassFactory
{
    const int ClassENoAggregation = unchecked((int)0x80040110);
    readonly WidgetProvider provider;

    public WidgetProviderFactory(WidgetProvider provider) => this.provider = provider;

    public int CreateInstance(IntPtr outer, ref Guid riid, out IntPtr instance)
    {
        instance = IntPtr.Zero;
        if (outer != IntPtr.Zero) return ClassENoAggregation;
        var com = IntPtr.Zero;
        try
        {
            com = MarshalInspectable<IWidgetProvider>.FromManaged(provider);
            return Marshal.QueryInterface(com, in riid, out instance);
        }
        catch (Exception ex)
        {
            ProviderLog.Write("CreateInstance failed: " + ex.GetType().Name);
            return Marshal.GetHRForException(ex);
        }
        finally
        {
            if (com != IntPtr.Zero) Marshal.Release(com);
        }
    }

    public int LockServer(bool @lock)
    {
        AppRuntime.LockServer(@lock);
        return 0;
    }
}
