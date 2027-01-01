// The texture layout of her coat: one atlas for the whole dog, the chart every piece of her surface lies in, and the plain function
// from a point of the rest pose to its place in the atlas. The same function is kept as GLSL text (atlasGlsl) for a shader that
// wants the place of a fragment. The figure and the fur read their texture coordinates from here, and so does the bake.
import { AXIS, coatAt } from './shape.js';
import { restWorld, HEAD_SCALE } from './skeleton.js';

export const ATLAS = {
  base: 1024, // the size that the layout's texel numbers are written in
  size: { desktop: 1024, phone: 1024, low: 512 },
  pad: 8, // clear texels between two charts at the base size: four mip levels down they still do not mix
  none: [4 / 1024, 4 / 1024], // a surface with no chart samples the middle of a block that the bake leaves transparent
  cardLod: 3, // the level the skin under the strands reads at on the base size, one less on the half size: the mean of a patch as wide as the padding
  file: (size) => `coat-${size}.webp`, // the image beside the dog modules, baked from reference photographs of the dog
};

// Charts by index. A twin on her left uses the map of its right twin, mirrored.
export const CHARTS = ['face', 'jaw', 'nape', 'nose', 'eyeR', 'eyeL', 'earOutR', 'earOutL', 'earInR', 'earInL', 'back', 'chest', 'belly', 'legFR', 'legFL', 'legHR', 'legHL', 'tail'];
const MAP_OF = ['face', 'jaw', 'nape', 'nose', 'eye', 'eye', 'earOut', 'earOut', 'earIn', 'earIn', 'back', 'chest', 'belly', 'legF', 'legF', 'legH', 'legH', 'tail'];
const MIRROR = [0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0];
const C = Object.fromEntries(CHARTS.map((n, i) => [n, i]));
export const CHART = C;

