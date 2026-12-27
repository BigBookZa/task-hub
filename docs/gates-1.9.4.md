# Task Hub 1.9.4 — «Настройки», журнал и Telegram на телефоне — гейты

Часть 2 мобильной версии, шаг 3 из 4. Согласие на все четыре шага и их установку — слова пользователя 26.12.2026
«Погнал всё едлать»; перед каждой установкой — копия базы. Макеты приняты 26.12.2026 (`mockups/phone`: settings,
settings-sec, journal, telegram).

- **«Настройки»:** список разделов с тем, что в них сейчас, внутри — вкладки: день и время, дайджесты, напоминания, Гермес, вход
  (смена пароля, устройства, выход), копии базы, подключения. Необратимое переспрашивает.
- **«Журнал Гермеса»:** действия по дням, «Откатить», поиск и отбор в шторке; «Назад» возвращает к тем же записям.
- **«Гермес в Telegram»:** настоящие тексты сегодняшних дайджестов и что ему можно писать.
- **Пометка «чат», «Telegram», «по расписанию» у действий Гермеса, телефон и компьютер:** раньше у всего, что он делал сам, источник
  был неизвестен. Работает для действий, сделанных начиная с 1.9.4. Лимит за ход и «откатить можно только своё» считаются как прежде.

Прежние реестры: docs/gates-1.9.3.md (открыт G10 — приёмка «Справочника» на телефоне), docs/gates-1.9.2.md (открыт G10 — приёмка
«Оплат» и «Целей»), docs/gates-1.9.1.md (открыт G12 — поле ввода поднимается вместе с клавиатурой), docs/gates-1.9.0.md (открыт G8 —
приёмка первой части), docs/gates-1.8.6.md, docs/gates-1.8.5.md, docs/gates-1.8.4.md (у каждого открыт G9 — пользователь принял).

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, DESIGN.md, VERSION, GATES.md

- [x] G1: клавиатура iPhone и палец: всё прежнее, а теперь и поиск в журнале и смена пароля — поле и кнопка над клавиатурой
  CHECK: node build/run.mjs phone-keys
  EXPECT: PHONE KEYS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=90c3ba2e1ee17b17ee5b5661c3560a381eac5ef8ae30257a74f0c0c2ac2c760a; exit=0; EXPECT=matched; output-sha256=73f96f8dc39d245b6526cb3f3255a732c50091aaa852412cc05a32dda2608c34; output-bytes=764; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: тесты бэкенда проходят целиком, среди них: в журнале видно, откуда попросили Гермеса, а лимит и «откатить только своё» считают действия из любого источника
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=0b4bde3b1871c3bcaad2a27f61c8ddc092dcee3f08d853a1b449830636795684; output-bytes=201; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: фронтенд собирается без ошибок TypeScript, детектор дизайна без замечаний
  CHECK: node build/run.mjs frontend-build && node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b2034ffc85cf331ed70e5d6e6bc8b4992371456d926b675f6cde25c973131db2; exit=0; EXPECT=matched; output-sha256=666430ae69dc1d2b932dcf2a1a207ca204e0202ac583f8d185ada497317171d4; output-bytes=709; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: все сценарии в браузере: настройки, вход, копия базы, подключения, журнал и Telegram на телефоне, на компьютере всё как было
  CHECK: node build/run.mjs e2e-all
  EXPECT: E2E ALL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=d33aea7aecc096bd47297d3fb6421246bed6014e5c21cf91dbd171cf9f3380a5; exit=0; EXPECT=matched; output-sha256=075d44d1ee2833ba6dc231d833996503b300645dea8a6fce66e8d4c832f8fe7c; output-bytes=1260; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: экраны телефона, в том числе новые состояния настроек, журнала и Telegram, на 360, 390 и 430 в обеих темах: нет прокрутки вбок, касание от 44px, ничего не обрезано, контраст от 4,5
  CHECK: node build/run.mjs phone-fit
  EXPECT: PHONE FIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=37288f91e8bc4cbc69991b681ac9bbca03b6860d534995cced34152b399d0f95; exit=0; EXPECT=matched; output-sha256=31b79ce89347ebdc670ef2ec406ba58d59aa9aee50b1659c3653bd6440f83a8a; output-bytes=735; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: компьютерная версия не изменилась: снимки 1440×900, среди них настройки, журнал и Telegram, совпадают с прежней сборкой
  CHECK: node build/desktop-same.mjs
  EXPECT: DESKTOP SAME OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=9675ad00a2ed4f19cb0e8ae69031143a9f3618818ab83d35c5d96171ed15f8af; exit=0; EXPECT=matched; output-sha256=fb9881d04f62e93ed417e195e0bcea711484724902c772436bf25762922ea983; output-bytes=170; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: безопасность не просела: вход и защита, ограничения Гермеса через MCP, статические проверки
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=d1b4f1feaea25e22eaea6ae309c9847e0908ba036a8c50f5866a56c0fcac2b9a; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: комплект для сервера 1.9.4: пакеты под Linux, сценарии с LF, нет .env и базы; код и сайт в нём — те же байты, что в исходниках
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=040001488ecbd4de05f57fc49b506d4fdd92458e33c0ff3646fedb6926b890bf; output-bytes=146; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: на сервере работает 1.9.4: служба активна, вход обязателен, данных не меньше, чем до обновления, https на 4443, Гермес по MCP видит «Оплаты», ночная копия целая и в ней всё, что было к её времени; страница не берётся из старого кэша
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=460eb6e79dbcc6b5d41c972ef72a9fc6a4d2f90fd93d6186c7e984bca38f78cc; output-bytes=2406; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G10: пользователь принял «Настройки», журнал и «Гермес в Telegram» на своём телефоне (его слова и дата)
  EVIDENCE: «Отлично все принимаю» (27.12.2026) — ответ на итог по телефону, где сказано: одного «принимаю» хватит на версии 1.9.0–1.9.5
