import { Settings, TouchMode, WeatherMode } from '../engine/Settings';
import { Input } from '../input/Input';
import { PRESETS, QUALITY_ORDER } from '../performance/Presets';
import { VEHICLES, VEHICLE_ORDER, VehicleCategory, VehicleKind } from '../vehicle/VehicleConfig';
import { TRAFFIC_DENSITIES, TrafficMode } from '../traffic/Traffic';

export interface UICallbacks {
  onStart(mode: TrafficMode, vehicle: VehicleKind): void;
  onResume(): void;
  onToMenu(): void;
  onPauseClick(): void;
  onPortraitBlocked(): void;
  /** called the first time the vehicle screen opens; return preview images */
  getPreviews(): Record<VehicleKind, string>;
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
  nos: number;
  nosActive: boolean;
  compass: string;
  blinkLeft: boolean;
  blinkRight: boolean;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function isTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    (navigator.maxTouchPoints ?? 0) > 0 ||
    'ontouchstart' in window
  );
}

const MODES: { id: TrafficMode; title: string; desc: string; icon: string }[] = [
  { id: 'none', title: 'No Traffic', desc: 'Empty roads. Free, relaxed driving.', icon: '○' },
  { id: 'oneway', title: 'One-Way Traffic', desc: 'AI cars travelling in your direction.', icon: '→' },
  { id: 'twoway', title: 'Two-Way Traffic', desc: 'Cars in both directions, proper lanes.', icon: '⇄' },
];

const VEH_CATEGORIES: { id: VehicleCategory; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'street', label: 'Street' },
  { id: 'jdm', label: 'JDM' },
];

type TouchControl = 'steer-left' | 'steer-right' | 'gas' | 'brake' | 'handbrake' | 'nos' | 'horn';

export class UI {
  private hud: HTMLElement;
  private menu: HTMLElement;
  private pause: HTMLElement;
  private settingsScreen: HTMLElement;
  private about: HTMLElement;
  private modeScreen: HTMLElement;
  private vehScreen: HTMLElement;
  private rotateOverlay: HTMLElement;
  private touchLayer: HTMLElement;
  private settingsBack: 'menu' | 'pause' = 'menu';
  private speedEl: HTMLElement;
  private gearEl: HTMLElement;
  private distEl: HTMLElement;
  private clockEl: HTMLElement;
  private weatherEl: HTMLElement;
  private camEl: HTMLElement;
  private statsEl: HTMLElement;
  private hintsEl: HTMLElement;
  private nosFill: HTMLElement;
  private nosBox: HTMLElement;
  private compassEl: HTMLElement;
  private blinkLeftEl: HTMLElement;
  private blinkRightEl: HTMLElement;
  private refreshers: (() => void)[] = [];
  private mode: TrafficMode = 'none';
  private vehicle: VehicleKind = 'sedan';
  private vehCategory: VehicleCategory = 'all';
  private vehCards: HTMLElement[] = [];
  private vehCatBtns: HTMLElement[] = [];
  private previewsReady = false;
  private imgs: HTMLImageElement[] = [];
  private activePointers = new Map<number, TouchControl>();
  private touchButtons = new Map<TouchControl, HTMLElement>();
  private portraitDismissed = false;

