using System.ComponentModel;
using System.Runtime.CompilerServices;
namespace WinMaintain.Core;

public enum RuleKind { Cache, Temp, Thumbnails, Dump, ExactFile, PreviewOnly }
public sealed record CleanupRule(string Id, string Category, string Root, RuleKind Kind, bool Admin = false, bool Optional = false, string? ExactName = null, string Description = "");
public readonly record struct FileStamp(ulong Volume, ulong Id, long Size, long WriteTime, uint Links);
public sealed record FileSnapshot(string Path, FileStamp Stamp);
public sealed class Candidate : INotifyPropertyChanged {
    public required CleanupRule Rule { get; init; }
    public required FileSnapshot File { get; init; }
    public string Category => Rule.Category;
    public string Path => File.Path;
    public long Bytes => File.Stamp.Size;
    public string Size => Format.Bytes(Bytes);
    public bool CanSelect { get; init; }
    public string Note { get; init; } = "";
    bool selected;
    public bool Selected { get => selected; set { var next=value && CanSelect; if (selected==next) return; selected=next; PropertyChanged?.Invoke(this,new(nameof(Selected))); } }
    public event PropertyChangedEventHandler? PropertyChanged;
}
public static class Format {
    public static string Bytes(long n) { double x=n; string[] units=["B","KiB","MiB","GiB","TiB"]; int i=0; while(Math.Abs(x)>=1024 && i<units.Length-1){x/=1024;i++;}return $"{x:0.##} {units[i]}"; }
}
public interface ISafeFileSystem {
    // Guard prevents replacement of every component while the caller enumerates the directory.
    IDisposable OpenDirectory(string fullPath);
    FileSnapshot Inspect(string fullPath);
    void DeleteVerified(FileSnapshot expected);
}
public sealed class PathPolicy {
    readonly string[] blocked;
    public PathPolicy(IEnumerable<string> roots) {
        // Fail closed rather than silently ignoring a protected path which cannot be normalized.
        blocked=roots.Where(x=>!string.IsNullOrWhiteSpace(x)).Select(Normalize).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
    }
    public static string Normalize(string path) {
        if (string.IsNullOrWhiteSpace(path) || !System.IO.Path.IsPathFullyQualified(path))
            throw new IOException("Not an absolute local path.");
        if (OperatingSystem.IsWindows()) {
            if (path.StartsWith(@"\\") || path.StartsWith("//") || path.Length<3 || path[1]!=':' || !char.IsAsciiLetter(path[0]))
                throw new IOException("Only local drive paths are allowed.");
            if (path[2..].Contains(':')) throw new IOException("Alternate data streams are not allowed.");
            foreach(var part in path[3..].Split(['\\','/'],StringSplitOptions.RemoveEmptyEntries))
                if(part is "." or ".." || part.EndsWith(' ') || part.EndsWith('.') || part.IndexOfAny(['*','?','"','<','>','|'])>=0)
                    throw new IOException("Unsafe Windows path component.");
        } else if (path.Split('/').Any(s=>s is "." or "..")) throw new IOException("Traversal component.");
        return System.IO.Path.TrimEndingDirectorySeparator(System.IO.Path.GetFullPath(path));
    }
    public static bool Inside(string root,string path,bool allowEqual=false) {
        var cmp=OperatingSystem.IsWindows()?StringComparison.OrdinalIgnoreCase:StringComparison.Ordinal;
        return (allowEqual && path.Equals(root,cmp)) || path.StartsWith(System.IO.Path.EndsInDirectorySeparator(root)?root:root+System.IO.Path.DirectorySeparatorChar,cmp);
    }
    public bool Protected(string path) => blocked.Any(r=>Inside(r,path,true));
    public bool DirectoryAllowed(CleanupRule rule,string path) {
        try { var r=Normalize(rule.Root);var p=Normalize(path);return !string.Equals(r,System.IO.Path.GetPathRoot(r),StringComparison.OrdinalIgnoreCase)&&!Protected(r)&&!Protected(p)&&Inside(r,p,true); } catch {return false;}
    }
    public bool FileAllowed(CleanupRule rule,FileSnapshot item,DateTime utcNow,bool forDelete) {
        try {
            var p=Normalize(item.Path);var root=Normalize(rule.Root);
            if(!DirectoryAllowed(rule,root)||Protected(p)||!Inside(root,p)||item.Stamp.Links!=1||item.Stamp.Size<0) return false;
            if(rule.Kind==RuleKind.PreviewOnly) return !forDelete;
            string name=System.IO.Path.GetFileName(p), ext=System.IO.Path.GetExtension(name);
            bool direct=string.Equals(System.IO.Path.GetDirectoryName(p),root,OperatingSystem.IsWindows()?StringComparison.OrdinalIgnoreCase:StringComparison.Ordinal);
            if(rule.Kind==RuleKind.Temp) {
                // Generic TEMP does not prove file ownership. Never descend; unknown and recovery data stay untouched.
                if(!direct || !(ext.Equals(".tmp",StringComparison.OrdinalIgnoreCase)||ext.Equals(".temp",StringComparison.OrdinalIgnoreCase))) return false;
                if(new[]{"recover","autosave","backup","restore","draft","unsaved"}.Any(s=>name.Contains(s,StringComparison.OrdinalIgnoreCase))) return false;
                if(DateTime.FromFileTimeUtc(item.Stamp.WriteTime)>utcNow.AddDays(-7)) return false;
            }
            if(rule.Kind==RuleKind.Thumbnails && (!direct||!name.StartsWith("thumbcache_",StringComparison.OrdinalIgnoreCase)||!ext.Equals(".db",StringComparison.OrdinalIgnoreCase)))return false;
            if(rule.Kind==RuleKind.Dump && (!direct||!ext.Equals(".dmp",StringComparison.OrdinalIgnoreCase)))return false;
            if(rule.Kind==RuleKind.ExactFile && (!direct||!name.Equals(rule.ExactName,StringComparison.OrdinalIgnoreCase)))return false;
            return true;
        } catch {return false;}
    }
}
public sealed record CleanupResult(int Removed,long LogicalBytes,int Skipped,int NotAttempted) {
    public int Total => Removed+Skipped+NotAttempted;
}
public sealed class CleanupPlan {
    readonly Candidate[] selected;
    public IReadOnlyList<Candidate> Items=>Array.AsReadOnly(selected.Select(Copy).ToArray());
    public int Count=>selected.Length;
    public long LogicalBytes=>selected.Sum(x=>x.Bytes);
    public CleanupPlan(IEnumerable<Candidate> rows,bool optional) {
        selected=rows.Where(x=>x.Selected&&x.CanSelect&&(!x.Rule.Optional||optional)).Select(Copy).ToArray();
    }
    static Candidate Copy(Candidate x) {
        var copy=new Candidate{Rule=x.Rule,File=x.File,CanSelect=x.CanSelect,Note=x.Note};copy.Selected=true;return copy;
    }
    public bool Matches(IEnumerable<Candidate> rows,bool optional) {
        var now=rows.Where(x=>x.Selected&&x.CanSelect&&(!x.Rule.Optional||optional)).Select(x=>(x.Rule,x.File)).ToArray();
        return selected.Select(x=>(x.Rule,x.File)).SequenceEqual(now);
    }
}
public sealed class Cleaner(PathPolicy policy,ISafeFileSystem fs) {
    public IReadOnlyList<Candidate> Scan(IEnumerable<CleanupRule> rules,bool admin,bool optional, CancellationToken token,Action<string> log,Action<int>? progress=null){
        List<Candidate> result=[]; HashSet<string> seen=new(OperatingSystem.IsWindows()?StringComparer.OrdinalIgnoreCase:StringComparer.Ordinal);
        foreach(var rule in rules){
            token.ThrowIfCancellationRequested();
            if(rule.Optional&&!optional)continue;
            if(!policy.DirectoryAllowed(rule,rule.Root)){log($"Skipped unsafe root: {rule.Category}");continue;}
            if(!Directory.Exists(rule.Root)){continue;}
            // Stack is bounded by explicit directories; holds verified directory handles during enumeration.
            Stack<string> dirs=new();dirs.Push(rule.Root);
            while(dirs.TryPop(out var dir)){
                token.ThrowIfCancellationRequested();
                try {
                    if(!policy.DirectoryAllowed(rule,dir))continue;
                    using var guard=fs.OpenDirectory(dir);
                    foreach(var entry in Directory.EnumerateFileSystemEntries(dir)){
                        token.ThrowIfCancellationRequested();
                        try {
                            var attr=File.GetAttributes(entry);
                            if((attr & FileAttributes.ReparsePoint)!=0){log($"Skipped link: {rule.Category}");continue;}
                            if((attr & FileAttributes.Directory)!=0){
                                if(rule.Kind is RuleKind.Cache or RuleKind.PreviewOnly && policy.DirectoryAllowed(rule,entry)) dirs.Push(entry);
                                continue;
                            }
                            var item=fs.Inspect(entry);
                            if(!policy.FileAllowed(rule,item,DateTime.UtcNow,false)||!seen.Add(item.Path))continue;
                            var eligible=policy.FileAllowed(rule,item,DateTime.UtcNow,true)&&(!rule.Admin||admin);
                            result.Add(new Candidate{Rule=rule,File=item,CanSelect=eligible,Note=rule.Kind==RuleKind.PreviewOnly?"Preview only; use Windows cleanup":rule.Admin&&!admin?"Administrator required":rule.Description});
                            if(result.Count%100==0)progress?.Invoke(result.Count);
                            if(result.Count>=100000){log("Preview limit reached (100,000 entries). Only displayed items are eligible; narrow scope or rescan after cleaning.");return result;}
                        } catch(Exception ex) when(ex is IOException or UnauthorizedAccessException or ArgumentException){log($"Skipped unavailable item in {rule.Category}: {ex.Message}");}
                    }
                } catch(Exception ex) when(ex is IOException or UnauthorizedAccessException or ArgumentException){log($"Skipped {rule.Category}: {ex.Message}");}
            }
        }
        progress?.Invoke(result.Count);return result;
    }
    // UI must pass a frozen snapshot of explicitly selected, previously-previewed rows.
    public CleanupResult Clean(IEnumerable<Candidate> selected,IReadOnlyCollection<CleanupRule> currentRules,bool admin,CancellationToken token,Action<string> log,Action<int>? progress=null,Func<Candidate,bool>? beforeDelete=null) {
        var work=selected.ToArray();
        int removed=0,skipped=0,done=0;long bytes=0;
        foreach(var c in work){
            if(token.IsCancellationRequested)break;
            try {
                if(!c.Selected||!c.CanSelect||!currentRules.Contains(c.Rule)||c.Rule.Admin&&!admin||!policy.FileAllowed(c.Rule,c.File,DateTime.UtcNow,true))
                    throw new IOException("No longer allowed; rescan required.");
                if(beforeDelete!=null&&!beforeDelete(c))throw new IOException("Application running or operation no longer safe.");
                // Native implementation opens exact file with DELETE access and checks identity under locked parent handles.
                fs.DeleteVerified(c.File);removed++;bytes+=c.Bytes;log($"Deleted {c.Category}: {c.Path} ({Format.Bytes(c.Bytes)})");
            } catch(Exception ex) when(ex is IOException or UnauthorizedAccessException or ArgumentException){skipped++;log($"Skipped {c.Category}: {c.Path}: {ex.Message}");}
            progress?.Invoke(++done);
        }
        return new(removed,bytes,skipped,work.Length-done);
    }
}
