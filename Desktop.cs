using Microsoft.Win32;
using System.Diagnostics;
using System.Net.NetworkInformation;

partial class Launcher
{
    readonly NotifyIcon trayIcon = new();
    readonly System.Windows.Forms.Timer gameMonitor = new() { Interval=2500 };
    const string StartupKey=@"Software\Microsoft\Windows\CurrentVersion\Run";
    const string StartupName="GTA5RP-Community-Launcher";
    string StartupCommand => $"\"{Environment.ProcessPath}\" --tray";
    string ProfitConfig => Path.Combine(folder,"profit.txt");
    string? ProfitPath() {
        var documents=Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        string?[] paths=[
            File.Exists(ProfitConfig)?File.ReadAllText(ProfitConfig):null,
            Path.Combine(documents,@"ChatGPT\GTA5RP\Приложение\GTA5RP Profit.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),@"Programs\GTA5RP Profit\GTA5RP Profit.exe")
        ];
        return paths.FirstOrDefault(p=>p!=null && Path.IsPathFullyQualified(p) && !p.StartsWith(@"\\") &&
            Path.GetFileName(p).Equals("GTA5RP Profit.exe",StringComparison.OrdinalIgnoreCase) && File.Exists(p));
    }

    void DesktopState() {
        using var reg=Registry.CurrentUser.OpenSubKey(StartupKey);
        Send(new {desktop=new {startup=reg?.GetValue(StartupName) as string==StartupCommand,profit=ProfitPath()}});
    }
    void Startup(bool enable) {
        if(Preview)return;
        using var key=Registry.CurrentUser.CreateSubKey(StartupKey);
        if(enable)key.SetValue(StartupName,StartupCommand);
        else if(key.GetValue(StartupName) as string==StartupCommand)key.DeleteValue(StartupName,false);
        DesktopState();
    }
    void Profit(bool browse) {
        if(Preview)return;
        var exe=ProfitPath();
        if(browse || exe==null) {
            using var picker=new OpenFileDialog{Title="Выберите GTA5RP Profit.exe",Filter="GTA5RP Profit|GTA5RP Profit.exe"};
            if(picker.ShowDialog(this)!=DialogResult.OK)return;
            if(!Path.GetFileName(picker.FileName).Equals("GTA5RP Profit.exe",StringComparison.OrdinalIgnoreCase)
                ||picker.FileName.StartsWith(@"\\"))
                throw new InvalidDataException("Выберите локальный файл GTA5RP Profit.exe.");
            File.WriteAllText(ProfitConfig,picker.FileName);
            DesktopState();
            if(browse)return;
            exe=picker.FileName;
        }
        Process.Start(new ProcessStartInfo(exe){UseShellExecute=true,WorkingDirectory=Path.GetDirectoryName(exe)!});
    }
    void InitDesktop() {
        trayIcon.Icon=Icon;
        trayIcon.Text="GTA5RP Launcher";
        trayIcon.MouseClick+=(_,e)=>{if(e.Button==MouseButtons.Left)RestoreWindow();};
        var menu=new ContextMenuStrip();
        menu.Items.Add("Открыть лаунчер",null,(_,_)=>RestoreWindow());
        menu.Items.Add("Выход",null,(_,_)=>Close());
        trayIcon.ContextMenuStrip=menu;
        gameMonitor.Tick+=(_,_)=>GameState();
        FormClosed+=(_,_)=>{gameMonitor.Dispose();trayIcon.Dispose();menu.Dispose();};
    }
    void RestoreWindow(){
        Show();
        if(WindowState==FormWindowState.Minimized)WindowState=FormWindowState.Normal;
        Activate();
        trayIcon.Visible=false;
    }
    void HideInTray(){
        if(Preview||installing)return;
        trayIcon.Visible=true;
        Hide();
    }

    readonly Dictionary<string,long> measured=new();
    async Task Latency(string id){
        if(!servers.TryGetValue(id,out var server)||!server.Online)return;
        if(measured.TryGetValue(id,out var last)&&Environment.TickCount64-last<15000)return;
        measured[id]=Environment.TickCount64;
        long? ms=null;
        try {
            using var ping=new Ping();
            var reply=await ping.SendPingAsync(server.Host,1500);
            if(reply.Status==IPStatus.Success)ms=reply.RoundtripTime;
        } catch(PingException){} catch(System.Net.Sockets.SocketException){}
        if(!IsDisposed)Send(new {ping=id,ms});
    }
}
