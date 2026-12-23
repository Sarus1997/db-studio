using System.Data.Common;
using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using MySqlConnector;
using Npgsql;
using Microsoft.Data.SqlClient;

sealed partial class Session {
    Process? plink;
    int timeout=90;
    string logFile="";
    bool ddl,dml;
    Regex? hidden;
    public string Security {get;private set;}="";
    public int LocalPort {get;private set;}
    public int PingInterval {get;private set;}

    static int Number(JsonNode p,string key,int fallback,int min,int max){
        int n=p.S(key)==""?fallback:p.N(key,-1);
        if(n<min||n>max)throw new Exception($"{key} ต้องอยู่ระหว่าง {min} และ {max}");
        return n;
    }
    static string LocalFile(string file){
        if(!Path.IsPathFullyQualified(file)||file.StartsWith(@"\\")||!File.Exists(file))
            throw new Exception("ไม่พบไฟล์ในเครื่อง "+file);
        return file;
    }
    static int FreePort(){
        var listener=new TcpListener(IPAddress.Loopback,0);
        listener.Start();
        try{return ((IPEndPoint)listener.LocalEndpoint).Port;}finally{listener.Stop();}
    }
    void StartPlink(JsonNode p,string pin,string host,int remote,int local,int wait){
        string exe=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"PuTTY","plink.exe");
        if(!File.Exists(exe))throw new Exception("ไม่พบ PuTTY\\plink.exe ใน Program Files ให้ติดตั้ง PuTTY หรือเลือก SSH.NET");
        if(p.S("sshPassword")!="")throw new Exception("Plink ใช้ Pageant หรือคีย์ที่ไม่ต้องถามรหัสผ่าน เลือก SSH.NET เพื่อใช้รหัสผ่าน");
        if(!Regex.IsMatch(p.S("sshHost"),@"\A[a-zA-Z0-9_:][a-zA-Z0-9._:-]*\z")||host.Contains(':'))
            throw new Exception("Plink ต้องใช้ชื่อ DNS หรือ IPv4 สำหรับปลายทาง");
        if(local==0)local=FreePort();
        var start=new ProcessStartInfo(exe){UseShellExecute=false,CreateNoWindow=true,RedirectStandardError=true};
        foreach(var arg in new[]{"-ssh","-batch","-N","-hostkey","SHA256:"+pin,"-P",p.S("sshPort","22"),"-l",p.S("sshUser"),"-L",$"127.0.0.1:{local}:{host}:{remote}"})start.ArgumentList.Add(arg);
        if(p.S("sshAuth")=="agent")start.ArgumentList.Add("-agent");
        if(p.S("keyFile")!=""){start.ArgumentList.Add("-noagent");start.ArgumentList.Add("-i");start.ArgumentList.Add(LocalFile(p.S("keyFile")));}
        start.ArgumentList.Add(p.S("sshHost"));
        var probe=new TcpListener(IPAddress.Loopback,local);
        probe.ExclusiveAddressUse=true;probe.Start();probe.Stop();
        plink=Process.Start(start)??throw new Exception("เปิด Plink ไม่สำเร็จ");
        var errors=plink.StandardError.ReadToEndAsync();
        var sw=Stopwatch.StartNew();
        while(sw.Elapsed.TotalSeconds<wait){
            if(plink.HasExited)throw new Exception("Plink • "+errors.GetAwaiter().GetResult());
            if(ListeningByPlink(local,plink.Id)){LocalPort=local;return;}
            Thread.Sleep(100);
        }
        throw new TimeoutException("Plink หมดเวลารอพอร์ต SSH");
    }
    [System.Runtime.InteropServices.DllImport("iphlpapi.dll")]
    static extern uint GetExtendedTcpTable(byte[]? data,ref int size,bool sort,int family,int table,int reserved);
    static bool ListeningByPlink(int port,int pid){
        int size=0;
        GetExtendedTcpTable(null,ref size,false,2,3,0);
        var bytes=new byte[size];
        if(GetExtendedTcpTable(bytes,ref size,false,2,3,0)!=0||size<4)return false;
        for(int i=4;i+24<=size && i<4+24L*BitConverter.ToUInt32(bytes);i+=24)
            if(BitConverter.ToUInt32(bytes,i+4)==0x0100007f && bytes[i+8]*256+bytes[i+9]==port && BitConverter.ToInt32(bytes,i+20)==pid)return true;
        return false;
    }
    static void Parameters(DbConnectionStringBuilder cs,string extra){
        if(string.IsNullOrWhiteSpace(extra))return;
        var input=new DbConnectionStringBuilder{ConnectionString=extra};
        foreach(string key in input.Keys){
            string name=key.Replace(" ","").ToLowerInvariant();
            bool ok=cs switch{
                MySqlConnectionStringBuilder=>name is "applicationname" or "keepalive" or "connectiontimeout" or "useaffectedrows" or "treattinyasboolean" or "cancellationtimeout",
                NpgsqlConnectionStringBuilder=>name is "applicationname" or "keepalive" or "timeout" or "searchpath" or "includerrordetail" or "timezone" or "readbuffersize",
                SqlConnectionStringBuilder=>name is "applicationname" or "connecttimeout" or "packetsize" or "multipleactiveresultsets" or "applicationintent" or "multisubnetfailover",
                _=>false
            };
            if(!ok)throw new Exception("ไม่รองรับพารามิเตอร์ "+key);
            cs[key]=input[key];
        }
    }
    public static bool ValidateOptions(JsonNode p){
        if(p.S("extra")!=""){
            DbConnectionStringBuilder builder=p.S("engine") switch{
                "mysql"=>new MySqlConnectionStringBuilder(),
                "mssql"=>new SqlConnectionStringBuilder(),
                "postgres"=>new NpgsqlConnectionStringBuilder(),
                _=>throw new Exception("ไม่รองรับพารามิเตอร์เพิ่มเติม")
            };
            Parameters(builder,p.S("extra"));
        }
        if(p.S("hidePattern")!="")_=new Regex(p.S("hidePattern"),RegexOptions.IgnoreCase|RegexOptions.CultureInvariant,TimeSpan.FromMilliseconds(80));
        return true;
    }
    static string ClientTime(){
        var offset=TimeZoneInfo.Local.GetUtcOffset(DateTime.Now);
        return (offset<TimeSpan.Zero?"-":"+")+offset.Duration().ToString(@"hh\:mm");
    }
    void Configure(JsonNode p){
        timeout=Number(p,"queryTimeout",90,1,86400);
        PingInterval=Number(p,"ping",0,0,86400);
        if(p.S("hidePattern")!="")hidden=new Regex(p.S("hidePattern"),RegexOptions.IgnoreCase|RegexOptions.CultureInvariant,TimeSpan.FromMilliseconds(80));
        if(p.S("startup")!=""){
            var script=LocalFile(p.S("startup"));
            if(!script.EndsWith(".sql",StringComparison.OrdinalIgnoreCase)||new FileInfo(script).Length>8*1024*1024)throw new Exception("Startup script ต้องเป็นไฟล์ .sql ไม่เกิน 8 MB");
        }
        logFile=p.S("logFile");
        ddl=p.Yes("ddl");dml=p.Yes("dml");
        if(logFile!="" && (!Path.IsPathFullyQualified(logFile)||logFile.StartsWith(@"\\")||!logFile.EndsWith(".log",StringComparison.OrdinalIgnoreCase)||!Directory.Exists(Path.GetDirectoryName(logFile))))
            throw new Exception("เลือกไฟล์ .log ในโฟลเดอร์ที่มีอยู่ในเครื่อง");
    }
    public string[] Visible(JsonNode b)=>b["names"]!.AsArray().Select(x=>x!.ToString()).Where(x=>hidden?.IsMatch(x)!=true).ToArray();
    public void Ping(){
        if(conn is MySqlConnection my){
            if(!my.Ping())throw new Exception("ไม่ได้รับการตอบกลับจาก MySQL");
        }else{
            using var c=Command(conn is FirebirdSql.Data.FirebirdClient.FbConnection?"SELECT 1 FROM RDB$DATABASE":"SELECT 1");
            c.ExecuteScalar();
        }
    }
    void AfterOpen(JsonNode p){
        if(p.Yes("tls")&&conn is MySqlConnection or NpgsqlConnection){
            using var c=Command(conn is MySqlConnection?"SHOW SESSION STATUS LIKE 'Ssl_cipher'":"SELECT cipher FROM pg_stat_ssl WHERE pid=pg_backend_pid()");
            using var r=c.ExecuteReader();
            Security=r.Read()?r.GetString(r.FieldCount-1):"";
            if(Security=="")throw new Exception("ไม่พบ TLS cipher");
            var suites=p.S("cipher").Split(',',StringSplitOptions.TrimEntries|StringSplitOptions.RemoveEmptyEntries);
            if(suites.Length>0&&!suites.Contains(Security,StringComparer.OrdinalIgnoreCase))throw new Exception("TLS cipher ที่เซิร์ฟเวอร์เลือกไม่อยู่ในรายการ • "+Security);
        }
        if(p.Yes("clientTime")&&conn is MySqlConnection){
            using var c=Command("SET SESSION time_zone='"+ClientTime()+"'");c.ExecuteNonQuery();
        }
        if(p.Yes("clientTime")&&conn is NpgsqlConnection){
            using var c=Command("SET TIME ZONE INTERVAL '"+ClientTime()+"' HOUR TO MINUTE");c.ExecuteNonQuery();
        }
        if(p.Yes("unicode")&&conn is MySqlConnection){
            using var c=Command("SET NAMES utf8mb4");c.ExecuteNonQuery();
        }
        Ping();
        if(p.S("op")=="test")return;
        if(p.S("startup")!=""){
            string sql=File.ReadAllText(p.S("startup"));
            using var cmd=Command(sql);
            Audit(sql);cmd.ExecuteNonQuery();
        }
    }
    void Audit(string sql){
        if(logFile==""||(!ddl&&!dml))return;
        // Never put parameter values, string literals, comments or account commands into logs.
        if(Regex.IsMatch(sql,@"(?i)\b(password|identified|secret|token|credential|account|login|user|role|keyring)\b"))return;
        string shape=Regex.Replace(sql,@"(?s)/\*.*?\*/|--[^\r\n]*|#[^\r\n]*|'(?:''|\\.|[^'\\])*'|""(?:""""|\\.|[^""\\])*""|\b(?:0x[\da-fA-F]+|\d+(\.\d+)?)\b","?",RegexOptions.None,TimeSpan.FromSeconds(1));
        if(shape.IndexOfAny(['\'','"','$'])>=0)return;
        foreach(string stmt in shape.Split(';',StringSplitOptions.RemoveEmptyEntries|StringSplitOptions.TrimEntries)){
            var verb=Regex.Match(stmt,@"^\w+").Value.ToUpperInvariant();
            if((ddl&&verb is "CREATE" or "ALTER" or "DROP" or "TRUNCATE" or "RENAME")||(dml&&verb is "INSERT" or "UPDATE" or "DELETE" or "REPLACE" or "MERGE")){
                string line=Regex.Replace(stmt,@"\s+"," ");
                File.AppendAllText(logFile,$"{DateTimeOffset.Now:O}  {line[..Math.Min(line.Length,4096)]}\r\n");
            }
        }
    }
}
