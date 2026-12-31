using Microsoft.Win32.SafeHandles;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using WinMaintain.Core;
namespace WinMaintain.Windows;

public sealed class SafeWindowsFiles : ISafeFileSystem {
    const uint ReadAttrs=0x80, DeleteAccess=0x10000, ShareRead=1, ShareWrite=2, ShareDelete=4;
    const uint OpenExisting=3, BackupSemantics=0x02000000, OpenReparsePoint=0x00200000;
    const uint DirectoryAttr=0x10, Reparse=0x400, Device=0x40, Offline=0x1000, ReadOnly=1;
    [StructLayout(LayoutKind.Sequential)] struct FileInfoNative { public uint Attributes,CreationLow,CreationHigh,AccessLow,AccessHigh,WriteLow,WriteHigh,Volume,SizeHigh,SizeLow,Links,IndexHigh,IndexLow; }
    [StructLayout(LayoutKind.Sequential)] struct Disposition { public byte DeleteFile; }
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFileW(string fileName,uint access,uint share,IntPtr security,uint creation,uint flags,IntPtr template);
    [DllImport("kernel32.dll",SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetFileInformationByHandle(SafeFileHandle h,out FileInfoNative info);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern uint GetFinalPathNameByHandleW(SafeFileHandle h,StringBuilder path,uint size,uint flags);
    [DllImport("kernel32.dll",SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool SetFileInformationByHandle(SafeFileHandle h,int fileInformationClass,ref Disposition info,uint size);
    static IOException Error(string message)=>new($"{message}: {new Win32Exception(Marshal.GetLastWin32Error()).Message}");
    static string Final(SafeFileHandle h) {
        var b=new StringBuilder(32768);uint n=GetFinalPathNameByHandleW(h,b,(uint)b.Capacity,0);
        if(n==0||n>=b.Capacity)throw Error("Cannot verify final path");
        string p=b.ToString(); if(!p.StartsWith(@"\\?\",StringComparison.Ordinal)||p.StartsWith(@"\\?\UNC\",StringComparison.OrdinalIgnoreCase))throw new IOException("Unexpected device path");
        return PathPolicy.Normalize(p[4..]);
    }
    static (SafeFileHandle Handle,FileInfoNative Info) Open(string path,bool dir,bool delete=false) {
        if(!OperatingSystem.IsWindows())throw new PlatformNotSupportedException("Windows required.");
        path=PathPolicy.Normalize(path);
        var drive=new DriveInfo(Path.GetPathRoot(path)!);
        if(drive.DriveType!=DriveType.Fixed&&drive.DriveType!=DriveType.CDRom)throw new IOException("Unsupported drive type");
        if(delete&&(drive.DriveType!=DriveType.Fixed||!drive.DriveFormat.Equals("NTFS",StringComparison.OrdinalIgnoreCase)))throw new IOException("Deletion supported only on local fixed NTFS");
        // OPEN_REPARSE_POINT checks the object itself, not its target. Holding all ancestors forbids rename/junction swaps before deletion.
        var h=CreateFileW(@"\\?\"+path,ReadAttrs|(delete?DeleteAccess:0),dir?ShareRead|ShareWrite:delete?0:ShareRead|ShareWrite|ShareDelete,IntPtr.Zero,OpenExisting,BackupSemantics|OpenReparsePoint,IntPtr.Zero);
        if(h.IsInvalid){h.Dispose();throw Error("Cannot open safely (busy, missing or denied)");}
        try {
            if(!GetFileInformationByHandle(h,out var info))throw Error("Cannot inspect file identity");
            if((info.Attributes&(Reparse|Device|Offline))!=0||((info.Attributes&DirectoryAttr)!=0)!=dir)throw new IOException("Link, offline, special or unexpected object");
            if(!Final(h).Equals(path,StringComparison.OrdinalIgnoreCase))throw new IOException("Canonical path changed or aliased");
            if(!dir&&(info.Links!=1||delete&&(info.Attributes&ReadOnly)!=0))throw new IOException("Hard-linked or read-only file");
            return(h,info);
        }catch{h.Dispose();throw;}
    }
    sealed class Guard(List<SafeFileHandle> handles):IDisposable { public void Dispose(){for(int i=handles.Count-1;i>=0;i--)handles[i].Dispose();} }
    public IDisposable OpenDirectory(string fullPath) {
        string path=PathPolicy.Normalize(fullPath);var root=Path.GetPathRoot(path)??throw new IOException("No drive root");
        var handles=new List<SafeFileHandle>();
        try{
            handles.Add(Open(root,true).Handle);string current=root;
            foreach(var part in path[root.Length..].Split(Path.DirectorySeparatorChar,StringSplitOptions.RemoveEmptyEntries)){
                current=Path.Combine(current,part);handles.Add(Open(current,true).Handle);
            }
            return new Guard(handles);
        }catch{new Guard(handles).Dispose();throw;}
    }
    static FileStamp Stamp(FileInfoNative i)=>new(i.Volume,((ulong)i.IndexHigh<<32)|i.IndexLow,((long)i.SizeHigh<<32)|i.SizeLow,((long)i.WriteHigh<<32)|i.WriteLow,i.Links);
    public FileSnapshot Inspect(string fullPath) {
        string p=PathPolicy.Normalize(fullPath);using var parent=OpenDirectory(Path.GetDirectoryName(p)??throw new IOException("Not a file"));
        var (h,i)=Open(p,false);using(h){return new(p,Stamp(i));}
    }
    public void DeleteVerified(FileSnapshot expected) {
        string p=PathPolicy.Normalize(expected.Path);
        using var parents=OpenDirectory(Path.GetDirectoryName(p)??throw new IOException("Not a file"));
        var (h,i)=Open(p,false,true);using(h){
            if(Stamp(i)!=expected.Stamp)throw new IOException("File changed since preview");
            Disposition d=new(){DeleteFile=1};
            if(!SetFileInformationByHandle(h,4,ref d,1))throw Error("Delete failed");
        }
    }
}