// Pre-coordinates of each map: 'head' is the head's own frame, 'body' the model frame, 'leg' and 'tail' wind about a centre line.
// sym: the map is its own mirror image (u odd and v even in the first pre-coordinate).
// <generated: the fitted maps of the charts and their places in the atlas, from the layout fit that goes with the bake; do not edit by hand>
// A map: sym, deg, density in texels per millimetre at the base size, box (the chart's extent in its own plane, metres), range (its
// local scale from the 2nd to the 98th percentile of area, times density for texels per millimetre), u and v (the polynomial).
export const MAPS = {
  face: { sym: true, deg: 10, density: 4.0523, box: [-0.08473451, -0.04191826, 0.08473451, 0.08699316], range: [0.6446475, 1.139568], u: [0.2044421, -0.05171185, 1.219693, -3.965234, 5.693638, -5.639323, 5.5355, -4.704309, 2.41183, -0.5208886, -0.162309, 0.6230119, -4.317752, 10.6873, -15.99424, 20.91074, -21.33377, 12.67352, -3.178111, 0.8890718, -2.117097, 0.9378587, -2.264421, 13.0333, -21.44873, 16.07699, -5.102712, -1.552547, 0.1426444, 9.90113, -15.22497, 11.89647, -8.302828, 2.225467, -2.661852, 8.975914, -13.32556, 15.23828, -21.05297, 9.379024, 5.874982, -10.4261, -4.492697, 6.599274, -0.3822058, 2.476776, -11.65535, 28.25052, -13.21539, -8.790196, 27.59374, -18.12797, 2.088535, -13.02492, 1.711993, -0.8726931, -0.00607089, -10.67255, 23.21795, -14.14389, 0.7725551, 1.528599, -0.4700753, -0.9496704, -5.65146, 31.44973, -47.82123, 22.06838, -2.860314, 0.5427056, -6.765526, 9.331715, 4.588516, -1.223583, -4.389761, -10.75561, 16.49766, 3.12938, -42.6755, 23.11788, -24.70921, 6.394804, -11.31281, -33.27462, 6.597297, -25.62163, -18.12513, 72.7286, -0.4041655, 38.13759, 15.8685, 7.229193, 13.80856, 7.399435, 3.958785, -30.85215, 8.083879, 15.17552, 19.15653, -9.551228, 16.23896, 45.38379, 11.4205, -9.457719, 38.44066, 13.0385, -52.41919, 13.46232, -24.34191, 21.88317, -46.93973, -6.16685, -28.67517, -107.2976, 61.43443, -92.60566, -68.87153, -24.8374, -175.5844, 2.231436, 28.23289, 55.9838, 39.82253, 216.2557, 103.4307], v: [1.543781e-08, 0.09858594, 0.07300454, -0.6598225, -0.3267132, 3.808794, -5.79223, 3.15823, 0.2728447, -0.823052, 0.1867074, 0.1813357, -0.3643923, -0.5222818, 0.9580882, 3.875129, -9.974738, 6.964153, 1.945638, -4.536803, 1.531085, -0.2872754, -0.5050312, 0.3064724, 3.250559, -1.52019, -9.855314, 19.76366, -16.00613, 4.849472, -0.440502, 2.072355, 4.312892, -5.372835, -19.06117, 37.54476, -26.84296, 7.782458, 2.303641, 1.455531, -6.231495, -9.299589, 16.36481, -5.510384, 0.578389, -0.9008426, -6.844829, -5.005314, 8.419525, 21.86409, -17.77709, -6.254353, 2.147193, 9.527296, 16.11335, -19.03904, 7.500831, 7.950519, -1.437166, -11.42708, 4.344043, -10.49775, -0.3596241, -11.30221, 4.541595, 4.902194, 0.2872459, -1.684083, -1.891503, 6.674097, 3.050994, -18.32957, 19.27751, -6.385983, -0.748672, -1.679561, 4.263462, 3.766373, -7.34935, -14.7299, 39.58952, -29.58081, 5.59408, 4.194967, 7.372732, -1.161444, -11.30765, -0.221945, -10.02383, 7.382715, 3.255021, -17.82013, -17.07201, 4.697172, 14.78888, -0.4346979, -19.75367, -17.75487, 21.97964, 9.066296, 20.55026, 13.0221, 34.59747, 10.05301, 9.953788, 18.93836, 7.596255, -15.64085, -31.35254, -17.56902, 13.00932, -0.4121675, 7.036104, 19.01726, -18.27138, -7.348315, 7.156956, -10.88166, 7.121615, -16.05349, -3.628751, 22.70684, -10.75966, -47.66432, -23.48712, -25.14396, -26.90557, -15.09784, -10.48895, 0.2436508, 47.69379, -2.165114, 17.17872, 53.05259, 39.81273, 29.06545, -50.56145, -45.50408, 17.11231, -2.948859, -5.759053, -54.97766, -5.670143, -21.11575, -7.985275, 24.90171, -25.99845, -42.22773, 49.08152, 19.51781, 60.46969, -19.5508, -48.84916, -19.09802, 13.8627, -11.15268, 24.05707, -7.683298, -34.43614, -32.30748, -15.97629] },
  jaw: { sym: true, deg: 8, density: 1.842, box: [-0.0748296, -0.05474672, 0.0748296, 0.04049962], range: [0.5845041, 1.21892], u: [0.1177898, 0.08817623, -0.08164119, 0.2490675, -0.06200173, -1.359416, 0.1606539, 1.580585, -0.13179, -0.2877889, 1.722417, -1.011478, -5.718469, 1.891037, 4.810876, 0.2270036, 0.6923996, 2.667187, -7.517391, 0.5138478, 8.563574, 0.3753012, -0.4212653, -18.57497, 11.1441, 25.72583, -0.4908153, -7.854669, -6.801699, 34.97782, -1.346633, -0.3460819, 50.74411, 1.442732, 20.49545, -0.08553104, -0.08586201, -1.957373, 0.1507797, 4.69088, -0.5132806, -3.051735, 0.5735636, 4.521161, 0.5161945, 10.72824, 22.33852, -1.456247, 1.69368, 4.229795, 18.22943, -2.089228, 1.014269, 55.1268, -0.3880124, 9.539225, 3.693472, 0.15029, 11.52671, 0.5508678, -13.30835, -1.705636, -11.81877, -18.25477, 2.555626, -10.48488, 1.651033, -0.02864034, -19.47659, 2.437683], v: [-5.180765e-09, 0.02914003, 0.07544791, 0.09013533, -0.5092055, -0.1877706, 1.16395, 0.08851226, -0.9214899, -0.07763604, -0.07053086, 0.1409241, -0.283795, 0.8991814, 1.432577, -1.875348, -1.710433, -0.0972077, -0.3327221, 1.222959, -0.7355649, 4.359761, 1.753103, -10.97344, 0.2637664, 0.8559395, -10.31425, 13.90554, 19.89922, -39.37218, 0.3599191, -0.3837477, 4.012924, 15.90403, -55.09915, -1.221394, 0.1737618, 32.3789, -56.07073, 0.6189716, -0.3877032, -31.14991, -1.128191, 0.5375307, 1.87618, -0.1240588, -0.3954033, -2.513855, 2.748372, 12.64966, -4.868754, -17.22856, 0.3038266, 0.2143477, 5.733846, 15.84681, -11.19069, -17.10365, 1.347654, 3.49699, -7.777812, 13.19577, 13.67719, -3.512171, -13.70843, 44.62389, 15.3809, -8.343987, 9.221823, 49.52408, 15.3457, 27.58929, 1.402153, 0.3139959, 2.498935, 19.43712, -7.838264, -29.84459, -0.7292565, 7.950026, -18.99709, -38.72905, -3.388035, -5.982046, 26.48205, 7.206448, 35.89161, 36.9602, -0.8788691, -5.481372, -39.14998, -0.6171469, -25.29651, -3.811608, 1.297353] },
  nape: { sym: true, deg: 6, density: 1.1973, box: [-0.1007296, -0.07773684, 0.1007296, 0.04287981], range: [0.8721373, 1.167105], u: [0.2068181, 0.1394586, -0.1095841, -0.2261274, 0.2466208, -0.05506381, -0.2756299, -0.1444583, 0.3297812, -0.1501101, 0.05992879, 0.1917846, -0.3070625, 0.1286909, 0.1253043, 0.0637416, 0.4293478, -0.2292902, -0.1634203, 0.3541509, -0.05832001, 0.1812646, -3.244508, 1.706423, 0.5099902, 2.762623, 1.425276, -0.0294078, -2.801154, 3.314243, -2.106703, -2.604064, 14.79246, -13.7671], v: [-5.215125e-09, -0.006023352, -0.04704296, 0.1359916, -0.1779999, 0.09984355, -0.01894571, 0.1047309, -0.099938, 0.09257729, 0.02182708, -0.08494244, 0.02479011, 0.00283627, -0.04708816, 0.1163188, -0.2144946, 0.08503551, -0.1316426, 0.2542126, -0.09227902, -0.105477, -0.07716987, 0.1108066, -0.03378825, 0.1279203, -0.07834722, 0.09142105, 0.192949, -0.1968088, 0.3950691, 0.1029733, -0.2312141, -0.1385766, -0.253846, 0.1509832, -0.1445004, 0.01838227, 0.2243386, 0.1720026, 0.3031585, -0.1099617, 0.2634135, -1.073491, 3.369946, -5.658977, -0.1924661, 5.306569, -0.406323, 1.105824] },
  nose: { sym: true, deg: 5, density: 5.5259, box: [-0.01850513, -0.4359555, 0.01850513, -0.4050752], range: [0.4351842, 1.305038], u: [-7.478914, -0.9025801, -7.044106, -29.9907, -3.528347, 33.77341, 13.55207, 12.25557, 39.25128, -55.18933, -29.20539, -5.452614, 39.45899, 16.77467, -10.53218, 21.33426, -34.31337, 15.51059, -57.55953, 41.9753, 37.4695, 2.545879], v: [-1.03851e-07, 4.235675, 33.80405, 22.70754, -17.43273, 26.50269, -2.969348, -26.0839, -108.0766, -66.50974, 23.70539, 5.571138, 56.38872, 114.9482, 45.95764, -2.324967, -52.47385, -40.68639, -2.366825, 17.90519, 1.678302, 55.38059, -59.24055, 24.50541, 12.44326, -193.5113, 143.0373, -26.16589, 224.4238, -86.10514, -86.48006, -0.5884648, 7.069417, 1.405694] },
  eye: { sym: false, deg: 4, density: 4.6049, box: [0.2663983, 0.006333217, 0.2924543, 0.02755949], range: [0.5009933, 1.228647], u: [9.835763e-08, 0.301799, -3.196793, 2.601893, 0.2160961, -1.930932, 1.115096, -0.09166624, -0.3934093, 19.09584, -7.467848, 14.4046, -53.07983, 10.52021, 51.17245, 4.249071, -2.019996, 15.14217, -6.718924, -5.286997, 1.237104, -14.03917, -20.3686, -0.1978102, 35.13081, -16.71311, 2.927887, -14.18452, 27.87271, 0.528677, -1.154611, 26.4365, -1.4003, -26.8043, -14.68558], v: [-1.144917e-07, -3.252472, 0.5615493, -12.08329, 4.101736, 1.166267, 22.58866, 2.505819, 24.28588, -7.218675, -58.43379, -5.881919, 17.18245, 53.75126, -14.82423, 0.2647962, 15.65667, 1.925781, 15.93831, -6.692917, -67.10723, -13.34999, 24.21267, 76.87101, -25.2995, -0.9256288, -26.79333, -3.448088, 12.38199, 54.67067, -20.3509, 1.308957, 15.30682, -7.524646, -0.6455598] },
  earOut: { sym: false, deg: 4, density: 1.5657, box: [-0.1130131, 0.1109629, -0.03478078, 0.2275023], range: [0.8303141, 1.154371], u: [7.634983e-08, 0.002346494, -0.006227244, -0.005759257, 0.01187384, 0.1217285, -0.1343081, -0.1943388, 0.03810903, -0.1127326, -0.2709041, 0.05817141, -0.6532677, -0.03303662, 0.07066051, -0.2800655, -0.006761646, -0.116902, 0.04075912, 0.4061199, -0.2794759, 0.2985165, -0.7275163, 0.3659195, 0.8263447, 0.7788517, -0.2233233, 0.1731318, -1.711543, 0.5507234, 1.056, -1.161497, 0.2734214, 1.381575, 0.6319246], v: [-2.368349e-09, 0.1855877, -0.1245531, -0.009401184, 0.02116808, -0.2000163, -0.07681236, 0.0001825826, 0.04206955, -0.3512981, -0.1149278, 0.0336973, -0.008807347, 0.03168038, -0.02506369, 1.411624, -0.5148949, 0.1871146, 0.06728841, 0.5485867, 0.0199408, 0.1057177, 0.852479, 0.2081856, -0.01263781, -3.346407, 0.6356789, 0.0168574, -0.5087272, 0.179764, -0.515829, 3.307939, -0.1799874, 0.1851755, -1.163923] },
  earIn: { sym: false, deg: 4, density: 0.92098, box: [0.005430147, 0.03818639, 0.08878357, 0.156906], range: [0.789447, 1.182831], u: [7.292228e-08, -0.02607976, -0.03406095, 0.0003089248, 0.007126562, 0.2145772, -0.09643018, 0.05447823, -0.04629115, 0.2423667, 0.06598137, -0.0003117889, 0.3644883, -0.1511519, 0.1271512, 0.5200776, 0.01262594, 0.1256863, -0.004753061, -0.9202085, 0.4662205, -0.3160164, -0.5864112, -0.3963277, -0.915995, -1.716848, 0.2062195, -0.2247426, 1.844354, -0.8244326, -0.3295106, 2.591689, -0.3791664, -1.272832, -1.416152], v: [-5.632805e-08, -0.126717, 0.01324591, -0.006694256, 0.01028461, -0.01137597, -0.1464263, 0.007387693, -0.002409932, -0.03630869, -0.1367199, 0.02818634, 0.07210117, -0.002993409, 0.03131965, 0.4546011, 0.3178621, -0.03270679, 0.06738455, -0.08325092, 0.4852435, 0.01371506, 0.1613009, 0.3688766, -0.05211532, -1.211125, -0.5435522, 0.08801328, 0.4371644, -0.2999744, -0.01781406, 1.44505, 0.2319771, -0.3756916, -0.7042276] },
  back: { sym: true, deg: 7, density: 0.73678, box: [-0.2053747, -0.2366652, 0.2053747, 0.179542], range: [0.7193044, 1.272316], u: [0.2780936, -0.07961161, 0.03171263, -0.2601016, -0.1418159, 1.654051, 0.3023147, 0.03055179, -0.1066938, 0.1142675, 0.3163774, -0.4156639, 0.6946045, 0.04221568, 0.04269367, -0.2109929, 0.0350999, 1.182116, 0.112803, 0.1075026, -0.3652856, -1.446642, -0.1705124, 0.06341027, -0.1389095, -0.01121579, 0.04096197, 0.1320494, -0.2791135, 0.4248583, -0.5064833, -0.295511, 0.01559305, -0.03931018, 0.6856892, 0.5873551, -0.2673058, -0.1224742, -0.2061437, 0.8121825, -0.1155627, -0.1607435, -0.05466679, 0.7296342, -0.3238409, 1.00599, 0.09492352, -1.171096, 0.2142732, -0.6587401], v: [3.081123e-09, 0.006426101, -0.04625132, -0.03258819, -0.4820153, -0.7588001, 0.7761788, 1.145161, 0.1908472, 0.02151068, 0.05503118, 0.358611, 0.3611341, -0.8968495, -2.304606, 0.01453105, 0.03694024, 0.2220774, 0.6386699, 0.8227392, 2.743439, -0.005622224, -0.1743942, -0.0892257, -0.407856, -0.7187257, -0.008947687, -0.1315229, -0.2584741, -1.075327, 0.01665058, 0.1758161, 0.1278692, 0.0119309, 0.1593278, -0.02502546, -0.0788934, -0.1528875, -0.09142293, -0.02933215, 0.5597677, -0.1710919, 0.1158851, 0.1200378, -0.2721639, -0.6992722, 0.3931249, -0.09828881, 0.2837926, 0.3701716, -0.1470134, -0.1468836, -0.2970067, 0.1133525, 0.08545925, -0.2046086, 0.01345087, 0.1128497, 0.2316121, -0.06376404, -0.0009543708, -0.05235255, 0.1596454, 0.1785278, -0.004603348, -0.2631454, 0.2747919, -0.07924371, -0.06696066, -0.1235234] },
  chest: { sym: true, deg: 5, density: 1.0131, box: [-0.09763062, 9.499648, 0.09763062, 9.739512], range: [0.7420248, 1.247673], u: [-2.798776, 0.4549522, 0.3802275, -0.1183366, -0.006663387, 14.92107, -0.5117184, -0.7733078, 0.1476755, -26.69711, -0.3535232, 0.3749525, 20.54852, 0.4037796, -5.855029, -0.8070926, -0.2961236, -0.08135843, 1.541791, 0.2902656, -0.8094634, 0.01511205], v: [4.921567e-09, -1.46449, -1.987338, 0.3196573, -0.1600669, 0.004808566, 56.90742, 5.05738, 6.880652, -0.5923981, 0.1498396, -130.5608, -7.956151, -7.550068, 0.2812821, 145.7361, 6.030205, 2.670269, -79.44952, -1.769803, 16.97694, -1.282457, -0.1781117, 0.1986705, -0.04212173, 1.816658, 1.090591, -0.3057702, 0.7162444, -0.8863368, -1.200467, 0.536817, -0.1000135, -0.6622135] },
  belly: { sym: true, deg: 6, density: 0.46049, box: [-0.1245031, -0.1960697, 0.1245031, 0.2649342], range: [0.3020845, 1.364942], u: [0.3360462, -0.1396892, -0.1574743, 0.004931719, 0.2242891, 0.04198759, 0.2468355, -0.1190897, 0.5037443, -0.09759992, -1.02289, 0.02747056, 0.8576471, -0.05139375, 0.4746637, -0.5581513, 0.04751101, 0.03681185, -0.1354263, -1.13284, 0.4367949, -0.6380121, 0.2061199, -4.382685, -0.05304998, -1.472191, 2.926304, -1.456714, 0.5858852, -0.1140152, 1.977905, 0.9429087, -2.903051, 3.516701], v: [2.490024e-08, -0.01532421, 0.04143168, -0.04235047, 0.06108486, -0.04707163, -0.06199798, -0.1798001, -0.1158668, -0.1121348, 0.02240249, -0.1687603, 0.3236291, -0.003455313, 0.2482874, -0.3372839, 0.5318144, -0.7546234, -0.1643822, 0.6193728, -0.0721504, 0.706117, -0.0781443, -0.2925283, 0.1558979, 0.1621605, -0.5478253, 0.0886931, 0.1282585, 0.1022019, 0.079439, 0.9525121, 0.1728909, -0.06625338, -0.7785487, -2.107765, 2.231909, 0.6361591, 0.3054571, -4.722365, 0.004641198, 2.521882, -0.7785689, -0.8837026, -1.80002, -3.680986, 0.2892006, 2.938303, -1.065275, 0.984922] },
  legF: { sym: false, deg: 6, density: 0.73678, box: [-0.08925027, -0.09978603, 0.07719477, 0.06181628], range: [0.6221987, 1.277088], u: [-5.592935e-08, 0.001971794, -0.04686619, -0.15182, -0.05759422, 0.1279279, 0.05313873, 0.01295928, 0.0251517, -0.02826708, -0.3328263, -0.3139332, 0.1103221, -0.02086176, -0.007614889, -0.003245751, 0.006870355, -0.2286953, -0.01935432, -0.1653395, -0.2072993, 0.08482837, 0.05424141, -0.0188664, -0.1166185, 0.03666537, 0.1634025, -0.0551428, 0.06397758, 0.07342551, 0.113404, -0.1862144, -0.5237523, -0.210761, 0.01724489, 0.1013476, 0.2002059, -0.09278547, -0.3709335, -0.05814454, -0.2955811, -0.4986425, -0.2511836, -0.0306431, -0.1947732, -0.3487425, 0.09729791, 0.08586682, 0.04155007, -0.004548856, 0.1327991, 0.376398, 0.49239, 0.3092781, 0.003161655, 0.07359056, 0.1097207, 0.09946318, 0.01752412, -0.120521, 0.07113714, -0.1197435, -0.2851632, 0.0006079603, 0.03921244, 0.02465097, -0.1081685, -0.1544468, 0.02150705, 0.04744528, 0.08791978, 0.01378667, 0.03234988, -0.0125003, -0.00206601, -0.0669136, -0.1208234, 0.01598635, 0.02734859, -0.04897956, -0.03050978, -0.04070961, -0.003677887, 0.004549017], v: [4.100223e-09, -0.01048512, -0.001931797, 0.03495385, -0.04323044, -0.1647372, -0.09066176, 0.1027806, -0.01240955, 0.02059619, 0.1318653, -0.07529011, -0.3283611, 0.00982735, 0.02615727, 0.09873937, 0.1100109, 0.1433293, -0.01276923, 0.06544041, 0.05519852, -0.03652371, -0.007999644, 0.09207716, 0.01994525, 0.06220275, 0.02734743, 0.05612245, -0.02257503, -0.05065435, -0.0131928, 0.08023467, 0.07551522, -0.05629267, 0.02654995, 0.04862973, 0.05257535, 0.2239068, 0.3451928, 0.0009875561, 0.1365479, 0.1393335, -0.06038546, -0.01484505, 0.1342707, 0.2903401, 0.04074015, -0.06308736, 0.07353673, 0.001700662, -0.01519266, -0.02835937, 0.1147013, 0.1892991, 0.004920137, 0.03662672, -0.01068406, -0.07852578, -0.003216298, 0.08399643, 0.09009303, -0.02092727, -0.03825341, 0.004539342, 0.02802571, 0.0385616, -0.0255243, 0.005477004, -0.04594893, -0.1201012, -0.1442767, 0.01218535, -0.01000485, 0.007159056, -0.01092071, -0.03426787, -0.02474876, -0.00103382, -0.004113608, 0.02131268, -0.01518459, -0.02988363, 0.008078987, -0.001140404] },
  legH: { sym: false, deg: 6, density: 0.73678, box: [-0.09166265, -0.1059312, 0.1349471, 0.1173161], range: [0.4416317, 1.355116], u: [1.268518e-07, 0.003518088, 0.009007105, 0.01079074, -0.007624294, -0.00277163, -0.004109702, 0.01169847, -0.004988336, -0.006226381, -0.009022399, 0.01115965, 0.01955933, -0.0336133, -0.01456042, 0.01482446, -0.01539799, -0.03696916, -0.03188453, -0.003283882, -0.03605052, 0.03027925, -0.003880513, 0.01896234, 0.02409827, 0.01575592, -0.02397588, 0.002982595, 0.05421331, -0.003533638, -0.007926661, -0.005575516, 0.00577857, 0.008225717, 0.01199515, 0.04924449, 0.01242176, 0.00240807, -0.02393611, 0.05653281, 0.02337493, -0.03302762, 0.011868, 0.008961865, 0.05433979, 0.04416327, -0.03669129, -0.08149744, 0.004178939, 0.006191229, -0.013986, -0.01586937, -0.005811791, 0.02581566, 0.04331816, -0.0190815, 0.003142185, -0.02854653, 0.1246282, 0.08624169, 0.05201873, -0.03986487, -0.02672423, -0.007802218, 0.01898695, 0.05142707, -0.002551132, -0.02624644, 0.008199394, -0.03752102, 0.008881375, -0.007879839, -0.01667266, 0.0140648, -0.02702334, -0.02888451, -0.03351311, 0.003604121, 0.03973329, -0.04569085, -0.01499478, -0.01760503, -0.02139364, 0.011842], v: [-5.670056e-08, 0.005637164, 0.002109947, -0.01728791, -0.02817267, -0.002082993, 0.003901405, 0.1265963, 0.03495152, 0.01189765, 0.0442372, 0.02678568, -0.01887501, 0.02361144, -0.003644056, -0.02785243, 0.01433979, 0.05414871, -0.03636288, -0.05194187, -0.05364449, -0.07723756, -0.03842515, 0.0311986, 0.05857025, 0.01918008, 0.02026867, 0.01913029, 0.005514649, 0.009633683, -0.01215345, 0.03311358, 0.03894547, -0.005961339, 0.03093358, 0.05282071, -0.02328442, -0.02758215, -0.02143911, -0.03547031, -0.07045591, -0.02944667, -0.05444588, 0.008640665, 0.003244364, 0.1050019, 0.007545736, 0.01909413, -0.013723, -0.004938886, 0.001024688, 0.03562198, 0.02286336, -0.01129494, -0.06831191, -0.0397865, -0.02061391, -0.01553043, -0.08740209, 0.01196025, -0.003926163, -0.02530098, -0.01413126, 0.01787038, -0.009400709, -0.005221984, 0.003700512, 0.009199778, -0.005423385, -0.02291984, -0.01060388, 0.04884499, 0.05281024, -0.01094751, -0.001999853, -0.005199743, -0.0002689943, 0.02277124, 0.006722354, 0.04160555, -0.004495675, -0.01009169, -0.004461913, -0.001132303] },
  tail: { sym: true, deg: 5, density: 0.64468, box: [-0.06447858, -0.08771397, 0.06447858, 0.105006], range: [0.6399141, 1.283691], u: [0.05144018, -0.03422008, -0.09904194, -0.08891417, -0.01291438, -0.02236717, -0.01276378, -0.07492236, -0.02717178, -0.03962121, -0.05873693, -0.0770068, 0.004395016, -0.04783484, 0.001531516, 0.00377773, 0.05266611, 0.05347656, 0.008091372, -0.01124474, 0.007610742, 0.003925116], v: [-2.379145e-08, -0.006842077, 0.05505903, 0.1218712, 0.06149996, -0.01424658, 0.09861799, -0.0236218, -0.02567868, -0.001978404, 0.003302501, -0.004943643, 0.003254829, 0.02315995, 0.03166586, 0.02523271, 0.02875018, 0.02376814, 0.01619496, 0.01472605, -0.01642529, 0.02943924, 0.0126972, -0.05063869, -0.06536838, -0.02444804, -5.395954e-05, 0.01147962, -0.01473832, -0.002877341, -0.001068435, -0.01088645, -0.003003701, 0.01984051] },
};
// The bottom left texel of every chart at the base size, and its width and height there.
export const PLACE = {
  face: [10, 10, 691, 527],
  jaw: [701, 329, 280, 180],
  nape: [10, 545, 246, 149],
  nose: [264, 545, 209, 175],
  eyeR: [870, 772, 124, 102],
  eyeL: [10, 879, 124, 102],
  earOutR: [189, 728, 127, 187],
  earOutL: [324, 728, 127, 187],
  earInR: [592, 904, 81, 114],
  earInL: [681, 904, 81, 114],
  back: [709, 10, 307, 311],
  chest: [693, 517, 202, 247],
  belly: [473, 722, 119, 217],
  legFR: [600, 772, 127, 124],
  legFL: [735, 772, 127, 124],
  legHR: [481, 545, 171, 169],
  legHL: [10, 702, 171, 169],
  tail: [862, 882, 88, 129],
};
// </generated>

