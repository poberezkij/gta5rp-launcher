using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

partial class Launcher
{
    const string Repo="poberezkij/gta5rp-launcher", Asset="GTA5RP-Launcher.exe";
    const string PublicKey="MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEUSQ/eaRXSPj2FAGkD0fksNW59DcMIrt2oJLuIRwbaDUwh83LatMATcOs72XjwuYfDk5LHGjgnzALg/URvfdA9Q==";
    static readonly Version Installed=Version.Parse(typeof(Launcher).Assembly.GetName().Version!.ToString(3));
    static readonly string BuildLabel=typeof(Launcher).Assembly
        .GetCustomAttributes(typeof(System.Reflection.AssemblyInformationalVersionAttribute),false)
        .OfType<System.Reflection.AssemblyInformationalVersionAttribute>().FirstOrDefault()?.InformationalVersion.Split('+')[0]??Installed.ToString();
    record Package(Version Version,string Url,long Size,string Digest);
    Package? next;
    bool checking, installing;

    static Package? VerifyRelease(JsonElement release) {
        string tag=release.GetProperty("tag_name").GetString()!;
        if(!tag.StartsWith('v') || !Version.TryParse(tag[1..],out var v) || v<=Installed ||
            v.Build<0 || v.Revision>=0 || tag!=$"v{v}") return null;
        var signature=Regex.Match(release.GetProperty("body").GetString()??"",
            @"<!-- launcher-signature:([A-Za-z0-9+/]{86}==) -->");
        if(!signature.Success) return null;
        using var key=ECDsa.Create();
        key.ImportSubjectPublicKeyInfo(Convert.FromBase64String(PublicKey),out _);
        string url=$"https://github.com/{Repo}/releases/download/{tag}/{Asset}";
        foreach(var asset in release.GetProperty("assets").EnumerateArray()) {
            if(asset.GetProperty("browser_download_url").GetString()!=url) continue;
            var digest=asset.GetProperty("digest").GetString();
            long size=asset.GetProperty("size").GetInt64();
            if(digest==null || !Regex.IsMatch(digest,@"^sha256:[a-f0-9]{64}\z") || size is <1 or >200_000_000) continue;
            var payload=Encoding.UTF8.GetBytes($"{Repo}|{tag}|{Asset}|{digest}");
            if(key.VerifyData(payload,Convert.FromBase64String(signature.Groups[1].Value),HashAlgorithmName.SHA256))
                return new(v,url,size,digest[7..]);
        }
        return null;
    }

    // Poll only the release redirect. Full metadata is still required for signature verification.
    static readonly HttpClient releaseProbe = new(new HttpClientHandler { AllowAutoRedirect=false }) {
        Timeout=TimeSpan.FromSeconds(10)
    };
    readonly System.Windows.Forms.Timer releaseTimer = new() { Interval=30_000 };
    bool probing;
    long lastReleaseRefresh, retryAfter;
    Version? pendingTag;

    void InitReleaseMonitor() {
        releaseTimer.Tick+=async (_,_)=>await ProbeRelease();
        FormClosed+=(_,_)=>releaseTimer.Dispose();
    }

    async Task ProbeRelease() {
        if(probing || checking || installing || !releaseTimer.Enabled)return;
        probing=true;
        try {
            if(Environment.TickCount64-lastReleaseRefresh>=1_800_000) {
                await Releases(true);
                return;
            }
            using var request=new HttpRequestMessage(HttpMethod.Head,$"https://github.com/{Repo}/releases/latest");
            request.Headers.UserAgent.ParseAdd($"GTA5RP-Launcher/{Installed}");
            using var response=await releaseProbe.SendAsync(request);
            if(IsDisposed || !releaseTimer.Enabled || checking || installing)return;
            var url=response.Headers.Location?.ToString();
            const string prefix="https://github.com/"+Repo+"/releases/tag/v";
            if(response.StatusCode!=System.Net.HttpStatusCode.Found || url==null ||
               !url.StartsWith(prefix,StringComparison.Ordinal) ||
               !Version.TryParse(url[prefix.Length..],out var tag) || tag.Build<0 || tag.Revision>=0 ||
               tag<=(next?.Version??Installed))return;
            if(tag==pendingTag && Environment.TickCount64<retryAfter)return;
            pendingTag=tag;
            retryAfter=Environment.TickCount64+90_000;
            await Releases(true);
        } catch(Exception ex) when(ex is HttpRequestException or TaskCanceledException) {
            // A temporary connection failure must not clear an already verified update.
        } finally { probing=false; }
    }

