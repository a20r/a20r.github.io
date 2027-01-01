// Owner: fiona wire. Fiona in the trail scene: her figure and her coat of strands, the follower that runs her behind the bike and the gait that
// poses her each frame, her shadow and the shade under her, and what the cameras read of her.

import { BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, NoColorSpace, SRGBColorSpace, Texture } from 'three';
import { createSkeleton, createPose } from './dog/skeleton.js';
import { figureSteps } from './dog/figure.js';
import { ATLAS } from './dog/atlas.js';
import { dressSteps } from './dog/dress.js';
import { PELT } from './dog/pelt.js';
import { createFollow } from './dog/follow.js';
import { SIZE, createSizedBreeze, createSizedGait, followTune, herSeconds } from './dog/size.js';
import { createRiderShadow } from './bike-shadow.js';
import { BUDGETS } from './tiers.js';

const KEEP = 0.8; // m she keeps from the active camera
const SHARE = 0.6; // of her progress line: the figure and its outline
const COAT = 0.25; // of her progress line: her strands; the follower's ground takes the rest
const COAT_TRIES = 3; // loads of the baked coat before she keeps the painted one
const COAT_WAIT = 5000; // ms after a failed load before the next
// her trunk and neck as spheres for the cameras to keep out of: bone, centre in the bone's space and radius, all in withers heights
const BODY = [['pelvis', [-0.03, -0.2, 0], 0.47], ['chest', [0.24, -0.24, 0], 0.5], ['neck', [0.11, 0.13, 0], 0.2]];
const HEAD = 0.29; // withers heights, the sphere round the point between her eyes
const ROWS = 50; // rows of the follower's ground filled between two looks at the clock
// the shade under her: half length and half width in body lengths, darkening with a shadow map and without one, m over the ground, m off the ground at which it is gone
const SHADE = { along: 0.72, across: 0.38, core: 0.55, cast: 0.5, alone: 0.65, lift: 0.02, gone: 0.4, segments: 16 };
// places in view.at
const X = 0, Y = 1, Z = 2, HEADING = 3, S = 4, D = 5, SPEED = 6, SIDE = 7;

// What the cameras read of her, filled every frame she is drawn: her trunk, neck and head as spheres (x, y, z, r), a sphere round all of it, the point
// between her eyes, and in `at` her middle on the ground (x, y, z), heading, s, d, speed and the side of the trail she is on (1 right, -1 left).
export function createDogView() {
  return { shown: false, spheres: new Float64Array((BODY.length + 1) * 4), centre: new Float64Array(3), radius: 0, eye: new Float64Array(3), at: new Float64Array(8) };
}

// A soft dark ellipse on the ground under her: the sun's shadow is lost in canopy shade, and without it she floats.
function createShade(length) {
  const n = SHADE.segments;
  const position = new Float32Array((1 + 2 * n) * 3);
  const colour = new Float32Array((1 + 2 * n) * 4);
  const index = [];
  colour[3] = 1;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * 2 * Math.PI;
    const next = (k + 1) % n;
    for (let ring = 0; ring < 2; ring++) {
      const v = 1 + ring * n + k;
      const r = ring ? 1 : SHADE.core;
      position[v * 3] = r * Math.cos(a);
      position[v * 3 + 2] = r * Math.sin(a);
      colour[v * 4 + 3] = ring ? 0 : 0.8;
    }
    index.push(0, 1 + next, 1 + k, 1 + k, 1 + next, 1 + n + next, 1 + k, 1 + n + next, 1 + n + k);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('color', new BufferAttribute(colour, 4));
  geometry.setIndex(index);
  const material = new MeshBasicMaterial({ name: 'dogShade', color: 0x000000, vertexColors: true, transparent: true, opacity: SHADE.cast, depthWrite: false, fog: false, toneMapped: false });
  // drawn just over the ground it darkens
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  material.polygonOffsetUnits = -2;
  const mesh = new Mesh(geometry, material);
  mesh.name = 'dogShade';
  // on the ground, under everything see-through that stands over it, her strands among them
  mesh.renderOrder = -1;
  mesh.matrixAutoUpdate = false;
  // placed every frame; its bounds in its own space say nothing
  mesh.frustumCulled = false;
  return { mesh, geometry, material, along: SHADE.along * length, across: SHADE.across * length };
}