// The numbers of the regions, in metres of the rest pose. Head numbers are in the head's own frame: a along its axis from the back of
// the skull, b up, z to her right, at the size the head is written at (the frame divides by HEAD_SCALE, so they follow her head's size).
export const REGION = {
  split: 0.75, // the plane between upper and lower jaw passes the hinge this share of the jaw's opening below the axis
  coronal: [1, 0.147, 0.0388], // behind a + 0.147 b = 0.0388 the head belongs to the nape: the line runs under the ear's root
  nose: [0.148, -0.022, 0.026], // the nose leather: bare skin in front of this a, above this b, inside this half width
  wedge: [0.02, 0.25, 0.45, 0.03], // the inside of the mouth: this far in front of the hinge, between the jaws with these angles to spare, and under the muzzle within this half width
  socket: 0.0085, // the skin within this distance of the middle of an eye cap lies under the cap
  frontLegs: 0.128, // below this height the fore legs are loops of their own
  hindLegs: [0.178, -0.065], // below this height and behind this x the hind legs are
  sole: [0.012, -0.7], // the underside of a paw: below this height and facing down more than this
  tail: [-0.197, 0.245],
  belly: 0.7, // further round the trunk than this share of half a turn from the top of the back, the trunk belongs to the belly
  neck: 0.066, // further than this along the neck's line her neck is painted in code: the baked image was made for a shorter neck
  hidden: 0.108, // and further than this the body's skin lies inside the head
  chest: 0.165, // in front of this x, and under the line from the neck joint to the head joint, the trunk belongs to the chest
  pole: 0.98, // a triangle that winds further than this share of half a turn holds the centre line and has no place
  hindLine: [[0.19, -0.13], [0.145, -0.118], [0.11, -0.14], [0.06, -0.15], [0, -0.145], [-0.05, -0.145]], // the middle of a hind leg by height
  tailLine: [[-0.2, 0.288], [-0.2678, 0.2823], [-0.313, 0.2891], [-0.3582, 0.3129], [-0.4034, 0.3411]], // the middle of the tail by x
  tailAt: [-0.2904, 0.113], // where the tail's chart has its middle and its measure: it was made for a tail shorter by 1.13
};

