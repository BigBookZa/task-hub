# Безопасность и сервер task.example.com — гейты

Решения пользователя 22–23.12.2026 (аудит безопасности, grilling): исправить все находки, включая низкие, до выкладки
на сервер; проверку имени сервера — сначала на этом ПК (`E:\TaskHub`). Вход — пароль, сессия 30 дней, блокировка после
5 неудачных попыток, хранится только хэш пароля, с нового устройства — ещё код из приложения (TOTP). Адрес —
`https://task.example.com:4443` (23.12.2026 пользователь выбрал отдельный порт, чтобы 443 и xray не трогать): свой nginx
только на 4443, сертификат Let's Encrypt с автопродлением. В профиле Гермеса taskhub нет набора `web`; Task Hub на сервере — отдельный пользователь `taskhub`,
Гермеса не трогаем, только сообщаем, от чьего имени он работает. Ограничения Гермеса на стороне Task Hub: откат
через MCP — только своих действий и без force; лимит изменений за один заход; при «Удаление и архив — спрашивать»
архив от Гермеса становится предложением; имена объектов в системном сообщении — только номерами.

Прежние реестры: установочник — docs/gates-installer.md (открыт G7), этап 6 — docs/gates-stage6.md.

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, installer/**, hermes-profile/**, deploy/**, VERSION, .gitignore, GATES.md

- [x] G1: тесты бэкенда проходят, среди них новые проверки безопасности и ограничений Гермеса
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=101a098f6b50f14b2f6869d99979ff97297d2897d7e8a6a2f91c7fcc610fe50a; output-bytes=307; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: фронтенд собирается без ошибок TypeScript
  CHECK: node build/run.mjs frontend-build
  EXPECT: FRONTEND BUILD OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=02f613bc6975869bd40d1712bc62abb7f4752ae70b74dacd8a5578dd9b6ca068; exit=0; EXPECT=matched; output-sha256=33423b82fb62161f678e131301ff5b847884f7a3572f6bdd37b6f3373349e3c8; output-bytes=698; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: живой Task Hub с обязательным входом (uvicorn на пробном порту): чужое имя сервера — 400; POST с чужого Origin и Sec-Fetch-Site cross-site — 403; без входа /api/* — 401, /api/health — 200; вход по ссылке настройки с паролем и кодом TOTP, новое устройство без кода не входит, доверенное — по паролю; 5 неудач — блокировка; cookie HttpOnly, SameSite=Strict; заголовки CSP с frame-ancestors 'none', nosniff, Referrer-Policy; /api/docs и openapi — 404; тело JSON больше 2 МБ и скриншот больше 10 МБ — 413; положительный контроль: свой Origin проходит
  CHECK: node build/security-check.mjs
  EXPECT: SECURITY OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=1bc109cfb05402db2924d33f9e7e1588ee6eb216c0dfc879bc3403d74843321d; exit=0; EXPECT=matched; output-sha256=7039857a9790250e0083ed37c9ea99b4a103a044b8e94a104fb9c9929b725be0; output-bytes=1516; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: ограничения Гермеса на стороне Task Hub через настоящий MCP: undo чужой (пользовательской) группы — отказ, force не действует; изменения сверх hermes_bulk_limit за один заход — отказ с подсказкой propose_changes; archive_task и resolve_carry(archive) при hermes_delete=ask — карточка «Подтвердить», задача не в архиве; системное сообщение и подсказка «Что сделано» не содержат названий объектов
  CHECK: node build/run.mjs guards
  EXPECT: GUARDS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=e918f230749fb0bce580cfeeb394006574e7d320895e63fe666bcdcdda3eada2; exit=0; EXPECT=matched; output-sha256=6d5fd286269543afe33050c97cd3efc24bc7e079be85b92be02f6c594ad71826; output-bytes=123; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: вход в браузере: страница настройки по одноразовой ссылке (пароль дважды, QR и код), после входа виден «Мой день»; выход; вход с другого устройства требует код; «Настройки → Вход» — устройства, «Забыть», «Выйти везде», смена пароля
  CHECK: node build/run.mjs auth
  EXPECT: AUTH E2E OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=c228a0666a885bed658388bc78745c7508408dddc24d3e4beaeb2e7eaae3a6a7; exit=0; EXPECT=matched; output-sha256=d00fe1886800380c23671f54a57cd59a1d298d6f4d9a18cc81a8539272d1a828; output-bytes=938; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: прежние сценарии в браузере не сломаны: этап 1, строка Гермеса, реестры, цели, справочник (картинки только свои, внешние ссылки только https? с noopener), чат, прокрутка
  CHECK: node build/run.mjs e2e && node build/run.mjs hbar && node build/run.mjs registries && node build/run.mjs goals && node build/run.mjs kb && node build/run.mjs chat && node build/run.mjs no-scroll
  EXPECT: NO-SCROLL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=ef9260b512f85edb1a717f6684e8ad95a3176ce72d87827ee954ad23bffd1835; exit=0; EXPECT=matched; output-sha256=e1d90a0319f7782cc7ff1d8476ac1a53600d7b3156c1cf1bf7c1522eaf6b3679; output-bytes=5959; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: в исходниках нет набора web у профиля taskhub (подключение Гермеса, инструкция, проверка профиля), у установочника нет users-modify, секрет webhook не передаётся в командной строке, распаковка файла переноса не выходит за папку files (проба с «../»), pyyaml закреплён, файлы переноса и .env-копии в .gitignore
  CHECK: node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=8fa943ae98ee3b0ff97a3d3e33fe498be387c2ac7d3f8323562dcc4eab8f77e8; exit=0; EXPECT=matched; output-sha256=67200e310980f49b61664ddb361712551a09763c8df673d43536782ca3376cc4; output-bytes=1531; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: рабочий E:\TaskHub обновлён: отвечает на 8780, чужое имя сервера — 400, заголовки безопасности есть, данные на месте (число задач и статей то же, что до обновления)
  CHECK: node build/check-local.mjs
  EXPECT: LOCAL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7aa79872853ce392ab91db27dd5f825eeb66005e8df554a6be7d8d167457d8d7; exit=0; EXPECT=matched; output-sha256=b7143f3a4bfe4c69092f85626e251de7de18a4311e8520b8adffe47ee130bd0c; output-bytes=1021; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: установочник 1.7.0 собран из текущих исходников и сам запускается встроенным Python
  CHECK: node build/make-installer.mjs --verify
  EXPECT: INSTALLER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=57f7587abdb3f8ab68ef04cf6abb37560e2c476b8c6a2e7dfaea8b17894c91ec; exit=0; EXPECT=matched; output-sha256=1ae1b515fffd3e21b508eda93b1f726d14e044db8a5881ba775ea5b15fa8fc54; output-bytes=399; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [ ] G10: испытание установочника 1.7.0 на этом ПК (E:\TaskHub-installtest, 8791): прежние 26 шагов плюс права папки — пользователи не могут писать в код, .env читают только администраторы, SYSTEM и пользователь сервиса
  CHECK: node build/test-installer.mjs --verify
  EXPECT: INSTALL TEST OK

ABANDON: G10 24.12.2026 пользователь: «Windows не будут ставить» — Task Hub работает на сервере, испытание установочника для Windows не нужно.

- [x] G13: комплект для сервера 1.7.0: код, интерфейс, пакеты под Linux x86_64 и Python 3.12, сценарии с LF и правами 755; нет .env, базы, файлов Windows и путей наружу
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=b97a0a6a066dc5774acb5acd923e2e625d5e225b48b63168437340b477782394; output-bytes=146; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G11: сервер (ручной: с этого ПК сервер недоступен, доказательство — вывод `bash server/https.sh --check`, присланный пользователем, с итогом HTTPS OK): https://task.example.com:4443 с сертификатом Let's Encrypt и HSTS; без входа /api/day — 401; чужое имя в Host и в SNI — отказ; MCP снаружи — 404; certbot.timer активен, пробное продление прошло; Task Hub от пользователя taskhub только на 127.0.0.1; nginx слушает только 4443; конфиг xray Marzban не менялся, 443/8443/9443 — xray; marzban-proxy на 80 отвечает как раньше; от чьего имени Гермес — в выводе
  EVIDENCE: 23.12.2026, вывод `bash https.sh` (установка с самопроверкой), присланный пользователем из консоли сервера: 22 строки ok, 0 FAIL, итог HTTPS OK; сертификат до 23.03.2027; Гермес работает от root. Снимок конфига xray снят тем же запуском перед установкой — строка «не менялся» доказывает только то, что установка его не трогала.

- [x] G12: пользователь вошёл на https://task.example.com:4443 с паролем и кодом (слова пользователя и дата)
  EVIDENCE: 24.12.2026, слова пользователя: «Запустил все работает» — в ответ на просьбу подтвердить вход с паролем и кодом и работу окна Гермеса на сервере.