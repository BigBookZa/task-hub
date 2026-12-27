# Task Hub 1.9.5 — «Цепочки», «Шаблоны», типы задач и свои реестры на телефоне — гейты

Часть 2 мобильной версии, шаг 4 из 4. Согласие на все четыре шага и их установку — слова пользователя 26.12.2026
«Погнал всё едлать»; перед каждой установкой — копия базы. Макеты приняты 26.12.2026 (`mockups/phone`: chains, chain, templates,
template, type, registry, registry-select, record, board, fields, import, registry-new). После этого шага у каждого раздела на
телефоне свой экран, сжатых страниц компьютера не осталось.

- **«Цепочки»:** список по шаблонам, шаги сверху вниз, «Открыть текущий шаг», связанные записи, архив, сборка из своих задач.
- **«Шаблоны» и типы задач:** шаг шаблона и запуск на дату в шторках, подсказка и чек-лист типа, версии.
- **Свои реестры:** вкладки, поиск, отбор, выбор нескольких, доска, запись, поля, импорт, новый реестр.
- **Гермес собирает шаблон или тип со слов:** в карточке «Подтвердить» видно шаги с днями, подсказку и чек-лист.
- **Старая ошибка, телефон и компьютер:** «Отменить» после удаления шаблона не срабатывало.
- **Во всех шторках телефона** поле, в котором печатают, остаётся на виду над клавиатурой.

Прежние реестры: docs/gates-1.9.4.md (открыт G10 — приёмка настроек, журнала и Telegram), docs/gates-1.9.3.md (открыт G10 — приёмка
«Справочника»), docs/gates-1.9.2.md (открыт G10 — приёмка «Оплат» и «Целей»), docs/gates-1.9.1.md (открыт G12 — поле ввода
поднимается вместе с клавиатурой), docs/gates-1.9.0.md (открыт G8 — приёмка первой части), docs/gates-1.8.6.md, docs/gates-1.8.5.md,
docs/gates-1.8.4.md (у каждого открыт G9 — пользователь принял).

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, DESIGN.md, VERSION, GATES.md

- [x] G1: клавиатура iPhone и палец: всё прежнее, а теперь и шторки цепочек, шаблонов, типов и реестров — поле и кнопка над клавиатурой, найденное под поиском видно
  CHECK: node build/run.mjs phone-keys
  EXPECT: PHONE KEYS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=90c3ba2e1ee17b17ee5b5661c3560a381eac5ef8ae30257a74f0c0c2ac2c760a; exit=0; EXPECT=matched; output-sha256=54ba068a988d9904807b2682d1ff0a3768096f8d88a03d9bf4d318b24ce24539; output-bytes=749; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: тесты бэкенда проходят целиком, среди них: удалённый шаблон возвращается, новый шаблон и тип от Гермеса проверяются сразу, счётчики видов реестра считаются по тем же условиям, что список
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=b5c00bdcf26c55a1878fd6d2dd050c237a2bbe29927ec4508a2ba748dadef70c; output-bytes=201; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: фронтенд собирается без ошибок TypeScript, детектор дизайна без замечаний
  CHECK: node build/run.mjs frontend-build && node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b2034ffc85cf331ed70e5d6e6bc8b4992371456d926b675f6cde25c973131db2; exit=0; EXPECT=matched; output-sha256=c64d5a32c2fc469a868fed8f4414e306aaef2eba92caa524048d156f11311d1d; output-bytes=694; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: все сценарии в браузере: цепочки, шаблоны, типы и свои реестры на телефоне, шаблон со слов через Гермеса, на компьютере всё как было
  CHECK: node build/run.mjs e2e-all
  EXPECT: E2E ALL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=d33aea7aecc096bd47297d3fb6421246bed6014e5c21cf91dbd171cf9f3380a5; exit=0; EXPECT=matched; output-sha256=ef090de5847d744b5e7f162f025dc75618b31f58fc9ffe12ac753a5448fd298c; output-bytes=1277; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: экраны телефона, в том числе новые состояния цепочек, шаблонов, типов и реестров, с данными и пустые, на 360, 390 и 430 в обеих темах: нет прокрутки вбок, касание от 44px, ничего не обрезано, контраст от 4,5
  CHECK: node build/run.mjs phone-fit
  EXPECT: PHONE FIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=37288f91e8bc4cbc69991b681ac9bbca03b6860d534995cced34152b399d0f95; exit=0; EXPECT=matched; output-sha256=51254677d25914c0eba61d9074542842099f9d70abd885f012f065ed9a5e8c1d; output-bytes=720; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: компьютерная версия не изменилась: снимки 1440×900, среди них цепочки, шаблоны, типы и реестры, совпадают с прежней сборкой
  CHECK: node build/desktop-same.mjs
  EXPECT: DESKTOP SAME OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=9675ad00a2ed4f19cb0e8ae69031143a9f3618818ab83d35c5d96171ed15f8af; exit=0; EXPECT=matched; output-sha256=82a7d03ed4eb3fb8d68e92d0c10c71402a4ff05f96aa327cdac6c07e61e26c95; output-bytes=169; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: безопасность не просела: вход и защита, ограничения Гермеса через MCP, статические проверки
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=b78f38b54b6c5c40e06c30d78685c36d5990dda13c4cb044b67abbbad8b3b3c8; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: комплект для сервера 1.9.5: пакеты под Linux, сценарии с LF, нет .env и базы; код и сайт в нём — те же байты, что в исходниках
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=91b10089b19ba52f9c977fa06a7ce89a55a326f45f6e6d2ba6eca824cb25d34b; output-bytes=146; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: на сервере работает 1.9.5: служба активна, вход обязателен, данных не меньше, чем до обновления, https на 4443, Гермес по MCP видит «Оплаты», ночная копия целая и в ней всё, что было к её времени; страница не берётся из старого кэша
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=ed13f2de72e111a106ebc13ac33f041d793d66498264f10e878b4533dc696696; output-bytes=2406; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G10: пользователь принял «Цепочки», «Шаблоны» и свои реестры на своём телефоне (его слова и дата)
  EVIDENCE: «Отлично все принимаю» (27.12.2026) — ответ на итог по телефону, где сказано: одного «принимаю» хватит на версии 1.9.0–1.9.5

- [x] G11: живой Гермес на сервере знает новые действия create_type и create_template: в журнале профиля taskhub свежая регистрация после 1.9.5, в кэше описаний есть оба действия (сейчас держит описания с 23.12.2026; обновить их — только с «да» пользователя, способ — docs/architecture.md, «Описания инструментов Гермес читает один раз»)
  EVIDENCE: 27.12.2026, согласие — тот же ответ «Отлично все принимаю» на вопрос Q1. deploy/server/hermes_refresh.sh на сервере, 02:55:29–02:57:19 МСК (1 мин 50 с): REFRESH OK, в журнале профиля taskhub «registered 46 tool(s)» в 02:57:18, в кэше описаний есть create_template, create_type и «Напомни в 15:30». Процесс шлюза прежний (с 23.12.2026), config.yaml байт в байт прежний, бот в Telegram не отключался
