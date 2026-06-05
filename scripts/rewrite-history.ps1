# Rebuild git history: upstream initial commit + feature commits
$ErrorActionPreference = "Stop"
$git = "C:\Program Files\Git\cmd\git.exe"
$repo = "C:\Users\User\wanderlog-mcp"
$upstream = "C:\Users\User\wanderlog-mcp-upstream"
$author = @("-c", "user.name=JongcherlPark", "-c", "user.email=jongcherl@gmail.com")

Set-Location $repo

function Git-Commit($msg, $paths) {
  if ($paths) {
    & $git add @paths
  } else {
    & $git add -A
  }
  & $git @author commit -m $msg
  & $git log -1 --oneline
}

# --- 1) orphan branch, start clean index ---
& $git checkout --orphan history-rewrite
& $git rm -rf --cached . 2>$null | Out-Null

# --- 2) restore pristine upstream files for initial commit ---
$upstreamFiles = Get-Content "$repo\_upstream-files.txt"
foreach ($f in $upstreamFiles) {
  $src = Join-Path $upstream $f
  $dst = Join-Path $repo $f
  if (Test-Path $src) {
    $dir = Split-Path $dst -Parent
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    Copy-Item $src $dst -Force
  }
}

Git-Commit "chore: initial upstream wanderlog-mcp v0.2.0" $upstreamFiles

# --- 3) fork metadata ---
$pkg = Get-Content "$repo\package.json" -Raw | ConvertFrom-Json
$pkg.author = "JongcherlPark"
$pkg.repository.url = "git+https://github.com/JongcherlPark/wanderlog-mcp.git"
$pkg.homepage = "https://github.com/JongcherlPark/wanderlog-mcp#readme"
$pkg | ConvertTo-Json -Depth 10 | Set-Content "$repo\package.json" -Encoding utf8

$readme = Get-Content "$repo\README.md" -Raw
if ($readme -notmatch "JongcherlPark fork") {
  $banner = @"
> **JongcherlPark fork** — upstream [wanderlog-mcp](https://github.com/shaikhspeare/wanderlog-mcp) plus Japan travel automation tools. See **[EXTENSIONS.md](./EXTENSIONS.md)** (added in a later commit).

"@
  $readme = $readme -replace "(?s)^# wanderlog-mcp\r?\n\r?\n", "# wanderlog-mcp`n`n$banner"
  Set-Content "$repo\README.md" $readme -Encoding utf8 -NoNewline
}

$gi = Get-Content "$repo\.gitignore" -Raw
if ($gi -notmatch "tools/node_modules") {
  $gi = $gi -replace "docs/`r?`n", ""
  $gi += "`ntools/node_modules/`ntools/data/`ntools/*.log`n"
  Set-Content "$repo\.gitignore" $gi -Encoding utf8 -NoNewline
}

Git-Commit "chore: point repository metadata to JongcherlPark fork" @("package.json", "README.md", ".gitignore")

# --- feature commits (paths relative to repo root) ---
$commits = @(
  @{
    msg = "feat(tools): add trip export/import and MCP helper scripts"
    paths = @(
      "tools/export-trip.js","tools/push-trip.js","tools/fetch-trip-geos.js","tools/re-export-trip.js",
      "tools/get-trip-key.js","tools/list-tools.js","tools/probe-wanderlog-schema.js",
      "tools/inspect-tripplan.js","tools/inspect-flights.js","tools/inspect-block.js",
      "tools/get-cookie-via-cdp.js","tools/get-cookie-validated.js",
      "tools/package.json","tools/README.md","tools/.gitignore"
    )
  }
  @{
    msg = "feat(tools): add itinerary extraction and driving schedule computation"
    paths = @("tools/extract-itinerary.js","tools/compute-schedule.js","tools/apply-schedule.js","tools/apply-schedule-v2.js")
  }
  @{
    msg = "feat(integrations): add Gurume Tabelog MCP patch for Japan area search"
    paths = @("integrations/gurume")
  }
  @{
    msg = "feat(tools): add Tabelog restaurant recommendation pipeline"
    paths = @(
      "tools/gurume-client.js","tools/extract-tabelog-destinations.js","tools/tabelog-pipeline.js",
      "tools/apply-tabelog-recommendations.js","tools/apply-tabelog-v2.js","tools/build-day-destinations.js"
    )
  }
  @{
    msg = "feat(tools): add Japan mapcode lookup for car navigation"
    paths = @(
      "tools/fetch-mapcodes.js","tools/fetch-mapcodes-day.js","tools/apply-mapcodes.js",
      "tools/extract-places-with-coords.js","tools/find-coords.js"
    )
  }
  @{
    msg = "feat(tools): add parking search and enrichment near destinations"
    paths = @(
      "tools/enrich-parking.js","tools/enrich-parking-v2.js","tools/fetch-parking-day.js",
      "tools/apply-parking.js","tools/apply-parking-v2.js",
      "tools/parking-probe.js","tools/probe-gplaces-parking.js",
      "tools/retry-isonoyu-parking.js","tools/retry-iso-no-yu.js"
    )
  }
  @{
    msg = "feat(tools): add itinerary mutations, anchors, and trip audits"
    paths = @(
      "tools/apply-itinerary-changes.js","tools/apply-itinerary-v2.js",
      "tools/set-fuji-anchor.js","tools/fix-shuzenji.js",
      "tools/audit-trip.js","tools/final-audit.js","tools/analyze-v2.js","tools/retry-failures.js"
    )
  }
  @{
    msg = "feat(tools): add ShareDB note enrichment and schedule noise cleanup"
    paths = @("tools/enrich-extract-targets.js","tools/enrich-and-clean.mjs")
  }
  @{
    msg = "docs: add Cursor skill, extensions guide, and MCP config example"
    paths = @("docs/skill","examples/mcp.json.example","EXTENSIONS.md")
  }
)

foreach ($c in $commits) {
  Git-Commit $c.msg $c.paths
}

# finalize README link now that EXTENSIONS.md exists
$readme2 = Get-Content "$repo\README.md" -Raw
$readme2 = $readme2 -replace "\(added in a later commit\)\.", ""
Set-Content "$repo\README.md" $readme2 -Encoding utf8 -NoNewline
& $git add README.md
& $git @author commit -m "docs: finalize README fork banner link to EXTENSIONS.md"
& $git log -1 --oneline

Write-Host "`n=== Final history ==="
& $git log --oneline
