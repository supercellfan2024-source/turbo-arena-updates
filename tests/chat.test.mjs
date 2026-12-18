import assert from 'node:assert';
import { createMatchServer } from '../server/matchserver.js';

const got = [];
const ms = createMatchServer({ stats: {}, send: (id, m) => m.t === 'match.chat' && got.push([id, m.n, m.text]) });
ms.create({ playlist: 'private', size: 2, stadium: 'neon', duration: 60, mode: 'match',
  roster: [1, 2, 3, 4].map(userId => ({ userId, name: `p${userId}`, team: userId < 3 ? 0 : 1, loadout: {} })) });
ms.chat(1, 0); assert.deepEqual(got.map(g => g[0]), [1, 2, 3, 4]);
got.length = 0; ms.chat(1, 1); assert.equal(got.length, 0, 'cooldown');
ms.chat(3, 2); assert.deepEqual(got.map(g => g[0]), [3, 4], '"I got it" reaches teammates only');
got.length = 0; for (const bad of [9, -1, 1.5, 'hola']) ms.chat(2, bad); assert.equal(got.length, 0);
await new Promise(r => setTimeout(r, 1100)); const said = [];
got.length = 0;
ms.say(1, '  hola\u202e\n<b>x</b>  '); ms.say(1, 'otra'); ms.say(2, '   '); ms.say(3, 42); ms.say(4, 'a'.repeat(500));
ms.stop();
assert.deepEqual([...new Set(got.map(g => g[2]))], ['hola  <b>x</b>', 'a'.repeat(80)]);
assert.equal(got.length, 8);
console.log('✔ quick chat: fixed phrases only, rate limited, team call stays in the team');
