// Owner: fiona fur. What moves Fiona's coat: the hair of each region hangs from a damped spring that trails her motion and leans with the air past
// her. Plain numbers and the uniforms they go to; the strands of strands.js read them.

export const REGIONS = ['head', 'earL', 'earR', 'neck', 'chest', 'body', 'foreL', 'foreR', 'hindL', 'hindR', 'tail'];
const REGION = Object.fromEntries(REGIONS.map((n, i) => [n, i]));

export const FUR = {
  // the trail's breeze in m/s, along the way the foliage sways
  breeze: [1.12, 0, 0.84],
  // white hair gives back this share of what the baked coat says, a little cream: it keeps room for its own light and shade
  white: [0.9, 0.87, 0.815],
  // dark hair is one soft black: the baked coat's lighter flecks in it are drawn toward this (linear)
  black: [0.0066, 0.0057, 0.0053],
  // the ripple that runs along her with the air: rad per m, rad per s, and its second, quicker part
  ripple: { k: 9, w: 5.2, k2: 2.3, w2: 9.1, gain: 0.5 },
  // the gust of the foliage (foliage.js trailSway), as a share of the steady air
  gust: 0.6,
  // the most a spring may lean a hair (1 is 45 degrees at the tip), the air that counts as a full wind (m/s), the ripple per m/s and its most
  maxLean: 1.25,
  fullAir: 8,
  ripplePer: 0.05,
  rippleMost: 0.3,
  // a step this far (m) or this long (s) is a jump: the springs start again
  jump: [1.5, 0.25],
};

// The bone each region's hair hangs from and a point on it (m, the bone's frame), the reach of the hair there (m), the spring's frequency (Hz)
// and damping ratio, and the lean the air gives per m/s.
const SPRINGS = {
  head: { bone: 'head', at: [0.025, 0.025, 0], reach: 0.025, hz: 5, zeta: 0.5, air: 0.05 },
  earL: { bone: 'ear2L', at: [0, -0.034, 0], reach: 0.068, hz: 2.4, zeta: 0.28, air: 0.11 },
  earR: { bone: 'ear2R', at: [0, -0.034, 0], reach: 0.068, hz: 2.4, zeta: 0.28, air: 0.11 },
  neck: { bone: 'neck', at: [0.03, -0.03, 0], reach: 0.05, hz: 3.4, zeta: 0.35, air: 0.08 },
  chest: { bone: 'chest', at: [0.1, -0.08, 0], reach: 0.06, hz: 3, zeta: 0.32, air: 0.09 },
  body: { bone: 'loin', at: [0.04, 0, 0], reach: 0.025, hz: 5.5, zeta: 0.5, air: 0.04 },
  foreL: { bone: 'forearmL', at: [-0.015, -0.05, 0], reach: 0.035, hz: 4.2, zeta: 0.4, air: 0.07 },
  foreR: { bone: 'forearmR', at: [-0.015, -0.05, 0], reach: 0.035, hz: 4.2, zeta: 0.4, air: 0.07 },
  hindL: { bone: 'shankL', at: [-0.02, 0.02, 0], reach: 0.04, hz: 4, zeta: 0.4, air: 0.07 },
  hindR: { bone: 'shankR', at: [-0.02, 0.02, 0], reach: 0.04, hz: 4, zeta: 0.4, air: 0.07 },
  tail: { bone: 'tail2', at: [-0.034, -0.034, 0], reach: 0.079, hz: 2.2, zeta: 0.26, air: 0.12 },
};
// which region a bone's hair moves with; a bone not named here moves with its parent's
const BONE_REGION = {
  pelvis: 'body', loin: 'body', chest: 'chest', neck: 'neck', head: 'head', ear1L: 'earL', ear1R: 'earR', tail1: 'tail',
  upperArmL: 'foreL', upperArmR: 'foreR', thighL: 'hindL', thighR: 'hindR',
};

const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);

// The region of every bone: its own, or the nearest named bone above it.
export function boneRegions(skeleton) {
  const out = new Uint8Array(skeleton.bones.length);
  for (const b of skeleton.bones) {
    let at = b;
    while (at && !BONE_REGION[at.name]) at = at.parentIndex < 0 ? null : skeleton.bones[at.parentIndex];
    out[b.index] = REGION[at ? BONE_REGION[at.name] : 'body'];
  }
  return out;
}

