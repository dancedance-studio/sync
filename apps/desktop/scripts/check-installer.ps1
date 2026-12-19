<#
  The release check's run of the installer on a clean Windows machine (GitHub's windows-latest), in order: a silent
  per-user install (/S) with both "What Sync sends" answers on, the installed app's signature, its update settings, its
  name and version in its file details, the app starting and reporting its version (--print-version) and its data
  folder (--print-data-folder), then a silent uninstall.

  With -UpdateFrom it checks an update instead: it installs that older installer silently, puts a marker file into the
  data folder the older version uses, runs the new installer the way the app's own updater does (/S --updated), and
  checks that the new app is in the same install folder, starts, still uses that data folder with the marker in it,
  and that a silent uninstall removes it.

  It stops at the first step that fails and writes that step's name to $env:GITHUB_OUTPUT as failed-step, for the
  "check failed" message. Never run it on a computer you use: it installs and uninstalls Sync for the current user.

  Usage: check-installer.ps1 -Installer <Setup.exe> -Version 0.2.0 [-ExpectedPublisher 'SignPath Foundation']
         check-installer.ps1 -Installer <Setup.exe> -Version 0.3.0 -UpdateFrom <the older Setup.exe>
  Without -ExpectedPublisher the release is unsigned (docs/code-signing-policy.md): the installed app must then have no
  signature at all, so a half-signed build is caught, and its update settings must not ask for a publisher's signature.
#>
param(
  [Parameter(Mandatory = $true)] [string] $Installer,
  [Parameter(Mandatory = $true)] [string] $Version,
  [string] $ExpectedPublisher = '',
  [string] $UpdateFrom = ''
)

$ErrorActionPreference = 'Stop'
# productName in electron-builder.yml: it names the program file, its details and a new install's data folder.
$ProductName = 'superstep Sync'
# The name in this user's apps list (uninstallDisplayName in electron-builder.yml).
$UninstallDisplayName = 'superstep Sync'
# Older installers listed Sync under its earlier name, so a copy from one of them must also count as already installed.
$UninstallDisplayNames = @($UninstallDisplayName, 'dancedance.studio Sync')
$UninstallEntries = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
# The folder Electron puts the data folder in (its appData path), spelled the way Electron gets it from Windows.
$AppDataFolder = [Environment]::GetFolderPath('ApplicationData')
$DataFolderMarkerName = 'update-check-marker.txt'
$ScriptsFolder = $PSScriptRoot
$WaitSeconds = 300

function Invoke-CheckStep([string] $StepName, [scriptblock] $Check) {
  Write-Host "::group::$StepName"
  try {
    & $Check
  } catch {
    Write-Host "::error::$($StepName): $($_.Exception.Message)"
    if ($env:GITHUB_OUTPUT) { "failed-step=$StepName" | Out-File -FilePath $env:GITHUB_OUTPUT -Append -Encoding utf8 }
    Write-Host '::endgroup::'
    exit 1
  }
  Write-Host '::endgroup::'
}

function Get-SyncUninstallEntries {
  Get-ItemProperty -Path $UninstallEntries -ErrorAction SilentlyContinue | Where-Object { $UninstallDisplayNames -contains $_.DisplayName }
}

function Get-SyncUninstallEntry {
  Get-SyncUninstallEntries | Select-Object -First 1
}

function Get-UninstallerPath($Entry) {
  if ($Entry.QuietUninstallString -notmatch '^"([^"]+)"') { throw "The uninstall command looks wrong: $($Entry.QuietUninstallString)" }
  return $Matches[1]
}

