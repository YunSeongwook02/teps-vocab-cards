/* 잠긴 단어 데이터(words.enc)를 접속 코드로 풀어 DAY별로 묶은 뒤 화면을 시작한다.
 * words.enc = salt 16바이트 + iv 12바이트 + AES-GCM(gzip(words.json)). 만드는 법은 tools/encrypt.mjs */
(async function () {
  const $id = i => document.getElementById(i), bar = $id('load-bar'), msg = $id('load-msg'), lock = $id('lock');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  let data;
  try {
    const res = await fetch('words.enc');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const total = +res.headers.get('content-length'), parts = []; let got = 0;
    const rd = res.body.getReader();
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      parts.push(value); got += value.length;
      if (total) bar.style.width = Math.min(100, got / total * 100) + '%';
    }
    data = await new Blob(parts).arrayBuffer();
  } catch (e) {
    msg.textContent = '단어를 불러오지 못했습니다. 인터넷 연결을 확인하고 앱을 다시 열어 주세요.';
    return;
  }
  const unlock = async code => {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: data.slice(0, 16), iterations: 600000 }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const gz = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(16, 28) }, key, data.slice(28));
    return JSON.parse(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
  };
  const tidy = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  let rows = null, saved = '';
  try { saved = localStorage.getItem('teps-code') || ''; } catch (e) {}
  if (saved) try { rows = await unlock(saved); } catch (e) {}
  if (!rows) rows = await new Promise(done => {
    lock.hidden = false; msg.textContent = '접속 코드를 입력하면 단어장이 열립니다.';
    lock.addEventListener('submit', async ev => {
      ev.preventDefault();
      const code = tidy($id('code').value);
      if (!code) return;
      msg.textContent = '확인하는 중입니다.';
      try {
        if (!window.DecompressionStream) { msg.textContent = '이 기기의 iOS가 오래되어 열 수 없습니다. iOS 16.4 이상이 필요합니다.'; return; }
        const r = await unlock(code);
        try { localStorage.setItem('teps-code', code); } catch (e) {}
        done(r);
      } catch (e) { msg.textContent = '접속 코드가 맞지 않습니다. 다시 확인해 주세요.'; }
    });
  });
  const days = [];
  for (const { day, topic, sec, ...e } of rows) {
    let d = days[days.length - 1];
    if (!d || d.id !== day) days.push(d = { id: day, topic, freq: [], comp: {} });
    if (sec === 'f') d.freq.push(e); else (d.comp[sec] || (d.comp[sec] = [])).push(e);
  }
  start(days);
})();

