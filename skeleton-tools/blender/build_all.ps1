# Build final character assets straight into the app object folders (full quality, baked textures),
# then optimize each model for the browser (skeleton-tools/scripts/optimize-models.mjs).
#   powershell -File skeleton-tools/blender/build_all.ps1 [-Only "viper,lavars-normal"] [-PreviewRoot $env:TEMP\inob_previews]
param([string]$Only = "", [string]$PreviewRoot = "$env:TEMP\inob_previews")
$blender = "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$jobs = [ordered]@{
    "dr-bonez"         = @("dr-bonez\blender\build_dr_bonez.py", "dr-bonez\objects\dr-bonez", @())
    "viper"            = @("slash-it-out\blender\build_viper.py", "slash-it-out\objects\viper", @())
    "lavars-normal"    = @("slash-it-out\blender\build_lavars.py", "slash-it-out\objects\lavars-normal", @("--form", "normal"))
    "lavars-rage"      = @("slash-it-out\blender\build_lavars.py", "slash-it-out\objects\lavars-rage", @("--form", "rage"))
    "aegis-normal"     = @("slash-it-out\blender\build_aegis.py", "slash-it-out\objects\aegis-normal", @("--form", "normal"))
    "aegis-weaponized" = @("slash-it-out\blender\build_aegis.py", "slash-it-out\objects\aegis-weaponized", @("--form", "weaponized"))
}
$want = if ($Only) { $Only -split "," } else { $jobs.Keys }
foreach ($name in $want) {
    $j = $jobs[$name]
    if (-not $j) { Write-Host "unknown: $name"; continue }
    $script = Join-Path $root $j[0]; $out = Join-Path $root $j[1]; $prev = Join-Path $PreviewRoot $name
    New-Item -ItemType Directory -Force $out, $prev | Out-Null
    $t0 = Get-Date
    $args2 = @("-b", "--python", $script, "--", $out, "--preview", $prev) + $j[2]
    Start-Process -FilePath $blender -ArgumentList $args2 -RedirectStandardOutput "$prev\log.txt" -RedirectStandardError "$prev\err.txt" -WindowStyle Hidden -Wait
    $rep = Get-Content "$prev\log.txt", "$prev\err.txt" | Select-String -Pattern "REPORT|Traceback|Error:" | Where-Object { $_.Line -notmatch "HIPEW" } | ForEach-Object { $_.Line.Substring(0, [Math]::Min(160, $_.Line.Length)) }
    # shrink for the browser: WebP textures + meshopt geometry (VRM data is kept)
    $model = Get-ChildItem $out -File | Where-Object { $_.Name -in "model.glb", "model.vrm" } | Select-Object -First 1
    $opt = if ($model) { & node (Join-Path $root "skeleton-tools\scripts\optimize-models.mjs") $model.FullName 2>&1 | Select-String "MB" | Select-Object -Last 1 } else { "no model" }
    "{0}: {1:n0} s  {2}  | optimized: {3}" -f $name, ((Get-Date) - $t0).TotalSeconds, ($rep -join " | "), $opt
}
