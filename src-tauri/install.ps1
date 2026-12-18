$ErrorActionPreference = 'Stop'
function Get-LauncherDigest($path) {
    $file = [IO.File]::OpenRead($path)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { [Convert]::ToBase64String($sha.ComputeHash($file)) }
    finally { $file.Dispose(); $sha.Dispose() }
}
$source = $env:GTA5RP_SOURCE
$root = Join-Path $env:LOCALAPPDATA 'Programs\GTA5RP Launcher'
$exe = Join-Path $root 'GTA5RP-Launcher.exe'
$apps = [Environment]::GetFolderPath('Programs')
$link = Join-Path $apps 'GTA5RP Launcher (Неофициальный).lnk'
$legacy = Join-Path $apps 'GTA5RP Launcher (Orbit).lnk'
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\GTA5RP-Community-Launcher'
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$entry = 'GTA5RP-Community-Launcher'
$shell = New-Object -ComObject WScript.Shell
$registered = (Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue).DisplayIcon
$version = (Get-Item -LiteralPath $source).VersionInfo.ProductVersion
if ((Test-Path -LiteralPath $root) -and ((Get-Item -LiteralPath $root).Attributes -band 1024)) { throw 'Invalid install folder' }
$desktopLink = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'GTA5RP Launcher (Неофициальный).lnk'
$interactive = $env:GTA5RP_SETUP -eq 'interactive' -and $source -ne $exe
$wantDesktop = (Test-Path -LiteralPath $desktopLink) -and $shell.CreateShortcut($desktopLink).TargetPath -eq $exe
if ($interactive) {
    Add-Type -AssemblyName PresentationFramework
    [xml]$template = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" Title="GTA5RP Launcher" Width="548" SizeToContent="Height" WindowStartupLocation="CenterScreen" WindowStyle="None" AllowsTransparency="True" Background="Transparent" ResizeMode="NoResize" FontFamily="Segoe UI" Foreground="#F6F6F8">
 <Window.Resources>
  <Style TargetType="Button">
   <Setter Property="Cursor" Value="Hand"/>
   <Setter Property="Template"><Setter.Value><ControlTemplate TargetType="Button">
    <Border Name="Surface" CornerRadius="9" Padding="18,11" Background="{TemplateBinding Background}">
     <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
    </Border>
    <ControlTemplate.Triggers><Trigger Property="IsEnabled" Value="False"><Setter TargetName="Surface" Property="Opacity" Value="0.43"/></Trigger><Trigger Property="IsMouseOver" Value="True"><Setter TargetName="Surface" Property="Opacity" Value="0.86"/></Trigger></ControlTemplate.Triggers>
   </ControlTemplate></Setter.Value></Setter>
  </Style>
 </Window.Resources>
 <Border Background="#141518" BorderBrush="#35363A" BorderThickness="1" CornerRadius="18" Padding="28">
  <Grid>
  <StackPanel Name="Overview">
   <DockPanel><TextBlock Text="GTA5RP Launcher" FontSize="16" FontWeight="Bold" Foreground="#FF903E"/><TextBlock Name="Build" HorizontalAlignment="Right" Foreground="#ADB0B8"/></DockPanel>
   <TextBlock Foreground="#FFAC72" FontWeight="SemiBold" FontSize="11" Margin="0,18,0,0">НЕОФИЦИАЛЬНЫЙ ПРОЕКТ</TextBlock>
   <TextBlock Name="Heading" Margin="0,3,0,6" FontWeight="SemiBold" FontSize="26">Установка лаунчера</TextBlock>
   <TextBlock Foreground="#C4C6CA" TextWrapping="Wrap" LineHeight="21">Только для текущего пользователя. Ярлык появится в меню «Пуск». Настройки и история игр сохранятся.</TextBlock>
   <Border CornerRadius="10" Background="#242227" Padding="14,12" Margin="0,15,0,4">
    <StackPanel>
     <TextBlock FontWeight="SemiBold" FontSize="14" Foreground="#FFC69D">Риск для игрового аккаунта</TextBlock>
     <TextBlock TextWrapping="Wrap" FontSize="13" LineHeight="19" Foreground="#D2CFD4" Margin="0,4,0,0">Независимая разработка игрока. Проект не связан с GTA5RP, RAGE Multiplayer, Rockstar Games или Take-Two Interactive. Стороннее ПО может привести к блокировке. Автор не управляет решениями игровых сервисов.</TextBlock>
    </StackPanel>
   </Border>
   <StackPanel Orientation="Horizontal" Margin="-16,1,0,0">
    <Button Name="Terms" Background="Transparent" Foreground="#FFA363">Соглашение</Button>
    <Button Name="Privacy" Background="Transparent" Foreground="#FFA363">Конфиденциальность</Button>
    <Button Name="Rights" Background="Transparent" Foreground="#FFA363">Права на материалы</Button>
   </StackPanel>
   <Border CornerRadius="8" Padding="13" Background="#202126" Margin="0,4,0,14"><TextBlock Name="PathText" TextWrapping="Wrap" Foreground="#D1D2D5" FontSize="13"/></Border>
   <CheckBox Name="Desktop" Foreground="#F1F1F3" FontSize="14" VerticalContentAlignment="Center"> Создать ярлык на рабочем столе</CheckBox>
   <CheckBox Name="Agree" IsChecked="True" Foreground="#F6F6F8" FontSize="14" VerticalContentAlignment="Center" Margin="0,12,0,0"> Я принимаю пользовательское соглашение</CheckBox>
   <TextBlock Margin="20,5,0,0" FontSize="12" Foreground="#B9BCC7">При первом запуске вы сможете выбрать, отправлять ли отчёты в Sentry.</TextBlock>
   <StackPanel Orientation="Horizontal" HorizontalAlignment="Right" Margin="0,22,0,0">
    <Button Name="Cancel" IsCancel="True" Background="#25262B" Foreground="White" Margin="0,0,10,0">Отмена</Button>
    <Button Name="Install" IsEnabled="{Binding IsChecked, ElementName=Agree}" IsDefault="True" Background="#FF8A36" FontWeight="SemiBold" Foreground="#18110C">Установить и запустить</Button>
   </StackPanel>
  </StackPanel>
  <StackPanel Name="Reader" Visibility="Collapsed">
   <TextBlock Name="DocTitle" FontSize="20" FontWeight="SemiBold" Margin="0,0,0,16"/>
   <TextBox Name="DocText" FontSize="14" Foreground="#E1E2E7" Background="#1B1C20" TextWrapping="Wrap" Padding="12" IsReadOnly="True" BorderThickness="0" VerticalScrollBarVisibility="Auto" Height="345"/>
   <Button Name="Back" HorizontalAlignment="Right" Margin="0,16,0,0" Background="#303137" Foreground="White">Назад</Button>
  </StackPanel>
  </Grid>
 </Border>
</Window>
'@
    $window = [Windows.Markup.XamlReader]::Load([Xml.XmlNodeReader]::new($template))
    $window.FindName('PathText').Text = $root
    $window.FindName('Build').Text = "Версия $version"
    $window.FindName('Desktop').IsChecked = $wantDesktop
    if ($registered -eq $exe) {
        $window.FindName('Heading').Text = 'Восстановление лаунчера'
        $window.FindName('Install').Content = 'Восстановить и запустить'
    }
    $window.MaxHeight = [Windows.SystemParameters]::WorkArea.Height
    $window.MaxWidth = [Windows.SystemParameters]::WorkArea.Width
    function Show-LauncherDocument([string]$text) {
        $parts = $text -split "\n",2
        $window.FindName('DocTitle').Text = $parts[0].Trim()
        $window.FindName('DocText').Text = $parts[1].Trim()
        $window.FindName('Overview').Visibility = 'Collapsed'
        $window.FindName('Reader').Visibility = 'Visible'
        $window.FindName('DocText').ScrollToHome()
        $window.FindName('Back').Focus() | Out-Null
    }
    $window.FindName('Terms').Add_Click({Show-LauncherDocument $env:GTA5RP_TERMS})
    $window.FindName('Privacy').Add_Click({Show-LauncherDocument $env:GTA5RP_PRIVACY})
    $window.FindName('Rights').Add_Click({Show-LauncherDocument $env:GTA5RP_RIGHTS})
    $window.FindName('Back').Add_Click({
        $window.FindName('Reader').Visibility = 'Collapsed'
        $window.FindName('Overview').Visibility = 'Visible'
        $window.FindName('Terms').Focus() | Out-Null
    })
    $window.Add_MouseLeftButtonDown({ if ($_.ButtonState -eq 'Pressed') { $window.DragMove() } })
    $window.FindName('Install').Add_Click({ $window.DialogResult = $true })
    if (!$window.ShowDialog()) { exit 2 }
    if (!$window.FindName('Agree').IsChecked -or !$env:GTA5RP_TERMS) { exit 2 }
    $wantDesktop = $window.FindName('Desktop').IsChecked
}
if ($env:GTA5RP_REMOVE) {
    if ($source -ne $exe -or $registered -ne $exe) { throw 'Wrong installation' }
    $hash = (Get-LauncherDigest $exe)
    Wait-Process -Id ([int]$env:GTA5RP_REMOVE) -ErrorAction SilentlyContinue
    if ((Get-LauncherDigest $exe) -ne $hash) { throw 'Installation changed' }
    Remove-Item -LiteralPath $exe
    if ($wantDesktop) { Remove-Item -LiteralPath $desktopLink }
    if ((Test-Path -LiteralPath $link) -and $shell.CreateShortcut($link).TargetPath -eq $exe) { Remove-Item -LiteralPath $link }
    if ((Get-ItemProperty -LiteralPath $run -ErrorAction SilentlyContinue).$entry -eq ('"'+$exe+'" --tray')) {
        Remove-ItemProperty -LiteralPath $run -Name $entry
    }
    Remove-Item -LiteralPath $key
    if (!(Get-ChildItem -Force -LiteralPath $root)) { Remove-Item -LiteralPath $root }
    exit 0
}
[IO.Directory]::CreateDirectory($root) | Out-Null
if ($source -ne $exe) {
    $existing = Test-Path -LiteralPath $exe
    if ($existing -and ($registered -ne $exe -or ((Get-Item -LiteralPath $exe).Attributes -band 1024))) { throw 'Unmanaged target' }
    $oldVersion = $null
    if ($existing) { [void][version]::TryParse((Get-Item -LiteralPath $exe).VersionInfo.ProductVersion,[ref]$oldVersion) }
    if (!$existing -or !$oldVersion -or [version]$version -gt $oldVersion -or
        ([version]$version -eq $oldVersion -and (Get-LauncherDigest $source) -ne (Get-LauncherDigest $exe))) {
        $tmp = Join-Path $root ([IO.Path]::GetRandomFileName())
        try {
            [IO.File]::Copy($source,$tmp)
            if ((Get-LauncherDigest $tmp) -ne (Get-LauncherDigest $source)) { throw 'Copy failed' }
            if ($existing) { [IO.File]::Replace($tmp,$exe,($tmp+'.bak')); Remove-Item -LiteralPath ($tmp+'.bak') } else { [IO.File]::Move($tmp,$exe) }
        } finally { if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp } }
    }
}
$version = (Get-Item -LiteralPath $exe).VersionInfo.ProductVersion
New-Item -Path $key -Force | Out-Null
@{DisplayName='GTA5RP Launcher (Неофициальный)'; DisplayIcon=$exe; DisplayVersion=$version; InstallLocation=$root; UninstallString=('"'+$exe+'" --uninstall')}.GetEnumerator() | ForEach-Object {
    Set-ItemProperty -LiteralPath $key -Name $_.Key -Value $_.Value
}
$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = $root
$shortcut.IconLocation = "$exe,0"
$shortcut.Save()
if ($interactive) {
    if ($wantDesktop) {
        if (!(Test-Path -LiteralPath $desktopLink) -or $shell.CreateShortcut($desktopLink).TargetPath -eq $exe) {
            $desktop = $shell.CreateShortcut($desktopLink)
            $desktop.TargetPath = $exe
            $desktop.WorkingDirectory = $root
            $desktop.IconLocation = "$exe,0"
            $desktop.Save()
        }
    } elseif ((Test-Path -LiteralPath $desktopLink) -and $shell.CreateShortcut($desktopLink).TargetPath -eq $exe) {
        Remove-Item -LiteralPath $desktopLink
    }
}
if ((Test-Path -LiteralPath $legacy) -and $shell.CreateShortcut($legacy).TargetPath -eq $source) { Remove-Item -LiteralPath $legacy }
if ((Get-ItemProperty -LiteralPath $run -ErrorAction SilentlyContinue).$entry -eq ('"'+$source+'" --tray')) {
    Set-ItemProperty -LiteralPath $run -Name $entry -Value ('"'+$exe+'" --tray')
}



