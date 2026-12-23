// The control desk: one screen that never scrolls. What matters right now is in the middle, the areas to go into around it.
import { cloche } from './common.js';
import {
  AREAS, allClosed, chair, counts, covers, gauge, gaugeButton, isActive, meter, minute, nameless, nextPlace, openCourse, paintOf,
  revealButtons, revealText, timeText, timerClass, timerWord, todo, toggle,
} from './admin-parts.js';

const EMPTY = '#a5695a';

// Every area shows its own state: a few words, a picture, and whether the words ask for attention.
const TILES = {
  courses(s) {
    const word = (c) => ({ pending: 'Not started', open: `${c.votes} of ${c.expected}`, closed: 'Closed' })[c.status];
    return ['', `<div class="lines">${s.courses.map((c) => `<div class="${c.status}"><span>${c.name}<em>${word(c)}</em></span>${meter(c)}</div>`).join('')}</div>`];
  },
  timers(s) {
    const running = s.timers.filter((t) => t.status === 'running').length;
    const text = running ? `${running} running` : s.timers.every((t) => t.status === 'done') ? 'All done' : 'None running';
    return [text, `<div class="dials">${s.timers.map((t) => `<div class="${timerClass(t)}"><div class="gauge">${gauge(t)}</div><small>${t.name}</small></div>`).join('')}</div>`];
  },
  reveal: (s) => [s.revealed ? `${s.revealed} shown` : allClosed(s) ? 'Ready' : 'Not yet', covers(s)],
  teams(s) {
    const n = s.teams.length;
    const open = s.teams.filter(todo).length;
    const half = Math.ceil(n / 2);
    const domes = n ? s.teams.map((t) => `<span class="${todo(t) ? 'mark' : ''}">${cloche(t.color)}</span>`) : Array(3).fill(`<span class="nobody">${cloche('')}</span>`);
    return [!n ? 'Not set' : open ? `${open} unfinished` : `${n} ready`,
      `<div class="domes" style="--n:${n > 6 ? half : n || 3};--m:${n > 4 ? half : n || 3}">${domes.join('')}</div>`, !n || open > 0];
  },
  judges(s) {
    const n = s.judges.length;
    const columns = n > 20 ? Math.ceil(n / 3) : n > 8 ? Math.ceil(n / 2) : n || 5;
    return [n ? `${s.judges.filter((j) => j.joined).length} of ${n} joined` : 'Not set',
      `<div class="chairs" style="--n:${columns}">${(n ? s.judges : Array(5).fill({})).map((j) => chair(j.joined)).join('')}</div>`, !n];
  },
  links(s) {
    const colors = s.teams.length ? s.teams.map((t) => paintOf(t.color)) : Array(5).fill(EMPTY);
    const bars = (x, width, y) => colors.map((c, i) => `<rect x="${(x + (i * width) / colors.length).toFixed(1)}" y="${y}" width="${((width / colors.length) * 0.7).toFixed(1)}" height="14" fill="${c}"/>`).join('');
    const line = `fill="#14070b" stroke="${EMPTY}" stroke-width="2"`;
    return ['', `<div class="outs"><span><svg viewBox="0 0 30 50" aria-hidden="true"><rect x="2" y="2" width="26" height="46" rx="5" ${line}/>${bars(6, 19, 26)}</svg>Viewers</span><span><svg viewBox="0 0 80 50" aria-hidden="true"><path d="M28 48h24" ${line}/><rect x="2" y="2" width="76" height="40" rx="3" ${line}/>${bars(12, 58, 24)}</svg>Big screen</span></div>`];
  },
};

export function tile(s, area) {
  const [text, picture, hot] = TILES[area](s);
  return `<span class="cap"><b>${AREAS[area]}</b><i class="${hot ? 'hot' : ''}">${text}</i></span><span class="pic">${picture}</span>`;
}

function nextStep(s) {
  const box = (key, title, line, buttons, { side = '', more = '' } = {}) =>
    `<div class="step" data-key="${key}"><div class="title"><h2>${title}</h2>${side}</div><p class="say">${line}</p>${more}<div class="btns">${buttons}</div></div>`;
  const frozen = s.frozen ? ' Public scores are frozen.' : '';
  if (!s.teams.length) return box('teams', 'Start with the teams', 'Choose how many are cooking. Colors are handed out at random.', '<button class="go" data-go="teams">Set the teams</button>');
  if (!s.judges.length) return box('judges', 'Now the judges', 'Each judge gets a card to scan.', '<button class="go" data-go="judges">Set the judges</button>');
  const open = openCourse(s);
  if (open >= 0) {
    const c = s.courses[open];
    return box(`open${open}`, c.name, `Voting is open.${frozen}`, `<button class="go" data-do="close-course" data-course="${open}">Close voting</button>`,
      { side: `<span class="say">${c.votes} of ${c.expected} votes</span>`, more: meter(c) + counts(s, c) });
  }
  const next = s.courses.findIndex((c) => c.status === 'pending');
  if (next >= 0 && !s.revealed) {
    const { name, problem } = s.courses[next];
    if (problem) return box(`dishes${next}`, name, problem, '<button class="go" data-go="teams">Name the dishes</button>');
    return box(`next${next}`, name, `Voting hasn’t started.${frozen}`, `<button class="go" data-do="open-course" data-course="${next}">Open voting</button>`);
  }
  const title = !s.revealed ? 'Time for the reveal' : nextPlace(s) ? 'The reveal is on' : 'We have a winner';
  const buttons = nameless(s) && !s.revealed ? '<button class="go" data-go="teams">Name the teams</button>' : revealButtons(s);
  return box('reveal', title, revealText(s), buttons, { more: covers(s) });
}

function nextTimer(s) {
  const t = s.upcoming;
  if (!t) return '<div class="soonest" data-key="none"><h2>All timers are done</h2></div>';
  return `<div class="soonest ${timerClass(t)}" data-key="timer${t.course}">${gaugeButton(t)}<div class="side"><h2>${t.name}</h2><p class="say">${timerWord(t)}</p><div class="btns">${toggle(t, t.status === 'paused' ? 'go' : 'plain')}${minute(t, 1)}</div></div></div>`;
}
export const now = (s) => nextStep(s) + nextTimer(s);

/** On every page: the running timers and the open course stay within reach. */
export function bar(s) {
  const timers = s.timers.filter(isActive).sort((a, b) => (a !== s.upcoming) - (b !== s.upcoming) || a.course - b.course);
  const open = openCourse(s);
  const c = s.courses[open];
  return `<button class="plain back" data-go="">← Desk</button>${timers.map((t, i) => {
    const running = t.status === 'running';
    return `<button class="seg ${timerClass(t)} ${i ? 'extra' : ''}" data-key="timer${t.course}" data-do="${running ? 'pause' : 'start'}-timer" data-course="${t.course}"><span>${t.name} <span data-time="${t.course}">${timeText(t)}</span></span><b>${running ? 'Pause' : 'Resume'}</b></button>${i ? '' : minute(t, 1, 'plain add')}`;
  }).join('')}${c ? `<button class="seg open" data-key="open" data-do="close-course" data-course="${open}"><span>${c.name} <span>${c.votes}/${c.expected}</span></span><b>Close voting</b></button>` : ''}`;
}