function Test-SamePath([string] $FirstPath, [string] $SecondPath) {
  return [string]::Equals($FirstPath.TrimEnd('\'), $SecondPath.TrimEnd('\'), [System.StringComparison]::OrdinalIgnoreCase)
}

# Runs a program and waits for it, but never forever; returns its exit code (and its output, with -OutputFile).
function Invoke-Program([string] $FilePath, [string[]] $Arguments, [string] $OutputFile = '') {
  $options = @{ FilePath = $FilePath; ArgumentList = $Arguments; PassThru = $true }
  if ($OutputFile) { $options.RedirectStandardOutput = $OutputFile }
  $process = Start-Process @options
  $null = $process.Handle # without it PowerShell forgets the exit code
  if (-not $process.WaitForExit($WaitSeconds * 1000)) {
    Stop-Process -Id $process.Id -Force
    throw "$FilePath was still running after $WaitSeconds seconds."
  }
  return $process.ExitCode
}

# Runs the installed app with an argument that makes it print one line and quit (--print-version, --print-data-folder).
function Get-PrintedLine([string] $AppPath, [string] $Argument) {
  $outputFile = Join-Path $env:RUNNER_TEMP "$($Argument.TrimStart('-')).txt"
  $exitCode = Invoke-Program -FilePath $AppPath -Arguments @($Argument) -OutputFile $outputFile
  if ($exitCode -ne 0) { throw "$Argument ended with exit code $exitCode." }
  # Electron writes an empty line before the app's own output.
  $line = Get-Content -LiteralPath $outputFile | Where-Object { $_.Trim() } | Select-Object -Last 1
  if ($null -eq $line) { return '' }
  return $line.Trim()
}

function Wait-Until([scriptblock] $Condition, [string] $Problem) {
  $giveUpAt = (Get-Date).AddSeconds($WaitSeconds)
  while (-not (& $Condition)) {
    if ((Get-Date) -gt $giveUpAt) { throw $Problem }
    Start-Sleep -Seconds 2
  }
}

function Assert-ReportedVersion {
  $reportedVersion = Get-PrintedLine -AppPath $script:AppPath -Argument '--print-version'
  if ($reportedVersion -ne $Version) { throw "The app says it is version '$reportedVersion', not $Version." }
  Write-Host "The app says $Version."
}

function Invoke-SilentUninstall {
  # The uninstaller copies itself to a temporary folder and runs from there, so the files are watched instead of it.
  $exitCode = Invoke-Program -FilePath $script:UninstallerPath -Arguments @('/currentuser', '/S')
  if ($exitCode -ne 0) { throw "The uninstaller ended with exit code $exitCode." }
  Wait-Until { -not (Test-Path -LiteralPath $script:AppPath) -and -not (Get-SyncUninstallEntry) } "The app or its entry in this user's apps was still there after $WaitSeconds seconds."
  if (Get-ItemProperty -Path 'HKCU:\Software\Classes\dancedance-sync' -ErrorAction SilentlyContinue) { throw 'The dancedance-sync link scheme is still registered.' }
  Write-Host 'Uninstalled.'
}

$script:UninstallerPath = ''
$script:InstallFolder = ''
$script:AppPath = ''
$script:OlderAppPath = ''
$script:OlderDataFolder = ''

if ($UpdateFrom) {
  Invoke-CheckStep 'update: silent install of the older version' {
    if (Get-SyncUninstallEntry) { throw 'Sync is already installed on this machine; the check needs a clean one.' }
    # The older program file and its data folder are both named after the older version's product name.
    $olderProductName = (Get-Item -LiteralPath $UpdateFrom).VersionInfo.ProductName
    if (-not $olderProductName) { throw "The older installer $UpdateFrom names no product in its file details." }
    $exitCode = Invoke-Program -FilePath $UpdateFrom -Arguments @('/S')
    if ($exitCode -ne 0) { throw "The older installer ended with exit code $exitCode." }
    $entry = Get-SyncUninstallEntry
    if (-not $entry) { throw "The older installer added no Sync to this user's apps." }
    $script:InstallFolder = Split-Path -Parent (Get-UninstallerPath $entry)
    $script:OlderAppPath = Join-Path $script:InstallFolder "$olderProductName.exe"
    if (-not (Test-Path -LiteralPath $script:OlderAppPath)) { throw "There is no $script:OlderAppPath." }
    $script:OlderDataFolder = Join-Path $AppDataFolder $olderProductName
    Write-Host "$olderProductName $($entry.DisplayVersion) is installed in $script:InstallFolder."
  }

  Invoke-CheckStep 'update: a marker in the older version''s data folder' {
    $null = New-Item -ItemType Directory -Force -Path $script:OlderDataFolder
    Set-Content -LiteralPath (Join-Path $script:OlderDataFolder $DataFolderMarkerName) -Value 'Made by check-installer.ps1 before the update.' -Encoding ascii
    Write-Host "Put $DataFolderMarkerName into $script:OlderDataFolder."
  }

  Invoke-CheckStep 'update: the new installer, run as the app''s updater runs it' {
    # The updater adds --force-run when the player chose "Restart to update"; it is left out so no window opens here.
    $exitCode = Invoke-Program -FilePath $Installer -Arguments @('/S', '--updated')
    if ($exitCode -ne 0) { throw "The installer ended with exit code $exitCode." }
    $entries = @(Get-SyncUninstallEntries)
    if ($entries.Count -ne 1) { throw "This user's apps list Sync $($entries.Count) times, not once." }
    $entry = $entries[0]
    if ($entry.DisplayName -cne $UninstallDisplayName) { throw "Windows lists it as '$($entry.DisplayName)', not '$UninstallDisplayName'." }
    if ($entry.DisplayVersion -ne $Version) { throw "Windows lists version $($entry.DisplayVersion), not $Version." }
    $script:UninstallerPath = Get-UninstallerPath $entry
    $installFolder = Split-Path -Parent $script:UninstallerPath
    if (-not (Test-SamePath $installFolder $script:InstallFolder)) { throw "The update is in $installFolder, not in the older version's $script:InstallFolder." }
    $script:AppPath = Join-Path $script:InstallFolder "$ProductName.exe"
    if (-not (Test-Path -LiteralPath $script:AppPath)) { throw "There is no $script:AppPath." }
    if (-not (Test-SamePath $script:OlderAppPath $script:AppPath) -and (Test-Path -LiteralPath $script:OlderAppPath)) { throw "The older program $script:OlderAppPath is still there." }
    Write-Host "Updated to $Version in $script:InstallFolder."
  }

  Invoke-CheckStep 'update: the app starts and reports its version' {
    Assert-ReportedVersion
  }

  Invoke-CheckStep 'update: the app keeps the older version''s data folder' {
    $dataFolder = Get-PrintedLine -AppPath $script:AppPath -Argument '--print-data-folder'
    if (-not (Test-SamePath $dataFolder $script:OlderDataFolder)) { throw "The app uses '$dataFolder', not $script:OlderDataFolder, which the older version used." }
    if (-not (Test-Path -LiteralPath (Join-Path $dataFolder $DataFolderMarkerName))) { throw "$DataFolderMarkerName is no longer in $dataFolder." }
    Write-Host "The app uses $dataFolder, and the marker is still there."
  }

  Invoke-CheckStep 'update: silent uninstall' {
    Invoke-SilentUninstall
  }
  exit 0
}

Invoke-CheckStep 'silent per-user install' {
  if (Get-SyncUninstallEntry) { throw "$UninstallDisplayName is already installed on this machine; the check needs a clean one." }
  $exitCode = Invoke-Program -FilePath $Installer -Arguments @('/S')
  if ($exitCode -ne 0) { throw "The installer ended with exit code $exitCode." }
  $entry = Get-SyncUninstallEntry
  if (-not $entry) { throw "The installer added no $UninstallDisplayName to this user's apps." }
  if ($entry.DisplayName -cne $UninstallDisplayName) { throw "Windows lists it as '$($entry.DisplayName)', not '$UninstallDisplayName'." }
  if ($entry.DisplayVersion -ne $Version) { throw "Windows lists version $($entry.DisplayVersion), not $Version." }
  $script:UninstallerPath = Get-UninstallerPath $entry
  $installFolder = Split-Path -Parent $script:UninstallerPath
  if (-not $installFolder.StartsWith($env:LOCALAPPDATA, [System.StringComparison]::OrdinalIgnoreCase)) { throw "It installed in $installFolder, not in this user's folder." }
  $script:InstallFolder = $installFolder
  $script:AppPath = Join-Path $installFolder "$ProductName.exe"
  if (-not (Test-Path -LiteralPath $script:AppPath)) { throw "There is no $script:AppPath." }
  $choices = Get-Content -LiteralPath (Join-Path $installFolder 'installer-choices.json') -Raw | ConvertFrom-Json
  if ($choices.isAutomaticUpdateCheckOn -ne $true -or $choices.shouldStartWithWindows -ne $true) { throw "A silent install must keep both choices on; installer-choices.json says $($choices | ConvertTo-Json -Compress)." }
  Write-Host "Installed in $installFolder."
}

Invoke-CheckStep 'the installed app''s signature' {
  $expectation = if ($ExpectedPublisher) { $ExpectedPublisher } else { '--not-signed' }
  & node (Join-Path $ScriptsFolder 'check-signature.mjs') $script:AppPath $expectation
  if ($LASTEXITCODE -ne 0) { throw 'The installed app is not signed as it should be.' }
}

# electron-updater reads the installed app's resources\app-update.yml: without it the app can't update at all. It checks
# an update's signature only when that file names a publisherName (electron-builder writes one when it signs with a
# certificate itself); an unsigned app with one would refuse every unsigned update, so players would be stuck on it.
Invoke-CheckStep 'the app''s update settings' {
  $updateSettingsPath = Join-Path $script:InstallFolder 'resources\app-update.yml'
  if (-not (Test-Path -LiteralPath $updateSettingsPath)) { throw "There is no $updateSettingsPath, so the app can't update itself." }
  $updateSettings = Get-Content -LiteralPath $updateSettingsPath -Raw
  Write-Host $updateSettings
  if ($updateSettings -notmatch '(?m)^provider: github\s*$' -or $updateSettings -notmatch '(?m)^owner: dancedance-studio\s*$' -or $updateSettings -notmatch '(?m)^repo: sync\s*$') { throw 'app-update.yml doesn''t point at this repo''s GitHub releases.' }
  if (-not $ExpectedPublisher -and $updateSettings -match '(?m)^\s*publisherName:') { throw 'app-update.yml names a publisherName, so this unsigned app would refuse every unsigned update.' }
  Write-Host 'The app takes its updates from this repo''s GitHub releases.'
}

Invoke-CheckStep 'the name and version in the files'' details' {
  $installerDetails = (Get-Item -LiteralPath $Installer).VersionInfo
  $appDetails = (Get-Item -LiteralPath $script:AppPath).VersionInfo
  if ($installerDetails.ProductName -ne $ProductName -or $appDetails.ProductName -ne $ProductName) { throw "The product names are '$($installerDetails.ProductName)' and '$($appDetails.ProductName)', not '$ProductName'." }
  if ($installerDetails.ProductVersion -ne $Version -or $appDetails.FileVersion -ne $Version) { throw "The versions are '$($installerDetails.ProductVersion)' and '$($appDetails.FileVersion)', not '$Version'." }
  Write-Host "Both say $ProductName $Version."
}

Invoke-CheckStep 'the app starts and reports its version' {
  Assert-ReportedVersion
}

Invoke-CheckStep 'the app''s data folder' {
  $expectedDataFolder = Join-Path $AppDataFolder $ProductName
  $dataFolder = Get-PrintedLine -AppPath $script:AppPath -Argument '--print-data-folder'
  if (-not (Test-SamePath $dataFolder $expectedDataFolder)) { throw "The app would use '$dataFolder', not $expectedDataFolder." }
  Write-Host "The app uses $dataFolder."
}

Invoke-CheckStep 'silent uninstall' {
  Invoke-SilentUninstall
}