if ($interactive) {
    $agreements = Join-Path $env:LOCALAPPDATA 'GTA5RP Launcher\Agreements'
    [IO.Directory]::CreateDirectory($agreements) | Out-Null
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $bytes = [Text.Encoding]::UTF8.GetBytes($env:GTA5RP_TERMS.Replace([string][char]13,''))
        $digest = [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-','').ToLowerInvariant()
    } finally { $sha.Dispose() }
    $record = @{sha256=$digest;version=$version;acceptedAt=[DateTimeOffset]::UtcNow.ToUnixTimeSeconds()} | ConvertTo-Json -Compress
    [IO.File]::WriteAllText((Join-Path $agreements 'terms-v1.json'),$record)
}

# Only legacy, versioned launcher backups. Keep the single rollback slot.
$archive = Join-Path $env:LOCALAPPDATA 'OrbitGTA5RP\Backups'
if ((Test-Path -LiteralPath $archive) -and !((Get-Item -LiteralPath $archive).Attributes -band 1024)) {
    Get-ChildItem -LiteralPath $archive -File | ForEach-Object {
        if (!($_.Attributes -band 1024) -and $_.Name -match '^GTA5RP-Launcher\.exe\.(\d+\.\d+\.\d+)\.[0-9a-f]{32}\.bak$' -and
            $_.VersionInfo.ProductName -eq 'GTA5RP Launcher' -and ($_.VersionInfo.ProductVersion -split '\+')[0] -eq $Matches[1] -and [version]$Matches[1] -lt [version]$version) {
            Remove-Item -LiteralPath $_.FullName -ErrorAction SilentlyContinue
        }
    }
}


