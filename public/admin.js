// The admin page: signing in, moving between the control desk and its pages, and what every button does.
import { app, esc, live, logo, post } from './common.js';
import { bar, now, tile } from './admin-desk.js';
import { page } from './admin-pages.js';
import { AREAS, PLACE, isActive, isUrgent, plural, ring, timeText } from './admin-parts.js';
import { morph } from './morph.js';
import { clock, lineUp, parseTime, seconds, serverTime, syncClock } from './timers.js';

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion:reduce)');
let sent; // the last state from the server
let s; // the same, with the timers read at this moment and what this page adds
let area = ''; // the page that is open, '' for the desk
let shown = ''; // the page that is drawn: a closing one stays until it is out of sight
let team = 0; // which team the Teams page shows
let lifting = null; // holds the reveal button while the dome lifts

function login() {
  sent = s = null;
  app.innerHTML = `<form class="login">${logo}<h1>Kitchen office</h1><label for="password">Admin password</label>
    <input id="password" type="password" autocomplete="current-password" required><button class="go">Sign in</button><p class="error" role="alert"></p></form>`;
  app.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await post('admin/login', { password: $('password').value });
      start();
    } catch (error) {
      app.querySelector('.error').textContent = error.message;
    }
  };
}

// ---- drawing ----
function build() {
  app.innerHTML = `<div id="desk"><header><h1>Control desk</h1>${logo}</header><section id="now" aria-label="Right now"></section>
    ${Object.keys(AREAS).map((k) => `<button class="tile" id="tile-${k}" data-go="${k}" style="grid-area:${k}"></button>`).join('')}</div>
    <div id="page" hidden><div id="scroll"></div><nav id="bar" aria-label="Right now"></nav></div>
    <dialog id="ask" aria-labelledby="ask-h"></dialog><div id="toast" role="status" hidden></div>`;
  area = shown = '';
}

let free; // a menu that was just used may be redrawn although it has the focus
function render() {
  if (!sent) return;
  if (!$('desk')) {
    build();
    s = view();
    open(hash(), true);
  }
  s = view();
  for (const k in AREAS) morph($(`tile-${k}`), tile(s, k));
  morph($('now'), now(s));
  if (!shown) return;
  morph($('scroll'), page(s, shown), free);
  morph($('bar'), bar(s));
  $('bar').classList.toggle('bare', s.courses.every((c) => c.status !== 'open') && !s.timers.some(isActive));
}

function view() {
  const line = lineUp(sent.timers, serverTime());
  team = Math.max(0, Math.min(team, sent.teams.length - 1));
  return { ...sent, team, lifting: !!lifting, timers: [...line].sort((a, b) => a.course - b.course), upcoming: line.find((t) => t.status !== 'done') };
}

// Between two messages the timers count down here. Only a change of state redraws the page.
setInterval(() => {
  if (!s || !$('desk')) return;
  const before = s.timers;
  const { timers } = view();
  const ended = timers.find((t, i) => t.status === 'done' && before[i].status === 'running');
  if (ended) toast(`Time is up for ${ended.name.toLowerCase()}.`);
  if (timers.some((t, i) => t.status !== before[i].status || isUrgent(t) !== isUrgent(before[i]))) return render();
  s.timers = timers;
  for (const el of app.querySelectorAll('[data-time]')) {
    const text = timeText(timers[el.dataset.time]);
    if (el.textContent !== text) el.textContent = text;
  }
  for (const el of app.querySelectorAll('[data-ring]')) el.setAttribute('stroke-dasharray', ring(timers[el.dataset.ring]));
}, 200);

// ---- moving between the desk and its pages, which grow out of their area ----
const hash = () => location.hash.slice(1);
const WHOLE = 'inset(0px 0px 0px 0px round 0px)';
function outline(name) {
  const r = $(`tile-${name}`).getBoundingClientRect();
  return `inset(${[r.top, innerWidth - r.right, innerHeight - r.bottom, r.left].map((n) => `${Math.max(0, n)}px`).join(' ')} round 14px)`;
}
let motion;
function open(name, still = calm.matches) {
  if (!Object.hasOwn(AREAS, name)) name = '';
  if (name === area) return;
  const from = area;
  const el = $('page');
  document.activeElement?.blur(); // saves a field that is still being edited
  motion?.cancel();
  area = name;
  $('desk').inert = !!name;
  el.inert = !name;
  if (name) {
    shown = name;
    el.hidden = false;
    render();
    $('scroll').scrollTop = 0;
    if (!still) motion = el.animate([{ clipPath: outline(name), backgroundColor: '#3a1a20' }, { clipPath: WHOLE, backgroundColor: '#1c0a10' }], { duration: 300, easing: 'cubic-bezier(.2,.8,.2,1)' });
    $('page-h').focus({ preventScroll: true });
    return;
  }
  const end = () => {
    el.hidden = true;
    shown = '';
  };
  if (still) end();
  else {
    motion = el.animate([{ clipPath: WHOLE, opacity: 1 }, { clipPath: outline(from), opacity: 1, offset: 0.8 }, { clipPath: outline(from), opacity: 0 }], { duration: 260, easing: 'cubic-bezier(.3,0,.2,1)' });
    motion.onfinish = end;
  }
  $(`tile-${from}`).focus({ preventScroll: true });
}
addEventListener('hashchange', () => {
  if (!s || !$('desk')) return;
  $('ask').close();
  open(hash());
});

