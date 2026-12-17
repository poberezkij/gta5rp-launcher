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
        string[] lines=[];
        try {
            using var doc=ReadPortal(await http.GetStringAsync(url));
            foreach(var pair in Values(doc).EnumerateObject()) {
                if(pair.Value.ValueKind!=JsonValueKind.Object || !pair.Value.TryGetProperty("text",out var text)) continue;
                var source=Regex.Replace(text.GetString()??"",@"</(?:p|li|h[1-6]|div)>|<br[^>]*>","\n",RegexOptions.IgnoreCase);
                var plain=System.Net.WebUtility.HtmlDecode(Regex.Replace(source,"<[^>]*>",""));
                lines=plain.Split('\n',StringSplitOptions.RemoveEmptyEntries|StringSplitOptions.TrimEntries)
                    .Select(line=>Regex.Replace(line,@"\s+"," ")).Take(300).ToArray();
                if(lines.Length>0) break;
            }
        } catch { }
        if(!IsDisposed)Send(new {articleId=id,lines});
    }

    [DllImport("kernel32.dll")]
    static extern bool GetPhysicallyInstalledSystemMemory(out ulong kilobytes);

    void SystemInfo() {
        ScanGames();
        var cpu=Registry.GetValue(@"HKEY_LOCAL_MACHINE\HARDWARE\DESCRIPTION\System\CentralProcessor\0","ProcessorNameString","") as string;
        var drive=new DriveInfo(Path.GetPathRoot(folder)!);
        var ram=GetPhysicallyInstalledSystemMemory(out var kb)?Math.Round(kb/1048576d,1):0;
        var gpu=new List<string>();
        using var cards=Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}");
        if(cards!=null)foreach(var name in cards.GetSubKeyNames().Where(n=>Regex.IsMatch(n,@"^\d{4}$"))) {
            using var card=cards.OpenSubKey(name);
            if(card?.GetValue("DriverDesc") is string model)gpu.Add(model);
        }
        Send(new {system=new {games=library,cpu,ram,gpu,drive=drive.Name,free=drive.AvailableFreeSpace>>30,official,
            ragePath=RageExe()}});
    }
}
