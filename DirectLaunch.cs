using Microsoft.Win32;
using System.Diagnostics;
using System.Globalization;
using System.Text.RegularExpressions;

partial class Launcher
{
    const string RageKey = @"Software\RAGE-MP";
    record Endpoint(string Host, int Port, string Name, bool Online);
    Dictionary<string,Endpoint> servers = new();
    long lastRefresh, pendingUntil;
    string pendingServer = "";
    string RageConfig => Path.Combine(folder,"rage-client.txt");

    string? RageExe() {
        using var config=Registry.CurrentUser.OpenSubKey(RageKey);
        var command=Registry.GetValue(@"HKEY_CLASSES_ROOT\rage\shell\open\command","","") as string;
        var registered=command?.Split('"').ElementAtOrDefault(1);
        var directory=config?.GetValue("rage_path") as string;
        string?[] paths = [
            File.Exists(RageConfig)?File.ReadAllText(RageConfig):null,
            directory==null?null:Path.Combine(directory,"ragemp_v.exe"),
            registered,
            @"C:\RAGEMP\ragemp_v.exe"
        ];
        return paths.FirstOrDefault(p => p!=null && Path.IsPathFullyQualified(p) &&
            !p.StartsWith(@"\\") && Path.GetFileName(p).Equals("ragemp_v.exe",StringComparison.OrdinalIgnoreCase) && File.Exists(p));
    }

    void PickRage() {
        using var picker=new OpenFileDialog { Filter="RAGE Multiplayer|ragemp_v.exe",Title="Укажите ragemp_v.exe" };
        if(picker.ShowDialog(this)!=DialogResult.OK) return;
        if(!Path.GetFileName(picker.FileName).Equals("ragemp_v.exe",StringComparison.OrdinalIgnoreCase) ||
           picker.FileName.StartsWith(@"\\"))
            throw new InvalidDataException("Выберите локальный файл ragemp_v.exe.");
        File.WriteAllText(RageConfig,picker.FileName);
        State();
        SystemInfo();
    }

    static void StartClient(RegistryKey key,string exe,Endpoint server,Action<ProcessStartInfo> start, Installation? game=null) {
        if(!server.Online || server.Port is <1 or >65535 ||
           !Regex.IsMatch(server.Host,@"^[a-z0-9-]+\.gta5rp\.com\z"))
            throw new InvalidDataException("Сервер недоступен. Обновите список.");
        var directory=Path.GetDirectoryName(exe)!;
        var values=new Dictionary<string,string> {
            ["launch.type"]="connect", ["launch.ip"]=server.Host,
            ["launch.port"]=server.Port.ToString(CultureInfo.InvariantCulture),
            ["launch.password"]="", ["rage_path"]=directory
        };
        if(game!=null) {
            if(!game.Exists()) throw new FileNotFoundException("Установка GTA V больше не доступна.");
            values["game_v_path"]=game.dir;
            if(game.platform is "steam" or "egs" or "rgl")values["type"]=game.platform;
        }
        var previous=values.Keys.ToDictionary(k=>k,k=>key.GetValue(k,null,RegistryValueOptions.DoNotExpandEnvironmentNames));
        var kinds=previous.Where(x=>x.Value!=null).ToDictionary(x=>x.Key,x=>key.GetValueKind(x.Key));
        try {
            foreach(var pair in values) key.SetValue(pair.Key,pair.Value,RegistryValueKind.String);
            start(new ProcessStartInfo(exe){WorkingDirectory=directory,UseShellExecute=true});
        } catch {
            foreach(var pair in previous) {
                if(pair.Value==null) key.DeleteValue(pair.Key,false);
                else key.SetValue(pair.Key,pair.Value,kinds[pair.Key]);
            }
            throw;
        }
    }

    void Connect(string command) {
        if(Preview) throw new InvalidOperationException("В предпросмотре запуск отключён.");
        var parts=command.Split(':');
        var id=parts[0];
        var selected=parts.Length==2 ? library.FirstOrDefault(g=>g.edition==parts[1]) : null;
        if(selected==null || !selected.Exists()) {
            ScanGames();
            throw new InvalidOperationException("Проверьте выбранную версию GTA V.");
        }
        if(!servers.TryGetValue(id,out var server) || Environment.TickCount64-lastRefresh>180000)
            throw new InvalidOperationException("Обновите список и выберите доступный сервер.");
        using var gate=new Mutex(false,@"Local\GTA5RP-Launcher-Connect");
        bool acquired;
        try { acquired=gate.WaitOne(0); } catch(AbandonedMutexException) { acquired=true; }
        if(!acquired) throw new InvalidOperationException("Идёт запуск RAGE MP.");
        try {
            if(ActiveGame()!="" || Running("ragemp_v") || Environment.TickCount64<pendingUntil)
                throw new InvalidOperationException("GTA V или RAGE MP уже запущены. Закройте их перед повторным входом.");
            var exe=RageExe()??throw new FileNotFoundException("Укажите ragemp_v.exe в настройках игры.");
            using var key=Registry.CurrentUser.CreateSubKey(RageKey);
            StartClient(key,exe,server,info=>{
                using var process=Process.Start(info)??throw new InvalidOperationException("RAGE MP не запустился.");
            },selected);
            pendingUntil=Environment.TickCount64+90000;
            pendingServer=server.Name;
            GameState();
        } finally { gate.ReleaseMutex(); }
    }

    void GameState() {
        var game=ActiveGame();
        if(game!="")pendingServer="";
        bool timedOut=pendingServer!="" && Environment.TickCount64>=pendingUntil;
        if(timedOut || game!="") { pendingServer=""; pendingUntil=0; }
        Send(new {game,pending=pendingServer,timedOut});
    }
}
