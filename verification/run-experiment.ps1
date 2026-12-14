param(
    [string]$GameRoot = "$PSScriptRoot\..\..\DSP-Test",
    [string]$Scenario,
    [ValidateRange(0,99999999)][int]$GalaxySeed,
    [switch]$AllSolidPlanets,
    [ValidateRange(0,86400)][int]$DurationSeconds = 0,
    [ValidateRange(10,86400)][int]$TimeoutSeconds = 1800
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $GameRoot).Path
$data = Join-Path $root GameData
$run = [guid]::NewGuid()
$work = Join-Path $data "automation\$($run.ToString('N'))"
if (!$Scenario) { $Scenario = Join-Path $data harness-scenario.json }
$config = Get-Content -LiteralPath $Scenario -Raw | ConvertFrom-Json
$points = $config.ejectors
if ($null -ne $config.bindings -or $null -ne $config.ejectorGroups) {
    if ($null -eq $config.bindings -or $null -eq $config.ejectorGroups -or $AllSolidPlanets -or $config.allSolidPlanets -or $points.Count) {
        throw 'Use bindings with ejectorGroups and no global placements'
    }
    $groups = $config.ejectorGroups.PSObject.Properties
    $points = foreach ($group in $groups) {
        if (!$group.Name.Trim() -or !$group.Value.ejectors.Count) { throw "Empty group: $($group.Name)" }
        $group.Value.ejectors
    }
    foreach ($pair in $config.bindings.PSObject.Properties) {
        if ($pair.Name -notmatch '^[1-9][0-9]*$' -or $pair.Value -isnot [array] -or !$pair.Value.Count) {
            throw "Invalid planet binding: $($pair.Name)"
        }
        $seen = [Collections.Generic.HashSet[string]]::new()
        foreach ($key in $pair.Value) {
            if ($groups.Name -cnotcontains $key -or !$seen.Add($key)) { throw "Unknown or repeated group: $key" }
        }
    }
}
foreach ($e in $points) {
    foreach ($field in 'latitudeDeg','longitudeDeg') {
        $limit = if ($field -eq 'latitudeDeg') { 90 } else { 180 }
        $value = $e.$field
        if ($value -isnot [ValueType] -or $value -is [bool] -or
            !([double]$value -ge -$limit -and [double]$value -le $limit)) {
            throw "Each ejector requires numeric $field in [-$limit, $limit]"
        }
    }
}
if (!$config.enabled -or !$config.quitWhenDone) { throw 'Require enabled and quitWhenDone' }
if ($DurationSeconds) { $config.durationSeconds = $DurationSeconds }
if ((Get-Content "$root\Configs\path.txt" -Raw).Trim() -ne $data) { throw 'Check Configs/path.txt' }
if ($PSBoundParameters.ContainsKey('GalaxySeed')) {
    $config | Add-Member galaxySeed $GalaxySeed -Force
}
if ($AllSolidPlanets) { $config | Add-Member allSolidPlanets $true -Force }
if (!(Get-Process steam -ErrorAction SilentlyContinue)) { throw 'Start Steam and sign in first' }
if (!('DspDesktop' -as [type])) {
    Add-Type -Path "$PSScriptRoot\scripts\DspDesktop.cs"
}
$lock = [IO.File]::Open("$data\automation.lock",'OpenOrCreate','ReadWrite','None')
try {
    if (Get-Process DSPGAME -ErrorAction SilentlyContinue) { throw 'DSPGAME already running' }
    $deadline = (Get-Date).AddMinutes(3)
    while (!(Get-ItemPropertyValue HKCU:\Software\Valve\Steam\ActiveProcess ActiveUser -ErrorAction SilentlyContinue)) {
        if ((Get-Date) -ge $deadline) { throw 'Steam login timed out' }
        Start-Sleep -Seconds 3
    }
    Write-Host "Experiment folder: $work"
    New-Item -ItemType Directory -Path $work | Out-Null
    New-Item -ItemType Directory -Path "$work\Dyson Sphere Program" | Out-Null
    $options = "$work\Dyson Sphere Program\options.xml"
    [xml]$xml = Get-Content "$data\Dyson Sphere Program\options.xml" -Raw -Encoding UTF8
    $xml.SelectSingleNode('//BackgroundMute').InnerText = '1'
    $xml.SelectSingleNode('//BackgroundPause').InnerText = '0'
    $xml.Save($options)
    [IO.File]::WriteAllText("$work\scenario.json",($config | ConvertTo-Json -Depth 32))
    [DspDesktop]::Run($root,$run,$TimeoutSeconds)
    if (Select-String -LiteralPath "$work\player.log" -SimpleMatch 'SteamAPI_Init() failed' -Quiet) {
        throw 'Steam initialization failed. Check Steam login and restart the experiment.'
    }
    if (!(Test-Path "$work\results")) { throw "No results. See $work\player.log" }
    $result = Get-ChildItem "$work\results" -Directory | Select-Object -Last 1
    if (!$result) { throw 'No result directory' }
    $dirs = @($result)
    if (Test-Path "$result/status.json") {
        $status = Get-Content "$result/status.json" -Raw | ConvertFrom-Json
        if ($status.status -eq 'NoTargets') {
            Write-Warning "NoTargets. See $work/player.log for skipped planets."
            Write-Output $result.FullName
            return
        }
    }
    if ($config.allSolidPlanets -or $null -ne $config.bindings) { $dirs = @(Get-ChildItem $result.FullName -Directory -Filter 'planet-*') }
    if (!$dirs.Count) { throw 'Missing planet outputs' }
    foreach ($dir in $dirs) {
        foreach ($file in 'summary.json','params.json','shots.csv','timeline.csv') {
            if (!(Get-Item (Join-Path $dir.FullName $file)).Length) { throw "Empty $file" }
        }
        $summary = Get-Content "$($dir.FullName)\summary.json" -Raw | ConvertFrom-Json
        foreach ($e in $summary.ejectors) {
            if (!$e.samples) { throw "No samples on $dir for ejector $($e.ejectorId)" }
        }
    }
    Write-Output $result.FullName
} finally {
    $lock.Dispose()
}
