using System.Data.Common;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using MySqlConnector;
using Microsoft.Data.Sqlite;

sealed partial class Session {
    public SemaphoreSlim Gate=new(1,1);
    DbTransaction? tx;
    public bool InTransaction=>tx!=null;
    bool failedBatch;
    public bool Transaction(string action){
        if(action=="status")return InTransaction;
        if(action=="begin"){
            if(tx==null)tx=conn.BeginTransaction();
            return true;
        }
        if(tx==null)throw new Exception("ไม่มีธุรกรรมที่เปิดอยู่");
        if(action=="commit"){
            if(failedBatch)throw new Exception("รายการไม่สมบูรณ์ โปรด Rollback");
            tx.Commit();
        }else if(action=="rollback")tx.Rollback();
        else throw new Exception("Unknown transaction action");
        var old=tx;tx=null;failedBatch=false;old.Dispose();
        return false;
    }
    void GuardSql(string sql){
        // Disallow explicit transaction boundaries and implicit commits within a managed transaction.
        if(!InTransaction)return;
        if(failedBatch)throw new Exception("โปรด Rollback ก่อนทำงานต่อ");
        string body=Regex.Replace(sql,@"'(''|[^'])*'|""(""""|[^""])*""|`(``|[^`])*`","?",RegexOptions.None,TimeSpan.FromSeconds(1)).Trim();
        if(Regex.IsMatch(body,@"^SHOW CREATE TABLE \?\.\?$",RegexOptions.IgnoreCase))return;
        if(!Regex.IsMatch(body,@"^(SELECT|SHOW|DESCRIBE|EXPLAIN|INSERT|UPDATE|DELETE|REPLACE|PRAGMA\s+(?:main\.)?table_xinfo)\b",RegexOptions.IgnoreCase)
            ||body.TrimEnd(';').Contains(';')||body.Contains("/*!")||Regex.IsMatch(body,@"\b(COMMIT|ROLLBACK|SAVEPOINT|AUTOCOMMIT|BEGIN|TRANSACTION|TRUNCATE|ALTER|DROP|CREATE|GRANT|REVOKE)\b",RegexOptions.IgnoreCase))
            throw new Exception("ขณะเปิดธุรกรรมให้รันทีละคำสั่งข้อมูลเท่านั้น โปรด Commit หรือ Rollback ก่อนเปลี่ยนโครงสร้าง");
    }
    public object ApplyGrid(JsonNode b){
        EnsureWritable();
        var changes=b["changes"]!.AsArray();
        if(changes.Count is <1 or >1000)throw new Exception("กรุณาแก้ไขครั้งละ 1–1,000 แถว");
        string db=b.S("db"),table=b.S("table");
        bool mysql=conn is MySqlConnection;
        string Quote(string x)=>mysql?Q(x):"\""+x.Replace("\"","\"\"")+"\"";
        string target=Quote(db)+"."+Quote(table);
        var keys=new List<string>();
        var writable=new HashSet<string>();
        if(mysql){
            using var c=Command("SELECT c.COLUMN_NAME,c.COLUMN_KEY,c.EXTRA,t.ENGINE FROM information_schema.COLUMNS c JOIN information_schema.TABLES t USING(TABLE_SCHEMA,TABLE_NAME) WHERE c.TABLE_SCHEMA=@p0 AND c.TABLE_NAME=@p1",new JsonArray(db,table));
            using var r=c.ExecuteReader();
            while(r.Read()){
                if(!string.Equals(r[3].ToString(),"InnoDB",StringComparison.OrdinalIgnoreCase))throw new Exception("การวางหลายเซลล์ต้องใช้ตาราง InnoDB");
                if(r.GetString(1)=="PRI")keys.Add(r.GetString(0));
                else if(!Regex.IsMatch(r.GetString(2),"(VIRTUAL|STORED|PERSISTENT) GENERATED",RegexOptions.IgnoreCase))writable.Add(r.GetString(0));
            }
        }else if(conn is SqliteConnection && db=="main"){
            using var c=Command("PRAGMA main.table_xinfo("+Quote(table)+")");
            using var r=c.ExecuteReader();
            while(r.Read()){
                if(r.GetInt32(5)>0)keys.Add(r.GetString(1));
                else if(r.GetInt32(6)==0)writable.Add(r.GetString(1));
            }
        }else throw new Exception("ไม่รองรับการวางในตารางนี้");
        if(keys.Count==0)throw new Exception("ไม่พบ Primary Key");
        bool own=tx==null;
        Transaction("begin");
        string mark="grid_"+Guid.NewGuid().ToString("N");
        var transaction=tx!;
        if(!own)transaction.Save(mark);
        try{
            foreach(var item in changes){
                var key=item!["key"]!.AsObject();
                var values=item["values"]!.AsObject();
                var original=item["original"]!.AsObject();
                if(keys.Count!=key.Count||keys.Any(k=>key[k]==null)||values.Count==0||values.Any(v=>!writable.Contains(v.Key)||!original.ContainsKey(v.Key)))throw new Exception("คีย์หรือคอลัมน์ไม่ตรงกับตาราง");
                var args=new JsonArray();
                string Bind(JsonNode? v){
                    if(v is JsonObject or JsonArray)throw new Exception("ไม่รองรับข้อมูลไบนารี");
                    args.Add(v?.DeepClone());return "@p"+(args.Count-1);
                }
                var set=values.Select(k=>Quote(k.Key)+"="+Bind(k.Value)).ToArray();
                var conditions=keys.Select(k=>Quote(k)+"="+Bind(key[k])).ToList();
                foreach(var pair in values)conditions.Add(Quote(pair.Key)+(mysql?" <=> ":" IS ")+Bind(original[pair.Key]));
                string sql="UPDATE "+target+" SET "+string.Join(",",set)+" WHERE "+string.Join(" AND ",conditions);
                Audit(sql);
                using var command=Command(sql,args);
                if(command.ExecuteNonQuery()!=1)throw new Exception("ข้อมูลต้นทางเปลี่ยนไปหรือแก้ไม่ได้ ยกเลิกชุดนี้แล้ว กรุณาโหลดข้อมูลใหม่");
            }
            if(!own)transaction.Release(mark);
            return new{count=changes.Count};
        }catch{
            failedBatch=true;
            if(own)Transaction("rollback");
            else{transaction.Rollback(mark);transaction.Release(mark);failedBatch=false;}
            throw;
        }
    }
}
