using System.Runtime.InteropServices;
using WinMaintain.Core;
namespace WinMaintain.Windows;
public sealed record RecycleSummary(string Drive,long Bytes,long Count){public string Size=>Format.Bytes(Bytes);public string Label=>$"{Drive}  {Count} items  {Size}";}
public static class Recycle {
    [StructLayout(LayoutKind.Sequential)] struct Info{public uint Size;public long Bytes,Count;}
    [DllImport("shell32.dll",CharSet=CharSet.Unicode)] static extern int SHQueryRecycleBinW(string root,ref Info info);
    [DllImport("shell32.dll",CharSet=CharSet.Unicode)] static extern int SHEmptyRecycleBinW(IntPtr owner,string root,uint flags);
    public static RecycleSummary? Query(string drive){
        if(drive.Length!=3||!char.IsAsciiLetter(drive[0])||drive[1]!=':'||drive[2]!='\\'||new DriveInfo(drive).DriveType!=DriveType.Fixed)return null;
        Info i=new(){Size=(uint)Marshal.SizeOf<Info>()};
        int hr=SHQueryRecycleBinW(drive,ref i);
        return hr>=0&&i.Bytes>=0&&i.Count>=0?new(drive,i.Bytes,i.Count):null;
    }
    public static void Empty(RecycleSummary preview,IntPtr owner){
        if(Commands.Elevated)throw new IOException("Recycle Bin is available only in normal user mode.");
        if(Query(preview.Drive)!=preview||preview.Count==0)throw new IOException("Recycle Bin changed; rescan before emptying.");
        // Uses Windows' own second confirmation. No raw $Recycle.Bin traversal.
        int hr=SHEmptyRecycleBinW(owner,preview.Drive,0);if(hr<0)Marshal.ThrowExceptionForHR(hr);
    }
}
