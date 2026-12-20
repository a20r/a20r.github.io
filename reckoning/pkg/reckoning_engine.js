let wasm;

const heap = new Array(128).fill(undefined);

heap.push(undefined, null, true, false);

function getObject(idx) { return heap[idx]; }

let cachedUint8ArrayMemory0 = null;

function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function getArrayU8FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

function isLikeNone(x) {
    return x === undefined || x === null;
}

let heap_next = heap.length;

function addHeapObject(obj) {
    if (heap_next === heap.length) heap.push(heap.length + 1);
    const idx = heap_next;
    heap_next = heap[idx];

    heap[idx] = obj;
    return idx;
}

const cachedTextDecoder = (typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { ignoreBOM: true, fatal: true }) : { decode: () => { throw Error('TextDecoder not available') } } );

if (typeof TextDecoder !== 'undefined') { cachedTextDecoder.decode(); };

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return cachedTextDecoder.decode(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

function handleError(f, args) {
    try {
        return f.apply(this, args);
    } catch (e) {
        wasm.__wbindgen_export_0(addHeapObject(e));
    }
}

let WASM_VECTOR_LEN = 0;

const cachedTextEncoder = (typeof TextEncoder !== 'undefined' ? new TextEncoder('utf-8') : { encode: () => { throw Error('TextEncoder not available') } } );

const encodeString = (typeof cachedTextEncoder.encodeInto === 'function'
    ? function (arg, view) {
    return cachedTextEncoder.encodeInto(arg, view);
}
    : function (arg, view) {
    const buf = cachedTextEncoder.encode(arg);
    view.set(buf);
    return {
        read: arg.length,
        written: buf.length
    };
});

function passStringToWasm0(arg, malloc, realloc) {

    if (realloc === undefined) {
        const buf = cachedTextEncoder.encode(arg);
        const ptr = malloc(buf.length, 1) >>> 0;
        getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
        WASM_VECTOR_LEN = buf.length;
        return ptr;
    }

    let len = arg.length;
    let ptr = malloc(len, 1) >>> 0;

    const mem = getUint8ArrayMemory0();

    let offset = 0;

    for (; offset < len; offset++) {
        const code = arg.charCodeAt(offset);
        if (code > 0x7F) break;
        mem[ptr + offset] = code;
    }

    if (offset !== len) {
        if (offset !== 0) {
            arg = arg.slice(offset);
        }
        ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
        const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
        const ret = encodeString(arg, view);

        offset += ret.written;
        ptr = realloc(ptr, len, offset, 1) >>> 0;
    }

    WASM_VECTOR_LEN = offset;
    return ptr;
}

let cachedDataViewMemory0 = null;

function getDataViewMemory0() {
    if (cachedDataViewMemory0 === null || cachedDataViewMemory0.buffer.detached === true || (cachedDataViewMemory0.buffer.detached === undefined && cachedDataViewMemory0.buffer !== wasm.memory.buffer)) {
        cachedDataViewMemory0 = new DataView(wasm.memory.buffer);
    }
    return cachedDataViewMemory0;
}

let cachedFloat32ArrayMemory0 = null;

function getFloat32ArrayMemory0() {
    if (cachedFloat32ArrayMemory0 === null || cachedFloat32ArrayMemory0.byteLength === 0) {
        cachedFloat32ArrayMemory0 = new Float32Array(wasm.memory.buffer);
    }
    return cachedFloat32ArrayMemory0;
}

function getArrayF32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function dropObject(idx) {
    if (idx < 132) return;
    heap[idx] = heap_next;
    heap_next = idx;
}

function takeObject(idx) {
    const ret = getObject(idx);
    dropObject(idx);
    return ret;
}
/**
 * Runs once when the module is initialised, before any export is called.
 */
export function start() {
    wasm.start();
}

/**
 * Display form of a coordinate pair, for example "47.92° N, 106.92° E". Zero reads as N and E.
 * @param {number} lat
 * @param {number} lon
 * @returns {string}
 */
export function format_coords(lat, lon) {
    let deferred1_0;
    let deferred1_1;
    try {
        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
        wasm.format_coords(retptr, lat, lon);
        var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
        var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
        deferred1_0 = r0;
        deferred1_1 = r1;
        return getStringFromWasm0(r0, r1);
    } finally {
        wasm.__wbindgen_add_to_stack_pointer(16);
        wasm.__wbindgen_export_3(deferred1_0, deferred1_1, 1);
    }
}

/**
 * Seed of the daily challenge for a UTC date, the integer YYYYMMDD.
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @returns {number}
 */
export function daily_seed(year, month, day) {
    const ret = wasm.daily_seed(year, month, day);
    return ret >>> 0;
}

/**
 * Rank row for a game total, 0 (Master Navigator) to 5 (Castaway).
 * @param {number} total
 * @returns {number}
 */
export function rank_for(total) {
    const ret = wasm.rank_for(total);
    return ret;
}

function _assertClass(instance, klass) {
    if (!(instance instanceof klass)) {
        throw new Error(`expected instance of ${klass.name}`);
    }
}
/**
 * The offline reader: finds a country, city or well-known region in the text. Deterministic, no network.
 * @param {World} world
 * @param {string} text
 * @returns {Reading}
 */
export function read_offline(world, text) {
    _assertClass(world, World);
    const ptr0 = passStringToWasm0(text, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.read_offline(world.__wbg_ptr, ptr0, len0);
    return Reading.__wrap(ret);
}

/**
 * Points for a centre distance and an answer radius, both in km, per PRD section 5. The radius is clamped here.
 * @param {number} km
 * @param {number} radius_km
 * @returns {number}
 */
export function points_for(km, radius_km) {
    const ret = wasm.points_for(km, radius_km);
    return ret >>> 0;
}

/**
 * Haversine distance in km with R = 6371.0. Latitude first, degrees.
 * @param {number} lat1
 * @param {number} lon1
 * @param {number} lat2
 * @param {number} lon2
 * @returns {number}
 */
export function distance_km(lat1, lon1, lat2, lon2) {
    const ret = wasm.distance_km(lat1, lon1, lat2, lon2);
    return ret;
}

function passArray8ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 1, 1) >>> 0;
    getUint8ArrayMemory0().set(arg, ptr / 1);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

let cachedFloat64ArrayMemory0 = null;

function getFloat64ArrayMemory0() {
    if (cachedFloat64ArrayMemory0 === null || cachedFloat64ArrayMemory0.byteLength === 0) {
        cachedFloat64ArrayMemory0 = new Float64Array(wasm.memory.buffer);
    }
    return cachedFloat64ArrayMemory0;
}

function passArrayF64ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 8, 8) >>> 0;
    getFloat64ArrayMemory0().set(arg, ptr / 8);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}