function start(DAYS) {

/* ─── 렌더링 ─────────────────────────────────── */
const CAM = 'https://dictionary.cambridge.org/dictionary/english/';
const MW = 'https://www.merriam-webster.com/dictionary/';
const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const kw = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b class="kw">$1</b>');
const clean = w => w.toLowerCase().replace(/[^a-z\s-]/g, '').trim();
const camUrl = w => CAM + clean(w).replace(/\s+/g, '-');
const mwUrl = w => MW + encodeURIComponent(clean(w));
const TAG = { '어휘': 't-vocab', '청해': 't-listen', '독해': 't-read', '문법': 't-grammar' };
const ICON_CHEV = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
const ICON_EXT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 13v6H5V6h6"/></svg>';
const ICON_L = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>';
const ICON_R = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
const ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg>';
/* 영어·한글이 섞인 문구에서 한글 부분만 .ko로 감싼다 (뜻 가리기 대상) */
const HANGUL_RUN = /[\uAC00-\uD7A3\u3131-\u318E](?:[\uAC00-\uD7A3\u3131-\u318E\s,·~()/-]*[\uAC00-\uD7A3\u3131-\u318E])?/g;
const koWrap = s => esc(s).replace(HANGUL_RUN, m => `<span class="ko">${m}</span>`);

/* 단축 표기 [품사, 뜻, 영영풀이, 예문, 해석] → 객체 */
function normSense(s) {
  if (!Array.isArray(s)) return s;
  const [pos, ko, en, xen, xko, ipa] = s;
  const o = { pos, ko, en };
  if (xen) o.ex = [{ en: xen, ko: xko || '' }];
  if (ipa) o.ipa = ipa;
  return o;
}

function stars(n) {
  return `<span class="stars">${'★'.repeat(n)}<span class="dim">${'★'.repeat(3 - n)}</span></span>`;
}

function relRow(label, arr) {
  if (!arr || !arr.length) return '';
  const items = arr.map((d, i) => {
    const sameWord = i > 0 && arr[i - 1].w === d.w;
    return `<span>${sameWord ? '' : `<span class="w">${esc(d.w)}</span>`}${d.pos ? `<span class="rp">${esc(d.pos)}</span>` : ' '}<span class="ko">${esc(d.ko)}</span></span>`;
  }).join('');
  return `<div class="rel"><span class="lab">${label}</span><div class="items">${items}</div></div>`;
}

function pointsBox(points) {
  if (!points || !points.length) return '';
  const rows = points.map(p => {
    const items = p.items ? `<div class="pt-items${p.title ? ' tree' : ''}">${p.items.map(it =>
      `<div><b>${esc(it.en)}</b><span class="ko">${esc(it.ko)}</span>${it.desc ? `<span class="desc ko">${esc(it.desc)}</span>` : ''}</div>`).join('')}</div>` : '';
    return `<div class="pt"><span class="tag ${TAG[p.type] || ''}">${esc(p.type)}</span><div class="pt-body">${p.title ? `<div class="ttl">${koWrap(p.title)}</div>` : ''}${p.note ? `<div class="note">${esc(p.note)}</div>` : ''}${items}</div></div>`;
  }).join('');
  return `<div class="points"><div class="pt-title">텝스 출제 포인트</div>${rows}</div>`;
}

/* Deep Learning: 문단(문자열)과 예문({ en, ko })을 차례로 놓는다. 문단 안 **굵게**, *기울임(영어 표현)* */
const fmt = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>');
function deepBox(deep) {
  if (!deep || !deep.length) return '';
  const body = deep.map(b => typeof b === 'string'
    ? `<p>${fmt(b)}</p>`
    : `<div class="dl-ex"><p class="xen">${kw(b.en)}</p>${b.ko ? `<p class="xko ko">${esc(b.ko)}</p>` : ''}</div>`).join('');
  return `<div class="deep"><div class="dl-title">Deep Learning</div><div class="dl-body">${body}</div></div>`;
}

function entry(e, opts) {
  const isFreq = !!opts.freq;
  const senses = e.senses.map(normSense).map(s => `
    <div class="sense">
      <div class="sl"><span class="pos">${esc(s.pos)}</span><span class="kl"><span class="ko">${esc(s.ko)}</span>${s.ipa ? `<span class="ipa">[${esc(s.ipa)}]</span>` : ''}</span></div>
      ${s.en ? `<p class="en">${esc(s.en)}</p>` : ''}
      ${(s.ex || []).length ? `<div class="ex">${s.ex.map(x => `<div class="xp"><p class="xen">${kw(x.en)}</p>${x.ko ? `<p class="xko ko">${esc(x.ko)}</p>` : ''}</div>`).join('')}</div>` : ''}
    </div>`).join('');
  const links = `<div class="links"><a href="${camUrl(e.word)}" target="_blank" rel="noopener">Cambridge Dictionary${ICON_EXT}</a><a href="${mwUrl(e.word)}" target="_blank" rel="noopener">Merriam-Webster${ICON_EXT}</a></div>`;
  const more = relRow('파생', e.deriv) + relRow('유의어', e.syn) + relRow('반의어', e.ant) + pointsBox(e.points) + deepBox(e.deep) + links;
  return `<article class="entry${isFreq ? ' freq' : ''}${opts.open ? ' open' : ''}"${opts.id ? ` id="${opts.id}"` : ''}>
  <div class="head" role="button" tabindex="0" aria-expanded="${opts.open ? 'true' : 'false'}">${isFreq ? '<span class="dot"></span>' : ''}
    <div class="hl">${e.n ? `<span class="num">${String(e.n).padStart(2, '0')}</span>` : ''}<span class="word">${esc(e.word)}</span>${e.ipa ? `<span class="ipa">[${esc(e.ipa)}]</span>` : ''}</div>
    <div class="hr">${e.stars ? stars(e.stars) : ''}${ICON_CHEV}</div>
  </div>
  <div class="senses">${senses}</div>
  <div class="more">${more}</div>
</article>`;
}

/* ─── DAY 렌더링 ─────────────────────────────── */
const entryId = (d, sec, i) => `e-${d.id}-${sec}-${i}`;
const root = document.documentElement;
const app = document.getElementById('app');
const tabsEl = document.getElementById('tabs');
const dayBtn = document.getElementById('day-btn');
const dayMenu = document.getElementById('day-menu');
let cur = null;
let mode = 'flip';

/* 상단의 DAY 표시와 메뉴 선택 상태 */
function setDay(d) {
  cur = d;
  dayBtn.querySelector('.dn').textContent = `DAY ${d.id}`;
  dayBtn.querySelector('.dt').textContent = d.topic;
  dayMenu.querySelectorAll('.day-opt').forEach(o => o.setAttribute('aria-selected', o.dataset.day === d.id ? 'true' : 'false'));
  document.title = `TEPS 영단어 · DAY ${d.id}`;
  try { localStorage.setItem('teps-day', d.id); } catch (e) {}
}

function renderDay(d) {
  setDay(d);
  shown = d;
  const tiers = Object.keys(d.comp || {});
  const compTotal = tiers.reduce((a, k) => a + d.comp[k].length, 0);
  const idx = DAYS.indexOf(d);
  const prev = DAYS[idx - 1], next = DAYS[idx + 1];

  tabsEl.innerHTML = [
    `<button class="tab" type="button" data-target="freq">빈출단어<small>${d.freq.length}</small></button>`,
    ...tiers.map(k => `<button class="tab" type="button" data-target="s${k}">${k}점<small>${d.comp[k].length}</small></button>`)
  ].join('');

  app.innerHTML = `
  <div class="intro">
    <h1>DAY ${esc(d.id)}</h1>
    <p class="topic">${esc(d.topic).replace(/·/g, ' · ')}</p>
    <p class="src">Hackers TEPS Vocabulary</p>
  </div>
  <section class="section" id="freq">
    <div class="sec-head"><h2>텝스 빈출단어</h2><span class="cnt">${d.freq.length}개</span></div>
    <div class="legend"><span><b>★★★</b> 출제율 최상</span><span><b>★★</b> 출제율 상</span><span><b>★</b> 출제율 중</span></div>
    <div class="rail">${d.freq.map((e, i) => entry(e, { freq: true, open: true, id: entryId(d, 'f', i) })).join('')}</div>
  </section>
  ${tiers.length ? `
  <section class="section" id="comp">
    <div class="sec-head"><h2>텝스 완성단어</h2><span class="cnt">${compTotal}개</span></div>
    <p class="hint">항목을 누르면 영영풀이와 예문이 펼쳐집니다.</p>
    ${tiers.map(k => `<div class="sub" id="s${k}"><h3>${k}점 단어<span class="cnt">${d.comp[k].length}개</span></h3>${d.comp[k].map((e, i) => entry(e, { open: false, id: entryId(d, k, i) })).join('')}</div>`).join('')}
  </section>` : ''}
  <nav class="daynav">
    <button type="button" class="prev" data-day="${prev ? prev.id : ''}" ${prev ? '' : 'disabled'}>${ICON_L}<span><small>이전</small><b>DAY ${prev ? esc(prev.id) + ' ' + esc(prev.topic) : ''}</b></span></button>
    <button type="button" class="next" data-day="${next ? next.id : ''}" ${next ? '' : 'disabled'}><span><small>다음</small><b>DAY ${next ? esc(next.id) + ' ' + esc(next.topic) : ''}</b></span>${ICON_R}</button>
  </nav>`;

  document.getElementById('btn-all').classList.remove('on');
  measureTop();
  onScroll();
}

function goDay(id, keepScroll) {
  const d = DAYS.find(x => x.id === id);
  if (!d) return;
  if (mode === 'list') renderDay(d); else setDay(d);
  if (O.span === 'day') deal(); else saveSession();
  if (!keepScroll) window.scrollTo({ top: 0, behavior: 'auto' });
}

/* DAY 선택 메뉴 (팝오버) */
dayMenu.innerHTML = DAYS.map(d =>
  `<button type="button" class="day-opt" role="option" data-day="${esc(d.id)}" aria-selected="false"><span class="dn">DAY ${esc(d.id)}</span><span class="dt">${esc(d.topic)}</span><span class="dp"></span>${ICON_CHECK}</button>`).join('');
function openMenu(open) {
  dayMenu.hidden = !open;
  dayBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) menuProgress();
  if (open) (dayMenu.querySelector('[aria-selected="true"]') || dayMenu.firstElementChild).focus();
}
dayBtn.addEventListener('click', () => openMenu(dayMenu.hidden));
dayMenu.addEventListener('click', ev => {
  const o = ev.target.closest('.day-opt');
  if (!o) return;
  openMenu(false);
  dayBtn.focus();
  goDay(o.dataset.day);
});
dayMenu.addEventListener('keydown', ev => {
  const opts = Array.from(dayMenu.querySelectorAll('.day-opt'));
  const i = opts.indexOf(document.activeElement);
  if (ev.key === 'ArrowDown') { ev.preventDefault(); (opts[i + 1] || opts[0]).focus(); }
  if (ev.key === 'ArrowUp') { ev.preventDefault(); (opts[i - 1] || opts[opts.length - 1]).focus(); }
});
document.addEventListener('click', ev => {
  if (!dayMenu.hidden && !ev.target.closest('.day-wrap')) openMenu(false);
}, true);
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && !dayMenu.hidden) { openMenu(false); dayBtn.focus(); }
});
app.addEventListener('click', ev => {
  const b = ev.target.closest('.daynav button');
  if (b && b.dataset.day) goDay(b.dataset.day);
});

