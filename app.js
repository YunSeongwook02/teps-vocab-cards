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
    <div class="hl">${e.n ? `<span class="num">${String(e.n).padStart(2, '0')}</span>` : ''}<span class="word" data-say="${esc(e.word)}">${esc(e.word)}</span>${e.ipa ? `<span class="ipa">[${esc(e.ipa)}]</span>` : ''}${spkBtn(e)}</div>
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
  review = null; cover = ''; drawStudy();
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
// 앞면의 단어를 누르면 카드가 뒤집히면서 읽는다. 앞면의 스피커는 뜻을 미리 알려 주지 않게 발음만 읽는다
const wordHTML = (e, cls, front) => `<div class="fword ${cls || (e.word.length > 13 ? 'long' : '')}" lang="en"${front ? '' : ` data-say="${esc(e.word)}"`}>${esc(e.word)}</div><div class="say">${e.ipa ? `<span class="ipa">[${esc(e.ipa)}]</span>` : ''}${spkBtn(e, front)}</div>`;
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
  $('front').inert = on; $('back').inert = !on;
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
      $('front').innerHTML = topRow(c, '단어') + `<div class="fmain">${wordHTML(c.e, '', true)}</div><p class="fhint">눌러서 뜻 보기</p>`;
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
  hush();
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
  hush();
  const h = S.hist.pop();
  if (!h) return;
  if (h.kind === 'know') S.know--;
  else { S.again--; const i = S.queue.indexOf(h.c); if (i >= 0) S.queue.splice(i, 1); }
  mark(h.c, h.old);
  S.queue.unshift(h.c);
  draw(false);
}
function flipCard() {
  if (!S.queue[0]) return;
  setFlip(!S.flipped); saveSession();
  if (S.flipped && sound) readAloud(S.queue[0]); else hush();
}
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

/* ─── 읽어주기 ─────────────────────────────────
 * data-say="단어"가 붙은 곳을 누르면 영어 발음과 한국어 뜻을 차례로 읽는다. data-en이 있으면 발음만 읽는다.
 * 기기에 들어 있는 음성(speechSynthesis)을 쓴다. */