/**
 * @enum {0 | 1 | 2}
 */
export const Mode = Object.freeze({
    Landfall: 0, "0": "Landfall",
    Ports: 1, "1": "Ports",
    OpenWater: 2, "2": "OpenWater",
});
/**
 * Mirrors the `status` strings of the interpreter contract: "ok", "unclear", "coordinates".
 * @enum {0 | 1 | 2}
 */
export const ReadingStatus = Object.freeze({
    Ok: 0, "0": "Ok",
    Unclear: 1, "1": "Unclear",
    Coordinates: 2, "2": "Coordinates",
});

const CameraFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_camera_free(ptr >>> 0, 1));

export class Camera {

    static __wrap(ptr) {
        ptr = ptr >>> 0;
        const obj = Object.create(Camera.prototype);
        obj.__wbg_ptr = ptr;
        CameraFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }

    toJSON() {
        return {
            lat: this.lat,
            lon: this.lon,
            zoom: this.zoom,
        };
    }

    toString() {
        return JSON.stringify(this);
    }

    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        CameraFinalization.unregister(this);
        return ptr;
    }

    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_camera_free(ptr, 0);
    }
    /**
     * The point at the centre of the view.
     * @returns {number}
     */
    get lat() {
        const ret = wasm.__wbg_get_camera_lat(this.__wbg_ptr);
        return ret;
    }
    /**
     * The point at the centre of the view.
     * @param {number} arg0
     */
    set lat(arg0) {
        wasm.__wbg_set_camera_lat(this.__wbg_ptr, arg0);
    }
    /**
     * @returns {number}
     */
    get lon() {
        const ret = wasm.__wbg_get_camera_lon(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} arg0
     */
    set lon(arg0) {
        wasm.__wbg_set_camera_lon(this.__wbg_ptr, arg0);
    }
    /**
     * Globe radius divided by the home radius, which is 0.46 of the shorter frame side. Larger is closer.
     * @returns {number}
     */
    get zoom() {
        const ret = wasm.__wbg_get_camera_zoom(this.__wbg_ptr);
        return ret;
    }
    /**
     * Globe radius divided by the home radius, which is 0.46 of the shorter frame side. Larger is closer.
     * @param {number} arg0
     */
    set zoom(arg0) {
        wasm.__wbg_set_camera_zoom(this.__wbg_ptr, arg0);
    }
}

const GameFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_game_free(ptr >>> 0, 1));

