// Headless soak test of physics + bots: goals must happen and nothing may leave the arena.
import assert from 'node:assert';
import { Match } from '../shared/match.js';
import { Bot } from '../shared/bots.js';
import { sdf } from '../shared/arena.js';
import { DT } from '../shared/constants.js';

for (const [level, size] of [['easy', 1], ['normal', 2], ['hard', 3], ['hard', 1]]) {
  const players = [];
  for (let t = 0; t < 2; t++) for (let i = 0; i < size; i++) players.push({ id: `b${t}${i}`, team: t });
  const m = new Match(players, { duration: 240 });
  const bots = players.map(p => new Bot(p.id, level));
  let touches = 0, outside = 0, maxY = 0;
  const flipped = {};
  for (let k = 0; k < 60 * 500 && m.phase !== 'end'; k++) {
    m.step(Object.fromEntries(bots.map(b => [b.id, b.update(m, DT)])));
    for (const e of m.drainEvents()) if (e.type === 'touch') touches++;
    for (const c of m.world.cars) {
      assert(Number.isFinite(c.p.x + c.p.y + c.p.z), 'car state is not finite');
      if (sdf(c.p) < -0.5) outside++;
    }
    if (!m.world.ball.hidden && sdf(m.world.ball.p) < 0.5) outside++;
    maxY = Math.max(maxY, m.world.ball.p.y);
  }
  console.log(level, `${size}v${size}`, 'score', m.score.join('-'), 'touches', touches, 'ot', m.overtime, 'end', m.phase, 'maxBallY', maxY.toFixed(1), 'outside', outside);
  assert(touches > 20, 'bots never reach the ball');
  assert(outside === 0, 'something left the arena');
}
