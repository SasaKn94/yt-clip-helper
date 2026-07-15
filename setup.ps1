#Requires -Version 5.1
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'  # MUCH faster Invoke-WebRequest

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$bin = Join-Path $root 'bin'
$nodeDir = Join-Path $bin 'node'

function Write-Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Write-OK($msg)   { Write-Host "  [OK] $msg" -ForegroundColor Green }
function Write-Skip($msg) { Write-Host "  [=]  $msg" -ForegroundColor DarkGray }
function Write-Warn2($msg){ Write-Host "  [!]  $msg" -ForegroundColor Yellow }
function Write-Err2($msg) { Write-Host "  [X]  $msg" -ForegroundColor Red }

function Download-File($url, $dest, $label) {
    Write-Host "  Skidam $label ..." -ForegroundColor Gray
    Write-Host "    $url" -ForegroundColor DarkGray
    try {
        Invoke-WebRequest -Uri $url -OutFile $dest -UseBasicParsing -TimeoutSec 600
        $size = (Get-Item $dest).Length
        Write-OK "$label preuzet ($([math]::Round($size/1MB,1)) MB)"
    } catch {
        Write-Err2 "Neuspeh: $($_.Exception.Message)"
        throw
    }
}

Write-Host ""
Write-Host "===========================================" -ForegroundColor Cyan
Write-Host "    YT Clip Helper - kompletan setup" -ForegroundColor Cyan
Write-Host "===========================================" -ForegroundColor Cyan

if (-not (Test-Path $bin)) { New-Item -ItemType Directory -Path $bin | Out-Null }

# -------------------- 1. NODE.JS --------------------
Write-Step "1/3  Node.js"

$nodeExe = $null
$portableNode = Join-Path $nodeDir 'node.exe'
$portableNpm  = Join-Path $nodeDir 'npm.cmd'

if (Test-Path $portableNode) {
    $nodeExe = $portableNode
    $ver = & $portableNode --version 2>$null
    Write-Skip "Portable Node vec postoji u bin\node ($ver)"
} else {
    $sysNode = Get-Command node -ErrorAction SilentlyContinue
    if ($sysNode) {
        $ver = & node --version 2>$null
        $major = [int]($ver -replace 'v(\d+)\..*', '$1')
        if ($major -ge 18) {
            Write-Skip "Sistemski Node detektovan ($ver) - koristim njega"
            $nodeExe = $sysNode.Source
        } else {
            Write-Warn2 "Sistemski Node je prestar ($ver), skidam portable v20 LTS"
        }
    }

    if (-not $nodeExe) {
        $nodeVer = 'v20.18.1'
        $arch = if ([Environment]::Is64BitOperatingSystem) { 'x64' } else { 'x86' }
        $nodeZipName = "node-$nodeVer-win-$arch"
        $nodeUrl = "https://nodejs.org/dist/$nodeVer/$nodeZipName.zip"
        $nodeZip = Join-Path $bin "$nodeZipName.zip"

        Download-File $nodeUrl $nodeZip "Node.js $nodeVer ($arch, ~30 MB)"

        Write-Host "  Raspakujem Node ..." -ForegroundColor Gray
        $extractTmp = Join-Path $bin 'node_extract_tmp'
        if (Test-Path $extractTmp) { Remove-Item $extractTmp -Recurse -Force }
        Expand-Archive -Path $nodeZip -DestinationPath $extractTmp -Force

        if (Test-Path $nodeDir) { Remove-Item $nodeDir -Recurse -Force }
        $inner = Get-ChildItem -Path $extractTmp -Directory | Select-Object -First 1
        Move-Item -Path $inner.FullName -Destination $nodeDir
        Remove-Item $extractTmp -Recurse -Force
        Remove-Item $nodeZip -Force

        $nodeExe = $portableNode
        Write-OK "Portable Node instaliran u bin\node"
    }
}

# Resolve npm path
if ($nodeExe -eq $portableNode) {
    $npmCmd = $portableNpm
} else {
    $npmCmd = (Get-Command npm -ErrorAction SilentlyContinue).Source
    if (-not $npmCmd) { throw "npm nije pronadjen, iako Node jeste" }
}

# -------------------- 2. yt-dlp --------------------
Write-Step "2/3  yt-dlp"
$ytdlp = Join-Path $bin 'yt-dlp.exe'
if (Test-Path $ytdlp) {
    Write-Host "  Proveravam update za yt-dlp ..." -ForegroundColor Gray
    try {
        & $ytdlp -U
        Write-OK "yt-dlp je na najnovijoj verziji"
    } catch {
        Write-Warn2 "yt-dlp update nije uspeo: $($_.Exception.Message)"
    }
} else {
    Download-File 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe' $ytdlp 'yt-dlp.exe'
}

# -------------------- 3. ffmpeg --------------------
Write-Step "3/3  ffmpeg"
$ffmpeg = Join-Path $bin 'ffmpeg.exe'
$ffprobe = Join-Path $bin 'ffprobe.exe'
if ((Test-Path $ffmpeg) -and (Test-Path $ffprobe)) {
    Write-Skip "ffmpeg.exe i ffprobe.exe vec postoje"
} else {
    $ffZip = Join-Path $bin 'ffmpeg.zip'
    Download-File 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip' $ffZip 'ffmpeg essentials (~80 MB)'

    Write-Host "  Raspakujem ffmpeg ..." -ForegroundColor Gray
    $ffTmp = Join-Path $bin 'ffmpeg_tmp'
    if (Test-Path $ffTmp) { Remove-Item $ffTmp -Recurse -Force }
    Expand-Archive -Path $ffZip -DestinationPath $ffTmp -Force

    $inner = Get-ChildItem -Path $ffTmp -Directory | Select-Object -First 1
    Copy-Item -Path (Join-Path $inner.FullName 'bin\ffmpeg.exe')  -Destination $ffmpeg  -Force
    Copy-Item -Path (Join-Path $inner.FullName 'bin\ffprobe.exe') -Destination $ffprobe -Force

    Remove-Item $ffTmp -Recurse -Force
    Remove-Item $ffZip -Force
    Write-OK "ffmpeg.exe i ffprobe.exe instalirani"
}

# -------------------- 4. npm install --------------------
Write-Step "3/3  npm install"
$nodeModules = Join-Path $root 'node_modules'
if ((Test-Path $nodeModules) -and (Test-Path (Join-Path $nodeModules 'express'))) {
    Write-Skip "node_modules vec postoji (express prisutan)"
} else {
    Write-Host "  Pokrecem npm install ..." -ForegroundColor Gray
    Push-Location $root
    try {
        & $npmCmd install --no-audit --no-fund --loglevel=error
        if ($LASTEXITCODE -ne 0) { throw "npm install vratio exit $LASTEXITCODE" }
        Write-OK "npm paketi instalirani"
    } finally {
        Pop-Location
    }
}

# -------------------- Summary --------------------
$nodeVer = & $nodeExe --version
Write-Host ""
Write-Host "===========================================" -ForegroundColor Green
Write-Host "    SVE SPREMNO" -ForegroundColor Green
Write-Host "===========================================" -ForegroundColor Green
Write-Host "  Node:   $nodeVer  ($nodeExe)" -ForegroundColor Gray
Write-Host "  yt-dlp: $ytdlp" -ForegroundColor Gray
Write-Host "  ffmpeg: $ffmpeg" -ForegroundColor Gray
Write-Host ""
Write-Host "  Sledece: dupli klik na start.bat" -ForegroundColor White
Write-Host ""
