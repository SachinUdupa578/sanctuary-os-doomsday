param(
    [string]$ApiHost = "127.0.0.1",
    [int]$VitePort = 5173,
    [int[]]$MetroPorts = @(8081, 8082)
)

$ErrorActionPreference = "Continue"

function Test-HttpEndpoint([string]$Name, [string]$Url) {
    try {
        $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5
        Write-Host "PASS $Name ($Url) -> HTTP $($response.StatusCode)" -ForegroundColor Green
    }
    catch {
        Write-Host "FAIL $Name ($Url) -> $($_.Exception.Message)" -ForegroundColor Red
    }
}

Test-HttpEndpoint "FastAPI health" "http://${ApiHost}:8000/health"
Test-HttpEndpoint "Vite dev server" "http://${ApiHost}:${VitePort}/"
foreach ($port in $MetroPorts) {
    Test-HttpEndpoint "Expo Metro status $port" "http://${ApiHost}:${port}/status"
}

Write-Host "Phone checks: open http://<PC-LAN-IP>:8000/health and http://<PC-LAN-IP>:<MetroPort>/status in the phone browser." -ForegroundColor Cyan
Write-Host "If PC-local checks pass but phone checks fail, investigate Windows Firewall, Wi-Fi client isolation, or VPN routing." -ForegroundColor Yellow
