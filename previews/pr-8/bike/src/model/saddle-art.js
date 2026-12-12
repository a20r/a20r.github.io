// Cover artwork of the SDG Bel-Air V3 Terra Firma (Hasie Purple) as vector data, the layout
// of the texture atlas seat.js maps onto the saddle, and the canvas painter that fills it.
//
// Top view: u is the distance behind the nose tip and v the lateral offset (+v is the drive
// side), in per-mille of the saddle length and width. Drive-side wall: u as above, t runs
// from 0 at the top silhouette to 1000 at the cover rim. A region is a linear gradient along
// u, c = [u0, colour0, u1, colour1], filling the flat [u, v, ...] polygons p. Dots sit on a
// square lattice (origin o, pitch) or at listed centres, clipped to their region.

export const TERRA_FIRMA = {
  size: [260, 140], // mm, length and width the per-mille coordinates refer to
  black: '#23252b',
  yellow: '#f8e018',
  dotRadius: 3, // mm
  outline: [0,0,2,34,4,46,7,55,10,66,14,80,19,88,25,98,32,107,40,113,50,120,65,125,80,130,100,133,125,136,150,139,180,143,210,146,240,152,270,155,300,161,330,167,360,177,390,188,420,201,450,215,480,232,510,255,540,280,570,309,600,342,630,378,660,421,690,454,720,475,750,488,780,496,810,499,840,496,865,488,890,473,910,456,928,432,943,407,955,382,965,355,973,320,980,288,986,250,991,199,995,170,998,88,1000,72],
  regions: [
    {c:[469,'#4e539e',650,'#4169ae'],p:[[454,-218,466,-218,476,-210,480,-197,488,-150,488,-132,484,-80,475,-21,473,15,468,48,479,143,506,218,524,251,549,281,532,273,543,294,585,335,588,329,596,339,598,337,581,313,605,330,631,332,632,328,629,311,630,264,642,179,645,142,651,87,638,-25,591,-184,575,-226,551,-261,543,-268,531,-267,537,-275,536,-288,508,-263,461,-232,459,-222]]},
    {c:[651,'#d0dbea',893,'#c6e0ef'],p:[[649,236,650,289,653,308,657,319,661,323,673,315,685,319,696,337,707,361,727,390,734,406,745,418,795,460,816,472,837,478,861,477,883,463,894,449,891,412,892,394,886,364,869,312,859,293,831,250,817,241,806,247,800,254,793,270,790,272,753,274,742,267,700,200,695,184,692,163,683,121,673,96,671,98,665,121]]},
    {c:[596,'#4061a8',919,'#1c85c4'],p:[[575,-321,588,-321,593,-311,606,-271,621,-213,622,-189,629,-158,655,-63,676,45,676,61,686,81,695,106,699,130,701,157,706,175,715,188,740,233,754,243,771,246,782,244,792,232,800,232,814,212,819,212,827,217,866,269,876,276,903,300,915,321,920,317,921,312,917,294,895,212,884,181,851,152,834,144,821,145,804,156,791,176,784,177,776,172,755,148,742,124,719,68,694,-3,683,-47,683,-93,681,-126,676,-151,642,-281,631,-307,621,-323,614,-339,612,-351,613,-370,588,-345]],dots:{o:[652,-157.6],pitch:[29.5,52.82],c:[591,'#91a8d2',898,'#8cc2e5']}},
    {c:[779,'#1476bd',994,'#2881bb'],p:[[765,-333,766,-325,784,-298,823,-230,841,-189,849,-162,854,-151,914,-102,948,-81,955,-72,963,-54,974,-21,985,20,988,22,989,19,993,-25,996,17,998,-6,1002,-12,1002,-118,998,-120,992,-113,990,-126,982,-153,975,-181,967,-226,951,-259,877,-303,863,-312,859,-321,847,-315,825,-328,795,-336,778,-345,775,-339,767,-337]],dots:{o:[799.9,-320.8],pitch:[30.53,53.76],c:[769,'#a4c7e6',963,'#98c8e7']}},
    {c:[126,'#793e8e',436,'#4e4b9a'],p:[[116,-134,117,-131,125,-127,128,-94,135,-68,149,-55,162,-48,180,-32,196,-27,211,-28,231,-40,239,-50,245,-63,251,-68,258,-66,267,-58,289,-35,309,1,321,27,340,80,350,83,364,104,388,167,396,181,403,190,387,189,392,194,394,203,440,222,442,220,438,187,433,170,397,89,379,58,369,32,363,5,355,-58,341,-79,315,-129,309,-137,300,-142,272,-142,247,-128,242,-129,218,-105,207,-112,183,-136,192,-141,193,-150,190,-155,122,-146,117,-143]],dots:{o:[188,-54.1],pitch:[28.75,52.4],c:[130,'#b06ca8',436,'#a398c6']}},
    {c:[321,'#d4c4dc',493,'#cfd0e4'],p:[[310,-161,329,-149,357,-103,367,-71,379,-5,388,22,418,86,446,139,456,175,460,215,444,215,449,220,452,229,466,235,502,258,501,242,480,204,468,172,455,121,449,85,449,66,456,27,469,-59,471,-93,470,-124,467,-139,454,-179,439,-204,445,-208,446,-221,433,-219,418,-209,375,-190,316,-174]]},
    {c:[115,'#e0c0d7',335,'#d8cade'],p:[[113,7,114,17,128,67,139,92,152,117,172,136,167,137,166,140,167,154,173,156,178,149,182,156,198,160,201,151,206,150,200,145,201,139,217,136,241,140,274,153,268,153,264,157,250,156,264,162,268,169,345,183,344,169,335,160,319,138,295,83,275,49,246,41,230,55,216,58,173,48,133,19,117,-30,115,-25]]},
    {c:[669,'#4166ad',848,'#2a72b5'],p:[[668,-430,668,-423,687,-372,701,-315,708,-294,711,-277,724,-248,740,-226,745,-215,773,-98,801,-10,805,-6,829,-9,835,-37,852,-63,833,-71,827,-81,815,-119,799,-182,790,-206,771,-241,743,-268,724,-305,712,-357,709,-449,703,-456,697,-454,675,-438],[668,-442,669,-438,683,-455,675,-450]]},
    {c:[636,'#89a6d2',854,'#79b6df'],p:[[621,-376,622,-373,628,-374,635,-380,642,-361,655,-340,669,-300,699,-189,706,-170,709,-155,713,-105,709,-75,712,-59,735,13,751,55,769,85,779,89,793,91,812,78,857,87,858,82,844,70,835,52,803,50,790,37,782,22,742,-116,733,-142,712,-185,693,-289,679,-349,673,-376,661,-409,655,-414,660,-423,660,-437,652,-428,642,-405,630,-393]]},
    {c:[858,'#a0c9e8',976,'#78b7de'],p:[[856,82,856,88,888,112,903,160,926,248,934,268,951,301,955,302,970,234,978,182,979,166,967,137,953,113,944,90,926,74,898,66,891,77,882,83]]},
    {c:[758,'#87b4dc',905,'#8ac1e4'],p:[[757,-426,757,-420,763,-400,776,-383,787,-377,806,-375,824,-369,848,-355,875,-378,908,-421,907,-426,901,-435,885,-452,873,-463,858,-470,849,-467,793,-425,771,-423,759,-428]]},
    {c:[56,'#b86caa',133,'#bc75aa'],p:[[42,-117,43,-114,56,-116,59,-109,59,-80,62,-54,60,-16,54,41,57,65,74,101,85,114,101,127,101,133,96,135,101,139,103,146,107,147,108,142,112,140,116,149,120,141,128,140,131,149,135,150,137,144,136,138,136,130,127,123,117,110,104,84,90,36,90,-16,87,-44,78,-97,78,-118,82,-124,87,-127,87,-140,84,-142,49,-131,47,-121]]},
    {c:[17,'#8f4a96',83,'#8f4a96'],p:[[4,-61,6,-58,11,-58,17,-71,16,-39,19,-2,24,27,25,50,33,76,47,101,64,120,55,118,49,121,54,125,56,135,74,142,83,143,84,123,68,110,56,95,46,73,42,52,40,33,41,17,49,-49,49,-82,43,-107,49,-115,49,-129,38,-122,28,-111,11,-82]],dots:{o:[188,-54.1],pitch:[28.75,52.4],c:[0,'#b66fae',70,'#b66fae']}},
    {c:[862,'#1170b5',957,'#1f79bb'],p:[[858,3,871,11,909,10,913,20,919,23,952,25,959,18,947,-8,930,-32,906,-43,903,-42,901,-31,893,-30,883,-18]]},
    {c:[676,'#496fb4',782,'#4c79ba'],p:[[674,356,676,365,698,406,719,438,768,473,783,480,785,478,785,471,783,468,755,448,737,432,726,418,711,386,704,376]]},
    {c:[606,'#9cb0dc',687,'#92a8c7'],p:[[595,339,600,346,602,353,652,412,671,440,684,455,690,450,681,435,689,439,691,433,655,383,637,346,627,346,605,335,601,339,598,337]]},
    {c:[900,'#c1dbed',944,'#b1d3e9'],p:[[899,-383,899,-377,915,-357,942,-333,946,-333,933,-375,920,-405,911,-401]]},
    {c:[750,'#3f7cb5',777,'#3f7cb5'],p:[[749,-381,749,-374,751,-368,749,-357,762,-332,766,-329,769,-333,778,-336,778,-345,763,-366,754,-385,751,-388]]},
    {c:[785,'#3c669e',816,'#3c669e'],p:[[784,469,784,479,793,485,812,487,815,484]]},
    {c:[568,'#7d87b1',582,'#7d87b1'],p:[[561,-305,561,-300,565,-304,567,-303,566,-291,568,-286,575,-284,582,-289,580,-298,574,-310,580,-318,579,-331,576,-328,575,-323,573,-325,568,-320,566,-313]]},
    {c:[550,'#7078b0',569,'#7078b0'],p:[[542,-286,551,-284,568,-289,570,-297,569,-320,566,-319,549,-299,547,-292]]},
    {c:[736,'#7198bf',746,'#7198bf'],p:[[736,-418,736,-392,739,-390,744,-390,747,-398,738,-418]]},
    {c:[739,'#80a6cc',752,'#80a6cc'],p:[[738,-381,740,-374,749,-357,751,-356,753,-359,754,-372,750,-381,742,-383]]},
    {c:[737,'#3e79b5',751,'#3e79b5'],p:[[736,-393,739,-378,744,-379,750,-376,753,-380,753,-387,746,-399]]},
  ],
  // black edge band of the Kevlar panels as seen from above; gap is the v range left open at the tail
  binding: {from:630,width:2,gap:[-110,150]},
  // blades are see-through holes in units of the disc radius, x along +v and y along +u
  icon: {at:[870,8],dia:20,blades:[[-0.02,-0.9,0.06,-0.9,0.06,-0.72,0.04,0.1,0.03,0.82,-0.31,0.8,-0.63,0.65,-0.41,0.34,-0.22,-0.07,-0.085,-0.43],[0.145,-0.9,0.19,-0.9,0.22,-0.72,0.29,-0.39,0.41,-0.02,0.54,0.34,0.34,0.72,0.19,0.8,0.157,0.1,0.145,-0.63]]},
  // [u, top silhouette, cover rim], heights in mm above the rail axis with the rails level
  profile: [[0,18.9,18.0],[10,26.0,13.6],[20,29.0,12.0],[40,32.0,11.7],[80,34.6,13.6],[120,36.4,15.8],[160,37.1,16.9],[200,37.7,17.6],[250,38.5,18.4],[300,39.2,19.2],[350,40.0,19.2],[400,40.4,18.2],[450,40.8,17.1],[500,41.3,15.0],[550,41.6,12.2],[600,42.4,8.8],[650,43.3,5.4],[700,44.7,0.8],[730,45.7,0.7],[760,46.9,2.3],[800,48.9,6.0],[850,52.2,11.9],[900,55.6,18.8],[940,56.2,26.1],[970,56.0,32.9],[990,53.5,37.3],[1000,45.3,39.4]],
  side: {
    regions: [
      {c:[150,'#dbcbdc',391,'#c7c4dc'],p:[[149,3,322,3,334,71,343,148,380,635,383,700,384,909,387,961,392,983,392,997,332,995,339,983,334,929,295,335,279,287,274,254,262,215,251,216,242,200,226,205,212,293,207,285,199,286,192,275,185,234,162,46,157,17,150,12]]},
      {c:[480,'#5c66aa',662,'#4d70b2'],p:[[479,3,634,0,635,8,626,19,638,23,647,15,641,8,641,0,661,1,662,14,660,29,654,132,654,184,656,309,662,367,638,499,629,534,590,570,558,463,515,161,495,56,491,15,481,14]]},
      {c:[670,'#cfd9e5',929,'#c7dcea'],p:[[682,4,684,17,687,1,693,1,695,17,715,52,769,109,799,96,808,100,815,80,821,73,832,73,867,103,905,179,915,217,925,308,929,384,913,463,900,491,842,402,816,345,771,315,760,285,747,270,712,205,698,221,686,261,677,225,670,132,675,28,681,15]]},
      {c:[568,'#8695c5',748,'#88aed6'],p:[[668,407,684,481,694,506,710,525,733,608,740,645,748,662,715,755,704,810,685,926,661,970,648,983,645,999,641,1000,638,983,624,975,597,917,574,804,568,750,570,731,575,715,597,693,614,653,633,590,654,490]]},
      {c:[447,'#ced0df',618,'#abb4d7'],p:[[446,3,480,3,480,11,473,25,480,56,485,120,507,303,519,430,525,556,552,784,563,863,581,949,589,975,617,998,497,1000,490,969,484,905,478,255,475,173,473,125,465,60,446,20]]},
      {c:[3,'#894290',48,'#77458c'],p:[[11,3,17,1,18,15,21,0,35,0,37,9,36,31,30,15,26,44,17,41,15,50,21,209,21,350,28,645,36,829,48,965,43,1000,4,1000,1,968,3,150,1,82,11,39]]},
      {c:[225,'#8965a5',319,'#8d71ad'],p:[[256,594,263,601,280,685,301,765,306,817,314,929,320,979,320,997,278,1000,274,983,254,974,249,960,246,938,237,855,232,834,226,824,224,805,226,745,232,679,244,601]]},
      {c:[74,'#b37bb0',202,'#8f639b'],p:[[73,3,123,3,122,23,129,48,138,139,155,344,155,495,158,595,172,601,178,632,183,640,201,748,202,778,198,779,188,757,158,721,140,708,137,645,142,627,141,460,128,455,126,407,121,389,121,362,116,294,107,215,83,42,76,26]]},
      {c:[379,'#6a63a2',459,'#6469ab'],p:[[379,3,426,1,428,22,437,55,432,69,430,91,433,141,442,157,449,134,453,152,458,255,457,536,459,688,457,685,447,589,425,429,408,210,408,195,415,181,419,156,420,103,417,81,412,73,399,99,391,46,378,29],[389,979,409,982,413,995,390,1000,388,991]],dots:{at:[[438,113],[411,128],[444,311],[420,313],[407,275]],c:'#a6a1c8'}},
      {c:[36,'#93569c',98,'#895898'],p:[[41,362,45,375,53,453,75,747,98,985,98,999,84,1000,81,983,75,980,73,982,70,999,63,999,55,947,46,773,36,395,37,368],[61,3,74,0,75,7,63,25]]},
      {c:[704,'#476fad',867,'#3a72ae'],p:[[711,293,740,295,768,370,814,417,837,454,864,507,867,525,842,545,812,494,759,457,704,315,704,303]]},
      {c:[34,'#a479a6',98,'#814a96'],p:[[40,3,64,5,64,25,59,23,63,65,66,92,76,135,97,298,98,323,92,344,91,378,92,442,78,356,72,275,62,197,54,116,44,67,37,51,33,29]]},
      {c:[414,'#4a509a',463,'#444b94'],p:[[414,599,434,852,438,876,464,978,464,999,430,995,430,978,426,946,421,845,413,650]]},
    ],
    kevlar: {colour:'#18181b',p:[1000,817,985,67,973,32,962,73,928,406,910,481,868,529,831,554,789,617,752,661,726,744,699,840,673,1000,673,1000,1000,1000]},
    // emblem centre [u, t], emblem diameter and letter height in mm
    wordmark: {at:[225,494],dia:8,height:5.9},
  },
};