    async Task Releases(bool background=false) {
        if(checking || installing) return;
        checking=true;
        lastReleaseRefresh=Environment.TickCount64;
        try {
            using var request=new HttpRequestMessage(HttpMethod.Get,$"https://api.github.com/repos/{Repo}/releases?per_page=30");
            request.Headers.UserAgent.ParseAdd($"GTA5RP-Launcher/{Installed}");
            using var response=await http.SendAsync(request);
            response.EnsureSuccessStatusCode();
            using var doc=JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var stable=doc.RootElement.EnumerateArray().Where(r=>
                !r.GetProperty("draft").GetBoolean() && !r.GetProperty("prerelease").GetBoolean()).ToList();
            var history=stable.Select(r=>new {
                tag=r.GetProperty("tag_name").GetString(),date=r.GetProperty("published_at").GetString(),
                body=(r.GetProperty("body").GetString()??"").Split("<!--")[0].Split("SHA-256")[0].Trim()
            }).ToArray();
            if (!history.Any(h=>h.tag=="v"+BuildLabel)) {
                using var notes=new StreamReader(typeof(Launcher).Assembly.GetManifestResourceStream("release-notes.md")!);
                history=history.Prepend(new {tag=(string?)("v"+BuildLabel),date=(string?)File.GetLastWriteTimeUtc(Environment.ProcessPath!).ToString("O"),body=notes.ReadToEnd()}).ToArray();
            }
            if(IsDisposed || background&&!releaseTimer.Enabled)return;
            next=stable.Select(VerifyRelease).Where(p=>p!=null).OrderByDescending(p=>p!.Version).FirstOrDefault();
            bool unsigned=next==null && history.Any(r=>Version.TryParse(r.tag?.TrimStart('v'),out var v)&&v>Installed);
            if(!IsDisposed) Send(new {history,available=next?.Version.ToString(),unsigned});
        } catch {
            if(!IsDisposed) Send(new {releaseError=true});
        } finally { checking=false; }
    }

    void SignalStartup() {
        foreach(var arg in Environment.GetCommandLineArgs())
            if(arg.StartsWith("--restart=") && Guid.TryParseExact(arg[10..],"N",out var id)
                && EventWaitHandle.TryOpenExisting($"GTA5RP-{id:N}",out var ready))
                using(ready) ready.Set();
    }

    async Task Install() {
        if(installing || next is not Package package) return;
        if(checking){ Send(new {installError="Идёт проверка обновлений. Повторите через несколько секунд."}); return; }
        installing=true;
        var target=Environment.ProcessPath!;
        var temp=target+"."+Guid.NewGuid().ToString("N")+".download";
        var backup=target+"."+Installed+"."+Guid.NewGuid().ToString("N")+".bak";
        try {
            // Asset identifies the signed download. The local single-file executable can be renamed.
#pragma warning disable IL3000 // An empty location is required here to exclude a shared dotnet host.
            bool bundled=typeof(Launcher).Assembly.Location.Length==0;
#pragma warning restore IL3000
            if(!bundled ||
                !string.Equals(Path.GetExtension(target),".exe",StringComparison.OrdinalIgnoreCase) ||
                (File.GetAttributes(target)&FileAttributes.ReparsePoint)!=0)
                throw new InvalidDataException("Запустите автономную сборку EXE из обычной папки с доступом на запись.");
            Send(new {progress=0});
            using var timeout=new CancellationTokenSource(TimeSpan.FromMinutes(8));
            using var downloader=new HttpClient {Timeout=Timeout.InfiniteTimeSpan};
            using var response=await downloader.GetAsync(package.Url,HttpCompletionOption.ResponseHeadersRead,timeout.Token);
            response.EnsureSuccessStatusCode();
            await using var source=await response.Content.ReadAsStreamAsync(timeout.Token);
            await using(var file=new FileStream(temp,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None,81920,true)) {
                var buffer=new byte[81920];
                int read,last=0;
                while((read=await source.ReadAsync(buffer,timeout.Token))>0) {
                    if(file.Position+read>package.Size) throw new InvalidDataException("Размер файла не совпадает.");
                    await file.WriteAsync(buffer.AsMemory(0,read),timeout.Token);
                    int percent=(int)(file.Position*100/package.Size);
                    if(percent>last) { Send(new {progress=percent}); last=percent; }
                }
                file.Position=0;
                if(file.Length!=package.Size || Convert.ToHexStringLower(await SHA256.HashDataAsync(file,timeout.Token))!=package.Digest)
                    throw new InvalidDataException("Не совпадает SHA-256. Обновление отменено.");
            }
            var id=Guid.NewGuid();
            using var ready=new EventWaitHandle(false,EventResetMode.ManualReset,$"GTA5RP-{id:N}");
            File.Move(target,backup);
            bool replaced=false;
            try {
                File.Move(temp,target);
                replaced=true;
                using var locked=new FileStream(target,FileMode.Open,FileAccess.Read,FileShare.Read);
                if(Convert.ToHexStringLower(SHA256.HashData(locked))!=package.Digest)
                    throw new InvalidDataException("Ошибка проверки установленного файла.");
                using var child=Process.Start(new ProcessStartInfo(target,"--restart="+id.ToString("N"))
                    {UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(target)!});
                if(child==null || !await Task.Run(()=>ready.WaitOne(TimeSpan.FromSeconds(45))))
                    throw new IOException("Новая версия не ответила.");
            } catch {
                if(replaced) File.Move(target,temp);
                File.Move(backup,target);
                throw;
            }
            installing=false;
            Close();
        } catch(Exception ex) {
            Send(new {installError="Не удалось обновить лаунчер. "+ex.Message});
        } finally {
            installing=false;
            try { File.Delete(temp); } catch(IOException) {} catch(UnauthorizedAccessException) {}
        }
    }
}
