import { PrototypeAConfig } from './config.ts';

export type InputDeviceKind = 'desktop' | 'touch';

/**
 * Unified Intent interface shared by Desktop (Keyboard+Mouse) and Mobile (Dual-Stick Touch).
 * PrototypeAScene ONLY reads PlayerIntent — never raw keyboard/touch events directly.
 */
export interface PlayerIntent {
  moveVector: { x: number; y: number };
  aimVector: { x: number; y: number };
  hasAim: boolean;
  fire: boolean;
  sprint: boolean;
  reload: boolean;
  switchWeapon: 0 | 1 | 'toggle' | null;
  interact: boolean;
  activeDevice: InputDeviceKind;
  usedDesktop: boolean;
  usedTouch: boolean;
}

export interface StickVisualState {
  active: boolean;
  originX: number;
  originY: number;
  knobX: number;
  knobY: number;
  magnitude: number;
  sprinting?: boolean;
  firing?: boolean;
}

/**
 * Multi-touch + Keyboard/Mouse Intent Controller.
 * Supports 3+ simultaneous touches (left floating stick + right floating stick + action buttons).
 */
export class IntentController {
  private cfg: PrototypeAConfig;
  private keysDown = new Set<string>();
  private mouseDown = false;
  private mouseClientX = 0;
  private mouseClientY = 0;
  private mouseMoved = false;

  // Pending edge-triggered actions (consumed once per frame)
  private pendingReload = false;
  private pendingSwitch: 0 | 1 | 'toggle' | null = null;
  private pendingInteract = false;

  // Multi-touch floating joystick state tracked by Touch.identifier
  private moveTouchId: number | null = null;
  private moveOrigin = { x: 0, y: 0 };
  private moveCurrent = { x: 0, y: 0 };

  private aimTouchId: number | null = null;
  private aimOrigin = { x: 0, y: 0 };
  private aimCurrent = { x: 0, y: 0 };

  public activeDevice: InputDeviceKind = 'desktop';
  public usedDesktop = false;
  public usedTouch = false;

  public leftStickVisual: StickVisualState = {
    active: false,
    originX: 0,
    originY: 0,
    knobX: 0,
    knobY: 0,
    magnitude: 0,
    sprinting: false,
  };

  public rightStickVisual: StickVisualState = {
    active: false,
    originX: 0,
    originY: 0,
    knobX: 0,
    knobY: 0,
    magnitude: 0,
    firing: false,
  };

  private touchZoneEl: HTMLElement | null = null;
  private onDeviceChange?: (device: InputDeviceKind) => void;

  // Bound handlers for clean teardown
  private handleKeyDown: (e: KeyboardEvent) => void;
  private handleKeyUp: (e: KeyboardEvent) => void;
  private handleBlur: () => void;
  private handleMouseMove: (e: MouseEvent) => void;
  private handleMouseDown: (e: MouseEvent) => void;
  private handleMouseUp: (e: MouseEvent) => void;
  private handleWheel: (e: WheelEvent) => void;
  private handleTouchStart: (e: TouchEvent) => void;
  private handleTouchMove: (e: TouchEvent) => void;
  private handleTouchEnd: (e: TouchEvent) => void;

  constructor(cfg: PrototypeAConfig, onDeviceChange?: (device: InputDeviceKind) => void) {
    this.cfg = cfg;
    this.onDeviceChange = onDeviceChange;

    // Detect coarse pointer initially so touch HUD is immediately ready on phones/tablets
    if (window.matchMedia?.('(pointer: coarse)').matches) {
      this.activeDevice = 'touch';
    }

    const normalizeKeyToCode = (e: KeyboardEvent): string => {
      if (e.code) return e.code;
      const k = e.key.toLowerCase();
      if (k === 'w') return 'KeyW';
      if (k === 'a') return 'KeyA';
      if (k === 's') return 'KeyS';
      if (k === 'd') return 'KeyD';
      if (k === 'r') return 'KeyR';
      if (k === 'e') return 'KeyE';
      if (k === 'q') return 'KeyQ';
      if (k === '1') return 'Digit1';
      if (k === '2') return 'Digit2';
      if (k === 'shift') return 'ShiftLeft';
      if (k === 'arrowup') return 'ArrowUp';
      if (k === 'arrowdown') return 'ArrowDown';
      if (k === 'arrowleft') return 'ArrowLeft';
      if (k === 'arrowright') return 'ArrowRight';
      return e.key;
    };

    this.handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      const code = normalizeKeyToCode(e);
      const k = e.key.toLowerCase();
      this.markDevice('desktop');
      this.keysDown.add(code);
      if (k === 'w') this.keysDown.add('KeyW');
      else if (k === 'a') this.keysDown.add('KeyA');
      else if (k === 's') this.keysDown.add('KeyS');
      else if (k === 'd') this.keysDown.add('KeyD');
      else if (k === 'shift') this.keysDown.add('ShiftLeft');

      if (code === 'KeyR' || k === 'r') this.pendingReload = true;
      else if (code === 'Digit1' || k === '1') this.pendingSwitch = 0;
      else if (code === 'Digit2' || k === '2') this.pendingSwitch = 1;
      else if (code === 'KeyQ' || k === 'q') this.pendingSwitch = 'toggle';
      else if (code === 'KeyE' || k === 'e') this.pendingInteract = true;
    };

