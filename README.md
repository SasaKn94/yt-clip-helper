# YT Clip Helper

Lokalni alat za skidanje isečaka sa YouTube-a u MP4 (H.264 + AAC) — spremno za Premiere Pro.

## Pokretanje (jedini korak)

**Dupli klik na `start.bat`.**

To je sve. Prvi put će automatski pozvati `setup.bat` koji:

1. Detektuje Node.js — ako nema, skida portable verziju (v20 LTS, ~30 MB) u `bin\node\` (bez admin prava).
2. Skida `yt-dlp.exe` u `bin\`.
3. Skida `ffmpeg.exe` + `ffprobe.exe` u `bin\` (~80 MB zip).
4. Radi `npm install`.

Posle setup-a otvara http://localhost:5173 u browseru.

> **Bitno:** uvek koristi karticu `http://localhost:5173`, NE otvaraj `index.html` duplim klikom — fetch ka `/api/...` ne radi sa `file://` protokola (CORS).

## Output format

- MP4, H.264 (libx264, CRF 18, yuv420p), AAC 192k, `+faststart`
- Frame-accurate sečenje (re-encode), Premiere Pro ga importuje bez problema.
