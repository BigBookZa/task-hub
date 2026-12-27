# Task Hub 1.9.9 — «Слежение» за сайтами и сервером — гейты

Шаг 4 схемы (идея 13); шаг 3 (Telegram-бот) пользователь снял 27.12.2026, перерасход (идея 7) отложен по Q5. Решения, согласие на
работу, проверку и установку на сервер — «Принимаю все» пользователя 27.12.2026 на вопросы Q1–Q5. Работа без субагентов.

- **Q1 А:** свой раздел «Слежение» в меню, на телефоне — в «Ещё».
- **Q2:** сразу следим за Task Hub и его сертификатом, портами VPN 443 и 8443, диском (с 90 %) и четырьмя программами сервера.
- **Q3 А:** раз в 5 минут; три неудачи подряд — задача и Telegram; заработало — закрывается само; в тихие часы молчит до утра.
- **Q4 А:** за сервером целиком смотрит этот ПК, пока включён, и показывает уведомление Windows.
- **Q5 А:** перерасход отложен.

Открыто «пользователь принял»: G10 в docs/gates-1.9.8.md, docs/gates-1.9.7.md и docs/gates-1.9.6.md, G9 в docs/gates-1.8.4.md,
docs/gates-1.8.5.md, docs/gates-1.8.6.md.

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, deploy/**, DESIGN.md, VERSION, GATES.md

- [x] G1: сценарии в браузере проходят целиком, среди них новые (watch): адрес с проверкой сразу, поломка — задача и число в меню, восстановление закрывает задачу, диск, программы, пауза, удаление — на компьютере и телефоне
  CHECK: node build/run.mjs e2e-all
  EXPECT: E2E ALL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=d33aea7aecc096bd47297d3fb6421246bed6014e5c21cf91dbd171cf9f3380a5; exit=0; EXPECT=matched; output-sha256=88d30cd7e288e89875c3214f54988ca81e7f4933e1fe58425a5e47a89c32c1c8; output-bytes=1363; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: клавиатура iPhone и палец на телефоне — прежнее на месте, у шторки «Новый адрес» поля и кнопка над клавиатурой
  CHECK: node build/run.mjs phone-keys
  EXPECT: PHONE KEYS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=90c3ba2e1ee17b17ee5b5661c3560a381eac5ef8ae30257a74f0c0c2ac2c760a; exit=0; EXPECT=matched; output-sha256=6fa1e4e53db050d66b1964741fd303d16e1d1736941b2f4f011f192073c983fb; output-bytes=749; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: тесты бэкенда проходят целиком, среди них три неудачи подряд, тихие часы, сертификат, запрет внутренних адресов, нет интернета у сервера
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=f57f5115c88d2dbf30a263c13a1d971c71fe6428c71ba36f55416a6b0513682b; output-bytes=202; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: фронтенд собирается без ошибок TypeScript, детектор дизайна без замечаний
  CHECK: node build/run.mjs frontend-build && node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b2034ffc85cf331ed70e5d6e6bc8b4992371456d926b675f6cde25c973131db2; exit=0; EXPECT=matched; output-sha256=36072d4ef0ad6efe691626afb50baa1308a40b3599efd42b1b215be51ebee838; output-bytes=694; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: экраны телефона помещаются на 360, 390 и 430 в обеих темах, среди них пустое «Слежение»
  CHECK: node build/run.mjs phone-fit
  EXPECT: PHONE FIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=37288f91e8bc4cbc69991b681ac9bbca03b6860d534995cced34152b399d0f95; exit=0; EXPECT=matched; output-sha256=6225be96f3989369559836b910ce220c8384f288a283b246c5f601906423f8fb; output-bytes=720; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: остальная компьютерная версия не изменилась: снимки 1440×900 совпадают с прежней сборкой, кроме пункта «Слежение» в меню
  CHECK: node build/desktop-same.mjs
  EXPECT: DESKTOP SAME OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=9675ad00a2ed4f19cb0e8ae69031143a9f3618818ab83d35c5d96171ed15f8af; exit=0; EXPECT=matched; output-sha256=82a7d03ed4eb3fb8d68e92d0c10c71402a4ff05f96aa327cdac6c07e61e26c95; output-bytes=169; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: безопасность не просела: вход и защита, ограничения Гермеса через MCP, статические проверки
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=386f36948c8492b32f7bf205b81db7b882a6a2f7d635d9225557e77907932008; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: комплект для сервера 1.9.9: пакеты под Linux, сценарии с LF, нет .env и базы; код и сайт в нём — те же байты, что в исходниках
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=45d1262c649bb5d6e7c34d85a72cdde864d8aa35cf588fcc8ee5d7874e59bf80; output-bytes=146; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: на сервере работает 1.9.9: служба активна, вход обязателен, данных не меньше, чем до обновления, https на 4443, ночная копия целая; «Слежение» проверяет всё из Q2 и последняя проверка свежая
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=1cdd19cbdc2b31f5c9027932cf31b8de51a52a740dbf9927df317329b396b02a; output-bytes=2870; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G10: сторож на этом ПК: тревога после третьей неудачи и одна, о возвращении — одна, VPN и отсутствие интернета тревоги не дают; задание Windows работает
  CHECK: node build/pc-watch-check.mjs
  EXPECT: PC WATCH OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=c3e7b051fcac159c9b571d6bbf98cade915465526404f2174bb3541638a9b168; exit=0; EXPECT=matched; output-sha256=88e36c6ed8381559feed2ac7f0ba3c101db3ea47ec47451dec5a2d1ad7849109; output-bytes=1131; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G11: пользователь принял «Слежение» (его слова и дата)
  EVIDENCE: «принимаю» — пользователь, 27.12.2026, в ответ на итог 1.9.9 на сервере
