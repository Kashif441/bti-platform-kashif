# vpn_monitor.ps1
# Generic VPN detector: watches public IP.
# Any VPN (ProtonVPN, NordVPN, WireGuard, OpenVPN, etc.) changes the public IP.
# connect fires when IP changes from baseline; disconnect fires when it returns.
# Run once at startup — keep it in the background.

$BTI_API   = "http://localhost:8000/api/v1/connectors/vpn"
$USERNAME  = $env:USERNAME
$POLL_SEC  = 5      # how often to check (seconds)

function Get-PublicIP {
    try {
        return (Invoke-RestMethod "https://api.ipify.org?format=json" -TimeoutSec 4).ip
    } catch {
        return $null
    }
}

function Report-VpnEvent($action, $oldIp, $newIp) {
    $body = @{
        user_id     = $USERNAME
        action      = $action
        client_ip   = if ($action -eq "connect") { $newIp } else { $oldIp }
        vpn_gateway = "Generic VPN (IP change detected)"
        location    = "PK"
    } | ConvertTo-Json

    try {
        $r = Invoke-RestMethod -Uri $BTI_API -Method POST -Body $body -ContentType "application/json" -TimeoutSec 8
        Write-Output "[BTI VPN] $action reported (${oldIp} → ${newIp}) event_id=$($r.event_id)"
    } catch {
        Write-Output "[BTI VPN] Failed to report ${action}: $_"
    }
}

# ── startup: get baseline IP ──────────────────────────────────────────────────
Write-Output "[BTI VPN] Waiting for network..."
$baselineIP = $null
while (-not $baselineIP) {
    $baselineIP = Get-PublicIP
    if (-not $baselineIP) { Start-Sleep -Seconds 3 }
}

$currentIP    = $baselineIP
$vpnConnected = $false

Write-Output "[BTI VPN] Baseline IP: $baselineIP  — monitoring for changes every ${POLL_SEC}s"

# ── main loop ────────────────────────────────────────────────────────────────
while ($true) {
    Start-Sleep -Seconds $POLL_SEC

    $newIP = Get-PublicIP
    if (-not $newIP) { continue }   # network blip — skip

    if ($newIP -ne $currentIP) {
        $prevIP    = $currentIP
        $currentIP = $newIP

        if (-not $vpnConnected -and $newIP -ne $baselineIP) {
            # IP left baseline → VPN (or proxy) connected
            $vpnConnected = $true
            Write-Output "[BTI VPN] CONNECTED  ($prevIP → $newIP)"
            Report-VpnEvent "connect" $prevIP $newIP

        } elseif ($vpnConnected -and $newIP -eq $baselineIP) {
            # IP returned to baseline → VPN disconnected
            $vpnConnected = $false
            Write-Output "[BTI VPN] DISCONNECTED  ($prevIP → $newIP)"
            Report-VpnEvent "disconnect" $prevIP $newIP

        } else {
            # IP changed but neither pattern (e.g. server-side IP rotation inside VPN)
            Write-Output "[BTI VPN] IP changed (${prevIP} → ${newIP}) — no state change"
        }
    }
}
