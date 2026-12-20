param(
    [string]$ApiHost = "",
    [int]$Port = 8081
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$ProjectDir = Join-Path $RepoRoot "mobile-civilian"

if ([string]::IsNullOrWhiteSpace($ApiHost)) {
    $network = Get-NetIPConfiguration |
        Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq "Up" } |
        Select-Object -First 1
    if ($network -and $network.IPv4Address) {
        $ApiHost = $network.IPv4Address[0].IPAddress
    }
}

if ([string]::IsNullOrWhiteSpace($ApiHost)) {
    throw "Could not detect your LAN IPv4 address. Run ipconfig and pass -ApiHost <IPv4>, for example -ApiHost 192.168.1.5."
}

if (-not (Test-Path (Join-Path $ProjectDir "node_modules\expo\package.json"))) {
    throw "Expo is not installed in mobile-civilian. Run 'npm.cmd install' inside mobile-civilian first."
}
if (-not (Test-Path (Join-Path $ProjectDir "node_modules\expo-asset\package.json"))) {
    throw "expo-asset is missing. Run 'npx.cmd expo install expo-asset' after npm install inside mobile-civilian."
}

$env:EXPO_PUBLIC_API_BASE_URL = "http://${ApiHost}:8000"
$env:EXPO_PUBLIC_WS_URL = "ws://${ApiHost}:8000/ws/command"

Write-Host "Civilian Expo Go" -ForegroundColor Green
Write-Host "API: $env:EXPO_PUBLIC_API_BASE_URL"
Write-Host "WebSocket: $env:EXPO_PUBLIC_WS_URL"
Write-Host "Metro port: $Port"
Write-Host "Open on your phone: http://${ApiHost}:$Port/status"

Push-Location $ProjectDir
try {
    & npx.cmd expo start --go --lan --clear --port $Port
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
finally {
    Pop-Location
}
