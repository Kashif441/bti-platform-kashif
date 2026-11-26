# BTI VPN Native Messaging Host — Windows Registration Script
#
# Run this ONCE after:
#   1. Installing the BTI Endpoint Agent
#   2. Loading the companion extension in Chrome (Developer Mode → Load unpacked)
#   3. Copying the extension ID from chrome://extensions
#
# Usage (run as the monitoring user, NOT as admin):
#   powershell -ExecutionPolicy Bypass -File register-host.ps1 -ExtensionId "abcdef..."
#
# To unregister:
#   powershell -ExecutionPolicy Bypass -File register-host.ps1 -Unregister

param(
    [string]$ExtensionId = "",
    [switch]$Unregister  = $false
)

$RegKey   = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.bti.vpn.host"
$HostName = "com.bti.vpn.host"
$Manifest = Join-Path $PSScriptRoot "com.bti.vpn.host.json"

if ($Unregister) {
    if (Test-Path $RegKey) {
        Remove-Item -Path $RegKey -Recurse -Force
        Write-Host "[$HostName] Unregistered from Chrome native messaging."
    } else {
        Write-Host "[$HostName] Was not registered."
    }
    exit 0
}

# ── Validate extension ID ─────────────────────────────────────────────────────

if (-not $ExtensionId) {
    Write-Host ""
    Write-Host "No extension ID provided."
    Write-Host ""
    Write-Host "Steps:"
    Write-Host "  1. Open Chrome and go to: chrome://extensions"
    Write-Host "  2. Enable 'Developer mode' (top right toggle)"
    Write-Host "  3. Click 'Load unpacked' and select the companion-extension folder"
    Write-Host "  4. Copy the extension ID shown under 'BTI Proxy Monitor'"
    Write-Host "  5. Run: powershell -ExecutionPolicy Bypass -File register-host.ps1 -ExtensionId YOUR_ID"
    Write-Host ""
    exit 1
}

if ($ExtensionId -notmatch '^[a-p]{32}$') {
    Write-Error "Extension ID must be 32 lowercase letters (a-p). Got: $ExtensionId"
    exit 1
}

# ── Update manifest with the real extension ID and absolute host path ─────────
# Chrome native messaging on Windows requires an absolute path in the manifest.

$HostExe = Join-Path $PSScriptRoot "bti-vpn-host-win.exe"
if (-not (Test-Path $HostExe)) {
    Write-Error "Native host executable not found: $HostExe`nEnsure bti-vpn-host-win.exe is in the same folder as this script."
    exit 1
}

$manifestContent = Get-Content $Manifest -Raw | ConvertFrom-Json
$manifestContent.path            = $HostExe
$manifestContent.allowed_origins = @("chrome-extension://$ExtensionId/")
$manifestContent | ConvertTo-Json -Depth 4 | Set-Content $Manifest -Encoding UTF8
Write-Host "[$HostName] Updated manifest path:            $HostExe"
Write-Host "[$HostName] Updated manifest allowed_origins: chrome-extension://$ExtensionId/"

# ── Register in Windows registry (HKCU — no admin required) ──────────────────

New-Item -Path $RegKey -Force | Out-Null
Set-ItemProperty -Path $RegKey -Name "(Default)" -Value $Manifest
Write-Host "[$HostName] Registered at: $RegKey"
Write-Host "[$HostName] Manifest path: $Manifest"
Write-Host ""
Write-Host "Registration complete. Restart Chrome to activate."
Write-Host "Verify with: Get-ItemProperty -Path '$RegKey'"
