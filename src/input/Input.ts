export class Input {
  throttle = 0;
  brake = 0;
  /** +1 = steer left, -1 = steer right. */
  steer = 0;
  handbrake = false;
  nos = false;
  enabled = false;

  onPause: () => void = () => {};
  onCamera: () => void = () => {};
  onReset: () => void = () => {};

  private keys = new Set<string>();

  constructor() {
    window.addEventListener('keydown', (e) => this.down(e));
    window.addEventListener('keyup', (e) => this.up(e));
    window.addEventListener('blur', () => this.keys.clear());
  }

  private down(e: KeyboardEvent): void {
    if (e.code === 'Escape') {
      if (!e.repeat) this.onPause();
      return;
    }
    if (!this.enabled) return;
    if (e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'ShiftLeft') e.preventDefault();
    if (!e.repeat) {
      if (e.code === 'KeyC') this.onCamera();
      else if (e.code === 'KeyR') this.onReset();
    }
    this.keys.add(e.code);
  }

  private up(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  update(): void {
    if (!this.enabled) {
      this.throttle = 0;
      this.brake = 0;
      this.steer = 0;
      this.handbrake = false;
      this.nos = false;
      return;
    }
    const k = this.keys;
    this.throttle = k.has('KeyW') || k.has('ArrowUp') ? 1 : 0;
    this.brake = k.has('KeyS') || k.has('ArrowDown') ? 1 : 0;
    const left = k.has('KeyA') || k.has('ArrowLeft');
    const right = k.has('KeyD') || k.has('ArrowRight');
    this.steer = (left ? 1 : 0) - (right ? 1 : 0);
    this.handbrake = k.has('Space');
    this.nos = k.has('ShiftLeft');
  }

  clear(): void {
    this.keys.clear();
  }
}
