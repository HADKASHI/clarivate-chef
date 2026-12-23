// The contest rules: who may see what, and who wins. Pure functions, no I/O.
//
// state = {
//   teams:  [{ id, name, color, dishes: [name, name, name] }],
//   judges: [{ id, n, code, joined }],
//   votes:  [{ judge, team, course, score, hidden }],
//   status: ['pending' | 'open' | 'closed', x3],
//   frozen: null | { scores: { 'team:course': number | null }, status: [...] },
//   holding: boolean, true while the dome still covers the newest place: nobody gets its name or color yet
//   revealed: 0 | 1 | 2 | 3, how many places of the podium have been revealed, last place first
//   timers: [{ duration, status: 'ready' | 'running' | 'paused', endsAt, left }, x3], see below
// }

export const COURSES = ['Appetizer', 'Main course', 'Dessert'];
export const COLORS = ['Red', 'Blue', 'Green', 'Yellow', 'Purple', 'Orange', 'Pink', 'Teal', 'White', 'Brown'];
export const MIN_VOTES_WHILE_OPEN = 3;

/** Thrown when a change breaks a rule. The message is shown to whoever asked for it. */
export class Refused extends Error {}
export const refuse = (message) => {
  throw new Refused(message);
};

const MAIN = 1;
const round = (n) => Math.round(n * 1e9) / 1e9; // for totals, so equal ones compare as equal. Never round before adding.
const sum = (list) => list.reduce((a, b) => a + b, 0);
const votesFor = (state, team, course) => state.votes.filter((v) => v.team === team && v.course === course);

function average(state, team, course) {
  const votes = votesFor(state, team, course);
  return votes.length ? sum(votes.map((v) => v.score)) / votes.length : null;
}

function visibleScore(state, team, course) {
  if (state.status[course] === 'pending') return null;
  const tooFew = votesFor(state, team, course).length < MIN_VOTES_WHILE_OPEN;
  if (state.status[course] === 'open' && tooFew) return null;
  return average(state, team, course);
}

export function freeze(state) {
  const scores = {};
  for (const t of state.teams) COURSES.forEach((_, c) => (scores[`${t.id}:${c}`] = visibleScore(state, t.id, c)));
  return { scores, status: [...state.status] };
}

const courseProgress = (state) =>
  COURSES.map((name, c) => ({
    name,
    status: state.status[c],
    votes: state.votes.filter((v) => v.course === c).length,
    expected: state.teams.length * state.judges.length,
  }));

// ---- timers, one per Course ----
// A running timer has `endsAt` (ms since 1970) and the others `left` (ms), so nothing has to tick here: it is
// done once `endsAt` has passed. `duration` is the length in seconds, which a reset returns to.
const MINUTE = 60;
const LONGEST = 5 * 60 * MINUTE;

const ready = (duration) => ({ duration, status: 'ready', endsAt: null, left: duration * 1000 });
const running = (t, left, now) => ({ ...t, status: 'running', endsAt: now + left, left: null });
const paused = (t, left) => ({ ...t, status: 'paused', endsAt: null, left });

export const defaultTimers = () => [20, 45, 30].map((minutes) => ready(minutes * MINUTE));

/** The timer as it is at `now`: with the time left filled in, and `done` when it has run out. */
export function readTimer(t, now) {
  if (t.status !== 'running') return t;
  const left = Math.max(0, t.endsAt - now);
  return { ...t, status: left ? 'running' : 'done', left };
}

/** Changes the time left of a running or paused timer, and the length of a ready or finished one. */
export function setTimer(t, seconds, now) {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > LONGEST) refuse('Set a time between 1 second and 5 hours.');
  const { status } = readTimer(t, now);
  if (status === 'running') return running(t, seconds * 1000, now);
  return status === 'paused' ? paused(t, seconds * 1000) : ready(seconds);
}

/** Starts or resumes. */
export function startTimer(t, now) {
  const { status, left } = readTimer(t, now);
  if (status === 'done') refuse('Reset this timer first.');
  return status === 'running' ? t : running(t, left, now);
}

export function pauseTimer(t, now) {
  const { status, left } = readTimer(t, now);
  return status === 'running' ? paused(t, left) : t;
}

/** One minute more or less. Never ends a timer, and a finished one runs again for the extra minute. */
export function addTime(t, seconds, now) {
  if (seconds !== MINUTE && seconds !== -MINUTE) refuse('Add or take off one minute at a time.');
  const { status, left } = readTimer(t, now);
  if (status === 'done' && seconds < 0) refuse('This timer has finished.');
  const next = Math.min(LONGEST * 1000, Math.max(1000, left + seconds * 1000));
  if (status === 'ready') return ready(next / 1000);
  return status === 'paused' ? paused(t, next) : running(t, next, now);
}

export const resetTimer = (t) => ready(t.duration);

export const startReadyTimers = (timers, now) => timers.map((t) => (t.status === 'ready' ? startTimer(t, now) : t));

// `now` goes along so a phone with a wrong clock still shows the right time.
const timersView = (state, now) => ({ now, timers: state.timers.map((t, course) => ({ course, name: COURSES[course], ...readTimer(t, now) })) });

