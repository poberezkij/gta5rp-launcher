using Microsoft.Win32;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Diagnostics;
using System.Runtime.InteropServices;

partial class Launcher
{
    static JsonDocument ReadPortal(string html) {
        var match=Regex.Match(html,@"<script id=""__NEXT_DATA__""[^>]*>(.*?)</script>",RegexOptions.Singleline);
        return JsonDocument.Parse(match.Groups[1].Value);
    }
    static JsonElement Values(JsonDocument doc)=>doc.RootElement.GetProperty("props").GetProperty("pageProps").GetProperty("values");

    async Task ProjectHistory() {
        try {
            using var doc=ReadPortal(await http.GetStringAsync(Portal+"/news"));
            var articles=new Dictionary<string,object>();
            foreach(var pair in Values(doc).EnumerateObject()) {
                var obj=pair.Value;
                if(obj.ValueKind!=JsonValueKind.Object || !obj.TryGetProperty("data",out var data) || data.ValueKind!=JsonValueKind.Array) continue;
                foreach(var n in data.EnumerateArray()) {
                    if(!n.TryGetProperty("alias",out var alias) || !Regex.IsMatch(alias.GetString()!,@"^[a-zA-Z0-9_-]+\z"))continue;
                    var id="article"+n.GetProperty("id").GetInt32();
                    links[id]=Portal+"/news/"+alias.GetString();
                    articles[id]=new {id,title=n.GetProperty("title"),date=n.GetProperty("published_at"),image=n.GetProperty("img_link"),large=n.TryGetProperty("game_img_link",out var big)?big.GetString():null};
                }
            }
            if(!IsDisposed) Send(new {project=articles.Values});
        } catch { if(!IsDisposed) Send(new {project=Array.Empty<object>()}); }
    }

    async Task Article(string id) {
        if(!links.TryGetValue(id,out var url) || !url.StartsWith(Portal+"/news/"))return;
        string excerpt="";
        try {
            using var doc=ReadPortal(await http.GetStringAsync(url));
            foreach(var pair in Values(doc).EnumerateObject()) {
                if(pair.Value.ValueKind!=JsonValueKind.Object || !pair.Value.TryGetProperty("text",out var text)) continue;
                var clean=System.Net.WebUtility.HtmlDecode(Regex.Replace(text.GetString()??"","<[^>]+>"," "));
                clean=Regex.Replace(clean,@"\s+"," ").Trim();
                if(clean.Length>0) { excerpt=clean.Length<=320?clean:clean[..320]+"…"; break; }
            }
        } catch { }
        if(!IsDisposed)Send(new {articleId=id,excerpt});
    }

    [DllImport("kernel32.dll")]
    static extern bool GetPhysicallyInstalledSystemMemory(out ulong kilobytes);

    void SystemInfo() {
        string path=Registry.GetValue(@"HKEY_CURRENT_USER\Software\RAGE-MP","game_v_path","") as string??"";
        var dirs=new HashSet<string>(StringComparer.OrdinalIgnoreCase){path};
        var steam=Registry.GetValue(@"HKEY_CURRENT_USER\Software\Valve\Steam","SteamPath","") as string;
        if(!string.IsNullOrEmpty(steam)){
            var libraries=new List<string>{steam};
            try {
                var manifest=Path.Combine(steam,"steamapps","libraryfolders.vdf");
                if(File.Exists(manifest))foreach(Match m in Regex.Matches(File.ReadAllText(manifest),"\"path\"\\s*\"([^\"]+)\""))
                    libraries.Add(m.Groups[1].Value.Replace(@"\\",@"\"));
            } catch(IOException){}
            foreach(var lib in libraries)foreach(var name in new[]{"Grand Theft Auto V","Grand Theft Auto V Enhanced"})
                dirs.Add(Path.GetFullPath(Path.Combine(lib,"steamapps","common",name)));
        }
        var games=dirs.Where(Path.IsPathFullyQualified).SelectMany(dir=>new[]{"GTA5.exe","GTA5_Enhanced.exe"}
            .Where(file=>File.Exists(Path.Combine(dir,file))).Select(file=>new {dir,active=dir.Equals(path,StringComparison.OrdinalIgnoreCase),
                edition=file=="GTA5.exe"?"Legacy":"Enhanced"})).ToArray();
        var cpu=Registry.GetValue(@"HKEY_LOCAL_MACHINE\HARDWARE\DESCRIPTION\System\CentralProcessor\0","ProcessorNameString","") as string;
        var drive=new DriveInfo(Path.GetPathRoot(folder)!);
        var ram=GetPhysicallyInstalledSystemMemory(out var kb)?Math.Round(kb/1048576d,1):0;
        var gpu=new List<string>();
        using var cards=Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}");
        if(cards!=null)foreach(var name in cards.GetSubKeyNames().Where(n=>Regex.IsMatch(n,@"^\d{4}$"))) {
            using var card=cards.OpenSubKey(name);
            if(card?.GetValue("DriverDesc") is string model)gpu.Add(model);
        }
        Send(new {system=new {games,cpu,ram,gpu,drive=drive.Name,free=drive.AvailableFreeSpace>>30,official,
            ragePath=Registry.GetValue(@"HKEY_CURRENT_USER\Software\RAGE-MP","rage_path","") as string}});
    }
}
