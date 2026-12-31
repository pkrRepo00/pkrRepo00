$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
dotnet run --project tests/WinMaintain.Tests -c Release
if ($LASTEXITCODE -ne 0) { throw 'Tests failed' }
dotnet publish src/WinMaintain.App -c Release -r win-x64 --self-contained true -o artifacts/win-x64
if ($LASTEXITCODE -ne 0) { throw 'Publish failed' }
Get-FileHash artifacts/win-x64/WinMaintain.exe -Algorithm SHA256