const A = TERRA_FIRMA;
const [LEN, WID] = A.size;

// Atlas layout in pixels. `top` is the top view with u along the length and v across, as
// fractions of length and width; v runs past the non-drive outline into a margin that holds
// that wall unrolled. `wall` is the drive-side wall as seen from that side, split at mid
// length into two strips so the wordmark gets twice the texels.
export const ATLAS = {
  w: 2048,
  h: 2048,
  top: { x: 0, y: 0, w: 2048, h: 1340, v0: -0.7, v1: 0.514 },
  wall: [{ x: 0, y: 1346, w: 2048, h: 348, u0: 0, u1: 0.5 }, { x: 0, y: 1700, w: 2048, h: 348, u0: 0.5, u1: 1 }],
};

// Texture coordinates of a top-view point, and of a point on strip k of the drive-side wall.
export const topUV = (u, v) => {
  const r = ATLAS.top;
  return [(r.x + u * r.w) / ATLAS.w, 1 - (r.y + ((v - r.v0) / (r.v1 - r.v0)) * r.h) / ATLAS.h];
};
export const wallUV = (u, t, k) => {
  const r = ATLAS.wall[k];
  return [(r.x + (1 - (u - r.u0) / (r.u1 - r.u0)) * r.w) / ATLAS.w, 1 - (r.y + t * r.h) / ATLAS.h];
};

