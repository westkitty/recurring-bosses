export type V2 = { x: number; z: number };
export type Style = 'edge' | 'bulwark' | 'distance' | 'conduit';
export type Armor = 'light' | 'balanced' | 'heavy';
export type Charm = 'vigor' | 'focus' | 'edge' | 'flow';
export type Build = {
  weapons: [string, string]; activeWeapon: 0 | 1; abilities: string[];
  armor: Armor; charm: Charm; upgrades: { power: number; vitality: number; haste: number };
};
export type Weapon = {
  id: string; name: string; description: string; style: Style; kind: string;
  damage: number; cost: number; windup: number; active: number; recovery: number;
  range: number; arc: number; stagger: number; knockback: number;
  shots: number; projectileSpeed: number; pierce: number; color: number;
};
export type Ability = {
  id: string; name: string; description: string; style: Style; icon: string;
  cost: number; cooldown: number; windup: number; recovery: number;
  range: number; damage: number; color: number;
  policy: { role: 'attack' | 'defend' | 'move' | 'heal' | 'control'; minRange: number; maxRange: number; treatment: string };
};
export type ActionState = { id: string; kind: 'weapon' | 'ability'; elapsed: number; windup: number; active: number; recovery: number; facing: number; hitIds: string[]; fired: boolean; combo: number };
export type Actor = {
  id: string; label: string; side: 'player' | 'enemy'; pos: V2; prev: V2; facing: number;
  hp: number; maxHp: number; stamina: number; maxStamina: number; poise: number; maxPoise: number;
  build: Build; state: 'idle' | 'windup' | 'active' | 'recover' | 'dodge' | 'stagger' | 'dead';
  queued: { skill:number|null; dodge:boolean; swap:boolean; expires:number } | null;
  action: ActionState | null; stateTime: number; invulnerable: number; flash: number;
  guarding: boolean; guardTime: number; combo: number; lastAttack: number; dodgeDir: V2;
  cooldowns: Record<string, number>; statuses: Record<string, number>;
  ai: { nextDecision: number; intent: Intent; preferredRange: number; style: Style; reaction: number; strafe: number; lastContact?: number; observedDamage?: number } | null;
  metrics: { damageDealt: number; damageTaken: number; blocks: number; dodges: number; attacks: number; abilities: Record<string, number> };
};
export type Intent = { moveX: number; moveZ: number; attack: boolean; block: boolean; dodge: boolean; skill: number | null; swap: boolean; aim?: number };
export type Projectile = { id: number; owner: string; actionId?: string; x: number; z: number; px: number; pz: number; dx: number; dz: number; speed: number; damage: number; radius: number; ttl: number; pierce: number; hitIds: string[]; kind: string; color: number; status?: string; returning?: boolean; age: number };
export type Effect = { id: number; kind: string; x: number; z: number; radius: number; ttl: number; maxTtl: number; color: number; angle?: number; text?: string };
export type CombatEvent = { tick: number; type: string; actor: string; target?: string; value?: number; action?: string; x: number; z: number };
export type World = { actors: Actor[]; projectiles: Projectile[]; effects: Effect[]; events: CombatEvent[]; time: number; tick: number; mode: 'realm' | 'practice' | 'campaign' | 'exhibition'; result: 'running' | 'victory' | 'defeat'; arenaRadius: number; obstacles: Array<V2 & {r:number}>; seed: number };
export type ViewState = { mode: 'title' | 'realm' | 'combat' | 'construction' | 'replay' | 'inspect'; lockOn: boolean; reducedMotion: boolean; cameraYaw: number; cameraPitch: number; constructionProgress?: number; constructionChampionId?: string; inspectionBottom?: number };
export type Quality = 'low' | 'medium' | 'high';
export type Encounter = { kind: 'baseline' | 'champion'; id: string };
export type BattleRecord = { index: number; opponentId: string; duration: number; damageDealt: number; damageTaken: number; weapons: [string, string]; abilities: string[] };
export type Campaign = { schemaVersion: 1; id: string; seed: number; startedAt: string; build: Build; bout: number; status: 'ready' | 'reward' | 'complete'; encounters: Encounter[]; victories: BattleRecord[] };
export type Champion = { schemaVersion: 1; id: string; campaignId: string; generation: number; seed: number; createdAt: string; build: Build; style: Style; styleInfluences: Record<Style, number>; strengths: string[]; weaknesses: string[]; synergies: string[]; parentIds: string[]; victories: number; sourceVictories: BattleRecord[]; fingerprint: string };
export type SaveData = { schemaVersion: 1; champions: Champion[]; activeCampaign: Campaign | null; completedCampaignIds: string[] };
