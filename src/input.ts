import type { Intent } from './types';

export type InputFrame = Intent & { lock: boolean; pause: boolean; interact: boolean };

export const DEFAULT_BINDINGS: Readonly<Record<string, string>> = Object.freeze({
  forward: 'KeyW', backward: 'KeyS', left: 'KeyA', right: 'KeyD',
  attack: 'Space', block: 'KeyR', dodge: 'ShiftLeft',
  skill1: 'Digit1', skill2: 'Digit2', skill3: 'Digit3', skill4: 'Digit4',
  swap: 'KeyQ', lock: 'Tab', pause: 'Escape', interact: 'KeyE',
  lookLeft: 'KeyJ', lookRight: 'KeyL', lookUp: 'KeyI', lookDown: 'KeyK'
});

const HELD_ACTIONS = new Set(['forward', 'backward', 'left', 'right', 'attack', 'block', 'lookLeft', 'lookRight', 'lookUp', 'lookDown']);
const GAMEPAD_ACTIONS: Readonly<Record<number, string>> = Object.freeze({
  0: 'dodge', 1: 'swap', 2: 'skill1', 3: 'skill2', 4: 'skill3', 5: 'skill4',
  9: 'pause', 11: 'lock', 12: 'interact'
});
const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
const neutral = (): InputFrame => ({ moveX: 0, moveZ: 0, attack: false, block: false, dodge: false, skill: null, swap: false, lock: false, pause: false, interact: false });

function editable(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('input, textarea, select, button, a[href], [contenteditable="true"], [role="textbox"]'));
}

/** Converts device events into named intents. This class never writes gameplay state. */
export class GameInput {
  yaw = 0;
  pitch = 0.45;
  sensitivity = 1;
  bindings: Record<string, string> = { ...DEFAULT_BINDINGS };
  activeGamepadName = '';

