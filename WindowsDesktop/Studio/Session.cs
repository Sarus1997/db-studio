using System.Data.Common;
using System.Diagnostics;
using System.Globalization;
using System.Text.Json.Nodes;
using MySqlConnector;
using Npgsql;
using Microsoft.Data.SqlClient;
using Microsoft.Data.Sqlite;
using FirebirdSql.Data.FirebirdClient;
using Renci.SshNet;
using Renci.SshNet.Common;

static class Fields {
    public static string S(this JsonNode obj,string key,string fallback="") => obj[key]?.ToString() ?? fallback;
    public static bool Yes(this JsonNode obj,string key) => obj[key]?.GetValue<bool>() == true;
    public static int N(this JsonNode obj,string key,int fallback) => int.TryParse(obj.S(key),out int i)?i:fallback;
}
sealed partial class Session : IDisposable {
    DbConnection conn=null!;
    SshClient? ssh;
    ForwardedPortLocal? port;
    PrivateKeyFile? key;
    public string Version => conn.ServerVersion;
    public void Dispose(){
        try { try{tx?.Dispose();}finally{conn?.Dispose();} } finally { port?.Dispose(); ssh?.Dispose(); key?.Dispose(); if(plink!=null){if(!plink.HasExited)plink.Kill();plink.Dispose();} }
    }
    public void Open(JsonNode p,Func<string,bool> confirm) {
        readOnly=p.Yes("readOnly");
        if(readOnly&&p.S("startup")!="")throw new Exception("Read Only • กรุณาเอา Startup script ออก");
        Configure(p);
        string engine=p.S("engine"),host=p.S("host").Trim(),user=p.S("user"),password=p.S("password"),db=p.S("database");
        int n=p.N("port",0);
        bool tunnel=p.S("transport")=="ssh",pipe=p.S("transport")=="pipe",tls=p.Yes("tls");
        if(engine!="sqlite" && (string.IsNullOrWhiteSpace(host)||host.IndexOfAny([',',';','\\','/','\r','\n'])>=0 || (!pipe && n is <1 or >65535))) throw new Exception("ตรวจสอบ Host และ Port");
        bool caOnly=p.S("verify")=="ca";
        if(p.Yes("clearAuth") && (!tls||caOnly))throw new Exception("Cleartext authentication ต้องใช้ TLS พร้อมตรวจสอบชื่อโฮสต์");
        if(tls && (p.S("clientCert")=="")!=(p.S("clientKey")==""))throw new Exception("เลือกทั้ง Client certificate และ Private key");
        if(tunnel) {
            int wait=Number(p,"sshTimeout",12,1,300),local=Number(p,"localPort",0,0,65535);
            int sshPort=Number(p,"sshPort",22,1,65535);
            string pin=HostTrust.Resolve(p,sshPort,wait,Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DBStudio","KnownHosts"),confirm);
            if(p.S("sshExe")=="plink"){
                StartPlink(p,pin,host,n,local,wait);
                host="127.0.0.1";n=LocalPort;
            }else{
            var login=p.S("sshUser");
            AuthenticationMethod auth;
            if(p.S("keyFile")!=""){
                key=new PrivateKeyFile(p.S("keyFile"),p.S("sshPassword")==""?null:p.S("sshPassword"));
                auth=new PrivateKeyAuthenticationMethod(login,key);
            } else auth=new PasswordAuthenticationMethod(login,p.S("sshPassword"));
            var info=new ConnectionInfo(p.S("sshHost"),p.N("sshPort",22),login,auth){Timeout=TimeSpan.FromSeconds(wait)};
            ssh=new SshClient(info){KeepAliveInterval=TimeSpan.FromSeconds(30)};
            bool mismatch=false;
            ssh.HostKeyReceived+=(_,e)=>{e.CanTrust=e.FingerPrintSHA256.TrimEnd('=')==pin; mismatch=!e.CanTrust;};
            try{ssh.Connect();}catch when(mismatch){throw new Exception("คีย์ SSH ไม่ตรงกับค่าที่บันทึกไว้ หยุดเชื่อมต่อแล้ว โปรดตรวจสอบกับผู้ดูแล");}
            port=new ForwardedPortLocal("127.0.0.1",(uint)local,host,(uint)n);
            ssh.AddForwardedPort(port);
            port.Start(); host="127.0.0.1"; n=LocalPort=(int)port.BoundPort;
            }
        }
        string certHost=p.S("host").Trim();
        switch(engine){
            case "mysql":
                var my=new MySqlConnectionStringBuilder{
                    Server=host, Port=(uint)n, UserID=user,Password=password,Database=db,Pooling=false,
                    ConnectionTimeout=12,DefaultCommandTimeout=90,AllowUserVariables=true,
                    AllowLoadLocalInfile=false,AllowPublicKeyRetrieval=false,UseCompression=p.Yes("compress"),
                    TreatTinyAsBoolean=false,GuidFormat=MySqlGuidFormat.None,AllowZeroDateTime=true,
                    SslMode=tls?(caOnly?MySqlSslMode.VerifyCA:MySqlSslMode.VerifyFull):MySqlSslMode.Disabled
                };
                if(pipe){my.ConnectionProtocol=MySqlConnectionProtocol.NamedPipe; my.PipeName=p.S("pipe");}
                if(!tls && p.S("rsa")!="")my.ServerRsaPublicKeyFile=p.S("rsa");
                if(tls && p.S("ca")!="")my.SslCa=p.S("ca");
                if(tls&&p.S("clientCert")!=""){my.SslCert=LocalFile(p.S("clientCert"));my.SslKey=LocalFile(p.S("clientKey"));}
                Parameters(my,p.S("extra"));
                conn=new MySqlConnection(my.ConnectionString);
                break;
            case "postgres":
                var pg=new NpgsqlConnectionStringBuilder{Host=host,Port=n,Username=user,Password=password,Database=db==""?"postgres":db,Timeout=12,CommandTimeout=90,Pooling=false,SslMode=tls?(caOnly?SslMode.VerifyCA:SslMode.VerifyFull):SslMode.Disable};
                if(tls && p.S("ca")!="")pg.RootCertificate=p.S("ca");
                if(tls&&p.S("clientCert")!=""){pg.SslCertificate=LocalFile(p.S("clientCert"));pg.SslKey=LocalFile(p.S("clientKey"));pg.SslPassword=p.S("keyPass");}
                Parameters(pg,p.S("extra"));
                conn=new NpgsqlConnection(pg.ConnectionString);
                break;
            case "mssql":
                var ms=new SqlConnectionStringBuilder{DataSource=pipe?@"np:\\"+host+@"\pipe\"+p.S("pipe"):$"tcp:{host},{n}", ConnectTimeout=12,Pooling=false,InitialCatalog=db,IntegratedSecurity=p.Yes("windows"),Encrypt=tls?SqlConnectionEncryptOption.Mandatory:SqlConnectionEncryptOption.Optional,TrustServerCertificate=false};
                if(tunnel && tls)ms.HostNameInCertificate=certHost;
                if(!ms.IntegratedSecurity){ms.UserID=user;ms.Password=password;}
                Parameters(ms,p.S("extra"));
                conn=new SqlConnection(ms.ConnectionString);
                break;
            case "firebird":
                var fb=new FbConnectionStringBuilder{DataSource=host,Port=n,Database=db,UserID=user,Password=password,Charset="UTF8",Pooling=false,ConnectionTimeout=12};
                conn=new FbConnection(fb.ConnectionString);
                break;
            case "sqlite":
                if(db!=":memory:" && (!Path.IsPathFullyQualified(db)||db.StartsWith(@"\\")||!File.Exists(db)))throw new Exception("เลือกไฟล์ SQLite ในเครื่อง หรือระบุ :memory:");
                conn=new SqliteConnection(new SqliteConnectionStringBuilder{DataSource=db,Pooling=false,Mode=db==":memory:"?SqliteOpenMode.Memory:readOnly?SqliteOpenMode.ReadOnly:SqliteOpenMode.ReadWrite,ForeignKeys=true}.ConnectionString);
                break;
            default: throw new Exception("Unknown driver");
        }
        conn.Open();
        AfterOpen(p);
        if(readOnly){
            string setup=engine switch{"mysql"=>"SET SESSION TRANSACTION READ ONLY","postgres"=>"SET default_transaction_read_only=on","sqlite"=>"PRAGMA query_only=ON",_=>""};
            if(setup!=""){using var cmd=Command(setup);cmd.ExecuteNonQuery();}
        }
        if(p.Yes("autoReconnect")&&engine!="sqlite"&&p.S("op")!="test")retry=LocalVault.Seal(p.ToJsonString());
    }
    static object Param(JsonNode? v) => v switch{
        null=>DBNull.Value, JsonObject b=>Convert.FromBase64String(b.S("__base64")),
        _=>v.ToString()
    };
    DbCommand Command(string sql,JsonArray? args=null){
        var cmd=conn.CreateCommand();
        cmd.Transaction=tx;
        cmd.CommandText=sql;
        cmd.CommandTimeout=timeout;
        if(args!=null)for(int i=0;i<args.Count;i++){
            var p=cmd.CreateParameter(); p.ParameterName="@p"+i;p.Value=Param(args[i]);cmd.Parameters.Add(p);
        }
        return cmd;
    }
    static object? Value(object v) => v switch {
        DBNull=>null, byte[] bytes=>new {blob=bytes.Length},
        DateTime d=>d.ToString("yyyy-MM-dd HH:mm:ss.ffffff",CultureInfo.InvariantCulture).TrimEnd('0').TrimEnd('.'),
        DateOnly d=>d.ToString("yyyy-MM-dd"), DateTimeOffset d=>d.ToString("o"),
        MySqlDateTime d=>d.IsValidDateTime?Value(d.GetDateTime()):"0000-00-00 00:00:00",
        long or ulong or decimal=>Convert.ToString(v,CultureInfo.InvariantCulture),
        double d when !double.IsFinite(d)=>d.ToString(),
        float f when !float.IsFinite(f)=>f.ToString(),
        int or short or uint or ushort or byte or sbyte or double or float or bool=>v,
        Array a=>System.Text.Json.JsonSerializer.Serialize(a),
        _=>Convert.ToString(v,CultureInfo.InvariantCulture)
    };
    public object Query(JsonNode b){
        var watch=Stopwatch.StartNew();
        var db=b.S("db");
        CheckAccess(b.S("sql"));GuardSql(b.S("sql"));
        if(conn is MySqlConnection && db!="" && conn.Database!=db)conn.ChangeDatabase(db);
        int max=Math.Clamp(b.N("maxRows",1000),1,100000);
        var results=new List<object>();
        Audit(b.S("sql"));
        using var cmd=Command(b.S("sql"),b["args"] as JsonArray);
        lock(cancelLock)running=cmd;
        try{
        using var r=cmd.ExecuteReader();
        int budget=32*1024*1024;
        do{
            if(r.FieldCount==0) continue;
            var columns=Enumerable.Range(0,r.FieldCount).Select(r.GetName).ToArray();
            var rows=new List<object?[]>();bool truncated=false;
            while(r.Read()){
                if(rows.Count>=max||budget<=0){truncated=true;break;}
                var row=new object?[columns.Length];
                for(int j=0;j<row.Length;j++){
                    row[j]=Value(r.GetValue(j));
                    budget-=32+((row[j] as string)?.Length??0)*2;
                }
                rows.Add(row);
            }
            if(truncated && b.Yes("complete"))throw new Exception("ผลลัพธ์เกินขนาดที่รองรับ โปรดลดจำนวนแถว");
            results.Add(new{columns,rows,truncated});
        }while(r.NextResult());
        if(results.Count==0)results.Add(new{affectedRows=r.RecordsAffected,insertId=(cmd as MySqlCommand)?.LastInsertedId.ToString()??"0"});
        return new{results,ms=watch.ElapsedMilliseconds};
        }finally{lock(cancelLock)running=null;}
    }
}