let sound = load('teps-sound', { on: true }).on; // 카드를 뒤집을 때 자동으로 읽을지
let speaking = [], toastTimer = 0, sayNo = 0;    // speaking: 읽는 도중 브라우저가 지우지 않도록 붙잡아 둔다
const synth = window.speechSynthesis;
const VOICES = { en: /samantha|google us english|aria|jenny|zira/i, ko: /yuna|유나|google 한국의|sunhi|heami/i };
if (synth) synth.getVoices(); // 음성 목록을 미리 불러 둔다
function toast(t) {
  $('toast').textContent = t; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4000);
}
/* '~를 (차에서) 내려 주다' → '뭐뭐를 차에서 내려 주다'. (= fridge), (-s)처럼 영어가 든 괄호는 읽지 않는다 */
const JOSA = { 을: '를', 이: '가', 은: '는', 과: '와', 으로: '로' };
const spoken = ko => ko.replace(/\([^)]*[A-Za-z][^)]*\)/g, ' ').replace(/~\s*(으로|을|이|은|과)(?=[\s,)/부]|$)/g, (m, j) => '~' + JOSA[j]).replace(/~\s*/g, '뭐뭐').replace(/[()[\]]/g, ' ').replace(/[=→]/g, ' ').replace(/[·/;]/g, ', ').replace(/\s+/g, ' ').trim();
const partsOf = (c, enOnly) => [{ lang: 'en', text: c.e.word.replace(/~/g, 'something').replace(/[()]/g, ' ') }, ...(enOnly ? [] : [{ lang: 'ko', text: c.e.senses.map(normSense).map(s => spoken(s.ko)).join('. ') }])];
function hush() { sayNo++; if (synth && (synth.speaking || synth.pending)) synth.cancel(); hushOther(); }
function readAloud(c, enOnly) {
  hush();
  const no = sayNo, parts = partsOf(c, enOnly);
  if (!synth || synth.getVoices().length && !parts.every(p => hasVoice(p.lang))) { sayOther(parts, no); return; }
  sayDevice(parts, no);
}
const hasVoice = l => !!synth && synth.getVoices().some(v => v.lang.toLowerCase().startsWith(l));
function sayDevice(parts, no) {
  let started = false;
  const fail = () => { if (no === sayNo && !started) { started = true; synth.cancel(); sayOther(parts, no); } };
  speaking = parts.map(p => {
    const u = new SpeechSynthesisUtterance(p.text), vs = synth.getVoices().filter(v => v.lang.toLowerCase().startsWith(p.lang));
    u.lang = p.lang === 'en' ? 'en-US' : 'ko-KR';
    const v = vs.find(x => VOICES[p.lang].test(x.name));
    if (v) u.voice = v;
    u.rate = p.lang === 'en' ? 0.9 : 1;
    u.onstart = () => { started = true; };
    u.onerror = e => { if (e.error !== 'canceled' && e.error !== 'interrupted') fail(); };
    return u;
  });
  speaking.forEach(u => synth.speak(u));
  setTimeout(fail, 2500);
}
/* 다른 음성도 없을 때: 기기에 있는 언어만이라도 읽고, 들을 수 있는 방법을 알려 준다 */
function noVoice(parts, no) {
  const can = parts.filter(p => hasVoice(p.lang));
  if (can.length && can.length < parts.length) sayDevice(can, no);
  const lack = parts.some(p => p.lang === 'en' && !hasVoice('en')) ? '영어' : '한국어';
  toast(`여기에는 ${lack} 음성이 없습니다. 이 페이지를 Chrome이나 Edge에서 열면 들을 수 있습니다.`);
}
const SPK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>';
function spkBtn(e, enOnly) { return `<button class="spk" type="button" data-say="${esc(e.word)}"${enOnly ? ' data-en' : ''} aria-label="${enOnly ? '발음 듣기' : '발음과 뜻 듣기'}">${SPK}</button>`; }
/* 뜻을 가려 둔 화면에서는 발음만 읽는다 */
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-say]');
  if (!b || ev.target.closest('.cover:not(.show)')) return;
  ev.stopPropagation();
  const li = b.closest('li');
  readAloud(BYWORD.get(b.dataset.say), 'en' in b.dataset || b.closest('#app') && document.body.classList.contains('hide-ko') || !!(li && li.querySelector('.wm.cover:not(.show)')));
}, true);
function drawSound() {
  const b = $('btn-sound');
  b.classList.toggle('on', sound); b.setAttribute('aria-pressed', sound);
}
$('btn-sound').addEventListener('click', () => {
  sound = !sound; store('teps-sound', { on: sound }); drawSound();
  if (!sound) hush();
  toast(sound ? '카드를 뒤집을 때 발음과 뜻을 읽습니다.' : '카드를 뒤집어도 읽지 않습니다. 단어를 누르면 들을 수 있습니다.');
});
drawSound();

function hushOther() {}
function sayOther(parts, no) { noVoice(parts, no); }

/* 단계 학습에서 새로 외운 단어를 플립카드의 남은 카드에서 뺀다 */
function prune() {
  if (O.pick === 'all') return;
  const n = S.queue.length;
  S.queue = S.queue.filter(picked);
  if (S.queue.length !== n) draw(false);
}

/* 플립카드 / 단계 학습 / 단어장 전환 */
let shown = null; // 단어장에 지금 그려져 있는 DAY
function setMode(m) {
  mode = m;
  document.body.classList.toggle('m-flip', m === 'flip'); document.body.classList.toggle('m-list', m === 'list'); document.body.classList.toggle('m-study', m === 'study');
  $('m-flip').setAttribute('aria-pressed', m === 'flip'); $('m-list').setAttribute('aria-pressed', m === 'list'); $('m-study').setAttribute('aria-pressed', m === 'study');
  store('teps-mode', m);
  if (m === 'list' && shown !== cur) renderDay(cur);
  if (m === 'study') { review = null; drawStudy(); }
  if (m === 'flip') prune();
  measureTop();
}
$('m-flip').addEventListener('click', () => { setMode('flip'); window.scrollTo(0, 0); });
$('m-study').addEventListener('click', () => { setMode('study'); window.scrollTo(0, 0); });
$('m-list').addEventListener('click', () => { setMode('list'); window.scrollTo(0, 0); });


