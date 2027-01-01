// Owner: fiona strands. Fiona dressed: the strands of her coat on the figure of figure.js, and with a fitted head (strand-head.js) its strands, the skin
// under them and the eyes, the nose and the mouth of expression.js in place of the modelled head.

import { createBreeze } from './fur.js';
import { expressionSteps } from './expression.js';
import { jawOf, smileOf } from './face.js';
import { growSteps, neckSteps } from './strand-coat.js';
import { HEAD, bySize, castOutline, headSkin, mergeSteps, skinSteps } from './strand-head.js';
import { STRANDS, strandSteps } from './strands.js';

// The steps of one part as a share of the whole, from a to b: the progress never falls, whatever the part says of itself.
function* within(a, b, steps) {
  let done = 0;
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
    done = Math.max(done, Math.min(1, r.value || 0));
    yield a + (b - a) * done;
  }
}

// In steps, yielding 0 to 1. figure: figureSteps, not drawn yet; head: what loadHead of strand-head.js resolved with; without it the modelled head
// stays and grows hair like the rest of her; rooms: other numbers of strands than the tier's, [head, body]; size: m of the scene in one metre of hers.
export function* dressSteps({ figure, tier = 'desktop', head = null, rooms = null, seed = 1, size = 1 }) {
  const { skeleton } = figure.source;
  const breeze = createBreeze(skeleton, size);
  const [most, grown] = rooms || [STRANDS.head[tier], STRANDS.coat[tier]];
  const room = [head ? Math.min(most, head.file.count) : 0, grown];
  const strands = yield* within(0, 0.02, strandSteps({ figure, tier, size, rooms: room, motion: { ...breeze.uniforms, uDogAtlas: figure.atlas.uniform, uDogFlesh: figure.flesh } }));
  const jaw = skeleton.index.jaw * 4 + 2;
  let skin = null;
  let skull = null; // the mesh of the fitted skin
  let look = null; // her eyes, nose and mouth
  let made = false;

  // The parts of her face that a pose (skeleton.js createPose) moves; after figure.setPose. h, at, what: as for expression.js.
  function pose(out, h = 0, at = null, what = null) {
    const asked = Math.max(0, -2 * Math.asin(Math.min(1, Math.max(-1, out.q[jaw]))));
    // the modelled head, which stands in for the fitted one, opens its jaw as the pose has it
    const asks = skin ? jawOf(asked) : asked;
    const open = look ? look.jaw(asks, h) : asks; // it shuts no faster than her tongue gets in
    if (open !== asked) figure.bones[skeleton.index.jaw].quaternion.set(0, 0, Math.sin(-0.5 * open), Math.cos(0.5 * open));
    const smile = smileOf(open);
    strands.uniforms.uMouth.value = smile;
    if (skull) skull.userData.smile(smile);
    if (look) look.pose(out, open, h, at, what);
  }

  // The picture of her coat over the front of her head (pelt.js) on all that wears it: its texture, or null to take it off.
  function wear(texture) {
    strands.wear(texture);
  }

  function release() {
    strands.release();
    if (skull) skull.geometry.dispose();
    if (look) look.release();
  }

  function dispose() {
    release();
    strands.dispose();
    if (look) look.dispose();
    if (skull && skull.parent) skull.parent.remove(skull);
  }

  try {
    let neck = null;
    if (head) {
      const { file, meta } = head;
      skin = yield* within(0.02, 0.1, skinSteps(file, meta, skeleton, tier));
      neck = yield* within(0.1, 0.25, neckSteps(figure, skin));
      yield* within(0.25, 0.4, strands.takeHead(file, meta));
      skull = headSkin(figure, skin);
      figure.group.add(skull);
      // the jaw's share tells the lips apart, in steps fine enough that none close
      yield* within(0.4, 0.41, mergeSteps(skull.geometry, HEAD.merged.skin * HEAD.unit, ['skinWeight', 1, 6], HEAD.at));
      bySize(skull, figure.bones[skeleton.index.head]);
      look = yield* within(0.41, 0.45, expressionSteps({ file, meta, figure, strands, seed }));
    }
    yield* within(0.45, 0.96, strands.takeCoat((put) => growSteps({ figure, neck, room: strands.pool.coat.room, seed, put })));
    yield* within(0.96, 1, strands.warm());
    if (neck) figure.wearHead(neck);
    // the hair painted on her skin lies under real strands now
    figure.atlas.calm.value = 1;
    made = true;
  } finally {
    // given up half way: what was made goes back
    if (!made) dispose();
  }

  return {
    strands, breeze, skin, skull, look, eyes: look ? look.eyes : null, pose, wear, release, dispose,
    materials: [strands.material, ...(look ? look.materials : [])],
    // an outline of shape.js, to cast her shadow with the head she wears
    outlined: (shape) => (skin ? castOutline(shape, skin) : shape),
    // the draw calls besides the figure's own
    calls: 1 + (skull ? 1 : 0) + (look ? look.calls : 0),
  };
}
