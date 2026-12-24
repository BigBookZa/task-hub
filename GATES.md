# Task Hub 1.8.0 — балансы сервисов и платежи «за N дней» — гейты

Решения пользователя 24.12.2026 (grilling, «Все принимаю», «все принимаю, как сделаешь и проверишь установи на сервер»):
баланс проверяет сам Task Hub раз в час, кнопка «Проверить сейчас»; данные — в реестре «Балансы» (баланс, единица,
порог суммой, порог в днях, «Хватит на ≈ N дней», проверено, состояние, где пополнить); ключи — в «Настройки → Ключи
сервисов», только ввод, в базе зашифрованы ключом из окружения, не видны интерфейсу, MCP и Гермесу, в файл переноса не
попадают; порог сработал — задача «Пополнить …» на сегодня и сообщение в Telegram, одна на срабатывание; баланс выше
порога — задача закрывается сама с «Пополнено: было → стало»; закрыта руками — новой нет, пока баланс не поднимется и
снова не упадёт; 3 неудачи проверки подряд — одно сообщение; Гермес видит балансы, ключи — нет; подключения aitunnel
(₽), kie (кредиты), elysiumai.net ($), «свой сервис» (адрес, заголовок, поле ответа) и «вручную» (30 дней без
обновления — «давно не обновляли»); у aitunnel следим за балансом счёта, бюджет ключа — рядом. Платежи: у каждого
своё «Задача и напоминание — за N дней» (в день платежа, за 1 день, за N), значение для новых — в «Настройки →
Напоминания», по умолчанию «в день платежа»; сообщение в день задачи, ещё одно в день платежа, если не оплачено.
После проверок — установка на сервер task.example.com:4443.

Прежний реестр (безопасность и сервер) — docs/gates-security.md.

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, installer/**, deploy/**, hermes-profile/**, VERSION, GATES.md

- [x] G1: тесты бэкенда проходят целиком
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=a3b40f0d27cbaad3b078d619257590bbcb15386eaf182bf1628149cf69c19340; output-bytes=307; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: проверки балансов и платежей в бэкенде (не меньше 20 тестов): разбор ответов aitunnel, kie (code в теле), elysiumai, «свой сервис» по полю ответа; ошибки 401/429/сеть без ключа и тела в тексте; ключ шифруется, в ответах API, в данных записи и в инструментах MCP его нет, без ключа шифрования ввести ключ нельзя; «свой сервис» только https и не на внутренние адреса, перенаправления не выполняются; порог суммой и днями — одна задача и одно сообщение, рост выше порога закрывает задачу с «Пополнено», закрытая руками не повторяется до восстановления; 3 неудачи — одно сообщение; «вручную» — порог при правке и «давно не обновляли» через 30 дней; «Хватит на» по расходу без учёта пополнений; платёж «за 2 дня» — задача и сообщение за 2 дня, ещё сообщение в день платежа; новый платёж берёт значение из настроек; файл переноса без ключей
  CHECK: node build/run.mjs balances
  EXPECT: BALANCES TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=4ce3a9a23f1068c5cbb95fd1243ddb8a796ace9f455a896694b7019b32fd2db7; exit=0; EXPECT=matched; output-sha256=7a710cbc05c06351e2dff136b1df59c23b927be39ed911c0311a45d78ca48c74; output-bytes=133; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: фронтенд собирается без ошибок TypeScript
  CHECK: node build/run.mjs frontend-build
  EXPECT: FRONTEND BUILD OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=02f613bc6975869bd40d1712bc62abb7f4752ae70b74dacd8a5578dd9b6ca068; exit=0; EXPECT=matched; output-sha256=e210736f458745a18e386d3adc4b539146594a980e57442681bdeb6c13b9e044; output-bytes=699; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: в браузере: «Настройки → Ключи сервисов» — добавить «свой сервис» на пробный сервер, ключ после сохранения нигде на странице не виден (только последние 4 знака), «Проверить сейчас» — баланс в реестре «Балансы», ниже порога — задача «Пополнить …» в «Моём дне»; платёж с «за 2 дня» ставит задачу за 2 дня до даты; новые экраны без прокрутки на 1366×768 и 1920×1080
  CHECK: node build/run.mjs balances-e2e
  EXPECT: BALANCES E2E OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=6257b33bae8e2ac99290365ea13ad73bd6b1860fc6dfea7fd48c81a28e535dd4; exit=0; EXPECT=matched; output-sha256=a24ab246c22cf46b925ed2a0745691389c42ef9ac226c3b58c7ea315c42e8a70; output-bytes=1228; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: прежние сценарии в браузере не сломаны: этап 1, строка Гермеса, реестры, цели, справочник, чат, вход, прокрутка
  CHECK: node build/run.mjs e2e && node build/run.mjs hbar && node build/run.mjs registries && node build/run.mjs goals && node build/run.mjs kb && node build/run.mjs chat && node build/run.mjs auth && node build/run.mjs no-scroll
  EXPECT: NO-SCROLL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=4562b0fa2ce1d75d1d7a3d3153da69dce2e223348d6e4737abc5d28721329f2c; exit=0; EXPECT=matched; output-sha256=e7bff2c2fd84f4c767bfcb43b13e37a7ae4230976085cfd6478aac463cf9b4f6; output-bytes=6897; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: безопасность не просела: живая проверка входа и защиты, ограничения Гермеса через MCP, статические проверки (среди них: маршруты ключей не в MCP, ключ не пишется в журнал)
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=962efd818dd6c25c5284b9a66bf9a2ba6e16f5e49669534048090b22b92fb6f0; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: песочница E:\TaskHub на этом ПК обновлена до 1.8.0, закрыта снаружи, данные на месте
  CHECK: node build/check-local.mjs
  EXPECT: LOCAL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7aa79872853ce392ab91db27dd5f825eeb66005e8df554a6be7d8d167457d8d7; exit=0; EXPECT=matched; output-sha256=b7143f3a4bfe4c69092f85626e251de7de18a4311e8520b8adffe47ee130bd0c; output-bytes=1021; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: комплект для сервера 1.8.0 собран из текущих исходников: пакеты под Linux, сценарии с LF, нет .env и базы
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=4aa5ee04999d2ba4a26edbc26d323819cdef8a0595321a1521557f33a6c03991; output-bytes=146; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: на сервере работает 1.8.0: служба активна, вход обязателен, задач и статей не меньше, чем до обновления, ключ шифрования задан (значение не печатается), из-под пользователя taskhub есть связь по HTTPS с api.aitunnel.ru, api.kie.ai и elysiumai.net (ответ без ключа — 401/200, а не ошибка сети), https на 4443 — HTTPS OK, Гермес по MCP отвечает списком реестров (и видит «Балансы», когда в нём есть сервис)
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=f2bb1d69f73d4a61ed230b68743bb57e7eb2dd5c10b8b13c76757d1e6058c02f; output-bytes=1341; shell=C:\WINDOWS\system32\cmd.exe; cwd=e:\SP\MyCR; path=53e349aacc5d/53 entries

- [ ] G10: пользователь ввёл ключи на https://task.example.com:4443 и видит балансы сервисов (слова пользователя и дата)
