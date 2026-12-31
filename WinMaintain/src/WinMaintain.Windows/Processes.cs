using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Principal;
using WinMaintain.Core;
namespace WinMaintain.Windows;
public record ProcessRow(int Pid,string Name,DateTime Started,string Executable,double Cpu,long Ram,double IoRate,bool CanEnd) {
 public string CpuText=>$"{Cpu:0.0}%"; public string RamText=>Format.Bytes(Ram);public string IoText=>IoRate<0?"Unavailable":Format.Bytes((long)IoRate)+"/s";
}
public static class ProcessTools {
    [StructLayout(LayoutKind.Sequential)] struct IoCounters{public ulong ReadOps,WriteOps,OtherOps,ReadBytes,WriteBytes,OtherBytes;}
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetProcessIoCounters(IntPtr process,out IoCounters io);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool IsProcessCritical(IntPtr process,[MarshalAs(UnmanagedType.Bool)]out bool critical);
    [DllImport("advapi32.dll",SetLastError=true)] static extern bool OpenProcessToken(IntPtr process,uint access,out Microsoft.Win32.SafeHandles.SafeAccessTokenHandle token);
    static readonly HashSet<string> Apps=new(StringComparer.OrdinalIgnoreCase){"chrome.exe","msedge.exe","firefox.exe","brave.exe","Code.exe","devenv.exe","Discord.exe","Spotify.exe","steam.exe","slack.exe","Teams.exe","ms-teams.exe","notepad++.exe","vlc.exe","WINWORD.EXE","EXCEL.EXE","POWERPNT.EXE"};
    public static bool OptionalApp(string path){
        try{
            path=PathPolicy.Normalize(path);
            if(!Apps.Contains(Path.GetFileName(path)))return false;
            string win=Environment.GetFolderPath(Environment.SpecialFolder.Windows);
            if(PathPolicy.Inside(win,path,true))return false;
            // Never use an executable from a redirected, reparse or multi-link path.
            new SafeWindowsFiles().Inspect(path);return true;
        }catch{return false;}
    }
    static bool SameUser(Process p){
        if(!OpenProcessToken(p.Handle,8,out var h))return false;
        using(h)using(var id=new WindowsIdentity(h.DangerousGetHandle()))using(var me=WindowsIdentity.GetCurrent())return id.User is { } owner&&me.User is { } current&&owner.Equals(current);
    }
    static bool Allowed(Process p,string path){
        try{
            return p.Id!=Environment.ProcessId&&p.SessionId==Process.GetCurrentProcess().SessionId&&p.MainWindowHandle!=IntPtr.Zero
                &&OptionalApp(path)&&SameUser(p)&&IsProcessCritical(p.Handle,out bool critical)&&!critical;
        }catch{return false;}
    }
    record Sample(int Pid,string Name,DateTime Started,string Path,double CpuMs,long Ram,ulong? Io);
    static Dictionary<int,Sample> Read(){
        Dictionary<int,Sample> samples=[];
        foreach(var p in Process.GetProcesses())using(p){
            try{
                string path="";ulong? io=null;
                try{path=p.MainModule?.FileName??"";}catch{}
                try{if(GetProcessIoCounters(p.Handle,out var n))io=n.ReadBytes+n.WriteBytes;}catch{}
                samples[p.Id]=new(p.Id,p.ProcessName,p.StartTime.ToUniversalTime(),path,p.TotalProcessorTime.TotalMilliseconds,p.WorkingSet64,io);
            }catch{}
        }
        return samples;
    }
    public static async Task<IReadOnlyList<ProcessRow>> SampleAsync(){
        var a=Read();var sw=Stopwatch.StartNew();await Task.Delay(1000);var b=Read();var sec=sw.Elapsed.TotalSeconds;
        return b.Values.Select(x=>{
            bool valid=a.TryGetValue(x.Pid,out var before)&&before.Started==x.Started;
            double cpu=valid?Math.Clamp((x.CpuMs-before!.CpuMs)/(sec*Environment.ProcessorCount*10),0,100):0;
            double rate=valid&&x.Io.HasValue&&before!.Io.HasValue&&x.Io>=before.Io?(x.Io.Value-before.Io.Value)/sec:-1;
            bool allowed=false;try{using var p=Process.GetProcessById(x.Pid);allowed=Allowed(p,x.Path)&&p.StartTime.ToUniversalTime()==x.Started;}catch{}
            return new ProcessRow(x.Pid,x.Name,x.Started,x.Path,cpu,x.Ram,rate,allowed);
        }).OrderByDescending(r=>r.Cpu).ToArray();
    }
    public static void End(ProcessRow row,bool force){
        if(!row.CanEnd||Commands.Elevated)throw new IOException("Only recognized user applications can be ended in normal mode.");
        using var p=Process.GetProcessById(row.Pid);_ = p.Handle;
        if(p.StartTime.ToUniversalTime()!=row.Started||!string.Equals(p.MainModule?.FileName,row.Executable,StringComparison.OrdinalIgnoreCase)||!Allowed(p,row.Executable))
            throw new IOException("Process identity changed or protected application");
        if(force)p.Kill(entireProcessTree:false);
        else if(!p.CloseMainWindow())throw new IOException("Application did not accept graceful close.");
    }
}
