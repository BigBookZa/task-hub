# Вторая копия базы Task Hub — на этом ПК: папка, закрытая от других пользователей, и задание Windows раз в день.
#   powershell -NoProfile -ExecutionPolicy Bypass -File deploy/pc/backup-setup.ps1           поставить или обновить
#   powershell -NoProfile -ExecutionPolicy Bypass -File deploy/pc/backup-setup.ps1 -Remove   убрать задание, копии остаются
# Права администратора не нужны. Связь — ключом SSH этого пользователя; ключ хоста сверяется по known_hosts.
param(
    [string]$To = 'E:\TaskHub-backup',
    [string]$KnownHosts = 'E:\SP\.th_known_hosts',
    [string]$At = '00:30',  # 04:30 в Екатеринбурге: копия на сервере делается в 03:00. ПК был выключен — сразу после включения
    [switch]$Remove
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$name = 'TaskHub-backup'
if ($Remove) {
    Unregister-ScheduledTask -TaskName $name -Confirm:$false
    "задание $name убрано, копии остались в $To"
    exit 0
}

# в базе лежат данные входа в Task Hub, а на диске по умолчанию читают все: оставляем себя, систему и администраторов
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$null = New-Item -ItemType Directory -Force -Path $To
$null = & icacls.exe $To /inheritance:r /grant:r "*${me}:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F'
if ($LASTEXITCODE) { throw "права на $To не заданы (icacls, код $LASTEXITCODE)" }
foreach ($f in 'backup-pull.ps1', 'backup-pull.vbs') { Copy-Item -LiteralPath (Join-Path $PSScriptRoot $f) -Destination $To -Force }
Copy-Item -LiteralPath $KnownHosts -Destination (Join-Path $To 'known_hosts') -Force

$task = @{
    TaskName    = $name
    Description = 'Раз в день забирает с сервера ночную копию базы Task Hub. Журнал — pull.log в той же папке.'
    Action      = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\wscript.exe" -Argument "//B //NoLogo `"$To\backup-pull.vbs`""
    Trigger     = New-ScheduledTaskTrigger -Daily -At $At
    Settings    = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
        -ExecutionTimeLimit (New-TimeSpan -Hours 2)
    Principal   = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited
}
$null = Register-ScheduledTask @task -Force
"задание $name стоит: каждый день в $At, папка $To"
