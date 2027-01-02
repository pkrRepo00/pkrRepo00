using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using WinMaintain.App;

internal static class Program {
    [STAThread]
    static int Main(string[] args) {
        if(args.Length!=1)return 2;
        var output=Path.GetFullPath(args[0]);Directory.CreateDirectory(output);
        var app=new App();app.InitializeComponent();app.ShutdownMode=ShutdownMode.OnExplicitShutdown;
        var window=new MainWindow(true);window.Show();
        try {
            CheckPathInspection(window);Capture(window,output,"cleanup.png");
            if(window.FindName("ReviewButton") is not Button b||!b.IsEnabled)throw new InvalidOperationException("Review action should be enabled for synthetic selected files.");
            window.PrepareSnapshotReview();
            if(window.FindName("CleanButton") is not Button clean||clean.Visibility!=Visibility.Visible)throw new InvalidOperationException("Deletion action must appear only in review mode.");
            if(window.FindName("ReviewButton") is not Button review||review.Visibility!=Visibility.Collapsed)throw new InvalidOperationException("Review action must hide on confirmed-plan screen.");
            CheckPathInspection(window);Capture(window,output,"review.png");
            window.SelectSnapshotTab(1);CheckProcessActions(window);Capture(window,output,"processes.png");
            window.SelectSnapshotTab(2);CheckStartupActions(window);Capture(window,output,"startup.png");
            window.SelectSnapshotTab(3);CheckSystemActions(window);Capture(window,output,"system-tools.png");
            window.SelectSnapshotTab(0);CheckPathInspection(window);
            window.SelectSnapshotTab(4);Capture(window,output,"activity.png");
            window.Width=900;window.Height=640;window.SelectSnapshotTab(0);Capture(window,output,"minimum-size.png");
            Console.WriteLine("PASS: seven real WPF client-area snapshot renders with synthetic demo data; no OS action invoked.");
            return 0;
        }finally{window.Close();app.Shutdown();}
    }
    static Button FindButton(DependencyObject node,string label){
        foreach(var child in LogicalTreeHelper.GetChildren(node).OfType<DependencyObject>())
            if(child is Button b&&Equals(b.Content,label))return b;
            else try{return FindButton(child,label);}catch(InvalidOperationException){}
        throw new InvalidOperationException($"Button not found: {label}");
    }
    static void Require(bool value,string reason){if(!value)throw new InvalidOperationException(reason);Console.WriteLine($"PASS: {reason}");}
    static void CheckProcessActions(MainWindow window){
        var grid=(DataGrid)window.FindName("ProcessGrid");
        var close=FindButton(window,"Close selected app");var end=FindButton(window,"Force end selected app");
        grid.SelectedIndex=-1;
        Require(!close.IsEnabled&&!end.IsEnabled,"process actions unavailable without selection");
        grid.SelectedIndex=2;
        Require(!close.IsEnabled&&!end.IsEnabled,"protected process actions unavailable");
        grid.SelectedIndex=0;
        Require(close.IsEnabled&&end.IsEnabled,"eligible process actions available");
    }
    static void CheckStartupActions(MainWindow window){
        var grid=(DataGrid)window.FindName("StartupGrid");
        var disable=FindButton(window,"Disable selected");var enable=FindButton(window,"Re-enable selected");
        grid.SelectedIndex=-1;
        Require(!disable.IsEnabled&&!enable.IsEnabled,"startup actions unavailable without selection");
        grid.SelectedIndex=1;
        Require(!disable.IsEnabled&&!enable.IsEnabled,"machine startup actions unavailable");
        grid.SelectedIndex=0;
        Require(disable.IsEnabled&&!enable.IsEnabled,"enabled user startup offers only disable");
        grid.SelectedIndex=2;
        Require(!disable.IsEnabled&&enable.IsEnabled,"backed-up user startup offers only re-enable");
    }
    static void CheckSystemActions(MainWindow window){
        foreach(var label in new[]{"Apply selected","Undo","Optimize selected","Flush DNS","Run SFC /scannow","DISM CheckHealth","DISM ScanHealth","RestoreHealth (offline source only)","Empty selected drive bin"})
            Require(!FindButton(window,label).IsEnabled,$"normal preview disables unavailable action: {label}");
    }
    static void CheckPathInspection(MainWindow window){
        var grid=(DataGrid)window.FindName("FilesGrid");grid.SelectedIndex=0;
        var path=window.FindName("SelectedPath") as TextBox;
        window.Dispatcher.Invoke(()=>{},DispatcherPriority.ApplicationIdle);
        Require(path!=null&&path.IsReadOnly&&path.Text==((WinMaintain.Core.Candidate)grid.SelectedItem).Path,"full selected file path is accessible without hover");
    }
    static void Capture(MainWindow window,string output,string name){
        window.Dispatcher.Invoke(()=>{},DispatcherPriority.ApplicationIdle);
        var root=window.SnapshotRoot;root.UpdateLayout();
        int width=(int)Math.Ceiling(root.ActualWidth),height=(int)Math.Ceiling(root.ActualHeight);
        if(width<600||height<380)throw new InvalidOperationException($"Unexpected layout: {width}x{height}");
        // Render the actual live WPF client visual, not a design mock-up or screen scrape.
        // The live root retains its layout offset (window margin). Include that
        // full margin in the bitmap, and paint the window canvas before rendering.
        width+=(int)Math.Ceiling(root.Margin.Left+root.Margin.Right);
        height+=(int)Math.Ceiling(root.Margin.Top+root.Margin.Bottom);
        var raw=new RenderTargetBitmap(width,height,96,96,PixelFormats.Pbgra32);
        raw.Render(root);
        var drawing=new DrawingVisual();
        using(var dc=drawing.RenderOpen()){
            dc.DrawRectangle(window.Background,null,new Rect(0,0,width,height));
            dc.DrawImage(raw,new Rect(0,0,width,height));
        }
        var bitmap=new RenderTargetBitmap(width,height,96,96,PixelFormats.Pbgra32);
        bitmap.Render(drawing);
        var pixels=new byte[width*height*4];bitmap.CopyPixels(pixels,width*4,0);
        int colored=0;for(int i=0;i<pixels.Length;i+=4){if(pixels[i+3]!=255)throw new InvalidOperationException("Snapshot must be fully opaque");if(pixels[i]<220||pixels[i+1]<220||pixels[i+2]<220)colored++;}
        if(colored<width*height/200)throw new InvalidOperationException("Unexpected blank rendering");
        var png=new PngBitmapEncoder();png.Frames.Add(BitmapFrame.Create(bitmap));
        using var f=File.Create(Path.Combine(output,name));png.Save(f);
        Console.WriteLine($"Rendered {name}: {width}x{height}");
    }
}