export class Game {

    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        GameFinalization.unregister(this);
        return ptr;
    }

    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_game_free(ptr, 0);
    }
    /**
     * Number of rounds scored so far, which is also the index of the round in play.
     * @returns {number}
     */
    rounds_done() {
        const ret = wasm.game_rounds_done(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Generates all five targets at once. The game is fully determined by seed and mode.
     * @param {World} world
     * @param {number} seed
     * @param {Mode} mode
     */
    constructor(world, seed, mode) {
        _assertClass(world, World);
        const ret = wasm.game_new(world.__wbg_ptr, seed, mode);
        this.__wbg_ptr = ret >>> 0;
        GameFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @returns {Mode}
     */
    mode() {
        const ret = wasm.game_mode(this.__wbg_ptr);
        return ret;
    }
    /**
     * Rank row for the current total, 0 (Master Navigator) to 5 (Castaway).
     * @returns {number}
     */
    rank() {
        const ret = wasm.game_rank(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    seed() {
        const ret = wasm.game_seed(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Scores and records an `ok` reading. Throws unless `round` equals `rounds_done()`, so a round scores once.
     * @param {number} round
     * @param {number} guess_lat
     * @param {number} guess_lon
     * @param {number} radius_km
     * @returns {RoundResult}
     */
    score(round, guess_lat, guess_lon, radius_km) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
            wasm.game_score(retptr, this.__wbg_ptr, round, guess_lat, guess_lon, radius_km);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return RoundResult.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * @returns {number}
     */
    total() {
        const ret = wasm.game_total(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Result of a scored round. Throws when the round has not been scored.
     * @param {number} round
     * @returns {RoundResult}
     */
    result(round) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
            wasm.game_result(retptr, this.__wbg_ptr, round);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return RoundResult.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Always 5.
     * @returns {number}
     */
    rounds() {
        const ret = wasm.game_rounds(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Target of a round, already snapped to 0.01 degrees. Throws when the round is out of range.
     * @param {number} round
     * @returns {LatLon}
     */
    target(round) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
            wasm.game_target(retptr, this.__wbg_ptr, round);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            return LatLon.__wrap(r0);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}

const GlobeFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_globe_free(ptr >>> 0, 1));

export class Globe {

    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        GlobeFinalization.unregister(this);
        return ptr;
    }

    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_globe_free(ptr, 0);
    }
    clear_legs() {
        wasm.globe_clear_legs(this.__wbg_ptr);
    }
    /**
     * Starts a rotate drag. The geographic point under (x, y) stays under the pointer during the drag.
     * @param {number} x
     * @param {number} y
     */
    drag_start(x, y) {
        wasm.globe_drag_start(this.__wbg_ptr, x, y);
    }
    /**
     * Turns rendering on or off. While off, frame() draws nothing and returns false, and animations are finished.
     * The shell turns it on after showing the canvas (reveal, summary) and off before hiding it.
     * @param {boolean} on
     */
    set_active(on) {
        wasm.globe_set_active(this.__wbg_ptr, on);
    }
    /**
     * Centres on the guess of a leg, zoomed so its area circle fits the frame. This is the opening view of a reveal.
     * @param {number} index
     * @param {number} duration_ms
     */
    frame_guess(index, duration_ms) {
        wasm.globe_frame_guess(this.__wbg_ptr, index, duration_ms);
    }
    /**
     * Sets the drawn fraction of the arc, 0 to 1 from the guess end. The shell animates this value.
     * @param {number} index
     * @param {number} progress
     */
    set_leg_arc(index, progress) {
        wasm.globe_set_leg_arc(this.__wbg_ptr, index, progress);
    }
    /**
     * Shows the target marker of a leg. With `animate` it plays the landing animation from DESIGN.md.
     * @param {number} index
     * @param {boolean} animate
     */
    show_target(index, animate) {
        wasm.globe_show_target(this.__wbg_ptr, index, animate);
    }
    /**
     * The shell forwards the canvas webglcontextlost event here, after calling preventDefault on it.
     */
    context_lost() {
        wasm.globe_context_lost(this.__wbg_ptr);
    }
    /**
     * Batch form of project. Input is [lat, lon, ...]. Output is [x, y, facing, ...], and facing <= 0 means hidden.
     * @param {Float64Array} lat_lon
     * @returns {Float32Array}
     */
    project_many(lat_lon) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
            const ptr0 = passArrayF64ToWasm0(lat_lon, wasm.__wbindgen_export_1);
            const len0 = WASM_VECTOR_LEN;
            wasm.globe_project_many(retptr, this.__wbg_ptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var v2 = getArrayF32FromWasm0(r0, r1).slice();
            wasm.__wbindgen_export_3(r0, r1 * 4, 4);
            return v2;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Draws the parallel and the meridian of every shown target as thin signal lines. Off by default.
     * They fade in with the landing animation of show_target.
     * @param {boolean} on
     */
    set_cross_lines(on) {
        wasm.globe_set_cross_lines(this.__wbg_ptr, on);
    }
    /**
     * The shell forwards the canvas webglcontextrestored event here. All GL objects are rebuilt.
     */
    context_restored() {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
            wasm.globe_context_restored(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            if (r1) {
                throw takeObject(r0);
            }
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Jumps every running engine animation to its end state.
     */
    finish_animations() {
        wasm.globe_finish_animations(this.__wbg_ptr);
    }
    /**
     * Shows or hides every area circle. The shell hides them on the summary, where five would crowd the globe.
     * @param {boolean} on
     */
    set_areas_visible(on) {
        wasm.globe_set_areas_visible(this.__wbg_ptr, on);
    }
    /**
     * When on, every engine animation (camera, frame, target landing) cuts to its end state.
     * @param {boolean} on
     */
    set_reduced_motion(on) {
        wasm.globe_set_reduced_motion(this.__wbg_ptr, on);
    }
    /**
     * Takes over the canvas. Throws when WebGL2 is not available or a shader fails to build.
     * The globe starts inactive, because the canvas is hidden until the first reveal.
     * @param {HTMLCanvasElement} canvas
     * @param {World} world
     */
    constructor(canvas, world) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
            _assertClass(world, World);
            wasm.globe_new(retptr, addHeapObject(canvas), world.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            this.__wbg_ptr = r0 >>> 0;
            GlobeFinalization.register(this, this.__wbg_ptr, this);
            return this;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
    /**
     * Advances animations to `now_ms` (the requestAnimationFrame timestamp) and draws if anything changed.
     * Returns true while an engine animation is running, which means the shell must request another frame.
     * @param {number} now_ms
     * @returns {boolean}
     */
    frame(now_ms) {
        const ret = wasm.globe_frame(this.__wbg_ptr, now_ms);
        return ret !== 0;
    }
    /**
     * Moves the view centre by a fraction of the visible span. Positive dx is east, positive dy is north.
     * @param {number} dx
     * @param {number} dy
     */
    nudge(dx, dy) {
        wasm.globe_nudge(this.__wbg_ptr, dx, dy);
    }
    /**
     * @returns {Camera}
     */
    camera() {
        const ret = wasm.globe_camera(this.__wbg_ptr);
        return Camera.__wrap(ret);
    }
    /**
     * Eases the camera to a centre and zoom over `duration_ms`. A duration of 0 cuts.
     * @param {number} lat
     * @param {number} lon
     * @param {number} zoom
     * @param {number} duration_ms
     */
    fly_to(lat, lon, zoom, duration_ms) {
        wasm.globe_fly_to(this.__wbg_ptr, lat, lon, zoom, duration_ms);
    }
    /**
     * Number of frames actually drawn since construction.
     * @returns {number}
     */
    frames() {
        const ret = wasm.globe_frames(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Sets the canvas size in CSS pixels. The engine caps the pixel ratio at 2 and sizes the drawing buffer.
     * @param {number} css_width
     * @param {number} css_height
     * @param {number} device_pixel_ratio
     */
    resize(css_width, css_height, device_pixel_ratio) {
        wasm.globe_resize(this.__wbg_ptr, css_width, css_height, device_pixel_ratio);
    }
    /**
     * Canvas position of a point on the globe.
     * @param {number} lat
     * @param {number} lon
     * @returns {ScreenPoint}
     */
    project(lat, lon) {
        const ret = wasm.globe_project(this.__wbg_ptr, lat, lon);
        return ScreenPoint.__wrap(ret);
    }
    /**
     * Defines leg `index` (0 to 4). It starts with the guess marker and area circle shown, the arc undrawn
     * and the target hidden. `radius_km` is the clamped radius from RoundResult.
     * @param {number} index
     * @param {number} guess_lat
     * @param {number} guess_lon
     * @param {number} radius_km
     * @param {number} target_lat
     * @param {number} target_lon
     */
    set_leg(index, guess_lat, guess_lon, radius_km, target_lat, target_lon) {
        wasm.globe_set_leg(this.__wbg_ptr, index, guess_lat, guess_lon, radius_km, target_lat, target_lon);
    }
    /**
     * Great-circle length in km that the shorter side of the frame spans through the view centre.
     * @returns {number}
     */
    span_km() {
        const ret = wasm.globe_span_km(this.__wbg_ptr);
        return ret;
    }
    /**
     * Multiplies the zoom by `factor`, keeping the point under (x, y) fixed where the limits allow.
     * @param {number} factor
     * @param {number} x
     * @param {number} y
     */
    zoom_at(factor, x, y) {
        wasm.globe_zoom_at(this.__wbg_ptr, factor, x, y);
    }
    drag_end() {
        wasm.globe_drag_end(this.__wbg_ptr);
    }
    /**
     * @param {number} x
     * @param {number} y
     */
    drag_move(x, y) {
        wasm.globe_drag_move(this.__wbg_ptr, x, y);
    }
    /**
     * Frames a leg by the PRD rule: guess and target at most 100 degrees apart are both fitted (with the area
     * circle when it fits), else the target is centred at zoom 1. Never tighter than 1,000 km across.
     * @param {number} index
     * @param {number} duration_ms
     */
    frame_leg(index, duration_ms) {
        wasm.globe_frame_leg(this.__wbg_ptr, index, duration_ms);
    }
    /**
     * Sets the box the globe is centred in, in CSS pixels from the canvas top left. It may extend past the canvas.
     * The home radius is 0.46 of its shorter side. The change eases over `duration_ms`, and 0 cuts.
     * @param {number} x
     * @param {number} y
     * @param {number} width
     * @param {number} height
     * @param {number} duration_ms
     */
    set_frame(x, y, width, height, duration_ms) {
        wasm.globe_set_frame(this.__wbg_ptr, x, y, width, height, duration_ms);
    }
    /**
     * Number of triangles submitted in the last drawn frame.
     * @returns {number}
     */
    triangles() {
        const ret = wasm.globe_triangles(this.__wbg_ptr);
        return ret >>> 0;
    }
}

const LatLonFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_latlon_free(ptr >>> 0, 1));

export class LatLon {

    static __wrap(ptr) {
        ptr = ptr >>> 0;
        const obj = Object.create(LatLon.prototype);
        obj.__wbg_ptr = ptr;
        LatLonFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }

    toJSON() {
        return {
            lat: this.lat,
            lon: this.lon,
        };
    }

    toString() {
        return JSON.stringify(this);
    }

    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        LatLonFinalization.unregister(this);
        return ptr;
    }

    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_latlon_free(ptr, 0);
    }
    /**
     * @returns {number}
     */
    get lat() {
        const ret = wasm.__wbg_get_camera_lat(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} arg0
     */
    set lat(arg0) {
        wasm.__wbg_set_camera_lat(this.__wbg_ptr, arg0);
    }
    /**
     * @returns {number}
     */
    get lon() {
        const ret = wasm.__wbg_get_camera_lon(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} arg0
     */
    set lon(arg0) {
        wasm.__wbg_set_camera_lon(this.__wbg_ptr, arg0);
    }
}

const ReadingFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_reading_free(ptr >>> 0, 1));
/**
 * What the offline reader made of an answer. Same fields as the Worker's JSON.
 */
export class Reading {

    static __wrap(ptr) {
        ptr = ptr >>> 0;
        const obj = Object.create(Reading.prototype);
        obj.__wbg_ptr = ptr;
        ReadingFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }

    toJSON() {
        return {
            status: this.status,
            label: this.label,
            lat: this.lat,
            lon: this.lon,
            radius_km: this.radius_km,
            remark: this.remark,
        };
    }

    toString() {
        return JSON.stringify(this);
    }

    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        ReadingFinalization.unregister(this);
        return ptr;
    }

    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_reading_free(ptr, 0);
    }
    /**
     * @returns {ReadingStatus}
     */
    get status() {
        const ret = wasm.__wbg_get_reading_status(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {ReadingStatus} arg0
     */
    set status(arg0) {
        wasm.__wbg_set_reading_status(this.__wbg_ptr, arg0);
    }
    /**
     * For example "Tokyo, Japan" or "Mongolia". Empty unless the status is Ok.
     * @returns {string}
     */
    get label() {
        let deferred1_0;
        let deferred1_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
            wasm.__wbg_get_reading_label(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            deferred1_0 = r0;
            deferred1_1 = r1;
            return getStringFromWasm0(r0, r1);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_export_3(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * For example "Tokyo, Japan" or "Mongolia". Empty unless the status is Ok.
     * @param {string} arg0
     */
    set label(arg0) {
        const ptr0 = passStringToWasm0(arg0, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_reading_label(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * @returns {number}
     */
    get lat() {
        const ret = wasm.__wbg_get_camera_lat(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} arg0
     */
    set lat(arg0) {
        wasm.__wbg_set_camera_lat(this.__wbg_ptr, arg0);
    }
    /**
     * @returns {number}
     */
    get lon() {
        const ret = wasm.__wbg_get_camera_lon(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} arg0
     */
    set lon(arg0) {
        wasm.__wbg_set_camera_lon(this.__wbg_ptr, arg0);
    }
    /**
     * @returns {number}
     */
    get radius_km() {
        const ret = wasm.__wbg_get_camera_zoom(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} arg0
     */
    set radius_km(arg0) {
        wasm.__wbg_set_camera_zoom(this.__wbg_ptr, arg0);
    }
    /**
     * Always empty for the offline reader.
     * @returns {string}
     */
    get remark() {
        let deferred1_0;
        let deferred1_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
            wasm.__wbg_get_reading_remark(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            deferred1_0 = r0;
            deferred1_1 = r1;
            return getStringFromWasm0(r0, r1);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_export_3(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Always empty for the offline reader.
     * @param {string} arg0
     */
    set remark(arg0) {
        const ptr0 = passStringToWasm0(arg0, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_reading_remark(this.__wbg_ptr, ptr0, len0);
    }
}

const RoundResultFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_roundresult_free(ptr >>> 0, 1));
/**
 * Everything the shell needs to show one scored round. Ids index the PRD tables; copy lives in JS.
 */
export class RoundResult {

    static __wrap(ptr) {
        ptr = ptr >>> 0;
        const obj = Object.create(RoundResult.prototype);
        obj.__wbg_ptr = ptr;
        RoundResultFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }

    toJSON() {
        return {
            round: this.round,
            target_lat: this.target_lat,
            target_lon: this.target_lon,
            guess_lat: this.guess_lat,
            guess_lon: this.guess_lon,
            radius_km: this.radius_km,
            km: this.km,
            points: this.points,
            total: this.total,
            cost: this.cost,
            precision: this.precision,
            verdict_kind: this.verdict_kind,
            verdict: this.verdict,
            heading_kind: this.heading_kind,
            heading: this.heading,
            detail_kind: this.detail_kind,
            city: this.city,
            city_country: this.city_country,
            city_km: this.city_km,
            bearing: this.bearing,
            population: this.population,
        };
    }

    toString() {
        return JSON.stringify(this);
    }

    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        RoundResultFinalization.unregister(this);
        return ptr;
    }

    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_roundresult_free(ptr, 0);
    }
    /**
     * 0-based round index.
     * @returns {number}
     */
    get round() {
        const ret = wasm.__wbg_get_roundresult_round(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * 0-based round index.
     * @param {number} arg0
     */
    set round(arg0) {
        wasm.__wbg_set_roundresult_round(this.__wbg_ptr, arg0);
    }
    /**
     * @returns {number}
     */
    get target_lat() {
        const ret = wasm.__wbg_get_camera_lat(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} arg0
     */
    set target_lat(arg0) {
        wasm.__wbg_set_camera_lat(this.__wbg_ptr, arg0);
    }
    /**
     * @returns {number}
     */
    get target_lon() {
        const ret = wasm.__wbg_get_camera_lon(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} arg0
     */
    set target_lon(arg0) {
        wasm.__wbg_set_camera_lon(this.__wbg_ptr, arg0);
    }
    /**
     * @returns {number}
     */
    get guess_lat() {
        const ret = wasm.__wbg_get_camera_zoom(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} arg0
     */
    set guess_lat(arg0) {
        wasm.__wbg_set_camera_zoom(this.__wbg_ptr, arg0);
    }
    /**
     * @returns {number}
     */
    get guess_lon() {
        const ret = wasm.__wbg_get_roundresult_guess_lon(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} arg0
     */
    set guess_lon(arg0) {
        wasm.__wbg_set_roundresult_guess_lon(this.__wbg_ptr, arg0);
    }
    /**
     * The radius used for scoring, after clamping to 5 to 5,000 km.
     * @returns {number}
     */
    get radius_km() {
        const ret = wasm.__wbg_get_roundresult_radius_km(this.__wbg_ptr);
        return ret;
    }
    /**
     * The radius used for scoring, after clamping to 5 to 5,000 km.
     * @param {number} arg0
     */
    set radius_km(arg0) {
        wasm.__wbg_set_roundresult_radius_km(this.__wbg_ptr, arg0);
    }
    /**
     * Unrounded great-circle distance from the target to the guess centre.
     * @returns {number}
     */
    get km() {
        const ret = wasm.__wbg_get_roundresult_km(this.__wbg_ptr);
        return ret;
    }
    /**
     * Unrounded great-circle distance from the target to the guess centre.
     * @param {number} arg0
     */
    set km(arg0) {
        wasm.__wbg_set_roundresult_km(this.__wbg_ptr, arg0);
    }
    /**
     * @returns {number}
     */
    get points() {
        const ret = wasm.__wbg_get_roundresult_points(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} arg0
     */
    set points(arg0) {
        wasm.__wbg_set_roundresult_points(this.__wbg_ptr, arg0);
    }
    /**
     * Running total after this round.
     * @returns {number}
     */
    get total() {
        const ret = wasm.__wbg_get_roundresult_total(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Running total after this round.
     * @param {number} arg0
     */
    set total(arg0) {
        wasm.__wbg_set_roundresult_total(this.__wbg_ptr, arg0);
    }
    /**
     * Points lost to breadth: points(km, 5) - points(km, radius_km).
     * @returns {number}
     */
    get cost() {
        const ret = wasm.__wbg_get_roundresult_cost(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Points lost to breadth: points(km, 5) - points(km, radius_km).
     * @param {number} arg0
     */
    set cost(arg0) {
        wasm.__wbg_set_roundresult_cost(this.__wbg_ptr, arg0);
    }
    /**
     * True when the precision line is shown, which is when cost is at least 50.
     * @returns {boolean}
     */
    get precision() {
        const ret = wasm.__wbg_get_roundresult_precision(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * True when the precision line is shown, which is when cost is at least 50.
     * @param {boolean} arg0
     */
    set precision(arg0) {
        wasm.__wbg_set_roundresult_precision(this.__wbg_ptr, arg0);
    }
    /**
     * Which PRD table the verdict comes from: 0 distance band, 1 area verdict, 2 error hint.
     * @returns {number}
     */
    get verdict_kind() {
        const ret = wasm.__wbg_get_roundresult_verdict_kind(this.__wbg_ptr);
        return ret;
    }
    /**
     * Which PRD table the verdict comes from: 0 distance band, 1 area verdict, 2 error hint.
     * @param {number} arg0
     */
    set verdict_kind(arg0) {
        wasm.__wbg_set_roundresult_verdict_kind(this.__wbg_ptr, arg0);
    }
    /**
     * Row within that table: 0 to 8 for bands, 0 to 2 for area verdicts, 0 to 3 for hints.
     * @returns {number}
     */
    get verdict() {
        const ret = wasm.__wbg_get_roundresult_verdict(this.__wbg_ptr);
        return ret;
    }
    /**
     * Row within that table: 0 to 8 for bands, 0 to 2 for area verdicts, 0 to 3 for hints.
     * @param {number} arg0
     */
    set verdict(arg0) {
        wasm.__wbg_set_roundresult_verdict(this.__wbg_ptr, arg0);
    }
    /**
     * 0 country, 1 city, 2 open water.
     * @returns {number}
     */
    get heading_kind() {
        const ret = wasm.__wbg_get_roundresult_heading_kind(this.__wbg_ptr);
        return ret;
    }
    /**
     * 0 country, 1 city, 2 open water.
     * @param {number} arg0
     */
    set heading_kind(arg0) {
        wasm.__wbg_set_roundresult_heading_kind(this.__wbg_ptr, arg0);
    }
    /**
     * Country or city name of the target. Empty for open water.
     * @returns {string}
     */
    get heading() {
        let deferred1_0;
        let deferred1_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
            wasm.__wbg_get_roundresult_heading(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            deferred1_0 = r0;
            deferred1_1 = r1;
            return getStringFromWasm0(r0, r1);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_export_3(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Country or city name of the target. Empty for open water.
     * @param {string} arg0
     */
    set heading(arg0) {
        const ptr0 = passStringToWasm0(arg0, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_roundresult_heading(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * 0 "<km> km <bearing> of <city>, <country>.", 1 "At <city>, <country>.", 2 "<country>. Population about <n>."
     * @returns {number}
     */
    get detail_kind() {
        const ret = wasm.__wbg_get_roundresult_detail_kind(this.__wbg_ptr);
        return ret;
    }
    /**
     * 0 "<km> km <bearing> of <city>, <country>.", 1 "At <city>, <country>.", 2 "<country>. Population about <n>."
     * @param {number} arg0
     */
    set detail_kind(arg0) {
        wasm.__wbg_set_roundresult_detail_kind(this.__wbg_ptr, arg0);
    }
    /**
     * @returns {string}
     */
    get city() {
        let deferred1_0;
        let deferred1_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
            wasm.__wbg_get_roundresult_city(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            deferred1_0 = r0;
            deferred1_1 = r1;
            return getStringFromWasm0(r0, r1);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_export_3(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @param {string} arg0
     */
    set city(arg0) {
        const ptr0 = passStringToWasm0(arg0, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_roundresult_city(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * Empty when the place has no country polygon.
     * @returns {string}
     */
    get city_country() {
        let deferred1_0;
        let deferred1_1;
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
            wasm.__wbg_get_roundresult_city_country(retptr, this.__wbg_ptr);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            deferred1_0 = r0;
            deferred1_1 = r1;
            return getStringFromWasm0(r0, r1);
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
            wasm.__wbindgen_export_3(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Empty when the place has no country polygon.
     * @param {string} arg0
     */
    set city_country(arg0) {
        const ptr0 = passStringToWasm0(arg0, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_roundresult_city_country(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * @returns {number}
     */
    get city_km() {
        const ret = wasm.__wbg_get_roundresult_city_km(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} arg0
     */
    set city_km(arg0) {
        wasm.__wbg_set_roundresult_city_km(this.__wbg_ptr, arg0);
    }
    /**
     * Bearing from the city to the target: 0 N, 1 NE, 2 E, 3 SE, 4 S, 5 SW, 6 W, 7 NW.
     * @returns {number}
     */
    get bearing() {
        const ret = wasm.__wbg_get_roundresult_bearing(this.__wbg_ptr);
        return ret;
    }
    /**
     * Bearing from the city to the target: 0 N, 1 NE, 2 E, 3 SE, 4 S, 5 SW, 6 W, 7 NW.
     * @param {number} arg0
     */
    set bearing(arg0) {
        wasm.__wbg_set_roundresult_bearing(this.__wbg_ptr, arg0);
    }
    /**
     * Unrounded population of the city.
     * @returns {number}
     */
    get population() {
        const ret = wasm.__wbg_get_roundresult_population(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Unrounded population of the city.
     * @param {number} arg0
     */
    set population(arg0) {
        wasm.__wbg_set_roundresult_population(this.__wbg_ptr, arg0);
    }
}

const ScreenPointFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_screenpoint_free(ptr >>> 0, 1));

export class ScreenPoint {

    static __wrap(ptr) {
        ptr = ptr >>> 0;
        const obj = Object.create(ScreenPoint.prototype);
        obj.__wbg_ptr = ptr;
        ScreenPointFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }

    toJSON() {
        return {
            x: this.x,
            y: this.y,
            visible: this.visible,
            facing: this.facing,
        };
    }

    toString() {
        return JSON.stringify(this);
    }

    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        ScreenPointFinalization.unregister(this);
        return ptr;
    }

    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_screenpoint_free(ptr, 0);
    }
    /**
     * @returns {number}
     */
    get x() {
        const ret = wasm.__wbg_get_screenpoint_x(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} arg0
     */
    set x(arg0) {
        wasm.__wbg_set_screenpoint_x(this.__wbg_ptr, arg0);
    }
    /**
     * @returns {number}
     */
    get y() {
        const ret = wasm.__wbg_get_screenpoint_y(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} arg0
     */
    set y(arg0) {
        wasm.__wbg_set_screenpoint_y(this.__wbg_ptr, arg0);
    }
    /**
     * False when the point is on the far side of the globe.
     * @returns {boolean}
     */
    get visible() {
        const ret = wasm.__wbg_get_screenpoint_visible(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * False when the point is on the far side of the globe.
     * @param {boolean} arg0
     */
    set visible(arg0) {
        wasm.__wbg_set_screenpoint_visible(this.__wbg_ptr, arg0);
    }
    /**
     * Cosine of the angle between the surface normal and the view: 1 at the centre, 0 on the limb.
     * @returns {number}
     */
    get facing() {
        const ret = wasm.__wbg_get_screenpoint_facing(this.__wbg_ptr);
        return ret;
    }
    /**
     * Cosine of the angle between the surface normal and the view: 1 at the centre, 0 on the limb.
     * @param {number} arg0
     */
    set facing(arg0) {
        wasm.__wbg_set_screenpoint_facing(this.__wbg_ptr, arg0);
    }
}

const WorldFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_world_free(ptr >>> 0, 1));

export class World {

    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        WorldFinalization.unregister(this);
        return ptr;
    }

    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_world_free(ptr, 0);
    }
    /**
     * @returns {number}
     */
    place_count() {
        const ret = wasm.world_place_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    country_count() {
        const ret = wasm.world_country_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Decodes the bytes of data/world.bin. Throws an Error when the data is damaged.
     * @param {Uint8Array} bytes
     */
    constructor(bytes) {
        try {
            const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
            const ptr0 = passArray8ToWasm0(bytes, wasm.__wbindgen_export_1);
            const len0 = WASM_VECTOR_LEN;
            wasm.world_new(retptr, ptr0, len0);
            var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
            var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
            var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
            if (r2) {
                throw takeObject(r1);
            }
            this.__wbg_ptr = r0 >>> 0;
            WorldFinalization.register(this, this.__wbg_ptr, this);
            return this;
        } finally {
            wasm.__wbindgen_add_to_stack_pointer(16);
        }
    }
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);

            } catch (e) {
                if (module.headers.get('Content-Type') != 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else {
                    throw e;
                }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);

    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };

        } else {
            return instance;
        }
    }
}

function __wbg_get_imports() {
    const imports = {};
    imports.wbg = {};
    imports.wbg.__wbg_attachShader_3d4eb6af9e3e7bd1 = function(arg0, arg1, arg2) {
        getObject(arg0).attachShader(getObject(arg1), getObject(arg2));
    };
    imports.wbg.__wbg_bindBuffer_309c9a6c21826cf5 = function(arg0, arg1, arg2) {
        getObject(arg0).bindBuffer(arg1 >>> 0, getObject(arg2));
    };
    imports.wbg.__wbg_bindVertexArray_6b4b88581064b71f = function(arg0, arg1) {
        getObject(arg0).bindVertexArray(getObject(arg1));
    };
    imports.wbg.__wbg_blendFunc_c3b74be5a39c665f = function(arg0, arg1, arg2) {
        getObject(arg0).blendFunc(arg1 >>> 0, arg2 >>> 0);
    };
    imports.wbg.__wbg_bufferData_c97b729d560cf60d = function(arg0, arg1, arg2, arg3, arg4) {
        getObject(arg0).bufferData(arg1 >>> 0, getArrayU8FromWasm0(arg2, arg3), arg4 >>> 0);
    };
    imports.wbg.__wbg_bufferSubData_d1604b0a62f9aea1 = function(arg0, arg1, arg2, arg3, arg4) {
        getObject(arg0).bufferSubData(arg1 >>> 0, arg2, getArrayU8FromWasm0(arg3, arg4));
    };
    imports.wbg.__wbg_clearColor_d39507085c98a678 = function(arg0, arg1, arg2, arg3, arg4) {
        getObject(arg0).clearColor(arg1, arg2, arg3, arg4);
    };
    imports.wbg.__wbg_clear_62b9037b892f6988 = function(arg0, arg1) {
        getObject(arg0).clear(arg1 >>> 0);
    };
    imports.wbg.__wbg_compileShader_0ad770bbdbb9de21 = function(arg0, arg1) {
        getObject(arg0).compileShader(getObject(arg1));
    };
    imports.wbg.__wbg_createBuffer_9886e84a67b68c89 = function(arg0) {
        const ret = getObject(arg0).createBuffer();
        return isLikeNone(ret) ? 0 : addHeapObject(ret);
    };
    imports.wbg.__wbg_createProgram_da203074cafb1038 = function(arg0) {
        const ret = getObject(arg0).createProgram();
        return isLikeNone(ret) ? 0 : addHeapObject(ret);
    };
    imports.wbg.__wbg_createShader_983150fb1243ee56 = function(arg0, arg1) {
        const ret = getObject(arg0).createShader(arg1 >>> 0);
        return isLikeNone(ret) ? 0 : addHeapObject(ret);
    };
    imports.wbg.__wbg_createVertexArray_e435029ae2660efd = function(arg0) {
        const ret = getObject(arg0).createVertexArray();
        return isLikeNone(ret) ? 0 : addHeapObject(ret);
    };
    imports.wbg.__wbg_disable_2702df5b5da5dd21 = function(arg0, arg1) {
        getObject(arg0).disable(arg1 >>> 0);
    };
    imports.wbg.__wbg_drawArraysInstanced_622ea9f149b0b80c = function(arg0, arg1, arg2, arg3, arg4) {
        getObject(arg0).drawArraysInstanced(arg1 >>> 0, arg2, arg3, arg4);
    };
    imports.wbg.__wbg_drawArrays_6d29ea2ebc0c72a2 = function(arg0, arg1, arg2, arg3) {
        getObject(arg0).drawArrays(arg1 >>> 0, arg2, arg3);
    };
    imports.wbg.__wbg_drawElements_65cb4b099bd7d4ac = function(arg0, arg1, arg2, arg3, arg4) {
        getObject(arg0).drawElements(arg1 >>> 0, arg2, arg3 >>> 0, arg4);
    };
    imports.wbg.__wbg_enableVertexAttribArray_93c3d406a41ad6c7 = function(arg0, arg1) {
        getObject(arg0).enableVertexAttribArray(arg1 >>> 0);
    };
    imports.wbg.__wbg_enable_51114837e05ee280 = function(arg0, arg1) {
        getObject(arg0).enable(arg1 >>> 0);
    };
    imports.wbg.__wbg_error_524f506f44df1645 = function(arg0) {
        console.error(getObject(arg0));
    };
    imports.wbg.__wbg_getContext_fc19859df6331073 = function() { return handleError(function (arg0, arg1, arg2, arg3) {
        const ret = getObject(arg0).getContext(getStringFromWasm0(arg1, arg2), getObject(arg3));
        return isLikeNone(ret) ? 0 : addHeapObject(ret);
    }, arguments) };
    imports.wbg.__wbg_getProgramInfoLog_a998105a680059db = function(arg0, arg1, arg2) {
        const ret = getObject(arg1).getProgramInfoLog(getObject(arg2));
        var ptr1 = isLikeNone(ret) ? 0 : passStringToWasm0(ret, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
        var len1 = WASM_VECTOR_LEN;
        getDataViewMemory0().setInt32(arg0 + 4 * 1, len1, true);
        getDataViewMemory0().setInt32(arg0 + 4 * 0, ptr1, true);
    };
    imports.wbg.__wbg_getProgramParameter_360f95ff07ac068d = function(arg0, arg1, arg2) {
        const ret = getObject(arg0).getProgramParameter(getObject(arg1), arg2 >>> 0);
        return addHeapObject(ret);
    };
    imports.wbg.__wbg_getShaderInfoLog_f59c3112acc6e039 = function(arg0, arg1, arg2) {
        const ret = getObject(arg1).getShaderInfoLog(getObject(arg2));
        var ptr1 = isLikeNone(ret) ? 0 : passStringToWasm0(ret, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
        var len1 = WASM_VECTOR_LEN;
        getDataViewMemory0().setInt32(arg0 + 4 * 1, len1, true);
        getDataViewMemory0().setInt32(arg0 + 4 * 0, ptr1, true);
    };
    imports.wbg.__wbg_getShaderParameter_511b5f929074fa31 = function(arg0, arg1, arg2) {
        const ret = getObject(arg0).getShaderParameter(getObject(arg1), arg2 >>> 0);
        return addHeapObject(ret);
    };
    imports.wbg.__wbg_getUniformLocation_657a2b6d102bd126 = function(arg0, arg1, arg2, arg3) {
        const ret = getObject(arg0).getUniformLocation(getObject(arg1), getStringFromWasm0(arg2, arg3));
        return isLikeNone(ret) ? 0 : addHeapObject(ret);
    };
    imports.wbg.__wbg_height_838cee19ba8597db = function(arg0) {
        const ret = getObject(arg0).height;
        return ret;
    };
    imports.wbg.__wbg_instanceof_WebGl2RenderingContext_2b6045efeb76568d = function(arg0) {
        let result;
        try {
            result = getObject(arg0) instanceof WebGL2RenderingContext;
        } catch (_) {
            result = false;
        }
        const ret = result;
        return ret;
    };
    imports.wbg.__wbg_isContextLost_568448d44345f919 = function(arg0) {
        const ret = getObject(arg0).isContextLost();
        return ret;
    };
    imports.wbg.__wbg_linkProgram_067ee06739bdde81 = function(arg0, arg1) {
        getObject(arg0).linkProgram(getObject(arg1));
    };
    imports.wbg.__wbg_new_405e22f390576ce2 = function() {
        const ret = new Object();
        return addHeapObject(ret);
    };
    imports.wbg.__wbg_set_bb8cecf6a62b9f46 = function() { return handleError(function (arg0, arg1, arg2) {
        const ret = Reflect.set(getObject(arg0), getObject(arg1), getObject(arg2));
        return ret;
    }, arguments) };
    imports.wbg.__wbg_setheight_da683a33fa99843c = function(arg0, arg1) {
        getObject(arg0).height = arg1 >>> 0;
    };
    imports.wbg.__wbg_setwidth_c5fed9f5e7f0b406 = function(arg0, arg1) {
        getObject(arg0).width = arg1 >>> 0;
    };
    imports.wbg.__wbg_shaderSource_72d3e8597ef85b67 = function(arg0, arg1, arg2, arg3) {
        getObject(arg0).shaderSource(getObject(arg1), getStringFromWasm0(arg2, arg3));
    };
    imports.wbg.__wbg_uniform1f_dc009a0e7f7e5977 = function(arg0, arg1, arg2) {
        getObject(arg0).uniform1f(getObject(arg1), arg2);
    };
    imports.wbg.__wbg_uniform1i_ed95b6129dce4d84 = function(arg0, arg1, arg2) {
        getObject(arg0).uniform1i(getObject(arg1), arg2);
    };
    imports.wbg.__wbg_uniform2f_56af4e1731d87421 = function(arg0, arg1, arg2, arg3) {
        getObject(arg0).uniform2f(getObject(arg1), arg2, arg3);
    };
    imports.wbg.__wbg_uniform3f_c40bec60fca69774 = function(arg0, arg1, arg2, arg3, arg4) {
        getObject(arg0).uniform3f(getObject(arg1), arg2, arg3, arg4);
    };
    imports.wbg.__wbg_uniform4f_36b8f9be15064aa7 = function(arg0, arg1, arg2, arg3, arg4, arg5) {
        getObject(arg0).uniform4f(getObject(arg1), arg2, arg3, arg4, arg5);
    };
    imports.wbg.__wbg_uniform4fv_8827081a7585145b = function(arg0, arg1, arg2, arg3) {
        getObject(arg0).uniform4fv(getObject(arg1), getArrayF32FromWasm0(arg2, arg3));
    };
    imports.wbg.__wbg_uniformMatrix3fv_3df529aab93cf902 = function(arg0, arg1, arg2, arg3, arg4) {
        getObject(arg0).uniformMatrix3fv(getObject(arg1), arg2 !== 0, getArrayF32FromWasm0(arg3, arg4));
    };
    imports.wbg.__wbg_useProgram_9b2660f7bb210471 = function(arg0, arg1) {
        getObject(arg0).useProgram(getObject(arg1));
    };
    imports.wbg.__wbg_vertexAttribDivisor_4d361d77ffb6d3ff = function(arg0, arg1, arg2) {
        getObject(arg0).vertexAttribDivisor(arg1 >>> 0, arg2 >>> 0);
    };
    imports.wbg.__wbg_vertexAttribPointer_550dc34903e3d1ea = function(arg0, arg1, arg2, arg3, arg4, arg5, arg6) {
        getObject(arg0).vertexAttribPointer(arg1 >>> 0, arg2, arg3 >>> 0, arg4 !== 0, arg5, arg6);
    };
    imports.wbg.__wbg_viewport_e615e98f676f2d39 = function(arg0, arg1, arg2, arg3, arg4) {
        getObject(arg0).viewport(arg1, arg2, arg3, arg4);
    };
    imports.wbg.__wbg_width_5dde457d606ba683 = function(arg0) {
        const ret = getObject(arg0).width;
        return ret;
    };
    imports.wbg.__wbindgen_boolean_get = function(arg0) {
        const v = getObject(arg0);
        const ret = typeof(v) === 'boolean' ? (v ? 1 : 0) : 2;
        return ret;
    };
    imports.wbg.__wbindgen_error_new = function(arg0, arg1) {
        const ret = new Error(getStringFromWasm0(arg0, arg1));
        return addHeapObject(ret);
    };
    imports.wbg.__wbindgen_object_drop_ref = function(arg0) {
        takeObject(arg0);
    };
    imports.wbg.__wbindgen_string_new = function(arg0, arg1) {
        const ret = getStringFromWasm0(arg0, arg1);
        return addHeapObject(ret);
    };
    imports.wbg.__wbindgen_throw = function(arg0, arg1) {
        throw new Error(getStringFromWasm0(arg0, arg1));
    };

    return imports;
}

function __wbg_init_memory(imports, memory) {

}

function __wbg_finalize_init(instance, module) {
    wasm = instance.exports;
    __wbg_init.__wbindgen_wasm_module = module;
    cachedDataViewMemory0 = null;
    cachedFloat32ArrayMemory0 = null;
    cachedFloat64ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;


    wasm.__wbindgen_start();
    return wasm;
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (typeof module !== 'undefined') {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();

    __wbg_init_memory(imports);

    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }

    const instance = new WebAssembly.Instance(module, imports);

    return __wbg_finalize_init(instance, module);
}

async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;


    if (typeof module_or_path !== 'undefined') {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (typeof module_or_path === 'undefined') {
        module_or_path = new URL('reckoning_engine_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    __wbg_init_memory(imports);

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync };
export default __wbg_init;