    this.handleKeyUp = (e: KeyboardEvent) => {
      const code = normalizeKeyToCode(e);
      const k = e.key.toLowerCase();
      this.keysDown.delete(code);
      if (k === 'w') this.keysDown.delete('KeyW');
      else if (k === 'a') this.keysDown.delete('KeyA');
      else if (k === 's') this.keysDown.delete('KeyS');
      else if (k === 'd') this.keysDown.delete('KeyD');
      else if (k === 'shift') {
        this.keysDown.delete('ShiftLeft');
        this.keysDown.delete('ShiftRight');
      }
    };

    this.handleBlur = () => {
      this.keysDown.clear();
      this.mouseDown = false;
      this.resetTouches();
    };

    this.handleMouseMove = (e: MouseEvent) => {
      this.mouseClientX = e.clientX;
      this.mouseClientY = e.clientY;
      this.mouseMoved = true;
    };

    this.handleMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      if ((e.target as HTMLElement | null)?.closest('.ui-interactive')) return;
      this.markDevice('desktop');
      this.mouseDown = true;
      this.mouseClientX = e.clientX;
      this.mouseClientY = e.clientY;
      this.mouseMoved = true;
    };

    this.handleMouseUp = (e: MouseEvent) => {
      if (e.button === 0) this.mouseDown = false;
    };

    this.handleWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement | null)?.closest('.modal-card')) return;
      if (Math.abs(e.deltaY) > 4) {
        this.markDevice('desktop');
        this.pendingSwitch = 'toggle';
      }
    };

    this.handleTouchStart = (e: TouchEvent) => {
      // Allow modal scrolling or button taps handled by buttons themselves
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('.ui-interactive') || targetEl?.closest('.modal-card')) {
        return;
      }
      e.preventDefault();
      this.markDevice('touch');

      const midX = window.innerWidth * 0.5;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.clientX < midX) {
          if (this.moveTouchId === null) {
            this.moveTouchId = t.identifier;
            this.moveOrigin = { x: t.clientX, y: t.clientY };
            this.moveCurrent = { x: t.clientX, y: t.clientY };
          }
        } else {
          if (this.aimTouchId === null) {
            this.aimTouchId = t.identifier;
            this.aimOrigin = { x: t.clientX, y: t.clientY };
            this.aimCurrent = { x: t.clientX, y: t.clientY };
          }
        }
      }
    };

    this.handleTouchMove = (e: TouchEvent) => {
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('.modal-card')) return;
      let handled = false;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === this.moveTouchId) {
          this.moveCurrent = { x: t.clientX, y: t.clientY };
          handled = true;
        } else if (t.identifier === this.aimTouchId) {
          this.aimCurrent = { x: t.clientX, y: t.clientY };
          handled = true;
        }
      }
      if (handled) e.preventDefault();
    };

    this.handleTouchEnd = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === this.moveTouchId) {
          this.moveTouchId = null;
        }
        if (t.identifier === this.aimTouchId) {
          this.aimTouchId = null;
        }
      }
    };
  }

  public attach(touchZoneEl: HTMLElement): void {
    this.touchZoneEl = touchZoneEl;
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('wheel', this.handleWheel, { passive: true });
    touchZoneEl.addEventListener('touchstart', this.handleTouchStart, { passive: false });
    window.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    window.addEventListener('touchend', this.handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', this.handleTouchEnd, { passive: true });
  }

  public detach(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('wheel', this.handleWheel);
    if (this.touchZoneEl) {
      this.touchZoneEl.removeEventListener('touchstart', this.handleTouchStart);
    }
    window.removeEventListener('touchmove', this.handleTouchMove);
    window.removeEventListener('touchend', this.handleTouchEnd);
    window.removeEventListener('touchcancel', this.handleTouchEnd);
  }

  public resetRunDeviceFlags(): void {
    this.usedDesktop = false;
    this.usedTouch = false;
    this.pendingReload = false;
    this.pendingSwitch = null;
    this.pendingInteract = false;
  }

  public resetTouches(): void {
    this.moveTouchId = null;
    this.aimTouchId = null;
    this.leftStickVisual.active = false;
    this.rightStickVisual.active = false;
  }

  private markDevice(device: InputDeviceKind): void {
    if (device === 'desktop') this.usedDesktop = true;
    else this.usedTouch = true;
    if (this.activeDevice !== device) {
      this.activeDevice = device;
      this.onDeviceChange?.(device);
    }
  }

  // Triggered by touch action buttons (work simultaneously with both sticks!)
  public triggerReload(fromTouch = true): void {
    if (fromTouch) this.markDevice('touch');
    this.pendingReload = true;
  }

  public triggerSwitchWeapon(slot: 0 | 1 | 'toggle' = 'toggle', fromTouch = true): void {
    if (fromTouch) this.markDevice('touch');
    this.pendingSwitch = slot;
  }

  public triggerInteract(fromTouch = true): void {
    if (fromTouch) this.markDevice('touch');
    this.pendingInteract = true;
  }

  /**
   * Sample unified PlayerIntent for the current frame.
   * Requires player's screen/canvas coordinate transform only for Desktop mouse aim vector.
   */
  public sampleIntent(
    playerWorldX: number,
    playerWorldY: number,
    canvasRect: DOMRect | null,
    designWidth: number,
    designHeight: number,
  ): PlayerIntent {
    let moveX = 0;
    let moveY = 0;
    let sprint = false;
    let aimX = 0;
    let aimY = 0;
    let hasAim = false;
    let fire = false;

    // 1. Touch Left Stick (floating move + >92% outer ring sprint)
    if (this.moveTouchId !== null) {
      const dx = this.moveCurrent.x - this.moveOrigin.x;
      const dy = this.moveCurrent.y - this.moveOrigin.y;
      const maxR = Math.max(24, this.cfg.touchMoveMaxRadiusPx);
      const dist = Math.hypot(dx, dy);
      const clampedDist = Math.min(dist, maxR);
      const mag = clampedDist / maxR;

      if (dist > 3) {
        moveX = (dx / dist) * mag;
        moveY = (dy / dist) * mag;
      }
      sprint = mag > this.cfg.touchSprintThreshold;

      this.leftStickVisual = {
        active: true,
        originX: this.moveOrigin.x,
        originY: this.moveOrigin.y,
        knobX: this.moveOrigin.x + (dist > 0.1 ? (dx / dist) * clampedDist : 0),
        knobY: this.moveOrigin.y + (dist > 0.1 ? (dy / dist) * clampedDist : 0),
        magnitude: mag,
        sprinting: sprint,
      };
    } else {
      this.leftStickVisual.active = false;
      // Desktop WASD / Arrows
      if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) moveY -= 1;
      if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) moveY += 1;
      if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) moveX -= 1;
      if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) moveX += 1;
      const len = Math.hypot(moveX, moveY);
      if (len > 1e-4) {
        moveX /= len;
        moveY /= len;
      }
      sprint =
        (this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight')) && len > 0.05;
    }

    // 2. Touch Right Stick (floating aim + fire past 12% deadzone; ZERO auto-aim)
    if (this.aimTouchId !== null) {
      const dx = this.aimCurrent.x - this.aimOrigin.x;
      const dy = this.aimCurrent.y - this.aimOrigin.y;
      const maxR = Math.max(24, this.cfg.touchAimMaxRadiusPx);
      const dist = Math.hypot(dx, dy);
      const clampedDist = Math.min(dist, maxR);
      const mag = clampedDist / maxR;

      if (mag > this.cfg.touchAimDeadzone && dist > 1) {
        aimX = dx / dist;
        aimY = dy / dist;
        hasAim = true;
        fire = true;
      } else {
        fire = false;
      }

      this.rightStickVisual = {
        active: true,
        originX: this.aimOrigin.x,
        originY: this.aimOrigin.y,
        knobX: this.aimOrigin.x + (dist > 0.1 ? (dx / dist) * clampedDist : 0),
        knobY: this.aimOrigin.y + (dist > 0.1 ? (dy / dist) * clampedDist : 0),
        magnitude: mag,
        firing: fire,
      };
    } else {
      this.rightStickVisual.active = false;
      if (this.activeDevice === 'desktop' && this.mouseMoved && canvasRect && canvasRect.width > 0) {
        const worldMouseX = ((this.mouseClientX - canvasRect.left) / canvasRect.width) * designWidth;
        const worldMouseY = ((this.mouseClientY - canvasRect.top) / canvasRect.height) * designHeight;
        const dx = worldMouseX - playerWorldX;
        const dy = worldMouseY - playerWorldY;
        const dist = Math.hypot(dx, dy);
        if (dist > 2) {
          aimX = dx / dist;
          aimY = dy / dist;
          hasAim = true;
        }
        fire = this.mouseDown;
      }
    }

    const intent: PlayerIntent = {
      moveVector: { x: moveX, y: moveY },
      aimVector: { x: aimX, y: aimY },
      hasAim,
      fire,
      sprint,
      reload: this.pendingReload,
      switchWeapon: this.pendingSwitch,
      interact: this.pendingInteract,
      activeDevice: this.activeDevice,
      usedDesktop: this.usedDesktop,
      usedTouch: this.usedTouch,
    };

    // Consume edge triggers
    this.pendingReload = false;
    this.pendingSwitch = null;
    this.pendingInteract = false;

    return intent;
  }
}