// The product images do not show the non-drive wall. Each region that runs off that outline is
// continued down the unrolled wall, drifting toward the nose as the bands of the print do there.
const WALL_DRIFT = 0.6; // mm toward the nose per mm down the wall
const WALL_REACH = 60; // mm of wall painted below the outline
const WALL_EDGE = 9; // a traced vertex this close inside the outline (per-mille of width) counts as on it

const halfWidth = (u) => {
  const o = A.outline;
  if (u <= 0) return 0;
  let i = 0;
  while (i < o.length - 4 && o[i + 2] < u) i += 2;
  return o[i + 1] + Math.min(1, (u - o[i]) / (o[i + 2] - o[i])) * (o[i + 3] - o[i + 1]);
};

function downWall(p) {
  const n = p.length / 2;
  const off = (i) => {
    const k = ((i % n) + n) % n;
    return p[2 * k + 1] + halfWidth(p[2 * k]) <= WALL_EDGE;
  };
  const q = [];
  for (let i = 0; i < n; i++) {
    const u = p[2 * i];
    const v = p[2 * i + 1];
    if (!off(i)) {
      q.push(u, v);
      continue;
    }
    if (!off(i - 1)) q.push(u, v);
    const u1 = u - ((WALL_DRIFT * WALL_REACH) / LEN) * 1000;
    q.push(u1, -halfWidth(u1) - (WALL_REACH / WID) * 1000);
    if (!off(i + 1)) q.push(u, v);
  }
  return q;
}

