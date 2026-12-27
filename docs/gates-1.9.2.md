# Task Hub 1.9.2 — «Оплаты» и «Цели» на телефоне — гейты

Часть 2 мобильной версии, шаг 1 из 4. Согласие на все четыре шага и их установку — слова пользователя 26.12.2026
«Погнал всё едлать» в ответ на план (1.9.2 «Оплаты» и «Цели», 1.9.3 «Справочник», 1.9.4 «Настройки» и журнал, 1.9.5 цепочки,
шаблоны, типы и свои реестры); перед каждой установкой — копия базы. Макеты приняты 26.12.2026 (`mockups/phone`).

- **«Оплаты»:** список по срокам, «Оплачено» одним касанием, «Балансы», «История оплат» всех сервисов, карточка сервиса, новая
  оплата, правка, «Следить за балансом» с ключом или вручную.
- **«Цели»:** список, карточка с вехами, значение, карточки Гермеса, правка цели и вехи, новая цель, архив, удаление с вопросом.
- **Чат быстрее:** на каждый вызов Гермеса Task Hub заново читал корневые сертификаты (на компьютере 264 мс процессора, на
  сервере 104 мс), теперь один раз на процесс. Нашлось, когда G4 упал под нагрузкой 26.12.2026.
- **Две мелочи на компьютере, найденные в 1.9.0:** полоска цели «по плану» рисовалась кружком с галочкой; знак Task Hub на
  странице входа не был виден в тёмной теме.

Прежние реестры: docs/gates-1.9.1.md (открыт G12 — поле ввода поднимается вместе с клавиатурой), docs/gates-1.9.0.md (открыт G8 —
приёмка первой части на телефоне), docs/gates-1.8.6.md, docs/gates-1.8.5.md, docs/gates-1.8.4.md (у каждого открыт G9 —
пользователь принял).

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, DESIGN.md, VERSION, GATES.md

- [x] G1: клавиатура iPhone и палец: чат, «Новая задача», а теперь и «Новая оплата», «Внести значение», форма цели — поле и кнопка на виду, запись проходит с открытой клавиатурой
  CHECK: node build/run.mjs phone-keys
  EXPECT: PHONE KEYS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=90c3ba2e1ee17b17ee5b5661c3560a381eac5ef8ae30257a74f0c0c2ac2c760a; exit=0; EXPECT=matched; output-sha256=60798f79c56892402561f813d476d503701ac238aa668b71a702dc385677b2ce; output-bytes=763; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: тесты бэкенда проходят целиком, среди них «История оплат» реестра, пополнения баланса и то, что сертификаты читаются один раз на процесс, а не на каждый вызов Гермеса
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=4d5005a29de346900661c7bb6886b85ace4f73267d3d4c370c7b6e8d4d2ca2d6; output-bytes=201; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: фронтенд собирается без ошибок TypeScript, детектор дизайна без замечаний
  CHECK: node build/run.mjs frontend-build && node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b2034ffc85cf331ed70e5d6e6bc8b4992371456d926b675f6cde25c973131db2; exit=0; EXPECT=matched; output-sha256=7ff9479779e91129368b256101f4cf284a32415662ee9e3d66e1acaacf0624d5; output-bytes=708; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: все сценарии в браузере: оплата, баланс, цель и веха на телефоне от начала до «Отменить», полоска цели и знак на входе на компьютере, остальное как было
  CHECK: node build/run.mjs e2e-all
  EXPECT: E2E ALL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=d33aea7aecc096bd47297d3fb6421246bed6014e5c21cf91dbd171cf9f3380a5; exit=0; EXPECT=matched; output-sha256=e0095bd3ab2e59cacde668af36bd98717bda28070053d89d56b22f8e123f5521; output-bytes=1259; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: экраны телефона, в том числе 38 новых состояний «Оплат» и «Целей», на 360, 390 и 430 в обеих темах: нет прокрутки вбок, касание от 44px, ничего не обрезано, контраст от 4,5
  CHECK: node build/run.mjs phone-fit
  EXPECT: PHONE FIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=37288f91e8bc4cbc69991b681ac9bbca03b6860d534995cced34152b399d0f95; exit=0; EXPECT=matched; output-sha256=0ab594dca7136c9bf12ce70e41bb641af216992c3289684e9b5900fb86b46982; output-bytes=735; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: компьютерная версия не изменилась, кроме двух исправленных мелочей: снимки 1440×900 совпадают с прежней сборкой
  CHECK: node build/desktop-same.mjs
  EXPECT: DESKTOP SAME OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=9675ad00a2ed4f19cb0e8ae69031143a9f3618818ab83d35c5d96171ed15f8af; exit=0; EXPECT=matched; output-sha256=ca13be3ab5dcdc3d1ff938249d6d38ec5551d45b969510e230508d136f61938f; output-bytes=170; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: безопасность не просела: вход и защита, ограничения Гермеса через MCP, статические проверки
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=002643bb174ea1badb3770a3da75da8e61fe6e916e977163c2bebb65cfc43ab9; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: комплект для сервера 1.9.2: пакеты под Linux, сценарии с LF, нет .env и базы; код и сайт в нём — те же байты, что в исходниках
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=0d05c1c8533bbb38055ff89ea7505fa3d3a029b3eb76fa84e90adda6b9258e11; output-bytes=146; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: на сервере работает 1.9.2: служба активна, вход обязателен, данных не меньше, чем до обновления, https на 4443, Гермес по MCP видит «Оплаты», ночная копия целая и в ней всё, что было к её времени; страница не берётся из старого кэша
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=64f217d6dfd74b3adf7c0f0ab151c0b17b8436f4bda3641ba947b6bf993b0f30; output-bytes=2406; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G10: пользователь принял «Оплаты» и «Цели» на своём телефоне (его слова и дата)
  EVIDENCE: «Отлично все принимаю» (27.12.2026) — ответ на итог по телефону, где сказано: одного «принимаю» хватит на версии 1.9.0–1.9.5
