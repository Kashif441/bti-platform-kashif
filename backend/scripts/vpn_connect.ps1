# vpn_connect.ps1
# Run by Task Scheduler when a VPN connection is established.
# Reports the VPN login event to BTI backend.

$BTI_API = "http://localhost:8000/api/v1/connectors/vpn"
$USERNAME = $env:USERNAME

# Get the public IP before tunnel (best effort)
try {
    $PublicIP = (Invoke-RestMethod -Uri "https://api.ipify.org?format=json" -TimeoutSec 5).ip
} catch {
    $PublicIP = "unknown"
}

# Get VPN adapter info
$VpnAdapter = Get-NetAdapter | Where-Object { $_.InterfaceDescription -like "*WAN Miniport*" -or $_.InterfaceDescription -like "*VPN*" } | Where-Object { $_.Status -eq "Up" } | Select-Object -First 1
$VpnGateway = if ($VpnAdapter) { $VpnAdapter.InterfaceDescription } else { "Windows VPN" }

$Hour = (Get-Date).Hour
$AfterHours = ($Hour -lt 8 -or $Hour -ge 18)

$Payload = @{
    user_id     = $USERNAME
    action      = "connect"
    client_ip   = $PublicIP
    vpn_gateway = $VpnGateway
    location    = "PK"
    bytes_in    = 0
    bytes_out   = 0
} | ConvertTo-Json

try {
    $Response = Invoke-RestMethod -Uri $BTI_API -Method POST -Body $Payload -ContentType "application/json" -TimeoutSec 10
    Write-EventLog -LogName Application -Source "BTI-VPN" -EntryType Information -EventId 1001 `
        -Message "BTI VPN Connect reported: event_id=$($Response.event_id) ip=$PublicIP" -ErrorAction SilentlyContinue
    Write-Output "BTI VPN Connect reported: event_id=$($Response.event_id)"
} catch {
    Write-Output "BTI VPN report failed: $_"
}
