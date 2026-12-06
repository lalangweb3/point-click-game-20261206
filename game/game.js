/* Warung Senja — Lonceng Tengah Malam. Point & click, 3 langkah, 2 ronde dialog.
   Semua suara disintesis WebAudio (tanpa file, tanpa network). Tanpa fetch apa pun. */
(function () {
  "use strict";

  var SAVE_KEY = "warung-senja-save-v1";
  var AUDIO_TIMEOUT_MS = 3000;   /* watchdog: init audio tak boleh menggantung start */
  var START_WATCHDOG_MS = 5000;  /* watchdog: overlay start pasti hilang */
  var CLOCK_START = 23 * 60 + 41; /* 23:41 */
  var CLOCK_STEP = [CLOCK_START, 23 * 60 + 50, 23 * 60 + 56, 24 * 60]; /* 23:41 23:50 23:56 00:00 */

  /* ---------------- state ---------------- */
  var step = 0;            /* 0..3 langkah selesai */
  var clockMin = CLOCK_START;
  var started = false, paused = false, ended = false, pendingEnd = false;
  var soundOn = true;
  var startTime = 0;

  /* ---------------- dom ---------------- */
  function $(id) { return document.getElementById(id); }
  var el = {
    flame: $("flame"), steam: $("steam"), potLid: $("potLid"), brew: $("brew"),
    sugarInPot: $("sugarInPot"), cupFill: $("cupFill"), bell: $("bell"),
    clockText: $("clockText"), stepText: $("stepText"),
    dialogue: $("dialogue"), dlgName: $("dlgName"), dlgText: $("dlgText"),
    hint: $("hint"), invCupFill: $("invCupFill"),
    startOverlay: $("startOverlay"), pauseOverlay: $("pauseOverlay"), endOverlay: $("endOverlay"),
    btnStart: $("btnStart"), btnContinue: $("btnContinue"),
    endStats: $("endStats"), btnSound: $("btnSound"), btnSound2: $("btnSound2")
  };
  var hotspots = Array.prototype.slice.call(document.querySelectorAll(".hotspot"));
  var dots = Array.prototype.slice.call(document.querySelectorAll("#steps .dot"));
  var pulses = { 1: $("pulse-stove"), 2: $("pulse-sugar"), 3: $("pulse-cup") };

  /* ---------------- dialogue ---------------- */
  var INTRO = [
    "Selamat malam, nak. Warung hampir tutup, tapi satu pelanggan terakhir minta wedang jahe hangat.",
    "Kompornya masih dingin. Nyalakan apinya dulu — lalu gula batu, lalu sajikan. Lonceng tengah malam tidak menunggu."
  ];
  var REACT = {
    1: ["Api menyala! Hangatnya mulai terasa sampai ke ujung warung."],
    2: ["Gula batunya larut... harum jahe mulai naik. Sedikit lagi."],
    3: ["Hmm... manisnya pas, hangatnya sampai ke dada.",
        "Tepat sebelum lonceng berbunyi. Terima kasih, nak — malam ini warung tutup dengan hangat."]
  };
  var HINTS = {
    stoveFirst: "Apinya belum menyala — nyalakan kompor dulu, nak.",
    sugarFirst: "Jahenya belum manis — masukkan gula batu dulu.",
    coin: "Koin kuno itu... peninggalan kakek. Bukan untuk dibelanjakan malam ini."
  };
  var dlgQueue = [], dlgActive = false;
  function showLines(lines) {
    for (var i = 0; i < lines.length; i++) dlgQueue.push(lines[i]);
    if (!dlgActive) nextLine();
  }
  function nextLine() {
    if (!dlgQueue.length) {
      dlgActive = false;
      el.dialogue.classList.add("hidden");
      if (pendingEnd) { pendingEnd = false; endGame(); }
      return;
    }
    dlgActive = true;
    el.dialogue.classList.remove("hidden");
    el.dlgText.textContent = dlgQueue.shift();
  }
  var hintTimer = 0;
  function toast(msg) {
    el.hint.textContent = msg;
    el.hint.classList.remove("hidden");
    clearTimeout(hintTimer);
    hintTimer = setTimeout(function () { el.hint.classList.add("hidden"); }, 2600);
  }

  /* ---------------- audio (WebAudio synth, no files) ---------------- */
  var actx = null, master = null, fireNodes = null, musicTimer = 0;
  function initAudio() {
    if (actx) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      actx = new AC();
      master = actx.createGain();
      master.gain.value = soundOn ? 0.9 : 0;
      master.connect(actx.destination);
      if (actx.state === "suspended") actx.resume();
    } catch (e) { actx = null; }
  }
  function initAudioSafe() {
    /* never block the game on audio: race with a timeout, swallow errors */
    try {
      initAudio();
      setTimeout(function () { if (actx && actx.state === "suspended") actx.resume(); }, 400);
    } catch (e) { /* silent: game continues without sound */ }
  }
  setTimeout(function () { /* watchdog: audio init must never hang start */
    if (!actx) { try { initAudio(); } catch (e) {} }
  }, AUDIO_TIMEOUT_MS);
  function tone(freq, dur, type, vol, when, slideTo) {
    if (!actx || !soundOn) return;
    try {
      var o = actx.createOscillator(), g = actx.createGain();
      o.type = type || "sine"; o.frequency.setValueAtTime(freq, actx.currentTime + (when || 0));
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, actx.currentTime + (when || 0) + dur);
      g.gain.setValueAtTime(0.0001, actx.currentTime + (when || 0));
      g.gain.exponentialRampToValueAtTime(vol || 0.12, actx.currentTime + (when || 0) + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + (when || 0) + dur);
      o.connect(g); g.connect(master);
      o.start(actx.currentTime + (when || 0)); o.stop(actx.currentTime + (when || 0) + dur + 0.05);
    } catch (e) {}
  }
  function noiseBurst(dur, filterFreq, vol, slideTo) {
    if (!actx || !soundOn) return;
    try {
      var len = Math.floor(actx.sampleRate * dur);
      var buf = actx.createBuffer(1, len, actx.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      var src = actx.createBufferSource(); src.buffer = buf;
      var f = actx.createBiquadFilter(); f.type = "bandpass"; f.frequency.setValueAtTime(filterFreq, actx.currentTime);
      if (slideTo) f.frequency.exponentialRampToValueAtTime(slideTo, actx.currentTime + dur);
      var g = actx.createGain();
      g.gain.setValueAtTime(vol, actx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
      src.connect(f); f.connect(g); g.connect(master); src.start();
    } catch (e) {}
  }
  function sfx(name) {
    if (!actx || !soundOn) return;
    if (name === "click") tone(660, 0.07, "square", 0.05);
    else if (name === "chime") { tone(659, 0.5, "sine", 0.1); tone(988, 0.7, "sine", 0.09, 0.12); }
    else if (name === "pour") noiseBurst(0.9, 1200, 0.14, 300);
    else if (name === "bell") {
      for (var i = 0; i < 3; i++) {
        tone(523, 2.2, "sine", 0.14, i * 0.9); tone(784, 1.8, "sine", 0.08, i * 0.9);
        tone(1046, 1.4, "sine", 0.05, i * 0.9);
      }
    }
  }
  function startFire() {
    if (!actx || fireNodes) return;
    try {
      var len = actx.sampleRate * 2;
      var buf = actx.createBuffer(1, len, actx.sampleRate);
      var d = buf.getChannelData(0), last = 0;
      for (var i = 0; i < len; i++) { var w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3; }
      var src = actx.createBufferSource(); src.buffer = buf; src.loop = true;
      var f = actx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 420;
      var g = actx.createGain(); g.gain.value = 0.05;
      var lfo = actx.createOscillator(); lfo.frequency.value = 7;
      var lg = actx.createGain(); lg.gain.value = 0.025;
      lfo.connect(lg); lg.connect(g.gain);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(); lfo.start();
      fireNodes = { src: src, lfo: lfo };
    } catch (e) {}
  }
  var GAMELAN = [261.6, 293.7, 329.6, 392.0, 440.0, 523.3, 587.3, 659.3];
  function startAmbience() {
    if (!actx) return;
    /* crickets: faint high chirps */
    try {
      var o = actx.createOscillator(); o.type = "sine"; o.frequency.value = 4200;
      var g = actx.createGain(); g.gain.value = 0.0;
      var lfo = actx.createOscillator(); lfo.type = "square"; lfo.frequency.value = 11;
      var lg = actx.createGain(); lg.gain.value = 0.012;
      lfo.connect(lg); lg.connect(g.gain);
      o.connect(g); g.connect(master); o.start(); lfo.start();
    } catch (e) {}
    /* gamelan: slow pentatonic plucks, random walk */
    var idx = 3;
    function pluck() {
      if (!actx || !soundOn) { musicTimer = setTimeout(pluck, 1600); return; }
      idx = Math.max(0, Math.min(GAMELAN.length - 1, idx + (Math.random() < 0.5 ? -1 : 1) + (Math.random() < 0.3 ? (Math.random() < 0.5 ? -2 : 2) : 0)));
      tone(GAMELAN[idx], 1.4, "triangle", 0.045);
      tone(GAMELAN[idx] * 2, 0.7, "sine", 0.02);
      musicTimer = setTimeout(pluck, 1400 + Math.random() * 900);
    }
    musicTimer = setTimeout(pluck, 1200);
  }

  /* ---------------- orientation + fullscreen ---------------- */
  function tryLockLandscape() {
    try {
      if (screen.orientation && screen.orientation.lock) {
        var p = screen.orientation.lock("landscape");
        if (p && p.catch) p.catch(function () { /* iOS / ditolak: prompt "Putar HP" tetap tampil */ });
      }
    } catch (e) {}
  }
  function goFullscreen() {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        var p = document.documentElement.requestFullscreen();
        if (p && p.then) p.then(function () { tryLockLandscape(); }).catch(function () { tryLockLandscape(); });
        else tryLockLandscape();
      } else tryLockLandscape();
    } catch (e) { tryLockLandscape(); }
  }

  /* ---------------- clock + hud ---------------- */
  function fmtClock(m) {
    var h = Math.floor(m / 60) % 24, mm = m % 60;
    return (h < 10 ? "0" : "") + h + ":" + (mm < 10 ? "0" : "") + mm;
  }
  function renderHud() {
    el.clockText.textContent = fmtClock(clockMin);
    el.stepText.textContent = "Langkah " + step + "/3";
    for (var i = 0; i < dots.length; i++) dots[i].classList.toggle("done", i < step);
    hotspots.forEach(function (hs) {
      var s = parseInt(hs.getAttribute("data-step"), 10);
      hs.classList.toggle("done", s <= step);
      hs.classList.toggle("active", s === step + 1 && started && !ended);
      if (pulses[s]) pulses[s].classList.toggle("on", s === step + 1 && started && !ended);
    });
  }

  /* ---------------- save / load ---------------- */
  function save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ step: step, clock: clockMin, sound: soundOn })); } catch (e) {}
  }
  function loadSave() {
    try {
      var s = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
      if (s && typeof s.step === "number" && s.step > 0 && s.step < 3) return s;
    } catch (e) {}
    return null;
  }
  function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) {} }

  /* ---------------- steps ---------------- */
  function applyVisualState() {
    el.flame.classList.toggle("on", step >= 1);
    el.steam.classList.toggle("on", step >= 2);
    el.potLid.classList.toggle("ajar", step >= 2);
    el.brew.style.opacity = step >= 2 ? "1" : "0";
    el.sugarInPot.style.opacity = step >= 2 ? "1" : "0";
    el.cupFill.style.opacity = step >= 3 ? "1" : "0";
    el.invCupFill.style.opacity = step >= 3 ? "1" : "0";
    clockMin = CLOCK_STEP[step];
    renderHud();
  }
  function doStep(n) {
    if (!started || paused || ended) return;
    if (n === step + 1) {
      step = n;
      if (n === 1) { startFire(); sfx("chime"); }
      if (n === 2) { sfx("chime"); }
      if (n === 3) { sfx("pour"); sfx("chime"); }
      applyVisualState();
      save();
      if (n === 3) { pendingEnd = true; showLines(REACT[3]); }
      else showLines(REACT[n]);
    } else if (n > step + 1) {
      sfx("click");
      if (n === 2) toast(HINTS.stoveFirst);
      else toast(HINTS.sugarFirst);
    }
  }
  hotspots.forEach(function (hs) {
    hs.addEventListener("click", function () { doStep(parseInt(hs.getAttribute("data-step"), 10)); });
    hs.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); doStep(parseInt(hs.getAttribute("data-step"), 10)); }
    });
  });
  $("slotCoin").addEventListener("click", function () {
    if (!started || paused || ended) return;
    sfx("click");
    showLines([HINTS.coin]);
  });

  /* ---------------- start / pause / end ---------------- */
  function startGame(resume) {
    if (started) return;
    started = true;
    startTime = Date.now();
    initAudioSafe();
    goFullscreen();
    el.startOverlay.classList.add("hidden");
    if (resume) {
      applyVisualState();
      showLines(["Lanjutkan — kompornya sudah menyala, tinggal selesaikan sebelum lonceng berbunyi."]);
      startFire();
    } else {
      applyVisualState();
      showLines(INTRO);
    }
    startAmbience();
    setTimeout(function () { el.startOverlay.classList.add("hidden"); }, START_WATCHDOG_MS);
  }
  function endGame() {
    if (ended) return;
    ended = true;
    clearSave();
    el.bell.classList.add("swing");
    sfx("bell");
    var secs = Math.max(1, Math.round((Date.now() - startTime) / 1000));
    el.endStats.textContent = "Selesai dalam " + secs + " detik · 3 langkah · jam 00:00 tepat.";
    el.endOverlay.classList.remove("hidden");
  }
  function resetGame() {
    step = 0; clockMin = CLOCK_START; ended = false; pendingEnd = false; paused = false;
    dlgQueue.length = 0; dlgActive = false;
    clearSave();
    el.dialogue.classList.add("hidden");
    el.endOverlay.classList.add("hidden");
    el.pauseOverlay.classList.add("hidden");
    el.bell.classList.remove("swing");
    el.startOverlay.classList.remove("hidden");
    el.btnContinue.classList.add("hidden");
    applyVisualState();
    started = false;
  }
  function togglePause(force) {
    if (!started || ended) return;
    paused = typeof force === "boolean" ? force : !paused;
    el.pauseOverlay.classList.toggle("hidden", !paused);
  }

  el.btnStart.addEventListener("click", function () { sfx("click"); startGame(false); });
  el.btnContinue.addEventListener("click", function () { sfx("click"); startGame(true); });
  $("btnPause").addEventListener("click", function () { togglePause(); });
  $("btnResume").addEventListener("click", function () { togglePause(false); });
  $("btnRestart").addEventListener("click", function () { resetGame(); });
  $("btnAgain").addEventListener("click", function () { resetGame(); });
  $("btnFull").addEventListener("click", function () { goFullscreen(); });
  $("dlgNext").addEventListener("click", function () { sfx("click"); nextLine(); });
  function toggleSound() {
    soundOn = !soundOn;
    if (master) master.gain.value = soundOn ? 0.9 : 0;
    el.btnSound.textContent = soundOn ? "♪" : "✕";
    el.btnSound2.textContent = "Suara: " + (soundOn ? "Nyala" : "Mati");
    save();
  }
  el.btnSound.addEventListener("click", toggleSound);
  el.btnSound2.addEventListener("click", toggleSound);

  document.addEventListener("keydown", function (e) {
    if (!started || ended) return;
    if (e.key === "1") doStep(1);
    else if (e.key === "2") doStep(2);
    else if (e.key === "3") doStep(3);
    else if (e.key === "Escape") togglePause();
    else if (e.key === "m" || e.key === "M") toggleSound();
    else if (e.key === "Enter" && dlgActive) nextLine();
  });
  document.addEventListener("visibilitychange", function () {
    if (document.hidden && started && !ended && !paused) togglePause(true);
  });

  /* ---------------- boot + screenshot states (?shot=) ---------------- */
  function applyShot(shot) {
    started = true;
    startTime = Date.now();
    el.startOverlay.classList.add("hidden");
    if (shot === "flame") { step = 1; applyVisualState(); showLines(REACT[1]); }
    else if (shot === "boil") { step = 2; applyVisualState(); showLines(REACT[2]); }
    else if (shot === "ending") {
      step = 3; applyVisualState();
      el.bell.classList.add("swing");
      ended = true;
      el.endStats.textContent = "Selesai dalam 96 detik · 3 langkah · jam 00:00 tepat.";
      el.endOverlay.classList.remove("hidden");
    } else { step = 0; applyVisualState(); showLines([INTRO[0]]); }
    document.body.setAttribute("data-shot-ready", "1");
  }
  (function boot() {
    var saveData = loadSave();
    if (saveData) {
      step = saveData.step; clockMin = saveData.clock;
      if (typeof saveData.sound === "boolean") soundOn = saveData.sound;
      el.btnContinue.classList.remove("hidden");
      el.btnSound.textContent = soundOn ? "♪" : "✕";
      el.btnSound2.textContent = "Suara: " + (soundOn ? "Nyala" : "Mati");
    }
    applyVisualState();
    var q = new URLSearchParams(window.location.search);
    var shot = q.get("shot");
    if (shot) applyShot(shot);
    else document.body.setAttribute("data-shot-ready", "1");
  })();
})();
