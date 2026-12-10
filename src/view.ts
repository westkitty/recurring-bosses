import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Actor, Champion, Quality, ViewState, World } from './types';
import { STYLES, abilityById, buildStyle, weaponById } from './data';
import { angleDelta, dist, lineOfSight, makeActor } from './combat';
import { HALL_PAGE_SIZE, REALM_LAYOUT, realmPage } from './realm';

const GOLD = 0xc39b60;
const DARK_STONE = 0x15232f;
const PALE = 0xb9d6df;
const CYAN = 0x6ce4f0;
const TAU = Math.PI * 2;
const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = THREE.MathUtils.clamp;
const ENEMY_TINTS = { edge: 0xd7a17e, bulwark: 0xb69e86, distance: 0x9cc2b9, conduit: 0xa9a2d8 };
const QUALITY_PROFILES = {
  low: { pixelRatio: 1, shadowMapSize: 0, effectLimit: 20, stars: false },
  medium: { pixelRatio: 1.5, shadowMapSize: 1024, effectLimit: 32, stars: true },
  high: { pixelRatio: 2, shadowMapSize: 2048, effectLimit: 48, stars: true }
} as const;

type CameraPoint = Readonly<{ x: number; y: number; z: number }>;

/** Fraction of a camera segment before the first tall Hall column; low podiums are intentionally absent. */
export function hallCameraFraction(from: CameraPoint, to: CameraPoint): number {
  const vx = to.x - from.x, vy = to.y - from.y, vz = to.z - from.z, horizontal = vx * vx + vz * vz;
  if (horizontal < 1e-10) return 1;
  const length = Math.hypot(vx, vy, vz); let fraction = 1;
  for (const column of REALM_LAYOUT.columns) {
    const dx = from.x - column.position.x, dz = from.z - column.position.z, radius = column.radius + .28;
    const b = 2 * (dx * vx + dz * vz), c = dx * dx + dz * dz - radius * radius;
    const discriminant = b * b - 4 * horizontal * c;
    if (discriminant < 0) continue;
    const root = Math.sqrt(discriminant);
    let enter = Math.max(0, (-b - root) / (2 * horizontal)), leave = Math.min(1, (-b + root) / (2 * horizontal));
    if (Math.abs(vy) < 1e-10) { if (from.y < 0 || from.y > 18.35) continue; }
    else { const floor = -from.y / vy, roof = (18.35 - from.y) / vy; enter = Math.max(enter, Math.min(floor, roof)); leave = Math.min(leave, Math.max(floor, roof)); }
    if (enter > leave || leave < 0 || enter > fraction) continue;
    fraction = Math.max(0, enter - .08 / Math.max(.001, length));
  }
  return fraction;
}

type ArchiveBatch = { mesh: THREE.InstancedMesh; matrices: THREE.Matrix4[]; ids: string[] };
type ArchiveStats = { page: number; pageCount: number; total: number; capacity: number; visibleChampions: number; visibleIds: string[]; batches: number; labels: number; labelTextures: number; rebuilds: number; constructionChampionId: string | null; constructionProgress: number; demonstrationAbility: string | null };

type Rig = {
  root: THREE.Group; torso: THREE.Group; head: THREE.Group;
  leftArm: THREE.Group; rightArm: THREE.Group; leftLeg: THREE.Group; rightLeg: THREE.Group;
  cloak: THREE.Mesh; weapon: THREE.Group; offhand: THREE.Group | null; shield: THREE.Group; glow: THREE.Mesh;
  telegraph: THREE.Mesh; telegraphPath: THREE.Mesh; warning: THREE.Mesh; ring: THREE.Mesh;
  statuses: Record<string, THREE.Mesh | THREE.InstancedMesh>;
  emitters: THREE.Mesh[]; secondary?: THREE.Group;
  basePose: Array<{ object: THREE.Object3D; position: THREE.Vector3; rotation: THREE.Euler; scale: THREE.Vector3; visible: boolean }>;
  key: string; phase: number;
};

