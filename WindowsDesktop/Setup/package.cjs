const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(process.argv[2]),output=process.argv[3];
const xml=s=>s.replaceAll('&','&amp;').replaceAll('"','&quot;');
const id=s=>crypto.createHash('sha256').update(s).digest('hex').slice(0,24);
const refs=[];
function guid(name){
 const v=crypto.createHash('sha256').update('DBStudio-desktop-1/'+name.toLowerCase()).digest('hex');
 return [v.slice(0,8),v.slice(8,12),'8'+v.slice(13,16),'a'+v.slice(17,20),v.slice(20,32)].join('-');
}
function tree(dir){
 let buf='';
 const children=fs.readdirSync(dir,{withFileTypes:true});
 let remove=true;
 for(const item of children){
  const full=path.join(dir,item.name),relative=path.relative(root,full),code=id(relative);
  if(item.isDirectory())buf+='<Directory Id="D'+code+'" Name="'+xml(item.name)+'">'+tree(full)+'</Directory>\n';
  else{
   const fid=relative==='DBStudio.exe'?'MainExe':'F'+code;
   refs.push('<ComponentRef Id="C'+code+'"/>');
   buf+='<Component Id="C'+code+'" Guid="'+guid(relative)+'"><File Id="'+fid+'" Source="'+xml(full)+'"/>'+
   '<RegistryValue Root="HKCU" Key="Software\\DBStudio\\Components" Name="'+code+'" Value="1" Type="integer" KeyPath="yes"/>'+
   (remove?'<RemoveFolder Id="R'+code+'" On="uninstall"/>':'')+'</Component>\n';
   remove=false;
  }
 }
 return buf;
}
const content=tree(root);
fs.writeFileSync(output,[
 '<Wix xmlns="http://wixtoolset.org/schemas/v4/wxs">',
 '<Package Name="DB Studio" Manufacturer="S2R Labs" Version="1.3.1" Language="1033" Scope="perUser" UpgradeCode="A8A55871-8270-4C13-8B49-FD63B3FAD29E" InstallerVersion="500">',
 '<MajorUpgrade DowngradeErrorMessage="A newer version of DB Studio is already installed."/>',
 '<MediaTemplate EmbedCab="yes" CompressionLevel="medium"/>',
 '<Icon Id="Studio.ico" SourceFile="'+xml(path.join(root,'DBStudio.exe'))+'"/><Property Id="ARPPRODUCTICON" Value="Studio.ico"/>',
 '<Launch Condition="Installed OR VersionNT64" Message="DB Studio requires Windows 10 or newer, x64."/>',
 '<StandardDirectory Id="LocalAppDataFolder"><Directory Id="AppsDir" Name="Programs"><Directory Id="INSTALLFOLDER" Name="DB Studio">',
 content,
 '</Directory></Directory></StandardDirectory>',
 '<StandardDirectory Id="ProgramMenuFolder"><Component Id="StartMenu" Guid="BC4B75F8-E933-4CD5-A111-DB3FA346CA3C">',
 '<Shortcut Id="LaunchStudio" Name="DB Studio" Description="Database management and SQL editor" Target="[#MainExe]" WorkingDirectory="INSTALLFOLDER" Icon="Studio.ico"/>',
 '<RegistryValue Root="HKCU" Key="Software\\DBStudio" Name="Installed" Type="integer" Value="1" KeyPath="yes"/>',
 '</Component></StandardDirectory>',
 '<Feature Id="Studio" Title="DB Studio" Level="1"><ComponentRef Id="StartMenu"/>',...refs,
 '</Feature></Package></Wix>'].join('\n'));