// ---- messages and questions ----
let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast') ? ($('toast').hidden = true) : 0), 5000);
}
async function act(action, body, done) {
  try {
    await post(`admin/${action}`, body);
    if (done) toast(done);
    return true;
  } catch (error) {
    if ($('toast')) toast(error.message);
    return false;
  }
}

/** Opens a question and resolves to whether it was answered with yes. `check` may refuse by returning what is wrong. */
function dialog(title, body, button, check) {
  const d = $('ask');
  d.innerHTML = `<form novalidate><h2 id="ask-h">${esc(title)}</h2>${body}<p class="error" role="alert"></p><div class="row"><button class="go">${esc(button)}</button><button type="button" class="plain">Cancel</button></div></form>`;
  return new Promise((resolve) => {
    let yes = false;
    d.querySelector('.plain').onclick = () => d.close();
    d.querySelector('form').onsubmit = async (e) => {
      e.preventDefault();
      const wrong = await check?.();
      if (wrong) return void (d.querySelector('.error').textContent = wrong);
      yes = true;
      d.close();
    };
    d.addEventListener('close', () => resolve(yes), { once: true });
    d.showModal();
  });
}
function ask(title, line, button, word) {
  const field = word ? `<input id="word" aria-label="Type ${word} to confirm" placeholder="Type ${word}" autocomplete="off" autocapitalize="characters">` : '';
  const answer = dialog(title, `<p class="soft">${esc(line)}</p>${field}`, button);
  if (word) {
    const go = $('ask').querySelector('.go');
    go.disabled = true;
    $('word').oninput = () => (go.disabled = $('word').value.trim().toUpperCase() !== word);
  }
  return answer;
}

function editTimer(course) {
  const t = s.timers[course];
  const name = t.name.toLowerCase();
  const time = t.status === 'done' ? t.duration : seconds(t.left);
  const field = (id, label, value, max) => `<label>${label}<input id="${id}" inputmode="numeric" maxlength="${max}" autocomplete="off" value="${value}"></label>`;
  dialog(isActive(t) ? `Time left for ${name}` : `Length of the ${name} timer`,
    `<div class="pair">${field('minutes', 'Minutes', Math.floor(time / 60), 3)}${field('seconds', 'Seconds', String(time % 60).padStart(2, '0'), 2)}</div>`, 'Set time', async () => {
      const total = parseTime($('minutes').value, $('seconds').value);
      if (typeof total === 'string') return total;
      try {
        await post('admin/set-timer', { course, seconds: total });
      } catch (error) {
        return error.message;
      }
    });
  for (const input of [$('minutes'), $('seconds')]) input.onfocus = () => input.select();
  $('minutes').select();
}

// ---- actions, by the name on the button ----
async function setCount(what) {
  const field = $(`${what}-count`);
  if (!field.reportValidity()) return;
  const count = Number(field.value);
  const line = `You can't change this number later, unless you start over.${what === 'team' ? ' Each team gets a random color, and you fill in names and dishes next.' : ''}`;
  if (await ask(`Set ${plural(count, what)}?`, line, `Set ${what}s`)) act(`set-${what}s`, { count });
}

let saving = null; // the team being saved, so leaving it can wait until that worked
async function saveTeam(form) {
  const value = (name) => form.querySelector(`[name=${name}]`).value;
  return act('save-team', { id: Number(form.dataset.id), name: value('name'), color: value('color'), dishes: [0, 1, 2].map((i) => value(`d${i}`)) });
}
/** Saves the field being edited. False if that failed, once: whoever presses again may leave without saving. */
async function settle() {
  if (document.activeElement?.closest('.team')) document.activeElement.blur();
  const saved = await saving;
  saving = null;
  return saved !== false;
}

