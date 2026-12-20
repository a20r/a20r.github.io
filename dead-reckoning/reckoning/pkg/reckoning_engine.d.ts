/* tslint:disable */
/* eslint-disable */
/**
 * Runs once when the module is initialised, before any export is called.
 */
export function start(): void;
/**
 * Display form of a coordinate pair, for example "47.92° N, 106.92° E". Zero reads as N and E.
 */
export function format_coords(lat: number, lon: number): string;
/**
 * Seed of the daily challenge for a UTC date, the integer YYYYMMDD.
 */
export function daily_seed(year: number, month: number, day: number): number;
/**
 * Rank row for a game total, 0 (Master Navigator) to 5 (Castaway).
 */
export function rank_for(total: number): number;
/**
 * The offline reader: finds a country, city or well-known region in the text. Deterministic, no network.
 */
export function read_offline(world: World, text: string): Reading;
/**
 * Points for a centre distance and an answer radius, both in km, per PRD section 5. The radius is clamped here.
 */
export function points_for(km: number, radius_km: number): number;
/**
 * Haversine distance in km with R = 6371.0. Latitude first, degrees.
 */
export function distance_km(lat1: number, lon1: number, lat2: number, lon2: number): number;
export enum Mode {
  Landfall = 0,
  Ports = 1,
  OpenWater = 2,
}
/**
 * Mirrors the `status` strings of the interpreter contract: "ok", "unclear", "coordinates".
 */