/* ─── 표제어 펼치기 / 접기 ────────────────────── */
function setOpen(el, open) {
  el.classList.toggle('open', open);
  el.querySelector('.head').setAttribute('aria-expanded', open ? 'true' : 'false');
}
app.addEventListener('click', ev => {
  if (ev.target.closest('a')) return;
  const t = ev.target.closest('.head, .sl');
  if (!t) return;
  const el = t.closest('.entry');
  setOpen(el, !el.classList.contains('open'));
});
app.addEventListener('keydown', ev => {
  if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.classList.contains('head')) {
    ev.preventDefault();
    const el = ev.target.closest('.entry');
    setOpen(el, !el.classList.contains('open'));
  }
});

const btnAll = document.getElementById('btn-all');
btnAll.addEventListener('click', () => {
  const all = Array.from(app.querySelectorAll('.entry'));
  const openAll = all.some(el => !el.classList.contains('open'));
  all.forEach(el => setOpen(el, openAll));
  btnAll.classList.toggle('on', openAll);
});

/* ─── 뜻 가리기 ───────────────────────────────── */
const btnKo = document.getElementById('btn-ko');
btnKo.addEventListener('click', () => {
  const on = document.body.classList.toggle('hide-ko');
  btnKo.classList.toggle('on', on);
  document.querySelectorAll('.ko.show').forEach(el => el.classList.remove('show'));
});
document.addEventListener('click', ev => {
  if (!document.body.classList.contains('hide-ko')) return;
  const k = ev.target.closest('.ko');
  if (k) { ev.preventDefault(); ev.stopPropagation(); k.classList.toggle('show'); }
}, true);

