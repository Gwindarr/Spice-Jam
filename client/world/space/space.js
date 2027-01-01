// Seamless surface-to-orbit transition, curved Arrakis globe, Guild Heighliner,
// Navigator sanctum interaction, Foldspace jump sequence, and orbital HUD/waypoint.
import * as THREE from "three";
import { createHeighliner } from "../../../assets/heighliner.js";

const SECTORS = [
  { name: "ARRAKIS · ARRAKEEN ORBIT", lonOffset: 0.0, stormTint: 0xffe0a8 },
  { name: "ARRAKIS · POLAR SINK SECTOR", lonOffset: 1.25, stormTint: 0xffd2a0 },
  { name: "ARRAKIS · DEEP ERG SECTOR", lonOffset: 2.55, stormTint: 0xffb86c },
  { name: "ARRAKIS · SIETCH TABR SECTOR", lonOffset: 3.85, stormTint: 0xf7c98a },
  { name: "ARRAKIS · HAGGA BASIN SECTOR", lonOffset: 5.05, stormTint: 0xffcf94 },
];

function smoothstep(edge0, edge1, x) {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function makeArrakisTexture() {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  // Base warm Arrakis desert ochre gradient (polar caps slightly paler/cooler)
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0.0, "#d8c7ab");
  bg.addColorStop(0.09, "#c99b63");
  bg.addColorStop(0.28, "#d89a56");
  bg.addColorStop(0.50, "#c87f3c");
  bg.addColorStop(0.74, "#d4924e");
  bg.addColorStop(0.92, "#bc8b56");
  bg.addColorStop(1.0, "#ccb89d");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Deterministic pseudo-random helper
  let s = 0x51a7c391;
  const rand = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // Vast golden erg dune seas & sweeping wind-carved sand bands
  for (let i = 0; i < 240; i++) {
    const x = rand() * w;
    const y = (0.1 + rand() * 0.8) * h;
    const rx = 45 + rand() * 140;
    const ry = 8 + rand() * 24;
    const rot = (rand() - 0.5) * 0.35;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    const bright = rand() > 0.45;
    ctx.fillStyle = bright ? "rgba(244, 194, 122, 0.20)" : "rgba(156, 86, 36, 0.18)";
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Dark basalt rock basins (Shield Wall, Great Flat, Hagga Basin, Sietch ridges)
  for (let i = 0; i < 65; i++) {
    const x = rand() * w;
    const y = (0.12 + rand() * 0.72) * h;
    const rx = 16 + rand() * 52;
    const ry = 8 + rand() * 24;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((rand() - 0.5) * 1.1);
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, rx);
    g.addColorStop(0.0, "rgba(72, 46, 30, 0.62)");
    g.addColorStop(0.55, "rgba(104, 62, 34, 0.35)");
    g.addColorStop(1.0, "rgba(104, 62, 34, 0.0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Swirling pale-apricot Coriolis dust-storm bands
  for (let i = 0; i < 36; i++) {
    const x = rand() * w;
    const y = (0.18 + rand() * 0.64) * h;
    const len = 80 + rand() * 220;
    const thick = 5 + rand() * 14;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((rand() - 0.5) * 0.25);
    const g = ctx.createLinearGradient(-len * 0.5, 0, len * 0.5, 0);
    g.addColorStop(0.0, "rgba(255, 224, 178, 0.0)");
    g.addColorStop(0.5, "rgba(255, 228, 184, 0.32)");
    g.addColorStop(1.0, "rgba(255, 224, 178, 0.0)");
    ctx.fillStyle = g;
    ctx.fillRect(-len * 0.5, -thick * 0.5, len, thick);
    ctx.restore();
  }

  // Pale dusty Northern Polar Cap (Polar Sink)
  const polarG = ctx.createLinearGradient(0, 0, 0, h * 0.14);
  polarG.addColorStop(0.0, "rgba(242, 232, 214, 0.88)");
  polarG.addColorStop(0.55, "rgba(228, 206, 174, 0.45)");
  polarG.addColorStop(1.0, "rgba(218, 184, 136, 0.0)");
  ctx.fillStyle = polarG;
  ctx.fillRect(0, 0, w, h * 0.14);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function playFoldspaceChord() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.001, now);
    master.gain.exponentialRampToValueAtTime(0.18, now + 1.4);
    master.gain.exponentialRampToValueAtTime(0.24, now + 3.1);
    master.gain.exponentialRampToValueAtTime(0.0008, now + 5.6);
    master.connect(ctx.destination);

    // Deep resonant Guild harmonic drone (D1, A1, D2, F#2, A2)
    const freqs = [36.71, 55.0, 73.42, 92.5, 110.0, 220.0];
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.type = f < 80 ? "sawtooth" : "sine";
      osc.frequency.setValueAtTime(f * 0.94, now);
      osc.frequency.exponentialRampToValueAtTime(f * 1.06, now + 3.1);
      osc.frequency.exponentialRampToValueAtTime(f, now + 5.5);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(220, now);
      filter.frequency.exponentialRampToValueAtTime(1400, now + 3.0);
      filter.frequency.exponentialRampToValueAtTime(260, now + 5.6);

      const g = ctx.createGain();
      g.gain.value = f < 80 ? 0.25 : 0.14;
      osc.connect(filter);
      filter.connect(g);
      g.connect(master);
      osc.start(now);
      osc.stop(now + 5.7);
    }
    setTimeout(() => { ctx.close().catch(() => {}); }, 6200);
  } catch {
    // Audio unavailable or blocked in headless environment
  }
}