export enum ReadingStatus {
  Ok = 0,
  Unclear = 1,
  Coordinates = 2,
}
export class Camera {
  private constructor();
/**
** Return copy of self without private attributes.
*/
  toJSON(): Object;
/**
* Return stringified version of self.
*/
  toString(): string;
  free(): void;
  /**
   * The point at the centre of the view.
   */
  lat: number;
  lon: number;
  /**
   * Globe radius divided by the home radius, which is 0.46 of the shorter frame side. Larger is closer.
   */
  zoom: number;
}
export class Game {
  free(): void;
  /**
   * Number of rounds scored so far, which is also the index of the round in play.
   */
  rounds_done(): number;
  /**
   * Generates all five targets at once. The game is fully determined by seed and mode.
   */
  constructor(world: World, seed: number, mode: Mode);
  mode(): Mode;
  /**
   * Rank row for the current total, 0 (Master Navigator) to 5 (Castaway).
   */
  rank(): number;
  seed(): number;
  /**
   * Scores and records an `ok` reading. Throws unless `round` equals `rounds_done()`, so a round scores once.
   */
  score(round: number, guess_lat: number, guess_lon: number, radius_km: number): RoundResult;
  total(): number;
  /**
   * Result of a scored round. Throws when the round has not been scored.
   */
  result(round: number): RoundResult;
  /**
   * Always 5.
   */
  rounds(): number;
  /**
   * Target of a round, already snapped to 0.01 degrees. Throws when the round is out of range.
   */
  target(round: number): LatLon;
}
export class Globe {
  free(): void;
  clear_legs(): void;
  /**
   * Starts a rotate drag. The geographic point under (x, y) stays under the pointer during the drag.
   */
  drag_start(x: number, y: number): void;
  /**
   * Turns rendering on or off. While off, frame() draws nothing and returns false, and animations are finished.
   * The shell turns it on after showing the canvas (reveal, summary) and off before hiding it.
   */
  set_active(on: boolean): void;
  /**
   * Centres on the guess of a leg, zoomed so its area circle fits the frame. This is the opening view of a reveal.
   */
  frame_guess(index: number, duration_ms: number): void;
  /**
   * Sets the drawn fraction of the arc, 0 to 1 from the guess end. The shell animates this value.
   */
  set_leg_arc(index: number, progress: number): void;
  /**
   * Shows the target marker of a leg. With `animate` it plays the landing animation from DESIGN.md.
   */
  show_target(index: number, animate: boolean): void;
  /**
   * The shell forwards the canvas webglcontextlost event here, after calling preventDefault on it.
   */
  context_lost(): void;
  /**
   * Batch form of project. Input is [lat, lon, ...]. Output is [x, y, facing, ...], and facing <= 0 means hidden.
   */
  project_many(lat_lon: Float64Array): Float32Array;
  /**
   * Draws the parallel and the meridian of every shown target as thin signal lines. Off by default.
   * They fade in with the landing animation of show_target.
   */
  set_cross_lines(on: boolean): void;
  /**
   * The shell forwards the canvas webglcontextrestored event here. All GL objects are rebuilt.
   */
  context_restored(): void;
  /**
   * Jumps every running engine animation to its end state.
   */
  finish_animations(): void;
  /**
   * Shows or hides every area circle. The shell hides them on the summary, where five would crowd the globe.
   */
  set_areas_visible(on: boolean): void;
  /**
   * When on, every engine animation (camera, frame, target landing) cuts to its end state.
   */
  set_reduced_motion(on: boolean): void;
  /**
   * Takes over the canvas. Throws when WebGL2 is not available or a shader fails to build.
   * The globe starts inactive, because the canvas is hidden until the first reveal.
   */
  constructor(canvas: HTMLCanvasElement, world: World);
  /**
   * Advances animations to `now_ms` (the requestAnimationFrame timestamp) and draws if anything changed.
   * Returns true while an engine animation is running, which means the shell must request another frame.
   */
  frame(now_ms: number): boolean;
  /**
   * Moves the view centre by a fraction of the visible span. Positive dx is east, positive dy is north.
   */
  nudge(dx: number, dy: number): void;
  camera(): Camera;
  /**
   * Eases the camera to a centre and zoom over `duration_ms`. A duration of 0 cuts.
   */
  fly_to(lat: number, lon: number, zoom: number, duration_ms: number): void;
  /**
   * Number of frames actually drawn since construction.
   */
  frames(): number;
  /**
   * Sets the canvas size in CSS pixels. The engine caps the pixel ratio at 2 and sizes the drawing buffer.
   */
  resize(css_width: number, css_height: number, device_pixel_ratio: number): void;
  /**
   * Canvas position of a point on the globe.
   */
  project(lat: number, lon: number): ScreenPoint;
  /**
   * Defines leg `index` (0 to 4). It starts with the guess marker and area circle shown, the arc undrawn
   * and the target hidden. `radius_km` is the clamped radius from RoundResult.
   */
  set_leg(index: number, guess_lat: number, guess_lon: number, radius_km: number, target_lat: number, target_lon: number): void;
  /**
   * Great-circle length in km that the shorter side of the frame spans through the view centre.
   */
  span_km(): number;
  /**
   * Multiplies the zoom by `factor`, keeping the point under (x, y) fixed where the limits allow.
   */
  zoom_at(factor: number, x: number, y: number): void;
  drag_end(): void;
  drag_move(x: number, y: number): void;
  /**
   * Frames a leg by the PRD rule: guess and target at most 100 degrees apart are both fitted (with the area
   * circle when it fits), else the target is centred at zoom 1. Never tighter than 1,000 km across.
   */
  frame_leg(index: number, duration_ms: number): void;
  /**
   * Sets the box the globe is centred in, in CSS pixels from the canvas top left. It may extend past the canvas.
   * The home radius is 0.46 of its shorter side. The change eases over `duration_ms`, and 0 cuts.
   */
  set_frame(x: number, y: number, width: number, height: number, duration_ms: number): void;
  /**
   * Number of triangles submitted in the last drawn frame.
   */
  triangles(): number;
}
export class LatLon {
  private constructor();
/**
** Return copy of self without private attributes.
*/
  toJSON(): Object;
/**
* Return stringified version of self.
*/
  toString(): string;
  free(): void;
  lat: number;
  lon: number;
}
/**
 * What the offline reader made of an answer. Same fields as the Worker's JSON.
 */
