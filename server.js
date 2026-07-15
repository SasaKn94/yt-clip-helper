const express = require('express');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const os = require('os');
const crypto = require('crypto');

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const BIN = path.join(__dirname, 'bin');
const YTDLP = path.join(BIN, 'yt-dlp.exe');
const FFMPEG = path.join(BIN, 'ffmpeg.exe');
const FFPROBE = path.join(BIN, 'ffprobe.exe');
const PORTABLE_NODE = path.join(BIN, 'node', 'node.exe');
const NODE_FOR_YTDLP = fs.existsSync(PORTABLE_NODE) ? PORTABLE_NODE : (process.execPath);
const THUMB_CACHE = path.join(BIN, 'thumb_cache');
if (!fs.existsSync(THUMB_CACHE)) fs.mkdirSync(THUMB_CACHE, { recursive: true });

const VIDEO_EXTS = new Set(['.mp4', '.mkv', '.mov', '.webm', '.avi', '.m4v', '.flv']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg', '.opus']);

function checkBinaries() {
  const m = [];
  if (!fs.existsSync(YTDLP)) m.push('yt-dlp.exe');
  if (!fs.existsSync(FFMPEG)) m.push('ffmpeg.exe');
  return m;
}

function parseTime(t) {
  if (typeof t === 'number') return t;
  if (t === '' || t == null) return null;
  const s = String(t).trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  const parts = s.split(':').map(Number);
  if (parts.some(isNaN)) return NaN;
  let sec = 0;
  for (const p of parts) sec = sec * 60 + p;
  return sec;
}

function sanitizeName(name) {
  return name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 80);
}
function secsToTag(s) {
  s = Math.round(s);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${String(h).padStart(2,'0')}-${String(m).padStart(2,'0')}-${String(ss).padStart(2,'0')}`;
}

function runFfmpeg(args, onProgress, log) {
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, args);
    let tail = '';
    p.stderr.on('data', d => {
      const s = d.toString();
      tail = (tail + s).slice(-4000);
      if (onProgress) onProgress(s);
    });
    p.on('error', e => reject(new Error('Spawn ffmpeg: ' + e.message)));
    p.on('close', code => {
      if (code === 0) return resolve();
      if (log) {
        log('--- ffmpeg args: ' + args.map(a => a.includes(' ') ? `"${a}"` : a).join(' '));
        log('--- ffmpeg stderr (poslednje):');
        tail.split(/\r?\n/).filter(l => l.trim()).slice(-15).forEach(l => log('  ' + l));
      }
      reject(new Error('ffmpeg exit ' + code));
    });
  });
}

function escFfText(s) {
  // ffmpeg drawtext escaping
  return String(s)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/:/g, '\\:')
    .replace(/%/g, '\\%')
    .replace(/,/g, '\\,');
}

// =========================================================
//  HEALTH
// =========================================================
app.get('/api/health', (req, res) => {
  res.json({ missing: checkBinaries() });
});

// =========================================================
//  FILE SYSTEM BROWSER (zamenjuje native dialog)
// =========================================================
app.get('/api/browse', (req, res) => {
  let dir = req.query.path || '';
  try {
    if (!dir) {
      // List drives on Windows
      const drives = [];
      for (let c = 65; c <= 90; c++) {
        const d = String.fromCharCode(c) + ':\\';
        try { fs.accessSync(d); drives.push(d); } catch {}
      }
      return res.json({
        path: '',
        parent: null,
        isRoot: true,
        entries: drives.map(d => ({ name: d, full: d, type: 'dir' }))
      });
    }

    dir = path.resolve(dir);
    const stat = fs.statSync(dir);
    if (!stat.isDirectory()) return res.status(400).json({ error: 'Nije folder' });

    const wantFiles = req.query.files === '1';
    const fileExts = (req.query.exts || '').split(',').map(s => s.toLowerCase()).filter(Boolean);

    const items = fs.readdirSync(dir, { withFileTypes: true });
    const entries = [];
    for (const it of items) {
      try {
        if (it.name.startsWith('$') || it.name === 'System Volume Information') continue;
        if (it.isDirectory()) {
          entries.push({ name: it.name, full: path.join(dir, it.name), type: 'dir' });
        } else if (wantFiles && it.isFile()) {
          const ext = path.extname(it.name).toLowerCase();
          if (!fileExts.length || fileExts.includes(ext)) {
            entries.push({ name: it.name, full: path.join(dir, it.name), type: 'file' });
          }
        }
      } catch {}
    }
    entries.sort((a, b) => (a.type !== b.type ? (a.type === 'dir' ? -1 : 1) : a.name.localeCompare(b.name)));

    const parent = path.dirname(dir);
    res.json({
      path: dir,
      parent: parent === dir ? '' : parent,
      isRoot: false,
      entries
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Open Windows Explorer at file/folder
app.post('/api/open-folder', (req, res) => {
  try {
    const { path: p } = req.body;
    if (!p || !fs.existsSync(p)) return res.status(400).json({ error: 'Putanja ne postoji' });
    const stat = fs.statSync(p);
    if (stat.isDirectory()) spawn('explorer', [p], { detached: true });
    else spawn('explorer', ['/select,', p], { detached: true });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/mkdir', (req, res) => {
  try {
    const { path: p } = req.body;
    if (!p) return res.status(400).json({ error: 'Nema path' });
    fs.mkdirSync(p, { recursive: true });
    res.json({ ok: true, path: path.resolve(p) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// =========================================================
//  YT-DLP: video info
// =========================================================
app.post('/api/info', (req, res) => {
  const missing = checkBinaries();
  if (missing.length) return res.status(500).json({ error: 'Nedostaje: ' + missing.join(', ') });
  const { url } = req.body;
  if (!url) return res.status(400).json({ error: 'Nema URL-a' });

  const args = ['-J', '--no-warnings', '--no-playlist', '--js-runtimes', `node:${NODE_FOR_YTDLP}`, url];
  const p = spawn(YTDLP, args);
  let out = '', err = '';
  p.stdout.on('data', d => out += d);
  p.stderr.on('data', d => err += d);
  p.on('close', code => {
    if (code !== 0) return res.status(500).json({ error: (err || 'yt-dlp greska').slice(0, 800) });
    try {
      const info = JSON.parse(out);
      const heights = new Set();
      (info.formats || []).forEach(f => { if (f.height) heights.add(f.height); });
      res.json({ title: info.title, duration: info.duration, qualities: [...heights].sort((a, b) => b - a) });
    } catch (e) { res.status(500).json({ error: 'Parse: ' + e.message }); }
  });
});

// =========================================================
//  YT-DLP: download + clip (SSE)
// =========================================================
app.get('/api/download', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const log = m => send('log', { msg: m });
  const stage = m => send('stage', { msg: m });

  send('log', { msg: 'Server primio zahtev.' });
  const hb = setInterval(() => res.write(':hb\n\n'), 10000);
  req.on('close', () => clearInterval(hb));

  try {
    const missing = checkBinaries();
    if (missing.length) throw new Error('Nedostaje: ' + missing.join(', '));
    const params = JSON.parse(req.query.params || '{}');
    const { url, quality, outputDir, clips } = params;
    if (!url) throw new Error('Nema URL-a');
    if (!outputDir) throw new Error('Nema izlaznog foldera');
    if (!clips || !clips.length) throw new Error('Nema isečaka');
    if (!fs.existsSync(outputDir)) { log('Pravim folder: ' + outputDir); fs.mkdirSync(outputDir, { recursive: true }); }

    const fmt = (!quality || quality === 'best')
      ? 'bv*+ba/b'
      : `bv*[height<=${quality}]+ba/b[height<=${quality}]/b`;
    log('Format selector: ' + fmt);
    log('JS runtime za yt-dlp: ' + NODE_FOR_YTDLP);

    stage('Proveravam verziju alata za preuzimanje...');
    await new Promise(resolve => {
      const p = spawn(YTDLP, ['-U', '--no-color']);
      p.stdout.on('data', d => d.toString().split(/\r?\n/).filter(l => l.trim()).forEach(l => log(l)));
      p.stderr.on('data', d => log(d.toString().trim()));
      p.on('close', resolve);
      p.on('error', resolve);
    });

    stage('Skidanje izvornog videa');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ighelp-'));
    const tmpTpl = path.join(tmpDir, 'source.%(ext)s');

    const dlArgs = [
      '-f', fmt,
      '--merge-output-format', 'mp4',
      '--ffmpeg-location', FFMPEG,
      '--js-runtimes', `node:${NODE_FOR_YTDLP}`,
      '-o', tmpTpl,
      '--no-playlist', '--newline', '--progress',
      url
    ];
    log('yt-dlp ' + dlArgs.join(' '));

    await new Promise((resolve, reject) => {
      const p = spawn(YTDLP, dlArgs);
      p.stdout.on('data', d => {
        for (const line of d.toString().split(/\r?\n/)) {
          if (!line.trim()) continue;
          const m = line.match(/\[download\]\s+([\d.]+)%.*?of\s+~?\s*([\d.]+\w+).*?at\s+([\d.]+\w+\/s)/);
          const m2 = line.match(/\[download\]\s+([\d.]+)%/);
          if (m) send('progress', { stage: 'download', percent: parseFloat(m[1]), label: `Download ${m[1]}% — ${m[2]} @ ${m[3]}` });
          else if (m2) send('progress', { stage: 'download', percent: parseFloat(m2[1]), label: `Download ${m2[1]}%` });
          else log(line);
        }
      });
      p.stderr.on('data', d => log('[err] ' + d.toString().trim()));
      p.on('error', e => reject(new Error('Spawn yt-dlp: ' + e.message)));
      p.on('close', c => c === 0 ? resolve() : reject(new Error('yt-dlp exit ' + c)));
    });

    const files = fs.readdirSync(tmpDir).filter(f => f.startsWith('source.'));
    if (!files.length) throw new Error('Source ne postoji');
    const sourceFile = path.join(tmpDir, files[0]);
    log('Source: ' + sourceFile);

    stage('Sečenje isečaka');
    for (let i = 0; i < clips.length; i++) {
      const c = clips[i];
      const start = parseTime(c.start), end = parseTime(c.end);
      if (start == null || end == null || isNaN(start) || isNaN(end) || end <= start) {
        log(`✗ Preskačem isečak ${i + 1}: neispravno vreme`); continue;
      }
      const dur = end - start;
      const baseName = c.name ? sanitizeName(c.name) : `clip_${i + 1}`;
      const timeTag = `[${secsToTag(start)}-${secsToTag(end)}]`;
      const out = path.join(outputDir, `${baseName}_${timeTag}.mp4`);
      log(`Isečak ${i + 1}/${clips.length}: ${start}s → ${end}s (${dur.toFixed(2)}s)`);
      send('progress', { stage: 'cutting', percent: (i / clips.length) * 100, label: `Isečak ${i + 1}/${clips.length}: 0%` });

      const a = ['-y', '-ss', String(start), '-i', sourceFile, '-t', String(dur),
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
        '-c:a', 'aac', '-b:a', '192k',
        '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out];

      await new Promise((resolve, reject) => {
        const p = spawn(FFMPEG, a);
        p.stderr.on('data', d => {
          const m = d.toString().match(/time=(\d+):(\d+):(\d+\.\d+)/);
          if (m) {
            const cur = (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]);
            const pct = Math.min(100, (cur / dur) * 100);
            send('progress', { stage: 'cutting', percent: ((i + pct / 100) / clips.length) * 100, label: `Isečak ${i + 1}/${clips.length}: ${pct.toFixed(1)}%` });
          }
        });
        p.on('error', e => reject(new Error('Spawn ffmpeg: ' + e.message)));
        p.on('close', c => c === 0 ? resolve() : reject(new Error('ffmpeg exit ' + c)));
      });
      send('clipDone', { index: i, file: out });
    }

    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    send('done', { outputDir, count: clips.length });
    res.end();
  } catch (e) {
    console.error('[download]', e);
    send('serverError', { message: e.message });
    res.end();
  } finally { clearInterval(hb); }
});

// =========================================================
//  EDITOR: list videos in folder + ffprobe duration
// =========================================================
function ffprobeDuration(file) {
  return new Promise(resolve => {
    if (!fs.existsSync(FFPROBE)) return resolve(null);
    const p = spawn(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file]);
    let out = '';
    p.stdout.on('data', d => out += d);
    p.on('close', () => resolve(parseFloat(out) || null));
    p.on('error', () => resolve(null));
  });
}

app.post('/api/list-videos', async (req, res) => {
  try {
    const { folder } = req.body;
    if (!folder || !fs.existsSync(folder)) return res.status(400).json({ error: 'Folder ne postoji' });
    const items = fs.readdirSync(folder, { withFileTypes: true })
      .filter(e => e.isFile() && VIDEO_EXTS.has(path.extname(e.name).toLowerCase()))
      .map(e => path.join(folder, e.name));
    const result = [];
    for (const f of items) {
      const dur = await ffprobeDuration(f);
      const stat = fs.statSync(f);
      result.push({ name: path.basename(f), full: f, size: stat.size, duration: dur });
    }
    res.json({ folder, videos: result });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Generate / serve thumbnail
app.get('/api/thumbnail', (req, res) => {
  const file = req.query.path;
  if (!file || !fs.existsSync(file)) return res.status(404).end();
  const hash = crypto.createHash('md5').update(file + fs.statSync(file).mtimeMs).digest('hex');
  const out = path.join(THUMB_CACHE, hash + '.jpg');
  if (fs.existsSync(out)) return res.sendFile(out);
  const ts = req.query.t || '00:00:01';
  const args = ['-y', '-ss', String(ts), '-i', file, '-vframes', '1', '-vf', 'scale=320:-2', '-q:v', '5', out];
  const p = spawn(FFMPEG, args);
  p.on('close', code => {
    if (code === 0 && fs.existsSync(out)) res.sendFile(out);
    else res.status(500).end();
  });
  p.on('error', () => res.status(500).end());
});

// =========================================================
//  EDITOR: render
// =========================================================
app.get('/api/render', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  const send = (e, d) => res.write(`event: ${e}\ndata: ${JSON.stringify(d)}\n\n`);
  const log = m => send('log', { msg: m });
  const stage = m => send('stage', { msg: m });
  const hb = setInterval(() => res.write(':hb\n\n'), 10000);
  req.on('close', () => clearInterval(hb));

  let tmpDir;
  try {
    if (!fs.existsSync(FFMPEG)) throw new Error('ffmpeg nedostaje');
    const params = JSON.parse(req.query.params || '{}');
    const { clips, titleCard, resolution, fps,
            subtitles: subs = [], audio: audioItems = [], preview = false } = params;
    let { output } = params;
    if (!clips || !clips.length) throw new Error('Nema clipova u timeline-u');
    if (preview) {
      output = path.join(BIN, 'preview.mp4');
      log('Preview mod: ' + output);
    } else if (!output) throw new Error('Nema output putanje');

    const resMap = {
      '1080': [1920, 1080], '720': [1280, 720], '480': [854, 480], '360': [640, 360],
      '916':  [1080, 1920]  // 9:16 vertical (Reels/Shorts)
    };
    const W = resMap[resolution] || resMap['1080'];
    const is916 = resolution === '916';
    const FPS = parseInt(fps) || 30;
    const outDir = path.dirname(output);
    if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

    // Preview = brzi encode (ultrafast preset, vise CRF)
    const PRESET = preview ? 'ultrafast' : 'medium';
    const CRF = preview ? '28' : '20';

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'igedit-'));
    log('Temp folder: ' + tmpDir);
    log(`Output: ${W[0]}x${W[1]} @ ${FPS}fps`);

    // ---- Pre-process each clip ----
    stage('Priprema clipova');
    const segFiles = [];
    for (let i = 0; i < clips.length; i++) {
      const c = clips[i];
      if (!fs.existsSync(c.file)) throw new Error('Fajl ne postoji: ' + c.file);
      const trimStart = parseTime(c.trimStart) || 0;
      const trimEnd = parseTime(c.trimEnd);
      const segOut = path.join(tmpDir, `seg_${String(i).padStart(3, '0')}.mp4`);

      // Per-clip pan/zoom
      const zoom = Math.max(0.1, parseFloat(c.zoom) || 1.0);
      const ox   = Math.round(parseFloat(c.offsetX) || 0);
      const oy   = Math.round(parseFloat(c.offsetY) || 0);

      let vf;
      if (is916) {
        // 9:16: scale source so height = canvas-height * zoom, then crop W×H with offset
        const scaledH = Math.round(W[1] * zoom);
        const scaledW = `trunc(iw*${scaledH}/ih/2)*2`;
        // clamp offsets so crop doesn't go out of bounds (ffmpeg handles negatives badly)
        vf = [
          `scale=${scaledW}:${scaledH}`,
          `crop=${W[0]}:${W[1]}:'max(0,min((iw-${W[0]})/2+${ox},iw-${W[0]}))':'max(0,min((ih-${W[1]})/2+${oy},ih-${W[1]}))'`,
          `setsar=1`, `fps=${FPS}`
        ];
      } else {
        // Standard: scale+pad preserving AR, then apply zoom+offset via crop
        const padW = W[0]; const padH = W[1];
        vf = [
          `scale=${padW}*${zoom}:${padH}*${zoom}:force_original_aspect_ratio=decrease`,
          `pad=${padW}*${zoom}:${padH}*${zoom}:(ow-iw)/2:(oh-ih)/2:black`,
          `crop=${padW}:${padH}:'max(0,(iw-${padW})/2+${ox})':'max(0,(ih-${padH})/2+${oy})'`,
          `setsar=1`, `fps=${FPS}`
        ];
      }

      const args = ['-y'];
      if (trimStart) args.push('-ss', String(trimStart));
      args.push('-i', c.file);
      if (trimEnd && trimEnd > trimStart) args.push('-t', String(trimEnd - trimStart));
      args.push(
        '-vf', vf.join(','),
        '-c:v', 'libx264', '-preset', PRESET, '-crf', CRF,
        '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
        '-pix_fmt', 'yuv420p',
        '-r', String(FPS),
        '-shortest',
        segOut
      );

      log(`[clip ${i + 1}/${clips.length}] ${path.basename(c.file)}`);
      send('progress', { stage: 'prep', percent: (i / (clips.length + 2)) * 100, label: `Clip ${i + 1}/${clips.length}` });

      await runFfmpeg(args, null, log);
      if (!fs.existsSync(segOut) || fs.statSync(segOut).size < 1024) {
        throw new Error(`Segment ${i + 1} nije generisan ili je prazan: ${segOut}`);
      }
      segFiles.push(segOut);
    }

    // ---- Title card (na kraju) ----
    if (titleCard && titleCard.text && titleCard.text.trim()) {
      stage('Generišem naslovnu (kraj)');
      const tcDur = parseFloat(titleCard.duration) || 3;
      const bg = (titleCard.bg || '#000000').replace('#', '0x');
      const txt = escFfText(titleCard.text.trim());
      const tcOut = path.join(tmpDir, 'title.mp4');
      const args = ['-y',
        '-f', 'lavfi', '-i', `color=c=${bg}:s=${W[0]}x${W[1]}:r=${FPS}:d=${tcDur}`,
        '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${tcDur}`,
        '-vf', `drawtext=text='${txt}':fontcolor=white:fontsize=72:x=(w-text_w)/2:y=(h-text_h)/2`,
        '-c:v', 'libx264', '-preset', PRESET, '-crf', CRF,
        '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
        '-pix_fmt', 'yuv420p', '-r', String(FPS),
        '-shortest', tcOut
      ];
      await runFfmpeg(args, null, log);
      segFiles.push(tcOut);
      log('Naslovna stranica: ' + tcOut);
    }

    // ---- Concat (re-encode for safety) ----
    stage('Spajanje video clipova');
    const listFile = path.join(tmpDir, 'concat.txt');
    const listText = segFiles.map(f => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n') + '\n';
    fs.writeFileSync(listFile, listText, 'utf8');
    log('Concat list:\n' + listText);

    const baseOut = path.join(tmpDir, 'base.mp4');
    // All segments were pre-encoded to identical spec — copy-concat is safe and fast
    await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listFile,
      '-c', 'copy', '-movflags', '+faststart',
      baseOut], null, log);
    log('Spojeno: ' + baseOut);

    // ---- Subtitles (drawtext chain) ----
    let videoForAudio = baseOut;
    const validSubs = (subs || []).filter(s => s.text && s.text.trim());
    if (validSubs.length) {
      stage('Burn-in titlova');
      const FONT_MAP = {
        times:    'C\\:/Windows/Fonts/timesbd.ttf',
        arial:    'C\\:/Windows/Fonts/arialbd.ttf',
        oldstd:   path.join(BIN, 'fonts', 'OldStandardTT-Bold.ttf').replace(/\\/g, '/').replace(':', '\\:'),
        miroslav: path.join(BIN, 'fonts', 'Miroslav.ttf').replace(/\\/g, '/').replace(':', '\\:'),
        mirosla2: path.join(BIN, 'fonts', 'Miroslavljevo.ttf').replace(/\\/g, '/').replace(':', '\\:'),
      };
      function fontFile(key, fallback) {
        const f = FONT_MAP[key] || FONT_MAP[fallback];
        // verify the actual file exists (for custom fonts)
        const abs = f.replace(/\\\:/g, ':').replace(/\//g, path.sep);
        return fs.existsSync(abs) ? f : FONT_MAP[fallback];
      }

      const drawList = validSubs.map(s => {
        const start = parseTime(s.start) ?? 0;
        const end   = parseTime(s.end)   ?? (start + 3);
        const txt   = escFfText(s.text.trim());
        const ff    = s.type === 'title'
          ? fontFile(s.font, 'arial')
          : fontFile(s.font, 'oldstd');
        if (s.type === 'title') {
          return `drawtext=fontfile='${ff}':text='${txt}':fontcolor=white:fontsize=72:box=1:boxcolor=black@0.5:boxborderw=20:x=(w-text_w)/2:y=120:enable='between(t,${start},${end})'`;
        } else {
          return `drawtext=fontfile='${ff}':text='${txt}':fontcolor=white:fontsize=48:box=1:boxcolor=black@0.62:boxborderw=18:x=(w-text_w)/2:y=h-text_h-70:enable='between(t,${start},${end})'`;
        }
      }).join(',');
      log(`Titlova: ${validSubs.length}`);
      const subbedOut = path.join(tmpDir, 'subbed.mp4');
      await runFfmpeg(['-y', '-i', baseOut, '-vf', drawList,
        '-c:v', 'libx264', '-preset', PRESET, '-crf', CRF,
        '-c:a', 'copy', '-pix_fmt', 'yuv420p', '-r', String(FPS),
        subbedOut], null, log);
      videoForAudio = subbedOut;
    }

    // ---- Audio mix ----
    const items = (audioItems || []).filter(a => a.source === 'video' || (a.file && fs.existsSync(a.file)));
    const videoSrcItem = items.find(a => a.source === 'video');
    const fileItems = items.filter(a => a.source === 'file');
    const videoVol = videoSrcItem ? Math.max(0, Math.min(3, (parseFloat(videoSrcItem.volume) || 100) / 100)) : 1;
    const needAudioPass = fileItems.length > 0 || Math.abs(videoVol - 1) > 0.01 || !videoSrcItem;

    if (needAudioPass) {
      stage('Mixovanje audio traka');
      log(`File audio items: ${fileItems.length}, video audio vol: ${(videoVol * 100).toFixed(0)}%${videoSrcItem ? '' : ' (uklonjen)'}`);

      const args = ['-y', '-i', videoForAudio];
      fileItems.forEach(a => args.push('-i', a.file));

      const labels = [];
      const parts = [];
      if (videoSrcItem) {
        parts.push(`[0:a]volume=${videoVol.toFixed(3)}[a0]`);
        labels.push('[a0]');
      }
      fileItems.forEach((a, k) => {
        const inIdx = k + 1;
        const lbl = `[af${inIdx}]`;
        const vol = Math.max(0, Math.min(3, (parseFloat(a.volume) || 70) / 100));
        const pos = Math.max(0, parseTime(a.position) || 0);
        const trim = parseTime(a.trimStart);
        const filters = [];
        if (trim && trim > 0) filters.push(`atrim=${trim}`, 'asetpts=PTS-STARTPTS');
        filters.push(`volume=${vol.toFixed(3)}`);
        if (pos > 0) {
          const ms = Math.round(pos * 1000);
          filters.push(`adelay=${ms}|${ms}`);
        }
        parts.push(`[${inIdx}:a]${filters.join(',')}${lbl}`);
        labels.push(lbl);
      });

      if (!labels.length) {
        // Video audio uklonjen, nema file items - tisina
        parts.push(`anullsrc=r=48000:cl=stereo[aout]`);
        args.splice(1, 0, '-f', 'lavfi'); // dodaj pre prvog -i
      } else if (labels.length === 1) {
        parts.push(`${labels[0]}anull[aout]`);
      } else {
        parts.push(`${labels.join('')}amix=inputs=${labels.length}:duration=first:dropout_transition=0,dynaudnorm=f=200[aout]`);
      }
      const filter = parts.join(';');
      log('Audio filter_complex: ' + filter);

      args.push('-filter_complex', filter,
        '-map', '0:v:0', '-map', '[aout]',
        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
        '-shortest', output);
      await runFfmpeg(args, null, log);
    } else {
      log('Bez audio izmena - kopiram u finalni output');
      fs.copyFileSync(videoForAudio, output);
    }

    send('progress', { stage: 'done', percent: 100, label: '100%' });
    send('done', { output });
    log('GOTOVO: ' + output);
    res.end();
  } catch (e) {
    console.error('[render]', e);
    send('serverError', { message: e.message });
    res.end();
  } finally {
    clearInterval(hb);
    if (tmpDir) { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {} }
  }
});

// Preview file streaming
app.get('/api/preview-file', (req, res) => {
  const f = path.join(BIN, 'preview.mp4');
  if (!fs.existsSync(f)) return res.status(404).end();
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(f);
});

// Local video file streaming (for real-time preview player)
app.get('/api/file', (req, res) => {
  const f = req.query.path;
  if (!f) return res.status(400).end();
  const abs = path.resolve(f);
  if (!fs.existsSync(abs)) return res.status(404).end();
  res.sendFile(abs);
});

const PORT = process.env.PORT || 5173;
app.listen(PORT, () => {
  console.log(`\n  YT Clip Helper -> http://localhost:${PORT}`);
  const m = checkBinaries();
  if (m.length) console.log('  ⚠ Nedostaje:', m.join(', '));
  else console.log('  ✓ binarni fajlovi OK');
  console.log('  Node za yt-dlp JS runtime:', NODE_FOR_YTDLP, '\n');
});
