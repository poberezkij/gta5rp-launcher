using Microsoft.Win32;

// Explicit integration check. Never writes to RAGE MP settings or starts a process.
partial class Launcher
{
    void CheckLaunch()
    {
        var path=@"Software\GTA5RP-Launcher-Test-"+Guid.NewGuid().ToString("N");
        var exe=RageExe()??@"C:\RAGEMP\ragemp_v.exe";
        int passed=0;
        try {
            using var key=Registry.CurrentUser.CreateSubKey(path,true,RegistryOptions.Volatile);
            foreach(var pair in servers) {
                var target=pair.Value;
                if(!target.Online)continue;
                StartClient(key,exe,target,info=>{
                    if(!Path.GetFileName(info.FileName).Equals("ragemp_v.exe",StringComparison.OrdinalIgnoreCase) ||
                       info.WorkingDirectory!=Path.GetDirectoryName(exe) ||
                       !Equals(key.GetValue("launch.ip"),target.Host) ||
                       !Equals(key.GetValue("launch.port"),target.Port.ToString()) ||
                       !Equals(key.GetValue("launch.type"),"connect") ||
                       !Equals(key.GetValue("launch.password"),"") ||
                       !Equals(key.GetValue("rage_path"),info.WorkingDirectory))
                        throw new Exception($"Launch parameters: {pair.Key}");
                    passed++;
                });
            }
            if(passed==0) throw new Exception("No available server");
            foreach(var install in library) {
                key.SetValue("game_v_path","before");
                key.SetValue("type","before");
                try {
                    StartClient(key,exe,servers.Values.First(s=>s.Online),_=>{
                        if(!Equals(key.GetValue("game_v_path"),install.dir) ||
                           (install.platform!=""&&!Equals(key.GetValue("type"),install.platform)))
                            throw new Exception("Wrong game selected");
                        throw new IOException("test");
                    },install);
                } catch(IOException ex) when(ex.Message=="test") {}
                if(!Equals(key.GetValue("game_v_path"),"before") || !Equals(key.GetValue("type"),"before"))
                    throw new Exception("Game path rollback failed");
            }
            key.SetValue("launch.ip","previous");
            key.SetValue("launch.password","test");
            key.DeleteValue("launch.port");
            try {
                StartClient(key,exe,servers.Values.First(s=>s.Online),_=>throw new IOException("test"));
                throw new Exception("Missing start failure");
            } catch(IOException ex) when(ex.Message=="test") {}
            if(!Equals(key.GetValue("launch.ip"),"previous") || !Equals(key.GetValue("launch.password"),"test") ||
                key.GetValue("launch.port")!=null) throw new Exception("Rollback failed");
            foreach(var invalid in new[]{new Endpoint("invalid.example",22005,"test",true),
                new Endpoint("mirror.gta5rp.com",0,"test",true),new Endpoint("mirror.gta5rp.com",22005,"test",false)}) {
                try {
                    StartClient(key,exe,invalid,_=>throw new Exception("Invalid endpoint accepted"));
                    throw new Exception("Missing validation");
                } catch(InvalidDataException){}
            }
            File.WriteAllText("launch-test.txt",$"{library.Length} editions OK, {passed} endpoints OK, rollback OK, validation OK");
        } finally { Registry.CurrentUser.DeleteSubKey(path,false); }
    }
}
