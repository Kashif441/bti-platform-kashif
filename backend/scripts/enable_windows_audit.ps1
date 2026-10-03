# enable_windows_audit.ps1
# Run once as Administrator to enable Windows Security Event Log auditing.
# Required for feature-collector.js and live_windows_shipper.py to read real data.

Write-Host "Enabling Windows Security Audit Logging for BTI Platform..." -ForegroundColor Cyan

auditpol /set /subcategory:"Logon"            /success:enable /failure:enable
auditpol /set /subcategory:"Logoff"           /success:enable
auditpol /set /subcategory:"File System"      /success:enable
auditpol /set /subcategory:"Process Creation" /success:enable
auditpol /set /subcategory:"Removable Storage" /success:enable /failure:enable

Write-Host ""
Write-Host "Current audit policy:" -ForegroundColor Yellow
auditpol /get /subcategory:"Logon","Logoff","File System","Process Creation","Removable Storage"

Write-Host ""
Write-Host "Done. Restart the BTI Electron agent and live_windows_shipper.py to collect real data." -ForegroundColor Green
