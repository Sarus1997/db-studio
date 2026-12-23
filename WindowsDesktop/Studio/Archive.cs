using System.Text;
using System.IO.Compression;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;
using MySqlConnector;

sealed partial class Session {
    public bool IsSQLite=>conn is SqliteConnection;
    sealed class SqlStream(Stream file):StreamWriter(file,new UTF8Encoding(false)){
        public override void WriteLine(string? value)=>base.WriteLine(JsonSerializer.Serialize(value));
    }
    public void Archive(JsonNode b,bool restore){
        if(InTransaction)throw new Exception("Commit / Rollback ก่อนสำรองหรือกู้คืน");
        if(restore)EnsureWritable();
        string file=Path.GetFullPath(b.S("file")),db=b.S("db");
        if(conn is not MySqlConnection && !IsSQLite)throw new Exception("SQLite / MySQL / MariaDB only");
        if(!IsSQLite && (db==""||new[]{"mysql","sys","performance_schema","information_schema"}.Contains(db,StringComparer.OrdinalIgnoreCase)))throw new Exception("เลือกฐานข้อมูลผู้ใช้ก่อน");
        if(!restore&&File.Exists(file))throw new Exception("กรุณาเลือกชื่อไฟล์ใหม่");
        string tmp=restore?file:file+"."+Guid.NewGuid().ToString("N")+".partial";
        try{
            if(conn is SqliteConnection live){
                if(!string.IsNullOrEmpty(live.DataSource)&&string.Equals(Path.GetFullPath(live.DataSource),file,StringComparison.OrdinalIgnoreCase))throw new Exception("เลือกไฟล์อื่น");
                using var disk=new SqliteConnection(new SqliteConnectionStringBuilder{DataSource=tmp,Mode=restore?SqliteOpenMode.ReadOnly:SqliteOpenMode.ReadWriteCreate,Pooling=false}.ConnectionString);
                disk.Open();
                using var check=disk.CreateCommand();check.CommandText="PRAGMA integrity_check";
                if(restore){
                    using var empty=Command("SELECT COUNT(*) FROM main.sqlite_schema");
                    if(Convert.ToInt64(empty.ExecuteScalar())!=0)throw new Exception("ปลายทางต้องว่าง");
                    if(new FileInfo(tmp).Length<100||check.ExecuteScalar()?.ToString()!="ok")throw new Exception("Invalid SQLite file");
                    disk.BackupDatabase(live);
                }else{
                    live.BackupDatabase(disk);
                    if(check.ExecuteScalar()?.ToString()!="ok")throw new Exception("SQLite integrity check failed");
                }
            }else if(restore)RestoreMySql(tmp,db);
            else BackupMySql(tmp,db);
            if(!restore)File.Move(tmp,file);
        }finally{if(!restore&&File.Exists(tmp))File.Delete(tmp);}
    }
    List<(string type,string name)> Objects(string db){
        var objects=new List<(string,string)>();
        using var cmd=Command(@"SELECT TABLE_TYPE,TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=@p0
        UNION ALL SELECT ROUTINE_TYPE,ROUTINE_NAME FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=@p0
        UNION ALL SELECT 'TRIGGER',TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=@p0
        UNION ALL SELECT 'EVENT',EVENT_NAME FROM information_schema.EVENTS WHERE EVENT_SCHEMA=@p0",new JsonArray(db));
        using var r=cmd.ExecuteReader();
        while(r.Read())objects.Add((r.GetString(0),r.GetString(1)));
        return objects;
    }
    void BackupMySql(string file,string db){
        using var stream=File.Open(file,FileMode.CreateNew,FileAccess.Write,FileShare.None);
        using var gzip=new GZipStream(stream,CompressionLevel.Fastest);
        using var w=new SqlStream(gzip);
        w.WriteLine("S2R1 "+db);
        tx=conn.BeginTransaction(System.Data.IsolationLevel.RepeatableRead);
        try{
            var objects=Objects(db);
            string[] types=["FUNCTION","PROCEDURE","VIEW","TRIGGER","EVENT"];
            if(objects.Any(o=>o.type!="BASE TABLE"&&!types.Contains(o.type)))throw new Exception("Unsupported schema object");
            var items=new JsonArray();
            foreach(var o in objects.Where(o=>o.type=="BASE TABLE"))items.Add(new JsonObject{["db"]=db,["table"]=o.name});
            Export(new JsonObject{["items"]=items,["format"]="sql",["content"]="both"},w);
            foreach(string type in types)foreach(var o in objects.Where(o=>o.type==type)){
                using var cmd=Command("SHOW CREATE "+type+" "+Q(db)+"."+Q(o.name));
                using var r=cmd.ExecuteReader();r.Read();
                int i=Enumerable.Range(0,r.FieldCount).First(i=>r.GetName(i).StartsWith("Create ",StringComparison.OrdinalIgnoreCase)||r.GetName(i)=="SQL Original Statement");
                if(r.IsDBNull(i))throw new Exception("Cannot read "+type);
                w.WriteLine(r.GetString(i));
            }
            w.WriteLine("END");
        }finally{Transaction("rollback");}
    }
    void RestoreMySql(string file,string db){
        using var archive=File.OpenRead(file);
        using(var test=new StreamReader(new GZipStream(archive,CompressionMode.Decompress,true))){
            string? line,last=null;
            while((line=test.ReadLine())!=null)last=JsonSerializer.Deserialize<string>(line)??throw new InvalidDataException();
            if(last!="END")throw new InvalidDataException("Archive incomplete");
        }
        archive.Position=0;
        using var gzip=new GZipStream(archive,CompressionMode.Decompress);
        using var r=new StreamReader(gzip);
        string Read()=>JsonSerializer.Deserialize<string>(r.ReadLine()??throw new InvalidDataException("Archive incomplete"))!;
        if(Read()!="S2R1 "+db)throw new Exception("เลือกฐานข้อมูลว่างที่มีชื่อเดียวกับต้นฉบับ");
        if(Objects(db).Count>0)throw new Exception("ปลายทางต้องว่าง");
        conn.ChangeDatabase(db);
        void Exec(string sql){using var c=Command(sql);c.ExecuteNonQuery();}
        using var state=Command("SELECT @@FOREIGN_KEY_CHECKS,@@SQL_MODE");
        int fk;string mode;
        using(var row=state.ExecuteReader()){row.Read();fk=Convert.ToInt32(row[0]);mode=row.GetString(1);}
        try{
            var deferred=new List<string>();
            for(string sql=Read();sql!="END";sql=Read()){
                try{Exec(sql);}catch(MySqlException ex)when(ex.Number==1146&&sql.Contains(" VIEW ")){deferred.Add(sql);}
            }
            while(deferred.Count>0){
                int count=deferred.Count;
                foreach(var sql in deferred.ToArray()){
                    try{Exec(sql);deferred.Remove(sql);}catch(MySqlException ex)when(ex.Number==1146){}
                }
                if(deferred.Count==count)throw new Exception("Unresolved views");
            }
            if(r.ReadLine()!=null)throw new InvalidDataException();
        }finally{
            using var reset=Command("SET FOREIGN_KEY_CHECKS="+(fk==0?"0":"1")+", SQL_MODE=@p0",new JsonArray(mode));reset.ExecuteNonQuery();
        }
    }
}
