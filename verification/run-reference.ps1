param(
    [Parameter(Mandatory)][string]$Save,
    [string]$GameRoot = "$PSScriptRoot\..\..\DSP-Test",
    [ValidateRange(30,600)][int]$TimeoutSeconds = 180
)
$ErrorActionPreference = "Stop"
$root = (Resolve-Path -LiteralPath $GameRoot).Path
$data = Join-Path $root GameData
if ((Get-Content "$root/Configs/path.txt" -Raw).Trim() -ne $data) { throw "Check isolated test profile" }
if (!(Get-Process steam -ErrorAction SilentlyContinue)) { throw "Start Steam first" }
$Save = (Resolve-Path -LiteralPath $Save).Path
if (![IO.File]::Exists($Save) -or [IO.Path]::GetExtension($Save) -ne ".dsv") { throw "Expected a test .dsv" }
$plugin = Join-Path $root "BepInEx/plugins/EjectorHarness.dll"
if (![Text.Encoding]::Unicode.GetString([IO.File]::ReadAllBytes($plugin)).Contains("-dspReferenceRun") -and
    ![Text.Encoding]::Unicode.GetString([IO.File]::ReadAllBytes($plugin), 1, (Get-Item $plugin).Length - 1).Contains("-dspReferenceRun")) {
    throw "Install the reference-capable Harness before loading a save"
}
if (!("DspDesktop" -as [type])) { Add-Type -Path "$PSScriptRoot/scripts/DspDesktop.cs" }
$run = [guid]::NewGuid()
$work = Join-Path $data "automation/$($run.ToString('N'))"
$profile = Join-Path $work "Dyson Sphere Program"
$lock = [IO.File]::Open("$data/automation.lock", "OpenOrCreate", "ReadWrite", "None")
try {
    if (Get-Process DSPGAME -ErrorAction SilentlyContinue) { throw "Game already running" }
    New-Item -ItemType Directory -Path "$profile/Save" | Out-Null
    Copy-Item -LiteralPath "$data/Dyson Sphere Program/options.xml" -Destination $profile
    $copy = Join-Path $profile "Save/reference.dsv"
    try {
        Copy-Item -LiteralPath $Save -Destination $copy
        [DspDesktop]::Run($root, $run, $TimeoutSeconds, $true)
        $file = Get-ChildItem "$work/results" -Filter "reference-*.json"
        if ($file.Count -ne 1) { throw "No unique capture in $work/results" }
        Write-Output $file.FullName
    } finally {
        if (Test-Path -LiteralPath $copy) { Remove-Item -LiteralPath $copy }
    }
} finally { $lock.Dispose() }