// Everything that depends on the skeleton, worked out once.
export function atlasFrame(skeleton) {
  const rest = restWorld(skeleton);
  const d = skeleton.dims;
  const t = (AXIS.tilt * Math.PI) / 180;
  // hs: the head's size against the size its numbers are written at; every length of the head's frame is divided by it
  const F = { ox: rest.head[0] + AXIS.o[0], oy: rest.head[1] + AXIS.o[1], ca: Math.cos(t), sa: Math.sin(t), hs: HEAD_SCALE };
  const jx = (rest.jaw[0] - F.ox) / F.hs;
  const jy = (rest.jaw[1] - F.oy) / F.hs;
  F.ha = jx * F.ca - jy * F.sa;
  F.hb = jx * F.sa + jy * F.ca;
  F.open = d.jawOpen;
  const s = REGION.split * d.jawOpen;
  F.ss = Math.sin(s);
  F.cs = Math.cos(s);
  F.eye = [rest.head[0] + d.eye[0], rest.head[1] + d.eye[1], d.eye[2]];
  // the neck's own line: its joint and its direction
  const nl = Math.hypot(rest.head[0] - rest.neck[0], rest.head[1] - rest.neck[1]);
  F.neck = [rest.neck[0], rest.neck[1], (rest.head[0] - rest.neck[0]) / nl, (rest.head[1] - rest.neck[1]) / nl];
  // the middle of each leg by height, from its joints: [y, x] pairs from the top down, and the leg's z
  const fx = 0.5 * (d.wrist[0] + d.frontPad[0]);
  F.legF = { line: [[0.3, d.elbow[0]], [d.elbow[1], d.elbow[0]], [d.wrist[1], d.wrist[0]], [0, fx], [-0.05, fx]], z: d.elbow[2] };
  F.legH = { line: REGION.hindLine, z: 0.045 };
  return F;
}