export class Reading {
  private constructor();
/**
** Return copy of self without private attributes.
*/
  toJSON(): Object;
/**
* Return stringified version of self.
*/
  toString(): string;
  free(): void;
  status: ReadingStatus;
  /**
   * For example "Tokyo, Japan" or "Mongolia". Empty unless the status is Ok.
   */
  label: string;
  lat: number;
  lon: number;
  radius_km: number;
  /**
   * Always empty for the offline reader.
   */
  remark: string;
}
/**
 * Everything the shell needs to show one scored round. Ids index the PRD tables; copy lives in JS.
 */
export class RoundResult {
  private constructor();
/**
** Return copy of self without private attributes.
*/
  toJSON(): Object;
/**
* Return stringified version of self.
*/
  toString(): string;
  free(): void;
  /**
   * 0-based round index.
   */
  round: number;
  target_lat: number;
  target_lon: number;
  guess_lat: number;
  guess_lon: number;
  /**
   * The radius used for scoring, after clamping to 5 to 5,000 km.
   */
  radius_km: number;
  /**
   * Unrounded great-circle distance from the target to the guess centre.
   */
  km: number;
  points: number;
  /**
   * Running total after this round.
   */
  total: number;
  /**
   * Points lost to breadth: points(km, 5) - points(km, radius_km).
   */
  cost: number;
  /**
   * True when the precision line is shown, which is when cost is at least 50.
   */
  precision: boolean;
  /**
   * Which PRD table the verdict comes from: 0 distance band, 1 area verdict, 2 error hint.
   */
  verdict_kind: number;
  /**
   * Row within that table: 0 to 8 for bands, 0 to 2 for area verdicts, 0 to 3 for hints.
   */
  verdict: number;
  /**
   * 0 country, 1 city, 2 open water.
   */
  heading_kind: number;
  /**
   * Country or city name of the target. Empty for open water.
   */
  heading: string;
  /**
   * 0 "<km> km <bearing> of <city>, <country>.", 1 "At <city>, <country>.", 2 "<country>. Population about <n>."
   */
  detail_kind: number;
  city: string;
  /**
   * Empty when the place has no country polygon.
   */
  city_country: string;
  city_km: number;
  /**
   * Bearing from the city to the target: 0 N, 1 NE, 2 E, 3 SE, 4 S, 5 SW, 6 W, 7 NW.
   */
  bearing: number;
  /**
   * Unrounded population of the city.
   */
  population: number;
}
export class ScreenPoint {
  private constructor();
/**
** Return copy of self without private attributes.
*/
  toJSON(): Object;
/**
* Return stringified version of self.
*/
  toString(): string;
  free(): void;
  x: number;
  y: number;
  /**
   * False when the point is on the far side of the globe.
   */
  visible: boolean;
  /**
   * Cosine of the angle between the surface normal and the view: 1 at the centre, 0 on the limb.
   */
  facing: number;
}
export class World {
  free(): void;
  place_count(): number;
  country_count(): number;
  /**
   * Decodes the bytes of data/world.bin. Throws an Error when the data is damaged.
   */
  constructor(bytes: Uint8Array);
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly __wbg_camera_free: (a: number, b: number) => void;
  readonly __wbg_game_free: (a: number, b: number) => void;
  readonly __wbg_get_camera_lat: (a: number) => number;
  readonly __wbg_get_camera_lon: (a: number) => number;
  readonly __wbg_get_camera_zoom: (a: number) => number;
  readonly __wbg_get_reading_label: (a: number, b: number) => void;
  readonly __wbg_get_reading_remark: (a: number, b: number) => void;
  readonly __wbg_get_reading_status: (a: number) => number;
  readonly __wbg_get_roundresult_bearing: (a: number) => number;
  readonly __wbg_get_roundresult_city: (a: number, b: number) => void;
  readonly __wbg_get_roundresult_city_country: (a: number, b: number) => void;
  readonly __wbg_get_roundresult_city_km: (a: number) => number;
  readonly __wbg_get_roundresult_cost: (a: number) => number;
  readonly __wbg_get_roundresult_detail_kind: (a: number) => number;
  readonly __wbg_get_roundresult_guess_lon: (a: number) => number;
  readonly __wbg_get_roundresult_heading: (a: number, b: number) => void;
  readonly __wbg_get_roundresult_heading_kind: (a: number) => number;
  readonly __wbg_get_roundresult_km: (a: number) => number;
  readonly __wbg_get_roundresult_points: (a: number) => number;
  readonly __wbg_get_roundresult_population: (a: number) => number;
  readonly __wbg_get_roundresult_precision: (a: number) => number;
  readonly __wbg_get_roundresult_radius_km: (a: number) => number;
  readonly __wbg_get_roundresult_round: (a: number) => number;
  readonly __wbg_get_roundresult_total: (a: number) => number;
  readonly __wbg_get_roundresult_verdict: (a: number) => number;
  readonly __wbg_get_roundresult_verdict_kind: (a: number) => number;
  readonly __wbg_get_screenpoint_facing: (a: number) => number;
  readonly __wbg_get_screenpoint_visible: (a: number) => number;
  readonly __wbg_get_screenpoint_x: (a: number) => number;
  readonly __wbg_get_screenpoint_y: (a: number) => number;
  readonly __wbg_globe_free: (a: number, b: number) => void;
  readonly __wbg_latlon_free: (a: number, b: number) => void;
  readonly __wbg_reading_free: (a: number, b: number) => void;
  readonly __wbg_roundresult_free: (a: number, b: number) => void;
  readonly __wbg_screenpoint_free: (a: number, b: number) => void;
  readonly __wbg_set_camera_lat: (a: number, b: number) => void;
  readonly __wbg_set_camera_lon: (a: number, b: number) => void;
  readonly __wbg_set_camera_zoom: (a: number, b: number) => void;
  readonly __wbg_set_reading_label: (a: number, b: number, c: number) => void;
  readonly __wbg_set_reading_remark: (a: number, b: number, c: number) => void;
  readonly __wbg_set_reading_status: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_bearing: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_city: (a: number, b: number, c: number) => void;
  readonly __wbg_set_roundresult_city_country: (a: number, b: number, c: number) => void;
  readonly __wbg_set_roundresult_city_km: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_cost: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_detail_kind: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_guess_lon: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_heading: (a: number, b: number, c: number) => void;
  readonly __wbg_set_roundresult_heading_kind: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_km: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_points: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_population: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_precision: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_radius_km: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_round: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_total: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_verdict: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_verdict_kind: (a: number, b: number) => void;
  readonly __wbg_set_screenpoint_facing: (a: number, b: number) => void;
  readonly __wbg_set_screenpoint_visible: (a: number, b: number) => void;
  readonly __wbg_set_screenpoint_x: (a: number, b: number) => void;
  readonly __wbg_set_screenpoint_y: (a: number, b: number) => void;
  readonly __wbg_world_free: (a: number, b: number) => void;
  readonly daily_seed: (a: number, b: number, c: number) => number;
  readonly distance_km: (a: number, b: number, c: number, d: number) => number;
  readonly format_coords: (a: number, b: number, c: number) => void;
  readonly game_mode: (a: number) => number;
  readonly game_new: (a: number, b: number, c: number) => number;
  readonly game_rank: (a: number) => number;
  readonly game_result: (a: number, b: number, c: number) => void;
  readonly game_rounds: (a: number) => number;
  readonly game_rounds_done: (a: number) => number;
  readonly game_score: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
  readonly game_seed: (a: number) => number;
  readonly game_target: (a: number, b: number, c: number) => void;
  readonly game_total: (a: number) => number;
  readonly globe_camera: (a: number) => number;
  readonly globe_clear_legs: (a: number) => void;
  readonly globe_context_lost: (a: number) => void;
  readonly globe_context_restored: (a: number, b: number) => void;
  readonly globe_drag_end: (a: number) => void;
  readonly globe_drag_move: (a: number, b: number, c: number) => void;
  readonly globe_drag_start: (a: number, b: number, c: number) => void;
  readonly globe_finish_animations: (a: number) => void;
  readonly globe_fly_to: (a: number, b: number, c: number, d: number, e: number) => void;
  readonly globe_frame: (a: number, b: number) => number;
  readonly globe_frame_guess: (a: number, b: number, c: number) => void;
  readonly globe_frame_leg: (a: number, b: number, c: number) => void;
  readonly globe_frames: (a: number) => number;
  readonly globe_new: (a: number, b: number, c: number) => void;
  readonly globe_nudge: (a: number, b: number, c: number) => void;
  readonly globe_project: (a: number, b: number, c: number) => number;
  readonly globe_project_many: (a: number, b: number, c: number, d: number) => void;
  readonly globe_resize: (a: number, b: number, c: number, d: number) => void;
  readonly globe_set_active: (a: number, b: number) => void;
  readonly globe_set_areas_visible: (a: number, b: number) => void;
  readonly globe_set_cross_lines: (a: number, b: number) => void;
  readonly globe_set_frame: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
  readonly globe_set_leg: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
  readonly globe_set_leg_arc: (a: number, b: number, c: number) => void;
  readonly globe_set_reduced_motion: (a: number, b: number) => void;
  readonly globe_show_target: (a: number, b: number, c: number) => void;
  readonly globe_span_km: (a: number) => number;
  readonly globe_triangles: (a: number) => number;
  readonly globe_zoom_at: (a: number, b: number, c: number, d: number) => void;
  readonly points_for: (a: number, b: number) => number;
  readonly rank_for: (a: number) => number;
  readonly read_offline: (a: number, b: number, c: number) => number;
  readonly start: () => void;
  readonly world_country_count: (a: number) => number;
  readonly world_new: (a: number, b: number, c: number) => void;
  readonly world_place_count: (a: number) => number;
  readonly __wbg_get_latlon_lat: (a: number) => number;
  readonly __wbg_get_latlon_lon: (a: number) => number;
  readonly __wbg_get_reading_lat: (a: number) => number;
  readonly __wbg_get_reading_lon: (a: number) => number;
  readonly __wbg_get_reading_radius_km: (a: number) => number;
  readonly __wbg_get_roundresult_guess_lat: (a: number) => number;
  readonly __wbg_get_roundresult_target_lat: (a: number) => number;
  readonly __wbg_get_roundresult_target_lon: (a: number) => number;
  readonly __wbg_set_latlon_lat: (a: number, b: number) => void;
  readonly __wbg_set_latlon_lon: (a: number, b: number) => void;
  readonly __wbg_set_reading_lat: (a: number, b: number) => void;
  readonly __wbg_set_reading_lon: (a: number, b: number) => void;
  readonly __wbg_set_reading_radius_km: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_guess_lat: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_target_lat: (a: number, b: number) => void;
  readonly __wbg_set_roundresult_target_lon: (a: number, b: number) => void;
  readonly __wbindgen_export_0: (a: number) => void;
  readonly __wbindgen_export_1: (a: number, b: number) => number;
  readonly __wbindgen_export_2: (a: number, b: number, c: number, d: number) => number;
  readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
  readonly __wbindgen_export_3: (a: number, b: number, c: number) => void;
  readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;
/**
* Instantiates the given `module`, which can either be bytes or
* a precompiled `WebAssembly.Module`.
*
* @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
*
* @returns {InitOutput}
*/
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
* If `module_or_path` is {RequestInfo} or {URL}, makes a request and
* for everything else, calls `WebAssembly.instantiate` directly.
*
* @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
*
* @returns {Promise<InitOutput>}
*/
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
