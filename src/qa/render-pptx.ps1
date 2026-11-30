param(
  [Parameter(Mandatory = $true)][string[]]$Files,
  [Parameter(Mandatory = $true)][string]$OutDir,
  [int]$Width = 1600
)
# Renders each deck to PNGs via PowerPoint COM (read-only, from a local temp copy to dodge OneDrive stale caches).
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$tmp = Join-Path $env:TEMP ("cz-render-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$before = @(Get-Process POWERPNT -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$ppt = New-Object -ComObject PowerPoint.Application
try {
  foreach ($f in $Files) {
    $name = [IO.Path]::GetFileNameWithoutExtension($f) -replace '[^A-Za-z0-9]+', '-'
    $local = Join-Path $tmp ([IO.Path]::GetFileName($f))
    Copy-Item -LiteralPath $f -Destination $local -Force
    $pres = $ppt.Presentations.Open($local, -1, 0, 0)
    try {
      $w = $pres.PageSetup.SlideWidth; $h = $pres.PageSetup.SlideHeight
      $height = [int][math]::Round($Width * $h / $w)
      $dest = Join-Path $OutDir $name
      New-Item -ItemType Directory -Force -Path $dest | Out-Null
      for ($i = 1; $i -le $pres.Slides.Count; $i++) {
        $pres.Slides.Item($i).Export((Join-Path $dest ("slide-{0:D2}.png" -f $i)), 'PNG', $Width, $height)
      }
      Write-Output ("{0}: {1} slides, {2}x{3}pt -> {4}" -f $name, $pres.Slides.Count, $w, $h, $dest)
    } finally { $pres.Close() }
  }
} finally {
  $ppt.Quit()
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($ppt) | Out-Null
  Start-Sleep -Milliseconds 800
  Get-Process POWERPNT -ErrorAction SilentlyContinue | Where-Object { $before -notcontains $_.Id -and (-not $_.MainWindowTitle -or $_.MainWindowTitle -eq 'PowerPoint') } | ForEach-Object { Stop-Process -Id $_.Id -Force }
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