  private enabled = true;
  private disposed = false;
  private keys = new Set<string>();
  private pulses = new Set<string>();
  private mouseAttack = false;
  private mouseBlock = false;
  private canvasCaptures = new Set<number>();
  private lookPointer: { id: number; x: number; y: number } | null = null;
  private touchPointers = new Map<number, { action: string; element: HTMLElement }>();
  private joystick: { id: number; element: HTMLElement; x: number; y: number } | null = null;
  private stick = { x: 0, z: 0 };
  private touchHeld = new Set<string>();
  private touchRoot: HTMLDivElement | null = null;
  private touchKnob: HTMLSpanElement | null = null;
  private touchAbilityNames: string[] = [];
  private touchCanInteract = false;
  private listeners: Array<() => void> = [];
  private touchListeners: Array<() => void> = [];
  private gamepadPrevious: boolean[] = [];
  private gamepadIdentity = '';
  private gamepadArmed = true;
  private lastReadTime = performance.now();
  private originalTouchAction: string;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.originalTouchAction = canvas.style.touchAction;
    canvas.style.touchAction = 'none';
    this.listen(window, 'keydown', event => this.keyDown(event as KeyboardEvent));
    this.listen(window, 'keyup', event => this.keyUp(event as KeyboardEvent));
    this.listen(window, 'blur', () => this.reset());
    this.listen(document, 'visibilitychange', () => { if (document.hidden) this.reset(); });
    this.listen(canvas, 'pointerdown', event => this.pointerDown(event as PointerEvent));
    this.listen(window, 'pointermove', event => this.pointerMove(event as PointerEvent));
    this.listen(window, 'pointerup', event => this.pointerEnd(event as PointerEvent));
    this.listen(window, 'pointercancel', event => this.pointerEnd(event as PointerEvent, true));
    this.listen(canvas, 'lostpointercapture', event => this.pointerEnd(event as PointerEvent, true));
    this.listen(canvas, 'contextmenu', event => { if (this.enabled) event.preventDefault(); });
    this.listen(canvas, 'dblclick', event => {
      if (!this.enabled || !(event instanceof MouseEvent) || event.button !== 0 || !canvas.requestPointerLock) return;
      try { Promise.resolve(canvas.requestPointerLock()).catch(() => {}); } catch { /* Camera drag remains available. */ }
    });
    this.listen(document, 'pointerlockchange', () => { if (document.pointerLockElement !== canvas) this.reset(); });
    this.listen(window, 'gamepaddisconnected', () => {
      this.gamepadPrevious = []; this.gamepadIdentity = ''; this.activeGamepadName = '';
    });
  }

  private listen(target: EventTarget, type: string, handler: EventListener, touch = false): void {
    target.addEventListener(type, handler, { passive: false });
    (touch ? this.touchListeners : this.listeners).push(() => target.removeEventListener(type, handler));
  }

  private equivalent(code: string): string { return code === 'ShiftRight' ? 'ShiftLeft' : code; }

  private actionForCode(code: string): string | undefined {
    return Object.keys(this.bindings).find(action => this.equivalent(this.bindings[action]) === this.equivalent(code));
  }

  private keyDown(event: KeyboardEvent): void {
    if (this.disposed || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const action = this.actionForCode(event.code);
    if (editable(event.target) && action !== 'pause') return;
    if (!action || (!this.enabled && action !== 'pause')) return;
    event.preventDefault();
    if (!event.repeat) this.pulses.add(action);
    if (this.enabled && HELD_ACTIONS.has(action)) this.keys.add(event.code);
  }

  private keyUp(event: KeyboardEvent): void { this.keys.delete(event.code); }

  private held(action: string): boolean {
    for (const code of this.keys) if (this.actionForCode(code) === action) return true;
    return this.touchHeld.has(action);
  }

  private capture(element: HTMLElement, pointerId: number): void {
    try { element.setPointerCapture(pointerId); if (element === this.canvas) this.canvasCaptures.add(pointerId); } catch { /* Window end/cancel handlers still clear state. */ }
  }

  private release(element: HTMLElement, pointerId: number): void {
    if (element === this.canvas) this.canvasCaptures.delete(pointerId);
    try { if (element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId); } catch { /* Detached element. */ }
  }

  private pointerDown(event: PointerEvent): void {
    if (!this.enabled || this.disposed) return;
    if (event.pointerType === 'mouse') {
      if (event.button === 0) { this.mouseAttack = true; this.pulses.add('attack'); }
      else if (event.button === 2) { this.mouseBlock = true; this.pulses.add('block'); }
      else if (event.button === 1) this.lookPointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
      this.capture(this.canvas, event.pointerId);
      event.preventDefault();
    } else if (!this.lookPointer && event.clientX >= this.canvas.getBoundingClientRect().left + this.canvas.clientWidth * 0.35) {
      this.lookPointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
      this.capture(this.canvas, event.pointerId);
      event.preventDefault();
    }
  }

  private look(dx: number, dy: number): void {
    const scale = clamp(Number.isFinite(this.sensitivity) ? this.sensitivity : 1, 0.2, 3) * 0.004;
    this.yaw = ((this.yaw - dx * scale + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    this.pitch = clamp(this.pitch + dy * scale, 0.12, 1.12);
  }

  private pointerMove(event: PointerEvent): void {
    if (!this.enabled || this.disposed) return;
    if (document.pointerLockElement === this.canvas && event.pointerType === 'mouse') {
      this.look(event.movementX, event.movementY);
      return;
    }
    if (this.joystick?.id === event.pointerId) {
      const dx = event.clientX - this.joystick.x, dy = event.clientY - this.joystick.y;
      const length = Math.hypot(dx, dy), maxRadius = 43;
      const scale = Math.min(length, maxRadius) / Math.max(1, length);
      this.stick.x = dx * scale / maxRadius;
      this.stick.z = dy * scale / maxRadius;
      if (this.touchKnob) this.touchKnob.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;
      event.preventDefault();
    } else if (this.lookPointer?.id === event.pointerId) {
      this.look(event.clientX - this.lookPointer.x, event.clientY - this.lookPointer.y);
      this.lookPointer.x = event.clientX; this.lookPointer.y = event.clientY;
      event.preventDefault();
    }
  }

  private pointerEnd(event: PointerEvent, cancelled = false): void {
    if (this.lookPointer?.id === event.pointerId) {
      if (cancelled || event.pointerType !== 'mouse' || event.button === 1 || !(event.buttons & 4)) {
        this.lookPointer = null; this.release(this.canvas, event.pointerId);
      }
    }
    if (event.pointerType === 'mouse') {
      this.mouseAttack = !cancelled && Boolean(event.buttons & 1);
      this.mouseBlock = !cancelled && Boolean(event.buttons & 2);
      if (cancelled || !event.buttons) this.release(this.canvas, event.pointerId);
    }
    if (this.joystick?.id === event.pointerId) {
      const stick = this.joystick; this.joystick = null;
      this.stick.x = 0; this.stick.z = 0;
      if (this.touchKnob) this.touchKnob.style.transform = 'translate(0, 0)';
      this.release(stick.element, event.pointerId);
    }
    const touch = this.touchPointers.get(event.pointerId);
    if (touch) {
      this.touchPointers.delete(event.pointerId);
      if (![...this.touchPointers.values()].some(item => item.action === touch.action)) this.touchHeld.delete(touch.action);
      if (![...this.touchPointers.values()].some(item => item.element === touch.element)) touch.element.classList.remove('pressed');
      this.release(touch.element, event.pointerId);
    }
  }

  private pollGamepad(delta: number): { x: number; z: number; attack: boolean; block: boolean } {
    const result = { x: 0, z: 0, attack: false, block: false };
    let pad: Gamepad | undefined;
    try { pad = Array.from(navigator.getGamepads?.() ?? []).find((item): item is Gamepad => Boolean(item?.connected && item.mapping === 'standard')); } catch { return result; }
    if (!pad) { this.activeGamepadName = ''; this.gamepadIdentity = ''; this.gamepadPrevious = []; return result; }
    const identity = `${pad.index}:${pad.id}`;
    if (identity !== this.gamepadIdentity) { this.gamepadPrevious = []; this.gamepadIdentity = identity; }
    this.activeGamepadName = pad.id;
    const buttons = pad.buttons.map(button => button.pressed || button.value > 0.4);
    const axis = (index: number): number => Number.isFinite(pad!.axes[index]) ? pad!.axes[index] : 0;
    const idle = buttons.every(value => !value) && pad.axes.every(value => Math.abs(value) < 0.18);
    if (!this.gamepadArmed) {
      if (idle) this.gamepadArmed = true;
      this.gamepadPrevious = buttons;
      return result;
    }
    for (const [index, action] of Object.entries(GAMEPAD_ACTIONS)) {
      if (buttons[Number(index)] && !this.gamepadPrevious[Number(index)] && (this.enabled || action === 'pause')) this.pulses.add(action);
    }
    this.gamepadPrevious = buttons;
    if (!this.enabled) return result;
    const x = axis(0), z = axis(1), length = Math.hypot(x, z);
    if (length > 0.18) {
      const scaled = Math.min(1, (length - 0.18) / 0.82);
      result.x = x / length * scaled; result.z = z / length * scaled;
    }
    const lookX = Math.abs(axis(2)) > 0.18 ? axis(2) : 0;
    const lookY = Math.abs(axis(3)) > 0.18 ? axis(3) : 0;
    this.look(lookX * delta * 600, lookY * delta * 360);
    result.attack = Boolean(buttons[7]); result.block = Boolean(buttons[6]);
    return result;
  }

  /** Once per simulation step. Pulses are consumed once; held intent is repeated. */
  read(): InputFrame {
    const frame = neutral();
    if (this.disposed) return frame;
    const now = performance.now();
    const delta = clamp((now - this.lastReadTime) / 1000, 0, 0.05);
    this.lastReadTime = now;
    const pad = this.pollGamepad(delta);
    frame.pause = this.pulses.has('pause');
    if (this.enabled) {
      frame.moveX = Number(this.held('right')) - Number(this.held('left')) + this.stick.x + pad.x;
      frame.moveZ = Number(this.held('backward')) - Number(this.held('forward')) + this.stick.z + pad.z;
      const length = Math.hypot(frame.moveX, frame.moveZ);
      if (length > 1) { frame.moveX /= length; frame.moveZ /= length; }
      frame.attack = this.held('attack') || this.mouseAttack || pad.attack || this.pulses.has('attack');
      frame.block = this.held('block') || this.mouseBlock || pad.block || this.pulses.has('block');
      frame.dodge = this.pulses.has('dodge');
      for (let i = 0; i < 4; i++) if (this.pulses.has(`skill${i + 1}`)) { frame.skill = i; break; }
      frame.swap = this.pulses.has('swap'); frame.lock = this.pulses.has('lock'); frame.interact = this.pulses.has('interact');
      const lookX = Number(this.held('lookRight')) - Number(this.held('lookLeft'));
      const lookY = Number(this.held('lookDown')) - Number(this.held('lookUp'));
      this.look(lookX * delta * 480, lookY * delta * 300);
    }
    this.pulses.clear();
    return frame;
  }

  setEnabled(value: boolean): void {
    if (this.enabled === value) return;
    this.enabled = value; this.reset();
    if (this.touchRoot) this.touchRoot.hidden = !value;
    if (!value && document.pointerLockElement === this.canvas) document.exitPointerLock?.();
  }

  /** Match touch actions to the equipped slots and the current interaction context. */
  setTouchContext(abilityNames: string[], canInteract: boolean): void {
    if (this.disposed) return;
    this.touchAbilityNames = abilityNames.slice(0, 4).map(name => name.trim());
    this.touchCanInteract = canInteract;
    if (!this.touchRoot) return;
    for (let i = 0; i < 4; i++) {
      const action = `skill${i + 1}`;
      const button = this.touchRoot.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!;
      const name = this.touchAbilityNames[i] ?? '';
      button.hidden = !name;
      button.disabled = !name;
      button.querySelector<HTMLElement>('.champion-touch-skill-name')!.textContent = name;
      button.setAttribute('aria-label', name ? `Use ${name} (ability ${i + 1})` : `Ability ${i + 1} unavailable`);
      button.title = name;
      if (!name) this.pulses.delete(action);
    }
    const interact = this.touchRoot.querySelector<HTMLButtonElement>('[data-action="interact"]')!;
    interact.hidden = !canInteract;
    interact.disabled = !canInteract;
    if (!canInteract) this.pulses.delete('interact');
  }

  rebind(action: string, key: string): void {
    if (!Object.hasOwn(DEFAULT_BINDINGS, action)) throw new Error(`Unknown action: ${action}`);
    if (key === 'Tab' && action !== 'lock') throw new Error('Tab is reserved for target lock and keyboard menu navigation. Choose another key.');
    if (!/^(Key[A-Z]|Digit[0-9]|Arrow(Up|Down|Left|Right)|Space|Tab|Escape|Shift(Left|Right)|Enter|Backquote|Minus|Equal|Bracket(Left|Right)|Backslash|Semicolon|Quote|Comma|Period|Slash)$/.test(key)) throw new Error('Choose a letter, number, arrow, Shift, or punctuation key.');
    const conflict = Object.entries(this.bindings).find(([name, code]) => name !== action && this.equivalent(code) === this.equivalent(key));
    if (conflict) throw new Error(`${key} is already assigned to ${conflict[0]}.`);
    this.reset(); this.bindings[action] = key;
  }

  reset(): void {
    this.keys.clear(); this.pulses.clear(); this.mouseAttack = false; this.mouseBlock = false;
    const look = this.lookPointer; this.lookPointer = null;
    if (look) this.release(this.canvas, look.id);
    for (const id of this.canvasCaptures) this.release(this.canvas, id);
    const stick = this.joystick; this.joystick = null;
    if (stick) this.release(stick.element, stick.id);
    for (const [id, item] of this.touchPointers) { item.element.classList.remove('pressed'); this.release(item.element, id); }
    this.touchPointers.clear(); this.touchHeld.clear();
    this.stick.x = 0; this.stick.z = 0;
    if (this.touchKnob) this.touchKnob.style.transform = 'translate(0, 0)';
    this.gamepadArmed = false; this.lastReadTime = performance.now();
  }

  /** Mount once outside a menu subtree that is replaced during navigation. */
  createTouchControls(parent: HTMLElement): void {
    if (this.disposed) return;
    this.reset();
    this.touchListeners.splice(0).forEach(remove => remove());
    this.touchRoot?.remove();
    const root = document.createElement('div');
    root.className = 'champion-touch'; root.hidden = !this.enabled;
    root.innerHTML = `<style>
      .champion-touch{position:fixed;inset:0;z-index:30;pointer-events:none;display:none;font:11px/1.1 system-ui,sans-serif;color:#f2ead8;user-select:none;-webkit-user-select:none;touch-action:none}
      .champion-touch[hidden],.champion-touch [hidden]{display:none!important}
      @media(pointer:coarse),(max-width:800px){.champion-touch{display:block}}
      .champion-touch button{pointer-events:auto;touch-action:none;border:1px solid #d7bd8270;border-radius:50%;background:#101c2bc9;backdrop-filter:blur(4px);color:inherit;padding:0;display:grid;place-items:center;min-width:44px;min-height:44px;font:inherit;box-shadow:0 2px 20px #0004}
      .champion-touch button:focus-visible{outline:2px solid #f2db9b;outline-offset:3px}
      .champion-touch button.pressed{background:#7b6545cf;border-color:#f2db9b;transform:scale(.93)}
      .champion-touch-stick{pointer-events:auto;position:absolute;left:max(22px,env(safe-area-inset-left));bottom:calc(28px + env(safe-area-inset-bottom));width:126px;height:126px;border-radius:50%;border:1px solid #c9d8e333;background:#14203070;touch-action:none;display:grid;place-items:center}
      .champion-touch-stick:before{content:'MOVE';position:absolute;bottom:12px;letter-spacing:.2em;font-size:8px;color:#c9d8e377}
      .champion-touch-knob{width:46px;height:46px;border-radius:50%;background:#b6cbd03a;border:1px solid #deeadf6b;pointer-events:none}
      .champion-touch-actions{position:absolute;right:max(16px,env(safe-area-inset-right));bottom:calc(19px + env(safe-area-inset-bottom));width:206px;height:177px}
      .champion-touch-actions button{position:absolute;width:48px;height:48px}
      .champion-touch-actions [data-action=attack]{right:0;bottom:48px;width:70px;height:70px;border-color:#edd399aa;background:#59462dbf;font-size:12px}
      .champion-touch-actions [data-action=block]{right:75px;bottom:94px}
      .champion-touch-actions [data-action=dodge]{right:78px;bottom:41px}
      .champion-touch-actions [data-action=swap]{right:132px;bottom:65px}
      .champion-touch-actions [data-action=lock]{right:22px;bottom:124px;width:44px;height:44px}
      .champion-touch-skills{position:absolute;left:0;right:0;bottom:0;display:flex;gap:6px;justify-content:flex-end}
      .champion-touch-skills button{position:static;width:42px;height:42px;min-width:42px;min-height:42px;border-radius:12px;padding:3px 2px;grid-template-rows:auto 1fr;gap:2px}
      .champion-touch-skill-number{font-size:9px;color:#d7bd82}
      .champion-touch-skill-name{font-size:7px;line-height:1.05;overflow-wrap:anywhere}
      .champion-touch-menu{position:absolute;right:max(16px,env(safe-area-inset-right));top:calc(72px + env(safe-area-inset-top));display:flex;gap:8px}
      .champion-touch-menu button{width:44px;height:44px;font-size:10px}
      @media(max-width:500px){.champion-touch-stick{width:110px;height:110px;left:16px;bottom:25px}.champion-touch-actions{transform:scale(.88);transform-origin:bottom right;right:12px}}
      @media(prefers-reduced-motion:reduce){.champion-touch button.pressed{transform:none}}
    </style>
    <div class="champion-touch-stick" aria-label="Movement joystick" role="group"><span class="champion-touch-knob"></span></div>
    <div class="champion-touch-actions">
      <button type="button" data-action="attack" aria-label="Hold to attack">Strike</button>
      <button type="button" data-action="block" aria-label="Hold to block">Guard</button>
      <button type="button" data-action="dodge" aria-label="Dodge">Evade</button>
      <button type="button" data-action="swap" aria-label="Swap weapon">Swap</button>
      <button type="button" data-action="lock" aria-label="Toggle target lock">Lock</button>
      <div class="champion-touch-skills">${[1, 2, 3, 4].map(i => `<button type="button" data-action="skill${i}" aria-label="Ability ${i} unavailable" hidden disabled><span class="champion-touch-skill-number" aria-hidden="true">${i}</span><span class="champion-touch-skill-name"></span></button>`).join('')}</div>
    </div>
    <div class="champion-touch-menu"><button type="button" data-action="interact" aria-label="Interact or inspect" hidden disabled>Inspect</button><button type="button" data-action="pause" aria-label="Pause game">Pause</button></div>`;
    parent.append(root); this.touchRoot = root;
    this.touchKnob = root.querySelector<HTMLSpanElement>('.champion-touch-knob');
    this.setTouchContext(this.touchAbilityNames, this.touchCanInteract);
    const joystick = root.querySelector<HTMLElement>('.champion-touch-stick')!;
    this.listen(joystick, 'pointerdown', event => {
      const e = event as PointerEvent;
      if (!this.enabled || this.joystick) return;
      e.preventDefault(); e.stopPropagation();
      const box = joystick.getBoundingClientRect();
      this.joystick = { id: e.pointerId, element: joystick, x: box.left + box.width / 2, y: box.top + box.height / 2 };
      this.capture(joystick, e.pointerId); this.pointerMove(e);
    }, true);
    this.listen(joystick, 'lostpointercapture', event => this.pointerEnd(event as PointerEvent, true), true);
    root.querySelectorAll<HTMLButtonElement>('button[data-action]').forEach(button => {
      const action = button.dataset.action!;
      this.listen(button, 'pointerdown', event => {
        const e = event as PointerEvent;
        if (!this.enabled || button.hidden || button.disabled) return;
        e.preventDefault(); e.stopPropagation();
        this.touchPointers.set(e.pointerId, { action, element: button });
        this.pulses.add(action);
        if (HELD_ACTIONS.has(action)) this.touchHeld.add(action);
        button.classList.add('pressed'); this.capture(button, e.pointerId);
      }, true);
      this.listen(button, 'lostpointercapture', event => this.pointerEnd(event as PointerEvent, true), true);
      this.listen(button, 'click', event => {
        // Native keyboard and assistive activation has detail=0; pointer activation is handled above.
        if (this.enabled && !button.hidden && !button.disabled && (event as MouseEvent).detail === 0) this.pulses.add(action);
      }, true);
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.reset(); this.disposed = true;
    this.listeners.splice(0).forEach(remove => remove());
    this.touchListeners.splice(0).forEach(remove => remove());
    this.touchRoot?.remove(); this.touchRoot = null; this.touchKnob = null;
    this.canvas.style.touchAction = this.originalTouchAction;
    if (document.pointerLockElement === this.canvas) document.exitPointerLock?.();
  }
}
