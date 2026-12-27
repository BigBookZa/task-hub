# Сторож сервера на этом ПК: задание Windows каждые 5 минут, пока компьютер включён и вы вошли.
#   powershell -NoProfile -ExecutionPolicy Bypass -File deploy/pc/watch-setup.ps1           поставить или обновить
#   powershell -NoProfile -ExecutionPolicy Bypass -File deploy/pc/watch-setup.ps1 -Remove   убрать
# Права администратора не нужны.
param([string]$To = 'E:\TaskHub-watch', [switch]$Remove)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$name = 'TaskHub-watch'
if ($Remove) {
    Unregister-ScheduledTask -TaskName $name -Confirm:$false
    "задание $name убрано, папка $To осталась"
    exit 0
}
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$null = New-Item -ItemType Directory -Force -Path $To
foreach ($f in 'server-watch.ps1', 'server-watch.vbs') { Copy-Item -LiteralPath (Join-Path $PSScriptRoot $f) -Destination $To -Force }
$task = @{
    TaskName    = $name
    Description = 'Каждые 5 минут проверяет, отвечает ли сервер Task Hub. Не отвечает — уведомление Windows. Журнал — watch.log в той же папке.'
    Action      = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\wscript.exe" -Argument "//B //NoLogo `"$To\server-watch.vbs`""
    Trigger     = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 5)
    Settings    = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
        -ExecutionTimeLimit (New-TimeSpan -Minutes 4) -MultipleInstances IgnoreNew
    Principal   = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited
}
$null = Register-ScheduledTask @task -Force
& "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$To\server-watch.ps1" -Hello
Start-ScheduledTask -TaskName $name
"задание $name стоит: каждые 5 минут, папка $To"
