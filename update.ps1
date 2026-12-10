# CI Story Studio update: bring this working copy to the latest toolchain on GitHub and reinstall the agent and skill.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File C:\tools\ci-story-studio\update.ps1 [-Check]
#   -Check   report only: how far behind GitHub this copy is and whether it has local changes; changes nothing.
# Nothing local is lost: changed and new files in the toolchain are saved under work\_local-changes (outside OneDrive,
# ignored by Git: a patch, plus copies of new files) and stashed; local commits are kept on a local/<date> branch.
# Story data never lives here. Any failed step stops the update with a message, before anything else changes.
param([switch]$Check)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
Set-Location $root

if (-not (Test-Path (Join-Path $root '.git'))) {
  Write-Output "$root is not a Git working copy, so it cannot update itself."
  Write-Output 'Rename this folder (to keep anything in it), then install again: see Setup in README.md or the how-to guide.'
  exit 1
}

# Windows PowerShell does not stop on a failing native command: check every git and npm call.
function Run([string]$what, [scriptblock]$cmd) {
  $out = & $cmd
  if ($LASTEXITCODE -ne 0) { throw "$what failed (exit $LASTEXITCODE)" }
  $out
}

try {
  Run 'git fetch' { git fetch origin --prune --quiet } | Out-Null
  $branch = (Run 'git rev-parse' { git rev-parse --abbrev-ref HEAD }).Trim()
  $behind = [int](Run 'git rev-list' { git rev-list --count HEAD..origin/main })
  $ahead = [int](Run 'git rev-list' { git rev-list --count origin/main..HEAD })
  $changed = @(Run 'git status' { git status --porcelain })

  if ($Check) {
    $state = if ($behind -eq 0 -and $ahead -eq 0) { 'up to date' } elseif ($behind -gt 0) { "$behind update(s) on GitHub" } else { 'ahead of GitHub' }
    Write-Output "CI Story Studio: $state (branch $branch$(if ($ahead) { ", $ahead local commit(s)" })$(if ($changed.Count) { ", $($changed.Count) locally changed or new file(s)" }))."
    if ($behind -gt 0) { Write-Output 'Run update.ps1 to update.' }
    exit 0
  }

  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  $before = (Run 'git rev-parse' { git rev-parse HEAD }).Trim()
  $agentFile = Join-Path $root '.github\agents\ci-story-studio.agent.md'
  $agentBefore = (Get-FileHash $agentFile).Hash
  $lockBefore = (Get-FileHash (Join-Path $root 'package-lock.json')).Hash

  # 1. Local changes: changed files as a patch, new files copied, then all of them stashed so the update applies cleanly.
  if ($changed.Count) {
    $saved = Join-Path $root "work\_local-changes\$stamp"
    New-Item -ItemType Directory -Force -Path $saved | Out-Null
    Run 'git diff' { git diff HEAD --output="$(Join-Path $saved 'changes.patch')" } | Out-Null
    foreach ($f in @(Run 'git ls-files' { git ls-files --others --exclude-standard })) {
      $dest = Join-Path $saved (Join-Path 'new-files' $f)
      New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
      Copy-Item -LiteralPath (Join-Path $root $f) -Destination $dest
    }
    Run 'git stash' { git stash push --include-untracked -m "local changes before update $stamp" } | Out-Null
    Write-Output "[saved] $($changed.Count) locally changed or new file(s): $saved (and in git stash)"
  }

  # 2. Local commits: kept on a branch; main then follows GitHub.
  if ($branch -ne 'main') { Run 'git checkout main' { git checkout --quiet main } | Out-Null; Write-Output "[note] switched from branch $branch to main" }
  $ahead = [int](Run 'git rev-list' { git rev-list --count origin/main..HEAD })
  if ($ahead -gt 0) {
    Run 'git branch' { git branch "local/$stamp" } | Out-Null
    Run 'git reset' { git reset --quiet --hard origin/main } | Out-Null
    Write-Output "[saved] $ahead local commit(s) on branch local/$stamp"
  } else {
    Run 'git merge --ff-only' { git merge --quiet --ff-only origin/main } | Out-Null
  }

  # 3. Dependencies, when they changed.
  if ((Get-FileHash (Join-Path $root 'package-lock.json')).Hash -ne $lockBefore -or -not (Test-Path (Join-Path $root 'node_modules'))) {
    Write-Output '[run] npm ci (dependencies changed)'
    Run 'npm ci' { npm ci --no-audit --no-fund }
  }

  # 4. The user-level agent and ci-brand skill are copies: install them again.
  Run 'install.ps1' { powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'install.ps1') }

  $after = (Run 'git rev-parse' { git rev-parse HEAD }).Trim()
  Write-Output ''
  if ($after -eq $before) { Write-Output "Already up to date ($($after.Substring(0, 7)))." }
  else {
    Write-Output "Updated from $($before.Substring(0, 7)) to $($after.Substring(0, 7)):"
    git --no-pager log --oneline "$before..$after"
  }
  if ((Get-FileHash $agentFile).Hash -ne $agentBefore) { Write-Output 'The agent changed: open a new Copilot chat to use the updated CI Story Studio.' }
} catch {
  Write-Output "Update stopped: $($_.Exception.Message)"
  Write-Output 'Your local changes are in work\_local-changes and git stash (git stash list); local commits, if any, are on a local/<date> branch.'
  exit 1
}
