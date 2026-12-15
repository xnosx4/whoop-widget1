# Builds a Microsoft Store MSIX bundle that contains the desktop app and the lock screen provider.
# Run on Windows, from the repo folder, after npm ci and npm run build:
#   powershell -ExecutionPolicy Bypass -File .\scripts\pack-store.ps1 -AllowPlaceholders
# Replace the values in store\identity.json before an upload, then run this without -AllowPlaceholders.
param(
  [switch]$AllowPlaceholders,
  [string]$PfxPath = "",
  [string]$PfxPassword = ""
)
$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$identityPath = Join-Path $repo "store\identity.json"
$templatePath = Join-Path $repo "store\AppxManifest.xml"
$identity = Get-Content $identityPath -Raw | ConvertFrom-Json

$identityName = if ($identity.identityName) { $identity.identityName } else { $identity.packageName }
$required = @{
  identityName = $identityName
  publisher = $identity.publisher
  publisherDisplayName = $identity.publisherDisplayName
  displayName = $identity.displayName
}
if (-not $AllowPlaceholders) {
  foreach ($name in $required.Keys) {
    if ([string]$required[$name] -like "REPLACE_*") {
      throw "store\identity.json still has a placeholder in $name. Fill it from Partner Center before an upload."
    }
  }
}

function Find-SdkTool($name) {
  $roots = @()
  $kits = Join-Path ${env:ProgramFiles(x86)} "Windows Kits\10\bin"
  if (Test-Path $kits) { $roots += $kits }
  foreach ($root in $roots) {
    $found = Get-ChildItem $root -Recurse -Filter $name -ErrorAction SilentlyContinue |
      Where-Object { $_.FullName -match "\\x64\\" } |
      Sort-Object FullName -Descending |
      Select-Object -First 1
    if ($found) { return $found.FullName }
  }
  return $null
}

$makeappx = Find-SdkTool "makeappx.exe"
$signtool = Find-SdkTool "signtool.exe"
if (-not $makeappx) { throw "Could not find makeappx.exe. Install the Windows SDK." }

$out = Join-Path $repo "store\out"
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Force -Path $out | Out-Null
$packages = Join-Path $out "packages"
New-Item -ItemType Directory -Force -Path $packages | Out-Null

$manifest = Get-Content $templatePath -Raw
$manifest = $manifest.Replace("__PACKAGE_NAME__", $identityName)
$manifest = $manifest.Replace("__PUBLISHER__", $identity.publisher)
$manifest = $manifest.Replace("__PUBLISHER_DISPLAY_NAME__", $identity.publisherDisplayName)
$manifest = $manifest.Replace("__DISPLAY_NAME__", $identity.displayName)
$manifest = $manifest.Replace("__PROTOCOL_SCHEME__", $identity.protocolScheme)
$manifest = $manifest.Replace("__VERSION__", $identity.version)

function Build-Arch([string]$arch, [string]$rid) {
  $electronOut = Join-Path $repo "release\store-$arch"
  if (Test-Path $electronOut) { Remove-Item $electronOut -Recurse -Force }
  & npx electron-builder --win dir --$arch --config.productName=StrapStats --config.directories.output="release/store-$arch"
  if ($LASTEXITCODE -ne 0) { throw "electron-builder failed for $arch ($LASTEXITCODE)." }
  $unpacked = Join-Path $electronOut "win-unpacked"
  if (-not (Test-Path (Join-Path $unpacked "StrapStats.exe"))) {
    throw "Expected StrapStats.exe in $unpacked."
  }

  $publish = Join-Path $out "publish-$arch"
  & dotnet publish (Join-Path $repo "widget\WhoopWidget.Provider\WhoopWidget.Provider.csproj") -c Release -r $rid `
    -p:SelfContained=true `
    -p:WindowsAppSDKSelfContained=true `
    -p:GenerateAppxPackageOnBuild=false `
    -p:WindowsPackageType=None `
    -p:EnableMsixTooling=false `
    -o $publish
  if ($LASTEXITCODE -ne 0) { throw "Provider publish failed for $rid ($LASTEXITCODE)." }

  $layout = Join-Path $out "layout-$arch"
  New-Item -ItemType Directory -Force -Path $layout | Out-Null
  Copy-Item (Join-Path $unpacked "*") $layout -Recurse -Force
  $providerDir = Join-Path $layout "provider"
  New-Item -ItemType Directory -Force -Path $providerDir | Out-Null
  Copy-Item (Join-Path $publish "*") $providerDir -Recurse -Force
  $assets = Join-Path $layout "Assets"
  New-Item -ItemType Directory -Force -Path $assets | Out-Null
  Copy-Item (Join-Path $repo "widget\WhoopWidget.Provider\Assets\*") $assets -Force
  Set-Content -Path (Join-Path $layout "AppxManifest.xml") -Value $manifest -Encoding utf8

  $msix = Join-Path $packages "StrapStats_$arch.msix"
  & $makeappx pack /d $layout /p $msix /o
  if ($LASTEXITCODE -ne 0) { throw "makeappx pack failed for $arch ($LASTEXITCODE)." }
  return $msix
}

$built = @()
$built += Build-Arch "x64" "win-x64"
$built += Build-Arch "arm64" "win-arm64"

if ($PfxPath -and (Test-Path $PfxPath)) {
  if (-not $signtool) { throw "Could not find signtool.exe." }
  foreach ($msix in $built) {
    & $signtool sign /fd SHA256 /f $PfxPath /p $PfxPassword $msix
    if ($LASTEXITCODE -ne 0) { throw "signtool failed for $msix ($LASTEXITCODE)." }
  }
}

$bundle = Join-Path $out "StrapStats.msixbundle"
& $makeappx bundle /d $packages /p $bundle /o
if ($LASTEXITCODE -ne 0) { throw "makeappx bundle failed ($LASTEXITCODE)." }
if ($PfxPath -and (Test-Path $PfxPath)) {
  & $signtool sign /fd SHA256 /f $PfxPath /p $PfxPassword $bundle
  if ($LASTEXITCODE -ne 0) { throw "signtool failed for the bundle ($LASTEXITCODE)." }
}
Write-Host "Store bundle: $bundle"
