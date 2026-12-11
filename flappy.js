var cvs = document.querySelector('#mycanvas');
var ctx = cvs.getContext('2d');

var GAME_WIDTH = 320;
var GAME_HEIGHT = 480;
var renderScale = Math.min(Math.max(window.devicePixelRatio || 1, 2), 4);


var degree = Math.PI / 180;
var animClock = 0;

function resizeCanvas() {
  var wrapper = document.getElementById('game-wrapper');
  if (!wrapper) return;
  renderScale = Math.min(Math.max(window.devicePixelRatio || 1, 2), 4);
  cvs.width = GAME_WIDTH * renderScale;
  cvs.height = GAME_HEIGHT * renderScale;
  ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
  var w = wrapper.clientWidth;
  var h = wrapper.clientHeight;
  var s = Math.min(w / GAME_WIDTH, h / GAME_HEIGHT);
  cvs.style.width = (GAME_WIDTH * s) + 'px';
  cvs.style.height = (GAME_HEIGHT * s) + 'px';
  cvs.style.position = 'absolute';
  cvs.style.top = '0';
  cvs.style.left = '0';
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

var sprite = new Image();
sprite.src = "./images/sprite.png";

var faceImg = new Image();
faceImg.src = "./images/face.png";

var aswinFaceImg = new Image();
aswinFaceImg.src = "./images/aswin_face.png";
// Tight opaque bounding box of aswin_face.png (641x809) so head is centered & crisp
var ASWIN_CROP = { x: 161, y: 52, w: 456, h: 609 };

var armaanFaceImg = new Image();
armaanFaceImg.src = "./images/armaan.png";
// Tight opaque bounding box of armaan.png (597x868) so head is centered & crisp
var ARMAAN_CROP = { x: 16, y: 26, w: 571, h: 821 };
var armaanTonedCanvas = null;

function buildArmaanTonedCanvas() {
  if (!armaanFaceImg.complete || armaanFaceImg.naturalWidth <= 0) return null;
  var outH = 208;
  var outW = Math.round(outH * (ARMAAN_CROP.w / ARMAAN_CROP.h));
  var off = document.createElement('canvas');
  off.width = outW;
  off.height = outH;
  var octx = off.getContext('2d');
  if (!octx) return null;

  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(
    armaanFaceImg,
    ARMAAN_CROP.x, ARMAAN_CROP.y, ARMAAN_CROP.w, ARMAAN_CROP.h,
    0, 0, outW, outH
  );

  // Warm crimson-gold vault color grade + white cutout de-fringe (runs once on load)
  try {
    var imgData = octx.getImageData(0, 0, outW, outH);
    var d = imgData.data;
    for (var i = 0; i < d.length; i += 4) {
      var a = d[i + 3];
      if (a === 0) continue;
      var r = d[i];
      var g = d[i + 1];
      var b = d[i + 2];

      // Remove bright cutout matte fringe around hair/jaw against dark vault sky
      if (a < 235) {
        var matte = (235 - a) / 235;
        r = Math.max(0, r - matte * 75);
        g = Math.max(0, g - matte * 85);
        b = Math.max(0, b - matte * 90);
        a = Math.round(a * (0.65 + 0.35 * (a / 235)));
      }

      // Subtle warm golden-amber exposure & contrast adjustment for dark vault lighting
      var tr = ((r - 128) * 1.09 + 122) * 0.96 + 8;
      var tg = ((g - 128) * 1.07 + 118) * 0.90 + 2;
      var tb = ((b - 128) * 1.05 + 114) * 0.80 + 3;

      // Gentle lower-face crimson ambient bounce
      var py = ((i >> 2) / outW) / outH;
      if (py > 0.55) {
        var bounce = ((py - 0.55) / 0.45) * 0.14;
        tr = tr * (1 - bounce) + 150 * bounce;
        tg = tg * (1 - bounce) + 28 * bounce;
        tb = tb * (1 - bounce) + 46 * bounce;
      }

      d[i] = tr < 0 ? 0 : (tr > 255 ? 255 : tr);
      d[i + 1] = tg < 0 ? 0 : (tg > 255 ? 255 : tg);
      d[i + 2] = tb < 0 ? 0 : (tb > 255 ? 255 : tb);
      d[i + 3] = a;
    }
    octx.putImageData(imgData, 0, 0);
  } catch (e) {
    // Fallback for file:// origins where pixel reads are restricted: warm source-atop tint
    octx.globalCompositeOperation = 'source-atop';
    var tintGrad = octx.createLinearGradient(0, 0, 0, outH);
    tintGrad.addColorStop(0, 'rgba(217, 119, 6, 0.14)');
    tintGrad.addColorStop(1, 'rgba(127, 29, 29, 0.22)');
    octx.fillStyle = tintGrad;
    octx.fillRect(0, 0, outW, outH);
    octx.globalCompositeOperation = 'source-over';
  }

  return off;
}

armaanFaceImg.onload = function () {
  armaanTonedCanvas = buildArmaanTonedCanvas();
};

// ============================================================================
// Self-Healing HTMLAudio Sound Manager (immune to mobile app-switch audio loss)
// ============================================================================
var Sound = (function () {
  var AudioCtx = window.AudioContext || window.webkitAudioContext;
  var synthCtx = null;
  var players = {};
  var muted = localStorage.getItem('fb_muted') === '1';
  var needsRecovery = false;

  var files = {
    score: 'audios/score.wav',
    flap: 'audios/flap.wav',
    hit: 'audios/hit.wav',
    die: 'audios/die.wav',
    start: 'audios/start.wav',
    aswin_flap: 'audios/aswin_flap.wav',
    aswin_hit: 'audios/aswin_hit.wav',
    armaan_flap: 'audios/armaan_flap.wav',
    armaan_hit: 'audios/armaan_hit.wav'
  };

  function createAudio(name) {
    var a = new Audio();
    a.src = files[name];
    a.preload = 'auto';
    a.setAttribute('playsinline', '');
    return a;
  }

  Object.keys(files).forEach(function (name) {
    players[name] = createAudio(name);
  });

  function recoverAudioElements() {
    needsRecovery = false;
    Object.keys(files).forEach(function (name) {
      var el = players[name];
      if (!el || el.error || el.readyState === 0) {
        players[name] = createAudio(name);
        try { players[name].load(); } catch (e) { }
      }
    });
    if (synthCtx && synthCtx.state !== 'running') {
      try { synthCtx.close(); } catch (e) { }
      synthCtx = null;
    }
  }

  function unlock() {
    if (needsRecovery) recoverAudioElements();
    if (AudioCtx && !synthCtx) {
      try { synthCtx = new AudioCtx(); } catch (e) { synthCtx = null; }
    }
    if (synthCtx && synthCtx.state === 'suspended') {
      synthCtx.resume().catch(function () { });
    }
  }

  function isPlaying(name) {
    var el = players[name];
    return !!(el && !el.paused && !el.ended && el.readyState > 0 && !el.error);
  }

  function play(name, options) {
    if (muted || !files[name]) return;
    if (needsRecovery) recoverAudioElements();

    var opts = options || {};
    var interrupt = opts.interrupt !== false;
    var el = players[name];

    if (!el || el.error) {
      el = createAudio(name);
      players[name] = el;
    }

    if (!interrupt && isPlaying(name)) return;

    // Only seek if metadata is loaded; never let InvalidStateError abort play()
    if (interrupt && el.readyState > 0) {
      try { el.currentTime = 0; } catch (e) { }
    }

    try {
      var promise = el.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch(function () {
          // If OS reclaimed the media pipeline after app switch, recreate and retry immediately
          var fresh = createAudio(name);
          players[name] = fresh;
          try {
            var retry = fresh.play();
            if (retry && typeof retry.catch === 'function') retry.catch(function () { });
          } catch (e2) { }
        });
      }
    } catch (e) {
      var fresh = createAudio(name);
      players[name] = fresh;
      try {
        var retry = fresh.play();
        if (retry && typeof retry.catch === 'function') retry.catch(function () { });
      } catch (e2) { }
    }
  }

  function playTone(freqStart, freqEnd, duration, type, volume) {
    if (muted || !AudioCtx) return;
    try {
      if (!synthCtx || synthCtx.state === 'closed' || synthCtx.state === 'interrupted') {
        if (synthCtx) {
          try { synthCtx.close(); } catch (e) { }
        }
        synthCtx = new AudioCtx();
      }
      if (synthCtx.state === 'suspended') {
        synthCtx.resume().catch(function () { });
      }
      if (synthCtx.state !== 'running') return;
      var now = synthCtx.currentTime;
      var osc = synthCtx.createOscillator();
      var gain = synthCtx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freqStart, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(freqEnd, 40), now + duration);
      gain.gain.setValueAtTime(volume || 0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(synthCtx.destination);
      osc.start(now);
      osc.stop(now + duration);
    } catch (e) { }
  }

  function stop(name) {
    var el = players[name];
    if (el && !el.paused) {
      try { el.pause(); } catch (e) { }
    }
    if (el && el.readyState > 0) {
      try { el.currentTime = 0; } catch (e) { }
    }
  }

  function stopAll() {
    Object.keys(files).forEach(stop);
  }

  function setMuted(val) {
    muted = !!val;
    if (muted) stopAll();
    localStorage.setItem('fb_muted', muted ? '1' : '0');
  }

  // Flag recovery on app switch without killing music while playing
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      needsRecovery = true;
    } else {
      needsRecovery = true;
    }
  });
  window.addEventListener('pageshow', function () {
    needsRecovery = true;
  });

  return {
    unlock: unlock,
    play: play,
    stop: stop,
    stopAll: stopAll,
    playTone: playTone,
    isMuted: function () { return muted; },
    setMuted: setMuted
  };
})();

// ============================================================================
// Game State, Mode & Config
// ============================================================================
var state = {
  current: 0,
  getReady: 0,
  game: 1,
  over: 2
};