# Keep the current runtime and the last previous runtime. Only prune verified pairs.
foreach ($base in 'GTA5RP Launcher','OrbitGTA5RP') {
    $runtime = Join-Path $env:LOCALAPPDATA "$base\Runtime"
    if (!(Test-Path -LiteralPath $runtime) -or ((Get-Item -LiteralPath $runtime).Attributes -band 1024)) { continue }
    $dirs = Get-ChildItem -LiteralPath $runtime -Directory | Where-Object {
        $_.Name -match '^[a-fA-F0-9]{36}$' -and $_.Name -ne $env:GTA5RP_RUNTIME -and !($_.Attributes -band 1024)
    } | Sort-Object LastWriteTime -Descending | Select-Object -Skip 1
    foreach ($dir in $dirs) {
        try {
            $files = @(Get-ChildItem -LiteralPath $dir.FullName -Force)
            if ($files.Count -ne 2 -or ($files | Where-Object { $_.PSIsContainer -or ($_.Attributes -band 1024) })) { continue }
            $core = Join-Path $dir.FullName 'orbit_core.dll'
            $loader = Join-Path $dir.FullName 'WebView2Loader.dll'
            $id = [BitConverter]::ToString([Convert]::FromBase64String((Get-LauncherDigest $core))).Replace('-','').Substring(0,24)
            $id += [BitConverter]::ToString([Convert]::FromBase64String((Get-LauncherDigest $loader))).Replace('-','').Substring(0,12)
            if ($id -ne $dir.Name) { continue }
            Remove-Item -LiteralPath $core
            Remove-Item -LiteralPath $loader
            [IO.Directory]::Delete($dir.FullName,$false)
        } catch { continue }
    }
}
