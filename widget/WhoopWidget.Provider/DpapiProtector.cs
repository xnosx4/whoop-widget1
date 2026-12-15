using System.Security.Cryptography;
using WhoopWidget;

namespace WhoopWidget.Provider;

sealed class DpapiProtector : IShareProtector
{
    public byte[] Protect(byte[] plain) =>
        ProtectedData.Protect(plain, null, DataProtectionScope.CurrentUser);

    public byte[] Unprotect(byte[] cipher) =>
        ProtectedData.Unprotect(cipher, null, DataProtectionScope.CurrentUser);
}