// The stage renders through the ACES filmic curve of three.js, which bleaches bright tints.
// The data above holds the colours of the product photos; ink() returns the albedo that comes
// back out of that curve as the same colour under the stage's key light.
const KEY_LIGHT = 2.0; // light on the sunlit cover, in units where a white card returns 1
const UN_OUT = [0.64304, 0.31119, 0.04578, 0.05927, 0.93144, 0.00929, 0.00596, 0.06393, 0.93012];
const UN_IN = [1.76474, -0.67578, -0.08896, -0.14703, 1.16025, -0.01322, -0.03634, -0.16244, 1.19877];
const mul3 = (m, v) => [0, 3, 6].map((i) => m[i] * v[0] + m[i + 1] * v[1] + m[i + 2] * v[2]);
const inks = new Map();
function ink(hex) {
  if (!inks.has(hex)) {
    const lin = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    // the curve is y = (x (x + 0.0245786) - 0.000090537) / (x (0.983729 x + 0.432951) + 0.238081)
    const pre = mul3(UN_OUT, lin).map((y0) => {
      const y = Math.min(Math.max(y0, 0), 0.99);
      const a = 1 - 0.983729 * y;
      const b = 0.0245786 - 0.432951 * y;
      const k = -0.000090537 - 0.238081 * y;
      return (-b + Math.sqrt(b * b - 4 * a * k)) / (2 * a);
    });
    const rgb = mul3(UN_IN, pre).map((x) => {
      const v = Math.min(Math.max((x * 0.6) / KEY_LIGHT, 0), 1);
      return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
    });
    inks.set(hex, `rgb(${rgb.join(',')})`);
  }
  return inks.get(hex);
}

