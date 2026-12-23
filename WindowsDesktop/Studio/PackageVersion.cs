using System.Runtime.InteropServices;
using System.Text;
static class PackageVersion {
    [DllImport("msi.dll",CharSet=CharSet.Unicode)]static extern uint MsiOpenDatabase(string path,IntPtr mode,out uint db);
    [DllImport("msi.dll",CharSet=CharSet.Unicode)]static extern uint MsiDatabaseOpenView(uint db,string sql,out uint view);
    [DllImport("msi.dll")]static extern uint MsiViewExecute(uint view,uint record);
    [DllImport("msi.dll")]static extern uint MsiViewFetch(uint view,out uint record);
    [DllImport("msi.dll",CharSet=CharSet.Unicode)]static extern uint MsiRecordGetString(uint record,uint field,StringBuilder text,ref uint size);
    [DllImport("msi.dll")]static extern uint MsiCloseHandle(uint handle);
    static void Require(uint code){if(code!=0)throw new InvalidDataException("Invalid MSI package");}
    static string Read(uint db,string name){
        Require(MsiDatabaseOpenView(db,"SELECT \x60Value\x60 FROM \x60Property\x60 WHERE \x60Property\x60='"+name+"'",out uint view));
        try{
            Require(MsiViewExecute(view,0));Require(MsiViewFetch(view,out uint row));
            try{
                var text=new StringBuilder(128);uint size=128;
                Require(MsiRecordGetString(row,1,text,ref size));return text.ToString();
            }finally{MsiCloseHandle(row);}
        }finally{MsiCloseHandle(view);}
    }
    public static string Check(string path){
        Require(MsiOpenDatabase(path,IntPtr.Zero,out uint db));
        try{
            if(Read(db,"Manufacturer")!="S2R Labs"||Read(db,"ProductName")!="DB Studio"||!Guid.TryParse(Read(db,"UpgradeCode"),out var code)||code!=Guid.Parse("A8A55871-8270-4C13-8B49-FD63B3FAD29E"))throw new InvalidDataException("Not DB Studio");
            var version=Version.Parse(Read(db,"ProductVersion"));
            return "DB Studio "+version+(version>new Version(1,3,0)?" · Newer version available":" · No newer version")+" · Metadata only. Signature not verified.";
        }finally{MsiCloseHandle(db);}
    }
}
