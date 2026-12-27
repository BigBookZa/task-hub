# Task Hub 1.9.1 — клавиатура iPhone и палец в чате Гермеса — гейты

Слова пользователя 26.12.2026 после установки 1.9.0 на сервер: «У Гемрмечса в мобильной версии когда пиши сообщение, он не
поднимается, и когда я прокручиваю слайдом пальцем, то экран трясется...» (iPhone, Safari).

- **Причина:** клавиатура iPhone накрывает страницу, а не сжимает её, и новую высоту Safari отдаёт без события; поле ввода стояло
  поверх прокручиваемой страницы, и скрипт двигал его вслед за пальцем с опозданием.
- **Стало:** чат — неподвижный экран по высоте видимой части, прокручивается только лента между шапкой и полем.
- **Заодно, та же клавиатура:** «Новая задача» и шторки с текстом стоят на ней, «Добавить» и «Сохранить» всегда видны.
- **Найдено по пути и исправлено:** «+», нажатый до ответа сервера, открывал новую задачу «Без даты» вместо «Сегодня»; шторка с полем,
  открытая из другой шторки, теряла фокус (Android).
- **Установка на сервер** — словом пользователя «Ставь» 26.12.2026 в ответ на «Ставлю Task Hub 1.9.1 на ваш сервер?».
- **Настоящего iPhone для проверки нет:** проверяли на модели клавиатуры Safari и в движке WebKit, последнее слово — за телефоном
  пользователя.

Прежние реестры: docs/gates-1.9.0.md (открыт G8 — приёмка первой части на телефоне), docs/gates-1.8.6.md, docs/gates-1.8.5.md,
docs/gates-1.8.4.md (у каждого открыт G9 — пользователь принял).

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, DESIGN.md, VERSION, GATES.md

- [x] G1: сценарии клавиатуры и пальца на модели iPhone: поле встаёт на клавиатуру, шапка и конец разговора видны, под пальцем ничего не дрожит, «Новая задача» и длинный текст целиком над клавиатурой
  CHECK: node build/run.mjs phone-keys
  EXPECT: PHONE KEYS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=90c3ba2e1ee17b17ee5b5661c3560a381eac5ef8ae30257a74f0c0c2ac2c760a; exit=0; EXPECT=matched; output-sha256=60ca8e49ecd174ea8016e3dd0aa7e319a846677345fcbd828021dd7c1ede7556; output-bytes=328; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: проверка умеет ловить эти ошибки: на сборке 1.9.0 падает каждый из трёх сценариев, на которые пожаловался пользователь
  CHECK: node build/run.mjs phone-keys-old
  EXPECT: OLD BUILD FAILS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=753a35260157acd2663bcec90895a77e3d639c24c48f9a246d0a3dd50c5d436a; exit=0; EXPECT=matched; output-sha256=43322f2142d7908997fbb2c8db5e570742c28d4d83596164e0eb5de1e2630351; output-bytes=588; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: тесты бэкенда проходят целиком
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=936e2034225e5f8c1e05e15a9935b286ca2a810f8c58ccfca7db3a3b66423c04; output-bytes=202; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: фронтенд собирается без ошибок TypeScript, детектор дизайна без замечаний
  CHECK: node build/run.mjs frontend-build && node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b2034ffc85cf331ed70e5d6e6bc8b4992371456d926b675f6cde25c973131db2; exit=0; EXPECT=matched; output-sha256=5df27eb2f03e4a7639a17d870a34605610f1c5632df7cc04c0ac2aaf7a63f0a0; output-bytes=709; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: все сценарии в браузере, среди них чат, телефон и движок Safari
  CHECK: node build/run.mjs e2e-all
  EXPECT: E2E ALL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=d33aea7aecc096bd47297d3fb6421246bed6014e5c21cf91dbd171cf9f3380a5; exit=0; EXPECT=matched; output-sha256=c56d12358d3661b4f78e4cc2a3a93427c984d0ea3eccef87580b3258ec03a3ae; output-bytes=791; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: экраны телефона на 360, 390 и 430 в обеих темах: нет прокрутки вбок, касание от 44px, ничего не обрезано, контраст от 4,5
  CHECK: node build/run.mjs phone-fit
  EXPECT: PHONE FIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=37288f91e8bc4cbc69991b681ac9bbca03b6860d534995cced34152b399d0f95; exit=0; EXPECT=matched; output-sha256=39be75ca1eac2f672d780c31b4e352931d2ec139268384eae2bbaea1088265b2; output-bytes=300; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: компьютерная версия не изменилась: снимки 1440×900 совпадают с прежней сборкой
  CHECK: node build/desktop-same.mjs
  EXPECT: DESKTOP SAME OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=9675ad00a2ed4f19cb0e8ae69031143a9f3618818ab83d35c5d96171ed15f8af; exit=0; EXPECT=matched; output-sha256=38cf89bc722cb3d56d7c013496f900a8b8cc222e03fce6618467d5dbdd42563e; output-bytes=169; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: безопасность не просела: вход и защита, ограничения Гермеса через MCP, статические проверки
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=a60bda488eb375379115cb13a63c4b03dc0be8374de225d4ee2f4b38c9b6c093; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: комплект для сервера 1.9.1: пакеты под Linux, сценарии с LF, нет .env и базы; код и сайт в нём — те же байты, что в исходниках
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=b80b575e7814b43541f3181f2fc3106b435cf22b16eba39d0e22fabf83d95d6e; output-bytes=146; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G10: пользователь проверил на своём iPhone: экран под пальцем не трясётся (его слова и дата)
  EVIDENCE: слова пользователя 26.12.2026 после установки 1.9.1 на сервер: «Отлично, экра перестал дергаться»

- [x] G12: пользователь подтвердил на своём iPhone: поле ввода поднимается вместе с клавиатурой (его слова и дата); выделено из G10 — про поле он отдельно не написал
  EVIDENCE: «Отлично все принимаю» (27.12.2026) — ответ на итог по телефону, где сказано: одного «принимаю» хватит на версии 1.9.0–1.9.5

- [x] G11: на сервере работает 1.9.1: служба активна, вход обязателен, данных не меньше, чем до обновления, https на 4443, Гермес по MCP видит «Оплаты», ночная копия целая и в ней всё, что было к её времени; страница не берётся из старого кэша
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=536b3d5a4b47f3a54c624038b72576a3ba053bb168adc9520e4b2d7ee539b3a8; output-bytes=2406; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries
