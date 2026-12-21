<#
  ChequeLeaf setup for Windows: installs, updates or removes ChequeLeaf on this PC in one go.

  Paste this into PowerShell (Windows asks once for administrator permission):

      irm https://raw.githubusercontent.com/parvezwindowmaker-ops/cheque/HEAD/windows/install.ps1 | iex

  or double-click install.cmd, which sits next to this file.

  What it does:
  - downloads its own copy of Node.js into the ChequeLeaf folder (any other Node.js on the PC is left alone)
  - downloads the ChequeLeaf code from GitHub and builds it
  - runs ChequeLeaf as a hidden background task that starts with Windows, before anyone logs in, with no window.
    It listens on 127.0.0.1 only, so only this PC can open it.
  - puts a "ChequeLeaf" shortcut on the desktop and in the Start menu, and an entry under Settings > Apps to remove it

  Run it again at any time to update. The data is kept, and copied to a backup folder before each update.

  Options (when run as a file, or through install.cmd):
    -Port 4301        listen on another port; remembered for later runs
    -Uninstall        remove ChequeLeaf; the data is kept
    -Force            rebuild even when the code has not changed
    -Source <folder>  install from a copy of the code on this PC instead of downloading it
    -Ref <name>       download another branch or tag instead of the repository's main branch
    -NoBrowser        do not open the browser at the end
#>
param(
  [switch]$Uninstall,
  [int]$Port = 0,
  [switch]$Force,
  [string]$Source = '',
  [string]$Ref = 'HEAD',
  [switch]$NoBrowser,
  # Set when the setup restarts itself with administrator rights.
  [switch]$Elevated
)

