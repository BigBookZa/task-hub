# Забирает с сервера последнюю ночную копию базы Task Hub. Раз в день без окна запускает задание Windows «TaskHub-backup»
# (ставит backup-setup.ps1). Файл принимается, только если его sha256 совпал с серверным; хранятся 14 последних.
# Что вышло — строка в pull.log рядом; код 1 — не вышло ни с одной попытки. Удачу отмечает на сервере: видно в «Настройках».
param(
    [string]$Server = 'root@203.0.113.10',
    [string]$Key = (Join-Path $env:USERPROFILE '.ssh\spwebpanel_deploy'),
    [int[]]$Pauses = @(0, 120, 600, 1800),  # секунд перед каждой попыткой: сеть после включения ПК появляется не сразу
    [string]$Ssh = "$env:SystemRoot\System32\OpenSSH\ssh.exe",
    [string]$Scp = "$env:SystemRoot\System32\OpenSSH\scp.exe"
)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot  # дальше имена без диска: «E:» scp может принять за имя сервера
$opt = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=30', '-o', 'StrictHostKeyChecking=yes',
    '-o', ('UserKnownHostsFile=' + ($PSScriptRoot -replace '\\', '/') + '/known_hosts'), '-i', $Key)

function Write-Log([string]$Text) {
    $old = @(if (Test-Path pull.log) { Get-Content pull.log -Encoding UTF8 -Tail 199 })
    $old + ('{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $Text) | Set-Content pull.log -Encoding UTF8
}

function Invoke-Tool([string]$Exe, [string[]]$Arguments) {
    # PowerShell 5.1 при Stop обрывается на любой строке stderr, даже на предупреждении ssh; решает код возврата
    $ErrorActionPreference = 'Continue'
    $out = (& $Exe @Arguments 2>&1 | ForEach-Object { "$_" }) -join ' '
    if ($LASTEXITCODE) { throw ('{0}, код {1}: {2}' -f (Split-Path $Exe -Leaf), $LASTEXITCODE, $out) }
    $out
}

function Get-Copy {
    $said = Invoke-Tool $Ssh ($opt + @($Server, 'taskhub-ctl backup-latest'))
    if ($said -notmatch '(night-\d{8}-\d{6}\.zip) ([0-9a-f]{64})') { throw "сервер не назвал копию: $said" }
    $name, $sha = $Matches[1], $Matches[2]
    $new = -not (Test-Path $name) -or (Get-FileHash $name -Algorithm SHA256).Hash -ne $sha
    if ($new) {
        try {
            $null = Invoke-Tool $Scp ($opt + @("${Server}:/var/lib/taskhub/backups/$name", "$name.part"))
            if ((Get-FileHash "$name.part" -Algorithm SHA256).Hash -ne $sha) { throw 'файл пришёл не целиком: sha256 не совпал' }
            Move-Item "$name.part" $name -Force
        } finally {
            Remove-Item "$name.part" -Force -ErrorAction SilentlyContinue
        }
    }
    $null = Invoke-Tool $Ssh ($opt + @($Server, "taskhub-ctl backup-pulled $name"))
    Get-ChildItem -Filter 'night-*.zip' | Sort-Object Name -Descending | Select-Object -Skip 14 | Remove-Item -Force
    if ($new) { 'забрал {0}, {1:n0} КБ' -f $name, ((Get-Item $name).Length / 1KB) } else { "$name уже здесь" }
}

foreach ($pause in $Pauses) {
    if ($pause) { Start-Sleep -Seconds $pause }
    try {
        Write-Log "ok    $(Get-Copy)"
        exit 0
    } catch {
        Write-Log "СБОЙ  $($_.Exception.Message)"
    }
}
exit 1
