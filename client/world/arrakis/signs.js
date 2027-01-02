// Billboard labels and warning signs.
import * as THREE from "three";
import { CONFIG } from "../../config.js";
import { sampleGroundHeight } from "./terrain.js";

let scene;

export function configureSigns(dependencies) {
  ({ scene } = dependencies);
}

export function createMesaWeaponSign() {
  const sign = createHintLabel(["WEAPONS", "1 KNIFE   2 DARTS   3 LASGUN   4 RIFLE   5 ROCKETS"], "#ffe2a8", 11.5, 2.1);
  sign.position.set(CONFIG.playerStart.x - 24, sampleGroundHeight(CONFIG.playerStart.x - 24, CONFIG.playerStart.z + 10) + 6.2, CONFIG.playerStart.z + 10);
  scene.add(sign);
  return sign;
}

export function createHoltzmanWarningSign() {
  const sign = createHintLabel(["LASGUN + SHIELD", "ATOMIC RISK"], "#ffd0a0", 6.8, 2.0);
  sign.position.set(CONFIG.playerStart.x - 24, sampleGroundHeight(CONFIG.playerStart.x - 24, CONFIG.playerStart.z - 6) + 5.7, CONFIG.playerStart.z - 6);
  scene.add(sign);
  return sign;
}

export function createWormWarningSign() {
  const sign = createHintLabel(["TOO MUCH NOISE", "BRINGS THE WORM"], "#ffd58e", 7.2, 2.0);
  sign.position.set(CONFIG.playerStart.x - 18, sampleGroundHeight(CONFIG.playerStart.x - 18, CONFIG.playerStart.z + 18) + 5.9, CONFIG.playerStart.z + 18);
  scene.add(sign);
  return sign;
}

export function createSpiceCarrySign() {
  const sign = createHintLabel(["GLOWING PACK", "= CARRIES SPICE", "SPICE DROPS ON DEATH"], "#ffe59a", 7.9, 2.35);
  sign.position.set(CONFIG.playerStart.x - 10, sampleGroundHeight(CONFIG.playerStart.x - 10, CONFIG.playerStart.z - 22) + 5.6, CONFIG.playerStart.z - 22);
  scene.add(sign);
  return sign;
}

export function createBankLabel(color = "#ffd07a") {
  const title = arguments[1] ?? "SIETCH BANK";
  const subtitle = arguments[2] ?? "DEPOSIT SPICE (E)";
  const footer = arguments[3] ?? "DEPOSITING RESTORES HEALTH + DARTS";
  const canvas = document.createElement("canvas");
  canvas.width = 760;
  canvas.height = 240;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(18, 12, 6, 0.66)";
  ctx.fillRect(14, 34, canvas.width - 28, canvas.height - 68);
  ctx.strokeStyle = "rgba(255, 210, 140, 0.74)";
  ctx.lineWidth = 5;
  ctx.strokeRect(14, 34, canvas.width - 28, canvas.height - 68);

  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "700 68px Arial";
  ctx.fillText(title, canvas.width * 0.5, canvas.height * 0.36);
  ctx.font = "700 40px Arial";
  ctx.fillText(subtitle, canvas.width * 0.5, canvas.height * 0.62);
  ctx.font = "700 24px Arial";
  ctx.fillText(footer, canvas.width * 0.5, canvas.height * 0.78);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    alphaTest: 0.08,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(8.8, 2.8, 1);
  return sprite;
}

export function createHintLabel(lines, color = "#ffe0a2", width = 7.8, height = 2.25) {
  const canvas = document.createElement("canvas");
  canvas.width = 700;
  canvas.height = 250;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(18, 12, 6, 0.64)";
  ctx.fillRect(14, 28, canvas.width - 28, canvas.height - 56);
  ctx.strokeStyle = "rgba(255, 210, 140, 0.66)";
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 28, canvas.width - 28, canvas.height - 56);
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const safeLines = Array.isArray(lines) ? lines.slice(0, 3) : [String(lines || "")];
  const top = safeLines.length === 1 ? 125 : safeLines.length === 2 ? 90 : 62;
  safeLines.forEach((line, index) => {
    ctx.font = index === 0 ? "700 42px Arial" : "700 28px Arial";
    ctx.fillText(line, canvas.width * 0.5, top + (index * 58));
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    alphaTest: 0.08,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(width, height, 1);
  return sprite;
}