/* ─── 단계 학습 ─────────────────────────────────
 * DAY 하나를 훑기 → 쓰기 → 테스트 1 → 쓰기 → 테스트 2 순서로 외우고, 끝난 단어는 날짜 간격을 두고 복습한다.
 * study[DAY][단어] = [틀린 횟수, 복습 단계, 복습 날짜(일 번호, 0이면 졸업), 저장 시각]
 * study[DAY]['#session'] = [{ step, list, r, d }, 저장 시각]  (r: 카드별 결과 1/0, d: 써 본 단어) */
const study = load('teps-study', {});
const GAPS = [1, 3, 7, 14, 30];        // 복습 간격(일)
const BATCH = 50;                      // 복습 한 번에 나오는 최대 단어 수
const STEPS = [['scan', '훑기'], ['write1', '쓰기'], ['test1', '테스트 1'], ['write2', '쓰기'], ['test2', '테스트 2']];
const TITLE = {
  scan: ['전체 단어 훑기', '뜻을 먼저 머릿속으로 말해 보고 카드를 뒤집으세요. 바로 떠오르지 않았다면 몰라요입니다.'],
  write1: ['모르는 단어 쓰기', '한두 번 보고 쓴 다음, 단어를 가리고 뜻만 보면서 떠올려 써 보세요.'],
  test1: ['테스트 1', '틀리면 2회 틀린 단어가 됩니다.'],
  write2: ['2회 틀린 단어 쓰기', '예문까지 같이 읽고, 단어를 가린 채 다시 떠올려 써 보세요.'],
  test2: ['테스트 2', '여기서도 틀리면 3회 틀린 단어로 따로 모아 둡니다.']
};
const today = () => { const d = new Date(); return Math.floor((d - d.getTimezoneOffset() * 60000) / 86400000); };
const BYWORD = new Map(ALL.map(c => [c.e.word, c]));
const rec = c => (study[c.d.id] || {})[c.e.word];
const due = c => { const r = rec(c); return r && r[2] > 0 && r[2] <= today(); };
let review = null, stFlipped = false, cover = '', wrongN = 3;

function setRec(c, miss, box, day) {
  (study[c.d.id] || (study[c.d.id] = {}))[c.e.word] = [miss, box, day, Date.now()];
  touched('study-' + c.d.id, c.e.word);
}
const sess = () => ((study[cur.id] || {})['#session'] || [null])[0];
function setSess(s) {
  if (s && !s.on) s.on = (sess() || {}).on || today(); // 이 DAY를 공부하기 시작한 날
  (study[cur.id] || (study[cur.id] = {}))['#session'] = [s, Date.now()];
  store('teps-study', study);
  touched('study-' + cur.id, '#session');
}
const words = list => list.map(w => BYWORD.get(w)).filter(Boolean);
const missed = s => s.list.filter((w, i) => s.r[i] === 0);

/* 한 단계를 끝낼 때 틀린 횟수와 첫 복습 날짜를 적는다 */
function finish(s) {
  const n = { scan: 1, test1: 2, test2: 3 }[s.step];
  s.list.forEach((w, i) => {
    const c = BYWORD.get(w), ok = s.r[i] === 1;
    if (ok) setRec(c, n - 1, s.step === 'scan' ? 2 : 0, today() + (s.step === 'scan' ? GAPS[2] : GAPS[0]));
    else setRec(c, n, 0, s.step === 'test2' ? today() + GAPS[0] : 0);
    mark(c, ok ? 1 : 0);
  });
  const miss = missed(s);
  const next = !miss.length || s.step === 'test2' ? 'done' : { scan: 'write1', test1: 'write2' }[s.step];
  setSess({ step: next, list: miss, r: [], d: [] });
}
/* 복습: 맞히면 다음 간격으로, 틀리면 횟수를 더하고 내일 다시 */
function reviewed(c, ok) {
  const [miss, box] = rec(c);
  if (!ok) setRec(c, miss + 1, 0, today() + GAPS[0]);
  else if (miss === 0 || box + 1 >= GAPS.length) setRec(c, miss, GAPS.length, 0);
  else setRec(c, miss, box + 1, today() + GAPS[box + 1]);
  mark(c, ok ? 1 : 0);
  store('teps-study', study);
}
function dueList() { return ALL.filter(due).sort((a, b) => rec(b)[0] - rec(a)[0] || rec(a)[2] - rec(b)[2]); }

