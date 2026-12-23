using System.Text.Json.Nodes;
using System.Security.Cryptography;
using System.Text;
using Renci.SshNet;

static class HostTrust {
    static string Normalize(string value){
        value=value.Trim();
        if(value.StartsWith("SHA256:",StringComparison.OrdinalIgnoreCase))value=value[7..];
        value=value.TrimEnd('=');
        if(value.Length!=43 || !Convert.TryFromBase64String(value+"=",new byte[32],out int size)||size!=32)
            throw new Exception("ตรวจสอบรูปแบบ Host fingerprint (SHA256)");
        return value;
    }
    public static string Resolve(JsonNode p,int port,int wait,string folder,Func<string,bool> confirm){
        if(p.Yes("manualPin")||p.S("pin")!="")return Normalize(p.S("pin"));
        string host=p.S("sshHost").Trim();
        if(Uri.CheckHostName(host)==UriHostNameType.Unknown)throw new Exception("ตรวจสอบ SSH Host ใช้ชื่อเครื่องหรือ IP");
        string endpoint=$"[{host.ToLowerInvariant()}]:{port}";
        string file=Path.Combine(folder,Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(endpoint)))+".txt");
        if(File.Exists(file))return Normalize(File.ReadAllText(file));

        // Reject the discovery handshake before authentication. Reconnect only with the approved pin.
        string? observed=null;
        using(var probe=new SshClient(new ConnectionInfo(host,port,p.S("sshUser"),
            new NoneAuthenticationMethod(p.S("sshUser"))){Timeout=TimeSpan.FromSeconds(wait)})){
            probe.HostKeyReceived+=(_,e)=>{e.CanTrust=false;observed=e.FingerPrintSHA256;};
            try{probe.Connect();}catch when(observed!=null){}
        }
        string pin=Normalize(observed??throw new Exception("ไม่พบ Host fingerprint"));
        if(!confirm($"เชื่อมต่อ SSH ครั้งแรกกับ {endpoint}\n\nSHA256:{pin}\n\nตรวจสอบค่านี้กับผู้ดูแลเซิร์ฟเวอร์ก่อนยืนยัน หากไม่แน่ใจให้เลือก No\n\nเชื่อถือและจดจำคีย์นี้บนเครื่องนี้หรือไม่?"))
            throw new OperationCanceledException("ยกเลิกการเชื่อมต่อ SSH โดยไม่ได้บันทึกคีย์");
        Directory.CreateDirectory(folder);
        using var output=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None);
        output.Write(Encoding.ASCII.GetBytes(pin));
        return pin;
    }
}
