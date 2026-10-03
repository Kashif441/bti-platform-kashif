# vpn_disconnect.ps1
# Run by Task Scheduler when a VPN connection is dropped.
# Reports the VPN disconnect event to BTI backend.

$BTI_API = "http://localhost:8000/api/v1/connectors/vpn"
$USERNAME = $env:USERNAME

$Payload = @{
    user_id          = $USERNAME
    action           = "disconnect"
    client_ip        = "unknown"
    vpn_gateway      = "Windows VPN"
    location         = "PK"
    bytes_in         = 0
    bytes_out        = 0
    duration_seconds = 0
} | ConvertTo-Json

try {
    $Response = Invoke-RestMethod -Uri $BTI_API -Method POST -Body $Payload -ContentType "application/json" -TimeoutSec 10
    Write-Output "BTI VPN Disconnect reported: event_id=$($Response.event_id)"
} catch {
    Write-Output "BTI VPN report failed: $_"
}