const wordRow = (c, extra, hide) => {
  const x = c.e.senses.map(normSense).flatMap(s => s.ex || [])[0];
  return `<li data-w="${esc(c.e.word)}"><div class="ww${hide === 'word' ? ' cover' : ''}" lang="en" data-say="${esc(c.e.word)}">${esc(c.e.word)}${c.e.ipa ? `<span class="ipa">[${esc(c.e.ipa)}]</span>` : ''}${spkBtn(c.e)}</div>${extra}<div class="wm${hide === 'def' ? ' cover' : ''}">${c.e.senses.map(normSense).map(s => esc(s.ko)).join(' / ')}</div>${x && hide !== 'word' ? `<div class="wx"><span lang="en">${kw(x.en)}</span>${hide === 'def' ? '' : ' ' + esc(x.ko || '')}</div>` : ''}</li>`;
};
const headHTML = (t, p) => `<div class="st-head"><h2>${t}</h2><p>${p}</p></div>`;

function cardHTML(c, i, n, know) {
  return `<div class="bar" aria-hidden="true"><i style="width:${i / n * 100}%"></i></div>
  <div class="line"><div class="tally"><span><b>${i + 1}</b> / ${n}</span><span>알아요 <b>${know}</b></span><span>몰라요 <b>${i - know}</b></span></div></div>
  <div class="stage"><div class="fcard" id="st-card" tabindex="0" role="button" aria-label="카드 뒤집기">
    <div class="face front">${topRow(c, '단어')}<div class="fmain">${wordHTML(c.e, '', true)}</div><p class="fhint">뜻을 떠올린 다음 눌러서 확인하기</p></div>
    <div class="face back" aria-hidden="true" inert>${topRow(c, '뜻')}<div class="fmain">${wordHTML(c.e, 'small')}${sensesHTML(c.e)}</div>${exHTML(c.e)}</div>
  </div></div>
  <div class="acts"><button class="btn" type="button" data-st="undo"${i ? '' : ' disabled'}>이전</button><button class="btn no" type="button" data-st="no" disabled>몰라요</button><button class="btn yes" type="button" data-st="yes" disabled>알아요</button></div>`;
}
function drawStudy() {
  if (mode !== 'study') return;
  stFlipped = false;
  const s = sess(), body = $('st-body'), pool = ALL.filter(c => c.d === cur), at = s ? STEPS.findIndex(x => x[0] === s.step) : -1;
  $('steps').hidden = !!review;
  $('steps').innerHTML = STEPS.map(([k, t], i) => `<li class="${s && (s.step === 'done' || i < at) ? 'past' : i === at ? 'now' : ''}"${i === at ? ' aria-current="step"' : ''}>${t}</li>`).join('');
  const n = dueList().length;
  $('due').hidden = !n || !!review;
  $('due-n').textContent = `오늘 복습할 단어 ${n}개`;
  if (review) drawReview(body);
  else if (!s) {
    body.innerHTML = headHTML(`DAY ${esc(cur.id)} 시작하기`, `단어 ${pool.length}개를 훑어 모르는 단어를 고르고, 책에 써 본 다음 테스트합니다. 중간에 닫아도 이어서 할 수 있습니다.`) +
      `<div class="acts one"><button class="btn pri" type="button" data-st="start">훑기 시작</button></div>`;
  } else if (s.step === 'done') {
    const c = [0, 0, 0, 0], left = [];
    pool.forEach(x => { const r = rec(x); if (r) { c[Math.min(3, r[0])]++; if (r[2] > 0) left.push(r[2]); } });
    const nx = left.length ? Math.max(0, Math.min(...left) - today()) : -1, sum = Math.max(1, c[0] + c[1] + c[2] + c[3]);
    const hard = pool.filter(x => rec(x) && rec(x)[0] >= 3);
    body.innerHTML = headHTML(`DAY ${esc(cur.id)} 학습을 마쳤습니다`, nx < 0 ? '이 DAY의 복습까지 모두 끝났습니다.' : nx === 0 ? '오늘 복습할 단어가 있습니다.' : `다음 복습은 ${nx === 1 ? '내일' : nx + '일 뒤'}입니다. 그날 이 화면 위쪽에 복습이 나타납니다.`) +
      `<div class="sum">${[['처음부터 앎', 0], ['1회 틀림', 1], ['2회 틀림', 2], ['3회 이상 틀림', 3]].map(([t, i]) => `<div><span>${t}</span><i style="width:${c[i] / sum * 100}%"></i><b>${c[i]}</b></div>`).join('')}</div>` +
      (hard.length ? `<ul class="wl">${hard.map(x => wordRow(x, `<span class="wn">${rec(x)[0]}회</span>`)).join('')}</ul>` : '') +
      `<div class="line"><span></span><button class="ghost" type="button" data-st="again">이 DAY 처음부터 다시 하기</button></div>`;
  } else if (s.step.startsWith('write')) {
    const list = words(s.list), done = new Set(s.d);
    body.innerHTML = headHTML(`${TITLE[s.step][0]} ${list.length}개`, TITLE[s.step][1]) +
      `<div class="chips" role="group" aria-label="가리기">${[['', '모두 보기'], ['word', '단어 가리기'], ['def', '뜻 가리기']].map(([v, t]) => `<button class="chip" type="button" data-cover="${v}" aria-pressed="${cover === v}">${t}</button>`).join('')}</div>
      <ul class="wl">${list.map(c => wordRow(c, `<button class="tick" type="button" aria-pressed="${done.has(c.e.word)}">썼어요</button>`, cover)).join('')}</ul>
      <p class="sync">쓴 직후보다 10분 이상 쉬었다가 테스트해야 정말 외웠는지 알 수 있습니다.</p>
      <div class="acts two"><button class="btn" type="button" data-st="undo">이전</button><button class="btn pri" type="button" data-st="test">테스트 시작 (<span id="st-d">${done.size}</span>/${list.length} 씀)</button></div>`;
  } else {
    body.innerHTML = headHTML(...TITLE[s.step]) + cardHTML(BYWORD.get(s.list[s.r.length]), s.r.length, s.list.length, s.r.filter(Boolean).length);
  }
  drawWrong();
  drawPlan();
}
function drawReview(body) {
  const i = review.r.length, n = review.list.length;
  if (i < n) {
    body.innerHTML = headHTML('오늘의 복습', '맞히면 다음 복습이 더 뒤로 가고, 틀리면 내일 다시 나옵니다.') + cardHTML(review.list[i], i, n, review.r.filter(x => x.ok).length);
    return;
  }
  const bad = review.r.filter(x => !x.ok).map(x => x.c), more = dueList().length;
  body.innerHTML = headHTML('복습을 마쳤습니다', bad.length ? `틀린 단어 ${bad.length}개를 책에 써 보세요. 내일 다시 나옵니다.` : `${n}개를 모두 맞혔습니다.`) +
    (bad.length ? `<ul class="wl">${bad.map(c => wordRow(c, `<span class="wn">${rec(c)[0]}회</span>`)).join('')}</ul>` : '') +
    `<div class="acts two"><button class="btn" type="button" data-st="undo">이전</button>${more ? `<button class="btn pri" type="button" data-st="more">남은 ${more}개 이어서 복습</button>` : '<button class="btn pri" type="button" data-st="close">DAY 학습으로 돌아가기</button>'}</div>`;
}
function drawWrong() {
  const count = ALL.filter(c => rec(c) && rec(c)[0] >= 3).length;
  $('wrong-n').textContent = `3회 이상 ${count}개`;
  if (!$('wrong').open) return;
  $('wrong-f').querySelectorAll('.chip').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === wrongN));
  const list = ALL.filter(c => { const r = rec(c); return r && (wrongN === 3 ? r[0] >= 3 : r[0] === wrongN); });
  $('wrong-list').innerHTML = list.length ? `<ul class="wl">${list.map(c => wordRow(c, `<span class="wn">DAY ${esc(c.d.id)} · ${rec(c)[0]}회${rec(c)[1] >= GAPS.length ? ' · 복습 끝' : ''}</span>`)).join('')}</ul>` : '<p>해당하는 단어가 없습니다.</p>';
}
$('wrong').addEventListener('toggle', drawWrong);
$('wrong-f').addEventListener('click', ev => { const b = ev.target.closest('.chip'); if (b) { wrongN = +b.dataset.v; drawWrong(); } });