// A table of [s, value] pairs read at s, straight between the pairs and held beyond the ends.
const lerpLine = (line, s) => {
  const n = line.length;
  const up = line[n - 1][0] > line[0][0];
  let i = 0;
  while (i < n - 2 && (up ? s > line[i + 1][0] : s < line[i + 1][0])) i++;
  const a = line[i];
  const b = line[i + 1];
  const k = Math.min(Math.max((s - a[0]) / (b[0] - a[0]), 0), 1);
  return a[1] + (b[1] - a[1]) * k;
};
const tailY = (x) => lerpLine(REGION.tailLine, x);

// The chart of a piece of surface: surface is its name in the shape ('head', 'body', 'earR', 'earL', 'eyeR', 'eyeL', others), (x, y, z)
// the middle of the triangle at rest, (nx, ny, nz) its outward normal, bare whether the coat says bare skin there. -1: no chart.
export function chartOf(F, surface, x, y, z, nx, ny, nz, bare) {
  const R = REGION;
  if (surface === 'head') {
    const dx = (x - F.ox) / F.hs;
    const dy = (y - F.oy) / F.hs;
    const zs = z / F.hs;
    const a = dx * F.ca - dy * F.sa;
    const b = dx * F.sa + dy * F.ca;
    const na = nx * F.ca - ny * F.sa;
    const nb = nx * F.sa + ny * F.ca;
    const g = (a - F.ha) * F.ss + (b - F.hb) * F.cs; // above the plane between the jaws
    const out = nz * Math.sign(z) > 0.3;
    if (bare && a > R.nose[0] && b > R.nose[1] && Math.abs(zs) < R.nose[2] && nb > -0.5) return C.nose;
    // the inside of the mouth: between the jaws and not facing outwards, and either bare skin, or turned towards the other jaw, or
    // within the width of the muzzle and not turned away from the other jaw
    const th = Math.atan2(b - F.hb, a - F.ha);
    const facing = na * F.ss + nb * F.cs;
    const gap = g >= 0 ? facing < -0.2 : facing > 0.2;
    const between = a - F.ha > R.wedge[0] && th > -F.open - R.wedge[1] && th < R.wedge[2] && !(na > 0.5 && a > 0.125);
    // skin that looks outwards is the rear of the lips' hang, seen from the side, unless it is turned hard towards the other jaw
    const hard = g >= 0 ? facing < -0.6 : facing > 0.6;
    const side = nz * Math.sign(z) > 0.6;
    const under = Math.abs(zs) < R.wedge[3] && ((gap && (!side || hard)) || (!out && (g >= 0 ? facing < 0.3 : facing > -0.3)));
    if (between && ((!out && (bare || gap)) || under)) return -1;
    // the skin under an eye cap is never seen, and a hole there lets the face lie flatter
    if (Math.hypot(x - F.eye[0], y - F.eye[1], Math.abs(z) - F.eye[2]) < R.socket * F.hs) return -1;
    if (R.coronal[0] * a + R.coronal[1] * b < R.coronal[2]) return C.nape;
    return g >= 0 ? C.face : C.jaw;
  }
  if (surface === 'body') {
    if (x < R.tail[0] && y > R.tail[1]) return C.tail;
    const front = y < R.frontLegs && x > 0;
    const hind = y < R.hindLegs[0] && x < R.hindLegs[1];
    if (front || hind) {
      if (y < R.sole[0] && ny < R.sole[1]) return -1;
      return front ? (z > 0 ? C.legFR : C.legFL) : z > 0 ? C.legHR : C.legHL;
    }
    // inside the head the body's skin runs on as a second skin of the same shape: it reads the head's charts, so that where it
    // shows through the head's it wears the same texels
    const along = (x - F.neck[0]) * F.neck[2] + (y - F.neck[1]) * F.neck[3];
    if (along > R.hidden) return chartOf(F, 'head', x, y, z, nx, ny, nz, false);
    if (along > R.neck) return -1;
    if (x > R.chest && (x - F.neck[0]) * F.neck[3] - (y - F.neck[1]) * F.neck[2] > 0) return C.chest;
    return Math.abs(Math.atan2(z, y - WIND.trunk)) > R.belly * Math.PI ? C.belly : C.back;
  }
  if (surface === 'earR') return nz > 0 ? C.earOutR : C.earInR;
  if (surface === 'earL') return nz < 0 ? C.earOutL : C.earInL;
  if (surface === 'eyeR') return C.eyeR;
  if (surface === 'eyeL') return C.eyeL;
  return -1;
}

// How each chart reads a point before its polynomial. 0: the head's own frame. 1: the model frame. 2 and 3: wound about the head's
// axis, from above and from below. 4: wound about the neck, from behind. 5 and 6: wound about the trunk, from above and from below.
// 7, 8, 9: wound about a fore leg, a hind leg and the tail, which are whole tubes and have a seam.
const PRE = [2, 3, 4, 0, 0, 0, 0, 0, 0, 0, 5, 1, 6, 7, 7, 8, 8, 9];
export const WIND = { head: -0.045, neck: 0.08, trunk: 0.25 }; // the lines the sheets are wound about: b of the head's, a of the neck's, y of the trunk's

// The angle of a point about the centre line of a tube chart, in half turns: 0 on the outside of a leg and on top of the tail, and
// plus or minus 1 at the seam, which is on the inside of a leg and under the tail.
function windOf(F, chart, x, y, z) {
  const k = PRE[chart];
  if (k === 9) return Math.atan2(z, y - tailY(x)) / Math.PI;
  const leg = k === 7 ? F.legF : F.legH;
  const side = MIRROR[chart] ? -1 : 1;
  return Math.atan2(x - lerpLine(leg.line, y), side * z - leg.z) / Math.PI;
}

// Which side of its seam a corner lies on: the whole turns to add to its angle so that it stays within half a turn of the reference
// point (the middle of its triangle). Only the whole tubes have a seam.
export function turnOf(F, chart, x, y, z, rx, ry, rz) {
  if (chart < 0 || PRE[chart] < 7) return 0;
  return Math.round((windOf(F, chart, rx, ry, rz) - windOf(F, chart, x, y, z)) / 2);
}

// The pre-coordinates of a point in a chart, scaled to about one: q[0] is the one that changes sign in the mirror.
export function preOf(F, chart, x, y, z, turn, q) {
  const k = PRE[chart];
  let zm = MIRROR[chart] ? -z : z;
  if (k === 1) {
    q[0] = zm / 0.1;
    q[1] = x / 0.2;
    q[2] = (y - 0.25) / 0.1;
  } else if (k < 5) {
    const dx = (x - F.ox) / F.hs;
    const dy = (y - F.oy) / F.hs;
    const a = dx * F.ca - dy * F.sa;
    const b = dx * F.sa + dy * F.ca;
    zm /= F.hs;
    if (k === 0) {
      q[0] = zm / 0.1;
      q[1] = (a - 0.08) / 0.1;
      q[2] = b / 0.1;
    } else if (k === 4) {
      q[0] = Math.atan2(zm, WIND.neck - a) / Math.PI;
      q[1] = b / 0.1;
      q[2] = Math.hypot(zm, WIND.neck - a) / 0.05 - 1;
    } else {
      const up = k === 2 ? b - WIND.head : WIND.head - b;
      q[0] = Math.atan2(zm, up) / Math.PI;
      q[1] = (a - 0.08) / 0.1;
      q[2] = Math.hypot(zm, up) / 0.05 - 1;
    }
  } else if (k < 7) {
    const up = k === 5 ? y - WIND.trunk : WIND.trunk - y;
    q[0] = Math.atan2(zm, up) / Math.PI;
    q[1] = x / 0.2;
    q[2] = Math.hypot(zm, up) / 0.08 - 1;
  } else if (k === 9) {
    q[0] = windOf(F, chart, x, y, z) + 2 * turn;
    q[1] = (x - REGION.tailAt[0]) / REGION.tailAt[1];
    q[2] = Math.hypot(z, y - tailY(x)) / 0.03 - 1;
  } else {
    const leg = k === 7 ? F.legF : F.legH;
    q[0] = windOf(F, chart, x, y, z) + 2 * turn;
    q[1] = (y - 0.09) / 0.1;
    q[2] = Math.hypot(x - lerpLine(leg.line, y), zm - leg.z) / 0.03 - 1;
  }
  return q;
}

