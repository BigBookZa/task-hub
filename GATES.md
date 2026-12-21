# Gates: этап 3 — свои реестры

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, mockups/**, GATES.md

Scope: свои реестры по решениям docs/architecture.md («Свои реестры (этап 3, решения)», раунд Q1–Q10 от 21.12.2026,
ответ пользователя «Все да») и принятым макетам accounts, proxies, payments, board, fields: реестры и поля всех
типов, таблица с правкой в ячейке и карточкой справа, доска по полю-списку, сохранённые фильтры, заготовки
«Аккаунты / Прокси / Оплаты», импорт CSV и вставка списка, «Оплачено» и напоминания (дайджест, Telegram, задача в
«Мой день»), Гермес по MCP (записи сам, поля — только предложением), «Что сделано» → карточка «Подтвердить»,
API для скриптов по токену. Этап 1 — docs/gates-stage1.md, этап 2 — docs/gates-stage2.md (там открыты ручные
G9, G11, G17, G18 — ждут слов пользователя).

- [x] G1: тесты бэкенда проходят, включая реестры: поля всех типов и проверку значений, предупреждение на «пароль/токен/ключ», уникальное поле, записи с историей и «Откатить», удаление поля и смена типа только на совместимый с подсчётом нераспознанных, «Оплачено» сдвигает дату на период (конец месяца, неделя, год, без повтора), строка «Оплатить» в утреннем дайджесте за N дней, сообщение в день платежа один раз и после тихих часов, задача в «Мой день» один раз и её «Готово» = «Оплачено», импорт CSV и вставка списка с обновлением по уникальному полю и откатом одним действием, фильтры, сводка оплат, обратные ссылки, API для скриптов (401 без токена), MCP-инструменты реестров, «Что сделано» → сообщение Гермесу, 10 000 записей отдаются быстрее 1,5 с
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=b0285bf4b0366633425ada6bf9dffdfb31ee1257c967da93c9d8d8e1d7ad6c8d; output-bytes=142; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: MCP Task Hub работает: 401 без токена, вызов пишет в журнал от Гермеса, инструменты реестров в списке
  CHECK: node build/run.mjs mcp-smoke
  EXPECT: MCP OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b17ab4216ca8ebbc4995014145d983d04220e06eec3f3b2277da4becd9864387; exit=0; EXPECT=matched; output-sha256=222680e1839c6241cb6bea69824c61c1208cdb5b17ffc58e1e0e2ab051bbd7fc; output-bytes=164; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: фронтенд собирается без ошибок TypeScript
  CHECK: node build/run.mjs frontend-build
  EXPECT: FRONTEND BUILD OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=02f613bc6975869bd40d1712bc62abb7f4752ae70b74dacd8a5578dd9b6ca068; exit=0; EXPECT=matched; output-sha256=33c961a0abcc53f1a7cf8b3197f86c1833a710ecbcec1ff3ca59d16fd190fc20; output-bytes=699; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: сценарий реестров в браузере: пустой экран с заготовками → «Аккаунты» → импорт CSV с выбором колонок → правка в ячейке → карточка справа с историей → сохранённый фильтр → доска, перетаскивание меняет статус → поля: новое поле-список, смена типа → «Оплаты» → «Оплачено» сдвигает дату и пишет историю оплат → «Откатить» импорт; свой реестр с нуля; 10 000 записей открываются и листаются
  CHECK: node build/run.mjs registries
  EXPECT: REGISTRIES OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=600eecaadf4b91548714bd95f347273859852daf1b28feb94235e98e05161060; exit=0; EXPECT=matched; output-sha256=f9d29167c7ace27021f4415539a446931c111d46687f39357cb5e633cf57674b; output-bytes=910; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: ни один экран не прокручивается на 1366×768 и 1920×1080, с данными и пустой базой — включая реестры (таблица, доска, поля, оплаты, прокси, новый реестр)
  CHECK: node build/run.mjs no-scroll
  EXPECT: NO-SCROLL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=0f648faf0ae3cde7d1d7e7b6a946049ea07ed1eab1100d674d43282a7c5b728a; exit=0; EXPECT=matched; output-sha256=463831bc5db7cf9fa4c02986372c68db581acedc17e6f7b9981c93599884cc8e; output-bytes=777; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: сценарий этапа 1 не сломан
  CHECK: node build/run.mjs e2e
  EXPECT: E2E OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=991780c5b5b4b8d6e1f212766ad9328732a4d0b646a3031724de087a03680d0e; exit=0; EXPECT=matched; output-sha256=2646eef2611704b6ee8b3b61911e10837e58726ed583cf9faf4a97393b43d38f; output-bytes=632; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: строка состояния Гермеса не сломана
  CHECK: node build/run.mjs hbar
  EXPECT: HBAR OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=0268af510dc4624929cd9f6d8539e16f46ebd5df55991e4028cb15be0cee00ad; exit=0; EXPECT=matched; output-sha256=2467c0956ad4c14c3a0f09d8453f7dccc39b5487b9e43f39cce387a7b7c0692d; output-bytes=428; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: чат с Гермесом не сломан (поддельный Hermes в браузере)
  CHECK: node build/run.mjs chat
  EXPECT: CHAT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=ea00741199ae96849526629fe35ddbe099d77f2385293d84015bf7dd77457b29; exit=0; EXPECT=matched; output-sha256=7bedccbc695033cb231eff74d54ae159fc90a3e1d1f46fe6a481981bd0a94344; output-bytes=1181; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: детектор дизайна не находит нарушений, положительный контроль срабатывает
  CHECK: node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=c178dd2a5f23db99a80993b38c1545213e4395a189c3f2f061e5d358e37a2b4c; exit=0; EXPECT=matched; output-sha256=a866617e9d0d52b9bc070474ac11314b82562180810d4b6661f3e27a4c3407fe; output-bytes=10; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G10: живой Hermes этого ПК: «оплатил VPS» в чате → «Оплачено» с «Откатить»; «Что сделано» в задаче → карточка «Подтвердить» с изменениями записей; Гермес видит реестры и поля по MCP
  EVIDENCE: 21.12.2026, рабочий Task Hub 8780 после развёртывания (MCP 34 инструмента), Hermes без перезапуска шлюза.
  Тестовый реестр «ТЕСТ G10 оплаты», запись «ТЕСТ-VPS» (990 ₽, платёж 23.12.2026). (1) Общий чат «Я оплатил ТЕСТ-VPS» →
  Гермес вызвал mark_paid сам (журнал: actor=hermes, source=mcp, tool=mark_paid, «Оплачено: «ТЕСТ-VPS» — 990 ₽,
  следующий 23.01»), дата 2027-01-23; откат POST /api/journal/<группа>/undo → 200, дата снова 2026-12-23; ход ~2 мин.
  (2) Задача «ТЕСТ G10 задача», «Что сделано»: «Отказался от ТЕСТ-VPS…» → Гермес сам ничего не менял, принёс предложение
  №2 «Закрыть «ТЕСТ-VPS»…» (update_record: статус «закрыт», платёж очистить); «Подтвердить» → accepted, статус «закрыт»;
  ход ~6 мин. Тестовые реестр и задача удалены, реестров в рабочей базе 0.

- [x] G11: вид реестров совпадает с принятыми макетами — подтверждает пользователь по склейкам build/compare/reg/index.html
  EVIDENCE: Пользователь 21.12.2026: «Все отлично. Все принимаю делаем дальше» — ответ на отчёт со ссылкой на склейки build/compare/reg/index.html (20 пар).
