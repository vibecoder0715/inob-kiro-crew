# Tile preview PNGs into one contact sheet (for quick review).
#   powershell -File tools/blender/montage.ps1 -Dir <png dir> -Out <sheet.png> [-Names a,b,c] [-Cell 400] [-Cols 4]
param([string]$Dir, [string]$Out, [string[]]$Names, [int]$Cell = 400, [int]$Cols = 4)
Add-Type -AssemblyName System.Drawing
$Names = @($Names | ForEach-Object { $_ -split "," } | Where-Object { $_ })
$files = if ($Names) { $Names | ForEach-Object { Join-Path $Dir "$_.png" } } else { (Get-ChildItem $Dir -Filter *.png | Sort-Object Name).FullName }
$files = @($files | Where-Object { Test-Path $_ })
$rows = [Math]::Ceiling($files.Count / $Cols)
$sheet = New-Object System.Drawing.Bitmap ($Cols * $Cell), ($rows * $Cell)
$g = [System.Drawing.Graphics]::FromImage($sheet)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.Clear([System.Drawing.Color]::Black)
$font = New-Object System.Drawing.Font "Arial", 11
for ($i = 0; $i -lt $files.Count; $i++) {
  $img = [System.Drawing.Image]::FromFile($files[$i])
  $s = [Math]::Min($Cell / $img.Width, $Cell / $img.Height)
  $w = [int]($img.Width * $s); $h = [int]($img.Height * $s)
  $x = ($i % $Cols) * $Cell + [int](($Cell - $w) / 2); $y = [Math]::Floor($i / $Cols) * $Cell + [int](($Cell - $h) / 2)
  $g.DrawImage($img, $x, $y, $w, $h)
  $g.DrawString([IO.Path]::GetFileNameWithoutExtension($files[$i]), $font, [System.Drawing.Brushes]::Yellow, ($i % $Cols) * $Cell + 4, [Math]::Floor($i / $Cols) * $Cell + 4)
  $img.Dispose()
}
$sheet.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $sheet.Dispose()