var savedMode = localStorage.getItem('fb_mode');
var gameMode = (savedMode === 'chaos' || savedMode === 'vedivepp' || savedMode === 'aura') ? savedMode : 'classic';
window.getGameMode = function () { return gameMode; };
function getModeLabel(mode) {
  if (mode === 'chaos') return 'Chaos+';
  if (mode === 'vedivepp') return 'Vedivepp';
  if (mode === 'aura') return 'Aura';
  return 'Classic';
}
var gameOverAt = 0;
var GAME_OVER_COOLDOWN_MS = 550;

var gameConfig = {
  gravity: 0.12,
  jump: 4.4,
  pipeDx: 1.38,
  gap: 162,
  pipeTopMin: -225,
  pipeTopMax: -155,
  spawnInterval: 132
};

// Juice / FX state
var fx = {
  flashAlpha: 0,
  shakeTime: 0,
  shakeMag: 0,
  scorePop: 0,
  slowMoTimer: 0,
  slowMoDuration: 240,
  particles: [],
  popups: []
};

var perfectStreak = 0;
var gameOverQuip = '';

var QUIPS_BAD = [
  'Ayyo',
  'Ippo engane irikan',
  'Moonjiyalle',
  'Enthuvade ith',
  'Nalla asal moonjal',
  'Nee 3g'
];
var QUIPS_GOOD = [
  'Vishayam',
  'Seen thanne',
  'Nee kollaalo',
  'Ohhh scnn',
  'Nee oru killadi thanne'
];
var PERFECT_CALLOUTS = ['CLEAN!', 'SHEESH!', 'PRO!', 'GODLIKE!'];
var MILITARY_CALLOUTS = ['DIRECT HIT!', 'COMMANDO!', 'SNIPER!', 'VEDIVEPP!'];
var AURA_CALLOUTS = ['+1000 AURA!', 'BELLA CIAO!', 'VAULT CLEAN!', 'PURE AURA!'];

function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function spawnParticles(x, y, count, color, speed, size) {
  for (var i = 0; i < count; i++) {
    var angle = Math.random() * Math.PI * 2;
    var mag = (0.4 + Math.random() * 0.9) * (speed || 2);
    fx.particles.push({
      x: x,
      y: y,
      vx: Math.cos(angle) * mag,
      vy: Math.sin(angle) * mag,
      life: 1,
      decay: 0.025 + Math.random() * 0.025,
      color: color || '#fff',
      size: size || (2 + Math.random() * 2.5),
      shape: 'dot',
      rot: 0,
      vrot: 0
    });
  }
}

function spawnMoneyParticles(x, y, count, speed) {
  for (var i = 0; i < count; i++) {
    var angle = Math.random() * Math.PI * 2;
    var mag = (0.45 + Math.random() * 0.95) * (speed || 2);
    var isBill = Math.random() < 0.58;
    fx.particles.push({
      x: x,
      y: y,
      vx: Math.cos(angle) * mag,
      vy: Math.sin(angle) * mag - 0.35,
      life: 1,
      decay: isBill ? (0.018 + Math.random() * 0.016) : (0.022 + Math.random() * 0.02),
      color: isBill ? (Math.random() < 0.5 ? '#22c55e' : '#16a34a') : (Math.random() < 0.5 ? '#facc15' : '#fde047'),
      size: isBill ? (3.5 + Math.random() * 1.5) : (2.6 + Math.random() * 1.2),
      shape: isBill ? 'bill' : 'coin',
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.24
    });
  }
}

function spawnPopup(x, y, text, color) {
  fx.popups.push({
    x: x,
    y: y,
    vy: -0.9,
    text: text,
    color: color || '#fde047',
    life: 1
  });
}

function triggerShake(duration, magnitude) {
  fx.shakeTime = Math.max(fx.shakeTime, duration);
  fx.shakeMag = Math.max(fx.shakeMag, magnitude);
}

function showStatusToast(msg, sub) {
  var statusEl = document.getElementById('game-status');
  if (!statusEl) return;
  var textEl = statusEl.querySelector('.status-text');
  var subEl = statusEl.querySelector('.status-sub');
  if (textEl) textEl.textContent = msg || '';
  if (subEl) subEl.textContent = sub || '';
  statusEl.classList.add('active');
  clearTimeout(showStatusToast._timer);
  showStatusToast._timer = setTimeout(function () {
    statusEl.classList.remove('active');
  }, 3200);
}

// ============================================================================
// Medals
// ============================================================================
var medals = {
  bronze: { label: 'Bronze', color: '#cd7f32', sprite: null },
  silver: { label: 'Silver', color: '#c0c0c0', sprite: { sX: 295, sY: 100, w: 42, h: 42 } },
  gold: { label: 'Gold', color: '#d4af37', sprite: { sX: 340, sY: 140, w: 42, h: 42 } },
  platinum: { label: 'Platinum', color: '#e5e4e2', sprite: null }
};

function getBadgeScoreThreshold(val) {
  if (val >= 50) return medals.platinum;
  if (val >= 30) return medals.gold;
  if (val >= 15) return medals.silver;
  if (val >= 5) return medals.bronze;
  return null;
}

function drawBadge(ctx, medal, cx, cy, size) {
  if (!medal) return;
  if (medal.sprite) {
    ctx.drawImage(sprite, medal.sprite.sX, medal.sprite.sY, medal.sprite.w, medal.sprite.h, cx - size / 2, cy - size / 2, size, size);
  } else {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = medal.color;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2 - 6, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(medal.label[0], cx, cy);
    ctx.restore();
  }
}

// ============================================================================
// Mode, Share & Mute UI Wiring
// ============================================================================
var modeBtn = document.getElementById('mode-toggle');
var muteBtn = document.getElementById('mute-toggle');
var shareBtn = document.getElementById('share-btn');
var controlsHint = document.getElementById('controls-hint');

function syncHUD() {
  if (modeBtn) {
    modeBtn.textContent = getModeLabel(gameMode);
    modeBtn.classList.toggle('chaos', gameMode === 'chaos');
    modeBtn.classList.toggle('vedivepp', gameMode === 'vedivepp');
    modeBtn.classList.toggle('aura', gameMode === 'aura');
  }
  if (muteBtn) {
    muteBtn.textContent = Sound.isMuted() ? '🔇' : '🔊';
  }
  if (shareBtn) {
    shareBtn.classList.toggle('visible', state.current === state.over);
  }
  if (controlsHint) {
    if (state.current === state.getReady) {
      if (gameMode === 'chaos') {
        controlsHint.textContent = 'Chaos+: Moving pipes & power-ups! Tap to start';
      } else if (gameMode === 'vedivepp') {
        controlsHint.textContent = 'Vedivepp: Military Ops! Tap to deploy';
      } else if (gameMode === 'aura') {
        controlsHint.textContent = 'Aura: Vault Heist! Grab cash & tap to breach';
      } else {
        controlsHint.textContent = 'Tap anywhere or press Space to flap';
      }
    } else if (state.current === state.over) {
      if (gameMode === 'vedivepp') {
        controlsHint.textContent = 'Tap anywhere to redeploy';
      } else if (gameMode === 'aura') {
        controlsHint.textContent = 'Tap anywhere to run it back';
      } else {
        controlsHint.textContent = 'Tap anywhere to play again';
      }
    } else {
      controlsHint.textContent = '';
    }
  }
}

function resetRun() {
  Sound.stop('armaan_hit');
  Sound.stop('armaan_flap');
  Sound.stop('aswin_hit');
  Sound.stop('aswin_flap');
  bird.y = 150;
  bird.speed = 0;
  bird.rotation = 0;
  bird.scaleX = 1;
  bird.scaleY = 1;
  bird.hasShield = false;
  bird.invulnTimer = 0;
  pipes.position = [];
  pipes.spawnTimer = 0;
  pipes.spawnCount = 0;
  powerups.items = [];
  auraLoot.items = [];
  fx.slowMoTimer = 0;
  fx.particles = [];
  fx.popups = [];
  fx.scorePop = 0;
  perfectStreak = 0;
  gameOverQuip = '';
  score.value = 0;
  score.isNewBest = false;
  score.pbAnnounced = false;
  score.finishedRunCalled = false;
  score.best = score.readBest();
  state.current = state.getReady;
  syncHUD();
}

if (modeBtn) {
  modeBtn.addEventListener('click', function () {
    Sound.unlock();
    var order = ['classic', 'chaos', 'vedivepp', 'aura'];
    var nextIdx = (order.indexOf(gameMode) + 1) % order.length;
    gameMode = order[nextIdx];
    localStorage.setItem('fb_mode', gameMode);
    if (gameMode === 'vedivepp') {
      Sound.playTone(260, 520, 0.14, 'square', 0.1);
    } else if (gameMode === 'aura') {
      Sound.playTone(587, 880, 0.1, 'triangle', 0.12);
      setTimeout(function () { Sound.playTone(880, 1175, 0.14, 'sine', 0.11); }, 65);
    } else {
      Sound.playTone(gameMode === 'chaos' ? 520 : 380, gameMode === 'chaos' ? 780 : 300, 0.12, 'triangle', 0.12);
    }
    resetRun();
  });
}

if (muteBtn) {
  muteBtn.addEventListener('click', function () {
    Sound.setMuted(!Sound.isMuted());
    if (!Sound.isMuted()) Sound.unlock();
    syncHUD();
  });
}

if (shareBtn) {
  shareBtn.addEventListener('click', function () {
    var modeLabel = getModeLabel(gameMode);
    var text = 'I scored ' + score.value + ' in Kathikalle Umma Flappy (' + modeLabel + ' mode)! Best: ' + score.best + '. Beat my score!';
    if (navigator.share) {
      navigator.share({ title: document.title, text: text, url: window.location.href }).catch(function () { });
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text + ' ' + window.location.href)
        .then(function () { showStatusToast('Score copied!', 'Paste it to challenge your friends'); })
        .catch(function () { showStatusToast('Share unavailable', text); });
    } else {
      showStatusToast('Your score: ' + score.value, modeLabel + ' Best: ' + score.best);
    }
  });
}

