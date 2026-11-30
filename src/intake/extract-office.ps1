param(
  [Parameter(Mandatory = $true)][string[]]$Files,
  [Parameter(Mandatory = $true)][string]$OutDir
)
# Extracts text from Office files through the user's own Office apps (COM), so MIP-encrypted files the user can open
# are readable. Opens a local temp copy read-only and never saves. Writes <OutDir>\<name>.txt per file:
#   pptx: "## Slide N" blocks with every text frame (grouped shapes included), table cells and speaker notes.
#   docx: paragraphs prefixed by their style name, then tables row by row.
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$tmp = Join-Path $env:TEMP ("cz-extract-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$beforePpt = @(Get-Process POWERPNT -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$beforeWord = @(Get-Process WINWORD -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$ppt = $null; $word = $null

function Get-ShapeText($shape, $sb) {
  try {
    if ($shape.Type -eq 6) { foreach ($s in $shape.GroupItems) { Get-ShapeText $s $sb }; return }
    if ($shape.HasTable) {
      $t = $shape.Table
      for ($r = 1; $r -le $t.Rows.Count; $r++) {
        $cells = @(); for ($c = 1; $c -le $t.Columns.Count; $c++) { $cells += $t.Cell($r, $c).Shape.TextFrame.TextRange.Text.Trim() }
        [void]$sb.AppendLine('[row] ' + ($cells -join ' | '))
      }
      return
    }
    if ($shape.HasTextFrame -and $shape.TextFrame.HasText) {
      $txt = $shape.TextFrame.TextRange.Text -replace "`r", "`n" -replace "`v", "`n"
      [void]$sb.AppendLine($txt.Trim())
    }
  } catch { [void]$sb.AppendLine("[unreadable shape: $($_.Exception.Message)]") }
}

try {
  foreach ($f in $Files) {
    $base = [IO.Path]::GetFileNameWithoutExtension($f)
    $ext = [IO.Path]::GetExtension($f).ToLowerInvariant()
    $local = Join-Path $tmp ([IO.Path]::GetFileName($f))
    Copy-Item -LiteralPath $f -Destination $local -Force
    $sb = New-Object System.Text.StringBuilder
    [void]$sb.AppendLine("# Source: $f")
    if ($ext -in '.pptx', '.ppt') {
      if (-not $ppt) { $ppt = New-Object -ComObject PowerPoint.Application }
      $pres = $ppt.Presentations.Open($local, -1, 0, 0)
      try {
        foreach ($slide in $pres.Slides) {
          [void]$sb.AppendLine(''); [void]$sb.AppendLine("## Slide $($slide.SlideIndex)")
          foreach ($shape in $slide.Shapes) { Get-ShapeText $shape $sb }
          try {
            $notes = $slide.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text.Trim()
            if ($notes) { [void]$sb.AppendLine("[notes] " + ($notes -replace "`r", ' ')) }
          } catch {}
        }
      } finally { $pres.Close() }
    } elseif ($ext -in '.docx', '.doc') {
      if (-not $word) { $word = New-Object -ComObject Word.Application; $word.Visible = $false; $word.DisplayAlerts = 0 }
      $doc = $word.Documents.Open($local, $false, $true, $false)
      try {
        foreach ($p in $doc.Paragraphs) {
          $t = $p.Range.Text.Trim()
          if ($t) { [void]$sb.AppendLine("($($p.Style.NameLocal)) $t") }
        }
        foreach ($table in $doc.Tables) {
          [void]$sb.AppendLine('[table]')
          foreach ($row in $table.Rows) {
            $cells = @(); foreach ($cell in $row.Cells) { $cells += ($cell.Range.Text -replace "[\r\a]", ' ').Trim() }
            [void]$sb.AppendLine('[row] ' + ($cells -join ' | '))
          }
        }
      } finally { $doc.Close([ref]0) }
    } else {
      [void]$sb.AppendLine("[skipped: unsupported extension $ext]")
    }
    $out = Join-Path $OutDir ($base + '.txt')
    [IO.File]::WriteAllText($out, $sb.ToString(), [Text.UTF8Encoding]::new($false))
    Write-Output ("{0} -> {1} ({2:N0} chars)" -f [IO.Path]::GetFileName($f), $out, $sb.Length)
  }
} finally {
  # PowerPoint and Word are single-instance and may be shared with other scripts: quit only when nothing else is open.
  if ($ppt) { $n = 0; try { $n = $ppt.Presentations.Count } catch { }; if ($n -eq 0) { try { $ppt.Quit() } catch { } }; [System.Runtime.InteropServices.Marshal]::ReleaseComObject($ppt) | Out-Null }
  if ($word) { $n = 0; try { $n = $word.Documents.Count } catch { }; if ($n -eq 0) { try { $word.Quit([ref]0) } catch { } }; [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null }
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
