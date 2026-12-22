# Captain installer for Windows:
#   irm https://captain.udp.re/install.ps1 | iex
# Installs into ~\.captain without admin rights. Running it again updates Captain.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $site = if ($env:CAPTAIN_SITE) { $env:CAPTAIN_SITE } else { 'https://captain.udp.re' }
  $dir = if ($env:CAPTAIN_HOME) { $env:CAPTAIN_HOME } else { Join-Path $HOME '.captain' }
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ('captain-' + [guid]::NewGuid())
  $oldPath = $env:Path
  $oldHome = $env:CAPTAIN_HOME
  New-Item -ItemType Directory -Force "$dir\bin", $tmp | Out-Null

  function Test-Node($exe) {
    if (-not $exe -or -not (Test-Path $exe)) { return $false }
    return [int]((& $exe -p 'process.versions.node') -split '\.')[0] -ge 22
  }

  try {
    # Use Node 22 or newer if it is there, else a private copy.
    $found = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
    $node = if ($found) { $found.Source } else { $null }
    if (-not (Test-Node $node) -or -not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
      $node = "$dir\node\node.exe"
      if (-not (Test-Node $node)) {
        $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { 'arm64' } else { 'x64' }
        Write-Host 'Downloading Node.js...'
        $base = 'https://nodejs.org/dist/latest-v22.x'
        Invoke-WebRequest -UseBasicParsing "$base/SHASUMS256.txt" -OutFile "$tmp\sums"
        $line = Get-Content "$tmp\sums" | Where-Object { $_ -match "-win-$arch\.zip$" } | Select-Object -First 1
        $sum, $file = $line -split '\s+'
        Invoke-WebRequest -UseBasicParsing "$base/$file" -OutFile "$tmp\$file"
        if ((Get-FileHash "$tmp\$file" -Algorithm SHA256).Hash -ne $sum) { throw 'the Node.js download is damaged' }
        Expand-Archive "$tmp\$file" $tmp
        if (Test-Path "$dir\node") { Remove-Item -Recurse -Force "$dir\node" }
        Move-Item (Join-Path $tmp ($file -replace '\.zip$', '')) "$dir\node"
      }
    }
    $env:Path = (Split-Path $node) + ';' + $env:Path

    Invoke-WebRequest -UseBasicParsing "$site/release/captain.mjs" -OutFile "$tmp\captain.mjs"
    $env:CAPTAIN_HOME = $dir
    & $node "$tmp\captain.mjs" install
    if ($LASTEXITCODE -ne 0) { throw 'Captain was not installed' }

    # Read as UTF-8 by cmd, for user names outside ASCII.
    $shim = "@echo off`r`nchcp 65001 >nul`r`nsetlocal`r`nset `"CAPTAIN_HOME=$dir`"`r`nset `"PATH=$(Split-Path $node);%PATH%`"`r`nset /p V=<`"$dir\current`"`r`n`"$node`" `"$dir\app\%V%\scripts\captain.mjs`" %*`r`n"
    [IO.File]::WriteAllText("$dir\bin\captain.cmd", $shim, (New-Object Text.UTF8Encoding $false))

    # Read and written unexpanded, so entries like %USERPROFILE% survive.
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
    $userPath = [string]$key.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
    if (($userPath -split ';') -notcontains "$dir\bin") {
      $key.SetValue('Path', (($userPath.TrimEnd(';') + ";$dir\bin").TrimStart(';')), 'ExpandString')
      # Any call through this API tells open programs that PATH changed.
      [Environment]::SetEnvironmentVariable('CAPTAIN_INSTALL_TMP', $null, 'User')
    }
    $key.Close()
    if (($oldPath -split ';') -notcontains "$dir\bin") { $oldPath += ";$dir\bin" }
  }
  finally {
    $env:Path = $oldPath
    $env:CAPTAIN_HOME = $oldHome
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  }
}
