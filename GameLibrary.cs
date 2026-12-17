using Microsoft.Win32;
using System.Text.Json;
using System.Text.RegularExpressions;

partial class Launcher
{
    record Installation(string dir, string edition, string platform, bool active) {
        public bool Exists() => File.Exists(Path.Combine(dir, edition=="Enhanced"?"GTA5_Enhanced.exe":"GTA5.exe"));
    }

    Installation[] library = [];
    string ManualFolder => Path.Combine(folder,"game-directory.txt");

    Installation[] DiscoverGames() {
        using var rage=Registry.CurrentUser.OpenSubKey(RageKey);
        var active=rage?.GetValue("game_v_path") as string;
        var store=rage?.GetValue("type") as string;
        var found=new Dictionary<string,Installation>(StringComparer.OrdinalIgnoreCase);
        void Add(string? path,string platform) {
            if(string.IsNullOrWhiteSpace(path)||!Path.IsPathFullyQualified(path)||path.StartsWith(@"\\")||path.StartsWith("//")) return;
            try {
                var dir=Path.TrimEndingDirectorySeparator(Path.GetFullPath(path));
                if(!Directory.Exists(dir)) return;
                var edition=File.Exists(Path.Combine(dir,"GTA5_Enhanced.exe"))?"Enhanced":"Legacy";
                var install=new Installation(dir,edition,platform,
                    dir.Equals(active?.TrimEnd('\\','/'),StringComparison.OrdinalIgnoreCase));
                if(install.Exists())found.TryAdd(dir,install);
            } catch(Exception e) when(e is IOException or ArgumentException or UnauthorizedAccessException) {}
        }
        void Optional(Action scan) {
            try { scan(); }
            catch(Exception e) when(e is IOException or UnauthorizedAccessException or ArgumentException
                or JsonException or InvalidOperationException or System.Security.SecurityException) {}
        }

        Optional(()=>{
            var steam=Registry.GetValue(@"HKEY_CURRENT_USER\Software\Valve\Steam","SteamPath",null) as string ??
                Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node\Valve\Steam","InstallPath",null) as string;
            if(string.IsNullOrEmpty(steam))return;
            void Library(string root) {
                foreach(var name in new[]{"Grand Theft Auto V","Grand Theft Auto V Enhanced","Grand Theft Auto V Legacy"})
                    Add(Path.Combine(root,"steamapps","common",name),"steam");
            }
            Library(steam);
            var file=Path.Combine(steam,"steamapps","libraryfolders.vdf");
            if(File.Exists(file))foreach(Match m in Regex.Matches(File.ReadAllText(file),"\"path\"\\s*\"([^\"]+)\""))
                Library(m.Groups[1].Value.Replace(@"\\",@"\"));
        });
        Optional(()=>{
            var root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
                @"Epic\EpicGamesLauncher\Data\Manifests");
            if(!Directory.Exists(root))return;
            foreach(var file in Directory.EnumerateFiles(root,"*.item"))Optional(()=>{
                using var doc=JsonDocument.Parse(File.ReadAllText(file));
                if(doc.RootElement.TryGetProperty("InstallLocation",out var location))Add(location.GetString(),"egs");
            });
        });
        foreach(var hive in new[]{@"SOFTWARE",@"SOFTWARE\WOW6432Node"})
            foreach(var title in new[]{"Grand Theft Auto V","Grand Theft Auto V Enhanced","Grand Theft Auto V Legacy"})
                Optional(()=>Add(Registry.GetValue($@"HKEY_LOCAL_MACHINE\{hive}\Rockstar Games\{title}","InstallFolder",null) as string,"rgl"));
        Add(active,store??"");
        Optional(()=>{if(File.Exists(ManualFolder))Add(File.ReadAllText(ManualFolder),"");});
        return found.Values.OrderByDescending(g=>g.active).DistinctBy(g=>g.edition).OrderByDescending(g=>g.edition).ToArray();
    }

    void ScanGames() {
        library=DiscoverGames();
        Send(new {games=library});
    }

    void ChooseGameDirectory() {
        using var picker=new FolderBrowserDialog {Description="Выберите папку с GTA5.exe или GTA5_Enhanced.exe",UseDescriptionForTitle=true};
        if(picker.ShowDialog(this)!=DialogResult.OK)return;
        string dir=picker.SelectedPath;
        if(dir.StartsWith(@"\\") || !(File.Exists(Path.Combine(dir,"GTA5.exe"))||File.Exists(Path.Combine(dir,"GTA5_Enhanced.exe"))))
            throw new InvalidDataException("В локальной папке не найдена GTA V.");
        File.WriteAllText(ManualFolder,dir);
        ScanGames();
    }
}