const trace = (c, flat, X, Y) => {
  c.moveTo(X(flat[0]), Y(flat[1]));
  for (let i = 2; i < flat.length; i += 2) c.lineTo(X(flat[i]), Y(flat[i + 1]));
  c.closePath();
};

const ramp = (c, [u0, c0, u1, c1], X) => {
  const g = c.createLinearGradient(X(u0), 0, X(u1), 0);
  g.addColorStop(0, ink(c0));
  g.addColorStop(1, ink(c1));
  return g;
};

// Fills each region, then its dots through the region's own clip. `dot(c, u, w)` adds one dot
// to the path; `box` is the [u0, w0, u1, w1] range worth covering with lattice dots.
function paintRegions(c, regions, X, Y, dot, box) {
  for (const r of regions) {
    c.beginPath();
    for (const p of r.p) trace(c, p, X, Y);
    c.fillStyle = ramp(c, r.c, X);
    c.fill();
    const d = r.dots;
    if (!d) continue;
    c.save();
    c.clip();
    c.fillStyle = typeof d.c === 'string' ? ink(d.c) : ramp(c, d.c, X);
    c.beginPath();
    if (d.at) {
      for (const [u, w] of d.at) dot(c, u, w);
    } else {
      const lo = [Infinity, Infinity];
      const hi = [-Infinity, -Infinity];
      for (const p of r.p) {
        for (let i = 0; i < p.length; i++) {
          lo[i % 2] = Math.min(lo[i % 2], p[i]);
          hi[i % 2] = Math.max(hi[i % 2], p[i]);
        }
      }
      const n = (k, v) => Math.round((Math.min(box[k + 2], Math.max(box[k], v)) - d.o[k]) / d.pitch[k]);
      for (let i = n(0, lo[0]) - 1; i <= n(0, hi[0]) + 1; i++) {
        for (let j = n(1, lo[1]) - 1; j <= n(1, hi[1]) + 1; j++) dot(c, d.o[0] + i * d.pitch[0], d.o[1] + j * d.pitch[1]);
      }
    }
    c.fill();
    c.restore();
  }
}

