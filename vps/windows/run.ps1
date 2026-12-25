param(
    [string]$Mode = ""
)

$ErrorActionPreference = "Stop"
$VpsDir = Split-Path -Parent $PSScriptRoot
$Entry = Join-Path $VpsDir "index.mjs"

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
    Write-Error "Node.js 22+ is required. Install Node.js from https://nodejs.org/"
    exit 1
}

$major = [int](& node -p 'process.versions.node.split(".")[0]')
if ($major -lt 22) {
    Write-Error "Node.js 22+ is required (found $(& node -v))."
    exit 1
}

$argsList = @($Entry)
if ($Mode -ne "") {
    $argsList += @("--mode", $Mode)
}

Push-Location $VpsDir
try {
    & node @argsList
} finally {
    Pop-Location
}
