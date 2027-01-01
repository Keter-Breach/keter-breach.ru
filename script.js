// === 0. ТЕКСТУРЫ ===
const textureLoader = new THREE.TextureLoader();

function loadCustomMaterial(url, repeatX = 1, repeatY = 1, roughness = 0.8) {
  const mat = new THREE.MeshStandardMaterial({ roughness });
  if (url) {
    mat.map = textureLoader.load(
      url,
      (tex) => {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
        tex.encoding = THREE.sRGBEncoding;
        mat.needsUpdate = true;
      },
      undefined,
      () => console.warn('Не удалось загрузить текстуру:', url)
    );
  }
  return mat;
}

// === 1. АУДИО (контекст создаётся лениво, после первого клика) ===
let audioCtx = null;

const SOUNDS = {
  click:  { type: 'sine',     f0: 600, f1: 0,   dur: 0.04, vol: 0.04 },
  step:   { type: 'triangle', f0: 60,  f1: 0,   dur: 0.08, vol: 0.03, rand: 15 },
  pickup: { type: 'sine',     f0: 250, f1: 700, dur: 0.12, vol: 0.06 },
  door:   { type: 'sawtooth', f0: 120, f1: 30,  dur: 0.4,  vol: 0.06 },
  deny:   { type: 'square',   f0: 150, f1: 90,  dur: 0.15, vol: 0.04 }
};

function playSound(name) {
  const s = SOUNDS[name];
  if (!s) return;
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') audioCtx.resume();

  const t = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  const filter = audioCtx.createBiquadFilter(); // глухой VHS-звук
  filter.type = 'lowpass';
  filter.frequency.value = 800;

  osc.type = s.type;
  osc.frequency.setValueAtTime(s.f0 + Math.random() * (s.rand || 0), t);
  if (s.f1) osc.frequency.exponentialRampToValueAtTime(s.f1, t + s.dur);
  gain.gain.setValueAtTime(s.vol, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + s.dur);

  osc.connect(filter); filter.connect(gain); gain.connect(audioCtx.destination);
  osc.start(t); osc.stop(t + s.dur);
}

// === 1b. ЗВУКОВАЯ СРЕДА И РАДИОПЕРЕХВАТЫ ===
// Все звуки синтезируются локально: нет дополнительных файлов и сетевых загрузок.
let facilityAudio = null;

function createFacilityAudio() {
  if (facilityAudio || !audioCtx) return facilityAudio;
  const ctx = audioCtx;
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);

  const lowpass = ctx.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = 260;
  lowpass.Q.value = 0.7;
  lowpass.connect(master);

  const humA = ctx.createOscillator();
  humA.type = "sine";
  humA.frequency.value = 48;
  const humGainA = ctx.createGain();
  humGainA.gain.value = 0.12;
  humA.connect(humGainA).connect(lowpass);
  humA.start();

  const humB = ctx.createOscillator();
  humB.type = "triangle";
  humB.frequency.value = 73;
  const humGainB = ctx.createGain();
  humGainB.gain.value = 0.035;
  humB.connect(humGainB).connect(lowpass);
  humB.start();

  const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const noiseData = noiseBuffer.getChannelData(0);
  for (let i = 0; i < noiseData.length; i++) noiseData[i] = (Math.random() * 2 - 1) * 0.22;
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer;
  noise.loop = true;
  const noiseFilter = ctx.createBiquadFilter();
  noiseFilter.type = "lowpass";
  noiseFilter.frequency.value = 180;
  const noiseGain = ctx.createGain();
  noiseGain.gain.value = 0.16;
  noise.connect(noiseFilter).connect(noiseGain).connect(master);
  noise.start();

  facilityAudio = { master, humA, humB, noise, ctx };
  return facilityAudio;
}

function setFacilityAmbience(active) {
  try {
    if (!audioCtx) {
      if (!active) return;
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
    const ambience = createFacilityAudio();
    if (!ambience) return;
    const volume = Math.max(0, Math.min(1, Number(window.__keterVolume ?? 0.7)));
    const target = active ? volume * 0.12 : 0;
    ambience.master.gain.cancelScheduledValues(audioCtx.currentTime);
    ambience.master.gain.setTargetAtTime(target, audioCtx.currentTime, active ? 1.8 : 0.25);
  } catch (error) {
    console.warn("[KETER] Не удалось обновить звуковую среду:", error);
  }
}

function playRadioStatic() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const ctx = audioCtx;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.42), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) * 0.55;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 1250;
    filter.Q.value = 0.8;
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(1, Number(window.__keterVolume ?? 0.7))) * 0.22;
    source.connect(filter).connect(gain).connect(ctx.destination);
    source.start();
  } catch (error) {
    // Радиосообщение останется доступным текстом, даже если Web Audio недоступен.
  }
}

const RADIO_INTERCEPTS = [
  { from: "ДЕЖУРНЫЙ ПОСТ · 03:12", message: "Пост D-12 вызывает контрольную. В коридоре B кто-то повторяет наши переговоры с задержкой в семь секунд. Камеры пустые. Повторяю: камеры пустые." },
  { from: "ДОКТОР ГИРС · ЗАПИСЬ", message: "Если вы слышите это сообщение, не отвечайте на канал семь. Передатчик принимает голос не из помещения, а из следующего цикла." },
  { from: "МОБИЛЬНАЯ ГРУППА · ОБРЫВ", message: "Нашли следы у лифта. Они ведут внутрь, хотя дверь всё время была закрыта. Кто-нибудь… выключите свет в коридоре." }
];

function playRadioIntercept(index) {
  const item = RADIO_INTERCEPTS[index % RADIO_INTERCEPTS.length];
  playRadioStatic();
  const state = window.playerState || (window.playerState = freshState());
  state.radioMessages = (Number(state.radioMessages) || 0) + 1;
  showToast("◉ " + item.from + "\n" + item.message, 10000);
}

// Короткая локальная сирена аварийного протокола; запускается только игровым событием.
function startFacilityAlarm(duration = 12) {
  facilityAlarmTimer = Math.max(facilityAlarmTimer, duration);
  eventPulseTimer = Math.max(eventPulseTimer, duration);
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    if (!facilityAlarmOscillator) {
      facilityAlarmOscillator = audioCtx.createOscillator();
      facilityAlarmGain = audioCtx.createGain();
      const filter = audioCtx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 920;
      filter.Q.value = 1.2;
      facilityAlarmOscillator.type = "sawtooth";
      facilityAlarmOscillator.frequency.value = 680;
      facilityAlarmGain.gain.value = 0;
      facilityAlarmOscillator.connect(filter).connect(facilityAlarmGain).connect(audioCtx.destination);
      facilityAlarmOscillator.start();
    }
    const volume = Math.max(0, Math.min(1, Number(window.__keterVolume ?? 0.7)));
    facilityAlarmGain.gain.setTargetAtTime(volume * 0.035, audioCtx.currentTime, 0.08);
  } catch (error) {
    console.warn("[KETER] Сирена недоступна:", error);
  }
}

function updateFacilityAlarm(delta, time) {
  if (facilityAlarmTimer <= 0) return;
  facilityAlarmTimer = Math.max(0, facilityAlarmTimer - delta);
  facilityAlarmPhase += delta * 2.8;
  if (facilityAlarmTimer <= 0) {
    setFacilityLockdown(false);
    if (facilityAlarmGain && audioCtx) facilityAlarmGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.22);
    showToast("ЛОКДАУН D-12 СНЯТ · АВТОМАТИЧЕСКИЙ ДОПУСК ВОССТАНОВЛЕН", 4200);
  }
  if (facilityAlarmOscillator && audioCtx && facilityAlarmGain) {
    const sweep = 560 + (Math.sin(facilityAlarmPhase) * 0.5 + 0.5) * 520;
    facilityAlarmOscillator.frequency.setTargetAtTime(sweep, audioCtx.currentTime, 0.06);
  }
  if (facilityAlarmTimer <= 0 && facilityAlarmGain && audioCtx) {
    facilityAlarmGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.18);
  }
}


function setFacilityLockdown(active) {
  const state = window.playerState || (window.playerState = freshState());
  state.lockdownActive = !!active;
  const lockdownDoor = doors && doors.doorL2;
  if (lockdownDoor) {
    lockdownDoor.userData.locked = !!active;
    if (lockdownDoor.userData.lamp && lockdownDoor.userData.lamp.material && lockdownDoor.userData.lamp.material.color) {
      lockdownDoor.userData.lamp.material.color.set(active ? 0xff2418 : 0x00ff66);
    }
  }
}

function releaseFacilityLockdown(manual = false) {
  setFacilityLockdown(false);
  facilityAlarmTimer = 0;
  if (facilityAlarmGain && audioCtx) facilityAlarmGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.18);
  if (manual) showToast("АВАРИЙНЫЙ ДОСТУП ПОДТВЕРЖДЁН · БЛОКИРОВКА L-2 СНЯТА", 4200);
}

function setFacilityPower(active) {
  const state = window.playerState || (window.playerState = freshState());
  state.powerRestored = !!active;
  const serviceDoor = doors && doors.doorService;
  if (serviceDoor) {
    serviceDoor.userData.locked = !active;
    if (serviceDoor.userData.lamp && serviceDoor.userData.lamp.material && serviceDoor.userData.lamp.material.color) {
      serviceDoor.userData.lamp.material.color.set(active ? 0x00ff66 : 0xff2418);
    }
  }
  const relay = interactiveItems.find(item => item && item.userData && item.userData.type === "powerRelay");
  if (relay && relay.userData.screen) {
    relay.userData.screen.material.emissive.set(active ? 0x0a7a3b : 0x7a2a10);
    relay.userData.screen.material.emissiveIntensity = active ? 1.15 : 0.65;
  }
  if (active) {
    flickers.forEach(f => { if (f && f.light) f.light.intensity = f.base; });
  }
}

// === 2. СЮЖЕТ И СОСТОЯНИЕ ===
const freshState = () => ({ keycardL1: false, keycardL2: false, logsFound: [], reactorDisabled: false, anomalySeen: false, radioMessages: 0, containmentOverride: false, lockdownActive: false, powerRestored: false });
window.playerState = freshState();
let loopCount = 1;

const personnelDossier = {
  title: "ДОСЬЕ ПЕРСОНАЛА ФОНДА",
  location: "Архив / доступ уровень 3",
  desc: [
    "ДОКТОР ГИРС (DR. GEARS) — исследователь и руководитель, известный холодным самообладанием, дисциплиной и аналитическим подходом. Обычно занимается оценкой рисков и организацией исследований.",
    "",
    "ДОКТОР ДЖЕК БРАЙТ / ЭЛИАС ШОУ — в старых архивах встречается имя Джек Брайт; в более новых материалах персонаж часто обозначается как Элиас Шоу. Исследователь с аномальным опытом, известный нестандартными решениями и склонностью нарушать протоколы.",
    "",
    "ДОКТОР АЛТО КЛЕФ (DR. ALTO CLEF) — специалист по взаимодействию с аномалиями и полевым операциям. Репутация непредсказуемого сотрудника сочетается с высокой практической эффективностью.",
    "",
    "ДОКТОР БЕНДЖАМИН КОНДРАКИ (DR. BENJAMIN KONDRAKI) — полевой исследователь, известный резким характером и готовностью действовать в опасных условиях. В историях Фонда часто появляется в конфликтах вокруг содержания SCP.",
    "",
    "СОВЕТ O5 — закрытая группа высшего руководства Фонда. Личности и состав Совета засекречены; он принимает стратегические решения по наиболее опасным объектам.",
    "",
    "Примечание: истории SCP создаются разными авторами и могут противоречить друг другу. Это краткий обзор известных персонажей, а не единая официальная биография."
  ].join("\n")
};

const storyData = {
  1: {
    title: "ГЛАВА 1: НАРУШЕНИЕ СОДЕРЖАНИЯ",
    location: "Сектор D-12",
    desc: "ИНЦИДЕНТ KETER-19 · 03:17. В секторе D-12 сорван протокол содержания. Связь с персоналом потеряна, камеры показывают пустые коридоры — даже там, где датчики фиксируют движение. Вы очнулись в грузовом лифте без воспоминаний о последних 47 минутах. Найдите карты доступа, исследуйте лаборатории, архив и технические уровни. Восстановите питание, прочитайте журнал дежурной смены и решите, верить ли голосу доктора Гирса: запись с вашим позывным датирована завтрашним днём.",
    choices: [
      { text: "Войти в комплекс (3D)", nextChapter: 2 },
      { text: "Открыть досье ключевых сотрудников Фонда", nextChapter: "PERSONNEL_DOSSIER" }
    ]
  },
  2: { title: "3D КОМПЛЕКС", is3D: true },
  3: {
    title: "ЭВАКУАЦИЯ · ПРОТОКОЛ «ЗЕРКАЛО»",
    location: "Внешний периметр / неизвестно",
    desc: "Ворота открываются, но снаружи нет ни леса, ни эвакуационной группы — только копия вашего коридора, уходящая в темноту. По внутренней связи доктор Гирс сообщает, что вас не было в списках персонала, а камеры наблюдения показывают, как вы входите в лифт ещё до начала аварии. Последняя строка журнала: «Субъект успешно покинул комплекс. Начать следующий цикл».",
    choices: [{ text: "Начать заново", nextChapter: 'RESET' }]
  }
};

function renderChapter(chapNum) {
  if (chapNum === 'RESET') {
    loopCount++;
    window.playerState = freshState();
    setFacilityLockdown(false);
    setFacilityPower(false);
    chapNum = 1;
  }

  if (chapNum === "PERSONNEL_DOSSIER") {
    document.getElementById("chapter-title").textContent = personnelDossier.title;
    document.getElementById("current-location").textContent = personnelDossier.location;
    document.getElementById("description").textContent = personnelDossier.desc;
    document.getElementById("loop-count").textContent = `#${loopCount} · АРХИВ`;

    const container = document.getElementById("buttons-container");
    container.innerHTML = "";
    [
      { text: "← Вернуться к досье инцидента", nextChapter: 1 },
      { text: "Войти в комплекс (3D)", nextChapter: 2 }
    ].forEach(choice => {
      const btn = document.createElement("button");
      btn.textContent = choice.text;
      btn.onclick = () => { playSound("click"); renderChapter(choice.nextChapter); };
      container.appendChild(btn);
    });
    return;
  }

  const data = storyData[chapNum];
  if (!data) return;
  if (data.is3D) { init3DMode(); return; }

  document.getElementById("chapter-title").textContent = data.title;
  document.getElementById("current-location").textContent = data.location || "KETER Facility";
  document.getElementById("description").textContent = data.desc;
  document.getElementById("loop-count").textContent = `#${loopCount}`;

  const container = document.getElementById("buttons-container");
  container.innerHTML = "";
  data.choices.forEach(choice => {
    const btn = document.createElement("button");
    btn.textContent = choice.text;
    btn.onclick = () => { playSound("click"); renderChapter(choice.nextChapter); };
    container.appendChild(btn);
  });
}
function generateKeycardTexture(levelStr, colorHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 320;
  const ctx = canvas.getContext('2d');
  const accent = colorHex;
  ctx.fillStyle = '#101619'; ctx.fillRect(0, 0, 512, 320);
  ctx.strokeStyle = accent; ctx.lineWidth = 12;
  ctx.strokeRect(8, 8, 496, 304);
  ctx.fillStyle = '#20292c'; ctx.fillRect(20, 24, 472, 56);
  ctx.fillStyle = accent; ctx.fillRect(20, 24, 9, 56);
  ctx.fillStyle = '#dce5e4'; ctx.font = 'bold 27px monospace';
  ctx.fillText('SCP FOUNDATION', 48, 61);
  ctx.fillStyle = '#080c0e'; ctx.fillRect(34, 105, 112, 86);
  ctx.strokeStyle = '#687579'; ctx.lineWidth = 5; ctx.strokeRect(34, 105, 112, 86);
  ctx.fillStyle = '#b6c0bd'; ctx.fillRect(49, 120, 82, 56);
  ctx.strokeStyle = '#596467'; ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(49 + i * 20, 120); ctx.lineTo(49 + i * 20, 176); ctx.stroke(); }
  ctx.fillStyle = '#f0f2ed'; ctx.font = 'bold 54px monospace';
  ctx.fillText('LEVEL ' + levelStr, 174, 160);
  ctx.fillStyle = accent; ctx.fillRect(174, 180, 280, 8);
  ctx.fillStyle = '#9aa7a6'; ctx.font = '20px monospace';
  ctx.fillText('D-12 // AUTHORIZED PERSONNEL', 174, 220);
  ctx.fillStyle = '#647174'; ctx.font = '16px monospace';
  ctx.fillText('PROPERTY OF SITE SECURITY', 34, 278);
  ctx.fillText('ID: D12-' + String(levelStr).padStart(2, '0') + '-7A91', 300, 278);
  const tex = new THREE.CanvasTexture(canvas);
  tex.encoding = THREE.sRGBEncoding;
  tex.anisotropy = 2;
  return tex;
}

// === 2b. ПРОЦЕДУРНЫЕ ТЕКСТУРЫ (рисуются на canvas, внешние файлы не нужны) ===
let MAT = null, dust = null, flickers = [];
// PBR detail maps are generated lazily only for desktop High/Ultra profiles.
let pbrDetailMaps = null;
let emergencyPulse = null;
let eventPulseTimer = 0;
let eventBlackoutTimer = 0;
let facilityAlarmTimer = 0;
let facilityAlarmPhase = 0;
let facilityAlarmOscillator = null;
let facilityAlarmGain = null;
let lastMinimapDraw = 0;
let lastLightUpdate = 0;
let lastDustUpdate = 0;
let lastMobileFrame = 0;
const rnd = Math.random;

function dataTexture(size, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d'), size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.encoding = THREE.LinearEncoding;
  const maxAnisotropy = renderer && renderer.capabilities
    ? Math.max(1, Math.min(2, renderer.capabilities.getMaxAnisotropy()))
    : 1;
  texture.anisotropy = maxAnisotropy;
  return texture;
}

// Procedural PBR detail maps: grayscale bump + roughness maps, kept separate
// from the albedo texture so color noise never becomes exaggerated relief.
function makeSurfaceMaps(kind) {
  // Layered procedural PBR maps: broad stains, fine aggregate, scratches and edge wear.
  // Keep these maps generated locally so the browser build has no external texture dependency.
  const bump = dataTexture(512, (g, size) => {
    const base = kind === 'concrete' ? 118 : kind === 'steel' ? 132 : kind === 'paint' ? 124 : 120;
    g.fillStyle = 'rgb(' + base + ',' + base + ',' + base + ')';
    g.fillRect(0, 0, size, size);

    // Fine grain and pits at several scales.
    for (let i = 0; i < (kind === 'concrete' ? 4200 : 2400); i++) {
      const v = Math.max(0, Math.min(255, base + (Math.random() - 0.5) * (kind === 'concrete' ? 76 : 48)));
      const alpha = kind === 'concrete' ? 0.18 : 0.13;
      g.fillStyle = 'rgba(' + Math.round(v) + ',' + Math.round(v) + ',' + Math.round(v) + ',' + alpha + ')';
      const w = 1 + Math.random() * (kind === 'concrete' ? 4 : 2);
      const h = kind === 'steel' ? 4 + Math.random() * 42 : 1 + Math.random() * 4;
      g.fillRect(Math.random() * size, Math.random() * size, w, h);
    }

    // Cloudy discoloration and damp marks for plaster/concrete/paint.
    if (kind === 'concrete' || kind === 'paint') {
      for (let i = 0; i < 28; i++) {
        const x = Math.random() * size, y = Math.random() * size;
        const rx = 8 + Math.random() * 54, ry = 6 + Math.random() * 38;
        const grad = g.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry));
        grad.addColorStop(0, 'rgba(35,39,37,0.22)');
        grad.addColorStop(0.62, 'rgba(65,68,64,0.09)');
        grad.addColorStop(1, 'rgba(190,190,190,0)');
        g.fillStyle = grad;
        g.save(); g.translate(x, y); g.scale(1, ry / Math.max(rx, ry));
        g.beginPath(); g.arc(0, 0, Math.max(rx, ry), 0, Math.PI * 2); g.fill(); g.restore();
      }
    }

    // Scratches, brushed metal grain, and occasional worn paint chips.
    if (kind === 'steel') {
      for (let i = 0; i < 160; i++) {
        const x = Math.random() * size, y = Math.random() * size;
        g.strokeStyle = Math.random() > 0.5 ? 'rgba(230,230,230,0.24)' : 'rgba(18,22,22,0.27)';
        g.lineWidth = 0.5 + Math.random() * 1.5;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 5, y + 8 + Math.random() * 70); g.stroke();
      }
      for (let i = 0; i < 30; i++) {
        g.fillStyle = Math.random() > 0.5 ? 'rgba(115,65,32,0.3)' : 'rgba(15,19,20,0.3)';
        g.fillRect(Math.random() * size, Math.random() * size, 2 + Math.random() * 8, 2 + Math.random() * 12);
      }
    } else if (kind === 'paint') {
      for (let i = 0; i < 45; i++) {
        const x = Math.random() * size, y = Math.random() * size;
        g.fillStyle = Math.random() > 0.5 ? 'rgba(35,38,36,0.24)' : 'rgba(225,220,205,0.18)';
        g.beginPath(); g.ellipse(x, y, 1 + Math.random() * 5, 1 + Math.random() * 3, Math.random(), 0, Math.PI * 2); g.fill();
      }
    }

    // Fine cracks in concrete, with small branches.
    if (kind === 'concrete') {
      g.lineWidth = 0.8;
      for (let i = 0; i < 24; i++) {
        let x = Math.random() * size, y = Math.random() * size;
        g.strokeStyle = Math.random() > 0.5 ? 'rgba(30,32,30,0.34)' : 'rgba(220,220,210,0.22)';
        g.beginPath(); g.moveTo(x, y);
        for (let k = 0; k < 7; k++) {
          x += (Math.random() - 0.5) * 28;
          y += 3 + Math.random() * 24;
          g.lineTo(x, y);
          if (k === 3 && Math.random() > 0.55) {
            g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 22, y + (Math.random() - 0.5) * 18); g.moveTo(x, y);
          }
        }
        g.stroke();
      }
    }
  });

  const roughness = dataTexture(256, (g, size) => {
    const base = kind === 'steel' ? 142 : kind === 'paint' ? 184 : 204;
    g.fillStyle = 'rgb(' + base + ',' + base + ',' + base + ')';
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 1800; i++) {
      const v = Math.max(0, Math.min(255, base + (Math.random() - 0.5) * 72));
      g.fillStyle = 'rgba(' + Math.round(v) + ',' + Math.round(v) + ',' + Math.round(v) + ',' + (kind === 'steel' ? 0.18 : 0.22) + ')';
      g.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 4, 1 + Math.random() * 4);
    }
    // Greasy hand marks and worn patches make roughness vary instead of looking uniformly plastic.
    for (let i = 0; i < 22; i++) {
      const x = Math.random() * size, y = Math.random() * size, r = 3 + Math.random() * 18;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(30,30,30,0.22)');
      grad.addColorStop(1, 'rgba(220,220,220,0)');
      g.fillStyle = grad; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  });
  return { bump, roughness };
}