/* ─── 검색 ───────────────────────────────────── */
const INDEX = [];
DAYS.forEach(d => {
  const add = (sec, list, label, ord) => list.forEach((e, i) => INDEX.push({
    day: d, id: entryId(d, sec, i), ord: ord * 1000 + i, word: e.word, wl: e.word.toLowerCase(),
    ko: e.senses.map(normSense).map(s => s.ko).join(', '), label
  }));
  add('f', d.freq, '빈출', 0);
  Object.entries(d.comp || {}).forEach(([k, list], j) => add(k, list, `${k}점`, j + 1));
});
function search(q) {
  q = q.trim().toLowerCase();
  if (!q) return [];
  const out = [];
  for (const it of INDEX) {
    let rank = -1;
    if (it.wl === q) rank = 0;
    else if (it.wl.startsWith(q)) rank = 1;
    else if (it.wl.includes(q)) rank = 2;
    else if (it.ko.toLowerCase().includes(q)) rank = 3;
    if (rank >= 0) out.push({ it, rank });
  }
  out.sort((a, b) => a.rank - b.rank || a.it.day.id.localeCompare(b.it.day.id) || a.it.ord - b.it.ord);
  return out.slice(0, 80).map(o => o.it);
}
function hl(text, q) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return esc(text);
  return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length));
}
const searchEl = document.getElementById('search');
const qEl = document.getElementById('q');
const resultsEl = document.getElementById('results');
const hintEl = document.getElementById('search-hint');
const HINT = hintEl.textContent;
function renderResults() {
  const q = qEl.value.trim();
  const hits = search(q);
  hintEl.textContent = !q ? HINT : hits.length ? `${hits.length}개${hits.length === 80 ? ' (앞의 80개만 표시)' : ''}` : '결과 없음';
  resultsEl.innerHTML = hits.map((it, i) => `<button type="button" class="result" role="option" data-i="${i}">
    <span class="rw">${hl(it.word, q)}</span><span class="rd">DAY ${esc(it.day.id)} · ${esc(it.label)}</span>
    <span class="rk">${hl(it.ko, q)}</span></button>`).join('');
  resultsEl._hits = hits;
}
function openSearch(open) {
  searchEl.hidden = !open;
  document.body.classList.toggle('searching', open);
  if (open) { qEl.focus(); qEl.select(); renderResults(); }
}
function goEntry(it) {
  openSearch(false);
  if (cur !== it.day) { setDay(it.day); if (O.span === 'day') deal(); }
  setMode('list');
  const el = document.getElementById(it.id);
  if (!el) return;
  setOpen(el, true);
  window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - topH() - 8, behavior: 'auto' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 2000);
}
document.getElementById('btn-search').addEventListener('click', () => openSearch(true));
document.getElementById('search-close').addEventListener('click', () => openSearch(false));
qEl.addEventListener('input', renderResults);
qEl.addEventListener('keydown', ev => {
  if (ev.key === 'Enter' && resultsEl._hits && resultsEl._hits.length) { ev.preventDefault(); goEntry(resultsEl._hits[0]); }
  if (ev.key === 'ArrowDown') { ev.preventDefault(); const f = resultsEl.querySelector('.result'); if (f) f.focus(); }
});
resultsEl.addEventListener('click', ev => {
  const b = ev.target.closest('.result');
  if (b) goEntry(resultsEl._hits[+b.dataset.i]);
});
resultsEl.addEventListener('keydown', ev => {
  const items = Array.from(resultsEl.querySelectorAll('.result'));
  const i = items.indexOf(document.activeElement);
  if (ev.key === 'ArrowDown' && i >= 0) { ev.preventDefault(); (items[i + 1] || items[i]).focus(); }
  if (ev.key === 'ArrowUp' && i >= 0) { ev.preventDefault(); (items[i - 1] || qEl).focus(); }
});
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && !searchEl.hidden) { openSearch(false); document.getElementById('btn-search').focus(); }
});

