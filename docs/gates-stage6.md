# Gates: этап 6 — профиль Гермеса taskhub, чаты по разделам, цель «результат по вехам»

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, hermes-profile/**, mockups/**, GATES.md

Scope: решения раундов Q1–Q11 от 22.12.2026 («Все принимаю») и макеты chat, kb-chat, goal-result, goal-new
(«Все отлично. Начинай все необходимые этапы», 22.12.2026). В объёме:
- чаты: общий чат дня («Мой день», «Переносы», «Беклог», «Журнал», «Настройки»), каждое утро новый; чаты разделов
  «Цели», «Справочник», «Реестры», «Конвейер»; чаты объектов: задача, цель, статья, реестр. Раздел и объект живут до
  «Новый разговор» или 7 дней тишины;
- «Прошлые разговоры» — список с датой в шапке панели, старый разговор только для чтения; «Новый разговор» — пустой
  с подсказками;
- в ленте разговора — только его действия и предложения (по времени ходов и по задаче, цели, статье);
- статья: вкладки панели «Гермес / История версий / Комментарии», правка приходит карточкой «было/стало»;
- цель «Результат по вехам»: прогресс — доля вех, срок необязательный, «отстаём» — дата следующей вехи прошла без
  отметки; создание с вехами; лесенка и галочки на странице цели; Гермес отмечает веху инструментом MCP;
- на каждом ходе Task Hub шлёт Гермесу только обстановку (дата, какой чат, настройки); правила — в файлах профиля
  (hermes-profile/SOUL.md, AGENTS.md). Пока Task Hub смотрит в профиль default, прежние строки правил остаются;
- строка состояния подписывает, в каком чате идёт ход, и ведёт в него;
- профиль taskhub пользователь создаёт сам по hermes-profile/Инструкция.md; переключение Task Hub на него — после
  его «готово».

Этапы 1–5 — docs/gates-stage1.md … docs/gates-stage5.md (открыты ручные: этап 2 G11, G17; этап 4 G13; этап 5 G14 —
по слову пользователя на последний этап).

- [x] G1: тесты бэкенда проходят, включая чаты (общий чат дня меняется с датой, разделы и объекты, «Новый разговор» закрывает текущий, прошлый разговор только для чтения и не принимает сообщений, 7 дней тишины — новый разговор, в ленте только действия и предложения своего разговора, обстановка без правил для профиля /p/ и с правилами для default, старые разговоры другого адреса Hermes не видны) и цель «результат по вехам» (доля вех, «отстаём» по дате следующей вехи, срок необязателен, создание с вехами одной группой и откат, достигнута после последней вехи, дайджест)
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=7037c6d4a0ff69c2b699010b0d05bb4e4e9965fc249d4a810ee3dbecf5118a1a; output-bytes=226; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: MCP Task Hub работает: 401 без токена, вызов пишет в журнал от Гермеса, в списке инструментов есть отметка вехи
  CHECK: node build/run.mjs mcp-smoke
  EXPECT: MCP OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b17ab4216ca8ebbc4995014145d983d04220e06eec3f3b2277da4becd9864387; exit=0; EXPECT=matched; output-sha256=2d086b154cd6535b6c3eb0dd2c0f165fb38196492a1c4d0b2f8c7095e54aeafa; output-bytes=282; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: фронтенд собирается без ошибок TypeScript
  CHECK: node build/run.mjs frontend-build
  EXPECT: FRONTEND BUILD OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=02f613bc6975869bd40d1712bc62abb7f4752ae70b74dacd8a5578dd9b6ca068; exit=0; EXPECT=matched; output-sha256=4e6aceadd90f491dac6b816a5b6d64cda62258e0312bc51c08ba58d29c542063; output-bytes=699; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: чат в браузере (поддельный Hermes): подпись чата в шапке панели по странице («Общий чат · дата», «Цели», «Цель · имя», «Статья · имя», «Задача»), «Новый разговор» очищает ленту и показывает подсказки, «Прошлые разговоры» открывает старый только для чтения с «К текущему», на статье вкладки «Гермес / История версий / Комментарии» и карточка правки в чате статьи, прежние сценарии чата не сломаны
  CHECK: node build/run.mjs chat
  EXPECT: CHAT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=ea00741199ae96849526629fe35ddbe099d77f2385293d84015bf7dd77457b29; exit=0; EXPECT=matched; output-sha256=679b7952ba1162ade03c1182b3b65b69c8dd10ea48c5aa2dafb900488c0bf280; output-bytes=1387; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: сценарий целей в браузере, включая «Результат по вехам»: создание с тремя вехами без срока, лесенка и «0 из 3 вех», галочка у вехи даёт «1 из 3» и строку в журнале, прежние виды не сломаны
  CHECK: node build/run.mjs goals
  EXPECT: GOALS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=79fdf7f66f2015e88ef24e460c8dc911101d6b8539489efef219147c1f84937a; exit=0; EXPECT=matched; output-sha256=e1cb156384cd3dcb98fcd393d6165354a5bf4e3f1f20e519457995d7a9d7d798; output-bytes=1013; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: ни один экран не прокручивается на 1366×768 и 1920×1080, с данными и пустой базой — включая страницу цели с панелью Гермеса, статью с вкладками панели и список прошлых разговоров
  CHECK: node build/run.mjs no-scroll
  EXPECT: NO-SCROLL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=0f648faf0ae3cde7d1d7e7b6a946049ea07ed1eab1100d674d43282a7c5b728a; exit=0; EXPECT=matched; output-sha256=2552699b26cd8294e18c62b2b0a5c5d7ea54acc130a3e24812daa8418fbd8c14; output-bytes=777; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: сценарий этапа 1 не сломан
  CHECK: node build/run.mjs e2e
  EXPECT: E2E OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=991780c5b5b4b8d6e1f212766ad9328732a4d0b646a3031724de087a03680d0e; exit=0; EXPECT=matched; output-sha256=6f1768082dd03bc280a44fd5409e3e9ab4ca357c207ed12499f9628534eace0c; output-bytes=632; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: строка состояния Гермеса не сломана
  CHECK: node build/run.mjs hbar
  EXPECT: HBAR OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=0268af510dc4624929cd9f6d8539e16f46ebd5df55991e4028cb15be0cee00ad; exit=0; EXPECT=matched; output-sha256=fda1d13ddd8185321c1717348e666b1d2a933fdbd582cef318ef2f0dd938a01f; output-bytes=428; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: сценарий реестров не сломан
  CHECK: node build/run.mjs registries
  EXPECT: REGISTRIES OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=600eecaadf4b91548714bd95f347273859852daf1b28feb94235e98e05161060; exit=0; EXPECT=matched; output-sha256=8518e8f2d097e145408ddb3e0bc34334a5264973aca3e30a7d67a88cd17629e7; output-bytes=910; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G10: сценарий справочника не сломан
  CHECK: node build/run.mjs kb
  EXPECT: KB OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=43e891ab67a541553413d58cc589724192d73f98c923a0ed70f8b0692fd06221; exit=0; EXPECT=matched; output-sha256=b04d1d9721bceb4b479afd54d6ec49b2390a491279a4d7b99f207de993ee66ee; output-bytes=816; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G11: детектор дизайна не находит нарушений, положительный контроль срабатывает
  CHECK: node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=c178dd2a5f23db99a80993b38c1545213e4395a189c3f2f061e5d358e37a2b4c; exit=0; EXPECT=matched; output-sha256=a866617e9d0d52b9bc070474ac11314b82562180810d4b6661f3e27a4c3407fe; output-bytes=10; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G12: рабочий Task Hub на E:/TaskHub (порт 8780) выложен с этапом 6: список разговоров по разделу, предпросмотр цели «результат по вехам» без записи в базу, MCP с отметкой вехи; число целей и разговоров до и после пробы одно и то же
  CHECK: node build/run.mjs deployed-chat
  EXPECT: DEPLOYED CHAT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=e9225c5802aaba1e09a33c146409dddf8ad334851674663eaff3fe02ecd357a8; exit=0; EXPECT=matched; output-sha256=e203ae752a951599415be04296eb77cd975dca243f58f0e3b0b0f29053b9c0db; output-bytes=255; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [ ] G13: Task Hub переключён на профиль taskhub (после «готово» пользователя): адрес /p/taskhub с ключом, SOUL.md и AGENTS.md профиля совпадают с hermes-profile/, навыков нет, в файлах и памяти профиля нет правил 1С, инструменты api_server — taskhub, memory, session_search, web; в новой сессии Гермес находит пробную задачу через MCP, называет навыки «НЕТ», сессия записана в state.db профиля taskhub, а не default (собранный промпт Hermes для API-сессий не сохраняет — проверяется по файлам и ходу)
  CHECK: node build/live-profile.mjs
  EXPECT: LIVE PROFILE OK

- [ ] G14: рабочий вариант этапа 6 принят пользователем — его слова и дата (по слову пользователя от 22.12.2026 — на последнем этапе)