function canvasTex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
  return t;
}
const fillBg = (g, s, col) => { g.fillStyle = col; g.fillRect(0, 0, s, s); };
function speckle(g, s, n, a) {
  for (let i = 0; i < n; i++) {
    const v = rnd() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},${rnd() * a})`;
    g.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 2, 1 + rnd() * 2);
  }
}
function stains(g, s, n, col) {
  for (let i = 0; i < n; i++) {
    const x = s * 0.15 + rnd() * s * 0.7, y = s * 0.15 + rnd() * s * 0.7, r = s * 0.05 + rnd() * s * 0.12;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}
function cracks(g, s, n) {
  g.strokeStyle = 'rgba(10,10,10,0.8)'; g.lineWidth = 1.5;
  for (let i = 0; i < n; i++) {
    let x = s * 0.2 + rnd() * s * 0.6, y = s * 0.1 + rnd() * s * 0.3;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 8; k++) { x += (rnd() - 0.5) * 40; y += 10 + rnd() * 25; g.lineTo(x, y); }
    g.stroke();
  }
}

/**
 * Lightweight procedural grime layer. All maps are generated locally at 256-512px,
 * so the scene needs no extra downloads and has no third-party texture licensing burden.
 */
function distressSurface(g, s, kind) {
  // Dusty, uneven mottling with no large repeated circular blobs.
  const grimeCount = kind === 'concrete' ? 48 : 30;
  for (let i = 0; i < grimeCount; i++) {
    const x = rnd() * s, y = rnd() * s;
    const rx = s * (0.012 + rnd() * 0.045), ry = s * (0.008 + rnd() * 0.035);
    const gr = g.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry));
    gr.addColorStop(0, kind === 'metal' || kind === 'door'
      ? 'rgba(65,24,8,0.36)' : 'rgba(8,9,8,0.34)');
    gr.addColorStop(0.58, kind === 'metal' || kind === 'door'
      ? 'rgba(83,37,13,0.18)' : 'rgba(10,12,11,0.17)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.save(); g.translate(x, y); g.scale(1, ry / Math.max(rx, ry)); g.beginPath();
    g.arc(0, 0, Math.max(rx, ry), 0, Math.PI * 2); g.fill(); g.restore();
  }

  // Rust: concentrated near seams and edges on painted/metal surfaces.
  if (kind === 'metal' || kind === 'door' || kind === 'rack' || kind === 'cab') {
    for (let i = 0; i < 18; i++) {
      const x = rnd() * s, y = rnd() * s, len = s * (0.025 + rnd() * 0.14);
      g.strokeStyle = ['rgba(112,48,15,0.62)','rgba(150,65,20,0.42)','rgba(49,25,13,0.55)'][i % 3];
      g.lineWidth = 1 + rnd() * (kind === 'metal' ? 5 : 3);
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 7, Math.min(s, y + len)); g.stroke();
      g.fillStyle = 'rgba(128,55,18,0.25)';
      g.fillRect(Math.max(0, x - 2), Math.max(0, y - 2), 3 + rnd() * 5, 4 + rnd() * 12);
    }
  }

  // Dark dried blood smears and thin downward runs, deliberately restrained.
  if (kind !== 'rack') {
    for (let i = 0; i < (kind === 'concrete' ? 8 : 4); i++) {
      const x = rnd() * s, y = s * (0.12 + rnd() * 0.72);
      const len = s * (0.025 + rnd() * 0.12);
      g.strokeStyle = ['rgba(72,5,8,0.48)','rgba(103,10,13,0.34)','rgba(35,3,5,0.46)'][i % 3];
      g.lineWidth = 1 + rnd() * (kind === 'concrete' ? 5 : 3);
      g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + 2, y + len * .25, x - 2, y + len * .7, x + (rnd() - .5) * 4, Math.min(s, y + len)); g.stroke();
      g.fillStyle = 'rgba(63,4,8,0.24)';
      g.beginPath(); g.ellipse(x, y, 3 + rnd() * 8, 2 + rnd() * 5, rnd(), 0, Math.PI * 2); g.fill();
    }
  }

  if (kind === 'concrete' || kind === 'door') {
    // Hairline fractures with short branches, plus chipped plaster at edges.
    g.strokeStyle = 'rgba(12,13,12,0.72)'; g.lineWidth = 1;
    for (let i = 0; i < (kind === 'concrete' ? 10 : 5); i++) {
      let x = rnd() * s, y = rnd() * s;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 5; k++) {
        x += (rnd() - .5) * 22; y += (rnd() - .5) * 26;
        g.lineTo(x, y);
        if (k === 2 && rnd() > .45) {
          g.moveTo(x, y); g.lineTo(x + (rnd() - .5) * 24, y + (rnd() - .5) * 20);
          g.moveTo(x, y);
        }
      }
      g.stroke();
    }
    g.fillStyle = 'rgba(12,12,11,0.28)';
    g.fillRect(0, s * .88, s, s * .12);
    g.fillStyle = 'rgba(150,145,130,0.08)';
    for (let i = 0; i < 12; i++) g.fillRect(rnd() * s, rnd() * s, 2 + rnd() * 8, 1 + rnd() * 4);
  }
}

const TEX = {
  concrete: () => canvasTex(512, (g, s) => {
    fillBg(g, s, '#393b39'); speckle(g, s, 650, 0.035); distressSurface(g, s, 'concrete');
    // Ровные бетонные панели вместо больших радиальных пятен, которые на стенах
    // выглядели как повторяющиеся белые круги при близкой раскладке UV.
    g.strokeStyle = 'rgba(15,18,18,0.22)'; g.lineWidth = 2;
    g.strokeRect(2, 2, s - 4, s - 4);
    g.strokeStyle = 'rgba(230,232,228,0.08)'; g.lineWidth = 1;
    g.strokeRect(7, 7, s - 14, s - 14);
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, s - 3, s, 3); g.fillRect(0, 0, 3, s); // стыки плит
  }),
  metal: () => canvasTex(512, (g, s) => {
    fillBg(g, s, '#2b2f33'); const p = s / 2;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const x = i * p, y = j * p;
      g.fillStyle = `hsl(210,6%,${20 + rnd() * 6}%)`; g.fillRect(x + 3, y + 3, p - 6, p - 6);
      g.strokeStyle = 'rgba(255,255,255,0.12)'; g.strokeRect(x + 5, y + 5, p - 10, p - 10);
      g.fillStyle = '#15171a';
      [[14, 14], [p - 14, 14], [14, p - 14], [p - 14, p - 14]].forEach(([a, b]) => { g.beginPath(); g.arc(x + a, y + b, 4, 0, 7); g.fill(); });
    }
    speckle(g, s, 650, 0.06); distressSurface(g, s, 'metal');
    g.strokeStyle = 'rgba(255,255,255,0.1)';
    for (let i = 0; i < 14; i++) { const x = rnd() * s, y = rnd() * s; g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd() * 40 - 20, y + rnd() * 40 - 20); g.stroke(); }
  }),
  door: () => canvasTex(256, (g, s) => {
    fillBg(g, s, '#4a5750'); g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 4; g.strokeRect(24, 24, s - 48, s - 48);
    g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 2; g.strokeRect(28, 28, s - 56, s - 56);
    speckle(g, s, 700, 0.07); stains(g, s, 3, 'rgba(20,10,0,0.24)'); distressSurface(g, s, 'door');
    g.fillStyle = '#d9a400'; g.fillRect(0, s - 14, s, 8);
  }),
  wood: () => canvasTex(256, (g, s) => {
    fillBg(g, s, '#3a281c');
    for (let i = 0; i < 70; i++) {
      g.strokeStyle = `rgba(${rnd() < 0.5 ? 20 : 90},${rnd() < 0.5 ? 10 : 55},10,${0.15 + rnd() * 0.25})`; g.lineWidth = 1 + rnd() * 2;
      const x = rnd() * s; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + rnd() * 14 - 7, s / 3, x + rnd() * 14 - 7, 2 * s / 3, x, s); g.stroke();
    }
    speckle(g, s, 1500, 0.25);
    distressSurface(g, s, 'concrete');
  }),
  rack: () => canvasTex(256, (g, s) => {
    fillBg(g, s, '#1f2327');
    for (let y = 12; y < s - 10; y += 32) {
      g.fillStyle = '#0b0d0f'; g.fillRect(14, y, s - 28, 22);
      for (let x = 22; x < s - 40; x += 7) { g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(x, y + 4, 3, 14); }
      g.fillStyle = rnd() < 0.5 ? '#0f0' : '#f80'; g.fillRect(s - 30, y + 8, 6, 6);
    }
    speckle(g, s, 2000, 0.3); distressSurface(g, s, 'rack');
  }),
  cab: () => canvasTex(512, (g, s) => {
    // Сталь лифта: спокойная базовая поверхность, мелкие потёртости вместо
    // контрастных чёрно-белых точек, которые выглядели как грязный камуфляж.
    const base = g.createLinearGradient(0, 0, s, 0);
    base.addColorStop(0, '#292f33');
    base.addColorStop(0.48, '#41474a');
    base.addColorStop(1, '#252a2e');
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    g.fillStyle = 'rgba(0,0,0,0.24)'; g.fillRect(0, 0, s, 7); g.fillRect(0, s - 7, s, 7);
    g.strokeStyle = 'rgba(0,0,0,0.62)'; g.lineWidth = 2;
    g.strokeRect(3, 3, s - 6, s - 6);
    g.strokeStyle = 'rgba(190,198,199,0.09)'; g.lineWidth = 1;
    g.strokeRect(8, 8, s - 16, s - 16);
    g.beginPath(); g.moveTo(s / 2, 4); g.lineTo(s / 2, s - 4); g.stroke();
    // Тонкие вертикальные шлифовальные следы.
    for (let i = 0; i < 90; i++) {
      const x = rnd() * s, y = rnd() * s, h = 5 + rnd() * 54;
      g.strokeStyle = rnd() < 0.7 ? 'rgba(0,0,0,0.10)' : 'rgba(210,216,215,0.07)';
      g.lineWidth = 1 + rnd() * 1.2;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 3, Math.min(s, y + h)); g.stroke();
    }
    // Редкие пятна влаги и следы эксплуатации.
    stains(g, s, 2, 'rgba(8,12,14,0.24)'); distressSurface(g, s, 'cab');
    speckle(g, s, 220, 0.035);
    // Технические панели и крепёж.
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(20, 20, s - 40, 2); g.fillRect(20, s - 22, s - 40, 2);
    g.fillStyle = 'rgba(210,215,213,0.18)';
    [[14,14],[s-14,14],[14,s-14],[s-14,s-14]].forEach(([x,y]) => {
      g.beginPath(); g.arc(x, y, 2.4, 0, Math.PI * 2); g.fill();
    });
  }),
  cloth: () => canvasTex(256, (g, s) => {
    fillBg(g, s, '#aeb6b4');
    for (let y = 0; y < s; y += 4) { g.fillStyle = 'rgba(0,0,0,0.05)'; g.fillRect(0, y, s, 1); }
    g.fillStyle = 'rgba(40,80,130,0.5)'; g.fillRect(0, s * 0.4, s, 16);
    speckle(g, s, 1800, 0.20); stains(g, s, 3, 'rgba(120,20,15,0.3)'); distressSurface(g, s, 'cloth');
  }),
  statue: () => canvasTex(256, (g, s) => { // SCP-173: бетон с потёками краски
    fillBg(g, s, '#8b8576'); speckle(g, s, 6000, 0.4);
    for (let i = 0; i < 9; i++) {
      g.strokeStyle = ['rgba(200,90,20,0.55)', 'rgba(40,110,150,0.5)', 'rgba(120,40,30,0.5)'][i % 3]; g.lineWidth = 3 + rnd() * 6;
      const x = rnd() * s; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + rnd() * 30 - 15, s); g.stroke();
    }
    cracks(g, s, 3); stains(g, s, 3, 'rgba(60,20,10,0.4)');
  }),
  keterBase: () => canvasTex(256, (g, s) => { fillBg(g, s, '#0c0608'); stains(g, s, 8, 'rgba(60,8,8,0.5)'); speckle(g, s, 4000, 0.3); }),
  keterVein: () => canvasTex(256, (g, s) => {
    fillBg(g, s, '#000'); g.strokeStyle = '#ff2a10';
    for (let i = 0; i < 14; i++) {
      g.lineWidth = 1 + rnd() * 3; let x = rnd() * s, y = rnd() * s; g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += rnd() * 60 - 30; y += rnd() * 60 - 30; g.lineTo(x, y); }
      g.stroke();
    }
  }),
  ceil: () => canvasTex(256, (g, s) => {
    fillBg(g, s, '#23272b'); g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 4; g.strokeRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,255,255,0.06)'; g.lineWidth = 2; g.strokeRect(6, 6, s - 12, s - 12);
    speckle(g, s, 900, 0.08); distressSurface(g, s, 'concrete');
  })
};

function loadImageTexture(path, material, repeatX = 1, repeatY = 1) {
  // Загружаем цветовую карту. Не используем её же как bumpMap:
  // яркие/тёмные пятна albedo иначе превращаются в грубые физические бугры.
  const loader = new THREE.TextureLoader();
  loader.load(
    path,
    texture => {
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(repeatX, repeatY);
      texture.encoding = THREE.sRGBEncoding;
      texture.needsUpdate = true;

      // Заменяем только цветовой слой; bump/normal map подключаются отдельно,
      // когда в проекте есть специально подготовленные карты рельефа.
      material.map = texture;
      material.needsUpdate = true;
      console.info("[KETER] Текстура загружена:", path);
    },
    undefined,
    error => console.warn("[KETER] Не удалось загрузить текстуру " + path + "; оставляем процедурную.", error)
  );
}

function buildMaterials() {
  // PBR-слой без внешних загрузок: процедурные карты уже входят в сборку.
  // Используем только цветовые карты — без тяжёлых normal/bump и динамических теней.
  wallMaterial = new THREE.MeshStandardMaterial({
    color: 0xd8d8d8, roughness: 0.96, metalness: 0.02
  });
  floorMaterial = new THREE.MeshStandardMaterial({
    color: 0x777777, roughness: 0.92, metalness: 0.12
  });
  doorMaterial = new THREE.MeshStandardMaterial({
    color: 0xc4c8c2, roughness: 0.86, metalness: 0.18
  });
  tableMaterial = new THREE.MeshStandardMaterial({
    color: 0xb8b8b8, roughness: 0.88, metalness: 0.16
  });
  serverMaterial = new THREE.MeshStandardMaterial({
    color: 0xb0b6b8, roughness: 0.76, metalness: 0.3
  });

  MAT = {
    ceil: new THREE.MeshStandardMaterial({
      color: 0xbfc5c7, roughness: 0.96, metalness: 0.04
    }),
    cab: new THREE.MeshStandardMaterial({
      color: 0xd0d0d0, roughness: 0.86, metalness: 0.2
    }),
    bed: new THREE.MeshStandardMaterial({
      color: 0x777f7c, roughness: 0.98, metalness: 0
    }),
    statue: new THREE.MeshStandardMaterial({
      color: 0x827b6d, roughness: 0.98, metalness: 0
    }),
    keter: new THREE.MeshStandardMaterial({
      color: 0x090708, roughness: 0.32, metalness: 0.18,
      emissive: 0x4b090b, emissiveIntensity: 0.42
    }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x88aacc, transparent: true, opacity: 0.15, roughness: 0.1
    }),
    tank: new THREE.MeshStandardMaterial({
      color: 0x66ffaa, transparent: true, opacity: 0.25, roughness: 0.1
    }),
    liquid: new THREE.MeshBasicMaterial({ color: 0x22cc66 }),
    orange: new THREE.MeshStandardMaterial({
      color: 0xb85a10, roughness: 0.8
    })
  };

  // Canvas textures are local, cached by the browser and generated only once per scene.
  const surfaceTextures = {
    concrete: TEX.concrete(),
    metal: TEX.metal(),
    door: TEX.door(),
    cab: TEX.cab(),
    ceiling: TEX.ceil()
  };
  const maxAnisotropy = renderer && renderer.capabilities
    ? Math.max(1, Math.min(2, renderer.capabilities.getMaxAnisotropy()))
    : 1;
  Object.values(surfaceTextures).forEach(texture => {
    texture.anisotropy = maxAnisotropy;
    texture.needsUpdate = true;
  });

  wallMaterial.map = surfaceTextures.concrete;
  floorMaterial.map = surfaceTextures.concrete.clone();
  floorMaterial.map.repeat.set(42, 68);
  floorMaterial.map.needsUpdate = true;
  doorMaterial.map = surfaceTextures.door;
  tableMaterial.map = surfaceTextures.metal;
  serverMaterial.map = surfaceTextures.metal;
  MAT.ceil.map = surfaceTextures.ceiling;
  MAT.cab.map = surfaceTextures.cab;

  // Preserve the same texture scale on the lower technical floors.
  MAT.surfaceTextures = surfaceTextures;
}

// Физически масштабируем UV по каждой грани. 4 world units = один повтор,
// поэтому рисунок сохраняет масштаб и не превращается в растянутую картинку.
function scaleBoxUV(geo, w, h, d, tile = 4) {
  const uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  if (!uv || uv.count < 24) return;

  for (let face = 0; face < 6; face++) {
    const [faceWidth, faceHeight] = dims[face];
    for (let corner = 0; corner < 4; corner++) {
      const index = face * 4 + corner;
      uv.setXY(
        index,
        uv.getX(index) * faceWidth / tile,
        uv.getY(index) * faceHeight / tile
      );
    }
  }
  uv.needsUpdate = true;
}

function makeDust() { // мелкая пыль и редкие частицы в лучах фонаря
  const n = 300, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (rnd() - 0.5) * 22;
    pos[i * 3 + 1] = 0.08 + rnd() * 2.8;
    pos[i * 3 + 2] = -9 + rnd() * 88;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0x87948b, size: 0.018, transparent: true, opacity: 0.2,
    depthWrite: false, sizeAttenuation: true
  }));
  world.add(pts);
  return pts;
}

// === 3. 3D ДВИЖОК ===
let scene, camera, renderer, flashlight, world, hintEl, toastEl, firstPersonRig;
let initialized = false;
let flashlightOn = true, battery = 100;
let lowBatteryStaticPlayed = false;
let wakeupProgress = 0;
let wakeupActive = false;
let moveForward = false, moveBackward = false, moveLeft = false, moveRight = false, isSprinting = false;
let prevTime = performance.now();
const velocity = new THREE.Vector3();
let headBobTimer = 0, stepReady = true, toastTimer = null;

let walls = [];            // { mesh, box } — боксы считаются один раз
let interactiveItems = [];
let eventTriggers = [];
let doors = {};
let openingDoors = [];     // двери в процессе анимации
let pickupAnimations = [];  // короткая анимация подбора предметов
let wallMaterial, floorMaterial, doorMaterial, tableMaterial, serverMaterial;

const isLocked = () => {
  const canvas = renderer && renderer.domElement;
  return document.pointerLockElement === document.body ||
    (!!canvas && document.pointerLockElement === canvas);
};

function showToast(text, ms = 2500) {
  toastEl.textContent = text;
  toastEl.style.opacity = 1;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.style.opacity = 0), ms);
}

// === Персонаж от первого лица: рукава SCP-охраны, броня и ручной фонарь ===
function createFirstPersonRig() {
  const rig = new THREE.Group();
  rig.name = 'KETER_FirstPerson_SCP_Security_Rig';

  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x20272a, roughness: 0.94, metalness: 0.04 });
  const armorMat = new THREE.MeshStandardMaterial({ color: 0x111719, roughness: 0.78, metalness: 0.22 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x090d0e, roughness: 0.98 });
  const seamMatFP = new THREE.MeshStandardMaterial({ color: 0x414a4b, roughness: 0.86, metalness: 0.12 });
  const patchMat = new THREE.MeshStandardMaterial({ color: 0x8b1d20, roughness: 0.9 });
  const lensMat = new THREE.MeshStandardMaterial({ color: 0x9aa9a4, roughness: 0.25, metalness: 0.7, emissive: 0x15201d, emissiveIntensity: 0.3 });

  const addBox = (w, h, d, mat, x, y, z, rz = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.z = rz;
    mesh.frustumCulled = false;
    rig.add(mesh);
    return mesh;
  };

  // Forearms sit low in frame so they don't cover the crosshair or exploration view.
  addBox(0.23, 0.31, 0.62, sleeveMat, -0.48, -0.53, -1.03, -0.22);
  addBox(0.24, 0.31, 0.62, sleeveMat,  0.43, -0.54, -0.98,  0.18);

  // Reinforced elbow / wrist plates and muted red unit patch.
  addBox(0.245, 0.09, 0.24, armorMat, -0.48, -0.42, -0.91, -0.22);
  addBox(0.255, 0.085, 0.23, armorMat,  0.43, -0.43, -0.88,  0.18);
  addBox(0.09, 0.07, 0.012, patchMat, -0.48, -0.49, -0.713, -0.22);
  addBox(0.25, 0.08, 0.13, seamMatFP, -0.48, -0.67, -1.18, -0.22);
  addBox(0.25, 0.08, 0.13, seamMatFP,  0.43, -0.67, -1.12,  0.18);

  // Gloves and knuckle guards.
  addBox(0.22, 0.16, 0.22, gloveMat, -0.43, -0.62, -1.32, -0.12);
  addBox(0.23, 0.16, 0.22, gloveMat,  0.39, -0.62, -1.28,  0.10);
  addBox(0.19, 0.045, 0.12, armorMat, -0.43, -0.55, -1.34, -0.12);
  addBox(0.19, 0.045, 0.12, armorMat,  0.39, -0.55, -1.30,  0.10);

  // Compact, low-poly handheld flashlight in the right hand.
  const torch = new THREE.Group();
  torch.position.set(0.38, -0.56, -1.42);
  torch.rotation.x = -0.06;
  torch.rotation.z = -0.08;
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.052, 0.34, 8), armorMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.z = -0.04;
  torch.add(barrel);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.052, 0.09, 8), seamMatFP);
  head.rotation.x = Math.PI / 2;
  head.position.z = -0.22;
  torch.add(head);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.052, 10), lensMat);
  lens.position.z = -0.268;
  torch.add(lens);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.09, 0.12), gloveMat);
  grip.position.set(0, -0.075, 0.045);
  torch.add(grip);
  rig.add(torch);
  rig.userData.torchLens = lens;

  // Extra tactical details: segmented forearm guards, stitched seams and unit insignia.
  const addPlate = (w, h, d, mat, x, y, z, rz = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.z = rz;
    mesh.frustumCulled = false;
    rig.add(mesh);
    return mesh;
  };
  addPlate(0.19, 0.055, 0.39, seamMatFP, -0.48, -0.405, -1.02, -0.22);
  addPlate(0.20, 0.055, 0.39, seamMatFP,  0.43, -0.415, -0.98,  0.18);
  addPlate(0.13, 0.035, 0.22, armorMat, -0.48, -0.355, -1.04, -0.22);
  addPlate(0.14, 0.035, 0.22, armorMat,  0.43, -0.365, -1.00,  0.18);
  addPlate(0.12, 0.075, 0.035, patchMat, -0.48, -0.49, -0.79, -0.22);
  addPlate(0.12, 0.075, 0.035, patchMat,  0.43, -0.50, -0.75,  0.18);
  // Reinforced glove fingers and thumbs add a more believable first-person silhouette.
  for (let i = 0; i < 3; i++) {
    const offset = (i - 1) * 0.052;
    addPlate(0.038, 0.075, 0.105, gloveMat, -0.43 + offset, -0.665, -1.405, -0.12);
    addPlate(0.038, 0.075, 0.105, gloveMat,  0.39 + offset, -0.665, -1.365,  0.10);
  }
  addPlate(0.055, 0.12, 0.09, gloveMat, -0.555, -0.635, -1.34, -0.42);
  addPlate(0.055, 0.12, 0.09, gloveMat,  0.515, -0.635, -1.30,  0.42);

  rig.position.set(0, 0, 0);
  rig.renderOrder = 2;
  rig.traverse(obj => {
    if (obj.isMesh) {
      obj.frustumCulled = false;
      obj.renderOrder = 2;
      obj.castShadow = false;
      obj.receiveShadow = false;
      if (obj.material) obj.material.depthWrite = true;
    }
  });
  camera.add(rig);
  return rig;
}

function init3DMode() {
  document.getElementById("text-game").classList.add("hidden");
  const container = document.getElementById("three-container");
  container.classList.remove("hidden");

  // Однократная инициализация: рендерер, слушатели, фонарик — не дублируются при рестарте
  if (!initialized) {
    container.style.filter = "contrast(1.07) brightness(0.94) sepia(0.04) saturate(0.82)";

    scene = new THREE.Scene();
    // Lift the baseline visibility for integrated laptop GPUs/displays.
    scene.background = new THREE.Color(0x111719);
    scene.fog = new THREE.FogExp2(0x111719, 0.034);

    camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.rotation.order = 'YXZ'; // yaw отдельно от pitch: взгляд вверх не замедляет ходьбу

    const touchDevice = (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) ||
      Number(navigator.maxTouchPoints || 0) > 0;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !touchDevice, alpha: false, depth: true, stencil: false,
        powerPreference: touchDevice ? "low-power" : "high-performance"
      });
    } catch (error) {
      if (window.__keterReportError) window.__keterReportError("Устройство не смогло создать WebGL-контекст", error);
      console.error("[KETER] WebGL initialization failed:", error);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, touchDevice ? 0.7 : 1.1));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = false;
    renderer.shadowMap.type = THREE.BasicShadowMap;
    renderer.physicallyCorrectLights = false;
    renderer.setSize(window.innerWidth, window.innerHeight);
    container.appendChild(renderer.domElement);
    renderer.domElement.addEventListener("webglcontextlost", event => {
      event.preventDefault();
      if (window.__keterReportError) window.__keterReportError("Потерян WebGL-контекст", "Снизьте графическую нагрузку и перезапустите игру.");
    });

    buildMaterials();

    flashlight = new THREE.SpotLight(0xddeeff, 260, 32, Math.PI / 4.2, 0.58, 1.7);
    flashlight.position.set(0, 0, 0);
    flashlight.castShadow = false; // Динамические тени от фонаря отключены для стабильного FPS.
    flashlight.target.position.set(0, 0, -1); // камера смотрит в -Z
    camera.add(flashlight, flashlight.target);
    scene.add(camera);
    firstPersonRig = createFirstPersonRig();
    flashlight.position.set(0.38, -0.48, -1.28);
    flashlight.target.position.set(0.38, -0.44, -5.5);
    scene.add(new THREE.HemisphereLight(0x71818b, 0x100f0d, touchDevice ? 0.55 : 0.42));
    scene.add(new THREE.AmbientLight(0x6d777b, touchDevice ? 0.2 : 0.12));

    // Подсказки поверх игры (вместо alert, который ломал pointer lock)
    const base = "position:absolute;left:50%;transform:translateX(-50%);padding:10px 18px;" +
      "background:rgba(5,5,8,.9);border:1px solid #00ff66;color:#00ff66;font-size:14px;pointer-events:none;";
    toastEl = document.createElement('div');
    toastEl.style.cssText = base + "bottom:90px;opacity:0;transition:opacity .3s;";
    hintEl = document.createElement('div');
    hintEl.className = "keter-mouse-hint";
    hintEl.style.cssText = base + "top:50%;margin-top:40px;";
    hintEl.textContent = "Кликните, чтобы управлять";
    container.append(toastEl, hintEl);
     const fx = document.createElement('div'); // VHS film grain, scanlines and signal tracking
     fx.className = 'keter-vhs-overlay';
     fx.setAttribute('aria-hidden', 'true');
     container.append(fx);

    // Request pointer lock from the actual game surface. Some laptop browsers
    // reject locking the document body; the canvas is the most reliable target.
    const requestGamePointerLock = () => {
      const target = renderer && renderer.domElement ? renderer.domElement : container;
      try {
        const result = target.requestPointerLock();
        if (result && typeof result.catch === "function") {
          result.catch(error => {
            console.warn("[KETER] Pointer lock was denied; click the game view again.", error);
            if (hintEl) {
              hintEl.textContent = "Кликните по экрану игры ещё раз, чтобы захватить мышь";
              hintEl.style.display = "block";
            }
          });
        }
      } catch (error) {
        console.warn("[KETER] Pointer lock is unavailable.", error);
        if (hintEl) {
          hintEl.textContent = "Захват мыши недоступен — попробуйте открыть игру в окне";
          hintEl.style.display = "block";
        }
      }
    };
    // Один обработчик на canvas: двойной вызов через bubbling раньше мог
    // отправлять два конкурирующих запроса Pointer Lock и оставлять управление неактивным.
    if (!window.matchMedia || !window.matchMedia("(pointer: coarse)").matches) {
      renderer.domElement.addEventListener("click", requestGamePointerLock);
    }
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('keydown', (e) => {
      // Не повторяем одноразовые действия, пока клавиша удерживается.
      if (e.repeat && (e.code === 'KeyF' || e.code === 'KeyE')) return;
      onKey(e.code, true);
    });
    document.addEventListener('keyup', (e) => onKey(e.code, false));
    window.addEventListener('blur', () => { moveForward = moveBackward = moveLeft = moveRight = isSprinting = false; });
    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });
    initialized = true;
  }

  // Сброс мира и игрока при каждом входе
  if (world) scene.remove(world);
  world = new THREE.Group();
  scene.add(world);
  build10ZonesMap();

  // The following detail props are assembled in init3DMode, outside the map
  // builder's local helper scope, so give them a small equivalent box helper.
  const box = (mat, w, h, d, x, y, z, solid = false) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    scaleBoxUV(geo, w, h, d);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    world.add(mesh);
    if (solid) walls.push({ mesh, box: new THREE.Box3().setFromObject(mesh) });
    return mesh;
  };

  // Emergency beacon: a restrained red pulse adds depth and a clear horror cue.
  const beaconHousing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.2, 0.12, 10),
    new THREE.MeshStandardMaterial({ color: 0x24292a, roughness: 0.72, metalness: 0.48 })
  );
  beaconHousing.position.set(0, 2.88, 12);
  world.add(beaconHousing);
  const beaconLens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.115, 0.14, 0.08, 10),
    new THREE.MeshStandardMaterial({
      color: 0x4b1110, emissive: 0xff2418, emissiveIntensity: 0.55,
      roughness: 0.35, metalness: 0.12
    })
  );
  beaconLens.position.set(0, 2.78, 12);
  world.add(beaconLens);
  emergencyPulse = new THREE.PointLight(0xff2518, 0.2, 15, 2);
  emergencyPulse.position.set(0, 2.68, 12);
  world.add(emergencyPulse);

  createDistantApparition();

  battery = 100; flashlightOn = true; flashlight.intensity = 5.0;
  if (firstPersonRig && firstPersonRig.userData.torchLens) firstPersonRig.userData.torchLens.material.emissiveIntensity = 0.3;
  velocity.set(0, 0, 0); openingDoors = [];
  camera.position.set(0, floorHeightAt(0, -8) + 0.72, -8);
  camera.rotation.set(0.22, Math.PI, 0); // first-person: видны руки охраны и ручной фонарь
  if (firstPersonRig) firstPersonRig.visible = true;
  wakeupProgress = 0;
  wakeupActive = true;
  showToast("ИНЦИДЕНТ KETER-19: лифт остановлен. Найдите карту L-1 и проверьте архивные терминалы.", 5200);
  const batteryHUD = document.getElementById("battery-level");
  batteryHUD.textContent = "100%";
  batteryHUD.classList.remove("battery-low", "battery-critical");
  prevTime = performance.now();
  updateInventoryHUD();
  animate3D();

  // --- Инженерные детали окружения: кабель-каналы, вентиляционные решётки и сливные трапы ---
  // Мелкие геометрические элементы добавляют масштаб и читаемые силуэты без тяжёлых моделей.
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x343b3d, roughness: 0.82, metalness: 0.38 });
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0x59615f, roughness: 0.7, metalness: 0.52 });
  const grateMat = new THREE.MeshStandardMaterial({ color: 0x252b2c, roughness: 0.88, metalness: 0.28 });

  // Длинные кабельные лотки под потолком главного коридора.
  [-4.18, 4.18].forEach((x, i) => {
    box(trimMat, 0.16, 0.13, 68, x, 2.92, 38, false);
    box(edgeMat, 0.035, 0.035, 68, x + (i ? -0.1 : 0.1), 2.84, 38, false);
    for (let z = 8; z < 72; z += 8) {
      box(edgeMat, 0.24, 0.035, 0.12, x, 2.82, z, false);
    }
  });

  // Защитные плинтусы по стенам, с перерывами у дверных проёмов.
  [-4.72, 4.72].forEach(x => {
    [[3, 24], [28, 31], [34, 38], [41, 76]].forEach(([z1, z2]) => {
      box(trimMat, 0.055, 0.18, z2 - z1, x, 0.11, (z1 + z2) / 2, false);
      box(edgeMat, 0.06, 0.025, z2 - z1, x, 0.19, (z1 + z2) / 2, false);
    });
  });

  // Напольные сливные решётки — небольшие, тёмные и не перекрывают движение.
  for (let z = 12; z <= 68; z += 14) {
    box(grateMat, 1.05, 0.025, 0.34, 0, 0.025, z, false);
    for (let k = -4; k <= 4; k++) {
      box(edgeMat, 0.018, 0.012, 0.29, k * 0.11, 0.041, z, false);
    }
  }

  // Вентиляционные панели на отдельных стенах, с настоящей глубиной между ламелями.
  [17, 43, 63].forEach(z => {
    box(trimMat, 0.045, 0.58, 1.05, 4.70, 2.25, z, false);
    for (let k = 0; k < 7; k++) {
      box(edgeMat, 0.065, 0.035, 0.91, 4.66, 2.02 + k * 0.075, z, false);
    }
  });

  // --- Новый слой интерьерных объектов: лабораторные приборы, медоборудование и сервисные шкафы ---
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x343d40, roughness: 0.68, metalness: 0.42 });
  const rubberMat = new THREE.MeshStandardMaterial({ color: 0x171b1c, roughness: 0.96, metalness: 0.02 });
  const screenMat = new THREE.MeshStandardMaterial({ color: 0x142923, roughness: 0.35, metalness: 0.12, emissive: 0x0b3829, emissiveIntensity: 0.55 });
  const ceramicMat = new THREE.MeshStandardMaterial({ color: 0x9ca6a3, roughness: 0.7, metalness: 0.05 });

  // Lab bench: reagent holders, a sealed sample case, and a low-profile monitor.
  box(panelMat, 0.12, 0.82, 1.15, 8.15, 1.35, 20.5, false);
  box(screenMat, 0.045, 0.38, 0.66, 8.07, 1.65, 20.5, false);
  box(rubberMat, 0.42, 0.035, 0.32, 7.8, 0.94, 20.1, false);
  for (let i = 0; i < 4; i++) {
    const vial = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.26, 10), i % 2 ? MAT.glass : ceramicMat);
    vial.position.set(6.6 + i * 0.22, 0.9, 20.2);
    world.add(vial);
    box(edgeMat, 0.08, 0.035, 0.08, 6.6 + i * 0.22, 1.05, 20.2, false);
  }

  // Medical station: monitor arm, instrument trolley, and folded supply trays.
  box(panelMat, 0.65, 0.08, 0.42, 13.2, 0.72, 15.5, false);
  box(screenMat, 0.045, 0.36, 0.52, 13.18, 0.98, 15.5, false);
  box(trimMat, 0.48, 0.045, 0.36, 13.2, 0.46, 15.5, false);
  [13.0, 13.4].forEach(x => {
    box(edgeMat, 0.035, 0.42, 0.035, x, 0.23, 15.5, false);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.035, 10), rubberMat);
    wheel.rotation.z = Math.PI / 2; wheel.position.set(x, 0.07, 15.5); world.add(wheel);
  });

  // Server aisle: recessed-looking service doors and small status indicators.
  [-1, 1].forEach(side => {
    for (let i = 0; i < 4; i++) {
      const x = side * 4.1;
      const z = 29.2 + i * 3;
      box(panelMat, 0.035, 1.15, 0.55, x + side * 0.63, 1.45, z, false);
      box(screenMat, 0.018, 0.18, 0.34, x + side * 0.65, 1.68, z, false);
      for (let k = 0; k < 3; k++) {
        box(k === 1 ? new THREE.MeshBasicMaterial({color:0xb44a2c}) : new THREE.MeshBasicMaterial({color:0x3aa982}),
          0.022, 0.035, 0.035, x + side * 0.67, 1.42 - k * 0.09, z - 0.19, false);
      }
    }
  });

  // Containment cells: reinforced door frames, hinges and low warning beacons.
  [-1, 1].forEach(side => {
    [46.5, 51.5, 57].forEach(z => {
      box(trimMat, 0.14, 2.85, 0.16, side * 10.92, 1.42, z - 1.25, false);
      box(trimMat, 0.14, 2.85, 0.16, side * 10.92, 1.42, z + 1.25, false);
      box(edgeMat, 0.16, 0.12, 2.66, side * 10.92, 2.88, z, false);
      box(new THREE.MeshBasicMaterial({color:0xd09b36}), 0.055, 0.055, 0.055, side * 10.8, 2.65, z - 1.0, false);
    });
  });
}

function onMouseMove(e) {
  // Pointer Lock is preferred, but some Electron/laptop configurations reject it.
  // In that case allow mouse-look while the pointer is over the visible game.
  const container = document.getElementById("three-container");
  if (!isLocked() && (
    !container ||
    container.classList.contains("hidden") ||
    window.__keterPaused ||
    !container.contains(e.target)
  )) return;
  if (!camera) return;
  camera.rotation.y -= e.movementX * 0.002;
  camera.rotation.x -= e.movementY * 0.002;
  camera.rotation.x = Math.max(-Math.PI / 2.2, Math.min(Math.PI / 2.2, camera.rotation.x));
}

function onKey(code, state) {
  switch (code) {
    case 'KeyW': moveForward = state; break;
    case 'KeyS': moveBackward = state; break;
    case 'KeyA': moveLeft = state; break;
    case 'KeyD': moveRight = state; break;
    case 'ShiftLeft': case 'ShiftRight': isSprinting = state; break;
    case 'KeyF': if (state) toggleFlashlight(); break;
    case 'KeyE': if (state) interact3D(); break;
  }
}

function toggleFlashlight() {
  if (battery <= 0) { playSound('deny'); showToast("Батарея разряжена"); return; }
  flashlightOn = !flashlightOn;
  flashlight.intensity = flashlightOn ? 5.0 : 0;
  if (firstPersonRig && firstPersonRig.userData.torchLens) {
    firstPersonRig.userData.torchLens.material.emissiveIntensity = flashlightOn ? 0.3 : 0;
  }
  playSound('click');
}

// === 4. КАРТА: ОБЪЕКТ SCP, СЕКТОР D-12 ===
// Шлюз D-12 -> Главный холл (Администрация / Медпункт) -> [L-1] Узел данных -> Зал содержания -> [L-2] Эвакуация -> [выход]
let hazardTex = null;

function addSign() {
  // Таблички отключены для более реалистичного, менее игрового окружения.
  return null;
}

function hazardStripe(x, z) {
  if (!hazardTex) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#d9a400'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#111';
    for (let i = -128; i < 128; i += 32) {
      g.beginPath(); g.moveTo(i, 128); g.lineTo(i + 16, 128); g.lineTo(i + 144, 0); g.lineTo(i + 128, 0); g.fill();
    }
    hazardTex = new THREE.CanvasTexture(c);
    hazardTex.wrapS = hazardTex.wrapT = THREE.RepeatWrapping;
    hazardTex.repeat.set(3, 1);
    hazardTex.encoding = THREE.sRGBEncoding;
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshBasicMaterial({ map: hazardTex, color: 0x777777 }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, 0.02, z);
  world.add(m);
}

function build10ZonesMap() {
  walls = []; interactiveItems = []; eventTriggers = []; doors = {}; flickers = []; pickupAnimations = [];

  const ceilingMat = MAT.ceil;
  const roomFloor = new THREE.MeshStandardMaterial({
    color: 0x777777, roughness: 0.94, map: MAT.surfaceTextures.concrete.clone()
  });
  roomFloor.map.repeat.set(2, 16);
  roomFloor.map.needsUpdate = true;
  const cabMat = MAT.cab;
  const bedMat = MAT.bed;
  const darkMat = MAT.keter;
  const glassMat = MAT.glass;
  const redMat = () => new THREE.MeshBasicMaterial({ color: 0xff2222 });

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(260, 430), floorMaterial);
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, 30); floor.receiveShadow = true; world.add(floor);
  // Нижние технические уровни B1/B2. Полы ограничены центральным вертикальным блоком.
  [-3, -6].forEach((y, index) => {
    const lowerFloor = new THREE.Mesh(new THREE.PlaneGeometry(7.8, 62), roomFloor);
    lowerFloor.rotation.x = -Math.PI / 2;
    lowerFloor.position.set(0, y, index === 0 ? -106 : -136);
    world.add(lowerFloor);
  });
  // Боковые стены удерживают игрока внутри нижнего вертикального блока.
  const lowerWallMat = new THREE.MeshStandardMaterial({ color: 0x303638, roughness: 0.92, metalness: 0.12 });
  [-4, 4].forEach(x => {
    const b1Wall = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3.2, 62), lowerWallMat);
    b1Wall.position.set(x, -1.55, -106); world.add(b1Wall);
    walls.push({ mesh: b1Wall, box: new THREE.Box3().setFromObject(b1Wall) });
    const b2Wall = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3.2, 62), lowerWallMat);
    b2Wall.position.set(x, -4.55, -136); world.add(b2Wall);
    walls.push({ mesh: b2Wall, box: new THREE.Box3().setFromObject(b2Wall) });
  });
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(210, 250), ceilingMat);
  ceiling.rotation.x = Math.PI / 2; ceiling.position.set(0, 3.2, 30); world.add(ceiling);

  const box = (mat, w, h, d, x, y, z, solid) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    scaleBoxUV(geo, w, h, d);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (mat.isMeshStandardMaterial && !mat.transparent) { m.castShadow = false; m.receiveShadow = false; }
    world.add(m);
    if (solid) walls.push({ mesh: m, box: new THREE.Box3().setFromObject(m) });
    return m;
  };

  // Стена вдоль оси с проёмами. axis 'z': идёт вдоль X на z=c; axis 'x': идёт вдоль Z на x=c.
  function wallLine(axis, c, a1, a2, gaps = []) {
    const seg = (a, b) => axis === 'z'
      ? box(wallMaterial, b - a, 3.2, 0.5, (a + b) / 2, 1.6, c, true)
      : box(wallMaterial, 0.5, 3.2, b - a, c, 1.6, (a + b) / 2, true);
    let cur = a1;
    gaps.forEach(([g1, g2]) => {
      if (g1 > cur) seg(cur, g1);
      cur = g2;
      const mid = (g1 + g2) / 2, len = g2 - g1; // перемычка над проёмом (не твёрдая)
      axis === 'z' ? box(wallMaterial, len, 0.8, 0.5, mid, 2.8, c) : box(wallMaterial, 0.5, 0.8, len, c, 2.8, mid);
    });
    if (a2 > cur) seg(cur, a2);
  }

  function addPointLight(x, z, color = 0xffa040, y = 2.8) {
    const mobileGPU = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || Number(navigator.maxTouchPoints || 0) > 0;
    if (!mobileGPU) {
      const light = new THREE.PointLight(color, 0.42, 8);
      light.position.set(x, y, z); world.add(light);
      if (color === 0xff3322 || color === 0x40ffee) flickers.push({ light, base: 0.42 });
    }
    const fixtureColor = color === 0xff3322 ? 0x4d0b0b : (mobileGPU ? 0x292c25 : 0x554a2c);
    box(new THREE.MeshBasicMaterial({ color: fixtureColor }), 0.8, 0.1, 0.3, x, 3.1, z);
  }

  const mkTable = (x, z) => {
    box(tableMaterial, 2.4, 0.1, 1.2, x, 0.75, z, true);
    [[-1.1, -0.5], [1.1, -0.5], [-1.1, 0.5], [1.1, 0.5]].forEach(([dx, dz]) =>
      box(tableMaterial, 0.1, 0.75, 0.1, x + dx, 0.375, z + dz));
  };

  const addStatue = (x, z, faceX) => { // «статуя» в духе SCP-173
    const g = new THREE.Group();
    const part = (w, h, d, px, py, pz) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), MAT.statue);
      m.position.set(px, py, pz); g.add(m);
    };
    part(0.5, 1.0, 0.3, 0, 1.1, 0); part(0.3, 0.3, 0.3, 0, 1.8, 0);
    part(0.12, 0.9, 0.12, -0.35, 1.0, 0); part(0.12, 0.9, 0.12, 0.35, 1.0, 0);
    part(0.14, 0.7, 0.14, -0.15, 0.35, 0); part(0.14, 0.7, 0.14, 0.15, 0.35, 0);
    g.position.set(x, 0, z); g.rotation.y = faceX > 0 ? Math.PI / 2 : -Math.PI / 2;
    world.add(g);
  };

  // --- Стартовый лифт: игрок приходит в себя внутри кабины ---
  box(MAT.cab, 0.18, 3.0, 4.5, -2.0, 1.5, -7.65, true);
  box(MAT.cab, 0.18, 3.0, 4.5, 2.0, 1.5, -7.65, true);
  box(MAT.cab, 4.0, 3.0, 0.18, 0, 1.5, -9.85, true);
  box(MAT.cab, 4.0, 0.12, 4.5, 0, 3.08, -7.65);
  // Двери застряли в полуоткрытом положении — проход остаётся доступным.
  box(MAT.cab, 0.88, 2.65, 0.12, -1.48, 1.32, -5.42, true);
  box(MAT.cab, 0.88, 2.65, 0.12, 1.48, 1.32, -5.42, true);
  box(new THREE.MeshBasicMaterial({ color: 0x30100d }), 0.08, 2.4, 0.05, -1.98, 1.35, -5.32);
  box(new THREE.MeshBasicMaterial({ color: 0x30100d }), 0.08, 2.4, 0.05, 1.98, 1.35, -5.32);
  const elevatorLamp = new THREE.PointLight(0x8d1f17, 0.42, 6);
  elevatorLamp.position.set(0, 2.65, -7.2);
  world.add(elevatorLamp);
  flickers.push({ light: elevatorLamp, base: 0.42 });
  box(new THREE.MeshBasicMaterial({ color: 0x4b1713 }), 0.65, 0.04, 0.18, 0, 2.92, -7.2);
  // Потёртые швы панелей, вентиляционная решётка и панель вызова лифта.
  const seamMat = new THREE.MeshStandardMaterial({ color: 0x171b1d, roughness: 0.9, metalness: 0.18 });
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0x45494a, roughness: 0.82, metalness: 0.28 });
  [-1.25, -0.62, 0, 0.62, 1.25].forEach(x => {
    box(seamMat, 0.018, 2.65, 0.012, x, 1.45, -9.74);
  });
  for (let i = 0; i < 7; i++) {
    box(seamMat, 0.52, 0.025, 0.018, 1.88, 1.82 + i * 0.075, -7.45);
  }
  box(edgeMat, 0.28, 0.56, 0.06, 1.87, 1.38, -7.45);
  box(new THREE.MeshBasicMaterial({ color: 0x6e1815 }), 0.12, 0.08, 0.025, 1.83, 1.55, -7.40);
  box(new THREE.MeshBasicMaterial({ color: 0x17281b }), 0.12, 0.08, 0.025, 1.83, 1.39, -7.40);
  // Тёмные потёртости у порога кабины.
  box(seamMat, 2.6, 0.018, 0.16, 0, 0.025, -5.28);
  box(edgeMat, 2.5, 0.025, 0.055, 0, 0.035, -5.38);

  // --- Вертикальный узел D-12: лестницы B1/B2 и площадки ---
  const stairConcrete = new THREE.MeshStandardMaterial({ color: 0x343a3b, roughness: 0.94, metalness: 0.08 });
  const stairEdge = new THREE.MeshStandardMaterial({ color: 0x777b77, roughness: 0.72, metalness: 0.38 });
  const addStairFlight = (upperZ, lowerZ, upperY, lowerY) => {
    const count = 16;
    const dz = (upperZ - lowerZ) / count;
    const dy = (upperY - lowerY) / count;
    for (let i = 0; i < count; i++) {
      const z = upperZ - dz * (i + 0.5);
      const y = upperY - dy * (i + 0.5);
      const tread = box(stairConcrete, 5.6, 0.16, dz * 0.92, 0, y - 0.08, z, false);
      const nosing = box(stairEdge, 5.62, 0.035, 0.045, 0, y + 0.005, z - dz * 0.42, false);
    }
    // Поручни и боковые ограждения.
    [-2.95, 2.95].forEach(x => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, Math.hypot(lowerZ-upperZ, lowerY-upperY)), stairEdge);
      rail.position.set(x, (upperY + lowerY) / 2 + 0.95, (upperZ + lowerZ) / 2);
      rail.rotation.x = Math.atan2(lowerY-upperY, lowerZ-upperZ);
      world.add(rail);
    });
  };
  addStairFlight(-55, -75, 0, -3);
  addStairFlight(-95, -115, -3, -6);
  const stairSign = (label, y, z) => {
    const canvas = document.createElement("canvas"); canvas.width = 512; canvas.height = 128;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#101719"; ctx.fillRect(0,0,512,128);
    ctx.strokeStyle = "#b68b48"; ctx.lineWidth = 6; ctx.strokeRect(5,5,502,118);
    ctx.fillStyle = "#e0d4b8"; ctx.font = "bold 38px monospace"; ctx.textAlign = "center";
    ctx.fillText(label,256,78);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.0,0.75), new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(canvas)}));
    sign.position.set(0,y,z); world.add(sign);
  };
  stairSign("ЛЕСТНИЦА · B1", 2.15, -53.8);
  stairSign("ТЕХНИЧЕСКИЙ УРОВЕНЬ · B1", -1.0, -77.2);
  stairSign("ЛЕСТНИЦА · B2", -1.0, -93.8);
  stairSign("НИЖНИЙ СЕКТОР · B2", -4.0, -117.2);

  // --- Стены и проёмы ---\n  // Extend the south spine to serve the personnel and service wings without open-air shortcuts.\n  wallLine('x', -4, -140, -10, [[-115, -109], [-55, -49], [-27, -21]]);\n  wallLine('x', 4, -140, -10, [[-115, -109], [-55, -49], [-27, -21]]);\n\n
  wallLine('z', -10, -4, 4);                         // Шлюз D-12
  wallLine('x', -4, -10, 2, [[-5, -1]]); wallLine('x', 4, -10, 2);
  wallLine('z', -9, -14, -4); wallLine('z', 1, -14, -4); wallLine('x', -14, -9, 1); // Блок D-класса
  wallLine('z', 2, -5, 5, [[-1.5, 1.5]]);            // шлюз -> холл
  wallLine('x', -5, 2, 24, [[8, 12], [16, 20]]);               // холл (проём в Администрацию)
  wallLine('x', 5, 2, 24, [[8, 12]]);                // холл (проём в Медпункт)
  wallLine('z', 24, -5, 5, [[-1, 1]]);               // дверь L-1
  wallLine('z', 4, -15, -5); wallLine('z', 16, -15, -5); wallLine('x', -15, 4, 16); // Администрация
  wallLine('z', 4, 5, 15); wallLine('z', 16, 5, 15); wallLine('x', 15, 4, 16);      // Медпункт
  wallLine('x', -5, 24, 44, [[25, 28], [31, 34], [38, 41]]); wallLine('x', 5, 24, 44, [[31, 35], [36, 40]]);
  wallLine('z', 27, 5, 15); wallLine('z', 39, 5, 15); wallLine('x', 15, 27, 39); // Лаборатория                              // Узел данных
  wallLine('z', 44, -16, 16, [[-1.5, 1.5]]);         // узел -> зал содержания
  wallLine('x', -16, 44, 60); wallLine('x', 16, 44, 60);
  wallLine('z', 60, -16, 16, [[-14.5, -12.5], [-1, 1]]); // L-2 и служебный обход
  wallLine('x', -4, 60, 166, [[60.5, 64.5], [66, 70], [77, 79], [101, 109], [116, 124]]); wallLine('x', 4, 60, 166, [[68, 72], [101, 109], [116, 124]]);
  wallLine('z', 63, -14, -4, [[-14.5, -12.5]]); wallLine('z', 77, -14, -4, [[-14.5, -12.5]]); wallLine('x', -14, 63, 77); // Пост охраны и обход
  wallLine('z', 80, -4, 4, [[-1, 1]]);               // выходная дверь

  // Expanded central circulation floor/ceiling links the enlarged north and south wings.
  const spineFloor = new THREE.Mesh(new THREE.PlaneGeometry(9.4, 306), roomFloor);
  spineFloor.rotation.x = -Math.PI / 2; spineFloor.position.set(0, 0.013, 13); world.add(spineFloor);
  const spineCeiling = new THREE.Mesh(new THREE.PlaneGeometry(9.4, 306), ceilingMat);
  spineCeiling.rotation.x = Math.PI / 2; spineCeiling.position.set(0, 3.18, 13); world.add(spineCeiling);

  // --- Новое боковое крыло: архив, мастерская и изолятор ---
  wallLine('x', -17, 24, 44);
  wallLine('z', 24, -17, -5);
  wallLine('z', 44, -17, -5, [[-14.5, -12.5]]);
  wallLine('z', 30, -17, -5);
  wallLine('z', 36, -17, -5);

  // Архив 04: стеллажи и стол с повреждённым терминалом.
  for (let i = 0; i < 5; i++) {
    const z = 24.8 + i * 1.0;
    box(cabMat, 0.55, 2.35, 0.82, -15.4, 1.18, z, true);
    box(seamWingMat(), 0.58, 0.035, 0.76, -15.4, 2.0, z);
  }
  mkTable(-10.2, 27.8);
  box(MAT.orange, 0.42, 0.06, 0.3, -10.2, 0.84, 27.8);
  addPointLight(-11.3, 27.5, 0xffc477);

  // Техническая мастерская: аварийный генератор, трубы и искрящий щиток.
  box(cabMat, 1.25, 1.55, 1.0, -14.8, 0.78, 32.8, true);
  box(seamWingMat(), 0.06, 0.42, 0.55, -14.12, 1.02, 32.8);
  box(new THREE.MeshBasicMaterial({ color: 0xff6a18 }), 0.08, 0.08, 0.08, -14.05, 1.2, 32.55);
  // Интерактивный пульт ручного запуска резервного генератора.
  const powerRelay = new THREE.Group();
  const relayFrame = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.82, 0.16), seamWingMat());
  const relayScreenMat = new THREE.MeshStandardMaterial({ color: 0x17201d, emissive: 0x7a2a10, emissiveIntensity: 0.65, metalness: 0.28, roughness: 0.42 });
  const relayScreen = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.28, 0.025), relayScreenMat);
  relayScreen.position.set(0, 0.15, 0.095);
  const relaySwitch = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, 0.08), new THREE.MeshStandardMaterial({ color: 0xb6a27b, metalness: 0.72, roughness: 0.3 }));
  relaySwitch.position.set(0.2, -0.22, 0.12);
  powerRelay.add(relayFrame, relayScreen, relaySwitch);
  powerRelay.position.set(-13.65, 1.28, 32.15);
  powerRelay.rotation.y = Math.PI / 2;
  powerRelay.userData = { type: 'powerRelay', screen: relayScreen };
  world.add(powerRelay);
  interactiveItems.push(powerRelay);
  addSign(['РЕЗЕРВНЫЙ ГЕНЕРАТОР', 'РУЧНОЙ ЗАПУСК'], -13.55, 2.35, 32.15, Math.PI / 2, '#ffb45e', 0.72);
  [-13.2, -12.7, -12.2].forEach((x) => {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 3.0, 6), seamWingMat());
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(x, 2.85, 33);
    world.add(pipe);
  });
  box(tableMaterial, 1.2, 0.12, 0.7, -8.5, 0.8, 32.8, true);
  addPointLight(-10.8, 33.0, 0xff8b36);

  // Изолятор: койка, крепления и аварийная лампа.
  box(bedMat, 1.0, 0.42, 2.2, -14.1, 0.28, 38.2, true);
  box(cabMat, 0.12, 0.7, 0.12, -14.5, 0.75, 37.4);
  box(cabMat, 0.12, 0.7, 0.12, -13.7, 0.75, 37.4);
  box(tableMaterial, 0.8, 0.75, 0.7, -9.3, 0.375, 41.1, true);
  addPointLight(-10.5, 40.5, 0xff3322);

  // Одноразовые сюжетные ивенты, запускаемые при входе в новые зоны.
  eventTriggers = [
    { x: -11.0, z: 27.0, radius: 2.8, message: 'АРХИВ 04: терминал печатает отчёт сам по себе. В записи указано: «НЕ СМОТРЕТЬ В КАМЕРУ 6».', sound: 'deny', fired: false },
    { x: -11.0, z: 33.0, radius: 2.8, message: 'МАСТЕРСКАЯ: щиток выбивает дугой. На секунду все лампы комплекса гаснут, а в темноте кто-то проходит за спиной.', sound: 'deny', blackout: true, fired: false },
    { x: -11.0, z: 39.5, radius: 2.8, message: 'ИЗОЛЯТОР: за дверью слышны три удара. Затем кто-то шепчет ваше имя по внутренней связи.', sound: 'door', fired: false },
    { x: 0, z: 8.5, radius: 2.7, message: 'КОРИДОР D-12: датчик движения сработал за стеклом наблюдения. В проходе никого нет.', sound: 'deny', blackout: true, fired: false },
    { x: 0, z: 18.5, radius: 2.5, message: 'РАДИОПЕРЕХВАТ: «...эвакуация отменена. Персонал не покидал комплекс. Повторяю: персонал не покидал...»', sound: 'deny', fired: false },
    { x: 0, z: 51.5, radius: 3.0, message: 'ПРОТОКОЛ KETER: датчик фиксирует движение внутри пустой камеры. Объявлен локальный режим тревоги.', sound: 'door', blackout: true, alarm: true, radio: 2, fired: false }
  ];

  function seamWingMat() {
    return new THREE.MeshStandardMaterial({ color: 0x252a28, roughness: 0.94 });
  }

  // --- Освещение: у каждой зоны свой цвет ---
  addPointLight(0, -4);                    // шлюз, жёлтый
  addPointLight(0, 13, 0xff3322);          // холл, аварийный красный
  addPointLight(-10, 10, 0x40a0ff);        // администрация
  addPointLight(10, 10, 0xaaffcc);         // медпункт
  addPointLight(0, 34, 0x40ffee);          // узел данных
  addPointLight(0, 52, 0xff3322);          // зал содержания
  addPointLight(0, 70);                    // эвакуация

  // --- Двери с табличками и индикаторами ---
  const makeDoor = (z, lines) => {
    const m = box(doorMaterial, 2.0, 2.8, 0.2, 0, 1.4, z, true);
    addSign(lines, 0, 0.5, -0.12, Math.PI, '#ff5555', 0.9, m);
    m.userData.lamp = box(redMat(), 0.3, 0.1, 0.1, 0, 3.05, z - 0.25);
    hazardStripe(0, z - 1.2);
    return m;
  };
  doors.doorL1 = makeDoor(24, ['ДОПУСК L-1', 'УЗЕЛ ДАННЫХ']);
  doors.doorL2 = makeDoor(60, ['ДОПУСК L-2', 'ЭВАКУАЦИЯ']);
  doors.doorService = box(doorMaterial, 2.0, 2.8, 0.2, -13.5, 1.4, 60, true);
  doors.doorService.userData.locked = true;
  doors.doorService.userData.lamp = box(redMat(), 0.3, 0.1, 0.1, -13.5, 3.05, 59.75);
  addSign(['ТЕХНИЧЕСКИЙ ОБХОД', 'ПИТАНИЕ: OFFLINE'], -13.5, 0.55, 59.82, Math.PI, '#ff5544', 0.72, doors.doorService);
  // Световые маркеры обходного коридора загораются только после запуска генератора.
  [-13.5].forEach(x => [49, 55].forEach(z => {
    box(new THREE.MeshBasicMaterial({ color: 0x17352c }), 0.72, 0.07, 0.24, x, 3.05, z);
    const routeLamp = new THREE.PointLight(0x8bffd0, 0, 7);
    routeLamp.position.set(x, 2.72, z);
    world.add(routeLamp);
    flickers.push({ light: routeLamp, base: 0.62, powerRequired: true });
  }));
  doors.doorExit = makeDoor(80, ['ВЫХОД', 'НА ПОВЕРХНОСТЬ']);

  // --- Таблички зон ---
  addSign(['ФОНД SCP', 'ШЛЮЗ D-12'], 0, 2.75, 1.72);
  addSign(['АДМИНИСТРАЦИЯ', 'СЕКТОРА D-12'], -4.72, 2.75, 10, Math.PI / 2);
  addSign(['МЕДПУНКТ', 'ТОЛЬКО ПЕРСОНАЛ'], 4.72, 2.75, 10, -Math.PI / 2, '#66ffaa');
  addSign(['ЗАЛ СОДЕРЖАНИЯ', 'ПРОТОКОЛ: KETER'], 0, 2.75, 43.72, Math.PI, '#ff5555');

  // --- Инженерные детали: кабель-каналы, сервисные панели и следы ремонта ---
  const conduitMat = new THREE.MeshStandardMaterial({ color: 0x202528, roughness: 0.86, metalness: 0.24 });
  [-3.7, 3.7].forEach(x => {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 76, 7), conduitMat);
    pipe.position.set(x, 3.02, 25); world.add(pipe);
    const smaller = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 76, 6), seamMat);
    smaller.position.set(x + (x < 0 ? 0.16 : -0.16), 2.88, 25); world.add(smaller);
  });
  [-4.72, 4.72].forEach(x => [7, 19, 29, 40, 53, 72].forEach(z => {
    box(conduitMat, 0.055, 0.62, 0.78, x, 1.72, z);
    box(seamMat, 0.06, 0.035, 0.64, x, 1.9, z);
    box(seamMat, 0.06, 0.035, 0.64, x, 1.54, z);
    box(new THREE.MeshBasicMaterial({ color: z > 40 ? 0x48120f : 0x203629 }),
      0.065, 0.055, 0.055, x, 1.72, z - 0.22);
  }));

  // --- Главный холл: трубы, ящики ---
  [-4.5, 4.5].forEach(x => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 20, 8), cabMat);
    p.rotation.x = Math.PI / 2; p.position.set(x, 3.0, 13); world.add(p);
  });
  box(cabMat, 1, 1, 1, -3.9, 0.5, 19, true);
  box(cabMat, 1, 1, 1, 3.8, 0.5, 17.5, true);

  // --- Администрация: стол с терминалом, шкафы ---
  mkTable(-10, 12);
  addSign(['ЛОКДАУН', 'ДВЕРИ ЗАБЛОКИРОВАНЫ'], -10, 1.1, 12.45, Math.PI, '#00ff66', 0.35);
  for (let i = 0; i < 6; i++) box(cabMat, 0.5, 1.8, 0.9, -14.4, 0.9, 5.5 + i * 1.5, true);
  spawnKeycard(-10, 0.82, 12, '1', '#00aaff', 'keycardL1');

  // --- Медпункт: койки, ящики, батарея ---
  [6.5, 9.5, 13].forEach(z => box(bedMat, 0.9, 0.5, 2, 13.8, 0.35, z, true));
  box(tableMaterial, 1, 1, 1, 7, 0.5, 14.5, true);
  spawnBattery(7, 1.15, 14.5);

  // --- Узел данных: стойки по обе стороны, стол с картой L-2 ---
  [-1, 1].forEach(s => [28, 31, 34, 37].forEach(z => {
    box(serverMaterial, 1.2, 2.4, 0.8, s * 4.1, 1.2, z, true);
    const led = [0x00ff66, 0xff2222, 0xffaa00][Math.floor(Math.random() * 3)];
    box(new THREE.MeshBasicMaterial({ color: led }), 0.05, 0.05, 0.05, s * 3.48, 1.8, z);
  }));
  mkTable(2, 40);
  spawnKeycard(2, 0.82, 40, '2', '#aa00ff', 'keycardL2');

  const solid = (m) => { world.add(m); walls.push({ mesh: m, box: new THREE.Box3().setFromObject(m) }); };
  dust = makeDust();

  // --- Хоррор-декали: засохшая кровь и следы аварийной эвакуации ---
  // Текстура создаётся процедурно: не требует внешних файлов и не влияет на коллизии.
  const makeBloodDecalTexture = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 256;
    const g = canvas.getContext('2d');
    const stain = (x, y, rx, ry, alpha) => {
      g.save();
      g.translate(x, y); g.scale(rx, ry);
      const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      grad.addColorStop(0, 'rgba(48,5,7,' + alpha + ')');
      grad.addColorStop(0.55, 'rgba(72,8,10,' + (alpha * 0.8) + ')');
      grad.addColorStop(1, 'rgba(28,3,5,0)');
      g.fillStyle = grad; g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill();
      g.restore();
    };
    stain(120, 128, 82, 58, 0.82);
    for (let i = 0; i < 17; i++) {
      const x = 65 + Math.random() * 125, y = 75 + Math.random() * 115;
      stain(x, y, 8 + Math.random() * 25, 5 + Math.random() * 19, 0.55);
    }
    // Узкие потёки, словно кровь размазали ботинком по бетону.
    g.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      const x = 70 + Math.random() * 115, y = 112 + Math.random() * 55;
      g.strokeStyle = 'rgba(39,3,5,' + (0.22 + Math.random() * 0.38) + ')';
      g.lineWidth = 1 + Math.random() * 5;
      g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x - 8, y + 14, x + 12, y + 22, x + (Math.random() - 0.5) * 30, y + 42 + Math.random() * 35); g.stroke();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.encoding = THREE.sRGBEncoding;
    texture.anisotropy = 4;
    return texture;
  };
  const bloodTexture = makeBloodDecalTexture();
  const bloodMat = new THREE.MeshBasicMaterial({
    map: bloodTexture, transparent: true, opacity: 0.72,
    depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1
  });
  const floorBlood = (x, z, sx, sz, rotation = 0) => {
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), bloodMat);
    decal.rotation.x = -Math.PI / 2;
    decal.rotation.z = rotation;
    decal.position.set(x, 0.018, z);
    world.add(decal);
  };
  // Небольшие, не слишком яркие следы — игрок замечает их в луче фонаря.
  floorBlood(-1.75, 18.6, 1.9, 1.25, 0.35);
  floorBlood(1.65, 47.2, 1.55, 1.05, -0.55);
  floorBlood(-2.15, 56.8, 1.7, 1.1, 0.2);
  floorBlood(1.8, 66.1, 1.4, 0.9, -0.3);
  // След на стене у камер содержания: заметен только при близком осмотре.
  const wallBlood = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.45), bloodMat);
  wallBlood.position.set(-15.735, 1.15, 51.4);
  wallBlood.rotation.y = Math.PI / 2;
  world.add(wallBlood);

  // --- Блок D-класса: нары, стол, запасная батарея ---
  addPointLight(-9, -4, 0xffa040);
  addSign(['БЛОК D-КЛАССА', 'ЖИЛЫЕ ПОМЕЩЕНИЯ'], -3.72, 2.75, -3, Math.PI / 2);
  [-7, -4, -1].forEach(z => { box(MAT.cab, 0.9, 1.6, 2, -13, 0.8, z, true); box(MAT.orange, 0.8, 0.12, 1.8, -13, 1.66, z); });
  mkTable(-8, -7);
  spawnBattery(-6, 0.3, -2);

  // --- Лаборатория: столы, ёмкости с образцами ---
  addPointLight(10, 33, 0x33ff88);
  addSign(['ЛАБОРАТОРИЯ', 'АНАЛИЗ НЕИЗВЕСТНОГО ОБРАЗЦА'], 4.72, 2.75, 33, -Math.PI / 2, '#9ba8a5');
  [30, 36].forEach(z => box(MAT.cab, 3, 0.9, 1, 8.5, 0.45, z, true));
  [29, 33, 37].forEach(z => {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 2.5, 16), MAT.tank); t.position.set(13.8, 1.25, z); solid(t);
    const l = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 2.2, 12), MAT.liquid); l.position.set(13.8, 1.25, z); world.add(l);
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), MAT.keter); b.position.set(13.8, 1.2, z); world.add(b);
  });

  // --- Пост охраны: шкафчики, мониторы, ящики ---
  addPointLight(-9, 70, 0xffd080);
  addSign(['ПОСТ ОХРАНЫ', 'ТОЛЬКО ПЕРСОНАЛ'], -3.72, 2.75, 68, Math.PI / 2, '#66aaff');
  for (let i = 0; i < 6; i++) box(MAT.cab, 0.6, 2, 0.9, -13.5, 1, 64 + i * 1.1, true);
  mkTable(-9, 75);
  addSign(['КАМ-04', 'СИГНАЛ ПОТЕРЯН'], -9.8, 1.15, 75.45, Math.PI, '#33ff88', 0.4);
  addSign(['КАМ-07', 'ЗАЛ СОДЕРЖАНИЯ'], -8.2, 1.15, 75.45, Math.PI, '#ff4444', 0.4);
  box(tableMaterial, 1, 1, 1, -6, 0.5, 63.9, true); box(tableMaterial, 1, 1, 1, -6, 0.5, 64.9, true);

  // --- Колонны в зале содержания ---
  [[-5, 48], [5, 48], [-5, 56], [5, 56]].forEach(([x, z]) => box(wallMaterial, 1, 3.2, 1, x, 1.6, z, true));

  // --- Зал содержания: камеры по обеим сторонам ---
  const zs = [44, 49, 54, 60];
  [-1, 1].forEach(s => {
    const types = s < 0 ? ['statue', 'breach', 'keter'] : ['empty', 'keter', 'statue'];
    [49, 54].forEach(z => box(wallMaterial, 5, 3.2, 0.3, s * 13.5, 1.6, z, true));
    types.forEach((type, i) => {
      const z1 = zs[i], z2 = zs[i + 1], mid = (z1 + z2) / 2;
      if (type !== 'breach') box(glassMat, 0.1, 2.8, z2 - z1, s * 11, 1.4, mid, true);
      const label = {
        statue: ['ОТСЕК ОПЕЧАТАН', 'ОБЪЕКТ УДАЛЁН'], breach: ['КАМЕРА ПУСТА', 'НАРУШЕНИЕ'],
        keter: ['АРХИВ ЗАКРЫТ', 'ДОСТУП ЗАПРЕЩЁН'], empty: ['КАМЕРА СВОБОДНА', 'СТАТУС: РЕЗЕРВ']
      }[type];
      const col = type === 'keter' ? '#ff4444' : type === 'breach' ? '#ffaa33' : '#ffd34d';
      addSign(label, s * 10.85, 2.4, mid, -s * Math.PI / 2, col);
      // Монстры и их модели временно отключены.
      if (type === 'breach') for (let k = 0; k < 4; k++)
        box(glassMat, 0.3, 0.02, 0.3, s * (10 + Math.random() * 1.2), 0.02, z1 + 1 + k * 1.1);
      if (type === 'keter') {
        box(darkMat, 1.2, 2.2, 1.2, s * 14.2, 1.1, mid);
        box(redMat(), 0.06, 0.06, 0.06, s * 13.58, 1.7, mid - 0.2);
        box(redMat(), 0.06, 0.06, 0.06, s * 13.58, 1.7, mid + 0.2);
        if (s < 0) { const l = new THREE.PointLight(0xff2200, 2, 9); l.position.set(s * 13, 2.2, mid); world.add(l); }
      }
    });
  });

  // Дополнительные крылья комплекса: архив, медблок и технический уровень.
  // Blueprint annexes: each room has a real doorway facing the central route.
  const room = (cx, cz, w, d, title, subtitle, lightColor = 0x8aa8a0) => {
    const rf = new THREE.Mesh(new THREE.PlaneGeometry(w, d), roomFloor);
    rf.rotation.x = -Math.PI / 2; rf.position.set(cx, 0.012, cz); world.add(rf);
    const rc = new THREE.Mesh(new THREE.PlaneGeometry(w, d), ceilingMat);
    rc.rotation.x = Math.PI / 2; rc.position.set(cx, 3.18, cz); world.add(rc);
    const left = cx - w / 2, right = cx + w / 2, top = cz - d / 2, bottom = cz + d / 2;
    const half = 3.4;
    if (cx < -1) {
      box(wallMaterial, 0.45, 3.2, d, left, 1.6, cz, true);
      box(wallMaterial, 0.45, 3.2, d / 2 - half, right, 1.6, top + (d / 2 - half) / 2, true);
      box(wallMaterial, 0.45, 3.2, d / 2 - half, right, 1.6, bottom - (d / 2 - half) / 2, true);
      box(wallMaterial, w, 3.2, 0.45, cx, 1.6, top, true);
      box(wallMaterial, w, 3.2, 0.45, cx, 1.6, bottom, true);
    } else if (cx > 1) {
      box(wallMaterial, 0.45, 3.2, d / 2 - half, left, 1.6, top + (d / 2 - half) / 2, true);
      box(wallMaterial, 0.45, 3.2, d / 2 - half, left, 1.6, bottom - (d / 2 - half) / 2, true);
      box(wallMaterial, 0.45, 3.2, d, right, 1.6, cz, true);
      box(wallMaterial, w, 3.2, 0.45, cx, 1.6, top, true);
      box(wallMaterial, w, 3.2, 0.45, cx, 1.6, bottom, true);
    } else {
      box(wallMaterial, 0.45, 3.2, d, left, 1.6, cz, true);
      box(wallMaterial, 0.45, 3.2, d, right, 1.6, cz, true);
      box(wallMaterial, (w - half * 2) / 2, 3.2, 0.45, cx - (w + half * 2) / 4, 1.6, top, true);
      box(wallMaterial, (w - half * 2) / 2, 3.2, 0.45, cx + (w + half * 2) / 4, 1.6, top, true);
      box(wallMaterial, w, 3.2, 0.45, cx, 1.6, bottom, true);
    }
    addPointLight(cx, cz, lightColor, 2.65);
    addSign([title, subtitle], cx, 2.65, top + 0.35, 0, '#9dffcb');
  };
  // Broad connector passages physically join the west/east annexes to the main spine.
  const annexCorridor = (x1, x2, z, width = 12.0) => {
    const length = Math.abs(x2 - x1), mid = (x1 + x2) / 2;
    const cf = new THREE.Mesh(new THREE.PlaneGeometry(length, width), roomFloor);
    cf.rotation.x = -Math.PI / 2; cf.position.set(mid, 0.014, z); world.add(cf);
    const cc = new THREE.Mesh(new THREE.PlaneGeometry(length, width), ceilingMat);
    cc.rotation.x = Math.PI / 2; cc.position.set(mid, 3.18, z); world.add(cc);
    [-1, 1].forEach(side => box(wallMaterial, length, 3.2, 0.45, mid, 1.6, z + side * width / 2, true));
  };
  // Connector mouths cross the existing spine walls instead of stopping just short of them.
  annexCorridor(-4.7, -17.0, 18, 12.0);
  annexCorridor(4.7, 17.0, 38, 12.0);
  annexCorridor(-4.7, -17.0, 105, 12.0);
  annexCorridor(4.7, 17.0, 120, 12.0);
  room(-55, 18, 76, 68, 'АРХИВ-09', 'ЗАПИСИ ИНЦИДЕНТА', 0x5c9b87);
  room(55, 38, 76, 60, 'МЕДБЛОК', 'КАРАНТИН УРОВНЯ 4', 0x7b9dba);
  room(-55, 105, 76, 72, 'ТЕХНИЧЕСКИЙ УРОВЕНЬ', 'РЕАКТОР / НЕ ВХОДИТЬ', 0xff5533);
  for (let z = 11; z <= 25; z += 4) {
    box(MAT.cab, 0.7, 2.25, 2.6, -61.8, 1.125, z, true);
    box(MAT.cab, 0.7, 2.25, 2.6, -48.2, 1.125, z, true);
  }
  for (let z = 32; z <= 44; z += 4) {
    box(MAT.bed, 2.5, 0.35, 0.9, 52.2, 0.35, z, true);
    box(MAT.cab, 0.18, 1.1, 0.18, 51.2, 0.55, z - 0.3, true);
    box(MAT.cab, 0.18, 1.1, 0.18, 53.2, 0.55, z - 0.3, true);
  }
  for (let z = 55; z <= 70; z += 3) {
    box(MAT.keter, 1.2, 2.5, 1.1, -60.5, 1.25, z + 43, true);
    box(new THREE.MeshBasicMaterial({ color: 0xff3322 }), 0.08, 0.08, 0.08, -59.85, 1.7, z + 43, false);
  }
  // Дальняя исследовательская галерея и вспомогательные отсеки делают комплекс глубже.
  room(55, 120, 76, 64, 'ГАЛЕРЕЯ НАБЛЮДЕНИЯ', 'СТЕКЛО ПОВРЕЖДЕНО ИЗНУТРИ', 0x6a7778);
  for (let z = 62; z <= 78; z += 4) {
    box(MAT.cab, 2.8, 2.1, 0.35, 48.5, 1.05, z + 50, true);
    box(MAT.glass, 0.08, 1.8, 2.8, 50.0, 1.15, z + 51.2, false);
  }
  room(0, 200, 88, 68, 'УЗЕЛ СВЯЗИ', 'КАНАЛ 7 · СИГНАЛ ИЗ БУДУЩЕГО', 0x5a79b8);
  // South service wing from the blueprint: personnel, server room, workshop and CCTV.
  room(-55, -24, 72, 52, 'КОМНАТА ПЕРСОНАЛА', 'ЖИЛОЙ БЛОК D-12', 0x87959b);
  room(55, -24, 72, 52, 'СЕРВЕРНАЯ', 'РЕЗЕРВНЫЙ КОНТУР', 0x55a9c5);
  room(-55, -112, 72, 52, 'ТЕХНИЧЕСКАЯ МАСТЕРСКАЯ', 'РЕМОНТ И ПИТАНИЕ', 0xff8844);
  room(55, -112, 72, 52, 'КАМЕРЫ НАБЛЮДЕНИЯ', 'МОНИТОРИНГ СЕКТОРА', 0x7da6b8);
  // Dedicated wide connectors link the added wings to the central circulation spine.
  annexCorridor(-4.7, -19.0, -24, 12.0);
  annexCorridor(4.7, 19.0, -24, 12.0);
  annexCorridor(-4.7, -19.0, -112, 12.0);
  annexCorridor(4.7, 19.0, -112, 12.0);
  // Room-specific silhouettes make the new wings readable without expensive assets.
  for (let z = -32; z <= -18; z += 4) {
    box(MAT.cab, 1.0, 2.15, 2.8, -65.0, 1.075, z, true);
    box(MAT.cab, 0.08, 0.08, 2.4, -64.45, 1.9, z, false);
  }
  [49, 55, 61].forEach(x => {
    box(serverMaterial, 1.15, 2.35, 0.85, x, 1.175, -25.0, true);
    box(new THREE.MeshBasicMaterial({ color: 0x35d98a }), 0.055, 0.055, 0.055, x, 1.75, -24.53, false);
  });
  [-62, -55, -48].forEach(x => {
    box(tableMaterial, 2.6, 0.12, 1.0, x, 0.82, -112.0, true);
    box(cabMat, 0.18, 0.8, 0.18, x - 1.05, 0.4, -112.0, true);
    box(cabMat, 0.18, 0.8, 0.18, x + 1.05, 0.4, -112.0, true);
  });
  for (let i = 0; i < 4; i++) {
    const x = 49 + i * 3.5;
    box(cabMat, 2.1, 1.1, 0.8, x, 0.55, -116.0, true);
    box(new THREE.MeshBasicMaterial({ color: 0x152c38 }), 1.7, 0.85, 0.06, x, 1.55, -116.45, false);
    box(new THREE.MeshBasicMaterial({ color: 0x47a9d2 }), 0.06, 0.06, 0.06, x + 0.65, 1.85, -116.52, false);
  }
  for (let x = -11; x <= 11; x += 5.5) {
    box(MAT.cab, 1.4, 2.2, 0.8, x, 1.1, 90, true);
    box(MAT.glass, 0.05, 1.5, 0.6, x, 1.6, 89.55, false);
  }
  box(wallMaterial, 0.5, 3.2, 18, -13, 1.6, 18, true);
  box(wallMaterial, 0.5, 3.2, 20, 13, 1.6, 38, true);
  box(wallMaterial, 18, 3.2, 0.5, -25, 1.6, 50, true);
  addSign(['ЗАПАСНОЙ МАРШРУТ', 'СЛУЖЕБНЫЙ КОРИДОР'], -6.5, 2.55, 86, 0, '#ffb45e');

  // Дополнительные архитектурные детали: техпанели, напольные решётки и следы эвакуации.
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x202729, roughness: 0.88, metalness: 0.32 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x485052, roughness: 0.76, metalness: 0.48 });
  // Local to this architecture-detail scope: floor drains use the same dark steel finish.
  const grateMat = new THREE.MeshStandardMaterial({ color: 0x252b2c, roughness: 0.88, metalness: 0.28 });
  const warningMat = new THREE.MeshBasicMaterial({ color: 0x76251f });
  [-1, 1].forEach(side => {
    for (let z = 18; z <= 78; z += 12) {
      box(panelMat, 0.08, 0.9, 1.4, side * 5.55, 1.65, z, false);
      box(trimMat, 0.09, 0.035, 1.46, side * 5.55, 2.12, z, false);
      box(warningMat, 0.025, 0.07, 0.12, side * 5.49, 1.45, z - 0.38, false);
    }
  });
  for (let z = 22; z <= 82; z += 15) {
    box(grateMat, 1.25, 0.025, 0.42, 0, 0.025, z, false);
    for (let x = -0.52; x <= 0.53; x += 0.21) {
      box(trimMat, 0.025, 0.012, 0.36, x, 0.041, z, false);
    }
  }
  // Комната персонала: столы, брошенные папки и журнал последней смены.
  room(-55, 165, 52, 44, 'АРХИВ ДЕЖУРНОЙ СМЕНЫ', 'СМЕНА НЕ ЗАВЕРШЕНА', 0x697a78);
  box(MAT.cab, 3.2, 0.12, 1.25, -55, 0.82, 164, true);
  box(MAT.cab, 0.12, 0.8, 0.12, -56.4, 0.4, 163.5, true);
  box(MAT.cab, 0.12, 0.8, 0.12, -53.6, 0.4, 163.5, true);
  box(MAT.bed, 0.7, 0.08, 0.95, -57.4, 0.42, 166, false);
  box(MAT.bed, 0.7, 0.08, 0.95, -52.8, 0.42, 162.5, false);
  addSign(['ЖУРНАЛ СМЕНЫ', 'ПОСЛЕДНЯЯ ЗАПИСЬ: 03:17'], -55, 2.55, 154.5, 0, '#b5c0bd');

  // Первая сюжетная улика: терминал дежурной смены, который можно изучить.
  const loreScreenMat = new THREE.MeshStandardMaterial({
    color: 0x172522, roughness: 0.38, metalness: 0.22,
    emissive: 0x164b3a, emissiveIntensity: 0.7
  });
  const loreFrameMat = new THREE.MeshStandardMaterial({ color: 0x252d2f, roughness: 0.76, metalness: 0.4 });
  const shiftTerminal = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.72, 0.12), loreFrameMat);
  shiftTerminal.position.set(-25, 1.55, 81.25);
  shiftTerminal.userData = { type: 'loreShift' };
  world.add(shiftTerminal);
  interactiveItems.push(shiftTerminal);
  const shiftScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.48), loreScreenMat);
  shiftScreen.position.set(-25, 1.58, 81.17);
  world.add(shiftScreen);
  // Оставленные стулья и раскрытая папка намекают, что сотрудники ушли посреди работы.
  box(MAT.cab, 0.52, 0.08, 0.52, -27.6, 0.48, 82.4, false);
  box(trimMat, 0.42, 0.035, 0.56, -23.3, 0.91, 83.2, false);
  box(MAT.bed, 0.025, 0.012, 0.48, -23.3, 0.935, 83.2, false);

  // Узел связи: стойка с аварийным терминалом и панелью, показывающей временную рассинхронизацию.
  const commsFrame = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.25, 0.16), loreFrameMat);
  commsFrame.position.set(0, 1.35, 194.8);
  commsFrame.userData = { type: 'loreChannel7' };
  world.add(commsFrame);
  interactiveItems.push(commsFrame);
  const commsScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(1.52, 0.9),
    new THREE.MeshStandardMaterial({
      color: 0x1a202c, roughness: 0.3, metalness: 0.15,
      emissive: 0x1b2c65, emissiveIntensity: 0.8
    })
  );
  commsScreen.position.set(0, 1.37, 194.705);
  world.add(commsScreen);
  for (let x = -1.05; x <= 1.05; x += 0.35) {
    box(trimMat, 0.055, 0.055, 0.18, x, 0.62, 195, false);
  }

  for (let x = -34; x <= 34; x += 17) {
    box(trimMat, 5.2, 0.07, 0.08, x, 2.92, 53, false);
    box(panelMat, 1.3, 2.3, 0.12, x, 1.15, 52.2, false);
    box(warningMat, 0.12, 0.12, 0.035, x - 0.42, 2.55, 52.1, false);
  }
}

function spawnKeycard(x, y, z, level, colorHex, type) {
  const card = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x182124, metalness: 0.62, roughness: 0.38
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.026, 0.25), bodyMat);
  card.add(body);

  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(0.365, 0.225),
    new THREE.MeshBasicMaterial({ map: generateKeycardTexture(level, colorHex) })
  );
  face.rotation.x = -Math.PI / 2;
  face.position.y = 0.014;
  card.add(face);

  const edgeMat = new THREE.MeshStandardMaterial({
    color: colorHex, emissive: colorHex, emissiveIntensity: 0.16,
    metalness: 0.45, roughness: 0.42
  });
  const edge = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.008, 0.018), edgeMat);
  edge.position.set(0, 0.018, -0.105);
  card.add(edge);

  card.position.set(x, y, z);
  card.rotation.y = (Math.random() - 0.5) * 0.28;
  card.rotation.x = -0.035;
  card.userData = { type, baseY: y, phase: Math.random() * Math.PI * 2 };
  world.add(card);
  interactiveItems.push(card);
}

function spawnBattery(x, y, z) {
  const batteryPack = new THREE.Group();
  const shellMat = new THREE.MeshStandardMaterial({
    color: 0x182322, metalness: 0.58, roughness: 0.32
  });
  const shell = new THREE.Mesh(
    new THREE.CylinderGeometry(0.105, 0.105, 0.34, 16), shellMat
  );
  batteryPack.add(shell);

  const wrapMat = new THREE.MeshStandardMaterial({
    color: 0x526b43, metalness: 0.28, roughness: 0.48
  });
  const wrap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.108, 0.108, 0.19, 16), wrapMat
  );
  batteryPack.add(wrap);

  const terminalMat = new THREE.MeshStandardMaterial({
    color: 0xb8c1bd, metalness: 0.86, roughness: 0.22
  });
  const terminal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.043, 0.043, 0.025, 12), terminalMat
  );
  terminal.position.y = 0.182;
  batteryPack.add(terminal);

  const insulator = new THREE.Mesh(
    new THREE.CylinderGeometry(0.071, 0.071, 0.012, 16),
    new THREE.MeshStandardMaterial({ color: 0x171b1a, roughness: 0.7 })
  );
  insulator.position.y = 0.174;
  batteryPack.add(insulator);

  const labelCanvas = document.createElement('canvas');
  labelCanvas.width = 256; labelCanvas.height = 128;
  const g = labelCanvas.getContext('2d');
  g.fillStyle = '#202a25'; g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#a8c58b'; g.font = 'bold 27px monospace';
  g.fillText('D-12 POWER', 12, 43);
  g.fillStyle = '#d7dfd0'; g.font = 'bold 38px monospace';
  g.fillText('18650', 12, 91);
  g.fillStyle = '#81917a'; g.font = '15px monospace';
  g.fillText('RECHARGE CELL', 148, 112);
  const labelTex = new THREE.CanvasTexture(labelCanvas);
  labelTex.encoding = THREE.sRGBEncoding;
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(0.16, 0.105),
    new THREE.MeshBasicMaterial({ map: labelTex })
  );
  label.position.set(0, 0, 0.106);
  batteryPack.add(label);

  const indicator = new THREE.Mesh(
    new THREE.SphereGeometry(0.018, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0x9cff68 })
  );
  indicator.position.set(0.073, 0.06, 0.073);
  batteryPack.add(indicator);

  batteryPack.position.set(x, y, z);
  batteryPack.rotation.z = -0.12;
  batteryPack.userData = { type: 'battery', baseY: y, phase: Math.random() * Math.PI * 2 };
  world.add(batteryPack);
  interactiveItems.push(batteryPack);
}

// === 5. ИНВЕНТАРЬ И ВЗАИМОДЕЙСТВИЕ ===
function updateInventoryHUD() {
  const items = [];
  if (window.playerState.keycardL1) items.push("<span style='color:#00aaff;'>[Карта L-1]</span>");
  if (window.playerState.keycardL2) items.push("<span style='color:#aa00ff;'>[Карта L-2]</span>");
  document.getElementById("inv-items").innerHTML = items.length ? items.join(" ") : "Пусто";
}

function interact3D() {
  // Обновляем цель непосредственно в момент нажатия: сенсорная кнопка и клавиша E
  // не должны зависеть от устаревшего состояния предыдущего кадра.
  updateInteractionReticle();
  const target = currentInteractionTarget;
  if (!target || !camera || currentInteractionDistance > 3.8) {
    showToast("Подойдите ближе и наведите прицел на предмет");
    return;
  }

  const itemIndex = interactiveItems.indexOf(target);
  if (itemIndex !== -1) {
    playSound('pickup');
    const t = target.userData.type;
    if (t === 'keycardL1') { window.playerState.keycardL1 = true; showToast("Получена карта L-1"); }
    else if (t === 'keycardL2') { window.playerState.keycardL2 = true; showToast("Получена карта L-2"); }
    else if (t === 'battery') {
      const restored = Math.min(50, 100 - battery);
      battery = Math.min(100, battery + 50);
      showToast(restored > 0 ? "Батарея фонаря +" + restored + "%" : "Заряд фонаря уже полный");
    }
    else if (t === 'powerRelay') {
      if (window.playerState.powerRestored) showToast("ГЕНЕРАТОР D-12 · ПИТАНИЕ УЖЕ ВОССТАНОВЛЕНО");
      else {
        setFacilityPower(true);
        playSound("door");
        showToast("ПИТАНИЕ ВОССТАНОВЛЕНО · СЛУЖЕБНЫЙ ОБХОД ОТКРЫТ\nИщите проход вдоль левой стены за залом содержания.", 6500);
      }
      currentInteractionTarget = null;
      return;
    }
    else if (t === 'loreShift') {
      showToast("ЖУРНАЛ СМЕНЫ · 03:17 — «Смена завершена. Нас шестеро в комнате, но в отражении монитора — семеро. Гирс приказал не смотреть на камеры. Если запись найдут: НЕ ВЫХОДИТЕ ЧЕРЕЗ ЛИФТ».", 9000);
    }
    else if (t === 'loreChannel7') {
      const radioIndex = Number(window.playerState.radioMessages || 0);
      playRadioIntercept(radioIndex);
      // Терминал остаётся на месте: канал можно прослушать повторно, но каждый раз
      // открывается следующий фрагмент перехвата.
      currentInteractionTarget = null;
      return;
    }

    interactiveItems.splice(itemIndex, 1);
    pickupAnimations.push({ object: target, elapsed: 0, duration: 0.2, startY: target.position.y, startScale: target.scale.clone() });
    currentInteractionTarget = null;
    updateInventoryHUD();
    return;
  }

  const tryDoor = (door, key, msg, onOpen) => {
    if (!door || target !== door) return false;
    if (door.userData.locked && door === doors.doorL2) {
      if (window.playerState[key]) {
        playSound("door");
        releaseFacilityLockdown(true);
        openDoor(door);
      } else {
        playSound("deny");
        showToast("АВАРИЙНАЯ БЛОКИРОВКА L-2 · НУЖНА КАРТА L-2 ДЛЯ РУЧНОГО СБРОСА");
      }
    } else if (window.playerState[key]) (onOpen || openDoor)(door);
    else { playSound('deny'); showToast(msg); }
    currentInteractionTarget = null;
    return true;
  };

  const serviceDoorTarget = doors.doorService;
  if (serviceDoorTarget && target === serviceDoorTarget) {
    if (window.playerState.powerRestored) openDoor(serviceDoorTarget);
    else { playSound("deny"); showToast("СЛУЖЕБНЫЙ ШЛЮЗ ОБЕСТОЧЕН · ВОССТАНОВИТЕ ПИТАНИЕ В МАСТЕРСКОЙ"); }
    currentInteractionTarget = null;
    return;
  }

  tryDoor(doors.doorL1, 'keycardL1', "Нужна ключ-карта L-1 (кабинет администрации)") ||
  tryDoor(doors.doorL2, 'keycardL2', "Нужна ключ-карта L-2 (серверная)") ||
  tryDoor(doors.doorExit, 'keycardL2', "Выход заблокирован: нужна карта L-2", () => {
    document.exitPointerLock();
    document.getElementById("three-container").classList.add("hidden");
    document.getElementById("text-game").classList.remove("hidden");
    renderChapter(3);
  });
}

function openDoor(mesh) {
  if (!mesh || mesh.userData.locked || mesh.userData.opened || mesh.userData.opening) return;
  mesh.userData.opening = true;
  playSound('door');
  if (mesh.userData.lamp) mesh.userData.lamp.material.color.set(0x00ff66);
  walls = walls.filter(w => w.mesh !== mesh);
  openingDoors.push({ mesh, targetY: mesh.position.y + 3.0 });
}

function updateAutomaticDoors() {
  if (!camera || !window.playerState) return;
  for (const [door, key] of [[doors.doorL1, 'keycardL1'], [doors.doorL2, 'keycardL2']]) {
    if (!door || door.userData.locked || door.userData.opened || door.userData.opening || !window.playerState[key]) continue;
    const dx = camera.position.x - door.position.x;
    const dz = camera.position.z - door.position.z;
    if (dx * dx + dz * dz < 2.8 * 2.8) openDoor(door);
  }
}

// === 6. МИНИ-КАРТА ===
function drawMinimap() {
  const canvas = document.getElementById("minimap-canvas");
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, 120, 120);
  const scale = 1.2, cx = 60, cy = 14;

  ctx.fillStyle = 'rgba(0,255,102,0.25)';
  walls.forEach(({ box }) => {
    if (box.max.y - box.min.y < 3) return; // только стены, без мебели
    ctx.fillRect(cx + box.min.x * scale, cy + box.min.z * scale,
      (box.max.x - box.min.x) * scale, (box.max.z - box.min.z) * scale);
  });

  ctx.fillStyle = '#ffaa00';
  Object.values(doors).forEach(d => {
    if (d.position.y < 2.0) ctx.fillRect(cx + d.position.x * scale - 4, cy + d.position.z * scale, 8, 2);
  });

  const px = cx + camera.position.x * scale, pz = cy + camera.position.z * scale;
  const levelLabel = camera.position.y > -1.5 ? "УРОВЕНЬ 0" : (camera.position.y > -4.5 ? "B1" : "B2");
  ctx.fillStyle = "#d8c69b"; ctx.font = "bold 10px monospace"; ctx.fillText(levelLabel, 5, 10);
  const yaw = camera.rotation.y;
  ctx.strokeStyle = '#00ff66';
  ctx.beginPath(); ctx.moveTo(px, pz);
  ctx.lineTo(px - Math.sin(yaw) * 9, pz - Math.cos(yaw) * 9); ctx.stroke();
  ctx.fillStyle = '#00ff66';
  ctx.beginPath(); ctx.arc(px, pz, 3, 0, Math.PI * 2); ctx.fill();
}

// === 7. ИГРОВОЙ ЦИКЛ ===
const _pBox = new THREE.Box3();
function floorHeightAt(x, z) {
  // Два лестничных марша: основной уровень -> B1 -> B2.
  const ramp = (z, upperZ, lowerZ, upperY, lowerY) => {
    if (z > upperZ || z < lowerZ) return null;
    const t = THREE.MathUtils.clamp((upperZ - z) / (upperZ - lowerZ), 0, 1);
    return THREE.MathUtils.lerp(upperY, lowerY, t);
  };
  const b1 = ramp(z, -55, -75, 0, -3);
  if (b1 !== null && Math.abs(x) < 3.5) return b1;
  if (z <= -75 && z >= -95 && Math.abs(x) < 3.5) return -3;
  const b2 = ramp(z, -95, -115, -3, -6);
  if (b2 !== null && Math.abs(x) < 3.5) return b2;
  if (z < -115 && z >= -137 && Math.abs(x) < 3.5) return -6;
  return 0;
}
function collides(x, z) {
  const r = 0.4;
  const ground = floorHeightAt(x, z);
  _pBox.min.set(x - r, ground, z - r);
  _pBox.max.set(x + r, ground + 1.8, z + r);
  for (let i = 0; i < walls.length; i++) if (walls[i].box.intersectsBox(_pBox)) return true;
  return false;
}

// One scripted apparition: a low-poly silhouette that fades in and out down the main corridor.
let distantApparition = null;
let apparitionClock = 0;
let apparitionFired = false;
let apparitionCueFired = false;

function createDistantApparition() {
  apparitionClock = 0;
  apparitionFired = false;
  apparitionCueFired = false;
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x030607, transparent: true, opacity: 0,
    depthWrite: false, side: THREE.DoubleSide
  });
  const makeSilhouette = () => {
    const silhouette = new THREE.Group();
    const addPart = (geometry, x, y, z, sx = 1, sy = 1, sz = 1) => {
      const mesh = new THREE.Mesh(geometry, shadowMat);
      mesh.position.set(x, y, z);
      mesh.scale.set(sx, sy, sz);
      mesh.frustumCulled = false;
      silhouette.add(mesh);
    };
    addPart(new THREE.BoxGeometry(0.52, 1.05, 0.2), 0, 1.42, 0);
    addPart(new THREE.SphereGeometry(0.23, 7, 5), 0, 2.12, 0);
    addPart(new THREE.BoxGeometry(0.18, 0.82, 0.18), -0.19, 0.48, 0);
    addPart(new THREE.BoxGeometry(0.18, 0.82, 0.18), 0.19, 0.48, 0);
    addPart(new THREE.BoxGeometry(0.16, 0.9, 0.17), -0.34, 1.42, 0);
    addPart(new THREE.BoxGeometry(0.16, 0.9, 0.17), 0.34, 1.42, 0);
    return silhouette;
  };
  const group = makeSilhouette();
  group.position.set(1.65, 0, 16.8);
  group.visible = false;
  world.add(group);
  const glassGroup = makeSilhouette();
  glassGroup.position.set(-13.65, 0, 57.0);
  glassGroup.visible = false;
  world.add(glassGroup);
  distantApparition = { group, glassGroup, shadowMat, eyeMat: shadowMat };
}
function updateDistantApparition(delta, locked) {
  if (!distantApparition || !locked || apparitionFired) return;
  apparitionClock += delta;
  if (apparitionClock < 18) return;

  const elapsed = apparitionClock - 18;
  const fadeIn = Math.min(1, elapsed / 1.4);
  const fadeOut = Math.max(0, 1 - Math.max(0, elapsed - 3.4) / 1.8);
  const opacity = Math.min(fadeIn, fadeOut) * 0.82;
  distantApparition.group.visible = opacity > 0.015;
  distantApparition.glassGroup.visible = opacity > 0.015;
  distantApparition.shadowMat.opacity = opacity;
  distantApparition.eyeMat.opacity = Math.min(1, opacity * 1.7);

  if (elapsed < 1.5) {
    distantApparition.group.position.x = 1.65 + Math.sin(elapsed * 1.7) * 0.045;
    distantApparition.glassGroup.position.z = 57.0 + Math.sin(elapsed * 1.1) * 0.38;
  }
  if (!apparitionCueFired && elapsed >= 0.05) {
    apparitionCueFired = true;
    showToast("ДВИЖЕНИЕ ЗАФИКСИРОВАНО В КОРИДОРЕ...", 4200);
    playSound("deny");
  }
  if (elapsed >= 5.2) {
    distantApparition.group.visible = false;
    distantApparition.glassGroup.visible = false;
    apparitionFired = true;
  }
}

// Context reticle: проверяем только реальные интерактивные объекты, а не весь мир
// (иначе собственные руки/декор могли перехватывать луч).
const interactionRaycaster = new THREE.Raycaster();
const interactionRayOrigin = new THREE.Vector2(0, 0);
let currentInteractionTarget = null;
let currentInteractionDistance = Infinity;

function isDescendantOf(object, rootObject) {
  let node = object;
  while (node) {
    if (node === rootObject) return true;
    node = node.parent;
  }
  return false;
}

function updateInteractionReticle() {
  const root = document.getElementById("three-container");
  const dot = root && root.querySelector(".crosshair");
  const hand = root && root.querySelector(".interaction-hand");
  if (!dot || !hand || !camera || !scene || window.__keterPaused) {
    if (dot) dot.classList.remove("is-targeting");
    if (hand) hand.classList.remove("is-visible");
    currentInteractionTarget = null;
    currentInteractionDistance = Infinity;
    return;
  }

  camera.updateMatrixWorld(true);
  if (world) world.updateMatrixWorld(true);

  const targets = interactiveItems.concat(Object.values(doors).filter(Boolean));
  interactionRaycaster.setFromCamera(interactionRayOrigin, camera);
  interactionRaycaster.near = 0;
  interactionRaycaster.far = 3.8;

  const targetHits = interactionRaycaster.intersectObjects(targets, true);
  let target = null;
  let targetDistance = Infinity;
  if (targetHits.length) {
    const hit = targetHits[0];
    for (const candidate of targets) {
      if (isDescendantOf(hit.object, candidate)) {
        target = candidate;
        targetDistance = hit.distance;
        break;
      }
    }
  }

  // Стена должна блокировать подбор, но не должна перекрывать предмет,
  // закреплённый на её поверхности (панель, карта или терминал).
  if (target && walls.length) {
    // В walls также попадают столы, кровати и ящики. Они не должны перекрывать
    // предметы, лежащие сверху: блокирующими считаем только высокие перегородки.
    const blockers = walls.filter(entry => {
      if (!entry || !entry.mesh) return false;
      const bounds = entry.box || new THREE.Box3().setFromObject(entry.mesh);
      return bounds.max.y - bounds.min.y > 2.2;
    }).map(entry => entry.mesh);
    const blockHits = interactionRaycaster.intersectObjects(blockers, true);
    const blocked = blockHits.some(hit => {
      const belongsToTarget = targets.some(candidate => isDescendantOf(hit.object, candidate));
      return !belongsToTarget && hit.distance < targetDistance - 0.22;
    });
    if (blocked) {
      target = null;
      targetDistance = Infinity;
    }
  }

  currentInteractionTarget = target;
  currentInteractionDistance = target ? targetDistance : Infinity;
  dot.classList.toggle("is-targeting", !!target);
  hand.classList.toggle("is-visible", !!target);
}

function animate3D() {
  if (document.getElementById("three-container").classList.contains("hidden")) return;
  requestAnimationFrame(animate3D);

  // На телефонах ограничиваем частоту до 30 FPS, снижая нагрев и скачки времени кадра.
  const mobileGPU = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || Number(navigator.maxTouchPoints || 0) > 0;
  const frameNow = performance.now();
  if (mobileGPU && frameNow - lastMobileFrame < 33.3) return;
  if (mobileGPU) lastMobileFrame = frameNow;

  // Меню паузы замораживает симуляцию, но оставляет цикл рендера готовым к продолжению.
  if (window.__keterPaused) {
    prevTime = performance.now();
    return;
  }

  updateInteractionReticle();

  const time = performance.now();
  const delta = Math.min((time - prevTime) / 1000, 0.1); // защита от скачков после смены вкладки
  prevTime = time;

  const locked = isLocked();
  updateAutomaticDoors();
  const touchDevice = (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) ||
    (navigator.maxTouchPoints > 0);
  const controlsActive = locked || touchDevice;
  if (hintEl) hintEl.style.display = (locked || touchDevice) ? 'none' : 'block';

  // Медленное пробуждение: взгляд поднимается с пола лифта.
  if (wakeupActive) {
    wakeupProgress = Math.min(1, wakeupProgress + delta / 3.4);
    const t = wakeupProgress * wakeupProgress * (3 - 2 * wakeupProgress);
    camera.position.y = 0.72 + 0.88 * t;
    camera.rotation.x = 0.22 * (1 - t);
    if (wakeupProgress >= 1) wakeupActive = false;
  }

  // Не блокируем WASD, если Pointer Lock недоступен (часто бывает в Electron).
  // Пока 3D-сцена активна, клавиатура и мышь над игровым окном продолжают работать.
  if (!window.__keterPaused) {
    // Батарея
    if (flashlightOn && battery > 0) {
      battery -= delta * (isSprinting ? 0.3 : 0.08);
      const batteryHUD = document.getElementById("battery-level");
      batteryHUD.textContent = `${Math.max(0, Math.round(battery))}%`;
      batteryHUD.classList.toggle("battery-low", battery <= 30 && battery > 15);
      batteryHUD.classList.toggle("battery-critical", battery <= 15);
      if (battery <= 0) {
        flashlightOn = false;
        flashlight.intensity = 0;
        if (firstPersonRig && firstPersonRig.userData.torchLens) firstPersonRig.userData.torchLens.material.emissiveIntensity = 0;
        showToast("Фонарь погас");
      } else if (battery < 15) {
        flashlight.intensity = Math.random() < 0.08 ? 1.0 : 5.0; // мерцание
        if (!lowBatteryStaticPlayed) {
          lowBatteryStaticPlayed = true;
          try {
            const staticAudio = new Audio("audio/static.mp3");
            staticAudio.volume = Math.min(1, Number(window.__keterVolume ?? 0.7) * 0.3);
            const staticPromise = staticAudio.play();
            if (staticPromise && typeof staticPromise.catch === "function") {
              staticPromise.catch(() => {});
            }
          } catch (error) {
            // Мерцание фонаря продолжает работать без аудио.
          }
        }
      } else {
        lowBatteryStaticPlayed = false;
      }
    }

    // Движение относительно направления взгляда (только по горизонтали)
    const speed = isSprinting ? 7.4 : 4.4;

    let dirZ = Number(moveForward) - Number(moveBackward);
    let dirX = Number(moveRight) - Number(moveLeft);
    // Диагональ не должна быть быстрее движения по одной оси.
    const inputLength = Math.hypot(dirX, dirZ);
    if (inputLength > 1) {
      dirX /= inputLength;
      dirZ /= inputLength;
    }
    const sin = Math.sin(camera.rotation.y), cos = Math.cos(camera.rotation.y);
    const targetVelocityX = (-sin * dirZ + cos * dirX) * speed;
    const targetVelocityZ = (-cos * dirZ - sin * dirX) * speed;
    const response = (dirX || dirZ) ? 16.0 : 22.0;
    const blend = Math.min(1, response * delta);
    velocity.x += (targetVelocityX - velocity.x) * blend;
    velocity.z += (targetVelocityZ - velocity.z) * blend;

    const nx = camera.position.x + velocity.x * delta;
    const nz = camera.position.z + velocity.z * delta;
    if (!collides(nx, camera.position.z)) camera.position.x = nx; else velocity.x = 0;
    if (!collides(camera.position.x, nz)) camera.position.z = nz; else velocity.z = 0;
    // Поддерживаем высоту камеры по профилю лестничных маршей.
    const groundY = floorHeightAt(camera.position.x, camera.position.z);
    camera.position.y = groundY + 1.6;

    // Покачивание головы и шаги (один звук на каждый шаг)
    if (dirZ || dirX) {
      headBobTimer += delta * (isSprinting ? 16 : 10.5);
      const s = Math.sin(headBobTimer);
      camera.position.y = floorHeightAt(camera.position.x, camera.position.z) + 1.6 + s * 0.04;
      if (s < -0.9) { if (stepReady) { playSound('step'); stepReady = false; } }
      else if (s > 0) stepReady = true;
    }
  }

  updateDistantApparition(delta, controlsActive);

  // Сюжетные ивенты: каждый триггер срабатывает только один раз за запуск.
  if (controlsActive && eventTriggers.length) {
    for (const event of eventTriggers) {
      if (!event.fired && Math.hypot(camera.position.x - event.x, camera.position.z - event.z) < event.radius) {
        event.fired = true;
        // Событие влияет на освещение: короткий провал питания, затем аварийный импульс.
        eventPulseTimer = Math.max(eventPulseTimer, event.blackout ? 1.9 : 0.9);
        if (event.blackout) eventBlackoutTimer = Math.max(eventBlackoutTimer, 0.72);
        if (event.alarm) {
          startFacilityAlarm(18);
          setFacilityLockdown(true);
          showToast("⚠ ПРОТОКОЛ KETER · ЛОКДАУН D-12\nДверь L-2 заблокирована. Аварийный сброс доступен у панели двери.", 6200);
          if (Number.isInteger(event.radio)) playRadioIntercept(event.radio);
        }
        playSound(event.sound || 'deny');
        if (!event.alarm) showToast(event.message, 6500);
        break;
      }
    }
  }

  // Предметы втягиваются в руку и исчезают, вместо мгновенного удаления.
  for (let i = pickupAnimations.length - 1; i >= 0; i--) {
    const a = pickupAnimations[i];
    a.elapsed += delta;
    const t = Math.min(1, a.elapsed / a.duration);
    const eased = t * t * (3 - 2 * t);
    a.object.position.y = a.startY + eased * 0.28;
    a.object.scale.copy(a.startScale).multiplyScalar(1 - eased * 0.92);
    a.object.rotation.y += delta * 7;
    if (t >= 1) {
      world.remove(a.object);
      pickupAnimations.splice(i, 1);
    }
  }

  // Анимация открытия дверей
  for (let i = openingDoors.length - 1; i >= 0; i--) {
    const d = openingDoors[i];
    d.mesh.position.y += (d.targetY - d.mesh.position.y) * Math.min(1, delta * 4);
    if (Math.abs(d.targetY - d.mesh.position.y) < 0.02) {
      d.mesh.position.y = d.targetY;
      d.mesh.userData.opening = false;
      d.mesh.userData.opened = true;
      openingDoors.splice(i, 1);
    }
  }

  // Лёгкое покачивание рук и фонаря синхронно с шагами.
  if (firstPersonRig) {
    const moving = controlsActive && (moveForward || moveBackward || moveLeft || moveRight);
    const bob = moving ? Math.sin(headBobTimer * 0.5) : 0;
    firstPersonRig.position.y = moving ? Math.abs(bob) * 0.018 : 0;
    firstPersonRig.position.x = moving ? Math.sin(headBobTimer * 0.25) * 0.012 : 0;
    firstPersonRig.rotation.z = moving ? Math.sin(headBobTimer * 0.25) * 0.012 : 0;
  }

  // Пленочный дрифт камеры (не накапливается)
  camera.rotation.z = Math.sin(time * 0.0007) * 0.004 + (Math.random() - 0.5) * 0.0008;

  if (eventBlackoutTimer > 0) eventBlackoutTimer = Math.max(0, eventBlackoutTimer - delta);
  if (eventPulseTimer > 0) eventPulseTimer = Math.max(0, eventPulseTimer - delta);
  updateFacilityAlarm(delta, time);
  if (emergencyPulse) {
    const pulse = Math.max(0, Math.sin(time * 0.0019));
    const recoveryFlash = eventPulseTimer > 0 ? Math.max(0, Math.sin((1.9 - eventPulseTimer) * 10)) * 2.1 : 0;
    const alarmFlash = facilityAlarmTimer > 0 ? 0.7 + Math.max(0, Math.sin(time * 0.012)) * 1.6 : 0;
    emergencyPulse.intensity = eventBlackoutTimer > 0 ? 0.035 : 0.18 + pulse * 1.25 + recoveryFlash + alarmFlash;
  }

  if (time - lastLightUpdate >= 100) {
    lastLightUpdate = time;
    flickers.forEach(f => {
      const powerOnline = !!(window.playerState && window.playerState.powerRestored);
      if (f.powerRequired && !powerOnline) { f.light.intensity = 0; return; }
      const outage = eventBlackoutTimer > 0 || (!powerOnline && Math.random() < 0.065);
      const recovery = eventPulseTimer > 0 && eventBlackoutTimer <= 0;
      f.light.intensity = f.base * (outage ? 0.025 : powerOnline ? 1.0 : recovery ? 1.05 + Math.random() * 0.35 : 0.82 + Math.random() * 0.18);
    });
  }
  if (MAT) MAT.keter.emissiveIntensity = 0.7 + 0.3 * Math.sin(time * 0.003);
  if (dust && dust.visible && time - lastDustUpdate >= 80) {
    const dustDelta = Math.min((time - lastDustUpdate) / 1000, 0.1);
    lastDustUpdate = time;
    const p = dust.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let y = p.getY(i) + dustDelta * 0.05; if (y > 3) y = 0;
      p.setY(i, y); p.setX(i, p.getX(i) + Math.sin(time * 0.0005 + i) * 0.0015);
    }
    p.needsUpdate = true;
  }

  if (time - lastMinimapDraw >= 120) {
    lastMinimapDraw = time;
    drawMinimap();
  }
  try { renderer.render(scene, camera); }
  catch (error) {
    if (window.__keterReportError) window.__keterReportError("Ошибка отрисовки 3D-сцены", error);
    console.error("[KETER] render failed:", error);
  }
}

// Старт
renderChapter(1);

// ==================================================
// ГЛАВНОЕ МЕНЮ И НАСТРОЙКИ (объединено с игровым ядром)
// ==================================================

/*
 * PROJECT: KETER — интерфейс и настройки
 * ВАЖНО:
 * 1. Переименуйте старый script.js в game-core.js.
 * 2. Этот файл сохраните как script.js.
 * 3. Подключайте только этот script.js в index.html.
 *
 * Оригинальный game-core.js сохраняет карту, сюжет,
 * двери, ключ-карты, фонарь, инвентарь и мини-карту.
 */

(() => {
  "use strict";

  const SETTINGS_KEY = "keterSettings";

  const DEFAULT_SETTINGS = {
    quality: "balanced",
    visualStyle: "cinematic",
    shadows: false,
    brightness: 0.95,
    renderScale: 1,
    fieldOfView: 90,
    contrast: 1,
    volume: 0.7,
    mouseSensitivity: 0.002,
    controlMode: "auto"
  };

  let settings = loadSettings();
  // Migrate older narrow mobile FOV defaults so an APK update does not keep the old tunnel-like view.
  if (getControlMode() === "mobile" && settings.fieldOfView < 85) {
    settings.fieldOfView = 90;
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (_) {}
  }
  window.__keterVolume = settings.volume;

  function getControlMode() {
    if (settings.controlMode === "pc" || settings.controlMode === "mobile") return settings.controlMode;
    const touch = (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) ||
      Number(navigator.maxTouchPoints || 0) > 0;
    return touch ? "mobile" : "pc";
  }

  function syncControlMode() {
    const mode = getControlMode();
    window.__keterControlMode = mode;
    document.documentElement.dataset.keterControlMode = mode;
    window.dispatchEvent(new CustomEvent("keter-control-mode-change", { detail: { mode } }));
    return mode;
  }
  let coreLoaded = false;
  let sessionStarted = false;
  let pauseRequested = false;
  let originalPlaySound = null;
  let originalInit3DMode = null;
  let overlay;
  let menuPanel;
  let settingsPanel;
  let statusText;
  let vhsAmbient = null;

  function getVhsAmbient() {
    if (!vhsAmbient) {
      vhsAmbient = new Audio("audio/vhs.mp3");
      vhsAmbient.loop = true;
      vhsAmbient.preload = "auto";
      vhsAmbient.volume = Math.min(1, settings.volume * 0.18);
    }
    return vhsAmbient;
  }

  function startVhsAmbient() {
    try {
      if (typeof setFacilityAmbience === "function" && is3DVisible()) setFacilityAmbience(true);
      const audio = getVhsAmbient();
      audio.volume = Math.min(1, settings.volume * 0.18);
      if (settings.volume <= 0) {
        audio.pause();
        return;
      }
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {});
      }
    } catch (error) {
      console.warn("[KETER] Не удалось запустить VHS-аудио:", error);
    }
  }

  function pauseVhsAmbient() {
    if (vhsAmbient) vhsAmbient.pause();
    if (typeof setFacilityAmbience === "function") setFacilityAmbience(false);
  }

  function loadSettings() {
    try {
      const saved = JSON.parse(
        localStorage.getItem(SETTINGS_KEY) || "{}"
      );

      const merged = { ...DEFAULT_SETTINGS, ...saved };

      if (merged.quality === "medium") merged.quality = "balanced";
      if (!["low", "balanced", "high", "ultra"].includes(merged.quality)) {
        merged.quality = DEFAULT_SETTINGS.quality;
      }
      if (!["cinematic", "vhs", "cold", "emergency", "nightvision", "monochrome"].includes(merged.visualStyle)) {
        merged.visualStyle = DEFAULT_SETTINGS.visualStyle;
      }
      if (!["auto", "pc", "mobile"].includes(merged.controlMode)) {
        merged.controlMode = DEFAULT_SETTINGS.controlMode;
      }

      merged.shadows = Boolean(merged.shadows);
      merged.brightness = clamp(Number(merged.brightness) || DEFAULT_SETTINGS.brightness, 0.65, 1.5);
      merged.renderScale = clamp(Number(merged.renderScale) || DEFAULT_SETTINGS.renderScale, 0.65, 1.15);
      merged.fieldOfView = clamp(Number(merged.fieldOfView) || DEFAULT_SETTINGS.fieldOfView, 60, 110);
      merged.contrast = clamp(Number(merged.contrast) || DEFAULT_SETTINGS.contrast, 0.85, 1.25);
      merged.volume = clamp(Number(merged.volume) || 0, 0, 1);
      merged.mouseSensitivity = clamp(
        Number(merged.mouseSensitivity) || 0.002,
        0.0005,
        0.006
      );

      return merged;
    } catch (error) {
      console.warn("[KETER] Не удалось прочитать настройки:", error);
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (error) {
      console.warn("[KETER] Не удалось сохранить настройки:", error);
      setStatus("Не удалось сохранить настройки.");
    }
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function el(id) {
    return document.getElementById(id);
  }

  function is3DVisible() {
    const container = el("three-container");
    return !!container && !container.classList.contains("hidden");
  }

  function isPointerLocked() {
    const canvas = typeof renderer !== "undefined" && renderer && renderer.domElement;
    return document.pointerLockElement === document.body ||
      (!!canvas && document.pointerLockElement === canvas);
  }

  function setStatus(message) {
    if (statusText) statusText.textContent = message;
  }

  // --------------------------------------------------
  // ИНТЕРФЕЙС
  // --------------------------------------------------

  function addStyles() {
    if (el("keter-menu-styles")) return;

    const style = document.createElement("style");
    style.id = "keter-menu-styles";
    style.textContent = `
      #keter-overlay {
        background: linear-gradient(90deg, rgba(0,0,0,.78) 0%, rgba(0,0,0,.28) 55%, rgba(0,0,0,.12) 100%), #05090b;
      }
      #keter-menu-world {
        position: absolute; inset: 0; z-index: 0; overflow: hidden; pointer-events: none;
        background: radial-gradient(ellipse at 50% 44%, #293236 0%, #0b1012 56%, #020405 100%);
      }
      #keter-menu-world canvas { display:block; width:100%; height:100%; }
      #keter-overlay .keter-panel { z-index: 2; width: min(100%, 490px); background: linear-gradient(145deg, rgba(5,10,12,.94), rgba(3,6,7,.86)); backdrop-filter: blur(8px); }
      #keter-overlay::before { z-index: 1; }
      #keter-overlay::after { z-index: 3; }
      #keter-overlay {
        position: fixed;
        inset: 0;
        z-index: 99999;
        display: flex;
        align-items: center;
        justify-content: flex-start;
        padding: 20px clamp(16px, 3vw, 48px);
        overflow-y: auto;
        color: #dce8df;
        background:
          linear-gradient(90deg, rgba(0,0,0,.42) 0%, rgba(0,0,0,.12) 58%, rgba(0,0,0,.08) 100%),
          url("menu-background.svg") center / cover no-repeat,
          #030506;
        font-family: "Courier New", monospace;
        box-sizing: border-box;
        isolation: isolate;
      }
      #keter-overlay::before {
        content: "";
        position: fixed;
        inset: 0;
        pointer-events: none;
        opacity: .3;
        background-image:
          repeating-linear-gradient(0deg, rgba(205,224,215,.11) 0 1px, transparent 1px 3px),
          repeating-linear-gradient(0deg, transparent 0 44%, rgba(220,235,228,.035) 44.2% 44.7%, transparent 45% 100%),
          linear-gradient(90deg, rgba(255,25,20,.035), transparent 22% 77%, rgba(30,160,255,.025)),
          linear-gradient(90deg, transparent 0 48%, rgba(255,30,25,.07) 49%, transparent 50% 100%);
        background-size: 100% 4px, 100% 100%, 100% 100%, 100% 100%;
        animation: keter-vhs-jitter 9s steps(1, end) infinite, keter-vhs-tracking 13s linear infinite;
        pointer-events: none;
        mix-blend-mode: screen;
      }
      @keyframes keter-vhs-jitter {
        0%, 76%, 78%, 91%, 93%, 100% { opacity: .24; transform: translateX(0); filter: none; }
        77% { opacity: .42; transform: translateX(3px); filter: saturate(1.5); }
        79% { opacity: .16; transform: translateX(-2px); }
        92% { opacity: .48; transform: translateX(2px); }
        94% { opacity: .12; transform: translateX(-1px); }
      }
      @keyframes keter-vhs-tracking {
        0%, 100% { background-position: 0 0, 0 -120%, 0 0, 0 0; }
        50% { background-position: 0 0, 0 120%, 0 0, 0 0; }
      }
      #keter-overlay {
        filter: saturate(.82) contrast(1.06);
      }
      #keter-overlay .keter-title {
        position: relative;
        text-shadow: 2px 0 rgba(255,30,25,.22), -2px 0 rgba(30,190,255,.14), 0 0 24px rgba(230,20,18,.16);
      }
      #keter-main-menu .keter-title {
        animation: keter-title-flicker 8s steps(1, end) infinite;
      }
      @keyframes keter-title-flicker {
        0%, 72%, 74%, 100% { opacity: 1; transform: translateX(0); }
        73% { opacity: .82; transform: translateX(1px); }
        75% { opacity: .96; transform: translateX(-1px); }
      }
      #keter-overlay::after {
        text-shadow: 1px 0 rgba(255,30,25,.25), -1px 0 rgba(30,190,255,.18);
      }
      @media (prefers-reduced-motion: reduce) {
        #keter-overlay::before, #keter-main-menu .keter-title { animation: none !important; }
      }
      #keter-overlay::after {
        content: "CAM 01 // MAIN ELEVATOR     •     REC 00:00:17     •     INTERNAL USE ONLY";
        position: fixed;
        left: 22px;
        right: 22px;
        bottom: 16px;
        padding-top: 10px;
        border-top: 1px solid rgba(89,125,98,.25);
        color: rgba(112,145,120,.48);
        font-size: 9px;
        letter-spacing: 2px;
        text-align: center;
        pointer-events: none;
      }

      #keter-overlay.keter-hidden {
        display: none !important;
      }

      #keter-overlay * {
        box-sizing: border-box;
      }

      .keter-panel {
        position: relative;
        z-index: 1;
        width: min(100%, 570px);
        max-height: calc(100vh - 40px);
        overflow-y: auto;
        margin-right: auto;
        padding: clamp(22px, 3.5vw, 36px);
        border: 1px solid rgba(106,139,120,.48);
        background:
          linear-gradient(135deg, rgba(3,7,7,.96), rgba(3,6,7,.86) 72%),
          #050708;
        -webkit-backdrop-filter: blur(3px);
        backdrop-filter: blur(3px);
        box-shadow: 0 32px 100px rgba(0,0,0,.84), 0 0 0 1px rgba(120,170,130,.035), 0 0 38px rgba(255,25,18,.055);
        overflow-x: hidden;
      }
      .keter-panel::before {
        content: "";
        position: absolute;
        top: 0; left: 0; right: 0;
        height: 3px;
        background: linear-gradient(90deg, #ff463f 0 3%, #6bff9b 3% 20%, #17271c 20% 100%);
        box-shadow: 0 0 14px rgba(255,45,40,.22);
      }
      .keter-panel::after {
        content: "D-12 / SEC-03";
        position: absolute;
        top: 14px;
        right: 18px;
        color: #536b59;
        font-size: 9px;
        letter-spacing: 1.5px;
      }
      #keter-main-menu { min-height: 0; }
      #keter-main-menu .keter-title {
        color: #f0f3ee;
        text-shadow: 2px 0 rgba(255,30,25,.2), -2px 0 rgba(30,190,255,.12), 0 0 22px rgba(230,20,18,.13);
        letter-spacing: .075em;
      }
      #keter-main-menu .keter-divider { background: linear-gradient(90deg, #71302c, #2b3b32 55%, transparent); }
      #keter-main-menu .keter-button { border-color: rgba(115,145,130,.42); background: rgba(0,0,0,.34); }
      #keter-main-menu .keter-button.primary { background: rgba(120,255,158,.92); border-color: #8affaa; }
      @media (max-width: 720px) {
        #keter-overlay { justify-content: center; padding: 12px; background-position: 63% center; }
        .keter-panel { margin: auto; max-height: calc(100vh - 24px); }
        #keter-main-menu .keter-title { font-size: clamp(38px, 11vw, 54px); }
      }
      @media (prefers-reduced-motion: reduce) {
        #keter-overlay::before, #keter-main-menu .keter-eyebrow::before { animation: none !important; }
      }
      #keter-main-menu .keter-eyebrow::before {
        content: "● LIVE ";
        color: #ff5149;
        letter-spacing: 1px;
        animation: keter-alarm 1.8s steps(2, end) infinite;
      }
      @keyframes keter-alarm {
        50% { opacity: .28; }
      }
      .keter-alert-banner {
        display: flex;
        align-items: center;
        gap: 10px;
        margin: 2px 0 18px;
        padding: 10px 12px;
        color: #d9a39a;
        border: 1px solid rgba(159,59,50,.38);
        border-left: 3px solid #a73a32;
        background: linear-gradient(90deg, rgba(83,20,18,.25), rgba(8,12,9,.4));
        font-size: 10px;
        line-height: 1.5;
        letter-spacing: .7px;
      }
      .keter-alert-banner b { color: #ff8174; font-weight: 700; }
      .keter-terminal-footer {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        margin-top: 18px;
        padding-top: 12px;
        border-top: 1px solid #1b2b20;
        color: #526b58;
        font-size: 9px;
        letter-spacing: .7px;
      }
      #keter-main-menu .keter-title {
        font-size: clamp(42px, 8vw, 64px);
        letter-spacing: 4px;
        margin-top: 8px;
      }
      #keter-main-menu .keter-subtitle {
        max-width: 46ch;
      }
      .keter-status-strip {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
        margin: 8px 0 22px;
      }
      .keter-status-cell {
        min-width: 0;
        padding: 10px 9px;
        border: 1px solid #263d2d;
        background: rgba(0,0,0,.24);
      }
      .keter-status-cell span {
        display: block;
        margin-bottom: 6px;
        color: #829887;
        font-size: 9px;
        letter-spacing: 1.4px;
      }
      .keter-status-cell b {
        display: block;
        color: #a9f9bc;
        font-size: 10px;
        line-height: 1.35;
        overflow-wrap: anywhere;
      }
      .keter-status-cell b.warning { color: #ffb66e; }
      .keter-controls { padding-top: 2px; font-size: 10px; }

      .keter-eyebrow {
        color: #6bff9b;
        font-size: 11px;
        letter-spacing: 3px;
        margin-bottom: 12px;
      }

      .keter-title {
        color: #eaffee;
        font-size: clamp(30px, 7vw, 48px);
        font-weight: 900;
        letter-spacing: 3px;
        line-height: 1.1;
        margin: 0 0 8px;
        text-shadow: 0 0 18px rgba(0,255,100,.16);
      }

      .keter-subtitle {
        color: #91a998;
        font-size: 12px;
        line-height: 1.7;
        margin-bottom: 26px;
      }

      .keter-divider {
        height: 1px;
        background: #284431;
        margin: 20px 0;
      }

      .keter-button {
        display: block;
        width: 100%;
        min-height: 46px;
        margin-top: 10px;
        padding: 12px 15px;
        color: #dcebe0;
        text-align: left;
        font: inherit;
        font-size: 13px;
        letter-spacing: .5px;
        border: 1px solid #304438;
        background: linear-gradient(100deg, rgba(15,25,18,.96), rgba(5,10,7,.96));
        cursor: pointer;
        position: relative;
        transition: background .18s, border-color .18s, color .18s, transform .18s;
        box-shadow: inset 3px 0 0 rgba(0,0,0,0);
      }

      .keter-button:hover,
      .keter-button:focus-visible {
        color: #8dffad;
        border-color: #69ff91;
        background: linear-gradient(100deg, #14291a, #08110b);
        outline: none;
        transform: translateX(2px);
        box-shadow: inset 3px 0 0 #69ff91;
      }

      .keter-button.primary {
        color: #09130c;
        font-weight: bold;
        border-color: #79ff9e;
        background: #79ff9e;
      }

      .keter-button.primary:hover {
        background: #a0ffba;
      }

      .keter-label {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 16px;
        margin: 20px 0 8px;
        color: #d7e5db;
        font-size: 13px;
      }

      .keter-label output {
        color: #76ff9b;
      }

      .keter-select,
      .keter-range {
        width: 100%;
        accent-color: #71ff98;
      }

      .keter-select {
        padding: 10px;
        color: #e6eee8;
        border: 1px solid #304438;
        background: #101a13;
        font: inherit;
      }

      .keter-range {
        cursor: pointer;
      }

      .keter-check {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-top: 18px;
        color: #d7e5db;
        font-size: 13px;
      }

      .keter-check input {
        width: 17px;
        height: 17px;
        accent-color: #71ff98;
      }

      .keter-status {
        min-height: 18px;
        margin-top: 18px;
        color: #829887;
        font-size: 11px;
        line-height: 1.5;
      }

      .keter-footnote {
        margin-top: 22px;
        color: #586c5d;
        font-size: 10px;
        line-height: 1.6;
      }

      /* PROJECT KETER // revised containment terminal menu */
      #keter-overlay {
        background: linear-gradient(90deg, rgba(0,0,0,.82), rgba(0,0,0,.42) 58%, rgba(0,0,0,.12)), url("menu-background.svg") center / cover no-repeat, #020405;
        filter: none;
      }
      #keter-overlay::before { opacity: .18; mix-blend-mode: normal; }
      #keter-overlay .keter-panel {
        width: min(100%, 610px); padding: clamp(24px, 4vw, 42px);
        border-color: rgba(151,166,157,.34);
        background: linear-gradient(115deg, rgba(8,12,13,.97), rgba(5,8,9,.91)), #050708;
        box-shadow: 0 34px 110px rgba(0,0,0,.88), inset 4px 0 0 rgba(153,42,36,.72);
        backdrop-filter: none; -webkit-backdrop-filter: none;
      }
      #keter-main-menu .keter-eyebrow { color: #c36a60; font-size: 10px; letter-spacing: 2.5px; }
      #keter-main-menu .keter-title { margin: 12px 0 10px; font-size: clamp(42px, 7vw, 68px); letter-spacing: .045em; text-shadow: 0 3px 28px rgba(0,0,0,.9), 2px 0 rgba(180,40,34,.18); }
      #keter-main-menu .keter-subtitle { max-width: 48ch; color: #9ba6a2; letter-spacing: .045em; }
      #keter-main-menu .keter-status-strip { gap: 6px; margin: 20px 0 14px; }
      #keter-main-menu .keter-status-cell { border-color: rgba(137,153,145,.22); background: rgba(18,24,25,.72); }
      #keter-main-menu .keter-status-cell span { color: #798681; letter-spacing: 1.6px; }
      #keter-main-menu .keter-status-cell b { color: #d0d8d2; }
      #keter-main-menu .keter-status-cell b.warning { color: #d8796e; }
      #keter-main-menu .keter-alert-banner { border-color: rgba(157,61,54,.35); border-left-color: #a94139; background: linear-gradient(90deg, rgba(79,24,22,.28), rgba(8,12,13,.55)); }
      #keter-main-menu .keter-button { min-height: 48px; padding: 14px 16px; border-color: rgba(142,158,149,.28); background: rgba(16,22,22,.78); color: #d8dfda; }
      #keter-main-menu .keter-button:hover, #keter-main-menu .keter-button:focus-visible { border-color: #c16a60; background: rgba(67,28,27,.52); color: #fff; box-shadow: inset 3px 0 #b94b42; transform: translateX(3px); }
      #keter-main-menu .keter-button.primary { border-color: #b74a41; background: #9e3933; color: #fff; box-shadow: 0 5px 24px rgba(135,35,30,.2); }
      #keter-main-menu .keter-button.primary:hover { background: #b64a40; }
      #keter-main-menu .keter-divider { background: linear-gradient(90deg, rgba(170,70,60,.7), rgba(111,128,119,.25), transparent); }
      #keter-main-menu .keter-controls { color: #7f8b85; font-size: 10px; }
      #keter-main-menu .keter-terminal-footer { border-color: rgba(130,145,137,.18); color: #69756f; }
      @media (max-width: 720px) {
        #keter-overlay { background: linear-gradient(90deg, rgba(0,0,0,.84), rgba(0,0,0,.52)), #020405; }
        #keter-overlay .keter-panel { width: min(100%, 460px); margin: auto; max-height: calc(100dvh - 24px); }
        #keter-menu-world { opacity: .78; }
        #keter-overlay .keter-panel { width: 100%; }
      }
      @media (max-width: 480px) {
        #keter-overlay { padding: 10px 10px 40px; }
        #keter-overlay::after { left: 10px; right: 10px; bottom: 5px; font-size: 7px; }
        .keter-panel { padding: 26px 18px 22px; }
        .keter-panel::after { top: 10px; right: 10px; font-size: 8px; }
        .keter-terminal-footer { flex-direction: column; gap: 5px; }
        .keter-status-strip { grid-template-columns: 1fr; }
        .keter-status-cell { display: flex; justify-content: space-between; gap: 12px; }
        .keter-status-cell span { margin: 0; }
        #keter-main-menu .keter-title { letter-spacing: 2px; }
      }
    `;

    document.head.appendChild(style);
  }

  function makeButton(label, callback, primary = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "keter-button" + (primary ? " primary" : "");
    button.textContent = label;
    button.addEventListener("click", () => {
      playUiSound();
      callback();
    });
    return button;
  }

  function makePanel(id, eyebrow, title, subtitle) {
    const panel = document.createElement("section");
    panel.id = id;
    panel.className = "keter-panel";

    const eye = document.createElement("div");
    eye.className = "keter-eyebrow";
    eye.textContent = eyebrow;

    const heading = document.createElement("h1");
    heading.className = "keter-title";
    heading.textContent = title;

    const sub = document.createElement("div");
    sub.className = "keter-subtitle";
    sub.textContent = subtitle;

    panel.append(eye, heading, sub);
    return panel;
  }

  function showPanel(panel) {
    menuPanel.hidden = panel !== menuPanel;
    settingsPanel.hidden = panel !== settingsPanel;
  }

  function showOverlay(panel) {
    showPanel(panel);
    overlay.classList.remove("keter-hidden");
  }

  // Освобождаем WebGL-контекст 3D-меню перед запуском игровой сцены.
  // Android WebView часто имеет жёсткий лимит активных WebGL-контекстов.
  let disposeMenuScene = null;

  function hideOverlay() {
    overlay.classList.add("keter-hidden");
    if (disposeMenuScene) {
      const dispose = disposeMenuScene;
      disposeMenuScene = null;
      dispose();
    }
  }

  function createMenuScene() {
    if (!window.THREE || !overlay || overlay.querySelector("#keter-menu-world")) return;
    const world = document.createElement("div");
    world.id = "keter-menu-world";
    world.setAttribute("aria-hidden", "true");
    overlay.prepend(world);

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: "low-power" });
    } catch (error) {
      console.warn("[KETER] 3D menu renderer unavailable; keeping fallback background.", error);
      return;
    }
    const mobile = (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) ||
      Number(navigator.maxTouchPoints || 0) > 0;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 0.48 : 0.72));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = mobile ? 1.42 : 1.32;
    renderer.shadowMap.enabled = false;
    renderer.domElement.setAttribute("aria-hidden", "true");
    world.appendChild(renderer.domElement);

    const menuScene = new THREE.Scene();
    menuScene.background = new THREE.Color(0x080d10);
    menuScene.fog = new THREE.Fog(0x080d10, 10, 31);
    const menuCamera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 70);
    menuCamera.position.set(0, 2.05, 7.8);
    menuCamera.lookAt(0, 1.8, -9);

    const mat = (color, roughness = 0.86, metalness = 0.18) =>
      new THREE.MeshStandardMaterial({ color, roughness, metalness });
    const concrete = mat(0x343b3d, 0.98, 0.04);
    const darkSteel = mat(0x171e21, 0.72, 0.55);
    const steel = mat(0x566064, 0.58, 0.68);
    const floorMat = mat(0x242a2c, 0.94, 0.12);
    const warning = new THREE.MeshStandardMaterial({ color: 0x641b18, emissive: 0x8e160f, emissiveIntensity: 0.55, roughness: 0.7 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(9, 29), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -6.5);
    menuScene.add(floor);
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(9, 29), concrete);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, 5, -6.5);
    menuScene.add(ceiling);
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.34, 5, 29), concrete);
    leftWall.position.set(-4.35, 2.5, -6.5);
    const rightWall = leftWall.clone();
    rightWall.position.x = 4.35;
    menuScene.add(leftWall, rightWall);

    // Recessed elevator bay and partially opened steel doors.
    const back = new THREE.Mesh(new THREE.BoxGeometry(5.1, 4.8, 0.35), darkSteel);
    back.position.set(0, 2.4, -19.4);
    menuScene.add(back);
    const frameTop = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.22, 0.5), steel);
    frameTop.position.set(0, 4.25, -18.95);
    const frameLeft = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3.8, 0.5), steel);
    frameLeft.position.set(-2.15, 2.2, -18.95);
    const frameRight = frameLeft.clone();
    frameRight.position.x = 2.15;
    menuScene.add(frameTop, frameLeft, frameRight);
    const doorGeo = new THREE.BoxGeometry(1.55, 3.55, 0.12);
    const doorLeft = new THREE.Mesh(doorGeo, steel);
    doorLeft.position.set(-1.42, 2.05, -18.8);
    const doorRight = new THREE.Mesh(doorGeo, steel);
    doorRight.position.set(1.42, 2.05, -18.8);
    menuScene.add(doorLeft, doorRight);

    // Elevator state display and a compact rotating emergency beacon.
    const indicatorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.34, 0.12), darkSteel);
    indicatorFrame.position.set(0, 4.48, -18.55);
    const indicatorFace = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.12, 0.035),
      new THREE.MeshStandardMaterial({ color: 0x8b3029, emissive: 0xd63b30, emissiveIntensity: 1.2, roughness: 0.4 }));
    indicatorFace.position.set(0, 4.48, -18.46);
    menuScene.add(indicatorFrame, indicatorFace);
    const beacon = new THREE.Group();
    const beaconBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.12, 8), darkSteel);
    const beaconLens = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, 0.12), warning);
    beaconLens.position.y = 0.16;
    beacon.add(beaconBase, beaconLens);
    beacon.position.set(3.82, 3.65, -15.5);
    menuScene.add(beacon);

    // Repeating wall ribs, floor guides and ceiling luminaires add depth without expensive detail.
    for (let z = 4; z > -18; z -= 3.6) {
      for (const side of [-1, 1]) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.12, 4.65, 0.16), darkSteel);
        rib.position.set(side * 4.12, 2.35, z);
        menuScene.add(rib);
      }
      const lightHousing = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.07, 0.38), darkSteel);
      lightHousing.position.set(0, 4.91, z - 0.9);
      const lightLens = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.025, 0.2), mat(0x9da9a4, 0.35, 0.1));
      lightLens.position.set(0, 4.86, z - 0.9);
      menuScene.add(lightHousing, lightLens);
    }
    for (const side of [-1, 1]) {
      const guide = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.018, 24), mat(0x7b332d, 0.7, 0.25));
      guide.position.set(side * 0.72, 0.015, -6.5);
      menuScene.add(guide);
    }
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.42, 0.08), warning);
    sign.position.set(0, 4.55, -18.65);
    menuScene.add(sign);

    menuScene.add(new THREE.HemisphereLight(0x91a2aa, 0x151313, 0.82));
    const ambient = new THREE.AmbientLight(0x9eabb0, 0.62);
    menuScene.add(ambient);
    const coldLight = new THREE.PointLight(0xa8c4d0, mobile ? 13 : 18, 24, 1.8);
    coldLight.position.set(0, 4.25, -5);
    menuScene.add(coldLight);
    const redLight = new THREE.PointLight(0xf02e24, mobile ? 7 : 10, 16, 1.8);
    redLight.position.set(0, 3.65, -17.8);
    menuScene.add(redLight);

    let lastRender = 0;
    let frame = 0;
    let disposed = false;
    const render = (time) => {
      if (disposed) return;
      frame = requestAnimationFrame(render);
      if (overlay.classList.contains("keter-hidden") || time - lastRender < (mobile ? 90 : 55)) return;
      lastRender = time;
      const t = time * 0.001;
      // Slow, deliberate elevator cycle: doors part, pause, then seal again.
      const cycle = (t % 34) / 34;
      const openPhase = Math.max(0, Math.min(1, (cycle - 0.34) / 0.13));
      const closePhase = Math.max(0, Math.min(1, (cycle - 0.68) / 0.13));
      const smoothOpen = openPhase * openPhase * (3 - 2 * openPhase);
      const smoothClose = closePhase * closePhase * (3 - 2 * closePhase);
      const doorAmount = Math.max(0, smoothOpen - smoothClose);
      doorLeft.position.x = -1.42 - doorAmount * 0.78;
      doorRight.position.x = 1.42 + doorAmount * 0.78;
      doorLeft.position.z = -18.8 + Math.sin(t * 0.7) * 0.006;
      doorRight.position.z = -18.8 - Math.sin(t * 0.7) * 0.006;
      menuCamera.position.x = Math.sin(t * 0.22) * 0.11;
      menuCamera.position.y = 2.05 + Math.sin(t * 0.31) * 0.035;
      menuCamera.position.z = 7.8 + Math.sin(t * 0.12) * 0.12;
      menuCamera.lookAt(Math.sin(t * 0.16) * 0.12, 1.8, -9);
      const alarmPulse = 0.72 + Math.max(0, Math.sin(t * 3.4)) * 0.28;
      redLight.intensity = (mobile ? 7 : 10) * alarmPulse;
      beacon.rotation.y = t * 1.8;
      beaconLens.material.emissiveIntensity = 0.65 + Math.max(0, Math.sin(t * 4.2)) * 1.1;
      indicatorFace.material.emissiveIntensity = 0.72 + Math.max(0, Math.sin(t * 2.1)) * 0.8;
      coldLight.intensity = (mobile ? 13 : 18) * (0.94 + Math.sin(t * 0.42) * 0.06);
      renderer.render(menuScene, menuCamera);
    };
    frame = requestAnimationFrame(render);
    const onResize = () => {
      if (disposed) return;
      menuCamera.aspect = window.innerWidth / window.innerHeight;
      menuCamera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener("resize", onResize, { passive: true });

    disposeMenuScene = () => {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
      menuScene.traverse(object => {
        if (object.geometry && typeof object.geometry.dispose === "function") object.geometry.dispose();
        const materials = object.material
          ? (Array.isArray(object.material) ? object.material : [object.material])
          : [];
        materials.forEach(material => {
          if (material && typeof material.dispose === "function") material.dispose();
        });
      });
      world.remove();
      renderer.dispose();
      if (typeof renderer.forceContextLoss === "function") renderer.forceContextLoss();
    };
  }

  function createMenu() {
    addStyles();

    overlay = document.createElement("div");
    overlay.id = "keter-overlay";
    overlay.className = "keter-hidden";

    menuPanel = makePanel(
      "keter-main-menu",
      "SCP FOUNDATION  /  INTERNAL TERMINAL  /  D-12",
      "PROJECT: KETER",
      "СИСТЕМА СДЕРЖИВАНИЯ НЕСТАБИЛЬНА. СВЯЗЬ С ПОВЕРХНОСТЬЮ ПОТЕРЯНА."
    );

    const statusStrip = document.createElement("div");
    statusStrip.className = "keter-status-strip";
    [
      ["СИСТЕМА", "АВАРИЙНАЯ", "warning"],
      ["СЕКТОР", "D-12", ""],
      ["ДОПУСК", "НЕ ПОДТВЕРЖДЁН", "warning"]
    ].forEach(([label, value, state]) => {
      const item = document.createElement("div");
      item.className = "keter-status-cell";
      const small = document.createElement("span");
      small.textContent = label;
      const strong = document.createElement("b");
      strong.textContent = value;
      if (state) strong.classList.add(state);
      item.append(small, strong);
      statusStrip.appendChild(item);
    });
    menuPanel.appendChild(statusStrip);

    const alertBanner = document.createElement("div");
    alertBanner.className = "keter-alert-banner";
    alertBanner.innerHTML = "<b>! АВАРИЙНЫЙ ПРОТОКОЛ</b><span>Внутренняя сеть недоступна. Последний пакет данных получен 00:17:43 назад.</span>";
    menuPanel.appendChild(alertBanner);

    menuPanel.appendChild(
      makeButton("▶  НАЧАТЬ / ПРОДОЛЖИТЬ", startOrContinue, true)
    );

    menuPanel.appendChild(
      makeButton("＋  НОВАЯ ИГРА", newGame)
    );

    menuPanel.appendChild(
      makeButton("▤  ДОСЬЕ КЛЮЧЕВЫХ СОТРУДНИКОВ", () => {
        hideOverlay();
        sessionStarted = true;
        if (typeof renderChapter === "function") renderChapter("PERSONNEL_DOSSIER");
      })
    );

    menuPanel.appendChild(
      makeButton("⚙  НАСТРОЙКИ", () => {
        showOverlay(settingsPanel);
      })
    );

    const divider = document.createElement("div");
    divider.className = "keter-divider";
    menuPanel.appendChild(divider);

    const help = document.createElement("div");
    help.className = "keter-subtitle keter-controls";
    help.textContent =
      "УПРАВЛЕНИЕ: WASD — движение · SHIFT — бег · F — фонарь · E — взаимодействие · ESC — пауза";
    menuPanel.appendChild(help);

    const terminalFooter = document.createElement("div");
    terminalFooter.className = "keter-terminal-footer";
    const footerLeft = document.createElement("span");
    footerLeft.textContent = "INCIDENT D-12 / FILE 07-44";
    const footerRight = document.createElement("span");
    footerRight.textContent = "СИНХРОНИЗАЦИЯ: НЕТ";
    terminalFooter.append(footerLeft, footerRight);
    menuPanel.appendChild(terminalFooter);

    settingsPanel = makePanel(
      "keter-settings",
      "SYSTEM CONFIGURATION",
      "НАСТРОЙКИ",
      "Параметры сохраняются на этом устройстве."
    );
    settingsPanel.hidden = true;

    createSettingsControls();

    settingsPanel.appendChild(
      makeButton("↩  НАЗАД", () => {
        showOverlay(menuPanel);
      })
    );

    const reset = makeButton("СБРОСИТЬ НАСТРОЙКИ", resetSettings);
    settingsPanel.appendChild(reset);

    statusText = document.createElement("div");
    statusText.className = "keter-status";
    settingsPanel.appendChild(statusText);

    const footnote = document.createElement("div");
    footnote.className = "keter-footnote";
    footnote.textContent =
      "Пресеты меняют разрешение рендера. На телефонах действует безопасный предел GPU; " +
      "цветовые режимы можно переключать без перезапуска.";
    settingsPanel.appendChild(footnote);

    overlay.append(menuPanel, settingsPanel);
    document.body.appendChild(overlay);
    createMenuScene();
  }

  function createSettingsControls() {
    const controlLabel = document.createElement("label");
    controlLabel.className = "keter-label";
    controlLabel.htmlFor = "keter-control-mode";
    controlLabel.textContent = "Режим управления";

    const controlMode = document.createElement("select");
    controlMode.id = "keter-control-mode";
    controlMode.className = "keter-select";
    [
      ["auto", "Автоматически — по устройству"],
      ["pc", "ПК — клавиатура и мышь"],
      ["mobile", "Телефон — джойстик и сенсорные кнопки"]
    ].forEach(([value, label]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      controlMode.appendChild(option);
    });
    controlMode.value = settings.controlMode;
    controlMode.addEventListener("change", () => {
      settings.controlMode = controlMode.value;
      saveSettings();
      const mode = syncControlMode();
      setStatus(mode === "mobile"
        ? "Сенсорное управление включено. Перезапустите текущую сессию, если кнопки не появились."
        : "Управление ПК включено. Используйте WASD и мышь.");
    });
    settingsPanel.append(controlLabel, controlMode);

    const controlHint = document.createElement("div");
    controlHint.className = "keter-footnote";
    controlHint.textContent = "Режим сохраняется на устройстве. При выборе «Автоматически» игра сама определяет телефон или ПК.";
    settingsPanel.appendChild(controlHint);

    const qualityLabel = document.createElement("label");
    qualityLabel.className = "keter-label";
    qualityLabel.htmlFor = "keter-quality";
    qualityLabel.textContent = "Качество графики";

    const quality = document.createElement("select");
    quality.id = "keter-quality";
    quality.className = "keter-select";

    [
      ["low", "Производительность — слабые телефоны и ПК"],
      ["balanced", "Сбалансированное — рекомендуемое"],
      ["high", "Высокое — больше деталей"],
      ["ultra", "Максимум — мощные устройства"]
    ].forEach(([value, text]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = text;
      quality.appendChild(option);
    });

    quality.value = settings.quality;
    quality.addEventListener("change", () => {
      settings.quality = quality.value;
      saveSettings();
      applyGraphicsSettings();
      setStatus("Качество графики обновлено.");
    });

    settingsPanel.append(qualityLabel, quality);

    const graphicsHint = document.createElement("div");
    graphicsHint.className = "keter-footnote keter-graphics-hint";
    graphicsHint.textContent = "Профиль влияет на разрешение рендера и нагрузку на устройство. Изменения применяются сразу.";
    settingsPanel.appendChild(graphicsHint);

    const styleLabel = document.createElement("label");
    styleLabel.className = "keter-label";
    styleLabel.htmlFor = "keter-visual-style";
    styleLabel.textContent = "Визуальный стиль комплекса";
    const visualStyle = document.createElement("select");
    visualStyle.id = "keter-visual-style";
    visualStyle.className = "keter-select";
    [
      ["cinematic", "Кинематографичный реализм — нейтральный контраст"],
      ["vhs", "VHS — плёночные помехи и грязная запись"],
      ["cold", "Холодный реализм — синеватая сталь"],
      ["emergency", "Аварийный — красный свет тревоги"],
      ["nightvision", "Ночное видение — зелёный монохром"],
      ["monochrome", "Чёрно-белый — архивная камера"]
    ].forEach(([value, label]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      visualStyle.appendChild(option);
    });
    visualStyle.value = settings.visualStyle;
    visualStyle.addEventListener("change", () => {
      settings.visualStyle = visualStyle.value;
      saveSettings();
      applyGraphicsSettings();
      setStatus("Визуальный стиль обновлён.");
    });
    settingsPanel.append(styleLabel, visualStyle);

    const shadowLabel = document.createElement("label");
    shadowLabel.className = "keter-check";

    const shadow = document.createElement("input");
    shadow.type = "checkbox";
    shadow.checked = settings.shadows;
    shadow.addEventListener("change", () => {
      settings.shadows = shadow.checked;
      saveSettings();
      applyGraphicsSettings();
      setStatus("Настройка теней обновлена.");
    });

    const shadowText = document.createElement("span");
    shadowText.textContent = "Динамические тени";

    shadowLabel.append(shadow, shadowText);
    settingsPanel.appendChild(shadowLabel);

    addRangeSetting({
      id: "keter-render-scale",
      title: "Масштаб разрешения",
      min: 0.65,
      max: 1.15,
      step: 0.05,
      value: settings.renderScale,
      format: value => `${Math.round(Number(value) * 100)}%`,
      onChange: value => {
        settings.renderScale = Number(value);
        saveSettings();
        applyGraphicsSettings();
      }
    });

    addRangeSetting({
      id: "keter-brightness",
      title: "Яркость / экспозиция",
      min: 0.7,
      max: 1.5,
      step: 0.05,
      value: settings.brightness,
      format: value => Number(value).toFixed(2),
      onChange: value => {
        settings.brightness = Number(value);
        saveSettings();
        applyGraphicsSettings();
      }
    });

    addRangeSetting({
      id: "keter-contrast",
      title: "Контраст изображения",
      min: 0.85,
      max: 1.25,
      step: 0.05,
      value: settings.contrast,
      format: value => `${Math.round(Number(value) * 100)}%`,
      onChange: value => {
        settings.contrast = Number(value);
        saveSettings();
        applyGraphicsSettings();
      }
    });

    addRangeSetting({
      id: "keter-fov",
      title: "Угол обзора",
      min: 60,
      max: 110,
      step: 1,
      value: settings.fieldOfView,
      format: value => `${Math.round(Number(value))}°`,
      onChange: value => {
        settings.fieldOfView = Number(value);
        saveSettings();
        if (typeof camera !== "undefined" && camera) {
          camera.fov = settings.fieldOfView;
          camera.updateProjectionMatrix();
        }
      }
    });

    addRangeSetting({
      id: "keter-volume",
      title: "Громкость звуков",
      min: 0,
      max: 1,
      step: 0.05,
      value: settings.volume,
      format: value => `${Math.round(Number(value) * 100)}%`,
      onChange: value => {
        settings.volume = Number(value);
        window.__keterVolume = settings.volume;
        saveSettings();

        if (vhsAmbient) {
          vhsAmbient.volume = Math.min(1, settings.volume * 0.18);
          if (settings.volume <= 0) {
            pauseVhsAmbient();
          } else if (isPointerLocked() && is3DVisible()) {
            startVhsAmbient();
          }
        }
        if (is3DVisible() && typeof setFacilityAmbience === "function") {
          setFacilityAmbience(settings.volume > 0);
        }
      }
    });

    addRangeSetting({
      id: "keter-sensitivity",
      title: "Чувствительность мыши",
      min: 0.0005,
      max: 0.006,
      step: 0.0001,
      value: settings.mouseSensitivity,
      format: value => `${(Number(value) / 0.002).toFixed(1)}×`,
      onChange: value => {
        settings.mouseSensitivity = Number(value);
        saveSettings();
      }
    });
  }

  function addRangeSetting({
    id, title, min, max, step, value, format, onChange
  }) {
    const label = document.createElement("label");
    label.className = "keter-label";
    label.htmlFor = id;

    const name = document.createElement("span");
    name.textContent = title;

    const output = document.createElement("output");
    output.textContent = format(value);

    label.append(name, output);

    const range = document.createElement("input");
    range.id = id;
    range.className = "keter-range";
    range.type = "range";
    range.min = String(min);
    range.max = String(max);
    range.step = String(step);
    range.value = String(value);

    range.addEventListener("input", () => {
      output.textContent = format(range.value);
      onChange(range.value);
    });

    settingsPanel.append(label, range);
  }

  // --------------------------------------------------
  // ЗВУК И ГРАФИКА
  // --------------------------------------------------

  function playUiSound() {
    if (!coreLoaded || settings.volume <= 0) return;
    try {
      playSound("click");
    } catch (error) {
      // Не блокируем меню, если Web Audio недоступен.
    }
  }

  function applyPbrSurfaceDetail(enabled) {
    if (!wallMaterial || !floorMaterial || !doorMaterial || !tableMaterial || !serverMaterial || !MAT) return;

    if (enabled && !pbrDetailMaps) {
      // Three compact grayscale map pairs; shared by compatible materials to limit GPU memory.
      pbrDetailMaps = {
        concrete: makeSurfaceMaps("concrete"),
        steel: makeSurfaceMaps("steel"),
        paint: makeSurfaceMaps("paint")
      };
    }

    const applyMaps = (material, maps, bumpScale) => {
      material.bumpMap = enabled ? maps.bump : null;
      material.bumpScale = enabled ? bumpScale : 0;
      material.roughnessMap = enabled ? maps.roughness : null;
      material.needsUpdate = true;
    };

    if (enabled && pbrDetailMaps) {
      applyMaps(wallMaterial, pbrDetailMaps.concrete, 0.026);
      applyMaps(floorMaterial, pbrDetailMaps.concrete, 0.018);
      applyMaps(MAT.ceil, pbrDetailMaps.concrete, 0.016);
      applyMaps(doorMaterial, pbrDetailMaps.paint, 0.018);
      applyMaps(MAT.cab, pbrDetailMaps.paint, 0.014);
      applyMaps(tableMaterial, pbrDetailMaps.steel, 0.012);
      applyMaps(serverMaterial, pbrDetailMaps.steel, 0.01);
    } else {
      [wallMaterial, floorMaterial, doorMaterial, tableMaterial, serverMaterial, MAT.ceil, MAT.cab]
        .filter(Boolean)
        .forEach(material => {
          material.bumpMap = null;
          material.bumpScale = 0;
          material.roughnessMap = null;
          material.needsUpdate = true;
        });
    }
  }

  function applyGraphicsSettings() {
    if (!coreLoaded) return;

    try {
      if (typeof renderer === "undefined" || !renderer) return;

      const touchDevice = (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) ||
        Number(navigator.maxTouchPoints || 0) > 0;
      const profiles = {
        low:      { pixelRatio: touchDevice ? 0.55 : 0.70, shadows: false, exposure: 1.02, fog: 0.88, dust: false },
        balanced: { pixelRatio: touchDevice ? 0.68 : 0.90, shadows: false, exposure: 1.08, fog: 0.94, dust: false },
        high:     { pixelRatio: touchDevice ? 0.78 : 1.05, shadows: false, exposure: 1.12, fog: 1.00, dust: false },
        ultra:    { pixelRatio: touchDevice ? 0.85 : 1.20, shadows: false, exposure: 1.16, fog: 1.00, dust: false }
      };
      // На телефоне пресет тоже меняет разрешение рендера, но остаётся безопасный GPU-предел.
      const profile = profiles[settings.quality] || profiles.balanced;
      const deviceCap = touchDevice ? 0.88 : 1.5;
      // Relief maps improve concrete/steel response on desktop; keep mobile GPU path lean.
      applyPbrSurfaceDetail(!touchDevice && (settings.quality === "high" || settings.quality === "ultra"));
      const ratio = Math.min((window.devicePixelRatio || 1) * settings.renderScale, profile.pixelRatio, deviceCap);
      renderer.setPixelRatio(ratio);
      renderer.setSize(window.innerWidth, window.innerHeight);

      const shadowsEnabled = profile.shadows && settings.shadows && !touchDevice;
      renderer.shadowMap.enabled = shadowsEnabled;
      if (typeof flashlight !== "undefined" && flashlight) {
        flashlight.castShadow = shadowsEnabled;
      }
      renderer.toneMappingExposure = settings.brightness * profile.exposure;
      if (typeof camera !== "undefined" && camera) {
        camera.fov = settings.fieldOfView;
        camera.updateProjectionMatrix();
      }

      if (typeof scene !== "undefined" && scene && scene.fog) {
        scene.fog.density = 0.034 * profile.fog;
      }
      if (typeof dust !== "undefined" && dust) dust.visible = profile.dust;

      const container = el("three-container");
      if (container) {
        const displayBrightness = clamp(settings.brightness / 0.95, 0.68, 1.35);
        // Цветовые режимы работают и на телефонах; без тяжёлых blur и дополнительных проходов.
        const brightness = displayBrightness.toFixed(2);
        const styles = {
          cinematic: "contrast(" + (1.06 * settings.contrast).toFixed(2) + ") brightness(" + brightness + ") saturate(0.92)",
          vhs: "contrast(" + (1.08 * settings.contrast).toFixed(2) + ") brightness(" + brightness + ") sepia(0.12) saturate(0.76)",
          cold: "contrast(" + (1.04 * settings.contrast).toFixed(2) + ") brightness(" + brightness + ") hue-rotate(7deg) saturate(0.78)",
          emergency: "contrast(" + (1.10 * settings.contrast).toFixed(2) + ") brightness(" + brightness + ") sepia(0.18) saturate(1.18) hue-rotate(-8deg)",
          nightvision: "grayscale(0.72) sepia(1) hue-rotate(65deg) saturate(2.2) brightness(" + brightness + ") contrast(" + (1.18 * settings.contrast).toFixed(2) + ")",
          monochrome: "grayscale(1) contrast(" + (1.16 * settings.contrast).toFixed(2) + ") brightness(" + brightness + ")"
        };
        container.style.filter = styles[settings.visualStyle] || styles.cinematic;
      }
    } catch (error) {
      console.warn("[KETER] Не удалось применить графику:", error);
    }
  }

  function resetSettings() {
    settings = { ...DEFAULT_SETTINGS };
    saveSettings();

    const controlMode = el("keter-control-mode");
    if (controlMode) controlMode.value = settings.controlMode;
    syncControlMode();

    const quality = el("keter-quality");
    if (quality) quality.value = settings.quality;
    const visualStyle = el("keter-visual-style");
    if (visualStyle) visualStyle.value = settings.visualStyle;

    const shadow = settingsPanel.querySelector(
      "#keter-settings input[type='checkbox']"
    );
    if (shadow) shadow.checked = settings.shadows;

    const brightness = el("keter-brightness");
    if (brightness) {
      brightness.value = String(settings.brightness);
      brightness.previousElementSibling?.querySelector("output");
    }

    const renderScale = el("keter-render-scale");
    if (renderScale) renderScale.value = String(settings.renderScale);
    const contrast = el("keter-contrast");
    if (contrast) contrast.value = String(settings.contrast);
    const fov = el("keter-fov");
    if (fov) fov.value = String(settings.fieldOfView);
    const volume = el("keter-volume");
    if (volume) volume.value = String(settings.volume);

    const sensitivity = el("keter-sensitivity");
    if (sensitivity) sensitivity.value = String(settings.mouseSensitivity);

    // Синхронизируем громкость фонового VHS после сброса настроек.
    window.__keterVolume = settings.volume;
    if (vhsAmbient) {
      vhsAmbient.volume = Math.min(1, settings.volume * 0.18);
      if (settings.volume <= 0) pauseVhsAmbient();
    }

    // Обновляем подписи слайдеров.
    [
      ["keter-brightness", v => Number(v).toFixed(2)],
      ["keter-render-scale", v => `${Math.round(Number(v) * 100)}%`],
      ["keter-contrast", v => `${Math.round(Number(v) * 100)}%`],
      ["keter-fov", v => `${Math.round(Number(v))}°`],
      ["keter-volume", v => `${Math.round(Number(v) * 100)}%`],
      ["keter-sensitivity", v => `${(Number(v) / 0.002).toFixed(1)}×`]
    ].forEach(([id, format]) => {
      const input = el(id);
      if (input) {
        const output = input.previousElementSibling?.querySelector("output");
        if (output) output.textContent = format(input.value);
      }
    });

    applyGraphicsSettings();
    setStatus("Настройки сброшены.");
  }

  // --------------------------------------------------
  // СОХРАНЕНИЕ СУЩЕСТВУЮЩЕГО ИГРОВОГО ЯДРА
  // --------------------------------------------------

  function startOrContinue() {
    hideOverlay();

    if (!sessionStarted) {
      sessionStarted = true;
      window.__keterPaused = false;
      if (typeof renderChapter === "function") {
        renderChapter(1);
      }
    } else if (is3DVisible() && getControlMode() === "mobile") {
      // На телефонах Pointer Lock отсутствует: возвращаем управление сенсорной панелью.
      window.__keterPaused = false;
      hideOverlay();
      startVhsAmbient();
      setStatus("Сенсорное управление активно.");
    } else if (is3DVisible()) {
      // Захват мыши должен быть вызван действием пользователя. Используем тот же
      // canvas, на котором запрашивается Pointer Lock при первом входе в 3D.
      try {
        const lockTarget = (typeof renderer !== "undefined" && renderer && renderer.domElement) || document.body;
        const request = lockTarget.requestPointerLock();
        if (request && typeof request.catch === "function") {
          request.catch(() => {
            window.__keterPaused = true;
            showOverlay(menuPanel);
            setStatus("Не удалось захватить мышь. Нажмите, чтобы повторить.");
          });
        }
      } catch (error) {
        window.__keterPaused = true;
        showOverlay(menuPanel);
        setStatus("Не удалось захватить мышь. Нажмите, чтобы повторить.");
      }
    } else {
      window.__keterPaused = false;
      if (typeof renderChapter === "function") {
        renderChapter(1);
      }
    }
  }

  function newGame() {
    pauseRequested = false;
    pauseVhsAmbient();
    window.__keterPaused = true;
    moveForward = moveBackward = moveLeft = moveRight = isSprinting = false;

    // Если 3D-мир уже создавался, полный перезапуск сбросит также двери,
    // позицию игрока, фонарь и собранные объекты, не только сюжет.
    if (initialized) {
      try {
        sessionStorage.setItem("keter-start-fresh", "1");
        window.location.reload();
        return;
      } catch (error) {
        console.warn("[KETER] Не удалось перезапустить игру полностью:", error);
      }
    }

    if (document.pointerLockElement) {
      document.exitPointerLock();
    }

    const three = el("three-container");
    const textGame = el("text-game");
    if (three) three.classList.add("hidden");
    if (textGame) textGame.classList.remove("hidden");

    sessionStarted = true;
    if (typeof renderChapter === "function") {
      renderChapter("RESET");
    }

    window.__keterPaused = false;
    hideOverlay();
    setStatus("Новая игра началась.");
  }

  function returnToMainMenu() {
    pauseRequested = false;
    pauseVhsAmbient();
    window.__keterPaused = true;
    moveForward = moveBackward = moveLeft = moveRight = isSprinting = false;

    if (document.pointerLockElement) {
      document.exitPointerLock();
    }

    const three = el("three-container");
    const textGame = el("text-game");

    if (three) three.classList.add("hidden");
    if (textGame) textGame.classList.remove("hidden");

    if (typeof renderChapter === "function") {
      renderChapter(1);
    }

    showOverlay(menuPanel);
    setStatus("Главное меню.");
  }

  function openPauseMenu() {
    if (!is3DVisible()) return;
    pauseRequested = true;
    pauseVhsAmbient();
    window.__keterPaused = true;
    moveForward = moveBackward = moveLeft = moveRight = isSprinting = false;
    showOverlay(menuPanel);
    setStatus("Игра приостановлена. Нажмите «Начать / продолжить», чтобы вернуться.");
  }

  function installCoreHooks() {
    if (typeof init3DMode !== "function") {
      console.error("[KETER] Не найдена функция init3DMode().");
      return;
    }

    // Сохраняем исходную инициализацию карты.
    originalInit3DMode = init3DMode;

    init3DMode = function () {
      try {
        originalInit3DMode();
        if (!renderer) return;
        const touchDevice = (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) ||
          Number(navigator.maxTouchPoints || 0) > 0;
        if (touchDevice && renderer.domElement && !renderer.domElement.dataset.keterPcPointerReady) {
          renderer.domElement.dataset.keterPcPointerReady = "1";
          renderer.domElement.addEventListener("click", () => {
            if (getControlMode() !== "pc" || !is3DVisible() || window.__keterPaused || isPointerLocked()) return;
            try {
              const request = renderer.domElement.requestPointerLock();
              if (request && typeof request.catch === "function") request.catch(() => {});
            } catch (error) {
              console.warn("[KETER] Не удалось захватить указатель мыши:", error);
            }
          });
        }
        applyGraphicsSettings();
        startVhsAmbient();
      } catch (error) {
        if (window.__keterReportError) window.__keterReportError("Не удалось создать сцену сектора D-12", error);
        console.error("[KETER] 3D scene initialization failed:", error);
      }
    };

    // Применяем чувствительность мыши, не меняя механику камеры.
    if (typeof onMouseMove === "function") {
      document.removeEventListener("mousemove", onMouseMove);

      document.addEventListener("mousemove", function (event) {
        if (getControlMode() !== "pc" || !isPointerLocked()) return;

        if (typeof camera === "undefined" || !camera) return;

        camera.rotation.y -=
          event.movementX * settings.mouseSensitivity;

        camera.rotation.x -=
          event.movementY * settings.mouseSensitivity;

        camera.rotation.x = Math.max(
          -Math.PI / 2.2,
          Math.min(Math.PI / 2.2, camera.rotation.x)
        );
      });
    }

    // Масштабируем громкость процедурных звуков, не меняя их тембр.
    if (typeof playSound === "function" && typeof SOUNDS !== "undefined") {
      originalPlaySound = playSound;

      playSound = function (name) {
        if (settings.volume <= 0) return;

        if (name === "deny") {
          try {
            const glitch = new Audio("audio/glitch.mp3");
            glitch.volume = Math.min(1, settings.volume * 0.25);
            const glitchPromise = glitch.play();
            if (glitchPromise && typeof glitchPromise.catch === "function") {
              glitchPromise.catch(() => {});
            }
          } catch (error) {
            // Звук отказа Web Audio остаётся резервным вариантом.
          }
        }

        const sound = SOUNDS[name];
        if (!sound) return originalPlaySound(name);

        const oldVolume = sound.vol;
        sound.vol = oldVolume * settings.volume;

        try {
          originalPlaySound(name);
        } finally {
          sound.vol = oldVolume;
        }
      };
    }

    applyGraphicsSettings();
  }

  // --------------------------------------------------
  // СОБЫТИЯ МЕНЮ И УКАЗАТЕЛЯ
  // --------------------------------------------------

  function installEvents() {
    // Browsers block autoplay until a real user gesture. Start the quiet VHS
    // tape hiss on the first interaction with the menu, then keep it looping.
    document.addEventListener("pointerdown", () => {
      if (!isPointerLocked() && settings.volume > 0) startVhsAmbient();
    }, { passive: true });

    document.addEventListener("keydown", event => {
      if ((event.code === "Enter" || event.code === "Space") &&
          !isPointerLocked() && settings.volume > 0) {
        startVhsAmbient();
      }
    });

    document.addEventListener("pointerlockchange", () => {
      if (isPointerLocked()) {
        pauseRequested = false;
        window.__keterPaused = false;
        startVhsAmbient();
        hideOverlay();
        return;
      }

      // На сенсорном режиме отсутствие Pointer Lock нормально и не должно ставить игру на паузу.
      if (getControlMode() === "mobile") return;
      // Потеря захвата мыши в 3D переводит игру на паузу.
      if (sessionStarted && is3DVisible()) {
        window.__keterPaused = true;
        pauseVhsAmbient();
        moveForward = moveBackward = moveLeft = moveRight = isSprinting = false;
        showOverlay(menuPanel);
        setStatus("Пауза");
      }
    });

    document.addEventListener("keydown", event => {
      if (event.code !== "Escape") return;

      if (is3DVisible()) {
        event.preventDefault();
        openPauseMenu();
      }
    });

    window.addEventListener("blur", () => {
      if (is3DVisible() && sessionStarted) {
        // Не вызываем Pointer Lock автоматически при возвращении.
        window.__keterPaused = true;
        pauseVhsAmbient();
        moveForward = moveBackward = moveLeft = moveRight = isSprinting = false;
        showOverlay(menuPanel);
        setStatus("Окно потеряло фокус. Нажмите «Начать / продолжить».");
      }
    });

    window.addEventListener("resize", () => {
      if (!coreLoaded) return;

      try {
        if (typeof camera !== "undefined" && camera) {
          camera.aspect = window.innerWidth / window.innerHeight;
          camera.updateProjectionMatrix();
        }
        applyGraphicsSettings();
      } catch (error) {
        console.warn("[KETER] Ошибка изменения размера:", error);
      }
    });
  }

  // --------------------------------------------------
  // ЗАПУСК ОБЪЕДИНЁННОГО ФАЙЛА
  // --------------------------------------------------

  function boot() {
    coreLoaded = true;
    syncControlMode();
    createMenu();
    installCoreHooks();
    installEvents();
    applyGraphicsSettings();

    let startFresh = false;
    try {
      startFresh = sessionStorage.getItem("keter-start-fresh") === "1";
      if (startFresh) sessionStorage.removeItem("keter-start-fresh");
    } catch (error) {
      // Если хранилище недоступно, обычное меню всё равно работает.
    }

    if (startFresh && typeof renderChapter === "function") {
      sessionStarted = true;
      window.__keterPaused = false;
      renderChapter(1);
      hideOverlay();
      setStatus("Новая игра началась.");
    } else {
      showOverlay(menuPanel);
      setStatus("Система готова.");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
