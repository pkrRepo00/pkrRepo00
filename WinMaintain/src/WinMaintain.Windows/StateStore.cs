using System.Text.Json;
using WinMaintain.Core;
namespace WinMaintain.Windows;
public sealed class StateStore {
    readonly string root;
    readonly SafeWindowsFiles safe=new();
    public StateStore(WindowsPaths paths){root=PathPolicy.Normalize(paths.State);using var p=safe.OpenDirectory(Path.GetDirectoryName(root)!);Directory.CreateDirectory(root);using var g=safe.OpenDirectory(root);}
    public string Root=>root;
    string PathFor(string name){
        if(name.Length>150||!System.Text.RegularExpressions.Regex.IsMatch(name,@"^[A-Za-z0-9_.-]+$")||name is "." or "..")throw new IOException("Invalid state filename");
        return Path.Combine(root,name);
    }
    public T? Get<T>(string name){
        using var g=safe.OpenDirectory(root);string p=PathFor(name);
        if(!File.Exists(p))return default;_ = safe.Inspect(p);
        // No arbitrary paths are accepted. All persisted values are revalidated before use.
        using var f=new FileStream(p,FileMode.Open,FileAccess.Read,FileShare.Read);return JsonSerializer.Deserialize<T>(f);
    }
    public void Put<T>(string name,T data){
        using var g=safe.OpenDirectory(root);string p=PathFor(name);if(File.Exists(p))_ =safe.Inspect(p);
        string tmp=PathFor(Guid.NewGuid().ToString("N")+".tmp");
        using(var f=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){JsonSerializer.Serialize(f,data);f.Flush(true);}
        File.Move(tmp,p,true);
    }
    public string SaveLog(string text){
        using var g=safe.OpenDirectory(root);
        string p=PathFor("report-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+"-"+Guid.NewGuid().ToString("N")[..8]+".txt");
        using(var f=new FileStream(p,FileMode.CreateNew,FileAccess.Write,FileShare.Read))using(var w=new StreamWriter(f)){w.Write(text);}
        return p;
    }
}
