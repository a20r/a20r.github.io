// Stick-figure stand-ins used while a part module is missing or fails to build.
// Built straight from spec hardpoints, so they also show the kinematic layout.

import * as THREE from 'three';
import { SPEC } from '../spec.js';
import { shockState } from '../kinematics.js';

const { PT, TUBE, WHEEL, FORK, DRIVE, CAD } = SPEC;

export const placeholders = {
  frame({ U, mats, bodies }) {
    const g = U.tag(new THREE.Group(), 'frame');
    const f = PT.frame;
    g.add(U.tube(f.headTubeBottom, f.headTubeTop, TUBE.headTubeOD / 2, TUBE.headTubeOD / 2, mats.frameSteel));
    g.add(U.tube(f.topTubeAtSeatTube, f.topTubeAtHeadTube, TUBE.topTube / 2, TUBE.topTube / 2, mats.frameSteel));
    g.add(U.tube(f.bb, f.downTubeAtHeadTube, TUBE.downTube / 2, TUBE.downTube / 2, mats.frameSteel));
    g.add(U.tube(f.seatAxisFoot, f.seatTubeTop, TUBE.seatTube / 2, TUBE.seatTube / 2, mats.frameSteel));
    g.add(U.tube([0, 0, -DRIVE.bbShellWidth / 2], [0, 0, DRIVE.bbShellWidth / 2], TUBE.bbShellOD / 2, TUBE.bbShellOD / 2, mats.frameSteel));
    g.add(U.tube(f.shockGussetTop, f.shockMount, 0.006, 0.006, mats.frameSteel));
    bodies.frame.add(g);
  },
  swingarm({ U, mats, bodies }) {
    const g = U.tag(new THREE.Group(), 'frame', 'Swingarm');
    const s = PT.swingarm;
    for (const side of [-1, 1]) {
      const z = side * s.uprightZ;
      const zd = side * s.dropoutZ;
      const axle = [s.rearAxle[0], s.rearAxle[1], zd];
      const top = [s.shockEye[0], s.shockEye[1], side * s.uprightTopZ];
      g.add(U.tube([0, 0, z], top, TUBE.upright / 2, TUBE.upright / 2, mats.frameSteel));
      g.add(U.tube([-0.03, 0, z], axle, TUBE.chainStayFront / 2, TUBE.chainStayRear / 2, mats.frameSteel));
      g.add(U.tube([s.shockEye[0], s.shockEye[1], side * s.crossTubeHalfLength], axle, TUBE.seatStay / 2, TUBE.seatStay / 2, mats.frameSteel));
    }
    g.add(U.tube([s.shockEye[0], s.shockEye[1], -s.crossTubeHalfLength], [s.shockEye[0], s.shockEye[1], s.crossTubeHalfLength], TUBE.crossTube / 2, TUBE.crossTube / 2, mats.frameSteel));
    bodies.swingarm.add(g);
  },
  shock({ U, mats, bodies }) {
    const mesh = U.tag(U.tube([0, -0.5, 0], [0, 0.5, 0], 0.02, 0.02, mats.blackAno), 'frame', 'Shock');
    bodies.frame.add(mesh);
    const update = (state) => {
      const s = state.shock || shockState(state.q.swingarm);
      U.alignBetween(mesh, s.mount, s.eye);
      mesh.scale.set(1, s.length, 1);
    };
    return { update };
  },
  fork({ U, mats, bodies }) {
    const up = U.tag(new THREE.Group(), 'fork');
    const st = PT.steer;
    up.add(U.tube([0, 0, 0], [0, st.stemClamp[1] + 0.02, 0], TUBE.steerer / 2, TUBE.steerer / 2, mats.blackAno));
    up.add(U.tube([FORK.offset - 0.012, -0.02, -0.085], [FORK.offset - 0.012, -0.02, 0.085], 0.022, 0.022, mats.blackAno));
    for (const side of [-1, 1]) {
      const z = (side * FORK.stanchionSpacing) / 2;
      up.add(U.tube([FORK.offset - 0.012, -0.02, z], [FORK.offset - 0.012, -0.36, z], FORK.stanchionDia / 2, FORK.stanchionDia / 2, mats.stanchion));
    }
    bodies.steer.add(up);
    const lo = U.tag(new THREE.Group(), 'fork');
    for (const side of [-1, 1]) {
      const z = (side * FORK.stanchionSpacing) / 2;
      lo.add(U.tube([-0.012, 0.0, z], [-0.012, 0.36, z], 0.022, 0.022, mats.blackGloss));
    }
    lo.add(U.tube([0, 0, -0.07], [0, 0, 0.07], 0.01, 0.01, mats.blackAno));
    bodies.forkLower.add(lo);
  },
  cockpit({ U, mats, bodies }) {
    const g = new THREE.Group();
    const st = PT.steer;
    g.add(U.tag(U.tube(st.stemClamp, st.barClamp, 0.016, 0.016, mats.frameSteel), 'stem'));
    g.add(U.tag(U.tube([st.barClamp[0], st.barClamp[1] + 0.03, -0.39], [st.barClamp[0], st.barClamp[1] + 0.03, 0.39], TUBE.bar / 2, TUBE.bar / 2, mats.blackAno), 'bar'));
    bodies.steer.add(g);
  },
  wheels({ U, mats, bodies }) {
    for (const [body, w] of [['frontWheel', WHEEL.front], ['rearWheel', WHEEL.rear]]) {
      const g = new THREE.Group();
      const R = w.tyreRadius - w.tyreSection / 2;
      const tyre = new THREE.Mesh(new THREE.TorusGeometry(R, w.tyreSection / 2, 16, 64), mats.rubber);
      g.add(U.tag(tyre, 'tires'));
      const rim = new THREE.Mesh(new THREE.TorusGeometry(w.rimOuterRadius - 0.01, 0.012, 8, 64), mats.blackAno);
      g.add(U.tag(rim, 'wheels'));
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        g.add(U.tag(U.tube([0, 0, 0], [Math.cos(a) * (w.rimOuterRadius - 0.02), Math.sin(a) * (w.rimOuterRadius - 0.02), 0], 0.0015, 0.0015, mats.steel, { radial: 6 }), 'wheels'));
      }
      g.add(U.tag(U.tube([0, 0, -w.hubWidth / 2], [0, 0, w.hubWidth / 2], 0.02, 0.02, mats.blackAno), 'wheels'));
      bodies[body].add(g);
    }
  },
  drivetrain({ U, mats, bodies }) {
    const g = new THREE.Group();
    const c = PT.crank;
    g.add(U.tag(U.tube([0, 0, -0.085], [0, 0, 0.085], 0.0095, 0.0095, mats.chrome), 'crank'));
    g.add(U.tag(U.tube([0, 0, c.pedalR[2] - 0.008], [c.pedalR[0], 0, c.pedalR[2] - 0.008], 0.012, 0.012, mats.chrome), 'crank'));
    g.add(U.tag(U.tube([0, 0, c.pedalL[2] + 0.008], [c.pedalL[0], 0, c.pedalL[2] + 0.008], 0.012, 0.012, mats.chrome), 'crank'));
    const ringR = (DRIVE.chainringTeeth * DRIVE.chainPitch) / (2 * Math.PI);
    g.add(U.tag(U.tube([0, 0, DRIVE.chainline - 0.002], [0, 0, DRIVE.chainline + 0.002], ringR, ringR, mats.goldAno), 'chainring'));
    bodies.crank.add(g);
    for (const [body, side] of [['pedalR', 1], ['pedalL', -1]]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.012, 0.095), mats.blackAno);
      p.position.set(0, 0, side * 0.055);
      bodies[body].add(U.tag(p, 'pedals'));
    }
  },
  brakes() {},
  seat({ U, mats, bodies }) {
    const s = PT.saddle;
    const lower = U.tag(U.tube([0, -0.05, 0], s.sealHeadTop, 0.0158, 0.0158, mats.blackAno), 'dropper');
    // the fixed lower post sits in the frame body, expressed in the saddle frame at q = 0
    const holder = new THREE.Group();
    const sb = SPEC.BODIES.find((b) => b.name === 'saddle');
    holder.position.fromArray(sb.origin);
    holder.quaternion.fromArray(sb.rot0);
    holder.add(lower);
    bodies.frame.add(holder);
    const g = new THREE.Group();
    g.add(U.tag(U.tube([0, -0.12, 0], [0, s.railClamp[1], 0], 0.013, 0.013, mats.stanchion), 'dropper'));
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.02, 0.14), mats.blackMatte);
    top.position.set(-0.01, s.railClamp[1] + 0.03, 0);
    top.rotation.z = s.levelAngle;
    g.add(U.tag(top, 'saddle'));
    bodies.saddle.add(g);
  },
};

export const _unused = CAD;
