using System;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
using Forms=System.Windows.Forms;

namespace Ccbcm {
 public partial class Player {
  string activeId,pausedInput;
  DownloadPanel panel;
  Forms.ToolStripItem transferItem;
  const string DefaultTip="CCBCM 动态壁纸 · 单击打开";

  void EndProgress(){
   if(panel!=null){panel.Finish();panel=null;}
   pausedInput=null;activeId=null;
   if(transferItem!=null)transferItem.Enabled=false;
   if(tray!=null)tray.Text=DefaultTip;
  }
  void ShowProgress(){
   if(panel!=null&&!panel.IsVisible)panel.Show();
  }
  void ToggleTransfer(){
   if(pausedInput!=null){
    string input=pausedInput;ApplyRemote(input);return;
   }
   if(pending==null)return;
   pausedInput="ccbcm-wallpaper://apply/"+activeId;
   remoteGeneration++;
   pending.Cancel();pending=null;
   tray.Text="CCBCM · 下载已暂停";
   panel.Paused();
  }
  async void ApplyRemote(string input){
   string id=input.Substring("ccbcm-wallpaper://apply/".Length).TrimEnd('/');
   if(pending!=null&&id==activeId){
    Log("transfer_reused");ShowProgress();return;
   }
   CancelPending();int generation=remoteGeneration;
   var job=new CancellationTokenSource();pending=job;activeId=id;
   var progress=new Transfer();
   var clock=Stopwatch.StartNew();
   try{
    var prepare=Task.Run(()=>CacheRemote(id,job.Token,progress));
    if(await Task.WhenAny(prepare,Task.Delay(450))!=prepare&&generation==remoteGeneration){
     panel=new DownloadPanel(progress,ToggleTransfer,tip=>tray.Text=tip);
     transferItem.Enabled=true;ShowProgress();
    }
    string file=await prepare;
    if(generation!=remoteGeneration)return;
    pending=null;Log("remote_ready_ms="+clock.ElapsedMilliseconds+" bytes="+progress.Bytes+
      " resumed="+progress.Resumed);Open(file);
   }catch(Exception e){
    if(generation!=remoteGeneration)return;
    Log("remote_failed="+e.Message);
    EndProgress();
    Forms.MessageBox.Show("暂时无法应用壁纸。再次选择同一张会尝试续传，请检查网络和上架状态。\n"+e.Message,"CCBCM");
   }finally{
    if(pending==job){pending=null;EndProgress();}
    job.Dispose();
   }
  }

