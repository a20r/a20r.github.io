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
  cardLod: 3, // the level a hair card reads its root at on the base size, one less on the half size: the mean of a patch as wide as the padding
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
  face: { sym: true, deg: 10, density: 4.0188, box: [-0.09082254, -0.04151244, 0.09082254, 0.09349727], range: [0.6487872, 1.152819], u: [0.1794093, 0.1584517, 0.3925241, -1.946912, 2.083832, -0.3026415, -0.6939327, 0.3320723, -0.02742501, 0.009471066, -0.02243887, -0.2495278, -1.467032, 4.782485, -5.490496, 4.527461, -3.896297, 2.239779, -0.5250538, 0.6161704, -0.6208858, -2.144573, 1.75187, 4.167604, -6.67959, 4.398343, -1.519784, -1.275526, -1.780418, 9.884633, -12.18169, 11.38722, -8.356839, 1.669412, -2.635447, 6.532336, -5.348444, 12.21811, -19.43292, 6.118166, 3.580394, 2.851123, -9.838753, -1.964363, 0.6686332, 7.056506, -14.95614, 9.170303, -3.980749, -7.276439, 3.092038, 0.7635151, -7.700923, 5.808768, 7.718569, -0.3638978, -2.841157, -2.403953, 7.679191, 6.128411, -19.11205, 13.42706, -3.291992, -3.189419, 2.941723, 11.54376, -20.66939, -10.03075, 22.41762, -5.578549, -3.93114, 1.221709, 8.592986, 6.790347, -12.30154, 0.01175576, 16.68969, 13.45727, -38.239, 9.171779, -9.080968, 4.607965, -19.77513, -17.66382, -14.75155, -21.76837, -36.86003, 55.34305, -9.554812, 57.89877, 21.99526, 3.716042, 24.28624, -11.89353, 37.59411, -63.46371, 26.18122, 25.42911, 4.435847, 18.3443, -14.20574, 77.67248, 4.863982, -15.90403, 63.81864, -24.14435, -61.56505, -17.64468, -61.58619, 23.40308, 6.316084, 2.375353, -18.32092, -110.1738, 59.5633, -124.773, -80.07996, -49.14955, -185.3991, -1.480151, 90.71819, 76.81364, 28.97589, 188.9788, 91.87555], v: [2.541205e-09, 0.1036241, 0.1371013, -1.217031, 1.483386, 0.6093443, -2.11084, -0.09842584, 2.557201, -1.863096, 0.3956699, 0.1698078, -0.3484857, -0.7039128, 2.52367, -0.9777964, -1.945904, -2.160615, 9.833084, -8.945317, 2.613326, -0.1845767, -0.6048607, -0.3842465, 4.928988, -3.481065, -9.767827, 23.66739, -20.59065, 6.413301, -0.5087678, 1.343942, 7.085876, -11.84165, -7.47959, 28.31253, -25.64257, 8.717382, 1.372849, 3.587072, -4.949659, -10.54351, 14.13305, -6.858677, 2.84165, 0.5329328, -3.625857, -15.4882, 13.62822, 16.9728, -12.52555, -3.325575, -8.728374, 7.279717, 28.1377, -20.42994, 1.140513, 4.080946, 25.8974, -25.00436, 1.979625, 14.18088, -18.95179, -0.3760346, -10.2608, -0.81531, 0.2895097, -1.760024, -2.321206, 10.64558, -7.404707, -7.546174, 15.65152, -6.442655, -0.8561947, -1.43276, 4.420442, 4.085468, -17.36531, 7.630505, 21.15362, -20.7276, 2.112377, 2.776161, 7.834604, 3.883606, -15.04776, 0.9520082, -1.434488, -3.475915, 4.598675, -14.04031, -26.00808, 18.35943, 4.440555, -4.853876, -12.96397, -27.92465, 12.96313, 9.835109, 21.69369, -1.263784, 31.54008, 21.14917, 17.20593, 16.58634, 25.7818, -4.214117, -8.78137, -24.24649, 0.2984163, -0.4259591, 8.102592, 17.55277, -21.77267, 4.119351, 7.222053, -18.76554, 5.648726, -19.58721, 1.63169, 39.47787, -28.27005, -54.95072, -15.54595, -27.46002, -34.02114, -30.5787, -22.6945, -8.951329, 42.06783, -11.47115, 2.336189, 36.84212, 53.37448, 31.16158, -8.483876, -56.76514, -9.383205, -2.184584, -12.20642, -44.29618, -17.02617, -25.54996, -5.196012, 37.48116, -39.00558, -46.48319, 29.7867, 24.9565, 73.75779, -3.295637, -35.95832, -14.44105, 9.60293, 1.475655, 17.00727, -6.992877, -40.01401, -14.49969, -9.370787] },
  jaw: { sym: true, deg: 8, density: 1.8267, box: [-0.07155638, -0.05567482, 0.07155638, 0.0425287], range: [0.5995586, 1.283345], u: [0.1252261, -0.0131933, -0.00237067, 0.8623967, -0.7397091, -2.47285, 1.123228, 2.142737, -0.1845315, -0.2974175, 1.255346, 0.4028321, -4.846516, -0.18018, 4.664787, 0.2983078, 0.8219432, 4.369202, -7.695408, -9.598528, 18.74268, 0.6711694, 2.097827, -9.69147, -15.28293, 39.91675, -0.9942086, -10.3241, -20.75019, 59.39533, -2.671929, -5.957602, 40.42697, 4.483707, 26.55051, -1.704892, -0.316724, -0.6032479, -0.1368925, -4.375392, 2.066513, 10.93772, 1.326109, 3.871291, -4.048028, -0.3389624, 22.28821, -2.483534, 4.108365, -16.61573, -33.39511, -5.885886, -14.68546, -32.93778, 1.44559, 5.166208, 14.5992, 1.707662, 4.536419, 0.5775619, 13.17369, -3.50195, -8.891354, 5.139363, 5.647276, -27.3848, 11.60323, -3.062458, -6.131073, 2.061288], v: [-1.419819e-08, 0.03918714, 0.07548288, -0.03289608, -0.4399921, 0.2703337, 0.8583769, -0.4196415, -0.5907745, -0.09537029, -0.05370839, 0.3708992, -0.3728492, -0.06798896, 2.673254, -1.230641, -4.022027, -0.1050849, -0.1189513, -0.3803279, -0.06824594, 13.8415, -0.5803249, -27.90912, 0.4715797, -1.489167, -5.459603, 17.32341, 7.750509, -43.84321, -0.04496548, 2.961894, 4.718885, -3.876054, -56.40622, -1.196553, 5.147435, 7.838559, -35.65493, 1.083388, -10.25128, -4.558602, -1.204066, 2.478669, 1.645173, -0.1100316, -0.2477993, -1.070606, 2.039506, 6.645698, -4.080863, -9.619976, 0.33871, 1.74007, 0.3027001, 12.59121, 4.881856, -20.08634, 1.068143, -4.638002, -3.39354, 28.53843, -10.04609, -6.322758, -0.200965, 37.60323, -47.42715, -0.5749018, 8.780166, -7.483927, 16.62494, 3.438351, -8.585711, 0.1504128, 0.8589707, 12.75608, 0.2909846, -19.06182, -0.6208086, -9.035518, 2.537225, -5.16618, -5.097237, 27.64564, 67.3433, 18.54511, 42.96492, 28.10232, 0.09664825, -2.256398, -32.49749, -0.568798, 16.98776, 7.566955, -0.2541551] },
  nape: { sym: true, deg: 6, density: 1.1874, box: [-0.1016578, -0.0810882, 0.1016578, 0.03887517], range: [0.8808644, 1.151601], u: [0.2265878, 0.0440418, 0.03886984, -0.3063798, 0.254253, -0.0555285, -0.3061281, -0.03141053, 0.1931463, -0.0402089, 0.008113116, 0.1448472, -0.1189993, -0.09921195, 0.2062697, 0.09284104, 0.3806629, -0.2472002, -0.1080401, 0.2777148, -0.0381508, -0.1037202, -2.192332, 0.7384305, 0.6515768, 2.936168, 1.138413, -0.38162, -2.530951, 2.75065, -2.138917, -1.5648, 12.30466, -13.42077], v: [-2.701585e-08, -0.02930378, 0.03660981, -0.04253211, 0.02913972, -0.02132524, 0.009351442, 0.08926376, -0.03355393, -0.05609728, 0.1851129, -0.1531158, 0.02909242, 0.007725004, -0.03340014, 0.008695624, -0.04928517, 0.02232318, -0.1028154, 0.1540717, 0.0316535, -0.1143078, -0.0847738, 0.08816415, 0.04067341, 0.107753, -0.05211365, 0.08708975, 0.048056, 0.1937425, -0.1771587, 0.6446229, -0.463149, 0.1229175, -0.6725982, 0.5883939, -0.4136846, 0.1710773, -0.03396143, 0.358224, 0.1311544, -0.07232959, 0.2074616, 0.3707649, 1.720365, -5.05334, -1.726002, 5.992678, -1.913744, -3.559784] },
  nose: { sym: true, deg: 5, density: 5.4802, box: [-0.01813219, 4.65984, 0.01813219, 4.68936], range: [0.7710164, 1.278623], u: [-2.241732, 21.19084, -16.70123, 41.36817, 14.60369, 6.724904, -73.26332, 20.56232, -47.17163, -1.691766, 82.57379, -2.403595, -8.005275, -30.53757, 5.284531, 8.126612, -14.30935, 29.55934, -30.56246, 18.56041, 23.20345, 11.11561], v: [-8.432781e-08, -18.74511, -37.73397, -44.38761, 0.5894421, -30.82967, 36.52678, 98.76399, 150.0588, 117.3706, 0.9876258, -109.5354, -193.8082, -195.1614, -74.32329, 158.6044, 166.7917, 83.36371, -111.5035, -53.0725, 30.5931, -27.58797, -19.02817, -37.91569, -40.12417, 111.701, 57.66617, 47.81933, -147.8495, -39.41218, 64.08635, -13.96895, -18.30783, 17.97839] },
  eye: { sym: false, deg: 4, density: 4.5668, box: [0.6098312, -0.07143903, 0.6358337, -0.05018072], range: [0.5527647, 1.186925], u: [-1.396595e-07, 0.6188534, -2.783093, 1.598621, 0.7753178, 0.1350808, -0.137361, 0.2554343, -0.1005662, 14.18688, -5.958453, 12.79296, -46.8871, 9.320135, 47.53916, 6.889405, -4.178205, 13.77921, -4.865012, -17.11043, 6.56494, -14.23151, -2.769776, -1.963555, 25.30039, -24.22257, 7.686796, -13.19816, 50.43285, -5.669977, -17.37442, 35.78733, -4.747152, -41.0767, -18.98298], v: [6.672754e-08, -3.702122, 0.4885192, -11.9683, 3.503248, 0.485235, 24.40158, 2.945096, 24.37635, -4.855026, -61.32216, -6.741233, 13.49481, 56.07223, -12.77421, -0.1754857, 18.29191, 1.799933, 16.03488, -3.672859, -73.5884, -13.2931, 16.96465, 80.9569, -19.41812, -0.07033428, -31.96983, -3.07891, 8.165368, 60.73196, -15.02963, 0.698231, 18.69447, -5.731821, -0.5673658] },
  earOut: { sym: false, deg: 4, density: 1.5527, box: [-0.1130131, 0.1109629, -0.03478078, 0.2275023], range: [0.8303141, 1.154371], u: [7.634983e-08, 0.002346494, -0.006227244, -0.005759257, 0.01187384, 0.1217285, -0.1343081, -0.1943388, 0.03810903, -0.1127326, -0.2709041, 0.05817141, -0.6532677, -0.03303662, 0.07066051, -0.2800655, -0.006761646, -0.116902, 0.04075912, 0.4061199, -0.2794759, 0.2985165, -0.7275163, 0.3659195, 0.8263447, 0.7788517, -0.2233233, 0.1731318, -1.711543, 0.5507234, 1.056, -1.161497, 0.2734214, 1.381575, 0.6319246], v: [-2.368349e-09, 0.1855877, -0.1245531, -0.009401184, 0.02116808, -0.2000163, -0.07681236, 0.0001825826, 0.04206955, -0.3512981, -0.1149278, 0.0336973, -0.008807347, 0.03168038, -0.02506369, 1.411624, -0.5148949, 0.1871146, 0.06728841, 0.5485867, 0.0199408, 0.1057177, 0.852479, 0.2081856, -0.01263781, -3.346407, 0.6356789, 0.0168574, -0.5087272, 0.179764, -0.515829, 3.307939, -0.1799874, 0.1851755, -1.163923] },
  earIn: { sym: false, deg: 4, density: 0.91337, box: [0.005430147, 0.03818639, 0.08878357, 0.156906], range: [0.789447, 1.182831], u: [7.292228e-08, -0.02607976, -0.03406095, 0.0003089248, 0.007126562, 0.2145772, -0.09643018, 0.05447823, -0.04629115, 0.2423667, 0.06598137, -0.0003117889, 0.3644883, -0.1511519, 0.1271512, 0.5200776, 0.01262594, 0.1256863, -0.004753061, -0.9202085, 0.4662205, -0.3160164, -0.5864112, -0.3963277, -0.915995, -1.716848, 0.2062195, -0.2247426, 1.844354, -0.8244326, -0.3295106, 2.591689, -0.3791664, -1.272832, -1.416152], v: [-5.632805e-08, -0.126717, 0.01324591, -0.006694256, 0.01028461, -0.01137597, -0.1464263, 0.007387693, -0.002409932, -0.03630869, -0.1367199, 0.02818634, 0.07210117, -0.002993409, 0.03131965, 0.4546011, 0.3178621, -0.03270679, 0.06738455, -0.08325092, 0.4852435, 0.01371506, 0.1613009, 0.3688766, -0.05211532, -1.211125, -0.5435522, 0.08801328, 0.4371644, -0.2999744, -0.01781406, 1.44505, 0.2319771, -0.3756916, -0.7042276] },
  back: { sym: true, deg: 7, density: 0.7307, box: [-0.2053976, -0.2366744, 0.2053976, 0.1771356], range: [0.7194723, 1.272835], u: [0.2780881, -0.07851373, 0.04145375, -0.2603473, -0.2314522, 1.556765, 0.3730351, 0.03063559, -0.107828, 0.1283083, 0.4067109, -0.3599906, 0.4559997, 0.0420678, 0.03503425, -0.2330685, 0.06725603, 1.377195, 0.1126362, 0.1031413, -0.3894497, -1.456604, -0.1711824, 0.06258492, -0.1594801, -0.01148453, 0.03328865, 0.1348844, -0.2783994, 0.4258358, -0.5302807, -0.3037829, 0.09259366, -0.03957021, 0.6933947, 0.5647488, -0.4029864, -0.1214381, -0.1852454, 0.8533276, -0.1147956, -0.1343616, -0.06043646, 0.7270028, -0.3323852, 1.017855, 0.09522188, -1.188428, 0.2181364, -0.657144], v: [2.139902e-09, 0.006139983, -0.04414593, -0.0299859, -0.517654, -0.8041216, 0.7959312, 1.210477, 0.190937, 0.02075331, 0.05712333, 0.3804908, 0.3942034, -0.9517706, -2.476483, 0.01475287, 0.03685739, 0.219103, 0.6469947, 0.9055629, 2.9174, -0.005915917, -0.1744544, -0.1052994, -0.436532, -0.7504863, -0.009562233, -0.1335169, -0.2625078, -1.114303, 0.01832169, 0.1774356, 0.1445389, 0.01248692, 0.1650964, -0.02717098, -0.07858553, -0.1445166, -0.08756618, -0.04615938, 0.5696809, -0.1043728, 0.1142849, 0.1194579, -0.2660192, -0.670821, 0.3142252, -0.09845817, 0.2853762, 0.3592812, -0.1144414, -0.1481933, -0.2946466, 0.1571492, 0.08520218, -0.2294281, 0.01718716, 0.1112, 0.1991474, -0.08138221, 0.009184356, -0.04584597, 0.1632502, 0.131652, -0.00427597, -0.2378935, 0.2714917, -0.07761285, -0.03681363, -0.1291788] },
  chest: { sym: true, deg: 5, density: 1.0047, box: [-0.09807638, 3.75192, 0.09807638, 3.991417], range: [0.7643472, 1.24092], u: [1.037595, 1.646501, 0.5761114, -0.1111495, -0.00493239, -2.113314, -4.532902, -1.184039, 0.138308, 1.370139, 4.157031, 0.588966, 0.1960106, -1.273774, -0.3707071, -0.606279, -0.2271084, -0.09044479, 1.146553, 0.2010827, -0.6202318, 0.0137526], v: [1.290437e-08, -0.4226331, -1.188167, 0.3313406, -0.143082, 0.006595861, 23.44955, 0.6955459, 4.08681, -0.6229423, 0.1286418, -53.1849, -1.15778, -4.320067, 0.2970463, 56.90517, 1.36452, 1.43959, -28.84908, -0.581344, 5.539988, -0.3994309, -0.1657795, 0.267954, -0.03813581, -1.440957, 1.069726, -0.3940089, 4.664722, -0.8822408, -2.765691, 0.5921577, -0.1020607, -0.7344892] },
  belly: { sym: true, deg: 6, density: 0.45668, box: [-0.1245035, -0.196073, 0.1245035, 0.2649065], range: [0.3020622, 1.364896], u: [0.3360494, -0.1396813, -0.15819, 0.009919782, 0.2101493, 0.05379661, 0.2466955, -0.1177786, 0.4963349, -0.07581623, -1.044226, 0.02725165, 0.8616597, -0.06241004, 0.4885506, -0.5581648, 0.04810138, 0.03552536, -0.1352542, -1.136562, 0.4371542, -0.6399869, 0.1937448, -4.361718, -0.07457754, -1.466254, 2.912731, -1.440632, 0.5894935, -0.09599982, 1.969688, 0.9481865, -2.871793, 3.501832], v: [2.93587e-08, -0.01537798, 0.04157192, -0.04238038, 0.0606437, -0.0464912, -0.06231246, -0.1797885, -0.1159068, -0.1120726, 0.02292769, -0.1698673, 0.3244582, -0.003591195, 0.2484298, -0.3377979, 0.5327682, -0.7552356, -0.1643817, 0.6195281, -0.07270783, 0.7065779, -0.07787461, -0.2924703, 0.1556821, 0.1621278, -0.5478066, 0.08854181, 0.1284102, 0.1028017, 0.07945991, 0.9472164, 0.1809201, -0.0662856, -0.779635, -2.10095, 2.216364, 0.6384249, 0.3001518, -4.710395, 0.005094149, 2.519333, -0.781285, -0.8887137, -1.795529, -3.690542, 0.2895982, 2.945472, -1.063699, 0.9948128] },
  legF: { sym: false, deg: 6, density: 0.7307, box: [-0.08925026, -0.09978602, 0.07719478, 0.06181629], range: [0.6221987, 1.277088], u: [-5.368092e-08, 0.001971764, -0.04686622, -0.1518199, -0.05759414, 0.1279278, 0.05313877, 0.01295928, 0.02515162, -0.02826728, -0.3328262, -0.3139327, 0.110322, -0.02086173, -0.007614811, -0.003246003, 0.006869945, -0.2286949, -0.01935428, -0.1653393, -0.2072991, 0.08482788, 0.05424135, -0.01886641, -0.1166181, 0.0366653, 0.1634023, -0.05514281, 0.06397756, 0.07342542, 0.1134039, -0.1862144, -0.5237521, -0.210761, 0.01724486, 0.1013474, 0.2002055, -0.09278582, -0.3709334, -0.05814449, -0.2955809, -0.4986425, -0.2511839, -0.03064304, -0.1947729, -0.3487422, 0.09729789, 0.08586687, 0.04155004, -0.004548869, 0.132799, 0.3763979, 0.4923899, 0.309278, 0.003161639, 0.07359046, 0.1097206, 0.09946318, 0.01752413, -0.120521, 0.07113705, -0.1197435, -0.2851631, 0.000607944, 0.03921245, 0.02465098, -0.1081685, -0.1544468, 0.02150706, 0.04744529, 0.08791978, 0.01378667, 0.03234988, -0.01250031, -0.002066008, -0.06691358, -0.1208234, 0.01598634, 0.02734859, -0.04897956, -0.03050978, -0.04070961, -0.003677891, 0.004549018], v: [4.874431e-09, -0.01048513, -0.001931808, 0.03495387, -0.04323044, -0.1647372, -0.09066176, 0.1027806, -0.01240961, 0.02059611, 0.1318653, -0.07529004, -0.3283611, 0.009827346, 0.02615722, 0.09873921, 0.1100108, 0.1433294, -0.01276921, 0.06544046, 0.05519852, -0.03652385, -0.007999632, 0.09207723, 0.01994535, 0.06220274, 0.02734742, 0.05612243, -0.02257504, -0.05065439, -0.01319287, 0.08023467, 0.07551531, -0.05629264, 0.02654993, 0.0486296, 0.05257506, 0.2239066, 0.3451929, 0.000987559, 0.1365479, 0.1393333, -0.06038573, -0.01484502, 0.1342709, 0.2903402, 0.04074015, -0.06308731, 0.07353672, 0.001700663, -0.01519269, -0.02835947, 0.1147012, 0.1892991, 0.004920139, 0.0366267, -0.01068417, -0.07852592, -0.003216292, 0.08399648, 0.09009308, -0.02092727, -0.0382534, 0.004539342, 0.02802571, 0.0385616, -0.02552429, 0.005477011, -0.04594893, -0.1201012, -0.1442766, 0.01218535, -0.01000484, 0.007159058, -0.01092071, -0.03426788, -0.02474877, -0.001033821, -0.004113615, 0.02131268, -0.01518459, -0.02988363, 0.008078984, -0.001140404] },
  legH: { sym: false, deg: 6, density: 0.7307, box: [-0.09166265, -0.1059312, 0.1349471, 0.1173161], range: [0.4416317, 1.355116], u: [1.268518e-07, 0.003518088, 0.009007105, 0.01079074, -0.007624294, -0.00277163, -0.004109702, 0.01169847, -0.004988336, -0.006226381, -0.009022399, 0.01115965, 0.01955933, -0.0336133, -0.01456042, 0.01482446, -0.01539799, -0.03696916, -0.03188453, -0.003283882, -0.03605052, 0.03027925, -0.003880513, 0.01896234, 0.02409827, 0.01575592, -0.02397588, 0.002982595, 0.05421331, -0.003533638, -0.007926661, -0.005575516, 0.00577857, 0.008225717, 0.01199515, 0.04924449, 0.01242176, 0.00240807, -0.02393611, 0.05653281, 0.02337493, -0.03302762, 0.011868, 0.008961865, 0.05433979, 0.04416327, -0.03669129, -0.08149744, 0.004178939, 0.006191229, -0.013986, -0.01586937, -0.005811791, 0.02581566, 0.04331816, -0.0190815, 0.003142185, -0.02854653, 0.1246282, 0.08624169, 0.05201873, -0.03986487, -0.02672423, -0.007802218, 0.01898695, 0.05142707, -0.002551132, -0.02624644, 0.008199394, -0.03752102, 0.008881375, -0.007879839, -0.01667266, 0.0140648, -0.02702334, -0.02888451, -0.03351311, 0.003604121, 0.03973329, -0.04569085, -0.01499478, -0.01760503, -0.02139364, 0.011842], v: [-5.670056e-08, 0.005637164, 0.002109947, -0.01728791, -0.02817267, -0.002082993, 0.003901405, 0.1265963, 0.03495152, 0.01189765, 0.0442372, 0.02678568, -0.01887501, 0.02361144, -0.003644056, -0.02785243, 0.01433979, 0.05414871, -0.03636288, -0.05194187, -0.05364449, -0.07723756, -0.03842515, 0.0311986, 0.05857025, 0.01918008, 0.02026867, 0.01913029, 0.005514649, 0.009633683, -0.01215345, 0.03311358, 0.03894547, -0.005961339, 0.03093358, 0.05282071, -0.02328442, -0.02758215, -0.02143911, -0.03547031, -0.07045591, -0.02944667, -0.05444588, 0.008640665, 0.003244364, 0.1050019, 0.007545736, 0.01909413, -0.013723, -0.004938886, 0.001024688, 0.03562198, 0.02286336, -0.01129494, -0.06831191, -0.0397865, -0.02061391, -0.01553043, -0.08740209, 0.01196025, -0.003926163, -0.02530098, -0.01413126, 0.01787038, -0.009400709, -0.005221984, 0.003700512, 0.009199778, -0.005423385, -0.02291984, -0.01060388, 0.04884499, 0.05281024, -0.01094751, -0.001999853, -0.005199743, -0.0002689943, 0.02277124, 0.006722354, 0.04160555, -0.004495675, -0.01009169, -0.004461913, -0.001132303] },
  tail: { sym: true, deg: 5, density: 0.63936, box: [-0.06444147, -0.08790892, 0.06444147, 0.1048195], range: [0.6531459, 1.28438], u: [0.05135526, -0.03357906, -0.09712898, -0.0878284, -0.01317157, -0.02216278, -0.01229241, -0.07356537, -0.02606843, -0.03962495, -0.0580349, -0.07609596, 0.004561251, -0.04728996, 0.001710731, 0.003860498, 0.05197115, 0.05213076, 0.007910761, -0.01156825, 0.007532236, 0.0038952], v: [-2.239071e-08, -0.005704207, 0.05732736, 0.122513, 0.05909604, -0.01607798, 0.09885848, -0.02265778, -0.02448098, -0.001993118, 0.002523055, -0.004898827, 0.004142809, 0.02517114, 0.0325254, 0.02532339, 0.02962729, 0.02470231, 0.0165323, 0.01545318, -0.01629544, 0.02916143, 0.01132602, -0.05266962, -0.06607574, -0.02479846, -0.001007511, 0.01081732, -0.01485084, -0.00321784, -0.001036227, -0.01083429, -0.002865065, 0.01986366] },
};
// The bottom left texel of every chart at the base size, and its width and height there.
export const PLACE = {
  face: [10, 10, 734, 547],
  jaw: [752, 10, 266, 184],
  nape: [744, 202, 246, 147],
  nose: [449, 565, 203, 166],
  eyeR: [144, 880, 123, 102],
  eyeL: [275, 880, 123, 102],
  earOutR: [660, 610, 126, 185],
  earOutL: [794, 610, 126, 185],
  earInR: [931, 746, 81, 113],
  earInL: [923, 867, 81, 113],
  back: [10, 565, 305, 307],
  chest: [736, 357, 202, 245],
  belly: [323, 565, 118, 215],
  legFR: [797, 803, 126, 123],
  legFL: [10, 880, 126, 123],
  legHR: [441, 739, 170, 168],
  legHL: [619, 803, 170, 168],
  tail: [928, 610, 87, 128],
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
  hidden: 0.066, // further than this along the neck's line the body's skin lies inside the head and has no place
  chest: 0.165, // in front of this x, and under the line from the neck joint to the head joint, the trunk belongs to the chest
  pole: 0.98, // a triangle that winds further than this share of half a turn holds the centre line and has no place
  hindLine: [[0.19, -0.13], [0.145, -0.118], [0.11, -0.14], [0.06, -0.15], [0, -0.145], [-0.05, -0.145]], // the middle of a hind leg by height
  tailLine: [[-0.2, 0.288], [-0.26, 0.283], [-0.3, 0.289], [-0.34, 0.31], [-0.38, 0.335]], // the middle of the tail by x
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
    if ((x - F.neck[0]) * F.neck[2] + (y - F.neck[1]) * F.neck[3] > R.hidden) return chartOf(F, 'head', x, y, z, nx, ny, nz, false);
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
    q[1] = (x + 0.28) / 0.1;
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

// The size of a chart in texels at the base size, and its texel density there in texels per millimetre of her surface.
export function chartRect(chart) {
  const map = MAPS[MAP_OF[chart]];
  const place = PLACE[CHARTS[chart]];
  if (!map || !place) return null;
  const k = map.density * 1000;
  // texelsPerMm: the density of the chart from the 2nd to the 98th percentile of its area, at the base size; half of it at half the size
  return { x: place[0], y: place[1], w: (map.box[2] - map.box[0]) * k, h: (map.box[3] - map.box[1]) * k, density: map.density, texelsPerMm: [map.density * map.range[0], map.density * map.range[1]] };
}

const SURFACES = ['head', 'body', 'earR', 'earL', 'eyeR', 'eyeL', 'tongue', 'teeth', 'collar'];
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
    else if (k === 9) pre = `float cy = p.y - dogLineT( p.x );\n\t\tq = vec3( atan( p.z, cy ) / PI_ + 2.0 * turn, ( p.x + 0.28 ) / 0.1, length( vec2( p.z, cy ) ) / 0.03 - 1.0 );`;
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
