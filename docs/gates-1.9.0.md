# Task Hub 1.9.0 — Task Hub на телефоне, часть 1 — гейты

Решение пользователя 26.12.2026 (идея 11): «Да, только сразу все макеты сделай»; «Отличные макеты, мы пилить приложение
будем или мобильную версию сайта?» — макеты приняты; «Да» — в ответ на «Начинаю писать код первой части мобильной версии со
значком на этом компьютере? Это около часа, на сервер без отдельного вашего «да» ничего не поставлю.»

- **Мобильная версия того же сайта** (адрес и база те же) со значком на экране телефона. Вид — по принятым макетам
  mockups/phone. На компьютере всё остаётся как в 1.8.6.
- **Часть 1:** «Мой день», задача, новая задача и список задач разом, «Запланированные», переносы, беклог и идеи, Гермес
  (общий чат, чат задачи, прошлые разговоры, полоса «за работой»), меню «Ещё», вход, значок, «Нет связи».
- **Часть 2 — потом, после замечаний пользователя:** цели, цепочки, шаблоны, реестры, оплаты, справочник, журнал, настройки.
  До неё эти разделы открываются на телефоне в одну колонку, без своего телефонного вида.
- **Установка на сервер** — отдельным «Да» пользователя 26.12.2026 в ответ на «Ставлю Task Hub 1.9.0 на ваш сервер?».
- Не входят: приложение из магазина, работа без интернета, уведомления (остаются в Telegram).

Прежние реестры — docs/gates-1.8.6.md, docs/gates-1.8.5.md, docs/gates-1.8.4.md; их G9 (пользователь принял) ещё открыты.

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, mockups/phone/**, DESIGN.md, PRODUCT.md, VERSION, GATES.md

- [x] G1: тесты бэкенда проходят целиком
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=020fd7516ff803203358a340767064e8654e4341c82528e0ea911e8bd5360b5e; output-bytes=201; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: фронтенд собирается без ошибок TypeScript, детектор дизайна без замечаний
  CHECK: node build/run.mjs frontend-build && node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b2034ffc85cf331ed70e5d6e6bc8b4992371456d926b675f6cde25c973131db2; exit=0; EXPECT=matched; output-sha256=1e9c1c1aad8b8b540e5a91bd5e6d4e74679eb1f2cbdb4bf00f218ee2c0cca57e; output-bytes=709; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: все сценарии в браузере, новые среди них — на телефоне 390×844: день, действия, новая задача и список, карточка задачи с шторками, календарь, переносы, беклог, «Ещё», вход, «Нет связи», чат с «Подтвердить» и «Откатить», полоса Гермеса; прежние сценарии на компьютере те же (во входе второе устройство теперь телефон)
  CHECK: node build/run.mjs e2e-all
  EXPECT: E2E ALL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=d33aea7aecc096bd47297d3fb6421246bed6014e5c21cf91dbd171cf9f3380a5; exit=0; EXPECT=matched; output-sha256=0d9dd8e8962794fe68c321f837e90c6a20f5e307da5142ff9f5d5b30b330d79d; output-bytes=1156; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: экраны первой части на ширине 360, 390 и 430, с данными и пустые, в обеих темах: нет прокрутки вбок, касание от 44px, текст от 12px, ничего не обрезано, контраст от 4,5; остальные разделы не прокручиваются вбок; замер ловит нарочные ошибки
  CHECK: node build/run.mjs phone-fit
  EXPECT: PHONE FIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=37288f91e8bc4cbc69991b681ac9bbca03b6860d534995cced34152b399d0f95; exit=0; EXPECT=matched; output-sha256=03ce5f7d17827819cf905f77eec96d11680294deacca67dc6c4f6ecb575ee6d2; output-bytes=734; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: компьютерная версия не изменилась: снимки экранов 1440×900 совпадают с 1.8.6 (дрожание сглаживания — до 12 точек на экран), кроме дней соседних месяцев в календаре
  CHECK: node build/desktop-same.mjs
  EXPECT: DESKTOP SAME OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=9675ad00a2ed4f19cb0e8ae69031143a9f3618818ab83d35c5d96171ed15f8af; exit=0; EXPECT=matched; output-sha256=38cf89bc722cb3d56d7c013496f900a8b8cc222e03fce6618467d5dbdd42563e; output-bytes=169; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: безопасность не просела: живая проверка входа и защиты, ограничения Гермеса через MCP, статические проверки
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=0238b44a1a9a287aaa23270bb614a50615875a7a5710210adb0ec8e48b493468; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: комплект для сервера 1.9.0: пакеты под Linux, сценарии с LF, нет .env и базы; код и сайт в нём — те же байты, что в исходниках
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=a7aadfa805e00113d8abf6ec49577c961cc45459f2f6b1009578171aa3056609; output-bytes=146; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: пользователь принял вид и работу первой части на телефоне (слова пользователя и дата)
  EVIDENCE: «Отлично все принимаю» (27.12.2026) — ответ на итог по телефону, где сказано: одного «принимаю» хватит на версии 1.9.0–1.9.5

- [x] G9: на сервере работает 1.9.0: служба активна, вход обязателен, данных не меньше, чем до обновления, https на 4443, Гермес по MCP видит «Оплаты», ночная копия целая; для телефона отдаются описание значка и значки, страница не берётся из старого кэша
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=a4e3877e0e2111ba59644e6ca0766127e346e346773c674ac43d1f7f14798631; output-bytes=2345; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries
