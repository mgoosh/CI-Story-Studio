param([Parameter(Mandatory = $true)][string]$Docx, [Parameter(Mandatory = $true)][string]$Pdf, [int]$TimeoutSec = 120)
# Word COM: open read-only, export to PDF, close without saving. Runs in a job with a timeout; afterwards removes any
# headless WINWORD left behind (never one with a window title, which is the user's own Word).
# Word automation can attach to a Word the user already has open, and this script hides and quits the instance it
# drives, so it never runs while the user's Word is open.
$open = @(Get-Process WINWORD -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle })
if ($open.Count) { Write-Output "no pdf written: Word is open ($($open[0].MainWindowTitle)). Close Word, then run npm run guide again for the PDF copy."; exit 1 }
$job = Start-Job -ArgumentList $Docx, $Pdf -ScriptBlock {
  param($docx, $pdf)
  $word = New-Object -ComObject Word.Application
  $word.Visible = $false
  $word.DisplayAlerts = 0
  try {
    $doc = $word.Documents.Open($docx, $false, $true, $false)
    $doc.ExportAsFixedFormat($pdf, 17)
    "pages: $($doc.ComputeStatistics(2))"
    $doc.Close(0)
  } finally {
    $word.Quit()
    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word)
  }
}
if (Wait-Job $job -Timeout $TimeoutSec) { Receive-Job $job } else { Stop-Job $job; Write-Output "TIMEOUT after $TimeoutSec s" }
Remove-Job $job -Force
Start-Sleep -Seconds 2
Get-Process WINWORD -ErrorAction SilentlyContinue | Where-Object { -not $_.MainWindowTitle } | ForEach-Object { Write-Output "stopping headless WINWORD $($_.Id)"; Stop-Process -Id $_.Id -Force }
if (Test-Path $Pdf) { Write-Output "pdf: $Pdf" } else { Write-Output 'no pdf written' }
