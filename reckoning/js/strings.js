// Every piece of copy the page shows, verbatim from the product spec, so it can be audited in one place.
// Text that does not come from here: the player's answer, the reader's label and remark, and place names from the data.

export const S = {
  title: 'Dead Reckoning',
  tagline: 'You get two numbers. You say where on Earth they are.',
  howto: [
    'Each round gives you a latitude and a longitude. There is no map.',
    'Say where on Earth that is, in your own words. A city, a region, a stretch of coast or a patch of ocean will do.',
    'A navigator reads your answer without knowing the target. The closer and the more specific you are, the more points you get, up to 5,000 a round.',
  ],
  howtoLabel: 'How to play',
  prompt: 'Where on Earth is this?',
  helper: 'You get one answer per round. Be specific. There is more than one Georgia.',
  placeholders: [
    'For example: off the coast of northern Oregon',
    'For example: central Sahara, probably Niger',
    'For example: about 200 km east of Lake Baikal',
    'For example: Tokyo',
    'For example: South Pacific, far from anything',
  ],
  buttons: {
    start: 'Cast off',
    daily: 'Daily challenge',
    dailyDone: "Today's result",
    submit: 'Submit answer',
    retry: 'Try again',
    useOffline: 'Use offline reader',
    next: 'Next round',
    results: 'See results',
    playAgain: 'Play again',
    changeSettings: 'Change settings',
    quit: 'Quit',
    copyResult: 'Copy result',
    hideDetails: 'Hide details',
    showDetails: 'Show details',
  },
  labels: {
    total: 'Total',
    best: 'Best',
    newBest: 'New best.',
    mode: 'Mode',
    youSaid: 'You said',
    readAs: 'Read as',
    distance: 'Distance',
    points: 'Points',
    navigator: 'Navigator:',
    outOf: '/ 25,000',
    result: 'Result',
    rounds: 'Rounds',
    globe: 'Globe. Drag to rotate, scroll or pinch to zoom.',
  },
  columns: ['Round', 'Place', 'Points', 'Coordinates', 'Distance', 'You said', 'Read as'],
  modes: {
    landfall: { name: 'Landfall', desc: 'Random points on land. Antarctica is excused.' },
    ports: { name: 'Ports of Call', desc: 'Cities you have heard of, and a few you have not.' },
    open: { name: 'Open Water', desc: 'Anywhere on Earth. It is mostly ocean. You were warned.' },
  },
  status: {
    reading: 'The navigator is reading your answer.',
    slow: 'The navigator is still reading. This is taking longer than usual.',
    unclear: 'The navigator could not place that. Name somewhere on Earth and try again.',
    coordinates: 'That restates the coordinates. Describe the place instead.',
    unclearOffline: 'The offline reader could not place that. It knows countries, cities and major regions. Name one of those.',
    failed: 'The navigator did not respond. Your answer has not been used.',
  },
  system: {
    loading: 'Loading the charts.',
    data: 'The map data did not load. Reload the page to try again.',
    webgl: 'This game needs WebGL2, and this browser does not provide it.',
  },
  attribution: 'Map data is from Natural Earth and is in the public domain.',
  notices: {
    ai: 'The navigator is an AI model. Your typed answers are sent to it. The target is not.',
    offline: 'No navigator is connected. Answers are read by the offline reader, which knows countries, cities and major regions, and follows only simple wording.',
    readOffline: 'Read by the offline reader, which knows countries, cities and major regions.',
    ledgerOffline: 'Some answers were read by the offline reader.',
    dailyHelper: 'A new set arrives at 00:00 UTC.',
    copied: 'Copied.',
  },
  openWater: 'Open water',
  // Distance bands, in the order of RoundResult.verdict for verdict_kind 0.
  bands: [
    'Dead on. There is nothing to correct.',
    "You could have seen it from the crow's nest.",
    'A short sail off. That is good navigation.',
    'You found the right region and the wrong harbour.',
    'You are in the right part of the world, broadly speaking.',
    'That is a long swim from where you needed to be.',
    "You are a continent's width away. It happens.",
    'You have found a new route to somewhere else entirely.',
    'That is nearly the far side of the planet. Missing by this much takes commitment.',
  ],
  // Area verdicts, verdict_kind 1.
  areas: [
    'Your answer covers it. A tighter answer would score more.',
    'Your answer covers it, along with a great deal else.',
    'You are right in the way a horoscope is right.',
  ],
  // Error hints, verdict_kind 2.
  hints: [
    'Your answer is where this would be if N were S. Check the first letter.',
    'Your answer is where this would be if E were W. Check the second letter.',
    'The numbers were read correctly and both letters were not.',
    'You read the longitude as the latitude. Latitude comes first.',
  ],
  ranks: [
    { title: 'Master Navigator', line: 'You could find a harbour with your eyes closed.' },
    { title: 'Navigator', line: 'The crew has stopped double-checking your work.' },
    { title: 'Quartermaster', line: 'You can be trusted with the wheel in fair weather.' },
    { title: 'Deckhand', line: 'You usually know which ocean you are in.' },
    { title: 'Landlubber', line: 'The numbers are still more of a rumour to you.' },
    { title: 'Castaway', line: 'Land is out there somewhere. Try again.' },
  ],
  compass: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
  lessThanOneKm: 'Less than 1 km',

  round: (n, of) => `Round ${n} of ${of}`,
  counter: (n, max) => `${n} / ${max}`,
  daily: (date) => `Daily ${date}`,
  precision: (span, cost) => `The answer spans about ${span} km, which cost ${cost} points.`,
  detailNear: (km, bearing, place) => `${km} km ${bearing} of ${place}.`,
  detailAt: (place) => `At ${place}.`,
  detailPopulation: (country, population) => [country && `${country}.`, population && `Population about ${population}.`].filter(Boolean).join(' '),
  million: (n) => `${n} million`,
  billion: (n) => `${n} billion`,
  degree: (n, letter) => (letter ? `${n}° ${letter}` : `${n}°`),
  // Spoken summary of a reveal for the live region. It only joins lines that are already on the card.
  announce: (parts) => parts.filter(Boolean).join(' '),
  share: {
    head: (kicker) => `Dead Reckoning, ${kicker}`,
    total: (total, rank) => `${total} / 25,000. ${rank}.`,
    row: (n, bar, points, distance) => `${n} ${bar} ${points}  ${distance}`,
  },
};

// Resolves a dotted path such as "buttons.start" or "howto.1" for the data-s attributes in index.html.
export function lookup(path) {
  let node = S;
  for (const key of path.split('.')) node = node == null ? undefined : node[key];
  return typeof node === 'string' ? node : undefined;
}
