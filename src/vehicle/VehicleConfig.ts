export type VehicleKind = 'sedan' | 'suv' | 'supra' | 'super';
export type VehicleCategory = 'all' | 'street' | 'jdm';

export interface EngineSound {
  /** pitch multiplier on the firing frequency (rpm/30) */
  mult: number;
  /** upper frequency cap (Hz) so high gears keep pulling all the way to redline */
  maxFreq: number;
  types: OscillatorType[];
  mix: number[];
  filterBase: number;
  filterRpm: number;
  filterThr: number;
  gain: number;
  sub: number;
  /** 0..1 turbocharger spool whistle + blow-off intensity */
  turbo: number;
  /** 0..1 transmission straight-cut / helical gear whine */
  whine: number;
  /** 0..1 exhaust overrun crackle & shift pop intensity */
  crackle: number;
  /** true for JDM high-boost compressor surge flutter ("stututu") on lift-off / shifts */
  flutter?: boolean;
}

export interface VehicleConfig {
  kind: VehicleKind;
  category: 'street' | 'jdm';
  name: string;
  blurb: string;
  mass: number;
  wheelbase: number;
  track: number;
  wheelR: number;
  /** fraction of mass on the front axle */
  frontWeight: number;
  idle: number;
  redline: number;
  peakRpm: number;
  rpmRange: number;
  torque: number;
  gears: number[];
  reverse: number;
  finalDrive: number;
  /** m/s */
  vMax: number;
  drag: number;
  brake: number;
  mu: number;
  gripFront: number;
  gripRear: number;
  /** extra grip per (m/s)^2 */
  downforce: number;
  steerMax: number;
  steerFall: number;
  halfWidth: number;
  halfLength: number;
  /** UI stats, 0..1 */
  stats: { speed: number; accel: number; handling: number; weight: number };
  engine: EngineSound;
}

export const VEHICLES: Record<VehicleKind, VehicleConfig> = {
  sedan: {
    kind: 'sedan', category: 'street', name: 'Classic Coupe', blurb: 'The original. Light, friendly and easy to slide.',
    mass: 1250, wheelbase: 2.7, track: 1.76, wheelR: 0.33, frontWeight: 0.52,
    idle: 900, redline: 6800, peakRpm: 4300, rpmRange: 4600, torque: 260,
    gears: [0, 3.6, 2.2, 1.55, 1.15, 0.9, 0.74], reverse: 3.4, finalDrive: 3.7,
    vMax: 52, drag: 0.42, brake: 16800, mu: 1.08, gripFront: 1.0, gripRear: 1.0, downforce: 0,
    steerMax: 0.62, steerFall: 14.5, halfWidth: 0.89, halfLength: 2.15,
    stats: { speed: 0.46, accel: 0.4, handling: 0.75, weight: 0.4 },
    engine: { mult: 1.02, maxFreq: 420, types: ['triangle', 'sine', 'triangle'], mix: [0.55, 0.35, 0.22], filterBase: 230, filterRpm: 0.38, filterThr: 520, gain: 1.0, sub: 0.24, turbo: 0.12, whine: 0.12, crackle: 0.25 },
  },
  suv: {
    kind: 'suv', category: 'street', name: 'Performance SUV', blurb: 'Heavy twin-turbo V8 brute. 280 km/h, big and planted.',
    mass: 2250, wheelbase: 3.0, track: 1.98, wheelR: 0.39, frontWeight: 0.55,
    idle: 800, redline: 6600, peakRpm: 3800, rpmRange: 4600, torque: 900,
    gears: [0, 3.8, 2.5, 1.8, 1.4, 1.1, 0.9, 0.75], reverse: 3.6, finalDrive: 4.15,
    vMax: 77.8, drag: 0.56, brake: 29500, mu: 1.15, gripFront: 1.01, gripRear: 1.03, downforce: 2.5e-5,
    steerMax: 0.56, steerFall: 17.5, halfWidth: 1.01, halfLength: 2.5,
    stats: { speed: 0.7, accel: 0.62, handling: 0.56, weight: 0.85 },
    engine: { mult: 0.76, maxFreq: 340, types: ['triangle', 'sine', 'triangle'], mix: [0.62, 0.45, 0.20], filterBase: 175, filterRpm: 0.30, filterThr: 460, gain: 1.12, sub: 0.44, turbo: 0.42, whine: 0.16, crackle: 0.45 },
  },
  supra: {
    kind: 'supra', category: 'jdm', name: 'Toyota Supra MK4', blurb: 'Legendary 2JZ-GTE twin-turbo inline-6. High-boost JDM icon with fierce top-end pull.',
    mass: 1380, wheelbase: 2.55, track: 1.82, wheelR: 0.34, frontWeight: 0.53,
    idle: 950, redline: 8200, peakRpm: 5400, rpmRange: 5600, torque: 680,
    gears: [0, 3.82, 2.36, 1.68, 1.31, 1.0, 0.79], reverse: 3.28, finalDrive: 3.55,
    vMax: 94.5, drag: 0.31, brake: 22500, mu: 1.28, gripFront: 1.02, gripRear: 1.01, downforce: 4.5e-5,
    steerMax: 0.60, steerFall: 16.5, halfWidth: 0.93, halfLength: 2.26,
    stats: { speed: 0.85, accel: 0.84, handling: 0.92, weight: 0.45 },
    engine: {
      mult: 1.44, maxFreq: 540, types: ['triangle', 'triangle', 'sine'], mix: [0.58, 0.42, 0.28],
      filterBase: 260, filterRpm: 0.48, filterThr: 680, gain: 1.08, sub: 0.32,
      turbo: 0.85, whine: 0.26, crackle: 0.65, flutter: true,
    },
  },
  super: {
    kind: 'super', category: 'street', name: 'Hyper Coupe', blurb: 'Exotic mid-engine supercar. 400 km/h, savage acceleration.',
    mass: 1500, wheelbase: 2.7, track: 1.92, wheelR: 0.35, frontWeight: 0.43,
    idle: 1000, redline: 8600, peakRpm: 5600, rpmRange: 6200, torque: 1000,
    gears: [0, 4.25, 2.55, 1.77, 1.35, 1.08, 0.91, 0.785], reverse: 3.6, finalDrive: 3.4,
    vMax: 111, drag: 0.29, brake: 26500, mu: 1.38, gripFront: 1.03, gripRear: 1.0, downforce: 6.5e-5,
    steerMax: 0.59, steerFall: 18.5, halfWidth: 1.0, halfLength: 2.3,
    stats: { speed: 1, accel: 1, handling: 0.9, weight: 0.5 },
    engine: { mult: 1.66, maxFreq: 620, types: ['triangle', 'triangle', 'sine'], mix: [0.56, 0.40, 0.30], filterBase: 310, filterRpm: 0.56, filterThr: 780, gain: 1.04, sub: 0.26, turbo: 0.68, whine: 0.38, crackle: 0.58 },
  },
};

export const VEHICLE_ORDER: VehicleKind[] = ['sedan', 'suv', 'supra', 'super'];
