# Установочник Task Hub 1.6.0 — гейты

Решения пользователя 22.12.2026 (grilling): этот ПК — разработка, рабочая машина — другой ПК, где крутится всё;
один .exe (Inno Setup), внутри Python и зависимости, интернет не нужен; данные переезжают файлом переноса, а не внутри
.exe; запуск при включении компьютера; страница «Гермес» (можно пропустить); ярлык «Task Hub — проверка» с отчётом без
ключей; плагин и файлы профиля taskhub с инструкцией под пути рабочей машины; Windows 10/11 x64; только 127.0.0.1;
обновление поверх с копией базы, удаление оставляет data; без цифровой подписи; версия 1.6.0. `E:\TaskHub` на этом ПК
не трогать («Все тут не трогаем, вдруг будем дорабатывать»).

Этап 6 — docs/gates-stage6.md (открыты G13 — после «готово» по профилю, G14 — приёмка на последнем этапе).

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, installer/**, hermes-profile/**, VERSION, .gitignore, GATES.md

- [x] G1: тесты бэкенда проходят, /api/meta отдаёт версию из файла VERSION рядом с кодом (в разработке — «разработка»)
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=f3ccd8c39ea5f3c1b736d44ceb6950d5dbaa980252954f897f0d74ca4f2e7ed6; output-bytes=226; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: фронтенд собирается без ошибок TypeScript, на «Настройках» видна версия
  CHECK: node build/run.mjs frontend-build
  EXPECT: FRONTEND BUILD OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=02f613bc6975869bd40d1712bc62abb7f4752ae70b74dacd8a5578dd9b6ca068; exit=0; EXPECT=matched; output-sha256=06ef0ef2026f0cbf20a7b5e18cf4778a53769a3313ff05b4deb693f21b97fc59; output-bytes=699; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: прежние сценарии в браузере не сломаны (этап 1, чат с «Настройками», прокрутка)
  CHECK: node build/run.mjs e2e && node build/run.mjs chat && node build/run.mjs no-scroll
  EXPECT: NO-SCROLL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=89c406efeed168dc3dbb6092f3f9ae8458747b4b9d8e00ce234380d1b10ac078; exit=0; EXPECT=matched; output-sha256=d1c3e688f36de770c16290eb9f68cced4212b8919ed905805aef585807350c3c; output-bytes=2795; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: установочник собран (dist/TaskHub-Setup-1.6.0.exe, sha256 совпадает с записанным при сборке, стадия совпадает с текущими исходниками — иначе «пересоберите»);  встроенный Python из сборки сам запускает Task Hub на пробном порту с пустой базой и отвечает /api/health и /api/meta с версией 1.6.0 — значит, все зависимости внутри и интернет на рабочей машине не нужен
  CHECK: node build/make-installer.mjs --verify
  EXPECT: INSTALLER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=57f7587abdb3f8ab68ef04cf6abb37560e2c476b8c6a2e7dfaea8b17894c91ec; exit=0; EXPECT=matched; output-sha256=240ce2204b26c657963377ec19bd2b138ccf073eca481cea2d81de70be250ece; output-bytes=399; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: файл переноса данных собирается из E:\TaskHub только чтением: целостность базы в файле «ok», число задач, целей, статей и записей реестров в файле то же, что в рабочей базе, скриншоты справочника внутри (число файлов то же); база E:\TaskHub открыта только на чтение — проба записи в то же соединение отклоняется (время записи файлов не сравнивается: работающий сервис на 8780 сам пишет в журнал базы)
  CHECK: node build/export-data.mjs --check
  EXPECT: EXPORT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b0e578c4eec6b0b0468cd485533d4ee4d502965188f49cef57c4d875132e6ad9; exit=0; EXPECT=matched; output-sha256=0e0ef3ff9925b9722093f7f8fe11cf1a148678220d05db771a82577224c7d792; output-bytes=409; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: испытание установочника на этом ПК в отдельной папке и на отдельном порту (E:\TaskHub-installtest, 8791), с одним запросом прав администратора: установка с файлом переноса → сервис отвечает, версия 1.6.0, данные перенесены, задание планировщика «при включении, без пароля, без ограничения времени» есть и запущено, ярлыки есть → установка поверх → копия базы в data\backups, токен MCP и данные те же → «Task Hub — проверка» пишет отчёт без ключа → удаление: сервиса, задания и ярлыков нет, data осталась → папка убрана; E:\TaskHub всё это время отвечает на 8780 и не изменился. Результат привязан к sha256 текущего .exe
  CHECK: node build/test-installer.mjs --verify
  EXPECT: INSTALL TEST OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=0499ecff9da66bef88f914c5e981a2cf397266e811d8981a6bd68f1985e0903b; exit=0; EXPECT=matched; output-sha256=30c2fe3a5cd2b3db62c5e28902ff220edacddf072cf55a0232065a7c3fdb0d54; output-bytes=2197; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [ ] G7: на рабочей машине установлено, отчёт «Task Hub — проверка» прислан пользователем и в нём всё «ok» (слова пользователя и дата)
