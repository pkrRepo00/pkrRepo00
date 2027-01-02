using System.Runtime.InteropServices;
using WinMaintain.Core;
using WinMaintain.Windows;

var root=Path.Combine(Path.GetTempPath(),"WinMaintain-DUMMY-"+Guid.NewGuid().ToString("N"));
var allowed=Path.Combine(root,"Cache");var outside=Path.Combine(root,"Cache-other");var personal=Path.Combine(allowed,"Documents");
Directory.CreateDirectory(allowed);Directory.CreateDirectory(outside);Directory.CreateDirectory(personal);
var sentinel=Path.Combine(outside,"personal.txt");var nested=Path.Combine(personal,"private.txt");File.WriteAllText(sentinel,"KEEP");File.WriteAllText(nested,"KEEP");
var policy=new PathPolicy([personal]);
var rule=new CleanupRule("cache","Dummy cache",allowed,RuleKind.Cache);
ISafeFileSystem fs=OperatingSystem.IsWindows()?new SafeWindowsFiles():new DummyFiles();
var cleaner=new Cleaner(policy,fs);
int n=0;
void Check(bool b,string label){if(!b)throw new Exception("FAILED: "+label);Console.WriteLine("PASS: "+label);n++;}
Candidate Row(FileSnapshot f,CleanupRule? r=null,bool select=true){var c=new Candidate{File=f,Rule=r??rule,CanSelect=true};c.Selected=select;return c;}
FileSnapshot FileRow(string p){File.WriteAllText(p,"dummy");return fs.Inspect(p);}
var notes=new List<string>();
try{
 var inside=Path.Combine(allowed,"ok.bin");var stamp=FileRow(inside);
 var scan=cleaner.Scan([rule],false,false,CancellationToken.None,notes.Add);
 Check(scan.Any(c=>c.Path==inside)&&scan.All(c=>!c.Selected),"preview is read-only and not selected by default");
 Check(scan.All(x=>x.Path!=sentinel&&x.Path!=nested)&&File.Exists(inside),"sibling and protected nested directory excluded");
 var forged=Row(fs.Inspect(sentinel));var forged2=Row(fs.Inspect(nested));
 var stats=cleaner.Clean([forged,forged2],[rule],false,CancellationToken.None,notes.Add);
 Check(stats.Removed==0&&File.ReadAllText(sentinel)=="KEEP"&&File.ReadAllText(nested)=="KEEP","forged candidates outside allowlist or protected path cannot delete");
 var otherRule=new CleanupRule("fake","Forged rule",outside,RuleKind.Cache);
 Check(cleaner.Clean([Row(fs.Inspect(sentinel),otherRule)],[rule],false,CancellationToken.None,notes.Add).Removed==0&&File.Exists(sentinel),"unregistered allowlist rule denied");
 var source=Row(stamp); var plan=new CleanupPlan([source],false);
 Check(plan.Count==1&&plan.Matches([source],false)&&plan.LogicalBytes==stamp.Stamp.Size,"review freezes exact selected items");
 plan.Items[0].Selected=false;
 Check(plan.Items[0].Selected,"external review display cannot mutate frozen plan");
 source.Selected=false;
 Check(!plan.Matches([source],false)&&plan.Items[0].Selected,"changed selection invalidates review without mutating frozen snapshot");
 var optionalSelection=Row(stamp,rule with{Optional=true});
 Check(new CleanupPlan([optionalSelection],false).Count==0,"disabled optional caches cannot enter frozen plan");
 Check(!policy.DirectoryAllowed(rule with{Root=Path.GetPathRoot(allowed)!},allowed),"entire drive root denied");
 using(var partial=new CancellationTokenSource()){
   var p1=FileRow(Path.Combine(allowed,"partial1.bin"));var p2=FileRow(Path.Combine(allowed,"partial2.bin"));
   var result=cleaner.Clean([Row(p1),Row(p2)],[rule],false,partial.Token,notes.Add,_=>partial.Cancel());
   Check(result.Removed==1&&result.Skipped==0&&result.NotAttempted==1&&result.Total==2&&File.Exists(p2.Path),"cancellation reports not-attempted files accurately");
 }
 var guardedResult=cleaner.Clean([Row(stamp)],[rule],false,CancellationToken.None,notes.Add,beforeDelete:_=>false);
 Check(guardedResult.Skipped==1&&guardedResult.Removed==0&&File.Exists(inside),"pre-delete runtime guard prevents deletion");
 var noSelection=Row(stamp,select:false);
 Check(cleaner.Clean([noSelection],[rule],false,CancellationToken.None,notes.Add).Removed==0&&File.Exists(inside),"unselected file cannot delete");
 using(var cancel=new CancellationTokenSource()){cancel.Cancel();Check(cleaner.Clean([Row(stamp)],[rule],false,cancel.Token,notes.Add).Removed==0&&File.Exists(inside),"cancelled cleanup never deletes");}
 var adminRule=rule with{Admin=true};
 Check(cleaner.Clean([Row(stamp,adminRule)],[adminRule],false,CancellationToken.None,notes.Add).Removed==0&&File.Exists(inside),"administrator category denied in normal scope");
 var previewOnly=rule with{Kind=RuleKind.PreviewOnly};
 Check(cleaner.Clean([Row(stamp,previewOnly)],[previewOnly],true,CancellationToken.None,notes.Add).Removed==0&&File.Exists(inside),"preview-only Windows update rule not deletable");
 var optionalRule=rule with{Optional=true};Check(cleaner.Scan([optionalRule],false,false,CancellationToken.None,notes.Add).Count==0,"developer caches excluded by default");
 var changed=Path.Combine(allowed,"changed.bin");var snap=FileRow(changed);File.AppendAllText(changed,"changed since preview");
 Check(cleaner.Clean([Row(snap)],[rule],false,CancellationToken.None,notes.Add).Removed==0&&File.Exists(changed),"stale snapshot skipped after change");
 var replaced=Path.Combine(allowed,"replaced.bin");var old=FileRow(replaced);File.Delete(replaced);File.WriteAllText(replaced,"replaced contents");
 Check(cleaner.Clean([Row(old)],[rule],false,CancellationToken.None,notes.Add).Removed==0&&File.Exists(replaced),"replaced file skipped");
 var temp=rule with{Kind=RuleKind.Temp};var newTemp=Path.Combine(allowed,"fresh.tmp");var fresh=FileRow(newTemp);
 Check(!policy.FileAllowed(temp,fresh,DateTime.UtcNow,true),"fresh temporary file excluded");
 var doc=FileRow(Path.Combine(allowed,"important.docx"));Check(!policy.FileAllowed(temp,doc,DateTime.UtcNow,true),"personal file extension excluded from generic temp");
 var recovery=Path.Combine(allowed,"autosave.tmp");File.WriteAllText(recovery,"recovery");File.SetLastWriteTimeUtc(recovery,DateTime.UtcNow.AddDays(-10));
 Check(!policy.FileAllowed(temp,fs.Inspect(recovery),DateTime.UtcNow,true),"recovery file excluded");
 var stale=Path.Combine(allowed,"old.tmp");File.WriteAllText(stale,"old");File.SetLastWriteTimeUtc(stale,DateTime.UtcNow.AddDays(-10));
 Check(policy.FileAllowed(temp,fs.Inspect(stale),DateTime.UtcNow,true),"known stale temporary file eligible");
 var forgedLink=stamp with{Stamp=stamp.Stamp with{Links=2}};
 Check(!policy.FileAllowed(rule,forgedLink,DateTime.UtcNow,true),"multi-link file denied");
 var unsafePath=stamp with{Path=allowed+Path.DirectorySeparatorChar+".."+Path.DirectorySeparatorChar+"Cache-other"+Path.DirectorySeparatorChar+"personal.txt"};
 Check(!policy.FileAllowed(rule,unsafePath,DateTime.UtcNow,true),"traversal path denied");
 var link=Path.Combine(allowed,"linked");
 try{
  if(OperatingSystem.IsWindows()){
   // Junction to another dummy folder; built-in mklink; no real user directories.
   var si=new System.Diagnostics.ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"cmd.exe")){UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true};
   si.ArgumentList.Add("/d");si.ArgumentList.Add("/c");si.ArgumentList.Add("mklink");si.ArgumentList.Add("/J");si.ArgumentList.Add(link);si.ArgumentList.Add(outside);
   using var p=System.Diagnostics.Process.Start(si)!;p.WaitForExit();if(p.ExitCode!=0)throw new IOException("Dummy junction creation failed: "+p.StandardError.ReadToEnd());
  }else Directory.CreateSymbolicLink(link,outside);
  Check(cleaner.Scan([rule],false,false,CancellationToken.None,notes.Add).All(c=>!c.Path.StartsWith(link+Path.DirectorySeparatorChar))&&File.Exists(sentinel),"directory symlink/junction never traversed");
  bool blocked=false;try{fs.Inspect(Path.Combine(link,"personal.txt"));}catch(IOException){blocked=true;}
  Check(blocked&&File.ReadAllText(sentinel)=="KEEP","filesystem guard rejects linked ancestor");
 }finally{if(Directory.Exists(link))Directory.Delete(link);}
 if(OperatingSystem.IsWindows()){
  var same=Path.Combine(allowed,"same.bin");var original=FileRow(same);var moved=Path.Combine(allowed,"old-identity.bin");
  File.Move(same,moved);File.WriteAllText(same,"dummy");File.SetLastWriteTimeUtc(same,DateTime.FromFileTimeUtc(original.Stamp.WriteTime));
  Check(cleaner.Clean([Row(original)],[rule],false,CancellationToken.None,notes.Add).Removed==0&&File.Exists(same),"same-size same-time replacement denied by actual file ID");
  var hard=Path.Combine(allowed,"hardlink.bin");Check(Native.CreateHardLinkW(hard,sentinel,IntPtr.Zero),"dummy hard link created");
  bool blocked=false;try{fs.Inspect(hard);}catch(IOException){blocked=true;}
  Check(blocked&&File.ReadAllText(sentinel)=="KEEP","actual Windows hard link denied");
  File.Delete(hard);
  using(var locked=new FileStream(inside,FileMode.Open,FileAccess.Read,FileShare.Read)){
   Check(cleaner.Clean([Row(stamp)],[rule],false,CancellationToken.None,notes.Add).Removed==0&&File.Exists(inside),"locked file preserved");
  }
  Check(!policy.FileAllowed(rule,stamp with{Path=inside+":stream"},DateTime.UtcNow,true),"alternate data stream denied");
  Check(!policy.FileAllowed(rule,stamp with{Path=@"\\?\C:\Windows\anything.txt"},DateTime.UtcNow,true),"device path denied");
 }
 var done=cleaner.Clean([Row(fs.Inspect(inside))],[rule],false,CancellationToken.None,notes.Add);
 Check(done.Removed==1&&!File.Exists(inside)&&File.ReadAllText(sentinel)=="KEEP"&&File.ReadAllText(nested)=="KEEP","only intended dummy file deleted; outside sentinels unchanged");
 Console.WriteLine($"PASS: {n} assertions; platform {Environment.OSVersion}. Windows-native deletion tests run only on Windows.");
}finally{Directory.Delete(root,true);}

sealed class DummyFiles:ISafeFileSystem {
 sealed class Guard:IDisposable{public void Dispose(){}}
 public IDisposable OpenDirectory(string fullPath){var p=new DirectoryInfo(fullPath);while(p!=null){if((p.Attributes&FileAttributes.ReparsePoint)!=0)throw new IOException("link");p=p.Parent;}return new Guard();}
 public FileSnapshot Inspect(string fullPath){var p=PathPolicy.Normalize(fullPath);using var g=OpenDirectory(Path.GetDirectoryName(p)!);var f=new FileInfo(p);if((f.Attributes&FileAttributes.ReparsePoint)!=0)throw new IOException("link");return new(p,new(1,1,f.Length,f.LastWriteTimeUtc.ToFileTimeUtc(),1));}
 public void DeleteVerified(FileSnapshot expected){if(Inspect(expected.Path)!=expected)throw new IOException("changed");File.Delete(expected.Path);}
}
static class Native {
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]public static extern bool CreateHardLinkW(string newFile,string existing,IntPtr reserved);
}
