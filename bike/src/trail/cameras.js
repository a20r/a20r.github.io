// Owner: W8. Placeholder: every camera name gives the plain chase shot; no cuts, no hand-over to the orbit rig, no crash view.

import { directorShot, evaluate } from './shots.js';

export const CAMERA_NAMES = ['director', 'chase', 'bar', 'wheel', 'orbit']; // the order cycle() steps through
const BY_NAME_ONLY = ['side', 'drone']; // reachable through set(), as the address parameter needs

export function createCameras({ camera, rig, course, scenery }) {
  const shot = { position: [0, 0, 0], target: [0, 0, 0], fov: camera.fov };
  let name = 'director';
  let time = 0; // s since the current shot began

  function set(next) {
    if (!CAMERA_NAMES.includes(next) && !BY_NAME_ONLY.includes(next)) return false;
    name = next;
    time = 0;
    return true;
  }

  function cycle() {
    set(CAMERA_NAMES[(CAMERA_NAMES.indexOf(name) + 1) % CAMERA_NAMES.length]);
    return name;
  }

  // Places the camera for this frame. True tells the app that the scene moved the camera and the rig must not.
  function update(dtReal, pose, session) {
    time += dtReal;
    evaluate(name === 'director' ? directorShot(pose.sRef) : name, pose, course, camera.aspect, time, shot);
    camera.position.fromArray(shot.position);
    // a camera held by name outside its lane, and the crash view, can stand where a trunk does
    scenery.pushOut(camera.position);
    if (camera.fov !== shot.fov) {
      camera.fov = shot.fov;
      camera.updateProjectionMatrix();
    }
    camera.lookAt(shot.target[0], shot.target[1], shot.target[2]);
    camera.updateMatrixWorld();
    return true;
  }

  return {
    get name() { return name; },
    set, cycle, update,
    // The owner touched the camera: free orbit from the present pose, director paused.
    takeOver() {},
    // Back to the director at the shot for the present position.
    resume() {},
    // The wide view of a crash, whatever camera was chosen.
    crashView() {},
  };
}