function flipStudy() {
  const card = $('st-card');
  if (!card) return;
  stFlipped = !stFlipped;
  card.classList.toggle('flipped', stFlipped);
  card.querySelector('.front').setAttribute('aria-hidden', stFlipped); card.querySelector('.back').setAttribute('aria-hidden', !stFlipped);
  card.querySelector('.front').inert = stFlipped; card.querySelector('.back').inert = !stFlipped;
  const c = review ? review.list[review.r.length] : BYWORD.get(sess().list[sess().r.length]);
  if (stFlipped && sound) readAloud(c); else hush();
  // 뜻을 확인한 뒤에만 답할 수 있다
  document.querySelectorAll('[data-st="no"], [data-st="yes"]').forEach(b => { b.disabled = false; });
}
function startReview() { review = { list: dueList().slice(0, BATCH), r: [] }; drawStudy(); window.scrollTo(0, 0); }
function studyAct(act) {
  hush();
  const s = sess();
  if (act === 'start') setSess({ step: 'scan', list: ALL.filter(c => c.d === cur).map(c => c.e.word), r: [], d: [] });
  else if (act === 'again') {
    const b = document.querySelector('[data-st="again"]');
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '한 번 더 누르면 틀린 횟수를 새로 셉니다'; return; }
    setSess(null);
  } else if (act === 'more') { startReview(); return; }
  else if (act === 'close') review = null;
  else if (act === 'test') { cover = ''; setSess({ step: s.step === 'write1' ? 'test1' : 'test2', list: shuffle(s.list.slice()), r: [], d: [] }); }
  else if (act === 'yes' || act === 'no') {
    const ok = act === 'yes';
    if (review) { const c = review.list[review.r.length]; review.r.push({ c, ok, old: rec(c), was: stateOf(c) }); reviewed(c, ok); }
    else {
      const t = { ...s, r: [...s.r, ok ? 1 : 0] };
      if (t.r.length < t.list.length) setSess(t); else finish(t);
    }
  } else if (act === 'undo') {
    if (review) {
      const h = review.r.pop();
      if (h) { setRec(h.c, h.old[0], h.old[1], h.old[2]); mark(h.c, h.was); store('teps-study', study); }
    } else if (s.step === 'write1' || s.step === 'write2') {
      // 바로 앞 단계의 마지막 카드로 돌아간다
      const prev = s.step === 'write1' ? 1 : 2;
      const pool = ALL.filter(c => c.d === cur && rec(c) && (prev === 1 || rec(c)[0] >= 1)).map(c => c.e.word);
      const miss = new Set(s.list), last = s.list[s.list.length - 1], rest = pool.filter(w => w !== last);
      setSess({ step: prev === 1 ? 'scan' : 'test1', list: [...rest, last], r: rest.map(w => miss.has(w) ? 0 : 1), d: [] });
    } else setSess({ ...s, r: s.r.slice(0, -1) });
  }
  const step = (sess() || {}).step;
  drawStudy();
  if (!s || s.step !== step || review === null && act === 'close') window.scrollTo(0, 0);
}
$('due-go').addEventListener('click', startReview);
$('study').addEventListener('click', ev => {
  const a = ev.target.closest('[data-st]'), cv = ev.target.closest('[data-cover]'), tick = ev.target.closest('.tick'), hid = ev.target.closest('.cover');
  if (a) studyAct(a.dataset.st);
  else if (cv) { cover = cv.dataset.cover; drawStudy(); }
  else if (tick) {
    const s = sess(), w = tick.closest('li').dataset.w, d = s.d.includes(w) ? s.d.filter(x => x !== w) : [...s.d, w];
    setSess({ ...s, d }); tick.setAttribute('aria-pressed', d.includes(w)); $('st-d').textContent = d.length;
  } else if (hid) hid.classList.toggle('show');
  else if (ev.target.closest('#st-card')) flipStudy();
});
document.addEventListener('keydown', ev => {
  if (mode !== 'study' || !$('st-card') || !searchEl.hidden || !dayMenu.hidden || ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat) return;
  const yes = document.querySelector('[data-st="yes"]');
  if ((ev.key === ' ' || ev.key === 'Enter') && !ev.target.closest('button, summary, a, input, textarea')) { ev.preventDefault(); flipStudy(); }
  else if ((ev.key === 'ArrowRight' || ev.key === '2') && !yes.disabled) studyAct('yes');
  else if ((ev.key === 'ArrowLeft' || ev.key === '1') && !yes.disabled) studyAct('no');
  else if (ev.key === 'Backspace') { ev.preventDefault(); if (!document.querySelector('[data-st="undo"]').disabled) studyAct('undo'); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('st-card')) drawStudy(); });

