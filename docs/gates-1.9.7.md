# Task Hub 1.9.7 — «Готово» в «Переносах», экран обновляется сам — гейты

Шаг 1 схемы из пяти (идеи 2 и 3). Согласие на правку и установку — «Мне нравится экскизы, которые ты предлагал, думаю качесвто
будет такое, поэтому делай. проверяй, и если ок сразу выкатывай» пользователя 27.12.2026. Работа без субагентов — «делай без
субаегнвто», «это важно» (27.12.2026).

- **«Переносы»:** задачу закрывают сразу — «Готово» и кружок на компьютере, кружок и «Готово» за точками на телефоне.
- **Экран обновляется сам:** сделанное на телефоне, на другом компьютере или Гермесом видно без F5; вкладка со вчера переходит
  на сегодня; после обновления Task Hub страница открывается заново. Набранное и открытое окно не сбиваются.
- **«Отменить» в сообщении** отменяет своё действие, а не последнее: при двух живых экранах это разные действия.

Прежние реестры: docs/gates-1.9.0.md … docs/gates-1.9.5.md закрыты. Открыто «пользователь принял»: G10 в docs/gates-1.9.6.md, G9 в
docs/gates-1.8.4.md, docs/gates-1.8.5.md, docs/gates-1.8.6.md.

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, deploy/**, DESIGN.md, VERSION, GATES.md

- [x] G1: сценарии в браузере проходят целиком, среди них новые (live): два открытых экрана показывают одно и то же, переход на сегодня, начатое цело, новая версия, «Отменить» отменяет своё, «Готово» в «Переносах»
  CHECK: node build/run.mjs e2e-all
  EXPECT: E2E ALL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=d33aea7aecc096bd47297d3fb6421246bed6014e5c21cf91dbd171cf9f3380a5; exit=0; EXPECT=matched; output-sha256=397e1328e8cc9a1b14e22b07569dba9ff18b00f497d81c0e25b53633bd0f6c9a; output-bytes=1306; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: клавиатура iPhone и палец на телефоне — всё прежнее
  CHECK: node build/run.mjs phone-keys
  EXPECT: PHONE KEYS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=90c3ba2e1ee17b17ee5b5661c3560a381eac5ef8ae30257a74f0c0c2ac2c760a; exit=0; EXPECT=matched; output-sha256=7afa7cb803cce7583710b718e49334d18f1cb69f9e9d958aee4b4b9c5d6dce6c; output-bytes=749; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: тесты бэкенда проходят целиком, среди них счётчик изменений: растёт после записи откуда угодно, чтение и отметки входа его не двигают
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=3774ee410a9bcd87b967808185a2b731735ba3cc56b92d7b182f45f4447f99f9; output-bytes=201; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: фронтенд собирается без ошибок TypeScript, детектор дизайна без замечаний
  CHECK: node build/run.mjs frontend-build && node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b2034ffc85cf331ed70e5d6e6bc8b4992371456d926b675f6cde25c973131db2; exit=0; EXPECT=matched; output-sha256=714b4c9565bb545b624d6939e6886b5343b1d46a8cf72e7cc686cd5c6faa2a5b; output-bytes=694; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: экраны телефона помещаются на 360, 390 и 430 в обеих темах
  CHECK: node build/run.mjs phone-fit
  EXPECT: PHONE FIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=37288f91e8bc4cbc69991b681ac9bbca03b6860d534995cced34152b399d0f95; exit=0; EXPECT=matched; output-sha256=899238518a32e3f96bb6dc8fcaa78a2145870ce2c24698d642e2d7ed7348d990; output-bytes=720; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: остальная компьютерная версия не изменилась: снимки 1440×900 совпадают с прежней сборкой, кроме «Готово» в «Переносах»
  CHECK: node build/desktop-same.mjs
  EXPECT: DESKTOP SAME OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=9675ad00a2ed4f19cb0e8ae69031143a9f3618818ab83d35c5d96171ed15f8af; exit=0; EXPECT=matched; output-sha256=82a7d03ed4eb3fb8d68e92d0c10c71402a4ff05f96aa327cdac6c07e61e26c95; output-bytes=169; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: безопасность не просела: вход и защита, ограничения Гермеса через MCP, статические проверки
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=ae6ea7979edc0e7dc05ff3f741e3d2e52c487751774a58c5b7fdc7ee9f3c5b49; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: комплект для сервера 1.9.7: пакеты под Linux, сценарии с LF, нет .env и базы; код и сайт в нём — те же байты, что в исходниках
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=7af10e2fad0e3f90f48915e28086adbc330d44cefb58adf9159bcbe469d76827; output-bytes=146; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: на сервере работает 1.9.7: служба активна, вход обязателен, данных не меньше, чем до обновления, https на 4443, Гермес по MCP видит «Оплаты», ночная копия целая и в ней всё, что было к её времени; страница не берётся из старого кэша
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=c117af8da3b51a481eabf5a7161517754c4c5c01735741b5ed4be394a35ea3f0; output-bytes=2406; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G10: пользователь принял «Готово» в «Переносах» и экран, который обновляется сам (его слова и дата)
  EVIDENCE: «Примаю все» — пользователь, 27.12.2026, в ответ на перечень непринятых версий 1.8.4–1.8.6, 1.9.6–1.9.8, 1.9.10 и 1.9.11