/* ─── 테마 ───────────────────────────────────── */
const btnTheme = document.getElementById('btn-theme');
function syncTheme() {
  const dark = root.getAttribute('data-theme') === 'dark';
  document.getElementById('ic-sun').style.display = dark ? 'block' : 'none';
  document.getElementById('ic-moon').style.display = dark ? 'none' : 'block';
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.content = dark ? '#17191c' : '#f3f3f1';
}
btnTheme.addEventListener('click', () => {
  const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  root.setAttribute('data-theme', next);
  try { localStorage.setItem('teps-theme', next); } catch (e) {}
  syncTheme();
});
syncTheme();
new MutationObserver(syncTheme).observe(root, { attributes: true, attributeFilter: ['data-theme'] });

/* ─── 상단 바 높이 · 구간 이동 · 탭 강조 ───────── */
function topH() { return document.querySelector('.top').offsetHeight; }
function measureTop() { root.style.setProperty('--top-h', topH() + 'px'); }
window.addEventListener('resize', measureTop);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(measureTop);

tabsEl.addEventListener('click', ev => {
  const t = ev.target.closest('.tab');
  if (!t) return;
  const sec = document.getElementById(t.dataset.target);
  if (sec) window.scrollTo({ top: sec.getBoundingClientRect().top + window.scrollY - topH() - 8 });
});

function onScroll() {
  const tabs = Array.from(tabsEl.querySelectorAll('.tab'));
  const line = topH() + 24;
  let curIdx = 0;
  tabs.forEach((t, i) => {
    const sec = document.getElementById(t.dataset.target);
    if (sec && sec.getBoundingClientRect().top <= line) curIdx = i;
  });
  tabs.forEach((t, i) => t.classList.toggle('active', i === curIdx));
}
let ticking = false;
window.addEventListener('scroll', () => {
  if (!ticking) { requestAnimationFrame(() => { onScroll(); ticking = false; }); ticking = true; }
}, { passive: true });


/* ─── 플립카드 ─────────────────────────────────
 * 외운 기록(marks)은 DAY별로 { 단어: [상태, 시각] }. 상태 1=알아요, 0=몰라요, -1=취소.
 * 이 기기의 localStorage에 저장한다. */