const DO = {
  'set-teams': () => setCount('team'),
  'set-judges': () => setCount('judge'),
  async 'pick-team'({ index, next }) {
    if (!(await settle())) return;
    team = Number(index);
    render();
    if (next) $('team-h').focus();
  },
  print: () => print(),
  'edit-timer': ({ course }) => editTimer(Number(course)),
  'start-timer': ({ course }) => act('start-timer', { course: Number(course) }),
  'pause-timer': ({ course }) => act('pause-timer', { course: Number(course) }),
  'add-time': ({ course, seconds: more }) => act('add-time', { course: Number(course), seconds: Number(more) }),
  async 'reset-timer'({ course }) {
    const t = s.timers[course];
    if (isActive(t) && !(await ask(`Reset the ${t.name.toLowerCase()} timer?`, `It stops and goes back to ${clock(t.duration * 1000)}.`, 'Reset'))) return;
    act('reset-timer', { course: Number(course) });
  },
  'start-all-timers': () => act('start-all-timers', {}, 'All ready timers are running.'),
  freeze: () => act('freeze', { on: !s.frozen }, s.frozen ? 'Public scores are updating again.' : 'Public scores are frozen.'),
  async 'open-course'({ course }) {
    const { name, status } = s.courses[course];
    if (status === 'closed' && !(await ask(`Reopen ${name.toLowerCase()}?`, 'Judges will be able to vote and change their votes again.', 'Reopen'))) return;
    act('open-course', { course: Number(course) }, `${name} voting is open.`);
  },
  async 'close-course'({ course }) {
    const { name, expected, votes } = s.courses[course];
    const gap = expected - votes;
    const line = gap > 0 ? `${plural(gap, 'vote')} ${gap === 1 ? 'is' : 'are'} still missing. Dishes are averaged over the votes they have.` : 'Every judge has voted on every dish.';
    if (await ask(`Close ${name.toLowerCase()} voting?`, line, 'Close voting')) act('close-course', { course: Number(course) }, `${name} is closed.`);
  },
  async reveal() {
    if (!s.revealed && !(await ask(`Start with ${PLACE[s.places[0]]}?`, 'Every phone and the big screen will switch to the reveal. After this, each click reveals the next place right away.', 'Start the reveal'))) return;
    // Hold the button while the dome lifts, so a double click can't give away the next place.
    const release = () => {
      clearTimeout(lifting);
      lifting = null;
      render();
    };
    const step = s.revealed + 1;
    lifting = setTimeout(release, 4000);
    render();
    if (!(await act('reveal', { step }))) release();
  },
  async 'undo-reveal'() {
    if (await ask('Undo the reveal?', 'Every screen goes back to the scoreboard, and the reveal starts from the beginning.', 'Undo the reveal')) act('reveal', { step: 0 });
  },
  async 'replace-card'({ id, n }) {
    if (await ask(`New card for judge ${n}?`, 'Their old card and phone stop working. Their votes still count, and stay hidden from whoever uses the new card.', 'Make a new card')) act('replace-card', { id: Number(id) });
  },
  async 'clear-votes'() {
    if (await ask('Clear all votes?', 'This cannot be undone. Teams, dishes and judge cards stay.', 'Clear votes', 'CLEAR')) act('clear-votes', { confirm: 'CLEAR' }, 'Votes cleared. Ready to go.');
  },
  async 'start-over'() {
    if (await ask('Delete everything?', 'This cannot be undone. Teams, dishes, judge cards and votes are all deleted.', 'Start over', 'START OVER')) act('start-over', { confirm: 'START OVER' }, 'Everything is cleared.');
  },
};

app.addEventListener('click', async (e) => {
  const link = e.target.closest('[data-go]');
  if (link) {
    if (await settle()) location.hash = link.dataset.go || 'desk';
    return;
  }
  const button = e.target.closest('[data-do]');
  if (button && button.getAttribute('aria-disabled') !== 'true') DO[button.dataset.do](button.dataset);
});
app.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !e.target.matches('.count')) return;
  e.preventDefault(); // or the same press would also answer the question
  setCount(e.target.id.split('-')[0]);
});
app.addEventListener('change', (e) => {
  const form = e.target.closest('.team');
  if (!form) return;
  if (e.target.matches('select')) free = e.target;
  saving = saveTeam(form);
});
for (const event of ['pointerdown', 'keydown']) app.addEventListener(event, () => (free = null), true);

const start = () => live('admin', {
  onState(state) {
    syncClock(state.now);
    sent = state;
    render();
  },
  onDenied: login,
});
start();
