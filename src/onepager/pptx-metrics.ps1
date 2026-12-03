param(
  [Parameter(Mandatory = $true)][string]$File,
  [Parameter(Mandatory = $true)][string]$Out
)
# Text metrics of every shape as PowerPoint lays it out (read-only, from a local copy next to the output, which also
# dodges OneDrive stale caches): JSON with, per slide and shape, the name, the shape box and the bounds and line
# count of its text, in points.
$ErrorActionPreference = 'Stop'
$outDir = Split-Path -Parent ([IO.Path]::GetFullPath($Out))
$tmp = Join-Path $outDir ("_metrics-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
# PowerPoint is shared: take turns with CI Story Studio's other COM jobs and only quit when nothing else is open.
$lock = New-Object System.Threading.Mutex($false, 'Local\CiStoryStudio-PowerPoint')
try { [void]$lock.WaitOne(900000) } catch [System.Threading.AbandonedMutexException] { }
$before = @(Get-Process POWERPNT -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$ppt = New-Object -ComObject PowerPoint.Application
try {
  $local = Join-Path $tmp ([IO.Path]::GetFileName($File))
  Copy-Item -LiteralPath $File -Destination $local -Force
  $pres = $ppt.Presentations.Open($local, -1, 0, 0)
  try {
    $slides = @()
    for ($i = 1; $i -le $pres.Slides.Count; $i++) {
      $shapes = @()
      foreach ($s in $pres.Slides.Item($i).Shapes) {
        if (-not $s.HasTextFrame -or -not $s.TextFrame.HasText) { continue }
        $tr = $s.TextFrame.TextRange
        $shapes += [ordered]@{
          name = $s.Name; left = $s.Left; top = $s.Top; width = $s.Width; height = $s.Height
          boundTop = $tr.BoundTop; boundHeight = $tr.BoundHeight; boundLeft = $tr.BoundLeft; boundWidth = $tr.BoundWidth
          lines = $tr.Lines().Count; paragraphs = $tr.Paragraphs().Count
        }
      }
      $slides += , @{ slide = $i; shapes = $shapes }
    }
    ConvertTo-Json -InputObject $slides -Depth 6 | Set-Content -LiteralPath $Out -Encoding utf8
  } finally { $pres.Close() }
} finally {
  $others = 0
  try { $others = $ppt.Presentations.Count } catch { }
  if ($others -eq 0) { try { $ppt.Quit() } catch { } }
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($ppt) | Out-Null
  Start-Sleep -Milliseconds 800
  Get-Process POWERPNT -ErrorAction SilentlyContinue | Where-Object { $before -notcontains $_.Id -and (-not $_.MainWindowTitle -or $_.MainWindowTitle -eq 'PowerPoint') } | ForEach-Object { Stop-Process -Id $_.Id -Force }
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
  try { $lock.ReleaseMutex() } catch { }
  $lock.Dispose()
}
