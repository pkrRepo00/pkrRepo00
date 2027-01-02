using System.Diagnostics;
using System.Text.RegularExpressions;
using System.Security.Principal;
using System.Text.Json;
using WinMaintain.Core;
namespace WinMaintain.Windows;
public sealed record CommandResult(int ExitCode,string Output);
public static class Commands {
    public static bool Elevated => OperatingSystem.IsWindows()&&new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator);
    public static void DemandAdmin(){if(!Elevated)throw new UnauthorizedAccessException("Use Administrator tools and confirm the action there.");}
    public static async Task<CommandResult> Run(string program,IEnumerable<string> args){
        // Only fixed OS binaries, absolute System32 path, no shell or PATH search.
        if(!new[]{"ipconfig.exe","sfc.exe","dism.exe","defrag.exe","powercfg.exe","WindowsPowerShell\\v1.0\\powershell.exe"}.Contains(program,StringComparer.OrdinalIgnoreCase))throw new ArgumentException("Command not allowed");
        var path=Path.Combine(Environment.SystemDirectory,program);
        var start=new ProcessStartInfo(path){UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true,WorkingDirectory=Environment.SystemDirectory};
        // Disallow user-controlled PATH and PowerShell module search during elevated native tools.
        start.Environment["PATH"]=Environment.SystemDirectory+";"+Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        if(program.EndsWith("powershell.exe",StringComparison.OrdinalIgnoreCase))
            start.Environment["PSModulePath"]=Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\Modules");
        foreach(var a in args)start.ArgumentList.Add(a);
        using var p=Process.Start(start)??throw new IOException("Windows command could not start");
        var output=p.StandardOutput.ReadToEndAsync();var error=p.StandardError.ReadToEndAsync();
        await p.WaitForExitAsync();return new(p.ExitCode,(await output)+"\n"+(await error));
    }
    public static Task<CommandResult> PowerShell(string fixedScript)=>Run(@"WindowsPowerShell\v1.0\powershell.exe",["-NoLogo","-NoProfile","-NonInteractive","-Command",fixedScript]);
    public static string RequireSuccess(CommandResult r,string action){if(r.ExitCode!=0)throw new IOException($"{action} failed (exit {r.ExitCode}): {r.Output.Trim()}");return r.Output.Trim();}
}
public sealed class RestoreGate {
    string? verified;
    DateTime expires;
    public async Task Ensure(Action<string> log) {
        Commands.DemandAdmin();
        // Reuse ONLY a restore point created by this exact session for at most one hour. No frequency-policy changes.
        if(verified!=null&&DateTime.UtcNow<expires){
            var check=await Commands.PowerShell($"$ErrorActionPreference='Stop'; $p=@(Get-ComputerRestorePoint | Where-Object Description -eq '{verified}'); if($p.Count -ne 1){{throw 'Restore point missing'}}; $p[0].SequenceNumber");
            if(check.ExitCode==0&&Regex.IsMatch(check.Output.Trim(),@"^\d+$"))return;
            verified=null;log("Previously verified restore point no longer available; attempting fresh verification.");
        }
        string marker="WinMaintain-"+Guid.NewGuid().ToString("N");
        var r=await Commands.PowerShell($"$ErrorActionPreference='Stop'; Checkpoint-Computer -Description '{marker}' -RestorePointType MODIFY_SETTINGS; $p=Get-ComputerRestorePoint | Where-Object Description -eq '{marker}'; if(-not $p){{throw 'Restore point not found after creation'}}; $p.SequenceNumber");
        if(r.ExitCode!=0||!Regex.IsMatch(r.Output.Trim(),@"^\d+$")){
            log("Restore point failed. System change blocked. "+r.Output.Trim());throw new IOException("Restore point creation/verification failed. Enable System Protection or wait for Windows restore-point quota.");
        }
        verified=marker;expires=DateTime.UtcNow.AddHours(1);log("Restore point verified: "+marker);
    }
}
public record DeliveryJob(string Id,long Bytes,string Status) {public string Size=>Format.Bytes(Bytes);}
public static class Delivery {
    public static async Task<IReadOnlyList<DeliveryJob>> Query(){
        Commands.DemandAdmin();
        string script="$ErrorActionPreference='Stop'; @(Get-DeliveryOptimizationStatus | Where-Object { $_.Status -eq 'Caching' -and $_.FileId -and $_.FileSize -gt 0 } | ForEach-Object { [pscustomobject]@{Id=[string]$_.FileId;Bytes=[long]$_.FileSize;Status=[string]$_.Status} }) | ConvertTo-Json -Depth 2 -Compress";
        var outp=Commands.RequireSuccess(await Commands.PowerShell(script),"Delivery Optimization scan");
        if(string.IsNullOrWhiteSpace(outp))return [];
        using var d=JsonDocument.Parse(outp);var entries=d.RootElement.ValueKind==JsonValueKind.Array?d.RootElement.EnumerateArray().ToArray():new[]{d.RootElement};
        return entries.Select(e=>new DeliveryJob(e.GetProperty("Id").GetString()??"",e.GetProperty("Bytes").GetInt64(),e.GetProperty("Status").GetString()??"")).Where(x=>Valid(x.Id)).ToArray();
    }
    static bool Valid(string id)=>Regex.IsMatch(id,@"^[a-zA-Z0-9-]{1,128}$");
    public static async Task Clean(DeliveryJob job,RestoreGate restore,Action<string> log){
        if(!Valid(job.Id))throw new IOException("Invalid cache ID");
        await restore.Ensure(log);
        if(!(await Query()).Contains(job))throw new IOException("Delivery cache entry changed; refresh.");
        // Only this ID and unpinned files; never IncludePinnedFiles or a bulk command.
        var r=await Commands.PowerShell($"$ErrorActionPreference='Stop'; Delete-DeliveryOptimizationCache -FileId '{job.Id}' -Confirm:$false");
        log("Delivery Optimization: "+Commands.RequireSuccess(r,"Delivery Optimization cleanup"));
    }
}
public record PowerScheme(string Id,string Name){public string Label=>$"{Name} ({Id})";}
public static class PowerPlans {
    static readonly Regex GuidRx=new(@"[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}");
    public static async Task<IReadOnlyList<PowerScheme>> List(){
        string s=Commands.RequireSuccess(await Commands.Run("powercfg.exe",["/list"]),"Power plan list");
        return s.Split('\n').Select(l=>(l,m:GuidRx.Match(l))).Where(x=>x.m.Success).Select(x=>new PowerScheme(x.m.Value,x.l[(x.m.Index+x.m.Length)..].Trim())).ToArray();
    }
    public static async Task<string> Active(){var s=Commands.RequireSuccess(await Commands.Run("powercfg.exe",["/getactivescheme"]),"Read active power plan");var m=GuidRx.Match(s);return m.Success?m.Value:throw new IOException("Could not read power scheme");}
    public static async Task Set(string target){
        if(!Guid.TryParse(target,out var g)||!(await List()).Any(x=>Guid.Parse(x.Id)==g))throw new IOException("Target is not an existing power plan.");
        Commands.RequireSuccess(await Commands.Run("powercfg.exe",["/setactive",g.ToString()]),"Set power plan");
        if(!Guid.Parse(await Active()).Equals(g))throw new IOException("Power plan did not change");
    }
}
public record DriveMedia(string Letter,string Type,string Identity="") {public string Label=>$"{Letter}:  {Type}";}
public static class DriveTools {
    static bool Letter(string l)=>l.Length==1&&char.IsAsciiLetterUpper(l[0]);
    public static async Task<DriveMedia> Detect(string l){
        if(!Letter(l)||new DriveInfo(l+":\\").DriveType!=DriveType.Fixed)return new(l,"Unknown");
        // Only a one-to-one local physical disk match by nonempty serial; uncertain RAID, virtual, USB or Storage Spaces are skipped.
        string ps=$"$ErrorActionPreference='Stop'; $p=@(Get-Partition -DriveLetter '{l}'); if($p.Count -ne 1){{throw 'Ambiguous partition'}}; $d=$p[0] | Get-Disk; if([string]$d.BusType -notin @('SATA','ATA','NVMe','SAS')){{'Unknown';exit}}; if([string]::IsNullOrWhiteSpace($d.SerialNumber) -or [string]::IsNullOrWhiteSpace($d.UniqueId)){{'Unknown';exit}}; $m=@(Get-PhysicalDisk | Where-Object {{$_.SerialNumber -and $_.SerialNumber.Trim() -eq $d.SerialNumber.Trim()}}); if($m.Count -ne 1){{'Unknown';exit}}; if([string]$m[0].MediaType -in @('SSD','HDD')){{$key=[string]$d.UniqueId+'|'+[string]$d.SerialNumber+'|'+[string]$p[0].Offset+'|'+[string]$p[0].Size; $sha=[System.Security.Cryptography.SHA256]::Create(); try{{$fingerprint=[BitConverter]::ToString($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($key))).Replace('-',''); ([string]$m[0].MediaType)+'|'+$fingerprint}}finally{{$sha.Dispose()}}}}else{{'Unknown'}}";
        var r=await Commands.PowerShell(ps);
        var parts=r.Output.Trim().Split('|');
        return r.ExitCode==0&&parts.Length==2&&(parts[0] is "SSD" or "HDD")&&Regex.IsMatch(parts[1],@"^[A-F0-9]{64}$")?new(l,parts[0],parts[1]):new(l,"Unknown");
    }
    public static async Task<string> Optimize(DriveMedia preview,RestoreGate restore,Action<string> log){
        Commands.DemandAdmin();var d=await Detect(preview.Letter);if(d!=preview||d.Type=="Unknown"||string.IsNullOrWhiteSpace(d.Identity))throw new IOException("Drive media unknown/changed. No optimization.");
        await restore.Ensure(log);d=await Detect(d.Letter);if(d!=preview)throw new IOException("Drive media changed.");
        return Commands.RequireSuccess(await Commands.Run("defrag.exe",[d.Letter+":",d.Type=="SSD"?"/L":"/D","/U","/V"]),d.Type=="SSD"?"TRIM":"HDD defrag");
    }
}
