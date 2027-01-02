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
    bool scanReady;
    CleanupPlan? reviewed;
    string? operationOutcome;
    readonly bool screenshotMode;
    public MainWindow():this(false){}
    internal MainWindow(bool screenshotMode){
        this.screenshotMode=screenshotMode;
        if(screenshotMode)admin=false;
        InitializeComponent();
        if(!screenshotMode){Height=Math.Max(MinHeight,Math.Min(Height,SystemParameters.WorkArea.Height-28));Width=Math.Max(MinWidth,Math.Min(Width,SystemParameters.WorkArea.Width-28));}
        ModeText.Text=admin?"SYSTEM SCOPE · ADMINISTRATOR":"PREVIEW · CURRENT USER";
        AdminButton.IsEnabled=!admin;DevCaches.IsEnabled=!admin;Bins.IsEnabled=!admin;
        RecyclePanel.Visibility=admin?Visibility.Collapsed:Visibility.Visible;
        DeliveryPanel.Visibility=admin?Visibility.Visible:Visibility.Collapsed;
        DevCaches.Checked+=Scope_Changed;DevCaches.Unchecked+=Scope_Changed;
        Bins.Checked+=Scope_Changed;Bins.Unchecked+=Scope_Changed;
        DeliveryList.SelectionChanged+=(_,_)=>{DeliverySize.Text=DeliveryList.SelectedItem is DeliveryJob j?"Estimated "+j.Size:"";UpdateActionAvailability();};
        ProcessGrid.SelectionChanged+=(_,_)=>UpdateActionAvailability();
        StartupGrid.SelectionChanged+=(_,_)=>UpdateActionAvailability();
        RecycleList.SelectionChanged+=(_,_)=>UpdateActionAvailability();
        PowerList.SelectionChanged+=(_,_)=>UpdateActionAvailability();
        DriveList.SelectionChanged+=(_,_)=>UpdateActionAvailability();
        RepairSource.TextChanged+=(_,_)=>UpdateActionAvailability();
        ResetPreview("Run a read-only scan to see eligible files.");
        if(screenshotMode){
            // CI-only fixture visual. No filesystem scan, journal or native operations.
            ModeText.Text="DEMO · SAMPLE DATA";PreviewRoot.IsHitTestVisible=false;
            PopulateScreenshotFixture();UpdateActionAvailability();return;
        }
        try{state=new StateStore(paths);Log("WinMaintain 1.1 • "+(admin?"System":"User")+" preview. No network or telemetry.");Disk("Initial free disk space");}
        catch(Exception e){Log("Local journal unavailable. Setting changes disabled: "+e.Message);}
        UpdateActionAvailability();
        timer.Tick+=(_,_)=>FlushLog();timer.Start();
        Closing+=(_,e)=>{if(cts!=null){e.Cancel=true;MessageBox.Show(this,"Wait for the current action to finish. Cancel is available during scan or file cleanup.");}else {try{SaveReport(false);}catch{}timer.Stop();}};
    }
    void Log(string s){
        if(s.Length>12000)s=s[..12000]+" [entry truncated]";
        var line=$"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] {s}\r\n";
        lock(logText){logText.Append(line);if(logText.Length>650000){logText.Remove(0,logText.Length-500000);logText.Insert(0,"[Earlier activity truncated to bound memory]\r\n");}}
        pending.Enqueue(line);while(pending.Count>2000)pending.TryDequeue(out _);
    }
    void FlushLog(){var b=new StringBuilder();while(pending.TryDequeue(out var line))b.Append(line);if(b.Length>0){LogText.AppendText(b.ToString());if(LogText.Text.Length>180000)LogText.Text=LogText.Text[^150000..];LogText.ScrollToEnd();}}
    void Disk(string label){foreach(var d in DriveInfo.GetDrives())try{if(d.DriveType==DriveType.Fixed&&d.IsReady)Log($"{label} {d.Name}: {Format.Bytes(d.AvailableFreeSpace)} available ({Format.Bytes(d.TotalSize)} total)");}catch{}}
    bool Confirm(string message)=>MessageBox.Show(this,message,"Confirm action",MessageBoxButton.YesNo,MessageBoxImage.Warning,MessageBoxResult.No)==MessageBoxResult.Yes;
    async Task Operation(string title,Func<CancellationToken,Task> op,bool cancelable=false){
        if(cts!=null||screenshotMode)return;
        Mutex gateHandle;
        try{gateHandle=new Mutex(false,@"Local\WinMaintain.Operation.v2");}
        catch(Exception ex){Log("Operation lock unavailable: "+ex.Message);Status.Text="Another WinMaintain window may be busy.";return;}
        using var gate=gateHandle;
        bool locked=false;
        try{locked=gate.WaitOne(0);}catch(AbandonedMutexException){gate.ReleaseMutex();Status.Text="Another operation ended unexpectedly; refresh and retry.";return;}
        catch(Exception ex){Log("Operation lock unavailable: "+ex.Message);Status.Text="Operation unavailable; close other WinMaintain windows.";return;}
        if(!locked){Status.Text="Another WinMaintain window is busy.";return;}
        cts=new();operationOutcome=null;Tabs.IsEnabled=false;AdminButton.IsEnabled=false;CancelButton.IsEnabled=cancelable;Progress.IsIndeterminate=true;Status.Text=title;Log(title);
        try{await op(cts.Token);Status.Text=operationOutcome??(cts.IsCancellationRequested?"Stopped after current safe item":"Action finished · see activity log");}
        catch(OperationCanceledException){Log("Cancelled; no further actions.");Status.Text="Cancelled";}
        catch(Exception e){Log(title+" failed: "+e.Message);Status.Text="Not completed: "+e.Message;MessageBox.Show(this,e.Message,"Action not completed",MessageBoxButton.OK,MessageBoxImage.Information);}
        finally{cts.Dispose();cts=null;Progress.IsIndeterminate=false;Progress.Value=0;CancelButton.IsEnabled=false;Tabs.IsEnabled=true;AdminButton.IsEnabled=!admin;gate.ReleaseMutex();FlushLog();}
    }
    void Cancel_Click(object sender,RoutedEventArgs e){cts?.Cancel();CancelButton.IsEnabled=false;Status.Text="Cancel requested: stopping between safe items";Log("Cancel requested");}
    void Admin_Click(object sender,RoutedEventArgs e){
        if(!Confirm("Open a separate administrator window? Only elevate the trusted WinMaintain executable you verified. This build is unsigned; do not elevate from an untrusted download or shared folder."))return;
        try{var start=new ProcessStartInfo(Environment.ProcessPath??throw new IOException("Cannot locate executable")){UseShellExecute=true,Verb="runas",WorkingDirectory=Environment.SystemDirectory};Process.Start(start);}
        catch(Exception ex){Log("Administrator window not opened: "+ex.Message);}
    }
    // Availability is guidance only; the operation handlers still revalidate before touching Windows.
    void UpdateActionAvailability(){
        CloseProcButton.IsEnabled=EndProcButton.IsEnabled=!admin&&ProcessGrid.SelectedItem is ProcessRow {CanEnd:true};
        bool journalAvailable=state!=null||screenshotMode;
        DisableStartupButton.IsEnabled=!admin&&journalAvailable&&StartupGrid.SelectedItem is StartupEntry {CanToggle:true,Location:"User Run"};
        EnableStartupButton.IsEnabled=!admin&&journalAvailable&&StartupGrid.SelectedItem is StartupEntry {CanToggle:true,Location:"User Run backup"};
        EmptyBinButton.IsEnabled=!admin&&Bins.IsChecked==true&&RecycleList.SelectedItem is RecycleSummary {Count:>0};
        DeliveryButton.IsEnabled=admin&&DeliveryList.SelectedItem is DeliveryJob;
        PowerApplyButton.IsEnabled=admin&&journalAvailable&&PowerList.SelectedItem is PowerScheme;
        PowerUndoButton.IsEnabled=admin&&journalAvailable;
        OptimizeButton.IsEnabled=admin&&DriveList.SelectedItem is DriveMedia d&&(d.Type is "SSD" or "HDD")&&!string.IsNullOrWhiteSpace(d.Identity);
        DnsButton.IsEnabled=SfcButton.IsEnabled=CheckButton.IsEnabled=HealthButton.IsEnabled=BrowseRepairButton.IsEnabled=admin;
        RestoreButton.IsEnabled=admin&&!string.IsNullOrWhiteSpace(RepairSource.Text);
    }
    void Scope_Changed(object sender,RoutedEventArgs e){
        if(!IsInitialized||screenshotMode)return;
        ResetPreview("Options changed. Scan again before selecting or cleaning.");
        Status.Text="Scan required · options changed";
    }
    void ResetPreview(string hint){
        reviewed=null;scanReady=false;files=[];FilesGrid.ItemsSource=null;
        CategoryList.ItemsSource=null;RecycleList.ItemsSource=null;DeliveryList.ItemsSource=null;UpdateActionAvailability();
        SetReviewMode(false);
        Summary.Text=hint;PreviewCount.Text="—";PreviewSize.Text="—";SelectedSize.Text="0 B";SelectedCount.Text="0 files selected";
        EmptyTitle.Text="Ready to scan";EmptyHint.Text="Preview shows exact paths and estimated sizes. Choose only the files you understand.";EmptyState.Visibility=Visibility.Visible;ReviewButton.IsEnabled=false;SelectCategoryButton.IsEnabled=false;ClearButton.IsEnabled=false;
    }
    void SetReviewMode(bool isReview){
        Filters.Visibility=isReview?Visibility.Collapsed:Visibility.Visible;
        FilesGrid.Columns[0].Visibility=isReview?Visibility.Collapsed:Visibility.Visible;
        BackButton.Visibility=isReview?Visibility.Visible:Visibility.Collapsed;
        CleanButton.Visibility=isReview?Visibility.Visible:Visibility.Collapsed;
        ReviewButton.Visibility=isReview?Visibility.Collapsed:Visibility.Visible;
        ScanButton.IsEnabled=!isReview;
        ReviewTitle.Text=isReview?"Confirm exact reviewed files":"Review before you clean";
        ReviewHint.Text=isReview?"Permanent deletion. Only these reviewed paths; changed or locked files will be skipped.":"Personal folders, credentials and installed packages are excluded.";
    }
    async void Scan_Click(object sender,RoutedEventArgs e)=>await Operation("Scanning only",async token=>{
        bool optional=DevCaches.IsChecked==true,includeBins=Bins.IsChecked==true;
        ResetPreview("Scanning eligible files…");Disk("Before scan");
        var p=new Progress<int>(i=>{if(cts!=null&&cts.Token==token&&!scanReady&&!cts.IsCancellationRequested)Summary.Text=$"Scanned {i:N0} eligible files…";});
        try{
            var batch=await Task.Run(()=>{var policy=paths.Policy();var rs=paths.Rules(admin,Log);return new Cleaner(policy,new SafeWindowsFiles()).Scan(rs,admin,optional,token,Log,x=>((IProgress<int>)p).Report(x));},token);
            token.ThrowIfCancellationRequested();
            if(includeBins&&!admin){
                RecycleList.ItemsSource=await Task.Run(()=>DriveInfo.GetDrives().Where(d=>d.DriveType==DriveType.Fixed&&d.IsReady).Select(d=>Recycle.Query(d.Name)).OfType<RecycleSummary>().Where(r=>r.Count>0).ToList(),token);
            }
            if(admin){
                try{DeliveryList.ItemsSource=await Delivery.Query();}catch(Exception ex){Log("Delivery Optimization preview unavailable: "+ex.Message);}
            }
            token.ThrowIfCancellationRequested();
            files=batch.ToList();scanReady=true;
            foreach(var item in files)item.PropertyChanged+=(_,_)=>{reviewed=null;UpdateSummary();};
            CategoryList.ItemsSource=new[]{"All categories"}.Concat(files.Select(x=>x.Category).Distinct().Order()).ToArray();
            CategoryList.SelectedIndex=0;FilesGrid.ItemsSource=files;UpdateSummary();
            EmptyTitle.Text="No eligible files found";EmptyHint.Text="There is nothing in the allowed preview scope to clean. No files were deleted.";EmptyState.Visibility=files.Count==0?Visibility.Visible:Visibility.Collapsed;
            operationOutcome=$"Preview ready · {files.Count:N0} files · nothing deleted";
            Log($"Scan finished: {files.Count} files; logical bytes {Format.Bytes(files.Sum(x=>x.Bytes))}. Nothing deleted.");
        }catch{ResetPreview("Scan did not finish. Start a new scan.");throw;}
    },true);
    List<Candidate> Selected()=>files.Where(x=>x.Selected&&x.CanSelect&&(!x.Rule.Optional||DevCaches.IsChecked==true)).ToList();
    void UpdateSummary(){
        if(bulkSelection||!scanReady)return;
        var chosen=Selected();var cat=CategoryList.SelectedItem as string;
        int hidden=cat==null||cat=="All categories"?0:chosen.Count(x=>x.Category!=cat);
        PreviewCount.Text=files.Count.ToString("N0");PreviewSize.Text=Format.Bytes(files.Sum(x=>x.Bytes));
        SelectedSize.Text=Format.Bytes(chosen.Sum(x=>x.Bytes));SelectedCount.Text=$"{chosen.Count:N0} files selected";
        Summary.Text=reviewed!=null?$"Review · {reviewed.Count:N0} exact files · {Format.Bytes(reviewed.LogicalBytes)} logical size":files.Count==0?"No eligible files found.":$"{chosen.Count:N0} selected"+(hidden>0?$" · {hidden:N0} selected outside current filter":"")+" · review all selected files before deletion.";
        ReviewButton.IsEnabled=chosen.Count>0;ClearButton.IsEnabled=chosen.Count>0;
        SelectCategoryButton.IsEnabled=cat!=null&&cat!="All categories"&&files.Any(f=>f.Category==cat&&f.CanSelect);
    }
    void Category_Changed(object sender,System.Windows.Controls.SelectionChangedEventArgs e){
        if(!scanReady||reviewed!=null)return;
        string? cat=CategoryList.SelectedItem as string;
        FilesGrid.ItemsSource=cat==null||cat=="All categories"?files:files.Where(x=>x.Category==cat).ToList();
        UpdateSummary();
    }
    void SelectCategory_Click(object sender,RoutedEventArgs e){
        if(!scanReady||reviewed!=null||CategoryList.SelectedItem is not string category||category=="All categories"){Status.Text="Choose one category first.";return;}
        var candidates=files.Where(f=>f.Category==category&&f.CanSelect&&(!f.Rule.Optional||DevCaches.IsChecked==true)).ToArray();
        if(candidates.Length==0)return;
        if(!Confirm($"Select {candidates.Length} {category} files ({Format.Bytes(candidates.Sum(f=>f.Bytes))})? Review them before confirming deletion."))return;
        bulkSelection=true;try{foreach(var f in candidates)f.Selected=true;}finally{bulkSelection=false;UpdateSummary();}
    }
    void Clear_Click(object sender,RoutedEventArgs e){reviewed=null;bulkSelection=true;try{foreach(var f in files)f.Selected=false;}finally{bulkSelection=false;UpdateSummary();}}
    void Review_Click(object sender,RoutedEventArgs e){
        if(!scanReady)return;
        var plan=new CleanupPlan(files,DevCaches.IsChecked==true);
        if(plan.Count==0)return;
        reviewed=plan;FilesGrid.ItemsSource=plan.Items;SetReviewMode(true);
        CleanButton.Content=$"Delete {plan.Count:N0} reviewed files";
        UpdateSummary();Status.Text="Review all exact file paths before confirming";
    }
    void Back_Click(object sender,RoutedEventArgs e){
        reviewed=null;SetReviewMode(false);Category_Changed(sender,null!);Status.Text="Selection editable · no files deleted";
    }
    async void Clean_Click(object sender,RoutedEventArgs e){
        var plan=reviewed;
        if(!scanReady||plan==null||plan.Count==0||!plan.Matches(files,DevCaches.IsChecked==true)){
            ResetPreview("Selection changed. Scan and review again.");return;
        }
        var selected=plan.Items.ToArray();
        if(!Confirm($"Permanently delete {plan.Count:N0} reviewed files ({Format.Bytes(plan.LogicalBytes)} logical size)?\n\nYou cannot undo deletion. Close browsers and development apps first. Changed or locked files will be skipped."))return;
        await Operation("Cleaning reviewed preview items",async token=>{
            Disk("Before cleaning");try{
                if(admin)await restore.Ensure(Log);
                var progress=new Progress<int>(i=>{if(cts!=null&&cts.Token==token){Progress.IsIndeterminate=false;Progress.Maximum=selected.Length;Progress.Value=i;Status.Text=$"Processed {i}/{selected.Length}";}});
                var data=await Task.Run(()=>{
                    bool BrowserNotBusy(Candidate c){string? proc=c.Category switch{"Chrome cache"=>"chrome","Edge cache"=>"msedge","Firefox cache"=>"firefox",_=>null};if(proc==null)return true;var ps=Process.GetProcessesByName(proc);try{return ps.Length==0;}finally{foreach(var p in ps)p.Dispose();}}
                    return new Cleaner(paths.Policy(),new SafeWindowsFiles()).Clean(selected,paths.Rules(admin,Log),admin,token,Log,x=>((IProgress<int>)progress).Report(x),BrowserNotBusy);
                },token);
                operationOutcome=$"Deleted {data.Removed:N0} · Skipped {data.Skipped:N0} · Not attempted {data.NotAttempted:N0}";
                Log($"{operationOutcome}; {Format.Bytes(data.LogicalBytes)} logical bytes. Rescan required.");
            }finally{Disk("After cleaning");ResetPreview("Run a fresh scan after cleaning. See activity log for the result.");SaveReport(false);}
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
            using var sourceGuard=new SafeWindowsFiles().OpenDirectory(Path.Combine(p,"WinSxS"));
            await Repair("DISM RestoreHealth","dism.exe",["/Online","/Cleanup-Image","/RestoreHealth","/LimitAccess","/NoRestart","/Source:"+p],true,"Repair using this local source only? Windows Update access is disabled for this DISM operation.");
        }catch(Exception ex){MessageBox.Show(this,ex.Message,"Local source required");Log(ex.Message);}
    }
    async Task Repair(string title,string cmd,string[] args,bool changes,string question){
        if(!AdminOnly()||!Confirm(question))return;
        await Operation(title,async _=>{Disk("Before "+title);try{if(changes)await restore.Ensure(Log);var r=await Commands.Run(cmd,args);Log($"Exit code {r.ExitCode}\n{r.Output.Trim()}");if(r.ExitCode is not (0 or 3010))throw new IOException($"{title} returned {r.ExitCode}; inspect the log.");if(r.ExitCode==3010){operationOutcome="Pending reboot · inspect log";Log("Windows reports a restart is required. No automatic reboot.");}}finally{Disk("After "+title);SaveReport(false);}});
    }
    internal FrameworkElement SnapshotRoot=>PreviewRoot;
    internal void PrepareSnapshotReview(){if(!screenshotMode)throw new InvalidOperationException();Review_Click(this,new RoutedEventArgs());}
    internal void SelectSnapshotTab(int index){if(!screenshotMode)throw new InvalidOperationException();Tabs.SelectedIndex=index;}
    void PopulateScreenshotFixture(){
        string[] labels=["Chrome cache","DirectX shader","User temp","Thumbnails","User crash dumps","Edge cache"];
        long[] sizes=[47185920,125829120,3145728,5242880,26214400,73400320];
        string[] samplePaths=[@"C:\Demo\AppData\Local\Google\Chrome\User Data\Default\Cache\cache_01.bin",@"C:\Demo\AppData\Local\D3DSCache\shader_01.bin",@"C:\Demo\AppData\Local\Temp\old.tmp",@"C:\Demo\AppData\Local\Microsoft\Windows\Explorer\thumbcache_32.db",@"C:\Demo\AppData\Local\CrashDumps\demo.dmp",@"C:\Demo\AppData\Local\Microsoft\Edge\User Data\Default\Cache\cache_03.bin"];
        for(int i=0;i<labels.Length;i++){
            var r=new CleanupRule("demo"+i,labels[i],@"C:\Demo",RuleKind.Cache,Description:i==2?"Older than 7 days":"Sample preview only");
            var row=new Candidate{Rule=r,File=new(samplePaths[i],new(1,(ulong)(i+1),sizes[i],0,1)),CanSelect=true,Note=r.Description};
            row.Selected=i is 0 or 1;files.Add(row);
        }
        scanReady=true;CategoryList.ItemsSource=new[]{"All categories"}.Concat(labels).ToArray();CategoryList.SelectedIndex=0;
        FilesGrid.ItemsSource=files;EmptyState.Visibility=Visibility.Collapsed;UpdateSummary();Status.Text="Sample UI · no real scan or deletion";
        ProcessGrid.ItemsSource=new[]{new ProcessRow(1234,"Browser",DateTime.UtcNow,"",12.5,524288000,20480,true),new ProcessRow(4321,"Editor",DateTime.UtcNow,"",3.1,310378496,4096,true),new ProcessRow(999,"Windows process",DateTime.UtcNow,"",0.7,83886080,0,false)};
        StartupGrid.ItemsSource=new[]{new StartupEntry("Example desktop app","User Run","Enabled",true),new StartupEntry("Windows service","Machine Run 64-bit","Enabled",false),new StartupEntry("Previously disabled user app","User Run backup","Disabled",true)};
        LogText.Text="[DEMO] Sample layout only; no real files or commands accessed.\r\n[DEMO] Preview ready. No files deleted.";
    }
    StateStore RequireState()=>state??throw new IOException("Local rollback journal unavailable.");
    void SaveReport(bool announce){if(state==null)return;string text;lock(logText)text=logText.ToString();string path=state.SaveLog(text);if(announce){Log("Saved: "+path);Status.Text="Saved report: "+path;}}
    void Save_Click(object sender,RoutedEventArgs e){try{Disk("Current free disk space");SaveReport(true);}catch(Exception ex){Log(ex.Message);MessageBox.Show(this,ex.Message);}}
    void LogFolder_Click(object sender,RoutedEventArgs e){if(state!=null)OpenLocal(state.Root);}
}
