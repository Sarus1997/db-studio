# Requires Windows x64, .NET 10 SDK, Node.js >= 20 and PowerShell.
$ErrorActionPreference='Stop'
function Invoke-StudioSignature([string] $Path) {
 if (!$env:S2R_SIGN_THUMBPRINT) { Write-Warning "Unsigned build ($Path)"; return }
 if ($env:S2R_SIGN_THUMBPRINT -notmatch '^[0-9a-fA-F]{40}$' -or $env:S2R_TIMESTAMP_URL -notmatch '^https?://') {throw 'Configure S2R_SIGN_THUMBPRINT and S2R_TIMESTAMP_URL'}
 & signtool.exe sign /sha1 $env:S2R_SIGN_THUMBPRINT /fd SHA256 /tr $env:S2R_TIMESTAMP_URL /td SHA256 $Path
 if ($LASTEXITCODE) {throw 'Signing failed'}
 & signtool.exe verify /pa $Path
 if ($LASTEXITCODE) {throw 'Signature verification failed'}
}
Push-Location $PSScriptRoot
try {
 $build=Join-Path $PSScriptRoot 'build'
 $out=Join-Path $build 'publish'
 $tools=Join-Path $build 'tools'
 $cache=Join-Path $build 'packages'
 $env:DOTNET_ROLL_FORWARD='Major'
 if(!(Test-Path "$tools\wix.exe")){
   dotnet tool install wix --version 4.0.6 --tool-path $tools
   if($LASTEXITCODE){throw 'WiX installation failed'}
 }
 dotnet restore Studio --locked-mode --packages $cache
 if($LASTEXITCODE){throw 'NuGet restore failed'}
 dotnet publish Studio --no-restore -c Release -o $out -p:DebugType=None
 if($LASTEXITCODE){throw 'Publish failed'}
 & "$PSScriptRoot\Setup\notices.ps1" $cache "$out\ThirdPartyNotices.txt"
 Invoke-StudioSignature "$out\DBStudio.exe"
 node Setup/package.cjs $out "$build\Studio.wxs"
 if($LASTEXITCODE){throw 'Generation of WiX package failed'}
 & "$tools\wix.exe" build -arch x64 "$build\Studio.wxs" -intermediateFolder "$build\obj" -pdbtype none -out "$build\DBStudio-1.3.0-x64.msi"
 if($LASTEXITCODE){throw 'WiX build failed'}
 $package="$build\DBStudio-1.3.0-x64.msi"
 Invoke-StudioSignature $package
 $release=New-Item -ItemType Directory -Force -Path "$PSScriptRoot\Release"
 Copy-Item -LiteralPath $package -Destination $release.FullName
 Write-Host "$release\DBStudio-1.3.0-x64.msi"
} finally {Pop-Location}
