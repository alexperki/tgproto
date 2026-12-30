(() => {
  'use strict';
  const $ = sel => document.querySelector(sel);
  const $$ = sel => [...document.querySelectorAll(sel)];
  const root = document.documentElement;
  const get = key => { try { return localStorage.getItem('tgproto-' + key); } catch { return null; } };
  const set = (key,value) => {
    try { localStorage.setItem('tgproto-' + key,value); return true; }
    catch { return false; }
  };
  let toastTimer;
  function notify(message) {
    clearTimeout(toastTimer);
    $('#toast').textContent = message;
    toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 3100);
  }

  const theme = $('.theme');
  function applyTheme() {
    const dark = root.dataset.theme === 'dark';
    theme.title = dark ? 'Включить светлую тему' : 'Включить тёмную тему';
    theme.setAttribute('aria-label',theme.title);
    $('meta[name=theme-color]').content = dark ? '#0d1117' : '#ffffff';
  }
  theme.onclick = () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    set('theme',root.dataset.theme);
  };
  applyTheme();

  const bar = $('.bar'), menu = $('.menu');
  function toggleMenu(open) {
    bar.classList.toggle('open',open);
    menu.setAttribute('aria-expanded',String(open));
  }
  menu.onclick = () => toggleMenu(!bar.classList.contains('open'));
  document.addEventListener('click',event => {
    if (!menu.contains(event.target)) toggleMenu(false);
  });
  document.addEventListener('keydown',event => {
    if (event.key === 'Escape' && bar.classList.contains('open')) {
      toggleMenu(false);
      menu.focus();
    }
  });
  function trackMenu() {
    const current = ['#guide','#faq','#about'].includes(location.hash) ? location.hash : '#top';
    for (const a of $$('#nav a')) {
      if (a.hash === current) a.setAttribute('aria-current','location');
      else a.removeAttribute('aria-current');
    }
  }
  window.addEventListener('hashchange',trackMenu);
  trackMenu();

  const tbody = $('#servers'), rows = [...tbody.rows];
  const country = $('#country'), favorites = $('.favorites'), more = $('#more');
  const empty = $('.empty');
  const size = 10;
  let limit = size, selectedOnly = false, sort = '', direction = 0;
  let saved = new Set();
  try {
    const items = JSON.parse(get('saved') || '[]');
    if (Array.isArray(items)) saved = new Set(items.filter(v => typeof v === 'string'));
  } catch { /* Treat corrupt browser storage as empty. */ }

  function showStar(row) {
    const star = row.querySelector('.save');
    const on = saved.has(row.dataset.key);
    star.setAttribute('aria-pressed',String(on));
    star.title = on ? 'Убрать из избранного' : 'Добавить в избранное';
  }
  rows.forEach(showStar);
  function visibleRows() {
    const list = rows.filter(r => (!country.value || country.value === r.dataset.country) &&
      (!selectedOnly || saved.has(r.dataset.key)));
    if (sort) {
      list.sort((a,b) => {
        if (sort === 'country') return direction * a.cells[0].textContent.localeCompare(b.cells[0].textContent,'ru');
        return direction * (Number(a.dataset[sort]) - Number(b.dataset[sort]));
      });
    }
    return list;
  }
  function render(expand = false) {
    const list = visibleRows();
    if (!expand) limit = size;
    const visible = list.slice(0,limit);
    const keep = new Set(visible);
    for (const row of rows) row.hidden = !keep.has(row);
    const batch = document.createDocumentFragment();
    for (const row of visible) batch.append(row);
    tbody.prepend(batch);
    $('#count').textContent = list.length;
    more.hidden = limit >= list.length;
    more.querySelector('span').textContent = Math.max(0,Math.min(size, list.length - limit));
    empty.hidden = list.length !== 0;
    $('.empty h3').textContent = country.value ? 'Нет избранных прокси в этой стране' : 'В избранном пока нет прокси';
    $('.empty p').textContent = 'Нажмите звёздочку рядом с сервером, чтобы сохранить его в этом браузере.';
    $('#selected-country').textContent = country.selectedOptions[0].textContent.replace(/ \(\d+\)$/,'');
    favorites.setAttribute('aria-pressed', String(selectedOnly));
    for (const button of $$('[data-sort]')) {
      if (button.dataset.sort === sort) button.parentElement.setAttribute('aria-sort', direction > 0 ? 'ascending' : 'descending');
      else button.parentElement.removeAttribute('aria-sort');
    }
  }
  for (const button of $$('[data-sort]')) {
    button.onclick = () => {
      direction = sort === button.dataset.sort ? (direction === 1 ? -1 : 0) : 1;
      sort = direction ? button.dataset.sort : '';
      render();
    };
  }
  country.onchange = () => render();
  favorites.onclick = () => { selectedOnly = !selectedOnly; render(); };
  $('.empty button').onclick = () => {
    selectedOnly = false;
    country.value = '';
    render();
    favorites.focus({preventScroll:true});
  };
  more.onclick = event => {
    const previous = limit;
    limit += size;
    render(true);
    if (event.detail === 0 || more.hidden) visibleRows()[previous]?.querySelector('a').focus({preventScroll:true});
  };
  render();

  async function copyLink(row) {
    const href = row.querySelector('a').href;
    const button = row.querySelector('.copy');
    try {
      await navigator.clipboard.writeText(href);
      button.classList.add('done');
      notify('Ссылка на прокси скопирована');
      setTimeout(() => button.classList.remove('done'),1800);
    } catch {
      const field = $('#manual input');
      field.value = href;
      $('#manual').showModal();
      field.select();
    }
  }
  tbody.addEventListener('click', event => {
    const row = event.target.closest('tr');
    if (!row) return;
    if (event.target.closest('.copy')) return copyLink(row);
    if (!event.target.closest('.save')) return;
    const key = row.dataset.key;
    const present = saved.has(key);
    if (present) saved.delete(key);
    else saved.add(key);
    const persist = set('saved',JSON.stringify([...saved]));
    showStar(row);
    if (selectedOnly) {
      render(true);
      (empty.hidden ? favorites : $('.empty button')).focus({preventScroll:true});
    }
    notify(!persist ? 'Изменения сохранятся только до перезагрузки страницы' :
      present ? 'Прокси удалён из избранного' : 'Прокси добавлен в избранное');
  });

  const stamp = $('#stamp'), refresh = $('.refresh');
  const checked = new Date(stamp.dateTime);
  const timeMSK = options => new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',...options});
  const day = timeMSK({dateStyle:'short'});
  function showDate() {
    const now = new Date();
    const previousDay = day.format(checked) !== day.format(now);
    const date = previousDay ? timeMSK({day:'numeric',month:'short'}).format(checked)+' ' : '';
    $('.updated .verb').textContent = previousDay ? 'Обновлено ' : 'Обновлено в ';
    stamp.textContent = date + timeMSK({timeStyle:'short'}).format(checked) + ' МСК';
    const old = now.getTime()-checked.getTime()>12*3600*1000;
    $('.updated').classList.toggle('old',old);
    $('#stale').hidden = !old;
  }
  showDate();
  const local = location.protocol === 'file:';
  refresh.hidden = local;
  let checking = false;
  async function fetchVersion(manual) {
    if (checking || local || (!manual && document.hidden)) return;
    checking = true;
    if (manual) refresh.setAttribute('aria-busy','true');
    try {
      const res = await fetch('./version.json?t='+Date.now(), {cache:'no-store',signal:AbortSignal.timeout(9000)});
      if (!res.ok) throw Error();
      const info = await res.json();
      const newer = info.version !== root.dataset.version && Date.parse(info.checkedAt) >= checked.getTime();
      if (newer && manual) {
        const url = new URL(location.href);
        url.searchParams.set('v',info.version);
        location.replace(url);
      } else if (newer) {
        refresh.classList.add('available');
        refresh.title = 'Доступен новый список';
        notify('Доступен новый список. Нажмите кнопку обновления.');
      } else if (manual) {
        notify($('#stale').hidden ? 'У вас последняя версия списка' : 'Новых данных пока нет');
      }
    } catch {
      if (manual) notify('Не удалось обновить список. Попробуйте позже.');
    } finally {
      checking = false;
      refresh.removeAttribute('aria-busy');
    }
  }
  refresh.onclick = () => fetchVersion(true);
  if (!local) {
    const url = new URL(location.href);
    if (url.searchParams.has('v')) {
      url.searchParams.delete('v');
      history.replaceState(null,'',url);
    }
    setInterval(() => { showDate(); fetchVersion(false); }, 15*60*1000);
  }
})();
