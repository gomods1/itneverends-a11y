# Screen reader support for I.T. Never Ends: installs it, updates it, or removes it with -Uninstall.
# Finds the game through Steam. Use -Game "folder" if yours is somewhere else.
param([switch]$Uninstall, [string]$Game)
$ErrorActionPreference = 'Stop'
$appId = '4225400'
$mark = '// --- screen reader support ---'

function Find-Game {
  $roots = @()
  foreach ($key in 'HKCU:\Software\Valve\Steam', 'HKLM:\SOFTWARE\WOW6432Node\Valve\Steam', 'HKLM:\SOFTWARE\Valve\Steam') {
    $steam = Get-ItemProperty $key -ErrorAction SilentlyContinue
    if ($steam.SteamPath) { $roots += $steam.SteamPath }
    if ($steam.InstallPath) { $roots += $steam.InstallPath }
  }
  foreach ($root in @($roots)) {
    $list = Join-Path $root 'steamapps\libraryfolders.vdf'
    if (Test-Path -LiteralPath $list) {
      foreach ($m in [regex]::Matches([IO.File]::ReadAllText($list), '"path"\s+"([^"]+)"')) { $roots += $m.Groups[1].Value.Replace('\\', '\') }
    }
  }
  foreach ($root in $roots) {
    $manifest = Join-Path $root "steamapps\appmanifest_$appId.acf"
    if (-not (Test-Path -LiteralPath $manifest)) { continue }
    $dir = [regex]::Match([IO.File]::ReadAllText($manifest), '"installdir"\s+"([^"]+)"').Groups[1].Value
    $path = Join-Path $root "steamapps\common\$dir"
    if (Test-Path -LiteralPath $path) { return (Resolve-Path -LiteralPath $path).ProviderPath }
  }
}

try {
  if (-not $Game) { $Game = Find-Game }
  if (-not $Game) { $Game = (Read-Host 'I could not find I.T. Never Ends through Steam. Paste the path of the game folder and press Enter').Trim('" ') }
  $app = Join-Path $Game 'resources\app'
  $preload = Join-Path $app 'electron-preload.js'
  if (-not $Game -or -not (Test-Path -LiteralPath $preload)) { throw "This does not look like the I.T. Never Ends folder: $Game" }

  $dir = Join-Path $app 'a11y'
  $script = Join-Path $dir 'a11y.js'
  $saved = Join-Path $dir 'electron-preload.original.js'
  $text = [IO.File]::ReadAllText($preload)
  $at = $text.IndexOf($mark)
  $original = if ($at -ge 0) { $text.Substring(0, $at).TrimEnd() + "`n" } else { $text }

  if ($Uninstall) {
    if ($at -ge 0) {
      if (Test-Path -LiteralPath $saved) { Copy-Item -LiteralPath $saved $preload -Force } else { [IO.File]::WriteAllText($preload, $original) }
    }
    foreach ($file in $script, $saved) { if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file } }
    if ((Test-Path -LiteralPath $dir) -and -not (Get-ChildItem -LiteralPath $dir -Force)) { Remove-Item -LiteralPath $dir }
    "Removed from $Game"
  } else {
    New-Item -ItemType Directory -Force $dir | Out-Null
    if ($at -lt 0) { Copy-Item -LiteralPath $preload $saved -Force }
    # Everything goes into one file: the sounds, the minigames and the rest.
    $sounds = foreach ($wav in Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'cues') -Filter *.wav) {
      '"' + $wav.BaseName + '":"' + [Convert]::ToBase64String([IO.File]::ReadAllBytes($wav.FullName)) + '"'
    }
    $parts = @('window.__itneCues = {' + ($sounds -join ',') + '};')
    foreach ($file in 'games.js', 'a11y.js') { $parts += [IO.File]::ReadAllText((Join-Path $PSScriptRoot $file)) }
    [IO.File]::WriteAllText($script, ($parts -join "`n"))
    $hook = @"

$mark
try {
  require('electron').webFrame.executeJavaScript(
    require('fs').readFileSync(require('path').join(__dirname, 'a11y', 'a11y.js'), 'utf8')
  );
} catch (error) {
  console.error('[a11y]', error);
}
"@
    [IO.File]::WriteAllText($preload, $original.TrimEnd() + "`n" + $hook.Replace("`r`n", "`n") + "`n")
    "Installed in $Game"
  }
  if (Get-Process ITNeverEnds -ErrorAction SilentlyContinue) { 'The game is running: close it and start it again.' }
} catch {
  "It did not work: $($_.Exception.Message)"
  if ($_.Exception -is [UnauthorizedAccessException]) { 'Windows blocked writing to the game folder. Try again with "Run as administrator".' }
  exit 1
}
