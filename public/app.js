const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

// ============ HEALTH ============
function setStatus(state, text) {
  const d = $('#statusDot');
  d.classList.remove('status-ok', 'status-error', 'status-checking');
  d.classList.add('status-' + state);
  $('#statusText').textContent = text;
}
async function checkHealth() {
  setStatus('checking', 'Provera...');
  try {
    const r = await fetch('/api/health');
    const d = await r.json();
    const banner = $('#health');
    if (d.missing && d.missing.length) {
      banner.classList.remove('hidden');
      banner.innerHTML = `<strong>⚠ Nedostaje:</strong> ${d.missing.join(', ')}. Pokreni <code>setup.bat</code>.`;
      setStatus('error', 'Nedostaju binarni fajlovi');
      return false;
    }
    banner.classList.add('hidden');
    setStatus('ok', 'Spremno');
    return true;
  } catch { setStatus('error', 'Server ne radi'); return false; }
}
checkHealth();

// ============ FOLDER/FILE BROWSER MODAL ============
let modalState = { mode: 'dir', target: null, currentPath: '', selected: null, exts: [] };

async function openBrowser(target, mode, exts = []) {
  modalState = { mode, target, currentPath: '', selected: null, exts };
  $('#modalTitle').textContent = mode === 'file' ? 'Izaberi fajl' : (mode === 'dir-with-name' ? 'Izaberi folder + ime fajla' : 'Izaberi folder');
  $('#modalFilename').classList.toggle('hidden', mode !== 'dir-with-name');
  if (mode === 'dir-with-name') $('#modalFilename').value = $('#' + target).value ? $('#' + target).value.split(/[\\/]/).pop() : 'final.mp4';
  $('#modal').classList.remove('hidden');
  const cur = $('#' + target).value.trim();
  let startPath = '';
  if (cur) {
    try {
      const dir = (mode === 'file' || mode === 'dir-with-name') ? cur.replace(/[\\/][^\\/]*$/, '') : cur;
      startPath = dir;
    } catch {}
  }
  await loadBrowse(startPath);
}
async function loadBrowse(p) {
  try {
    const params = new URLSearchParams();
    if (p) params.set('path', p);
    if (modalState.mode === 'file') {
      params.set('files', '1');
      if (modalState.exts.length) params.set('exts', modalState.exts.join(','));
    }
    const r = await fetch('/api/browse?' + params);
    const d = await r.json();
    if (d.error) { alert(d.error); return; }
    modalState.currentPath = d.path;
    modalState.selected = null;
    $('#modalPath').value = d.path || '(drives)';
    const list = $('#modalEntries');
    list.innerHTML = '';
    for (const e of d.entries) {
      const el = document.createElement('div');
      el.className = 'modal-entry';
      el.innerHTML = `<span class="ic">${e.type === 'dir' ? '📁' : '🎵'}</span><span>${e.name}</span>`;
      el.addEventListener('click', () => {
        $$('.modal-entry').forEach(x => x.classList.remove('selected'));
        el.classList.add('selected');
        modalState.selected = e;
      });
      el.addEventListener('dblclick', () => {
        if (e.type === 'dir') loadBrowse(e.full);
        else if (modalState.mode === 'file') confirmModal();
      });
      list.appendChild(el);
    }
    $('#modalUp').disabled = !d.parent;
    $('#modalUp').onclick = () => d.parent && loadBrowse(d.parent);
  } catch (e) { alert('Browse: ' + e.message); }
}
$('#modalGo').addEventListener('click', () => loadBrowse($('#modalPath').value.trim()));
$('#modalPath').addEventListener('keydown', e => { if (e.key === 'Enter') loadBrowse($('#modalPath').value.trim()); });
$('#modalClose').addEventListener('click', () => $('#modal').classList.add('hidden'));
$('#modalCancel').addEventListener('click', () => $('#modal').classList.add('hidden'));
function confirmModal() {
  let value;
  if (modalState.mode === 'file') {
    if (!modalState.selected || modalState.selected.type !== 'dir' && modalState.selected.type !== 'file') {
      if (!modalState.selected) return alert('Izaberi fajl');
    }
    if (modalState.selected.type !== 'file') return alert('Izaberi fajl, ne folder');
    value = modalState.selected.full;
  } else if (modalState.mode === 'dir-with-name') {
    const folder = (modalState.selected && modalState.selected.type === 'dir') ? modalState.selected.full : modalState.currentPath;
    const fn = $('#modalFilename').value.trim() || 'final.mp4';
    value = folder.replace(/[\\/]+$/, '') + '\\' + fn;
  } else {
    value = (modalState.selected && modalState.selected.type === 'dir') ? modalState.selected.full : modalState.currentPath;
    if (!value) return alert('Izaberi folder');
  }
  $('#' + modalState.target).value = value;
  $('#modal').classList.add('hidden');
}
$('#modalSelect').addEventListener('click', confirmModal);
$$('.browse-btn').forEach(b => {
  b.addEventListener('click', () => {
    const exts = (b.dataset.exts || '').split(',').map(s => s.trim()).filter(Boolean);
    openBrowser(b.dataset.target, b.dataset.mode, exts);
  });
});

// ============ CLIPPER ============
const clipsEl = $('#clips');

// ── YouTube preview player ────────────────────────────────────────────────────
let ytPlayer = null;
let ytClipTimer = null;

function getYtId(url) {
  try {
    const u = new URL(url);
    if (u.hostname.includes('youtu.be')) return u.pathname.slice(1).split('?')[0];
    return u.searchParams.get('v') || null;
  } catch { return null; }
}

function loadYtPlayer(videoId) {
  $('#ytPlayerWrap').classList.remove('hidden');
  if (ytPlayer && ytPlayer.loadVideoById) { ytPlayer.loadVideoById(videoId); return; }
  if (!window.YT) {
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(s);
  }
  window.onYouTubeIframeAPIReady = () => {
    ytPlayer = new YT.Player('ytPlayer', {
      videoId,
      playerVars: { autoplay: 0, controls: 1, rel: 0 },
      events: {}
    });
  };
  if (window.YT && window.YT.Player) window.onYouTubeIframeAPIReady();
}

function parseTimeStr(s) {
  s = (s || '').trim();
  const parts = s.split(':').map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parseFloat(s) || 0;
}

function playClipRange(startSec, endSec) {
  if (!ytPlayer || !ytPlayer.seekTo) return alert('Čekaj da se player učita');
  clearInterval(ytClipTimer);
  ytPlayer.seekTo(startSec, true);
  ytPlayer.playVideo();
  ytClipTimer = setInterval(() => {
    try {
      if (ytPlayer.getCurrentTime() >= endSec - 0.3) {
        ytPlayer.pauseVideo();
        clearInterval(ytClipTimer);
      }
    } catch {}
  }, 200);
}
const logEl = $('#log');
const resultsEl = $('#results');

function logLine(target, msg, kind = 'info') {
  const time = new Date().toLocaleTimeString();
  const span = document.createElement('div');
  span.className = 'log-line-' + kind;
  span.textContent = `[${time}] ${msg}`;
  target.appendChild(span);
  const auto = $('#autoscroll').checked;
  if (auto) target.scrollTop = target.scrollHeight;
}
$('#clearLog').addEventListener('click', () => { logEl.innerHTML = ''; });
$('#toggleLog').addEventListener('click', e => {
  logEl.classList.toggle('hidden');
  e.target.textContent = logEl.classList.contains('hidden') ? 'Prikaži' : 'Sakrij';
});