const $ = id => document.getElementById(id);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const ALL = [];
DAYS.forEach(d => {
  const add = (sec, list) => list.forEach((e, i) => ALL.push({ k: ALL.length, d, sec, e, id: entryId(d, sec, i) }));
  add('f', d.freq);
  Object.keys(d.comp).forEach(k => add(k, d.comp[k]));
});
const SIG = ALL.length + ':' + ALL.reduce((h, c) => { for (const ch of c.e.word) h = (h * 31 + ch.charCodeAt(0)) % 1000003; return h; }, 7);
const SECS = [['all', '전체'], ['f', '빈출'], ['350', '350점'], ['450', '450점'], ['500', '500점']];
const NAMES = { word: '단어 → 뜻', def: '뜻 → 단어', left: '안 외운 단어', again: '몰라요 누른 단어', all: '모든 단어' };
const O = Object.assign({ sec: 'all', dir: 'word', pick: 'left', span: 'day' }, load('teps-flip-opts', {}));
const marks = load('teps-marks', {});
const S = { queue: [], hist: [], know: 0, again: 0, flipped: false };
const stateOf = c => ((marks[c.d.id] || {})[c.e.word] || [-1])[0];
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const inScope = c => (O.span === 'every' || c.d === cur) && (O.sec === 'all' || c.sec === O.sec);
const picked = c => { const s = stateOf(c); return O.pick === 'all' || (O.pick === 'left' ? s !== 1 : s === 0); };

function saveSession() {
  store('teps-flip', { sig: SIG, day: cur.id, queue: S.queue.map(c => c.k), hist: S.hist.map(h => [h.c.k, h.kind, h.old, h.at]), know: S.know, again: S.again, flipped: S.flipped });
}
function restoreSession() {
  const s = load('teps-flip', null);
  if (!s || s.sig !== SIG || s.day !== cur.id || !s.queue.length) return false;
  S.queue = s.queue.map(k => ALL[k]);
  S.hist = s.hist.map(h => ({ c: ALL[h[0]], kind: h[1], old: h[2], at: h[3] }));
  S.know = s.know; S.again = s.again;
  draw(s.flipped);
  return true;
}
function deal() {
  S.queue = shuffle(ALL.filter(c => inScope(c) && picked(c)));
  S.hist = []; S.know = 0; S.again = 0;
  draw(false);
}

