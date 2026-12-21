# Gates: этап 1 — ядро Task Hub

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, GATES.md, .gitignore, README.md

Scope: этап 1 из docs/architecture.md — задачи, «Мой день», переносы 00:00, беклог и идеи, цепочки, шаблоны и типы
задач, карточка задачи (подсказка, чек-лист с подпунктами, «Что сделано», комментарии, история), журнал с откатом
любого изменения, настройки дня, MCP-сервер для Гермеса. Вид — по DESIGN.md и принятым макетам.

- [x] G1: тесты бэкенда проходят: задачи, цепочки и блокировки, шаблон на дату, чек-лист с подпунктами, переносы в 00:00 по часовому поясу, история и откат с конфликтом
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=881f48ce117d7fe3195d71bce0ff2fd8b4eb700e70f2c30fe17bc6d101ccebe2; output-bytes=131; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=73900b80d641/52 entries

- [x] G2: MCP-сервер отвечает по токену, без токена отказывает, инструменты меняют данные через те же сервисы и пишут историю с источником «Гермес»
  CHECK: node build/run.mjs mcp-smoke
  EXPECT: MCP OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b17ab4216ca8ebbc4995014145d983d04220e06eec3f3b2277da4becd9864387; exit=0; EXPECT=matched; output-sha256=d67172eb1e80c6aded265026d5b1851aa24502d059bc23ea1b48ce7ac6998841; output-bytes=144; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=73900b80d641/52 entries

- [x] G3: фронтенд собирается без ошибок типов
  CHECK: node build/run.mjs frontend-build
  EXPECT: FRONTEND BUILD OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=02f613bc6975869bd40d1712bc62abb7f4752ae70b74dacd8a5578dd9b6ca068; exit=0; EXPECT=matched; output-sha256=8418fe8be480bb45fd6ba1f00b6385c6ecd5ed9ee4fe9e007d19299324f1ddca; output-bytes=699; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=73900b80d641/52 entries

- [x] G4: сценарий этапа в браузере проходит: шаблон «Партия» на дату → задачи в «Моём дне» → шаг 2 ждёт шаг 1 → готово снимает блокировку → чек-лист с подпунктами и «Что сделано» → перенос после полуночи → разбор переноса → откат из журнала
  CHECK: node build/run.mjs e2e
  EXPECT: E2E OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=991780c5b5b4b8d6e1f212766ad9328732a4d0b646a3031724de087a03680d0e; exit=0; EXPECT=matched; output-sha256=271540a05eb623929f2271616335cbb8dc5b7d2bd5704b91ef54a2648b5ca436; output-bytes=632; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=73900b80d641/52 entries

- [x] G5: ни одна страница не прокручивается целиком на 1366×768 и 1920×1080, с данными и пустая (положительный контроль 1000×500 ловит прокрутку)
  CHECK: node build/run.mjs no-scroll
  EXPECT: NO-SCROLL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=0f648faf0ae3cde7d1d7e7b6a946049ea07ed1eab1100d674d43282a7c5b728a; exit=0; EXPECT=matched; output-sha256=c5ebf21707332cbdf0a554e19bf6af44bb428e0bce0c8dcd6d18c57eccab04fa; output-bytes=660; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=73900b80d641/52 entries

- [x] G6: интерфейс не расходится с DESIGN.md (детектор impeccable по frontend/src — пусто)
  CHECK: node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=c178dd2a5f23db99a80993b38c1545213e4395a189c3f2f061e5d358e37a2b4c; exit=0; EXPECT=matched; output-sha256=a866617e9d0d52b9bc070474ac11314b82562180810d4b6661f3e27a4c3407fe; output-bytes=10; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=73900b80d641/52 entries

- [x] G7: экраны этапа сверены со снимками макетов рядом (склейки в build/compare/), расхождения исправлены или записаны
  EVIDENCE: 21.12.2026 — 18 склеек «макет | приложение» (9 экранов × светлая и тёмная тема, 1440×900, демо-база),
    build/compare/index.html, собраны e2e/compare.mjs. Просмотрены все. Исправлено по сверке: время в настройках
    и дата запуска шаблона показывались в американском формате (12h, мм/дд) — свои поля ЧЧ:ММ и дд.мм.гггг;
    дальние шаги цепочки помечались «ждёт» — теперь «по плану»; тесные строки шагов шаблона — кнопки по наведению;
    неактивная метка «может Гермес» выглядела активной; шаблоны — по числу запусков. Записано как отличие этапа:
    цели и вехи (этап 4), реестры и блок «Записи реестра» в цепочке (этап 3), чат и предложения Гермеса в панели,
    «Собрать день», «Описать Гермесу», поиск Ctrl K (этап 2), Справочник (этап 5).

- [x] G8: пользователь принял этап 1 (только пользователь, в EVIDENCE — его слова и дата)
  EVIDENCE: 21.12.2026 — «все принимаю» в ответ на раунд вопросов о строке состояния, где Q5 (а): «принять и
    закоммитить этап 1 как есть, строку сделать первой частью этапа 2».