function addClip(start = 0, end = 0, name = '') {
  const row = document.createElement('div');
  row.className = 'clip-row';

  let startVal = parseFloat(start) || 0;
  let endVal   = parseFloat(end)   || 0;

  // Warning indicator
  const warnEl = document.createElement('span');
  warnEl.className = 'clip-warn hidden';
  warnEl.textContent = '⚠';

  const nameInp = document.createElement('input');
  nameInp.type = 'text'; nameInp.className = 'c-name';
  nameInp.placeholder = 'Naziv (opciono)'; nameInp.value = name;

  function refreshWarn() {
    const issues = [];
    if (!nameInp.value.trim()) issues.push('Ime nije postavljeno');
    if (endVal === 0) issues.push('Krajnje vreme nije postavljeno');
    if (endVal > 0 && endVal <= startVal) issues.push('Kraj je pre početka ili jednak');
    if (endVal > startVal && (endVal - startVal) > 600)
      issues.push(`Isečak duži od 10 minuta (${Math.round((endVal - startVal) / 60)} min)`);
    if (issues.length) {
      warnEl.title = issues.join('\n'); warnEl.classList.remove('hidden');
    } else {
      warnEl.classList.add('hidden');
    }
  }
  nameInp.addEventListener('input', refreshWarn);
  row.addEventListener('focusout', e => { if (!row.contains(e.relatedTarget)) refreshWarn(); });

  // Duration badge + live validation (red when do <= od)
  const durBadge = document.createElement('span');
  durBadge.className = 'clip-dur muted';
  function refreshRow() {
    const dur = endVal - startVal;
    durBadge.textContent = formatSec(Math.max(0, dur));
    row.classList.toggle('invalid', endVal > 0 && dur <= 0);
    saveState();
  }

  // Create endW first so startW's onComplete can reference it
  const endW   = makeHMSWidget(endVal,   v => { endVal   = parseFloat(v) || 0; refreshRow(); refreshWarn(); });
  const startW = makeHMSWidget(startVal, v => { startVal = parseFloat(v) || 0; refreshRow(); refreshWarn(); },
    () => endW.querySelector('.tw-h')?.focus());

  const fromLbl = document.createElement('span'); fromLbl.className = 'clip-label'; fromLbl.textContent = 'od';
  const toLbl   = document.createElement('span'); toLbl.className   = 'clip-label'; toLbl.textContent   = 'do';

  function makeSetBtn(getWidget, setVal, offsetSecs) {
    const btn = document.createElement('button');
    btn.className = 'icon small set-from-player';
    const sign = offsetSecs >= 0 ? '+' : '';
    btn.title = `Postavi na trenutnu poziciju playera ${sign}${offsetSecs}s`;
    btn.innerHTML = `⏺<span class="sfp-offset">${sign}${offsetSecs}s</span>`;
    btn.addEventListener('click', () => {
      const t = ytPlayer?.getCurrentTime?.();
      if (t == null) return alert('Player nije učitan');
      const secs = Math.max(0, Math.floor(t) + offsetSecs);
      setVal(secs); refreshWarn();
      setHMSWidget(getWidget(), secs);
      refreshRow();
    });
    return btn;
  }
  const setStartBtn = makeSetBtn(() => startW, v => { startVal = v; }, -10);
  const setEndBtn   = makeSetBtn(() => endW,   v => { endVal   = v; }, +10);

  const playBtn = document.createElement('button');
  playBtn.className = 'secondary small'; playBtn.title = 'Pusti isečak'; playBtn.textContent = '▶';

  const removeBtn = document.createElement('button');
  removeBtn.className = 'icon remove'; removeBtn.textContent = '✕'; removeBtn.title = 'Obriši';

  const copyBtn = document.createElement('button');
  copyBtn.className = 'icon'; copyBtn.textContent = '⧉'; copyBtn.title = 'Kopiraj isečak';

  playBtn.addEventListener('click', () => {
    if (endVal <= startVal) return alert('Unesi ispravno vreme od/do');
    playClipRange(startVal, endVal);
    const pw = $('#ytPlayerWrap'); if (pw) pw.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  copyBtn.addEventListener('click', () => addClip(startVal, endVal, ''));
  removeBtn.addEventListener('click', () => { row.remove(); saveState(); });
  nameInp.addEventListener('input', () => saveState());

  // Play btn is between name and od/do fields
  row.appendChild(warnEl);
  row.appendChild(nameInp); row.appendChild(playBtn);
  row.appendChild(fromLbl); row.appendChild(startW); row.appendChild(setStartBtn);
  row.appendChild(toLbl);   row.appendChild(endW);   row.appendChild(setEndBtn);
  row.appendChild(durBadge);
  row.appendChild(copyBtn); row.appendChild(removeBtn);
  clipsEl.appendChild(row);
  refreshRow();
}
function readClips() {
  return [...clipsEl.querySelectorAll('.clip-row')].map(r => {
    const ws = r.querySelectorAll('.time-widget');
    const getV = w => w ? hmsToSecs(w.querySelector('.tw-h')?.value||0, w.querySelector('.tw-m').value, w.querySelector('.tw-s').value) : 0;
    const startSec = getV(ws[0]), endSec = getV(ws[1]);
    return { name: (r.querySelector('.c-name')?.value||'').trim(), start: String(startSec), end: String(endSec) };
  }).filter(c => parseFloat(c.end) > parseFloat(c.start));
}
// Read all clip rows, including nepotpune (za čuvanje stanja)
function readAllClips() {
  return [...clipsEl.querySelectorAll('.clip-row')].map(r => {
    const ws = r.querySelectorAll('.time-widget');
    const getV = w => w ? hmsToSecs(w.querySelector('.tw-h')?.value||0, w.querySelector('.tw-m').value, w.querySelector('.tw-s').value) : 0;
    return { name: (r.querySelector('.c-name')?.value||'').trim(), start: getV(ws[0]), end: getV(ws[1]) };
  });
}

// ---- Čuvanje kompletnog stanja (link + isečci) ----
let saveTimer = null;
function saveState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem('ytch.session', JSON.stringify({
        url: $('#url').value.trim(),
        clips: readAllClips()
      }));
    } catch {}
  }, 300);
}

function restoreState() {
  let st = null;
  try { st = JSON.parse(localStorage.getItem('ytch.session') || 'null'); } catch {}
  if (st && (st.url || (st.clips || []).some(c => c.name || c.start || c.end))) {
    if (st.url) $('#url').value = st.url;
    const clips = (st.clips && st.clips.length) ? st.clips : [{}];
    clips.forEach(c => addClip(c.start || 0, c.end || 0, c.name || ''));
    if (st.url && getYtId(st.url)) loadInfo();
    return;
  }
  addClip();
}

$('#addClip').addEventListener('click', () => { addClip(); saveState(); });
$('#url').addEventListener('input', () => saveState());

