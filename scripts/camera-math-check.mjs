/** Synthetic CPU geometry checks. No browser, WebGL, or performance claim. */
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import * as THREE from 'three';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const evidencePath = path.join(root, 'docs/evidence/phase6-camera-geometry.json');
const evidence = {
  phase: 6, startedAt: new Date().toISOString(), passed: false,
  evidenceLevel: 'Synthetic CPU geometry checks against actual exported view code; no browser, player-input, or performance claim.',
  method: 'Vite SSR loads GameView and the shared layout. The pure column helper is tested directly. A prototype-only GameView supplies a real Three.js perspective camera and vector fields to exercise the camera calculation without constructing a WebGL renderer.',
  checks: [],
};
const server = await createServer({ root, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false } });
const check = (label, action, details) => { action(); evidence.checks.push({ label, passed: true, ...(details === undefined ? {} : { details }) }); };
try {
  const { GameView, hallCameraFraction } = await server.ssrLoadModule('/src/view.ts');
  const { REALM_LAYOUT, makeRealm } = await server.ssrLoadModule('/src/realm.ts');
  const { makeWorld } = await server.ssrLoadModule('/src/combat.ts');
  const { freshBuild } = await server.ssrLoadModule('/src/data.ts');
  // The follow-camera calculation reads viewport width. This supplies only a Node test fixture.
  globalThis.innerWidth = 1280;
  check('Central aisle camera segment is clear', () => assert.equal(hallCameraFraction({ x: 0, y: 1.25, z: 24 }, { x: 0, y: 4, z: 32 }), 1));
  for (const column of REALM_LAYOUT.columns) {
    const sign = Math.sign(column.position.x);
    const from = { x: column.position.x - sign * 4, y: 1.25, z: column.position.z };
    const to = { x: column.position.x + sign * 4, y: 5, z: column.position.z };
    check(column.id + ': crossing segment stops before the clearance cylinder', () => {
      const fraction = hallCameraFraction(from, to);
      assert(fraction > 0 && fraction < 1);
      const x = from.x + (to.x - from.x) * fraction;
      assert(Math.hypot(x - column.position.x, from.z - column.position.z) > column.radius + .28);
    });
    check(column.id + ': segment above the column remains clear', () => assert.equal(hallCameraFraction({ ...from, y: 20 }, { ...to, y: 20 }), 1));
  }
  for (const pedestal of REALM_LAYOUT.pedestals) {
    check('Podium ' + pedestal.slot + ' does not shorten the camera', () => assert.equal(hallCameraFraction(
      { x: pedestal.position.x - 2, y: 1.25, z: pedestal.position.z },
      { x: pedestal.position.x + 2, y: 4, z: pedestal.position.z }
    ), 1));
  }
  const view = Object.create(GameView.prototype);
  Object.assign(view, { camera: new THREE.PerspectiveCamera(49, 16 / 9, .12, 420), target: new THREE.Vector3(), desired: new THREE.Vector3(), cameraTarget: new THREE.Vector3(), inspectionSize: new THREE.Vector3(), lastMode: 'realm', cameraObstructed: false });
  check('Final smoothed Hall camera ray is clear and the supplied world is unchanged', () => {
    const world = makeRealm(freshBuild(), { x: 12, z: -14 }), before = JSON.stringify(world);
    view.camera.position.set(24, 5, -14);
    view.updateCamera(world, { mode: 'realm', lockOn: false, reducedMotion: false, cameraYaw: Math.PI / 2, cameraPitch: .26 }, 0, 1 / 60);
    assert(view.cameraObstructed); assert.equal(hallCameraFraction(view.cameraTarget, view.camera.position), 1);
    assert.equal(JSON.stringify(world), before);
  });
  for (const aspect of [16 / 9, 360 / 780]) for (const positions of [[[0, 6], [0, -5]], [[-10, -8], [9, 11]], [[-1, 0], [1, 0]]]) for (const reducedMotion of [false, true]) {
    check('Replay fits both actors, freezes with its clock, and preserves the source world', () => {
      const world = makeWorld('exhibition', freshBuild(), freshBuild()); world.time = 12.3;
      positions.forEach((position, index) => { world.actors[index].pos = { x: position[0], z: position[1] }; });
      const before = JSON.stringify(world);
      view.camera.aspect = aspect; view.camera.updateProjectionMatrix();
      const state = { mode: 'replay', lockOn: true, reducedMotion, cameraYaw: 0, cameraPitch: .36 };
      view.updateCamera(world, state, 999, 1 / 60); view.camera.updateMatrixWorld(true);
      const first = view.camera.position.clone();
      view.updateCamera(world, state, 2000, 1 / 30);
      assert(view.camera.position.equals(first));
      for (const actor of world.actors) for (const dx of [-2.1, 2.1]) for (const dz of [-2.1, 2.1]) for (const y of [-.4, 2.6]) {
        const point = new THREE.Vector3(actor.pos.x + dx, y, actor.pos.z + dz).project(view.camera);
        assert(Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1 && point.z < 1, JSON.stringify({ aspect, positions, point }));
      }
      assert.equal(JSON.stringify(world), before);
    }, { aspect, positions, reducedMotion });
  }
  evidence.passed = true;
} catch (error) {
  evidence.failure = String(error); process.exitCode = 1;
} finally {
  await server.close(); evidence.finishedAt = new Date().toISOString();
  await fs.mkdir(path.dirname(evidencePath), { recursive: true });
  await fs.writeFile(evidencePath, JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify({ passed: evidence.passed, checks: evidence.checks.length, failure: evidence.failure, evidencePath }));
}
