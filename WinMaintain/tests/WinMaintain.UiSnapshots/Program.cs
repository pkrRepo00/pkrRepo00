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
            Capture(window,output,"cleanup.png");
            if(window.FindName("ReviewButton") is not Button b||!b.IsEnabled)throw new InvalidOperationException("Review action should be enabled for synthetic selected files.");
            window.PrepareSnapshotReview();
            if(window.FindName("CleanButton") is not Button clean||clean.Visibility!=Visibility.Visible)throw new InvalidOperationException("Deletion action must appear only in review mode.");
            if(window.FindName("ReviewButton") is not Button review||review.Visibility!=Visibility.Collapsed)throw new InvalidOperationException("Review action must hide on confirmed-plan screen.");
            Capture(window,output,"review.png");
            window.SelectSnapshotTab(1);Capture(window,output,"processes.png");
            window.SelectSnapshotTab(2);Capture(window,output,"startup.png");
            window.SelectSnapshotTab(3);Capture(window,output,"system-tools.png");
            window.SelectSnapshotTab(4);Capture(window,output,"activity.png");
            window.Width=900;window.Height=640;window.SelectSnapshotTab(0);Capture(window,output,"minimum-size.png");
            Console.WriteLine("PASS: seven real WPF client-area snapshot renders with synthetic demo data; no OS action invoked.");
            return 0;
        }finally{window.Close();app.Shutdown();}
    }
    static void Capture(MainWindow window,string output,string name){
        window.Dispatcher.Invoke(()=>{},DispatcherPriority.ApplicationIdle);
        var root=window.SnapshotRoot;root.UpdateLayout();
        int width=(int)Math.Ceiling(root.ActualWidth),height=(int)Math.Ceiling(root.ActualHeight);
        if(width<600||height<380)throw new InvalidOperationException($"Unexpected layout: {width}x{height}");
        // Render the actual live WPF client visual, not a design mock-up or screen scrape.
        // Drawing the root directly retains its parent-layout offset, clipping edges.
        // Map its local bounds into an opaque client-area drawing instead.
        int contentWidth=width,contentHeight=height;
        const int margin=20;
        width+=2*margin;height+=2*margin;
        var drawing=new DrawingVisual();
        using(var dc=drawing.RenderOpen()){
            dc.DrawRectangle(window.Background,null,new Rect(0,0,width,height));
            var brush=new VisualBrush(root){
                ViewboxUnits=BrushMappingMode.Absolute,
                Viewbox=new Rect(0,0,root.ActualWidth,root.ActualHeight),
                Stretch=Stretch.Fill,
                AlignmentX=AlignmentX.Left,AlignmentY=AlignmentY.Top
            };
            dc.DrawRectangle(brush,null,new Rect(margin,margin,contentWidth,contentHeight));
        }
        var bitmap=new RenderTargetBitmap(width,height,96,96,PixelFormats.Pbgra32);bitmap.Render(drawing);
        var pixels=new byte[width*height*4];bitmap.CopyPixels(pixels,width*4,0);
        int colored=0;for(int i=0;i<pixels.Length;i+=4){if(pixels[i+3]!=255)throw new InvalidOperationException("Snapshot must be fully opaque");if(pixels[i]<220||pixels[i+1]<220||pixels[i+2]<220)colored++;}
        if(colored<width*height/200)throw new InvalidOperationException("Unexpected blank rendering");
        var png=new PngBitmapEncoder();png.Frames.Add(BitmapFrame.Create(bitmap));
        using var f=File.Create(Path.Combine(output,name));png.Save(f);
        Console.WriteLine($"Rendered {name}: {width}x{height}");
    }
}