function setInfoStatus(msg, kind = '') { const el = $('#infoStatus'); el.textContent = msg; el.className = 'status-line' + (kind ? ' ' + kind : ''); }
async function loadInfo() {
  const url = $('#url').value.trim();
  if (!url) return setInfoStatus('Unesi link.', 'err');
  $('#loadInfo').disabled = true;
  setInfoStatus('Učitavam informacije o videu...');
  try {
    const r = await fetch('/api/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'HTTP ' + r.status);
    const dur = d.duration ? formatSec(d.duration) : '?';
    $('#videoInfo').classList.remove('hidden');
    $('#videoInfo').innerHTML = `<strong>${escapeHtml(d.title || '')}</strong><br><span class="muted">Trajanje: ${dur} · Rezolucije: ${(d.qualities || []).map(q => q + 'p').join(', ')}</span>`;
    setInfoStatus('Učitano.', 'ok');
    if (!$('#outputDir').value.trim()) {
      const safe = (d.title || 'video').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
      $('#outputDir').value = 'C:\\' + safe;
    }
    const vid = getYtId(url);
    if (vid) loadYtPlayer(vid);
  } catch (e) { setInfoStatus('Greška: ' + e.message, 'err'); }
  finally { $('#loadInfo').disabled = false; }
}
$('#loadInfo').addEventListener('click', loadInfo);
// Enter u polju za link = Učitaj info
$('#url').addEventListener('keydown', e => { if (e.key === 'Enter') loadInfo(); });
// Paste linka → automatski učitaj info
$('#url').addEventListener('paste', () => setTimeout(() => {
  if (getYtId($('#url').value.trim())) loadInfo();
}, 50));

// ---- Pamćenje podešavanja (localStorage) ----
try {
  const savedDir = localStorage.getItem('ytch.outputDir');
  const savedQ   = localStorage.getItem('ytch.quality');
  if (savedDir) $('#outputDir').value = savedDir;
  if (savedQ)   $('#quality').value = savedQ;
} catch {}
$('#outputDir').addEventListener('change', () => { try { localStorage.setItem('ytch.outputDir', $('#outputDir').value.trim()); } catch {} });
$('#quality').addEventListener('change',   () => { try { localStorage.setItem('ytch.quality', $('#quality').value); } catch {} });

// Vrati sačuvano stanje (link + isečci) iz prošle sesije
restoreState();
// ---- HMS widget: [hh] : [mm] : [ss] (for clipper) ----
function secsToHMS(val) {
  const total = Math.max(0, parseFloat(val) || 0);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = Math.floor(total % 60);
  return { h, m, s };
}
function hmsToSecs(h, m, s) {
  return (parseInt(h)||0)*3600 + (parseInt(m)||0)*60 + (parseInt(s)||0);
}
function makeHMSWidget(initVal, onChange, onComplete) {
  const { h, m, s } = secsToHMS(initVal);
  const wrap = document.createElement('span');
  wrap.className = 'time-widget';

  function mkField(val, cls, title) {
    const inp = document.createElement('input');
    inp.type = 'text'; inp.className = 'tw-txt ' + cls;
    inp.maxLength = 2; inp.value = String(val).padStart(2, '0');
    inp.title = title; inp.autocomplete = 'off'; inp.spellcheck = false;
    return inp;
  }

  const hInp = mkField(h, 'tw-h', 'Sati');
  const mInp = mkField(m, 'tw-m', 'Minuti (0–59)');
  const sInp = mkField(s, 'tw-s', 'Sekunde (0–59)');

  function readSecs() {
    return hmsToSecs(parseInt(hInp.value)||0, parseInt(mInp.value)||0, parseInt(sInp.value)||0);
  }

  // maxVal: clamp value; skipAutoAdvance1: don't auto-advance on single digit > maxTens
  function wire(inp, maxVal, nextInp, onDone, skipAutoAdvance1) {
    const maxTens = Math.floor(maxVal / 10);

    inp.addEventListener('focus', () => inp.select());

    inp.addEventListener('keydown', e => {
      if ((e.key === ':' || e.key === ' ')) {
        e.preventDefault();
        if (nextInp) nextInp.focus(); else if (onDone) onDone();
        return;
      }
      if (!/^[0-9]$/.test(e.key) &&
          !['Backspace','Delete','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Tab'].includes(e.key)) {
        e.preventDefault();
      }
    });

    inp.addEventListener('input', () => {
      const raw = inp.value.replace(/\D/g, '').slice(0, 2);
      inp.value = raw;
      if (!raw.length) return;

      if (raw.length === 1) {
        if (!skipAutoAdvance1 && parseInt(raw) > maxTens) {
          inp.value = '0' + raw;
          clampField(inp, maxVal);
          onChange(String(readSecs()));
          if (nextInp) nextInp.focus(); else if (onDone) onDone();
        }
        return;
      }

      // Two digits — validate, advance
      clampField(inp, maxVal);
      onChange(String(readSecs()));
      if (nextInp) nextInp.focus(); else if (onDone) onDone();
    });

    inp.addEventListener('blur', () => {
      clampField(inp, maxVal);
      onChange(String(readSecs()));
    });
  }

  function clampField(inp, maxVal) {
    const v = Math.min(maxVal, Math.max(0, parseInt(inp.value)||0));
    inp.value = String(v).padStart(2, '0');
  }

  wire(hInp, 99, mInp, null, true);
  wire(mInp, 59, sInp);
  wire(sInp, 59, null, onComplete);

  const sep1 = document.createElement('span'); sep1.className = 'tw-sep'; sep1.textContent = ':';
  const sep2 = document.createElement('span'); sep2.className = 'tw-sep'; sep2.textContent = ':';

  wrap.append(hInp, sep1, mInp, sep2, sInp);
  return wrap;
}

function setHMSWidget(wrap, secs) {
  const { h, m, s } = secsToHMS(secs);
  wrap.querySelector('.tw-h').value = String(h).padStart(2, '0');
  wrap.querySelector('.tw-m').value = String(m).padStart(2, '0');
  wrap.querySelector('.tw-s').value = String(s).padStart(2, '0');
}

// ---- Time widget: [mm] : [ss] . [cs] ----
function secsToMSC(val) {
  const total = Math.max(0, parseFloat(val) || 0);
  const m  = Math.floor(total / 60);
  const s  = Math.floor(total % 60);
  const cs = Math.round((total % 1) * 100);
  return { m, s, cs };
}
function mscToSecs(m, s, cs) {
  return (parseInt(m) || 0) * 60 + (parseInt(s) || 0) + (parseInt(cs) || 0) / 100;
}
function makeTimeWidget(initVal, onChange) {
  const { m, s, cs } = secsToMSC(initVal);
  const wrap = document.createElement('span');
  wrap.className = 'time-widget';
  wrap.innerHTML =
    `<input type="number" class="tw-m"  min="0" max="99" value="${m}"  title="Minuti" />`+
    `<span class="tw-sep">:</span>`+
    `<input type="number" class="tw-s"  min="0" max="59" value="${s}"  title="Sekunde" />`+
    `<span class="tw-sep">.</span>`+
    `<input type="number" class="tw-cs" min="0" max="99" value="${cs}" title="Stotinke" />`;
  const upd = () => {
    const v = mscToSecs(wrap.querySelector('.tw-m').value, wrap.querySelector('.tw-s').value, wrap.querySelector('.tw-cs').value);
    onChange(v.toFixed(2));
  };
  wrap.querySelectorAll('input').forEach(el => el.addEventListener('input', upd));
  return wrap;
}

function formatSec(s) {
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`;
}
function escapeHtml(s) { return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

$('#download').addEventListener('click', async () => {
  const url = $('#url').value.trim();
  const quality = $('#quality').value;
  const outputDir = $('#outputDir').value.trim();
  const clips = readClips();
  if (!url) return alert('Nema linka');
  if (!outputDir) return alert('Nema izlaznog foldera');
  if (!clips.length) return alert('Dodaj isečak');
  try { localStorage.setItem('ytch.outputDir', outputDir); localStorage.setItem('ytch.quality', quality); } catch {}
  const ok = await checkHealth(); if (!ok) return;

  $('#progressWrap').classList.remove('hidden');
  logEl.innerHTML = ''; resultsEl.innerHTML = '';
  $('#progressBar').style.width = '0%';
  $('#progressLabel').textContent = 'Pokrećem...';
  logLine(logEl, 'Šaljem zahtev serveru...', 'stage');

  $('#download').disabled = true;
  const params = { url, quality, outputDir, clips };
  const es = new EventSource('/api/download?params=' + encodeURIComponent(JSON.stringify(params)));
  es.addEventListener('open', () => logLine(logEl, 'SSE konekcija OK', 'ok'));
  es.addEventListener('log', e => { const d = JSON.parse(e.data); logLine(logEl, d.msg, d.msg.startsWith('[err]') ? 'err' : 'info'); });
  es.addEventListener('stage', e => { const d = JSON.parse(e.data); logLine(logEl, '▶ ' + d.msg, 'stage'); $('#progressLabel').textContent = d.msg; });
  es.addEventListener('progress', e => { const d = JSON.parse(e.data); $('#progressBar').style.width = d.percent.toFixed(1) + '%'; $('#progressText').textContent = (d.label || '') + ' ' + d.percent.toFixed(1) + '%'; });
  es.addEventListener('clipDone', e => {
    const d = JSON.parse(e.data);
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.className = 'icon small'; btn.textContent = '📂'; btn.title = 'Otvori u Explorer-u';
    btn.addEventListener('click', () => fetch('/api/open-folder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: d.file }) }));
    li.textContent = '✓ ' + d.file + ' ';
    li.appendChild(btn);
    resultsEl.appendChild(li);
  });
  es.addEventListener('done', e => {
    const d = JSON.parse(e.data);
    $('#progressBar').style.width = '100%';
    $('#progressLabel').textContent = 'Gotovo!';
    $('#progressText').textContent = `${d.count} u ${d.outputDir}`;
    es.close(); $('#download').disabled = false;
    showDownloadComplete(d);
  });
  es.addEventListener('serverError', e => { const d = JSON.parse(e.data); logLine(logEl, '✗ ' + d.message, 'err'); es.close(); $('#download').disabled = false; });
  es.onerror = () => { logLine(logEl, 'SSE prekinut', 'err'); es.close(); $('#download').disabled = false; };
});

function showDownloadComplete(d) {
  let card = $('#completionCard');
  if (!card) {
    card = document.createElement('div');
    card.id = 'completionCard';
    card.className = 'card completion-card';
    $('#progressWrap').insertAdjacentElement('afterend', card);
  }
  card.innerHTML = `
    <div class="completion-msg">
      <span class="completion-check">✓</span>
      <div>
        <strong>Sve završeno!</strong><br>
        <span class="muted">${d.count} isečak(a) sačuvan(o) u <code>${escapeHtml(d.outputDir)}</code></span>
      </div>
    </div>
    <button class="primary completion-new-btn" style="margin-top:12px;width:100%;">↩ Nova preuzimanja</button>`;
  card.classList.remove('hidden');
  card.querySelector('.completion-new-btn').addEventListener('click', resetClipper);
}

function resetClipper() {
  $('#url').value = '';
  $('#outputDir').value = '';
  $('#videoInfo').innerHTML = '';
  $('#videoInfo').classList.add('hidden');
  $('#ytPlayerWrap').classList.add('hidden');
  $('#clips').innerHTML = '';
  addClip();
  $('#progressWrap').classList.add('hidden');
  $('#progressBar').style.width = '0%';
  logEl.innerHTML = ''; resultsEl.innerHTML = '';
  const card = $('#completionCard');
  if (card) card.classList.add('hidden');
  setInfoStatus('');
  if (ytPlayer && ytPlayer.stopVideo) ytPlayer.stopVideo();
}

// ============ EDITOR ============
let rtp = null; // forward declaration
let timelineClips = [];        // {file, name, duration, trimStart, trimEnd, zoom, offsetX, offsetY}
let subtitles = [];            // {type:'title'|'regular', text, start, end, font}
// A1 ima pinovan prvi item: original video audio (source='video')
let audioTracks = [
  [{ source: 'video', pinned: true, volume: '100' }],
  []
];

// ── Unified selection ─────────────────────────────────────────────────────────
// type: 'clip' | 'sub' | 'audio' | null
let sel = { type: null, idx: -1, trackIdx: -1 };
const getSelClipIdx = () => sel.type === 'clip'  ? sel.idx : -1;
const getSelSubIdx  = () => sel.type === 'sub'   ? sel.idx : -1;
const getSelAudio   = () => sel.type === 'audio'
  ? { trackIdx: sel.trackIdx, itemIdx: sel.idx }
  : { trackIdx: -1, itemIdx: -1 };

function clearAllSel() {
  $$('.vid-block.sel, .sub-block.sel, .aud-block.sel').forEach(b => b.classList.remove('sel'));
}
function closeAllDetails() {
  $('#clipDetail').classList.add('hidden');
  $('#subsEditor').classList.remove('open');
  $('#audioDetail').classList.add('hidden');
}

// ── Active tool ───────────────────────────────────────────────────────────────
let activeTool = 'pointer'; // 'pointer' | 'cut'

// ── Timeline zoom ─────────────────────────────────────────────────────────────
let tlZoom = 1.0;      // 1 = fit all, 2 = see half at 2x, etc.
let tlScrollPct = 0;   // 0..1, portion scrolled past

function toStrip(fraction) {
  // timeline fraction (0..1) → % position in visible strip
  return (fraction - tlScrollPct) * tlZoom * 100;
}
function fromStripFrac(stripFrac) {
  // visible strip fraction (0..1) → timeline fraction (0..1)
  return stripFrac / tlZoom + tlScrollPct;
}
function updateZoomUI() {
  $('#zoomLvl').textContent = tlZoom.toFixed(1) + '×';
  const maxScroll = Math.max(0, 1 - 1 / tlZoom);
  tlScrollPct = Math.min(tlScrollPct, maxScroll);
  const sb = $('#tlScrollBar');
  sb.value = maxScroll > 0 ? ((tlScrollPct / maxScroll) * 100).toFixed(2) : '0';
  $('#tlScrollRow').classList.toggle('hidden', tlZoom <= 1.01);
}

// ── Timeline drag-resize ──────────────────────────────────────────────────────
let tlDrag = null;
let tlJustResized = false;

document.addEventListener('mousemove', e => {
  if (!tlDrag) return;
  const dx = e.clientX - tlDrag.startX;
  if (Math.abs(dx) < 0.5) return;
  const total = totalVideoDuration();
  if (!total || !tlDrag.stripWidth) return;
  const dt = (dx / tlDrag.stripWidth) * total / tlZoom;
  tlDrag.startX = e.clientX;
  if (tlDrag.side === 'left')  tlDrag.onLeft  && tlDrag.onLeft(dt);
  else                         tlDrag.onRight && tlDrag.onRight(dt);
  tlDrag.didMove = true;
});

document.addEventListener('mouseup', () => {
  if (!tlDrag) return;
  const didMove = tlDrag.didMove;
  tlDrag = null;
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
  if (didMove) {
    tlJustResized = true;
    setTimeout(() => { tlJustResized = false; }, 80);
  }
});

// ── Block-move (drag body) ────────────────────────────────────────────────────
let tlMove = null;

document.addEventListener('mousemove', e => {
  if (!tlMove) return;
  const dx = e.clientX - tlMove.lastX;
  tlMove.lastX = e.clientX;
  tlMove.totalDx = (tlMove.totalDx || 0) + dx;
  if (!tlMove.active && Math.abs(tlMove.totalDx) < 4) return;
  if (!tlMove.active) { tlMove.active = true; document.body.style.cursor = 'grabbing'; }
  tlMove.onMove(dx, e.clientX);
});

document.addEventListener('mouseup', () => {
  if (!tlMove) return;
  const wasActive = tlMove.active;
  if (wasActive && tlMove.onDrop) tlMove.onDrop();
  tlMove = null;
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
  if (wasActive) { tlJustResized = true; setTimeout(() => { tlJustResized = false; }, 80); }
});

// Video clip body drag — live-swap reorder
function makeClipMovable(blockEl, stripEl, clipIdx) {
  blockEl.addEventListener('mousedown', e => {
    if (e.button !== 0 || tlDrag || activeTool !== 'pointer') return;
    const rx = e.clientX - blockEl.getBoundingClientRect().left;
    if (rx <= 7 || rx >= blockEl.getBoundingClientRect().width - 7) return; // edge → resize
    e.preventDefault(); e.stopPropagation();
    let curIdx = clipIdx;
    tlMove = {
      lastX: e.clientX, totalDx: 0, active: false,
      onMove: (_, clientX) => {
        const total = totalVideoDuration(); if (!total) return;
        const rawFrac = (clientX - stripEl.getBoundingClientRect().left) / stripEl.getBoundingClientRect().width;
        const t = Math.max(0, Math.min(total, fromStripFrac(rawFrac) * total));
        let acc = 0;
        for (let i = 0; i < timelineClips.length; i++) {
          const dur = effectiveClipDur(timelineClips[i]);
          if (i !== curIdx && t >= acc && t < acc + dur) {
            const mid = acc + dur / 2;
            // Only swap when cursor crosses the target clip's midpoint — prevents flicker
            if ((curIdx < i && t >= mid) || (curIdx > i && t <= mid)) {
              [timelineClips[curIdx], timelineClips[i]] = [timelineClips[i], timelineClips[curIdx]];
              curIdx = i;
              sel = { type: 'clip', idx: curIdx, trackIdx: -1 };
              renderVideoStrip();
            }
            break;
          }
          acc += dur;
        }
      },
      onDrop: () => {
        sel = { type: 'clip', idx: curIdx, trackIdx: -1 };
        renderVideoStrip(); renderClipDetail(curIdx);
        $('#subsEditor').classList.remove('open');
        $('#audioDetail').classList.add('hidden');
      }
    };
    document.body.style.userSelect = 'none';
  });
}

// Subtitle body drag — shift or swap when dragging over another subtitle
function makeSubMovable(blockEl, stripEl, subIdx) {
  blockEl.addEventListener('mousedown', e => {
    if (e.button !== 0 || tlDrag || activeTool !== 'pointer') return;
    const rx = e.clientX - blockEl.getBoundingClientRect().left;
    if (rx <= 7 || rx >= blockEl.getBoundingClientRect().width - 7) return;
    e.preventDefault(); e.stopPropagation();
    let curIdx = subIdx;
    tlMove = {
      lastX: e.clientX, totalDx: 0, active: false,
      onMove: (dx) => {
        const total = totalVideoDuration(); if (!total) return;
        const s = subtitles[curIdx];
        const dt  = (dx / stripEl.getBoundingClientRect().width) * total / tlZoom;
        const dur = (parseFloat(s.end) || 0) - (parseFloat(s.start) || 0);
        let ns = (parseFloat(s.start) || 0) + dt;
        ns = Math.max(0, Math.min(total - dur, ns));
        const myMid = ns + dur / 2;

        // Check for swap (midpoint-based to avoid flicker)
        let swapped = false;
        for (let i = 0; i < subtitles.length; i++) {
          if (i === curIdx) continue;
          const os = subtitles[i];
          const oStart = parseFloat(os.start)||0, oEnd = parseFloat(os.end)||0;
          const oMid = (oStart + oEnd) / 2;
          if (myMid > oStart && myMid < oEnd) {
            if ((curIdx < i && myMid >= oMid) || (curIdx > i && myMid <= oMid)) {
              const sOldStart = parseFloat(s.start)||0;
              const oDur = oEnd - oStart;
              s.start  = oStart.toFixed(2);    s.end  = (oStart + dur).toFixed(2);
              os.start = sOldStart.toFixed(2); os.end = (sOldStart + oDur).toFixed(2);
              curIdx = i; swapped = true;
            }
            break;
          }
        }

        if (!swapped) {
          // Snap to adjacent subtitle boundaries (8px threshold)
          const snapSec = (8 / (stripEl.getBoundingClientRect().width || 1)) * total / tlZoom;
          for (let i = 0; i < subtitles.length; i++) {
            if (i === curIdx) continue;
            const oStart = parseFloat(subtitles[i].start)||0;
            const oEnd   = parseFloat(subtitles[i].end)||0;
            if (Math.abs(ns - oEnd) < snapSec)           { ns = oEnd; break; }
            if (Math.abs(ns + dur - oStart) < snapSec)   { ns = oStart - dur; break; }
          }
          ns = Math.max(0, Math.min(total - dur, ns));
          s.start = ns.toFixed(2); s.end = (ns + dur).toFixed(2);
        }
        renderSubsTimeline();
      }
    };
    document.body.style.userSelect = 'none';
  });
}

// Audio file body drag — shift position
function makeAudioMovable(blockEl, stripEl, trackIdx, itemIdx) {
  blockEl.addEventListener('mousedown', e => {
    if (e.button !== 0 || tlDrag || activeTool !== 'pointer') return;
    const rx = e.clientX - blockEl.getBoundingClientRect().left;
    if (rx <= 7 || rx >= blockEl.getBoundingClientRect().width - 7) return;
    e.preventDefault(); e.stopPropagation();
    const it = audioTracks[trackIdx][itemIdx];
    tlMove = {
      lastX: e.clientX, totalDx: 0, active: false,
      onMove: (dx) => {
        const total = totalVideoDuration(); if (!total) return;
        const dt  = (dx / stripEl.getBoundingClientRect().width) * total / tlZoom;
        it.position = Math.max(0, Math.min(total - 0.5, (parseFloat(it.position) || 0) + dt)).toFixed(2);
        renderAudioStrip(trackIdx);
      }
    };
    document.body.style.userSelect = 'none';
  });
}

function makeResizable(blockEl, stripEl, onLeft, onRight) {
  const EDGE = 7; // px from edge that activates resize cursor
  blockEl.addEventListener('mousemove', e => {
    if (tlDrag) return;
    const r = blockEl.getBoundingClientRect();
    const x = e.clientX - r.left;
    const canLeft  = onLeft  && x <= EDGE;
    const canRight = onRight && x >= r.width - EDGE;
    blockEl.style.cursor = (canLeft || canRight) ? 'ew-resize' : '';
  });
  blockEl.addEventListener('mouseleave', () => {
    if (!tlDrag) blockEl.style.cursor = '';
  });
  blockEl.addEventListener('mousedown', e => {
    const r = blockEl.getBoundingClientRect();
    const x = e.clientX - r.left;
    const isLeft  = onLeft  && x <= EDGE;
    const isRight = onRight && x >= r.width - EDGE;
    if (!isLeft && !isRight) return;
    e.preventDefault();
    e.stopPropagation();
    const sr = stripEl.getBoundingClientRect();
    tlDrag = {
      side: isLeft ? 'left' : 'right',
      startX: e.clientX,
      stripWidth: sr.width,
      onLeft, onRight,
      didMove: false
    };
    document.body.style.cursor = 'ew-resize';
    document.body.style.userSelect = 'none';
  });
}

// ── Playhead ──────────────────────────────────────────────────────────────────
function updatePlayhead() {
  const total = totalVideoDuration();
  const pct = (rtp && total > 0) ? toStrip(rtp.globalTime / total) : 0;
  $$('.tl-strip').forEach(strip => {
    let ph = strip.querySelector('.tl-playhead');
    if (!ph) {
      ph = document.createElement('div');
      ph.className = 'tl-playhead';
      strip.appendChild(ph);
    }
    ph.style.left = pct + '%';
  });
}

// ── Duration helpers ──────────────────────────────────────────────────────────
function effectiveClipDur(c) {
  const ts = parseFloat(c.trimStart) || 0;
  const te = c.trimEnd ? parseFloat(c.trimEnd) : null;
  if (te && te > ts) return te - ts;
  return Math.max(0, (c.duration || 0) - ts);
}
function totalVideoDuration() {
  return timelineClips.reduce((s, c) => s + effectiveClipDur(c), 0);
}
function updateTotalDur() {
  const t = totalVideoDuration();
  $('#totalDur').textContent = t ? formatSec(t) : '';
  renderRuler();
}

// ── Subtitle overlap helpers ───────────────────────────────────────────────────
// Returns the max end-time subtitle[idx] can have without touching another subtitle
function getSubRightLimit(idx) {
  const total = totalVideoDuration();
  const myStart = parseFloat(subtitles[idx].start) || 0;
  let limit = total;
  subtitles.forEach((os, oi) => {
    if (oi === idx) return;
    const osStart = parseFloat(os.start) || 0;
    if (osStart > myStart) limit = Math.min(limit, osStart);
  });
  return limit;
}
// Returns the min start-time subtitle[idx] can have without touching another subtitle
function getSubLeftLimit(idx) {
  const myEnd = parseFloat(subtitles[idx].end) || 0;
  let limit = 0;
  subtitles.forEach((os, oi) => {
    if (oi === idx) return;
    const osEnd = parseFloat(os.end) || 0;
    if (osEnd < myEnd) limit = Math.max(limit, osEnd);
  });
  return limit;
}

// ── Ruler ─────────────────────────────────────────────────────────────────────
function renderRuler() {
  const ruler = $('#tlRuler');
  if (!ruler) return;
  ruler.innerHTML = '';
  const total = totalVideoDuration();
  if (!total) { updatePlayhead(); return; }

  // Pick a round tick interval that keeps labels legible
  let interval;
  if      (total <= 10)  interval = 1;
  else if (total <= 30)  interval = 2;
  else if (total <= 90)  interval = 5;
  else if (total <= 300) interval = 10;
  else if (total <= 900) interval = 30;
  else                   interval = 60;

  for (let t = 0; t <= total + 0.001; t += interval) {
    const pct = toStrip(t / total);
    if (pct < -1 || pct > 101) continue;
    const cpct = Math.max(0, Math.min(100, pct));
    const tick = document.createElement('div');
    tick.className = 'tl-tick major';
    tick.style.left = cpct + '%';
    ruler.appendChild(tick);
    if (pct > 1 && pct < 99) {
      const lbl = document.createElement('div');
      lbl.className = 'tl-tick-label';
      lbl.style.left = cpct + '%';
      lbl.textContent = formatSec(t);
      ruler.appendChild(lbl);
    }
  }
  updatePlayhead(); // re-attach playhead after innerHTML wipe
}

// Ruler click → seek preview
$('#tlRuler').addEventListener('click', e => {
  const rect = e.currentTarget.getBoundingClientRect();
  const rawFrac = (e.clientX - rect.left) / rect.width;
  const pct = Math.max(0, Math.min(100, fromStripFrac(rawFrac) * 100));
  rtp && rtp.seekTo(pct);
});

$('#loadVideos').addEventListener('click', async () => {
  const folder = $('#srcFolder').value.trim();
  if (!folder) return alert('Unesi source folder');
  $('#loadVideos').disabled = true;
  $('#videoGrid').innerHTML = '<div class="muted" style="padding:12px;">Učitavam...</div>';
  try {
    const r = await fetch('/api/list-videos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folder }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error);
    renderVideoGrid(d.videos);
    $('#srcCount').textContent = `(${d.videos.length})`;
  } catch (e) {
    $('#videoGrid').innerHTML = `<div class="status-line err" style="padding:12px;">Greška: ${e.message}</div>`;
  } finally { $('#loadVideos').disabled = false; }
});

function renderVideoGrid(videos) {
  const g = $('#videoGrid'); g.innerHTML = '';
  if (!videos.length) { return; }
  for (const v of videos) {
    const card = document.createElement('div');
    card.className = 'video-card';
    const dur = v.duration ? formatSec(v.duration) : '?';
    const sizeMB = (v.size / 1024 / 1024).toFixed(1);
    card.innerHTML = `
      <img loading="lazy" src="/api/thumbnail?path=${encodeURIComponent(v.full)}" alt="" />
      <div class="name" title="${escapeHtml(v.full)}">${escapeHtml(v.name)}</div>
      <div class="meta"><span>${dur}</span><span>${sizeMB} MB</span></div>`;
    card.addEventListener('click', () => {
      timelineClips.push({ file: v.full, name: v.name, duration: v.duration, trimStart: '0', trimEnd: String(v.duration || 0) });
      sel = { type: 'clip', idx: timelineClips.length - 1, trackIdx: -1 };
      renderVideoStrip();
      renderClipDetail(sel.idx);
      $('#subsEditor').classList.remove('open');
      $('#audioDetail').classList.add('hidden');
    });
    g.appendChild(card);
  }
}

// ── Video strip (proportional blocks) ─────────────────────────────────────────
function renderVideoStrip() {
  const strip = $('#videoStrip');
  const total = totalVideoDuration();
  updateTotalDur();

  if (!timelineClips.length) {
    strip.classList.add('tl-empty');
    strip.setAttribute('data-empty', 'Klikni clip iz grida da ga dodaš.');
    strip.innerHTML = '';
    $('#clipDetail').classList.add('hidden');
    renderRuler();
    renderSubsTimeline();
    renderAudioStrip(0); renderAudioStrip(1);
    if (!tlDrag && !tlMove) rtp && rtp.reset();
    updatePlayhead();
    return;
  }
  strip.classList.remove('tl-empty');
  strip.innerHTML = '';
  let acc = 0;
  const selCI = getSelClipIdx();
  timelineClips.forEach((c, i) => {
    if (!c.zoom)    c.zoom    = '1.0';
    if (!c.offsetX) c.offsetX = '0';
    if (!c.offsetY) c.offsetY = '0';
    const dur = effectiveClipDur(c);
    const leftPct  = total > 0 ? toStrip(acc / total) : 0;
    const widthPct = total > 0 ? Math.max(0.5, (dur / total) * tlZoom * 100) : (100 / timelineClips.length);
    const b = document.createElement('div');
    b.className = 'vid-block' + (i === selCI ? ' sel' : '');
    b.style.left  = leftPct  + '%';
    b.style.width = widthPct + '%';
    b.textContent = c.name || `Clip ${i + 1}`;
    b.title       = c.file;
    b.addEventListener('click', e => {
      if (tlJustResized) return;
      if (activeTool === 'cut') {
        // Split clip at click position
        const bRect  = b.getBoundingClientRect();
        const relX   = (e.clientX - bRect.left) / bRect.width;
        const cutRel = relX * dur;
        if (cutRel < 0.1 || cutRel > dur - 0.1) return;
        const ts     = parseFloat(c.trimStart) || 0;
        const cutAbs = ts + cutRel;
        const c2 = { ...c, trimStart: cutAbs.toFixed(3) };
        c.trimEnd = cutAbs.toFixed(3);
        timelineClips.splice(i + 1, 0, c2);
        sel = { type: 'clip', idx: i, trackIdx: -1 };
        renderVideoStrip(); renderClipDetail(i);
        return;
      }
      clearAllSel();
      closeAllDetails();
      sel = { type: 'clip', idx: i, trackIdx: -1 };
      b.classList.add('sel');
      renderClipDetail(i);
    });
    // Resize: left edge → trimStart, right edge → trimEnd
    makeResizable(b, strip,
      dt => { // left edge
        const ts = parseFloat(c.trimStart) || 0;
        const te = parseFloat(c.trimEnd)   || (c.duration || 0);
        c.trimStart = Math.max(0, Math.min(te - 0.1, ts + dt)).toFixed(3);
        updateTotalDur(); renderVideoStrip();
      },
      dt => { // right edge
        const ts = parseFloat(c.trimStart) || 0;
        const te = parseFloat(c.trimEnd)   || (c.duration || 0);
        c.trimEnd = Math.max(ts + 0.1, Math.min(c.duration || 9999, te + dt)).toFixed(3);
        updateTotalDur(); renderVideoStrip();
      }
    );
    makeClipMovable(b, strip, i);
    strip.appendChild(b);
    acc += dur;
  });
  renderSubsTimeline();
  renderAudioStrip(0); renderAudioStrip(1);
  if (!tlDrag && !tlMove) rtp && rtp.reset();
  updatePlayhead();
}

function renderClipDetail(idx) {
  const panel = $('#clipDetail');
  if (idx < 0 || idx >= timelineClips.length) { panel.classList.add('hidden'); return; }
  panel.classList.remove('hidden');
  const c = timelineClips[idx];

  panel.innerHTML = '';

  // Row 1: position label + name + reorder + delete
  const r1 = document.createElement('div');
  r1.className = 'det-row';
  r1.innerHTML = `
    <span class="det-lbl" style="background:var(--primary);color:#fff;border-radius:50%;width:20px;height:20px;display:flex;align-items:center;justify-content:center;font-weight:700;">${idx + 1}</span>
    <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(c.file)}">${escapeHtml(c.name || 'Clip ' + (idx + 1))}</span>
    <button class="icon small r-up"   title="Pomeri gore">▲</button>
    <button class="icon small r-down" title="Pomeri dole">▼</button>
    <button class="icon small r-del"  title="Ukloni">✕</button>`;
  r1.querySelector('.r-up').addEventListener('click', () => {
    if (idx > 0) {
      [timelineClips[idx-1], timelineClips[idx]] = [timelineClips[idx], timelineClips[idx-1]];
      sel = { type: 'clip', idx: idx - 1, trackIdx: -1 };
      renderVideoStrip(); renderClipDetail(idx - 1);
    }
  });
  r1.querySelector('.r-down').addEventListener('click', () => {
    if (idx < timelineClips.length - 1) {
      [timelineClips[idx+1], timelineClips[idx]] = [timelineClips[idx], timelineClips[idx+1]];
      sel = { type: 'clip', idx: idx + 1, trackIdx: -1 };
      renderVideoStrip(); renderClipDetail(idx + 1);
    }
  });
  r1.querySelector('.r-del').addEventListener('click', () => {
    timelineClips.splice(idx, 1);
    sel = { type: timelineClips.length > 0 ? 'clip' : null, idx: Math.min(idx, timelineClips.length - 1), trackIdx: -1 };
    renderVideoStrip(); renderClipDetail(sel.idx);
  });
  panel.appendChild(r1);

  // Row 2: trim
  const r2 = document.createElement('div');
  r2.className = 'det-row';
  r2.innerHTML = '<span class="det-lbl">Trim</span><span class="det-lbl" style="width:auto">Od</span><span class="tw-from"></span><span class="det-lbl" style="width:auto;margin-left:4px">Do</span><span class="tw-to"></span>';
  r2.querySelector('.tw-from').appendChild(makeTimeWidget(c.trimStart || 0, v => { c.trimStart = v; updateTotalDur(); renderVideoStrip(); }));
  r2.querySelector('.tw-to').appendChild(makeTimeWidget(c.trimEnd || (c.duration || 0), v => { c.trimEnd = v; updateTotalDur(); renderVideoStrip(); }));
  panel.appendChild(r2);

  // Row 3: zoom + pan X/Y  (number pickers)
  const r3 = document.createElement('div');
  r3.className = 'det-row';
  r3.innerHTML = `
    <span class="det-lbl">Pan</span>
    <span class="det-lbl" style="width:auto">Zoom</span>
    <input type="number" class="t-zoom" value="${c.zoom}"    min="0.1" max="10"    step="0.05" />
    <span class="det-lbl" style="width:auto">X</span>
    <input type="number" class="t-ox"   value="${c.offsetX}" min="-3000" max="3000" step="1" />
    <span class="det-lbl" style="width:auto">Y</span>
    <input type="number" class="t-oy"   value="${c.offsetY}" min="-3000" max="3000" step="1" />`;
  r3.querySelector('.t-zoom').addEventListener('input', e => { c.zoom    = e.target.value; rtp && rtp.applyTransformForCurrentClip(); });
  r3.querySelector('.t-ox').addEventListener('input',   e => { c.offsetX = e.target.value; rtp && rtp.applyTransformForCurrentClip(); });
  r3.querySelector('.t-oy').addEventListener('input',   e => { c.offsetY = e.target.value; rtp && rtp.applyTransformForCurrentClip(); });
  panel.appendChild(r3);
}

renderVideoStrip();
$('#clearTimeline').addEventListener('click', () => {
  timelineClips = [];
  sel = { type: null, idx: -1, trackIdx: -1 };
  renderVideoStrip();
});

// ── Subtitles track — horizontal timeline ─────────────────────────────────────
function renderSubsTimeline() {
  const strip = $('#subsTimeline');
  const editor = $('#subsEditor');
  const total = totalVideoDuration();
  $('#subsTotalDur').textContent = total ? formatSec(total) : '';

  if (!subtitles.length || !total) {
    strip.classList.add('tl-empty');
    strip.setAttribute('data-empty', subtitles.length ? 'Dodaj video clipove.' : 'Klikni +N ili +R');
    strip.innerHTML = '';
    if (!tlDrag) renderSubsEditor();
    updatePlayhead();
    return;
  }
  strip.classList.remove('tl-empty');
  strip.innerHTML = '';
  const selSI = getSelSubIdx();
  subtitles.forEach((s, i) => {
    const start = Math.max(0, parseFloat(s.start) || 0);
    const end   = Math.min(total, parseFloat(s.end) || 3);
    const leftPct  = toStrip(start / total);
    const widthPct = Math.max(0.5, ((end - start) / total) * tlZoom * 100);
    const block = document.createElement('div');
    block.className = `sub-block type-${s.type}${i === selSI ? ' sel' : ''}`;
    block.style.left  = leftPct + '%';
    block.style.width = widthPct + '%';
    block.title = s.text || '(bez teksta)';
    block.textContent = s.text || (s.type === 'title' ? 'NASLOV' : 'TITL');
    block.addEventListener('click', e => {
      if (tlJustResized) return;
      if (activeTool === 'cut') {
        // Split subtitle at click position
        const bRect  = block.getBoundingClientRect();
        const relX   = (e.clientX - bRect.left) / bRect.width;
        const dur    = (end - start);
        const cutT   = start + relX * dur;
        if (relX < 0.05 || relX > 0.95) return;
        const s2 = { ...s, start: cutT.toFixed(2), end: s.end };
        s.end = cutT.toFixed(2);
        subtitles.splice(i + 1, 0, s2);
        sel = { type: null, idx: -1, trackIdx: -1 };
        renderSubsTimeline();
        return;
      }
      clearAllSel();
      closeAllDetails();
      sel = { type: 'sub', idx: i, trackIdx: -1 };
      block.classList.add('sel');
      renderSubsEditor();
    });
    // Resize: left edge → start, right edge → end (both clamped to avoid overlap)
    makeResizable(block, strip,
      dt => { // left: clamp by previous subtitle's end
        const st = parseFloat(s.start) || 0;
        const en = parseFloat(s.end)   || 3;
        s.start  = Math.max(getSubLeftLimit(i), Math.min(en - 0.1, st + dt)).toFixed(2);
        renderSubsTimeline();
      },
      dt => { // right: clamp by next subtitle's start
        const oldEnd = parseFloat(s.end)   || 3;
        const st     = parseFloat(s.start) || 0;
        s.end = Math.max(st + 0.1, Math.min(getSubRightLimit(i), oldEnd + dt)).toFixed(2);
        renderSubsTimeline();
      }
    );
    makeSubMovable(block, strip, i);
    strip.appendChild(block);
  });
  if (!tlDrag && !tlMove) renderSubsEditor();
  updatePlayhead();
}

const FONTS = [
  { key: 'times',      label: 'Times NR Bold (sistem)',     ffFile: 'C\\\\:/Windows/Fonts/timesbd.ttf',      css: '"Times New Roman", Times, serif' },
  { key: 'oldstd',     label: 'Old Standard TT (Pravoslav)',ffFile: 'bin/fonts/OldStandardTT-Bold.ttf',      css: '"Old Standard TT", serif' },
  { key: 'miroslav',   label: 'Miroslav',                   ffFile: 'bin/fonts/Miroslav.ttf',                css: '"Miroslav", "Old Standard TT", serif' },
  { key: 'mirosla2',   label: 'Miroslavljevo',              ffFile: 'bin/fonts/Miroslavljevo.ttf',            css: '"Miroslavljevo", "Old Standard TT", serif' },
  { key: 'arial',      label: 'Arial Bold (sistem)',        ffFile: 'C\\\\:/Windows/Fonts/arialbd.ttf',      css: 'Arial, sans-serif' },
];
function fontByKey(k) { return FONTS.find(f => f.key === k) || FONTS[1]; }

function renderSubsEditor() {
  const editor = $('#subsEditor');
  const si = getSelSubIdx();
  if (si < 0 || si >= subtitles.length) { editor.classList.remove('open'); return; }
  editor.classList.add('open');
  const s = subtitles[si];
  if (!s.font) s.font = (s.type === 'title' ? 'arial' : 'oldstd');
  editor.innerHTML = '';

  // Row 1: type, font, text
  const r1 = document.createElement('div');
  r1.className = 'subs-editor-row';
  r1.innerHTML = `
    <select class="s-type">
      <option value="title"   ${s.type==='title'  ?'selected':''}>NASLOV</option>
      <option value="regular" ${s.type==='regular'?'selected':''}>REDOVAN</option>
    </select>
    <select class="s-font" style="grid-column:span 2">
      ${FONTS.map(f=>`<option value="${f.key}" ${s.font===f.key?'selected':''}>${f.label}</option>`).join('')}
    </select>
    <input type="text" class="s-text" value="${escapeHtml(s.text)}" placeholder="Tekst titla" />
    <button class="icon del" title="Obriši">✕</button>
    <button class="secondary small s-close">Zatvori</button>`;
  r1.querySelector('.s-type').addEventListener('change', e => { s.type = e.target.value; renderSubsTimeline(); });
  r1.querySelector('.s-font').addEventListener('change', e => { s.font = e.target.value; });
  r1.querySelector('.s-text').addEventListener('input', e => {
    s.text = e.target.value;
    // Update block label directly — preserves focus
    const blocks = $$('#subsTimeline .sub-block');
    const b = blocks[si];
    if (b) { b.textContent = s.text || (s.type === 'title' ? 'NASLOV' : 'TITL'); b.title = s.text || '(bez teksta)'; }
  });
  r1.querySelector('.del').addEventListener('click', () => {
    subtitles.splice(si, 1);
    sel = { type: null, idx: -1, trackIdx: -1 };
    renderSubsTimeline();
  });
  r1.querySelector('.s-close').addEventListener('click', () => {
    sel = { type: null, idx: -1, trackIdx: -1 };
    renderSubsTimeline();
  });
  editor.appendChild(r1);

  // Row 2: time range
  const r2 = document.createElement('div');
  r2.style.cssText = 'display:flex;gap:8px;align-items:center;margin-top:8px;font-size:11px;color:var(--muted)';
  r2.innerHTML = '<span>Od:</span><span class="tw-from"></span><span style="margin-left:6px">Do:</span><span class="tw-to"></span>';
  r2.querySelector('.tw-from').appendChild(makeTimeWidget(s.start, v => {
    const en = parseFloat(s.end) || 3;
    s.start = Math.max(getSubLeftLimit(si), Math.min(en - 0.1, parseFloat(v) || 0)).toFixed(2);
    renderSubsTimeline();
  }));
  r2.querySelector('.tw-to').appendChild(makeTimeWidget(s.end, v => {
    const oldEnd = parseFloat(s.end) || 0;
    const st     = parseFloat(s.start) || 0;
    s.end = Math.max(st + 0.1, Math.min(getSubRightLimit(si), parseFloat(v) || 0)).toFixed(2);
    // Ripple: if next subtitle was abutting our old end, shift its start
    const next = subtitles[si + 1];
    if (next && Math.abs(parseFloat(next.start) - oldEnd) < 0.06) {
      const newStart = parseFloat(s.end);
      if (newStart < (parseFloat(next.end) || 0)) next.start = s.end;
    }
    renderSubsTimeline();
  }));
  editor.appendChild(r2);
}

function addSub(type) {
  const total = totalVideoDuration();
  if (!total) return;

  // Start at playhead; if playhead falls inside an existing subtitle, push past it
  let start = rtp ? Math.max(0, Math.min(total - 0.1, rtp.globalTime)) : 0;
  let moved = true;
  while (moved) {
    moved = false;
    for (const s of subtitles) {
      const st = parseFloat(s.start) || 0;
      const en = parseFloat(s.end)   || 0;
      if (start >= st - 0.02 && start < en) { start = en; moved = true; break; }
    }
  }
  if (start >= total - 0.05) return; // nowhere left to place

  // End = start + 3s, clamped to next subtitle's start
  const nextStart = subtitles
    .map(s => parseFloat(s.start) || 0)
    .filter(st => st > start + 0.05)
    .reduce((mn, v) => Math.min(mn, v), total);

  const end = Math.min(nextStart, start + 3, total);
  if (end - start < 0.1) return; // no room

  subtitles.push({ type, text: '', start: start.toFixed(2), end: end.toFixed(2) });
  sel = { type: 'sub', idx: subtitles.length - 1, trackIdx: -1 };
  renderSubsTimeline();
}

$('#addSubTitle').addEventListener('click', () => addSub('title'));
$('#addSubReg').addEventListener('click',   () => addSub('regular'));
renderSubsTimeline();

// ── Audio strips ──────────────────────────────────────────────────────────────
function renderAudioStrip(trackIdx) {
  const strip = $('#audio' + trackIdx + 'Strip');
  if (!strip) return;
  const track = audioTracks[trackIdx];
  const total = totalVideoDuration();
  strip.innerHTML = '';
  const sa = getSelAudio();

  if (!track.length) {
    strip.classList.add('tl-empty');
    strip.setAttribute('data-empty', 'Prazno — klikni +');
    updatePlayhead();
    return;
  }
  strip.classList.remove('tl-empty');

  track.forEach((it, i) => {
    if (!it.muted) it.muted = false;
    const isSel = sa.trackIdx === trackIdx && sa.itemIdx === i;
    const b = document.createElement('div');
    b.className = `aud-block src-${it.source === 'video' ? 'video' : 'file'}${it.muted ? ' muted' : ''}${isSel ? ' sel' : ''}`;

    if (it.source === 'video') {
      b.style.left  = '0%';
      b.style.width = '100%';
      b.textContent = '🎬 Original audio';
    } else {
      const pos = Math.max(0, parseFloat(it.position) || 0);
      const leftPct = total > 0 ? Math.max(0, toStrip(pos / total)) : 0;
      b.style.left  = Math.min(leftPct, 99) + '%';
      b.style.width = Math.max(2, 100 - leftPct) + '%';
      b.textContent = it.file ? it.file.split(/[\\/]/).pop() : '(audio)';
      b.title       = it.file || '';
      // Resize: left edge shifts position
      makeResizable(b, strip,
        dt => { // left: shift start position
          const pos = parseFloat(it.position) || 0;
          it.position = String(Math.max(0, pos + dt));
          renderAudioStrip(trackIdx);
        },
        null // right edge: no resize (no explicit end time)
      );
      // Body drag: shift position
      makeAudioMovable(b, strip, trackIdx, i);
    }

    b.addEventListener('click', () => {
      if (tlJustResized) return;
      clearAllSel();
      closeAllDetails();
      sel = { type: 'audio', idx: i, trackIdx };
      b.classList.add('sel');
      renderAudioDetail(trackIdx, i);
    });
    strip.appendChild(b);
  });
  updatePlayhead();
}

function renderAudioDetail(trackIdx, itemIdx) {
  const panel = $('#audioDetail');
  const track = audioTracks[trackIdx];
  const it = track && track[itemIdx];
  if (!it) { panel.classList.add('hidden'); return; }
  panel.classList.remove('hidden');
  panel.innerHTML = '';
  const muteIcon = it.muted ? '🔇' : '🔊';

  if (it.source === 'video') {
    const r = document.createElement('div');
    r.className = 'det-row';
    r.innerHTML = `
      <span class="det-lbl">A${trackIdx + 1}</span>
      <span style="flex:1;font-size:11px;color:#7de0b0;">🎬 Original video audio</span>
      <button class="icon a-mute" title="Mute">${muteIcon}</button>
      <span class="det-lbl" style="width:auto">Vol %</span>
      <input type="number" class="a-vol" value="${it.volume}" min="0" max="300" step="5" ${it.muted ? 'disabled' : ''} />`;
    r.querySelector('.a-mute').addEventListener('click', () => { it.muted = !it.muted; renderAudioStrip(trackIdx); renderAudioDetail(trackIdx, itemIdx); });
    r.querySelector('.a-vol').addEventListener('input', e => it.volume = e.target.value);
    panel.appendChild(r);
  } else {
    const fname = it.file ? it.file.split(/[\\/]/).pop() : '(bez fajla)';
    // Row 1: name + pick + mute + del
    const r1 = document.createElement('div');
    r1.className = 'det-row';
    r1.innerHTML = `
      <span class="det-lbl">A${trackIdx + 1}</span>
      <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;" title="${escapeHtml(it.file || '')}">🎵 ${escapeHtml(fname)}</span>
      <button class="secondary small pick-file">📁</button>
      <button class="icon a-mute" title="Mute">${muteIcon}</button>
      <button class="icon r-del"  title="Ukloni">✕</button>`;
    // Row 2: position, volume, trim
    const r2 = document.createElement('div');
    r2.className = 'det-row';
    r2.innerHTML = `
      <span class="det-lbl"></span>
      <span class="det-lbl" style="width:auto">Poč (s)</span>
      <input type="number" class="a-pos"  value="${it.position  || 0}"  min="0"    step="0.1" ${it.muted ? 'disabled' : ''} />
      <span class="det-lbl" style="width:auto">Vol %</span>
      <input type="number" class="a-vol"  value="${it.volume    || 70}" min="0" max="300" step="5" ${it.muted ? 'disabled' : ''} />
      <span class="det-lbl" style="width:auto">Trim (s)</span>
      <input type="number" class="a-trim" value="${it.trimStart || 0}"  min="0"    step="0.1" ${it.muted ? 'disabled' : ''} />`;

    r1.querySelector('.a-mute').addEventListener('click', () => { it.muted = !it.muted; renderAudioStrip(trackIdx); renderAudioDetail(trackIdx, itemIdx); });
    r1.querySelector('.r-del').addEventListener('click', () => {
      track.splice(itemIdx, 1);
      sel = { type: null, idx: -1, trackIdx: -1 };
      renderAudioStrip(trackIdx); panel.classList.add('hidden');
    });
    r1.querySelector('.pick-file').addEventListener('click', async () => {
      const tempId = 'tmpAud_' + trackIdx + '_' + itemIdx;
      let h = $('#' + tempId);
      if (!h) { h = document.createElement('input'); h.type = 'hidden'; h.id = tempId; document.body.appendChild(h); }
      h.value = it.file || '';
      const before = h.value;
      await openBrowser(tempId, 'file', ['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg', '.opus']);
      const wait = setInterval(() => {
        if ($('#modal').classList.contains('hidden')) {
          clearInterval(wait);
          if (h.value && h.value !== before) { it.file = h.value; renderAudioStrip(trackIdx); renderAudioDetail(trackIdx, itemIdx); }
        }
      }, 100);
    });
    r2.querySelector('.a-pos').addEventListener('input',  e => { it.position  = e.target.value; renderAudioStrip(trackIdx); });
    r2.querySelector('.a-vol').addEventListener('input',  e => it.volume    = e.target.value);
    r2.querySelector('.a-trim').addEventListener('input', e => it.trimStart  = e.target.value);
    panel.appendChild(r1);
    panel.appendChild(r2);
  }
}

// add-audio buttons (delegated because buttons are in .tl-act)
document.addEventListener('click', e => {
  const b = e.target.closest('.add-audio');
  if (!b) return;
  const idx = parseInt(b.dataset.track);
  audioTracks[idx].push({ source: 'file', file: '', position: '0', volume: '70', trimStart: '0' });
  sel = { type: 'audio', idx: audioTracks[idx].length - 1, trackIdx: idx };
  renderAudioStrip(idx);
  renderAudioDetail(idx, sel.idx);
  // Close other panels
  $('#clipDetail').classList.add('hidden');
  $('#subsEditor').classList.remove('open');
});

renderAudioStrip(0); renderAudioStrip(1);

// ── Tool palette ─────────────────────────────────────────────────────────────
function setActiveTool(tool) {
  activeTool = tool;
  $$('.tl-tool').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));
  const utl = $('.unified-tl');
  if (utl) utl.classList.toggle('cut-mode', tool === 'cut');
}
$$('.tl-tool').forEach(btn => {
  if (!btn.dataset.tool) return; // skip zoom buttons
  btn.addEventListener('click', () => setActiveTool(btn.dataset.tool));
});

// ── Keyboard shortcuts ────────────────────────────────────────────────────────
document.addEventListener('keydown', e => {
  const tag = e.target.tagName;
  const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

  // Space → play / pause
  if (e.code === 'Space' && !inInput) {
    e.preventDefault();
    if (rtp) { if (rtp.playing) rtp.pause(); else rtp.play(); }
    return;
  }
  // P → pointer tool
  if (e.code === 'KeyP' && !inInput) { setActiveTool('pointer'); return; }
  // C → cut tool
  if (e.code === 'KeyC' && !inInput && !e.ctrlKey && !e.metaKey) { setActiveTool('cut'); return; }
  // + / − → zoom in / out (step 0.5)
  if ((e.code === 'Equal' || e.code === 'NumpadAdd') && !inInput) {
    tlZoom = Math.min(20, Math.round((tlZoom + 0.5) * 10) / 10);
    updateZoomUI(); renderVideoStrip(); return;
  }
  if ((e.code === 'Minus' || e.code === 'NumpadSubtract') && !inInput) {
    tlZoom = Math.max(1, Math.round((tlZoom - 0.5) * 10) / 10);
    if (tlZoom <= 1) { tlZoom = 1; tlScrollPct = 0; }
    updateZoomUI(); renderVideoStrip(); return;
  }
});

$('#rClearLog').addEventListener('click', () => { $('#rLog').innerHTML = ''; });

// ── Zoom controls ─────────────────────────────────────────────────────────────
$('#zoomIn').addEventListener('click', () => {
  tlZoom = Math.min(20, Math.round((tlZoom + 0.5) * 10) / 10);
  updateZoomUI(); renderVideoStrip();
});
$('#zoomOut').addEventListener('click', () => {
  tlZoom = Math.max(1, Math.round((tlZoom - 0.5) * 10) / 10);
  if (tlZoom <= 1) { tlZoom = 1; tlScrollPct = 0; }
  updateZoomUI(); renderVideoStrip();
});
$('#tlScrollBar').addEventListener('input', e => {
  const maxScroll = Math.max(0, 1 - 1 / tlZoom);
  tlScrollPct = (parseFloat(e.target.value) / 100) * maxScroll;
  renderVideoStrip();
});

// ============ REAL-TIME PREVIEW PLAYER ============
const rtpVid = $('#rtpVideo');
let rtpAudios = [];

rtp = {
  clipIdx: 0,
  globalOffset: 0,
  globalTime: 0,
  playing: false,
  seeking: false,

  reset() {
    this.pause();
    this.clipIdx = 0; this.globalOffset = 0; this.globalTime = 0;
    rtpVid.src = ''; rtpVid.removeAttribute('src');
    rtpVid.style.transform = 'translateX(-50%)';
    $('#rtpSeek').value = 0;
    $('#rtpTime').textContent = '0:00 / ' + formatSec(totalVideoDuration());
    $('#rtpSubs').innerHTML = '';
    $('#rtpEmpty').classList.toggle('hidden', timelineClips.length > 0);
    this.stopAudios();
    updatePlayhead();
  },

  async play() {
    if (!timelineClips.length) return;
    this.playing = true; $('#rtpPlay').textContent = '⏸';
    if (!rtpVid.src || rtpVid.ended || rtpVid.readyState < 2) {
      await this.loadClip(this.clipIdx);
    }
    rtpVid.play().catch(() => {});
    this.syncAudios();
  },

  pause() {
    this.playing = false; $('#rtpPlay').textContent = '▶';
    rtpVid.pause();
    this.stopAudios();
  },

  stopAudios() {
    rtpAudios.forEach(a => { try { a.pause(); } catch {} });
  },

  syncAudios() {
    rtpAudios.forEach(a => { try { a.pause(); a.remove(); } catch {} });
    rtpAudios = [];
    audioTracks.forEach(track => {
      track.forEach(it => {
        if (it.source !== 'file' || !it.file || it.muted) return;
        const pos = parseFloat(it.position) || 0;
        const vol = Math.max(0, Math.min(2, (parseFloat(it.volume) || 70) / 100));
        if (this.globalTime < pos) return;
        const a = document.createElement('audio');
        a.src = '/api/file?path=' + encodeURIComponent(it.file);
        a.volume = vol;
        const trimStart = parseFloat(it.trimStart) || 0;
        a.currentTime = trimStart + (this.globalTime - pos);
        document.body.appendChild(a);
        a.play().catch(() => {});
        rtpAudios.push(a);
      });
    });
  },

  async loadClip(idx, seekTime = null) {
    const c = timelineClips[idx];
    if (!c) return;
    const url = '/api/file?path=' + encodeURIComponent(c.file);
    if (rtpVid.src !== url) {
      rtpVid.src = url;
      await new Promise(r => { rtpVid.addEventListener('canplay', r, { once: true }); rtpVid.load(); });
    }
    const ts = parseFloat(c.trimStart) || 0;
    // If a specific seek time is provided (e.g. from seekTo), go there directly
    // to avoid the brief flash at trimStart before the caller sets the right time.
    rtpVid.currentTime = seekTime !== null ? seekTime : ts;
    this.applyTransformForClip(c);
    const vidItem = audioTracks[0].find(it => it.source === 'video');
    rtpVid.muted  = vidItem ? !!vidItem.muted : false;
    rtpVid.volume = vidItem ? Math.max(0, Math.min(1, (parseFloat(vidItem.volume) || 100) / 100)) : 1;
  },

  applyTransformForCurrentClip() {
    const c = timelineClips[this.clipIdx];
    if (c) this.applyTransformForClip(c);
  },

  applyTransformForClip(c) {
    const z  = parseFloat(c.zoom)    || 1.0;
    const ox = parseFloat(c.offsetX) || 0;
    const oy = parseFloat(c.offsetY) || 0;
    rtpVid.style.transform = `translateX(calc(-50% + ${ox}px)) translateY(${oy}px) scale(${z})`;
  },

  onTimeUpdate() {
    if (this.seeking) return;
    const c = timelineClips[this.clipIdx];
    if (!c) return;
    const ts  = parseFloat(c.trimStart) || 0;
    const dur = effectiveClipDur(c);
    const te  = ts + dur;
    const vt  = rtpVid.currentTime;
    this.globalTime = this.globalOffset + (vt - ts);

    // Advance to next clip
    if (vt >= te - 0.05) {
      this.globalOffset += dur;
      this.clipIdx++;
      if (this.clipIdx >= timelineClips.length) { this.pause(); return; }
      this.loadClip(this.clipIdx).then(() => { if (this.playing) { rtpVid.play().catch(()=>{}); this.syncAudios(); } });
      return;
    }

    const total = totalVideoDuration();
    if (total > 0) {
      $('#rtpSeek').value = (this.globalTime / total) * 100;
      updatePlayhead();
    }
    $('#rtpTime').textContent = formatSec(this.globalTime) + ' / ' + formatSec(total);
    this.updateSubsOverlay();
  },

  updateSubsOverlay() {
    const t   = this.globalTime;
    const sub = $('#rtpSubs');
    sub.innerHTML = '';
    subtitles.forEach(s => {
      const start = parseFloat(s.start) || 0;
      const end   = parseFloat(s.end)   || 0;
      if (t < start || t > end || !s.text.trim()) return;
      const el = document.createElement('div');
      el.className = 'rtp-sub-' + s.type;
      el.textContent = s.text;
      const fontInfo = fontByKey(s.font);
      if (fontInfo) el.style.fontFamily = fontInfo.css;
      sub.appendChild(el);
    });
  },

  async seekTo(pct) {
    const total = totalVideoDuration();
    const target = (pct / 100) * total;
    let acc = 0;
    for (let i = 0; i < timelineClips.length; i++) {
      const d = effectiveClipDur(timelineClips[i]);
      if (acc + d > target || i === timelineClips.length - 1) {
        const wasPlaying = this.playing;
        this.clipIdx = i; this.globalOffset = acc; this.globalTime = target;
        const ts = parseFloat(timelineClips[i].trimStart) || 0;
        const targetVT = ts + (target - acc); // exact video time to land on
        await this.loadClip(i, targetVT); // pass it in → no double-seek flash
        if (wasPlaying) { rtpVid.play().catch(()=>{}); this.syncAudios(); }
        this.updateSubsOverlay();
        $('#rtpTime').textContent = formatSec(target) + ' / ' + formatSec(total);
        updatePlayhead();
        return;
      }
      acc += d;
    }
  }
};

rtpVid.addEventListener('timeupdate', () => rtp.onTimeUpdate());
rtpVid.addEventListener('ended',      () => rtp.onTimeUpdate());

$('#rtpPlay').addEventListener('click', () => {
  if (rtp.playing) rtp.pause(); else rtp.play();
});
$('#rtpSeek').addEventListener('mousedown', () => { rtp.seeking = true; });
$('#rtpSeek').addEventListener('mouseup', async (e) => {
  rtp.seeking = false;
  await rtp.seekTo(parseFloat(e.target.value));
});
$('#rtpSeek').addEventListener('input', e => {
  const total = totalVideoDuration();
  const t = (parseFloat(e.target.value) / 100) * total;
  $('#rtpTime').textContent = formatSec(t) + ' / ' + formatSec(total);
});
rtp.reset();

$('#renderBtn').addEventListener('click', async () => {
  if (!timelineClips.length) return alert('Timeline je prazan');
  const output = $('#rOutput').value.trim();
  if (!output) return alert('Output putanja?');
  const ok = await checkHealth(); if (!ok) return;

  const titleCard = $('#tcText').value.trim() ? {
    text: $('#tcText').value.trim(),
    duration: parseFloat($('#tcDuration').value) || 3,
    bg: $('#tcBg').value
  } : null;

  const audio = [];
  audioTracks.forEach((track, ti) => {
    track.forEach(it => {
      if (it.muted) return;
      if (it.source === 'video') audio.push({ source: 'video', volume: it.volume, track: ti });
      else if (it.file) audio.push({ ...it, source: 'file', track: ti });
    });
  });
  const cleanSubs = subtitles.filter(s => s.text && s.text.trim());

  const params = {
    clips: timelineClips,
    subtitles: cleanSubs,
    audio, titleCard, output,
    resolution: $('#rResolution').value,
    fps: $('#rFps').value
  };

  $('#rProgressWrap').classList.remove('hidden');
  $('#rLog').innerHTML = '';
  $('#rResult').textContent = '';
  $('#rProgressBar').style.width = '0%';
  $('#renderBtn').disabled = true;
  logLine($('#rLog'), `Šaljem render zahtev (${timelineClips.length} clipa)...`, 'stage');

  const es = new EventSource('/api/render?params=' + encodeURIComponent(JSON.stringify(params)));
  es.addEventListener('log', e => { const d = JSON.parse(e.data); logLine($('#rLog'), d.msg); });
  es.addEventListener('stage', e => { const d = JSON.parse(e.data); logLine($('#rLog'), '▶ ' + d.msg, 'stage'); $('#rProgressLabel').textContent = d.msg; });
  es.addEventListener('progress', e => { const d = JSON.parse(e.data); $('#rProgressBar').style.width = d.percent.toFixed(1) + '%'; $('#rProgressText').textContent = (d.label || '') + ' ' + d.percent.toFixed(1) + '%'; });
  es.addEventListener('done', e => { const d = JSON.parse(e.data); $('#rProgressBar').style.width = '100%'; $('#rProgressLabel').textContent = 'Gotovo!'; $('#rResult').textContent = '✓ ' + d.output; es.close(); $('#renderBtn').disabled = false; });
  es.addEventListener('serverError', e => { const d = JSON.parse(e.data); logLine($('#rLog'), '✗ ' + d.message, 'err'); es.close(); $('#renderBtn').disabled = false; });
  es.onerror = () => { logLine($('#rLog'), 'SSE prekinut', 'err'); es.close(); $('#renderBtn').disabled = false; };
});

// ---- Preview ----
$('#previewBtn').addEventListener('click', async () => {
  if (!timelineClips.length) return alert('Timeline je prazan');
  const ok = await checkHealth(); if (!ok) return;

  const audio = [];
  audioTracks.forEach((track, ti) => {
    track.forEach(it => {
      if (it.source === 'video') audio.push({ source: 'video', volume: it.volume, track: ti });
      else if (it.file) audio.push({ ...it, source: 'file', track: ti });
    });
  });
  const cleanSubs = subtitles.filter(s => s.text && s.text.trim());
  const titleCard = $('#tcText').value.trim() ? {
    text: $('#tcText').value.trim(),
    duration: parseFloat($('#tcDuration').value) || 3,
    bg: $('#tcBg').value
  } : null;

  const params = {
    clips: timelineClips,
    subtitles: cleanSubs,
    audio, titleCard,
    resolution: $('#pvResolution').value,
    fps: '30',
    preview: true
  };

  const btn = $('#previewBtn');
  const status = $('#pvStatus');
  btn.disabled = true;
  status.textContent = 'Generišem... (ultrafast preset)';
  $('#previewVideo').classList.add('hidden');

  const es = new EventSource('/api/render?params=' + encodeURIComponent(JSON.stringify(params)));
  let lastStage = '';
  es.addEventListener('stage', e => { const d = JSON.parse(e.data); lastStage = d.msg; status.textContent = '▶ ' + d.msg; });
  es.addEventListener('progress', e => { const d = JSON.parse(e.data); status.textContent = `▶ ${lastStage} (${d.percent.toFixed(0)}%)`; });
  es.addEventListener('done', e => {
    const v = $('#previewVideo');
    v.src = '/api/preview-file?ts=' + Date.now();
    v.classList.remove('hidden');
    v.load();
    status.textContent = '✓ Spremno (' + $('#pvResolution').value + 'p)';
    es.close(); btn.disabled = false;
  });
  es.addEventListener('serverError', e => { const d = JSON.parse(e.data); status.textContent = '✗ ' + d.message; es.close(); btn.disabled = false; });
  es.onerror = () => { es.close(); btn.disabled = false; };
});
