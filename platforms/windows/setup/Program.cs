// Cinema Player bootstrap. No per-machine settings, driver installation or shell invocation.
using System;
using System.IO;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.IO.Compression;
using System.Text;
using System.Text.RegularExpressions;
using System.Security.Cryptography;
using System.Threading;
using System.Windows.Forms;

internal static class Program {
    static readonly string Root=AppDomain.CurrentDomain.BaseDirectory;
    static readonly string Sys=Environment.SystemDirectory;
    static readonly string Runtime=Path.Combine(Root,"CinemaRuntime");
    static readonly string Tools=Path.Combine(Root,"Tuning","setup");
    const string PythonHash="76f238f606250c87c6beac75dccd35ee99070a13490555936abb6cb64ecce3d0";
    const string PythonUrl="https://www.python.org/ftp/python/3.13.12/python-3.13.12-embed-amd64.zip";
    static string GPU="未知显卡", Recommendation="shaders";
    static bool Ready { get {return File.Exists(Path.Combine(Runtime,"cinema-ready.json")) && File.Exists(Path.Combine(Runtime,"mpv.exe"));} }

    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
    struct Desc {
        [MarshalAs(UnmanagedType.ByValTStr,SizeConst=128)] public string Name;
        public uint Vendor, Device, Subsys, Revision;
        public UIntPtr VRAM, SystemRam, Shared;
        public long Luid;
        public uint Flags;
    }
    [DllImport("dxgi.dll")] static extern int CreateDXGIFactory1(ref Guid guid,out IntPtr p);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Next(IntPtr self,uint n,out IntPtr p);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Describe(IntPtr self,out Desc desc);
    static Delegate Method(IntPtr p,int index,Type type) {
        return Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(p),index*IntPtr.Size),type);
    }
    [DllImport("nvcuda.dll",ExactSpelling=true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    static extern int cuDriverGetVersion(out int version);
    static string Detection="";
    static int NvidiaCount;
    static int CudaDriver() {
        try {
            var s=new ProcessStartInfo(Path.Combine(Sys,"nvidia-smi.exe"),"--query-gpu=driver_version --format=csv,noheader");
            s.UseShellExecute=false;s.CreateNoWindow=true;s.RedirectStandardOutput=true;
            using(var p=Process.Start(s)){
                if(!p.WaitForExit(3500)){p.Kill();return 0;}
                int value;
                var devices=p.StandardOutput.ReadToEnd().Trim().Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries);
                NvidiaCount=devices.Length;
                if(devices.Length>0 && int.TryParse(devices[0].Split('.')[0].Trim(),out value))return value;
            }
        } catch {}
        return 0;
    }
    static void Detect(){
        IntPtr factory=IntPtr.Zero;
        try{
            Guid id=new Guid("770aae78-f26f-4dba-a829-253c83d1b387");
            if(CreateDXGIFactory1(ref id,out factory)!=0)return;
            var next=(Next)Method(factory,12,typeof(Next));
            ulong best=0;
            int nvidia=0;
            bool rtx=false;
            for(uint i=0;i<32;i++){
                IntPtr obj;
                if(next(factory,i,out obj)!=0)break;
                try{
                    Desc d;
                    if(((Describe)Method(obj,10,typeof(Describe)))(obj,out d)!=0 || (d.Flags & 2)!=0)continue;
                    ulong bytes=d.VRAM.ToUInt64();
                    if(d.Vendor==0x10de)nvidia++;
                    if(best>0 && bytes<best)continue;
                    best=Math.Max(1UL,bytes);
                    GPU=d.Name.Trim()+(bytes>512UL*1024*1024?"  ·  "+(bytes/1073741824.0).ToString("0.#")+" GB":"");
                    rtx=d.Vendor==0x10de && d.Name.IndexOf("RTX",StringComparison.OrdinalIgnoreCase)>=0 && bytes>=5800UL*1024*1024;
                    Recommendation="vulkan";
                }finally{Marshal.Release(obj);}
            }
            // Backend device 0 is not guaranteed to match a DXGI ordinal on mixed systems.
            int driver=rtx?CudaDriver():0,cuda=0;
            if(rtx)try{if(cuDriverGetVersion(out cuda)!=0)cuda=0;}catch{}
            Detection=" NvidiaCount="+NvidiaCount+" DXGI="+nvidia+" driver="+driver+" CUDA="+cuda;
            if(driver>0)GPU+="  ·  驱动 "+driver;
            if(rtx && (NvidiaCount==1 || (NvidiaCount==0 && nvidia==1)) && (driver>=580 || cuda>=13000))Recommendation="trt";
        }catch{}finally{if(factory!=IntPtr.Zero)Marshal.Release(factory);}
    }
    static string Quote(string value){
        var b=new StringBuilder("\"");int slashes=0;
        foreach(char c in value) {
            if(c=='\\'){slashes++;continue;}
            if(c=='"')b.Append('\\',slashes*2+1);else b.Append('\\',slashes);
            b.Append(c);slashes=0;
        }
        return b.Append('\\',slashes*2).Append('"').ToString();
    }
    static string Args(string[] args){return String.Join(" ",Array.ConvertAll(args,Quote));}
    static void Isolate(ProcessStartInfo s,string home){
        s.UseShellExecute=false;
        foreach(string name in new[]{"PYTHONPATH","PYTHONUSERBASE","PYTHONSTARTUP","PYTHONHOME","VSSCRIPT_PATH","VAPOURSYNTH_PLUGIN_PATH"})
            s.EnvironmentVariables.Remove(name);
        s.EnvironmentVariables["PYTHONNOUSERSITE"]="1";
        s.EnvironmentVariables["PYTHONDONTWRITEBYTECODE"]="1";
        s.EnvironmentVariables["PYTHONUTF8"]="1";
        if(home==null)return;
        var vs=Path.Combine(home,"Lib","site-packages","vapoursynth");
        var dll=Path.Combine(vs,"vsscript.dll");
        if(File.Exists(dll)){
            s.EnvironmentVariables["VSSCRIPT_PATH"]=dll;
            s.EnvironmentVariables["PYTHONHOME"]=home;
            s.EnvironmentVariables["PATH"]=String.Join(";",home,vs,Path.Combine(vs,"plugins","vsmlrt-cuda"),s.EnvironmentVariables["PATH"]);
        }
    }
    static int Launch(string[] args,bool wait){
        var s=new ProcessStartInfo(Path.Combine(Runtime,"mpv.exe"),Args(args));
        Isolate(s,Runtime);
        using(var p=Process.Start(s)){
            if(!wait)return 0;
            p.WaitForExit();return p.ExitCode;
        }
    }
    internal static void Play(){if(Ready)Launch(new string[0],false);}
    internal static void Terms(){Process.Start(new ProcessStartInfo(Path.Combine(Tools,"TERMS.txt")){UseShellExecute=true});}
    internal static void Folder(){Process.Start(new ProcessStartInfo("explorer.exe",Quote(Ready?Runtime:Root)){UseShellExecute=false});}
    static string Sha(string file){
        using(var hash=SHA256.Create())using(var stream=File.OpenRead(file))
            return BitConverter.ToString(hash.ComputeHash(stream)).Replace("-","").ToLowerInvariant();
    }
    static string Bootstrap(string cache,Action<string> log){
        string zip=Path.Combine(cache,PythonHash);
        if(!File.Exists(zip)||Sha(zip)!=PythonHash){
            log("[3%] 下载便携 Python 3.13 · 约 11 MB");
            string temp=zip+".part-"+Guid.NewGuid().ToString("N");
            try{
                var s=new ProcessStartInfo(Path.Combine(Sys,"curl.exe"),Args(new[]{"-q","--fail","--proto","=https","--proto-redir","=https","--location","--max-time","150","--retry","2","--output",temp,PythonUrl}));
                s.CreateNoWindow=true;s.UseShellExecute=false;
                using(var p=Process.Start(s)){p.WaitForExit();if(p.ExitCode!=0)throw new IOException("Python 下载失败，请检查 GitHub 和 python.org 的网络连接");}
                if(Sha(temp)!=PythonHash)throw new IOException("Python 压缩包校验失败");
                if(File.Exists(zip))File.Move(zip,zip+".invalid-"+Guid.NewGuid().ToString("N"));
                File.Move(temp,zip);
            }finally{File.Delete(temp);}
        }
        string tempRoot=Path.Combine(cache,"bootstrap-"+Guid.NewGuid().ToString("N").Substring(0,8));
        ZipFile.ExtractToDirectory(zip,tempRoot);
        File.WriteAllText(Path.Combine(tempRoot,"python313._pth"),"python313.zip\n.\n"+Tools+"\n",new UTF8Encoding(false));
        return tempRoot;
    }
    internal static int Install(string mode,Action<string> log) {
        if(mode!="shaders"&&mode!="vulkan"&&mode!="trt")return 1;
        string cache=Path.Combine(Root,".cinema-cache");
        try{
            Directory.CreateDirectory(cache);
            using(var guard=File.Open(Path.Combine(cache,"install.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None)){
                log("[1%] "+GPU+"  ·  "+mode.ToUpperInvariant());
                var boot=Bootstrap(cache,log);
                try{
                    var args=new[]{ "-B","-X","utf8",Path.Combine(Tools,"install.py"),mode};
                    var s=new ProcessStartInfo(Path.Combine(boot,"python.exe"),Args(args));
                    Isolate(s,null);
                    s.CreateNoWindow=true;s.WorkingDirectory=Root;
                    s.RedirectStandardOutput=s.RedirectStandardError=true;
                    s.StandardOutputEncoding=s.StandardErrorEncoding=new UTF8Encoding(false);
                    using(var p=new Process()){
                        p.StartInfo=s;
                        DataReceivedEventHandler read=(a,e)=>{if(!String.IsNullOrWhiteSpace(e.Data))log(e.Data);};
                        p.OutputDataReceived+=read;p.ErrorDataReceived+=read;
                        p.Start();p.BeginOutputReadLine();p.BeginErrorReadLine();p.WaitForExit();return p.ExitCode;
                    }
                }finally{try{Directory.Delete(boot,true);}catch{}}
            }
        }catch(Exception e){log("未能完成配置 · "+e.Message);return 1;}
    }
    [STAThread] static int Main(string[] args){
        bool player=String.Equals(Path.GetFileName(Application.ExecutablePath),"Cinema-Player.exe",StringComparison.OrdinalIgnoreCase);
        try{
            if(player&&Ready)return Launch(args,true);
            try{SetProcessDpiAwarenessContext(new IntPtr(-4));}catch{}
            Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
            Detect();
            if(!player && args.Length>0)try{Console.OutputEncoding=new UTF8Encoding(false);}catch{}
            if(!player && args.Length==1 && args[0]=="--detect"){Console.WriteLine(Recommendation+" "+GPU+Detection);return 0;}
            if(!player && args.Length==2 && args[0]=="--accept-terms"){
                var mode=args[1]=="auto"?Recommendation:args[1];
                if(mode=="trt"&&Recommendation!="trt")return 1;
                return Install(mode,x=>Console.WriteLine(x));
            }
            Application.Run(new SetupForm(GPU,Recommendation,Ready));
            return 0;
        }catch(Exception e){MessageBox.Show(e.Message,"Cinema Player",MessageBoxButtons.OK,MessageBoxIcon.Warning);return 1;}
    }
}
