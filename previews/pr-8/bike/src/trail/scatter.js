// Owner: W6. Placeholder: no trees, no cover, no props and no colliders, in the layout of the real records.

export const RECORD = 8; // floats per tree or cover item: X, Y, Z, yaw, scale, lean, tint, priority
export const ARCHETYPES = ['maple', 'pole', 'beech', 'birch', 'conifer']; // index stored in treeKind
export const CELL = 4; // m, side of a collider grid cell

// colliders: [X, Z, r] per trunk or boulder. grid lists them by the cell that holds their centre: cell (i, j) has
// items[start[j * nx + i]] up to items[start[j * nx + i + 1]], with i = floor((X - x0) / cell) and j = floor((Z - z0) / cell).
export function buildScatter(course, { seed = course.seed } = {}) {
  const none = () => new Float32Array(0);
  return {
    seed,
    trees: none(),
    treeKind: new Uint8Array(0),
    cover: { fern: none(), sapling: none(), leafPile: none(), boulder: none(), log: none() },
    props: { sapPosts: none(), wallStones: none(), blazes: none() },
    colliders: none(),
    grid: { cell: CELL, x0: 0, z0: 0, nx: 0, nz: 0, start: new Uint32Array(1), items: new Uint32Array(0) },
  };
}

// Calls fn(X, Z, r, index) once for every collider whose centre is in a cell within reach of the point; reach has to include the collider radius.
export function eachCollider(scatter, x, z, reach, fn) {
  const { colliders, grid } = scatter;
  const i0 = Math.max(0, Math.floor((x - reach - grid.x0) / grid.cell));
  const i1 = Math.min(grid.nx - 1, Math.floor((x + reach - grid.x0) / grid.cell));
  const j0 = Math.max(0, Math.floor((z - reach - grid.z0) / grid.cell));
  const j1 = Math.min(grid.nz - 1, Math.floor((z + reach - grid.z0) / grid.cell));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const c = j * grid.nx + i;
      for (let k = grid.start[c]; k < grid.start[c + 1]; k++) {
        const o = grid.items[k] * 3;
        fn(colliders[o], colliders[o + 1], colliders[o + 2], grid.items[k]);
      }
    }
  }
}
