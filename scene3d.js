(() => {
  const canvas = document.getElementById("hero3dCanvas");
  const viewport = document.getElementById("canvasViewport");
  const fallback = document.getElementById("stageFallback");
  if (!canvas || !viewport || typeof THREE === "undefined") {
    if (fallback) fallback.hidden = false;
    return;
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
  } catch (err) {
    if (fallback) fallback.hidden = false;
    return;
  }

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isCompactDevice = window.innerWidth < 768;

  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
  // Aim slightly below center so the entire model + pedestal sit cleanly ABOVE the bottom caption bar
  const DEFAULT_CAM_POS = new THREE.Vector3(0.35, 1.88, 5.15);
  const DEFAULT_TARGET = new THREE.Vector3(0, -0.18, 0);
  camera.position.copy(DEFAULT_CAM_POS);

  const controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.055;
  controls.enablePan = false;
  controls.enableZoom = false; // Keep page scroll smooth on PC, phone & whiteboard
  controls.minPolarAngle = 0.32;
  controls.maxPolarAngle = Math.PI * 0.56;
  controls.target.copy(DEFAULT_TARGET);
  controls.autoRotate = !reducedMotion;
  controls.autoRotateSpeed = 0.8;

  // =========================================================================
  // 1. PROCEDURAL STUDIO ENVIRONMENT MAP (PMREM IBL)
  // High-contrast darkroom studio with crisp softbox strips for rich reflections
  // without washing out matte shadows
  // =========================================================================
  function buildStudioEnvironment() {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x070504);

    const disposables = [];
    const addPanel = (w, h, color, pos, rot, intensity = 1) => {
      const geo = new THREE.PlaneGeometry(w, h);
      const col = new THREE.Color(color).multiplyScalar(intensity);
      const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(...pos);
      mesh.rotation.set(...rot);
      envScene.add(mesh);
      disposables.push(geo, mat);
    };

    // Overhead warm softbox (compact for crisp specular catchlights)
    addPanel(8, 6, 0xfff0d6, [0, 9.5, 1.5], [Math.PI / 2, 0, 0], 1.65);
    // Left champagne key strip
    addPanel(3.5, 9, 0xf2d09c, [-9.5, 3.5, 3.5], [0, Math.PI / 2.3, 0], 1.55);
    // Right muted warm fill strip
    addPanel(4, 7, 0xd8c6b4, [9.5, 2.2, 2.5], [0, -Math.PI / 2.2, 0], 0.85);
    // Back-right crimson atelier accent strip
    addPanel(3.5, 6.5, 0xa82a44, [5.5, 2.0, -8.0], [0, -0.55, 0], 1.25);
    // Back-left warm gold rim strip
    addPanel(3.2, 7.5, 0xe2b46e, [-6.5, 3.0, -7.5], [0, 0.6, 0], 1.65);
    // Deep espresso bounce floor
    addPanel(18, 18, 0x16100c, [0, -6.5, 0], [-Math.PI / 2, 0, 0], 0.6);

    const envRT = pmrem.fromScene(envScene, 0.03);
    scene.environment = envRT.texture;
    pmrem.dispose();
    disposables.forEach((d) => d.dispose());
  }
  buildStudioEnvironment();

  // =========================================================================
  // 2. CALIBRATED STUDIO LIGHTING
  // =========================================================================
  const hemiLight = new THREE.HemisphereLight(0xffeed8, 0x1a110d, 0.28);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xffe4be, 1.35);
  keyLight.position.set(3.8, 6.8, 4.6);
  keyLight.castShadow = true;
  const shadowSize = isCompactDevice ? 1024 : 2048;
  keyLight.shadow.mapSize.set(shadowSize, shadowSize);
  keyLight.shadow.camera.near = 1.0;
  keyLight.shadow.camera.far = 16;
  keyLight.shadow.camera.left = -2.6;
  keyLight.shadow.camera.right = 2.6;
  keyLight.shadow.camera.top = 2.8;
  keyLight.shadow.camera.bottom = -2.4;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.018;
  scene.add(keyLight);

  const rimSpot = new THREE.SpotLight(0xf3cf96, 1.85, 18, Math.PI * 0.28, 0.85, 1.2);
  rimSpot.position.set(-4.2, 4.8, -3.8);
  scene.add(rimSpot);

  const crimsonFill = new THREE.PointLight(0xb8344e, 0.78, 12);
  crimsonFill.position.set(3.4, 1.4, -3.2);
  scene.add(crimsonFill);

  const frontFill = new THREE.PointLight(0xffecd6, 0.32, 12);
  frontFill.position.set(-2.6, 1.1, 3.6);
  scene.add(frontFill);

  // =========================================================================
  // 3. PROCEDURAL PBR TEXTURE SUITE
  // =========================================================================
  function seededNoise(seed) {
    let s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  function makeCanvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return [c, c.getContext("2d")];
  }

  function createMarbleTextures() {
    const size = 512;
    const [colC, colCtx] = makeCanvas(size, size);
    const [rghC, rghCtx] = makeCanvas(size, size);
    const rand = seededNoise(101);

    colCtx.fillStyle = "#171311";
    colCtx.fillRect(0, 0, size, size);
    rghCtx.fillStyle = "#343434"; // glossy polished stone (~0.2 roughness)
    rghCtx.fillRect(0, 0, size, size);

    // Subtle stone mottling
    for (let i = 0; i < 90; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const rad = 24 + rand() * 75;
      const g = colCtx.createRadialGradient(x, y, 2, x, y, rad);
      g.addColorStop(0, rand() > 0.5 ? "rgba(38, 30, 26, 0.25)" : "rgba(12, 9, 8, 0.28)");
      g.addColorStop(1, "rgba(23, 19, 17, 0)");
      colCtx.fillStyle = g;
      colCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }

    // Gold & ivory mineral veins
    for (let v = 0; v < 11; v++) {
      let x = rand() * size;
      let y = rand() * size;
      let angle = rand() * Math.PI * 2;
      const isGold = v % 3 === 0;
      colCtx.beginPath();
      colCtx.moveTo(x, y);
      rghCtx.beginPath();
      rghCtx.moveTo(x, y);
      for (let s = 0; s < 36; s++) {
        angle += (rand() - 0.5) * 0.65;
        x += Math.cos(angle) * 18;
        y += Math.sin(angle) * 18;
        colCtx.lineTo(x, y);
        rghCtx.lineTo(x, y);
      }
      colCtx.strokeStyle = isGold ? "rgba(205, 165, 102, 0.42)" : "rgba(236, 224, 210, 0.22)";
      colCtx.lineWidth = isGold ? 1.6 : 1.1;
      colCtx.stroke();

      rghCtx.strokeStyle = isGold ? "#1e1e1e" : "#555555";
      rghCtx.lineWidth = 2;
      rghCtx.stroke();
    }

    const map = new THREE.CanvasTexture(colC);
    map.encoding = THREE.sRGBEncoding;
    map.anisotropy = 4;
    const roughnessMap = new THREE.CanvasTexture(rghC);
    return { map, roughnessMap };
  }

  function createPaperTextures() {
    const size = 256;
    const [bmpC, bmpCtx] = makeCanvas(size, size);
    const rand = seededNoise(207);
    bmpCtx.fillStyle = "#808080";
    bmpCtx.fillRect(0, 0, size, size);

    for (let i = 0; i < 1800; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const len = 3 + rand() * 9;
      const a = rand() * Math.PI;
      const v = Math.floor(110 + rand() * 38);
      bmpCtx.strokeStyle = `rgb(${v},${v},${v})`;
      bmpCtx.lineWidth = 0.8;
      bmpCtx.beginPath();
      bmpCtx.moveTo(x, y);
      bmpCtx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      bmpCtx.stroke();
    }

    const bumpMap = new THREE.CanvasTexture(bmpC);
    bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(3, 3);
    return bumpMap;
  }

  function createSatinBump() {
    const size = 128;
    const [c, ctx] = makeCanvas(size, size);
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 2) {
      ctx.fillStyle = y % 4 === 0 ? "#8e8e8e" : "#727272";
      ctx.fillRect(0, y, size, 1);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(8, 8);
    return tex;
  }

  function createVelvetSprayBump() {
    const size = 256;
    const [c, ctx] = makeCanvas(size, size);
    const img = ctx.createImageData(size, size);
    const rand = seededNoise(311);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = Math.floor(85 + rand() * 95);
      img.data[i] = n;
      img.data[i + 1] = n;
      img.data[i + 2] = n;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 4);
    return tex;
  }

  function createCrumpledGoldBump() {
    const size = 128;
    const [c, ctx] = makeCanvas(size, size);
    const rand = seededNoise(419);
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 70; i++) {
      ctx.beginPath();
      const x = rand() * size;
      const y = rand() * size;
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rand() - 0.5) * 40, y + (rand() - 0.5) * 40);
      ctx.lineTo(x + (rand() - 0.5) * 40, y + (rand() - 0.5) * 40);
      ctx.closePath();
      const v = Math.floor(70 + rand() * 120);
      ctx.fillStyle = `rgba(${v},${v},${v},0.45)`;
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  function createStrawberryTextures() {
    const w = 512;
    const h = 512;
    const [colC, colCtx] = makeCanvas(w, h);
    const [bmpC, bmpCtx] = makeCanvas(w, h);

    // Vertical gradient: deep ripe crimson body to slightly fresher scarlet shoulder
    const grad = colCtx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, "#d8303e");
    grad.addColorStop(0.25, "#b71528");
    grad.addColorStop(0.75, "#8b0c1c");
    grad.addColorStop(1.0, "#680814");
    colCtx.fillStyle = grad;
    colCtx.fillRect(0, 0, w, h);

    bmpCtx.fillStyle = "#909090";
    bmpCtx.fillRect(0, 0, w, h);

    // Achenes (seeds) in staggered diagonal phyllotactic grid
    const rows = 15;
    const cols = 22;
    for (let r = 1; r < rows; r++) {
      const v = r / rows;
      const y = v * h;
      const offset = (r % 2) * (w / cols / 2);
      for (let c = 0; c < cols; c++) {
        const x = (c * (w / cols) + offset) % w;
        // Dimple shadow on albedo
        const dg = colCtx.createRadialGradient(x, y, 1, x, y, 7.5);
        dg.addColorStop(0, "rgba(70, 5, 12, 0.72)");
        dg.addColorStop(1, "rgba(140, 12, 26, 0)");
        colCtx.fillStyle = dg;
        colCtx.beginPath();
        colCtx.arc(x, y, 7.5, 0, Math.PI * 2);
        colCtx.fill();

        // Seed speck
        colCtx.fillStyle = "#e7b95c";
        colCtx.beginPath();
        colCtx.ellipse(x, y + 0.5, 2.0, 3.0, 0, 0, Math.PI * 2);
        colCtx.fill();

        // Dimple + raised center seed on bump
        const bg = bmpCtx.createRadialGradient(x, y, 1, x, y, 8);
        bg.addColorStop(0, "#383838");
        bg.addColorStop(0.7, "#646464");
        bg.addColorStop(1, "#909090");
        bmpCtx.fillStyle = bg;
        bmpCtx.beginPath();
        bmpCtx.arc(x, y, 8, 0, Math.PI * 2);
        bmpCtx.fill();

        bmpCtx.fillStyle = "#d8d8d8";
        bmpCtx.beginPath();
        bmpCtx.ellipse(x, y, 1.8, 2.8, 0, 0, Math.PI * 2);
        bmpCtx.fill();
      }
    }

    const map = new THREE.CanvasTexture(colC);
    map.encoding = THREE.sRGBEncoding;
    map.wrapS = THREE.RepeatWrapping;
    const bumpMap = new THREE.CanvasTexture(bmpC);
    bumpMap.wrapS = THREE.RepeatWrapping;
    return { map, bumpMap };
  }

  function createCheeseTextures(kind) {
    const size = 256;
    const [colC, colCtx] = makeCanvas(size, size);
    const [bmpC, bmpCtx] = makeCanvas(size, size);
    const rand = seededNoise(kind === "brie" ? 501 : 607);

    if (kind === "brie") {
      colCtx.fillStyle = "#f4e6c4";
      colCtx.fillRect(0, 0, size, size);
      bmpCtx.fillStyle = "#848484";
      bmpCtx.fillRect(0, 0, size, size);
      for (let i = 0; i < 240; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const r = 2 + rand() * 8;
        colCtx.fillStyle = `rgba(255, 249, 234, ${0.12 + rand() * 0.16})`;
        colCtx.beginPath();
        colCtx.arc(x, y, r, 0, Math.PI * 2);
        colCtx.fill();
      }
    } else {
      // Aged Cheddar / Parmigiano
      colCtx.fillStyle = "#e0af4c";
      colCtx.fillRect(0, 0, size, size);
      bmpCtx.fillStyle = "#808080";
      bmpCtx.fillRect(0, 0, size, size);
      for (let i = 0; i < 650; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const r = 0.8 + rand() * 2.4;
        colCtx.fillStyle = rand() > 0.72 ? "rgba(255, 238, 185, 0.55)" : "rgba(184, 126, 36, 0.25)";
        colCtx.beginPath();
        colCtx.arc(x, y, r, 0, Math.PI * 2);
        colCtx.fill();

        const v = rand() > 0.5 ? 165 : 95;
        bmpCtx.fillStyle = `rgb(${v},${v},${v})`;
        bmpCtx.fillRect(x, y, 2, 2);
      }
    }

    const map = new THREE.CanvasTexture(colC);
    map.encoding = THREE.sRGBEncoding;
    const bumpMap = new THREE.CanvasTexture(bmpC);
    return { map, bumpMap };
  }

  function createFigCutTextures() {
    const size = 512;
    const [colC, colCtx] = makeCanvas(size, size);
    const [bmpC, bmpCtx] = makeCanvas(size, size);
    const [rghC, rghCtx] = makeCanvas(size, size);
    const cx = size / 2;
    const cy = size / 2;
    const rand = seededNoise(777);

    // Dark purple outer skin edge
    colCtx.fillStyle = "#3a1728";
    colCtx.fillRect(0, 0, size, size);

    // Creamy-white pith ring
    const pithGrad = colCtx.createRadialGradient(cx, cy, 170, cx, cy, 246);
    pithGrad.addColorStop(0, "#f2dec8");
    pithGrad.addColorStop(0.7, "#ebd0b4");
    pithGrad.addColorStop(1, "#441c2f");
    colCtx.fillStyle = pithGrad;
    colCtx.beginPath();
    colCtx.arc(cx, cy, 246, 0, Math.PI * 2);
    colCtx.fill();

    // Rich ruby-rose interior flesh
    const fleshGrad = colCtx.createRadialGradient(cx, cy, 12, cx, cy, 188);
    fleshGrad.addColorStop(0, "#7c1129");
    fleshGrad.addColorStop(0.45, "#b82442");
    fleshGrad.addColorStop(0.85, "#df6e7b");
    fleshGrad.addColorStop(1, "#f2dec8");
    colCtx.fillStyle = fleshGrad;
    colCtx.beginPath();
    colCtx.arc(cx, cy, 188, 0, Math.PI * 2);
    colCtx.fill();

    // Fibrous radial pulp strands
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2 + (rand() - 0.5) * 0.05;
      const r1 = 22 + rand() * 25;
      const r2 = 148 + rand() * 34;
      colCtx.strokeStyle = i % 2 === 0 ? "rgba(255, 200, 195, 0.28)" : "rgba(115, 16, 38, 0.35)";
      colCtx.lineWidth = 1.6 + rand() * 2;
      colCtx.beginPath();
      colCtx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      colCtx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      colCtx.stroke();
    }

    // Wet center roughness (center glossy nectar, pith matte)
    rghCtx.fillStyle = "#999999";
    rghCtx.fillRect(0, 0, size, size);
    const rg = rghCtx.createRadialGradient(cx, cy, 15, cx, cy, 195);
    rg.addColorStop(0, "#1c1c1c");
    rg.addColorStop(0.65, "#3a3a3a");
    rg.addColorStop(1, "#a8a8a8");
    rghCtx.fillStyle = rg;
    rghCtx.beginPath();
    rghCtx.arc(cx, cy, 195, 0, Math.PI * 2);
    rghCtx.fill();

    bmpCtx.fillStyle = "#808080";
    bmpCtx.fillRect(0, 0, size, size);

    // Golden-amber fig seeds
    for (let i = 0; i < 140; i++) {
      const a = rand() * Math.PI * 2;
      const rad = 22 + Math.pow(rand(), 0.72) * 145;
      const x = cx + Math.cos(a) * rad;
      const y = cy + Math.sin(a) * rad;
      colCtx.fillStyle = "#f2c879";
      colCtx.beginPath();
      colCtx.ellipse(x, y, 2.6, 3.8, a, 0, Math.PI * 2);
      colCtx.fill();

      bmpCtx.fillStyle = "#d4d4d4";
      bmpCtx.beginPath();
      bmpCtx.arc(x, y, 3, 0, Math.PI * 2);
      bmpCtx.fill();
    }

    const map = new THREE.CanvasTexture(colC);
    map.encoding = THREE.sRGBEncoding;
    const bumpMap = new THREE.CanvasTexture(bmpC);
    const roughnessMap = new THREE.CanvasTexture(rghC);
    return { map, bumpMap, roughnessMap };
  }

  function createInnerLidPlateTexture() {
    const [c, ctx] = makeCanvas(512, 256);
    ctx.fillStyle = "#161210";
    ctx.fillRect(0, 0, 512, 256);

    ctx.strokeStyle = "#c9a063";
    ctx.lineWidth = 4;
    ctx.strokeRect(20, 20, 472, 216);
    ctx.lineWidth = 1.2;
    ctx.strokeRect(30, 30, 452, 196);

    ctx.fillStyle = "#e6c387";
    ctx.textAlign = "center";
    ctx.font = "600 40px Georgia, serif";
    ctx.fillText("ATELIER FLORA", 256, 118);

    ctx.fillStyle = "#b5966a";
    ctx.font = "600 15px sans-serif";
    ctx.fillText("HAUTE PÂTISSERIE • EDIBLE FLORISTRY", 256, 158);
    ctx.fillStyle = "#8a7052";
    ctx.font = "13px sans-serif";
    ctx.fillText("24K GOLD & BELGIAN COUVERTURE", 256, 188);

    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = 4;
    return tex;
  }

  function createQrTexture(labelText, targetCanvas) {
    const c = targetCanvas || document.createElement("canvas");
    c.width = 512;
    c.height = 640;
    const ctx = c.getContext("2d");

    // Warm ivory cotton paper
    ctx.fillStyle = "#faf5ec";
    ctx.fillRect(0, 0, 512, 640);

    // Subtle paper speckles
    const rand = seededNoise(913);
    for (let i = 0; i < 650; i++) {
      ctx.fillStyle = rand() > 0.5 ? "rgba(180,160,135,0.09)" : "rgba(255,255,255,0.18)";
      ctx.fillRect(rand() * 512, rand() * 640, 2, 2);
    }

    // Brass eyelet ring area at top center
    ctx.strokeStyle = "#c5965a";
    ctx.lineWidth = 5;
    ctx.strokeRect(18, 18, 476, 604);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(28, 28, 456, 584);

    ctx.fillStyle = "#181412";
    ctx.font = "700 28px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText("ОТКРОЙ МЕНЯ", 256, 104);

    // Dense deterministic QR Matrix
    const size = 19;
    const cell = 15;
    const ox = (512 - size * cell) / 2;
    const oy = 132;
    let seed = 42;
    const safeStr = labelText || "ATELIER FLORA";
    for (let i = 0; i < safeStr.length; i++) {
      seed = (seed * 33 + safeStr.charCodeAt(i)) % 999983;
    }

    ctx.fillStyle = "#1a1513";
    for (let r = 0; r < size; r++) {
      for (let col = 0; col < size; col++) {
        const inTL = r < 5 && col < 5;
        const inTR = r < 5 && col >= size - 5;
        const inBL = r >= size - 5 && col < 5;
        let on = false;
        if (inTL || inTR || inBL) {
          const lr = inBL ? r - (size - 5) : r;
          const lc = inTR ? col - (size - 5) : col;
          on = lr === 0 || lr === 4 || lc === 0 || lc === 4 || (lr >= 1 && lr <= 3 && lc >= 1 && lc <= 3 && !(lr === 2 && lc === 2 ? false : (lr === 1 || lr === 3 || lc === 1 || lc === 3)));
          if (lr >= 1 && lr <= 3 && lc >= 1 && lc <= 3) on = lr === 2 && lc === 2;
          if (lr === 0 || lr === 4 || lc === 0 || lc === 4) on = true;
        } else {
          on = ((seed + r * 29 + col * 43 + r * col * 7) % 11) > 4;
        }
        if (on) ctx.fillRect(ox + col * cell, oy + r * cell, cell - 1.2, cell - 1.2);
      }
    }

    ctx.fillStyle = "#9e3647";
    ctx.font = "700 24px sans-serif";
    ctx.fillText("ВИДЕОПОЗДРАВЛЕНИЕ", 256, 474);

    const previewLine = safeStr.length > 26 ? `${safeStr.slice(0, 25)}…` : safeStr;
    ctx.fillStyle = "#4b4139";
    ctx.font = "italic 20px Georgia, serif";
    ctx.fillText(`«${previewLine}»`, 256, 518);

    ctx.fillStyle = "#8a683a";
    ctx.font = "700 20px sans-serif";
    ctx.fillText("ATELIER FLORA", 256, 578);

    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = 4;
    return { tex, canvas: c };
  }

  function createSoftGlowTexture() {
    const [c, ctx] = makeCanvas(64, 64);
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255, 240, 205, 1)");
    g.addColorStop(0.35, "rgba(229, 196, 140, 0.55)");
    g.addColorStop(1, "rgba(229, 196, 140, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function createContactShadowTexture() {
    const [c, ctx] = makeCanvas(256, 256);
    const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
    g.addColorStop(0, "rgba(0, 0, 0, 0.78)");
    g.addColorStop(0.5, "rgba(0, 0, 0, 0.36)");
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
  }

  // Instantiate shared PBR textures & materials
  const marbleTex = createMarbleTextures();
  const paperBump = createPaperTextures();
  const satinBump = createSatinBump();
  const velvetBump = createVelvetSprayBump();
  const goldLeafBump = createCrumpledGoldBump();
  const strawberryTex = createStrawberryTextures();
  const cheddarTex = createCheeseTextures("cheddar");
  const brieTex = createCheeseTextures("brie");
  const figTex = createFigCutTextures();
  const innerLidTex = createInnerLidPlateTexture();
  const qrCanvasEl = document.createElement("canvas");
  const qrTexObj = createQrTexture("С днём рождения!", qrCanvasEl);

  // Materials
  const goldMat = new THREE.MeshPhysicalMaterial({
    color: 0xd9b574,
    metalness: 0.96,
    roughness: 0.16,
    clearcoat: 0.25,
    envMapIntensity: 1.35,
  });

  const goldLeafMat = new THREE.MeshStandardMaterial({
    color: 0xf1cf7b,
    metalness: 0.98,
    roughness: 0.2,
    bumpMap: goldLeafBump,
    bumpScale: 0.015,
    side: THREE.DoubleSide,
    envMapIntensity: 1.5,
  });

  const craftDarkMat = new THREE.MeshStandardMaterial({
    color: 0x181412,
    roughness: 0.88,
    metalness: 0.03,
    bumpMap: paperBump,
    bumpScale: 0.008,
    envMapIntensity: 0.45,
    side: THREE.DoubleSide,
  });

  const craftCrimsonMat = new THREE.MeshStandardMaterial({
    color: 0x621523,
    roughness: 0.78,
    metalness: 0.04,
    bumpMap: paperBump,
    bumpScale: 0.007,
    envMapIntensity: 0.5,
    side: THREE.DoubleSide,
  });

  const craftKraftMat = new THREE.MeshStandardMaterial({
    color: 0x8e5e36,
    roughness: 0.88,
    metalness: 0.02,
    bumpMap: paperBump,
    bumpScale: 0.009,
    envMapIntensity: 0.45,
    side: THREE.DoubleSide,
  });

  const craftCreamLinerMat = new THREE.MeshStandardMaterial({
    color: 0xdccbb2,
    roughness: 0.84,
    metalness: 0.02,
    bumpMap: paperBump,
    bumpScale: 0.006,
    envMapIntensity: 0.45,
    side: THREE.DoubleSide,
  });

  const lidLinerMat = new THREE.MeshStandardMaterial({
    color: 0x261e1a,
    roughness: 0.82,
    metalness: 0.04,
    bumpMap: paperBump,
    bumpScale: 0.005,
    envMapIntensity: 0.45,
  });

  const satinGoldMat = new THREE.MeshPhysicalMaterial({
    color: 0xc99a5b,
    roughness: 0.34,
    metalness: 0.42,
    sheen: 0.88,
    sheenRoughness: 0.32,
    sheenColor: new THREE.Color(0xffe9c2),
    bumpMap: satinBump,
    bumpScale: 0.004,
    side: THREE.DoubleSide,
  });

  const satinCrimsonMat = new THREE.MeshPhysicalMaterial({
    color: 0x8d2133,
    roughness: 0.36,
    metalness: 0.22,
    sheen: 0.9,
    sheenRoughness: 0.35,
    sheenColor: new THREE.Color(0xf48da0),
    bumpMap: satinBump,
    bumpScale: 0.004,
    side: THREE.DoubleSide,
  });

  const leafMat = new THREE.MeshPhysicalMaterial({
    color: 0x244e29,
    roughness: 0.46,
    metalness: 0.02,
    clearcoat: 0.25,
    clearcoatRoughness: 0.45,
    side: THREE.DoubleSide,
  });

  const eucalyptusMat = new THREE.MeshPhysicalMaterial({
    color: 0x4f7262,
    roughness: 0.62,
    sheen: 0.45,
    sheenColor: new THREE.Color(0x9fb8ab),
    side: THREE.DoubleSide,
  });

  const strawberrySkinMat = new THREE.MeshPhysicalMaterial({
    map: strawberryTex.map,
    bumpMap: strawberryTex.bumpMap,
    bumpScale: 0.014,
    roughness: 0.34,
    metalness: 0.02,
    clearcoat: 0.55,
    clearcoatRoughness: 0.22,
  });

  const chocDarkMat = new THREE.MeshPhysicalMaterial({
    color: 0x26110b,
    roughness: 0.16,
    metalness: 0.06,
    clearcoat: 0.95,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.35,
  });

  const chocCaramelMat = new THREE.MeshPhysicalMaterial({
    color: 0x9b5a2c,
    roughness: 0.2,
    metalness: 0.04,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.25,
  });

  const chocWhiteMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4ead8,
    roughness: 0.22,
    metalness: 0.02,
    clearcoat: 0.82,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.15,
  });

  const chocRubyMat = new THREE.MeshPhysicalMaterial({
    color: 0xb74b60,
    roughness: 0.22,
    metalness: 0.03,
    clearcoat: 0.82,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.2,
  });

  const pistachioMat = new THREE.MeshStandardMaterial({ color: 0x7da14a, roughness: 0.65 });
  const freezeRaspMat = new THREE.MeshStandardMaterial({ color: 0x9c1c36, roughness: 0.82 });

  // =========================================================================
  // 4. LUXURY MARBLE PEDESTAL & CONTACT SHADOW
  // =========================================================================
  const pedestalGroup = new THREE.Group();
  const marbleMat = new THREE.MeshPhysicalMaterial({
    map: marbleTex.map,
    roughnessMap: marbleTex.roughnessMap,
    roughness: 0.26,
    metalness: 0.08,
    clearcoat: 0.72,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.15,
  });
  const pedestalTop = new THREE.Mesh(new THREE.CylinderGeometry(1.76, 1.82, 0.08, 64), marbleMat);
  pedestalTop.position.y = -1.36;
  pedestalTop.receiveShadow = true;
  pedestalGroup.add(pedestalTop);

  const pedestalPlinth = new THREE.Mesh(
    new THREE.CylinderGeometry(1.82, 1.94, 0.09, 64),
    new THREE.MeshStandardMaterial({ color: 0x120e0c, roughness: 0.65, metalness: 0.25 })
  );
  pedestalPlinth.position.y = -1.44;
  pedestalGroup.add(pedestalPlinth);

  const brassTrim = new THREE.Mesh(new THREE.TorusGeometry(1.79, 0.018, 16, 72), goldMat);
  brassTrim.rotation.x = Math.PI / 2;
  brassTrim.position.y = -1.32;
  pedestalGroup.add(brassTrim);

  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 3.4),
    new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = -1.318;
  pedestalGroup.add(shadowPlane);
  scene.add(pedestalGroup);

  // =========================================================================
  // 5. SCULPTED GEOMETRY HELPERS
  // =========================================================================
  function createRoundedRectShape(w, h, r) {
    const shape = new THREE.Shape();
    const hw = w / 2;
    const hh = h / 2;
    const rad = Math.min(r, hw, hh);
    shape.moveTo(-hw + rad, -hh);
    shape.lineTo(hw - rad, -hh);
    shape.quadraticCurveTo(hw, -hh, hw, -hh + rad);
    shape.lineTo(hw, hh - rad);
    shape.quadraticCurveTo(hw, hh, hw - rad, hh);
    shape.lineTo(-hw + rad, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - rad);
    shape.lineTo(-hw, -hh + rad);
    shape.quadraticCurveTo(-hw, -hh, -hw + rad, -hh);
    return shape;
  }

  function createRoundedBoxGeo(w, h, d, r = 0.06, bevel = 0.02) {
    const shape = createRoundedRectShape(w - bevel * 2, d - bevel * 2, r);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.01, h - bevel * 2),
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 4,
      curveSegments: 8,
    });
    geo.rotateX(Math.PI / 2);
    geo.center();
    return geo;
  }

  // Sculpted ribbon strip along a 3D curve (flat cross-section with thickness)
  function createRibbonAlongCurve(curve, width = 0.11, thickness = 0.012, segments = 32) {
    const shape = new THREE.Shape();
    const hw = width / 2;
    const ht = thickness / 2;
    shape.moveTo(-ht, -hw);
    shape.lineTo(ht, -hw);
    shape.lineTo(ht, hw);
    shape.lineTo(-ht, hw);
    shape.closePath();
    return new THREE.ExtrudeGeometry(shape, {
      steps: segments,
      bevelEnabled: false,
      extrudePath: curve,
    });
  }

  function createRibbonBow(mat, scale = 1) {
    const bow = new THREE.Group();

    // Left & Right sculpted loops
    [-1, 1].forEach((dir) => {
      const loopCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(dir * 0.16, 0.09, 0.06),
        new THREE.Vector3(dir * 0.34, 0.07, 0.02),
        new THREE.Vector3(dir * 0.32, -0.08, -0.02),
        new THREE.Vector3(dir * 0.13, -0.06, 0.02),
        new THREE.Vector3(0, 0, 0),
      ]);
      const loopMesh = new THREE.Mesh(createRibbonAlongCurve(loopCurve, 0.115, 0.014, 34), mat);
      loopMesh.castShadow = true;
      bow.add(loopMesh);
    });

    // Pinched center satin knot
    const knot = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.095, 18), mat);
    knot.scale.set(0.95, 1, 0.72);
    knot.position.z = 0.015;
    knot.castShadow = true;
    bow.add(knot);

    // Flowing wavy ribbon tails
    [-1, 1].forEach((dir) => {
      const tailCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(dir * 0.02, -0.02, 0.01),
        new THREE.Vector3(dir * 0.11, -0.18, 0.05),
        new THREE.Vector3(dir * 0.18, -0.36, 0.02),
        new THREE.Vector3(dir * 0.24, -0.52, 0.06),
      ]);
      const tailMesh = new THREE.Mesh(createRibbonAlongCurve(tailCurve, 0.085, 0.01, 22), mat);
      tailMesh.castShadow = true;
      bow.add(tailMesh);
    });

    bow.scale.setScalar(scale);
    return bow;
  }

  // Sculpted pleated florist paper petal sheet (wraps outward cleanly around cone)
  function createPleatedPaperGeo(w, h) {
    const geo = new THREE.PlaneGeometry(w, h, 14, 14);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const nx = x / (w / 2); // -1..1
      const ny = (y + h / 2) / h; // 0..1 bottom to top

      // Taper toward bottom, fan out toward top
      const widthScale = 0.4 + ny * 0.76;
      const sx = x * widthScale;

      // Wrap curvature around cone center + crisp vertical pleats + outward top flare
      const cupZ = -(nx * nx) * 0.16 * (0.4 + ny * 0.6);
      const pleatZ = Math.sin(nx * Math.PI * 2.5) * 0.022 * ny;
      const topFlareZ = Math.pow(Math.max(0, ny - 0.55), 2) * 0.28;

      pos.setXYZ(i, sx, y, cupZ + pleatZ + topFlareZ);
    }
    geo.computeVertexNormals();
    return geo;
  }

  function createFloristConeWrap(outerMat, linerMat, accentMat) {
    const wrap = new THREE.Group();

    // Tapered core cone
    const coreCone = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.26, 1.38, 36, 1, false), outerMat);
    coreCone.position.y = -0.35;
    coreCone.castShadow = true;
    coreCone.receiveShadow = true;
    wrap.add(coreCone);

    // Subtle cream/parchment inner rim tucked cleanly inside cone top
    const innerCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.73, 0.50, 0.32, 36, 1, true),
      linerMat
    );
    innerCollar.position.y = 0.22;
    wrap.add(innerCollar);

    // Overlapping sculpted pleated designer paper sheets
    // Front sheets sit lower & flare outward to frame food clearly; back sheets rise higher as backdrop
    const sheetGeo = createPleatedPaperGeo(0.86, 1.18);
    const sheetCount = 8;
    for (let i = 0; i < sheetCount; i++) {
      const a = (i / sheetCount) * Math.PI * 2 + 0.38;
      // cos(a) > 0 means front (+Z); lower the front petals so berries/cheeses shine clearly
      const frontness = Math.cos(a);
      const heightBoost = -frontness * 0.16;
      const mat = i % 3 === 0 ? accentMat : outerMat;
      const sheet = new THREE.Mesh(sheetGeo, mat);
      const radius = 0.68 + (i % 2) * 0.045;
      sheet.position.set(Math.sin(a) * radius, 0.14 + heightBoost, Math.cos(a) * radius);
      sheet.rotation.order = "YXZ";
      sheet.rotation.y = a;
      sheet.rotation.x = 0.34 + frontness * 0.1; // positive X in YXZ tilts top OUTWARD away from cone
      sheet.scale.set(1, 0.92 - frontness * 0.12, 1);
      sheet.castShadow = true;
      sheet.receiveShadow = true;
      wrap.add(sheet);

      if (i % 2 === 1 && frontness < 0.4) {
        const inner = new THREE.Mesh(sheetGeo, linerMat);
        inner.scale.set(0.9, 0.96 - frontness * 0.1, 1);
        inner.position.set(Math.sin(a) * (radius - 0.03), 0.17 + heightBoost, Math.cos(a) * (radius - 0.03));
        inner.rotation.order = "YXZ";
        inner.rotation.y = a;
        inner.rotation.x = 0.31 + frontness * 0.1;
        wrap.add(inner);
      }
    }

    // Satin waist collar
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.48, 0.16, 36), satinGoldMat);
    band.position.y = -0.38;
    band.castShadow = true;
    wrap.add(band);

    return wrap;
  }

  // Organic Strawberry + Melted Chocolate Dip + Piped Drizzle + Calyx + Toppings
  function createStrawberryBodyGeo(scale = 1, maxT = 1.0, offsetR = 0, wavyCut = false, phase = 0) {
    const segsY = 20;
    const segsR = 28;
    const pts = [];
    for (let i = 0; i <= segsY; i++) {
      const t = (i / segsY) * maxT;
      const y = (t - 0.5) * 0.64 * scale;
      // Classic strawberry heart-conical profile: pointed tip at t=0, widest at t=0.68
      const rawR = Math.pow(Math.sin(Math.pow(t, 0.72) * Math.PI), 0.85) * (0.29 - t * 0.06);
      const r = Math.max(0.002, rawR * scale + offsetR);
      pts.push(new THREE.Vector2(r, y));
    }
    const geo = new THREE.LatheGeometry(pts, segsR);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const angle = Math.atan2(vz, vx);
      const normY = (vy / (0.64 * scale)) + 0.5; // 0..maxT

      // Subtle 5-lobe botanical fullness
      const lobe = 1 + 0.035 * Math.cos(angle * 5 + phase);
      let newY = vy;
      if (wavyCut && normY > maxT - 0.18) {
        const rimWeight = (normY - (maxT - 0.18)) / 0.18;
        newY += (Math.sin(angle * 4 + phase) * 0.032 + Math.cos(angle * 7 - phase) * 0.015) * scale * rimWeight;
      }
      pos.setXYZ(i, vx * lobe, newY, vz * lobe);
    }
    geo.computeVertexNormals();
    return geo;
  }

  function createCalyxGroup(scale = 1) {
    const calyx = new THREE.Group();
    const sepalShape = new THREE.Shape();
    sepalShape.moveTo(0, 0);
    sepalShape.quadraticCurveTo(0.045, 0.06, 0, 0.17);
    sepalShape.quadraticCurveTo(-0.045, 0.06, 0, 0);
    const sepalGeo = new THREE.ShapeGeometry(sepalShape, 6);

    const sepalCount = 6;
    for (let i = 0; i < sepalCount; i++) {
      const a = (i / sepalCount) * Math.PI * 2;
      const sepal = new THREE.Mesh(sepalGeo, leafMat);
      sepal.position.set(Math.cos(a) * 0.02 * scale, 0.275 * scale, Math.sin(a) * 0.02 * scale);
      sepal.rotation.order = "YXZ";
      sepal.rotation.y = -a + Math.PI / 2;
      sepal.rotation.x = 1.08 + (i % 2) * 0.18;
      sepal.scale.setScalar(scale);
      calyx.add(sepal);
    }

    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014 * scale, 0.02 * scale, 0.09 * scale, 8),
      leafMat
    );
    stem.position.y = 0.31 * scale;
    calyx.add(stem);
    return calyx;
  }

  function createChocolateStrawberry({ chocMat, drizzleMat, halfDip = true, topping = "gold", scale = 1, seed = 0 }) {
    const berry = new THREE.Group();

    // Ripe seeded strawberry base
    const rawGeo = createStrawberryBodyGeo(scale, 1.0, 0, false, seed);
    const rawMesh = new THREE.Mesh(rawGeo, strawberrySkinMat);
    rawMesh.castShadow = true;
    berry.add(rawMesh);

    // Glossy Belgian chocolate shell (either half-dip showing red crown or deep dip)
    const dipMaxT = halfDip ? 0.72 : 0.92;
    const dipGeo = createStrawberryBodyGeo(scale, dipMaxT, 0.008 * scale, true, seed + 1.2);
    const dipMesh = new THREE.Mesh(dipGeo, chocMat);
    dipMesh.castShadow = true;
    berry.add(dipMesh);

    // 3D Piped Chocolate Drizzle Ribbon
    if (drizzleMat) {
      const dPts = [];
      const steps = 16;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const t = 0.14 + u * (dipMaxT - 0.22);
        const angle = u * Math.PI * 4.5 + seed;
        const r = (Math.pow(Math.sin(Math.pow(t, 0.72) * Math.PI), 0.85) * (0.29 - t * 0.06) * scale) + 0.013 * scale;
        const y = (t - 0.5) * 0.64 * scale;
        dPts.push(new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r));
      }
      const dCurve = new THREE.CatmullRomCurve3(dPts);
      const dGeo = new THREE.TubeGeometry(dCurve, 44, 0.0085 * scale, 6, false);
      const dMesh = new THREE.Mesh(dGeo, drizzleMat);
      berry.add(dMesh);
    }

    // Gourmet Toppings
    if (topping === "gold") {
      // Crumpled 24K gold leaf flake
      const flakeGeo = new THREE.PlaneGeometry(0.11 * scale, 0.085 * scale, 3, 3);
      const fp = flakeGeo.attributes.position;
      for (let i = 0; i < fp.count; i++) {
        fp.setZ(i, Math.sin(i * 2.1 + seed) * 0.016 * scale);
      }
      flakeGeo.computeVertexNormals();
      const flake = new THREE.Mesh(flakeGeo, goldLeafMat);
      flake.position.set(0.08 * scale, 0.06 * scale, 0.21 * scale);
      flake.rotation.set(-0.2, 0.35, 0.4);
      berry.add(flake);
    } else if (topping === "pistachio" || topping === "raspberry") {
      const crumbMat = topping === "pistachio" ? pistachioMat : freezeRaspMat;
      const crumbGeo = new THREE.DodecahedronGeometry(0.016 * scale, 0);
      for (let c = 0; c < 14; c++) {
        const ang = (c / 14) * Math.PI * 2 + seed;
        const t = 0.25 + ((c * 7) % 10) * 0.038;
        const r = Math.pow(Math.sin(Math.pow(t, 0.72) * Math.PI), 0.85) * (0.29 - t * 0.06) * scale + 0.011 * scale;
        const crumb = new THREE.Mesh(crumbGeo, crumbMat);
        crumb.position.set(Math.cos(ang) * r, (t - 0.5) * 0.64 * scale, Math.sin(ang) * r);
        crumb.scale.set(1.2, 0.75, 0.9);
        crumb.rotation.set(c, c * 0.7, 0);
        berry.add(crumb);
      }
    } else if (topping === "pearls") {
      const pearlGeo = new THREE.SphereGeometry(0.02 * scale, 10, 10);
      for (let p = 0; p < 7; p++) {
        const ang = (p / 7) * Math.PI * 2 + seed;
        const t = 0.35 + (p % 3) * 0.1;
        const r = Math.pow(Math.sin(Math.pow(t, 0.72) * Math.PI), 0.85) * (0.29 - t * 0.06) * scale + 0.014 * scale;
        const pearl = new THREE.Mesh(pearlGeo, goldMat);
        pearl.position.set(Math.cos(ang) * r, (t - 0.5) * 0.64 * scale, Math.sin(ang) * r);
        berry.add(pearl);
      }
    }

    berry.add(createCalyxGroup(scale));
    return berry;
  }

  function createEucalyptusSprig(scale = 1) {
    const sprig = new THREE.Group();
    const stemCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.03, 0.25, 0.02),
      new THREE.Vector3(-0.02, 0.52, 0.05),
      new THREE.Vector3(0.02, 0.75, 0.03),
    ]);
    const stem = new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 12, 0.01, 6, false), eucalyptusMat);
    sprig.add(stem);

    const leafGeo = new THREE.CircleGeometry(0.075, 14);
    leafGeo.scale(0.85, 1.15, 1);
    for (let i = 0; i < 6; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const t = 0.22 + i * 0.13;
      const pt = stemCurve.getPoint(t);
      const leaf = new THREE.Mesh(leafGeo, eucalyptusMat);
      leaf.position.copy(pt).add(new THREE.Vector3(side * 0.065, 0.02, 0));
      leaf.rotation.set(0.35, side * 0.45, side * 0.65);
      leaf.scale.setScalar(1 - t * 0.35);
      sprig.add(leaf);
    }
    sprig.scale.setScalar(scale);
    return sprig;
  }

  function createChocolateRosebud(colorHex, scale = 1) {
    const rose = new THREE.Group();
    const petalMat = new THREE.MeshPhysicalMaterial({
      color: colorHex,
      roughness: 0.35,
      sheen: 0.5,
      sheenColor: new THREE.Color(0xfff5ec),
      side: THREE.DoubleSide,
    });
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 14), petalMat);
    core.scale.set(0.9, 1.25, 0.9);
    rose.add(core);

    const petalGeo = new THREE.SphereGeometry(0.095, 12, 10, 0, Math.PI * 0.72, 0.25, Math.PI * 0.65);
    for (let ring = 0; ring < 2; ring++) {
      const count = ring === 0 ? 4 : 6;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + ring * 0.5;
        const p = new THREE.Mesh(petalGeo, petalMat);
        p.rotation.y = a;
        p.rotation.x = ring === 0 ? 0.15 : 0.35;
        p.scale.setScalar(ring === 0 ? 0.9 : 1.18);
        p.position.y = ring === 0 ? 0.01 : -0.01;
        rose.add(p);
      }
    }
    rose.scale.setScalar(scale);
    return rose;
  }

  function createRosemarySprig(scale = 1) {
    const sprig = new THREE.Group();
    const woodyMat = new THREE.MeshStandardMaterial({ color: 0x5c4730, roughness: 0.8 });
    const needleMat = new THREE.MeshPhysicalMaterial({
      color: 0x2d4e2d,
      roughness: 0.45,
      clearcoat: 0.2,
    });
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.04, 0.22, 0.02),
      new THREE.Vector3(-0.02, 0.48, 0.04),
    ]);
    sprig.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.01, 6, false), woodyMat));

    const needleGeo = new THREE.ConeGeometry(0.012, 0.11, 5);
    for (let i = 2; i < 16; i++) {
      const t = i / 17;
      const pt = curve.getPoint(t);
      [-1, 1].forEach((side) => {
        const n = new THREE.Mesh(needleGeo, needleMat);
        n.position.copy(pt);
        n.rotation.z = side * 0.72;
        n.rotation.x = (i % 3 - 1) * 0.35;
        n.position.x += side * 0.03;
        sprig.add(n);
      });
    }
    sprig.scale.setScalar(scale);
    return sprig;
  }

  // =========================================================================
  // 6. MODEL 1: CHOCOLATE STRAWBERRY & GOLD BOUQUET
  // =========================================================================
  function buildBouquetModel() {
    const group = new THREE.Group();

    const wrap = createFloristConeWrap(craftDarkMat, craftCreamLinerMat, craftCrimsonMat);
    group.add(wrap);

    const bow = createRibbonBow(satinGoldMat, 1.08);
    bow.position.set(0, -0.38, 0.56);
    group.add(bow);

    // 15 lushly arranged dipped strawberries (dome & outer collar)
    const berrySpecs = [
      { pos: [0, 1.08, 0], mat: chocDarkMat, driz: chocWhiteMat, half: true, top: "gold", s: 1.06 },
      { pos: [-0.42, 0.96, 0.26], mat: chocWhiteMat, driz: chocRubyMat, half: true, top: "raspberry", s: 0.98 },
      { pos: [0.42, 0.96, 0.26], mat: chocCaramelMat, driz: chocDarkMat, half: false, top: "gold", s: 1.0 },
      { pos: [0, 0.95, -0.45], mat: chocRubyMat, driz: chocWhiteMat, half: true, top: "pistachio", s: 0.98 },
      { pos: [-0.44, 0.91, -0.27], mat: chocDarkMat, driz: goldMat, half: false, top: "pearls", s: 0.95 },
      { pos: [0.44, 0.91, -0.27], mat: chocWhiteMat, driz: chocDarkMat, half: true, top: "pistachio", s: 0.95 },
      { pos: [0, 0.89, 0.48], mat: chocCaramelMat, driz: chocWhiteMat, half: true, top: "gold", s: 1.02 },
      // Outer ring
      { pos: [-0.74, 0.72, 0.05], mat: chocRubyMat, driz: chocDarkMat, half: true, top: "raspberry", s: 0.9 },
      { pos: [0.74, 0.72, 0.05], mat: chocDarkMat, driz: chocCaramelMat, half: true, top: "gold", s: 0.9 },
      { pos: [-0.52, 0.74, 0.54], mat: chocDarkMat, driz: chocWhiteMat, half: false, top: "pistachio", s: 0.92 },
      { pos: [0.52, 0.74, 0.54], mat: chocWhiteMat, driz: chocCaramelMat, half: true, top: "pearls", s: 0.92 },
      { pos: [-0.54, 0.74, -0.52], mat: chocCaramelMat, driz: chocDarkMat, half: true, top: "gold", s: 0.9 },
      { pos: [0.54, 0.74, -0.52], mat: chocRubyMat, driz: chocWhiteMat, half: false, top: "raspberry", s: 0.9 },
      { pos: [-0.24, 0.72, 0.66], mat: chocWhiteMat, driz: chocRubyMat, half: true, top: "pistachio", s: 0.86 },
      { pos: [0.24, 0.72, -0.64], mat: chocDarkMat, driz: chocWhiteMat, half: true, top: "gold", s: 0.86 },
    ];

    berrySpecs.forEach((b, idx) => {
      const berry = createChocolateStrawberry({
        chocMat: b.mat,
        drizzleMat: b.driz,
        halfDip: b.half,
        topping: b.top,
        scale: b.s,
        seed: idx * 1.37,
      });
      berry.position.set(...b.pos);
      berry.rotation.set(b.pos[2] * 0.48, idx * 0.75, -b.pos[0] * 0.48);
      group.add(berry);
    });

    // Eucalyptus sprigs & sculpted cream/blush chocolate rosebuds
    const sprigs = [
      [0.64, 0.48, 0.35, 0.25, 0.4, -0.45],
      [-0.64, 0.48, 0.35, 0.25, -0.4, 0.45],
      [0.05, 0.5, -0.68, -0.45, 0.1, 0],
      [-0.62, 0.52, -0.35, -0.3, -0.4, 0.38],
    ];
    sprigs.forEach(([x, y, z, rx, ry, rz]) => {
      const sp = createEucalyptusSprig(0.88);
      sp.position.set(x, y, z);
      sp.rotation.set(rx, ry, rz);
      group.add(sp);
    });

    [
      [-0.25, 0.9, 0.25, 0xf2dfd3],
      [0.27, 0.9, -0.18, 0xe8b6bc],
      [0.22, 0.86, 0.42, 0xf5e8da],
    ].forEach(([x, y, z, col]) => {
      const rose = createChocolateRosebud(col, 1.05);
      rose.position.set(x, y, z);
      rose.rotation.set(z * 0.3, 0.4, -x * 0.3);
      group.add(rose);
    });

    group.position.y = -0.15;
    return group;
  }

  // =========================================================================
  // 7. MODEL 2: ENTREMET GOLD LUXURY BOX (6 HAUTE PATISSERIE PIECES)
  // =========================================================================
  function buildEntremetModel() {
    const group = new THREE.Group();

    // Chamfered rigid luxury box base
    const baseGeo = createRoundedBoxGeo(2.38, 0.66, 1.76, 0.08, 0.025);
    const base = new THREE.Mesh(baseGeo, craftDarkMat);
    base.position.y = -0.56;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    // Gold hairline bevel trim around upper rim of box
    const rimBevel = new THREE.Mesh(createRoundedBoxGeo(2.41, 0.035, 1.79, 0.08, 0.008), goldMat);
    rimBevel.position.y = -0.25;
    group.add(rimBevel);

    // Velvet compartment insert tray
    const trayMat = new THREE.MeshPhysicalMaterial({
      color: 0x120e0d,
      roughness: 0.92,
      sheen: 0.55,
      sheenColor: new THREE.Color(0x3c2e28),
    });
    const tray = new THREE.Mesh(createRoundedBoxGeo(2.22, 0.58, 1.6, 0.05, 0.015), trayMat);
    tray.position.y = -0.49;
    tray.receiveShadow = true;
    group.add(tray);

    // Subtle divider ribs inside tray
    const divMat = new THREE.MeshStandardMaterial({ color: 0x2a201b, roughness: 0.7 });
    [-0.34, 0.34].forEach((dx) => {
      const div = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.14, 1.48), divMat);
      div.position.set(dx, -0.22, 0);
      group.add(div);
    });
    const hDiv = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.14, 0.02), divMat);
    hDiv.position.set(0, -0.22, 0);
    group.add(hDiv);

    // Open hinged lid with satin lining + gold-foil "ATELIER FLORA" plaque
    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, -0.22, -0.88);
    const lid = new THREE.Mesh(createRoundedBoxGeo(2.42, 0.14, 1.8, 0.08, 0.02), craftDarkMat);
    lid.position.set(0, 0, 0.9);
    lid.castShadow = true;
    lidPivot.add(lid);

    const lidInnerFrame = new THREE.Mesh(
      createRoundedBoxGeo(2.26, 0.025, 1.64, 0.05, 0.008),
      lidLinerMat
    );
    lidInnerFrame.position.set(0, -0.068, 0.9);
    lidPivot.add(lidInnerFrame);

    const logoPlate = new THREE.Mesh(
      new THREE.PlaneGeometry(1.45, 0.72),
      new THREE.MeshStandardMaterial({
        map: innerLidTex,
        roughness: 0.32,
        metalness: 0.35,
      })
    );
    logoPlate.rotation.x = Math.PI / 2;
    logoPlate.position.set(0, -0.083, 0.9);
    lidPivot.add(logoPlate);

    lidPivot.rotation.x = -1.74;
    group.add(lidPivot);

    // Satin lid-stay ribbons connecting base to lid
    [-1.08, 1.08].forEach((sx) => {
      const stayCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx, -0.24, -0.45),
        new THREE.Vector3(sx, 0.15, -0.85),
        new THREE.Vector3(sx, 0.65, -0.98),
      ]);
      const stay = new THREE.Mesh(createRibbonAlongCurve(stayCurve, 0.032, 0.005, 12), satinGoldMat);
      group.add(stay);
    });

    // Satin gold wrap ribbon & sculpted 3D bow on box front
    const ribbonWrap = new THREE.Mesh(createRoundedBoxGeo(0.24, 0.68, 1.8, 0.02, 0.005), satinGoldMat);
    ribbonWrap.position.y = -0.56;
    group.add(ribbonWrap);

    const ribbonHoriz = new THREE.Mesh(createRoundedBoxGeo(2.41, 0.14, 1.79, 0.08, 0.006), satinGoldMat);
    ribbonHoriz.position.y = -0.58;
    group.add(ribbonHoriz);

    const bow = createRibbonBow(satinGoldMat, 0.95);
    bow.position.set(0, -0.56, 0.91);
    group.add(bow);

    // Mirror-glaze & velvet mousse materials
    const mirrorDark = new THREE.MeshPhysicalMaterial({
      color: 0x220e09,
      roughness: 0.06,
      metalness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.55,
    });
    const mirrorCaramel = new THREE.MeshPhysicalMaterial({
      color: 0xc26e24,
      roughness: 0.08,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.45,
    });
    const mirrorRuby = new THREE.MeshPhysicalMaterial({
      color: 0xa61934,
      roughness: 0.08,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.45,
    });
    const mirrorIvory = new THREE.MeshPhysicalMaterial({
      color: 0xf4e8d2,
      roughness: 0.1,
      metalness: 0.03,
      clearcoat: 0.95,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.25,
    });
    const velvetMatcha = new THREE.MeshPhysicalMaterial({
      color: 0x6c8a47,
      roughness: 0.85,
      bumpMap: velvetBump,
      bumpScale: 0.015,
      sheen: 0.45,
      sheenColor: new THREE.Color(0xb8d48b),
    });
    const velvetBerry = new THREE.MeshPhysicalMaterial({
      color: 0xb02e47,
      roughness: 0.84,
      bumpMap: velvetBump,
      bumpScale: 0.014,
      sheen: 0.45,
      sheenColor: new THREE.Color(0xf28ba0),
    });
    const tartShellMat = new THREE.MeshStandardMaterial({
      color: 0x2c1b12,
      roughness: 0.78,
      bumpMap: velvetBump,
      bumpScale: 0.01,
    });

    // Helper for thin gold coaster with patisserie lift tab
    function createCoaster() {
      const coaster = new THREE.Group();
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.285, 0.018, 32), goldMat);
      coaster.add(disc);
      const tab = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.016, 0.08), goldMat);
      tab.position.set(0.26, 0, 0.14);
      tab.rotation.y = -0.45;
      coaster.add(tab);
      return coaster;
    }

    // 6 Unique Haute Patisserie Entremets (2 rows x 3 cols)
    const slots = [
      [-0.68, -0.34],
      [0.0, -0.34],
      [0.68, -0.34],
      [-0.68, 0.34],
      [0.0, 0.34],
      [0.68, 0.34],
    ];

    slots.forEach(([px, pz], idx) => {
      const dessert = new THREE.Group();
      dessert.add(createCoaster());

      if (idx === 0) {
        // 1. Noir Hazelnut Mirror Dome + Chocolate Halo Ring + Gold Hazelnut
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(0.245, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.62),
          mirrorDark
        );
        dome.scale.set(1, 0.92, 1);
        dome.position.y = 0.045;
        dome.castShadow = true;
        dessert.add(dome);

        const halo = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.012, 10, 36), mirrorDark);
        halo.rotation.set(Math.PI / 2 - 0.18, 0.1, 0);
        halo.position.y = 0.23;
        dessert.add(halo);

        const nut = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 16), goldMat);
        nut.scale.set(1, 1.15, 0.95);
        nut.position.set(0, 0.28, 0);
        dessert.add(nut);
      } else if (idx === 1) {
        // 2. Salted Caramel Cushion + Dark Choc Feather Shard + Gold Leaf
        const cushion = new THREE.Mesh(createRoundedBoxGeo(0.42, 0.28, 0.42, 0.14, 0.055), mirrorCaramel);
        cushion.position.y = 0.14;
        cushion.castShadow = true;
        dessert.add(cushion);

        const shard = new THREE.Mesh(createRoundedBoxGeo(0.28, 0.015, 0.12, 0.02, 0.004), mirrorDark);
        shard.position.set(0.02, 0.32, 0);
        shard.rotation.set(0.38, 0.3, -0.25);
        dessert.add(shard);

        const flake = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.07), goldLeafMat);
        flake.position.set(-0.08, 0.285, 0.08);
        flake.rotation.x = -Math.PI / 2;
        dessert.add(flake);
      } else if (idx === 2) {
        // 3. Ruby Mirror Dome + Velvet Berry Quenelle + Mint Leaf
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(0.24, 32, 22, 0, Math.PI * 2, 0, Math.PI * 0.6),
          mirrorRuby
        );
        dome.position.y = 0.04;
        dome.castShadow = true;
        dessert.add(dome);

        const quenelle = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 16), velvetBerry);
        quenelle.scale.set(1.35, 0.65, 0.72);
        quenelle.position.set(0, 0.28, 0);
        quenelle.rotation.y = 0.45;
        dessert.add(quenelle);

        const mint = new THREE.Mesh(new THREE.CircleGeometry(0.045, 10), leafMat);
        mint.scale.set(0.7, 1.3, 1);
        mint.position.set(0.09, 0.31, 0.05);
        mint.rotation.set(-0.9, 0.3, 0.4);
        dessert.add(mint);
      } else if (idx === 3) {
        // 4. Pistachio Matcha Velvet Savarin Ring + Glossy Center + Pistachio Scatter
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.092, 22, 42), velvetMatcha);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.1;
        ring.castShadow = true;
        dessert.add(ring);

        const well = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11, 0.11, 0.11, 24),
          new THREE.MeshPhysicalMaterial({ color: 0x3b6024, roughness: 0.08, clearcoat: 1 })
        );
        well.position.y = 0.065;
        dessert.add(well);

        for (let k = 0; k < 6; k++) {
          const ang = (k / 6) * Math.PI * 2;
          const nib = new THREE.Mesh(new THREE.DodecahedronGeometry(0.022, 0), pistachioMat);
          nib.position.set(Math.cos(ang) * 0.16, 0.195, Math.sin(ang) * 0.16);
          dessert.add(nib);
        }
      } else if (idx === 4) {
        // 5. Vanilla Ivory Gold Cube + Caramel Spiral Curl + Gold Leaf
        const cube = new THREE.Mesh(createRoundedBoxGeo(0.4, 0.32, 0.4, 0.07, 0.03), mirrorIvory);
        cube.position.y = 0.165;
        cube.castShadow = true;
        dessert.add(cube);

        const spiralPts = [];
        for (let s = 0; s <= 18; s++) {
          const t = s / 18;
          const ang = t * Math.PI * 3.5;
          const r = 0.12 * (1 - t * 0.65);
          spiralPts.push(new THREE.Vector3(Math.cos(ang) * r, 0.33 + t * 0.09, Math.sin(ang) * r));
        }
        const spiral = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spiralPts), 30, 0.011, 6, false),
          mirrorCaramel
        );
        dessert.add(spiral);

        const flake = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.065), goldLeafMat);
        flake.position.set(0.09, 0.33, 0.09);
        flake.rotation.x = -Math.PI / 2;
        dessert.add(flake);
      } else {
        // 6. Fluted Espresso Chocolate Tartlet + Chantilly Swirl + Coffee Bean
        const tart = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.21, 0.15, 24), tartShellMat);
        tart.position.y = 0.085;
        tart.castShadow = true;
        dessert.add(tart);

        const ganache = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.215, 0.03, 28), mirrorDark);
        ganache.position.y = 0.152;
        dessert.add(ganache);

        const swirlPts = [];
        for (let s = 0; s <= 20; s++) {
          const t = s / 20;
          const ang = t * Math.PI * 4.2;
          const r = 0.12 * (1 - t * 0.85);
          swirlPts.push(new THREE.Vector3(Math.cos(ang) * r, 0.17 + t * 0.13, Math.sin(ang) * r));
        }
        const chantilly = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(swirlPts), 32, 0.032, 8, false),
          mirrorIvory
        );
        dessert.add(chantilly);

        const bean = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 12), chocDarkMat);
        bean.scale.set(1.25, 0.72, 0.85);
        bean.position.set(0, 0.32, 0);
        dessert.add(bean);
      }

      dessert.position.set(px, -0.18, pz);
      group.add(dessert);
    });

    group.position.y = 0.08;
    return group;
  }

  // =========================================================================
  // 8. MODEL 3: GASTRO CRAFT BOUQUET + INTERACTIVE 3D QR GREETING TAG
  // =========================================================================
  function buildGastroModel() {
    const group = new THREE.Group();

    const wrap = createFloristConeWrap(craftKraftMat, craftCreamLinerMat, craftDarkMat);
    group.add(wrap);

    const bow = createRibbonBow(satinCrimsonMat, 1.05);
    bow.position.set(0, -0.38, 0.56);
    group.add(bow);

    // Artisanal Cheese 1: Aged Cheddar / Parmesan Wedge
    const cheddarMat = new THREE.MeshStandardMaterial({
      map: cheddarTex.map,
      bumpMap: cheddarTex.bumpMap,
      bumpScale: 0.015,
      roughness: 0.52,
    });
    const rindMat = new THREE.MeshStandardMaterial({ color: 0x9b6b28, roughness: 0.78 });

    const wedgeShape = new THREE.Shape();
    wedgeShape.moveTo(0, 0);
    wedgeShape.lineTo(0.46, 0.12);
    wedgeShape.lineTo(0.14, 0.54);
    wedgeShape.closePath();
    const wedgeGeo = new THREE.ExtrudeGeometry(wedgeShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.018,
      bevelSegments: 3,
    });
    wedgeGeo.center();

    const cheddar1 = new THREE.Mesh(wedgeGeo, [cheddarMat, rindMat]);
    cheddar1.position.set(-0.34, 0.92, -0.14);
    cheddar1.rotation.set(0.18, 0.42, 0.22);
    cheddar1.castShadow = true;
    group.add(cheddar1);

    const cheddar2 = new THREE.Mesh(wedgeGeo, [cheddarMat, rindMat]);
    cheddar2.scale.setScalar(0.88);
    cheddar2.position.set(0.06, 1.04, -0.26);
    cheddar2.rotation.set(-0.1, -0.35, 0.08);
    cheddar2.castShadow = true;
    group.add(cheddar2);

    // Artisanal Cheese 2: Creamy Brie Sector Wedge
    const brieInnerMat = new THREE.MeshPhysicalMaterial({
      map: brieTex.map,
      bumpMap: brieTex.bumpMap,
      bumpScale: 0.008,
      roughness: 0.36,
      sheen: 0.35,
    });
    const brieRindMat = new THREE.MeshStandardMaterial({
      color: 0xfaf6ee,
      roughness: 0.88,
      bumpMap: paperBump,
      bumpScale: 0.012,
    });
    const brieSector = new THREE.Shape();
    brieSector.moveTo(0, 0);
    brieSector.lineTo(0.44, -0.14);
    brieSector.absarc(0, 0, 0.46, -0.3, 0.36, false);
    brieSector.closePath();
    const brieGeo = new THREE.ExtrudeGeometry(brieSector, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.016,
      bevelSize: 0.016,
      bevelSegments: 3,
    });
    brieGeo.center();
    const brieMesh = new THREE.Mesh(brieGeo, [brieInnerMat, brieRindMat]);
    brieMesh.position.set(0.38, 0.92, 0.04);
    brieMesh.rotation.set(0.45, -0.32, -0.25);
    brieMesh.castShadow = true;
    group.add(brieMesh);

    // Fresh Fig Halves (sculpted purple exterior + 512px ruby-seeded nectar face)
    const figSkinMat = new THREE.MeshPhysicalMaterial({
      color: 0x3b182c,
      roughness: 0.45,
      sheen: 0.55,
      sheenColor: new THREE.Color(0x9a6d8e),
    });
    const figCutMat = new THREE.MeshPhysicalMaterial({
      map: figTex.map,
      bumpMap: figTex.bumpMap,
      bumpScale: 0.012,
      roughnessMap: figTex.roughnessMap,
      roughness: 0.52,
      clearcoat: 0.16,
      clearcoatRoughness: 0.36,
      envMapIntensity: 0.42,
    });

    function createFigHalf() {
      const fig = new THREE.Group();
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.21, 24, 18, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
        figSkinMat
      );
      dome.scale.set(1, 1.35, 1);
      fig.add(dome);

      const face = new THREE.Mesh(new THREE.CircleGeometry(0.208, 28), figCutMat);
      face.rotation.x = -Math.PI / 2;
      fig.add(face);
      return fig;
    }

    [
      [0.44, 0.78, 0.36, 0.88, -0.35, -0.2],
      [-0.48, 0.76, 0.3, 0.82, 0.42, 0.25],
    ].forEach(([x, y, z, rx, ry, rz]) => {
      const f = createFigHalf();
      f.position.set(x, y, z);
      f.rotation.set(rx, ry, rz);
      f.castShadow = true;
      group.add(f);
    });

    // Whole Pear-Shaped Fig
    const wholeFigPts = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const y = (t - 0.5) * 0.44;
      const r = Math.sin(t * Math.PI) * (0.21 - t * 0.09);
      wholeFigPts.push(new THREE.Vector2(Math.max(0.003, r), y));
    }
    const wholeFig = new THREE.Mesh(new THREE.LatheGeometry(wholeFigPts, 20), figSkinMat);
    wholeFig.position.set(-0.22, 0.74, 0.48);
    wholeFig.rotation.set(0.45, 0, 0.32);
    group.add(wholeFig);

    // Organic Concord Grape Cluster on Branching Stem
    const grapeMat = new THREE.MeshPhysicalMaterial({
      color: 0x260e2c,
      roughness: 0.38,
      clearcoat: 0.25,
      clearcoatRoughness: 0.32,
      sheen: 0.72,
      sheenColor: new THREE.Color(0x6e548a),
      envMapIntensity: 0.65,
    });
    const grapeGeo = new THREE.SphereGeometry(0.088, 16, 16);
    const grapeOffsets = [
      [-0.14, 0.9, 0.34, 1.05], [-0.01, 0.94, 0.32, 1.0], [0.12, 0.89, 0.36, 0.98],
      [-0.2, 0.79, 0.42, 0.96], [-0.07, 0.82, 0.46, 1.08], [0.06, 0.8, 0.44, 1.02], [0.18, 0.78, 0.42, 0.92],
      [-0.13, 0.69, 0.49, 0.95], [0.0, 0.71, 0.52, 1.0], [0.11, 0.68, 0.49, 0.92],
      [-0.06, 0.59, 0.52, 0.9], [0.06, 0.6, 0.51, 0.88], [0.0, 0.51, 0.51, 0.84],
      [-0.04, 0.85, 0.25, 0.96], [0.08, 0.74, 0.31, 0.95], [-0.15, 0.72, 0.32, 0.92],
    ];
    grapeOffsets.forEach(([x, y, z, s]) => {
      const g = new THREE.Mesh(grapeGeo, grapeMat);
      g.position.set(x, y, z);
      g.scale.set(s, s * 1.15, s);
      g.castShadow = true;
      group.add(g);
    });

    // Aromatic Rosemary Sprigs
    [
      [-0.64, 0.54, 0.05, 0.2, -0.3, 0.52],
      [0.62, 0.56, -0.05, -0.18, 0.3, -0.48],
      [0.12, 0.62, -0.62, -0.45, 0.1, 0.1],
    ].forEach(([x, y, z, rx, ry, rz]) => {
      const rm = createRosemarySprig(1.1);
      rm.position.set(x, y, z);
      rm.rotation.set(rx, ry, rz);
      group.add(rm);
    });

    // Hanging Interactive 3D QR Greeting Card + Brass Eyelet + Braided Cord
    const cardGroup = new THREE.Group();
    const cardShape = createRoundedRectShape(0.68, 0.86, 0.045);
    const cardGeo = new THREE.ExtrudeGeometry(cardShape, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 2,
    });
    cardGeo.center();

    const cardBody = new THREE.Mesh(cardGeo, craftCreamLinerMat);
    cardBody.castShadow = true;
    cardGroup.add(cardBody);

    const qrFrontPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(0.65, 0.83),
      new THREE.MeshStandardMaterial({
        map: qrTexObj.tex,
        roughness: 0.52,
        bumpMap: paperBump,
        bumpScale: 0.003,
      })
    );
    qrFrontPlane.position.z = 0.014;
    cardGroup.add(qrFrontPlane);

    const qrBackPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(0.65, 0.83),
      new THREE.MeshStandardMaterial({ map: qrTexObj.tex, roughness: 0.52 })
    );
    qrBackPlane.rotation.y = Math.PI;
    qrBackPlane.position.z = -0.014;
    cardGroup.add(qrBackPlane);

    const eyelet = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.008, 10, 20), goldMat);
    eyelet.position.set(0, 0.36, 0);
    cardGroup.add(eyelet);

    cardGroup.position.set(0.84, 0.04, 0.66);
    cardGroup.rotation.set(-0.12, 0.34, -0.1);
    group.add(cardGroup);

    // Curved twine cord linking bow knot to card eyelet
    const cordCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.05, -0.36, 0.56),
      new THREE.Vector3(0.44, -0.06, 0.7),
      new THREE.Vector3(0.7, 0.26, 0.68),
      new THREE.Vector3(0.81, 0.39, 0.64),
    ]);
    const cordMesh = new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 22, 0.009, 6, false), satinGoldMat);
    group.add(cordMesh);

    group.position.y = -0.15;
    return group;
  }

  const models = {
    bouquet: buildBouquetModel(),
    entremet: buildEntremetModel(),
    gastro: buildGastroModel(),
  };

  Object.entries(models).forEach(([key, grp]) => {
    grp.visible = key === "bouquet";
    scene.add(grp);
  });

  // =========================================================================
  // 9. SOFT BOKEH CHAMPAGNE-GOLD AMBIENT DUST PARTICLES
  // =========================================================================
  const particleCount = isCompactDevice ? 70 : 135;
  const pGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array(particleCount * 3);
  for (let i = 0; i < particleCount; i++) {
    pPos[i * 3] = (Math.random() - 0.5) * 6.2;
    pPos[i * 3 + 1] = (Math.random() - 0.3) * 4.2;
    pPos[i * 3 + 2] = (Math.random() - 0.5) * 5.0;
  }
  pGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));

  const pMat = new THREE.PointsMaterial({
    map: createSoftGlowTexture(),
    color: 0xf2d29b,
    size: 0.11,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const particles = new THREE.Points(pGeo, pMat);
  scene.add(particles);

  // =========================================================================
  // 10. UI STATE, MODEL SWITCHER, CAMERA CONTROLS & RENDER LOOP
  // =========================================================================
  let activeKey = "bouquet";
  const MODEL_META = {
    bouquet: {
      tag: "ХИТ СЕЗОНА • 3D",
      name: "Шоколадно-ягодный букет",
      desc: "Клубника в бельгийском шоколаде, фисташка, сусальное золото 24К и эвкалипт • 360°",
    },
    entremet: {
      tag: "ЛЮКС-БОКС • 3D",
      name: "Entremet Gold Box",
      desc: "6 авторских муссовых десертов с зеркальной глазурью, велюром и сусальным золотом",
    },
    gastro: {
      tag: "ИННОВАЦИЯ • 3D + QR",
      name: "Гастро-крафт + QR-открытка",
      desc: "Выдержанные сыры, свежий инжир, виноград, розмарин и бирка с видеопоздравлением",
    },
  };

  const tagEl = document.getElementById("stageModelTag");
  const nameEl = document.getElementById("stageModelName");
  const descEl = document.getElementById("stageModelDesc");
  const tabs = document.querySelectorAll(".model-tab");

  function switchModel(key) {
    if (!models[key]) return;
    activeKey = key;
    Object.entries(models).forEach(([k, grp]) => {
      grp.visible = k === key;
    });
    const meta = MODEL_META[key];
    if (tagEl) tagEl.textContent = meta.tag;
    if (nameEl) nameEl.textContent = meta.name;
    if (descEl) descEl.textContent = meta.desc;

    tabs.forEach((t) => {
      t.classList.toggle("is-active", t.dataset.model === key);
    });

    // Smoothly return camera to front-facing hero angle when switching models
    if (typeof gsap !== "undefined" && !reducedMotion) {
      models[key].scale.set(0.86, 0.86, 0.86);
      gsap.to(models[key].scale, { x: 1, y: 1, z: 1, duration: 0.58, ease: "back.out(1.5)" });
      gsap.to(camera.position, {
        x: DEFAULT_CAM_POS.x,
        y: DEFAULT_CAM_POS.y,
        z: DEFAULT_CAM_POS.z,
        duration: 0.55,
        ease: "power2.out",
      });
      gsap.to(controls.target, {
        x: DEFAULT_TARGET.x,
        y: DEFAULT_TARGET.y,
        z: DEFAULT_TARGET.z,
        duration: 0.55,
        ease: "power2.out",
      });
    } else {
      camera.position.copy(DEFAULT_CAM_POS);
      controls.target.copy(DEFAULT_TARGET);
      controls.update();
    }
  }

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => switchModel(tab.dataset.model));
  });

  const zoomInBtn = document.getElementById("zoomIn3d");
  const zoomOutBtn = document.getElementById("zoomOut3d");
  const autoRotateBtn = document.getElementById("autoRotateBtn");
  const reset3dBtn = document.getElementById("reset3dBtn");

  function nudgeZoom(factor) {
    const dir = new THREE.Vector3().subVectors(camera.position, controls.target);
    const dist = THREE.MathUtils.clamp(dir.length() * factor, 3.0, 7.8);
    dir.normalize().multiplyScalar(dist);
    const dest = new THREE.Vector3().copy(controls.target).add(dir);
    if (typeof gsap !== "undefined" && !reducedMotion) {
      gsap.to(camera.position, { x: dest.x, y: dest.y, z: dest.z, duration: 0.35, ease: "power2.out" });
    } else {
      camera.position.copy(dest);
    }
  }

  zoomInBtn?.addEventListener("click", () => nudgeZoom(0.84));
  zoomOutBtn?.addEventListener("click", () => nudgeZoom(1.18));

  autoRotateBtn?.addEventListener("click", () => {
    controls.autoRotate = !controls.autoRotate;
    autoRotateBtn.classList.toggle("is-active", controls.autoRotate);
    autoRotateBtn.setAttribute("aria-pressed", String(controls.autoRotate));
  });

  reset3dBtn?.addEventListener("click", () => {
    if (typeof gsap !== "undefined" && !reducedMotion) {
      gsap.to(camera.position, {
        x: DEFAULT_CAM_POS.x,
        y: DEFAULT_CAM_POS.y,
        z: DEFAULT_CAM_POS.z,
        duration: 0.6,
        ease: "power2.out",
      });
      gsap.to(controls.target, {
        x: DEFAULT_TARGET.x,
        y: DEFAULT_TARGET.y,
        z: DEFAULT_TARGET.z,
        duration: 0.6,
        ease: "power2.out",
      });
    } else {
      camera.position.copy(DEFAULT_CAM_POS);
      controls.target.copy(DEFAULT_TARGET);
      controls.update();
    }
  });

  // Subtle key light parallax with pointer inside viewport
  let targetLightX = 3.8;
  let targetLightY = 6.8;
  viewport.addEventListener("pointermove", (e) => {
    if (reducedMotion || e.pointerType !== "mouse") return;
    const r = viewport.getBoundingClientRect();
    const nx = ((e.clientX - r.left) / r.width - 0.5) * 2;
    const ny = ((e.clientY - r.top) / r.height - 0.5) * 2;
    targetLightX = 3.8 + nx * 1.1;
    targetLightY = 6.8 - ny * 0.7;
  });

  // Resize handling
  function handleResize() {
    const w = viewport.clientWidth;
    const h = viewport.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
  }

  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(handleResize).observe(viewport);
  }
  window.addEventListener("resize", handleResize);
  handleResize();

  // Pause rendering when scrolled offscreen for battery/CPU efficiency
  let isStageVisible = true;
  if (typeof IntersectionObserver !== "undefined") {
    const visObserver = new IntersectionObserver(
      (entries) => {
        isStageVisible = entries[0].isIntersecting;
      },
      { threshold: 0.05 }
    );
    visObserver.observe(viewport);
  }

  let t = 0;
  renderer.setAnimationLoop(() => {
    if (!isStageVisible) return;
    t += 0.013;
    if (!reducedMotion) {
      const m = models[activeKey];
      const baseY = activeKey === "entremet" ? 0.08 : -0.15;
      if (m) m.position.y = baseY + Math.sin(t) * 0.035;
      particles.rotation.y += 0.0011;
      keyLight.position.x += (targetLightX - keyLight.position.x) * 0.06;
      keyLight.position.y += (targetLightY - keyLight.position.y) * 0.06;
    }
    controls.update();
    renderer.render(scene, camera);
  });

  window.Atelier3D = {
    setModel: switchModel,
    getActiveGroup: () => models[activeKey],
    updateQrText: (text) => {
      createQrTexture(text, qrCanvasEl);
      qrTexObj.tex.needsUpdate = true;
    },
  };
})();
