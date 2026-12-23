using System.Data.Common;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.IO.Compression;
using System.Security;

sealed partial class Session {
    static string Q(string s)=>"\x60"+s.Replace("\x60","\x60\x60")+"\x60";
    static string SqlLiteral(object o)=>o switch{
        DBNull=>"NULL",bool flag=>flag?"1":"0",byte[] bytes=>"X'"+Convert.ToHexString(bytes)+"'",
        _=>"'"+Convert.ToString(Value(o),System.Globalization.CultureInfo.InvariantCulture)!.Replace("\\","\\\\").Replace("'","''").Replace("\0","\\0").Replace("\r","\\r").Replace("\n","\\n").Replace("\x1a","\\Z")+"'"
    };
    static string Csv(string s)=>"\""+s.Replace("\"","\"\"")+"\"";
    public void Save(JsonNode b){
        if(b.S("format")=="blob")CheckAccess(b.S("sql"));
        string dest=b.S("file"),tmp=dest+"."+Guid.NewGuid().ToString("N")+".partial";
        try{
            using(var stream=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                if(b.S("format")=="blob"){
                    using var cmd=Command(b.S("sql"),b["args"] as JsonArray);
                    if(cmd.ExecuteScalar() is not byte[] bytes)throw new Exception("No binary value");
                    stream.Write(bytes);
                }else{
                    using Stream target=b.Yes("gzip")?new GZipStream(stream,CompressionLevel.Fastest):stream;
                    using var w=new StreamWriter(target,new UTF8Encoding(false));
                    Export(b,w);
                }
            }
            File.Move(tmp,dest,true);
        }finally{if(File.Exists(tmp))File.Delete(tmp);}
    }
    void Export(JsonNode b,TextWriter w){
        string format=b.S("format"),mode=b.S("content");
        bool sql=format=="sql",json=format=="json",xml=format=="xml",first=true;
        if(sql)w.WriteLine("SET @old_fk=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0;\nSET @old_mode=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO';\nSET NAMES utf8mb4;");
        if(xml)w.WriteLine("<databaseExport>");
        if(json)w.Write("[");
        foreach(var item in b["items"]!.AsArray()){
            string db=item!.S("db"),table=item!.S("table"),t=Q(table),full=Q(db)+"."+t;
            if(sql && b.Yes("all")){
                w.WriteLine($"CREATE DATABASE IF NOT EXISTS {Q(db)};\nUSE {Q(db)};");
            }
            if(sql && mode!="data"){
                using var create=Command("SHOW CREATE TABLE "+full);
                using var schema=create.ExecuteReader();schema.Read();
                if(b.Yes("drop"))w.WriteLine("DROP TABLE IF EXISTS "+t+";");
                w.WriteLine(schema.GetString(1)+";");
                if(mode=="structure")continue;
            }
            if(json){
                if(!first)w.Write(",");
                first=false;
                w.Write("{\"database\":"+JsonSerializer.Serialize(db)+",\"table\":"+JsonSerializer.Serialize(table)+",\"rows\":[");
            }
            if(xml)w.WriteLine($"<table database=\"{SecurityElement.Escape(db)}\" name=\"{SecurityElement.Escape(table)}\">");
            var names=new List<string>();
            using(var cols=Command("SHOW FULL COLUMNS FROM "+full)){
                using var r=cols.ExecuteReader();
                while(r.Read())if(!sql||!System.Text.RegularExpressions.Regex.IsMatch(r["Extra"].ToString()!,"(VIRTUAL|STORED|PERSISTENT) GENERATED"))names.Add(r.GetString(0));
            }
            string fields=string.Join(",",names.Select(Q));
            using var select=Command($"SELECT {fields} FROM {full}");
            using var reader=select.ExecuteReader();
            if(format=="csv")w.WriteLine(string.Join(",",names.Select(Csv)));
            bool initial=true;
            while(reader.Read()){
                var raw=new object[reader.FieldCount];reader.GetValues(raw);
                if(sql)w.WriteLine($"INSERT INTO {t} ({fields}) VALUES ("+string.Join(",",raw.Select(SqlLiteral))+");");
                else{
                    var vals=raw.Select(v=>v is byte[] bytes?Convert.ToBase64String(bytes):Value(v)).ToArray();
                    if(json){
                        if(!initial)w.Write(",");
                        initial=false;
                        w.Write(JsonSerializer.Serialize(names.Zip(vals).ToDictionary(x=>x.First,x=>x.Second)));
                    }else if(xml){
                        w.Write("<row>");
                        for(int i=0;i<vals.Length;i++){
                            var text=System.Xml.XmlConvert.VerifyXmlChars(vals[i]?.ToString()??"");
                            w.Write($"<field name=\"{SecurityElement.Escape(names[i])}\" null=\"{(vals[i]==null?1:0)}\">{SecurityElement.Escape(text)}</field>");
                        }
                        w.WriteLine("</row>");
                    }else w.WriteLine(string.Join(",",vals.Select(v=>Csv(v?.ToString()??""))));
                }
            }
            if(json)w.Write("]}");
            if(xml)w.WriteLine("</table>");
        }
        if(sql)w.WriteLine("SET FOREIGN_KEY_CHECKS=@old_fk, SQL_MODE=@old_mode;");
        if(xml)w.WriteLine("</databaseExport>");
        if(json)w.WriteLine("]");
    }
}