/* ─── 복습 일정 ─────────────────────────────────
 * 언제 어떤 단어를 다시 볼지 날짜별로 보여 주고, Claude Duet 같은 비서에게 넘길 수 있게 글로 만든다. */
const dateOf = n => new Date(n * 86400000); // 일 번호는 현지 날짜 기준이므로 UTC 값으로 읽는다
const isoDay = n => dateOf(n).toISOString().slice(0, 10);
const koDay = n => { const d = dateOf(n); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일(${'일월화수목금토'[d.getUTCDay()]})`; };
const koOf = c => c.e.senses.map(normSense).map(s => s.ko).join(' / ');
/* { 일 번호: [단어 카드] }. 지난 복습은 오늘로 모으고, 많이 틀린 단어를 앞에 둔다 */
function schedule() {
  const by = {}, now = today();
  ALL.forEach(c => { const r = rec(c); if (r && r[2] > 0) (by[Math.max(now, r[2])] || (by[Math.max(now, r[2])] = [])).push(c); });
  Object.values(by).forEach(l => l.sort((a, b) => rec(b)[0] - rec(a)[0]));
  return by;
}
/* 공부를 시작한 날짜별 DAY */
function studied() {
  return DAYS.map(d => ({ d, s: ((study[d.id] || {})['#session'] || [null])[0] })).filter(x => x.s && x.s.on)
    .map(({ d, s }) => ({ d, on: s.on, done: s.step === 'done', wrong: ALL.filter(c => c.d === d && rec(c) && rec(c)[0] > 0).length }))
    .sort((a, b) => a.on - b.on || a.d.id.localeCompare(b.d.id));
}
const daysIn = list => DAYS.map(d => [d, list.filter(c => c.d === d)]).filter(x => x[1].length);
function drawPlan() {
  const by = schedule(), dates = Object.keys(by).map(Number).sort((a, b) => a - b), now = today();
  $('plan-n').textContent = dates.length ? `다음 ${dates[0] === now ? '오늘' : dates[0] === now + 1 ? '내일' : koDay(dates[0])}` : '';
  if (!$('plan').open) return;
  const word = c => `<span lang="en">${esc(c.e.word)}</span>${rec(c)[0] ? ` <small>${rec(c)[0]}회</small>` : ''}`;
  $('plan-list').innerHTML = dates.length ? dates.map(n => `<details class="pd"${n === dates[0] ? ' open' : ''}><summary><b>${n === now ? '오늘 ' : ''}${koDay(n)}</b><span>${by[n].length}개</span></summary>${daysIn(by[n]).map(([d, l]) => `<p><b>DAY ${esc(d.id)} ${esc(d.topic)}</b> ${l.map(word).join(', ')}</p>`).join('')}</details>`).join('')
    : '<p>아직 예정된 복습이 없습니다. DAY 하나를 테스트까지 마치면 날짜가 정해집니다.</p>';
  const log = studied();
  $('plan-log').innerHTML = log.length ? `<b>공부한 날</b>${log.map(x => `<span>${koDay(x.on)} · DAY ${esc(x.d.id)} ${esc(x.d.topic)} · 틀린 단어 ${x.wrong}개${x.done ? '' : ' · 진행 중'}</span>`).join('')}` : '';
}
/* 비서에게 붙여 넣을 글: 앞으로 30일치 */
function planText() {
  const by = schedule(), dates = Object.keys(by).map(Number).sort((a, b) => a - b).filter(n => n <= today() + 30);
  const lines = [`[TEPS 영단어 복습 일정, ${isoDay(today())} 기준]`, '매일 아침, 그날 날짜에 적힌 단어를 복습하라고 알려 줘. 틀린 횟수가 많은 단어부터 보여 주고, 적힌 단어가 없는 날에는 알리지 마. 새 일정을 붙여 넣으면 이전 일정은 버리고 새것만 써.', ''];
  studied().forEach(x => lines.push(`공부한 날 ${isoDay(x.on)}: DAY ${x.d.id} ${x.d.topic}, 틀린 단어 ${x.wrong}개`));
  for (const n of dates) {
    const miss = by[n].filter(c => rec(c)[0] > 0), ok = by[n].filter(c => rec(c)[0] === 0);
    lines.push('', `■ ${isoDay(n)} 복습 ${by[n].length}개`);
    miss.forEach(c => lines.push(`- ${c.e.word} (DAY ${c.d.id}, ${rec(c)[0]}회 틀림): ${koOf(c)}`));
    if (ok.length) lines.push(`- 처음부터 알던 단어 확인 ${ok.length}개: ${daysIn(ok).map(([d, l]) => `DAY ${d.id} ${l.length}개`).join(', ')}`);
  }
  return lines.join('\n');
}
async function copyPlan(text, done) {
  const box = $('plan-text');
  try { await navigator.clipboard.writeText(text); box.hidden = true; $('plan-msg').textContent = done; }
  catch (e) { box.hidden = false; box.value = text; box.select(); $('plan-msg').textContent = '아래 칸의 글자를 직접 복사해 주세요.'; }
}
$('plan').addEventListener('toggle', drawPlan);
$('plan-copy').addEventListener('click', () => {
  if (!Object.keys(schedule()).length) { $('plan-msg').textContent = '아직 예정된 복습이 없습니다.'; return; }
  copyPlan(planText(), '일정을 복사했습니다. Claude Duet 대화창에 붙여 넣으세요.');
});

function touched() {} // 이 판은 기록을 기기에만 저장하므로 올릴 곳이 없다

/* ─── 기록 저장 · 옮기기 ─────────────────────── */
$('sync').textContent = '외운 기록은 이 기기에 저장됩니다.';
const mvMsg = t => { $('mv-msg').textContent = t; };
$('mv-copy').addEventListener('click', async () => {
  const text = 'TEPS2:' + JSON.stringify({ marks, study });
  try { await navigator.clipboard.writeText(text); mvMsg('복사했습니다. 다른 기기의 "기록 옮기기"에 붙여 넣으세요.'); }
  catch (e) { $('mv-text').value = text; $('mv-text').select(); mvMsg('아래 칸의 글자를 직접 복사해 주세요.'); }
});
$('mv-in').addEventListener('click', () => {
  let got;
  try { got = JSON.parse($('mv-text').value.trim().replace(/^TEPS\d:/, '')); } catch (e) { got = null; }
  if (got && !got.marks) got = { marks: got, study: {} }; // 이전 형식(TEPS1)
  if (!got || typeof got !== 'object') { mvMsg('기록을 읽지 못했습니다. 복사한 글자 전체를 붙여 넣어 주세요.'); return; }
  let n = 0;
  for (const c of ALL) {
    const r = (got.marks[c.d.id] || {})[c.e.word], day = marks[c.d.id] || (marks[c.d.id] = {}), mine = day[c.e.word];
    if (Array.isArray(r) && [1, 0, -1].includes(r[0]) && Number.isFinite(r[1]) && (!mine || r[1] > mine[1])) { day[c.e.word] = [r[0], r[1]]; n++; }
    const q = ((got.study || {})[c.d.id] || {})[c.e.word], old = rec(c);
    if (Array.isArray(q) && q.length === 4 && q.every(Number.isFinite) && (!old || q[3] > old[3])) { (study[c.d.id] || (study[c.d.id] = {}))[c.e.word] = q; n++; }
  }
  for (const d of DAYS) {
    const q = ((got.study || {})[d.id] || {})['#session'], old = (study[d.id] || {})['#session'];
    const s = Array.isArray(q) && q[0];
    if (s && Number.isFinite(q[1]) && (!old || q[1] > old[1]) && ['scan', 'write1', 'test1', 'write2', 'test2', 'done'].includes(s.step) && [s.list, s.r, s.d].every(Array.isArray) && s.list.every(w => BYWORD.has(w))) { (study[d.id] || (study[d.id] = {}))['#session'] = q; n++; }
  }
  store('teps-study', study);
  store('teps-marks', marks);
  $('mv-text').value = '';
  if (n) deal();
  mvMsg(n ? `기록 ${n}건을 합쳤습니다.` : '새로 합칠 기록이 없습니다.');
});

/* ─── 시작: 마지막으로 보던 DAY와 화면 ────────── */
let savedDay = null;
try { savedDay = localStorage.getItem('teps-day'); } catch (e) {}
setDay(DAYS.find(x => x.id === savedDay) || DAYS[0]);
drawOpts();
$('load').hidden = true; $('flip').hidden = false; document.querySelector('.top').hidden = false;
const savedMode = load('teps-mode', 'flip');
if (!restoreSession()) deal();
$('study').hidden = false;
setMode(['list', 'study'].includes(savedMode) ? savedMode : 'flip');
}