// The hair of each region as a mass on a damped spring that hangs from a point of a bone: it trails when she moves off, swings through when she
// stops, and leans with the air past it. Plain numbers, so it runs the same in a test; nothing is allocated after it is made.
function createSprings(skeleton, size) {
  const root = Math.sqrt(size);
  const count = REGIONS.length;
  const bones = skeleton.bones;
  for (const name of REGIONS) if (skeleton.index[SPRINGS[name].bone] === undefined) throw new Error(`dog fur: the skeleton has no bone ${SPRINGS[name].bone}`);
  // the bones the anchors hang from and the ones above them, parents first
  const need = new Set();
  for (const name of REGIONS) for (let b = bones[skeleton.index[SPRINGS[name].bone]]; b; b = b.parentIndex < 0 ? null : bones[b.parentIndex]) need.add(b.index);
  const order = [...need].sort((a, b) => a - b);
  const parent = order.map((i) => bones[i].parentIndex);
  const offset = new Float64Array(order.length * 3);
  order.forEach((i, k) => offset.set(skeleton.rest[bones[i].name].offset, k * 3));
  const wq = new Float64Array(bones.length * 4);
  const wp = new Float64Array(bones.length * 3);
  const anchor = new Int32Array(count);
  const at = new Float64Array(count * 3);
  const reach = new Float64Array(count);
  const omega = new Float64Array(count);
  const zeta = new Float64Array(count);
  const air = new Float64Array(count);
  REGIONS.forEach((name, r) => {
    const s = SPRINGS[name];
    anchor[r] = skeleton.index[s.bone];
    at.set(s.at, r * 3);
    reach[r] = s.reach;
    omega[r] = 6.2832 * s.hz;
    zeta[r] = s.zeta;
    air[r] = s.air;
  });
  const A = new Float64Array(count * 3);
  const B = new Float64Array(count * 3);
  const V = new Float64Array(count * 3);
  const E = new Float64Array(count * 3);
  const EV = new Float64Array(count * 3);
  const state = { fresh: true };
  const body = REGION.body;

  // lag: 4 numbers a region (uFurLag); airOut: 3 numbers (uFurAir); clock: 2 numbers (uFurClock); m: the figure's world matrix, 16 numbers
  function step(dt, pose, m, wind, time, lag, airOut, clock) {
    const q = pose.q;
    for (let k = 0; k < order.length; k++) {
      const i = order[k];
      const p = parent[k];
      const qx = q[i * 4];
      const qy = q[i * 4 + 1];
      const qz = q[i * 4 + 2];
      const qw = q[i * 4 + 3];
      if (p < 0) {
        wp[i * 3] = pose.p[0];
        wp[i * 3 + 1] = pose.p[1];
        wp[i * 3 + 2] = pose.p[2];
        wq[i * 4] = qx;
        wq[i * 4 + 1] = qy;
        wq[i * 4 + 2] = qz;
        wq[i * 4 + 3] = qw;
        continue;
      }
      const ax = wq[p * 4];
      const ay = wq[p * 4 + 1];
      const az = wq[p * 4 + 2];
      const aw = wq[p * 4 + 3];
      const ox = offset[k * 3];
      const oy = offset[k * 3 + 1];
      const oz = offset[k * 3 + 2];
      const tx = 2 * (ay * oz - az * oy);
      const ty = 2 * (az * ox - ax * oz);
      const tz = 2 * (ax * oy - ay * ox);
      wp[i * 3] = wp[p * 3] + ox + aw * tx + (ay * tz - az * ty);
      wp[i * 3 + 1] = wp[p * 3 + 1] + oy + aw * ty + (az * tx - ax * tz);
      wp[i * 3 + 2] = wp[p * 3 + 2] + oz + aw * tz + (ax * ty - ay * tx);
      wq[i * 4] = aw * qx + ax * qw + ay * qz - az * qy;
      wq[i * 4 + 1] = aw * qy - ax * qz + ay * qw + az * qx;
      wq[i * 4 + 2] = aw * qz + ax * qy - ay * qx + az * qw;
      wq[i * 4 + 3] = aw * qw - ax * qx - ay * qy - az * qz;
    }
    // the figure's axes in the scene, for turning the scene's directions into hers
    const i0 = 1 / (len3(m[0], m[1], m[2]) || 1);
    const i1 = 1 / (len3(m[4], m[5], m[6]) || 1);
    const i2 = 1 / (len3(m[8], m[9], m[10]) || 1);
    let jumped = state.fresh || dt > FUR.jump[1];
    for (let r = 0; r < count; r++) {
      const b = anchor[r];
      const ax = wq[b * 4];
      const ay = wq[b * 4 + 1];
      const az = wq[b * 4 + 2];
      const aw = wq[b * 4 + 3];
      const ox = at[r * 3];
      const oy = at[r * 3 + 1];
      const oz = at[r * 3 + 2];
      const tx = 2 * (ay * oz - az * oy);
      const ty = 2 * (az * ox - ax * oz);
      const tz = 2 * (ax * oy - ay * ox);
      const lx = wp[b * 3] + ox + aw * tx + (ay * tz - az * ty);
      const ly = wp[b * 3 + 1] + oy + aw * ty + (az * tx - ax * tz);
      const lz = wp[b * 3 + 2] + oz + aw * tz + (ax * ty - ay * tx);
      const x = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
      const y = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
      const z = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
      // the new places wait in B: the old ones are still wanted for the speeds
      if (!jumped && len3(x - A[r * 3], y - A[r * 3 + 1], z - A[r * 3 + 2]) > FUR.jump[0]) jumped = true;
      B[r * 3] = x;
      B[r * 3 + 1] = y;
      B[r * 3 + 2] = z;
    }
    const wx = wind ? wind[0] : FUR.breeze[0];
    const wy = wind ? wind[1] : FUR.breeze[1];
    const wz = wind ? wind[2] : FUR.breeze[2];
    // the gust of the foliage where she stands, by the scene's own metres and clock
    const phase = (0.11 * m[12] + 0.17 * m[14]) * size;
    const gust = 1 + FUR.gust * (0.55 * Math.sin(0.83 * time + phase) + 0.3 * Math.sin(1.71 * time + 2.3 * phase) + 0.15 * Math.sin(3.1 * time + 4.1 * phase));
    for (let r = 0; r < count; r++) {
      const x = B[r * 3];
      const y = B[r * 3 + 1];
      const z = B[r * 3 + 2];
      let vx = 0;
      let vy = 0;
      let vz = 0;
      if (jumped) {
        EV[r * 3] = 0;
        EV[r * 3 + 1] = 0;
        EV[r * 3 + 2] = 0;
      } else if (dt > 0) {
        vx = (x - A[r * 3]) / dt;
        vy = (y - A[r * 3 + 1]) / dt;
        vz = (z - A[r * 3 + 2]) / dt;
        // the mass keeps its own speed when the anchor changes its speed: that is the lag
        EV[r * 3] -= vx - V[r * 3];
        EV[r * 3 + 1] -= vy - V[r * 3 + 1];
        EV[r * 3 + 2] -= vz - V[r * 3 + 2];
      } else {
        vx = V[r * 3];
        vy = V[r * 3 + 1];
        vz = V[r * 3 + 2];
      }
      // where the air past it would hold the hair
      let gx = (wx * gust - vx) * air[r];
      let gy = (wy * gust - vy) * air[r];
      let gz = (wz * gust - vz) * air[r];
      const gl = len3(gx, gy, gz);
      if (gl > FUR.maxLean) {
        gx *= FUR.maxLean / gl;
        gy *= FUR.maxLean / gl;
        gz *= FUR.maxLean / gl;
      }
      gx *= reach[r];
      gy *= reach[r];
      gz *= reach[r];
      if (jumped) {
        E[r * 3] = gx;
        E[r * 3 + 1] = gy;
        E[r * 3 + 2] = gz;
      } else if (dt > 0) {
        // the damped spring over the step, exactly: any step is stable
        const w = omega[r];
        const zw = zeta[r] * w;
        const wd = w * Math.sqrt(1 - zeta[r] * zeta[r]);
        const decay = Math.exp(-zw * dt);
        const c = Math.cos(wd * dt);
        const s = Math.sin(wd * dt);
        const k1 = decay * (c + (zw / wd) * s);
        const k2 = (decay * s) / wd;
        const k3 = (-decay * w * w * s) / wd;
        const k4 = decay * (c - (zw / wd) * s);
        const ex = E[r * 3] - gx;
        const ey = E[r * 3 + 1] - gy;
        const ez = E[r * 3 + 2] - gz;
        const ux = EV[r * 3];
        const uy = EV[r * 3 + 1];
        const uz = EV[r * 3 + 2];
        E[r * 3] = gx + k1 * ex + k2 * ux;
        E[r * 3 + 1] = gy + k1 * ey + k2 * uy;
        E[r * 3 + 2] = gz + k1 * ez + k2 * uz;
        EV[r * 3] = k3 * ex + k4 * ux;
        EV[r * 3 + 1] = k3 * ey + k4 * uy;
        EV[r * 3 + 2] = k3 * ez + k4 * uz;
        // hair cannot stretch: at the end of its reach it stops going out and is pulled back from there
        const most = FUR.maxLean * reach[r];
        const far = len3(E[r * 3], E[r * 3 + 1], E[r * 3 + 2]);
        if (far > most) {
          const back = most / far;
          E[r * 3] *= back;
          E[r * 3 + 1] *= back;
          E[r * 3 + 2] *= back;
          const out = (EV[r * 3] * E[r * 3] + EV[r * 3 + 1] * E[r * 3 + 1] + EV[r * 3 + 2] * E[r * 3 + 2]) / (most * most);
          if (out > 0) {
            EV[r * 3] -= E[r * 3] * out;
            EV[r * 3 + 1] -= E[r * 3 + 1] * out;
            EV[r * 3 + 2] -= E[r * 3 + 2] * out;
          }
        }
      }
      A[r * 3] = x;
      A[r * 3 + 1] = y;
      A[r * 3 + 2] = z;
      V[r * 3] = vx;
      V[r * 3 + 1] = vy;
      V[r * 3 + 2] = vz;
      // the lean, in her own axes
      const ex = E[r * 3] / reach[r];
      const ey = E[r * 3 + 1] / reach[r];
      const ez = E[r * 3 + 2] / reach[r];
      lag[r * 4] = (m[0] * ex + m[1] * ey + m[2] * ez) * i0;
      lag[r * 4 + 1] = (m[4] * ex + m[5] * ey + m[6] * ez) * i1;
      lag[r * 4 + 2] = (m[8] * ex + m[9] * ey + m[10] * ez) * i2;
      lag[r * 4 + 3] = Math.min(1, len3(wx * gust - vx, wy * gust - vy, wz * gust - vz) / FUR.fullAir);
    }
    state.fresh = false;
    // the air past her body, as a direction in her axes, and how strongly it ripples the coat
    const rx = wx * gust - V[body * 3];
    const ry = wy * gust - V[body * 3 + 1];
    const rz = wz * gust - V[body * 3 + 2];
    const rl = len3(rx, ry, rz);
    const k = rl > 1e-6 ? 1 / rl : 0;
    airOut[0] = (m[0] * rx + m[1] * ry + m[2] * rz) * i0 * k;
    airOut[1] = (m[4] * rx + m[5] * ry + m[6] * rz) * i1 * k;
    airOut[2] = (m[8] * rx + m[9] * ry + m[10] * rz) * i2 * k;
    // the time, in her seconds, goes to the shader in an array: a number field would be boxed anew every frame
    clock[0] = time / root;
    clock[1] = Math.min(FUR.rippleMost, rl * FUR.ripplePer);
  }

  return {
    step,
    reset() {
      state.fresh = true;
    },
  };
}

// What moves her hair, on its own: the springs of her regions and the air past her, as uniforms that every strand of her coat reads.
// uFurLag: four numbers a region, the lean in her axes and how hard the air blows there; uFurAir: the way of the air past her; uFurClock: the time
// and how strongly it ripples. All of it is in her own metres and seconds (size.js); size: m of the scene in one of hers, for the gusts of the scene.
export function createBreeze(skeleton, size = 1) {
  const lag = new Float32Array(REGIONS.length * 4);
  const air = new Float32Array([1, 0, 0]);
  const clock = new Float32Array(2);
  const springs = createSprings(skeleton, size);
  return {
    uniforms: { uFurLag: { value: lag }, uFurAir: { value: air }, uFurClock: { value: clock } },
    // dt: seconds; pose: what figure.setPose was given; world: where the figure sits in the scene (16 numbers or a Matrix4);
    // wind: the air over the ground in m/s, scene axes, or null for the trail's breeze; time: the trail's clock in seconds
    update(dt, pose, world, wind, time) {
      springs.step(dt, pose, world.elements || world, wind, time, lag, air, clock);
    },
    // After she is put somewhere else or shown again: the hair hangs still and takes no kick from the move.
    reset() {
      springs.reset();
      lag.fill(0);
    },
  };
}
