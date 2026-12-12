export type VehicleKind = 'sedan' | 'suv' | 'super';

export interface EngineSound {
  /** pitch multiplier on the firing frequency (rpm/30) */
  mult: number;
  types: OscillatorType[];
  mix: number[];
  filterBase: number;
  filterRpm: number;
  filterThr: number;
  gain: number;
  sub: number;
}

export interface VehicleConfig {
  kind: VehicleKind;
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
  /** UI stats, 0..1 */
  stats: { speed: number; accel: number; handling: number; weight: number };
  engine: EngineSound;
}

export const VEHICLES: Record<VehicleKind, VehicleConfig> = {
  sedan: {
    kind: 'sedan', name: 'Classic Coupe', blurb: 'The original. Light, friendly and easy to slide.',
    mass: 1250, wheelbase: 2.7, track: 1.76, wheelR: 0.33, frontWeight: 0.52,
    idle: 900, redline: 6800, peakRpm: 4300, rpmRange: 4600, torque: 260,
    gears: [0, 3.6, 2.2, 1.55, 1.15, 0.9, 0.74], reverse: 3.4, finalDrive: 3.7,
    vMax: 52, drag: 0.42, brake: 9800, mu: 1.05, gripFront: 1.0, gripRear: 1.0, downforce: 0,
    steerMax: 0.62, steerFall: 13, halfWidth: 0.95,
    stats: { speed: 0.46, accel: 0.4, handling: 0.75, weight: 0.4 },
    engine: { mult: 1, types: ['sawtooth', 'square', 'sawtooth'], mix: [0.5, 0.28, 0.24], filterBase: 250, filterRpm: 0.45, filterThr: 700, gain: 1, sub: 0 },
  },
  suv: {
    kind: 'suv', name: 'Performance SUV', blurb: 'Heavy twin-turbo V8 brute. 280 km/h, big and planted.',
    mass: 2250, wheelbase: 3.0, track: 1.98, wheelR: 0.39, frontWeight: 0.55,
    idle: 800, redline: 6600, peakRpm: 3800, rpmRange: 4600, torque: 900,
    gears: [0, 3.8, 2.5, 1.8, 1.4, 1.1, 0.9, 0.75], reverse: 3.6, finalDrive: 4.15,
    vMax: 77.8, drag: 0.56, brake: 17000, mu: 1.12, gripFront: 1.0, gripRear: 1.02, downforce: 2.5e-5,
    steerMax: 0.54, steerFall: 16, halfWidth: 1.08,
    stats: { speed: 0.7, accel: 0.62, handling: 0.5, weight: 0.85 },
    engine: { mult: 0.6, types: ['sawtooth', 'square', 'sawtooth'], mix: [0.55, 0.4, 0.2], filterBase: 170, filterRpm: 0.3, filterThr: 650, gain: 1.15, sub: 0.35 },
  },
  super: {
    kind: 'super', name: 'Hyper Coupe', blurb: 'Exotic mid-engine supercar. 400 km/h, savage acceleration.',
    mass: 1500, wheelbase: 2.7, track: 1.92, wheelR: 0.35, frontWeight: 0.43,
    idle: 1000, redline: 8600, peakRpm: 5600, rpmRange: 6200, torque: 1000,
    gears: [0, 4.25, 2.55, 1.77, 1.35, 1.08, 0.91, 0.785], reverse: 3.6, finalDrive: 3.4,
    vMax: 111, drag: 0.29, brake: 15500, mu: 1.38, gripFront: 1.03, gripRear: 1.0, downforce: 6.5e-5,
    steerMax: 0.58, steerFall: 18, halfWidth: 1.02,
    stats: { speed: 1, accel: 1, handling: 0.9, weight: 0.5 },
    engine: { mult: 1.55, types: ['sawtooth', 'sawtooth', 'square'], mix: [0.5, 0.35, 0.2], filterBase: 420, filterRpm: 0.7, filterThr: 1100, gain: 0.95, sub: 0 },
  },
};

export const VEHICLE_ORDER: VehicleKind[] = ['sedan', 'suv', 'super'];