const tagOf = c => c.sec === 'f' ? `빈출${c.e.stars ? ' ' + '★'.repeat(c.e.stars) : ''}` : `${c.sec}점`;
const topRow = (c, side) => `<div class="ftop"><span class="ftag">${esc(tagOf(c))}</span><span>DAY ${esc(c.d.id)} · ${side}</span></div>`;
const wordHTML = (e, cls) => `<div class="fword ${cls || (e.word.length > 13 ? 'long' : '')}" lang="en">${esc(e.word)}</div>${e.ipa ? `<div class="ipa">[${esc(e.ipa)}]</div>` : ''}`;
const sensesHTML = e => `<div class="fsenses">${e.senses.map(normSense).map(s => `<div class="fs"><span class="fp">${esc(s.pos)}</span><span class="fk">${esc(s.ko)}</span></div>`).join('')}</div>`;
function exHTML(e) {
  const xs = e.senses.map(normSense).flatMap(s => (s.ex || []).slice(0, 1)).slice(0, 2);
  const syn = (e.syn || []).map(x => esc(x.w)).join(', ');
  return xs.map(x => `<div class="fex"><p lang="en">${kw(x.en)}</p>${x.ko ? `<p>${esc(x.ko)}</p>` : ''}</div>`).join('') + (syn ? `<div class="fsyn"><b>유의어</b> ${syn}</div>` : '');
}
function setFlip(on, snap) {
  S.flipped = on;
  const card = $('card');
  if (snap) { card.classList.add('snap'); }
  card.classList.toggle('flipped', on);
  if (snap) { void card.offsetWidth; card.classList.remove('snap'); }
  $('front').setAttribute('aria-hidden', on); $('back').setAttribute('aria-hidden', !on);
}
function draw(flipped) {
  const c = S.queue[0], card = $('card');
  const total = S.know + S.queue.length;
  $('f-left').textContent = S.queue.length; $('f-know').textContent = S.know; $('f-again').textContent = S.again;
  $('f-bar').style.width = (total ? S.know / total * 100 : 0) + '%';
  $('f-no').disabled = $('f-yes').disabled = !c;
  $('f-prev').disabled = !S.hist.length;
  $('f-more').disabled = !c;
  card.classList.toggle('end', !c);
  if (c) {
    card.setAttribute('role', 'button'); card.tabIndex = 0;
    if (O.dir === 'word') {
      $('front').innerHTML = topRow(c, '단어') + `<div class="fmain">${wordHTML(c.e)}</div><p class="fhint">눌러서 뜻 보기</p>`;
      $('back').innerHTML = topRow(c, '뜻') + `<div class="fmain">${wordHTML(c.e, 'small')}${sensesHTML(c.e)}</div>` + exHTML(c.e);
    } else {
      $('front').innerHTML = topRow(c, '뜻') + `<div class="fmain">${sensesHTML(c.e)}</div><p class="fhint">눌러서 단어 보기</p>`;
      $('back').innerHTML = topRow(c, '단어') + `<div class="fmain">${wordHTML(c.e)}</div>` + exHTML(c.e);
    }
  } else {
    card.removeAttribute('role'); card.tabIndex = -1;
    const next = DAYS[DAYS.indexOf(cur) + 1];
    const none = !S.know;
    const msg = none ? (O.pick === 'again' ? '몰라요로 표시한 단어가 없습니다.' : '이 범위의 단어를 모두 외웠습니다.') : `${S.know}개를 외웠습니다. 몰라요는 ${S.again}번 눌렀습니다.`;
    $('front').innerHTML = `<div class="fmain"><div class="fword">${none ? '남은 카드 없음' : '끝!'}</div><div>${msg}</div><div class="fend"><button class="btn" type="button" data-end="all">모든 단어 다시 보기</button>${next && O.span === 'day' ? `<button class="btn pri" type="button" data-end="next">DAY ${esc(next.id)}로</button>` : ''}</div></div>`;
    $('back').innerHTML = '';
  }
  setFlip(!!(c && flipped), true);
  totals();
  saveSession();
}
function totals() {
  const pool = ALL.filter(inScope);
  $('f-total').textContent = `외운 단어 ${pool.filter(c => stateOf(c) === 1).length} / ${pool.length}`;
}
function menuProgress() {
  dayMenu.querySelectorAll('.day-opt').forEach(o => {
    const list = ALL.filter(c => c.d.id === o.dataset.day), n = list.filter(c => stateOf(c) === 1).length;
    const p = o.querySelector('.dp');
    p.textContent = `${n}/${list.length}`; p.classList.toggle('full', n === list.length);
  });
}
function drawOpts() {
  $('secs').innerHTML = SECS.map(([v, t]) => `<button class="chip" type="button" data-v="${v}" aria-pressed="${O.sec === v}">${t}</button>`).join('');
  document.querySelectorAll('[data-opt]').forEach(g => g.querySelectorAll('.chip').forEach(b => b.setAttribute('aria-pressed', O[g.dataset.opt] === b.dataset.v)));
  $('opt-now').textContent = `${NAMES[O.dir]} · ${NAMES[O.pick]}${O.span === 'every' ? ' · DAY 전체' : ''}`;
}
function setOpt(k, v) {
  if (O[k] === v) return;
  O[k] = v; store('teps-flip-opts', O); drawOpts();
  if (k === 'dir') draw(false); else deal();
}
$('secs').addEventListener('click', ev => { const b = ev.target.closest('.chip'); if (b) setOpt('sec', b.dataset.v); });
$('opts').addEventListener('click', ev => { const b = ev.target.closest('.chip'); if (b) setOpt(b.closest('[data-opt]').dataset.opt, b.dataset.v); });

