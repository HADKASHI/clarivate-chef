// Pieces that several admin pages show. `s` is always the state from the server, with its timers read at this moment.
import { PAINT, cloche, dome, plate } from './common.js';
import { qrcode } from './qrcode.mjs';
import { clock, heat } from './timers.js';

export const AREAS = { courses: 'Courses', timers: 'Timers', reveal: 'The reveal', teams: 'Teams', judges: 'Judges', links: 'Links and reset' };
export const PLACE = { 1: 'the winner', 2: 'second place', 3: 'third place' };

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : word === 'dish' ? 'es' : 's'}`;
export const openCourse = (s) => s.courses.findIndex((c) => c.status === 'open');
export const allClosed = (s) => s.courses.every((c) => c.status === 'closed');
export const nameless = (s) => s.teams.filter((t) => !t.name).length;
export const nextPlace = (s) => s.places[s.revealed];

const code = {};
export function qr(text) {
  if (code[text]) return code[text];
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return (code[text] = `<div class="qr">${q.createSvgTag({ scalable: true, margin: 8 })}</div>`);
}

/** Whether a dish name contains part of the team name, which would tell the judges who cooked it. */
export function givesAway(team) {
  const words = team.name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && w !== 'the' && w !== 'and');
  return team.dishes.some((d) => words.some((w) => d.toLowerCase().includes(w)));
}
export function todo(team) {
  if (!team.name) return 'Needs a name';
  if (givesAway(team)) return 'A dish gives the name away';
  const empty = team.dishes.filter((d) => !d).length;
  return empty ? `${plural(empty, 'dish')} missing` : '';
}

// ---- courses ----
export const meter = (c) => `<div class="meter"><i style="width:${c.expected ? Math.min(100, (c.votes / c.expected) * 100) : 0}%"></i></div>`;
export const counts = (s, c) => `<div class="counts" style="--n:${c.dishes.length};--m:${c.dishes.length > 6 ? Math.ceil(c.dishes.length / 2) : c.dishes.length}">${c.dishes.map((d) =>
  `<span class="${d.votes < s.judges.length ? 'lack' : ''}">${cloche(d.color)}<span class="sr">${d.color} </span>${d.votes}/${s.judges.length}</span>`).join('')}</div>`;

// ---- timers ----
export const isActive = (t) => t.status === 'running' || t.status === 'paused';
export const isUrgent = (t) => t.status === 'running' && heat(t) > 0;
export const timerClass = (t) => `${t.status}${isUrgent(t) ? ' urgent' : ''}`;
export const timerWord = (t) => (isUrgent(t) ? 'Last minute' : { ready: 'Ready to start', running: 'Running', paused: 'Paused', done: 'Finished' }[t.status]);
export const timeText = (t) => (t.status === 'done' ? 'Done' : clock(t.left));
/** How much of the ring is filled, as the dash pattern of a circle that is 100 around. */
export const ring = (t) => `${(t.status === 'done' ? 0 : Math.min(100, t.left / (t.duration * 10))).toFixed(1)} 200`;

const TICKS = [0, 1, 2, 4, 5, 6, 7, 8, 10, 11].map((i) => `<path d="M50 11v5" transform="rotate(${i * 30} 50 50)"/>`).join('');
/** Goes inside a `.gauge`. The time and the ring carry the course, so admin.js can move them between two updates. */
export const gauge = (t) => {
  const length = timeText(t).length;
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><circle class="disc" cx="50" cy="50" r="46"/><circle class="track" cx="50" cy="50" r="45"/><circle class="fill" cx="50" cy="50" r="45" pathLength="100" transform="rotate(-90 50 50)" data-ring="${t.course}" stroke-dasharray="${ring(t)}"/><g class="ticks">${TICKS}</g></svg><span class="t ${length > 6 ? 'longest' : length > 5 ? 'long' : ''}" data-time="${t.course}">${timeText(t)}</span>`;
};
export const gaugeButton = (t) => `<button class="gauge" data-do="edit-timer" data-course="${t.course}" aria-label="Change the ${t.name.toLowerCase()} time">${gauge(t)}<span class="edit">Edit</span></button>`;
export const toggle = (t, style) => `<button class="${style} main" data-do="${t.status === 'running' ? 'pause' : 'start'}-timer" data-course="${t.course}">${{ running: 'Pause', paused: 'Resume', ready: 'Start' }[t.status]}</button>`;
/** One minute less is off in the last minute: it would all but end the timer. */
export const minute = (t, n, style = 'plain') => `<button class="${style}" data-do="add-time" data-course="${t.course}" data-seconds="${n * 60}" ${n < 0 && t.left <= 60000 ? 'disabled' : ''}>${n > 0 ? '+' : '−'}1 min</button>`;

// ---- people and places ----
export const chair = (taken) => `<svg viewBox="0 0 24 30" aria-hidden="true">${taken
  ? '<path d="M1.5 30c0-6 4-8.5 10.5-8.5S22.5 24 22.5 30z" fill="#ff6b2c"/><path d="M7 14h10v4a5 5 0 0 1-10 0z" fill="#f0b36a"/><path d="M6.5 14.5V11a4 4 0 0 1 .7-7.6 5.5 5.5 0 0 1 9.6 0A4 4 0 0 1 17.5 11v3.500z" fill="#fff"/>'
  : '<path d="M6.5 17V6a3 3 0 0 1 3-3h5a3 3 0 0 1 3 3v11M4 17.500h16M6 17.500V28M18 17.500V28" fill="none" stroke="#a5695a" stroke-width="2" stroke-linecap="round"/>'}</svg>`;

/** The podium under covers, which lift as places are revealed. */
export function covers(s, labels) {
  const places = allClosed(s) && s.places.length ? s.places : [3, 2, 1]; // ties may still come and go while votes do
  const label = { 1: 'Winner', 2: 'Second place', 3: 'Third place' };
  return `<div class="covers" style="--n:${places.length}">${places.map((n, i) => {
    const up = i < s.revealed;
    return `<div><svg class="cover ${up ? 'up' : ''}" viewBox="0 0 120 74" aria-hidden="true"><text x="56" y="56" text-anchor="middle">${n}</text><g class="lid">${dome(up ? '#d59a62' : '#b9b2b4')}</g>${plate}</svg>${labels ? `<p>${label[n]}</p>` : ''}</div>`;
  }).join('')}</div>`;
}
export function revealText(s) {
  const next = nextPlace(s);
  if (!allClosed(s)) return 'Available once all three courses are closed.';
  if (s.revealed) return next ? `Every screen is waiting for ${PLACE[next]}.` : 'Every screen is showing the winner and the course awards.';
  if (nameless(s)) return `${plural(nameless(s), 'team')} still ${nameless(s) === 1 ? 'needs' : 'need'} a name before the reveal.`;
  return 'One click shows one place on every screen, ending with the winner.';
}
export function revealButtons(s) {
  const next = nextPlace(s);
  const ready = allClosed(s) && !nameless(s);
  return `${next ? `<button class="go" data-do="reveal" ${ready ? '' : 'disabled'} aria-disabled="${s.lifting}">Reveal ${PLACE[next]}</button>` : ''}${s.revealed ? '<button class="plain" data-do="undo-reveal">Undo</button>' : ''}`;
}
export const paintOf = (color) => PAINT[color][0];
