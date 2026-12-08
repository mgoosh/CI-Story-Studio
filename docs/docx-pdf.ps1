param([Parameter(Mandatory = $true)][string]$Docx, [Parameter(Mandatory = $true)][string]$Pdf, [int]$TimeoutSec = 120)
# Word COM: open read-only, export to PDF, close without saving. Runs in a job with a timeout; afterwards removes any
# headless WINWORD left behind (never one with a window title, which is the user's own Word).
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
