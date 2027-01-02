import * as THREE from "three";

export function createCamera(config) {
  const camera = new THREE.PerspectiveCamera(config.cameraFov, window.innerWidth / window.innerHeight, 0.1, 2600);
  camera.rotation.order = "YXZ";
  camera.rotation.x = config.cameraPitchDown;
  return { camera, baseFov: camera.fov };
}

export function sizeRenderer(renderer) {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
}

export function createViewportResize({ camera, renderer, baseFov, dustFX, blowingSand, getPostFX }) {
  function resizeParticles() {
    dustFX.setViewport(window.innerHeight, baseFov);
    blowingSand.setViewport(window.innerHeight, baseFov);
  }
  resizeParticles();
  return function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    sizeRenderer(renderer);
    getPostFX()?.setSize();
    resizeParticles();
  };
}
