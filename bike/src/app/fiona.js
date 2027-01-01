// Owner: studio dog. Fiona's switch, one for the studio and the trail, and what the studio's frame loop and interface reach of her.
// Nothing of hers is loaded here: her module, the dog's own and her coat are fetched when she is first shown in the studio.

export const FIONA_SHOWN = false; // the one default for both scenes: hidden for now; the switch, the key F and fiona=1 show her
export const PACES = ['rest', 'walk', 'trot', 'gallop']; // as studio-pace.js has them
const FRAMED = 0.26; // m of her own round the point between her eyes that the view centred on her opens with

// stage, rig: the app's. emit(event, data): the app's; 'fiona' is sent whenever anything below changes. asked: true or false from the address,
// null without the parameter. tier: a tier name from the address, or null. toBike(): the app puts the orbit's centre back on the bike.
// quiet(): the frames around now are no measure of the device's speed. load: the module with createStudioDog, for a test.
export function createFiona({ stage, rig, emit = () => {}, asked = null, tier = null, toBike = () => {}, quiet = () => {}, load = () => import('./studio-dog.js') }) {
  let shown = asked === null ? FIONA_SHOWN : !!asked;
  let status = 'hidden'; // in the studio: 'hidden' | 'coming' | 'shown' | 'failed'
  let progress = 0;
  let here = true; // the studio is the scene that stands
  let dog = null; // studio-dog.js, once she has been built here
  let building = null; // the build under way: { cancelled }
  let pace = PACES[0];
  let look = 'bike';

  const tell = () => emit('fiona', fiona);

  function build() {
    const job = { cancelled: false };
    building = job;
    progress = 0;
    load().then((module) => module.createStudioDog({
      stage, tier, job,
      onProgress(value) {
        // her building takes time between frames: the quality ladder is not to step down for it
        quiet();
        if (building !== job || value === progress) return;
        progress = value;
        tell();
      },
    })).then((made) => {
      quiet();
      if (building === job) building = null;
      if (!made) return;
      // given up while the last of her was made
      if (job.cancelled) {
        made.dispose();
        return;
      }
      dog = made;
      dog.setPace(pace);
      settle();
    }, (error) => {
      if (building === job) building = null;
      if (job.cancelled) return;
      // told of once; the switch goes back, and the next press tries again
      console.error(error);
      shown = false;
      status = 'failed';
      tell();
    });
  }

  // What stands in the studio follows the switch.
  function settle() {
    if (!here) return;
    if (shown && !dog && !building) build();
    if (dog) dog.show(shown);
    const next = !shown ? 'hidden' : dog ? 'shown' : 'coming';
    if (!shown && look === 'fiona') {
      look = 'bike';
      toBike();
    }
    status = next;
    tell();
  }

  const fiona = {
    // the switch, shared with the trail: whether she is wanted
    get shown() { return shown; },
    set shown(on) { shown = !!on; },
    // 'hidden' | 'coming' (she is being built) | 'shown' | 'failed' (she could not be built), in the studio
    get status() { return status; },
    // 0 to 1 while she is coming
    get progress() { return progress; },
    get pace() { return pace; },
    // what the orbit centres on: 'bike' | 'fiona'
    get look() { return look; },
    // for tools and tests: studio-dog.js while she stands in the studio
    get dog() { return dog; },
    // Shows or hides her; in the studio she is built on the first show. Returns what is wanted.
    show(on) {
      shown = !!on;
      settle();
      return shown;
    },
    // 'rest' | 'walk' | 'trot' | 'gallop': she moves on the spot. Returns the pace in force.
    setPace(name) {
      if (PACES.includes(name)) pace = name;
      if (dog) dog.setPace(pace);
      tell();
      return pace;
    },
    // 'fiona' centres the orbit on her face, close enough to see it; 'bike' gives the view back to the bike. Returns what the orbit centres on.
    lookAt(what) {
      const next = what === 'fiona' && dog && status === 'shown' ? 'fiona' : 'bike';
      if (next !== look) {
        look = next;
        if (look === 'fiona') {
          rig.retarget();
          rig.frame(FRAMED * dog.size);
        } else toBike();
        tell();
      }
      return look;
    },
    // The app chose a view of the bike itself.
    bikeTaken() {
      if (look === 'bike') return;
      look = 'bike';
      tell();
    },
    // The point the orbit follows while it is centred on her, into `out` (a Vector3); false while it is the bike's.
    subject(out) {
      if (look !== 'fiona' || !dog) return false;
      out.copy(dog.point);
      return true;
    },
    // One frame of the studio. dt: s of the simulation.
    present(dt) {
      if (dog && shown) dog.update(dt, stage.camera);
    },
    // The studio is left for another scene: everything of hers goes, also a build under way. She is built again when the studio is back.
    leave() {
      here = false;
      if (building) building.cancelled = true;
      building = null;
      if (dog) dog.dispose();
      dog = null;
      look = 'bike';
      status = 'hidden';
      progress = 0;
      tell();
    },
    enter() {
      here = true;
      settle();
    },
    // The WebGL context went, and came back.
    lost() {
      if (dog) dog.release();
    },
    restored() {
      if (dog) dog.restored();
    },
  };
  return fiona;
}
