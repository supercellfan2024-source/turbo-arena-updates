// Cosmetic catalogue and daily rotation. Coins are earned by playing; there is no real money.
// Nothing here changes how a car drives.
export const SLOTS = { car: 'Cars', decal: 'Decals', boost: 'Boosts', goal: 'Goal explosions', wheels: 'Wheels', paint: 'Paints', banner: 'Banners' };
export const RARITY = { rare: '#35b6ff', epic: '#c055ff', legendary: '#ffb020' };
const item = (kind, value, name, price, rarity = 'rare') => ({ id: `${kind}:${value}`, kind, value, name, price, rarity });

export const ITEMS = [
  // cars are always on sale; everything else rotates daily
  item('car', 'stiletto', 'Stiletto', 1500, 'epic'), item('car', 'volt', 'Volt', 2000, 'epic'), item('car', 'monarch', 'Monarch', 3000, 'legendary'),
  item('decal', 'tiger', 'Tiger', 650, 'epic'), item('decal', 'stars', 'Star Field', 450), item('decal', 'split', 'Two Tone', 350),
  item('boost', 'emerald', 'Emerald', 500), item('boost', 'crimson', 'Crimson', 850, 'epic'), item('goal', 'confetti', 'Confetti', 900, 'epic'),
  item('paint', '#c9d2dc', 'Silver Paint', 400), item('paint', '#0b2a6b', 'Midnight Paint', 500), item('paint', '#b6ff00', 'Lime Paint', 300),
  item('decal', 'stripes', 'Racing Stripes', 300), item('decal', 'checker', 'Checkers', 350), item('decal', 'camo', 'Urban Camo', 400),
  item('decal', 'flames', 'Flames', 700, 'epic'), item('decal', 'bolt', 'Lightning', 700, 'epic'), item('decal', 'circuit', 'Circuit', 750, 'epic'),
  item('decal', 'galaxy', 'Galaxy', 1500, 'legendary'),
  item('boost', 'ice', 'Ice Nitro', 400), item('boost', 'pink', 'Bubblegum', 400), item('boost', 'inferno', 'Inferno', 800, 'epic'),
  item('boost', 'gold', 'Gold Rush', 900, 'epic'), item('boost', 'rainbow', 'Rainbow', 1800, 'legendary'), item('boost', 'void', 'Void', 1600, 'legendary'),
  item('goal', 'fireworks', 'Fireworks', 800, 'epic'), item('goal', 'vortex', 'Vortex', 1200, 'epic'), item('goal', 'supernova', 'Supernova', 2000, 'legendary'),
  item('wheels', 'blade', 'Blade Wheels', 350), item('wheels', 'star', 'Star Wheels', 500), item('wheels', 'halo', 'Halo Wheels', 900, 'epic'),
  item('paint', '#d4af37', 'Gold Paint', 1500, 'legendary'), item('paint', '#7dffb2', 'Mint Paint', 300), item('paint', '#5b0f2e', 'Wine Paint', 300),
  // ---- wave 2: five new cars and five new things in every category ----
  item('car', 'phantom', 'Phantom', 2500, 'epic'), item('car', 'apex', 'Apex GT', 3500, 'legendary'), item('car', 'reaper', 'Reaper', 2800, 'epic'),
  item('car', 'tronic', 'Tronic', 3200, 'legendary'), item('car', 'aurora', 'Aurora', 4000, 'legendary'),
  item('decal', 'hex', 'Hex Plate', 500), item('decal', 'waves', 'Ocean Waves', 450), item('decal', 'scales', 'Dragon Scales', 800, 'epic'),
  item('decal', 'zebra', 'Zebra', 500), item('decal', 'hazard', 'Hazard', 400),
  item('boost', 'sunset', 'Sunset', 600, 'epic'), item('boost', 'aqua', 'Aqua', 450), item('boost', 'storm', 'Storm', 900, 'epic'),
  item('boost', 'magma', 'Magma', 850, 'epic'), item('boost', 'ghost', 'Ghost', 1700, 'legendary'),
  item('goal', 'meteor', 'Meteor Strike', 1000, 'epic'), item('goal', 'lightning', 'Thunder', 1100, 'epic'), item('goal', 'blackhole', 'Black Hole', 2000, 'legendary'),
  item('goal', 'sakura', 'Sakura', 900, 'epic'), item('goal', 'pixel', 'Pixel Pop', 800, 'epic'),
  item('wheels', 'saw', 'Saw Wheels', 450), item('wheels', 'mesh', 'Mesh Wheels', 500), item('wheels', 'gear', 'Gear Wheels', 700, 'epic'),
  item('wheels', 'orbit', 'Orbit Wheels', 950, 'epic'), item('wheels', 'lotus', 'Lotus Wheels', 650),
  item('paint', '#ff9e80', 'Coral Paint', 300), item('paint', '#304ffe', 'Cobalt Paint', 350), item('paint', '#a1887f', 'Sand Paint', 300),
  item('paint', '#e040fb', 'Orchid Paint', 400), item('paint', '#37474f', 'Slate Paint', 300),
  // banners: shown on your profile and next to your name
  item('banner', 'sunrise', 'Sunrise', 400), item('banner', 'grid', 'Neon Grid', 600, 'epic'), item('banner', 'carbon', 'Carbon', 450),
  item('banner', 'royal', 'Royal', 1200, 'legendary'), item('banner', 'cosmos', 'Cosmos', 1500, 'legendary'),
];
export const byId = Object.fromEntries(ITEMS.map(i => [i.id, i]));
export const DAY_MS = 86400000;
export const FEATURED = 8;

// The shop offers a different selection every UTC day; server and client derive the same one.
export function rotation(now = Date.now()) {
  const day = Math.floor(now / DAY_MS);
  let seed = (day * 2654435761) >>> 0;
  const rnd = () => ((seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x6d2b79f5) >>> 0) / 4294967296);
  const pool = ITEMS.filter(i => i.kind !== 'car'), picked = [];
  // one of each kind first so every day has variety
  for (const kind of Object.keys(SLOTS).filter(k => k !== 'car')) {
    const list = pool.filter(i => i.kind === kind);
    picked.push(...pool.splice(pool.indexOf(list[Math.floor(rnd() * list.length)]), 1));
  }
  while (picked.length < FEATURED) picked.push(...pool.splice(Math.floor(rnd() * pool.length), 1));
  return { items: picked.map(i => i.id), endsAt: (day + 1) * DAY_MS };
}
