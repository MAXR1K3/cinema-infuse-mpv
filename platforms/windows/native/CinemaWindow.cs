using System;
using System.IO;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Drawing;
using System.Windows.Forms;
using System.Threading;
using System.Linq;
using System.Globalization;
class CinemaWindow {
    const string U="user32.dll";
    delegate bool EnumFn(IntPtr w,IntPtr data);
    delegate void WinEvent(IntPtr hook,uint ev,IntPtr w,int obj,int id,uint th,uint time);
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int l,t,r,b; public Rectangle Value {get {return Rectangle.FromLTRB(l,t,r,b);}} }
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct Display {
        public int size;[MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)]public string name;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)]public string label;
        public int flags;[MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)]public string id;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)]public string key;
    }
    [DllImport(U)] static extern bool EnumWindows(EnumFn fn,IntPtr data);
    [DllImport(U)] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr v);
    [DllImport(U,CharSet=CharSet.Unicode)] static extern bool EnumDisplayDevices(string name,int index,ref Display d,int flags);
    [DllImport(U)] static extern uint GetWindowThreadProcessId(IntPtr w,out int pid);
    [DllImport(U)] static extern bool IsIconic(IntPtr w);
    [DllImport(U)] static extern bool IsZoomed(IntPtr w);
    [DllImport(U)] static extern bool IsWindowVisible(IntPtr w);
    [DllImport(U)] static extern int GetClassName(IntPtr w,StringBuilder cls,int len);
    [DllImport(U)] static extern bool GetWindowRect(IntPtr w,out Rect r);
    [DllImport(U)] static extern bool FlashWindow(IntPtr w,bool invert);
    [DllImport(U)] static extern bool SetForegroundWindow(IntPtr w);
    [DllImport(U)] static extern bool ShowWindowAsync(IntPtr w,int n);
    [DllImport(U)] static extern bool SetWindowPos(IntPtr w,IntPtr after,int x,int y,int width,int height,int flags);
    [DllImport(U)] static extern IntPtr SetWinEventHook(uint first,uint last,IntPtr module,WinEvent fn,uint pid,uint tid,uint flags);
    [DllImport(U)] static extern bool UnhookWinEvent(IntPtr hook);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern IntPtr LoadLibraryEx(string name,IntPtr f,uint flags);
    [DllImport("nvml.dll")] static extern int nvmlInit_v2();
    [DllImport("nvml.dll")] static extern int nvmlDeviceGetHandleByIndex_v2(int index,out IntPtr dev);
    [StructLayout(LayoutKind.Sequential)] struct Memory {public ulong total,free,used;}
    [DllImport("nvml.dll")] static extern int nvmlDeviceGetMemoryInfo(IntPtr d,out Memory m);
    [DllImport("nvml.dll")] static extern int nvmlShutdown();
    static IntPtr gpu=IntPtr.Zero,win;
    static int pid;
    static string root;
    static bool IsPlayer(IntPtr h,out int id){
        GetWindowThreadProcessId(h,out id);
        if(!IsWindowVisible(h))return false;
        var cls=new StringBuilder(80);
        GetClassName(h,cls,80);
        return cls.ToString()=="mpv";
    }
    static int Refresh(){
        int n=0;win=IntPtr.Zero;
        EnumWindows(delegate(IntPtr h,IntPtr v){int id;if(IsPlayer(h,out id)){if(id==pid)win=h;if(!IsIconic(h))n++;}return true;},IntPtr.Zero);
        return n;
    }
    static string FileFor(Screen s){
        Display d=new Display(); d.size=Marshal.SizeOf(d);
        string name=EnumDisplayDevices(s.DeviceName,0,ref d,1)&&!String.IsNullOrEmpty(d.id)?d.id:s.DeviceName;
        using(var sha=System.Security.Cryptography.SHA256.Create()){
            return Path.Combine(root,"screen-"+BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(name))).Replace("-","").Substring(0,20)+".ini");
        }
    }
    static Rectangle Bounds(){Rect r;GetWindowRect(win,out r);return r.Value;}
    static void Write(string file,string value){
        string temp=file+"."+Process.GetCurrentProcess().Id+".part";
        try{File.WriteAllText(temp,value,Encoding.ASCII);if(File.Exists(file)) File.Replace(temp,file,null);else File.Move(temp,file);}
        finally{if(File.Exists(temp))File.Delete(temp);}
    }
    static Rectangle Inner(Rectangle b,Rectangle r){
        double k=Math.Min(1,Math.Min(1.0*b.Width/Math.Max(1,r.Width),1.0*b.Height/Math.Max(1,r.Height)));
        int w=(int)Math.Round(r.Width*k),h=(int)Math.Round(r.Height*k);
        return new Rectangle(Math.Max(b.X,Math.Min(b.Right-w,r.X)),Math.Max(b.Y,Math.Min(b.Bottom-h,r.Y)),w,h);
    }
    static bool Full(Screen s,Rectangle r){return Math.Abs(r.Left-s.Bounds.Left)<=1 && Math.Abs(r.Top-s.Bounds.Top)<=1 && Math.Abs(r.Width-s.Bounds.Width)<=1 && Math.Abs(r.Height-s.Bounds.Height)<=1;}
    static void Save(bool manual){
        if(win==IntPtr.Zero||IsIconic(win))return;
        var screen=Screen.FromHandle(win);var w=screen.WorkingArea;var r=Bounds();
        var mode=IsZoomed(win)?"M":Full(screen,r)?"F":"W";
        if(!manual && (mode!="W"||r.Width<240||r.Height<135||Rectangle.Intersect(w,r).Width*(double)Rectangle.Intersect(w,r).Height<.80*r.Width*r.Height))return;
        r=Inner(w,r);
        Write(FileFor(screen),String.Join(" ",new string[]{mode,(r.Left-w.Left).ToString(),(r.Top-w.Top).ToString(),r.Width.ToString(),r.Height.ToString(),w.Width.ToString(),w.Height.ToString()}));
    }
    static string Place(string cmd){
        var screens=Screen.AllScreens.OrderBy(x=>x.Bounds.Left).ThenBy(x=>x.Bounds.Top).ToArray();
        var start=Screen.FromHandle(win);var target=start;
        bool move=cmd=="left"||cmd=="right";
        if(move){
            if(screens.Length<2)return "single";
            int i=Array.FindIndex(screens,s=>s.DeviceName==start.DeviceName);
            target=screens[(i+screens.Length+(cmd=="left"?-1:1))%screens.Length];
        }
        var original=Bounds();
        if(IsIconic(win)||IsZoomed(win)||Full(start,original))return "busy";
        var area=target.WorkingArea;
        string file=FileFor(target);string mode="W";
        Rectangle goal;
        if(File.Exists(file)){
            string[] p=File.ReadAllText(file).Trim().Split(' ');
            if(p.Length!=7)return "invalid";
            mode=p[0];int[] a=p.Skip(1).Select(Int32.Parse).ToArray();
            if(a[4]<=0||a[5]<=0||a[2]<80||a[3]<45)return "invalid";
            double x=(double)area.Width/a[4],y=(double)area.Height/a[5];
            double ratio=(double)original.Width/Math.Max(1,original.Height);
            int width=(int)Math.Round(Math.Min(x*a[2],ratio*y*a[3]));
            goal=new Rectangle(area.X+(int)(a[0]*x),area.Y+(int)(a[1]*y),width,(int)Math.Round(width/ratio));
        }else{
            if(!move)return "none";
            double scale=Math.Min((double)area.Width/start.WorkingArea.Width,(double)area.Height/start.WorkingArea.Height);
            int w=(int)(original.Width*scale),h=(int)(original.Height*scale);
            goal=new Rectangle(area.X+(area.Width-w)/2,area.Y+(area.Height-h)/2,w,h);
        }
        goal=Inner(area,goal);
        if(goal.Width<80||goal.Height<45)return "invalid";
        int id;if(!IsPlayer(win,out id)||id!=pid)return "gone";
        if(!SetWindowPos(win,IntPtr.Zero,goal.X,goal.Y,goal.Width,goal.Height,0x214))return "failed";
        if(move){
            Thread.Sleep(125);
            if(IsPlayer(win,out id)&&id==pid&&!IsZoomed(win)&&!IsIconic(win)&&Screen.FromHandle(win).DeviceName==target.DeviceName)
                SetWindowPos(win,IntPtr.Zero,goal.X,goal.Y,goal.Width,goal.Height,0x214);
        }
        return mode;
    }
    static void Watch(Process owner){
        string status=Path.Combine(root,"player-"+pid+".txt");string prior=null;
        if(LoadLibraryEx("nvml.dll",IntPtr.Zero,0x800)!=IntPtr.Zero){
            try{if(nvmlInit_v2()==0) nvmlDeviceGetHandleByIndex_v2(0,out gpu);}catch{}
        }
        WinEvent cb=delegate(IntPtr hook,uint ev,IntPtr h,int obj,int id,uint th,uint time){
            try{if(h==win && ev==11)Save(false);}catch{}
        };
        var hhook=SetWinEventHook(11,11,IntPtr.Zero,cb,(uint)pid,0,0);
        var timer=new System.Windows.Forms.Timer();timer.Interval=1800;
        EventHandler check=delegate{
            try{
                if(owner.HasExited){Application.ExitThread();return;}
                int n=Refresh();long free=-1;Memory m;
                if(gpu!=IntPtr.Zero && nvmlDeviceGetMemoryInfo(gpu,out m)==0)free=(long)(m.free>>27)*128;
                string state=n+" "+free;
                if(prior!=state){Write(status,state);prior=state;}
            }catch{}
        };
        try{check(null,null);timer.Tick+=check;timer.Start();Application.Run();}
        finally{timer.Stop();if(hhook!=IntPtr.Zero)UnhookWinEvent(hhook);GC.KeepAlive(cb);if(gpu!=IntPtr.Zero)nvmlShutdown();if(File.Exists(status))File.Delete(status);}
    }
    [STAThread] static int Main(string[] args){
        try{
            SetThreadDpiAwarenessContext((IntPtr)(-4));
            if(args.Length!=3||!Int32.TryParse(args[0],out pid)||pid<=0)return 1;
            var owner=Process.GetProcessById(pid);
            if(!String.Equals(owner.ProcessName,"mpv",StringComparison.OrdinalIgnoreCase))return 2;
            root=Path.GetFullPath(args[2]);Directory.CreateDirectory(root);
            string cmd=args[1];Refresh();
            if(cmd=="watch"){Watch(owner);return 0;}
            if(win==IntPtr.Zero)return 3;
            if(cmd=="focus"){if(IsIconic(win)){ShowWindowAsync(win,9);Thread.Sleep(65);}if(!SetForegroundWindow(win))FlashWindow(win,true);return 0;}
            if(cmd=="clear"){File.Delete(FileFor(Screen.FromHandle(win)));return 0;}
            if(cmd=="save"){Save(true);return 0;}
            if(cmd=="left"||cmd=="right"||cmd=="restore"){Console.WriteLine(Place(cmd));return 0;}
            return 4;
        }catch(Exception e){Console.Error.WriteLine(e.GetType().Name);return 5;}
    }
}
