using System.Runtime.InteropServices;
using WinMaintain.Core;
namespace WinMaintain.Windows;
public sealed class WindowsPaths {
    public string Local {get;}=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    public string Windows {get;}=Environment.GetFolderPath(Environment.SpecialFolder.Windows);
    public string Common {get;}=Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
    public string User {get;}=Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
    public string State => Path.Combine(Local,"WinMaintain");
    [DllImport("shell32.dll")] static extern int SHGetKnownFolderPath(ref Guid id,uint flags,IntPtr token,out IntPtr path);
    static string Known(string guid) {
        Guid g=Guid.Parse(guid);int hr=SHGetKnownFolderPath(ref g,0,IntPtr.Zero,out var p);
        try {if(hr<0)Marshal.ThrowExceptionForHR(hr);return Marshal.PtrToStringUni(p)??throw new IOException("Invalid protected folder");}
        finally{if(p!=IntPtr.Zero)Marshal.FreeCoTaskMem(p);}
    }
    public PathPolicy Policy(){
        if(!OperatingSystem.IsWindows())throw new PlatformNotSupportedException();
        foreach(var v in new[]{Local,Windows,Common,User}) if(string.IsNullOrWhiteSpace(v)||!Path.IsPathFullyQualified(v))throw new IOException("Windows folder unavailable.");
        if(!PathPolicy.Normalize(Local).Equals(PathPolicy.Normalize(Path.Combine(User,"AppData","Local")),StringComparison.OrdinalIgnoreCase))
            throw new IOException("Redirected LocalAppData is unsupported; cleanup blocked.");
        var protectedRoots=new List<string>{State, Path.Combine(Local,"Temp",".net"),Path.Combine(Windows,"Prefetch"),Path.Combine(Windows,"System32"),Path.Combine(Windows,"WinSxS"),Path.Combine(User,"Documents"),Path.Combine(User,"Downloads"),Path.Combine(User,"Desktop"),Path.Combine(User,"Pictures"),Path.Combine(User,"Videos"),Path.Combine(User,"Music")};
        // Known folders may be relocated. A failed lookup blocks cleanup, instead of risking a personal directory.
        foreach(var guid in new[]{"FDD39AD0-238F-46AF-ADB4-6C85480369C7","374DE290-123F-4565-9164-39C4925E467B","B4BFCC3A-DB2C-424C-B029-7FE99A87C641","33E28130-4E1E-4676-835A-98395C3BC3BB","18989B1D-99B5-455B-841C-AB7C74E4DDFC","4BD8D571-6D19-48D3-BE97-422220080E43"})protectedRoots.Add(Known(guid));
        return new PathPolicy(protectedRoots);
    }
    public IReadOnlyList<CleanupRule> Rules(bool admin,Action<string>? log=null){
        var rules=new List<CleanupRule>();
        string L(params string[] p)=>Path.Combine(new[]{Local}.Concat(p).ToArray());
        string W(params string[] p)=>Path.Combine(new[]{Windows}.Concat(p).ToArray());
        string C(params string[] p)=>Path.Combine(new[]{Common}.Concat(p).ToArray());
        void Add(string id,string cat,string root,RuleKind kind=RuleKind.Cache,bool elevated=false,bool optional=false,string? exact=null,string note="Regenerable cache"){
            // When elevated using alternate credentials, the UI offers system scope only.
            if(admin!=elevated)return;
            rules.Add(new(id,cat,root,kind,elevated,optional,exact,note));
        }
        Add("temp","User temp",L("Temp"),RuleKind.Temp,note:"Top-level .tmp/.temp older than 7 days; review carefully");
        Add("wtemp","Windows temp",W("Temp"),RuleKind.Temp,true,note:"Stale top-level temp only");
        Add("wu","Update downloads",W("SoftwareDistribution","Download"),RuleKind.PreviewOnly,true,note:"Use Windows Storage cleanup; no service changes");
        // DO uses ID-based Windows cmdlet, never raw file deletion.
        Add("thumb","Thumbnails",L("Microsoft","Windows","Explorer"),RuleKind.Thumbnails);
        Add("wer-user","User error reports",L("Microsoft","Windows","WER","ReportArchive"),note:"Archived reports only");
        Add("wer-system","System error reports",C("Microsoft","Windows","WER","ReportArchive"),elevated:true,note:"Archived reports only");
        Add("dump-user","User crash dumps",L("CrashDumps"),RuleKind.Dump,note:"Crash diagnosis data; optional selection");
        Add("dump-mini","Windows minidumps",W("Minidump"),RuleKind.Dump,true,note:"Crash diagnosis data");
        Add("dump-memory","Windows memory dump",Windows,RuleKind.ExactFile,true,false,"MEMORY.DMP","Crash diagnosis data");
        Add("dx","DirectX shader",L("D3DSCache"),note:"May temporarily slow first game launch");
        var fs=new SafeWindowsFiles();
        if(!admin){
            foreach(var (browser,root) in new[]{("Chrome",L("Google","Chrome","User Data")),("Edge",L("Microsoft","Edge","User Data")),("Firefox",L("Mozilla","Firefox","Profiles"))}){
                try{
                    if(!Directory.Exists(root))continue;using var g=fs.OpenDirectory(root);
                    foreach(var profile in Directory.EnumerateDirectories(root)){
                        string name=Path.GetFileName(profile);
                        if(browser!="Firefox"&&name!="Default"&&!System.Text.RegularExpressions.Regex.IsMatch(name,@"^Profile [0-9]+$"))continue;
                        if(browser=="Firefox"&&!System.Text.RegularExpressions.Regex.IsMatch(name,@"^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_.-]+$"))continue;
                        using var profileGuard=fs.OpenDirectory(profile);
                        foreach(var cache in browser=="Firefox"?new[]{"cache2"}:new[]{"Cache","Code Cache","GPUCache"})
                            Add(browser+":"+name+":"+cache,browser+" cache",Path.Combine(profile,cache),note:"Only cache; close browser before selecting");
                    }
                }catch(Exception e) when(e is IOException or UnauthorizedAccessException){log?.Invoke($"{browser} profiles skipped: {e.Message}");}
            }
        }
        Add("pip","pip cache",L("pip","Cache"),optional:true,note:"OFF by default; may require future package downloads");
        Add("npm","npm cache",L("npm-cache","_cacache"),optional:true,note:"OFF by default; never node_modules");
        Add("nuget","NuGet HTTP cache",L("NuGet","v3-cache"),optional:true,note:"OFF by default; packages retained");
        return rules;
    }
}
