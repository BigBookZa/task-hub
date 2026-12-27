# Task Hub 1.9.10 — «Часы в дне» — гейты

Шаг 5 схемы, первая часть (идея 14); вторая — 1.9.11 «Цепочки» (идеи 4 и 5). Решения, согласие на работу, проверку и установку на
сервер — «Все принимаю» пользователя 27.12.2026 на вопросы Q1–Q7. Работа без субагентов.

- **Q1 А:** две версии подряд: 1.9.10 «Часы в дне», 1.9.11 «Цепочки».
- **Q2 Б:** часы числами в заголовках «Утро / День / Вечер» в «Моём дне», на телефоне так же.
- **Q3:** в заголовке весь план части дня; предупреждение на сегодня — от текущего времени; без оценки — отдельным числом;
  многодневная делится поровну.
- **Q4 А:** предложить одну задачу и кнопки «На вечер», «На завтра»; оплаты и задачи с точным временем не предлагать, само ничего не
  переносить; строка в утреннем дайджесте.
- **Q7 да:** ставить на сервер, когда проверки пройдены; копия базы перед установкой; список инструментов Гермеса обновить один раз,
  после 1.9.11.

Открыто «пользователь принял»: G10 в docs/gates-1.9.8.md, docs/gates-1.9.7.md и docs/gates-1.9.6.md, G9 в docs/gates-1.8.4.md,
docs/gates-1.8.5.md, docs/gates-1.8.6.md.

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, mockups/**, DESIGN.md, VERSION, GATES.md

- [x] G1: сценарии в браузере проходят целиком, среди них новые (hours): часы в заголовках, «Сколько займёт?», перенос на вечер и на завтра с отменой, другой день, прошедший день — на компьютере и телефоне
  CHECK: node build/run.mjs e2e-all
  EXPECT: E2E ALL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=d33aea7aecc096bd47297d3fb6421246bed6014e5c21cf91dbd171cf9f3380a5; exit=0; EXPECT=matched; output-sha256=d7d203e9805569c43a6f7603b4b4f641688b4cf5eef0687e9e01b9b844ee01ab; output-bytes=1391; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: клавиатура iPhone и палец на телефоне — прежнее на месте, в шторке «Сколько займёт?» поле и кнопка над клавиатурой
  CHECK: node build/run.mjs phone-keys
  EXPECT: PHONE KEYS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=90c3ba2e1ee17b17ee5b5661c3560a381eac5ef8ae30257a74f0c0c2ac2c760a; exit=0; EXPECT=matched; output-sha256=f581b12efc730cbefd505b0294213efa862c280aa017116fe24703a78f355c0f; output-bytes=749; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: тесты бэкенда проходят целиком, среди них расчёт часов, остаток от текущего времени, многодневные, выбор задачи для переноса, строка дайджеста
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=9c6d713bbd5e6161bcf230a208f0043a7cd0318c2093a1ac00fd74f09d00ac2a; output-bytes=202; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: фронтенд собирается без ошибок TypeScript, детектор дизайна без замечаний
  CHECK: node build/run.mjs frontend-build && node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b2034ffc85cf331ed70e5d6e6bc8b4992371456d926b675f6cde25c973131db2; exit=0; EXPECT=matched; output-sha256=a1d4c3c9540964c5f617c51ae91c57ff1635a8d26e277bd80881974d1fcd0b30; output-bytes=694; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: экраны телефона помещаются на 360, 390 и 430 в обеих темах
  CHECK: node build/run.mjs phone-fit
  EXPECT: PHONE FIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=37288f91e8bc4cbc69991b681ac9bbca03b6860d534995cced34152b399d0f95; exit=0; EXPECT=matched; output-sha256=d21c8a96d39e754b0f602deb7256809ffb2773c0ae6506d9b6ccaba667d6be23; output-bytes=721; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: остальная компьютерная версия не изменилась: снимки 1440×900 совпадают с прежней сборкой, кроме часов в «Моём дне»
  CHECK: node build/desktop-same.mjs
  EXPECT: DESKTOP SAME OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=9675ad00a2ed4f19cb0e8ae69031143a9f3618818ab83d35c5d96171ed15f8af; exit=0; EXPECT=matched; output-sha256=f50fad0007e350ef08507f11915b2a71b976a8d97307acee17604104cc638fd4; output-bytes=169; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: безопасность не просела: вход и защита, ограничения Гермеса через MCP, статические проверки
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=7b73849860b4023863cf286311205f35b39edfdbadf3f68fa2175c456017113f; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: комплект для сервера 1.9.10: пакеты под Linux, сценарии с LF, нет .env и базы; код и сайт в нём — те же байты, что в исходниках
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=7b4f1995d25fb230644fb1df1d5dcf8d7f1db9457b9417a4f57e73cdff3b5b6c; output-bytes=147; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: на сервере работает 1.9.10: служба активна, вход обязателен, данных не меньше, чем до обновления, https на 4443, ночная копия целая, «Слежение» свежее
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=35ad163841f5377eac95d756fef91eae83bee02569fdd7bb52e9a8f0d4c4163e; output-bytes=2873; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G10: пользователь принял «Часы в дне» (его слова и дата)
  EVIDENCE: «Примаю все» — пользователь, 27.12.2026, в ответ на перечень непринятых версий 1.8.4–1.8.6, 1.9.6–1.9.8, 1.9.10 и 1.9.11
