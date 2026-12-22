import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adminView, freeze, judgeView, podium, publicView } from '../src/contest.js';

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

test('an open dish shows its score only after 3 votes; a closed one always does', () => {
  const s = make({ status: ['open', 'pending', 'pending'], votes: votes({ 1: [[6, 7]], 2: [[6, 7, 8]] }) });
  const score = (view, id) => view.teams.find((t) => t.id === id).dishes[0].score;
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
