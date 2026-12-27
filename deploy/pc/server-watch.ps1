# Сервер Task Hub целиком: сам он о своём падении не скажет, поэтому раз в 5 минут за ним смотрит этот ПК. Без окна запускает
# задание Windows «TaskHub-watch» (ставит watch-setup.ps1). Три неудачи подряд — уведомление Windows, заработал — ещё одно.
#   сервер не отвечает — ни один из портов не открылся, а интернет на этом ПК есть;
#   Task Hub не отвечает — порт сайта открылся, а сама служба молчит.
# Сайт через VPN этого же сервера закрыт правилом, поэтому одно «порт 4443 не открылся» тревогой не считается.
# Состояние — watch.json, события — watch.log рядом. Никаких ключей и входа не нужно.
param(
    [string]$Server = '203.0.113.10',
    [int[]]$Ports = @(4443, 443, 8443, 22),
    [string]$Site = 'https://task.example.com:4443/api/health',
    [string[]]$Internet = @('1.1.1.1:443', '77.88.8.8:53'),
    [int]$Fails = 3,
    [int]$Wait = 5000,
    [switch]$Quiet,  # не показывать уведомление, только записать: для проверок
    [switch]$Hello   # одно уведомление «слежу» при установке: видно, что они на этом ПК показываются
)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

function Test-Port([string]$HostName, [int]$Port) {
    $c = New-Object Net.Sockets.TcpClient
    try { return $c.ConnectAsync($HostName, $Port).Wait($Wait) -and $c.Connected } catch { return $false } finally { $c.Dispose() }
}

function Test-Site {
    # без системного прокси: на этом ПК это VPN, а через него сайт закрыт
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $r = [Net.WebRequest]::Create($Site)
    $r.Proxy = $null
    $r.Timeout = $Wait * 2
    try { $a = $r.GetResponse(); $a.Dispose(); return $true } catch { return $false }
}

function Write-Log([string]$Text) {
    $old = @(if (Test-Path watch.log) { Get-Content watch.log -Encoding UTF8 -Tail 199 })
    $old + ('{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $Text) | Set-Content watch.log -Encoding UTF8
}

function Show-Toast([string]$Title, [string]$Text) {
    Write-Log "$Title. $Text"
    if ($Quiet) { return }
    try {
        $null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
        $null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
        $x = New-Object Windows.Data.Xml.Dom.XmlDocument
        $xml = '<toast scenario="reminder"><visual><binding template="ToastGeneric"><text>{0}</text><text>{1}</text></binding></visual><actions><action content="Понятно" arguments="ok" activationType="system"/></actions></toast>' -f
            [Security.SecurityElement]::Escape($Title), [Security.SecurityElement]::Escape($Text)
        $x.LoadXml($xml)
        $app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
        [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show((New-Object Windows.UI.Notifications.ToastNotification $x))
    } catch { Write-Log "уведомление не показалось: $($_.Exception.Message)" }
}

if ($Hello) { Show-Toast 'Слежу за сервером' 'Если Task Hub или сервер перестанут отвечать, здесь появится такое уведомление.'; exit 0 }

$st = @{ what = ''; fails = 0; since = ''; told = $false }
if (Test-Path watch.json) {
    try { $j = Get-Content watch.json -Raw -Encoding UTF8 | ConvertFrom-Json; foreach ($k in 'what', 'fails', 'since', 'told') { $st[$k] = $j.$k } } catch { }
}

$bad = ''
$open = @($Ports | Where-Object { Test-Port $Server $_ })
if (-not $open.Count) {
    $net = $false
    foreach ($a in $Internet) { $h, $p = $a -split ':'; if (Test-Port $h ([int]$p)) { $net = $true; break } }
    if (-not $net) { exit 0 }  # нет интернета на этом ПК — о сервере ничего не известно
    $bad = 'server'
} elseif ($open -contains $Ports[0] -and -not (Test-Site)) { $bad = 'site' }

if ($bad) {
    if (-not [int]$st.fails) { $st.since = (Get-Date).ToString('HH:mm') }
    $st.fails = [int]$st.fails + 1
    if ($st.fails -ge $Fails -and -not $st.told) {
        if ($bad -eq 'server') { Show-Toast 'Сервер не отвечает' "Task Hub, Гермес и VPN недоступны с $($st.since). Проверьте сервер в кабинете хостинга." }
        else { Show-Toast 'Task Hub не отвечает' "Сервер на месте, но сайт задач молчит с $($st.since)." }
        $st.told = $true
    }
    $st.what = $bad
} else {
    if ($st.told) { Show-Toast 'Сервер снова работает' "Не отвечал с $($st.since) до $((Get-Date).ToString('HH:mm'))." }
    $st = @{ what = ''; fails = 0; since = ''; told = $false }
}
$st.at = (Get-Date).ToString('s')
$st | ConvertTo-Json -Compress | Set-Content watch.json -Encoding UTF8
exit 0