// SDG emblem: a disc with the two blades left open. `at(x, y)` maps blade units to pixels.
function emblem(c, cx, cy, rx, ry, at, colour = ink(A.yellow)) {
  c.beginPath();
  c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  for (const b of A.icon.blades) {
    for (let i = 0; i < b.length; i += 2) {
      const [x, y] = at(b[i], b[i + 1]);
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    }
    c.closePath();
  }
  c.fillStyle = colour;
  c.fill('evenodd');
}

// S D G as one path of heavy strokes with cap height h: x runs right from x0, y down, centred
// on y = 0. The caller sets the forward lean and strokes it with `wordStroke(h)`.
const LEAN = 0.364; // 20 degrees
const wordStroke = (h) => 0.262 * h;
function wordPath(c, x0, h) {
  const sw = wordStroke(h);
  const e = sw / 2;
  const y0 = (h - sw) / 2;
  const r = 0.11 * h;
  let x = x0;
  let x1 = x + 1.34 * h;
  c.moveTo(x1, -y0);
  c.arcTo(x + e, -y0, x + e, 0, r);
  c.arcTo(x + e, 0, x1 - e, 0, 0.6 * r);
  c.arcTo(x1 - e, 0, x1 - e, y0, 0.6 * r);
  c.arcTo(x1 - e, y0, x, y0, r);
  c.lineTo(x, y0);
  x = x1 + 0.21 * h;
  x1 = x + 1.49 * h;
  c.moveTo(x + e, -y0);
  c.lineTo(x1 - 0.37 * h, -y0);
  c.quadraticCurveTo(x1 - e, -y0, x1 - e, -y0 + 0.24 * h);
  c.lineTo(x1 - e, y0 - 0.24 * h);
  c.quadraticCurveTo(x1 - e, y0, x1 - 0.37 * h, y0);
  c.lineTo(x + e, y0);
  c.closePath();
  x = x1 + 0.21 * h;
  x1 = x + 1.42 * h;
  c.moveTo(x1, -y0);
  c.arcTo(x + e, -y0, x + e, y0, r);
  c.arcTo(x + e, y0, x1 - e, y0, 0.6 * r);
  c.arcTo(x1 - e, y0, x1 - e, 0.12 * h, 0.6 * r);
  c.lineTo(x1 - e, 0.12 * h);
  c.lineTo(x + 0.63 * h, 0.12 * h);
  return x1;
}