const P0 = new Float64Array(16);
const P1 = new Float64Array(16);
const P2 = new Float64Array(16);
const Q = new Float64Array(3);

// The flattened place of pre-coordinates q in a map, in metres of the chart's own plane: out[0] across, out[1] up.
export function flatOf(map, q, out) {
  const D = map.deg;
  P0[0] = P1[0] = P2[0] = 1;
  for (let i = 1; i <= D; i++) {
    P0[i] = P0[i - 1] * q[0];
    P1[i] = P1[i - 1] * q[1];
    P2[i] = P2[i - 1] * q[2];
  }
  let u = 0;
  let v = 0;
  let nu = 0;
  let nv = 0;
  for (let i = 0; i <= D; i++) {
    for (let j = 0; j <= D - i; j++) {
      for (let k = 0; k <= D - i - j; k++) {
        const t = P0[i] * P1[j] * P2[k];
        if (!map.sym || i % 2 === 1) u += map.u[nu++] * t;
        if (!map.sym || i % 2 === 0) v += map.v[nv++] * t;
      }
    }
  }
  out[0] = u;
  out[1] = v;
  return out;
}

// The texture coordinate of a point of the rest pose in a chart: out[0] to the right and out[1] up, both from 0 to 1, with (0, 0) the
// bottom left of the atlas. turn: turnOf() of the point, 0 for sheets. A chart of -1 gives the transparent block.
export function atlasUv(F, chart, x, y, z, turn, out) {
  const place = chart >= 0 ? PLACE[CHARTS[chart]] : null;
  if (!place) {
    out[0] = ATLAS.none[0];
    out[1] = ATLAS.none[1];
    return out;
  }
  const map = MAPS[MAP_OF[chart]];
  flatOf(map, preOf(F, chart, x, y, z, turn, Q), out);
  const u = MIRROR[chart] ? -out[0] - -map.box[2] : out[0] - map.box[0];
  out[0] = (place[0] + u * map.density * 1000) / ATLAS.base;
  out[1] = (place[1] + (out[1] - map.box[1]) * map.density * 1000) / ATLAS.base;
  return out;
}

// The head's charts were fitted to a head of this scale and stretch with hers.
const FITTED_HEAD = 0.75;

// The size of a chart in texels at the base size, and its texel density there in texels per millimetre of her surface.
export function chartRect(chart) {
  const map = MAPS[MAP_OF[chart]];
  const place = PLACE[CHARTS[chart]];
  if (!map || !place) return null;
  const k = map.density * 1000;
  const density = chart <= CHART.earInL ? (map.density * FITTED_HEAD) / HEAD_SCALE : map.density;
  // texelsPerMm: the density of the chart from the 2nd to the 98th percentile of its area, at the base size; half of it at half the size
  return { x: place[0], y: place[1], w: (map.box[2] - map.box[0]) * k, h: (map.box[3] - map.box[1]) * k, density, texelsPerMm: [density * map.range[0], density * map.range[1]] };
}

export const SURFACES = ['head', 'body', 'earR', 'earL', 'eyeR', 'eyeL', 'tongue', 'teeth', 'collar'];
const COAT = new Float64Array(5);

// The surface name of every triangle of a shape, from the order its parts are written in.
export function surfacesOf(shape) {
  const p = shape.counts.parts;
  const counts = [p.head, p.body, p.ear / 2, p.ear / 2, p.eye / 2, p.eye / 2, p.tongue, p.teeth, p.collar];
  const out = new Uint8Array(shape.index.length / 3);
  let t = 0;
  for (let s = 0; s < counts.length; s++) for (let i = 0; i < counts[s]; i++) out[t++] = s;
  return out;
}

