using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Win32;

partial class Launcher : Form
{
    const string Home = "https://orbit.invalid/";
    const string Portal = "https://gta5rp.com";
    readonly string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"OrbitGTA5RP");
    readonly WebView2 view = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(15,16,21) };
    readonly HttpClient http = new() { Timeout = TimeSpan.FromSeconds(12) };
    readonly Dictionary<string,string> links = new() {
        ["donate"]=Portal+"/donate", ["profile"]=Portal+"/login", ["news"]=Portal+"/news",
        ["support"]=Portal+"/user/report", ["music"]=Portal+"/user/boombox",
        ["download"]=Portal+"/download", ["devblog"]=DevBlogUrl, ["wiki"]="https://wiki.gta5rp.com",
        ["forum"]="https://forum.gta5rp.com", ["discord"]="https://discord.gg/gta5roleplay",
        ["vk"]="https://vk.com/gta5rp", ["telegram"]="https://t.me/gta5rp",
        ["youtube"]="https://www.youtube.com/@GTA5RP", ["buy"]="https://gtav.playkeys.com/purchase",
        ["release"]="https://github.com/poberezkij/gta5rp-launcher/releases/latest"
    };
    string official = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),"GTA5RP","GTA5RPLauncher.exe");
    string Config => Path.Combine(folder,"client.txt");
    bool refreshing;
    Dictionary<string,byte[]> theme = new();
    bool Preview => Environment.GetCommandLineArgs().Contains("--preview");

    [STAThread]
    static void Main() {
        ApplicationConfiguration.Initialize();
        Application.Run(new Launcher());
    }

    Launcher() {
        Text = "GTA5RP Launcher · Неофициальный";
        try { if(File.Exists(Config)) official=File.ReadAllText(Config); } catch(IOException) {}
        ApplyIcon();
        BackColor = view.DefaultBackgroundColor;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        var area = Screen.PrimaryScreen!.WorkingArea;
        bool full = Preview && Environment.GetCommandLineArgs().Contains("--full");
        ClientSize = full ? area.Size : new Size(Math.Min(area.Width, 1320 * DeviceDpi / 96), Math.Min(area.Height, 820 * DeviceDpi / 96));
        Controls.Add(view);
        InitDesktop();
        InitReleaseMonitor();
        FormClosing += (_, e) => { if(installing) e.Cancel=true; };
        MaximizedBounds = area;
        Shown += async (_,_) => {
            try {
                Directory.CreateDirectory(folder);
                theme = ClientTheme.Read(official);
                var env = await CoreWebView2Environment.CreateAsync(null,Path.Combine(folder,Preview?"Preview":"WebView"));
                await view.EnsureCoreWebView2Async(env);
                var core = view.CoreWebView2;
                core.Settings.IsNonClientRegionSupportEnabled = true; core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.IsZoomControlEnabled = false;
                core.NewWindowRequested += (_,e) => e.Handled = true;
                core.NavigationStarting += (_,e) => e.Cancel = e.Uri != Home;
                core.AddWebResourceRequestedFilter(Home+"*",CoreWebView2WebResourceContext.All);
                core.WebResourceRequested += (_,e) => {
                    var path = e.Request.Uri == Home ? "index.html" : new Uri(e.Request.Uri).AbsolutePath.TrimStart('/');
                    var stream = theme.TryGetValue(path, out var bytes)
                        ? new MemoryStream(bytes, writable:false)
                        : typeof(Launcher).Assembly.GetManifestResourceStream(path);
                    var mime = Path.GetExtension(path) switch { ".js"=>"application/javascript", ".css"=>"text/css", ".svg"=>"image/svg+xml", ".woff2"=>"font/woff2", _=>"text/html; charset=utf-8" };
                    e.Response = env.CreateWebResourceResponse(stream,stream==null?404:200,"OK","Cache-Control: no-store\r\nContent-Security-Policy: script-src 'self'; object-src 'none'\r\nContent-Type: "+mime);
                };
                core.WebMessageReceived += async (_,e) => {
                    if(e.Source!=Home) return;
                    try { await Command(e.TryGetWebMessageAsString()); }
                    catch(Exception ex) { if(!IsDisposed) Send(new { error=ex.Message }); }
                };
                core.Navigate(Home);
            } catch(Exception ex) { MessageBox.Show(ex.Message,"GTA5RP Launcher • WebView2"); Close(); }
        };
    }

    void ApplyIcon() {
        try {
            Icon = Icon.ExtractAssociatedIcon(File.Exists(official)?official:Environment.ProcessPath!);
        } catch (Exception ex) when (ex is IOException or ArgumentException or System.ComponentModel.Win32Exception) {
            Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath!);
        }
    }

    void Send(object message) => view.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(message));
    static string Edition() {
        var path = Registry.GetValue(@"HKEY_CURRENT_USER\Software\RAGE-MP","game_v_path",null) as string;
        if (string.IsNullOrWhiteSpace(path) || !Path.IsPathFullyQualified(path)) return "";
        if (File.Exists(Path.Combine(path,"GTA5_Enhanced.exe"))) return "Enhanced";
        return File.Exists(Path.Combine(path,"GTA5.exe")) ? "Legacy" : "";
    }

    static bool Running(string name) {
        var processes = Process.GetProcessesByName(name);
        foreach (var process in processes) process.Dispose();
        return processes.Length > 0;
    }
    static string ActiveGame() => Running("GTA5_Enhanced") ? "Enhanced" : Running("GTA5") ? "Legacy" : "";
    void State() => Send(new { official=File.Exists(official), rage=RageExe()!=null, edition=Edition(), game=ActiveGame(), version=BuildLabel });

    static void Open(string target) => Process.Start(new ProcessStartInfo(target) { UseShellExecute=true });

    async Task Command(string cmd) {
        if(cmd.StartsWith("ping:")) { await Latency(cmd[5..]); return; }
        if(cmd.StartsWith("scale:") && int.TryParse(cmd[6..],out int scale)) {
            view.ZoomFactor=Math.Clamp(scale,85,120)/100d;
            return;
        }
        if(cmd.StartsWith("excerpt:")) { await Article(cmd[8..]); return; }
        switch(cmd) {
            case "close": Close(); break;
            case "min": WindowState=FormWindowState.Minimized; break;
            case "max": WindowState=WindowState==FormWindowState.Maximized?FormWindowState.Normal:FormWindowState.Maximized; break;
            case "ready":
                ScanGames(); State(); DesktopState(); SignalStartup();
                if(!gameMonitor.Enabled && Environment.GetCommandLineArgs().Contains("--tray"))HideInTray();
                gameMonitor.Start();
                _ = DevBlog(); _ = ProjectHistory(); await RefreshPortal(); break;
            case "autoOn": Startup(true); break;
            case "autoOff": Startup(false); break;
            case "profit": Profit(false); break;
            case "pickProfit": Profit(true); break;
            case "tray": HideInTray(); break;
            case "install": await Install(); break;
            case "pickGame": ChooseGameDirectory(); break;
            case "scan": ScanGames(); break;
            case "system": SystemInfo(); break;
            case "devRefresh": await DevBlog(); break;
            case "projects": await ProjectHistory(); break;
            case "game": GameState(); break;
            case "pickRage": PickRage(); break;
            case "watchReleases": releaseTimer.Start(); break;
            case "stopReleases": releaseTimer.Stop(); break;
            case "history": await Releases(); break;
            case "refresh": await RefreshPortal(); break;
            case "choose":
                using(var dialog=new OpenFileDialog { Filter="GTA5RP Launcher|GTA5RPLauncher.exe",Title="Укажите официальный клиент" }) {
                    if(dialog.ShowDialog(this)==DialogResult.OK && Path.GetFileName(dialog.FileName).Equals("GTA5RPLauncher.exe",StringComparison.OrdinalIgnoreCase)){
                        official=dialog.FileName;
                        File.WriteAllText(Config,official);
                        ApplyIcon(); trayIcon.Icon=Icon;
                        theme = ClientTheme.Read(official);
                        view.CoreWebView2.Reload();
                        return;
                    }
                }
                State(); break;
            case "official":
                if(!File.Exists(official)) { State(); Send(new {error="Укажите GTA5RPLauncher.exe в настройках"}); break; }
                Process.Start(new ProcessStartInfo(official){WorkingDirectory=Path.GetDirectoryName(official)!,UseShellExecute=true});
                Send(new {started="Запрос отправлен в GTA5RP. Выберите сервер в официальном окне."}); break;
            case "preview" when Preview:
                bool checkLaunch=Environment.GetCommandLineArgs().Contains("--test-connect");
                if(checkLaunch) {
                    try {
                        CheckLaunch();
                        using var bitmap=Icon!.ToBitmap();
                        bitmap.Save("window-icon.png",System.Drawing.Imaging.ImageFormat.Png);
                    }
                    catch(Exception ex) {
                        File.WriteAllText("launch-test.txt",ex.Message);
                        Environment.ExitCode=1; Close(); break;
                    }
                }
                await Task.Delay(600);
                var result = await view.CoreWebView2.ExecuteScriptAsync("""
                    (() => {
                        if(!list.length || !news.length) return "offline";
                        const saved = [localStorage.server, localStorage.favorites];
                        try {
                            const old=localStorage.edition,oldMode=localStorage.launchMode;
                            try {
                                localStorage.launchMode="rage";
                                launchStatus();
                                if(games.length>1){
                                    for(const g of games){
                                        const option=[...$("editions").querySelectorAll("button")].find(b=>b.textContent===g.edition);
                                        option.click();
                                        if(selectedGame()?.edition!==g.edition)return "edition";
                                    }
                                }
                            } finally {
                                if(old==null)localStorage.removeItem("edition");else localStorage.edition=old;
                                if(oldMode==null)localStorage.removeItem("launchMode");else localStorage.launchMode=oldMode;
                            }
                            clearTimeout(timer);out.hidden=true;
                            $("servers").click();
                            const count = document.querySelectorAll(".row").length;
                            if(count !== list.length) return "rows";
                            const first = document.querySelector(".star");
                            first.click();
                            if(JSON.stringify([...fav]) === saved[1]) return "favorite";
                            const pick = document.querySelector(".row:not(.selected) button");
                            const label = pick.firstChild.textContent;
                            pick.click();
                            if(choosing || $("name").textContent !== label) return "selection";
                            if(!list.some(s=>s.id===localStorage.server&&s.name===label))return "wrong server";
                            $("settings").click();
                            if([...content.querySelectorAll(".pref button")].some(b=>b.textContent==="Найти") || !content.querySelector(".prefs")) return "settings";
                            $("dismiss").click();
                            $("profile").click();
                            if(!content.querySelector("h2")) return "profile";
                            $("home").click();
                            if(["short","content","status"].some(id => $(id).scrollWidth > $(id).clientWidth + 2)) return "overflow";
                            return "ok";
                        } finally {
                            ["server","favorites"].forEach((key,i)=>saved[i]==null?localStorage.removeItem(key):localStorage.setItem(key,saved[i]));
                            fav=new Set(JSON.parse(localStorage.favorites||"[]"));
                            dialog.close(); toggle(false);
                        }
                    })()
                    """);
                Environment.ExitCode = result == "\"ok\"" ? 0 : 1;
                await Task.Delay(1700);
                using(var file=File.Create("preview.png"))
                    await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,file);
                await view.CoreWebView2.ExecuteScriptAsync("document.getElementById('notices').click()");
                await Task.Delay(350);
                using(var tray=File.Create("notifications.png"))
                    await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,tray);
                await view.CoreWebView2.ExecuteScriptAsync("document.getElementById('notices').click();tab='launcher'");
                foreach(var screen in new[]{"settings","updates","gameHistory","profile"}) {
                    await view.CoreWebView2.ExecuteScriptAsync(screen=="gameHistory"?"tab=\u0027game\u0027;render()":$"navigate(\u0027{screen}\u0027)");
                    await Task.Delay(1300);
                    if(screen=="gameHistory"){
                        var stats=await view.CoreWebView2.ExecuteScriptAsync("""
                            (()=>{
                                if(!patches?.length)return {valid:false};
                                const entries=patches.length;
                                const validPage=()=>[...document.querySelectorAll('.entry .patch')].every(el=>
                                    el.querySelectorAll('.topic p').length===patches.find(p=>el.id==='excerpt'+p.id)?.count);
                                let seen=0;
                                let first=true;
                                for(let page=0;page<Math.ceil(entries/pageSize);page++){
                                    archivePage=page;render();
                                    seen+=document.querySelectorAll('.entry').length;
                                    first=first&&validPage();
                                }
                                archivePage=0;render();
                                document.querySelector('.archiveBar button:last-child').click();
                                const oldest=patches.at(-1);
                                const last=validPage() && !!document.getElementById('excerpt'+oldest.id);
                                const select=document.querySelector('.archiveBar select');
                                select.value=oldest.date.slice(0,4);select.onchange();
                                const year=archivePage===0 && archiveYear===oldest.date.slice(0,4);
                                archiveYear='';archivePage=0;render();
                                return {entries,seen,first,last,year,oldest:oldest.date,valid:first&&last&&year&&seen===entries};
                            })()
                            """);
                        File.WriteAllText("blog-test.json",stats);
                        await Task.Delay(350);
                    }
                    using var shot=File.Create(screen+".png");
                    await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,shot);
                }
                await view.CoreWebView2.ExecuteScriptAsync("opening(true)");
                await Task.Delay(250);
                foreach(int ms in new[]{500,850,1050,1380,1850}) {
                    await view.CoreWebView2.ExecuteScriptAsync($"document.getElementById('intro').getAnimations({{subtree:true}}).forEach(a=>{{a.pause();a.currentTime={ms}}})");
                    await Task.Delay(140);
                    using var intro=File.Create(ms==1380?"intro.png":$"intro-{ms}.png");
                    await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,intro);
                }
                await view.CoreWebView2.ExecuteScriptAsync("document.getElementById('intro').getAnimations({subtree:true}).forEach(a=>a.play())");
                await Task.Delay(450);
                await view.CoreWebView2.ExecuteScriptAsync("navigate('settings')");
                await Task.Delay(500);
                await view.CoreWebView2.ExecuteScriptAsync("document.querySelectorAll('.subnav button')[4].click()");
                await Task.Delay(1150);
                using(var system=File.Create("computer.png"))
                    await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,system);
                var searchTest=await view.CoreWebView2.ExecuteScriptAsync("""
                    (()=>{
                        const input=document.querySelector('.subnav input');
                        input.focus();input.value='пинг';input.oninput();render();
                        const rows=document.querySelectorAll('.block:not([hidden]) .pref:not([hidden])');
                        return rows.length===1 && rows[0].textContent.includes('Пинг') && document.activeElement.matches('.subnav input');
                    })()
                    """);
                File.WriteAllText("search-test.txt",searchTest);
                await view.CoreWebView2.ExecuteScriptAsync("navigate('home');document.body.classList.add('light');$('notices').dispatchEvent(new PointerEvent('pointerover',{bubbles:true}))");
                await Task.Delay(600);
                using(var light=File.Create("light.png"))
                    await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,light);
                var headerTest=await view.CoreWebView2.ExecuteScriptAsync("""
                    (()=>{
                        const old=available, btn=$('updateNow');
                        const tooltip=!document.querySelector('.hintBubble').hidden;
                        available=null;updateBar();
                        const hidden=btn.hidden;
                        available='1.2.3';updateBar();
                        const shown=!btn.hidden && btn.textContent.includes('1.2.3');
                        available=old;updateBar();
                        $('notices').dispatchEvent(new PointerEvent('pointerout',{bubbles:true}));
                        document.body.classList.remove('light');
                        $('community').click();
                        return {tooltip,hidden,shown,icons:document.querySelectorAll('.communityLink i:first-child svg').length};
                    })()
                    """);
                File.WriteAllText("header-test.json",headerTest);
                await Task.Delay(500);
                using(var community=File.Create("community.png"))
                    await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,community);
                await view.CoreWebView2.ExecuteScriptAsync("dialog.close()");
                Close(); break;
            default:
                if(links.TryGetValue(cmd,out var url)) Open(url);
                else if(cmd.StartsWith("server",StringComparison.Ordinal)) Connect(cmd);
                break;
        }
    }

    async Task RefreshPortal() {
        if(refreshing) return;
        refreshing=true;
        try {
            var html=await http.GetStringAsync(Portal);
            var json=Regex.Match(html,@"<script id=""__NEXT_DATA__""[^>]*>(.*?)</script>",RegexOptions.Singleline).Groups[1].Value;
            using var doc=JsonDocument.Parse(json);
            var values=doc.RootElement.GetProperty("props").GetProperty("pageProps").GetProperty("values");
            var endpoints=new Dictionary<string,Endpoint>();
            var list=new List<object>();
            var news=new List<object>();
            foreach(var item in values.EnumerateObject()) {
                var value=item.Value;
                if(value.ValueKind==JsonValueKind.Array) foreach(var s in value.EnumerateArray()) {
                    if(s.ValueKind!=JsonValueKind.Object || !s.TryGetProperty("host",out var field)) continue;
                    var host=field.GetString()!;
                    int port=s.GetProperty("port").GetInt32();
                    if(!Regex.IsMatch(host,@"^[a-z0-9-]+\.gta5rp\.com\z") || port is <1 or >65535) continue;
                    var id="server"+s.GetProperty("id").GetInt32();
                    endpoints.Add(id,new Endpoint(host,port,s.GetProperty("name").GetString()!,s.GetProperty("status").GetBoolean()));
                    list.Add(new {id,name=s.GetProperty("name"),players=s.GetProperty("players"),max=s.GetProperty("max_players"),online=s.GetProperty("status")});
                }
                if(value.ValueKind==JsonValueKind.Object && value.TryGetProperty("data",out var data) && data.ValueKind==JsonValueKind.Array)
                    foreach(var n in data.EnumerateArray()) {
                        if(!n.TryGetProperty("alias",out var alias) || !Regex.IsMatch(alias.GetString()!,@"^[a-zA-Z0-9_-]+$")) continue;
                        var id="article"+n.GetProperty("id").GetInt32();
                        links[id]=Portal+"/news/"+alias.GetString();
                        news.Add(new {id,title=n.GetProperty("title"),date=n.GetProperty("published_at"),image=n.GetProperty("img_link"),large=n.TryGetProperty("game_img_link",out var big)?big.GetString():null});
                    }
            }
            if(list.Count==0) throw new InvalidDataException();
            servers=endpoints;
            lastRefresh=Environment.TickCount64;
            Send(new {list,news});
        } catch { servers.Clear(); if(!IsDisposed) Send(new {offline=true}); }
        finally { refreshing=false; }
    }
}
