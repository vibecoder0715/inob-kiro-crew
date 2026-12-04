# Run a Blender build script headless, wait, print key log lines, and optionally make a contact sheet.
#   powershell -File tools/blender/run.ps1 -Script <build.py> -Out <dir> [-Flags "--fast --model"] [-Sheet "a,b,c"] [-Cols 4]
param([string]$Script, [string]$Out, [string]$Flags = "", [string]$Sheet = "", [int]$Cols = 4, [int]$Cell = 420)
$blender = "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe"
New-Item -ItemType Directory -Force $Out | Out-Null
Remove-Item -Recurse -Force "$Out\p" -ErrorAction SilentlyContinue
$args2 = @("-b", "--python", $Script, "--", "$Out\obj", "--preview", "$Out\p") + ($Flags -split " " | Where-Object { $_ })
$t0 = Get-Date
Start-Process -FilePath $blender -ArgumentList $args2 -RedirectStandardOutput "$Out\log.txt" -RedirectStandardError "$Out\err.txt" -WindowStyle Hidden -Wait
Get-Content "$Out\log.txt", "$Out\err.txt" | Select-String -Pattern "TRIS|REPORT|BAKE|Error|Traceback|line \d|Exception" | Where-Object { $_.Line -notmatch "HIPEW" } | ForEach-Object { $_.Line.Substring(0, [Math]::Min(220, $_.Line.Length)) }
"elapsed: {0:n0} s" -f ((Get-Date) - $t0).TotalSeconds
if ($Sheet) { & "$PSScriptRoot\montage.ps1" -Dir "$Out\p" -Out "$Out\sheet.png" -Names $Sheet -Cols $Cols -Cell $Cell }