  // Sample counters on the UI thread instead of queuing one repaint per packet.
  sealed class DownloadPanel:Window {
   readonly Transfer progress;
   readonly Action<string> setTip;
   readonly DispatcherTimer timer=new DispatcherTimer{Interval=TimeSpan.FromMilliseconds(250)};
   readonly Stopwatch clock=Stopwatch.StartNew();
   readonly TextBlock title=new TextBlock{FontSize=15,FontWeight=FontWeights.SemiBold,TextTrimming=TextTrimming.CharacterEllipsis};
   readonly TextBlock amount=new TextBlock{FontSize=12,Foreground=Brushes.Gainsboro};
   readonly TextBlock percent=new TextBlock{FontSize=15,FontWeight=FontWeights.SemiBold};
   readonly ProgressBar bar=new ProgressBar{Height=6,BorderThickness=new Thickness(0),Margin=new Thickness(0,12,0,10)};
   readonly Button pause=new Button();
   long lastBytes=-1,lastTime;
   double rate;
   bool closing;
   static Button StyleButton(Button b,string text){
    b.Content=text;b.Foreground=Brushes.Lavender;
    b.Background=Brushes.Transparent;b.BorderThickness=new Thickness(0);
    b.Padding=new Thickness(6,3,6,3);b.Cursor=System.Windows.Input.Cursors.Hand;
    b.FontSize=12;
    // Avoid the light hover fill of the OS button theme on our dark background.
    var content=new FrameworkElementFactory(typeof(ContentPresenter));
    content.SetValue(FrameworkElement.MarginProperty,new Thickness(6,3,6,3));
    b.Template=new ControlTemplate(typeof(Button)){VisualTree=content};
    b.MouseEnter+=delegate{b.Foreground=Brushes.White;};
    b.MouseLeave+=delegate{b.Foreground=Brushes.Lavender;};
    return b;
   }
   public DownloadPanel(Transfer data,Action toggle,Action<string> tip){
    progress=data;setTip=tip;
    Title="CCBCM 壁纸下载";WindowStyle=WindowStyle.None;ResizeMode=ResizeMode.NoResize;
    AllowsTransparency=true;Background=Brushes.Transparent;ShowInTaskbar=false;ShowActivated=false;
    Topmost=true;Width=360;SizeToContent=SizeToContent.Height;
    var bounds=SystemParameters.WorkArea;
    Left=bounds.Right-Width-16;
    SizeChanged+=delegate{Top=bounds.Bottom-ActualHeight-16;};
    FontFamily=new FontFamily("Microsoft YaHei UI");Foreground=Brushes.White;
    var accent=new SolidColorBrush(Color.FromRgb(201,177,252));
    percent.Foreground=accent;bar.Foreground=accent;bar.Background=new SolidColorBrush(Color.FromRgb(64,61,76));
    var stack=new StackPanel();
    var top=new DockPanel();
    DockPanel.SetDock(percent,Dock.Right);percent.Margin=new Thickness(12,0,0,0);
    top.Children.Add(percent);top.Children.Add(title);
    stack.Children.Add(top);stack.Children.Add(bar);stack.Children.Add(amount);
    var actions=new DockPanel{Margin=new Thickness(0,9,0,0)};
    var hide=StyleButton(new Button(),"隐藏");hide.ToolTip="右键托盘图标可重新查看";
    hide.Click+=delegate{Hide();};
    StyleButton(pause,"暂停");pause.Click+=delegate{toggle();};
    DockPanel.SetDock(hide,Dock.Right);DockPanel.SetDock(pause,Dock.Right);
    actions.Children.Add(hide);actions.Children.Add(pause);
    actions.Children.Add(new TextBlock{Text="Cc   CCBCM",FontWeight=FontWeights.SemiBold,Foreground=accent,VerticalAlignment=VerticalAlignment.Center});
    stack.Children.Add(actions);
    Content=new Border{Background=new SolidColorBrush(Color.FromRgb(32,31,40)),CornerRadius=new CornerRadius(16),
     BorderThickness=new Thickness(1),BorderBrush=new SolidColorBrush(Color.FromRgb(78,73,94)),
     Padding=new Thickness(18,15,18,12),Child=stack};
    Closing+=(sender,e)=>{if(!closing){e.Cancel=true;Hide();}};
    timer.Tick+=delegate{Refresh();};Refresh();timer.Start();
   }
   void Refresh(){
    long total=Interlocked.Read(ref progress.Total),done=progress.Bytes,now=clock.ElapsedMilliseconds;
    title.Text=String.IsNullOrWhiteSpace(progress.Title)?"CCBCM 壁纸":progress.Title;
    bar.IsIndeterminate=total==0;
    if(total==0){percent.Text="";amount.Text=progress.Stage+"…";return;}
    if(lastBytes<0){lastBytes=done;lastTime=now;}
    if(now-lastTime>=750){
     double current=Math.Max(0,done-lastBytes)/1000.0/(now-lastTime);
     rate=rate==0?current:rate*.5+current*.5;lastBytes=done;lastTime=now;
    }
    int value=(int)Math.Min(100,100*done/total);
    bar.Value=value;percent.Text=value+"%";
    amount.Text=progress.Stage+"   "+(done/1e6).ToString("F1")+" / "+(total/1e6).ToString("F1")+" MB"+
     (rate>0&&done<total?"    "+rate.ToString("F1")+" MB/s":"");
    setTip("CCBCM · "+progress.Stage+" "+percent.Text);
   }
   public void Paused(){
    timer.Stop();bar.IsIndeterminate=false;pause.Content="继续下载";
    amount.Text="下载已暂停，已下载的部分会保留。";
   }
   public void Finish(){timer.Stop();closing=true;Close();}
  }
 }
}
