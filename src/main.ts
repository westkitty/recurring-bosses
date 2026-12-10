import * as THREE from 'three';
import { FixedClock } from './clock';
const canvas = document.querySelector<HTMLCanvasElement>('#world')!;
try {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  renderer.setClearColor(0x080c14);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, .1, 300);
  camera.position.set(8, 5, 10); camera.lookAt(0, 1, 0);
  scene.add(new THREE.HemisphereLight(0xc9e7ff, 0x15121c, 3));
  const stone = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.2, .5, 48), new THREE.MeshStandardMaterial({ color: 0x283441, metalness: .75, roughness: .24 }));
  scene.add(stone);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.4, .025, 8, 64), new THREE.MeshBasicMaterial({ color: 0xe5c48b }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = .28; scene.add(ring);
  const clock = new FixedClock(); let previous = 0;
  renderer.setAnimationLoop(ms => { clock.advance((ms - previous) / 1000, () => {}); previous = ms; renderer.render(scene, camera); });
  window.addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
} catch (error) {
  document.querySelector('#status')!.textContent = 'WebGL2 is unavailable. Enable hardware acceleration and reload.';
  console.error(error);
}