/** Judges go by Dish names alone, so every Dish in a Course needs one of its own. Says what is wrong, or null. */
export function dishProblem(state, course) {
  const names = state.teams.map((t) => t.dishes[course]);
  const missing = names.filter((n) => !n).length;
  const name = COURSES[course].toLowerCase();
  if (missing) return `${missing} ${name} ${missing === 1 ? 'dish still needs' : 'dishes still need'} a name. It is all judges see.`;
  const twice = names.find((n, i) => names.findIndex((m) => m.toLowerCase() === n.toLowerCase()) !== i);
  return twice ? `Two ${name} dishes are called “${twice}”. Judges can’t tell them apart.` : null;
}

/** For Viewers. Never contains a Dish name, a team's id (Judges get it with the Dish name, and together they would tell the color), or a Team name that has not been revealed. `big` also hides scores of an open Course. */
export function publicView(state, { big = false, now = Date.now() } = {}) {
  const shown = state.frozen ?? freeze(state);
  const teams = state.teams.map((t) => {
    const dishes = t.dishes.map((_, c) => ({
      votes: votesFor(state, t.id, c).length,
      score: big && shown.status[c] !== 'closed' ? null : (shown.scores[`${t.id}:${c}`] ?? null),
    }));
    return { color: t.color, dishes, total: round(sum(dishes.map((d) => d.score ?? 0))) };
  });
  teams.sort((a, b) => b.total - a.total || COLORS.indexOf(a.color) - COLORS.indexOf(b.color));
  return {
    courses: courseProgress(state),
    judges: state.judges.length,
    frozen: !!state.frozen,
    teams,
    ...timersView(state, now),
    result: reveal(state),
  };
}

export function result(state) {
  const standings = state.teams.map((t) => {
    const scores = COURSES.map((_, c) => average(state, t.id, c));
    return { id: t.id, color: t.color, name: t.name, dishes: t.dishes, scores, total: round(sum(scores.map((s) => s ?? 0))) };
  });
  const compare = (a, b) => b.total - a.total || (b.scores[MAIN] ?? 0) - (a.scores[MAIN] ?? 0);
  standings.sort((a, b) => compare(a, b) || a.id - b.id);
  const awards = COURSES.map((course, c) => {
    const best = Math.max(...standings.map((t) => t.scores[c] ?? 0));
    const teams = best ? standings.filter((t) => t.scores[c] === best) : [];
    return { course, score: best || null, teams: teams.map((t) => ({ name: t.name, color: t.color, dish: t.dishes[c] })) };
  });
  // Tied teams share a place, and the next place is skipped: 1, 1, 3.
  for (const t of standings) t.place = 1 + standings.findIndex((x) => compare(x, t) === 0);
  return { standings, awards };
}

/** The top three places in the order they are revealed: third, second, first. Each holds one team, or more if tied. */
export function podium(state) {
  const { standings } = result(state);
  return [3, 2, 1].map((place) => ({ place, teams: standings.filter((t) => t.place === place) })).filter((p) => p.teams.length);
}

const isComplete = (state) => state.revealed > 0 && !state.holding && state.revealed >= podium(state).length;

function reveal(state) {
  if (!state.revealed) return null;
  const shown = podium(state)
    .slice(0, state.revealed)
    .map(({ place, teams }) => ({ place, total: teams[0].total, teams: teams.map((t) => ({ name: t.name, color: t.color })) }));
  if (state.holding) Object.assign(shown.at(-1), { total: null, teams: null });
  return { shown, awards: isComplete(state) ? result(state).awards : null };
}

/** For one Judge: only their own Votes. No Dish Scores, no Team names before the Reveal. */
export function judgeView(state, judgeId) {
  const course = state.status.indexOf('open');
  return {
    n: state.judges.find((j) => j.id === judgeId).n,
    course: course < 0 ? null : { index: course, name: COURSES[course] },
    finished: state.status.every((s) => s === 'closed'),
    dishes:
      course < 0
        ? []
        : state.teams.map((t) => {
            const vote = state.votes.find((v) => v.judge === judgeId && v.team === t.id && v.course === course);
            return { team: t.id, name: t.dishes[course], voted: !!vote, score: vote && !vote.hidden ? vote.score : null };
          })
          .sort((a, b) => a.name.localeCompare(b.name)), // by name, so the order says nothing about the teams
    winners: isComplete(state) ? podium(state).at(-1).teams.map((t) => ({ name: t.name })) : null,
  };
}

/** For the Admin: everything needed to run the event, but no Votes. A Judge's code disappears once they join. */
export function adminView(state, { now = Date.now() } = {}) {
  return {
    teams: state.teams,
    judges: state.judges.map((j) => ({ id: j.id, n: j.n, joined: j.joined, code: j.joined ? null : j.code })),
    courses: courseProgress(state).map((c, i) => ({
      ...c,
      problem: state.teams.length ? dishProblem(state, i) : null,
      dishes: state.teams.map((t) => ({ color: t.color, votes: votesFor(state, t.id, i).length })),
    })),
    ...timersView(state, now),
    colors: COLORS,
    frozen: !!state.frozen,
    revealed: state.revealed,
    places: state.teams.length ? podium(state).map((p) => p.place) : [],
  };
}
