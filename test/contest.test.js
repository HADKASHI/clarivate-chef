import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addTime, adminView, defaultTimers, dishProblem, freeze, judgeView, pauseTimer, podium, publicView, readTimer, resetTimer, setTimer, startReadyTimers,
  startTimer,
} from '../src/contest.js';
import { clock, lineUp } from '../public/timers.js';

const make = (over = {}) => ({
  teams: [
    { id: 1, name: 'Secret One', color: 'Red', dishes: ['a', 'b', 'c'] },
    { id: 2, name: 'Secret Two', color: 'Blue', dishes: ['d', 'e', 'f'] },
  ],
  judges: [1, 2, 3].map((n) => ({ id: n, n, code: `CODE${n}`, joined: n === 1 })),
  votes: [],
  status: ['closed', 'closed', 'closed'],
  frozen: null,
  revealed: 0,
  timers: defaultTimers(),
  ...over,
});
/** scores[team][course] = list of scores, one per judge */
const votes = (scores) =>
  Object.entries(scores).flatMap(([team, courses]) =>
    courses.flatMap((list, course) => list.map((score, i) => ({ judge: i + 1, team: Number(team), course, score, hidden: false }))));

test('team names stay out of every view except the admin one until the reveal', () => {
  const s = make({ status: ['closed', 'open', 'pending'], votes: votes({ 1: [[8, 8, 8]] }) });
  for (const view of [publicView(s), publicView(s, { big: true }), judgeView(s, 1)]) assert.doesNotMatch(JSON.stringify(view), /Secret/);
  assert.match(JSON.stringify(judgeView(s, 1)), /"name":"b"/, 'judges see dish names');
  assert.doesNotMatch(JSON.stringify(publicView(s)), /"name":"[a-f]"/, 'viewers do not');
});

test('nothing links a dish name to a color for judges or viewers', () => {
  const s = make({ status: ['open', 'pending', 'pending'] });
  s.teams.reverse();
  assert.doesNotMatch(JSON.stringify([judgeView(s, 1), judgeView(make({ revealed: 2, votes: votes({ 1: [[8]], 2: [[7]] }) }), 1)]), /Red|Blue|color/);
  assert.deepEqual(judgeView(s, 1).dishes.map((d) => d.name), ['a', 'd'], 'judges get dishes by name, not by team');
  assert.deepEqual(publicView(s).teams.map((t) => [t.color, t.id]), [['Red', undefined], ['Blue', undefined]], 'viewers get no ids, nor their order');
});

test('every dish in a course needs a name of its own', () => {
  const problem = (a, b) => dishProblem({ teams: [{ dishes: [a] }, { dishes: [b] }] }, 0);
  assert.equal(problem('Soup', 'Salad'), null);
  assert.match(problem('Soup', ''), /^1 appetizer dish still needs a name/);
  assert.match(problem('Soup', 'soup'), /can’t tell them apart/);
});

test('an open dish shows its score only after 3 votes; a closed one always does', () => {
  const s = make({ status: ['open', 'pending', 'pending'], votes: votes({ 1: [[6, 7]], 2: [[6, 7, 8]] }) });
  const score = (view, id) => view.teams.find((t) => t.color === (id === 1 ? 'Red' : 'Blue')).dishes[0].score;
  assert.equal(score(publicView(s), 1), null);
  assert.equal(score(publicView(s), 2), 7);
  assert.equal(score(publicView(s, { big: true }), 2), null);
  s.status[0] = 'closed';
  assert.equal(score(publicView(s), 1), 6.5);
  assert.equal(score(publicView(s, { big: true }), 2), 7);
});

test('freezing holds the public scores, and the big screen does not leak a course frozen while open', () => {
  const s = make({ status: ['open', 'pending', 'pending'], votes: votes({ 1: [[6, 6, 6]] }) });
  s.frozen = freeze(s);
  s.votes = votes({ 1: [[10, 10, 10]] });
  s.status[0] = 'closed';
  assert.equal(publicView(s).teams[0].total, 6);
  assert.equal(publicView(s, { big: true }).teams[0].total, 0);
  assert.equal(podium(s).at(-1).teams[0].total, 10);
});

test('judges see only their own votes, and hidden ones only as voted', () => {
  const s = make({ status: ['open', 'pending', 'pending'], votes: votes({ 1: [[4, 9]] }) });
  assert.deepEqual(judgeView(s, 1).dishes.map((d) => d.score), [4, null]);
  s.votes[0].hidden = true;
  assert.deepEqual(judgeView(s, 1).dishes.map((d) => [d.voted, d.score]), [[true, null], [false, null]]);
});