function mark(c, s) {
  const day = marks[c.d.id] || (marks[c.d.id] = {});
  const old = (day[c.e.word] || [-1])[0];
  day[c.e.word] = [s, Date.now()];
  store('teps-marks', marks);
  return old;
}
function answer(kind) {
  const c = S.queue.shift();
  if (!c) return;
  const old = mark(c, kind === 'know' ? 1 : 0);
  let at = -1;
  if (kind === 'know') S.know++;
  else {
    S.again++;
    const n = S.queue.length;
    at = Math.min(n, 3 + Math.floor(Math.random() * Math.max(1, n - 3)));
    S.queue.splice(at, 0, c);
  }
  S.hist.push({ c, kind, old, at });
  draw(false);
}
function undo() {
  const h = S.hist.pop();
  if (!h) return;
  if (h.kind === 'know') S.know--;
  else { S.again--; const i = S.queue.indexOf(h.c); if (i >= 0) S.queue.splice(i, 1); }
  mark(h.c, h.old);
  S.queue.unshift(h.c);
  draw(false);
}
function flipCard() { if (S.queue[0]) { setFlip(!S.flipped); saveSession(); } }
$('card').addEventListener('click', ev => {
  const b = ev.target.closest('[data-end]');
  if (!b) return flipCard();
  if (b.dataset.end === 'next') { goDay(DAYS[DAYS.indexOf(cur) + 1].id); return; }
  if (O.pick !== 'all') setOpt('pick', 'all'); else deal();
});
$('f-yes').addEventListener('click', () => answer('know'));
$('f-no').addEventListener('click', () => answer('again'));
$('f-prev').addEventListener('click', undo);
$('f-shuffle').addEventListener('click', deal);
$('f-more').addEventListener('click', () => { const c = S.queue[0]; if (c) goEntry({ day: c.d, id: c.id }); });
document.addEventListener('keydown', ev => {
  if (mode !== 'flip' || !searchEl.hidden || !dayMenu.hidden || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const onBtn = ev.target.closest('button, summary, a, input, textarea');
  if ((ev.key === ' ' || ev.key === 'Enter') && !onBtn) { ev.preventDefault(); if (!ev.repeat) flipCard(); }
  else if (ev.target.closest('input, textarea')) return;
  else if (ev.key === 'ArrowRight' || ev.key === '2') answer('know');
  else if (ev.key === 'ArrowLeft' || ev.key === '1') answer('again');
  else if (ev.key === 'Backspace') { ev.preventDefault(); undo(); }
});

/* 플립카드 / 단어장 전환 */
let shown = null; // 단어장에 지금 그려져 있는 DAY
function setMode(m) {
  mode = m;
  document.body.classList.toggle('m-flip', m === 'flip'); document.body.classList.toggle('m-list', m === 'list');
  $('m-flip').setAttribute('aria-pressed', m === 'flip'); $('m-list').setAttribute('aria-pressed', m === 'list');
  store('teps-mode', m);
  if (m === 'list' && shown !== cur) renderDay(cur);
  measureTop();
}
$('m-flip').addEventListener('click', () => { setMode('flip'); window.scrollTo(0, 0); });
$('m-list').addEventListener('click', () => { setMode('list'); window.scrollTo(0, 0); });

/* ─── 기록 저장 · 옮기기 ─────────────────────── */
$('sync').textContent = '외운 기록은 이 기기에 저장됩니다.';
const mvMsg = t => { $('mv-msg').textContent = t; };
$('mv-copy').addEventListener('click', async () => {
  const text = 'TEPS1:' + JSON.stringify(marks);
  try { await navigator.clipboard.writeText(text); mvMsg('복사했습니다. 다른 기기의 "기록 옮기기"에 붙여 넣으세요.'); }
  catch (e) { $('mv-text').value = text; $('mv-text').select(); mvMsg('아래 칸의 글자를 직접 복사해 주세요.'); }
});
$('mv-in').addEventListener('click', () => {
  let got;
  try { got = JSON.parse($('mv-text').value.trim().replace(/^TEPS1:/, '')); } catch (e) { got = null; }
  if (!got || typeof got !== 'object') { mvMsg('기록을 읽지 못했습니다. 복사한 글자 전체를 붙여 넣어 주세요.'); return; }
  let n = 0;
  for (const c of ALL) {
    const r = (got[c.d.id] || {})[c.e.word], day = marks[c.d.id] || (marks[c.d.id] = {}), mine = day[c.e.word];
    if (Array.isArray(r) && [1, 0, -1].includes(r[0]) && Number.isFinite(r[1]) && (!mine || r[1] > mine[1])) { day[c.e.word] = [r[0], r[1]]; n++; }
  }
  store('teps-marks', marks);
  $('mv-text').value = '';
  if (n) deal();
  mvMsg(n ? `단어 ${n}개의 기록을 합쳤습니다.` : '새로 합칠 기록이 없습니다.');
});

/* ─── 시작: 마지막으로 보던 DAY와 화면 ────────── */
let savedDay = null;
try { savedDay = localStorage.getItem('teps-day'); } catch (e) {}
setDay(DAYS.find(x => x.id === savedDay) || DAYS[0]);
drawOpts();
$('load').hidden = true; $('flip').hidden = false; document.querySelector('.top').hidden = false;
setMode(load('teps-mode', 'flip') === 'list' ? 'list' : 'flip');
if (!restoreSession()) deal();
}
