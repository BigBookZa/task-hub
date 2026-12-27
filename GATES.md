# Task Hub 1.9.11 — «Цепочки»: сдвиг и шаблон из цепочки — гейты

Шаг 5 схемы, вторая часть (идеи 4 и 5); первая — 1.9.10 «Часы в дне». Решения, согласие на работу, проверку и установку на
сервер — «Все принимаю» пользователя 27.12.2026 на вопросы Q1–Q7. Работа без субагентов.

- **Q5 А:** перенесли шаг цепочки — в сообщении кнопка «Сдвинуть и остальные 3», решает пользователь; на странице цепочки — «Сдвинуть».
  Сделанные шаги стоят, промежутки сохраняются, «Отменить» возвращает всё сразу; не успеваем к вехе цели — предупреждение.
- **Q6:** шаблон из цепочки — дни «как вышло» или «как планировали», с собой чек-листы, подсказки и статьи; чек-лист не такой, как у
  типа, — отдельный тип, прежний не меняется; число N — `{N}` в названиях.
- **Q7 да:** ставить на сервер, когда проверки пройдены; копия базы перед установкой; Гермес один раз перечитывает список
  инструментов, бот не перезапускается.

Версии 1.8.4–1.9.11 приняты пользователем 27.12.2026. Не закрыты пункты ранних реестров: docs/gates-1.8.0.md (G10), -installer (G7),
-stage2 (G11, G17), -stage4 (G13), -stage5 (G14), -stage6 (G13, G14).

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, mockups/**, DESIGN.md, VERSION, GATES.md

- [x] G1: сценарии в браузере проходят целиком, среди них новые (chainmove): сдвиг цепочки с вехой и отменой, «Сдвинуть и остальные» с одной отменой, шаблон из цепочки — на компьютере и телефоне
  CHECK: node build/run.mjs e2e-all
  EXPECT: E2E ALL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=d33aea7aecc096bd47297d3fb6421246bed6014e5c21cf91dbd171cf9f3380a5; exit=0; EXPECT=matched; output-sha256=1b8358434d20b974528fd60d776a7e1637d006452b4205963ad383bfb39e97b0; output-bytes=1422; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: клавиатура iPhone и палец на телефоне — прежнее на месте, в шторке «Шаблон из цепочки» поле и кнопка над клавиатурой
  CHECK: node build/run.mjs phone-keys
  EXPECT: PHONE KEYS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=90c3ba2e1ee17b17ee5b5661c3560a381eac5ef8ae30257a74f0c0c2ac2c760a; exit=0; EXPECT=matched; output-sha256=9afde4e75fd6e739e0dac14897ccaaf142a7d211cda7e3d034bd76c6327fa2ad; output-bytes=749; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: тесты бэкенда проходят целиком, среди них промежутки и сделанные шаги, просроченная цепочка, многодневный шаг, общая отмена, веха, дни и свой тип в шаблоне
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=6cb0c350939ed51a4d9ee4f25dfb01516652aac7dd5f1e093ff730f56c12111b; output-bytes=203; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: фронтенд собирается без ошибок TypeScript, детектор дизайна без замечаний
  CHECK: node build/run.mjs frontend-build && node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b2034ffc85cf331ed70e5d6e6bc8b4992371456d926b675f6cde25c973131db2; exit=0; EXPECT=matched; output-sha256=9f781ff07a2f6c587fccadd412084dd03f48ad6b3dbaea74a5a85e26135cdc79; output-bytes=694; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: экраны телефона помещаются на 360, 390 и 430 в обеих темах
  CHECK: node build/run.mjs phone-fit
  EXPECT: PHONE FIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=37288f91e8bc4cbc69991b681ac9bbca03b6860d534995cced34152b399d0f95; exit=0; EXPECT=matched; output-sha256=7489dcd6146d235f017715b57359cee574ab33327aa38a26cabd76f3d63bd278; output-bytes=721; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: остальная компьютерная версия не изменилась: снимки 1440×900 совпадают с прежней сборкой, кроме новых кнопок у цепочки
  CHECK: node build/desktop-same.mjs
  EXPECT: DESKTOP SAME OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=9675ad00a2ed4f19cb0e8ae69031143a9f3618818ab83d35c5d96171ed15f8af; exit=0; EXPECT=matched; output-sha256=5cb7b26ddad81c7992adbee2f466e8cb9f604e7c0fb46d8f7ff113832b89075f; output-bytes=170; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: безопасность не просела: вход и защита, ограничения Гермеса через MCP, статические проверки
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=9ad9e3dfcb459be113b34ae0d6d0d6d02ab1bc8d9e15e326d8e47ac2a8a542b2; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: комплект для сервера 1.9.11: пакеты под Linux, сценарии с LF, нет .env и базы; код и сайт в нём — те же байты, что в исходниках
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=bd2c36103d5419dd3dca49ba09a5bcbf00c97d98f7ef28ea5ace45686dd4af1b; output-bytes=147; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: на сервере работает 1.9.11: служба активна, вход обязателен, данных не меньше, чем до обновления, https на 4443, ночная копия целая, «Слежение» свежее
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=b7a451f6a3c1c1a0238610ed886ea5a2d4e7c6440cf76a1d4fe59096c47bd685; output-bytes=2873; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G10: пользователь принял «Цепочки» (его слова и дата)
  EVIDENCE: «Примаю все» — пользователь, 27.12.2026, в ответ на перечень непринятых версий 1.8.4–1.8.6, 1.9.6–1.9.8, 1.9.10 и 1.9.11