test('the admin never receives votes, nor the code of a judge who joined', () => {
  const view = adminView(make({ votes: votes({ 1: [[4]] }) }));
  assert.doesNotMatch(JSON.stringify(view), /"score"|CODE1/);
  assert.match(JSON.stringify(view), /CODE2/);
});

test('highest total wins, then the main course, then the win is shared', () => {
  const win = (scores) => podium(make({ votes: votes(scores) })).at(-1).teams.map((t) => t.id);
  assert.deepEqual(win({ 1: [[9], [7], [7]], 2: [[7], [7], [8]] }), [1]);
  assert.deepEqual(win({ 1: [[9], [7], [7]], 2: [[7], [9], [7]] }), [2]);
  assert.deepEqual(win({ 1: [[9], [7], [7]], 2: [[7], [7], [9]] }), [1, 2]);
  assert.deepEqual(win({ 1: [[7, 7, 6], [7, 7, 8], [8]], 2: [[7, 7, 8], [7, 8, 7], [22 / 3]] }), [1, 2]);
});

test('a skipped vote is left out of the average', () => {
  const s = make({ votes: votes({ 1: [[10]], 2: [[9, 9, 9]] }), revealed: 2 });
  const r = publicView(s).result;
  assert.equal(r.shown[1].total, 10);
  assert.deepEqual(r.awards.map((a) => a.teams.map((t) => t.color)), [['Red'], [], []]);
});

test('the podium is revealed one place at a time, third place first', () => {
  const teams = [1, 2, 3, 4].map((id) => ({ id, name: `Secret ${id}`, color: `c${id}`, dishes: ['', '', ''] }));
  const s = make({ teams, votes: votes({ 1: [[9]], 2: [[8]], 3: [[7]], 4: [[6]] }) });
  const seen = (revealed) => [...JSON.stringify(publicView({ ...s, revealed })).matchAll(/Secret (\d)/g)].map((m) => m[1]);
  assert.deepEqual(seen(0), []);
  assert.deepEqual(seen(1), ['3']);
  assert.deepEqual(seen(2), ['3', '2']);
  assert.equal(judgeView({ ...s, revealed: 2 }, 1).winners, null);
  assert.deepEqual(new Set(seen(3)), new Set(['1', '2', '3']), 'fourth place is never named');
  assert.equal(judgeView({ ...s, revealed: 3 }, 1).winners[0].name, 'Secret 1');
});

test('tied teams share a place on the podium', () => {
  const places = (a, b, c) => {
    const teams = [1, 2, 3].map((id) => ({ id, name: `${id}`, color: `${id}`, dishes: ['', '', ''] }));
    return podium(make({ teams, votes: votes({ 1: [[a]], 2: [[b]], 3: [[c]] }) })).map((p) => [p.place, p.teams.length]);
  };
  assert.deepEqual(places(9, 9, 5), [[3, 1], [1, 2]]);
  assert.deepEqual(places(9, 5, 5), [[2, 2], [1, 1]]);
  assert.deepEqual(places(5, 5, 5), [[1, 3]]);
});

const [twenty] = defaultTimers();
const NOW = 1e12;
const at = (t, seconds) => readTimer(t, NOW + seconds * 1000);

test('timers start at 20, 45 and 30 minutes, and count down without anything ticking', () => {
  assert.deepEqual(defaultTimers().map((t) => [t.status, t.duration]), [['ready', 1200], ['ready', 2700], ['ready', 1800]]);
  const t = startTimer(twenty, NOW);
  assert.deepEqual([at(t, 60).status, at(t, 60).left], ['running', 1140000]);
  assert.deepEqual([at(t, 1200).status, at(t, 1200).left, at(t, 9999).left], ['done', 0, 0]);
  assert.equal(startTimer(t, NOW + 5000), t, 'starting twice changes nothing');
  assert.throws(() => startTimer(t, NOW + 1200000), /Reset/);
});

test('a paused timer keeps its time until it resumes', () => {
  const t = pauseTimer(startTimer(twenty, NOW), NOW + 60500);
  assert.deepEqual([at(t, 9999).status, at(t, 9999).left], ['paused', 1139500]);
  assert.equal(startTimer(t, NOW + 500000).endsAt, NOW + 500000 + 1139500);
  assert.equal(pauseTimer(twenty, NOW), twenty);
});

