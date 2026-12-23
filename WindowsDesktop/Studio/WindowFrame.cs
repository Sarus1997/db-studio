using System.Runtime.InteropServices;

sealed partial class Studio {
    bool customFrame;
    bool canDrag;
    [DllImport("user32.dll")]
    static extern bool SetWindowPos(IntPtr hwnd,IntPtr after,int x,int y,int cx,int cy,uint flags);
    [DllImport("user32.dll")]
    static extern bool PostMessage(IntPtr hwnd,int msg,IntPtr wParam,IntPtr lParam);

    protected override void WndProc(ref Message m){
        // Preserve the system sizing styles and the maximized monitor work area.
        if(customFrame && m.Msg==0x83 && m.WParam!=IntPtr.Zero){
            var bounds=Marshal.PtrToStructure<RECT>(m.LParam);
            if(IsZoomed(Handle) && !IsIconic(Handle)){
                var area=Screen.FromRectangle(Rectangle.FromLTRB(bounds.left,bounds.top,bounds.right,bounds.bottom)).WorkingArea;
                // During restore Windows can still report zoomed while passing the normal bounds.
                if(bounds.left<=area.Left && bounds.top<=area.Top && bounds.right>=area.Right && bounds.bottom>=area.Bottom)
                    Marshal.StructureToPtr(new RECT{left=area.Left,top=area.Top,right=area.Right,bottom=area.Bottom},m.LParam,false);
            }
            m.Result=IntPtr.Zero;
            return;
        }
        base.WndProc(ref m);
    }
    [StructLayout(LayoutKind.Sequential)]
    struct RECT {public int left,top,right,bottom;}
    [DllImport("user32.dll")]
    static extern bool IsZoomed(IntPtr hwnd);
    [DllImport("user32.dll")]
    static extern bool IsIconic(IntPtr hwnd);
    void ReportFrame(){
        if(customFrame && !IsDisposed && web.CoreWebView2!=null)
            web.CoreWebView2.PostWebMessageAsJson(System.Text.Json.JsonSerializer.Serialize(new{frame=true,maximized=WindowState==FormWindowState.Maximized}));
    }
    void WindowCommand(string action,int edge){
        if(action=="ready"){
            if(!canDrag)return;
            if(!customFrame){
                customFrame=true;
                SetWindowPos(Handle,IntPtr.Zero,0,0,0,0,0x37); // FRAMECHANGED, preserve bounds, z order and focus
                Resize+=(_,_)=>ReportFrame();
            }
            ReportFrame();
            return;
        }
        if(!customFrame)return;
        switch(action){
            case "close": BeginInvoke(new Action(Close));break;
            case "minimize": PostMessage(Handle,0x112,0xF020,IntPtr.Zero);break;
            case "maximize": PostMessage(Handle,0x112,IsZoomed(Handle)?0xF120:0xF030,IntPtr.Zero);break;
            case "resize" when edge is >=1 and <=8 && WindowState==FormWindowState.Normal:
                PostMessage(Handle,0x112,0xF000+edge,IntPtr.Zero);break;
        }
    }
}