// The shape cut for the atlas, in steps for the trail's pacer: every triangle gets a chart, and a vertex shared by triangles of two
// charts, or lying on the seam of a tube, is doubled, so that no triangle spans two charts. A triangle that its chart would turn
// over, put outside the chart's rectangle, or lay under another piece of the same chart, gets no chart (demote), so a chart never
// folds, never leaves its place and holds every texel once, whatever the mesh. Returns the new index, for every new vertex the old one it
// copies (from), its texture coordinate (uv), its chart and its side of the seam (chartOfVertex, turn), and the chart and the surface
// of every triangle.
export function* layoutSteps(F, shape, { demote = true } = {}) {
  const pos = shape.position;
  const index = shape.index;
  const nt = index.length / 3;
  const surf = surfacesOf(shape);
  const chart = new Int8Array(nt);
  const corner = new Int32Array(nt * 3);
  const slots = new Map();
  const slotV = [];
  const slotChart = [];
  const slotTurn = [];
  const slotUv = [];
  const uv = [0, 0];
  const winds = [0, 0, 0];
  const turns = [0, 0, 0];
  // every chart's rectangle in the atlas as texture coordinates, with half a texel of slack for the rounding of the corners on its rim
  const rects = CHARTS.map((name, c) => {
    const r = chartRect(c);
    return r ? [(r.x - 0.5) / ATLAS.base, (r.y - 0.5) / ATLAS.base, (r.x + r.w + 0.5) / ATLAS.base, (r.y + r.h + 0.5) / ATLAS.base] : [0, 0, 1, 1];
  });
  // a vertex in a chart on one side of its seam is one slot: its place in the atlas is worked out once
  const slotOf = (v, c, turn) => {
    const key = v * 64 + (c + 1) * 3 + (c < 0 ? 0 : turn + 1);
    let n = slots.get(key);
    if (n === undefined) {
      n = slotV.length;
      slots.set(key, n);
      slotV.push(v);
      slotChart.push(c);
      slotTurn.push(c < 0 ? 0 : turn);
      atlasUv(F, c, pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], turn, uv);
      slotUv.push(uv[0], uv[1]);
    }
    return n;
  };
  // the set-up above is a step of its own, and the first triangles run before the engine has compiled this loop, many times slower
  // than the rest: they are handed back in small lots, so that no step is longer than a slice of a frame
  yield 1;
  for (let t = 0; t < nt; t++) {
    const i0 = index[t * 3] * 3;
    const i1 = index[t * 3 + 1] * 3;
    const i2 = index[t * 3 + 2] * 3;
    const cx = (pos[i0] + pos[i1] + pos[i2]) / 3;
    const cy = (pos[i0 + 1] + pos[i1 + 1] + pos[i2 + 1]) / 3;
    const cz = (pos[i0 + 2] + pos[i1 + 2] + pos[i2 + 2]) / 3;
    const ux = pos[i1] - pos[i0];
    const uy = pos[i1 + 1] - pos[i0 + 1];
    const uz = pos[i1 + 2] - pos[i0 + 2];
    const vx = pos[i2] - pos[i0];
    const vy = pos[i2 + 1] - pos[i0 + 1];
    const vz = pos[i2 + 2] - pos[i0 + 2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl;
    ny /= nl;
    nz /= nl;
    const s = SURFACES[surf[t]];
    const bare = s === 'head' && coatAt(shape.coat, cx, cy, cz, shape.look[index[t * 3] * 4], COAT)[4] < 0.5;
    let c = chartOf(F, s, cx, cy, cz, nx, ny, nz, bare);
    turns[0] = turns[1] = turns[2] = 0;
    if (c >= 0 && PRE[c] >= 7) {
      for (let k = 0; k < 3; k++) {
        const i = index[t * 3 + k] * 3;
        turns[k] = turnOf(F, c, pos[i], pos[i + 1], pos[i + 2], cx, cy, cz);
        winds[k] = windOf(F, c, pos[i], pos[i + 1], pos[i + 2]) + 2 * turns[k];
      }
      if (Math.max(winds[0], winds[1], winds[2]) - Math.min(winds[0], winds[1], winds[2]) > REGION.pole) c = -1;
    }
    for (let k = 0; k < 3; k++) corner[t * 3 + k] = slotOf(index[t * 3 + k], c, turns[k]);
    if (c >= 0 && demote && PLACE[CHARTS[c]]) {
      const a = corner[t * 3] * 2;
      const b = corner[t * 3 + 1] * 2;
      const d = corner[t * 3 + 2] * 2;
      // turned over in the atlas, or with a corner outside its chart: both can only happen to a shape the maps were not fitted to
      const r = rects[c];
      const lost = (i) => slotUv[i] < r[0] || slotUv[i] > r[2] || slotUv[i + 1] < r[1] || slotUv[i + 1] > r[3];
      if ((slotUv[b] - slotUv[a]) * (slotUv[d + 1] - slotUv[a + 1]) - (slotUv[d] - slotUv[a]) * (slotUv[b + 1] - slotUv[a + 1]) <= 0 || lost(a) || lost(b) || lost(d)) {
        c = -1;
        for (let k = 0; k < 3; k++) corner[t * 3 + k] = slotOf(index[t * 3 + k], -1, 0);
      }
    }
    chart[t] = c;
    // the figure's steps report how far its surfaces are, and those are done: 1
    if ((t & (t < 512 ? 63 : 127)) === (t < 512 ? 63 : 127)) yield 1;
  }
  // Two pieces of one chart that lie over each other in the atlas (a lip that hangs over the jaw, the wall of a nostril) would wear
  // each other's texels: the piece underneath gives its place up and is drawn in code. The body's skin inside the head is left out,
  // since it reads the head's texels on purpose.
  if (demote) {
    const G = 64;
    const cells = new Array(G * G);
    const stamp = new Int32Array(nt).fill(-1);
    const box = new Float32Array(nt * 4);
    // two texels of the large atlas, one of the small: less than that is a sliver on a seam, which costs less than a hole
    const deep = 2 / ATLAS.base;
    // metres at the size the head is written at: two pieces of the face nearer than this are one crease, not a flap over another part
    const CREASE = 0.03;
    const P = new Float64Array(12);
    // how deep two triangles of the atlas reach into each other: the least overlap over the six edge directions, negative when apart
    const reach = () => {
      let least = Infinity;
      for (let e = 0; e < 6; e++) {
        const o = e < 3 ? 0 : 6;
        const i = o + (e % 3) * 2;
        const j = o + ((e + 1) % 3) * 2;
        let ax = P[j + 1] - P[i + 1];
        let ay = P[i] - P[j];
        const al = Math.hypot(ax, ay) || 1;
        ax /= al;
        ay /= al;
        let lo0 = Infinity;
        let hi0 = -Infinity;
        let lo1 = Infinity;
        let hi1 = -Infinity;
        for (let k = 0; k < 3; k++) {
          const d0 = P[k * 2] * ax + P[k * 2 + 1] * ay;
          const d1 = P[6 + k * 2] * ax + P[7 + k * 2] * ay;
          if (d0 < lo0) lo0 = d0;
          if (d0 > hi0) hi0 = d0;
          if (d1 < lo1) lo1 = d1;
          if (d1 > hi1) hi1 = d1;
        }
        const over = Math.min(hi0 - lo1, hi1 - lo0);
        if (over < least) least = over;
      }
      return least;
    };
    // the middle of a triangle and its normal times twice its area, in the rest pose
    const M = new Float64Array(12);
    const solid = (t, o) => {
      const i0 = index[t * 3] * 3;
      const i1 = index[t * 3 + 1] * 3;
      const i2 = index[t * 3 + 2] * 3;
      M[o] = (pos[i0] + pos[i1] + pos[i2]) / 3;
      M[o + 1] = (pos[i0 + 1] + pos[i1 + 1] + pos[i2 + 1]) / 3;
      M[o + 2] = (pos[i0 + 2] + pos[i1 + 2] + pos[i2 + 2]) / 3;
      const ux = pos[i1] - pos[i0];
      const uy = pos[i1 + 1] - pos[i0 + 1];
      const uz = pos[i1 + 2] - pos[i0 + 2];
      const vx = pos[i2] - pos[i0];
      const vy = pos[i2 + 1] - pos[i0 + 1];
      const vz = pos[i2 + 2] - pos[i0 + 2];
      M[o + 3] = uy * vz - uz * vy;
      M[o + 4] = uz * vx - ux * vz;
      M[o + 5] = ux * vy - uy * vx;
    };
    const drop = (t) => {
      chart[t] = -1;
      for (let k = 0; k < 3; k++) corner[t * 3 + k] = slotOf(index[t * 3 + k], -1, 0);
    };
    for (let t = 0; t < nt; t++) {
      if ((t & 511) === 511) yield 1;
      const c = chart[t];
      if (c < 0 || !PLACE[CHARTS[c]] || (SURFACES[surf[t]] === 'body' && c < CHART.back)) continue;
      let x0 = 1;
      let x1 = 0;
      let y0 = 1;
      let y1 = 0;
      for (let k = 0; k < 3; k++) {
        const i = corner[t * 3 + k] * 2;
        x0 = Math.min(x0, slotUv[i]);
        x1 = Math.max(x1, slotUv[i]);
        y0 = Math.min(y0, slotUv[i + 1]);
        y1 = Math.max(y1, slotUv[i + 1]);
      }
      box[t * 4] = x0 + deep;
      box[t * 4 + 1] = x1 - deep;
      box[t * 4 + 2] = y0 + deep;
      box[t * 4 + 3] = y1 - deep;
      const cx0 = Math.max(0, Math.floor(x0 * G));
      const cx1 = Math.min(G - 1, Math.floor(x1 * G));
      const cy0 = Math.max(0, Math.floor(y0 * G));
      const cy1 = Math.min(G - 1, Math.floor(y1 * G));
      let kept = true;
      for (let gy = cy0; gy <= cy1 && kept; gy++) {
        for (let gx = cx0; gx <= cx1 && kept; gx++) {
          const cell = cells[gy * G + gx];
          if (!cell) continue;
          for (let n = 0; n < cell.length && kept; n++) {
            const u = cell[n];
            if (stamp[u] === t || chart[u] !== c) continue;
            stamp[u] = t;
            if (box[u * 4] > box[t * 4 + 1] || box[t * 4] > box[u * 4 + 1] || box[u * 4 + 2] > box[t * 4 + 3] || box[t * 4 + 2] > box[u * 4 + 3]) continue;
            // two triangles that share an edge lie on its two sides; two that share one corner can still fan over each other
            let joined = 0;
            for (let k = 0; k < 3; k++) {
              const a = corner[t * 3 + k];
              if (a === corner[u * 3] || a === corner[u * 3 + 1] || a === corner[u * 3 + 2]) joined++;
              P[k * 2] = slotUv[a * 2];
              P[k * 2 + 1] = slotUv[a * 2 + 1];
              P[6 + k * 2] = slotUv[corner[u * 3 + k] * 2];
              P[7 + k * 2] = slotUv[corner[u * 3 + k] * 2 + 1];
            }
            if (joined > 1 || reach() <= deep) continue;
            solid(t, 0);
            solid(u, 6);
            // a crease of the face (the muzzle's side against the cheek) lays two near pieces over each other: they share their texels,
            // since a hole in the baked face costs more than a few texels read twice
            // a piece of the face that looks toward the mid plane lies inside a fold and is not seen from outside: it gives its place up
            const tIn = c === CHART.face && M[5] * Math.sign(M[2]) < -0.5 * Math.hypot(M[3], M[4], M[5]);
            const uIn = c === CHART.face && M[11] * Math.sign(M[8]) < -0.5 * Math.hypot(M[9], M[10], M[11]);
            if (tIn === uIn && c === CHART.face && Math.hypot(M[6] - M[0], M[7] - M[1], M[8] - M[2]) < CREASE * F.hs) continue;
            // else which of the two lies under the other, seen along each one's own normal; the smaller one when that does not say
            const tUnder = M[3] * (M[6] - M[0]) + M[4] * (M[7] - M[1]) + M[5] * (M[8] - M[2]) > 0;
            const uUnder = M[9] * (M[0] - M[6]) + M[10] * (M[1] - M[7]) + M[11] * (M[2] - M[8]) > 0;
            const lose = tIn !== uIn ? tIn : tUnder !== uUnder ? tUnder : Math.hypot(M[3], M[4], M[5]) < Math.hypot(M[9], M[10], M[11]);
            if (lose) {
              drop(t);
              kept = false;
            } else {
              drop(u);
            }
          }
        }
      }
      if (!kept) continue;
      for (let gy = cy0; gy <= cy1; gy++) {
        for (let gx = cx0; gx <= cx1; gx++) {
          const at = gy * G + gx;
          if (!cells[at]) cells[at] = [];
          cells[at].push(t);
        }
      }
    }
  }
  // only the slots that a triangle kept become vertices
  const number = new Int32Array(slotV.length).fill(-1);
  const out = new index.constructor(index.length);
  let n = 0;
  for (let i = 0; i < corner.length; i++) {
    if (number[corner[i]] < 0) number[corner[i]] = n++;
    out[i] = number[corner[i]];
  }
  const from = new Uint32Array(n);
  const uvs = new Float32Array(n * 2);
  const turn = new Int8Array(n);
  const chartOfVertex = new Int8Array(n);
  for (let i = 0; i < number.length; i++) {
    const j = number[i];
    if (j < 0) continue;
    from[j] = slotV[i];
    uvs[j * 2] = slotUv[i * 2];
    uvs[j * 2 + 1] = slotUv[i * 2 + 1];
    turn[j] = slotTurn[i];
    chartOfVertex[j] = slotChart[i];
  }
  return { index: out, from, uv: uvs, chart, surface: surf, turn, chartOfVertex };
}

