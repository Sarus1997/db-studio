using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using System.Data.Common;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;
using MySqlConnector;

static class LocalVault {
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
    struct Entry {
        public uint flags,type;
        public string name;
        public IntPtr comment;
        public long time;
        public uint size;
        public IntPtr data;
        public uint persist,count;
        public IntPtr attrs,alias;
        public string user;
    }
    [DllImport("advapi32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CredWriteW(ref Entry entry,uint flags);
    [DllImport("advapi32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CredReadW(string name,uint type,uint flags,out IntPtr result);
    [DllImport("advapi32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CredDeleteW(string name,uint type,uint flags);
    [DllImport("advapi32.dll")] static extern void CredFree(IntPtr result);
    static string Target(JsonNode b)=>"S2RLabs/DBStudio/"+Guid.Parse(b.S("uid")).ToString("N");
    static string Scope(JsonNode b)=>Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join("|",new[]{"engine","host","port","user","database","transport","pipe","sshHost","sshPort","sshUser","sshAuth","keyFile","pin","tls","verify","ca","clientCert","clientKey","windows","extra","rsa","clearAuth","sshExe","manualPin"}.Select(k=>Convert.ToBase64String(Encoding.UTF8.GetBytes(b.S(k))))))));
    static readonly string[] Fields=["password","sshPassword","keyPass"];
    public static void Fill(JsonNode b){
        if(!b.Yes("remember"))return;
        if(!CredReadW(Target(b),1,0,out var ptr)){
            if(Marshal.GetLastWin32Error()!=1168)throw new Exception("Windows Credential Manager unavailable");
            return;
        }
        try{
            var entry=Marshal.PtrToStructure<Entry>(ptr);
            var data=JsonNode.Parse(Marshal.PtrToStringUni(entry.data,(int)entry.size/2)!)!;
            if(data.S("scope")!=Scope(b))return;
            foreach(var k in Fields)if(b[k]!=null&&b.S(k)=="")b[k]=data.S(k);
        }finally{CredFree(ptr);}
    }
    public static void Save(JsonNode b){
        var target=Target(b);
        if(!b.Yes("remember")){
            if(!CredDeleteW(target,1,0)&&Marshal.GetLastWin32Error()!=1168)throw new Exception("ลบข้อมูล Windows Credential Manager ไม่สำเร็จ");
            return;
        }
        Fill(b);
        var obj=new JsonObject{["scope"]=Scope(b)};
        foreach(var k in Fields)obj[k]=b.S(k);
        var text=obj.ToJsonString();
        if(text.Length>1280)throw new Exception("ข้อมูลเกินขนาด Windows Credential Manager");
        var entry=new Entry{type=1,name=target,user=b.S("user"),data=Marshal.StringToCoTaskMemUni(text),size=(uint)text.Length*2,persist=2};
        try{if(!CredWriteW(ref entry,0))throw new Exception("Windows Credential Manager บันทึกไม่ได้");}
        finally{Marshal.ZeroFreeCoTaskMemUnicode(entry.data);}
    }
    static readonly string Folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DBStudio","Library");
    static readonly object Sync=new();
    public static byte[] Seal(string text)=>ProtectedData.Protect(Encoding.UTF8.GetBytes(text),null,DataProtectionScope.CurrentUser);
    public static string Open(byte[] data)=>Encoding.UTF8.GetString(ProtectedData.Unprotect(data,null,DataProtectionScope.CurrentUser));
    public static string Library(JsonNode b){
        lock(Sync){
            string path=Path.Combine(Folder,Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(b.S("scope"))))+".bin");
            if(b["payload"]!=null){
                string content=b.S("payload");
                if(content.Length>5000000)throw new Exception("SQL library exceeds 5 MB");
                Directory.CreateDirectory(Folder);
                File.WriteAllBytes(path+".tmp",Seal(content));File.Move(path+".tmp",path,true);
                return "OK";
            }
            return File.Exists(path)?Open(File.ReadAllBytes(path)):"{}";
        }
    }
}
sealed partial class Session {
    byte[]? retry;
    bool readOnly;
    readonly object cancelLock=new();
    DbCommand? running;
    public bool CancelQuery(){
        lock(cancelLock){
            if(running==null)return false;
            if(conn is SqliteConnection sq)SQLitePCL.raw.sqlite3_interrupt(sq.Handle);
            else running.Cancel();
            return true;
        }
    }
    public void EnsureWritable(){
        if(readOnly)throw new Exception("Read Only • ปิดการแก้ไขสำหรับการเชื่อมต่อนี้");
    }
    void CheckAccess(string sql){
        if(!readOnly)return;
        var body=Regex.Replace(sql,@"'(''|[^'])*'|""(""""|[^""])*""|`(``|[^`])*`","?",RegexOptions.None,TimeSpan.FromSeconds(1)).Trim().TrimEnd(';');
        if(Regex.IsMatch(body,@"^SHOW CREATE (?:TABLE|VIEW|TRIGGER|FUNCTION|PROCEDURE|EVENT) \?\.\?\s*$",RegexOptions.IgnoreCase))return;
        if(body.Contains(';')||body.Contains("/*!")||!Regex.IsMatch(body,@"^(SELECT|SHOW|DESCRIBE|PRAGMA\s+(main\.)?table_xinfo\s*\()",RegexOptions.IgnoreCase)||
            Regex.IsMatch(body,@"\b(INTO|UPDATE|DELETE|INSERT|TRUNCATE|REPLACE|CREATE|DROP|ALTER|LOCK|NEXTVAL|SETVAL|LOAD_FILE|OUTFILE|DUMPFILE|EXECUTE|CALL)\b",RegexOptions.IgnoreCase))
            EnsureWritable();
    }
    public Session Reopen(Func<string,bool> confirm){
        if(InTransaction||retry==null)throw new Exception("ไม่สามารถเชื่อมต่อซ้ำระหว่างธุรกรรมหรือเมื่อปิด Auto Reconnect");
        var p=JsonNode.Parse(LocalVault.Open(retry))!;
        p["startup"]="";
        var candidate=new Session{Gate=Gate};
        try{candidate.Open(p,confirm);return candidate;}catch{candidate.Dispose();throw new Exception("เชื่อมต่อใหม่ไม่สำเร็จ โปรดตรวจสอบการเชื่อมต่อ");}
    }
    public bool Health(){
        try{Ping();return true;}catch{return false;}
    }
}