test('setting a timer changes the time left while it runs or waits, and the length otherwise', () => {
  const run = setTimer(startTimer(twenty, NOW), 90, NOW + 1000);
  assert.deepEqual([run.status, run.duration, run.endsAt], ['running', 1200, NOW + 91000]);
  const pause = setTimer(pauseTimer(run, NOW + 1000), 30, NOW);
  assert.deepEqual([pause.status, pause.duration, pause.left], ['paused', 1200, 30000]);
  for (const t of [twenty, startTimer(twenty, NOW - 1200000)]) {
    assert.deepEqual(setTimer(t, 90, NOW), { duration: 90, status: 'ready', endsAt: null, left: 90000 });
  }
  for (const bad of [0, -5, 1.5, 18001, '60', null, undefined, NaN]) assert.throws(() => setTimer(twenty, bad, NOW), /between/);
  assert.equal(setTimer(twenty, 18000, NOW).duration, 18000);
});

test('a minute more or less never ends a timer, and brings a finished one back', () => {
  assert.equal(addTime(twenty, 60, NOW).duration, 1260);
  assert.equal(addTime(setTimer(twenty, 30, NOW), -60, NOW).duration, 1);
  const run = startTimer(twenty, NOW);
  assert.equal(addTime(run, -60, NOW).endsAt, NOW + 1140000);
  assert.equal(addTime(run, -60, NOW + 1170000).endsAt, NOW + 1171000);
  assert.equal(addTime(pauseTimer(run, NOW), 60, NOW).left, 1260000);
  const done = NOW + 1300000;
  assert.deepEqual([addTime(run, 60, done).status, addTime(run, 60, done).endsAt], ['running', done + 60000]);
  assert.throws(() => addTime(run, -60, done), /finished/);
  assert.equal(addTime(setTimer(twenty, 18000, NOW), 60, NOW).duration, 18000, 'five hours is the most');
  for (const bad of [0, 30, 120, '60', undefined]) assert.throws(() => addTime(run, bad, NOW), /one minute/);
});

test('a reset returns to the length, and starting all leaves the others alone', () => {
  assert.deepEqual(resetTimer(setTimer(startTimer(twenty, NOW), 5, NOW)), twenty);
  const [a, b, c] = defaultTimers();
  const all = startReadyTimers([startTimer(a, NOW - 5000), b, pauseTimer(startTimer(c, NOW), NOW)], NOW);
  assert.deepEqual(all.map((t) => [t.status, t.endsAt]), [['running', NOW + 1195000], ['running', NOW + 2700000], ['paused', null]]);
});

test('viewers and the admin get the timers with the server time, judges do not', () => {
  const s = make({ timers: [startTimer(twenty, NOW), ...defaultTimers().slice(1)] });
  for (const view of [publicView(s, { now: NOW + 1000 }), publicView(s, { big: true, now: NOW + 1000 }), adminView(s, { now: NOW + 1000 })]) {
    assert.equal(view.now, NOW + 1000);
    assert.deepEqual(view.timers[0], { course: 0, name: 'Appetizer', duration: 1200, status: 'running', endsAt: NOW + 1200000, left: 1199000 });
  }
  assert.equal(judgeView(s, 1).timers, undefined);
});

test('the big spot goes to the upcoming timer', () => {
  const timers = (...list) => list.map((t, course) => ({ course, ...t }));
  const [run, pause, wait] = [(end) => ({ status: 'running', endsAt: end }), (left) => ({ status: 'paused', left }), { status: 'ready', left: 9 }];
  const first = (list, now) => {
    const [t] = lineUp(list, now);
    return [t.course, !!t.calling];
  };
  assert.deepEqual(lineUp(timers(run(90000), run(60000), wait), 0).map((t) => t.course), [1, 0, 2]);
  assert.deepEqual(lineUp(timers(wait, pause(5000), pause(4000)), 0).map((t) => t.course), [2, 1, 0]);
  assert.deepEqual(first(timers(run(1000), run(60000), wait), 1000), [0, true], 'a finished timer says so');
  assert.deepEqual(first(timers(run(1000), run(60000), wait), 7000), [1, false], 'for six seconds');
  assert.deepEqual(first(timers(run(1000), run(14000), wait), 3999), [0, true]);
  assert.deepEqual(first(timers(run(1000), run(14000), wait), 4000), [1, false], 'but not into the last ten seconds of another');
  assert.deepEqual(first(timers(run(1000), run(3000), wait), 3000), [1, true]);
  assert.deepEqual(first(timers(run(1000), run(3000), wait), 9000), [2, false], 'nor again afterwards');
  const together = timers(run(1000), run(1000), run(1000));
  assert.deepEqual([1000, 7000, 13000].map((now) => first(together, now)), [[0, true], [1, true], [2, true]], 'ties take turns');
});

test('times read as m:ss, and h:mm:ss from an hour', () => {
  assert.deepEqual([0, 1, 9000, 75000, 3599001, 18000000].map(clock), ['0:00', '0:01', '0:09', '1:15', '1:00:00', '5:00:00']);
});
