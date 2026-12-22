// The contest rules: who may see what, and who wins. Pure functions, no I/O.
//
// state = {
//   teams:  [{ id, name, color, dishes: [name, name, name] }], color is null until the Admin picks one
//   judges: [{ id, n, code, joined }],
//   votes:  [{ judge, team, course, score, hidden }],
//   status: ['pending' | 'open' | 'closed', x3],
//   frozen: null | { scores: { 'team:course': number | null }, status: [...] },
//   revealed: boolean,
// }

export const COURSES = ['Appetizer', 'Main course', 'Dessert'];
export const COLORS = ['Red', 'Blue', 'Green', 'Yellow', 'Purple', 'Orange', 'Pink', 'Teal', 'White', 'Brown'];
export const MIN_VOTES_WHILE_OPEN = 3;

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

/** For Viewers. Never contains a Team name before the Reveal. `big` also hides scores of an open Course. */
export function publicView(state, { big = false } = {}) {
  const shown = state.frozen ?? freeze(state);
  const teams = state.teams.filter((t) => t.color).map((t) => {
    const dishes = t.dishes.map((name, c) => ({
      name,
      votes: votesFor(state, t.id, c).length,
      score: big && shown.status[c] !== 'closed' ? null : (shown.scores[`${t.id}:${c}`] ?? null),
    }));
    return { id: t.id, color: t.color, dishes, total: round(sum(dishes.map((d) => d.score ?? 0))) };
  });
  teams.sort((a, b) => b.total - a.total || a.id - b.id);
  return {
    courses: courseProgress(state),
    judges: state.judges.length,
    frozen: !!state.frozen,
    teams,
    result: state.revealed ? result(state) : null,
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
  return { winners: standings.filter((t) => compare(t, standings[0]) === 0), standings, awards };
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
            return { team: t.id, color: t.color, name: t.dishes[course], voted: !!vote, score: vote && !vote.hidden ? vote.score : null };
          }),
    winners: state.revealed ? result(state).winners.map((t) => ({ name: t.name, color: t.color })) : null,
  };
}

/** For the Admin: everything needed to run the event, but no Votes. A Judge's code disappears once they join. */
export function adminView(state) {
  return {
    teams: state.teams,
    judges: state.judges.map((j) => ({ id: j.id, n: j.n, joined: j.joined, code: j.joined ? null : j.code })),
    courses: courseProgress(state).map((c, i) => ({
      ...c,
      dishes: state.teams.map((t) => ({ color: t.color, votes: votesFor(state, t.id, i).length })),
    })),
    colors: COLORS,
    frozen: !!state.frozen,
    revealed: state.revealed,
  };
}
