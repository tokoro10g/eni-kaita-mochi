export interface Vec2 {
  x: number;
  y: number;
}

export type MochiState = 'falling' | 'throat' | 'stomach';

export interface Mochi {
  id: number;
  /** Polygon vertices relative to centroid (x, y) */
  points: Vec2[];
  /** World position of centroid */
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Polygon area in virtual px^2 */
  area: number;
  /** Bounding box width */
  width: number;
  /** Bounding box height */
  height: number;
  /** Effective radius for throat collision */
  radius: number;
  /** Irregularity >= 1.0 (1.0 = perfect circle) */
  irregularity: number;
  /** Is kinako mochi (2x kcal, high friction) */
  isKinako: boolean;
  /** Calories */
  kcal: number;
  state: MochiState;
  /** Rotation angle (only used slightly in falling/stomach) */
  angle: number;
  angularVel: number;
  /** Time spent stuck/slow in throat */
  stuckTime: number;
  /** Kinako speckle offsets relative to centroid */
  speckles: Vec2[];
}

export interface ThroatNode {
  y: number;
  /** Base half-width of the throat at rest */
  baseHalfWidth: number;
  /** Current half-width (displaced by mochi + peristalsis) */
  currentHalfWidth: number;
  /** Spring velocity of the wall */
  wallVel: number;
  /** Peristalsis squeeze factor (-1..1) */
  peristalsisOffset: number;
}

export type GamePhase = 'title' | 'playing' | 'overtime' | 'result';

export type EndReason = 'clear' | 'suffocation' | 'waterlogged';

export interface GameStats {
  timeLeft: number;
  eatenKcal: number;
  eatenCount: number;
  wasteCount: number;
  suffocation: number; // 0..100
  moisture: number; // 0..100
  endReason: EndReason | null;
}