function paintTop(c, r) {
  const X = (u) => r.x + (u / 1000) * r.w;
  const Y = (v) => r.y + ((v / 1000 - r.v0) / (r.v1 - r.v0)) * r.h;
  const mmX = r.w / LEN;
  const mmY = r.h / ((r.v1 - r.v0) * WID);
  const rad = A.dotRadius;
  const regions = A.regions.map((g) => ({ ...g, p: g.p.map(downWall) }));
  paintRegions(c, regions, X, Y, (g, u, v) => {
    g.moveTo(X(u) + rad * mmX, Y(v));
    g.ellipse(X(u), Y(v), rad * mmX, rad * mmY, 0, 0, Math.PI * 2);
  }, [0, r.v0 * 1000, 1000, r.v1 * 1000]);

  // binding: a stroke centred on the outline, kept to the rear and off the tail centre
  const b = A.binding;
  c.save();
  c.beginPath();
  c.rect(X(b.from), r.y, X(900) - X(b.from), r.h);
  c.rect(X(900), r.y, X(1000) - X(900), Y(b.gap[0]) - r.y);
  c.rect(X(900), Y(b.gap[1]), X(1000) - X(900), r.y + r.h - Y(b.gap[1]));
  c.clip();
  c.beginPath();
  const o = A.outline;
  c.moveTo(X(o[0]), Y(o[1]));
  for (let i = 2; i < o.length; i += 2) c.lineTo(X(o[i]), Y(o[i + 1]));
  for (let i = o.length - 2; i >= 0; i -= 2) c.lineTo(X(o[i]), Y(-o[i + 1]));
  c.closePath();
  c.strokeStyle = ink(A.black);
  c.lineWidth = 2 * b.width * mmX;
  c.stroke();
  c.restore();

  const k = A.icon;
  const rx = (k.dia / 2) * mmX;
  const ry = (k.dia / 2) * mmY;
  emblem(c, X(k.at[0]), Y(k.at[1]), rx, ry, (x, y) => [X(k.at[0]) + y * rx, Y(k.at[1]) + x * ry]);
}

