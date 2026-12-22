// The adverts that are for real: Field Bureau & Werkstatt's own things, among the invented ones.
// public/ads/house.jpg is a 4 x 4 sheet of posters made from the products' own artwork; public/ads/marks.jpg
// holds the same names in white, laid out like logos.jpg, for the holograms.
export const HOUSE_TILES = 16;
const NUKE = '#ffc24d', PAPER = '#efe9dc';
// each board swaps between two posters, so the name is always one of them; col and col2 light the smog round it
export const CAMPAIGNS = [
  // Nuke O'Clock: the logo, then one of its six commanders with something to say
  ...[1, 2, 3, 4, 5, 6].map((c) => ({ a: 0, b: c, col: NUKE, col2: '#f03a1c' })),
  { a: 7, b: 8, col: PAPER, col2: '#f03a2e' },    // SR-7
  { a: 8, b: 7, col: PAPER, col2: '#f03a2e' },
  { a: 9, b: 10, col: '#5cb4ff', col2: PAPER },   // ML-42
  { a: 10, b: 9, col: '#5cb4ff', col2: PAPER },
  { a: 11, b: 15, col: PAPER, col2: '#5a6a80' },  // Chaos Studies, signed by the house
  { a: 12, b: 15, col: '#ffb340', col2: '#0fb5a6' }, // fewer.photos
  { a: 13, b: 15, col: PAPER, col2: '#10b981' },  // TR-1
  { a: 14, b: 11, col: '#e6dc96', col2: PAPER },  // Codex ET-2
];
const SHARE = 0.34; // of the great boards
// u in 0..1 decides whether a board is ours and which; null when it is somebody else's
export function campaign(u) { return u < SHARE ? CAMPAIGNS[Math.floor((u / SHARE) * CAMPAIGNS.length)] : null; }

// and in neon: which tiles of the sign atlas carry a name of ours
export const NEON_H = { 2: 'SR-7', 7: 'ML-42', 12: "NUKE O'CLOCK", 17: 'CHAOS STUDIES', 22: 'FIELD BUREAU', 26: 'WERKSTATT', 30: 'FEWER.PHOTOS' };
export const NEON_V = { 3: 'SR-7', 11: 'ML-42', 20: "NUKE O'CLOCK", 28: 'WERKSTATT' };
