# Task Hub 1.9.8 — повторяющиеся задачи и «Жду ответа» — гейты

Шаг 2 схемы из пяти (идеи 12 и 6). Решения и согласие на работу, проверку и установку на сервер — «Все да» пользователя
27.12.2026 на вопросы Q1–Q3 и план шага. Работа без субагентов (27.12.2026).

- **Q1 А:** пропущенный повтор остаётся одной задачей с пометкой «пропущено 1 раз», копий нет.
- **Q2 В:** от чего считать следующий раз — выбирается у задачи; если не менять — по календарю.
- **Q3 А:** «Жду ответа» сама возвращается в «Мой день» в свой день с пометкой «ждали ответа …», до него в «Переносах» её нет;
  отдельного сообщения в Telegram нет.

Прежние реестры: docs/gates-1.9.0.md … docs/gates-1.9.5.md закрыты. Открыто «пользователь принял»: G10 в docs/gates-1.9.7.md и
docs/gates-1.9.6.md, G9 в docs/gates-1.8.4.md, docs/gates-1.8.5.md, docs/gates-1.8.6.md.

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, deploy/**, DESIGN.md, VERSION, GATES.md

- [x] G1: сценарии в браузере проходят целиком, среди них новые (repeat): правило словами и следующий день как у службы, повтор из названия и из карточки, «Готово» ставит следующий раз, пропущенный раз без копий, «Жду ответа» возвращается в свой день — на компьютере и телефоне
  CHECK: node build/run.mjs e2e-all
  EXPECT: E2E ALL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=d33aea7aecc096bd47297d3fb6421246bed6014e5c21cf91dbd171cf9f3380a5; exit=0; EXPECT=matched; output-sha256=3e8b5b72b0a552d4c6bcfefd5824842f902fddda59619159332ec96973436e5d; output-bytes=1337; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: клавиатура iPhone и палец на телефоне — прежнее на месте, у шторок «Повтор» и «Жду ответа» поле и кнопка над клавиатурой
  CHECK: node build/run.mjs phone-keys
  EXPECT: PHONE KEYS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=90c3ba2e1ee17b17ee5b5661c3560a381eac5ef8ae30257a74f0c0c2ac2c760a; exit=0; EXPECT=matched; output-sha256=7dabc8955145c0d5825d05cfab4b6c0ce268d96ba8f92583a9b13e6857e42980; output-bytes=749; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: тесты бэкенда проходят целиком, среди них повтор, пропуск, возврат в работу, «Жду ответа», откат и инструменты Гермеса
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=2aaa7eee33ffac49a9c74bedd5877a032f6c02db6242ddc9600ad0928deca120; output-bytes=203; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: фронтенд собирается без ошибок TypeScript, детектор дизайна без замечаний
  CHECK: node build/run.mjs frontend-build && node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b2034ffc85cf331ed70e5d6e6bc8b4992371456d926b675f6cde25c973131db2; exit=0; EXPECT=matched; output-sha256=60fe6d55f433482bb1225386e54ba0604243c800d320132c0d46232f7dbbe715; output-bytes=693; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: экраны телефона помещаются на 360, 390 и 430 в обеих темах
  CHECK: node build/run.mjs phone-fit
  EXPECT: PHONE FIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=37288f91e8bc4cbc69991b681ac9bbca03b6860d534995cced34152b399d0f95; exit=0; EXPECT=matched; output-sha256=700778387ee18777cc2e863bc1a34ba7cec1f926fe773d0e2458b656345865df; output-bytes=721; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: остальная компьютерная версия не изменилась: снимки 1440×900 совпадают с прежней сборкой, кроме нового (метка и кнопка в карточке, вкладка, поле «Повтор»)
  CHECK: node build/desktop-same.mjs
  EXPECT: DESKTOP SAME OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=9675ad00a2ed4f19cb0e8ae69031143a9f3618818ab83d35c5d96171ed15f8af; exit=0; EXPECT=matched; output-sha256=d274a43c2fc9fbec67c7ae8f7d0d59811da9663c2963c86a05e1342157605bbc; output-bytes=169; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: безопасность не просела: вход и защита, ограничения Гермеса через MCP, статические проверки
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=423c813c4f30af4511d280084679e913fb9410c52e4343a42dfe5440d67f2cec; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: комплект для сервера 1.9.8: пакеты под Linux, сценарии с LF, нет .env и базы; код и сайт в нём — те же байты, что в исходниках
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=56cdb64b5297e659d0c8e979808ae6b6fe035f231a43f257f6543367aa116355; output-bytes=146; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: на сервере работает 1.9.8: служба активна, вход обязателен, данных не меньше, чем до обновления, https на 4443, Гермес по MCP видит «Оплаты», ночная копия целая и в ней всё, что было к её времени; страница не берётся из старого кэша
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=cf994600dc4df28afefe938b6c2d39d07e24ff18cdc4b87c18f44187898826d7; output-bytes=2406; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G10: пользователь принял повтор и «Жду ответа» (его слова и дата)
  EVIDENCE: «Примаю все» — пользователь, 27.12.2026, в ответ на перечень непринятых версий 1.8.4–1.8.6, 1.9.6–1.9.8, 1.9.10 и 1.9.11
