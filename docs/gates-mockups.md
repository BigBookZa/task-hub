# Gates: макеты Task Hub в стиле X1

OWNS: mockups/**, build/**, GATES.md, .impeccable/**

Scope (раунд 2, 21.12.2026: цели, свои реестры, цепочки, типы задач, подпункты и делегирование Гермесу): HTML-макеты всех экранов Task Hub в принятом стиле X1 — светлая и тёмная тема, с данными и пустое состояние, стартовая страница со ссылками.

- [x] G1: все 17 экранов и стартовая страница есть, подключают общий стиль, имеют вид с данными и пустой, ссылки не битые
  CHECK: node build/check-mockups.mjs structure
  EXPECT: STRUCTURE OK pages=17
  EVIDENCE: automatic-evidence=v1; definition-sha256=cce54c5f9d5636f689e843a1d88659b6a09b30a7fcdc0fa403e77e98a5751793; exit=0; EXPECT=matched; output-sha256=4a2643991b9c7b93f4ae5846a01b802eafb718d7856c672022bf81e36541a19d; output-bytes=22; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=73900b80d641/52 entries

- [x] G2: на каждом экране видны требования из PRODUCT.md (переносы, связи, откат, подтверждение, оплаты, справочник, настройки)
  CHECK: node build/check-mockups.mjs coverage
  EXPECT: COVERAGE OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=5517955813be6242a8af84f6834fae20fac16c1d2f95a0be6213f3663d01e251; exit=0; EXPECT=matched; output-sha256=69bf464f3848f350426f8eaa62c51f55719bd176880d58a3a607258b932fa112; output-bytes=22; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=73900b80d641/52 entries

- [x] G3: в макетах нет заглушек, lorem и эмодзи вместо значков
  CHECK: node build/check-mockups.mjs clean
  EXPECT: CLEAN OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=35666f76d76b255c5749eae24f2e839cc23976ed070d1bc7456b14ffb11e990b; exit=0; EXPECT=matched; output-sha256=39bb11fe51954455a07aa6c7cd146e76b20514afd32e25aa83c54e9d82229ddd; output-bytes=18; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=73900b80d641/52 entries

- [x] G4: сняты и свежее страниц все 68 снимков (17 экранов × светлая/тёмная × данные/пусто)
  CHECK: node build/check-mockups.mjs shots
  EXPECT: SHOTS OK count=68
  EVIDENCE: automatic-evidence=v1; definition-sha256=e27a90dfe5c2a873c5b94d442f40c09738267b97bd599e3b812ab952c7f826cc; exit=0; EXPECT=matched; output-sha256=5e9b44876bb4ffe2fbf4f07c1aac915f33fcf5ca23d4c4f9fa84282b527e5bee; output-bytes=18; shell=C:\WINDOWS\system32\cmd.exe; cwd=E:\SP\MyCR; path=73900b80d641/52 entries

- [x] G5: снимки просмотрены глазами — ничего не обрезано, не наложено, тёмная тема читается, пустые состояния понятны
  EVIDENCE: 21.12.2026, раунд 2. Агент просмотрел снимки .impeccable/review/mockups/*: goals (светлая, тёмная, пустая), day, task, chains, types, accounts, board, fields (с данными и пустая — «Новый реестр»). Исправлено: подписи месяцев на шкале цели стояли не под своими датами (теперь по реальным дням), панель инструментов аккаунтов переносилась на вторую строку, блок предупреждения в «Полях» делился на две колонки, лишние длинные тире на 6 экранах. detect --json mockups → []. Раунд 1: см. историю ответа; внешний вид закрывает только пользователь — G6.

- [x] G6: пользователь принял макеты (закрывает только пользователь, в EVIDENCE — его слова и дата)
  EVIDENCE: 21.12.2026, пользователь: «Все отлично. Можно начинать делать» — после раунда 2 (17 экранов).
