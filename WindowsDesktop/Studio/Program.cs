using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
static class Program {
    [STAThread] static void Main(){
        ApplicationConfiguration.Initialize();
        Application.Run(new Studio());
    }
}
sealed partial class Studio:Form {
    const string Origin="https://dbstudio.invalid";
    readonly WebView2 web=new(){Dock=DockStyle.Fill};
    readonly System.Collections.Concurrent.ConcurrentDictionary<string,Session> sessions=new();
    int pending;
    string userData=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DBStudio","Browser");
    public Studio(){
        Text="DB Studio"; Width=1120;Height=790;MinimumSize=new Size(884,640);
        StartPosition=FormStartPosition.CenterScreen;
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Controls.Add(web); Shown+=Start;
        FormClosing+=(_,e)=>{
            if(pending!=0){e.Cancel=true;MessageBox.Show("กำลังประมวลผล กรุณารอให้เสร็จก่อนปิด","DB Studio");return;}
            if(sessions.Count>0){
                string warning=sessions.Values.Any(s=>s.InTransaction)
                    ?"ยังมีธุรกรรมที่ไม่ได้ Commit การปิดจะ Rollback ทุกเซิร์ฟเวอร์ ต้องการปิดหรือไม่?"
                    :"ปิดทุกการเชื่อมต่อหรือไม่?";
                if(MessageBox.Show(this,warning,"DB Studio",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes){e.Cancel=true;return;}
            }
            foreach(var c in sessions.Values)c.Dispose();
        };
    }
    async void Start(object? sender,EventArgs e){
        try{
            await web.EnsureCoreWebView2Async(await CoreWebView2Environment.CreateAsync(null,userData));
            var core=web.CoreWebView2;
            var settings=core.Settings;
            try{settings.IsNonClientRegionSupportEnabled=true;canDrag=true;}
            catch(NotImplementedException){canDrag=false;}
            settings.AreDevToolsEnabled=false;settings.AreHostObjectsAllowed=false;
            settings.IsGeneralAutofillEnabled=false;settings.IsPasswordAutosaveEnabled=false;
            settings.AreBrowserAcceleratorKeysEnabled=false;
            core.SetVirtualHostNameToFolderMapping("dbstudio.invalid",Path.Combine(AppContext.BaseDirectory,"jsadmin"),CoreWebView2HostResourceAccessKind.Deny);
            core.NavigationStarting+=(_,a)=>a.Cancel=a.Uri.Split('#')[0]!=Origin+"/index.html";
            core.NewWindowRequested+=(_,a)=>a.Handled=true;
            core.PermissionRequested+=(_,a)=>a.State=CoreWebView2PermissionState.Deny;
            core.WebMessageReceived+=Message;
            core.Navigate(Origin+"/index.html");
        }catch(Exception ex){
        MessageBox.Show(ex.Message+"\nMicrosoft Edge WebView2 Runtime is required.","DB Studio");Close();}
    }
    static string Pick(bool save,string name){
        using FileDialog dialog=save?new SaveFileDialog{FileName=name,OverwritePrompt=true}:new OpenFileDialog();
        return dialog.ShowDialog()==DialogResult.OK?dialog.FileName:"";
    }
    async void Message(object? sender,CoreWebView2WebMessageReceivedEventArgs e){
        if(e.Source.Split('#')[0]!=Origin+"/index.html")return;
        var b=JsonNode.Parse(e.WebMessageAsJson)!;
        if(b.S("op")=="window"){WindowCommand(b.S("action"),b.N("edge",0));return;}
        int id=b.N("id",0);
        pending++;
        sessions.TryGetValue(b.S("token"),out var owner);
        if(owner!=null && b.S("op")=="cancel"){
            try{Reply(id,await Task.Run(owner.CancelQuery));}catch(Exception ex){Reply(id,null,ex.Message);}finally{pending--;}
            return;
        }
        if(owner!=null)await owner.Gate.WaitAsync();
        try{
            var op=b.S("op");
            if(op is "backup" or "restore"){
                if(owner==null)throw new Exception("Session closed");
                string ext=owner.IsSQLite?"sqlite":"s2rdb";
                string path=Pick(op=="backup","archive-"+DateTime.Now.ToString("yyyyMMdd-HHmm")+"."+ext);
                if(path==""){Reply(id,false);return;}
                if(op=="restore" && MessageBox.Show(this,"ใช้ไฟล์ที่ไว้ใจได้เท่านั้น ไฟล์อาจมีคำสั่ง SQL การกู้คืนไปยังฐานข้อมูลว่างอาจสำเร็จเพียงบางส่วนเมื่อเกิดข้อผิดพลาด\n"+path+"\n"+b.S("db")+" — ยืนยันกู้คืน?","DB Studio",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes){Reply(id,false);return;}
                b["file"]=path;
            }
            if(op=="updateCheck"){
                string msi=Pick(false,"");
                if(msi==""){Reply(id,false);return;}
                Reply(id,PackageVersion.Check(msi));return;
            }
            if(op is "profileExport" or "profileImport" or "report"){
                bool save=op!="profileImport";string name=Pick(save,op=="report"?"S2R-report.json":"S2R-profiles.json");
                if(name==""){Reply(id,false);return;}
                if(!save && new FileInfo(name).Length>2000000)throw new Exception("File too large");
                if(save){File.WriteAllText(name,b.S("payload"));Reply(id,true);}else Reply(id,File.ReadAllText(name));return;
            }
            if(op=="save"){
                var ext=b.S("format") switch{"json"=>"json","csv"=>"csv","xml"=>"xml","blob"=>"bin",_=>"sql"};
                string file=Pick(true,"export."+ext+(b.Yes("gzip")?".gz":""));
                if(file==""){Reply(id,false);return;}
                b["file"]=file;
            }
            var result=op=="pick"?Pick(false,""):op=="logPath"?Pick(true,"queries.log"):await Task.Run(()=>Dispatch(op,b));
            Reply(id,result);
        }catch(Exception ex){
            string msg=ex.GetBaseException().Message;
            foreach(string k in new[]{"password","sshPassword","keyPass"})if(b.S(k)!="")msg=msg.Replace(b.S(k),"••••");
            Reply(id,null,msg);
        }finally{owner?.Gate.Release();pending--;}
    }
    void Reply(int id,object? value,string? error=null){
        web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{id,value,error}));
    }
    object Dispatch(string op,JsonNode b){
        if(op=="credentials"){LocalVault.Save(b);return true;}
        if(op=="library")return LocalVault.Library(b);
        if(op=="validate")return Session.ValidateOptions(b);
        if(op is "connect" or "test"){
            var candidate=new Session();
            try{
                LocalVault.Fill(b);
                candidate.Open(b,message=>Invoke(()=>MessageBox.Show(this,message,"DB Studio • ยืนยันเซิร์ฟเวอร์ SSH",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)==DialogResult.Yes));
                var version=candidate.Version;
                if(candidate.LocalPort!=0)version+=" • localhost:"+candidate.LocalPort;
                if(candidate.Security!="")version+=" • "+candidate.Security;
                if(op=="test"){candidate.Dispose();return version;}
                var token=Guid.NewGuid().ToString("N");sessions[token]=candidate;
                return new{version,token,ping=candidate.PingInterval};
            }catch{candidate.Dispose();throw;}
        }
        string key=b.S("token");
        if(!sessions.TryGetValue(key,out var session))throw new Exception("หมดการเชื่อมต่อ กรุณาเชื่อมต่อใหม่");
        if(op=="disconnect"){
            if(session.InTransaction && !b.Yes("discard"))throw new Exception("กรุณา Commit หรือ Rollback ก่อน");
            sessions.TryRemove(key,out _);session.Dispose();return true;
        }
        if(op=="health")return session.Health();
        if(op=="reconnect"){
            var next=session.Reopen(message=>Invoke(()=>MessageBox.Show(this,message,"SSH",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)==DialogResult.Yes));
            sessions[key]=next;session.Dispose();return true;
        }
        if(op is "backup" or "restore"){session.Archive(b,op=="restore");return true;}
        if(op=="transaction")return session.Transaction(b.S("action"));
        if(op=="grid")return session.ApplyGrid(b);
        if(op=="save"){session.Save(b);return true;}
        if(op=="visible")return session.Visible(b);
        if(op=="ping"){session.Ping();return true;}
        if(op=="sql")return session.Query(b);
        throw new Exception("Unknown operation");
    }
}

