# Task Hub 1.8.5 — дайджесты и напоминания ко времени приходят в Telegram — гейты

Решение пользователя 26.12.2026 («8 и 10 вместе.» — в ответ на «Делаю сводки и напоминания в Telegram, а после проверки
снимаю копию базы на сервере и ставлю туда обновление с коротким перезапуском Task Hub?»):

- **8. Дайджесты.** Утренний и вечерний отправляет сам Task Hub тем же путём, что «можно начинать», в часы из «Настроек»
  (у пользователя 05:30 и 21:00), в тихие часы тоже. Раньше их слали задания Гермеса, а у его профиля на сервере нет
  Telegram-бота: ни один дайджест не дошёл, и «Настройки» об этом молчали.
- **10. Напоминание ко времени.** За 10 минут до начала: «15:30 — Созвон с провайдером, 20 мин». В тихие часы тоже.
- По той же причине не работало третье задание Гермеса — «Цели». Оно остаётся у него (нужна модель), но Telegram ему
  больше не нужен: предложение готовится до утреннего дайджеста и входит в него строкой.
- Не входят: свой Telegram-бот, ночные копии базы, ускорение (черновики — в `git stash`, не трогаются).

Прежний реестр — docs/gates-1.8.4.md; его G9 (пользователь принял 1.8.4) ещё открыт, слова ждём вместе с G9 этого выпуска.
Копия Task Hub на этом ПК (E:\TaskHub, 1.8.3) не обновляется: про неё договорённости не было.

OWNS: backend/**, frontend/**, e2e/**, docs/**, build/**, VERSION, GATES.md, .gitignore

- [x] G1: тесты бэкенда проходят целиком
  CHECK: node build/run.mjs backend-tests
  EXPECT: BACKEND TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=afe94a8544e45d536f08c4fee56d379aa52d01f48e6b4ee9bd5188c9f82aae46; exit=0; EXPECT=matched; output-sha256=2538af05006a1671739af072d8b38528007e9d5be82aa488b65394deec5ce826; output-bytes=202; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G2: сообщения по часам (не меньше 24 тестов): дайджест в свой час один раз в день, после простоя догоняет (утренний — до 6 часов, вечерний — до 2), выключенный не приходит, отказ Гермеса — повтор и причина в «Настройках»; прежние задания дайджестов у Гермеса убираются, чужие целы; напоминание за N минут один раз на день и время, после переноса — новое, у готовой, снятой с плана и начавшейся — нет, через полночь и в тихие часы — да; планировщик шлёт их сам, перезапуск не повторяет; старая база обновляется
  CHECK: node build/run.mjs telegram-tests
  EXPECT: TELEGRAM TESTS OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=0197c52db19490130dada3fa14883b94b2705b835ebc25c42e939dc5f2021b85; exit=0; EXPECT=matched; output-sha256=f2aeb5328da35491903940f0ff44d5bba5a680968f757eaa69406f505ee2f5b5; output-bytes=102; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G3: фронтенд собирается без ошибок TypeScript, детектор дизайна без замечаний
  CHECK: node build/run.mjs frontend-build && node build/run.mjs design
  EXPECT: DESIGN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=b2034ffc85cf331ed70e5d6e6bc8b4992371456d926b675f6cde25c973131db2; exit=0; EXPECT=matched; output-sha256=29c4c4862b0aa9059509c2c3da253168bd7074809e2d5656e6e7508495a5deca; output-bytes=709; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G4: в браузере с поддельным Гермесом: дайджест и напоминание доходят, напоминание видно в чате задачи; «Настройки» показывают, когда дошёл последний дайджест, а при отказе — причину; «Задача со временем» меняется и выключается; «Гермес в Telegram» показывает напоминание; без прокрутки на 1366 и 1920
  CHECK: node build/run.mjs frontend-build && node build/run.mjs chat
  EXPECT: CHAT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=542fe999d7449b0c7ac927c5ea5b74fca1ee129d7b12d66391b86593eedd7d23; exit=0; EXPECT=matched; output-sha256=853d73917783d867b2578104e9bdd03a178bb22d6ffffdb5e4235117800c2aba; output-bytes=2254; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G5: прежние сценарии в браузере не сломаны (все проекты)
  CHECK: node build/run.mjs e2e-all
  EXPECT: E2E ALL OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=d33aea7aecc096bd47297d3fb6421246bed6014e5c21cf91dbd171cf9f3380a5; exit=0; EXPECT=matched; output-sha256=5bcc5570e61cd59797bee98dc644279717364415bdae627417bb89cebe949523; output-bytes=1095; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G6: безопасность не просела: живая проверка входа и защиты, ограничения Гермеса через MCP, статические проверки
  CHECK: node build/security-check.mjs && node build/run.mjs guards && node build/static-checks.mjs
  EXPECT: STATIC OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7225ee67644f3f74bb22eef169c40d55f5bdfd4b0cc7ad66f5369b50e0543653; exit=0; EXPECT=matched; output-sha256=4370ae6ad68344e450d050bc76057fe4f447328c5a596dc9f405e73cbe856c60; output-bytes=4599; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G7: комплект для сервера 1.8.5: пакеты под Linux, сценарии с LF, нет .env и базы; код и сайт в нём — те же байты, что в исходниках
  CHECK: node build/make-server-kit.mjs --verify
  EXPECT: KIT OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=7317f5802696f8d794c6e1e6dc959cc795f5d2448750756ff58b39c117926cf1; exit=0; EXPECT=matched; output-sha256=021325aa1fd3db1d5012e75ac4c203632bad1da03929190259f15ff22d213ec7; output-bytes=146; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G8: на сервере работает 1.8.5: служба активна, вход обязателен, данных не меньше, чем до обновления, https на 4443, Гермес по MCP видит «Оплаты»; заданий дайджестов у Гермеса нет, задание «Цели» — без Telegram; последний дайджест ушёл в Telegram без ошибки
  CHECK: node build/server-check.mjs
  EXPECT: SERVER OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=fbc054d7bd011c409bfa37f0733e3b9d739f42930eaf65ff6fa9a76bf86a1dd0; exit=0; EXPECT=matched; output-sha256=1442b7b5a9afb90af67977698c92989a010a3fe94582bf48c21b544909a2fe7c; output-bytes=1648; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=53e349aacc5d/53 entries

- [x] G9: пользователь получил дайджест и напоминание в Telegram и принял 1.8.4 и 1.8.5 (слова пользователя и дата)
  EVIDENCE: «Примаю все» — пользователь, 27.12.2026, в ответ на перечень непринятых версий 1.8.4–1.8.6, 1.9.6–1.9.8, 1.9.10 и 1.9.11