// ============================================================================
// Input Handling
// ============================================================================
function clickHandler() {
  Sound.unlock();
  switch (state.current) {
    case state.getReady:
      Sound.play('start', { interrupt: false });
      state.current = state.game;
      bird.flap(true);
      syncHUD();
      break;
    case state.game:
      bird.flap(false);
      break;
    default:
      if (performance.now() - gameOverAt < GAME_OVER_COOLDOWN_MS) return;
      resetRun();
      break;
  }
}

document.addEventListener('keydown', function (e) {
  if (e.repeat) return;
  if (document.getElementById('lb-overlay')?.classList.contains('active')) return;
  if (e.target && e.target.matches('input, textarea, select, button, [contenteditable="true"]')) return;
  if (e.which === 32 || e.key === ' ' || e.code === 'Space') {
    e.preventDefault();
    clickHandler();
  }
});

document.getElementById('game-wrapper').addEventListener('pointerdown', function (e) {
  if (e.target.closest('#lb-overlay, button, input, select, textarea')) return;
  e.preventDefault();
  clickHandler();
});

// ============================================================================
// World Layers (Parallax BG, FG, Screens)
// ============================================================================
function drawMilitaryBackground(scrollX) {
  // Distant hazy tactical mountains & watchtower silhouettes (parallax)
  var span = 240;
  var ox = scrollX % span;
  if (ox > 0) ox -= span;

  // Far mountain ridge
  ctx.fillStyle = '#334029';
  for (var x = ox; x < GAME_WIDTH + span; x += span) {
    ctx.beginPath();
    ctx.moveTo(x, GAME_HEIGHT - fg.h);
    ctx.lineTo(x + 40, GAME_HEIGHT - fg.h - 95);
    ctx.lineTo(x + 95, GAME_HEIGHT - fg.h - 55);
    ctx.lineTo(x + 150, GAME_HEIGHT - fg.h - 115);
    ctx.lineTo(x + 210, GAME_HEIGHT - fg.h - 65);
    ctx.lineTo(x + span, GAME_HEIGHT - fg.h);
    ctx.closePath();
    ctx.fill();
  }

  // Midground bunker & radar watchtower silhouettes
  ctx.fillStyle = '#25301d';
  for (var x2 = ox * 1.4; x2 < GAME_WIDTH + span; x2 += span) {
    var baseY = GAME_HEIGHT - fg.h;
    // Low bunker dome
    ctx.fillRect(x2 + 24, baseY - 26, 54, 26);
    ctx.fillRect(x2 + 34, baseY - 34, 34, 8);
    // Watchtower
    ctx.fillRect(x2 + 165, baseY - 68, 6, 68);
    ctx.fillRect(x2 + 183, baseY - 68, 6, 68);
    ctx.fillRect(x2 + 160, baseY - 82, 34, 16);
    ctx.fillStyle = '#eab308';
    ctx.fillRect(x2 + 168, baseY - 76, 18, 4);
    ctx.fillStyle = '#25301d';
    // Radar dish mast
    ctx.fillRect(x2 + 175, baseY - 94, 3, 12);
    ctx.beginPath();
    ctx.arc(x2 + 176, baseY - 96, 6, Math.PI * 0.2, Math.PI * 1.2);
    ctx.strokeStyle = '#657a49';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Subtle drifting tactical smoke clouds
  ctx.fillStyle = 'rgba(214, 211, 185, 0.14)';
  for (var c = 0; c < 4; c++) {
    var cx = ((ox * 0.6 + c * 95) % (GAME_WIDTH + 90) + (GAME_WIDTH + 90)) % (GAME_WIDTH + 90) - 45;
    var cy = 65 + (c % 2) * 34;
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.arc(cx + 18, cy - 6, 16, 0, Math.PI * 2);
    ctx.arc(cx + 34, cy + 2, 18, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawMilitaryGround(scrollX) {
  var gy = GAME_HEIGHT - fg.h;
  // Olive-drab top turf strip
  ctx.fillStyle = '#4b5a28';
  ctx.fillRect(0, gy, GAME_WIDTH, 14);
  // Dark steel / sandbag trim line
  ctx.fillStyle = '#232b16';
  ctx.fillRect(0, gy, GAME_WIDTH, 3);
  ctx.fillRect(0, gy + 13, GAME_WIDTH, 3);

  // Military hazard chevron / sandbag pattern scrolling along top lip
  var tileW = 28;
  var offset = scrollX % tileW;
  if (offset > 0) offset -= tileW;
  for (var sx = offset; sx < GAME_WIDTH + tileW; sx += tileW) {
    ctx.fillStyle = '#6b7b3e';
    ctx.fillRect(sx + 2, gy + 4, 16, 7);
    ctx.fillStyle = '#36421d';
    ctx.fillRect(sx + 20, gy + 4, 6, 7);
  }

  // Mud / tactical earth base
  ctx.fillStyle = '#3b3326';
  ctx.fillRect(0, gy + 16, GAME_WIDTH, fg.h - 16);

  // Tank-tread / camo dirt stripes scrolling
  ctx.fillStyle = '#2e271d';
  for (var tx = offset; tx < GAME_WIDTH + tileW; tx += tileW) {
    ctx.fillRect(tx + 4, gy + 26, 14, 6);
    ctx.fillRect(tx + 12, gy + 46, 16, 7);
    ctx.fillRect(tx + 2, gy + 72, 18, 6);
    ctx.fillRect(tx + 14, gy + 94, 12, 6);
  }
}

function drawAuraBackground(scrollX) {
  var baseY = GAME_HEIGHT - fg.h;
  var span = 260;
  var ox = scrollX % span;
  if (ox > 0) ox -= span;

  // Sweeping crimson & warm-gold vault security spotlight beams
  ctx.save();
  var sweep1 = Math.sin(animClock * 0.016) * 58;
  var sweep2 = Math.cos(animClock * 0.013) * 64;
  var beamGrad1 = ctx.createLinearGradient(40, baseY, 120 + sweep1, 0);
  beamGrad1.addColorStop(0, 'rgba(220, 38, 38, 0.18)');
  beamGrad1.addColorStop(1, 'rgba(220, 38, 38, 0)');
  ctx.fillStyle = beamGrad1;
  ctx.beginPath();
  ctx.moveTo(26, baseY);
  ctx.lineTo(54, baseY);
  ctx.lineTo(155 + sweep1, 0);
  ctx.lineTo(80 + sweep1, 0);
  ctx.closePath();
  ctx.fill();

  var beamGrad2 = ctx.createLinearGradient(GAME_WIDTH - 40, baseY, GAME_WIDTH - 115 + sweep2, 0);
  beamGrad2.addColorStop(0, 'rgba(250, 204, 21, 0.12)');
  beamGrad2.addColorStop(1, 'rgba(250, 204, 21, 0)');
  ctx.fillStyle = beamGrad2;
  ctx.beginPath();
  ctx.moveTo(GAME_WIDTH - 52, baseY);
  ctx.lineTo(GAME_WIDTH - 24, baseY);
  ctx.lineTo(GAME_WIDTH - 75 + sweep2, 0);
  ctx.lineTo(GAME_WIDTH - 155 + sweep2, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Far Royal Mint / Bank of Spain neoclassical silhouette & vaulted dome
  for (var x = ox; x < GAME_WIDTH + span; x += span) {
    // Bank facade base
    ctx.fillStyle = '#240b14';
    ctx.fillRect(x + 12, baseY - 108, 126, 108);

    // Classical triangular pediment roof
    ctx.beginPath();
    ctx.moveTo(x + 4, baseY - 108);
    ctx.lineTo(x + 75, baseY - 142);
    ctx.lineTo(x + 146, baseY - 108);
    ctx.closePath();
    ctx.fillStyle = '#2e0f1a';
    ctx.fill();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Neoclassical columns with warm gold-lit windows behind
    for (var col = 0; col < 5; col++) {
      var cx = x + 22 + col * 24;
      ctx.fillStyle = 'rgba(250, 204, 21, 0.14)';
      ctx.fillRect(cx + 9, baseY - 94, 11, 20);
      ctx.fillRect(cx + 9, baseY - 62, 11, 22);
      ctx.fillStyle = '#381220';
      ctx.fillRect(cx, baseY - 106, 8, 106);
    }

    // Giant circular armored Bank Vault Door silhouette
    var vx = x + 202;
    var vy = baseY - 66;
    ctx.save();
    ctx.beginPath();
    ctx.arc(vx, vy, 44, 0, Math.PI * 2);
    ctx.fillStyle = '#1b0b12';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.28)';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(vx, vy, 31, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(220, 38, 38, 0.32)';
    ctx.stroke();

    // Vault spoked locking wheel
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.34)';
    ctx.lineWidth = 2;
    for (var sp = 0; sp < 6; sp++) {
      var ang = (sp * Math.PI) / 3 + animClock * 0.004;
      ctx.beginPath();
      ctx.moveTo(vx, vy);
      ctx.lineTo(vx + Math.cos(ang) * 20, vy + Math.sin(ang) * 20);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(vx, vy, 6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(250, 204, 21, 0.45)';
    ctx.fill();
    ctx.restore();
  }

  // Drifting translucent heist banknotes & golden dust motes in upper vault air
  ctx.save();
  for (var b = 0; b < 6; b++) {
    var bx = ((ox * 0.75 + b * 62) % (GAME_WIDTH + 60) + (GAME_WIDTH + 60)) % (GAME_WIDTH + 60) - 30;
    var by = 48 + ((b * 43) % 130) + Math.sin(animClock * 0.03 + b * 1.4) * 6;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(Math.sin(animClock * 0.025 + b) * 0.45);
    ctx.fillStyle = b % 2 === 0 ? 'rgba(34, 197, 94, 0.16)' : 'rgba(250, 204, 21, 0.14)';
    ctx.fillRect(-7, -3.5, 14, 7);
    ctx.fillStyle = 'rgba(254, 240, 138, 0.18)';
    ctx.fillRect(-2, -3.5, 4, 7);
    ctx.restore();
  }
  ctx.restore();
}

function drawAuraGround(scrollX) {
  var gy = GAME_HEIGHT - fg.h;
  // Brushed metallic gold vault floor trim + crimson heist carpet border
  ctx.fillStyle = '#92400e';
  ctx.fillRect(0, gy, GAME_WIDTH, 18);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, gy, GAME_WIDTH, 2.5);
  ctx.fillStyle = '#7f1d1d';
  ctx.fillRect(0, gy + 16, GAME_WIDTH, 5);
  ctx.fillStyle = '#450a0a';
  ctx.fillRect(0, gy + 21, GAME_WIDTH, 2);

  // Scrolling loot ledge: gleaming gold bullion bars & banded green cash bundles
  var tileW = 36;
  var offset = scrollX % tileW;
  if (offset > 0) offset -= tileW;
  for (var sx = offset; sx < GAME_WIDTH + tileW; sx += tileW) {
    // Stacked gold bullion bar
    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    ctx.moveTo(sx + 3, gy + 14);
    ctx.lineTo(sx + 6, gy + 5);
    ctx.lineTo(sx + 16, gy + 5);
    ctx.lineTo(sx + 19, gy + 14);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(sx + 7, gy + 6, 8, 2);

    // Banded green cash bundle
    ctx.fillStyle = '#15803d';
    ctx.fillRect(sx + 21, gy + 6, 12, 8);
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(sx + 21, gy + 6, 12, 3);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(sx + 25.5, gy + 6, 3, 8);
  }

  // Polished dark obsidian vault marble floor
  var floorGrad = ctx.createLinearGradient(0, gy + 23, 0, GAME_HEIGHT);
  floorGrad.addColorStop(0, '#1a0c14');
  floorGrad.addColorStop(1, '#0b060a');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, gy + 23, GAME_WIDTH, fg.h - 23);

  // Subtle scrolling marble grid & diagonal golden glint streaks
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.1)';
  ctx.lineWidth = 1;
  for (var tx = offset; tx < GAME_WIDTH + tileW; tx += tileW) {
    ctx.beginPath();
    ctx.moveTo(tx + 8, gy + 24);
    ctx.lineTo(tx - 14, GAME_HEIGHT);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(220, 38, 38, 0.14)';
  ctx.fillRect(0, gy + 44, GAME_WIDTH, 2);
  ctx.fillStyle = 'rgba(250, 204, 21, 0.08)';
  ctx.fillRect(0, gy + 76, GAME_WIDTH, 2);
}

var bg = {
  sX: 0,
  sY: 0,
  w: 275,
  h: 226,
  x: 0,
  y: GAME_HEIGHT - 226,
  draw: function () {
    if (gameMode === 'vedivepp') {
      drawMilitaryBackground(this.x);
      return;
    }
    if (gameMode === 'aura') {
      drawAuraBackground(this.x);
      return;
    }
    ctx.drawImage(sprite, this.sX, this.sY, this.w, this.h, this.x, this.y, this.w, this.h);
    ctx.drawImage(sprite, this.sX, this.sY, this.w, this.h, this.x + this.w, this.y, this.w, this.h);
    ctx.drawImage(sprite, this.sX, this.sY, this.w, this.h, this.x + this.w * 2, this.y, this.w, this.h);
  },
  update: function (step, worldSpeed) {
    if (state.current === state.game) {
      this.x -= worldSpeed * 0.25 * step;
      if (this.x <= -this.w) this.x += this.w;
    }
  }
};

var fg = {
  sX: 276,
  sY: 0,
  w: 224,
  h: 112,
  x: 0,
  y: GAME_HEIGHT - 112,
  draw: function () {
    if (gameMode === 'vedivepp') {
      drawMilitaryGround(this.x);
      return;
    }
    if (gameMode === 'aura') {
      drawAuraGround(this.x);
      return;
    }
    ctx.drawImage(sprite, this.sX, this.sY, this.w, this.h, this.x, this.y, this.w, this.h);
    ctx.drawImage(sprite, this.sX, this.sY, this.w, this.h, this.x + this.w, this.y, this.w, this.h);
  },
  update: function (step, worldSpeed) {
    if (state.current === state.game) {
      this.x = (this.x - worldSpeed * step) % (this.w / 2);
    }
  }
};

var getReady = {
  sX: 0,
  sY: 228,
  w: 173,
  h: 152,
  x: GAME_WIDTH / 2 - 173 / 2,
  y: 80,
  draw: function () {
    if (state.current === state.getReady) {
      ctx.drawImage(sprite, this.sX, this.sY, this.w, this.h, this.x, this.y, this.w, this.h);
    }
  }
};

var gameOver = {
  sX: 175,
  sY: 228,
  w: 225,
  h: 202,
  x: GAME_WIDTH / 2 - 225 / 2,
  y: 90,
  draw: function () {
    if (state.current === state.over) {
      ctx.drawImage(sprite, this.sX, this.sY, this.w, this.h, this.x, this.y, this.w, this.h);
    }
  }
};

// ============================================================================
// Run Completion & Personal-Best-Only Leaderboard Submission
// ============================================================================
function triggerGameOver(hitPipe) {
  if (state.current === state.over) return;
  state.current = state.over;
  gameOverAt = performance.now();
  fx.flashAlpha = 0.75;
  triggerShake(14, 5);
  if (gameMode === 'aura') {
    spawnMoneyParticles(bird.x, bird.y, 16, 2.8);
    spawnParticles(bird.x, bird.y, 8, '#ef4444', 2.4, 2.6);
  } else {
    spawnParticles(bird.x, bird.y, 12, gameMode === 'vedivepp' ? '#f97316' : '#fde047', 2.6, 3);
  }
  // Stop any playing flap audio before playing the mode's corresponding hit audio
  Sound.stop('flap');
  Sound.stop('aswin_flap');
  Sound.stop('armaan_flap');
  if (gameMode === 'vedivepp') {
    Sound.play('aswin_hit');
  } else if (gameMode === 'aura') {
    Sound.play('armaan_hit');
  } else {
    Sound.play(hitPipe ? 'hit' : 'die');
  }
  finishRun(score.value);
  syncHUD();
}

function finishRun(finalScore) {
  if (score.finishedRunCalled) return;
  score.finishedRunCalled = true;

  var previousBest = score.readBest();
  var isNewPB = finalScore > previousBest && finalScore > 0;
  score.isNewBest = isNewPB;
  if (isNewPB) {
    score.best = finalScore;
    score.writeBest(finalScore);
    Sound.playTone(523, 1046, 0.28, 'triangle', 0.14);
  } else {
    score.best = previousBest;
  }

  if (isNewPB) {
    gameOverQuip = 'NEW PB! ' + pickRandom(QUIPS_GOOD);
  } else if (finalScore < 5) {
    gameOverQuip = pickRandom(QUIPS_BAD);
  } else {
    gameOverQuip = pickRandom(QUIPS_GOOD);
  }

  // Submit Personal Bests (> 0) to the active mode's leaderboard (Classic, Chaos+, or Vedivepp)
  if (!isNewPB) {
    return;
  }

  var runId = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (char) {
      var value = Math.random() * 16 | 0;
      return (char === 'x' ? value : (value & 3 | 8)).toString(16);
    });
  localStorage.setItem("lb_last_run_id", runId);

  if (window.Leaderboard && typeof window.Leaderboard.submitRun === 'function') {
    var modeLabel = getModeLabel(gameMode);
    window.Leaderboard.submitRun(finalScore, runId, gameMode).then(function (res) {
      var msg = 'New ' + modeLabel + ' PB submitted!';
      var sub = '';
      if (res && res.duplicate) {
        msg = modeLabel + ' PB saved (duplicate prevented)';
      } else if (res && res.success) {
        msg = 'New ' + modeLabel + ' Personal Best submitted!';
      } else if (res && res.offline) {
        msg = 'Offline - PB saved for retry';
        sub = 'Will sync when back online';
      } else if (res && res.error) {
        msg = 'PB submission failed';
        sub = res.error;
      } else {
        msg = 'Not submitted';
      }
      showStatusToast(msg, sub);
    }).catch(function (e) {
      console.warn('Submission error:', e);
    });
  }
}

// ============================================================================
// Bird (Intact face.png + Meme Accessories & Expressions)
// ============================================================================
function drawDealWithItShades(drawW, drawH) {
  var eyeY = -drawH * 0.09;
  var shadeW = drawW * 0.78;
  var shadeH = drawH * 0.14;
  var lensW = shadeW * 0.42;
  var bridgeW = shadeW - lensW * 2;
  var leftX = -shadeW / 2;

  ctx.fillStyle = '#0f172a';
  // Top bar
  ctx.fillRect(leftX, eyeY - shadeH * 0.45, shadeW, shadeH * 0.35);
  // Left & right lenses
  ctx.fillRect(leftX, eyeY - shadeH * 0.15, lensW, shadeH * 0.85);
  ctx.fillRect(leftX + lensW + bridgeW, eyeY - shadeH * 0.15, lensW, shadeH * 0.85);
  // White pixel glints
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(leftX + 1.5, eyeY, 2.2, 2);
  ctx.fillRect(leftX + 4, eyeY + 2, 1.8, 1.8);
  ctx.fillRect(leftX + lensW + bridgeW + 1.5, eyeY, 2.2, 2);
  ctx.fillRect(leftX + lensW + bridgeW + 4, eyeY + 2, 1.8, 1.8);
}

function drawArmyCap(drawW, drawH, upgraded) {
  var capBaseY = -drawH / 2 + 5;
  var capW = drawW * 0.92;
  var capH = 10;
  ctx.save();

  // Olive-drab tactical patrol cap crown
  ctx.fillStyle = '#4b5a28';
  ctx.strokeStyle = '#1f2912';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-capW * 0.5, capBaseY);
  ctx.lineTo(-capW * 0.44, capBaseY - capH);
  ctx.quadraticCurveTo(0, capBaseY - capH - 3, capW * 0.44, capBaseY - capH);
  ctx.lineTo(capW * 0.5, capBaseY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Subtle camo blotches on cap
  ctx.fillStyle = '#36421d';
  ctx.fillRect(-capW * 0.34, capBaseY - capH + 2, 5, 4);
  ctx.fillStyle = '#65743a';
  ctx.fillRect(capW * 0.08, capBaseY - capH + 3, 5, 3);

  // Dark olive visor / brim sticking forward (right)
  ctx.fillStyle = '#263218';
  ctx.beginPath();
  ctx.moveTo(-capW * 0.52, capBaseY - 1);
  ctx.lineTo(capW * 0.72, capBaseY - 1);
  ctx.quadraticCurveTo(capW * 0.78, capBaseY + 2.5, capW * 0.52, capBaseY + 3.2);
  ctx.lineTo(-capW * 0.48, capBaseY + 1.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Brass gold military star emblem on front of cap (brighter + extra stars when upgraded)
  ctx.fillStyle = upgraded ? '#fde047' : '#d4af37';
  ctx.beginPath();
  ctx.arc(capW * 0.14, capBaseY - capH * 0.52, upgraded ? 2.4 : 1.8, 0, Math.PI * 2);
  ctx.fill();
  if (upgraded) {
    ctx.beginPath();
    ctx.arc(-capW * 0.12, capBaseY - capH * 0.52, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawHeistShades(drawW, drawH) {
  // Aligned to Armaan's actual eyes in ARMAAN_CROP (slight natural head tilt & nose center)
  var centerX = -drawW * 0.02;
  var eyeY = drawH * 0.055;
  var shadeW = drawW * 0.72;
  var lensW = shadeW * 0.43;
  var lensH = drawH * 0.115;
  var bridgeW = shadeW - lensW * 2;
  var leftX = -shadeW / 2;

  ctx.save();
  ctx.translate(centerX, eyeY);
  ctx.rotate(-0.04);

  // Dark crimson-tinted heist lenses
  ctx.fillStyle = 'rgba(36, 5, 13, 0.9)';
  ctx.fillRect(leftX, -lensH / 2, lensW, lensH);
  ctx.fillRect(leftX + lensW + bridgeW, -lensH / 2, lensW, lensH);

  // Luxury brushed-gold frame, nose bridge & thin temple arms
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 1.15;
  ctx.strokeRect(leftX, -lensH / 2, lensW, lensH);
  ctx.strokeRect(leftX + lensW + bridgeW, -lensH / 2, lensW, lensH);
  ctx.beginPath();
  // Nose bridge
  ctx.moveTo(leftX + lensW, -lensH * 0.15);
  ctx.lineTo(leftX + lensW + bridgeW, -lensH * 0.15);
  // Temple arms toward ears
  ctx.moveTo(leftX, -lensH * 0.18);
  ctx.lineTo(leftX - drawW * 0.055, -lensH * 0.18);
  ctx.moveTo(leftX + shadeW, -lensH * 0.18);
  ctx.lineTo(leftX + shadeW + drawW * 0.055, -lensH * 0.18);
  ctx.stroke();

  // Crisp gold specular glint on lenses
  ctx.fillStyle = 'rgba(254, 240, 138, 0.85)';
  ctx.fillRect(leftX + 1.2, -lensH * 0.28, 2, 1.3);
  ctx.fillRect(leftX + lensW + bridgeW + 1.2, -lensH * 0.28, 2, 1.3);
  ctx.restore();
}

function drawAuraHaloCrown(drawW, drawH) {
  var hover = Math.sin(animClock * 0.14) * 1.4;
  var haloY = -drawH / 2 - 5 + hover;
  ctx.save();
  // Radiant golden Aura halo ring
  ctx.beginPath();
  ctx.ellipse(0, haloY, drawW * 0.46, 3.2, 0, 0, Math.PI * 2);
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
  ctx.lineWidth = 4.5;
  ctx.stroke();
  ctx.restore();
}

function drawCrown(drawW, drawH) {
  var baseY = -drawH / 2 + 1;
  var cw = drawW * 0.62;
  var ch = 8;
  ctx.save();
  ctx.fillStyle = '#facc15';
  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-cw / 2, baseY);
  ctx.lineTo(-cw / 2 - 1, baseY - ch);
  ctx.lineTo(-cw / 6, baseY - ch * 0.45);
  ctx.lineTo(0, baseY - ch - 2);
  ctx.lineTo(cw / 6, baseY - ch * 0.45);
  ctx.lineTo(cw / 2 + 1, baseY - ch);
  ctx.lineTo(cw / 2, baseY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawDizzyOverlay(drawW, drawH) {
  // Anime sweat drop on side of forehead
  ctx.save();
  ctx.fillStyle = '#38bdf8';
  ctx.strokeStyle = '#0284c7';
  ctx.lineWidth = 0.8;
  var sx = drawW * 0.38;
  var sy = -drawH * 0.25;
  ctx.beginPath();
  ctx.moveTo(sx, sy - 4);
  ctx.quadraticCurveTo(sx + 3.2, sy + 1, sx, sy + 3);
  ctx.quadraticCurveTo(sx - 3.2, sy + 1, sx, sy - 4);
  ctx.fill();
  ctx.stroke();

  // Orbiting KO stars above head
  for (var i = 0; i < 3; i++) {
    var a = animClock * 0.12 + (i * Math.PI * 2 / 3);
    var ox = Math.cos(a) * 11;
    var oy = -drawH / 2 - 5 + Math.sin(a) * 3;
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(ox, oy, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

var bird = {
  animation: [
    { sX: 276, sY: 112 },
    { sX: 276, sY: 139 },
    { sX: 276, sY: 164 },
    { sX: 276, sY: 139 }
  ],
  w: 24,
  h: 36,
  x: 50,
  y: 150,
  speed: 0,
  gravity: gameConfig.gravity,
  jump: gameConfig.jump,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  hasShield: false,
  invulnTimer: 0,
  animationIndex: 0,
  radius: 12,
  draw: function () {
    ctx.save();
    ctx.translate(this.x, this.y);

    // Invulnerability blink after shield shatter
    if (this.invulnTimer > 0 && Math.floor(this.invulnTimer / 4) % 2 === 0) {
      ctx.globalAlpha = 0.45;
    }

    // Shield bubble aura (Chaos+)
    if (this.hasShield) {
      ctx.save();
      var pulse = 1 + Math.sin(animClock * 0.15) * 0.06;
      ctx.beginPath();
      ctx.arc(0, 0, 22 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.9)';
      ctx.stroke();
      ctx.restore();
    }

    // Dynamic golden Aura radial glow behind Armaan
    var isAura = gameMode === 'aura';
    if (isAura) {
      ctx.save();
      var auraPower = Math.min(1, 0.35 + score.value * 0.03 + perfectStreak * 0.12);
      var auraPulse = 1 + Math.sin(animClock * 0.14) * 0.09;
      var auraR = (22 + auraPower * 12) * auraPulse;
      var auraGrad = ctx.createRadialGradient(0, 0, 5, 0, 0, auraR);
      auraGrad.addColorStop(0, 'rgba(250, 204, 21, ' + (0.28 + auraPower * 0.32).toFixed(2) + ')');
      auraGrad.addColorStop(0.55, 'rgba(220, 38, 38, ' + (0.14 + auraPower * 0.14).toFixed(2) + ')');
      auraGrad.addColorStop(1, 'rgba(250, 204, 21, 0)');
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(0, 0, auraR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.rotate(this.rotation);
    ctx.scale(this.scaleX, this.scaleY);

    var isVedivepp = gameMode === 'vedivepp';
    var activeImg = isVedivepp ? aswinFaceImg : (isAura ? armaanFaceImg : faceImg);

    if (activeImg.complete && activeImg.naturalWidth > 0) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      var drawH = this.h;
      var drawW;
      if (isVedivepp) {
        drawW = drawH * (ASWIN_CROP.w / ASWIN_CROP.h);
        ctx.drawImage(activeImg, ASWIN_CROP.x, ASWIN_CROP.y, ASWIN_CROP.w, ASWIN_CROP.h, -drawW / 2, -drawH / 2, drawW, drawH);
      } else if (isAura) {
        drawW = drawH * (ARMAAN_CROP.w / ARMAAN_CROP.h);
        if (!armaanTonedCanvas) {
          armaanTonedCanvas = buildArmaanTonedCanvas();
        }
        if (armaanTonedCanvas) {
          ctx.drawImage(armaanTonedCanvas, -drawW / 2, -drawH / 2, drawW, drawH);
        } else {
          ctx.drawImage(activeImg, ARMAAN_CROP.x, ARMAAN_CROP.y, ARMAAN_CROP.w, ARMAAN_CROP.h, -drawW / 2, -drawH / 2, drawW, drawH);
        }
      } else {
        drawW = drawH * (activeImg.naturalWidth / activeImg.naturalHeight);
        ctx.drawImage(activeImg, -drawW / 2, -drawH / 2, drawW, drawH);
      }

      // Meme / Military / Aura overlays (keep face identity completely intact)
      if (isVedivepp) {
        var wearCap = score.value >= 10 || perfectStreak >= 2 || (state.current === state.game && score.pbAnnounced);
        var capUpgraded = score.value >= 20 || (state.current === state.game && score.pbAnnounced);
        if (wearCap && state.current !== state.over) {
          drawArmyCap(drawW, drawH, capUpgraded);
        }
      } else if (isAura) {
        var wearHeistShades = score.value >= 5 || perfectStreak >= 2 || (state.current === state.game && score.pbAnnounced);
        var wearAuraHalo = score.value >= 15 || (state.current === state.game && score.pbAnnounced);
        if (wearHeistShades && state.current !== state.over) {
          drawHeistShades(drawW, drawH);
        }
        if (wearAuraHalo && state.current !== state.over) {
          drawAuraHaloCrown(drawW, drawH);
        }
      } else {
        var wearShades = score.value >= 10 || this.hasShield || perfectStreak >= 2;
        var wearCrown = score.value >= 20 || (state.current === state.game && score.pbAnnounced);
        if (wearShades && state.current !== state.over) {
          drawDealWithItShades(drawW, drawH);
        }
        if (wearCrown) {
          drawCrown(drawW, drawH);
        }
      }
      if (state.current === state.over) {
        drawDizzyOverlay(drawW, drawH);
      }
    } else {
      var birdFrame = this.animation[this.animationIndex];
      ctx.drawImage(sprite, birdFrame.sX, birdFrame.sY, 34, 26, -17, -13, 34, 26);
    }
    ctx.restore();
  },
  getGroundHalfHeight: function () {
    var sinR = Math.sin(this.rotation);
    var cosR = Math.cos(this.rotation);
    // Uses rotated ellipse extent (-1px visual tuck) so the face sits flush on the ground at any angle
    return Math.hypot(sinR * (this.w / 2 - 1), cosR * (this.h / 2 - 1));
  },
  update: function (step) {
    // Spring squash/stretch back to 1
    var spring = Math.min(1, 0.2 * step);
    this.scaleX += (1 - this.scaleX) * spring;
    this.scaleY += (1 - this.scaleY) * spring;

    if (this.invulnTimer > 0) {
      this.invulnTimer = Math.max(0, this.invulnTimer - step);
    }

    if (state.current === state.getReady) {
      this.y = 150 + Math.sin(animClock * 0.08) * 6;
      this.rotation = 0;
      return;
    }

    if (state.current === state.game) {
      this.speed += this.gravity * step;
      this.y += this.speed * step;

      // Smooth velocity-based tilt
      var targetRot = this.speed < 0
        ? -25 * degree
        : Math.min(90 * degree, (this.speed / 7) * 90 * degree);
      this.rotation += (targetRot - this.rotation) * Math.min(1, 0.18 * step);

      // Subtle sparkle trail when wearing crown / Aura glow / on streak
      if (gameMode === 'aura' && (score.value >= 5 || perfectStreak >= 2) && Math.random() < 0.28 * step) {
        spawnParticles(this.x - 10, this.y + 4, 1, score.value >= 15 ? '#fde047' : '#facc15', 0.8, 2);
      } else if ((score.value >= 20 || perfectStreak >= 2) && Math.random() < 0.25 * step) {
        spawnParticles(this.x - 10, this.y + 4, 1, score.value >= 20 ? '#fde047' : '#f472b6', 0.8, 2);
      }

      var groundLimit = GAME_HEIGHT - fg.h - this.getGroundHalfHeight();
      if (this.y >= groundLimit) {
        this.y = groundLimit;
        triggerGameOver(false);
      }
      if (this.y - this.radius <= 0) {
        this.y = this.radius;
        triggerGameOver(false);
      }
    } else if (state.current === state.over) {
      // Tumble to the ground and settle flush with zero gap
      this.rotation = Math.min(90 * degree, this.rotation + 6 * degree * step);
      var restY = GAME_HEIGHT - fg.h - this.getGroundHalfHeight();
      if (this.y < restY) {
        this.speed += this.gravity * 1.35 * step;
        this.y = Math.min(restY, this.y + Math.max(this.speed, 1.5) * step);
      } else {
        this.y = restY;
      }
    }
  },
  flap: function (silent) {
    this.speed = -this.jump;
    this.scaleX = 1.12;
    this.scaleY = 0.88;
    if (!silent) {
      var flapKey = gameMode === 'vedivepp' ? 'aswin_flap' : (gameMode === 'aura' ? 'armaan_flap' : 'flap');
      Sound.play(flapKey, { interrupt: false });
    }
    if (gameMode === 'vedivepp') {
      spawnParticles(this.x - 10, this.y + 8, 3, 'rgba(249, 115, 22, 0.9)', 1.7, 2.3);
      spawnParticles(this.x - 12, this.y + 9, 3, 'rgba(180, 185, 165, 0.75)', 1.2, 2.6);
    } else if (gameMode === 'aura') {
      spawnMoneyParticles(this.x - 10, this.y + 8, 5, 1.65);
    } else {
      spawnParticles(this.x - 10, this.y + 8, 4, 'rgba(255,255,255,0.85)', 1.4, 2.2);
    }
  }
};

// ============================================================================
// Chaos+ Power-ups (Shield & Slow-Mo)
// ============================================================================
var powerups = {
  items: [],
  spawn: function (x, y) {
    var type = Math.random() < 0.55 ? 'shield' : 'slowmo';
    this.items.push({
      x: x,
      y: y,
      baseY: y,
      type: type,
      radius: 13,
      phase: Math.random() * Math.PI * 2
    });
  },
  update: function (step, worldSpeed) {
    if (state.current !== state.game) return;
    for (var i = this.items.length - 1; i >= 0; i--) {
      var item = this.items[i];
      item.x -= worldSpeed * step;
      item.y = item.baseY + Math.sin(animClock * 0.1 + item.phase) * 7;

      var dx = bird.x - item.x;
      var dy = bird.y - item.y;
      if (dx * dx + dy * dy <= (bird.radius + item.radius) * (bird.radius + item.radius)) {
        if (item.type === 'shield') {
          bird.hasShield = true;
          Sound.playTone(440, 880, 0.18, 'sine', 0.14);
          spawnParticles(item.x, item.y, 12, '#38bdf8', 2.4, 2.5);
          spawnPopup(bird.x + 12, bird.y - 24, 'SHIELD ON!', '#38bdf8');
        } else {
          fx.slowMoTimer = fx.slowMoDuration;
          Sound.playTone(680, 260, 0.25, 'triangle', 0.14);
          spawnParticles(item.x, item.y, 12, '#fde047', 2.2, 2.5);
          spawnPopup(bird.x + 12, bird.y - 24, 'SLOW-MO!', '#fde047');
        }
        this.items.splice(i, 1);
        continue;
      }

      if (item.x + item.radius < 0) {
        this.items.splice(i, 1);
      }
    }
  },
  draw: function () {
    for (var i = 0; i < this.items.length; i++) {
      var item = this.items[i];
      ctx.save();
      ctx.translate(item.x, item.y);
      ctx.beginPath();
      ctx.arc(0, 0, item.radius, 0, Math.PI * 2);
      if (item.type === 'shield') {
        ctx.fillStyle = 'rgba(14, 165, 233, 0.88)';
        ctx.strokeStyle = '#e0f2fe';
      } else {
        ctx.fillStyle = 'rgba(245, 158, 11, 0.9)';
        ctx.strokeStyle = '#fef3c7';
      }
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(item.type === 'shield' ? 'S' : 'T', 0, 1);
      ctx.restore();
    }
  }
};

// ============================================================================
// Aura Cash Grab Collectibles (Floating Cash Bundles & Gold Coins)
// ============================================================================
function checkLivePersonalBest() {
  if (!score.pbAnnounced && score.best > 0 && score.value > score.best) {
    score.pbAnnounced = true;
    spawnPopup(GAME_WIDTH / 2, 82, 'NEW PB!', '#4ade80');
    if (gameMode === 'aura') {
      spawnMoneyParticles(bird.x, bird.y, 14, 2.4);
    } else {
      spawnParticles(bird.x, bird.y, 14, '#fde047', 2.4, 2.5);
    }
    Sound.playTone(587, 880, 0.16, 'triangle', 0.12);
  }
}

var auraLoot = {
  items: [],
  spawn: function (x, y) {
    var type = Math.random() < 0.55 ? 'cash' : 'gold';
    this.items.push({
      x: x,
      y: y,
      baseY: y,
      type: type,
      radius: 13,
      phase: Math.random() * Math.PI * 2
    });
  },
  update: function (step, worldSpeed) {
    if (state.current !== state.game || gameMode !== 'aura') return;
    for (var i = this.items.length - 1; i >= 0; i--) {
      var item = this.items[i];
      item.x -= worldSpeed * step;
      item.y = item.baseY + Math.sin(animClock * 0.11 + item.phase) * 6;

      var dx = bird.x - item.x;
      var dy = bird.y - item.y;
      if (dx * dx + dy * dy <= (bird.radius + item.radius) * (bird.radius + item.radius)) {
        score.value += 1;
        fx.scorePop = 1;
        // Crisp double-note cash chime (Web Audio so it never interrupts armaan_flap)
        Sound.playTone(988, 1318, 0.08, 'triangle', 0.13);
        setTimeout(function () { Sound.playTone(1318, 1976, 0.15, 'sine', 0.13); }, 55);
        spawnMoneyParticles(item.x, item.y, 10, 2.3);
        if (item.type === 'cash') {
          spawnPopup(item.x, item.y - 16, '+$1 AURA!', '#4ade80');
        } else {
          spawnPopup(item.x, item.y - 16, 'GOLD +1!', '#fde047');
        }
        checkLivePersonalBest();
        this.items.splice(i, 1);
        continue;
      }

      if (item.x + item.radius < -10) {
        this.items.splice(i, 1);
      }
    }
  },
  draw: function () {
    if (gameMode !== 'aura') return;
    for (var i = 0; i < this.items.length; i++) {
      var item = this.items[i];
      ctx.save();
      ctx.translate(item.x, item.y);

      // Soft golden/emerald glow behind loot so it pops against dark vault
      var pulse = 1 + Math.sin(animClock * 0.15 + item.phase) * 0.1;
      var glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 18 * pulse);
      if (item.type === 'cash') {
        glow.addColorStop(0, 'rgba(74, 222, 128, 0.48)');
        glow.addColorStop(1, 'rgba(74, 222, 128, 0)');
      } else {
        glow.addColorStop(0, 'rgba(250, 204, 21, 0.55)');
        glow.addColorStop(1, 'rgba(250, 204, 21, 0)');
      }
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, 18 * pulse, 0, Math.PI * 2);
      ctx.fill();

      if (item.type === 'cash') {
        // Banded green Cash Bundle
        ctx.rotate(Math.sin(animClock * 0.08 + item.phase) * 0.18);
        ctx.fillStyle = '#15803d';
        ctx.strokeStyle = '#052e16';
        ctx.lineWidth = 1.4;
        ctx.fillRect(-10, -5, 20, 12);
        ctx.strokeRect(-10, -5, 20, 12);
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(-10, -7, 20, 10);
        ctx.strokeRect(-10, -7, 20, 10);
        // Gold currency strap
        ctx.fillStyle = '#fde047';
        ctx.fillRect(-3.2, -7, 6.4, 14);
        ctx.fillStyle = '#14532d';
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('$', 0, -1.5);
      } else {
        // Spinning gleaming Gold Coin
        var spinScale = 0.55 + Math.abs(Math.cos(animClock * 0.09 + item.phase)) * 0.45;
        ctx.scale(spinScale, 1);
        ctx.beginPath();
        ctx.arc(0, 0, 10.5, 0, Math.PI * 2);
        ctx.fillStyle = '#eab308';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#fef08a';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, 7.2, 0, Math.PI * 2);
        ctx.fillStyle = '#facc15';
        ctx.fill();

        ctx.fillStyle = '#92400e';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('$', 0, 0.5);
      }

      ctx.restore();
    }
  }
};

// ============================================================================
// Pipes (Instant Pass Scoring, Safe Backwards Loop, Chaos+ Moving Pipes)
// ============================================================================
function drawAuraPipe(x, y, w, h, isTop) {
  ctx.save();
  // Armored obsidian-crimson vault pillar
  ctx.fillStyle = '#2d0c17';
  ctx.fillRect(x, y, w, h);

  // Metallic crimson highlight & deep obsidian shadow strips
  ctx.fillStyle = '#4c1425';
  ctx.fillRect(x + 4, y, 8, h);
  ctx.fillStyle = '#18060c';
  ctx.fillRect(x + w - 10, y, 10, h);

  // Stacked gold bullion bar inlays along the vault shaft
  for (var cy = y + 20; cy < y + h - 30; cy += 36) {
    ctx.fillStyle = '#ca8a04';
    ctx.fillRect(x + 9, cy, w - 18, 12);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(x + 11, cy + 2, w - 22, 4);
    ctx.strokeStyle = '#713f12';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 9, cy, w - 18, 12);
  }

  // Dark brushed-steel border with subtle gold pinstripe
  ctx.strokeStyle = '#14050a';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);

  // Vault-door armored cap
  var capH = 24;
  var capY = isTop ? (y + h - capH) : y;
  ctx.fillStyle = '#1f0911';
  ctx.fillRect(x - 3, capY, w + 6, capH);
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x - 3, capY, w + 6, capH);

  // Crimson Money Heist security band inside cap
  var bandY = isTop ? (capY + 5) : (capY + capH - 13);
  ctx.fillStyle = '#991b1b';
  ctx.fillRect(x - 1, bandY, w + 2, 8);

  // Centered gold currency seal
  ctx.fillStyle = '#fef08a';
  ctx.font = 'bold 9px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('$', x + w / 2, bandY + 4.5);

  // Blinking red vault laser security LEDs on corners
  var ledPulse = 0.55 + 0.45 * Math.sin(animClock * 0.16 + x * 0.05);
  var ledY = isTop ? (capY + capH - 5) : (capY + 5);
  ctx.fillStyle = 'rgba(239, 68, 68, ' + ledPulse.toFixed(2) + ')';
  ctx.beginPath();
  ctx.arc(x + 3, ledY, 2.2, 0, Math.PI * 2);
  ctx.arc(x + w - 3, ledY, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawMilitaryPipe(x, y, w, h, isTop) {
  ctx.save();
  // Olive-drab armored column
  ctx.fillStyle = '#4a5a2b';
  ctx.fillRect(x, y, w, h);

  // Shading highlight & shadow strips
  ctx.fillStyle = '#607339';
  ctx.fillRect(x + 4, y, 8, h);
  ctx.fillStyle = '#333f1d';
  ctx.fillRect(x + w - 10, y, 10, h);

  // Subtle camo blocks along pillar
  ctx.fillStyle = '#36431f';
  for (var cy = y + 18; cy < y + h - 28; cy += 44) {
    ctx.fillRect(x + 8, cy, 16, 12);
    ctx.fillRect(x + 28, cy + 16, 14, 10);
  }

  // Dark steel outline
  ctx.strokeStyle = '#1b2210';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);

  // Armored bunker cap with yellow/black tactical hazard stripe
  var capH = 22;
  var capY = isTop ? (y + h - capH) : y;
  ctx.fillStyle = '#394620';
  ctx.fillRect(x - 3, capY, w + 6, capH);
  ctx.strokeRect(x - 3, capY, w + 6, capH);

  // Hazard stripe band
  var stripeY = isTop ? (capY + 4) : (capY + capH - 10);
  ctx.fillStyle = '#eab308';
  ctx.fillRect(x - 1, stripeY, w + 2, 6);
  ctx.fillStyle = '#1b2210';
  for (var hx = x; hx < x + w; hx += 12) {
    ctx.fillRect(hx, stripeY, 6, 6);
  }

  // Steel rivets
  ctx.fillStyle = '#9ca3af';
  var rivetY = isTop ? (capY + capH - 5) : (capY + 5);
  ctx.fillRect(x + 2, rivetY, 3, 3);
  ctx.fillRect(x + w - 5, rivetY, 3, 3);
  ctx.restore();
}

function getCurrentSpeed() {
  var base = gameConfig.pipeDx;
  if (gameMode === 'chaos') {
    base = Math.min(2.45, 1.6 + score.value * 0.025);
  } else if (gameMode === 'vedivepp') {
    base = Math.min(2.1, 1.45 + score.value * 0.018);
  } else if (gameMode === 'aura') {
    base = Math.min(2.2, 1.48 + score.value * 0.015);
  }
  if (fx.slowMoTimer > 0) base *= 0.55;
  return base;
}

function getCurrentGap() {
  if (gameMode === 'chaos') {
    return Math.max(118, 144 - score.value * 0.65);
  }
  if (gameMode === 'vedivepp') {
    return Math.max(132, 152 - score.value * 0.45);
  }
  if (gameMode === 'aura') {
    return Math.max(130, 152 - score.value * 0.35);
  }
  return gameConfig.gap;
}

var pipes = {
  top: { sX: 553, sY: 0 },
  bottom: { sX: 502, sY: 0 },
  w: 53,
  h: 400,
  position: [],
  spawnTimer: 0,
  spawnCount: 0,
  draw: function () {
    for (var i = 0; i < this.position.length; i++) {
      var p = this.position[i];
      var topYpos = p.y;
      var bottomYPos = p.y + this.h + p.gap;
      if (gameMode === 'vedivepp') {
        drawMilitaryPipe(p.x, topYpos, this.w, this.h, true);
        drawMilitaryPipe(p.x, bottomYPos, this.w, this.h, false);
      } else if (gameMode === 'aura') {
        drawAuraPipe(p.x, topYpos, this.w, this.h, true);
        drawAuraPipe(p.x, bottomYPos, this.w, this.h, false);
      } else {
        ctx.drawImage(sprite, this.top.sX, this.top.sY, this.w, this.h, p.x, topYpos, this.w, this.h);
        ctx.drawImage(sprite, this.bottom.sX, this.bottom.sY, this.w, this.h, p.x, bottomYPos, this.w, this.h);
      }
    }
  },
  update: function (step, worldSpeed) {
    if (state.current !== state.game) return;
    this.spawnTimer += step * (fx.slowMoTimer > 0 ? 0.55 : 1);

    var interval = gameMode === 'chaos'
      ? Math.max(88, 118 - score.value * 0.6)
      : gameConfig.spawnInterval;

    if (this.position.length === 0 || this.spawnTimer >= interval) {
      var gap = getCurrentGap();
      var baseY = gameConfig.pipeTopMin + Math.random() * (gameConfig.pipeTopMax - gameConfig.pipeTopMin);
      var moving = gameMode === 'chaos' && score.value >= 3 && Math.random() < 0.55;
      var pipe = {
        x: GAME_WIDTH + 10,
        y: baseY,
        baseY: baseY,
        gap: gap,
        scored: false,
        moveAmp: moving ? (16 + Math.min(20, score.value * 0.6)) : 0,
        moveSpeed: moving ? (0.03 + Math.random() * 0.02) : 0,
        movePhase: Math.random() * Math.PI * 2
      };
      this.position.push(pipe);
      this.spawnTimer = 0;
      this.spawnCount++;

      // Spawn Chaos+ power-up in the gap
      if (gameMode === 'chaos' && this.spawnCount >= 2 && Math.random() < 0.35) {
        var gapCenterY = baseY + this.h + gap / 2;
        powerups.spawn(pipe.x + this.w / 2, gapCenterY);
      }

      // Spawn Aura Cash Grab collectible (risk-reward offset within the gap)
      if (gameMode === 'aura' && Math.random() < 0.55) {
        var auraGapCenter = baseY + this.h + gap / 2;
        var offsetY = (Math.random() - 0.5) * (gap * 0.44);
        auraLoot.spawn(pipe.x + this.w / 2, auraGapCenter + offsetY);
      }
    }

    for (var i = this.position.length - 1; i >= 0; i--) {
      var p = this.position[i];
      p.x -= worldSpeed * step;

      if (p.moveAmp > 0) {
        p.movePhase += p.moveSpeed * step * (fx.slowMoTimer > 0 ? 0.55 : 1);
        var minY = -280;
        var maxY = GAME_HEIGHT - fg.h - p.gap - this.h - 45;
        p.y = Math.max(minY, Math.min(maxY, p.baseY + Math.sin(p.movePhase) * p.moveAmp));
      }

      var bottomPipesPos = p.y + this.h + p.gap;

      // Instant scoring when bird passes pipe center
      if (!p.scored && p.x + this.w / 2 < bird.x) {
        p.scored = true;
        var gapCenter = p.y + this.h + p.gap / 2;
        var isPerfect = Math.abs(bird.y - gapCenter) <= p.gap * 0.18;
        var points = 1;

        if (isPerfect) {
          perfectStreak++;
          var calloutList = gameMode === 'vedivepp'
            ? MILITARY_CALLOUTS
            : (gameMode === 'aura' ? AURA_CALLOUTS : PERFECT_CALLOUTS);
          var callout = calloutList[Math.min(perfectStreak - 1, calloutList.length - 1)];
          if (gameMode === 'chaos' && perfectStreak >= 2) {
            points = 2;
            callout = callout + ' +2';
          }
          spawnPopup(bird.x + 14, bird.y - 22, callout, gameMode === 'vedivepp' ? '#facc15' : '#fde047');
        } else {
          perfectStreak = 0;
        }

        score.value += points;
        fx.scorePop = 1;
        Sound.play('score', { rate: isPerfect ? Math.min(1.25, 1 + perfectStreak * 0.05) : 1 });

        // Live Personal Best celebration!
        checkLivePersonalBest();
      }

      // Collision detection
      var hitTop = bird.x + bird.radius > p.x &&
        bird.x - bird.radius < p.x + this.w &&
        bird.y + bird.radius > p.y &&
        bird.y - bird.radius < p.y + this.h;
      var hitBottom = bird.x + bird.radius > p.x &&
        bird.x - bird.radius < p.x + this.w &&
        bird.y + bird.radius > bottomPipesPos &&
        bird.y - bird.radius < bottomPipesPos + this.h;

      if ((hitTop || hitBottom) && bird.invulnTimer <= 0) {
        if (bird.hasShield) {
          bird.hasShield = false;
          bird.invulnTimer = 65;
          triggerShake(10, 4);
          spawnParticles(bird.x, bird.y, 16, '#38bdf8', 3, 3);
          spawnPopup(bird.x + 10, bird.y - 24, 'NOT TODAY!', '#38bdf8');
          Sound.playTone(720, 180, 0.2, 'sawtooth', 0.14);
        } else {
          triggerGameOver(true);
        }
      }

      if (p.x + this.w < -10) {
        this.position.splice(i, 1);
      }
    }
  }
};

// ============================================================================
// Score & Game Over Card
// ============================================================================
var score = {
  readBest: function () {
    var key = gameMode === 'chaos' ? 'best_chaos' : (gameMode === 'vedivepp' ? 'best_vedivepp' : (gameMode === 'aura' ? 'best_aura' : 'best'));
    return parseInt(localStorage.getItem(key), 10) || 0;
  },
  writeBest: function (val) {
    var key = gameMode === 'chaos' ? 'best_chaos' : (gameMode === 'vedivepp' ? 'best_vedivepp' : (gameMode === 'aura' ? 'best_aura' : 'best'));
    localStorage.setItem(key, String(val));
  },
  best: 0,
  value: 0,
  isNewBest: false,
  pbAnnounced: false,
  finishedRunCalled: false,
  draw: function () {
    if (state.current === state.game) {
      var popScale = 1 + fx.scorePop * 0.28;
      ctx.save();
      ctx.translate(GAME_WIDTH / 2, 54);
      ctx.scale(popScale, popScale);
      ctx.lineWidth = 3;
      ctx.font = "bold 36px 'Segoe UI', Impact, sans-serif";
      ctx.fillStyle = "white";
      ctx.strokeStyle = "#1e293b";
      ctx.textAlign = "center";
      ctx.strokeText(this.value, 0, 0);
      ctx.fillText(this.value, 0, 0);
      ctx.restore();

      // Slow-Mo countdown bar
      if (fx.slowMoTimer > 0) {
        var ratio = fx.slowMoTimer / fx.slowMoDuration;
        var barW = 90;
        var barX = GAME_WIDTH / 2 - barW / 2;
        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
        ctx.fillRect(barX, 66, barW, 6);
        ctx.fillStyle = '#fde047';
        ctx.fillRect(barX, 66, barW * ratio, 6);
        ctx.restore();
      }
    } else if (state.current === state.over) {
      gameOver.draw();

      ctx.lineWidth = 2;
      ctx.font = "bold 20px 'Segoe UI', Impact, sans-serif";
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = "#9b7936";
      ctx.textAlign = "center";
      ctx.strokeText(this.value, 215, 185);
      ctx.fillText(this.value, 215, 185);
      ctx.strokeText(this.best, 215, 225);
      ctx.fillText(this.best, 215, 225);

      if (this.isNewBest) {
        ctx.save();
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(160, 208, 32, 14);
        ctx.fillStyle = '#fff';
        ctx.font = "bold 9px 'Segoe UI', sans-serif";
        ctx.textAlign = 'center';
        ctx.fillText('NEW!', 176, 218);
        ctx.restore();
      }

      // Award medal for current run score
      var badge = getBadgeScoreThreshold(this.value);
      if (badge) {
        drawBadge(ctx, badge, 95, 200, 36);
        ctx.font = "bold 11px 'Segoe UI', sans-serif";
        ctx.fillStyle = "#fde047";
        ctx.textAlign = "center";
        ctx.fillText(badge.label, 95, 230);
      }

      // Meme roast / hype caption below card
      if (gameOverQuip) {
        ctx.save();
        ctx.font = "bold 14px 'Segoe UI', sans-serif";
        ctx.textAlign = 'center';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fillStyle = this.isNewBest ? '#4ade80' : '#fff';
        ctx.strokeText(gameOverQuip, GAME_WIDTH / 2, 314);
        ctx.fillText(gameOverQuip, GAME_WIDTH / 2, 314);
        ctx.restore();
      }
    }
  }
};
score.best = score.readBest();
syncHUD();

// ============================================================================
// FX Update & Draw
// ============================================================================
function updateFX(step) {
  if (fx.flashAlpha > 0) fx.flashAlpha = Math.max(0, fx.flashAlpha - 0.06 * step);
  if (fx.shakeTime > 0) fx.shakeTime = Math.max(0, fx.shakeTime - step);
  if (fx.scorePop > 0) fx.scorePop = Math.max(0, fx.scorePop - 0.1 * step);
  if (fx.slowMoTimer > 0 && state.current === state.game) {
    fx.slowMoTimer = Math.max(0, fx.slowMoTimer - step);
  }

  for (var i = fx.particles.length - 1; i >= 0; i--) {
    var pt = fx.particles[i];
    pt.x += pt.vx * step;
    pt.y += pt.vy * step;
    pt.vy += (pt.shape === 'bill' ? 0.025 : 0.04) * step;
    if (pt.vrot) pt.rot += pt.vrot * step;
    pt.life -= pt.decay * step;
    if (pt.life <= 0) fx.particles.splice(i, 1);
  }

  for (var j = fx.popups.length - 1; j >= 0; j--) {
    var pop = fx.popups[j];
    pop.y += pop.vy * step;
    pop.life -= 0.022 * step;
    if (pop.life <= 0) fx.popups.splice(j, 1);
  }
}

function drawFX() {
  // Subtle slow-mo tint
  if (fx.slowMoTimer > 0 && state.current === state.game) {
    ctx.save();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    ctx.restore();
  }

  // Particles
  for (var i = 0; i < fx.particles.length; i++) {
    var pt = fx.particles[i];
    ctx.save();
    ctx.globalAlpha = Math.max(0, pt.life);
    if (pt.shape === 'bill') {
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.rot || 0);
      var bw = pt.size * 2.1;
      var bh = pt.size * 1.15;
      ctx.fillStyle = pt.color;
      ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
      ctx.fillStyle = '#bbf7d0';
      ctx.fillRect(-bw * 0.16, -bh / 2, bw * 0.32, bh);
    } else if (pt.shape === 'coin') {
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.rot || 0);
      var rx = Math.max(0.8, pt.size * Math.abs(Math.cos((pt.rot || 0) * 1.5)));
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, pt.size, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Floating meme popups
  for (var j = 0; j < fx.popups.length; j++) {
    var pop = fx.popups[j];
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, pop.life * 1.4));
    ctx.font = "bold 14px 'Segoe UI', Impact, sans-serif";
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillStyle = pop.color;
    ctx.strokeText(pop.text, pop.x, pop.y);
    ctx.fillText(pop.text, pop.x, pop.y);
    ctx.restore();
  }

  // Impact white flash
  if (fx.flashAlpha > 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, ' + fx.flashAlpha.toFixed(3) + ')';
    ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    ctx.restore();
  }
}

// ============================================================================
// Main Delta-Time Loop (60Hz baseline, smooth on 60/120/144/240Hz displays)
// ============================================================================
var lastTime = performance.now();

function update(step) {
  var worldSpeed = getCurrentSpeed();
  animClock += step;
  bg.update(step, worldSpeed);
  pipes.update(step, worldSpeed);
  powerups.update(step, worldSpeed);
  auraLoot.update(step, worldSpeed);
  fg.update(step, worldSpeed);
  bird.update(step);
  updateFX(step);
}

function draw() {
  ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
  ctx.imageSmoothingEnabled = false;

  ctx.save();
  if (fx.shakeTime > 0) {
    var mag = fx.shakeMag * (fx.shakeTime / 14);
    ctx.translate((Math.random() - 0.5) * 2 * mag, (Math.random() - 0.5) * 2 * mag);
  }

  if (gameMode === 'vedivepp') {
    var skyGrad = ctx.createLinearGradient(0, 0, 0, GAME_HEIGHT - fg.h);
    skyGrad.addColorStop(0, '#243020');
    skyGrad.addColorStop(0.55, '#465836');
    skyGrad.addColorStop(1, '#7c734e');
    ctx.fillStyle = skyGrad;
  } else if (gameMode === 'aura') {
    var auraSky = ctx.createLinearGradient(0, 0, 0, GAME_HEIGHT - fg.h);
    auraSky.addColorStop(0, '#0b0811');
    auraSky.addColorStop(0.52, '#2b0916');
    auraSky.addColorStop(1, '#611222');
    ctx.fillStyle = auraSky;
  } else {
    ctx.fillStyle = gameMode === 'chaos' ? '#5eaec9' : '#70c5ce';
  }
  ctx.fillRect(-10, -10, GAME_WIDTH + 20, GAME_HEIGHT + 20);
  bg.draw();
  pipes.draw();
  powerups.draw();
  auraLoot.draw();
  fg.draw();
  bird.draw();
  getReady.draw();
  score.draw();
  drawFX();
  ctx.restore();
}

function animate(now) {
  var dtMs = now - lastTime;
  lastTime = now;
  // Normalize to 60fps baseline, clamped so tab switching never teleports physics
  var step = Math.min(Math.max(dtMs / (1000 / 60), 0.1), 2.5);
  update(step);
  draw();
  requestAnimationFrame(animate);
}

requestAnimationFrame(animate);
