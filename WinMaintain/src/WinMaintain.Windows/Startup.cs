using Microsoft.Win32;
using System.Runtime.InteropServices;
using WinMaintain.Core;
namespace WinMaintain.Windows;
public record StartupEntry(string Name,string Location,string Status,bool CanToggle,string? Command=null,RegistryValueKind Kind=RegistryValueKind.None);
public record StartupBackup(string Name,string Command,RegistryValueKind Kind);
public sealed class StartupTools(StateStore state) {
    const string RunKey=@"Software\Microsoft\Windows\CurrentVersion\Run";
    const string Journal="startup-journal.json";
    [DllImport("shell32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CommandLineToArgvW(string command,out int count);
    [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr p);
    static bool SafeCommand(string s,RegistryValueKind kind){
        try{
            if(kind is not (RegistryValueKind.String or RegistryValueKind.ExpandString)||s.Contains('\0'))return false;
            // Do not execute or expand shell expressions. Only a recognized optional desktop app executable is eligible.
            var cmd=kind==RegistryValueKind.ExpandString?Environment.ExpandEnvironmentVariables(s):s;
            IntPtr args=CommandLineToArgvW(cmd,out int count);
            if(args==IntPtr.Zero)return false;
            try{if(count<1)return false;var exe=Marshal.PtrToStringUni(Marshal.ReadIntPtr(args));return exe!=null&&Path.IsPathFullyQualified(exe)&&ProcessTools.OptionalApp(exe);}
            finally{LocalFree(args);}
        }catch{return false;}
    }
    List<StartupBackup> Backups()=>state.Get<List<StartupBackup>>(Journal)??[];
    public List<StartupEntry> Read(){
        var result=new List<StartupEntry>();
        foreach(var (hive,view,location) in new[]{(RegistryHive.CurrentUser,RegistryView.Registry64,"User Run"),(RegistryHive.LocalMachine,RegistryView.Registry64,"Machine Run 64-bit"),(RegistryHive.LocalMachine,RegistryView.Registry32,"Machine Run 32-bit")}){
            using var root=RegistryKey.OpenBaseKey(hive,view);using var key=root.OpenSubKey(RunKey,false);if(key==null)continue;
            foreach(var n in key.GetValueNames()){
                if(n.Length==0)continue;
                var val=key.GetValue(n,null,RegistryValueOptions.DoNotExpandEnvironmentNames);var kind=key.GetValueKind(n);string? s=val as string;
                bool allowed=hive==RegistryHive.CurrentUser&&!Commands.Elevated&&s!=null&&SafeCommand(s,kind);
                result.Add(new(n,location,"Enabled",allowed,s,kind));
            }
        }
        foreach(var b in Backups()){
            bool conflict=result.Any(x=>x.Location=="User Run"&&x.Name.Equals(b.Name,StringComparison.OrdinalIgnoreCase));
            result.Add(new(b.Name,"User Run backup",conflict?"Conflict (not overwritten)":"Disabled",!conflict&&!Commands.Elevated&&SafeCommand(b.Command,b.Kind),b.Command,b.Kind));
        }
        // Startup folders and scheduled/packaged entries are read-only; Windows Startup settings can manage additional supported apps.
        foreach(var (folder,where) in new[]{(Environment.GetFolderPath(Environment.SpecialFolder.Startup),"User Startup folder"),(Environment.GetFolderPath(Environment.SpecialFolder.CommonStartup),"Machine Startup folder")}){
            try{if(Directory.Exists(folder)){using var guard=new SafeWindowsFiles().OpenDirectory(folder);foreach(var f in Directory.EnumerateFiles(folder,"*.lnk")){if((File.GetAttributes(f)&FileAttributes.ReparsePoint)==0)result.Add(new(Path.GetFileNameWithoutExtension(f),where,"Read-only",false));}}}catch{}
        }
        return result;
    }
    public void Toggle(StartupEntry entry,bool enable){
        if(Commands.Elevated||!entry.CanToggle||entry.Command==null||!SafeCommand(entry.Command,entry.Kind)||string.IsNullOrWhiteSpace(entry.Name))throw new IOException("Protected startup entry.");
        using var root=RegistryKey.OpenBaseKey(RegistryHive.CurrentUser,RegistryView.Registry64);
        // Only exact HKCU Run values; no RunOnce, no registry-wide cleanup.
        using var key=root.OpenSubKey(RunKey,true)??(enable?root.CreateSubKey(RunKey,true):throw new IOException("Startup key not found"));
        var journal=Backups();var prior=journal.Find(b=>b.Name.Equals(entry.Name,StringComparison.OrdinalIgnoreCase));
        if(enable){
            if(entry.Location!="User Run backup"||prior==null||prior.Command!=entry.Command||prior.Kind!=entry.Kind||key.GetValueNames().Any(n=>n.Equals(entry.Name,StringComparison.OrdinalIgnoreCase)))throw new IOException("Restore conflict: refresh.");
            key.SetValue(prior.Name,prior.Command,prior.Kind);
            journal.Remove(prior);state.Put(Journal,journal);
        }else{
            if(entry.Location!="User Run"||prior!=null||!Equals(key.GetValue(entry.Name,null,RegistryValueOptions.DoNotExpandEnvironmentNames),entry.Command)||key.GetValueKind(entry.Name)!=entry.Kind)throw new IOException("Startup entry changed; refresh.");
            journal.Add(new(entry.Name,entry.Command,entry.Kind));state.Put(Journal,journal); // Persist recovery before changing anything.
            if(!Equals(key.GetValue(entry.Name,null,RegistryValueOptions.DoNotExpandEnvironmentNames),entry.Command)||key.GetValueKind(entry.Name)!=entry.Kind)throw new IOException("Startup changed during backup; no deletion.");
            key.DeleteValue(entry.Name,true);
        }
    }
}
