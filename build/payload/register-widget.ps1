# Called by the setup program. People do not run this file themselves.
param(
  [Parameter(Mandatory = $true)][string]$Msix,
  [string]$Cer = ""
)
$ErrorActionPreference = "Stop"
if (-not (Test-Path $Msix)) { throw "Missing package: $Msix" }
if ($Cer -and (Test-Path $Cer)) {
  Import-Certificate -FilePath $Cer -CertStoreLocation Cert:\CurrentUser\TrustedPeople | Out-Null
}
Add-AppxPackage -Path $Msix -ForceUpdateFromAnyVersion
foreach ($name in @("Widgets", "WidgetService")) {
  Get-Process -Name $name -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
}
Write-Host "Registered the WHOOP lock screen widget."
