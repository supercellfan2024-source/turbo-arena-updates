export const TICK_RATE = 60;          // simulation + input rate
export const SNAPSHOT_EVERY = 2;      // server sends state every N ticks (30 Hz)
export const DT = 1 / TICK_RATE;
export const SUBSTEPS = 2;

export const ARENA = { halfW: 58, halfL: 82, height: 32, rampR: 10, cornerR: 22, goalHalfW: 17, goalH: 12, goalD: 8 };
export const GRAVITY = 14;
export const BALL = { radius: 2.1, mass: 30, restitution: 0.66, friction: 0.28, drag: 0.028, maxSpeed: 68 };
export const CAR = {
  mass: 180, half: { x: 1.0, y: 0.45, z: 1.8 }, rideHeight: 0.55,
  maxDrive: 30, maxReverse: 18, maxSpeed: 48, supersonic: 39, respawn: 3, accel: 30, brake: 52,
  boostAccel: 30, boostAirAccel: 24, boostUse: 30, jump: 7.6, jumpHold: 16, doubleJump: 7, flip: 13, flipTime: 0.62,
};
export const QUICK_CHAT = ['Nice shot!', 'Great save!', 'I got it!', 'Sorry!'];
export const TEAM_NAMES = ['BLUE', 'ORANGE'];
export const TEAM_COLORS = [0x1e8bff, 0xff7a1a];
export const STADIUMS = ['neon', 'sunset', 'cyber'];
export const STADIUM_NAMES = { neon: 'Neon Stadium', sunset: 'Sunset Arena', cyber: 'Cyber Dome' };

// Vehicle designs: cosmetic only, every car shares one hitbox so ranked stays fair.
export const CARS = ['vanguard', 'comet', 'bulwark', 'viper', 'nomad']; // free
export const SHOP_CARS = ['stiletto', 'volt', 'monarch', 'phantom', 'apex', 'reaper', 'tronic', 'aurora'];
export const CAR_NAMES = { vanguard: 'Vanguard', comet: 'Comet', bulwark: 'Bulwark', viper: 'Viper', nomad: 'Nomad', stiletto: 'Stiletto', volt: 'Volt', monarch: 'Monarch', phantom: 'Phantom', apex: 'Apex GT', reaper: 'Reaper', tronic: 'Tronic', aurora: 'Aurora' };
export const PAINTS = ['#1e8bff', '#ff7a1a', '#e8263d', '#8a3ffc', '#12b886', '#f7c600', '#f2f4f8', '#15171c', '#ff4fb0', '#00d4d8'];
export const WHEELS = ['sport', 'turbine', 'spoke', 'disc'];
export const BOOSTS = ['plasma', 'flame', 'toxic', 'violet'];
export const DECALS = ['none'];
export const GOAL_FX = ['classic'];
export const DEFAULT_LOADOUT = { car: 'vanguard', paint: '#1e8bff', wheels: 'sport', boost: 'plasma', decal: 'none', goal: 'classic', title: 'none', banner: 'plain' };
const FREE = { car: CARS, paint: PAINTS, wheels: WHEELS, boost: BOOSTS, decal: DECALS, goal: GOAL_FX, title: ['none'], banner: ['plain'] };

// Free options are always allowed; shop items only when their id is in `owned`.
export function cleanLoadout(l = {}, owned = []) {
  const out = {};
  for (const [k, free] of Object.entries(FREE)) out[k] = free.includes(l[k]) || owned.includes(`${k}:${l[k]}`) ? l[k] : DEFAULT_LOADOUT[k];
  return out;
}

export const RANKS = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Champion', 'Grand Champion', 'Supersonic Legend'];
const THRESHOLDS = [0, 700, 850, 1000, 1150, 1300, 1450, 1600];
export function rankName(mmr, placementsLeft = 0) {
  if (placementsLeft > 0) return `Unranked (${placementsLeft} placement${placementsLeft > 1 ? 's' : ''} left)`;
  let i = 0;
  while (i < THRESHOLDS.length - 1 && mmr >= THRESHOLDS[i + 1]) i++;
  return RANKS[i];
}

// Game modes besides soccer. Hoops: ring + backboard at each end. Volley: a net across the middle.
export const RULES = ['soccer', 'hoops', 'volley'];
export const RULE_NAMES = { soccer: 'Soccer', hoops: 'Hoops (basketball)', volley: 'Volley (volleyball)' };
export const RULE_HINTS = { soccer: '', hoops: 'Drop the ball through the ring from above to score', volley: 'Keep the ball off your floor. Land it on the other side to score' };
export const HOOP = { y: 10, r: 6, tube: .45, z: ARENA.halfL - 12, boardW: 8, boardH: 5, boardT: .6 };
export const NET = { h: 7, t: .5 };

// Bump when physics or the match protocol change in a way old clients cannot follow (PC and Android must agree).
export const PROTOCOL = 3; // 3: clients announce themselves ('hello'); older ones get plain cars for other players
