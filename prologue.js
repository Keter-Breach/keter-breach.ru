// PROJECT: KETER — пролог: последний спуск и пробуждение в D-12.
// Загружается index.html сразу после script.js.
(() => {
  "use strict";

  // В текущем ядре нет updateFx(): сценарий подключён к реальному циклу animate3D().
  const baseInit = init3DMode;
  const baseAnimate = animate3D;
  const baseInteract = interact3D;

  let active = false;
  let stage = "idle";
  let elapsed = 0;
  let lastFrame = performance.now();
  let hold = 0;
  let holding = false;
  let overlay = null;
  let promptEl = null;
  let lamp = null;
  let doorsL = [];
  let stripes = [];
  let said = new Set();
  let seen = false;

  try {
    seen = sessionStorage.getItem("keter-prologue-seen") === "1";
  } catch (_) {}

  // Добавляем недостающие короткие звуки, не меняя существующие звуки игры.
  if (typeof SOUNDS !== "undefined") {
    SOUNDS.beep = { type: "sine", f0: 880, f1: 620, dur: 0.12, vol: 0.045 };
    SOUNDS.thud = { type: "triangle", f0: 58, f1: 28, dur: 0.34, vol: 0.11 };
    SOUNDS.creak = { type: "sawtooth", f0: 170, f1: 48, dur: 0.62, vol: 0.055 };
  }

  function part(mat, w, h, d, x, y, z, solid) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    world.add(mesh);
    if (solid) walls.push({ mesh, box: new THREE.Box3().setFromObject(mesh) });
    return mesh;
  }

  function buildLift() {
    part(MAT.cab, 0.2, 3.2, 3.6, -1.8, 1.6, -8.2, true);
    part(MAT.cab, 0.2, 3.2, 3.6, 1.8, 1.6, -8.2, true);

    doorsL = [-1, 1].map(side =>
      part(doorMaterial, 1.7, 3.2, 0.15, side * 0.85, 1.6, -6.4, true)
    );

    const glow = new THREE.MeshBasicMaterial({ color: 0x776644 });
    stripes = [];
    [-1.68, 1.68].forEach(x => {
      [0, 1.1, 2.2].forEach(y => {
        stripes.push(part(glow, 0.02, 0.06, 2.4, x, y, -8.2));
      });
    });

    part(
      new THREE.MeshBasicMaterial({ color: 0xff3322 }),
      0.08, 0.14, 0.14, -1.66, 1.35, -7.2
    );

    lamp = new THREE.PointLight(0xffd9a0, 1.4, 6);
    lamp.position.set(0, 2.8, -8.2);
    world.add(lamp);
  }

  function ensureUi() {
    const container = document.getElementById("three-container");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "keter-prologue-blackout";
      overlay.style.cssText =
        "position:absolute;inset:0;z-index:5;pointer-events:none;" +
        "display:flex;align-items:center;justify-content:center;text-align:center;" +
        "padding:24px;white-space:pre-line;color:#d9dcd7;" +
        "font:14px/1.8 'IBM Plex Mono',monospace;background:#000;opacity:0;";
      container.appendChild(overlay);
    }
    if (!promptEl) {
      promptEl = document.createElement("div");
      promptEl.id = "keter-prologue-prompt";
      promptEl.style.cssText =
        "position:absolute;left:50%;bottom:18%;transform:translateX(-50%);" +
        "z-index:6;max-width:90vw;padding:10px 14px;text-align:center;" +
        "color:#e6eee8;background:rgba(0,0,0,.78);border:1px solid rgba(180,205,190,.45);" +
        "font:12px/1.5 'IBM Plex Mono',monospace;pointer-events:none;display:none;";
      container.appendChild(promptEl);
    }
  }

  function screen(alpha, text = "") {
    if (!overlay) return;
    overlay.style.opacity = String(alpha);
    overlay.textContent = text;
  }

  function setPrompt(text) {
    if (!promptEl) return;
    promptEl.textContent = text;
    promptEl.style.display = text ? "block" : "none";
  }

  function setStage(next) {
    stage = next;
    elapsed = 0;
    hold = 0;
    lastFrame = performance.now();
    said = new Set();
  }

  function once(id, callback) {
    if (said.has(id)) return;
    said.add(id);
    callback();
  }

  function announcement(text, ms = 3500) {
    playSound("beep");
    showToast("ГРОМКАЯ СВЯЗЬ: " + text, ms);
  }

  function releaseHold() {
    holding = false;
  }

  function bindMobileHold() {
    if (!mobileControlsRoot || mobileControlsRoot.dataset.prologueHoldBound) return;
    const button = mobileControlsRoot.querySelector('[data-action="interact"]');
    if (!button) return;
    mobileControlsRoot.dataset.prologueHoldBound = "1";
    ["pointerup", "pointercancel", "lostpointercapture"].forEach(eventName => {
      button.addEventListener(eventName, releaseHold);
    });
  }

  document.addEventListener("keydown", event => {
    if (event.code === "KeyE") holding = true;
  });
  document.addEventListener("keyup", event => {
    if (event.code === "KeyE") releaseHold();
  });
  window.addEventListener("blur", releaseHold);

  init3DMode = function () {
    baseInit();
    if (!world || !camera || !renderer || !MAT || !doorMaterial) return;

    ensureUi();
    screen(0);
    setPrompt("");
    buildLift();

    // Отключаем старую анимацию пробуждения ядра: теперь ею управляет пролог.
    wakeupActive = false;
    camera.position.set(0, 0.72, -8);
    camera.rotation.set(0.22, Math.PI, 0);
    active = true;
    bindMobileHold();

    if (seen) {
      camera.position.y = 0.5;
      screen(1);
      setStage("wake");
    } else {
      setStage("idle");
    }

    const zoneName = document.getElementById("zone-name");
    if (zoneName) zoneName.textContent = "Лифт D-12";
  };

  interact3D = function () {
    if (!active) return baseInteract();

    if (stage === "idle") {
      playSound("click");
      setStage("descent");
      return;
    }

    // На ПК удержание отслеживается клавишами, на телефоне — pointerdown/up
    // существующей кнопки «ВЗАИМ.».
    if (stage === "doors") holding = true;
  };

  function updatePrologue(delta) {
    let shake = 0;
    let prompt = "";

    if (stage === "idle") {
      prompt = "[E] НАЧАТЬ СПУСК";
    } else if (stage === "descent") {
      elapsed += delta;
      shake = elapsed < 13 ? 0.006 : 0;

      stripes.forEach(stripe => {
        stripe.position.y = (stripe.position.y + delta * (elapsed > 16.5 ? 14 : 2.5)) % 3.2;
      });

      if (elapsed > 5) {
        lamp.intensity = Math.random() < 0.1 ? 0.2 : 1.4;
      }
      if (elapsed > 6) {
        once("power", () => announcement("СБОЙ ПИТАНИЯ ШАХТЫ. СОХРАНЯЙТЕ СПОКОЙСТВИЕ."));
      }
      if (elapsed > 10) {
        once("roof", () => {
          playSound("thud");
          showToast("Что-то ударило по крыше.", 2500);
        });
      }
      if (elapsed > 10 && elapsed < 11) shake = 0.06;
      if (elapsed > 13) once("stop", () => playSound("creak"));
      if (elapsed > 16.5) {
        once("fall", () => {
          playSound("door");
          playSound("thud");
        });
        shake = 0.12;
      }

      camera.position.y = 0.72 + Math.sin(elapsed * 19) * (shake * 2);
      camera.rotation.z = Math.sin(elapsed * 23) * shake;

      if (elapsed > 19) {
        playSound("thud");
        screen(1);
        setStage("black");
      }
    } else if (stage === "black") {
      elapsed += delta;
      screen(1, elapsed < 2
        ? ""
        : elapsed < 5
          ? "«...лифт четыре, ответьте...»"
          : "«...он опять там. Закрывайте сектор.»");
      if (elapsed > 8) {
        camera.position.y = 0.5;
        camera.rotation.z = 0;
        setStage("wake");
      }
    } else if (stage === "wake") {
      elapsed += delta;
      lamp.color.set(0xff3322);
      lamp.intensity = Math.random() < 0.05 ? 0.2 : 1.1;
      const progress = Math.min(1, elapsed / 3.4);
      const eased = progress * progress * (3 - 2 * progress);
      camera.position.y = 0.5 + eased * 1.1;
      camera.rotation.x = 0.22 * (1 - eased);
      screen(Math.max(0, 1 - elapsed / 3));
      if (elapsed > 4) {
        screen(0);
        setStage("doors");
      }
    } else if (stage === "doors") {
      const near = camera.position.z > -7.9;
      if (near && holding && !window.__keterPaused) hold += delta;
      else hold = 0;

      prompt = near
        ? "УДЕРЖИВАЙТЕ [E] / «ВЗАИМ.»: РАЗЖАТЬ ДВЕРИ " +
          Math.min(100, Math.round(hold / 2.5 * 100)) + "%"
        : "ПОДОЙДИТЕ К ДВЕРЯМ ЛИФТА";

      if (hold > 0) once("door-creak", () => playSound("creak"));

      if (hold >= 2.5) {
        playSound("door");
        walls = walls.filter(wall => !doorsL.includes(wall.mesh));
        setStage("open");
      }
    } else if (stage === "open") {
      prompt = "ВЫЙДИТЕ ИЗ ЛИФТА";
      doorsL.forEach((door, index) => {
        const targetX = index ? 2.4 : -2.4;
        door.position.x += (targetX - door.position.x) * Math.min(1, delta * 3);
      });

      if (camera.position.z > -5.8) {
        active = false;
        seen = true;
        try {
          sessionStorage.setItem("keter-prologue-seen", "1");
        } catch (_) {}
        screen(0);
        setPrompt("");
        const zoneName = document.getElementById("zone-name");
        if (zoneName) zoneName.textContent = "Сектор D-12";
      }
    }

    if (active && shake > 0 && stage === "descent") {
      camera.rotation.z = Math.sin(elapsed * 23) * shake;
    }

    setPrompt(prompt);
  }

  animate3D = function () {
    const container = document.getElementById("three-container");
    const frozenStage = active && stage !== "doors" && stage !== "open";

    if (frozenStage && !window.__keterPaused) {
      moveForward = moveBackward = moveLeft = moveRight = isSprinting = false;
    }

    baseAnimate();

    if (!active || window.__keterPaused || !container ||
        container.classList.contains("hidden")) {
      lastFrame = performance.now();
      return;
    }

    const now = performance.now();
    const delta = Math.min((now - lastFrame) / 1000, 0.1);
    lastFrame = now;
    updatePrologue(delta);
  };
})();
