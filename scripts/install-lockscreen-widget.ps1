# Builds, signs, and sideloads the WHOOP lock screen widget.
# Run from the repo folder:
#   powershell -ExecutionPolicy Bypass -File .\scripts\install-lockscreen-widget.ps1
# Release builds pass -StageOnly and stop after the signed package is copied
# into build\payload. -PfxPath uses a certificate from CI secrets instead of
# the local development certificate.
param(
  [switch]$StageOnly,
  [string]$PfxPath = "",
  [string]$PfxPassword = ""
)
$ErrorActionPreference = "Stop"

$repo = Split-Path -Parent $PSScriptRoot
$project = Join-Path $repo "widget\WhoopWidget.Provider\WhoopWidget.Provider.csproj"
$manifestPath = Join-Path $repo "widget\WhoopWidget.Provider\Package.appxmanifest"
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

Write-Step "Checking NuGet package sources"
$listed = & dotnet nuget list source 2>&1 | Out-String
if ($listed -notmatch "nuget\.org") {
  & dotnet nuget add source "https://api.nuget.org/v3/index.json" --name "nuget.org"
  if ($LASTEXITCODE -ne 0) { throw "Could not add nuget.org. NU1100 means this PC has no NuGet package source." }
}

function Read-ManifestVersion([string]$path) {
  [xml]$xml = Get-Content -Path $path
  return [string]$xml.Package.Identity.Version
}

function Step-Version([string]$version) {
  $parts = $version.Split(".")
  while ($parts.Length -lt 4) { $parts += "0" }
  $revision = [int]$parts[3] + 1
  if ($revision -gt 65535) { throw "Package revision is already at the Windows maximum." }
  return ($parts[0] + "." + $parts[1] + "." + $parts[2] + "." + $revision)
}

$manifestVersion = Read-ManifestVersion $manifestPath
$installed = $null
if (-not $StageOnly) {
  $installed = Get-AppxPackage -Name "WhoopWidget.LockScreen" -ErrorAction SilentlyContinue
}
$targetVersion = $manifestVersion
if ($installed -and [version]$installed.Version -ge [version]$manifestVersion) {
  $targetVersion = Step-Version ([string]$installed.Version)
  $raw = Get-Content -Path $manifestPath -Raw
  $updated = $raw.Replace('Version="' + $manifestVersion + '"', 'Version="' + $targetVersion + '"')
  [System.IO.File]::WriteAllText($manifestPath, $updated)
  Write-Host "Installed package is $($installed.Version). This build will be $targetVersion."
} else {
  Write-Host "Package version $targetVersion"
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

$msix = Get-ChildItem -Path (Join-Path $repo "widget") -Recurse -Filter "*.msix" -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -like "WhoopWidget*.msix" -and $_.FullName -notmatch "\\obj\\" } |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1
if (-not $msix) {
  throw "The build finished but no WhoopWidget .msix was produced. Install the Windows 10/11 SDK so the Windows App SDK can pack an MSIX, then run this script again."
}
Write-Host "Found $($msix.FullName)"

$payload = Join-Path $repo "build\payload"
New-Item -ItemType Directory -Force -Path $payload | Out-Null
$useReleaseCert = $PfxPath -and (Test-Path $PfxPath)

Write-Step "Reusing the WHOOP Widget Dev certificate"
$subject = "CN=WHOOP Widget Dev"
$cert = $null
$cerPath = Join-Path $payload "WhoopWidget.cer"
if ($useReleaseCert) {
  Write-Host "Signing with the certificate supplied to this build."
} else {
  $cert = Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.Subject -eq $subject } | Select-Object -First 1
  if (-not $cert) {
    $cert = New-SelfSignedCertificate -Type Custom -Subject $subject -KeyUsage DigitalSignature -FriendlyName "WHOOP Widget Dev" -CertStoreLocation "Cert:\CurrentUser\My" -TextExtension @("2.5.29.37={text}1.3.6.1.5.5.7.3.3", "2.5.29.19={text}")
  }
  Export-Certificate -Cert $cert -FilePath $cerPath | Out-Null
}
if (-not $StageOnly -and -not $useReleaseCert) {
  Import-Certificate -FilePath $cerPath -CertStoreLocation Cert:\CurrentUser\TrustedPeople | Out-Null
  $machineTrusted = $false
  try {
    $machineTrusted = @(Get-ChildItem Cert:\LocalMachine\TrustedPeople -ErrorAction Stop | Where-Object { $_.Thumbprint -eq $cert.Thumbprint }).Count -gt 0
  } catch {
    $machineTrusted = $false
  }
  if (-not $machineTrusted) {
    try {
      Import-Certificate -FilePath $cerPath -CertStoreLocation Cert:\LocalMachine\TrustedPeople | Out-Null
      $machineTrusted = $true
    } catch {
      Write-Host "Skipped LocalMachine\TrustedPeople. Run this script in an elevated PowerShell if install says the certificate is not trusted."
    }
  }
  if ($machineTrusted) {
    Write-Host "Certificate is already in LocalMachine\TrustedPeople. Skipping CurrentUser\Root so Windows does not show a security warning."
  } else {
    try {
      Import-Certificate -FilePath $cerPath -CertStoreLocation Cert:\CurrentUser\Root | Out-Null
    } catch {
      Write-Host "Skipped CurrentUser\Root ($($_.Exception.Message)). TrustedPeople is enough for this sideload."
    }
  }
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
if ($useReleaseCert) {
  & $signtool sign /fd SHA256 /f $PfxPath /p $PfxPassword $msix.FullName
} else {
  & $signtool sign /fd SHA256 /sha1 $cert.Thumbprint $msix.FullName
}
if ($LASTEXITCODE -ne 0) { throw "signtool failed ($LASTEXITCODE)." }

$stagedMsix = Join-Path $payload "WhoopWidget.msix"
Copy-Item $msix.FullName $stagedMsix -Force
if ($StageOnly) {
  Write-Host "Staged $stagedMsix"
  if (Test-Path $cerPath) { Write-Host "Staged $cerPath" }
  return
}

Write-Step "Installing the package over the current one"
Get-Process -Name "WhoopWidget.Provider" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Add-AppxPackage -Path $msix.FullName -ForceUpdateFromAnyVersion
$installedNow = Get-AppxPackage -Name "WhoopWidget.LockScreen"
if (-not $installedNow) { throw "Windows did not register WhoopWidget.LockScreen." }

foreach ($name in @("Widgets", "WidgetService")) {
  Get-Process -Name $name -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
}

Write-Host ""
Write-Host "Installed: $($installedNow.PackageFullName)"
Write-Host "Package:   $($msix.FullName)"
Write-Host ""
Write-Host "The widget host was restarted so the lock screen reloads this build."
Write-Host "If WHOOP is already on the lock screen, lock the PC to see it."
Write-Host "To switch looks, use the widget Customize menu, or save this file:"
Write-Host "  $env:APPDATA\WHOOP Widget\widget-style.json"
Write-Host '  { "style": "glossy" }   glossy, glass, dial, pills, or text'