// Distances from the ship's centre across and along the hold, plus world altitude.
import { createFoldMenu } from "./fold-menu.js";

export function inGuildBay(across, along, altitude) {
  const ship = GameWorld.HEIGHLINER;
  return Math.abs(along) <= ship.deckHalfLength && Math.abs(across) < ship.deckHalfWidth &&
    altitude >= ship.deckY && altitude < ship.deckY + ship.holdHeight;
}

export function createSpaceSystem(deps) {
  const {
    scene, camera, player, skyDome, stars, atmosphere,
    setTerrainVisible,
    surfaceGroup,
    blowingSand,
    heighlinerConfig,
  } = deps;

  const spaceGroup = new THREE.Group();
  spaceGroup.name = "OrbitalSpaceGroup";
  scene.add(spaceGroup);

  // ── 1. CURVED ARRAKIS GLOBE + ATMOSPHERIC LIMB HALO ──────────────────
  const baseFog = { near: scene.fog.near, far: scene.fog.far };
  const PLANET_RADIUS = 3800;
  const PLANET_CENTER = new THREE.Vector3(0, -3280, -480);
  const planetTex = makeArrakisTexture();

  const planetUniforms = {
    uMap: { value: planetTex },
    uSunDir: { value: new THREE.Vector3(0.6, 0.45, 0.65).normalize() },
    uOpacity: { value: 0 },
    uLonOffset: { value: 0 },
  };
  const planetMat = new THREE.ShaderMaterial({
    uniforms: planetUniforms,
    transparent: true,
    depthWrite: true,
    fog: false,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec3 uSunDir;
      uniform float uOpacity;
      uniform float uLonOffset;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec2 uv = vec2(fract(vUv.x + uLonOffset), vUv.y);
        vec3 albedo = texture2D(uMap, uv).rgb;
        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(uSunDir);
        vec3 V = normalize(cameraPosition - vWorldPos);

        float ndl = dot(N, L);
        float day = smoothstep(-0.18, 0.25, ndl);
        float twilight = exp(-pow((ndl + 0.02) * 5.2, 2.0));

        vec3 dayColor = albedo * (0.28 + 1.08 * max(ndl, 0.0));
        vec3 nightColor = albedo * vec3(0.05, 0.06, 0.11);
        vec3 col = mix(nightColor, dayColor, day);
        col += vec3(0.95, 0.42, 0.12) * twilight * 0.45;

        // Subtle atmospheric limb scatter across the curved horizon
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
        vec3 rimColor = mix(vec3(0.24, 0.44, 0.78), vec3(1.0, 0.74, 0.38), smoothstep(-0.2, 0.45, ndl));
        col += rimColor * fresnel * (0.35 + 0.65 * day);

        gl_FragColor = vec4(col, uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const planetGeo = new THREE.SphereGeometry(PLANET_RADIUS, 72, 48);
  const planetMesh = new THREE.Mesh(planetGeo, planetMat);
  planetMesh.position.copy(PLANET_CENTER);
  planetMesh.rotation.set(0.92, 0.35, 0.22);
  planetMesh.visible = false;
  planetMesh.renderOrder = -0.5; // over the stars, which are drawn at -2 and -1
  spaceGroup.add(planetMesh);

  // Outer Fresnel atmospheric limb halo
  const haloUniforms = {
    uSunDir: { value: new THREE.Vector3(0.6, 0.45, 0.65).normalize() },
    uOpacity: { value: 0 },
  };
  const haloMat = new THREE.ShaderMaterial({
    uniforms: haloUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    fog: false,
    vertexShader: `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform float uOpacity;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        float rim = pow(clamp(1.0 - abs(dot(N, V)), 0.0, 1.0), 2.8);
        float sunSide = smoothstep(-0.35, 0.5, dot(N, L));
        vec3 col = mix(vec3(0.28, 0.56, 0.95), vec3(1.0, 0.72, 0.36), 0.55 * sunSide + 0.25);
        float alpha = rim * (0.42 + 0.85 * sunSide) * uOpacity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const haloGeo = new THREE.SphereGeometry(PLANET_RADIUS + 135, 64, 40);
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.position.copy(PLANET_CENTER);
  haloMesh.visible = false;
  haloMesh.renderOrder = -0.6;
  spaceGroup.add(haloMesh);

  // ── 2. FULL-SPHERE DEEP-SPACE ORBITAL STARFIELD ──────────────────────
  const orbitalStarCount = 1600;
  const starPos = new Float32Array(orbitalStarCount * 3);
  const starCol = new Float32Array(orbitalStarCount * 3);
  let sr = 0x19a4f3b7;
  const sRand = () => {
    sr = (sr + 0x6d2b79f5) | 0;
    let t = Math.imul(sr ^ (sr >>> 15), 1 | sr);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < orbitalStarCount; i++) {
    const r = 4600 + sRand() * 1400;
    const u = sRand() * 2 - 1;
    const theta = sRand() * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    starPos[i * 3] = Math.cos(theta) * s * r;
    starPos[i * 3 + 1] = u * r;
    starPos[i * 3 + 2] = Math.sin(theta) * s * r;

    const tint = sRand();
    if (tint < 0.25) { starCol[i * 3] = 0.78; starCol[i * 3 + 1] = 0.88; starCol[i * 3 + 2] = 1.0; }
    else if (tint < 0.45) { starCol[i * 3] = 1.0; starCol[i * 3 + 1] = 0.88; starCol[i * 3 + 2] = 0.72; }
    else { starCol[i * 3] = 0.96; starCol[i * 3 + 1] = 0.97; starCol[i * 3 + 2] = 1.0; }
  }
  const orbitalStarGeo = new THREE.BufferGeometry();
  orbitalStarGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  orbitalStarGeo.setAttribute("color", new THREE.BufferAttribute(starCol, 3));
  const orbitalStarMat = new THREE.PointsMaterial({
    size: 16,
    vertexColors: true,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
  });
  const orbitalStars = new THREE.Points(orbitalStarGeo, orbitalStarMat);
  orbitalStars.frustumCulled = false;
  orbitalStars.renderOrder = -2;
  scene.add(orbitalStars);

  // ── 3. COLOSSAL GUILD HEIGHLINER ─────────────────────────────────────
  const heighliner = createHeighliner(THREE, heighlinerConfig);
  heighliner.group.visible = false;
  spaceGroup.add(heighliner.group);
  // The far end of desert fog is solid horizon colour, even when looking up.
  // Fade only where the entire ship fits inside the clear part of the view.
  const shipRadius = new THREE.Box3().setFromObject(heighliner.group).getBoundingSphere(new THREE.Sphere()).radius;
  const shipVisibility = new THREE.Uniform(0);
  const materials = new Set();
  heighliner.group.traverse(({ material }) => {
    if (material) materials.add(material);
  });
  const translucent = new Map();
  for (const material of materials) {
    if (material.transparent) translucent.set(material, material.opacity);
    else skyDome.fadeToSky(material, shipVisibility);
  }

  function updateShipVisibility(distance) {
    const clearRange = Math.min(camera.far, scene.fog.far * 0.7);
    const clearance = clearRange - distance - shipRadius;
    const visibility = smoothstep(0.1, 0.46, spaceFactor) * smoothstep(0, clearRange * 0.2, clearance);
    if (visibility === shipVisibility.value) return;
    shipVisibility.value = visibility;
    heighliner.group.visible = visibility > 0;
    for (const [material, opacity] of translucent) material.opacity = opacity * visibility;
  }

  // ── 4. ORBITAL HUD, WAYPOINT BEACON, NAVIGATOR PROMPT & FOLDSPACE FX ─
  const style = document.createElement("style");
  style.textContent = `
    #orbitalHud {
      position: fixed; top: 18px; left: 18px; z-index: 23;
      padding: 8px 14px; border-radius: 10px;
      background: rgba(8, 10, 16, 0.72);
      border: 1px solid rgba(255, 198, 112, 0.36);
      color: #ffe3b0; font-family: inherit; font-size: 12px; letter-spacing: 0.09em;
      text-transform: uppercase; pointer-events: none;
      opacity: 0; transition: opacity 220ms ease;
    }
    #orbitalHud.show { opacity: 1; }
    #orbitalHud .orb-sub { font-size: 10px; color: #9fc2e8; margin-top: 2px; letter-spacing: 0.12em; }

    #heighlinerBeacon {
      position: fixed; z-index: 22; pointer-events: none;
      transform: translate(-50%, -50%);
      display: none; flex-direction: column; align-items: center; gap: 4px;
    }
    #heighlinerBeacon .diamond {
      width: 14px; height: 14px; transform: rotate(45deg);
      border: 2px solid #ffc76b; background: rgba(255, 168, 56, 0.25);
      box-shadow: 0 0 12px rgba(255, 178, 66, 0.8);
    }
    #heighlinerBeacon .label {
      padding: 2px 8px; border-radius: 999px;
      background: rgba(6, 9, 16, 0.75); border: 1px solid rgba(255, 198, 112, 0.45);
      color: #ffe0a3; font-size: 10px; letter-spacing: 0.1em; white-space: nowrap;
    }

    #navigatorPrompt {
      position: fixed; left: 50%; bottom: 210px; transform: translateX(-50%); z-index: 24;
      padding: 10px 20px; border-radius: 999px;
      background: rgba(18, 10, 2, 0.84);
      border: 1px solid rgba(255, 184, 72, 0.7);
      box-shadow: 0 0 18px rgba(255, 146, 36, 0.35);
      color: #ffe3ad; font-size: 13px; letter-spacing: 0.08em; text-transform: uppercase;
      pointer-events: none; opacity: 0; transition: opacity 160ms ease; white-space: nowrap;
    }
    #navigatorPrompt.show { opacity: 1; }

    #foldspaceBanner {
      position: fixed; left: 50%; top: 104px; transform: translateX(-50%); z-index: 26;
      padding: 12px 26px; border-radius: 12px;
      background: rgba(12, 8, 22, 0.86);
      border: 1px solid rgba(255, 196, 102, 0.65);
      box-shadow: 0 0 32px rgba(176, 118, 255, 0.42);
      color: #ffebc4; font-size: 14px; letter-spacing: 0.16em; text-transform: uppercase;
      pointer-events: none; opacity: 0; transition: opacity 320ms ease; text-align: center;
    }
    #foldspaceBanner.show { opacity: 1; }

    #foldspaceFlash {
      position: fixed; inset: 0; z-index: 25; pointer-events: none;
      background: radial-gradient(circle at 50% 50%, rgba(255, 228, 168, 0.95), rgba(168, 108, 255, 0.75) 55%, rgba(16, 8, 32, 0.9));
      opacity: 0;
    }
  `;
  document.head.appendChild(style);

  const orbitalHud = document.createElement("div");
  orbitalHud.id = "orbitalHud";
  document.body.appendChild(orbitalHud);

  const beaconEl = document.createElement("div");
  beaconEl.id = "heighlinerBeacon";
  beaconEl.innerHTML = '<div class="diamond"></div><div class="label">GUILD HEIGHLINER</div>';
  document.body.appendChild(beaconEl);
  const beaconLabel = beaconEl.querySelector(".label");

  const navPromptEl = document.createElement("div");
  navPromptEl.id = "navigatorPrompt";
  document.body.appendChild(navPromptEl);

  const bannerEl = document.createElement("div");
  bannerEl.id = "foldspaceBanner";
  document.body.appendChild(bannerEl);

  const flashEl = document.createElement("div");
  flashEl.id = "foldspaceFlash";
  document.body.appendChild(flashEl);

  // State
  const SPACE_BLACK = new THREE.Color(0x020308);
  const STRATO_INDIGO = new THREE.Color(0x132245);
  const STRATO_HORIZON = new THREE.Color(0x283654);
  const tempColor = new THREE.Color();
  // The beacon marks the bay mouth, the only way into the hull.
  const bayMouth = heighlinerConfig.bay;
  const beaconTarget = new THREE.Vector3(heighlinerConfig.x + bayMouth.side * (heighlinerConfig.halfWidth + 20),
    heighlinerConfig.deckY + bayMouth.height / 2, heighlinerConfig.z + bayMouth.z);
  const projVec = new THREE.Vector3();

  let spaceFactor = 0;
  let sectorIndex = 0;
  let foldTimer = 0;
  const FOLD_DURATION = 5.8;
  let foldShifted = false;
  let foldTarget;
  const foldMenu = createFoldMenu();
  let bannerTimer = 0;
  let guildPeaceNoticeTimer = 0;
  let interactWasDown = false;
  let lastCamFar = camera.far;
  let lastCamNear = camera.near;

  // `target` is a sector of Arrakis by number, or a route with its own arrival.
  function triggerFoldspace(target) {
    if (foldTimer > 0) return;
    foldTarget = target;
    target?.prepare?.();
    foldTimer = FOLD_DURATION;
    foldShifted = false;
    playFoldspaceChord();
    bannerEl.textContent = "FOLDING SPACE · NAVIGATOR PRESCIENCE ENGAGED";
    bannerEl.classList.add("show");
    bannerTimer = 2.6;
  }

  function notifyGuildPeace() {
    guildPeaceNoticeTimer = 2.2;
  }

  function isGuildPeaceActive() {
    return GameWorld.isInsideHeighliner(player.position.x, player.position.y, player.position.z);
  }

  // The fold itself: the flash, the banner and the moment of arrival.
  function advanceFold(delta) {
    let warpFactor = 0;
    if (foldTimer > 0) {
      foldTimer = Math.max(0, foldTimer - delta);
      const elapsed = FOLD_DURATION - foldTimer;
      const rampUp = smoothstep(0.0, 2.2, elapsed);
      const rampDown = 1.0 - smoothstep(3.6, FOLD_DURATION, elapsed);
      warpFactor = rampUp * rampDown;

      // Rotate starfield subtly during fold
      orbitalStars.rotation.z += delta * warpFactor * 0.45;
      orbitalStars.rotation.y += delta * warpFactor * 0.22;

      // Peak luminous foldspace flash at t = 3.1s
      const peak = Math.exp(-Math.pow((elapsed - 3.1) * 3.2, 2));
      flashEl.style.opacity = String((peak * 0.92).toFixed(3));

      if (!foldShifted && elapsed >= 3.1) {
        foldShifted = true;
        let name;
        if (foldTarget?.arrive) {
          foldTarget.arrive();
          name = foldTarget.name;
        } else {
          sectorIndex = Number.isInteger(foldTarget) ? foldTarget : (sectorIndex + 1) % SECTORS.length;
          planetUniforms.uLonOffset.value = SECTORS[sectorIndex].lonOffset / (Math.PI * 2);
          orbitalStars.rotation.y += 1.4;
          name = SECTORS[sectorIndex].name;
        }
        bannerEl.textContent = `FOLDSPACE COMPLETE · ${name}`;
        bannerEl.classList.add("show");
        bannerTimer = 4.2;
      }

      // Subtle harmonic rumble on camera
      if (warpFactor > 0.05) {
        camera.position.x += Math.sin(elapsed * 44) * warpFactor * 0.09;
        camera.position.y += Math.cos(elapsed * 53) * warpFactor * 0.07;
      }
    } else {
      flashEl.style.opacity = "0";
    }

    if (bannerTimer > 0) {
      bannerTimer = Math.max(0, bannerTimer - delta);
      if (bannerTimer === 0) bannerEl.classList.remove("show");
    }
    return warpFactor;
  }

  // `routes` are destinations beyond Arrakis, each { label, name, arrive, prepare }.
  // `overseas` means the player is on another world: only the fold and its menu run here.
  function update(delta, { piloting = false, isLighter = false, landed = false, interact = false, locked = false, routes, overseas = false, zone: abroad = "" } = {}) {
    const offer = (list) => list.map((route) => ({ label: route.label, go: () => triggerFoldspace(route) }));
    if (overseas) {
      advanceFold(delta);
      const pressed = interact && !interactWasDown;
      interactWasDown = interact;
      orbitalStars.visible = planetMesh.visible = haloMesh.visible = heighliner.group.visible = false;
      navPromptEl.classList.remove("show");
      beaconEl.style.display = "none";
      foldMenu.offer(routes && foldTimer <= 0 ? offer(routes) : null, pressed && locked);
      orbitalHud.classList.toggle("show", isLighter);
      if (isLighter) orbitalHud.innerHTML = `ALT ${Math.max(0, Math.round(player.position.y))}m<div class="orb-sub">${abroad}</div>`;
      lastCamFar = lastCamNear = -1; // this world's view is put back on return
      return;
    }
    const camY = camera.position.y;
    spaceFactor = smoothstep(500, 1150, camY); // clear of the Shield Wall and the ornithopters' ceiling

    // 1. Seamless sky, fog, starfield & camera clip-plane transition
    if (spaceFactor > 0.001) {
      const midBlend = smoothstep(0.0, 0.55, spaceFactor);
      const deepBlend = smoothstep(0.35, 1.0, spaceFactor);

      tempColor.copy(scene.background).lerp(STRATO_INDIGO, midBlend).lerp(SPACE_BLACK, deepBlend);
      scene.background.copy(tempColor);
      skyDome.mat.uniforms.uTopColor.value.copy(tempColor);

      tempColor.copy(scene.fog.color).lerp(STRATO_HORIZON, midBlend).lerp(SPACE_BLACK, deepBlend);
      scene.fog.color.copy(tempColor);
      skyDome.mat.uniforms.uHorizonColor.value.copy(tempColor);

      // Push desert fog out into infinity so orbit & Heighliner are razor-sharp
      scene.fog.near = THREE.MathUtils.lerp(baseFog.near, 1800, spaceFactor);
      scene.fog.far = THREE.MathUtils.lerp(baseFog.far, 22000, spaceFactor);

      // Crisp stars even during Arrakis daytime once above the atmosphere
      stars.material.opacity = Math.max(stars.material.opacity, smoothstep(0.15, 0.72, spaceFactor) * 0.96);
      orbitalStars.visible = true;
      orbitalStars.position.copy(camera.position);
      orbitalStarMat.opacity = smoothstep(0.22, 0.80, spaceFactor) * 0.95;

      // Update atmosphere uniforms so shaded meshes drop desert haze in space
      atmosphere.update({
        sunDir: skyDome.mat.uniforms.uSunDir.value,
        sunColor: skyDome.mat.uniforms.uSunColor.value,
        sunIntensity: skyDome.mat.uniforms.uSunIntensity.value,
        fogColor: scene.fog.color,
        skyColor: scene.background,
      });
    } else {
      orbitalStars.visible = false;
      scene.fog.near = baseFog.near;
      scene.fog.far = baseFog.far;
    }

    // Smooth camera far/near plane extension (zero ground z-fighting)
    const targetFar = spaceFactor > 0.05 ? THREE.MathUtils.lerp(2600, 14000, smoothstep(0.05, 0.6, spaceFactor)) : 2600;
    const targetNear = spaceFactor > 0.25 ? THREE.MathUtils.lerp(0.1, 0.45, smoothstep(0.25, 0.75, spaceFactor)) : 0.1;
    if (Math.abs(targetFar - lastCamFar) > 10 || Math.abs(targetNear - lastCamNear) > 0.01) {
      camera.far = targetFar;
      camera.near = targetNear;
      camera.updateProjectionMatrix();
      lastCamFar = targetFar;
      lastCamNear = targetNear;
    }

    // 2. Curved Arrakis globe & flat terrain handoff
    const planetOpacity = smoothstep(0.06, 0.55, spaceFactor);
    planetMesh.visible = planetOpacity > 0.01;
    haloMesh.visible = planetOpacity > 0.01;
    if (planetMesh.visible) {
      planetUniforms.uOpacity.value = planetOpacity;
      planetUniforms.uSunDir.value.copy(skyDome.mat.uniforms.uSunDir.value);
      haloUniforms.uOpacity.value = planetOpacity;
      haloUniforms.uSunDir.value.copy(skyDome.mat.uniforms.uSunDir.value);
    }
    const surfaceVis = spaceFactor < 0.74;
    setTerrainVisible?.(surfaceVis);
    if (surfaceGroup) surfaceGroup.visible = surfaceVis;
    if (blowingSand?.group) {
      blowingSand.group.visible = spaceFactor < 0.35;
    }

    // 3. Foldspace jump animation
    const warpFactor = advanceFold(delta);

    // 4. Heighliner visibility & interior animation
    const distToHeighliner = camera.position.distanceTo(heighliner.group.position);
    updateShipVisibility(distToHeighliner);
    const nearFactor = 1.0 - smoothstep(520, 1100, distToHeighliner);
    if (heighliner.group.visible) {
      heighliner.update(delta, { cameraPos: camera.position, warpFactor, nearFactor });
    }

    // 5. Navigator Sanctum interaction (press E on foot in front of tank)
    const pressed = interact && !interactWasDown;
    interactWasDown = interact;
    guildPeaceNoticeTimer = Math.max(0, guildPeaceNoticeTimer - delta);

    const navPos = heighlinerConfig.navigatorPos;
    const navDist = Math.hypot(
      player.position.x - navPos.x,
      player.position.y - navPos.y,
      player.position.z - navPos.z
    );
    const nearNavigator = !piloting && navDist < 24 && foldTimer <= 0;

    const inBay = routes?.length && isLighter && !landed && inGuildBay(
      player.position.x - heighlinerConfig.x, player.position.z - heighlinerConfig.z, player.position.y);
    navPromptEl.classList.toggle("show", guildPeaceNoticeTimer > 0);
    if (guildPeaceNoticeTimer > 0) navPromptEl.textContent = "GUILD PEACE — WEAPONS SEALED ABOARD HEIGHLINER";
    // Other sectors of Arrakis first, then other worlds.
    const choices = (nearNavigator || inBay) && foldTimer <= 0 && guildPeaceNoticeTimer <= 0 ? [
      ...SECTORS.map((sector, index) => ({ label: sector.name, go: () => triggerFoldspace(index) }))
        .filter((_, index) => index !== sectorIndex),
      ...offer(routes ?? []),
    ] : null;
    foldMenu.offer(choices, pressed && locked);

    // 6. Orbital Telemetry HUD & Heighliner Waypoint Beacon
    const showHud = isLighter || camY > 500;
    orbitalHud.classList.toggle("show", showHud);
    if (showHud) {
      const inHeighliner = isGuildPeaceActive();
      const zone = inHeighliner
        ? "GUILD HEIGHLINER · PEACE"
        : (camY > 900 ? "LOW ORBIT" : (camY > 500 ? "STRATOSPHERE" : "ARRAKIS SURFACE"));
      orbitalHud.innerHTML = `ALT ${Math.max(0, Math.round(player.position.y))}m · ${zone}<div class="orb-sub">${SECTORS[sectorIndex].name}</div>`;
    }

    // Waypoint diamond pointing to the Heighliner bay mouth when piloting Lighter above 150m
    const showBeacon = isLighter && player.position.y > 150 && !isGuildPeaceActive();
    if (showBeacon) {
      projVec.copy(beaconTarget).project(camera);
      const inFront = projVec.z < 1.0;
      let sx = (projVec.x * 0.5 + 0.5) * window.innerWidth;
      let sy = (-projVec.y * 0.5 + 0.5) * window.innerHeight;
      if (!inFront) {
        sx = window.innerWidth - sx;
        sy = window.innerHeight - sy;
      }
      sx = THREE.MathUtils.clamp(sx, 48, window.innerWidth - 48);
      sy = THREE.MathUtils.clamp(sy, 56, window.innerHeight - 56);
      beaconEl.style.display = "flex";
      beaconEl.style.left = `${sx.toFixed(1)}px`;
      beaconEl.style.top = `${sy.toFixed(1)}px`;
      const d = Math.round(player.position.distanceTo(beaconTarget));
      beaconLabel.textContent = `GUILD HEIGHLINER · ${d}m`;
    } else {
      beaconEl.style.display = "none";
    }
  }

  return {
    get spaceFactor() { return spaceFactor; },
    get sectorName() { return SECTORS[sectorIndex].name; },
    heighliner,
    planetMesh,
    haloMesh,
    isGuildPeaceActive,
    notifyGuildPeace,
    triggerFoldspace,
    update,
  };
}
