; Установочник Task Hub. Собирает build/make_installer.py: node build/make-installer.mjs
; Параметры сборки: AppVersion, Stage (папка с готовыми файлами), OutDir.
; Тихая установка (испытание): TaskHub-Setup.exe /VERYSILENT /SUPPRESSMSGBOXES /DIR=... /PORT=8791 /DATA=файл.zip
;   — значения страниц мастера «Порт» и «Перенос данных» (Гермес в тихой установке не задаётся).

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

[Setup]
AppId={{7E3C1B5A-2F4D-4E8B-9A61-5C0D3F2B8E41}
AppName=Task Hub
AppVersion={#AppVersion}
AppVerName=Task Hub {#AppVersion}
AppPublisher=Task Hub
VersionInfoVersion={#AppVersion}
DefaultDirName=C:\TaskHub
DefaultGroupName=Task Hub
DisableProgramGroupPage=yes
UsePreviousAppDir=yes
DirExistsWarning=no
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir={#OutDir}
OutputBaseFilename=TaskHub-Setup-{#AppVersion}
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
SetupLogging=yes
CloseApplications=no
UninstallDisplayName=Task Hub
UninstallDisplayIcon={app}\python\python.exe

[Languages]
Name: "ru"; MessagesFile: "compiler:Languages\Russian.isl"

[InstallDelete]
; обновление: старый код убрать целиком, чтобы не остались лишние файлы; data, logs, .env и hermes-workdir не трогать
Type: filesandordirs; Name: "{app}\app"
Type: filesandordirs; Name: "{app}\python"
Type: filesandordirs; Name: "{app}\tools"
Type: filesandordirs; Name: "{app}\hermes\profile"
Type: filesandordirs; Name: "{app}\hermes\plugin"

[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Task Hub"; Filename: "http://127.0.0.1:{code:GetPort}/"
Name: "{autodesktop}\Task Hub"; Filename: "http://127.0.0.1:{code:GetPort}/"
Name: "{group}\Task Hub — проверка"; Filename: "{app}\python\python.exe"; Parameters: """{app}\tools\taskhub_ctl.py"" check --pause"; WorkingDir: "{app}"
Name: "{group}\Подключить Гермеса"; Filename: "{app}\python\python.exe"; Parameters: """{app}\tools\taskhub_ctl.py"" connect-hermes --pause"; WorkingDir: "{app}"
Name: "{group}\Включить вход по паролю"; Filename: "{app}\python\python.exe"; Parameters: """{app}\tools\taskhub_ctl.py"" login-link --pause"; WorkingDir: "{app}"
Name: "{group}\Перезапустить Task Hub"; Filename: "{app}\python\python.exe"; Parameters: """{app}\tools\taskhub_ctl.py"" restart --pause"; WorkingDir: "{app}"
Name: "{group}\Папка Task Hub"; Filename: "{app}"
Name: "{group}\Как установлено и как обновлять"; Filename: "{app}\Установка.md"
Name: "{group}\Удалить Task Hub"; Filename: "{uninstallexe}"

[Run]
Filename: "http://127.0.0.1:{code:GetPort}/"; Description: "Открыть Task Hub"; Flags: postinstall shellexec skipifsilent nowait
Filename: "{app}\python\python.exe"; Parameters: """{app}\tools\taskhub_ctl.py"" connect-hermes --pause"; WorkingDir: "{app}"; Description: "Подключить Гермеса (откроется окно)"; Flags: postinstall skipifsilent nowait runasoriginaluser; Check: NeedHermes

[UninstallRun]
Filename: "{app}\python\python.exe"; Parameters: """{app}\tools\taskhub_ctl.py"" stop"; WorkingDir: "{app}"; Flags: runhidden waituntilterminated; RunOnceId: "StopTaskHub"
Filename: "{app}\python\python.exe"; Parameters: """{app}\tools\taskhub_ctl.py"" remove-task"; WorkingDir: "{app}"; Flags: runhidden waituntilterminated; RunOnceId: "RemoveTaskHubTask"

[UninstallDelete]
Type: filesandordirs; Name: "{app}\app"
Type: filesandordirs; Name: "{app}\python"
Type: filesandordirs; Name: "{app}\tools"
Type: filesandordirs; Name: "{app}\hermes"
Type: files; Name: "{app}\taskhub.pid"
Type: files; Name: "{app}\check-report.txt"
Type: files; Name: "{app}\logs\taskhub.pid"

[Code]
var
  PortPage: TInputQueryWizardPage;
  HermesPage: TInputQueryWizardPage;
  DataPage: TInputFileWizardPage;
  Failed: String;

function EnvFile: String;
begin
  Result := AddBackslash(WizardDirValue) + '.env';
end;

function EnvValue(Key, Default: String): String;
var
  Lines: TArrayOfString;
  i: Integer;
begin
  Result := Default;
  if LoadStringsFromFile(EnvFile, Lines) then
    for i := 0 to GetArrayLength(Lines) - 1 do
      if Pos(Key + '=', Lines[i]) = 1 then
        Result := Trim(Copy(Lines[i], Length(Key) + 2, MaxInt));
end;

function PortValue: String;
begin
  if WizardSilent then Result := ExpandConstant('{param:PORT|8780}') else Result := Trim(PortPage.Values[0]);
end;

function HermesUrl: String;
begin
  if WizardSilent then Result := ExpandConstant('{param:HERMESURL|}') else Result := Trim(HermesPage.Values[0]);
end;

function HermesKey: String;
begin
  if WizardSilent then Result := '' else Result := Trim(HermesPage.Values[1]);
end;

function DataFile: String;
begin
  if WizardSilent then Result := ExpandConstant('{param:DATA|}') else Result := Trim(DataPage.Values[0]);
end;

function GetPort(Param: String): String;
begin
  if FileExists(EnvFile) then Result := EnvValue('TASKHUB_PORT', '8780') else Result := PortValue;
end;

function NeedHermes: Boolean;
begin
  Result := (Failed = '') and (EnvValue('TASKHUB_HERMES_URL', '') = '');
end;

function PortBusy(Port: String): Boolean;
var
  Tmp: String;
  Lines: TArrayOfString;
  i, Code: Integer;
begin
  Result := False;
  Tmp := ExpandConstant('{tmp}\netstat.txt');
  if Exec(ExpandConstant('{cmd}'), '/C netstat -ano -p TCP > "' + Tmp + '"', '', SW_HIDE, ewWaitUntilTerminated, Code)
     and LoadStringsFromFile(Tmp, Lines) then
    for i := 0 to GetArrayLength(Lines) - 1 do
      if (Pos(':' + Port + ' ', Lines[i]) > 0) and (Pos('LISTEN', Uppercase(Lines[i])) > 0) then
        Result := True;
end;

procedure InitializeWizard;
begin
  PortPage := CreateInputQueryPage(wpSelectDir, 'Порт', 'На каком порту открывать Task Hub',
    'Task Hub открывается в браузере по адресу http://127.0.0.1:<порт>. Если 8780 занят другой программой, укажите другой, например 8790.');
  PortPage.Add('Порт:', False);
  PortPage.Values[0] := '8780';

  HermesPage := CreateInputQueryPage(PortPage.ID, 'Гермес', 'Адрес и ключ профиля taskhub',
    'Можно пропустить: после установки ярлык «Пуск → Task Hub → Подключить Гермеса» создаст профиль и заполнит всё сам.');
  HermesPage.Add('Адрес API Гермеса:', False);
  HermesPage.Add('Ключ API профиля taskhub (пусто — подключить позже):', True);
  HermesPage.Values[0] := 'http://127.0.0.1:8642/p/taskhub';

  DataPage := CreateInputFilePage(HermesPage.ID, 'Перенос данных', 'Взять задачи и справочник с ПК разработки',
    'Выберите файл taskhub-data-<дата>.zip, собранный на ПК разработки командой node build/export-data.mjs. Без файла Task Hub начнёт с пустой базы.');
  DataPage.Add('Файл переноса (необязательно):', 'Файл переноса Task Hub|*.zip', '.zip');
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  { обновление: порт, Гермес и данные уже есть в .env и data — эти страницы не нужны }
  Result := ((PageID = PortPage.ID) or (PageID = HermesPage.ID) or (PageID = DataPage.ID)) and FileExists(EnvFile);
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  P: Integer;
begin
  Result := True;
  if CurPageID = PortPage.ID then begin
    P := StrToIntDef(PortValue, 0);
    if (P < 1024) or (P > 65535) then begin
      MsgBox('Порт — число от 1024 до 65535.', mbError, MB_OK);
      Result := False;
    end else if PortBusy(PortValue) then begin
      MsgBox('Порт ' + PortValue + ' уже занят другой программой. Укажите другой, например ' + IntToStr(P + 10) + '.', mbError, MB_OK);
      Result := False;
    end;
  end else if CurPageID = DataPage.ID then begin
    if (DataFile <> '') and not FileExists(DataFile) then begin
      MsgBox('Файл не найден: ' + DataFile, mbError, MB_OK);
      Result := False;
    end;
  end;
end;

function Ctl(Args, Status: String): Integer;
var
  Code: Integer;
begin
  WizardForm.StatusLabel.Caption := Status;
  if not Exec(ExpandConstant('{app}\python\python.exe'), '"' + ExpandConstant('{app}\tools\taskhub_ctl.py') + '" ' + Args,
              ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, Code) then
    Code := -1;
  Log('taskhub_ctl ' + Args + ' -> ' + IntToStr(Code));
  Result := Code;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  App: String;
  Code: Integer;
begin
  Result := '';
  App := AddBackslash(WizardDirValue);
  { обновление поверх: остановить работающий Task Hub прежней версией инструментов (копия базы — в ssInstall) }
  if FileExists(App + 'python\python.exe') and FileExists(App + 'tools\taskhub_ctl.py') then
    Exec(App + 'python\python.exe', '"' + App + 'tools\taskhub_ctl.py" stop', App, SW_HIDE, ewWaitUntilTerminated, Code);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  KeyFile, Args: String;
  Code: Integer;
begin
  if CurStep = ssInstall then begin
    { копия базы до замены кода — если она не удалась, ставить дальше нельзя }
    if FileExists(ExpandConstant('{app}\python\python.exe')) then
      if Ctl('backup', 'Копия базы…') <> 0 then
        RaiseException('Не удалось сделать копию базы. Подробности — ' + ExpandConstant('{app}\logs\ctl.log'));
  end;
  if CurStep = ssPostInstall then begin
    Args := 'init --port ' + GetPort('');
    if not FileExists(EnvFile) then begin
      if (HermesKey <> '') and (HermesUrl <> '') then begin
        KeyFile := ExpandConstant('{tmp}\hermes.key');
        SaveStringToFile(KeyFile, HermesKey, False);
        Args := Args + ' --hermes-url "' + HermesUrl + '" --hermes-key-file "' + KeyFile + '"';
      end;
      if DataFile <> '' then Args := Args + ' --data "' + DataFile + '"';
    end;
    Code := Ctl(Args, 'Настройка Task Hub…');
    if Code = 3 then Failed := 'Порт ' + GetPort('') + ' занят другой программой.'
    else if Code = 4 then Failed := 'Файл переноса данных не подошёл.'
    else if Code <> 0 then Failed := 'Настройка не удалась.';
    { права папки: код только для чтения, data/logs/.env — администраторам, SYSTEM и пользователю сервиса }
    if Failed = '' then
      if Ctl('secure', 'Права папки…') <> 0 then Failed := 'Не выставились права папки.';
    if Failed = '' then
      if Ctl('install-task', 'Задание планировщика…') <> 0 then Failed := 'Не создано задание планировщика.';
    if Failed = '' then
      if Ctl('start', 'Запуск Task Hub…') <> 0 then Failed := 'Task Hub не запустился.';
    if Failed <> '' then
      SuppressibleMsgBox(Failed + #13#10 + 'Подробности — ' + ExpandConstant('{app}\logs\ctl.log') + #13#10 +
        'Исправьте причину и запустите установку ещё раз.', mbError, MB_OK, IDOK);
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usPostUninstall then
    SuppressibleMsgBox('Task Hub удалён. База, скриншоты и настройки оставлены: ' + ExpandConstant('{app}') +
      ' (папки data, logs, hermes-workdir и файл .env). Удалите их, если данные больше не нужны.', mbInformation, MB_OK, IDOK);
end;
