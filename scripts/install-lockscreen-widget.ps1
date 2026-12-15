# Builds, signs, and sideloads the WHOOP lock screen widget.
# Run from the repo folder:
#   powershell -ExecutionPolicy Bypass -File .\scripts\install-lockscreen-widget.ps1
$ErrorActionPreference = "Stop"

$repo = Split-Path -Parent $PSScriptRoot
$project = Join-Path $repo "widget\WhoopWidget.Provider\WhoopWidget.Provider.csproj"
$packageDir = Join-Path $repo "widget\AppPackages"

function Write-Step($message) {
  Write-Host ""
  Write-Host "== $message"
}

if (-not (Test-Path $project)) {
  throw "Could not find $project. Run this script from the whoop-widget repo."
}

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
  throw "Install the .NET 8 SDK from https://dotnet.microsoft.com/download/dotnet/8.0 and run this script again."
}

$unlock = Get-ItemProperty -Path "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock" -ErrorAction SilentlyContinue
$developer = $false
$sideload = $false
if ($unlock) {
  $developer = $unlock.AllowDevelopmentWithoutDevLicense -eq 1
  $sideload = $unlock.AllowAllTrustedApps -eq 1
}
if (-not $developer -and -not $sideload) {
  Write-Warning "Developer Mode looks off. Turn it on under Settings, System, For developers. Install may fail until you do."
}

$arch = "x64"
if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { $arch = "arm64" }
$rid = "win-$arch"

Write-Step "Building the WHOOP lock screen package ($rid)"
if (Test-Path $packageDir) { Remove-Item $packageDir -Recurse -Force }
& dotnet publish $project -c Release -r $rid -p:Platform=$arch `
  -p:SelfContained=true `
  -p:WindowsAppSDKSelfContained=true `
  -p:EnableMsixTooling=true `
  -p:WindowsPackageType=MSIX `
  -p:GenerateAppxPackageOnBuild=true `
  -p:AppxPackageSigningEnabled=false `
  -p:AppxBundle=Never `
  -p:AppxPackageDir="$packageDir\" `
  -p:EnableWindowsTargeting=true
if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed ($LASTEXITCODE)." }

$msix = Get-ChildItem -Path $repo -Recurse -Filter "*.msix" -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -like "WhoopWidget.LockScreen*" -and $_.FullName -notmatch "\\obj\\" } |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1
if (-not $msix) {
  throw "The build finished but no WhoopWidget.LockScreen .msix was produced. Install the Windows 10/11 SDK so the Windows App SDK can pack an MSIX, then run this script again."
}

Write-Step "Trusting the WHOOP Widget Dev certificate for this Windows user"
$subject = "CN=WHOOP Widget Dev"
$cert = Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.Subject -eq $subject } | Select-Object -First 1
if (-not $cert) {
  $cert = New-SelfSignedCertificate -Type Custom -Subject $subject -KeyUsage DigitalSignature -FriendlyName "WHOOP Widget Dev" -CertStoreLocation "Cert:\CurrentUser\My" -TextExtension @("2.5.29.37={text}1.3.6.1.5.5.7.3.3", "2.5.29.19={text}")
}
$cerPath = Join-Path $env:TEMP "WhoopWidgetDev.cer"
Export-Certificate -Cert $cert -FilePath $cerPath | Out-Null
Import-Certificate -FilePath $cerPath -CertStoreLocation Cert:\CurrentUser\TrustedPeople | Out-Null
Import-Certificate -FilePath $cerPath -CertStoreLocation Cert:\CurrentUser\Root | Out-Null
try {
  Import-Certificate -FilePath $cerPath -CertStoreLocation Cert:\LocalMachine\TrustedPeople | Out-Null
} catch {
  Write-Host "The certificate is trusted for your user. Trusting it for every account on this PC needs an elevated PowerShell."
}

function Find-SdkTool($name) {
  $roots = @()
  $kits = Join-Path ${env:ProgramFiles(x86)} "Windows Kits\10\bin"
  if (Test-Path $kits) { $roots += $kits }
  $nuget = Join-Path $env:USERPROFILE ".nuget\packages\microsoft.windows.sdk.buildtools"
  if (Test-Path $nuget) { $roots += $nuget }
  foreach ($root in $roots) {
    $found = Get-ChildItem $root -Recurse -Filter $name -ErrorAction SilentlyContinue |
      Where-Object { $_.FullName -match "\\x64\\" } |
      Sort-Object FullName -Descending |
      Select-Object -First 1
    if ($found) { return $found.FullName }
  }
  return $null
}

$signtool = Find-SdkTool "signtool.exe"
if (-not $signtool) {
  throw "Could not find signtool.exe. Install the Windows SDK, then run this script again."
}

Write-Step "Signing $($msix.Name)"
& $signtool sign /fd SHA256 /sha1 $cert.Thumbprint $msix.FullName
if ($LASTEXITCODE -ne 0) { throw "signtool failed ($LASTEXITCODE)." }

Write-Step "Installing the package"
Add-AppxPackage -Path $msix.FullName -ForceUpdateFromAnyVersion
$installed = Get-AppxPackage -Name "WhoopWidget.LockScreen"
if (-not $installed) { throw "Windows did not register WhoopWidget.LockScreen." }

Write-Host ""
Write-Host "Installed: $($installed.PackageFullName)"
Write-Host "Package:   $($msix.FullName)"
Write-Host ""
Write-Host "Add it to the lock screen:"
Write-Host "  Settings, Personalization, Lock screen, Widgets, Add widget, WHOOP"
Write-Host ""
Write-Host "If WHOOP is not in that list, sign out of Windows and sign back in once."
Write-Host "Connect WHOOP in the desktop app first. This package uses that same sign-in."
