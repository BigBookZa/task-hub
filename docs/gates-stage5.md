# Gates: этап 5 — справочник

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, mockups/**, GATES.md

Scope: справочник по решениям раунда Q1–Q10 от 22.12.2026 («Все принимаю») и макетам kb, kb-edit, kb-compare
(«Принимаю», 22.12.2026). Пользователь 22.12.2026: «Что нужно проверять, оставим на последний этап. Давай сначала все
реализуем». В объёме:
- статьи двух видов (инструкция, экспресс-справка), раздел — свободный текст с подсказкой, порядок перетаскиванием;
- Markdown с просмотром, скриншоты по Ctrl+V и перетаскиванием (PNG, JPG, WebP, GIF до 10 МБ) в data/files;
- каждое «Сохранить» с изменённым текстом — версия с подписью; «Сравнить» (удалено / добавлено, «Только изменения»),
  «Вернуть» — новой версией;
- правки Гермеса: «только предлагать» — карточка на статье и в «Подтвердить» (Принять / Изменить / Отклонить),
  счётчик у «Справочника»; «менять сам» — версия «Гермес» с откатом; принятая — «Гермес, вы приняли»;
  вписанная вами правка закрывает карточку как «учтено в версии N»;
- ссылки: задача (несколько статей), тип («Подробнее в Справочнике →»), шаг шаблона (задачи цепочки получают
  статью сами), реестр; «Используется в» у статьи;
- комментарии: своя лента статьи, «В статью» у комментария задачи, вкладка «Комментарии» — все комментарии статей;
- поиск по названию и тексту без учёта регистра и «ё», совпадение в названии выше, кусок текста с подсветкой;
- MCP: search_articles, get_article, propose_article_edit, comment_article; create_article и link_article через
  propose_changes; в get_task — статьи задачи;
- удаление статьи с подтверждением и откатом (ссылки возвращаются); отдельная вкладка /kb/:id;
- демо-данные из макета; рабочая база стартует пустой.

Этапы 1–4 — docs/gates-stage1.md … docs/gates-stage4.md (открыты ручные: этап 2 G11, G17; этап 4 G13 — по слову
пользователя оставлены на последний этап).

- [x] G1: тесты бэкенда проходят, включая справочник: создание и правка статьи с версиями и подписью, «Вернуть» новой версией, откат сохранения и удаления (со ссылками), поиск без учёта регистра и «ё» с порядком «название выше», ссылки задачи / типа / шага / реестра и статьи задачи цепочки по шагу, «Используется в», загрузка скриншота (тип по содержимому, отказ на 10 МБ+ и не-картинке), правка Гермеса в режиме «предлагать» (карточка с кусками «было/стало», принять → версия «Гермес, вы приняли», текст уже изменился → ошибка в карточке) и «менять сам» (версия «Гермес», откат), «учтено в версии N», комментарии и «В статью», MCP-инструменты справочника
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=f68b3146490684a23e36f1bc8f7081e878ddd110ef7a090ba731b83b00c6b32c; output-bytes=226; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: MCP Task Hub работает: 401 без токена, вызов пишет в журнал от Гермеса, инструменты целей и справочника в списке
  CHECK: node build/run.mjs mcp-smoke
  EXPECT: MCP OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b17ab4216ca8ebbc4995014145d983d04220e06eec3f3b2277da4becd9864387; exit=0; EXPECT=matched; output-sha256=25c5e5d083ac0eac57f32269ef13f1ca63632f01f7774ea392ba45146500d418; output-bytes=282; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: фронтенд собирается без ошибок TypeScript
  CHECK: node build/run.mjs frontend-build
  EXPECT: FRONTEND BUILD OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=02f613bc6975869bd40d1712bc62abb7f4752ae70b74dacd8a5578dd9b6ca068; exit=0; EXPECT=matched; output-sha256=636ba7fa2874b6adf3f3206e296822d09e8db5ae3a2bfd7a730a6e6beb723252; output-bytes=699; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: сценарий справочника в браузере: пусто → «+ Статья» (раздел, Markdown, скриншот вставкой из буфера, просмотр) → статья с картинкой → правка и «Сохранить версию 2» с подписью → «Сравнить» показывает удалённое и добавленное → «Вернуть v1» даёт версию 3 → ссылка из задачи и «Используется в» → статья шага шаблона у задачи запущенной цепочки, «Подробнее в Справочнике» у типа → поиск находит по слову в тексте → комментарий «В статью» из задачи → «Удалить» с подтверждением и «Отменить» возвращает статью со ссылкой; демо: карточка правки Гермеса на статье с «было/стало», «Принять» даёт версию «Гермес, вы приняли», «Изменить» открывает правку с его текстом
  CHECK: node build/run.mjs kb
  EXPECT: KB OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=43e891ab67a541553413d58cc589724192d73f98c923a0ed70f8b0692fd06221; exit=0; EXPECT=matched; output-sha256=b1d2a69aed47ec3377a5892828037317ba84aaa2acc3ad19d605f7d809124d0d; output-bytes=816; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: ни один экран не прокручивается на 1366×768 и 1920×1080, с данными и пустой базой — включая справочник (список, статья, правка, новая статья, сравнение, вкладки «Экспресс-справка» и «Комментарии»)
  CHECK: node build/run.mjs no-scroll
  EXPECT: NO-SCROLL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=0f648faf0ae3cde7d1d7e7b6a946049ea07ed1eab1100d674d43282a7c5b728a; exit=0; EXPECT=matched; output-sha256=6a01cfd50c3fd9bac1c702c1a09d74b645e45fd66fe8f95ba30d6d609c6958b8; output-bytes=777; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: сценарий этапа 1 не сломан
  CHECK: node build/run.mjs e2e
  EXPECT: E2E OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=991780c5b5b4b8d6e1f212766ad9328732a4d0b646a3031724de087a03680d0e; exit=0; EXPECT=matched; output-sha256=a11426a3166ae7dc25a1f90fd7a2adc23128aa9ae28739659fd9b3781024a39b; output-bytes=632; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: строка состояния Гермеса не сломана
  CHECK: node build/run.mjs hbar
  EXPECT: HBAR OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=0268af510dc4624929cd9f6d8539e16f46ebd5df55991e4028cb15be0cee00ad; exit=0; EXPECT=matched; output-sha256=fc508ba3f9a3e595ba71b09ef6fe651cd15d81733f30cafe5a45c08bc4e3d9ce; output-bytes=428; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: сценарий реестров не сломан
  CHECK: node build/run.mjs registries
  EXPECT: REGISTRIES OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=600eecaadf4b91548714bd95f347273859852daf1b28feb94235e98e05161060; exit=0; EXPECT=matched; output-sha256=ccc0f949ed2cb35421b6151074b629afa2b46b8395fdbafaef45b690d4f4447f; output-bytes=910; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: чат с Гермесом не сломан (поддельный Hermes в браузере)
  CHECK: node build/run.mjs chat
  EXPECT: CHAT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=ea00741199ae96849526629fe35ddbe099d77f2385293d84015bf7dd77457b29; exit=0; EXPECT=matched; output-sha256=c845074829d48caaf04e4f9b34a1c3316d7140e3771d92756e683f4a7ce89fc4; output-bytes=1182; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G10: сценарий целей не сломан
  CHECK: node build/run.mjs goals
  EXPECT: GOALS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=79fdf7f66f2015e88ef24e460c8dc911101d6b8539489efef219147c1f84937a; exit=0; EXPECT=matched; output-sha256=fb34c28fb00a2e66554610761a3e3f8ef6bb44c84ff6b1cd5523cceaf4f3b7e7; output-bytes=766; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G11: детектор дизайна не находит нарушений, положительный контроль срабатывает
  CHECK: node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=c178dd2a5f23db99a80993b38c1545213e4395a189c3f2f061e5d358e37a2b4c; exit=0; EXPECT=matched; output-sha256=a866617e9d0d52b9bc070474ac11314b82562180810d4b6661f3e27a4c3407fe; output-bytes=10; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G12: рабочий Task Hub на E:/TaskHub (порт 8780) отдаёт справочник, страницу /kb, картинку из data/files и MCP с инструментами справочника; копия при выкладке включает data/files
  CHECK: node build/run.mjs deployed-kb
  EXPECT: DEPLOYED KB OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=cfcd5b074b9413d3836f37b83e9dd283dab9f0e92adb8dacc21799b38b1343fc; exit=0; EXPECT=matched; output-sha256=209ea08ab1dc5b4ab643399283ce1760409b1c2eb369bfa8bf02b1f728c08d03; output-bytes=166; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G13: живой Hermes этого ПК на рабочем Task Hub: просьба «предложи правку статьи» по тестовой статье «Проба статьи Гермеса (удалить)» → карточка правки с «было/стало» и причиной, без «Принять» текст статьи не изменился; вопрос по статье — Гермес находит её поиском и отвечает по тексту; тестовая статья удаляется в конце, ваши статьи и правки после пробы те же
  CHECK: node build/live-kb.mjs
  EXPECT: LIVE KB OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=5539b680edc477b95ba2aecf20e6b60a916c09eb6051b7d5edf3c2dcb6de260d; exit=0; EXPECT=matched; output-sha256=66d2ddcc2b181a7be2d2e06dbb504e23276efcd3a585ade90ebf466fd9c9b5f9; output-bytes=2172; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [ ] G14: рабочий вариант справочника принят пользователем — его слова и дата (по слову пользователя от 22.12.2026 — на последнем этапе)