// The same in one go.
export function layoutOf(F, shape, options) {
  const it = layoutSteps(F, shape, options);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

const g = (x) => {
  const t = Number(x).toPrecision(9);
  return /[.e]/.test(t) ? t : `${t}.0`;
};
const lineGlsl = (name, line) => {
  // a table read as lerpLine reads it
  const up = line[line.length - 1][0] > line[0][0];
  let text = `float ${name}( float s ) {\n`;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i];
    const b = line[i + 1];
    const last = i === line.length - 2;
    const body = `return ${g(a[1])} + ${g(b[1] - a[1])} * clamp( ( s - ${g(a[0])} ) / ${g(b[0] - a[0])}, 0.0, 1.0 );`;
    text += last ? `\t${body}\n` : `\tif ( s ${up ? '<=' : '>='} ${g(b[0])} ) ${body}\n`;
  }
  return `${text}}\n`;
};

// The same function as atlasUv, as GLSL ES 3.00 text: vec2 dogAtlasUv( int chart, vec3 p, float turn ), with p a point of the rest
// pose, turn the side of the seam (turnOf), and the result as atlasUv gives it. For a shader that wants the place of a fragment.
export function atlasGlsl(F) {
  let text = `${lineGlsl('dogLineF', F.legF.line)}${lineGlsl('dogLineH', F.legH.line)}${lineGlsl('dogLineT', REGION.tailLine)}`;
  for (const [name, map] of Object.entries(MAPS)) {
    const D = map.deg;
    text += `const float dogU_${name}[${map.u.length}] = float[${map.u.length}]( ${map.u.map(g).join(', ')} );\n`;
    text += `const float dogV_${name}[${map.v.length}] = float[${map.v.length}]( ${map.v.map(g).join(', ')} );\n`;
    text += `vec2 dogFlat_${name}( vec3 q ) {\n\tfloat a[${D + 1}];\n\tfloat b[${D + 1}];\n\tfloat c[${D + 1}];\n\ta[0] = 1.0;\n\tb[0] = 1.0;\n\tc[0] = 1.0;\n`;
    text += `\tfor ( int i = 1; i <= ${D}; i ++ ) {\n\t\ta[i] = a[i - 1] * q.x;\n\t\tb[i] = b[i - 1] * q.y;\n\t\tc[i] = c[i - 1] * q.z;\n\t}\n`;
    text += `\tfloat u = 0.0;\n\tfloat v = 0.0;\n\tint nu = 0;\n\tint nv = 0;\n`;
    text += `\tfor ( int i = 0; i <= ${D}; i ++ ) for ( int j = 0; j <= ${D} - i; j ++ ) for ( int k = 0; k <= ${D} - i - j; k ++ ) {\n\t\tfloat t = a[i] * b[j] * c[k];\n`;
    text += map.sym
      ? `\t\tif ( i % 2 == 1 ) { u += dogU_${name}[nu] * t; nu ++; } else { v += dogV_${name}[nv] * t; nv ++; }\n`
      : `\t\tu += dogU_${name}[nu] * t;\n\t\tnu ++;\n\t\tv += dogV_${name}[nv] * t;\n\t\tnv ++;\n`;
    text += `\t}\n\treturn vec2( u, v );\n}\n`;
  }
  text += `vec2 dogAtlasUv( int chart, vec3 p, float turn ) {\n\tconst float PI_ = 3.141592653589793;\n\tvec3 q;\n\tvec2 f;\n\tvec4 place;\n\tvec3 box;\n`;
  text += `\tfloat dx = ( p.x - ${g(F.ox)} ) / ${g(F.hs)};\n\tfloat dy = ( p.y - ${g(F.oy)} ) / ${g(F.hs)};\n\tfloat a = dx * ${g(F.ca)} - dy * ${g(F.sa)};\n\tfloat b = dx * ${g(F.sa)} + dy * ${g(F.ca)};\n`;
  CHARTS.forEach((name, c) => {
    const map = MAPS[MAP_OF[c]];
    const place = PLACE[name];
    if (!map || !place) return;
    const k = PRE[c];
    const zb = MIRROR[c] ? '( - p.z )' : 'p.z';
    const zm = k !== 1 && k < 5 ? `( ${zb} / ${g(F.hs)} )` : zb; // the head's charts read z at the size the head is written at
    let pre;
    if (k === 0) pre = `q = vec3( ${zm} / 0.1, ( a - 0.08 ) / 0.1, b / 0.1 );`;
    else if (k === 1) pre = `q = vec3( ${zm} / 0.1, p.x / 0.2, ( p.y - 0.25 ) / 0.1 );`;
    else if (k === 2 || k === 3) pre = `float up = ${k === 2 ? `b - ${g(WIND.head)}` : `${g(WIND.head)} - b`};\n\t\tq = vec3( atan( ${zm}, up ) / PI_, ( a - 0.08 ) / 0.1, length( vec2( ${zm}, up ) ) / 0.05 - 1.0 );`;
    else if (k === 4) pre = `q = vec3( atan( ${zm}, ${g(WIND.neck)} - a ) / PI_, b / 0.1, length( vec2( ${zm}, ${g(WIND.neck)} - a ) ) / 0.05 - 1.0 );`;
    else if (k === 5 || k === 6) pre = `float up = ${k === 5 ? `p.y - ${g(WIND.trunk)}` : `${g(WIND.trunk)} - p.y`};\n\t\tq = vec3( atan( ${zm}, up ) / PI_, p.x / 0.2, length( vec2( ${zm}, up ) ) / 0.08 - 1.0 );`;
    else if (k === 9) pre = `float cy = p.y - dogLineT( p.x );\n\t\tq = vec3( atan( p.z, cy ) / PI_ + 2.0 * turn, ( p.x - ${g(REGION.tailAt[0])} ) / ${g(REGION.tailAt[1])}, length( vec2( p.z, cy ) ) / 0.03 - 1.0 );`;
    else {
      const leg = k === 7 ? F.legF : F.legH;
      pre = `float cx = p.x - dogLine${k === 7 ? 'F' : 'H'}( p.y );\n\t\tq = vec3( atan( cx, ${zm} - ${g(leg.z)} ) / PI_ + 2.0 * turn, ( p.y - 0.09 ) / 0.1, length( vec2( cx, ${zm} - ${g(leg.z)} ) ) / 0.03 - 1.0 );`;
    }
    const kk = map.density * 1000;
    const u = MIRROR[c] ? `- f.x + ${g(map.box[2])}` : `f.x - ${g(map.box[0])}`;
    text += `\tif ( chart == ${c} ) {\n\t\t${pre}\n\t\tf = dogFlat_${MAP_OF[c]}( q );\n\t\treturn vec2( ${g(place[0])} + ( ${u} ) * ${g(kk)}, ${g(place[1])} + ( f.y - ${g(map.box[1])} ) * ${g(kk)} ) / ${g(ATLAS.base)};\n\t}\n`;
  });
  text += `\treturn vec2( ${g(ATLAS.none[0])}, ${g(ATLAS.none[1])} );\n}\n`;
  return text;
}
