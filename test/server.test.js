// Runs the real Worker locally (wrangler dev) and plays a small contest through it.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const PORT = 8799;
const BASE = `http://localhost:${PORT}`;
const PASSWORD = 'a-long-test-password';
const data = mkdtempSync(join(tmpdir(), 'chef-'));
let server;

async function start() {
  server = spawn('npx', ['wrangler', 'dev', '--port', PORT, '--persist-to', data, '--var', `ADMIN_PASSWORD:${PASSWORD}`], {
    detached: true, stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
  });
  for (let i = 0; i < 100; i++) {
    if (await fetch(BASE).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('wrangler dev did not start');
}
async function stop() {
  const gone = new Promise((r) => server.once('exit', r));
  process.kill(-server.pid);
  await gone;
  for (let i = 0; i < 50 && (await fetch(BASE).then(() => true, () => false)); i++) await new Promise((r) => setTimeout(r, 100));
}
before(start);
after(async () => {
  await stop();
  rmSync(data, { recursive: true, force: true });
});

async function post(path, body = {}, cookie = '') {
  const r = await fetch(`${BASE}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] };
}
/** Connects, and resolves with the first message or the close code. */
const look = (view, cookie = '') =>
  new Promise((resolve) => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws?view=${view}`, { headers: { Cookie: cookie } });
    ws.onmessage = (e) => (resolve(JSON.parse(e.data)), ws.close());
    ws.onclose = (e) => resolve(e.code);
  });

test('a whole contest', async () => {
  assert.equal((await post('admin/set-teams', { count: 2 })).status, 401);
  assert.equal((await post('admin/login', { password: 'nope' })).status, 401);
  assert.equal(await look('admin'), 4001);
  for (const view of ['', 'constructor', '__proto__']) assert.equal(await look(view), 4003);
  const { cookie: admin } = await post('admin/login', { password: PASSWORD });
  const run = (action, body) => post(`admin/${action}`, body, admin);

  for (const count of [1, 11, 2.5, '2']) assert.equal((await run('set-teams', { count })).status, 400);
  await run('set-teams', { count: 2 });
  await run('set-judges', { count: 3 });
  assert.equal((await run('set-teams', { count: 3 })).status, 400, 'the number of teams is final');
  assert.equal((await run('set-judges', { count: 4 })).status, 400, 'the number of judges is final');
  let desk = await look('admin', admin);
  const [red, blue] = desk.teams;
  assert.deepEqual(desk.teams.map((t) => t.color).sort(), ['Blue', 'Red'], 'every team gets its own color');
  await run('save-team', { id: red.id, name: 'Secret One', color: 'Red', dishes: ['a', 'b', 'c'] });
  await run('save-team', { id: blue.id, name: 'Secret Two', color: 'Blue', dishes: ['d', 'e', 'f'] });
  assert.equal((await run('save-team', { id: blue.id, name: 'Secret Two', color: '', dishes: ['d', 'e', 'f'] })).status, 400, 'a color cannot be emptied');
  const colors = async () => (await look('admin', admin)).teams.map((t) => t.color);
  await run('save-team', { id: blue.id, name: 'Secret Two', color: 'Red', dishes: ['d', 'e', 'f'] });
  assert.deepEqual(await colors(), ['Blue', 'Red'], 'picking a taken color swaps');
  await run('save-team', { id: blue.id, name: 'Secret Two', color: 'Blue', dishes: ['d', 'e', 'f'] });
  assert.deepEqual(await colors(), ['Red', 'Blue']);

  // Judges
  assert.equal((await post('judge/login', { code: 'WRONG' })).status, 401);
  const judges = [];
  for (const j of desk.judges) judges.push((await post('judge/login', { code: `${j.code.slice(0, 4)}-${j.code.slice(4).toLowerCase()}` })).cookie);
  const vote = (j, team, course, score) => post('judge/vote', { team, course, score }, judges[j]);
  assert.equal((await vote(0, red.id, 0, 8)).status, 400, 'voting before the course opens');
  assert.equal((await post('judge/vote', { team: red.id, course: 0, score: 8 })).status, 401);
  assert.equal(await look('public', judges[0]), 4003, 'judges cannot open the scoreboard');
  const home = await fetch(BASE, { headers: { Cookie: judges[0] }, redirect: 'manual' });
  assert.equal(home.headers.get('location'), '/judge');

  await run('save-team', { id: blue.id, name: 'Secret Two', color: 'Blue', dishes: ['A', 'e', 'f'] });
  assert.equal((await run('open-course', { course: 0 })).status, 400, 'judges could not tell the dishes apart');
  await run('save-team', { id: blue.id, name: 'Secret Two', color: 'Blue', dishes: ['d', 'e', 'f'] });
  await run('open-course', { course: 0 });
  assert.equal((await run('save-team', { id: blue.id, name: 'Secret Two', color: 'Blue', dishes: ['', 'e', 'f'] })).status, 400, 'an open dish keeps a name');
  assert.doesNotMatch(JSON.stringify(await look('judge', judges[0])), /Red|Blue|color/);
  assert.equal((await run('open-course', { course: 1 })).status, 400, 'one course at a time');
  for (const bad of [0, 11, 7.5, '8', null]) assert.equal((await vote(0, red.id, 0, bad)).status, 400);
  await vote(0, red.id, 0, 2);
  await vote(0, red.id, 0, 8); // changed their mind: still one vote
  await vote(1, red.id, 0, 8);
  let seen = await look('public');
  assert.equal(seen.courses[0].votes, 2);
  assert.equal(seen.teams[0].dishes[0].score, null);
  await vote(2, red.id, 0, 8);
  seen = await look('public');
  assert.equal(seen.teams[0].total, 8);
  assert.doesNotMatch(JSON.stringify(seen), /Secret/);
  assert.equal((await look('big')).teams[0].total, 0);

  // A lost card
  await run('replace-card', { id: desk.judges[0].id });
  assert.equal(await look('judge', judges[0]), 4001);
  desk = await look('admin', admin);
  const fresh = (await post('judge/login', { code: desk.judges[0].code })).cookie;
  assert.deepEqual((await look('judge', fresh)).dishes.map((d) => [d.voted, d.score]), [[true, null], [false, null]]);

  await run('close-course', { course: 0 });
  assert.equal((await vote(1, red.id, 0, 9)).status, 400, 'voting after the course closes');
  assert.equal((await run('reveal', { step: 1 })).status, 400, 'reveal before the end');
  for (const course of [1, 2]) {
    await run('open-course', { course });
    await run('close-course', { course });
  }
  const drumroll = () => new Promise((r) => setTimeout(r, 3300));
  await run('reveal', { step: 1 });
  assert.deepEqual((await look('public')).result.shown, [{ place: 2, total: null, teams: null }], 'nothing leaves the server during the drumroll');
  await drumroll();
  assert.equal((await run('reveal', { step: 1 })).status, 400, 'a double click reveals one place');
  assert.doesNotMatch(JSON.stringify(await look('public')), /Secret One/);
  await run('reveal', { step: 2 });
  assert.doesNotMatch(JSON.stringify([await look('public'), await look('judge', judges[1])]), /Secret One/);
  await drumroll();
  assert.equal((await look('public')).result.shown[1].teams[0].name, 'Secret One');
  assert.equal((await run('reveal', { step: 3 })).status, 400);

  // Reset
  assert.equal((await run('clear-votes', { confirm: 'no' })).status, 400);
  await run('clear-votes', { confirm: 'CLEAR' });
  seen = await look('public');
  assert.deepEqual([seen.result, seen.courses[0].votes, seen.courses[0].status, seen.teams.length], [null, 0, 'pending', 2]);
  assert.equal((await look('judge', fresh)).n, 1, 'judge cards survive clearing votes');
  await run('start-over', { confirm: 'START OVER' });
  assert.equal(await look('judge', fresh), 4001);
  assert.equal((await look('public')).teams.length, 0);
});

test('timers', async () => {
  const { cookie: admin } = await post('admin/login', { password: PASSWORD });
  const run = (action, body) => post(`admin/${action}`, body, admin);
  const refused = async (action, body) => assert.equal((await run(action, body)).status, 400, `${action} ${JSON.stringify(body)}`);
  const timers = async (view = 'public') => (await look(view, view === 'admin' ? admin : '')).timers;
  const statuses = async () => (await timers()).map((t) => t.status);
  await run('start-over', { confirm: 'START OVER' });
  await run('set-teams', { count: 2 });
  await run('set-judges', { count: 1 });
  for (const { id, color } of (await look('admin', admin)).teams) await run('save-team', { id, name: '', color, dishes: [`Dish ${id}`, '', ''] });
  await run('open-course', { course: 0 });

  // Nothing about timers is stored yet, as in a contest from before there were any.
  assert.deepEqual((await timers()).map((t) => [t.name, t.duration, t.status]), [['Appetizer', 1200, 'ready'], ['Main course', 2700, 'ready'], ['Dessert', 1800, 'ready']]);
  for (const view of ['big', 'admin']) assert.deepEqual(await timers(view), await timers());
  for (const action of ['set-timer', 'start-timer', 'pause-timer', 'add-time', 'reset-timer', 'start-all-timers']) {
    assert.equal((await post(`admin/${action}`, { course: 0, seconds: 60 })).status, 401);
  }
  for (const course of [3, -1, 0.5, '0', null, undefined]) await refused('start-timer', { course });
  for (const seconds of [0, 18001, 1.5, '60', null]) await refused('set-timer', { course: 0, seconds });
  for (const seconds of [30, -120, undefined]) await refused('add-time', { course: 0, seconds });

  await run('set-timer', { course: 0, seconds: 1 });
  await run('set-timer', { course: 2, seconds: 600 });
  await run('start-timer', { course: 0 });
  await run('start-timer', { course: 1 });
  let seen = await look('public');
  assert.ok(Math.abs(seen.now - Date.now()) < 1000);
  assert.ok(Math.abs(seen.timers[1].endsAt - seen.now - 2700000) < 1000);
  await new Promise((r) => setTimeout(r, 1100));
  const later = await look('public');
  assert.ok(later.now > seen.now + 1000, 'the time sent on connecting is the present one');
  assert.deepEqual(await statuses(), ['done', 'running', 'ready']);
  assert.equal(later.courses[0].status, 'open', 'a timer does not close the voting');
  await refused('start-timer', { course: 0 });
  await refused('add-time', { course: 0, seconds: -60 });
  await run('add-time', { course: 0, seconds: 60 });
  await run('pause-timer', { course: 1 });
  await run('start-all-timers', {});
  assert.deepEqual(await statuses(), ['running', 'paused', 'running']);

  seen = await timers();
  await stop();
  await start();
  const kept = await timers();
  assert.deepEqual(kept.map((t) => t.endsAt), seen.map((t) => t.endsAt), 'timers survive a restart');
  assert.equal(kept[1].left, seen[1].left);

  await run('clear-votes', { confirm: 'CLEAR' });
  assert.deepEqual((await timers()).map((t) => [t.status, t.duration, t.left]), [['ready', 1, 1000], ['ready', 2700, 2700000], ['ready', 600, 600000]]);
  await run('start-over', { confirm: 'START OVER' });
  assert.deepEqual((await timers()).map((t) => t.duration), [1200, 2700, 1800]);
});

test('other sites cannot send requests here', async () => {
  const r = await fetch(`${BASE}/api/admin/login`, { method: 'POST', headers: { Origin: 'https://evil.example' }, body: '{}' });
  assert.equal(r.status, 403);
});

test('200 viewers all get a live update', async () => {
  const { cookie: admin } = await post('admin/login', { password: PASSWORD });
  let got = 0;
  const all = Array.from({ length: 200 }, () => new WebSocket(`ws://localhost:${PORT}/ws?view=public`));
  await Promise.all(all.map((ws) => new Promise((r) => (ws.onmessage = r))));
  const updated = Promise.all(all.map((ws) => new Promise((r) => (ws.onmessage = () => r(got++)))));
  await post('admin/set-teams', { count: 2 }, admin);
  await updated;
  assert.equal(got, 200);
  all.forEach((ws) => ws.close());
});