/** Presentation only. Game state has no dependencies on Three.js objects. */
export class GameView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(49, 1, .12, 420);
  private readonly geometry = new Map<string, THREE.BufferGeometry>();
  private readonly materials = new Map<string, THREE.Material>();
  private readonly textures = new Set<THREE.Texture>();
  private readonly arena = new THREE.Group();
  private readonly architecture = new THREE.Group();
  private readonly obstacleGroup = new THREE.Group();
  private readonly realm = new THREE.Group();
  private readonly archive = new THREE.Group();
  private readonly arenaBeacons: THREE.Object3D[] = [];
  private readonly hallMachines: THREE.Object3D[] = [];
  private readonly forge = new THREE.Group();
  private readonly forgeRings: THREE.Mesh[] = [];
  private forgeScan!: THREE.Mesh;
  private forgeShards!: THREE.InstancedMesh;
  private demonstrationRing!: THREE.Mesh;
  private demonstrationBeam!: THREE.Mesh;
  private demonstrationParticles!: THREE.InstancedMesh;
  private demonstrationAbility: string | null = null;
  private readonly archiveBatches: ArchiveBatch[] = [];
  private readonly archiveModelBounds = new Map<string, THREE.Box3>();
  private readonly archiveLabelGeometry: THREE.BufferGeometry[] = [];
  private archiveLabelMaterial: THREE.Material | null = null;
  private archiveLabelTexture: THREE.Texture | null = null;
  private archivePage = realmPage([], 0);
  private archiveSignature = '';
  private archiveRebuilds = 0;
  private archiveHiddenId: string | null = null;
  private constructionProgress = 0;
  private readonly hiddenInstance = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly ornaments: THREE.Object3D[] = [];
  private readonly rigs: Rig[] = [];
  private readonly effectPool: THREE.Mesh[] = [];
  private readonly projectiles: THREE.InstancedMesh;
  private readonly trails: THREE.InstancedMesh;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly stars: THREE.Points;
  private readonly target = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly matrix = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private readonly cameraTarget = new THREE.Vector3(0, 1, 0);
  private readonly inspectionBounds = new THREE.Box3();
  private readonly inspectionObjectBounds = new THREE.Box3();
  private readonly inspectionSize = new THREE.Vector3();
  private readonly viewportSize = new THREE.Vector2();
  private readonly environment: THREE.WebGLRenderTarget;
  private quality: Quality = 'medium';
  private obstacleKey = '';
  private lastMode = '';
  private cameraObstructed = false;
  private disposed = false;
  private readonly onResize = () => this.resize();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x071019);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.fog = new THREE.FogExp2(0x0d1b28, .0095);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.environment = pmrem.fromScene(room, .04);
    room.dispose(); pmrem.dispose();
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = .5;

    this.scene.add(new THREE.HemisphereLight(0xa6c7df, 0x09121e, 1.65));
    this.keyLight = new THREE.DirectionalLight(0xffdfb0, 3.6);
    this.keyLight.position.set(-12, 28, 8);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.left = -22;
    this.keyLight.shadow.camera.right = 22;
    this.keyLight.shadow.camera.top = 22;
    this.keyLight.shadow.camera.bottom = -22;
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 65;
    this.keyLight.shadow.normalBias = .035;
    this.keyLight.shadow.bias = -.00015;
    this.scene.add(this.keyLight);
    const rim = new THREE.DirectionalLight(0x67b6d3, 2.7);
    rim.position.set(8, 16, -22); this.scene.add(rim);
    const floorLight = new THREE.PointLight(0x70cfeb, 20, 32, 2);
    floorLight.position.set(0, 5, -9); this.scene.add(floorLight);

    this.scene.add(this.arena, this.architecture, this.obstacleGroup, this.realm, this.archive, this.forge);
    this.realm.visible = this.archive.visible = false;
    this.buildArena(); this.buildArchitecture(); this.buildRealm(); this.buildForge();
    this.stars = this.buildStars(); this.scene.add(this.stars);
    const projectileMat = this.basic('projectiles', 0xffffff);
    this.projectiles = new THREE.InstancedMesh(this.geo('orb', () => new THREE.IcosahedronGeometry(1, 1)), projectileMat, 96);
    this.projectiles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.projectiles.frustumCulled = false; this.projectiles.count = 0;
    this.trails = new THREE.InstancedMesh(this.geo('trail', () => new THREE.BoxGeometry(1, 1, 1)), this.basic('trails', 0xffffff, .48), 96);
    this.trails.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.trails.frustumCulled = false; this.trails.count = 0;
    this.scene.add(this.projectiles, this.trails);
    for (let i = 0; i < 48; i++) {
      const material = new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
      this.materials.set('effect-' + i, material);
      const mesh = new THREE.Mesh(this.geo('fx-ring', () => new THREE.RingGeometry(.88, 1, 48)), material);
      mesh.rotation.x = -Math.PI / 2; mesh.visible = false;
      this.effectPool.push(mesh); this.scene.add(mesh);
    }
    this.camera.position.set(11, 8, 18);
    this.setQuality('medium');
    window.addEventListener('resize', this.onResize);
  }

  private geo(key: string, create: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let geometry = this.geometry.get(key);
    if (!geometry) { geometry = create(); this.geometry.set(key, geometry); }
    return geometry;
  }

  private metal(key: string, color: number, metalness = .65, roughness = .35): THREE.MeshStandardMaterial {
    let material = this.materials.get(key) as THREE.MeshStandardMaterial | undefined;
    if (!material) { material = new THREE.MeshStandardMaterial({ color, metalness, roughness }); this.materials.set(key, material); }
    return material;
  }

  private basic(key: string, color: number, opacity = 1): THREE.MeshBasicMaterial {
    let material = this.materials.get(key) as THREE.MeshBasicMaterial | undefined;
    if (!material) {
      material = new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity === 1 });
      this.materials.set(key, material);
    }
    return material;
  }

  private mesh(geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
  }

  private box(parent: THREE.Object3D, material: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Mesh {
    const m = this.mesh(this.geo('box', () => new THREE.BoxGeometry(1, 1, 1)), material, parent, x, y, z);
    m.scale.set(sx, sy, sz); return m;
  }

  private cylinder(parent: THREE.Object3D, material: THREE.Material, x: number, y: number, z: number, radius: number, height: number, top = 1, segments = 32): THREE.Mesh {
    const m = this.mesh(this.geo('cylinder-' + top + '-' + segments, () => new THREE.CylinderGeometry(top, 1, 1, segments)), material, parent, x, y, z);
    m.scale.set(radius, height, radius); return m;
  }

  private ring(parent: THREE.Object3D, radius: number, thickness: number, material: THREE.Material, y: number, vertical = false): THREE.Mesh {
    const m = this.mesh(this.geo('torus-' + radius + '-' + thickness, () => new THREE.TorusGeometry(radius, thickness, 6, radius > 12 ? 128 : 72)), material, parent, 0, y, 0);
    if (!vertical) m.rotation.x = Math.PI / 2;
    return m;
  }

  private buildArena(): void {
    const basalt = this.metal('basalt', DARK_STONE, .48, .44);
    const trim = this.metal('gold', GOLD, .85, .26);
    const paleStone = this.metal('pale-stone', 0x465a6a, .38, .52);
    this.cylinder(this.arena, basalt, 0, -.42, 0, 14, .8);
    this.cylinder(this.arena, paleStone, 0, -.95, 0, 14.65, .3);
    this.cylinder(this.arena, basalt, 0, -1.35, 0, 15.1, .5, .99);
    this.ring(this.arena, 14, .075, trim, .025);
    this.ring(this.arena, 13.55, .025, this.basic('rim-light', 0xd9c189), .018);
    this.ring(this.arena, 11.7, .018, trim, .018);
    this.ring(this.arena, 6.1, .018, trim, .022);
    this.ring(this.arena, 2.1, .012, trim, .022);
    const inner = this.mesh(this.geo('floor-sigil', () => new THREE.CircleGeometry(13.5, 96)), this.floorMaterial(), this.arena, 0, .012, 0);
    inner.rotation.x = -Math.PI / 2; inner.castShadow = false;
    const radialGeometry = this.geo('inlay-line', () => new THREE.BoxGeometry(.035, .018, 1));
    const inlay = new THREE.InstancedMesh(radialGeometry, trim, 24);
    for (let i = 0; i < 24; i++) {
      const a = i * TAU / 24;
      this.matrix.position.set(Math.sin(a) * 12.6, .023, Math.cos(a) * 12.6);
      this.matrix.rotation.set(0, a, 0); this.matrix.scale.set(1, 1, i % 3 ? 1.35 : 2.3); this.matrix.updateMatrix();
      inlay.setMatrixAt(i, this.matrix.matrix);
    }
    this.arena.add(inlay);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * Math.PI / 2;
      const p = new THREE.Group(); p.position.set(Math.sin(a) * 14.6, 0, Math.cos(a) * 14.6); p.rotation.y = a;
      this.box(p, basalt, 0, 1.15, 0, 1.2, 2.3, 1.1);
      this.box(p, trim, 0, 2.3, 0, 1.35, .1, 1.2);
      this.mesh(this.geo('beacon', () => new THREE.OctahedronGeometry(.32)), this.basic('beacon-light', CYAN), p, 0, 2.85, 0);
      this.ring(p, .5, .018, trim, 2.85, true);
      this.arena.add(p);
      this.arenaBeacons.push(p);
    }
  }

  private floorMaterial(): THREE.MeshStandardMaterial {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1024;
    const c = canvas.getContext('2d')!;
    c.clearRect(0, 0, 1024, 1024); c.translate(512, 512);
    c.strokeStyle = '#b6ab90'; c.lineWidth = 1;
    for (let i = 0; i < 48; i++) {
      c.save(); c.rotate(i * TAU / 48);
      c.beginPath(); c.moveTo(0, 305); c.lineTo(0, 455); c.stroke();
      if (i % 4 === 0) { c.beginPath(); c.moveTo(-6, 377); c.lineTo(0, 367); c.lineTo(6, 377); c.lineTo(0, 390); c.closePath(); c.stroke(); }
      c.restore();
    }
    for (const r of [74, 88, 225, 228, 300, 453, 468, 489]) { c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke(); }
    c.font = '12px Georgia'; c.fillStyle = '#d0b883'; c.textAlign = 'center';
    for (let i = 0; i < 12; i++) {
      c.save(); c.rotate(i * TAU / 12); c.translate(0, -478); c.fillText(['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'][i], 0, 0); c.restore();
    }
    c.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      c.save(); c.rotate(i * TAU / 8); c.beginPath(); c.moveTo(0, -65); c.lineTo(18, -15); c.lineTo(0, -27); c.lineTo(-18, -15); c.closePath(); c.stroke(); c.restore();
    }
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4; this.textures.add(texture);
    const material = new THREE.MeshStandardMaterial({ map: texture, color: 0xa9b2b5, transparent: true, opacity: .5, depthWrite: false, roughness: .48, metalness: .5 });
    this.materials.set('floor-inscription', material); return material;
  }

  private buildArchitecture(): void {
    const stone = this.metal('architecture', 0x1e2e3d, .32, .57);
    const dark = this.metal('architecture-dark', 0x17232d, .55, .38);
    const gold = this.metal('gold', GOLD, .85, .26);
    const luminous = this.basic('architecture-light', 0x7bd4df);
    const n = 24;
    const pillar = new THREE.InstancedMesh(this.geo('pillar', () => new THREE.CylinderGeometry(.7, 1, 16, 8)), stone, n);
    const base = new THREE.InstancedMesh(this.geo('pillar-base', () => new THREE.BoxGeometry(2.8, .9, 2.8)), dark, n);
    const collar = new THREE.InstancedMesh(this.geo('pillar-collar', () => new THREE.BoxGeometry(1.9, .2, 1.9)), gold, n * 2);
    const light = new THREE.InstancedMesh(this.geo('pillar-light', () => new THREE.BoxGeometry(.065, 9, .07)), luminous, n);
    for (let i = 0; i < n; i++) {
      const a = i * TAU / n;
      const x = Math.sin(a) * 25, z = Math.cos(a) * 25;
      this.matrix.position.set(x, 6.5, z); this.matrix.rotation.set(0, a, 0); this.matrix.scale.set(1, 1, 1); this.matrix.updateMatrix(); pillar.setMatrixAt(i, this.matrix.matrix);
      this.matrix.position.y = -1; this.matrix.updateMatrix(); base.setMatrixAt(i, this.matrix.matrix);
      this.matrix.position.y = .5; this.matrix.updateMatrix(); collar.setMatrixAt(i * 2, this.matrix.matrix);
      this.matrix.position.y = 13.6; this.matrix.updateMatrix(); collar.setMatrixAt(i * 2 + 1, this.matrix.matrix);
      this.matrix.position.set(x - Math.sin(a) * .78, 7, z - Math.cos(a) * .78); this.matrix.updateMatrix(); light.setMatrixAt(i, this.matrix.matrix);
    }
    // Distant columns do not spend shadow map draw calls; the playable figures do.
    this.architecture.add(pillar, base, collar, light);
    this.ring(this.architecture, 25, .6, stone, 14.5);
    this.ring(this.architecture, 25, .07, gold, 15.15);
    const suspended = new THREE.Group(); suspended.position.y = 18.8;
    this.ring(suspended, 22.5, .17, dark, 0);
    this.ring(suspended, 22.5, .025, luminous, -.22);
    this.ring(suspended, 20.8, .025, gold, .55);
    this.architecture.add(suspended); this.ornaments.push(suspended);
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8;
      const bracket = new THREE.Group(); bracket.position.set(Math.sin(a) * 25, 14.8, Math.cos(a) * 25); bracket.rotation.y = a;
      this.box(bracket, gold, 0, 1.4, -1.5, .2, 2.8, .3);
      const diagonal = this.box(bracket, stone, 0, .8, -1.7, .5, .5, 4.4); diagonal.rotation.x = -.5;
      this.architecture.add(bracket);
    }
    // A procession stair and a single monumental horizon establish the realm's axis.
    for (let i = 0; i < 5; i++) this.box(this.architecture, stone, 0, -.8 - i * .3, -16 - i * 1.6, 7 + i * .4, .45, 2);
    this.box(this.architecture, dark, 0, -2.1, -32, 8.6, 1, 16);
    const sanctuary = new THREE.Group(); sanctuary.position.set(0, -2, -47);
    for (const x of [-12, -9, 9, 12]) {
      this.box(sanctuary, stone, x, 17, 0, 2, 34, 3);
      this.box(sanctuary, gold, x, 24, 1.56, .1, 17, .08);
      this.box(sanctuary, stone, x, 34.5, 0, 2.8, 1, 3.8);
    }
    this.box(sanctuary, stone, 0, 33, 0, 26, 2.1, 3);
    this.box(sanctuary, gold, 0, 34.1, .1, 27, .16, 3.4);
    const halo = new THREE.Group(); halo.position.set(0, 20, -.5);
    this.ring(halo, 9.2, .25, gold, 0, true);
    this.ring(halo, 8.5, .055, luminous, 0, true);
    this.ring(halo, 10, .065, dark, 0, true);
    const moon = this.mesh(this.geo('moon', () => new THREE.IcosahedronGeometry(2.6, 2)), this.metal('moon', 0x86b6c2, .75, .18), halo);
    moon.rotation.z = Math.PI / 4;
    const equator = this.ring(halo, 3.6, .025, luminous, 0, true); equator.rotation.y = .75; equator.rotation.z = .45;
    sanctuary.add(halo); this.architecture.add(sanctuary); this.ornaments.push(moon, equator);
    // Repeated distant buttresses create vertical scale with a small fixed draw budget.
    const far = new THREE.InstancedMesh(this.geo('distant-buttress', () => new THREE.BoxGeometry(6, 55, 7)), this.metal('distant-stone', 0x1a2a3a, .15, .8), 12);
    for (let i = 0; i < 12; i++) {
      const a = i * TAU / 12;
      this.matrix.position.set(Math.sin(a) * 83, 10 + (i % 3) * 5, Math.cos(a) * 83);
      this.matrix.rotation.set(0, a, 0); this.matrix.scale.set(1, .6 + (i % 4) * .2, 1); this.matrix.updateMatrix(); far.setMatrixAt(i, this.matrix.matrix);
    }
    this.architecture.add(far);
    const abyss = this.mesh(this.geo('abyss', () => new THREE.PlaneGeometry(800, 800)), this.metal('abyss-material', 0x102437, .7, .3), this.architecture, 0, -10, 0);
    abyss.rotation.x = -Math.PI / 2; abyss.castShadow = false;
  }

  private buildStars(): THREE.Points {
    const positions = new Float32Array(700 * 3); let seed = 2917;
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < 700; i++) {
      const angle = random() * TAU, r = 45 + random() * 190;
      positions[i * 3] = Math.sin(angle) * r; positions[i * 3 + 1] = 13 + random() * 130; positions[i * 3 + 2] = Math.cos(angle) * r;
    }
    const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3)); this.geometry.set('stars', geometry);
    const material = new THREE.PointsMaterial({ color: 0xacc6dc, size: .19, sizeAttenuation: true, transparent: true, opacity: .65, depthWrite: false });
    this.materials.set('stars', material); return new THREE.Points(geometry, material);
  }

  private hallInstances(key: string, geometry: THREE.BufferGeometry, material: THREE.Material, count: number, pose: (index: number, object: THREE.Object3D) => void): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, count); mesh.name = key;
    for (let i = 0; i < count; i++) { this.matrix.position.set(0, 0, 0); this.matrix.rotation.set(0, 0, 0); this.matrix.scale.set(1, 1, 1); pose(i, this.matrix); this.matrix.updateMatrix(); mesh.setMatrixAt(i, this.matrix.matrix); }
    mesh.receiveShadow = true; this.realm.add(mesh); return mesh;
  }

  private buildRealm(): void {
    const stone = this.metal('hall-stone', 0x101d27, .4, .48), slab = this.metal('hall-slab', 0x192a34, .28, .62);
    const pale = this.metal('hall-capital', 0x4c606f, .35, .45), gold = this.metal('gold', GOLD, .85, .26);
    const cyan = this.basic('hall-cyan', 0x73cbd6, .72), dim = this.basic('hall-dim', 0x6c8993, .42);
    this.cylinder(this.realm, stone, 0, -.73, 0, REALM_LAYOUT.radius, 1.4, 1, 96);
    this.ring(this.realm, REALM_LAYOUT.radius - .2, .075, gold, -.005);
    this.ring(this.realm, REALM_LAYOUT.radius - .8, .025, cyan, .005);
    const tiles: Array<{ x: number; z: number }> = [];
    for (let x = -36; x <= 36; x += 6) for (let z = -40; z <= 36; z += 5) if (Math.hypot(x, z) < REALM_LAYOUT.radius - 5 && Math.hypot(x, z) > 15.5) tiles.push({ x, z });
    this.hallInstances('hall-floor-slabs', this.geo('box', () => new THREE.BoxGeometry(1, 1, 1)), slab, tiles.length, (i, o) => { o.position.set(tiles[i].x, -.025, tiles[i].z); o.scale.set(5.94, .022, 4.94); });
    this.hallInstances('hall-processional-inlay', this.geo('box', () => new THREE.BoxGeometry(1, 1, 1)), gold, 4, (i, o) => { o.position.set([-5.6, -3.3, 3.3, 5.6][i], .025, -5); o.scale.set(i % 3 === 0 ? .055 : .025, .012, 77); });
    this.box(this.realm, cyan, 0, .026, -5, .025, .012, 77);
    this.hallInstances('hall-threshold-lines', this.geo('box', () => new THREE.BoxGeometry(1, 1, 1)), gold, 12, (i, o) => { const row = Math.floor(i / 2); o.position.set(0, .027, REALM_LAYOUT.pedestals[row * 2].position.z + (i % 2 ? .14 : -.14)); o.scale.set(28, .012, .025); });
    this.hallInstances('hall-path-stars', this.geo('hall-path-star', () => new THREE.RingGeometry(.13, .2, 4)), cyan, 18, (i, o) => { o.position.set(0, .04, 30 - i * 4.2); o.rotation.x = -Math.PI / 2; o.rotation.z = Math.PI / 4; });

    const columns = REALM_LAYOUT.columns;
    this.hallInstances('hall-column-feet', this.geo('hall-column-foot', () => new THREE.CylinderGeometry(1, 1, 1, 12)), stone, columns.length, (i, o) => { const p = columns[i]; o.position.set(p.position.x, .28, p.position.z); o.scale.set(p.radius, .56, p.radius); });
    this.hallInstances('hall-column-shafts', this.geo('hall-column-shaft', () => new THREE.CylinderGeometry(.62, .78, 1, 10)), pale, columns.length, (i, o) => { const p = columns[i]; o.position.set(p.position.x, 9.05, p.position.z); o.scale.set(1, 17, 1); });
    this.hallInstances('hall-column-collars', this.geo('hall-column-foot', () => new THREE.CylinderGeometry(1, 1, 1, 12)), gold, columns.length * 2, (i, o) => { const p = columns[Math.floor(i / 2)]; o.position.set(p.position.x, i % 2 ? 17.6 : .62, p.position.z); o.scale.set(i % 2 ? 1.22 : 1.02, .13, i % 2 ? 1.22 : 1.02); });
    this.hallInstances('hall-capitals', this.geo('box', () => new THREE.BoxGeometry(1, 1, 1)), stone, columns.length, (i, o) => { const p = columns[i]; o.position.set(p.position.x, 18, p.position.z); o.scale.set(2.8, .65, 2.8); });
    this.hallInstances('hall-column-light', this.geo('box', () => new THREE.BoxGeometry(1, 1, 1)), cyan, columns.length, (i, o) => { const p = columns[i]; o.position.set(p.position.x + (p.position.x < 0 ? .76 : -.76), 9.2, p.position.z); o.scale.set(.035, 13.8, .08); });
    this.hallInstances('hall-transverse-arches', this.geo('box', () => new THREE.BoxGeometry(1, 1, 1)), stone, 6, (i, o) => { o.position.set(0, 18.7, REALM_LAYOUT.pedestals[i * 2].position.z); o.scale.set(34, .8, 1.2); });
    this.hallInstances('hall-arch-gold', this.geo('box', () => new THREE.BoxGeometry(1, 1, 1)), gold, 6, (i, o) => { o.position.set(0, 18.25, REALM_LAYOUT.pedestals[i * 2].position.z); o.scale.set(33, .07, 1.28); });
    this.hallInstances('hall-arch-braces', this.geo('box', () => new THREE.BoxGeometry(1, 1, 1)), pale, columns.length, (i, o) => { const p = columns[i]; o.position.set(p.position.x + (p.position.x < 0 ? 1.7 : -1.7), 16.5, p.position.z); o.rotation.z = p.position.x < 0 ? -.65 : .65; o.scale.set(.5, 4.8, .8); });

    const pedestals = REALM_LAYOUT.pedestals;
    this.hallInstances('hall-pedestal-bases', this.geo('hall-plinth', () => new THREE.CylinderGeometry(1, 1, 1, 12)), stone, pedestals.length, (i, o) => { const p = pedestals[i]; o.position.set(p.position.x, p.height / 2, p.position.z); o.scale.set(p.radius, p.height, p.radius); });
    this.hallInstances('hall-pedestal-tops', this.geo('hall-plinth', () => new THREE.CylinderGeometry(1, 1, 1, 12)), pale, pedestals.length, (i, o) => { const p = pedestals[i]; o.position.set(p.position.x, p.height - .025, p.position.z); o.scale.set(p.radius * .94, .05, p.radius * .94); });
    this.hallInstances('hall-pedestal-bronze', this.geo('hall-plinth-rim', () => new THREE.TorusGeometry(1.31, .025, 4, 48)), gold, pedestals.length, (i, o) => { const p = pedestals[i]; o.position.set(p.position.x, p.height + .016, p.position.z); o.rotation.x = Math.PI / 2; });
    this.hallInstances('hall-pedestal-runes', this.geo('hall-plinth-rune', () => new THREE.RingGeometry(.85, .88, 12)), dim, pedestals.length, (i, o) => { const p = pedestals[i]; o.position.set(p.position.x, p.height + .022, p.position.z); o.rotation.x = -Math.PI / 2; });

    const mechanism = new THREE.Group(); mechanism.position.set(0, 22, -26.5); this.realm.add(mechanism);
    this.ring(mechanism, 12.3, .2, stone, 0); this.ring(mechanism, 12, .035, cyan, -.18); this.ring(mechanism, 10.9, .055, gold, .25);
    const inner = new THREE.Group(); mechanism.add(inner); this.ring(inner, 7.5, .08, gold, 0); this.ring(inner, 6.7, .025, cyan, .16); inner.rotation.z = .16;
    this.hallMachines.push(mechanism, inner);
    this.hallInstances('hall-suspended-vanes', this.geo('box', () => new THREE.BoxGeometry(1, 1, 1)), pale, 16, (i, o) => { const a = i * TAU / 16; o.position.set(Math.sin(a) * 12.3, 23.3, -26.5 + Math.cos(a) * 12.3); o.rotation.y = a; o.scale.set(.18, 2.4, .8); });
    const horizon = new THREE.Group(); horizon.position.set(0, 0, -57); this.realm.add(horizon);
    for (const x of [-14, -10, 10, 14]) { this.box(horizon, stone, x, 18, 0, 2.1, 36, 3); this.box(horizon, gold, x, 22, 1.55, .1, 25, .08); }
    this.box(horizon, stone, 0, 35, 0, 31, 2.4, 3.2); this.box(horizon, gold, 0, 36.3, 0, 32, .1, 3.4);
    const horizonHalo = new THREE.Group(); horizonHalo.position.y = 21; horizon.add(horizonHalo);
    this.ring(horizonHalo, 10, .24, gold, 0, true); this.ring(horizonHalo, 9.2, .06, cyan, 0, true);
    const heart = this.mesh(this.geo('hall-heart', () => new THREE.OctahedronGeometry(2.5)), this.metal('hall-heart', 0xa3c4ce, .86, .2), horizonHalo); heart.rotation.z = Math.PI / 4; this.hallMachines.push(heart);
    this.hallInstances('hall-distant-buttresses', this.geo('box', () => new THREE.BoxGeometry(1, 1, 1)), this.metal('hall-distant', 0x142734, .2, .8), 14, (i, o) => { const a = i * TAU / 14; o.position.set(Math.sin(a) * 67, 17, Math.cos(a) * 67); o.rotation.y = a; o.scale.set(5, 44 + (i % 3) * 8, 6); });

    const labels = document.createElement('canvas'); labels.width = 1024; labels.height = 1024;
    const context = labels.getContext('2d')!; context.textAlign = 'center'; context.textBaseline = 'middle';
    REALM_LAYOUT.stations.forEach((station, index) => {
      context.fillStyle = '#d9c28f'; context.font = '46px Georgia'; context.fillText(station.kind.toUpperCase(), 512, index * 256 + 110);
      context.strokeStyle = '#688f9d'; context.lineWidth = 2; context.beginPath(); context.moveTo(200, index * 256 + 175); context.lineTo(824, index * 256 + 175); context.stroke();
      const marker = new THREE.Group(); marker.position.set(station.position.x, 0, station.position.z); this.realm.add(marker);
      this.ring(marker, 1.55, .022, cyan, .04); this.ring(marker, 1.7, .015, gold, .04);
      const crest = new THREE.Group(); crest.position.y = 1.65; marker.add(crest); this.hallMachines.push(crest);
      if (station.kind === 'armory') { for (const sign of [-1, 1]) { const blade = this.box(crest, cyan, 0, 0, 0, .065, 1.0, .055); blade.rotation.z = sign * .6; } }
      else if (station.kind === 'practice') { this.ring(crest, .5, .025, cyan, 0, true); this.ring(crest, .23, .02, gold, 0, true); }
      else if (station.kind === 'expedition') { this.ring(crest, .68, .025, gold, 0, true); const key = this.mesh(this.geo('station-key', () => new THREE.OctahedronGeometry(.23)), cyan, crest); key.scale.y = 1.5; }
      else { for (let i = -1; i <= 1; i++) this.box(crest, cyan, i * .23, i ? -.07 : .07, 0, .1, i ? .48 : .76, .055); }
    });
    const labelTexture = new THREE.CanvasTexture(labels); labelTexture.colorSpace = THREE.SRGBColorSpace; this.textures.add(labelTexture);
    const labelMaterial = new THREE.MeshBasicMaterial({ map: labelTexture, transparent: true, depthWrite: false, toneMapped: false }); this.materials.set('hall-station-labels', labelMaterial);
    REALM_LAYOUT.stations.forEach((station, index) => {
      const geometry = this.geo('hall-station-label-' + index, () => { const g = new THREE.PlaneGeometry(3.8, .95), uv = g.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setY(i, (uv.getY(i) + (3 - index)) / 4); return g; });
      const label = this.mesh(geometry, labelMaterial, this.realm, station.position.x, .055, station.position.z + 2.1); label.rotation.x = -Math.PI / 2;
    });
    this.realm.traverse(object => { if (object instanceof THREE.Mesh) object.castShadow = false; });
  }

  private buildForge(): void {
    const gold = this.basic('forge-gold', 0xe4c484, .72), cyan = this.basic('forge-cyan', 0x79e9ee, .48);
    for (let i = 0; i < 3; i++) { const ring = this.ring(this.forge, 1.7 + i * .42, .022, i % 2 ? gold : cyan, 3.6 + i * .35); this.forgeRings.push(ring); }
    this.forgeScan = this.ring(this.forge, 1.38, .025, cyan, .55);
    this.forgeShards = new THREE.InstancedMesh(this.geo('forge-shard', () => new THREE.OctahedronGeometry(.18)), gold, 8); this.forgeShards.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.forgeShards.frustumCulled = false; this.forge.add(this.forgeShards);
    this.demonstrationRing = this.mesh(this.geo('forge-demonstration-ring', () => new THREE.RingGeometry(.95, 1, 64)), this.basic('forge-demonstration', 0xffffff, .72), this.forge); this.demonstrationRing.rotation.x = -Math.PI / 2;
    this.demonstrationBeam = this.mesh(this.geo('box', () => new THREE.BoxGeometry(1, 1, 1)), this.basic('forge-beam', 0xffffff, .6), this.forge);
    this.demonstrationParticles = new THREE.InstancedMesh(this.geo('orb', () => new THREE.IcosahedronGeometry(1, 1)), this.basic('forge-particles', 0xffffff), 5); this.demonstrationParticles.frustumCulled = false; this.demonstrationParticles.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.forge.add(this.demonstrationParticles);
    this.forge.traverse(object => { if (object instanceof THREE.Mesh) { object.castShadow = false; object.receiveShadow = false; } }); this.forge.visible = false;
  }

  private makeRig(actor: Actor, slot: number): Rig {
    const build = actor.build, enemy = actor.side === 'enemy';
    const style = actor.ai?.style ?? buildStyle(build);
    const tint = enemy ? ENEMY_TINTS[style] : 0xbacbd5;
    const plate = this.metal('plate-' + tint, tint, .8, .29);
    const dark = this.metal('undersuit', 0x101a23, .35, .6);
    const trim = this.metal('gold', GOLD, .85, .26);
    const energy = this.basic(enemy ? 'enemy-energy-' + style : 'player-energy', enemy ? 0xf1af7c : CYAN);
    const heavy = build.armor === 'heavy', light = build.armor === 'light';
    const root = new THREE.Group(); this.scene.add(root);
    const torso = new THREE.Group(); root.add(torso);
    const waist = this.cylinder(torso, dark, 0, .99, 0, .28, .3, .83, 8);
    waist.scale.z *= .72;
    const breast = this.cylinder(torso, plate, 0, 1.4, 0, heavy ? .45 : .36, .58, 1.15, 6); breast.scale.z *= .63;
    this.box(torso, trim, 0, 1.15, .21, .55, .07, .07);
    const sternum = this.box(torso, trim, 0, 1.47, .26, .075, .42, .06); sternum.rotation.z = .03;
    const gem = this.mesh(this.geo('body-gem', () => new THREE.OctahedronGeometry(.075)), energy, torso, 0, 1.52, .305);
    gem.scale.y = 1.4;
    for (const sign of [-1, 1]) {
      const skirt = this.box(torso, plate, sign * .2, .94, .05, .25, .36, .32); skirt.rotation.z = sign * .09;
      this.box(torso, trim, sign * .2, .79, .22, .2, .04, .04);
    }
    const head = new THREE.Group(); head.position.y = 1.84; torso.add(head);
    const helmet = this.mesh(this.geo('helmet', () => new THREE.IcosahedronGeometry(.25, 1)), plate, head); helmet.scale.set(.82, 1.15, .95);
    this.box(head, dark, 0, .02, .215, .34, .075, .045);
    this.box(head, energy, 0, .024, .242, .25, .022, .02);
    const crest = this.box(head, trim, 0, .19, -.02, .055, light ? .22 : .38, .24); crest.rotation.x = -.18;
    if (heavy) for (const sign of [-1, 1]) { const wing = this.box(head, plate, sign * .22, .05, -.04, .12, .34, .18); wing.rotation.z = sign * .25; }
    const arm = (sign: number): THREE.Group => {
      const g = new THREE.Group(); g.position.set(sign * (heavy ? .49 : .41), 1.62, 0); torso.add(g);
      const shoulder = this.mesh(this.geo('shoulder', () => new THREE.IcosahedronGeometry(1, 0)), plate, g, 0, -.03, 0); shoulder.scale.set(heavy ? .31 : .22, .2, .26);
      this.box(g, trim, 0, .08, .06, heavy ? .46 : .32, .055, .32);
      this.cylinder(g, dark, 0, -.29, 0, .095, .4, .95, 8);
      const bracer = this.cylinder(g, plate, 0, -.5, .025, .14, .31, .82, 6); bracer.rotation.x = -.12;
      this.mesh(this.geo('hand', () => new THREE.IcosahedronGeometry(.115, 0)), dark, g, 0, -.72, .06);
      return g;
    };
    const leftArm = arm(-1), rightArm = arm(1);
    const leg = (sign: number): THREE.Group => {
      const g = new THREE.Group(); g.position.set(sign * .19, .94, 0); root.add(g);
      this.cylinder(g, dark, 0, -.2, 0, .12, .4, .9, 8);
      this.box(g, plate, 0, -.18, .07, .25, .3, .23);
      this.mesh(this.geo('knee', () => new THREE.IcosahedronGeometry(.16, 0)), trim, g, 0, -.4, .09);
      this.cylinder(g, plate, 0, -.61, .025, .14, .37, 1.2, 6);
      this.box(g, dark, 0, -.85, .11, .27, .14, .43);
      this.box(g, trim, 0, -.78, .11, .26, .04, .28);
      return g;
    };
    const leftLeg = leg(-1), rightLeg = leg(1);
    const cloakMat = this.metal('cloak-' + (enemy ? style : 'player'), enemy ? 0x49322e : 0x153b49, .1, .9); cloakMat.side = THREE.DoubleSide;
    const cloakGeo = this.geo('cloak', () => {
      const shape = new THREE.Shape(); shape.moveTo(-.34, 0); shape.lineTo(.34, 0); shape.lineTo(.48, -1.2); shape.lineTo(.25, -1.13); shape.lineTo(.08, -1.26); shape.lineTo(-.1, -1.16); shape.lineTo(-.47, -1.23); shape.closePath(); return new THREE.ShapeGeometry(shape);
    });
    const cloak = this.mesh(cloakGeo, cloakMat, torso, 0, 1.7, -.22); cloak.rotation.x = .13;
    if (light) cloak.scale.y = .7;
    const weapon = this.makeWeapon(build.weapons[build.activeWeapon], trim, plate, energy); weapon.position.set(.01, -.67, .1); rightArm.add(weapon);
    let offhand: THREE.Group | null = null;
    if (build.weapons[build.activeWeapon] === 'twin-knives') {
      offhand = this.makeWeapon('twin-knives', trim, plate, energy);
      offhand.position.set(-.01, -.67, .1); offhand.rotation.x = .25; leftArm.add(offhand);
    }
    const shield = new THREE.Group(); leftArm.add(shield); shield.position.set(-.1, -.45, .15);
    const shieldBody = this.mesh(this.geo('shield', () => new THREE.CylinderGeometry(.37, .37, .075, 6)), plate, shield); shieldBody.rotation.x = Math.PI / 2;
    this.ring(shield, .3, .025, trim, 0, true).position.z = .06;
    this.box(shield, energy, 0, 0, .06, .035, .45, .025); shield.visible = heavy;
    // Small, cached emitters encode the selected ability families in the silhouette.
    const families = [...new Set(build.abilities.map(id => abilityById(id).style))];
    const familyColors = { edge: 0xe8bc7c, bulwark: 0x8cbbe0, distance: 0x89ddc9, conduit: 0xbb9ee8 };
    const emitters: THREE.Mesh[] = [];
    for (let i = 0; i < families.length; i++) {
      const family = families[i];
      const g = family === 'bulwark'
        ? this.geo('family-bulwark', () => new THREE.TorusGeometry(.1, .024, 4, 6))
        : family === 'edge'
          ? this.geo('family-edge', () => new THREE.ConeGeometry(.065, .25, 4))
          : family === 'distance'
            ? this.geo('family-distance', () => new THREE.OctahedronGeometry(.095))
            : this.geo('family-conduit', () => new THREE.IcosahedronGeometry(.09, 0));
      const emitter = this.mesh(g, this.basic('family-' + family, familyColors[family]), torso, (i - (families.length - 1) / 2) * .17, 1.65, -.31);
      emitter.castShadow = false;
      emitters.push(emitter);
    }
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, wireframe: false }); this.materials.set('actor-flash-' + slot, glowMat);
    const glow = this.mesh(this.geo('flash', () => new THREE.IcosahedronGeometry(.55, 1)), glowMat, root, 0, 1.25, 0); glow.scale.set(.75, 1.4, .6); glow.visible = false;
    const warningMat = new THREE.MeshBasicMaterial({ color: enemy ? 0xf2a56f : CYAN, transparent: true, opacity: .2, depthWrite: false, side: THREE.DoubleSide }); this.materials.set('telegraph-' + slot, warningMat);
    const sector = this.sectorGeometry(1.7);
    const telegraph = this.mesh(sector, warningMat, this.scene); telegraph.visible = false; telegraph.castShadow = false;
    const telegraphPath = this.mesh(this.geo('telegraph-path', () => new THREE.PlaneGeometry(1, 1)), warningMat, this.scene);
    telegraphPath.rotation.x = -Math.PI / 2; telegraphPath.visible = false; telegraphPath.castShadow = false;
    const warning = this.mesh(this.geo('warning-ring', () => new THREE.RingGeometry(.8, 1, 48)), this.basic('warning-ring-material-' + slot, enemy ? 0xf9bc80 : CYAN, .8), this.scene); warning.rotation.x = -Math.PI / 2; warning.visible = false; warning.castShadow = false;
    const ring = this.mesh(this.geo('actor-ring', () => new THREE.RingGeometry(.63, .65, 48)), this.basic('actor-ring-' + slot, enemy ? 0xdba277 : 0x8acbd3, .55), root, 0, .035, 0); ring.rotation.x = -Math.PI / 2; ring.castShadow = false;
    const statuses = this.makeStatusVisuals(root);
    const basePose = [torso, head, leftArm, rightArm, leftLeg, rightLeg, cloak, weapon, ...(offhand ? [offhand] : []), ...emitters].map(object => ({ object, position: object.position.clone(), rotation: object.rotation.clone(), scale: object.scale.clone(), visible: object.visible }));
    return { root, torso, head, leftArm, rightArm, leftLeg, rightLeg, cloak, weapon, offhand, shield, glow, telegraph, telegraphPath, warning, ring, statuses, emitters, basePose, key: this.rigKey(actor), phase: slot * 1.7 };
  }

  private rigKey(a: Actor): string { return JSON.stringify([a.side, a.build.armor, a.build.weapons, a.build.activeWeapon, a.ai?.style ?? buildStyle(a.build), a.build.abilities.map(id => abilityById(id).style).sort()]); }

  private secondaryDisplay(rig: Rig, actor: Actor): THREE.Group {
    if (rig.secondary) return rig.secondary;
    const style = actor.ai?.style ?? buildStyle(actor.build), tint = actor.side === 'enemy' ? ENEMY_TINTS[style] : 0xbacbd5;
    const id = actor.build.weapons[actor.build.activeWeapon === 0 ? 1 : 0];
    const weapon = this.makeWeapon(id, this.metal('gold', GOLD, .85, .26), this.metal('plate-' + tint, tint, .8, .29), this.basic('secondary-energy-' + id, weaponById(id).color));
    weapon.position.set(-.91, id === 'recurve' ? 1.12 : id === 'chakram' ? .92 : .48, -.17);
    if (id !== 'recurve' && id !== 'chakram') weapon.rotation.x = -Math.PI / 2;
    weapon.rotation.z = -.08; weapon.scale.setScalar(.72);
    rig.root.add(weapon); rig.secondary = weapon;
    rig.basePose.push({ object: weapon, position: weapon.position.clone(), rotation: weapon.rotation.clone(), scale: weapon.scale.clone(), visible: true }); return weapon;
  }

  /** Page geometry is batched by source geometry and material properties, retaining exact transforms and colors. */
  setArchive(champions: readonly Champion[], page: number): void {
    const next = realmPage(champions, page);
    const signature = next.page + '|' + next.placements.map(item => item.champion.fingerprint).join('|');
    this.archivePage = next;
    if (signature === this.archiveSignature) return;
    this.clearArchivePage(); this.archiveSignature = signature; this.archiveRebuilds++;
    const groups = new Map<string, { geometry: THREE.BufferGeometry; material: THREE.Material; matrices: THREE.Matrix4[]; colors: THREE.Color[]; ids: string[] }>();
    for (const placement of next.placements) {
      const champion = placement.champion, pedestal = REALM_LAYOUT.pedestals[placement.slot];
      const actor = makeActor(champion.id, 'Archive', 'enemy', champion.build, placement.position);
      actor.facing = placement.position.x < 0 ? Math.PI / 2 : -Math.PI / 2;
      const slot = 100 + placement.slot, rig = this.makeRig(actor, slot);
      const displayWorld: World = { actors: [actor], obstacles: [], arenaRadius: REALM_LAYOUT.radius, projectiles: [], effects: [], events: [], time: 0, tick: 0, mode: 'realm', result: 'running', seed: champion.seed };
      this.animateRig(rig, actor, 1, 0, 1, true, displayWorld);
      rig.root.rotation.y = actor.facing; rig.root.position.y = pedestal.statueY;
      rig.ring.visible = rig.glow.visible = false; this.secondaryDisplay(rig, actor);
      rig.root.updateWorldMatrix(true, true);
      this.archiveModelBounds.set(champion.id, new THREE.Box3().setFromObject(rig.root));
      rig.root.traverseVisible(object => {
        if (!(object instanceof THREE.Mesh) || object instanceof THREE.InstancedMesh || Array.isArray(object.material)) return;
        const source = object.material as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;
        const standard = source instanceof THREE.MeshStandardMaterial;
        const surface = `${source.type}|${source.opacity}|${source.transparent}|${source.side}|${standard ? source.metalness + '|' + source.roughness : 'basic'}`;
        let material = this.materials.get('archive-surface-' + surface);
        if (!material) { material = source.clone(); (material as THREE.MeshStandardMaterial).color.setHex(0xffffff); this.materials.set('archive-surface-' + surface, material); }
        const key = object.geometry.uuid + '|' + surface;
        let group = groups.get(key);
        if (!group) { group = { geometry: object.geometry, material, matrices: [], colors: [], ids: [] }; groups.set(key, group); }
        group.matrices.push(object.matrixWorld.clone()); group.colors.push(source.color.clone()); group.ids.push(champion.id);
      });
      this.removeRig(rig, slot);
    }
    for (const group of groups.values()) {
      const mesh = new THREE.InstancedMesh(group.geometry, group.material, group.matrices.length);
      mesh.name = 'archive-statue-batch'; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false;
      group.matrices.forEach((matrix, index) => { mesh.setMatrixAt(index, matrix); mesh.setColorAt(index, group.colors[index]); });
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.archive.add(mesh);
      this.archiveBatches.push({ mesh, matrices: group.matrices, ids: group.ids });
    }
    if (next.placements.length) this.buildArchiveLabels();
    this.archiveHiddenId = null;
  }

  private buildArchiveLabels(): void {
    const canvas = document.createElement('canvas'); canvas.width = 2048; canvas.height = 1024;
    const c = canvas.getContext('2d')!, cellWidth = 512, cellHeight = 1024 / 3;
    c.fillStyle = '#09131c'; c.fillRect(0, 0, canvas.width, canvas.height);
    for (const { slot, champion } of this.archivePage.placements) {
      const x = (slot % 4) * cellWidth, y = Math.floor(slot / 4) * cellHeight;
      c.strokeStyle = '#b69c67'; c.lineWidth = 3; c.strokeRect(x + 12, y + 12, cellWidth - 24, cellHeight - 24);
      c.textAlign = 'center'; c.fillStyle = '#ddc48e'; c.font = '29px Georgia';
      c.fillText('GENERATION', x + cellWidth / 2, y + 65);
      c.font = 'bold 112px Georgia'; c.fillText(String(champion.generation).padStart(2, '0'), x + cellWidth / 2, y + 180);
      c.fillStyle = '#a7dce0'; c.font = '29px sans-serif'; c.fillText(STYLES[champion.style].name.toUpperCase(), x + cellWidth / 2, y + 237);
      c.fillStyle = '#c5ced1'; c.font = '20px sans-serif'; c.fillText(champion.build.weapons.map(id => weaponById(id).name).join(' / '), x + cellWidth / 2, y + 283, cellWidth - 40);
    }
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
    this.archiveLabelTexture = texture; this.textures.add(texture);
    const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }); this.archiveLabelMaterial = material;
    for (const { slot, position } of this.archivePage.placements) {
      const geometry = new THREE.PlaneGeometry(2.25, .62), uv = geometry.getAttribute('uv');
      const column = slot % 4, row = Math.floor(slot / 4);
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + column) / 4, (uv.getY(i) + (2 - row)) / 3);
      this.archiveLabelGeometry.push(geometry);
      const plaque = new THREE.Mesh(geometry, material); plaque.name = 'archive-generation-label';
      plaque.position.set(position.x + (position.x < 0 ? 1.42 : -1.42), .33, position.z);
      plaque.rotation.y = position.x < 0 ? Math.PI / 2 : -Math.PI / 2; this.archive.add(plaque);
    }
  }

  private clearArchivePage(): void {
    this.archiveBatches.forEach(batch => batch.mesh.dispose()); this.archiveBatches.length = 0;
    this.archiveLabelGeometry.forEach(geometry => geometry.dispose()); this.archiveLabelGeometry.length = 0;
    this.archiveLabelMaterial?.dispose(); this.archiveLabelMaterial = null;
    if (this.archiveLabelTexture) { this.archiveLabelTexture.dispose(); this.textures.delete(this.archiveLabelTexture); this.archiveLabelTexture = null; }
    this.archive.clear(); this.archiveModelBounds.clear();
  }

  private hideConstructingStatue(id: string | null): void {
    if (this.archiveHiddenId === id) return;
    this.archiveHiddenId = id;
    for (const batch of this.archiveBatches) {
      batch.matrices.forEach((matrix, index) => batch.mesh.setMatrixAt(index, batch.ids[index] === id ? this.hiddenInstance : matrix));
      batch.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  archiveStats(): ArchiveStats {
    const visibleIds = this.archivePage.placements.map(item => item.champion.id).filter(id => id !== this.archiveHiddenId);
    return { page: this.archivePage.page, pageCount: this.archivePage.pageCount, total: this.archivePage.total, capacity: HALL_PAGE_SIZE,
      visibleChampions: visibleIds.length, visibleIds, batches: this.archiveBatches.length, labels: this.archiveLabelGeometry.length,
      labelTextures: this.archiveLabelTexture ? 1 : 0, rebuilds: this.archiveRebuilds, constructionChampionId: this.archiveHiddenId, constructionProgress: this.constructionProgress, demonstrationAbility: this.demonstrationAbility };
  }

  private makeStatusVisuals(root: THREE.Group): Rig['statuses'] {
    const result: Rig['statuses'] = {};
    const wardMat = this.basic('ward-shell', 0x96d3ed, .28); wardMat.wireframe = true;
    const ward = this.mesh(this.geo('ward-shell', () => new THREE.IcosahedronGeometry(1, 1)), wardMat, root, 0, 1.05, 0);
    ward.scale.set(.8, 1.07, .8); result.ward = ward;
    const riposte = this.mesh(this.geo('riposte-cross', () => new THREE.RingGeometry(.34, .4, 4)), this.basic('riposte-light', 0xffdda0, .85), root, -.35, 1.2, .53);
    result.riposte = riposte;
    const focus = this.mesh(this.geo('focus-crown', () => new THREE.TorusGeometry(.35, .02, 4, 8)), this.basic('focus-light', 0xf1d4a3, .8), root, 0, 2.2, 0);
    focus.rotation.x = -Math.PI / 2; result.focus = focus;
    const haste = this.mesh(this.geo('haste-lines', () => {
      const vertices: number[] = [];
      for (const x of [-.27, .27]) for (let i = 0; i < 3; i++) {
        const z = -.08 - i * .28;
        vertices.push(x-.12,0,z-.1, x,0,z+.08, x+.12,0,z-.1, x-.08,0,z-.1, x+.08,0,z-.1, x,0,z+.02);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3)); g.computeVertexNormals(); return g;
    }), this.basic('haste-light', 0x91e7ca, .8), root, 0, .06, 0); result.haste = haste;
    const slow = this.mesh(this.geo('slow-shackle', () => new THREE.TorusGeometry(.56, .038, 4, 6)), this.basic('slow-light', 0x8ed9ef, .85), root, 0, .18, 0);
    slow.rotation.x = Math.PI / 2; result.slow = slow;
    const burn = new THREE.InstancedMesh(this.geo('burn-shard', () => new THREE.ConeGeometry(.065, .28, 4)), this.basic('burn-light', 0xffac62, .85), 4);
    burn.instanceMatrix.setUsage(THREE.DynamicDrawUsage); burn.frustumCulled = false; root.add(burn); result.burn = burn;
    const orbit = new THREE.InstancedMesh(this.geo('orbit-blade', () => new THREE.OctahedronGeometry(.19)), this.basic('orbit-light', 0xc9acff), 3);
    orbit.instanceMatrix.setUsage(THREE.DynamicDrawUsage); orbit.frustumCulled = false; root.add(orbit); result.orbit = orbit;
    for (const mesh of Object.values(result)) { mesh.visible = false; mesh.castShadow = false; mesh.receiveShadow = false; }
    return result;
  }

  private sectorGeometry(arc: number): THREE.BufferGeometry {
    return this.geo('telegraph-sector-' + arc.toFixed(4), () => {
      const p: number[] = [], segments = Math.max(12, Math.ceil(arc * 12));
      for (let i = 0; i < segments; i++) {
        const a = -arc / 2 + arc * i / segments, b = -arc / 2 + arc * (i + 1) / segments;
        p.push(0,0,0, Math.sin(a),0,Math.cos(a), Math.sin(b),0,Math.cos(b));
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return g;
    });
  }

  private removeRig(rig: Rig, slot: number): void {
    this.scene.remove(rig.root, rig.telegraph, rig.telegraphPath, rig.warning);
    rig.root.traverse(object => { if (object instanceof THREE.InstancedMesh) object.dispose(); });
    for (const id of ['actor-flash-', 'telegraph-']) { this.materials.get(id + slot)?.dispose(); this.materials.delete(id + slot); }
  }

  private makeWeapon(id: string, trim: THREE.Material, plate: THREE.Material, energy: THREE.Material): THREE.Group {
    const weapon = new THREE.Group(); weapon.name = 'weapon-' + id;
    const dark = this.metal('weapon-dark', 0x15232c, .72, .28);
    if (id === 'recurve') {
      const bow = this.mesh(this.geo('recurve-bow', () => new THREE.TorusGeometry(.61, .043, 6, 24, Math.PI)), trim, weapon);
      bow.rotation.z = Math.PI / 2; bow.rotation.y = Math.PI / 2;
      this.box(weapon, energy, 0, 0, 0, .018, 1.22, .018);
      this.box(weapon, dark, 0, 0, .1, .1, .2, .2);
      for (const sign of [-1, 1]) this.mesh(this.geo('bow-tip', () => new THREE.OctahedronGeometry(.06)), energy, weapon, 0, sign * .61, 0);
      return weapon;
    }
    if (id === 'repeater') {
      this.box(weapon, plate, 0, 0, .26, .23, .18, .8);
      this.box(weapon, trim, 0, .04, .48, .72, .05, .12);
      this.box(weapon, dark, 0, -.1, -.12, .18, .22, .4);
      this.box(weapon, trim, 0, .16, .15, .28, .2, .24);
      for (const x of [-.07, .07]) this.box(weapon, energy, x, .1, .39, .025, .025, .5);
      return weapon;
    }
    if (id === 'chakram') {
      const faceColor = (plate as THREE.MeshStandardMaterial).color.getHex();
      const face = this.metal('chakram-face-' + faceColor, faceColor, .8, .29); face.side = THREE.DoubleSide;
      const blade = this.mesh(this.geo('chakram-blade', () => new THREE.RingGeometry(.29, .43, 32)), face, weapon, 0, 0, .22);
      this.ring(weapon, .35, .023, energy, 0, true).position.z = .23;
      const hub = this.box(weapon, trim, 0, 0, .22, .6, .045, .055); hub.rotation.z = Math.PI / 4;
      blade.rotation.z = Math.PI / 8; return weapon;
    }
    if (id === 'scepter') {
      this.box(weapon, trim, 0, 0, .56, .07, .07, 1.45);
      const jewel = this.mesh(this.geo('staff-gem', () => new THREE.OctahedronGeometry(.22)), energy, weapon, 0, 0, 1.36); jewel.rotation.x = Math.PI / 2;
      this.ring(weapon, .31, .025, trim, 0, true).position.z = 1.36;
      const cage = this.ring(weapon, .31, .025, trim, 0, true); cage.position.z = 1.36; cage.rotation.y = Math.PI / 2;
      return weapon;
    }
    if (id === 'warhammer') {
      this.box(weapon, dark, 0, 0, .5, .08, .08, 1.25);
      this.box(weapon, plate, 0, 0, 1.12, .76, .4, .36);
      this.box(weapon, trim, 0, .21, 1.12, .8, .04, .4);
      for (const x of [-.4, .4]) this.box(weapon, dark, x, 0, 1.12, .075, .44, .4);
      this.box(weapon, energy, 0, .24, 1.12, .3, .02, .1);
      return weapon;
    }
    if (id === 'chain-lash') {
      this.box(weapon, dark, 0, 0, .12, .08, .08, .5);
      this.box(weapon, trim, 0, 0, .35, .16, .13, .08);
      const links: THREE.Mesh[] = [];
      for (let i = 0; i < 9; i++) {
        const link = this.ring(weapon, .065, .017, trim, 0, true); link.name = 'chain-link-' + i;
        link.position.set(0, -.045 * i, .44 + i * .115); link.rotation.y = i % 2 ? Math.PI / 2 : 0; links.push(link);
      }
      const weight = this.mesh(this.geo('chain-weight', () => new THREE.OctahedronGeometry(.15)), plate, weapon, 0, -.4, 1.48);
      weapon.userData.chainLinks = links; weapon.userData.chainWeight = weight;
      return weapon;
    }
    if (id === 'rapier') {
      this.box(weapon, dark, 0, 0, 0, .065, .08, .28);
      const guard = this.mesh(this.geo('rapier-guard', () => new THREE.SphereGeometry(.16, 8, 6, 0, TAU, 0, Math.PI / 2)), trim, weapon, 0, 0, .16);
      guard.rotation.x = -Math.PI / 2;
      this.box(weapon, plate, 0, 0, .91, .035, .035, 1.48);
      this.box(weapon, energy, 0, .022, .95, .012, .006, 1.28);
      const tip = this.mesh(this.geo('rapier-point', () => new THREE.ConeGeometry(.025, .22, 4)), plate, weapon, 0, 0, 1.72); tip.rotation.x = Math.PI / 2;
      return weapon;
    }
    const pole = id === 'halberd' || id === 'pike';
    const long = id === 'greatblade', small = id === 'twin-knives';
    const length = pole ? 2.1 : long ? 1.65 : small ? .55 : 1.15;
    this.box(weapon, dark, 0, 0, pole ? .4 : 0, .08, .09, pole ? 1.7 : .3);
    this.box(weapon, trim, 0, 0, pole ? .98 : .18, pole ? .18 : long ? .48 : small ? .2 : .36, .065, .075);
    const bladeLength = pole ? .63 : length;
    const width = long ? .25 : small ? .13 : pole ? .075 : .095;
    this.box(weapon, plate, 0, 0, pole ? 1.35 : .22 + bladeLength / 2, width, .05, bladeLength);
    this.box(weapon, energy, 0, .029, pole ? 1.32 : .22 + bladeLength / 2, .022, .012, bladeLength * .85);
    const point = this.mesh(this.geo('blade-point', () => new THREE.ConeGeometry(1, 1, 4)), plate, weapon, 0, 0, pole ? 1.77 : .22 + bladeLength + .1);
    point.rotation.x = Math.PI / 2; point.rotation.z = Math.PI / 4; point.scale.set(long ? .18 : .07, .25, .035);
    if (id === 'halberd') {
      const axe = this.mesh(this.geo('halberd-axe', () => {
        const shape = new THREE.Shape(); shape.moveTo(0, -.15); shape.quadraticCurveTo(.5, -.4, .64, -.13); shape.lineTo(.6, .25); shape.quadraticCurveTo(.4, .39, 0, .16); shape.closePath();
        return new THREE.ExtrudeGeometry(shape, { depth: .045, bevelEnabled: false });
      }), plate, weapon, 0, .025, 1.4);
      axe.rotation.x = Math.PI / 2;
      this.box(weapon, trim, -.17, 0, 1.45, .34, .055, .09);
    }
    if (long) { const shoulder = this.box(weapon, trim, 0, 0, .36, .34, .07, .2); shoulder.rotation.z = 0; }
    return weapon;
  }

  private animateRig(rig: Rig, actor: Actor, alpha: number, time: number, dt: number, reducedMotion: boolean, world: World): void {
    // Restore captured attachment poses before every presentation pass, including an early ceremony skip.
    for (const base of rig.basePose) { base.object.position.copy(base.position); base.object.rotation.copy(base.rotation); base.object.scale.copy(base.scale); base.object.visible = base.visible; }
    const x = THREE.MathUtils.lerp(actor.prev.x, actor.pos.x, alpha), z = THREE.MathUtils.lerp(actor.prev.z, actor.pos.z, alpha);
    rig.root.position.set(x, 0, z);
    const angle = Math.atan2(Math.sin(actor.facing - rig.root.rotation.y), Math.cos(actor.facing - rig.root.rotation.y));
    rig.root.rotation.y += angle * (1 - Math.exp(-dt * 22));
    const speed = Math.min(1, Math.hypot(actor.pos.x - actor.prev.x, actor.pos.z - actor.prev.z) * 15);
    const walk = Math.sin(time * 11 + rig.phase) * speed;
    rig.root.rotation.x = 0; rig.root.rotation.z = 0;
    rig.torso.position.y = reducedMotion ? 0 : Math.abs(Math.cos(time * 11 + rig.phase)) * speed * .045;
    rig.torso.rotation.y = 0; rig.torso.rotation.x = -.02 * speed;
    rig.leftLeg.rotation.x = walk * .6; rig.rightLeg.rotation.x = -walk * .6;
    rig.leftArm.rotation.set(-walk * .3, 0, .06);
    rig.rightArm.rotation.set(walk * .3 - .1, 0, -.08);
    rig.rightArm.position.z = 0; rig.leftArm.position.z = 0;
    rig.head.rotation.set(0, 0, 0);
    rig.cloak.rotation.x = .13 + (reducedMotion ? 0 : Math.sin(time * 2.3 + rig.phase) * .04) + speed * .13;
    rig.cloak.rotation.z = reducedMotion ? 0 : Math.sin(time * 1.7 + rig.phase) * .025;
    rig.shield.visible = actor.guarding || actor.build.armor === 'heavy';
    if (actor.guarding) { rig.leftArm.rotation.x = -1.25; rig.leftArm.rotation.y = -.35; rig.rightArm.rotation.x = -.35; }
    const action = actor.action;
    if (action) {
      const wind = clamp(action.elapsed / Math.max(.01, action.windup), 0, 1);
      const swing = clamp((action.elapsed - action.windup) / Math.max(.01, action.active), 0, 1);
      const recover = clamp((action.elapsed - action.windup - action.active) / Math.max(.01, action.recovery), 0, 1);
      const returnToRest = 1 - ease(recover);
      if (/bow|recurve|repeater/.test(action.id)) {
        rig.leftArm.rotation.x = -1.3 * returnToRest; rig.rightArm.rotation.x = -1.3 * returnToRest;
        rig.rightArm.rotation.y = -.5 * wind * returnToRest;
        rig.torso.rotation.y = -.35 * returnToRest;
      } else if (action.kind === 'ability') {
        rig.leftArm.rotation.x = -1.7 * wind * returnToRest; rig.rightArm.rotation.x = -1.1 * wind * returnToRest;
        rig.head.rotation.x = -.1 * returnToRest;
      } else if (action.id === 'rapier' || action.id === 'pike') {
        rig.rightArm.rotation.x = -1.2 * wind * returnToRest;
        rig.rightArm.rotation.y = -.1 * returnToRest;
        rig.rightArm.position.z = Math.sin(swing * Math.PI) * .45 * returnToRest;
        rig.torso.rotation.y = -.22 * returnToRest;
        if (action.id === 'pike') { rig.leftArm.rotation.x = -.9 * wind * returnToRest; rig.leftArm.rotation.y = -.65 * returnToRest; }
      } else if (action.id === 'warhammer' || action.id === 'greatblade') {
        rig.rightArm.rotation.x = (-2.5 * wind + 2.0 * ease(swing)) * returnToRest;
        rig.leftArm.rotation.x = (-2.1 * wind + 1.7 * ease(swing)) * returnToRest;
        rig.leftArm.rotation.y = -.65 * returnToRest;
        rig.torso.rotation.x = (-.15 * wind + .36 * Math.sin(swing * Math.PI)) * returnToRest;
      } else if (action.id === 'twin-knives') {
        const alternating = Math.sin(swing * Math.PI * 2);
        rig.rightArm.rotation.x = (-.8 * wind + .65 * Math.max(0, alternating)) * returnToRest;
        rig.leftArm.rotation.x = (-.8 * wind - .65 * Math.min(0, alternating)) * returnToRest;
        rig.rightArm.rotation.y = (-.75 + 1.4 * swing) * returnToRest;
        rig.leftArm.rotation.y = (.75 - 1.4 * swing) * returnToRest;
        rig.torso.rotation.y = alternating * .17 * returnToRest;
      } else {
        rig.rightArm.rotation.x = (-1.1 * wind + .6 * ease(swing)) * returnToRest;
        rig.rightArm.rotation.y = (-1.2 * wind + 2.1 * ease(swing)) * returnToRest;
        rig.torso.rotation.y = (-.35 * wind + .55 * ease(swing)) * returnToRest;
        rig.rightArm.rotation.z = -.35 * Math.sin(swing * Math.PI) * returnToRest;
      }
    }
    if (actor.state === 'dodge') { rig.torso.rotation.x = -.55; rig.torso.position.y = -.22; rig.leftLeg.rotation.x = -.8; rig.rightLeg.rotation.x = .45; }
    if (actor.state === 'stagger') { rig.torso.rotation.x = -.23; rig.rightArm.rotation.x = .5; }
    if (actor.state === 'dead') { rig.root.rotation.x = -1.45; rig.root.position.y = .25; }
    if (rig.weapon.userData.chainLinks) {
      const links = rig.weapon.userData.chainLinks as THREE.Mesh[];
      const active = action?.kind === 'weapon' && action.id === 'chain-lash';
      const extension = active ? Math.sin(clamp(action.elapsed / Math.max(.01, action.windup + action.active), 0, 1) * Math.PI) : 0;
      links.forEach((link, i) => {
        link.position.set((reducedMotion ? 0 : Math.sin(time * 4 - i * .5)) * .035 * i / 9, -.045 * i * (1 - extension), .44 + i * (.115 + extension * .1));
        link.rotation.x = Math.PI / 2; link.rotation.z = i % 2 ? Math.PI / 2 : 0;
      });
      const tail = links[links.length - 1];
      (rig.weapon.userData.chainWeight as THREE.Mesh).position.copy(tail.position).add(new THREE.Vector3(0, -.035, .13));
    }
    this.animateStatuses(rig, actor, time, reducedMotion);
    rig.glow.visible = actor.flash > 0 && !reducedMotion;
    (rig.glow.material as THREE.MeshBasicMaterial).opacity = Math.min(.55, actor.flash * 4);
    rig.ring.visible = actor.state !== 'dead';
    const windup = actor.state === 'windup' && !!action;
    rig.telegraph.visible = windup; rig.warning.visible = windup; rig.telegraphPath.visible = false;
    if (windup && action) {
      const progress = clamp(action.elapsed / Math.max(.01, action.windup), 0, 1);
      let range: number, arc: number, centerX = x, centerZ = z, warningX = x, warningZ = z;
      if (action.kind === 'weapon') {
        const definition = weaponById(action.id);
        range = definition.range + (definition.shots ? 0 : .45 + (definition.kind === 'blade' && action.combo === 2 ? .35 : 0));
        arc = definition.arc + (definition.shots ? 0 : .3);
        if (definition.kind === 'pike') {
          const endpoint = this.movementEndpoint(actor, world, action.facing, 4, .2);
          centerX = endpoint.x; centerZ = endpoint.z;
          this.showTelegraphPath(rig, x, z, centerX, centerZ, .25);
        }
      } else {
        const definition = abilityById(action.id);
        range = Math.max(.8, definition.range);
        arc = TAU;
        if (action.id === 'rupture') {
          range = 2.5; centerX += Math.sin(action.facing) * 3; centerZ += Math.cos(action.facing) * 3;
        } else if (action.id === 'rush' || action.id === 'blink') {
          const endpoint = this.movementEndpoint(actor, world, action.facing, action.id === 'rush' ? 12 : 16, action.id === 'rush' ? .32 : .3);
          centerX = endpoint.x; centerZ = endpoint.z; range = action.id === 'rush' ? 2.3 : .65;
          this.showTelegraphPath(rig, x, z, centerX, centerZ, .35);
        } else if (action.id === 'tether') {
          arc = 1.4;
          const target = world.actors
            .filter(t => t.side !== actor.side && t.hp > 0 && dist(actor.pos, t.pos) < definition.range
              && Math.abs(angleDelta(action.facing, Math.atan2(t.pos.x - actor.pos.x, t.pos.z - actor.pos.z))) < .7
              && lineOfSight(world, actor.pos, t.pos))
            .sort((a, b) => dist(actor.pos, a.pos) - dist(actor.pos, b.pos))[0];
          if (target) {
            warningX = target.pos.x; warningZ = target.pos.z;
            this.showTelegraphPath(rig, x, z, warningX, warningZ, .09);
          }
        } else if (action.id === 'volley') arc = .75;
        else if (action.id === 'ember') arc = .45;
        else if (action.id === 'bolt') arc = .12;
        else if (action.id === 'nova' || action.id === 'frost') range += .5;
        else if (definition.damage === 0) range = 1;
      }
      rig.telegraph.geometry = this.sectorGeometry(arc);
      rig.telegraph.position.set(centerX, .04, centerZ); rig.telegraph.rotation.y = action.facing;
      rig.telegraph.scale.set(range, 1, range);
      (rig.telegraph.material as THREE.MeshBasicMaterial).opacity = .12 + progress * .22;
      rig.warning.position.set(warningX, .05, warningZ); rig.warning.scale.setScalar(.7 + (1 - progress) * .65);
    }
  }

  private animateConstruction(rig: Rig, actor: Actor, progress: number, reducedMotion: boolean): void {
    const p = clamp(progress, 0, 1), phase = (start: number, end: number) => reducedMotion ? 1 : ease(clamp((p - start) / (end - start), 0, 1));
    const legs = phase(.12, .3), torso = phase(.28, .48), arms = phase(.44, .61), head = phase(.48, .65), weapons = phase(.6, .78);
    rig.root.position.y = REALM_LAYOUT.pedestals[0].statueY; rig.root.rotation.y = actor.facing;
    for (const leg of [rig.leftLeg, rig.rightLeg]) { leg.visible = legs > 0; leg.scale.y = legs; leg.position.y = .94 * legs; }
    rig.torso.visible = torso > 0; rig.torso.scale.setScalar(torso); rig.torso.position.y = (1 - torso) * .7;
    rig.head.visible = head > 0; rig.head.position.y = 1.84 + (1 - head) * 1.4; rig.head.scale.setScalar(Math.max(.01, head));
    for (const [index, arm] of [rig.leftArm, rig.rightArm].entries()) { arm.visible = arms > 0; arm.position.x += (index ? 1 : -1) * (1 - arms) * .8; arm.scale.setScalar(Math.max(.01, arms)); }
    rig.weapon.visible = weapons > 0; rig.weapon.scale.setScalar(weapons);
    if (rig.offhand) { rig.offhand.visible = weapons > 0; rig.offhand.scale.setScalar(weapons); }
    const secondary = this.secondaryDisplay(rig, actor), secondaryPhase = phase(.69, .84); secondary.visible = secondaryPhase > 0; secondary.scale.setScalar(.72 * secondaryPhase);
    for (const emitter of rig.emitters) { emitter.visible = p > .7 || reducedMotion; emitter.scale.multiplyScalar(reducedMotion ? 1 : .75 + .25 * Math.sin(p * 35) ** 2); }
    rig.telegraph.visible = rig.telegraphPath.visible = rig.warning.visible = rig.ring.visible = rig.glow.visible = false;
    this.forge.position.set(actor.pos.x, 0, actor.pos.z); this.forge.rotation.y = actor.facing;
    this.forgeRings.forEach((ring, index) => { ring.rotation.z = reducedMotion ? index * .12 : p * (index % 2 ? -4 : 3) + index * .2; ring.rotation.y = reducedMotion ? 0 : Math.sin(p * 4 + index) * .17; });
    this.forgeScan.position.y = .52 + (reducedMotion ? 1.1 : p * 2.3);
    this.forgeShards.count = reducedMotion ? 0 : 8;
    for (let i = 0; i < this.forgeShards.count; i++) { const a = i * TAU / 8 + p * 3, radius = 2.15 - phase(.2, .72) * .8; this.matrix.position.set(Math.sin(a) * radius, 1.8 + Math.sin(a * 2 + p * 8) * .35 + (1 - torso) * 1.6, Math.cos(a) * radius); this.matrix.rotation.set(a, p * 6, 0); this.matrix.scale.setScalar(Math.max(.08, 1 - phase(.7, .88))); this.matrix.updateMatrix(); this.forgeShards.setMatrixAt(i, this.matrix.matrix); }
    this.forgeShards.instanceMatrix.needsUpdate = true;
    this.demonstrationRing.visible = this.demonstrationBeam.visible = false; this.demonstrationParticles.count = 0; this.demonstrationAbility = null;
    if (p < .78 || !actor.build.abilities.length) return;
    const sequence = clamp((p - .78) / .22, 0, .9999) * actor.build.abilities.length;
    const id = actor.build.abilities[reducedMotion ? 0 : Math.floor(sequence)], ability = abilityById(id), beat = reducedMotion ? .6 : sequence % 1;
    this.demonstrationAbility = id;
    const color = ability.color;
    (this.demonstrationRing.material as THREE.MeshBasicMaterial).color.setHex(color); (this.demonstrationBeam.material as THREE.MeshBasicMaterial).color.setHex(color);
    rig.leftArm.rotation.x = reducedMotion ? -.45 : -.55 - Math.sin(beat * Math.PI) * .65;
    rig.rightArm.rotation.x = reducedMotion ? -.35 : -.4 - Math.sin(beat * Math.PI) * .55;
    this.demonstrationRing.position.set(0, .54, 0); this.demonstrationRing.scale.setScalar(1.2);
    if (['ward', 'riposte', 'focus', 'haste'].includes(id)) rig.statuses[id].visible = true;
    else if (id === 'orbit') {
      const orbit = rig.statuses.orbit as THREE.InstancedMesh; orbit.visible = true;
      for (let i = 0; i < 3; i++) { const a = i * TAU / 3 + (reducedMotion ? 0 : beat * TAU); this.matrix.position.set(Math.sin(a) * 1.9, 1.1, Math.cos(a) * 1.9); this.matrix.rotation.set(0, a, Math.PI / 3); this.matrix.scale.set(.4, 1.3, .35); this.matrix.updateMatrix(); orbit.setMatrixAt(i, this.matrix.matrix); } orbit.instanceMatrix.needsUpdate = true;
      this.demonstrationRing.visible = true; this.demonstrationRing.scale.setScalar(2.8);
    } else if (['nova', 'frost', 'siphon', 'mend', 'rupture'].includes(id)) {
      this.demonstrationRing.visible = true;
      const radius = id === 'rupture' ? 2.5 : id === 'mend' ? 1.3 : ability.range;
      this.demonstrationRing.scale.setScalar(radius * (reducedMotion ? 1 : .35 + beat * .65));
      if (id === 'rupture') this.demonstrationRing.position.z = 3;
      if (id === 'mend') this.demonstrationRing.position.y = .6 + beat * 1.8;
    } else if (['rush', 'blink', 'tether'].includes(id)) {
      const length = id === 'rush' ? 3.84 : id === 'blink' ? 4.8 : 8;
      this.demonstrationBeam.visible = true; this.demonstrationBeam.position.set(0, id === 'tether' ? 1.25 : .56, length / 2);
      this.demonstrationBeam.scale.set(id === 'tether' ? .035 : .45, .025, length);
      this.demonstrationRing.visible = true; this.demonstrationRing.position.z = length * (reducedMotion ? 1 : beat); this.demonstrationRing.scale.setScalar(id === 'tether' ? .45 : .8);
    } else {
      const count = id === 'volley' ? 5 : id === 'ember' ? 3 : 1;
      this.demonstrationParticles.count = count;
      for (let i = 0; i < count; i++) { const a = (i - (count - 1) / 2) * (id === 'volley' ? .16 : .15), travel = .8 + beat * Math.min(ability.range, 8); this.matrix.position.set(Math.sin(a) * travel, 1.25, Math.cos(a) * travel); this.matrix.rotation.set(0, a, 0); this.matrix.scale.set(id === 'volley' ? .045 : .19, id === 'volley' ? .045 : .19, id === 'volley' ? .5 : .3); this.matrix.updateMatrix(); this.demonstrationParticles.setMatrixAt(i, this.matrix.matrix); this.demonstrationParticles.setColorAt(i, this.color.setHex(color)); }
      this.demonstrationParticles.instanceMatrix.needsUpdate = true; if (this.demonstrationParticles.instanceColor) this.demonstrationParticles.instanceColor.needsUpdate = true;
    }
  }

  private movementEndpoint(actor: Actor, world: World, facing: number, steps: number, stepLength: number): { x: number; z: number } {
    const p = { ...actor.pos }, dx = Math.sin(facing) * stepLength, dz = Math.cos(facing) * stepLength;
    // Read-only preview of the executor's bounded movement; never writes actor state.
    for (let i = 0; i < steps; i++) {
      p.x += dx; p.z += dz;
      const boundary = world.arenaRadius - .6, distance = Math.hypot(p.x, p.z);
      if (distance > boundary) { p.x *= boundary / distance; p.z *= boundary / distance; }
      for (const o of world.obstacles) {
        const ox = p.x - o.x, oz = p.z - o.z, d = Math.hypot(ox, oz), minimum = o.r + .55;
        if (d < minimum) { p.x = o.x + (d > 1e-6 ? ox / d : 1) * minimum; p.z = o.z + (d > 1e-6 ? oz / d : 0) * minimum; }
      }
    }
    return p;
  }

  private showTelegraphPath(rig: Rig, x: number, z: number, tx: number, tz: number, width: number): void {
    rig.telegraphPath.visible = true;
    rig.telegraphPath.position.set((x + tx) / 2, .039, (z + tz) / 2);
    rig.telegraphPath.rotation.set(-Math.PI / 2, 0, Math.atan2(tx - x, tz - z));
    rig.telegraphPath.scale.set(width, Math.hypot(tx - x, tz - z), 1);
  }

  private animateStatuses(rig: Rig, actor: Actor, time: number, reducedMotion: boolean): void {
    for (const [id, mesh] of Object.entries(rig.statuses)) mesh.visible = actor.hp > 0 && (actor.statuses[id] ?? 0) > 0;
    if (rig.statuses.ward.visible) rig.statuses.ward.rotation.y = reducedMotion ? 0 : time * .18;
    if (rig.statuses.riposte.visible) rig.statuses.riposte.rotation.z = Math.PI / 4;
    if (rig.statuses.focus.visible) rig.statuses.focus.rotation.z = reducedMotion ? 0 : time * .45;
    if (rig.statuses.haste.visible) rig.statuses.haste.position.z = reducedMotion ? 0 : -.08 * (Math.sin(time * 8) + 1);
    const orbit = rig.statuses.orbit as THREE.InstancedMesh;
    if (orbit.visible) {
      for (let i = 0; i < 3; i++) {
        const angle = (reducedMotion ? 0 : time * 2.4) + i * TAU / 3;
        this.matrix.position.set(Math.sin(angle) * 2.8, .85 + (reducedMotion ? 0 : Math.sin(time * 3 + i) * .1), Math.cos(angle) * 2.8);
        this.matrix.rotation.set(Math.PI / 4, angle, Math.PI / 4); this.matrix.scale.set(.65, 1.6, .65); this.matrix.updateMatrix(); orbit.setMatrixAt(i, this.matrix.matrix);
      }
      orbit.instanceMatrix.needsUpdate = true;
    }
    const burn = rig.statuses.burn as THREE.InstancedMesh;
    if (burn.visible) {
      for (let i = 0; i < 4; i++) {
        const a = i * TAU / 4, rise = reducedMotion ? .5 : (time * .8 + i * .25) % 1;
        this.matrix.position.set(Math.sin(a) * .35, .35 + rise * 1.4, Math.cos(a) * .28);
        this.matrix.rotation.set(0, a, -.12); this.matrix.scale.set(1, 1 - rise * .5, 1); this.matrix.updateMatrix(); burn.setMatrixAt(i, this.matrix.matrix);
      }
      burn.instanceMatrix.needsUpdate = true;
    }
  }

  private syncObstacles(world: World): void {
    const key = JSON.stringify(world.obstacles);
    if (key === this.obstacleKey) return;
    this.obstacleKey = key; this.obstacleGroup.clear();
    for (const o of world.obstacles) {
      const p = new THREE.Group(); p.position.set(o.x, 0, o.z);
      this.cylinder(p, this.metal('basalt', DARK_STONE, .48, .44), 0, .7, 0, o.r, 1.4, .82, 8);
      this.cylinder(p, this.metal('gold', GOLD, .85, .26), 0, 1.38, 0, o.r * .87, .07, 1, 8);
      this.obstacleGroup.add(p);
    }
  }

  render(world: World, alpha: number, time: number, view: ViewState, dt: number): void {
    if (this.disposed) return;
    if (view.mode === 'replay') time = world.time;
    const inspecting = view.mode === 'inspect', constructing = view.mode === 'construction', replaying = view.mode === 'replay';
    const hall = !inspecting && (world.mode === 'realm' || view.mode === 'realm' || constructing);
    const inspectionIndex = inspecting || constructing ? world.actors.findIndex(actor => actor.side === 'enemy' && (!constructing || !view.constructionChampionId || actor.id === view.constructionChampionId)) : -1;
    this.renderer.getSize(this.viewportSize);
    const bottom = inspecting || constructing || replaying ? clamp(Math.ceil(view.inspectionBottom ?? 0), 0, Math.max(0, this.viewportSize.y - 1)) : 0;
    const viewportHeight = Math.max(1, this.viewportSize.y - bottom);
    this.renderer.setViewport(0, bottom, this.viewportSize.x, viewportHeight);
    const aspect = this.viewportSize.x / viewportHeight;
    if (this.camera.aspect !== aspect) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }
    this.arena.scale.set(hall ? 1 : world.arenaRadius / 14, 1, hall ? 1 : world.arenaRadius / 14);
    if (!hall) this.syncObstacles(world);
    // A close model review has no foreground pillars or unrelated combatants.
    this.architecture.visible = !inspecting && !hall; this.obstacleGroup.visible = !inspecting && !hall;
    this.realm.visible = this.archive.visible = hall; this.arenaBeacons.forEach(beacon => { beacon.visible = !hall; });
    (this.scene.fog as THREE.FogExp2).density = hall ? .0065 : .0095;
    this.constructionProgress = constructing ? clamp(view.constructionProgress ?? 0, 0, 1) : 0;
    this.hideConstructingStatue(constructing ? view.constructionChampionId ?? world.actors[inspectionIndex]?.id ?? null : null);
    this.forge.visible = constructing && inspectionIndex >= 0; if (!constructing) this.demonstrationAbility = null;
    for (let i = 0; i < world.actors.length; i++) {
      const actor = world.actors[i]; let rig = this.rigs[i];
      if (!rig || rig.key !== this.rigKey(actor)) {
        if (rig) this.removeRig(rig, i);
        rig = this.makeRig(actor, i); this.rigs[i] = rig;
      }
      rig.root.visible = (!inspecting && !constructing) || i === inspectionIndex;
      if (!rig.root.visible) { rig.telegraph.visible = rig.telegraphPath.visible = rig.warning.visible = false; continue; }
      this.animateRig(rig, actor, inspecting || constructing ? 1 : alpha, inspecting || constructing ? 0 : time, dt, view.reducedMotion || inspecting, world);
      if (view.mode === 'replay') rig.root.rotation.y = actor.facing;
      if (rig.secondary) rig.secondary.visible = constructing;
      if (inspecting) {
        rig.root.rotation.y = actor.facing;
        rig.telegraph.visible = rig.telegraphPath.visible = rig.warning.visible = rig.ring.visible = rig.glow.visible = false;
      }
      if (constructing) this.animateConstruction(rig, actor, this.constructionProgress, view.reducedMotion);
    }
    for (let i = world.actors.length; i < this.rigs.length; i++) { this.rigs[i].root.visible = false; this.rigs[i].telegraph.visible = false; this.rigs[i].telegraphPath.visible = false; this.rigs[i].warning.visible = false; }
    const projectiles = inspecting || constructing ? [] : world.projectiles.slice(0, 96);
    this.projectiles.count = this.trails.count = projectiles.length;
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      this.matrix.position.set(THREE.MathUtils.lerp(p.px, p.x, alpha), 1.05, THREE.MathUtils.lerp(p.pz, p.z, alpha));
      this.matrix.rotation.set(time * 7, Math.atan2(p.dx, p.dz), 0); this.matrix.scale.setScalar(Math.max(.09, p.radius * .65)); this.matrix.updateMatrix();
      this.projectiles.setMatrixAt(i, this.matrix.matrix); this.projectiles.setColorAt(i, this.color.setHex(p.color));
      this.matrix.position.x -= p.dx * .25; this.matrix.position.z -= p.dz * .25;
      this.matrix.rotation.set(0, Math.atan2(p.dx, p.dz), 0); this.matrix.scale.set(.035, .035, .65); this.matrix.updateMatrix();
      this.trails.setMatrixAt(i, this.matrix.matrix); this.trails.setColorAt(i, this.color.setHex(p.color));
    }
    this.projectiles.instanceMatrix.needsUpdate = this.trails.instanceMatrix.needsUpdate = true;
    if (this.projectiles.instanceColor) this.projectiles.instanceColor.needsUpdate = true;
    if (this.trails.instanceColor) this.trails.instanceColor.needsUpdate = true;
    const effectLimit = QUALITY_PROFILES[this.quality].effectLimit;
    for (let i = 0; i < this.effectPool.length; i++) {
      const mesh = this.effectPool[i], e = world.effects[i]; mesh.visible = !inspecting && !constructing && !!e && i < effectLimit;
      if (!mesh.visible) continue;
      const life = clamp(e.ttl / Math.max(.001, e.maxTtl), 0, 1), grow = 1 - life;
      mesh.position.set(e.x, .065 + i * .001, e.z);
      mesh.rotation.set(-Math.PI / 2, 0, 0);
      const radius = Math.max(.12, e.radius) * (.45 + grow * .65);
      mesh.scale.setScalar(radius);
      const material = mesh.material as THREE.MeshBasicMaterial;
      material.color.setHex(e.color); material.opacity = life * (view.reducedMotion ? .35 : .75);
      if (/impact|strike/.test(e.kind)) { mesh.position.y = 1; mesh.quaternion.copy(this.camera.quaternion); mesh.scale.setScalar(radius * .6); }
    }
    if (inspecting) {
      this.ornaments[0].rotation.y = 0;
      this.ornaments[1].rotation.y = 0;
      this.ornaments[2].rotation.z = .45;
    } else if (!view.reducedMotion) {
      this.ornaments[0].rotation.y = time * .015;
      this.ornaments[1].rotation.y = time * .08;
      this.ornaments[2].rotation.z = .45 + time * .05;
    }
    if (hall) {
      const motion = view.reducedMotion ? 0 : time;
      this.hallMachines[0].rotation.y = motion * .035; this.hallMachines[1].rotation.y = -motion * .08; this.hallMachines[2].rotation.y = motion * .05;
      for (let i = 3; i < this.hallMachines.length; i++) { this.hallMachines[i].position.y = 1.65 + (view.reducedMotion ? 0 : Math.sin(time * 1.1 + i) * .08); this.hallMachines[i].rotation.y = view.reducedMotion ? 0 : Math.sin(time * .45 + i) * .12; }
    }
    this.updateCamera(world, view, time, dt);
    this.renderer.render(this.scene, this.camera);
  }

  private updateCamera(world: World, view: ViewState, time: number, dt: number): void {
    const player = world.actors[0];
    const inspectionIndex = view.mode === 'inspect' ? world.actors.findIndex(actor => actor.side === 'enemy') : -1;
    const constructionIndex = view.mode === 'construction' ? world.actors.findIndex(actor => actor.side === 'enemy' && (!view.constructionChampionId || actor.id === view.constructionChampionId)) : -1;
    if (view.mode === 'replay' && player) {
      const opponent = world.actors.find(actor => actor.side !== player.side) ?? player;
      this.target.set((player.pos.x + opponent.pos.x) / 2, 1.1, (player.pos.z + opponent.pos.z) / 2);
      const yaw = view.cameraYaw + (this.camera.aspect < .8 ? .35 : .9) + (view.reducedMotion ? 0 : Math.sin(world.time * .12) * .24);
      const pitch = clamp(view.cameraPitch, .18, .75), sinYaw = Math.sin(yaw), cosYaw = Math.cos(yaw), sinPitch = Math.sin(pitch), cosPitch = Math.cos(pitch);
      const sx = Math.abs(player.pos.x - opponent.pos.x) / 2 + 2.1, sy = 1.5, sz = Math.abs(player.pos.z - opponent.pos.z) / 2 + 2.1;
      const horizontal = sx * Math.abs(cosYaw) + sz * Math.abs(sinYaw);
      const vertical = sx * Math.abs(sinYaw * sinPitch) + sy * cosPitch + sz * Math.abs(cosYaw * sinPitch);
      const depth = sx * Math.abs(sinYaw * cosPitch) + sy * sinPitch + sz * Math.abs(cosYaw * cosPitch);
      const halfFov = THREE.MathUtils.degToRad(this.camera.fov / 2);
      const distance = Math.max(7, depth + Math.max(horizontal / (Math.tan(halfFov) * this.camera.aspect), vertical / Math.tan(halfFov)) * 1.12);
      this.desired.set(this.target.x + sinYaw * cosPitch * distance, this.target.y + sinPitch * distance, this.target.z + cosYaw * cosPitch * distance);
    } else if (constructionIndex >= 0) {
      const actor = world.actors[constructionIndex], bounds = this.archiveModelBounds.get(actor.id);
      if (bounds) { bounds.getCenter(this.target); bounds.getSize(this.inspectionSize); }
      else { this.target.set(actor.pos.x, 1.65, actor.pos.z); this.inspectionSize.set(2.4, 2.4, 2.4); }
      this.target.y += .35;
      const progress = clamp(view.constructionProgress ?? 0, 0, 1);
      const yaw = actor.facing + (view.reducedMotion ? .35 : .85 - ease(progress) * 1.3), pitch = .22;
      const sinYaw = Math.sin(yaw), cosYaw = Math.cos(yaw), sx = this.inspectionSize.x / 2, sy = Math.max(1.5, this.inspectionSize.y / 2), sz = this.inspectionSize.z / 2;
      const horizontal = sx * Math.abs(cosYaw) + sz * Math.abs(sinYaw), depth = sx * Math.abs(sinYaw) + sz * Math.abs(cosYaw);
      const distance = Math.max(5.8, depth + Math.max(horizontal / (Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.aspect), sy / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) * 1.35);
      this.desired.set(this.target.x + sinYaw * Math.cos(pitch) * distance, this.target.y + Math.sin(pitch) * distance, this.target.z + cosYaw * Math.cos(pitch) * distance);
    } else if (inspectionIndex >= 0) {
      const actor = world.actors[inspectionIndex], rig = this.rigs[inspectionIndex];
      this.inspectionBounds.makeEmpty(); rig.root.updateWorldMatrix(true, true);
      rig.root.traverseVisible(object => {
        if (!(object instanceof THREE.Mesh)) return;
        if (object instanceof THREE.InstancedMesh) {
          object.computeBoundingBox();
          this.inspectionObjectBounds.copy(object.boundingBox!).applyMatrix4(object.matrixWorld);
        } else {
          if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
          this.inspectionObjectBounds.copy(object.geometry.boundingBox!).applyMatrix4(object.matrixWorld);
        }
        this.inspectionBounds.union(this.inspectionObjectBounds);
      });
      if (this.inspectionBounds.isEmpty()) {
        this.target.set(actor.pos.x, 1.1, actor.pos.z); this.inspectionSize.set(1.5, 2.3, 1.5);
      } else {
        this.inspectionBounds.getCenter(this.target); this.inspectionBounds.getSize(this.inspectionSize);
      }
      const yaw = view.cameraYaw, pitch = clamp(view.cameraPitch, -.12, .8);
      const sx = this.inspectionSize.x * .5, sy = this.inspectionSize.y * .5, sz = this.inspectionSize.z * .5;
      const sinYaw = Math.sin(yaw), cosYaw = Math.cos(yaw), sinPitch = Math.sin(pitch), cosPitch = Math.cos(pitch);
      const horizontal = sx * Math.abs(cosYaw) + sz * Math.abs(sinYaw);
      const vertical = sx * Math.abs(sinYaw * sinPitch) + sy * cosPitch + sz * Math.abs(cosYaw * sinPitch);
      const depth = sx * Math.abs(sinYaw * cosPitch) + sy * Math.abs(sinPitch) + sz * Math.abs(cosYaw * cosPitch);
      const halfFov = THREE.MathUtils.degToRad(this.camera.fov) * .5;
      const distance = Math.max(3.5, depth + Math.max(horizontal / (Math.tan(halfFov) * this.camera.aspect) * 1.2, vertical / Math.tan(halfFov) * 1.3));
      this.desired.set(this.target.x + sinYaw * cosPitch * distance, this.target.y + sinPitch * distance, this.target.z + cosYaw * cosPitch * distance);
    } else if (view.mode === 'title' || !player) {
      const a = view.reducedMotion ? .35 : .35 + Math.sin(time * .045) * .15;
      this.desired.set(Math.sin(a) * 23, 10.5, Math.cos(a) * 23);
      this.target.set(0, 2, -4);
    } else {
      const enemy = world.actors.find(a => a.side === 'enemy' && a.hp > 0);
      let yaw = view.cameraYaw;
      if (view.lockOn && enemy) yaw = Math.atan2(player.pos.x - enemy.pos.x, player.pos.z - enemy.pos.z);
      const pitch = clamp(view.cameraPitch, .12, 1.05);
      const distance = innerWidth < 650 ? 10.5 : 8.7;
      const reach = distance * Math.cos(pitch);
      this.target.set(player.pos.x, 1.25, player.pos.z);
      if (view.lockOn && enemy) {
        this.target.x += (enemy.pos.x - player.pos.x) * .2;
        this.target.z += (enemy.pos.z - player.pos.z) * .2;
      }
      this.desired.set(player.pos.x + Math.sin(yaw) * reach, 1.6 + distance * Math.sin(pitch), player.pos.z + Math.cos(yaw) * reach);
      // Short combat obstacles can be viewed from above. Tall Hall columns use segment clipping below.
      if (world.mode !== 'realm') for (const o of world.obstacles) {
        const vx = this.desired.x - this.target.x, vz = this.desired.z - this.target.z;
        const projection = clamp(((o.x - this.target.x) * vx + (o.z - this.target.z) * vz) / Math.max(.01, vx * vx + vz * vz), 0, 1);
        if (projection > .1 && Math.hypot(this.target.x + vx * projection - o.x, this.target.z + vz * projection - o.z) < o.r + .5) this.desired.y = Math.max(this.desired.y, 5);
      }
    }
    const blend = view.mode === 'inspect' || view.mode === 'construction' || view.mode === 'replay' || view.reducedMotion || this.lastMode !== view.mode ? 1 : 1 - Math.exp(-Math.min(dt, .1) * 8);
    if (blend === 1) this.camera.position.copy(this.desired); else this.camera.position.lerp(this.desired, blend);
    if (world.mode === 'realm' || blend === 1) this.cameraTarget.copy(this.target); else this.cameraTarget.lerp(this.target, blend);
    this.cameraObstructed = false;
    if (world.mode === 'realm' && view.mode !== 'inspect') {
      // Clip the final smoothed camera as well, so damping cannot carry it through a column.
      const fraction = hallCameraFraction(this.cameraTarget, this.camera.position);
      if (fraction < 1) { this.camera.position.lerpVectors(this.cameraTarget, this.camera.position, fraction); this.cameraObstructed = true; }
    }
    this.camera.lookAt(this.cameraTarget); this.lastMode = view.mode;
  }

  setQuality(quality: Quality): void {
    if (!Object.hasOwn(QUALITY_PROFILES, quality)) throw new Error('Unknown graphics quality: ' + quality);
    this.quality = quality;
    const profile = QUALITY_PROFILES[quality], shadows = profile.shadowMapSize > 0;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, profile.pixelRatio));
    if (!shadows || this.keyLight.shadow.mapSize.x !== profile.shadowMapSize) {
      this.keyLight.shadow.map?.dispose(); this.keyLight.shadow.map = null;
      this.keyLight.shadow.mapPass?.dispose(); this.keyLight.shadow.mapPass = null;
      if (shadows) this.keyLight.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
      this.keyLight.shadow.needsUpdate = true; this.renderer.shadowMap.needsUpdate = true;
    }
    this.renderer.shadowMap.enabled = shadows; this.keyLight.castShadow = shadows;
    this.stars.visible = profile.stars;
    this.resize();
  }

  getQuality(): Quality { return this.quality; }

  graphicsSettings(): { quality: Quality; pixelRatio: number; shadows: boolean; shadowMapSize: number; effectLimit: number; stars: boolean; antialias: boolean } {
    return { quality: this.quality, pixelRatio: this.renderer.getPixelRatio(), shadows: this.renderer.shadowMap.enabled,
      shadowMapSize: this.renderer.shadowMap.enabled ? this.keyLight.shadow.mapSize.x : 0, effectLimit: QUALITY_PROFILES[this.quality].effectLimit,
      stars: this.stars.visible, antialias: this.renderer.getContext().getContextAttributes()?.antialias ?? false };
  }

  resize(): void {
    const width = this.renderer.domElement.clientWidth || innerWidth, height = this.renderer.domElement.clientHeight || innerHeight;
    this.renderer.setSize(width, height, false); this.camera.aspect = width / height; this.camera.updateProjectionMatrix();
  }

  stats(): { calls: number; triangles: number; geometries: number; textures: number; programs: number; graphics: ReturnType<GameView['graphicsSettings']>; camera: { x: number; y: number; z: number; targetX: number; targetY: number; targetZ: number; obstructionLimited: boolean; mode: string } } {
    const i = this.renderer.info;
    return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length ?? 0,
      graphics: this.graphicsSettings(), camera: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z,
        targetX: this.cameraTarget.x, targetY: this.cameraTarget.y, targetZ: this.cameraTarget.z, obstructionLimited: this.cameraObstructed, mode: this.lastMode } };
  }

  dispose(): void {
    if (this.disposed) return; this.disposed = true;
    window.removeEventListener('resize', this.onResize);
    this.clearArchivePage();
    this.scene.traverse(object => { if (object instanceof THREE.InstancedMesh) object.dispose(); });
    this.geometry.forEach(g => g.dispose()); this.materials.forEach(m => m.dispose()); this.textures.forEach(t => t.dispose());
    this.environment.dispose(); this.renderer.dispose(); this.scene.clear();
    this.geometry.clear(); this.materials.clear(); this.textures.clear();
  }
}
