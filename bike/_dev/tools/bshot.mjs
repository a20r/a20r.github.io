// Render views with a ghost bottle in the cage. node bshot.mjs views.json
import fs from 'fs';
import { startServer, launch, openPage } from '/tmp/claude-0/s/474607683141/scratchpad/tools/serve.mjs';
const views = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const srv = await startServer();
const browser = await launch();
const vsize = (v) => v.win ? [Math.round((v.win[2] - v.win[0]) * (v.scale || 1)), Math.round((v.win[3] - v.win[1]) * (v.scale || 1))] : (v.size || [1200, 900]);
try {
  const [w0, h0] = vsize(views[0]);
  const { page, log } = await openPage(browser, `${srv.url}/dev/viewer.html?ground=0&bg=%23ffffff`, { width: w0, height: h0 });
  await page.waitForFunction('window.__ready !== undefined', { timeout: 120000 });
  for (const v of views) {
    const [w, h] = vsize(v);
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate(async ({ v, w, h }) => {
      const { makeState } = await import('/bike/src/model/bike.js');
      const spec = await import('/bike/src/spec.js');
      const bike = window.__bike, stage = window.__stage, THREE = window.THREE;
      stage.resize(w, h);
      bike.apply(makeState(v.q || {}, null, {}));
      bike.root.updateMatrixWorld(true);
      const frame = bike.bodies.frame;
      let ghost = frame.getObjectByName('ghostBottle');
      if (!ghost) {
        const f = spec.PT.frame;
        const lo = new THREE.Vector3(...f.bottleBossLower), up = new THREE.Vector3(...f.bottleBossUpper);
        const dir = up.clone().sub(lo).normalize();
        const top = new THREE.Vector3(-dir.y, dir.x, 0);
        const at = (lo.dot(dir) + up.dot(dir)) / 2;
        const yAxis = spec.TUBE.downTube / 2 + 0.0033 + 0.0055 + 0.0372;
        ghost = new THREE.Group();
        ghost.name = 'ghostBottle';
        ghost.applyMatrix4(new THREE.Matrix4().makeBasis(dir, top, new THREE.Vector3(0, 0, 1)).setPosition(dir.clone().multiplyScalar(at)));
        const mat = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.6, transparent: true, opacity: 0.82 });
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.0368, 0.0368, 0.165, 48), mat);
        body.rotation.z = -Math.PI / 2; body.position.set(-0.069 + 0.0825, yAxis, 0);
        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.0368, 0.03, 48), mat);
        neck.rotation.z = -Math.PI / 2; neck.position.set(-0.069 + 0.165 + 0.015, yAxis, 0);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.035, 48), new THREE.MeshStandardMaterial({ color: 0xc8322c, roughness: 0.6 }));
        cap.rotation.z = -Math.PI / 2; cap.position.set(-0.069 + 0.195 + 0.0175, yAxis, 0);
        ghost.add(body, neck, cap);
        frame.add(ghost);
      }
      ghost.visible = v.bottle !== 0;
      let mir = frame.getObjectByName('mirrorCage');
      if (!mir) {
        mir = new THREE.Group(); mir.name = 'mirrorCage';
        let src = null;
        frame.traverse((o) => { if (o.userData && o.userData.label === 'Bottle cage') src = o; });
        if (src) {
          const mat = new THREE.MeshBasicMaterial({ color: 0x00a040, side: THREE.DoubleSide });
          src.traverse((o) => { if (o.isMesh) { const c = new THREE.Mesh(o.geometry, mat); o.updateWorldMatrix(true, false); c.applyMatrix4(new THREE.Matrix4().copy(frame.matrixWorld).invert().multiply(o.matrixWorld)); mir.add(c); } });
          mir.scale.z = -1;
        }
        frame.add(mir);
      }
      mir.visible = !!v.mirror;
      bike.root.updateMatrixWorld(true);
      const cam = stage.camera;
      cam.clearViewOffset(); cam.up.set(0, 1, 0); cam.scale.set(1, 1, 1);
      const fm = frame.matrixWorld;
      if (v.pos) { cam.position.set(...v.pos); cam.quaternion.set(...v.quat); }
      else if (v.fitP) {
        const P = v.fitP; const r = new THREE.Vector3(P[3], P[4], P[5]); const th = r.length();
        const Rm = new THREE.Matrix4().makeRotationAxis(r.clone().normalize(), th).transpose();
        fm.clone().multiply(new THREE.Matrix4().copy(Rm).setPosition(P[0], P[1], P[2])).decompose(cam.position, cam.quaternion, cam.scale);
      } else {
        const t = new THREE.Vector3(...v.ftarget); const [az, el, dist] = v.fcam;
        const e = el * Math.PI / 180, z = az * Math.PI / 180;
        const p = t.clone().add(new THREE.Vector3(Math.cos(e) * Math.sin(z), Math.sin(e), Math.cos(e) * Math.cos(z)).multiplyScalar(dist));
        cam.position.copy(p.applyMatrix4(fm));
        if (v.fup) cam.up.set(...v.fup).transformDirection(fm);
        cam.lookAt(t.applyMatrix4(fm));
      }
      cam.near = 0.03; cam.far = 80;
      if (v.win) {
        const s = v.scale || 1, full = v.full;
        cam.fov = v.fitP ? 2 * Math.atan(full[1] / 2 / v.fitP[6]) * 180 / Math.PI : v.fov;
        cam.aspect = full[0] / full[1];
        cam.setViewOffset(full[0] * s, full[1] * s, v.win[0] * s, v.win[1] * s, w, h);
      } else { cam.fov = v.fov || 30; cam.aspect = w / h; }
      cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
      stage.renderer.render(stage.scene, cam);
    }, { v, w, h });
    await page.screenshot({ path: v.out });
    console.log('wrote', v.out);
  }
  console.log(log.length ? 'PAGE LOG:\n' + [...new Set(log)].join('\n') : 'PAGE LOG: empty');
} finally { await browser.close(); srv.close(); }
