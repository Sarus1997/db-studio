param([string]$Packages,[string]$Destination)
$ErrorActionPreference='Stop'
$doc = [Text.StringBuilder]::new()
[void]$doc.AppendLine("DB Studio Desktop — dependencies and notices")
[void]$doc.AppendLine("Original JSAMPP DB Studio interface and icon provided by the user, credited to S2R Labs.")
foreach($file in Get-ChildItem -LiteralPath $Packages -File -Filter '*.nuspec' -Recurse | Sort-Object FullName){
 $info=([xml](Get-Content -LiteralPath $file.FullName -Raw)).package.metadata
 if($info.id -eq 'Microsoft.AspNetCore.App.Runtime.win-x64'){continue}
 [void]$doc.AppendLine("`n$($info.id) $($info.version) - $($info.authors)")
 [void]$doc.AppendLine([string]$info.copyright)
 [void]$doc.AppendLine("https://www.nuget.org/packages/$($info.id)/$($info.version)")
 [void]$doc.AppendLine([string]$info.licenseUrl)
 foreach($notice in Get-ChildItem -LiteralPath $file.DirectoryName -File | Where-Object Name -Match '^(license|third.party|thirdparty|notice|license\\.txt|licence)'){
   [void]$doc.AppendLine([IO.File]::ReadAllText($notice.FullName))
 }
}
[IO.File]::WriteAllText($Destination,$doc.ToString())
