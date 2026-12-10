import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Actor, Quality, ViewState, World } from './types';
import { abilityById, buildStyle, weaponById } from './data';
import { angleDelta, dist, lineOfSight } from './combat';

const GOLD = 0xd8b875;
const PALE = 0xb9d6df;
const CYAN = 0x6ce4f0;
const TAU = Math.PI * 2;
const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = THREE.MathUtils.clamp;

type Rig = {
  root: THREE.Group; torso: THREE.Group; head: THREE.Group;
  leftArm: THREE.Group; rightArm: THREE.Group; leftLeg: THREE.Group; rightLeg: THREE.Group;
  cloak: THREE.Mesh; weapon: THREE.Group; offhand: THREE.Group | null; shield: THREE.Group; glow: THREE.Mesh;
  telegraph: THREE.Mesh; telegraphPath: THREE.Mesh; warning: THREE.Mesh; ring: THREE.Mesh;
  statuses: Record<string, THREE.Mesh | THREE.InstancedMesh>;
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
  private disposed = false;
  private readonly onResize = () => this.resize();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x071019);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.3;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.fog = new THREE.FogExp2(0x0d1b28, .0095);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.environment = pmrem.fromScene(room, .04);
    room.dispose(); pmrem.dispose();
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = .6;

    this.scene.add(new THREE.HemisphereLight(0xb3d4e6, 0x101622, 2.35));
    this.keyLight = new THREE.DirectionalLight(0xffe2b3, 3.4);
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
    const rim = new THREE.DirectionalLight(0x6dbace, 2.4);
    rim.position.set(8, 16, -22); this.scene.add(rim);
    const floorLight = new THREE.PointLight(0x70cfeb, 20, 32, 2);
    floorLight.position.set(0, 5, -9); this.scene.add(floorLight);

    this.scene.add(this.arena, this.architecture, this.obstacleGroup);
    this.buildArena(); this.buildArchitecture();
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
    const basalt = this.metal('basalt', 0x1e2a34, .6, .28);
    const trim = this.metal('gold', GOLD, .85, .26);
    const paleStone = this.metal('pale-stone', 0x596675, .38, .52);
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
    const stone = this.metal('architecture', 0x293847, .32, .57);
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

  private makeRig(actor: Actor, slot: number): Rig {
    const build = actor.build, enemy = actor.side === 'enemy';
    const style = actor.ai?.style ?? buildStyle(build);
    const tint = enemy ? ({ edge: 0xd7a17e, bulwark: 0xb69e86, distance: 0x9cc2b9, conduit: 0xa9a2d8 }[style]) : 0xbacbd5;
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
    return { root, torso, head, leftArm, rightArm, leftLeg, rightLeg, cloak, weapon, offhand, shield, glow, telegraph, telegraphPath, warning, ring, statuses, key: this.rigKey(actor), phase: slot * 1.7 };
  }

  private rigKey(a: Actor): string { return JSON.stringify([a.side, a.build.armor, a.build.weapons[a.build.activeWeapon], a.ai?.style ?? buildStyle(a.build), a.build.abilities.map(id => abilityById(id).style).sort()]); }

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
      this.cylinder(p, this.metal('basalt', 0x1e2a34, .6, .28), 0, .7, 0, o.r, 1.4, .82, 8);
      this.cylinder(p, this.metal('gold', GOLD, .85, .26), 0, 1.38, 0, o.r * .87, .07, 1, 8);
      this.obstacleGroup.add(p);
    }
  }

  render(world: World, alpha: number, time: number, view: ViewState, dt: number): void {
    if (this.disposed) return;
    const inspecting = view.mode === 'inspect';
    const inspectionIndex = inspecting ? world.actors.findIndex(actor => actor.side === 'enemy') : -1;
    this.renderer.getSize(this.viewportSize);
    const bottom = inspecting ? clamp(Math.ceil(view.inspectionBottom ?? 0), 0, Math.max(0, this.viewportSize.y - 1)) : 0;
    const viewportHeight = Math.max(1, this.viewportSize.y - bottom);
    this.renderer.setViewport(0, bottom, this.viewportSize.x, viewportHeight);
    const aspect = this.viewportSize.x / viewportHeight;
    if (this.camera.aspect !== aspect) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }
    this.arena.scale.set(world.arenaRadius / 14, 1, world.arenaRadius / 14);
    this.syncObstacles(world);
    // A close model review has no foreground pillars or unrelated combatants.
    this.architecture.visible = !inspecting; this.obstacleGroup.visible = !inspecting;
    for (let i = 0; i < world.actors.length; i++) {
      const actor = world.actors[i]; let rig = this.rigs[i];
      if (!rig || rig.key !== this.rigKey(actor)) {
        if (rig) this.removeRig(rig, i);
        rig = this.makeRig(actor, i); this.rigs[i] = rig;
      }
      rig.root.visible = !inspecting || i === inspectionIndex;
      if (!rig.root.visible) { rig.telegraph.visible = rig.telegraphPath.visible = rig.warning.visible = false; continue; }
      this.animateRig(rig, actor, inspecting ? 1 : alpha, inspecting ? 0 : time, dt, view.reducedMotion || inspecting, world);
      if (inspecting) {
        rig.root.rotation.y = actor.facing;
        rig.telegraph.visible = rig.telegraphPath.visible = rig.warning.visible = rig.ring.visible = rig.glow.visible = false;
      }
    }
    for (let i = world.actors.length; i < this.rigs.length; i++) { this.rigs[i].root.visible = false; this.rigs[i].telegraph.visible = false; this.rigs[i].telegraphPath.visible = false; this.rigs[i].warning.visible = false; }
    const projectiles = inspecting ? [] : world.projectiles.slice(0, 96);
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
    const effectLimit = this.quality === 'low' ? 20 : 48;
    for (let i = 0; i < this.effectPool.length; i++) {
      const mesh = this.effectPool[i], e = world.effects[i]; mesh.visible = !inspecting && !!e && i < effectLimit;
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
    this.updateCamera(world, view, time, dt);
    this.renderer.render(this.scene, this.camera);
  }

  private updateCamera(world: World, view: ViewState, time: number, dt: number): void {
    const player = world.actors[0];
    const inspectionIndex = view.mode === 'inspect' ? world.actors.findIndex(actor => actor.side === 'enemy') : -1;
    if (inspectionIndex >= 0) {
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
      // Collision pillars are also camera obstructions. Raise/shorten the view before crossing them.
      for (const o of world.obstacles) {
        const vx = this.desired.x - this.target.x, vz = this.desired.z - this.target.z;
        const projection = clamp(((o.x - this.target.x) * vx + (o.z - this.target.z) * vz) / Math.max(.01, vx * vx + vz * vz), 0, 1);
        if (projection > .1 && Math.hypot(this.target.x + vx * projection - o.x, this.target.z + vz * projection - o.z) < o.r + .5) this.desired.y = Math.max(this.desired.y, 5);
      }
    }
    const blend = view.mode === 'inspect' || view.reducedMotion || this.lastMode !== view.mode ? 1 : 1 - Math.exp(-Math.min(dt, .1) * 8);
    this.camera.position.lerp(this.desired, blend);
    this.cameraTarget.lerp(this.target, blend);
    this.camera.lookAt(this.cameraTarget); this.lastMode = view.mode;
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, quality === 'low' ? 1 : quality === 'medium' ? 1.5 : 2));
    this.renderer.shadowMap.enabled = quality !== 'low';
    this.keyLight.castShadow = quality !== 'low';
    this.stars.visible = quality !== 'low';
    this.resize();
  }

  resize(): void {
    const width = this.renderer.domElement.clientWidth || innerWidth, height = this.renderer.domElement.clientHeight || innerHeight;
    this.renderer.setSize(width, height, false); this.camera.aspect = width / height; this.camera.updateProjectionMatrix();
  }

  stats(): { calls: number; triangles: number; geometries: number; textures: number; programs: number } {
    const i = this.renderer.info;
    return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length ?? 0 };
  }

  dispose(): void {
    if (this.disposed) return; this.disposed = true;
    window.removeEventListener('resize', this.onResize);
    this.geometry.forEach(g => g.dispose()); this.materials.forEach(m => m.dispose()); this.textures.forEach(t => t.dispose());
    this.environment.dispose(); this.renderer.dispose(); this.scene.clear();
    this.geometry.clear(); this.materials.clear(); this.textures.clear();
  }
}