  constructor(root: HTMLElement, private settings: Settings, private input: Input, private cb: UICallbacks) {
    // --- HUD
    this.hud = el('div', 'hud hidden');
    const tl = el('div', 'tl');
    this.distEl = el('b', undefined, '0.00 km');
    this.clockEl = el('div', undefined, '17:24');
    this.compassEl = el('div', 'compass', 'N');
    tl.append(this.distEl, this.clockEl, this.compassEl);
    const tr = el('div', 'tr');
    this.weatherEl = el('span', undefined, 'Clear');
    const pauseBtn = el('button', 'btn', 'Pause');
    pauseBtn.addEventListener('click', () => { pauseBtn.blur(); cb.onPauseClick(); });
    tr.append(this.weatherEl, pauseBtn);
    const sp = el('div', 'speed');
    const blinkRow = el('div', 'blinkers');
    this.blinkLeftEl = el('span', 'blink-ind', '◀');
    this.blinkRightEl = el('span', 'blink-ind', '▶');
    blinkRow.append(this.blinkLeftEl, this.blinkRightEl);
    this.speedEl = el('div', 'num', '0');
    sp.append(blinkRow, this.speedEl, el('div', 'unit', 'KM/H'));
    this.gearEl = el('div', 'gear', 'N');
    sp.append(this.gearEl);
    this.nosBox = el('div', 'nos');
    this.nosBox.append(el('span', 'nos-label', 'NOS'));
    const bar = el('div', 'nos-bar');
    this.nosFill = el('div', 'nos-fill');
    bar.append(this.nosFill);
    this.nosBox.append(bar);
    sp.append(this.nosBox);
    this.hintsEl = el('div', 'hints');
    this.hintsEl.innerHTML = '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> drive &nbsp; <kbd>Space</kbd> handbrake &nbsp; <kbd>Shift</kbd> NOS &nbsp; <kbd>H</kbd> horn<br><kbd>J</kbd>/<kbd>L</kbd> blinkers &nbsp; <kbd>K</kbd> hazard &nbsp; <kbd>C</kbd> camera &nbsp; <kbd>R</kbd> reset &nbsp; <kbd>Esc</kbd> pause';
    this.camEl = el('div', 'cam', 'Chase');
    this.statsEl = el('div', 'stats');

    // --- Touch Controls Overlay (inside HUD)
    this.touchLayer = this.buildTouchControls();
    this.input.onClearTouch = () => this.clearTouchState();

    this.hud.append(tl, tr, sp, this.hintsEl, this.camEl, this.statsEl, this.touchLayer);

    // --- Main menu
    this.menu = el('div', 'screen');
    this.menu.append(el('h1', undefined, 'ENDLESS HORIZONS'), el('div', 'sub', 'a quiet road, forever'));
    const start = el('button', 'btn big primary', 'Start Driving');
    start.addEventListener('click', () => { start.blur(); this.menu.classList.add('hidden'); this.modeScreen.classList.remove('hidden'); });
    const set1 = el('button', 'btn big', 'Settings');
    set1.addEventListener('click', () => this.openSettings('menu'));
    const ab = el('button', 'btn big', 'About');
    ab.addEventListener('click', () => { this.menu.classList.add('hidden'); this.about.classList.remove('hidden'); });
    this.menu.append(start, set1, ab);

    // --- Mode selection
    this.modeScreen = el('div', 'screen hidden');
    this.modeScreen.append(el('h2', undefined, 'Choose driving mode'));
    const mrow = el('div', 'cards');
    const mcards: HTMLElement[] = [];
    for (const m of MODES) {
      const card = el('button', 'card');
      if (m.id === this.mode) card.classList.add('sel');
      card.append(el('div', 'card-icon', m.icon), el('div', 'card-title', m.title), el('div', 'card-desc', m.desc));
      card.addEventListener('click', () => {
        this.mode = m.id;
        mcards.forEach((c) => c.classList.remove('sel'));
        card.classList.add('sel');
        card.blur();
        syncDensity();
        this.modeScreen.classList.add('hidden');
        this.openVehicles();
      });
      mcards.push(card);
      mrow.append(card);
    }

    // NPC car density selector (applies to One-Way & Two-Way traffic)
    const densityBox = el('div', 'density-box');
    const densityHeader = el('div', 'density-header');
    densityHeader.append(el('span', 'density-title', 'NPC Car Density'));
    const densityDesc = el('span', 'density-desc', '');
    densityHeader.append(densityDesc);
    const pills = el('div', 'density-pills');
    const pillBtns: HTMLElement[] = [];
    const syncDensity = () => {
      const active = TRAFFIC_DENSITIES.find((d) => d.id === this.settings.trafficDensity) ?? TRAFFIC_DENSITIES[1];
      densityDesc.textContent = active.desc;
      TRAFFIC_DENSITIES.forEach((d, idx) => {
        pillBtns[idx].classList.toggle('sel', d.id === this.settings.trafficDensity);
      });
    };
    for (const d of TRAFFIC_DENSITIES) {
      const pill = el('button', 'pill', d.label);
      pill.type = 'button';
      pill.addEventListener('click', () => {
        this.settings.trafficDensity = d.id;
        syncDensity();
        this.refreshSettings();
        this.cb.onSettingsChange('trafficDensity', true);
      });
      pillBtns.push(pill);
      pills.append(pill);
    }
    densityBox.append(densityHeader, pills);
    this.refreshers.push(syncDensity);
    syncDensity();

    const mback = el('button', 'btn', 'Back');
    mback.addEventListener('click', () => { this.modeScreen.classList.add('hidden'); this.menu.classList.remove('hidden'); });
    this.modeScreen.append(mrow, densityBox, mback);

    // --- Vehicle selection with Street / JDM category filter
    this.vehScreen = el('div', 'screen hidden');
    this.vehScreen.append(el('h2', undefined, 'Choose your vehicle'));

    const catTabs = el('div', 'veh-tabs');
    for (const cat of VEH_CATEGORIES) {
      const tab = el('button', 'pill', cat.label);
      tab.type = 'button';
      tab.addEventListener('click', () => this.selectVehicleCategory(cat.id));
      this.vehCatBtns.push(tab);
      catTabs.append(tab);
    }
    this.vehScreen.append(catTabs);

    const vrow = el('div', 'cards veh-cards');
    for (const k of VEHICLE_ORDER) {
      const cfg = VEHICLES[k];
      const card = el('button', 'card veh');
      const badge = el('span', `veh-badge ${cfg.category}`, cfg.category.toUpperCase());
      const img = el('img', 'card-img');
      img.alt = cfg.name;
      this.imgs.push(img);
      const top = Math.round(cfg.vMax * 3.6);
      const titleRow = el('div', 'card-title-row');
      titleRow.append(el('div', 'card-title', cfg.name), badge);
      card.append(img, titleRow, el('div', 'card-desc', cfg.blurb));
      const stats = el('div', 'stats-grid');
      const add = (label: string, v: number, text?: string) => {
        const r = el('div', 'stat');
        r.append(el('span', 'stat-l', label));
        const b = el('div', 'stat-bar');
        const f = el('div', 'stat-fill');
        f.style.width = Math.round(v * 100) + '%';
        b.append(f);
        r.append(b, el('span', 'stat-v', text ?? ''));
        stats.append(r);
      };
      add('Top speed', cfg.stats.speed, top + ' km/h');
      add('Acceleration', cfg.stats.accel);
      add('Handling', cfg.stats.handling);
      add('Weight', cfg.stats.weight, Math.round(cfg.mass) + ' kg');
      card.append(stats);
      card.addEventListener('click', () => this.selectVehicle(k));
      this.vehCards.push(card);
      vrow.append(card);
    }
    const vact = el('div', 'actions');
    const vback = el('button', 'btn', 'Back');
    vback.addEventListener('click', () => { this.vehScreen.classList.add('hidden'); this.modeScreen.classList.remove('hidden'); });
    const go = el('button', 'btn big primary', 'Start');
    go.addEventListener('click', () => { go.blur(); cb.onStart(this.mode, this.vehicle); });
    vact.append(vback, go);
    this.vehScreen.append(vrow, vact);
    this.selectVehicleCategory('all');
    this.selectVehicle('sedan');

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
    ap.append(el('p', undefined, 'Endless Horizons is an independent, procedurally generated driving game built with Three.js. Roads, landscapes, towns, cities and rivers are generated from a seed as you drive, and every sound is synthesised live.'));
    const p2 = el('p');
    p2.innerHTML = '<kbd>W</kbd>/<kbd>S</kbd> accelerate &amp; brake/reverse &middot; <kbd>A</kbd>/<kbd>D</kbd> steer &middot; <kbd>Space</kbd> handbrake (drift) &middot; <kbd>Shift</kbd> NOS &middot; <kbd>H</kbd> horn &middot; <kbd>J</kbd>/<kbd>L</kbd> blinkers &middot; <kbd>K</kbd> hazard &middot; <kbd>C</kbd> camera &middot; <kbd>R</kbd> reset &middot; <kbd>Esc</kbd> pause.';
    ap.append(p2, el('p', undefined, 'Tip: pick Potato or Low quality in Settings on older laptops.'));
    const aBack = el('button', 'btn', 'Back');
    aBack.addEventListener('click', () => { this.about.classList.add('hidden'); this.menu.classList.remove('hidden'); });
    const aAct = el('div', 'actions');
    aAct.append(aBack);
    ap.append(aAct);
    this.about.append(ap);

    // --- Settings
    this.settingsScreen = el('div', 'screen hidden');
    this.settingsScreen.append(this.buildSettings());

    // --- Mobile Vertical / Portrait Rotate-to-Landscape Overlay
    this.rotateOverlay = el('div', 'rotate-overlay hidden');
    const rCard = el('div', 'rotate-card');
    const rIcon = el('div', 'rotate-icon');
    rIcon.innerHTML = '<svg viewBox="0 0 64 64" width="64" height="64" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="18" y="8" width="28" height="48" rx="5"/><line x1="29" y1="50" x2="35" y2="50"/><path d="M52 24a18 18 0 0 1-6 14"/><polyline points="46 32 46 38 52 38"/></svg>';
    rCard.append(
      rIcon,
      el('h2', undefined, 'Rotate to Landscape'),
      el('p', undefined, 'Endless Horizons is built for widescreen driving. Rotate your phone horizontally for the full road view and touch controls.'),
    );
    const rActions = el('div', 'rotate-actions');
    const lockBtn = el('button', 'btn big primary', 'Switch to Landscape');
    lockBtn.addEventListener('click', () => {
      lockBtn.blur();
      void this.requestLandscape();
    });
    const dismissBtn = el('button', 'btn', 'Continue in Portrait');
    dismissBtn.addEventListener('click', () => {
      dismissBtn.blur();
      this.portraitDismissed = true;
      this.rotateOverlay.classList.add('hidden');
    });
    rActions.append(lockBtn, dismissBtn);
    rCard.append(rActions);
    this.rotateOverlay.append(rCard);

    root.append(this.hud, this.menu, this.modeScreen, this.vehScreen, this.pause, this.about, this.settingsScreen, this.rotateOverlay);

    window.addEventListener('resize', () => this.onViewportChange());
    window.addEventListener('orientationchange', () => this.onViewportChange());
    this.syncTouchControls();
    this.checkOrientation();
  }

