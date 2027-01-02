using System.ComponentModel;
using System.Windows;
using System.Windows.Media;
namespace WinMaintain.App;
public partial class App : Application {
    readonly Dictionary<string,Brush> normal=new();
    protected override void OnStartup(StartupEventArgs e){
        base.OnStartup(e);
        ApplyContrast();
        SystemParameters.StaticPropertyChanged+=ContrastChanged;
    }
    void ContrastChanged(object? sender,PropertyChangedEventArgs e){
        if(e.PropertyName==nameof(SystemParameters.HighContrast))Dispatcher.Invoke(ApplyContrast);
    }
    void ApplyContrast(){
        var pairs=new Dictionary<string,Brush>{
            ["Canvas"]=SystemColors.WindowBrush,["Surface"]=SystemColors.WindowBrush,
            ["Ink"]=SystemColors.WindowTextBrush,["Muted"]=SystemColors.WindowTextBrush,
            ["Line"]=SystemColors.WindowTextBrush,["Accent"]=SystemColors.HighlightBrush,
            ["AccentText"]=SystemColors.HighlightTextBrush,["SoftAccent"]=SystemColors.ControlBrush,
            ["Warning"]=SystemColors.HighlightBrush,["SoftWarning"]=SystemColors.ControlBrush,
            ["Success"]=SystemColors.WindowTextBrush,["SoftSuccess"]=SystemColors.WindowBrush};
        foreach(var (key,brush) in pairs){
            if(!normal.ContainsKey(key)&&Resources[key] is Brush original)normal[key]=original;
            if(SystemParameters.HighContrast)Resources[key]=brush;
            else if(normal.TryGetValue(key,out var value))Resources[key]=value;
        }
    }
    protected override void OnExit(ExitEventArgs e){SystemParameters.StaticPropertyChanged-=ContrastChanged;base.OnExit(e);}
}
