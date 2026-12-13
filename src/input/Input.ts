function normalizeKey(e: KeyboardEvent): string {
  const code = e.code;
  if (
    code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
    code === 'KeyC' || code === 'KeyR' || code === 'KeyH' ||
    code === 'KeyJ' || code === 'KeyK' || code === 'KeyL' ||
    code === 'Space' ||
    code === 'ShiftLeft' || code === 'ShiftRight' ||
    code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight' ||
    code === 'Escape'
  ) {
    return code;
  }
  const k = e.key;
  if (!k) return code;
  switch (k.length === 1 ? k.toLowerCase() : k) {
    case 'w': return 'KeyW';
    case 'a': return 'KeyA';
    case 's': return 'KeyS';
    case 'd': return 'KeyD';
    case 'c': return 'KeyC';
    case 'r': return 'KeyR';
    case 'h': return 'KeyH';
    case 'j': return 'KeyJ';
    case 'k': return 'KeyK';
    case 'l': return 'KeyL';
    case ' ':
    case 'Spacebar': return 'Space';
    case 'Shift': return 'ShiftLeft';
    case 'ArrowUp':
    case 'Up': return 'ArrowUp';
    case 'ArrowDown':
    case 'Down': return 'ArrowDown';
    case 'ArrowLeft':
    case 'Left': return 'ArrowLeft';
    case 'ArrowRight':
    case 'Right': return 'ArrowRight';
    case 'Escape':
    case 'Esc': return 'Escape';
    default: return code || k;
  }
}

export class Input {
  throttle = 0;
  brake = 0;
  /** +1 = steer left, -1 = steer right. */
  steer = 0;
  handbrake = false;
  nos = false;
  horn = false;
  enabled = false;

  onPause: () => void = () => {};
  onCamera: () => void = () => {};
  onReset: () => void = () => {};
  onBlinkLeft: () => void = () => {};
  onBlinkRight: () => void = () => {};
  onHazard: () => void = () => {};

  private keys = new Set<string>();

  constructor() {
    window.addEventListener('keydown', (e) => this.down(e), { capture: true });
    window.addEventListener('keyup', (e) => this.up(e), { capture: true });
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.keys.clear();
    });
  }

  private down(e: KeyboardEvent): void {
    const key = normalizeKey(e);
    if (key === 'Escape') {
      if (!e.repeat) this.onPause();
      return;
    }
    if (!this.enabled) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (key === 'Space' || key.startsWith('Arrow') || key === 'ShiftLeft' || key === 'ShiftRight') {
      e.preventDefault();
    }
    if (!e.repeat) {
      if (key === 'KeyC') this.onCamera();
      else if (key === 'KeyR') this.onReset();
      else if (key === 'KeyJ') this.onBlinkLeft();
      else if (key === 'KeyL') this.onBlinkRight();
      else if (key === 'KeyK') this.onHazard();
    }
    this.keys.add(key);
  }

  private up(e: KeyboardEvent): void {
    this.keys.delete(normalizeKey(e));
  }

  update(): void {
    if (!this.enabled) {
      this.throttle = 0;
      this.brake = 0;
      this.steer = 0;
      this.handbrake = false;
      this.nos = false;
      this.horn = false;
      return;
    }
    const k = this.keys;
    this.throttle = k.has('KeyW') || k.has('ArrowUp') ? 1 : 0;
    this.brake = k.has('KeyS') || k.has('ArrowDown') ? 1 : 0;
    const left = k.has('KeyA') || k.has('ArrowLeft');
    const right = k.has('KeyD') || k.has('ArrowRight');
    this.steer = (left ? 1 : 0) - (right ? 1 : 0);
    this.handbrake = k.has('Space');
    this.nos = k.has('ShiftLeft') || k.has('ShiftRight');
    this.horn = k.has('KeyH');
  }

  clear(): void {
    this.keys.clear();
    this.horn = false;
  }
}
