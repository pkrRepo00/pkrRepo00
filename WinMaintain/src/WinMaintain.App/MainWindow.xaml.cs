using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Threading;
using WinMaintain.Core;
using WinMaintain.Windows;
using Microsoft.Win32;
namespace WinMaintain.App;
public partial class MainWindow : Window {
    readonly WindowsPaths paths=new();
    readonly bool admin=Commands.Elevated;
    readonly RestoreGate restore=new();
    StateStore? state;
    CancellationTokenSource? cts;
    readonly StringBuilder logText=new();
    readonly ConcurrentQueue<string> pending=new();
    readonly DispatcherTimer timer=new(){Interval=TimeSpan.FromMilliseconds(220)};
    List<Candidate> files=[];bool bulkSelection;
    IReadOnlyList<CleanupRule> rules=[];
    public MainWindow(){
        InitializeComponent();
        Height=Math.Max(MinHeight,Math.Min(Height,SystemParameters.WorkArea.Height-28));Width=Math.Max(MinWidth,Math.Min(Width,SystemParameters.WorkArea.Width-28));
        ModeText.Text=admin?"ADMINISTRATOR WINDOW · system scope only · explicit confirmation":"PREVIEW MODE · current-user scope · no automatic deletion";
        AdminButton.IsEnabled=!admin;DevCaches.IsEnabled=!admin;Bins.IsEnabled=!admin;
        RecyclePanel.Visibility=admin?Visibility.Collapsed:Visibility.Visible;
        DeliveryPanel.Visibility=admin?Visibility.Visible:Visibility.Collapsed;
        DevCaches.Unchecked+=(_,_)=>{foreach(var item in files.Where(x=>x.Rule.Optional))item.Selected=false;};
        DeliveryList.SelectionChanged+=(_,_)=>DeliverySize.Text=DeliveryList.SelectedItem is DeliveryJob j?"Estimated "+j.Size:"";
        try{state=new StateStore(paths);Log("WinMaintain 1.0 • "+(admin?"System":"User")+" preview. No network or telemetry.");Disk("Initial free disk space");}
        catch(Exception e){Log("Local journal unavailable. Setting changes disabled: "+e.Message);}
        timer.Tick+=(_,_)=>FlushLog();timer.Start();
        Closing+=(_,e)=>{if(cts!=null){e.Cancel=true;MessageBox.Show(this,"Wait for the current action to finish. Cancel is available during scan or file cleanup.");}else {try{SaveReport(false);}catch{}timer.Stop();}};
    }
    void Log(string s){var line=$"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] {s}\r\n";lock(logText)logText.Append(line);pending.Enqueue(line);}
    void FlushLog(){var b=new StringBuilder();while(pending.TryDequeue(out var line))b.Append(line);if(b.Length>0){LogText.AppendText(b.ToString());if(LogText.Text.Length>180000)LogText.Text=LogText.Text[^150000..];LogText.ScrollToEnd();}}
    void Disk(string label){foreach(var d in DriveInfo.GetDrives())try{if(d.DriveType==DriveType.Fixed&&d.IsReady)Log($"{label} {d.Name}: {Format.Bytes(d.AvailableFreeSpace)} available ({Format.Bytes(d.TotalSize)} total)");}catch{}}
    bool Confirm(string message)=>MessageBox.Show(this,message,"Confirm action",MessageBoxButton.YesNo,MessageBoxImage.Warning,MessageBoxResult.No)==MessageBoxResult.Yes;
    async Task Operation(string title,Func<CancellationToken,Task> op,bool cancelable=false){
        if(cts!=null)return;cts=new();Tabs.IsEnabled=false;AdminButton.IsEnabled=false;CancelButton.IsEnabled=cancelable;Progress.IsIndeterminate=true;Status.Text=title;Log(title);
        try{await op(cts.Token);Status.Text=cts.IsCancellationRequested?"Stopped after current safe item":"Complete";}
        catch(OperationCanceledException){Log("Cancelled; no further actions.");Status.Text="Cancelled";}
        catch(Exception e){Log(title+" failed: "+e.Message);Status.Text="Not completed: "+e.Message;MessageBox.Show(this,e.Message,"Action not completed",MessageBoxButton.OK,MessageBoxImage.Information);}
        finally{cts.Dispose();cts=null;Progress.IsIndeterminate=false;Progress.Value=0;CancelButton.IsEnabled=false;Tabs.IsEnabled=true;AdminButton.IsEnabled=!admin;FlushLog();}
    }
    void Cancel_Click(object sender,RoutedEventArgs e){cts?.Cancel();CancelButton.IsEnabled=false;Status.Text="Cancel requested: stopping between safe items";Log("Cancel requested");}
    void Admin_Click(object sender,RoutedEventArgs e){
        try{var start=new ProcessStartInfo(Environment.ProcessPath??throw new IOException("Cannot locate executable")){UseShellExecute=true,Verb="runas",WorkingDirectory=Environment.SystemDirectory};Process.Start(start);}
        catch(Exception ex){Log("Administrator window not opened: "+ex.Message);}
    }
    async void Scan_Click(object sender,RoutedEventArgs e)=>await Operation("Scanning only",async token=>{
        bool optional=DevCaches.IsChecked==true, includeBins=Bins.IsChecked==true;
        files=[];FilesGrid.ItemsSource=null;RecycleList.ItemsSource=null;DeliveryList.ItemsSource=null;
        Disk("Before scan");
        var p=new Progress<int>(i=>Summary.Text=$"Scanned {i:N0} eligible files…");
        var batch=await Task.Run(()=>{var policy=paths.Policy();var rs=paths.Rules(admin,Log);var data=new Cleaner(policy,new SafeWindowsFiles()).Scan(rs,admin,optional,token,Log,x=>((IProgress<int>)p).Report(x)); return(rs,data);},token);
        rules=batch.rs;files=batch.data.ToList();
        foreach(var item in files)item.PropertyChanged+=(_,_)=>UpdateSummary();
        CategoryList.ItemsSource=new[]{"All categories"}.Concat(files.Select(x=>x.Category).Distinct().Order()).ToArray();CategoryList.SelectedIndex=0;FilesGrid.ItemsSource=files;UpdateSummary();
        if(includeBins&&!admin){
            var bins=await Task.Run(()=>DriveInfo.GetDrives().Where(d=>d.DriveType==DriveType.Fixed&&d.IsReady).Select(d=>Recycle.Query(d.Name)).OfType<RecycleSummary>().Where(r=>r.Count>0).ToList(),token);
            RecycleList.ItemsSource=bins;Log($"Recycle Bin: {bins.Count} drive summaries; no selection made.");
        }
        if(admin){
            try{DeliveryList.ItemsSource=await Delivery.Query();}catch(Exception ex){Log("Delivery Optimization preview unavailable: "+ex.Message);}
        }
        Log($"Scan finished: {files.Count} files; logical bytes {Format.Bytes(files.Sum(x=>x.Bytes))}. Nothing deleted.");
    },true);
    void UpdateSummary(){if(bulkSelection)return;var chosen=files.Where(x=>x.Selected).ToList();Summary.Text=$"{files.Count:N0} preview files · {Format.Bytes(files.Sum(x=>x.Bytes))} total  |  {chosen.Count:N0} selected · {Format.Bytes(chosen.Sum(x=>x.Bytes))}";}
    void Category_Changed(object sender,System.Windows.Controls.SelectionChangedEventArgs e){
        string? cat=CategoryList.SelectedItem as string;
        FilesGrid.ItemsSource=cat==null||cat=="All categories"?files:files.Where(x=>x.Category==cat).ToList();
    }
    void SelectCategory_Click(object sender,RoutedEventArgs e){
        if(CategoryList.SelectedItem is not string category||category=="All categories"){Status.Text="Choose one category first.";return;}
        var candidates=files.Where(f=>f.Category==category&&f.CanSelect&&(!f.Rule.Optional||DevCaches.IsChecked==true)).ToArray();
        if(candidates.Length==0)return;
        if(!Confirm($"Select {candidates.Length} reviewed {category} files ({Format.Bytes(candidates.Sum(f=>f.Bytes))})? This only selects them; deletion still requires separate confirmation."))return;
        bulkSelection=true;try{foreach(var f in candidates)f.Selected=true;}finally{bulkSelection=false;UpdateSummary();}
    }
    void Clear_Click(object sender,RoutedEventArgs e){bulkSelection=true;try{foreach(var f in files)f.Selected=false;}finally{bulkSelection=false;UpdateSummary();}}
    async void Clean_Click(object sender,RoutedEventArgs e){
        var selected=files.Where(x=>x.Selected&&x.CanSelect&&(!x.Rule.Optional||DevCaches.IsChecked==true)).ToArray();
        if(selected.Length==0){Status.Text="Select specific files after reviewing the scan.";return;}
        if(!Confirm($"Permanently delete {selected.Length:N0} selected files ({Format.Bytes(selected.Sum(x=>x.Bytes))} logical size)?\n\nNo personal folders, browser credentials or installed packages are eligible. Close browsers and development apps first. Unknown and locked files will be skipped."))return;
        await Operation("Cleaning selected preview items",async token=>{
            Disk("Before cleaning");try{
                if(admin)await restore.Ensure(Log);
                var progress=new Progress<int>(i=>{Progress.IsIndeterminate=false;Progress.Maximum=selected.Length;Progress.Value=i;Status.Text=$"Processed {i}/{selected.Length}";});
                var data=await Task.Run(()=>{
                    bool BrowserBusy(string cat){string? proc=cat switch{"Chrome cache"=>"chrome","Edge cache"=>"msedge","Firefox cache"=>"firefox",_=>null};if(proc==null)return false;var ps=Process.GetProcessesByName(proc);try{return ps.Length>0;}finally{foreach(var p in ps)p.Dispose();}}
                    var safe=selected.Where(c=>{if(BrowserBusy(c.Category)){Log("Browser running; skipped "+c.Path);return false;}return true;}).ToArray();
                    return new Cleaner(paths.Policy(),new SafeWindowsFiles()).Clean(safe,paths.Rules(admin,Log),admin,token,Log,x=>((IProgress<int>)progress).Report(x));
                },token);
                Log($"Deleted {data.Removed} files, {Format.Bytes(data.LogicalBytes)} logical bytes; skipped {selected.Length-data.Removed}. Rescan required.");
            }finally{Disk("After cleaning");files=[];FilesGrid.ItemsSource=null;CategoryList.ItemsSource=null;UpdateSummary();SaveReport(false);}
        },true);
    }
    void OpenLocal(string target){try{Process.Start(new ProcessStartInfo(target){UseShellExecute=true});}catch(Exception e){Log("Unable to open Windows tool: "+e.Message);}}
    void Storage_Click(object sender,RoutedEventArgs e)=>OpenLocal("ms-settings:storagesense");
    void OpenBin_Click(object sender,RoutedEventArgs e){try{Process.Start(new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe"),"shell:RecycleBinFolder"){UseShellExecute=false});}catch(Exception ex){Log(ex.Message);}}
    async void EmptyBin_Click(object sender,RoutedEventArgs e){
        if(admin||RecycleList.SelectedItem is not RecycleSummary r||Bins.IsChecked!=true)return;
        if(!Confirm($"Permanently empty YOUR Recycle Bin for {r.Drive}? {r.Count} items, {r.Size}. This can delete personal files previously discarded. Review the Windows Recycle Bin first; this cannot be undone."))return;
        await Operation("Recycle Bin cleanup",_=>{Disk("Before Recycle Bin");try{Recycle.Empty(r,new WindowInteropHelper(this).Handle);Log("Windows shell operation finished; check remaining Recycle Bin contents.");}finally{Disk("After Recycle Bin");RecycleList.ItemsSource=null;SaveReport(false);}return Task.CompletedTask;});
    }
    async void Delivery_Click(object sender,RoutedEventArgs e){
        if(DeliveryList.SelectedItem is not DeliveryJob r)return;
        if(!Confirm($"Remove selected unpinned Delivery Optimization cache entry? Nominal file size: {r.Size} (actual reclaim may differ)."))return;
        await Operation("Delivery Optimization cleanup",async _=>{Disk("Before DO");try{await Delivery.Clean(r,restore,Log);}finally{Disk("After DO");DeliveryList.ItemsSource=null;SaveReport(false);}});
    }
    async void Processes_Click(object sender,RoutedEventArgs e)=>await Operation("Sampling process counters",async _=>ProcessGrid.ItemsSource=await Task.Run(ProcessTools.SampleAsync));
    async void CloseProc_Click(object sender,RoutedEventArgs e)=>await EndProcess(false);
    async void EndProc_Click(object sender,RoutedEventArgs e)=>await EndProcess(true);
    async Task EndProcess(bool force){
        if(ProcessGrid.SelectedItem is not ProcessRow row||!row.CanEnd||admin){Status.Text="Unknown, protected, service and system processes cannot be ended.";return;}
        if(!Confirm($"{(force?"Force end":"Request close of")} {row.Name} (PID {row.Pid})? Unsaved work may be lost. This will not end a process tree."))return;
        await Operation("Process action",_=>{ProcessTools.End(row,force);Log($"{(force?"End requested":"Close requested")} for {row.Name}, PID {row.Pid}");ProcessGrid.ItemsSource=null;SaveReport(false);return Task.CompletedTask;});
    }
    void Resource_Click(object sender,RoutedEventArgs e)=>OpenLocal(Path.Combine(Environment.SystemDirectory,"resmon.exe"));
    async void Startup_Click(object sender,RoutedEventArgs e)=>await Operation("Reading startup apps",async _=>StartupGrid.ItemsSource=await Task.Run(()=>new StartupTools(RequireState()).Read()));
    async void DisableStartup_Click(object sender,RoutedEventArgs e)=>await StartupChange(false);
    async void EnableStartup_Click(object sender,RoutedEventArgs e)=>await StartupChange(true);
    async Task StartupChange(bool enable){
        if(StartupGrid.SelectedItem is not StartupEntry entry||!entry.CanToggle||admin){Status.Text="Selected startup entry is read-only.";return;}
        if(!Confirm($"{(enable?"Restore original":"Back up and disable")} startup entry {entry.Name}? Only this user Run value will change."))return;
        await Operation("Startup change",async _=>{var tool=new StartupTools(RequireState());await Task.Run(()=>tool.Toggle(entry,enable));Log($"Startup {entry.Name}: {(enable?"restored":"disabled; recovery stored")}");StartupGrid.ItemsSource=await Task.Run(tool.Read);SaveReport(false);});
    }
    void StartupSettings_Click(object sender,RoutedEventArgs e)=>OpenLocal("ms-settings:startupapps");
    async void Plans_Click(object sender,RoutedEventArgs e)=>await Operation("Reading power plans",async _=>{PowerList.ItemsSource=await PowerPlans.List();Log("Active plan: "+await PowerPlans.Active());});
    record PowerBackup(string Previous,string Applied);
    async void Power_Click(object sender,RoutedEventArgs e){
        if(!AdminOnly()||PowerList.SelectedItem is not PowerScheme scheme)return;
        if(!Confirm("Switch to "+scheme.Name+"? The old active plan will be saved for Undo."))return;
        await Operation("Change power plan",async _=>{await restore.Ensure(Log);var old=await PowerPlans.Active();RequireState().Put("power-journal.json",new PowerBackup(old,scheme.Id));await PowerPlans.Set(scheme.Id);Log("Active power plan changed: "+scheme.Id);SaveReport(false);});
    }
    async void UndoPower_Click(object sender,RoutedEventArgs e){
        if(!AdminOnly()||!Confirm("Restore the previously active power plan? A manually changed plan will not be overwritten."))return;
        await Operation("Undo power plan",async _=>{var s=RequireState();var b=s.Get<PowerBackup>("power-journal.json")??throw new IOException("No saved power plan change.");if(!string.Equals(await PowerPlans.Active(),b.Applied,StringComparison.OrdinalIgnoreCase))throw new IOException("Active plan changed externally; no override.");await restore.Ensure(Log);await PowerPlans.Set(b.Previous);s.Put<PowerBackup?>("power-journal.json",null);Log("Original power plan restored.");SaveReport(false);});
    }
    async void Drives_Click(object sender,RoutedEventArgs e)=>await Operation("Detecting drive types",async _=>{
        var list=new List<DriveMedia>();foreach(var d in DriveInfo.GetDrives().Where(d=>d.DriveType==DriveType.Fixed&&d.IsReady)){var m=await DriveTools.Detect(d.Name[..1].ToUpperInvariant());list.Add(m);Log(m.Label);}DriveList.ItemsSource=list;
    });
    async void Optimize_Click(object sender,RoutedEventArgs e){
        if(!AdminOnly()||DriveList.SelectedItem is not DriveMedia d||d.Type=="Unknown"){Status.Text="Only a reliably detected SSD or HDD may be optimized.";return;}
        if(!Confirm($"Run {(d.Type=="SSD"?"TRIM":"traditional HDD defragmentation")} on {d.Letter}:? The drive type will be checked again. This maintenance operation cannot be undone."))return;
        await Operation("Windows drive optimization",async _=>{Disk("Before optimization");try{Log(await DriveTools.Optimize(d,restore,Log));}finally{Disk("After optimization");SaveReport(false);}});
    }
    bool AdminOnly(){if(admin)return true;Status.Text="Open Administrator tools for this privileged action.";return false;}
    async void Dns_Click(object sender,RoutedEventArgs e)=>await Repair("Flush DNS","ipconfig.exe",["/flushdns"],false,"Flush only the DNS resolver cache?");
    async void Sfc_Click(object sender,RoutedEventArgs e)=>await Repair("System File Checker","sfc.exe",["/scannow"],true,"Allow Windows to repair protected OS files? A restore point is required.");
    async void Check_Click(object sender,RoutedEventArgs e)=>await Repair("DISM CheckHealth","dism.exe",["/Online","/Cleanup-Image","/CheckHealth","/NoRestart"],false,"Check the component store?");
    async void Health_Click(object sender,RoutedEventArgs e)=>await Repair("DISM ScanHealth","dism.exe",["/Online","/Cleanup-Image","/ScanHealth","/NoRestart"],false,"Perform the longer component store scan?");
    void Browse_Click(object sender,RoutedEventArgs e){var d=new OpenFolderDialog{Title="Select matching local repair-source Windows folder"};if(d.ShowDialog(this)==true)RepairSource.Text=d.FolderName;}
    async void Restore_Click(object sender,RoutedEventArgs e){
        if(!AdminOnly())return;
        try{
            string p=PathPolicy.Normalize(RepairSource.Text);
            if(new DriveInfo(Path.GetPathRoot(p)!).DriveType!=DriveType.Fixed&&new DriveInfo(Path.GetPathRoot(p)!).DriveType!=DriveType.CDRom)throw new IOException("Use a matching local mounted Windows source, not a network or removable data path.");
            using var guard=new SafeWindowsFiles().OpenDirectory(p);
            if(!Directory.Exists(Path.Combine(p,"WinSxS")))throw new IOException("Select a local mounted Windows folder containing WinSxS.");
            await Repair("DISM RestoreHealth","dism.exe",["/Online","/Cleanup-Image","/RestoreHealth","/LimitAccess","/NoRestart","/Source:"+p],true,"Repair using this local source only? Windows Update access is disabled for this DISM operation.");
        }catch(Exception ex){MessageBox.Show(this,ex.Message,"Local source required");Log(ex.Message);}
    }
    async Task Repair(string title,string cmd,string[] args,bool changes,string question){
        if(!AdminOnly()||!Confirm(question))return;
        await Operation(title,async _=>{Disk("Before "+title);try{if(changes)await restore.Ensure(Log);var r=await Commands.Run(cmd,args);Log($"Exit code {r.ExitCode}\n{r.Output.Trim()}");if(r.ExitCode is not (0 or 3010))throw new IOException($"{title} returned {r.ExitCode}; inspect the log.");}finally{Disk("After "+title);SaveReport(false);}});
    }
    StateStore RequireState()=>state??throw new IOException("Local rollback journal unavailable.");
    void SaveReport(bool announce){if(state==null)return;string text;lock(logText)text=logText.ToString();string path=state.SaveLog(text);if(announce){Log("Saved: "+path);Status.Text="Saved report: "+path;}}
    void Save_Click(object sender,RoutedEventArgs e){try{Disk("Current free disk space");SaveReport(true);}catch(Exception ex){Log(ex.Message);MessageBox.Show(this,ex.Message);}}
    void LogFolder_Click(object sender,RoutedEventArgs e){if(state!=null)OpenLocal(state.Root);}
}
