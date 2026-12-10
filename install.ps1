# CI Story Studio setup: checks prerequisites, installs dependencies, installs the agent and the ci-brand skill.
# Usage (from the repo root): powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$ok = $true
function Check($label, [scriptblock]$test, $hint) {
  $pass = $false
  try { $pass = [bool](& $test) } catch { $pass = $false }
  Write-Output ("{0} {1}{2}" -f ($(if ($pass) { '[ok]  ' } else { '[MISS]' })), $label, $(if (-not $pass -and $hint) { "  -> $hint" } else { '' }))
  if (-not $pass) { $script:ok = $false }
}
# Optional pieces: a miss is a note, not a blocker.
function Optional($label, [scriptblock]$test, $hint) {
  $pass = $false
  try { $pass = [bool](& $test) } catch { $pass = $false }
  Write-Output ("{0} {1}{2}" -f ($(if ($pass) { '[ok]  ' } else { '[note]' })), $label, $(if (-not $pass -and $hint) { "  -> $hint" } else { '' }))
}

Write-Output 'Prerequisites'
Check 'Node.js 22 or later' { [int]((node --version) -replace '^v(\d+).*', '$1') -ge 22 } 'install Node.js LTS'
Check 'ffmpeg on PATH' { (Get-Command ffmpeg -ErrorAction SilentlyContinue) -ne $null } 'winget install Gyan.FFmpeg'
Check 'Google Chrome' { Test-Path 'C:\Program Files\Google\Chrome\Application\chrome.exe' } 'install Chrome (or set CHROME_PATH)'
Check 'Python with python-pptx and python-docx' { python -c "import pptx, docx, PIL, lxml" 2>$null; $LASTEXITCODE -eq 0 } 'python -m pip install python-pptx python-docx pillow lxml'
Check 'PowerPoint (COM)' { Test-Path 'Registry::HKEY_CLASSES_ROOT\PowerPoint.Application' } 'needed for deck QA renders and encrypted sources'
Optional 'PPTX Builder at C:\tools\pptx-builder-agent (case slide and story deck)' { Test-Path 'C:\tools\pptx-builder-agent\src\cli.ts' } 'without it, builds skip the case slide and story deck; ask the maintainer for access'
Optional 'Process Map Builder privacy-lint' { Test-Path 'C:\tools\process-map-agent\cli.py' } 'external decks skip privacy-lint without it'

Write-Output "`nDependencies"
if (-not (Test-Path (Join-Path $root 'node_modules'))) {
  Push-Location $root; npm ci --no-audit --no-fund; Pop-Location
}
Write-Output '[ok]   node_modules'
$cache = Join-Path $root 'node_modules\@huggingface\transformers\.cache'
if (Test-Path $cache) { Write-Output '[ok]   voice and speech-recognition models cached' }
else { Write-Output '[note] the first video build downloads the Kokoro voice and Whisper models (about 1.2 GB)' }

Write-Output "`nAgent and skills"
$agents = Join-Path $env:USERPROFILE '.copilot\agents'
$skills = Join-Path $env:USERPROFILE '.copilot\skills'
New-Item -ItemType Directory -Force -Path $agents, (Join-Path $skills 'ci-brand') | Out-Null
Copy-Item (Join-Path $root '.github\agents\ci-story-studio.agent.md') (Join-Path $agents 'ci-story-studio.agent.md') -Force
Copy-Item (Join-Path $root 'skills\ci-brand\SKILL.md') (Join-Path $skills 'ci-brand\SKILL.md') -Force
Write-Output "[ok]   agent  -> $agents\ci-story-studio.agent.md"
Write-Output "[ok]   skill  -> $skills\ci-brand\SKILL.md"

$library = Join-Path $env:USERPROFILE 'OneDrive - Microsoft\CI Central - CI Education (Roadshows & Marketing Materials)\Customer Zero AI Agent'
if (Test-Path $library) { New-Item -ItemType Directory -Force -Path (Join-Path $library 'stories') | Out-Null; Write-Output "[ok]   story library -> $library\stories" }
else { Write-Output "[note] story library not synced at $library (set CI_STORY_LIBRARY to use another folder)" }

Write-Output ''
if ($ok) { Write-Output 'Ready. In a Copilot chat, pick the "CI Story Studio" agent.' } else { Write-Output 'Fix the [MISS] items above, then run install.ps1 again.' }
