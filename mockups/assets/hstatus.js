// Строка состояния Гермеса — принятый макет (docs/architecture.md, «Строка состояния Гермеса»).
// Подключается к любому экрану макета; состояние — ?hs=:
//   think | write | work | wait | error | done | idle | off — одно дело или его нет;
//   two — два дела рядом; many — три дела, свёрнуто («ещё 1 ▾»); manyopen — три дела, развёрнуто.
(function () {
  const css = `
  body.hs-on .app{height:calc(100vh - 38px)}
  .hsb{position:relative;z-index:20;height:38px;display:flex;align-items:center;gap:10px;padding:0 16px 0 18px;min-width:0;
       white-space:nowrap;font-size:13px;color:var(--ink-2);background:var(--surface);border-bottom:1px solid var(--line)}
  .hsb .hs-who{display:flex;align-items:center;gap:8px;flex:0 0 auto}
  .hsb .hs-who b{color:var(--ink);font-weight:600}
  .hsb .hs-what{overflow:hidden;text-overflow:ellipsis;min-width:0}
  .hsb .hs-meta{color:var(--muted);flex:0 0 auto}
  .hsb .hs-acts{display:flex;align-items:center;gap:6px;margin-left:auto;flex:0 0 auto}
  .hsb .btn.sm{height:26px}
  .hsb .x{width:26px;padding:0;justify-content:center}
  .hsb .hs-tick{color:var(--muted);font-size:12px}

  .hsp{position:relative;width:20px;height:20px;flex:0 0 auto;display:grid;place-items:center}
  .hsp .av{width:20px;height:20px;border-radius:7px;font-size:11px}
  .hsp::after{content:"";position:absolute;inset:-3px;border-radius:9px;border:2px solid transparent}
  .k-work .hsp::after{border-top-color:var(--teal);border-right-color:var(--teal);animation:hs-spin 1.1s linear infinite}
  .k-think .hsp::after{border-color:var(--acc) transparent var(--acc) transparent;animation:hs-spin 1.6s linear infinite}
  .k-write .hsp::after{border-color:var(--acc);border-bottom-color:transparent;animation:hs-spin 1.1s linear infinite}
  .k-wait .hsp::after{border-color:var(--amb)}
  .k-error .hsp::after{border-color:var(--red)}
  .k-done .hsp::after{border-color:var(--grn)}
  .k-idle .hsp::after,.k-off .hsp::after{display:none}
  .k-off .hsp .av{opacity:.45}
  .k-off .hsp::before{content:"";position:absolute;right:-3px;bottom:-3px;width:8px;height:8px;border-radius:999px;background:var(--red);box-shadow:0 0 0 2px var(--surface)}
  @keyframes hs-spin{to{transform:rotate(360deg)}}
  .hs-dots::after{content:"…";display:inline-block;width:1.2em;animation:hs-blink 1.2s steps(2) infinite}
  @keyframes hs-blink{50%{opacity:.25}}
  @media (prefers-reduced-motion:reduce){.hsp::after,.hs-dots::after{animation:none!important}}

  .hsb.k-wait{background:var(--amb-soft);border-bottom-color:transparent}
  .hsb.k-wait .hs-who b{color:var(--amb-text)}
  .hsb.k-error{background:var(--red-soft);border-bottom-color:transparent}
  .hsb.k-error .hs-who b{color:var(--red-text)}
  .hsb.k-done .hs-who b{color:var(--grn-text)}
  .hsb.k-idle .hs-who b,.hsb.k-off .hs-who b{color:var(--ink-2);font-weight:500}
  .hsb.k-idle .hs-what,.hsb.k-off .hs-what{color:var(--muted)}

  /* два и больше дел: половины в одной строке */
  .hsb.multi{padding:0 12px 0 8px;gap:0}
  .hsb.multi .hs-seg{flex:1 1 0;min-width:0;height:100%;display:flex;align-items:center;gap:8px;padding:0 10px;border-right:1px solid var(--line);
       color:var(--ink-2);text-decoration:none;cursor:pointer}
  .hsb.multi .hs-seg:last-of-type{border-right:0}
  .hsb.multi .hs-seg:hover{background:var(--sunk)}
  .hsb.multi .hs-seg b{color:var(--ink);font-weight:600;flex:0 0 auto}
  .hsb.multi .hs-seg .sw{overflow:hidden;text-overflow:ellipsis;min-width:0;flex:1 1 auto}
  .hsb.multi .hs-seg .btn.sm{height:24px;flex:0 0 auto}
  .hsb.multi .hs-seg.k-wait{background:var(--amb-soft)} .hsb.multi .hs-seg.k-wait b{color:var(--amb-text)}
  .hsb.multi .hs-seg.k-error{background:var(--red-soft)} .hsb.multi .hs-seg.k-error b{color:var(--red-text)}
  .hsb.multi .hs-sum{display:none;flex:1 1 auto;align-items:center;gap:8px;padding:0 10px;min-width:0}
  .hsb.multi .hs-sum b{color:var(--ink);font-weight:600}
  .hsb.multi.open .hs-seg{display:none}
  .hsb.multi.open .hs-sum{display:flex}
  .hsb.multi .hs-exp{flex:0 0 auto;margin-left:auto;height:26px;display:inline-flex;align-items:center;gap:6px;padding:0 10px;border-radius:999px;
       border:1px solid var(--line-2);background:var(--surface);color:var(--ink-2);font:inherit;font-size:12.5px;cursor:pointer}
  .hsb.multi .hs-exp[aria-expanded=true]{border-color:var(--acc);color:var(--acc-text);background:var(--acc-soft)}
  .hsb.multi .hs-exp svg{width:12px;height:12px;stroke:currentColor;fill:none;stroke-width:2.2;transition:transform .15s}
  .hsb.multi .hs-exp[aria-expanded=true] svg{transform:rotate(180deg)}
  /* развёрнутая полоса: каждое дело — своя строка, поверх экрана, без сдвига */
  .hsx{position:absolute;top:38px;left:0;right:0;z-index:25;background:var(--surface);border-bottom:1px solid var(--line);box-shadow:var(--shadow)}
  .hsx .hsb{border-bottom:1px solid var(--line)}
  .hsx .hsb:last-child{border-bottom:0}
  `;
  const T = '«Подготовить 20 аккаунтов»';
  const OPEN = '<button class="btn sm ghost">Открыть</button>';
  const STOP = '<button class="btn sm ghost">Остановить</button>';
  const LOOK = '<button class="btn sm acc">Посмотреть</button>';
  const NOSTOP = '<span class="hs-meta" title="Дело из Telegram по HTTP не останавливается">из Telegram не остановить</span>';
  // дела: k — состояние, who — подпись в строке, short — подпись в половине
  const J = {
    think: { k: 'think', who: 'Гермес думает', short: 'Думает', dots: 1, what: 'Разбирает сообщение «прокси готовы» из Telegram', meta: 'Telegram · 0:08', acts: OPEN },
    write: { k: 'write', who: 'Гермес пишет ответ', short: 'Пишет ответ', dots: 1, what: 'в чате задачи ' + T, meta: 'чат задачи · 0:15', acts: OPEN + STOP },
    work: { k: 'work', who: 'Гермес выполняет', short: 'Выполняет', what: 'Отмечает пункты чек-листа в ' + T, meta: 'чат задачи · 0:42', acts: OPEN + STOP },
    wait: { k: 'wait', who: 'Гермес ждёт вас', short: 'Ждёт вас', what: 'Предложил чек-лист на 8 аккаунтов в ' + T + ' — нужно «Подтвердить»', meta: 'чат задачи · 3 мин', acts: LOOK, seg: LOOK },
    error: { k: 'error', who: 'Гермес не смог', short: 'Не смог', what: 'Перенести «Отправить партию на прогрев» на завтра: задача уже закрыта', meta: 'Telegram · 14:02', acts: OPEN + '<button class="btn sm ghost x" title="Закрыть" aria-label="Закрыть">✕</button>' },
    done: { k: 'done', who: 'Готово', what: 'Отметил 3 пункта в ' + T, meta: 'чат задачи · только что', acts: '<span class="hs-tick">скроется через 12 с</span><button class="btn sm ghost">Откатить</button>' },
    idle: { k: 'idle', who: 'Гермес свободен', what: 'Последнее: отметил 3 пункта в ' + T + ' · 5 мин назад', meta: '', acts: '<a class="btn sm ghost" href="journal.html">Журнал</a>' },
    off: { k: 'off', who: 'Гермес не подключён', what: 'Не отвечает с 13:58. Задачи, чек-листы и кнопки работают как обычно', meta: '', acts: '<a class="btn sm ghost" href="settings.html">Настройки</a>' },
    proxy: { k: 'work', who: 'Гермес выполняет', short: 'Выполняет', what: 'Привязывает 12 прокси к аккаунтам партии П-07', meta: 'Telegram · 1:05', acts: OPEN + NOSTOP },
    digest: { k: 'write', who: 'Гермес пишет ответ', short: 'Пишет ответ', dots: 1, what: 'Утренний дайджест на 22 декабря', meta: 'по расписанию · 0:11', acts: OPEN + STOP },
  };
  const TITLE = { wait: '● Ждёт вас — Task Hub', error: '● Ошибка — Task Hub' };
  const STATES = {
    think: [J.think], write: [J.write], work: [J.work], wait: [J.wait], error: [J.error], done: [J.done], idle: [J.idle], off: [J.off],
    two: [J.wait, J.work], many: [J.wait, J.proxy, J.digest], manyopen: [J.wait, J.proxy, J.digest],
  };

  function pulse() { return '<span class="hsp"><i class="av">Г</i></span>'; }
  function row(x) {
    return '<div class="hsb k-' + x.k + '" role="status" aria-live="polite">'
      + '<span class="hs-who">' + pulse() + '<b' + (x.dots ? ' class="hs-dots"' : '') + '>' + x.who + '</b></span>'
      + '<span class="hs-what">' + x.what + '</span>' + (x.meta ? '<span class="hs-meta">' + x.meta + '</span>' : '')
      + '<span class="hs-acts">' + x.acts + '</span></div>';
  }
  function half(x) {
    return '<a class="hs-seg k-' + x.k + '" href="task.html" title="' + x.what + ' · ' + x.meta + '">' + pulse()
      + '<b' + (x.dots ? ' class="hs-dots"' : '') + '>' + x.short + '</b><span class="sw">' + x.what + '</span>' + (x.seg || '') + '</a>';
  }

  window.addEventListener('load', () => {
    const q = new URLSearchParams(location.search);
    const name = q.get('hs');
    const jobs = STATES[name];
    if (!jobs) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    document.body.classList.add('hs-on');
    const top = jobs[0];
    if (TITLE[top.k]) document.title = TITLE[top.k];
    // шапка панели Гермеса справа: только связь
    const ah = [...document.querySelectorAll('.aside .ah')].find((h) => h.querySelector('.av'));
    const ahs = ah && ah.querySelector('span'); if (ahs) ahs.textContent = top.k === 'off' ? 'не подключён' : 'в сети';

    if (jobs.length === 1) { document.body.insertAdjacentHTML('afterbegin', row(top)); return; }

    const n = jobs.length - 2;
    const waiting = jobs.filter((x) => x.k === 'wait').length;
    const sum = '<span class="hs-sum k-work">' + pulse() + '<b>Гермес: ' + jobs.length + ' дела</b>'
      + (waiting ? '<span class="hs-meta">' + (waiting === 1 ? 'одно ждёт вас' : waiting + ' ждут вас') + '</span>' : '') + '</span>';
    const exp = n > 0 ? '<button class="hs-exp" aria-expanded="false"><span>ещё ' + n + '</span><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button>' : '';
    document.body.insertAdjacentHTML('afterbegin', '<div class="hsb multi" role="status" aria-live="polite">' + jobs.slice(0, 2).map(half).join('') + sum + exp + '</div>');
    const bar = document.querySelector('.hsb.multi');
    const eb = bar.querySelector('.hs-exp');
    if (!eb) return;
    const set = (on) => {
      const old = document.querySelector('.hsx'); if (old) old.remove();
      eb.setAttribute('aria-expanded', on ? 'true' : 'false');
      eb.querySelector('span').textContent = on ? 'свернуть' : 'ещё ' + n;
      bar.classList.toggle('open', on);
      if (on) bar.insertAdjacentHTML('afterend', '<div class="hsx" role="region" aria-label="Все дела Гермеса">' + jobs.map(row).join('') + '</div>');
    };
    eb.addEventListener('click', () => set(eb.getAttribute('aria-expanded') !== 'true'));
    if (name === 'manyopen') set(true);
  });
})();