// The wall is drawn as it looks from the drive side: nose to the right, rim at the bottom.
function paintWall(c, r) {
  const X = (u) => r.x + (1 - (u / 1000 - r.u0) / (r.u1 - r.u0)) * r.w;
  const Y = (t) => r.y + (t / 1000) * r.h;
  const mmX = r.w / ((r.u1 - r.u0) * LEN);
  // wall height in mm at station u, which sets the vertical scale there
  const wall = (u) => {
    const p = A.profile;
    let i = 0;
    while (i < p.length - 2 && p[i + 1][0] < u) i++;
    const f = Math.min(1, Math.max(0, (u - p[i][0]) / (p[i + 1][0] - p[i][0])));
    return p[i][1] - p[i][2] + f * (p[i + 1][1] - p[i + 1][2] - p[i][1] + p[i][2]);
  };
  const rad = A.dotRadius;
  paintRegions(c, A.side.regions, X, Y, (g, u, t) => {
    const ry = (rad / wall(u)) * r.h;
    g.moveTo(X(u) + rad * mmX, Y(t));
    g.ellipse(X(u), Y(t), rad * mmX, ry, 0, 0, Math.PI * 2);
  }, [0, 0, 1000, 1000]);
  c.beginPath();
  trace(c, A.side.kevlar.p, X, Y);
  c.fillStyle = ink(A.side.kevlar.colour);
  c.fill();

  // Wordmark: emblem, then S D G reading toward the nose, leaning 20 degrees forward.
  const w = A.side.wordmark;
  const cx = X(w.at[0]);
  const cy = Y(w.at[1]);
  const mmY = r.h / wall(w.at[0]);
  const er = w.dia / 2;
  emblem(c, cx, cy, er * mmX, er * mmY, (x, y) => [cx + x * er * mmX, cy + y * er * mmY]);
  c.save();
  c.transform(mmX, 0, -LEAN * mmX, mmY, cx, cy);
  c.lineWidth = wordStroke(w.height);
  c.strokeStyle = ink(A.yellow);
  c.beginPath();
  wordPath(c, er + 1.6, w.height);
  c.stroke();
  c.restore();
}

// The moulded marks under the saddle in one flat colour: the emblem of radius er at (ex, ey)
// and, on the same line, the wordmark of cap height h starting at wx.
export function paintMark(c, ex, ey, er, wx, h, colour) {
  emblem(c, ex, ey, er, er, (x, y) => [ex + x * er, ey + y * er], colour);
  c.save();
  c.transform(1, 0, -LEAN, 1, wx, ey);
  c.lineWidth = wordStroke(h);
  c.strokeStyle = colour;
  c.beginPath();
  wordPath(c, 0, h);
  c.stroke();
  c.restore();
}

// Paints the whole atlas into a 2D context of ATLAS.w by ATLAS.h pixels.
export function paintCover(c) {
  c.fillStyle = ink(A.black);
  c.fillRect(0, 0, ATLAS.w, ATLAS.h);
  for (const [paint, r] of [[paintTop, ATLAS.top], [paintWall, ATLAS.wall[0]], [paintWall, ATLAS.wall[1]]]) {
    c.save();
    c.beginPath();
    c.rect(r.x, r.y, r.w, r.h);
    c.clip();
    paint(c, r);
    c.restore();
  }
}