  private async requestLandscape(): Promise<void> {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      /* fullscreen may be blocked or unsupported */
    }
    try {
      const orientation = screen.orientation as { lock?: (mode: string) => Promise<void> } | undefined;
      if (orientation?.lock) {
        await orientation.lock('landscape');
      }
    } catch {
      /* orientation lock unsupported on some browsers (e.g. iOS Safari) */
    }
    this.checkOrientation();
  }

  private onViewportChange(): void {
    this.syncTouchControls();
    this.checkOrientation();
  }

  checkOrientation(): void {
    const isPortrait = window.innerHeight > window.innerWidth;
    if (!isPortrait) {
      this.portraitDismissed = false;
      this.rotateOverlay.classList.add('hidden');
      return;
    }
    if (!isTouchDevice()) {
      this.rotateOverlay.classList.add('hidden');
      return;
    }
    this.cb.onPortraitBlocked();
    if (!this.portraitDismissed) {
      this.rotateOverlay.classList.remove('hidden');
    }
  }

  syncTouchControls(): void {
    const enabled =
      this.settings.touchControls === 'on' ||
      (this.settings.touchControls === 'auto' && isTouchDevice());
    this.hud.classList.toggle('touch-enabled', enabled);
    if (!enabled) {
      this.clearTouchState();
    }
  }

  private buildTouchControls(): HTMLElement {
    const layer = el('div', 'touch-controls');

    // Top utility & signaling strip
    const utils = el('div', 'touch-utils');
    const makeTapUtil = (label: string, title: string, onTap: () => void, cls = 'touch-util-btn') => {
      const btn = el('button', cls, label);
      btn.type = 'button';
      btn.setAttribute('aria-label', title);
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        btn.classList.add('pressed');
        onTap();
      });
      const release = () => btn.classList.remove('pressed');
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('lostpointercapture', release);
      return btn;
    };

    const makeHoldBtn = (control: TouchControl, label: string, subLabel: string | null, cls: string) => {
      const btn = el('button', cls);
      btn.type = 'button';
      btn.append(el('span', 'touch-btn-main', label));
      if (subLabel) btn.append(el('span', 'touch-btn-sub', subLabel));
      this.touchButtons.set(control, btn);

      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          btn.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        this.activePointers.set(e.pointerId, control);
        this.syncInputFromPointers();
      });
      const endPointer = (e: PointerEvent) => {
        if (this.activePointers.delete(e.pointerId)) {
          this.syncInputFromPointers();
        }
      };
      btn.addEventListener('pointerup', endPointer);
      btn.addEventListener('pointercancel', endPointer);
      btn.addEventListener('lostpointercapture', endPointer);
      return btn;
    };

    utils.append(
      makeHoldBtn('horn', 'HORN', null, 'touch-util-btn'),
      makeTapUtil('◀', 'Left Blinker', () => this.input.onBlinkLeft()),
      makeTapUtil('⚠', 'Hazard Lights', () => this.input.onHazard()),
      makeTapUtil('▶', 'Right Blinker', () => this.input.onBlinkRight()),
      makeTapUtil('CAM', 'Switch Camera', () => this.input.onCamera()),
      makeTapUtil('RESET', 'Reset Car', () => this.input.onReset()),
    );

    // Bottom-left unified steering pad (supports tap + smooth thumb slide)
    const steerPad = el('div', 'touch-steer-pad');
    const leftBtn = el('div', 'touch-pad touch-steer-btn');
    leftBtn.append(el('span', 'touch-btn-main', '◀'), el('span', 'touch-btn-sub', 'LEFT'));
    const rightBtn = el('div', 'touch-pad touch-steer-btn');
    rightBtn.append(el('span', 'touch-btn-main', '▶'), el('span', 'touch-btn-sub', 'RIGHT'));
    this.touchButtons.set('steer-left', leftBtn);
    this.touchButtons.set('steer-right', rightBtn);
    steerPad.append(leftBtn, rightBtn);

    const resolveSteerControl = (clientX: number): TouchControl => {
      const rect = steerPad.getBoundingClientRect();
      const mid = rect.left + rect.width * 0.5;
      return clientX < mid ? 'steer-left' : 'steer-right';
    };

    steerPad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        steerPad.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      this.activePointers.set(e.pointerId, resolveSteerControl(e.clientX));
      this.syncInputFromPointers();
    });
    steerPad.addEventListener('pointermove', (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      const next = resolveSteerControl(e.clientX);
      if (this.activePointers.get(e.pointerId) !== next) {
        this.activePointers.set(e.pointerId, next);
        this.syncInputFromPointers();
      }
    });
    const endSteer = (e: PointerEvent) => {
      if (this.activePointers.delete(e.pointerId)) {
        this.syncInputFromPointers();
      }
    };
    steerPad.addEventListener('pointerup', endSteer);
    steerPad.addEventListener('pointercancel', endSteer);
    steerPad.addEventListener('lostpointercapture', endSteer);

    // Bottom-right pedal & drift/NOS cluster
    const rightCluster = el('div', 'touch-right-cluster');
    const auxRow = el('div', 'touch-aux-row');
    auxRow.append(
      makeHoldBtn('handbrake', 'DRIFT', 'HANDBRAKE', 'touch-pad touch-aux-btn drift'),
      makeHoldBtn('nos', 'NOS', 'BOOST', 'touch-pad touch-aux-btn nos'),
    );
    const pedalsRow = el('div', 'touch-pedals-row');
    pedalsRow.append(
      makeHoldBtn('brake', 'BRAKE', 'REV', 'touch-pad touch-pedal-btn brake'),
      makeHoldBtn('gas', 'GAS', 'DRIVE', 'touch-pad touch-pedal-btn gas'),
    );
    rightCluster.append(auxRow, pedalsRow);

    layer.append(utils, steerPad, rightCluster);
    return layer;
  }

  private syncInputFromPointers(): void {
    let steerLeft = false;
    let steerRight = false;
    let gas = false;
    let brake = false;
    let handbrake = false;
    let nos = false;
    let horn = false;

    for (const ctrl of this.activePointers.values()) {
      if (ctrl === 'steer-left') steerLeft = true;
      else if (ctrl === 'steer-right') steerRight = true;
      else if (ctrl === 'gas') gas = true;
      else if (ctrl === 'brake') brake = true;
      else if (ctrl === 'handbrake') handbrake = true;
      else if (ctrl === 'nos') nos = true;
      else if (ctrl === 'horn') horn = true;
    }

    this.input.touchSteer = (steerLeft ? 1 : 0) - (steerRight ? 1 : 0);
    this.input.touchThrottle = gas ? 1 : 0;
    this.input.touchBrake = brake ? 1 : 0;
    this.input.touchHandbrake = handbrake;
    this.input.touchNos = nos;
    this.input.touchHorn = horn;

    this.touchButtons.get('steer-left')?.classList.toggle('pressed', steerLeft);
    this.touchButtons.get('steer-right')?.classList.toggle('pressed', steerRight);
    this.touchButtons.get('gas')?.classList.toggle('pressed', gas);
    this.touchButtons.get('brake')?.classList.toggle('pressed', brake);
    this.touchButtons.get('handbrake')?.classList.toggle('pressed', handbrake);
    this.touchButtons.get('nos')?.classList.toggle('pressed', nos);
    this.touchButtons.get('horn')?.classList.toggle('pressed', horn);
  }

  private clearTouchState(): void {
    this.activePointers.clear();
    for (const btn of this.touchButtons.values()) {
      btn.classList.remove('pressed');
    }
  }

  private openVehicles(): void {
    if (!this.previewsReady) {
      this.previewsReady = true;
      const urls = this.cb.getPreviews();
      VEHICLE_ORDER.forEach((k, i) => { this.imgs[i].src = urls[k]; });
    }
    this.vehScreen.classList.remove('hidden');
  }

  private selectVehicleCategory(cat: VehicleCategory): void {
    this.vehCategory = cat;
    VEH_CATEGORIES.forEach((c, i) => this.vehCatBtns[i].classList.toggle('sel', c.id === cat));
    let firstVisible: VehicleKind | null = null;
    let currentVisible = false;
    VEHICLE_ORDER.forEach((id, i) => {
      const match = cat === 'all' || VEHICLES[id].category === cat;
      this.vehCards[i].classList.toggle('hidden', !match);
      if (match) {
        if (!firstVisible) firstVisible = id;
        if (id === this.vehicle) currentVisible = true;
      }
    });
    if (!currentVisible && firstVisible) {
      this.selectVehicle(firstVisible);
    }
  }

  private selectVehicle(k: VehicleKind): void {
    this.vehicle = k;
    VEHICLE_ORDER.forEach((id, i) => this.vehCards[i].classList.toggle('sel', id === k));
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
        (s as unknown as Record<string, unknown>)[key] = key === 'shadows' ? Number(v) : v;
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
    select('Graphics quality', 'quality', QUALITY_ORDER.map((q) => [q, PRESETS[q].label] as [string, string]));
    slider('Render distance', 'renderDistance', 300, 2200, 50, (v) => v + ' m');
    slider('Vegetation density', 'vegetation', 0, 1, 0.05, (v) => Math.round(v * 100) + '%');
    select('Shadow quality', 'shadows', [['0', 'Off'], ['1', 'Basic'], ['2', 'Good']]);
    slider('Time speed', 'timeSpeed', 0, 10, 0.5, (v) => (v === 0 ? 'Frozen' : v + 'x'));
    const wOpts: [WeatherMode, string][] = [['auto', 'Automatic'], ['clear', 'Clear'], ['cloudy', 'Cloudy'], ['fog', 'Fog'], ['rain', 'Rain']];
    select('Weather', 'weather', wOpts);
    slider('Weather intensity', 'weatherIntensity', 0, 1, 0.05, (v) => Math.round(v * 100) + '%');
    select('NPC car density', 'trafficDensity', TRAFFIC_DENSITIES.map((d) => [d.id, d.label] as [string, string]));
    slider('Field of view', 'fov', 55, 100, 1, (v) => v + '°');
    const tOpts: [TouchMode, string][] = [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']];
    select('Touch controls', 'touchControls', tOpts);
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

  private hideAll(): void {
    for (const s of [this.menu, this.pause, this.settingsScreen, this.about, this.modeScreen, this.vehScreen]) s.classList.add('hidden');
  }

  showMenu(): void {
    this.hud.classList.add('hidden');
    this.hideAll();
    this.menu.classList.remove('hidden');
  }

  showPause(): void {
    this.pause.classList.remove('hidden');
  }

  hideMenus(): void {
    this.hideAll();
    this.hud.classList.remove('hidden');
    this.hintsEl.style.opacity = '1';
    window.setTimeout(() => { this.hintsEl.style.opacity = '0.25'; }, 12000);
  }

  updateHud(d: HudData): void {
    this.speedEl.textContent = String(Math.round(d.speed));
    this.gearEl.textContent = d.gear;
    this.distEl.textContent = d.distance < 1000 ? Math.round(d.distance) + ' m' : (d.distance / 1000).toFixed(2) + ' km';
    this.clockEl.textContent = d.clock;
    this.compassEl.textContent = d.compass;
    this.weatherEl.textContent = d.weather;
    this.camEl.textContent = d.camera + ' camera';
    this.statsEl.textContent = this.settings.showFps ? d.stats : '';
    this.nosFill.style.width = Math.round(d.nos * 100) + '%';
    this.nosBox.classList.toggle('active', d.nosActive);
    this.nosBox.classList.toggle('low', d.nos < 0.2);
    this.blinkLeftEl.classList.toggle('on', d.blinkLeft);
    this.blinkRightEl.classList.toggle('on', d.blinkRight);
  }
}
