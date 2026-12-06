import { Settings, WeatherMode } from '../engine/Settings';
import { PRESETS, Quality } from '../performance/Presets';

export interface UICallbacks {
  onStart(): void;
  onResume(): void;
  onToMenu(): void;
  onPauseClick(): void;
  /** key = the changed setting; commit = true when a slider is released / select changed. */
  onSettingsChange(key: keyof Settings, commit: boolean): void;
}

export interface HudData {
  speed: number;
  distance: number;
  clock: string;
  weather: string;
  gear: string;
  camera: string;
  stats: string;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export class UI {
  private hud: HTMLElement;
  private menu: HTMLElement;
  private pause: HTMLElement;
  private settingsScreen: HTMLElement;
  private about: HTMLElement;
  private settingsBack: 'menu' | 'pause' = 'menu';
  private speedEl: HTMLElement;
  private gearEl: HTMLElement;
  private distEl: HTMLElement;
  private clockEl: HTMLElement;
  private weatherEl: HTMLElement;
  private camEl: HTMLElement;
  private statsEl: HTMLElement;
  private hintsEl: HTMLElement;
  private refreshers: (() => void)[] = [];

  constructor(root: HTMLElement, private settings: Settings, private cb: UICallbacks) {
    // --- HUD
    this.hud = el('div', 'hud hidden');
    const tl = el('div', 'tl');
    this.distEl = el('b', undefined, '0.00 km');
    this.clockEl = el('div', undefined, '17:24');
    tl.append(this.distEl, this.clockEl);
    const tr = el('div', 'tr');
    this.weatherEl = el('span', undefined, 'Clear');
    const pauseBtn = el('button', 'btn', 'Pause');
    pauseBtn.addEventListener('click', () => { pauseBtn.blur(); cb.onPauseClick(); });
    tr.append(this.weatherEl, pauseBtn);
    const sp = el('div', 'speed');
    this.speedEl = el('div', 'num', '0');
    sp.append(this.speedEl, el('div', 'unit', 'KM/H'));
    this.gearEl = el('div', 'gear', 'N');
    sp.append(this.gearEl);
    this.hintsEl = el('div', 'hints');
    this.hintsEl.innerHTML = '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> drive &nbsp; <kbd>Space</kbd> handbrake<br><kbd>C</kbd> camera &nbsp; <kbd>R</kbd> reset &nbsp; <kbd>Esc</kbd> pause';
    this.camEl = el('div', 'cam', 'Chase');
    this.statsEl = el('div', 'stats');
    this.hud.append(tl, tr, sp, this.hintsEl, this.camEl, this.statsEl);

    // --- Main menu
    this.menu = el('div', 'screen');
    this.menu.append(el('h1', undefined, 'ENDLESS HORIZONS'), el('div', 'sub', 'a quiet road, forever'));
    const start = el('button', 'btn big primary', 'Start Driving');
    start.addEventListener('click', () => { start.blur(); cb.onStart(); });
    const set1 = el('button', 'btn big', 'Settings');
    set1.addEventListener('click', () => this.openSettings('menu'));
    const ab = el('button', 'btn big', 'About');
    ab.addEventListener('click', () => { this.menu.classList.add('hidden'); this.about.classList.remove('hidden'); });
    this.menu.append(start, set1, ab);

    // --- Pause
    this.pause = el('div', 'screen hidden');
    this.pause.append(el('h2', undefined, 'Paused'));
    const resume = el('button', 'btn big primary', 'Resume');
    resume.addEventListener('click', () => { resume.blur(); cb.onResume(); });
    const set2 = el('button', 'btn big', 'Settings');
    set2.addEventListener('click', () => this.openSettings('pause'));
    const toMenu = el('button', 'btn big', 'Main Menu');
    toMenu.addEventListener('click', () => { toMenu.blur(); cb.onToMenu(); });
    this.pause.append(resume, set2, toMenu);

    // --- About
    this.about = el('div', 'screen hidden');
    const ap = el('div', 'panel');
    ap.append(el('h2', undefined, 'About'));
    const p1 = el('p');
    p1.textContent = 'Endless Horizons is an independent, procedurally generated driving experience built with Three.js. Every road, hill and forest is generated from a seed as you drive, and all sounds are synthesised live.';
    const p2 = el('p');
    p2.innerHTML = '<kbd>W</kbd>/<kbd>S</kbd> accelerate &amp; brake/reverse &middot; <kbd>A</kbd>/<kbd>D</kbd> steer &middot; <kbd>Space</kbd> handbrake &middot; <kbd>C</kbd> camera &middot; <kbd>R</kbd> reset &middot; <kbd>Esc</kbd> pause. Arrow keys work too.';
    const p3 = el('p', undefined, 'Tip: choose Potato or Low quality in Settings on older laptops.');
    const aBack = el('button', 'btn', 'Back');
    aBack.addEventListener('click', () => { this.about.classList.add('hidden'); this.menu.classList.remove('hidden'); });
    const aAct = el('div', 'actions');
    aAct.append(aBack);
    ap.append(p1, p2, p3, aAct);
    this.about.append(ap);

    // --- Settings
    this.settingsScreen = el('div', 'screen hidden');
    this.settingsScreen.append(this.buildSettings());

    root.append(this.hud, this.menu, this.pause, this.about, this.settingsScreen);
  }

  private buildSettings(): HTMLElement {
    const s = this.settings;
    const panel = el('div', 'panel');
    panel.append(el('h2', undefined, 'Settings'));

    const slider = (label: string, key: keyof Settings, min: number, max: number, step: number, fmt: (v: number) => string) => {
      const row = el('div', 'row');
      const lab = el('label', undefined, label);
      const input = el('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      const val = el('span', 'val');
      const sync = () => { input.value = String(s[key]); val.textContent = fmt(Number(s[key])); };
      input.addEventListener('input', () => {
        (s[key] as number) = Number(input.value);
        val.textContent = fmt(Number(input.value));
        this.cb.onSettingsChange(key, false);
      });
      input.addEventListener('change', () => this.cb.onSettingsChange(key, true));
      row.append(lab, input, val);
      panel.append(row);
      this.refreshers.push(sync);
      sync();
    };
    const select = (label: string, key: keyof Settings, options: [string, string][]) => {
      const row = el('div', 'row');
      const lab = el('label', undefined, label);
      const sel = el('select');
      for (const o of options) {
        const opt = el('option', undefined, o[1]);
        opt.value = o[0];
        sel.append(opt);
      }
      sel.addEventListener('change', () => {
        const v = sel.value;
        const num = key === 'shadows' ? Number(v) : v;
        (s as unknown as Record<string, unknown>)[key] = num;
        this.cb.onSettingsChange(key, true);
      });
      row.append(lab, sel);
      panel.append(row);
      this.refreshers.push(() => { sel.value = String(s[key]); });
      this.refreshers[this.refreshers.length - 1]();
    };
    const check = (label: string, key: keyof Settings) => {
      const row = el('div', 'row');
      const lab = el('label', undefined, label);
      const input = el('input');
      input.type = 'checkbox';
      input.addEventListener('change', () => {
        (s as unknown as Record<string, unknown>)[key] = input.checked;
        this.cb.onSettingsChange(key, true);
      });
      row.append(lab, input);
      panel.append(row);
      this.refreshers.push(() => { input.checked = !!s[key]; });
      this.refreshers[this.refreshers.length - 1]();
    };

    slider('Master volume', 'volume', 0, 1, 0.01, (v) => Math.round(v * 100) + '%');
    const qOpts: [string, string][] = (Object.keys(PRESETS) as Quality[]).map((q) => [q, PRESETS[q].label]);
    select('Graphics quality', 'quality', qOpts);
    slider('Render distance', 'renderDistance', 300, 1600, 50, (v) => v + ' m');
    slider('Vegetation density', 'vegetation', 0, 1, 0.05, (v) => Math.round(v * 100) + '%');
    select('Shadow quality', 'shadows', [['0', 'Off'], ['1', 'Basic'], ['2', 'Good']]);
    slider('Time speed', 'timeSpeed', 0, 10, 0.5, (v) => (v === 0 ? 'Frozen' : v + 'x'));
    const wOpts: [WeatherMode, string][] = [['auto', 'Automatic'], ['clear', 'Clear'], ['cloudy', 'Cloudy'], ['fog', 'Fog'], ['rain', 'Rain']];
    select('Weather', 'weather', wOpts);
    slider('Weather intensity', 'weatherIntensity', 0, 1, 0.05, (v) => Math.round(v * 100) + '%');
    slider('Field of view', 'fov', 55, 100, 1, (v) => v + '°');
    check('Adaptive resolution', 'adaptive');
    check('Show performance stats', 'showFps');

    const back = el('button', 'btn primary', 'Back');
    back.addEventListener('click', () => this.closeSettings());
    const act = el('div', 'actions');
    act.append(back);
    panel.append(act);
    return panel;
  }

  refreshSettings(): void {
    for (const r of this.refreshers) r();
  }

  openSettings(from: 'menu' | 'pause'): void {
    this.settingsBack = from;
    (from === 'menu' ? this.menu : this.pause).classList.add('hidden');
    this.settingsScreen.classList.remove('hidden');
    this.refreshSettings();
  }

  closeSettings(): void {
    this.settingsScreen.classList.add('hidden');
    (this.settingsBack === 'menu' ? this.menu : this.pause).classList.remove('hidden');
  }

  get settingsOpen(): boolean {
    return !this.settingsScreen.classList.contains('hidden');
  }

  showMenu(): void {
    this.hud.classList.add('hidden');
    this.pause.classList.add('hidden');
    this.settingsScreen.classList.add('hidden');
    this.about.classList.add('hidden');
    this.menu.classList.remove('hidden');
  }

  showPause(): void {
    this.pause.classList.remove('hidden');
  }

  hideMenus(): void {
    this.menu.classList.add('hidden');
    this.pause.classList.add('hidden');
    this.settingsScreen.classList.add('hidden');
    this.about.classList.add('hidden');
    this.hud.classList.remove('hidden');
    this.hintsEl.style.opacity = '1';
    window.setTimeout(() => { this.hintsEl.style.opacity = '0.25'; }, 12000);
  }

  updateHud(d: HudData): void {
    this.speedEl.textContent = String(Math.round(d.speed));
    this.gearEl.textContent = d.gear;
    this.distEl.textContent = d.distance < 1000 ? Math.round(d.distance) + ' m' : (d.distance / 1000).toFixed(2) + ' km';
    this.clockEl.textContent = d.clock;
    this.weatherEl.textContent = d.weather;
    this.camEl.textContent = d.camera + ' camera';
    this.statsEl.textContent = this.settings.showFps ? d.stats : '';
  }
}