# Everything runs inside this block, so that "irm ... | iex" leaves no variables or functions behind.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $Repo = 'parvezwindowmaker-ops/cheque'
  $NodeMajor = 26
  $TaskName = 'ChequeLeaf'
  $DefaultPort = 4300
  $ScriptUrl = "https://raw.githubusercontent.com/$Repo/$Ref/windows/install.ps1"
  $ProgramFilesDir = if ($env:ProgramW6432) { $env:ProgramW6432 } else { $env:ProgramFiles }
  $InstallRoot = Join-Path $ProgramFilesDir 'ChequeLeaf'
  $DataRoot = Join-Path $env:ProgramData 'ChequeLeaf'
  $WorkDir = Join-Path $DataRoot 'build'
  $LogDir = Join-Path $DataRoot 'logs'
  $InstallLog = Join-Path $LogDir 'install.log'
  $ServerLog = Join-Path $LogDir 'server.log'
  $EnvFile = Join-Path $DataRoot 'chequeleaf.env'
  $StateFile = Join-Path $InstallRoot 'installed.json'
  $SetupCopy = Join-Path $InstallRoot 'setup.ps1'
  $IconFile = Join-Path $InstallRoot 'chequeleaf.ico'
  $UninstallKey = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\ChequeLeaf'
  $Utf8 = New-Object System.Text.UTF8Encoding $false
  # A 32-bit PowerShell on 64-bit Windows would see the 32-bit Program Files and registry, so use the 64-bit one.
  $SystemDir = if ([Environment]::Is64BitOperatingSystem -and -not [Environment]::Is64BitProcess) { 'Sysnative' } else { 'System32' }
  $PowerShellExe = Join-Path $env:SystemRoot "$SystemDir\WindowsPowerShell\v1.0\powershell.exe"

  # ---------------------------------------------------------------------------------------------------------------
  # Output

  # Before the setup has administrator rights the log cannot be written, so this then does nothing.
  function Write-Log([string]$Text) {
    try { [IO.File]::AppendAllText($InstallLog, "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $Text`r`n", $Utf8) } catch { }
  }

  function Write-Step([string]$Text) {
    Write-Host ''
    Write-Host "==> $Text" -ForegroundColor Cyan
    Write-Log "==> $Text"
  }

  function Write-Note([string]$Text) {
    Write-Host "    $Text"
    Write-Log "    $Text"
  }

  function Show-Tail([string]$Path, [int]$Lines = 20) {
    if (Test-Path -LiteralPath $Path) {
      Get-Content -LiteralPath $Path -Tail $Lines | ForEach-Object { Write-Host "    | $_" -ForegroundColor DarkGray }
    }
  }

  # ---------------------------------------------------------------------------------------------------------------
  # Small helpers

  function Test-Admin {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    (New-Object Security.Principal.WindowsPrincipal $identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  }

  function Format-Argument([string]$Value) {
    if ($Value -match '[\s"]') { return '"' + ($Value -replace '"', '\"') + '"' }
    return $Value
  }

  # Deletes a folder. rmdir does not follow the links npm makes inside node_modules.
  function Remove-Folder([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return }
    $ErrorActionPreference = 'Continue'
    cmd.exe /d /c rmdir /s /q "$Path" 2>&1 | Out-Null
    if (Test-Path -LiteralPath $Path) { Remove-Item -LiteralPath $Path -Recurse -Force -ErrorAction SilentlyContinue }
    if (Test-Path -LiteralPath $Path) { Write-Note "Could not remove all of $Path (a file in it is in use). It can be deleted later." }
  }

  function Save-Download([string]$Url, [string]$OutFile) {
    Write-Log "Downloading $Url"
    for ($try = 1; ; $try++) {
      try {
        Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $OutFile -UserAgent 'ChequeLeaf-setup'
        return
      } catch {
        if ($try -ge 3) { throw "Could not download $Url. Check the internet connection and run the setup again. ($($_.Exception.Message))" }
        Start-Sleep -Seconds (5 * $try)
      }
    }
  }

  # Runs a program with its output going to the install log, printing a dot every few seconds so the window shows
  # it is still working.
  function Invoke-Logged([string]$Title, [string]$FilePath, [string[]]$ArgumentList, [string]$WorkingDirectory) {
    Write-Host "    $Title " -NoNewline
    Write-Log "$Title`: $FilePath $($ArgumentList -join ' ')"
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = $FilePath
    $info.Arguments = ($ArgumentList | ForEach-Object { Format-Argument $_ }) -join ' '
    $info.WorkingDirectory = $WorkingDirectory
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = $Utf8
    $info.StandardErrorEncoding = $Utf8
    $started = Get-Date
    $process = [System.Diagnostics.Process]::Start($info)
    $stdout = $process.StandardOutput.ReadToEndAsync()
    $stderr = $process.StandardError.ReadToEndAsync()
    while (-not $process.WaitForExit(3000)) { Write-Host '.' -NoNewline }
    $process.WaitForExit()
    $output = $stdout.Result + $stderr.Result
    Write-Log "$Title finished with exit code $($process.ExitCode). Output:`r`n$output"
    $took = [int]((Get-Date) - $started).TotalSeconds
    if ($process.ExitCode -ne 0) {
      Write-Host ' failed' -ForegroundColor Red
      $output -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 25 |
        ForEach-Object { Write-Host "    | $_" -ForegroundColor DarkGray }
      throw "$Title failed (exit code $($process.ExitCode)). The whole output is in $InstallLog"
    }
    Write-Host " done ($([math]::Floor($took / 60))m $($took % 60)s)" -ForegroundColor Green
  }

  # ---------------------------------------------------------------------------------------------------------------
  # Settings and state

  function Read-EnvFile {
    $values = @{}
    if (Test-Path -LiteralPath $EnvFile) {
      foreach ($line in [IO.File]::ReadAllLines($EnvFile)) {
        if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') { $values[$Matches[1]] = $Matches[2].Trim('"', "'") }
      }
    }
    return $values
  }

  # chequeleaf.env holds the settings ChequeLeaf starts with. It is made once and then left as the owner edits it;
  # only -Port changes it.
  function Initialize-EnvFile {
    if (-not (Test-Path -LiteralPath $EnvFile)) {
      $text = @(
        '# ChequeLeaf settings, read each time ChequeLeaf starts.'
        '# After changing them, run the ChequeLeaf setup again or restart the PC.'
        '# CHEQUELEAF_HOST=127.0.0.1 means only this PC can open ChequeLeaf.'
        'NODE_ENV=production'
        'CHEQUELEAF_HOST=127.0.0.1'
        "CHEQUELEAF_PORT=$DefaultPort"
        "CHEQUELEAF_DATA=$(Join-Path $DataRoot 'data')"
      ) -join "`r`n"
      [IO.File]::WriteAllText($EnvFile, $text + "`r`n", $Utf8)
    }
    if ($Port) {
      $lines = [Collections.Generic.List[string]]([IO.File]::ReadAllLines($EnvFile))
      $index = -1
      for ($i = 0; $i -lt $lines.Count; $i++) { if ($lines[$i] -match '^\s*CHEQUELEAF_PORT\s*=') { $index = $i } }
      if ($index -ge 0) { $lines[$index] = "CHEQUELEAF_PORT=$Port" } else { $lines.Add("CHEQUELEAF_PORT=$Port") }
      [IO.File]::WriteAllText($EnvFile, ($lines -join "`r`n") + "`r`n", $Utf8)
    }
  }

  function Read-State {
    if (-not (Test-Path -LiteralPath $StateFile)) { return $null }
    try { return [IO.File]::ReadAllText($StateFile) | ConvertFrom-Json } catch { return $null }
  }

  function Test-Runnable($Node, $App) {
    return $Node -and $App -and (Test-Path -LiteralPath (Join-Path $Node 'node.exe')) -and
      (Test-Path -LiteralPath (Join-Path $App 'server\dist\main.js'))
  }

  # ---------------------------------------------------------------------------------------------------------------
  # Folders

  function Initialize-Folders {
    foreach ($dir in $InstallRoot, $DataRoot) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    $ErrorActionPreference = 'Continue'
    # The data folder holds the cheque register and the password hashes, so only administrators, Windows itself
    # and ChequeLeaf's background task (it runs as Local Service) may open it.
    icacls.exe "$DataRoot" /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-19:(OI)(CI)M' /Q 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not set the permissions of $DataRoot" }
    icacls.exe "$InstallRoot" /grant '*S-1-5-19:(OI)(CI)RX' /Q 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not set the permissions of $InstallRoot" }
    $ErrorActionPreference = 'Stop'
    foreach ($dir in $LogDir, (Join-Path $DataRoot 'backups')) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    # Start a new server log when the old one has grown large.
    if ((Test-Path -LiteralPath $ServerLog) -and (Get-Item -LiteralPath $ServerLog).Length -gt 5MB) {
      Move-Item -LiteralPath $ServerLog -Destination "$ServerLog.old" -Force
    }
  }

  # ---------------------------------------------------------------------------------------------------------------
  # Node.js

  function Get-NodePlatform {
    $arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    switch ($arch) {
      'AMD64' { return 'win-x64' }
      'ARM64' { return 'win-arm64' }
      default { throw "ChequeLeaf needs 64-bit Windows; this PC reports '$arch'." }
    }
  }

  # Returns the folder of a Node.js $NodeMajor.x kept inside the ChequeLeaf folder, downloading the newest one.
  function Install-Node {
    $platform = Get-NodePlatform
    $present = @(Get-ChildItem -LiteralPath $InstallRoot -Directory -Filter "node-v$NodeMajor.*" -ErrorAction SilentlyContinue |
        Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'node.exe') } |
        Sort-Object { [version]($_.Name -replace '^node-v', '') } -Descending)
    try {
      $index = Invoke-RestMethod -UseBasicParsing -Uri 'https://nodejs.org/dist/index.json' -UserAgent 'ChequeLeaf-setup'
    } catch {
      if ($present.Count) {
        Write-Note "nodejs.org could not be reached, so the Node.js already here is used ($($present[0].Name))."
        return $present[0].FullName
      }
      throw "Could not reach nodejs.org to download Node.js. Check the internet connection and run the setup again."
    }
    $release = $null
    foreach ($entry in $index) {
      if ($entry.version -like "v$NodeMajor.*" -and @($entry.files) -contains "$platform-zip") { $release = $entry; break }
    }
    if (-not $release) { throw "nodejs.org has no Node.js $NodeMajor for $platform." }
    $version = $release.version
    $dir = Join-Path $InstallRoot "node-$version"
    if (Test-Path -LiteralPath (Join-Path $dir 'node.exe')) {
      Write-Note "Node.js $version is already here."
      return $dir
    }

    $name = "node-$version-$platform"
    $zip = Join-Path $WorkDir "$name.zip"
    Write-Note "Downloading Node.js $version ..."
    Save-Download "https://nodejs.org/dist/$version/$name.zip" $zip
    $sums = (Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/$version/SHASUMS256.txt" -UserAgent 'ChequeLeaf-setup').Content
    $expected = $null
    foreach ($line in ($sums -split "`n")) {
      if ($line -match "^([0-9a-fA-F]{64})\s+$([regex]::Escape("$name.zip"))\s*$") { $expected = $Matches[1] }
    }
    $actual = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
    if (-not $expected -or $actual -ne $expected.ToUpperInvariant()) {
      throw "The Node.js download is damaged (its checksum does not match). Run the setup again."
    }

    $unpack = Join-Path $InstallRoot '.node-unpack'
    Remove-Folder $unpack
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $unpack)
    Move-Item -LiteralPath (Join-Path $unpack $name) -Destination $dir
    Remove-Folder $unpack
    Remove-Item -LiteralPath $zip -Force
    Write-Note "Node.js $version is ready."
    return $dir
  }

  # ---------------------------------------------------------------------------------------------------------------
  # The code

  # Asks GitHub which commit the download would contain, without downloading it.
  function Resolve-Download {
    $url = "https://github.com/$Repo/archive/$Ref.zip"
    try {
      $request = [Net.HttpWebRequest]::Create($url)
      $request.Method = 'HEAD'
      $request.AllowAutoRedirect = $false
      $request.UserAgent = 'ChequeLeaf-setup'
      $response = $request.GetResponse()
      $location = $response.Headers['Location']
      $response.Close()
    } catch {
      return @{ Url = $url; Commit = '' }
    }
    if (-not $location) { return @{ Url = $url; Commit = '' } }
    $commit = if ($location -match '/([0-9a-f]{40})$') { $Matches[1] } else { '' }
    return @{ Url = $location; Commit = $commit }
  }

  # Puts the code in $WorkDir\src and returns that folder.
  function Get-Code($Download) {
    $src = Join-Path $WorkDir 'src'
    if ($Source) {
      Write-Note "Copying the code from $Source ..."
      $ErrorActionPreference = 'Continue'
      robocopy.exe "$Source" "$src" /E /XD node_modules dist .angular .git .superpowers "$(Join-Path $Source 'data')" /XF *.log /NFL /NDL /NJH /NJS /NP 2>&1 | Out-Null
      if ($LASTEXITCODE -ge 8) { throw "Could not copy the code from $Source" }
      $ErrorActionPreference = 'Stop'
    } else {
      Write-Note 'Downloading the ChequeLeaf code from GitHub ...'
      $zip = Join-Path $WorkDir 'code.zip'
      Save-Download $Download.Url $zip
      $unpack = Join-Path $WorkDir 'code'
      Add-Type -AssemblyName System.IO.Compression.FileSystem
      [IO.Compression.ZipFile]::ExtractToDirectory($zip, $unpack)
      $top = @(Get-ChildItem -LiteralPath $unpack -Directory)
      if ($top.Count -ne 1) { throw 'The downloaded code is not laid out as expected.' }
      Move-Item -LiteralPath $top[0].FullName -Destination $src
      Remove-Item -LiteralPath $zip -Force
    }
    foreach ($file in 'package.json', 'package-lock.json', 'server\package.json', 'web\angular.json') {
      if (-not (Test-Path -LiteralPath (Join-Path $src $file))) { throw "This is not the ChequeLeaf code: $file is missing." }
    }
    return $src
  }

  # Builds the code and makes a new app folder holding only what ChequeLeaf needs to run, like the Dockerfile does.
  function New-AppFolder([string]$Src, [string]$NodeDir) {
    $node = Join-Path $NodeDir 'node.exe'
    $npm = Join-Path $NodeDir 'node_modules\npm\bin\npm-cli.js'
    $saved = @{}
    $vars = @{
      Path                       = "$NodeDir;$env:Path"
      npm_config_cache           = Join-Path $WorkDir 'npm-cache'
      npm_config_update_notifier = 'false'
      npm_config_fund            = 'false'
      npm_config_audit           = 'false'
      NG_CLI_ANALYTICS           = 'false'
    }
    foreach ($name in $vars.Keys) {
      $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
      [Environment]::SetEnvironmentVariable($name, $vars[$name], 'Process')
    }
    $app = Join-Path $InstallRoot ('app-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    try {
      Invoke-Logged 'Downloading the packages ChequeLeaf is built with' $node @($npm, 'ci') $Src
      Invoke-Logged 'Building ChequeLeaf' $node @($npm, 'run', 'build') $Src
      foreach ($file in 'server\dist\main.js', 'shared\dist\index.js', 'web\dist\web\browser\index.html') {
        if (-not (Test-Path -LiteralPath (Join-Path $Src $file))) { throw "The build did not produce $file. See $InstallLog" }
      }

      New-Item -ItemType Directory -Path $app | Out-Null
      foreach ($file in 'package.json', 'package-lock.json', 'shared\package.json', 'server\package.json', 'web\package.json') {
        $target = Join-Path $app $file
        New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null
        Copy-Item -LiteralPath (Join-Path $Src $file) -Destination $target
      }
      foreach ($dir in 'shared\dist', 'server\dist', 'web\dist\web\browser') {
        $target = Join-Path $app $dir
        New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null
        Copy-Item -LiteralPath (Join-Path $Src $dir) -Destination $target -Recurse
      }
      Invoke-Logged 'Installing what ChequeLeaf needs to run' $node @($npm, 'ci', '--omit=dev', '--workspace=server') $app
    } catch {
      Remove-Folder $app
      throw
    } finally {
      foreach ($name in $saved.Keys) { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
    }
    return $app
  }

  # ---------------------------------------------------------------------------------------------------------------
  # The background task

  function Get-OurProcesses {
    $prefix = $InstallRoot.TrimEnd('\') + '\'
    @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object {
        ($_.ExecutablePath -and $_.ExecutablePath.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) -or
        ($_.CommandLine -and $_.CommandLine.IndexOf($prefix, [StringComparison]::OrdinalIgnoreCase) -ge 0)
      })
  }

  function Stop-ChequeLeaf {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    $wasRunning = $task -and $task.State -eq 'Running'
    $port = (Get-CheckAddress).Port
    $portNodes = if ($wasRunning) {
      $nodeIds = @(Get-Process -Name node -ErrorAction SilentlyContinue | ForEach-Object { [int]$_.Id })
      @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
          Where-Object { $nodeIds -contains [int]$_.OwningProcess } |
          ForEach-Object { [int]$_.OwningProcess })
    } else { @() }
    if ($task) {
      Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    }
    # Ending the task ends cmd.exe, which may leave node.exe running, so stop that by its path or port.
    $ids = @((Get-OurProcesses) | ForEach-Object { [int]$_.ProcessId }) + $portNodes | Select-Object -Unique
    foreach ($id in $ids) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
    for ($i = 0; $i -lt 20; $i++) {
      $stillOurs = @(Get-OurProcesses).Count -gt 0
      $stillListening = $wasRunning -and @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
          Where-Object { $ids -contains [int]$_.OwningProcess }).Count -gt 0
      if (-not $stillOurs -and -not $stillListening) { break }
      Start-Sleep -Milliseconds 500
    }
  }

  # The task runs ChequeLeaf as Local Service (a Windows account with few rights and no desktop, so no window can
  # appear) when Windows starts. Every 5 minutes it starts it again if it has stopped; while it runs, nothing happens.
  function Register-ChequeLeafTask([string]$NodeDir, [string]$App) {
    $node = Join-Path $NodeDir 'node.exe'
    $main = Join-Path $App 'server\dist\main.js'
    # cmd.exe drops the first and the last quote after /c and runs the rest: a line in the log, then ChequeLeaf,
    # with everything it prints added to the log.
    $arguments = '/d /c "echo ---- %DATE% %TIME% starting >> "{0}" & "{1}" --env-file="{2}" "{3}" >> "{0}" 2>&1"' -f $ServerLog, $node, $EnvFile, $main
    $action = New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot 'System32\cmd.exe') -Argument $arguments -WorkingDirectory $DataRoot
    $trigger = New-ScheduledTaskTrigger -AtStartup
    $trigger.Repetition = (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5)).Repetition
    $localService = (New-Object Security.Principal.SecurityIdentifier 'S-1-5-19').Translate([Security.Principal.NTAccount]).Value
    $principal = New-ScheduledTaskPrincipal -UserId $localService -LogonType ServiceAccount -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
      -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -Priority 5
    Register-ScheduledTask -TaskName $TaskName -TaskPath '\' -Action $action -Trigger $trigger -Principal $principal `
      -Settings $settings -Force `
      -Description 'Runs ChequeLeaf in the background for this PC only (127.0.0.1). Added by the ChequeLeaf setup.' | Out-Null
  }

  function Get-CheckAddress {
    $envValues = Read-EnvFile
    $listenOn = if ($envValues['CHEQUELEAF_HOST']) { $envValues['CHEQUELEAF_HOST'] } else { '127.0.0.1' }
    if ($listenOn -in '0.0.0.0', '::', 'localhost') { $listenOn = '127.0.0.1' }
    $portValue = 0
    if (-not [int]::TryParse([string]$envValues['CHEQUELEAF_PORT'], [ref]$portValue) -or $portValue -le 0) { $portValue = $DefaultPort }
    return @{ Host = $listenOn; Port = $portValue; Url = "http://$($listenOn):$portValue/" }
  }

  # Waits until ChequeLeaf answers.
  function Wait-ChequeLeaf([int]$Seconds = 60) {
    $address = Get-CheckAddress
    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
      try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri "$($address.Url)api/auth/state" -TimeoutSec 5
        if ($response.StatusCode -eq 200) { return $true }
      } catch { }
      Start-Sleep -Seconds 1
    }
    return $false
  }

  function Start-ChequeLeaf([string]$NodeDir, [string]$App) {
    Register-ChequeLeafTask $NodeDir $App
    Start-ScheduledTask -TaskName $TaskName | Out-Null
    return (Wait-ChequeLeaf)
  }

  function Assert-PortFree {
    $address = Get-CheckAddress
    $ours = @((Get-OurProcesses) | ForEach-Object { [int]$_.ProcessId })
    # Windows does not always tell even an administrator the path of a program running as Local Service, so a
    # node.exe on the port while the ChequeLeaf task runs is taken to be ChequeLeaf.
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($task -and $task.State -eq 'Running') {
      $ours += @(Get-Process -Name node -ErrorAction SilentlyContinue | ForEach-Object { [int]$_.Id })
    }
    $listeners = @(Get-NetTCPConnection -LocalPort $address.Port -State Listen -ErrorAction SilentlyContinue |
        Where-Object { $ours -notcontains [int]$_.OwningProcess })
    if ($listeners.Count) {
      $owner = Get-Process -Id $listeners[0].OwningProcess -ErrorAction SilentlyContinue
      $name = if ($owner) { $owner.ProcessName } else { "process $($listeners[0].OwningProcess)" }
      throw "Port $($address.Port) is already used by another program ($name). Close it, or run the setup again with another port, for example: install.cmd -Port $($address.Port + 1)"
    }
  }

  # ---------------------------------------------------------------------------------------------------------------
  # Data backups

  function Backup-Data {
    $envValues = Read-EnvFile
    $dataDir = if ($envValues['CHEQUELEAF_DATA']) { $envValues['CHEQUELEAF_DATA'] } else { Join-Path $DataRoot 'data' }
    if (-not (Test-Path -LiteralPath (Join-Path $dataDir 'chequeleaf.db'))) { return $null }
    $backups = Join-Path $DataRoot 'backups'
    $target = Join-Path $backups ('data-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    Copy-Item -LiteralPath $dataDir -Destination $target -Recurse
    # Keep the five newest.
    Get-ChildItem -LiteralPath $backups -Directory -Filter 'data-*' | Sort-Object Name -Descending | Select-Object -Skip 5 |
      ForEach-Object { Remove-Folder $_.FullName }
    return $target
  }

  # ---------------------------------------------------------------------------------------------------------------
  # Shortcuts and the Settings > Apps entry

  function Install-Extras([string]$App, [string]$Version, [string]$Commit) {
    $favicon = Join-Path $App 'web\dist\web\browser\favicon.ico'
    if (Test-Path -LiteralPath $favicon) { Copy-Item -LiteralPath $favicon -Destination $IconFile -Force }

    $url = (Get-CheckAddress).Url
    $shortcut = "[InternetShortcut]`r`nURL=$url`r`nIconFile=$IconFile`r`nIconIndex=0`r`n"
    foreach ($folder in [Environment]::GetFolderPath('CommonDesktopDirectory'), [Environment]::GetFolderPath('CommonPrograms')) {
      if ($folder -and (Test-Path -LiteralPath $folder)) {
        [IO.File]::WriteAllText((Join-Path $folder 'ChequeLeaf.url'), $shortcut, [Text.Encoding]::ASCII)
      }
    }

    # A copy of this setup stays in the ChequeLeaf folder, so it can be removed from Settings > Apps.
    if ($PSCommandPath -and (Test-Path -LiteralPath $PSCommandPath)) {
      if ([IO.Path]::GetFullPath($PSCommandPath) -ne [IO.Path]::GetFullPath($SetupCopy)) { Copy-Item -LiteralPath $PSCommandPath -Destination $SetupCopy -Force }
    } else {
      Save-Download $ScriptUrl $SetupCopy
    }

    $size = (Get-ChildItem -LiteralPath $InstallRoot -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum
    $shownVersion = if ($Commit) { "$Version ($($Commit.Substring(0, 7)))" } else { $Version }
    New-Item -Path $UninstallKey -Force | Out-Null
    $values = @{
      DisplayName     = 'ChequeLeaf'
      DisplayVersion  = $shownVersion
      DisplayIcon     = $IconFile
      InstallLocation = $InstallRoot
      URLInfoAbout    = "https://github.com/$Repo"
      UninstallString = "`"$PowerShellExe`" -NoProfile -ExecutionPolicy Bypass -File `"$SetupCopy`" -Uninstall"
    }
    foreach ($name in $values.Keys) { New-ItemProperty -Path $UninstallKey -Name $name -Value $values[$name] -PropertyType String -Force | Out-Null }
    foreach ($name in 'NoModify', 'NoRepair') { New-ItemProperty -Path $UninstallKey -Name $name -Value 1 -PropertyType DWord -Force | Out-Null }
    New-ItemProperty -Path $UninstallKey -Name 'EstimatedSize' -Value ([int]($size / 1KB)) -PropertyType DWord -Force | Out-Null
  }

  # ---------------------------------------------------------------------------------------------------------------
  # Install or update

  function Install-ChequeLeaf {
    Write-Host 'ChequeLeaf setup' -ForegroundColor Green
    Write-Host "Program: $InstallRoot"
    Write-Host "Data:    $DataRoot"
    if ($Port -and ($Port -lt 1 -or $Port -gt 65535)) { throw "-Port must be between 1 and 65535." }

    Initialize-Folders
    Write-Log "Setup started (Ref=$Ref Source=$Source Port=$Port Force=$Force)"
    Initialize-EnvFile
    Assert-PortFree
    $state = Read-State
    $hadInstall = $state -and (Test-Runnable $state.Node $state.App)

    Write-Step 'Checking for the newest version'
    $download = $null
    $commit = ''
    if ($Source) {
      Write-Note "Installing from $Source"
    } else {
      $download = Resolve-Download
      $commit = $download.Commit
      if ($commit) { Write-Note "Newest version: $($commit.Substring(0, 7))" }
    }
    $upToDate = $hadInstall -and -not $Force -and -not $Source -and $commit -and $state.Commit -eq $commit

    if ($upToDate) {
      Write-Note 'ChequeLeaf is already up to date.'
      $nodeDir = $state.Node
      $app = $state.App
      $version = $state.Version
    } else {
      Remove-Folder $WorkDir
      New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null
      Write-Step 'Getting Node.js'
      $nodeDir = Install-Node
      Write-Step 'Getting the ChequeLeaf code'
      $src = Get-Code $download
      $version = ([IO.File]::ReadAllText((Join-Path $src 'package.json')) | ConvertFrom-Json).version
      Write-Step "Building ChequeLeaf $version (this takes a few minutes the first time)"
      $app = New-AppFolder $src $nodeDir
    }

    Write-Step 'Starting ChequeLeaf'
    Stop-ChequeLeaf
    if ($hadInstall -and -not $upToDate) {
      $backup = Backup-Data
      if ($backup) { Write-Note "Data backed up to $backup" }
    }
    if (-not (Start-ChequeLeaf $nodeDir $app)) {
      Write-Host '    ChequeLeaf did not start. The end of its log:' -ForegroundColor Yellow
      Show-Tail $ServerLog
      if ($hadInstall -and $app -ne $state.App) {
        Write-Note 'Going back to the version that was installed before ...'
        Stop-ChequeLeaf
        $restored = Start-ChequeLeaf $state.Node $state.App
        Remove-Folder $app
        if ($restored) { throw "The update did not start, so the previous version is running again. Logs: $LogDir" }
      }
      throw "ChequeLeaf did not start. Logs: $LogDir"
    }
    Write-Note 'ChequeLeaf is running.'

    $newState = [ordered]@{
      Version     = $version
      Commit      = $commit
      Ref         = $Ref
      Source      = $Source
      Node        = $nodeDir
      App         = $app
      InstalledAt = (Get-Date).ToString('s')
    }
    [IO.File]::WriteAllText($StateFile, ($newState | ConvertTo-Json), $Utf8)

    Write-Step 'Finishing'
    foreach ($old in Get-ChildItem -LiteralPath $InstallRoot -Directory -ErrorAction SilentlyContinue) {
      $isOld = ($old.Name -like 'app-*' -and $old.FullName -ne $app) -or ($old.Name -like 'node-v*' -and $old.FullName -ne $nodeDir)
      if ($isOld) { Remove-Folder $old.FullName }
    }
    Remove-Folder $WorkDir
    Install-Extras $app $version $commit
    Write-Note 'Added the ChequeLeaf shortcut to the desktop and the Start menu.'

    $url = (Get-CheckAddress).Url
    Write-Host ''
    Write-Host "ChequeLeaf is installed and running at $url" -ForegroundColor Green
    Write-Host '  - It starts by itself in the background whenever this PC starts. No window opens.'
    Write-Host '  - Only this PC can open it.'
    Write-Host '  - Open it with the ChequeLeaf icon on the desktop or in the Start menu.'
    Write-Host "  - Data: $DataRoot\data (copied to $DataRoot\backups before each update)."
    Write-Host '  - To update, run this setup again. To remove it: Settings > Apps, then ChequeLeaf > Uninstall.'
    Write-Log "Installed $version $commit at $url"
    if (-not $NoBrowser) { Start-Process -FilePath 'explorer.exe' -ArgumentList $url }
  }

  # ---------------------------------------------------------------------------------------------------------------
  # Uninstall

  function Uninstall-ChequeLeaf {
    Write-Host 'Removing ChequeLeaf' -ForegroundColor Green
    Write-Log 'Uninstall started'
    Stop-ChequeLeaf
    if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
      Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    }
    foreach ($folder in [Environment]::GetFolderPath('CommonDesktopDirectory'), [Environment]::GetFolderPath('CommonPrograms')) {
      if ($folder) { Remove-Item -LiteralPath (Join-Path $folder 'ChequeLeaf.url') -Force -ErrorAction SilentlyContinue }
    }
    if (Test-Path $UninstallKey) { Remove-Item -Path $UninstallKey -Recurse -Force }
    Remove-Folder $InstallRoot
    Remove-Folder $WorkDir
    Write-Log 'Uninstalled'
    Write-Host ''
    Write-Host 'ChequeLeaf has been removed.' -ForegroundColor Green
    if (Test-Path -LiteralPath $DataRoot) {
      Write-Host "Your data is still in $DataRoot (data, backups and logs)."
      Write-Host 'Running the setup again picks it up. Delete that folder yourself only if you no longer need it.'
    }
  }

  # ---------------------------------------------------------------------------------------------------------------
  # Start

  $failed = $false
  try {
    if ($Elevated -and -not (Test-Admin)) {
      throw 'ChequeLeaf needs administrator permission to install. Sign in to Windows as an administrator and run the setup again.'
    }
    if (-not (Test-Admin) -or $SystemDir -eq 'Sysnative') {
      # Restart this setup with administrator rights (and as 64-bit PowerShell).
      $file = $PSCommandPath
      if (-not $file) {
        $file = Join-Path $env:TEMP 'chequeleaf-setup.ps1'
        Save-Download $ScriptUrl $file
      }
      $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$file`"", '-Elevated')
      if ($Uninstall) { $arguments += '-Uninstall' }
      if ($Force) { $arguments += '-Force' }
      if ($NoBrowser) { $arguments += '-NoBrowser' }
      if ($Port) { $arguments += '-Port', $Port }
      if ($Source) { $arguments += '-Source', ('"' + (Resolve-Path -LiteralPath $Source).ProviderPath.TrimEnd('\') + '"') }
      if ($Ref -ne 'HEAD') { $arguments += '-Ref', "`"$Ref`"" }
      try {
        Start-Process -FilePath $PowerShellExe -Verb RunAs -ArgumentList ($arguments -join ' ')
      } catch {
        throw 'ChequeLeaf needs administrator permission to install. Run the setup again and choose Yes when Windows asks.'
      }
      Write-Host 'The ChequeLeaf setup continues in the new window.'
      return
    }
    if ($Source) { $Source = (Resolve-Path -LiteralPath $Source).ProviderPath.TrimEnd('\') }
    if ($Uninstall) { Uninstall-ChequeLeaf } else { Install-ChequeLeaf }
  } catch {
    $failed = $true
    Write-Log "FAILED: $($_.Exception.Message)"
    Write-Host ''
    Write-Host "Setup failed: $($_.Exception.Message)" -ForegroundColor Red
  } finally {
    if ($Elevated) {
      Write-Host ''
      Read-Host 'Press Enter to close this window' | Out-Null
    }
  }
  # "exit" would also close the window of someone who ran this with "irm ... | iex", so only a script file sets it.
  if ($failed -and $PSCommandPath) { exit 1 }
}