// The follower with the gait's strides, for a dog of her size. Its lanes past every trunk and stone are made here in one piece, and so is the drawn section
// of the wheel line, which the ground's data makes for the whole course when her first row asks for it: 20 to 30 ms in the page, so the caller gives the
// page a frame after it.
export function dogFollow({ course, scatter = null, size = SIZE }) {
  const follow = createFollow({ course, scatter, tune: followTune(size) });
  follow.prepare(1).next();
  return follow;
}

// Whether this browser turns a bitmap upside down when asked to: one that ignores the request would hand the coat in upside down.
async function flipsBitmaps() {
  try {
    const probe = await createImageBitmap(new ImageData(new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]), 1, 2), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 2;
    const context = canvas.getContext('2d');
    context.drawImage(probe, 0, 0);
    probe.close();
    return context.getImageData(0, 0, 1, 1).data[2] > 128;
  } catch (error) {
    return false;
  }
}

// One of the pictures she wears, fetched and decoded away from the frame and handed on when it is there, as a new value of a uniform the programs have
// had from their first compile: no program is made and nothing compiles. name: of the texture; file, size: the image beside the dog modules and its
// texels a side; upside: its bottom row goes first to the graphics chip; colour: its colour space, or none for numbers as they stand; take: what wears
// it, given the texture or null; without: what she looks like while it is not there; anisotropy: how many more taps a slanted view may take.
// state: 'none' | 'loading' | 'ready' | 'failed'; ready: a promise of whether it is on her. A load that fails leaves the state at 'none' and is tried
// again when she is next shown, a few times and not at once: a dropped connection is not the end of her coat. After the last try the state is 'failed'.
// also: another picture that is asked for along with this one and waited for with it.
function createPicture({ name, file, size, url = null, upside = false, colour = NoColorSpace, take, without, anisotropy = 4 }) {
  const picture = { state: 'none', size, texture: null, ready: null, also: null, load, release, dispose };
  let image = null;
  let gone = false;
  let tries = 0;
  let after = 0;

  // straight alpha, since the alpha is a cover and the colour runs on under it
  function textureOf(source, flip) {
    const texture = new Texture(source);
    texture.name = name;
    texture.colorSpace = colour;
    texture.flipY = flip;
    texture.premultiplyAlpha = false;
    texture.wrapS = ClampToEdgeWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = anisotropy;
    texture.needsUpdate = true;
    return texture;
  }

  async function fetched() {
    const response = await fetch(url || new URL(`./dog/${file}`, import.meta.url));
    if (!response.ok) throw new Error(`${file}: ${response.status}`);
    const blob = await response.blob();
    if (typeof createImageBitmap === 'function' && (await flipsBitmaps())) {
      // decoded off the main thread and already turned: the upload is one copy
      image = await createImageBitmap(blob, { ...(upside ? { imageOrientation: 'flipY' } : {}), premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      return textureOf(image, false);
    }
    // an image element, decoded before it is used; the renderer turns it at the upload
    const element = new Image();
    const address = URL.createObjectURL(blob);
    try {
      element.src = address;
      await element.decode();
    } finally {
      URL.revokeObjectURL(address);
    }
    image = element;
    return textureOf(element, upside);
  }

  function own() {
    if (picture.state !== 'none' || gone || typeof document === 'undefined' || typeof fetch !== 'function') return picture.ready;
    if (tries >= COAT_TRIES || performance.now() < after) return picture.ready;
    tries++;
    picture.state = 'loading';
    picture.ready = fetched().then((texture) => {
      const wide = image.width || image.naturalWidth;
      if (gone || wide !== size) {
        texture.dispose();
        if (image.close) image.close();
        image = null;
        if (!gone) throw new Error(`${file}: ${wide} texels wide, the layout wants ${size}`);
        return false;
      }
      picture.texture = texture;
      picture.state = 'ready';
      take(texture);
      return true;
    }).catch((error) => {
      picture.state = tries < COAT_TRIES && !gone ? 'none' : 'failed';
      after = performance.now() + COAT_WAIT;
      console.warn(`trail dog: ${without}`, error);
      return false;
    });
    return picture.ready;
  }

  function load() {
    const other = picture.also ? picture.also.load() : null;
    const mine = own();
    return other && mine ? Promise.all([mine, other]).then(([done]) => done) : mine;
  }

  // Hands the renderer its copy back and keeps the decoded image: the texture is sent again at the next draw, as after a lost context.
  function release() {
    if (picture.texture) picture.texture.dispose();
  }

  function dispose() {
    gone = true;
    take(null);
    if (picture.texture) picture.texture.dispose();
    if (image && image.close) image.close();
    picture.texture = null;
    image = null;
    picture.state = 'none';
  }

  return picture;
}

// The baked coat of a tier: the image beside the dog modules (atlas.js names it), baked from reference photographs of the dog. Until it is there, without
// the file and under node she wears the painted coat. url: another image, for a lab.
export function createDogCoat(figure, tier, { url = null } = {}) {
  const size = ATLAS.size[tier] || ATLAS.size.desktop;
  return createPicture({
    name: 'dogCoat', file: ATLAS.file(size), size, url, upside: true, colour: SRGBColorSpace, take: (texture) => figure.setAtlas(texture),
    without: 'the baked coat did not load, she wears the painted one',
  });
}

// The picture of her coat that lies over the front of her head (pelt.js), for a dog with a fitted head; until it is there each of her strands shows a
// colour of its own. wear: what puts it on her (dress.js).
export function createDogPelt(wear, tier, { url = null } = {}) {
  const size = PELT.size[tier] || PELT.size.desktop;
  // every fragment of her face asks this one, many deep: no more than trilinear, which shows the same
  return createPicture({ name: 'dogPelt', file: PELT.file(size), size, url, anisotropy: 1, take: wear, without: 'the picture of her face did not load, her hairs keep their own colours' });
}

// Builds her in steps for the trail's pacer: yields her progress 0..1, returns the dog.
// course, scatter: the trail's; tier: 'desktop' | 'phone' | 'low'; head: her fitted head (loadHead of strand-head.js), or null for the modelled one; budget: the triangles a whole frame may have, 0 for no limit: her strands take what the rest leaves; rooms: other numbers of strands than the tier's, [head, body]; view: createDogView(), which the cameras were given; follow: dogFollow(), made here if not given; size: m of the scene in one metre of hers (size.js), the same the follower was made with.
export function* dogSteps({ course, scatter = null, tier = 'desktop', head = null, budget = BUDGETS[tier][1], rooms = null, view = createDogView(), size = SIZE, follow = dogFollow({ course, scatter, size }) }) {
  const skeleton = createSkeleton();
  // the low tier has no shadow map: no outline to cast with
  const casts = tier !== 'low';
  let figure = null;
  let coat = null;
  let pelt = null;
  let dress = null;
  let made = false;
  try {
    const steps = figureSteps({ skeleton, tier, outline: casts });
    let pass = 0;
    let before = 0;
    for (;;) {
      const step = steps.next();
      if (step.done) {
        figure = step.value;
        break;
      }
      // the figure's surfaces count up from 0, then its outline does again
      const done = +step.value || 0;
      if (done < before) pass++;
      before = done;
      yield SHARE * (casts ? (Math.min(pass, 1) + done) / 2 : done);
    }
    yield SHARE;
    // the baked coat is asked for when she is first shown, not here: a dog that is built and never seen fetches and decodes nothing
    coat = createDogCoat(figure, tier);
    // her strands, on the figure just made and on its bones
    const growing = dressSteps({ figure, tier, head, rooms, seed: course.seed, size });
    for (;;) {
      const step = growing.next();
      if (step.done) {
        dress = step.value;
        break;
      }
      yield SHARE + COAT * step.value;
    }
    dress.strands.state.budget = budget;
    // along with it the picture of her face
    if (head) coat.also = pelt = createDogPelt(dress.wear, tier);
    yield SHARE + COAT;
    for (const done of follow.prepare(ROWS)) yield SHARE + COAT + (1 - SHARE - COAT) * (+done || 0);
    made = true;
  } finally {
    // a build that is given up half way (the trail was left while she was made) hands back what it had made
    if (!made) {
      if (dress) dress.dispose();
      if (coat) coat.dispose();
      if (pelt) pelt.dispose();
      if (figure) figure.dispose();
    }
  }
  // she moves and her hair swings in her own metres and seconds: what is read of both here is the scene's
  const gait = createSizedGait({ skeleton, surface: follow.surface, course, seed: course.seed, size });
  const pose = createPose(skeleton);
  const { strands } = dress;
  const breeze = createSizedBreeze(dress.breeze, size);
  const root = Math.sqrt(size);
  const shadow = figure.outline ? createRiderShadow({ outline: dress.outlined(figure.outline), skeleton: figure.skeleton, name: 'trail-dog-shadow' }) : null;
  const height = skeleton.dims.height;
  const shade = createShade(skeleton.dims.length * size);
  const state = follow.state;
  const avoid = follow.avoid;
  const group = figure.group;
  const bodyBone = BODY.map(([name]) => skeleton.index[name] * 4);
  const bodyAt = Float64Array.from(BODY.flatMap(([, p]) => p.map((v) => v * height)));
  const chain = ['loin', 'chest', 'neck'].map((name) => skeleton.index[name] * 4);
  const offsets = Float64Array.from(['loin', 'chest', 'neck'].flatMap((name) => skeleton.rest[name].offset));
  for (let k = 0; k < BODY.length; k++) view.spheres[k * 4 + 3] = BODY[k][2] * height * size;
  view.spheres[BODY.length * 4 + 3] = HEAD * height * size;
  // a point and a turn handed from step to step: numbers passed between functions would be boxed
  const mem = new Float64Array(10);
  const PX = 0, PY = 1, PZ = 2, QX = 3, QY = 4, QZ = 5, QW = 6, VX = 7, VY = 8, VZ = 9;
  let slot = null; // the slot the follower was last given
  let clock = 0; // s, the coat's own while the scene hands it no clock
  let alone = !casts; // no shadow map is drawn: the shade is all that ties her to the ground

  // mem's point moved by v turned by mem's turn; v is taken from `from` at o
  function reach(from, o) {
    const vx = from[o], vy = from[o + 1], vz = from[o + 2];
    const qx = mem[QX], qy = mem[QY], qz = mem[QZ], qw = mem[QW];
    const tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx);
    mem[VX] = mem[PX] + vx + qw * tx + (qy * tz - qz * ty);
    mem[VY] = mem[PY] + vy + qw * ty + (qz * tx - qx * tz);
    mem[VZ] = mem[PZ] + vz + qw * tz + (qx * ty - qy * tx);
  }

  // mem's turn times the local turn of the bone whose quaternion starts at b
  function turned(b) {
    const q = pose.q;
    const ax = mem[QX], ay = mem[QY], az = mem[QZ], aw = mem[QW];
    const bx = q[b], by = q[b + 1], bz = q[b + 2], bw = q[b + 3];
    mem[QX] = aw * bx + ax * bw + ay * bz - az * by;
    mem[QY] = aw * by - ax * bz + ay * bw + az * bx;
    mem[QZ] = aw * bz + ax * by - ay * bx + az * bw;
    mem[QW] = aw * bw - ax * bx - ay * by - az * bz;
  }

  // sphere k of the view from mem's reach, through the figure's place in the world
  function sphere(k) {
    const m = gait.world;
    const x = mem[VX], y = mem[VY], z = mem[VZ];
    const sp = view.spheres;
    sp[k * 4] = m[0] * x + m[4] * y + m[8] * z + m[12];
    sp[k * 4 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    sp[k * 4 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }

  // Where she is in the world this frame, for the cameras: pelvis, loin, chest and neck by hand from the pose, the head from the gait's eye point.
  function seen() {
    const q = pose.q;
    const p = bodyBone[0];
    mem[PX] = pose.p[0];
    mem[PY] = pose.p[1];
    mem[PZ] = pose.p[2];
    mem[QX] = q[p];
    mem[QY] = q[p + 1];
    mem[QZ] = q[p + 2];
    mem[QW] = q[p + 3];
    reach(bodyAt, 0);
    sphere(0);
    for (let k = 0; k < chain.length; k++) {
      reach(offsets, k * 3);
      mem[PX] = mem[VX];
      mem[PY] = mem[VY];
      mem[PZ] = mem[VZ];
      turned(chain[k]);
      if (k === 0) continue; // the loin has no sphere
      reach(bodyAt, k * 3);
      sphere(k);
    }
    const sp = view.spheres;
    const eye = gait.eye;
    const h = BODY.length * 4;
    sp[h] = view.eye[0] = eye[0];
    sp[h + 1] = view.eye[1] = eye[1];
    sp[h + 2] = view.eye[2] = eye[2];
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let k = 0; k < sp.length; k += 4) {
      const r = sp[k + 3];
      x0 = Math.min(x0, sp[k] - r);
      x1 = Math.max(x1, sp[k] + r);
      y0 = Math.min(y0, sp[k + 1] - r);
      y1 = Math.max(y1, sp[k + 1] + r);
      z0 = Math.min(z0, sp[k + 2] - r);
      z1 = Math.max(z1, sp[k + 2] + r);
    }
    view.centre[0] = 0.5 * (x0 + x1);
    view.centre[1] = 0.5 * (y0 + y1);
    view.centre[2] = 0.5 * (z0 + z1);
    view.radius = 0.5 * Math.sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0) + (z1 - z0) * (z1 - z0));
    const at = view.at;
    at[X] = state.x;
    at[Y] = state.y;
    at[Z] = state.z;
    at[HEADING] = state.heading;
    at[S] = state.s;
    at[D] = state.d;
    at[SPEED] = state.speed;
    at[SIDE] = state.side;
  }

  // The shade lies on the ground under her middle, along her heading, tipped with the slope and the bank; in a leap it thins with her height.
  function shaded() {
    const e = shade.mesh.matrix.elements;
    const c = Math.cos(state.heading), s = Math.sin(state.heading);
    const rise = Math.tan(state.slope), tip = Math.tan(state.bank);
    const fl = 1 / Math.sqrt(1 + rise * rise);
    const fx = c * fl, fy = rise * fl, fz = -s * fl;
    // up is square to the way she runs and to the way across the trail
    let ux = tip * fz - c * fy, uy = c * fx - s * fz, uz = s * fy - tip * fx;
    const ul = 1 / Math.sqrt(ux * ux + uy * uy + uz * uz);
    ux *= ul;
    uy *= ul;
    uz *= ul;
    const rx = fy * uz - fz * uy, ry = fz * ux - fx * uz, rz = fx * uy - fy * ux;
    e[0] = fx * shade.along;
    e[1] = fy * shade.along;
    e[2] = fz * shade.along;
    e[4] = ux;
    e[5] = uy;
    e[6] = uz;
    e[8] = rx * shade.across;
    e[9] = ry * shade.across;
    e[10] = rz * shade.across;
    e[12] = state.x + ux * SHADE.lift;
    e[13] = state.ground + uy * SHADE.lift;
    e[14] = state.z + uz * SHADE.lift;
    shade.mesh.matrixWorldNeedsUpdate = true;
    const up = Math.min(Math.max((state.y - state.ground) / (SHADE.gone * size), 0), 1);
    shade.material.opacity = (alone ? SHADE.alone : SHADE.cast) * (1 - up * up * (3 - 2 * up));
  }

  // Sets her pose on everything that wears it. world: where the figure's space sits in the scene, with her size in it as in gait.world; h: s since the
  // last one.
  const look = new Float64Array(3);
  function place(world, h = 0) {
    figure.setPose(pose, world);
    // (her eyes and her head go by one point, the gait's, in the space of gait.world)
    for (let k = 0; k < 3; k++) look[k] = gait.sight.look[k] + world[12 + k] - gait.world[12 + k];
    dress.pose(pose, herSeconds(h, root), look, gait.sight.lookAt);
    // a picture of her face whose load failed is asked for again while she is in view, after its wait
    if (pelt !== null && pelt.state === 'none' && group.visible) pelt.load();
  }

  // One frame. dt: s of the sim; bike: { s, speed, phase, lean, air } of the drawn bike; camera: the place the picture was last taken from (x, y, z);
  // time: the scene's clock in s, which the foliage sways by, so her coat leans with the ferns; wind: the air over the ground in m/s, or null for the trail's breeze.
  function update(dt, bike, camera, time, wind = null) {
    // she keeps clear of the camera, sits on its side of the bike and glances at it
    avoid[0] = camera.x;
    avoid[1] = camera.y;
    avoid[2] = camera.z;
    avoid[3] = KEEP;
    follow.update(dt, bike);
    gait.update(dt, state, pose);
    place(gait.world, dt);
    clock = time === undefined ? clock + dt : time;
    breeze.update(dt, pose, gait.world, wind, clock);
    seen();
    shaded();
    // a baked coat whose load failed is asked for again while she is in view, after its wait: the loader counts the tries
    if (coat.state === 'none' && group.visible) coat.load();
  }

  // By the bike as it stands, with her seed and clocks from the start: after a spawn, and when she is shown again. camera: as for update; at a stop she sits on its side.
  function restart(bike, camera) {
    follow.reset(null);
    if (slot) follow.setSlot(slot);
    avoid[0] = camera.x;
    avoid[1] = camera.y;
    avoid[2] = camera.z;
    avoid[3] = KEEP;
    follow.place(bike);
    gait.reset();
    // put somewhere else, her hair takes no kick from the move
    breeze.reset();
  }

  // The slot the shot on screen wants her in ({ gap, side, wander } of shots.js); she runs to a new one within her limits.
  function frame(next) {
    if (next === slot) return;
    slot = next;
    follow.setSlot(next || undefined);
  }

  function show(on) {
    if (on && !group.visible) breeze.reset();
    // the baked coat is asked for when she first comes into view, and again there if a load failed
    if (on && coat.state === 'none') coat.load();
    group.visible = !!on;
    shade.mesh.visible = !!on;
    view.shown = !!on;
  }

  // Hands the renderer her buffers, programs and bone texture back; they are sent again when she is next drawn.
  function release() {
    figure.release();
    dress.release();
    coat.release();
    if (pelt) pelt.release();
    if (shadow) shadow.release();
    shade.geometry.dispose();
    shade.material.dispose();
  }

  // Out of the scene with her buffers, programs and bone texture; the same objects are sent again at the next entry.
  function leave() {
    figure.dispose();
    // the strands stay on her: the same coat is sent again at the next entry, and so is the baked one
    dress.release();
    coat.release();
    if (pelt) pelt.release();
    if (shadow) {
      if (shadow.group.parent) shadow.group.parent.remove(shadow.group);
      shadow.release();
    }
    if (shade.mesh.parent) shade.mesh.parent.remove(shade.mesh);
    shade.geometry.dispose();
    shade.material.dispose();
    view.shown = false;
  }

  function dispose() {
    leave();
    dress.dispose();
    coat.dispose();
    if (pelt) pelt.dispose();
    if (shadow) shadow.dispose();
  }

  const dog = {
    group, shade: shade.mesh, shadow, dress, strands, breeze, coat, pelt, place, materials: [...figure.materials, ...dress.materials], view, state, follow, gait, pose, skeleton, size,
    update, restart, frame, show, release, leave, dispose,
    figure, // studio: the studio poses her itself, on the spot (src/app/studio-dog.js)
    // whether the sun casts her outline this frame: without it the shade under her is darker
    set cast(on) { alone = !on || !shadow; },
    get cast() { return !alone; },
    counts: {
      triangles: figure.counts.triangles + shade.geometry.index.count / 3,
      headTriangles: dress.skin ? dress.skin.index.length / 3 : 0,
      // the most the strands draw at once, a triangle each
      strandTriangles: strands.pool.head.count + strands.pool.coat.count,
      shadowTriangles: shadow ? shadow.triangles : 0,
      // her skin and the shade; the strands, the fitted head's skin, her eyes
      calls: 2 + dress.calls,
      shadowCalls: shadow ? 1 : 0,
      bones: figure.counts.bones,
    },
  };
  show(false);
  return dog;
}
