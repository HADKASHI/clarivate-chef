import { app, cloche, esc, live, logo, post } from './common.js';
import { qrcode } from './qrcode.mjs';
import { timersCard } from './timers-admin.js';

const COURSES = ['Appetizer', 'Main course', 'Dessert'];
const $ = (id) => document.getElementById(id);
const PLACE = { 1: 'the winner', 2: 'second place', 3: 'third place' };
let state, lifting, updateTimers;

function login() {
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

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 5000);
}
async function act(action, body, done) {
  try {
    await post(`admin/${action}`, body);
    if (done) toast(done);
    return true;
  } catch (error) {
    toast(error.message);
    return false;
  }
}

function ask(title, line, button, word) {
  const d = $('ask');
  d.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2><p class="soft">${esc(line)}</p>
    ${word ? `<input id="word" aria-label="Type ${word} to confirm" placeholder="Type ${word}" autocomplete="off" autocapitalize="characters">` : ''}
    <div class="row"><button class="go" value="yes" ${word ? 'disabled' : ''}>${esc(button)}</button><button class="plain" value="no" formnovalidate>Cancel</button></div></form>`;
  if (word) $('word').oninput = () => (d.querySelector('.go').disabled = $('word').value.trim().toUpperCase() !== word);
  d.returnValue = 'no';
  d.showModal();
  return new Promise((r) => d.addEventListener('close', () => r(d.returnValue === 'yes'), { once: true }));
}

const qr = (text) => {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  return `<div class="qr">${code.createSvgTag({ scalable: true, margin: 8 })}</div>`;
};

function build() {
  const link = (path, title, line) => `<div class="card"><h3>${title}</h3><p class="soft">${line}</p>${qr(location.origin + path)}<a class="link" href="${path || '/'}" target="_blank" rel="noopener">${location.host}${path}</a></div>`;
  app.innerHTML = `<div class="desk"><header><h1>Run the show</h1>${logo}</header>
    <div id="timers"></div><div id="courses" class="grid"></div><div id="finale" class="grid"></div>
    <section><h2>Teams and dishes</h2><p class="soft">Viewers see only colors and scores. Judges also see dish names, so leave out anything that hints at the cook. Team names stay with you until the reveal. Changes save when you leave a field.</p>
      <div class="row" id="set-teams"><label for="team-count">How many teams?</label><input id="team-count" class="count" type="number" min="2" max="10" value="6"><button class="go" data-do="set-teams">Set teams</button></div><div id="teams" class="grid"></div></section>
    <section class="cards"><h2>Judges</h2><p class="soft">Each judge scans one card. Shuffle the printed cards and let judges draw one, so even you don't know who has which. A card's code disappears from here once it's used.</p>
      <div class="row" id="set-judges"><label for="judge-count">How many judges?</label><input id="judge-count" class="count" type="number" min="1" max="40" value="5"><button class="go" data-do="set-judges">Set judges</button></div>
      <div class="row" id="print" hidden><button class="plain" data-do="print">Print cards</button></div><div id="judges" class="seats"></div></section>
    <section><h2>Links to share</h2><div class="grid">${link('', 'Viewers', 'For everyone. Live scores and the reveal.')}${link('/screen', 'Big screen', 'For the projector. Hides a course until its voting closes.')}</div></section>
    <section><h2>Reset</h2><div class="grid"><div class="card"><h3>Clear votes</h3><p class="soft">Use this after testing. Deletes all votes, closes every course and undoes the reveal. Timers go back to ready. Teams, dishes and judge cards stay.</p><div class="row"><button class="plain" data-do="clear-votes">Clear votes</button></div></div>
      <div class="card"><h3>Start over</h3><p class="soft">Deletes everything, including teams and judge cards. Printed cards stop working.</p><div class="row"><button class="plain" data-do="start-over">Start over</button></div></div></div></section>
    </div><dialog id="ask"></dialog><div id="toast" role="status" hidden></div>`;
}

const missing = (c) => c.expected - c.votes;
function courseCards(s) {
  return s.courses
    .map((c, i) => {
      const gaps = c.dishes.filter((d) => d.votes < s.judges.length).map((d) => `${d.color} ${d.votes}/${s.judges.length}`);
      const label = { pending: 'Not started', open: 'Voting is open', closed: 'Closed' }[c.status];
      const button = c.status === 'open'
        ? `<button class="go" data-do="close-course" data-course="${i}">Close voting</button>`
        : `<button class="${c.status === 'closed' ? 'plain' : 'go'}" data-do="open-course" data-course="${i}" ${s.revealed || s.courses.some((x) => x.status === 'open') ? 'disabled' : ''}>${c.status === 'closed' ? 'Reopen' : 'Open voting'}</button>`;
      return `<div class="card ${c.status === 'open' ? 'live' : ''}"><h3>${c.name}</h3><p>${label}</p><div class="meter"><i style="width:${c.expected ? Math.min(100, (c.votes / c.expected) * 100) : 0}%"></i></div>
        <p class="soft">${c.votes} of ${c.expected} votes${c.status !== 'pending' && gaps.length ? `. Missing: ${gaps.join(', ')}` : ''}</p><div class="row">${button}</div></div>`;
    })
    .join('');
}

function finaleCards(s) {
  const ready = s.courses.every((c) => c.status === 'closed');
  const next = s.places[s.revealed];
  const text = !ready ? 'Available once all three courses are closed.'
    : !s.revealed ? 'Shows the top three on every screen, one click at a time, ending with the winner.'
    : next ? `Every screen is waiting for ${PLACE[next]}.`
    : 'Every screen is showing the winner and the course awards.';
  return `<div class="card"><h3>Freeze the scores</h3><p class="soft">${s.frozen ? 'Viewers still see the scores from when you froze them. Votes keep counting.' : 'Stops the public scoreboard from updating, to keep the ending a surprise.'}</p><div class="row"><button class="plain" data-do="freeze" ${s.revealed ? 'disabled' : ''}>${s.frozen ? 'Unfreeze' : 'Freeze'}</button></div></div>
    <div class="card ${s.revealed ? 'live' : ''}"><h3>The reveal</h3><p class="soft">${text}</p><div class="row">${next ? `<button class="go" data-do="reveal" ${ready && !lifting ? '' : 'disabled'}>Reveal ${PLACE[next]}</button>` : ''}${s.revealed ? '<button class="plain" data-do="undo-reveal">Undo</button>' : ''}</div></div>`;
}

function hints(t) {
  const words = t.name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && w !== 'the' && w !== 'and');
  if (t.dishes.some((d) => words.some((w) => d.toLowerCase().includes(w)))) return 'A dish name contains part of the team name, which could give it away.';
  return t.name ? '' : 'Needs a team name before the reveal.';
}
const teamCard = (t, i, s) => {
  const field = (name, label, value, max) => `<label>${label}<input name="${name}" value="${esc(value)}" maxlength="${max}" autocomplete="off"></label>`;
  const option = (c) => {
    const holder = s.teams.findIndex((x) => x.color === c && x !== t);
    if (holder < 0) return `<option value="${c}" ${c === t.color ? 'selected' : ''}>${c}</option>`;
    return `<option value="${c}">${c} (swap with team ${holder + 1})</option>`;
  };
  return `<form class="card team" data-id="${t.id}"><h3>Team ${i + 1}</h3><div class="who">${cloche(t.color)}<select name="color" aria-label="Color for team ${i + 1}">${s.colors.map(option).join('')}</select></div>
    ${field('name', 'Team name (secret)', t.name, 40)}${COURSES.map((c, n) => field(`d${n}`, c, t.dishes[n], 60)).join('')}
    ${hints(t) ? `<p class="warn">${hints(t)}</p>` : ''}</form>`;
};

const seat = (j) =>
  j.joined
    ? `<div class="seat in"><h3>Judge ${j.n}</h3><p>Joined ✓</p><div class="row" style="justify-content:center"><button class="plain" data-do="replace-card" data-id="${j.id}" data-n="${j.n}">New card</button></div></div>`
    : `<div class="seat"><h3>Judge ${j.n}</h3>${qr(`${location.origin}/judge#${j.code}`)}<p class="code">${j.code.slice(0, 4)}-${j.code.slice(4)}</p><p class="soft">${location.host}/judge</p></div>`;

// Redraw a part only when it changed, and never under someone who is typing in it.
const drawn = {};
function draw(id, html) {
  if (drawn[id] === html || (id === 'teams' && $('teams').contains(document.activeElement))) return;
  drawn[id] = html;
  $(id).innerHTML = html;
}
function render() {
  if (!$('courses')) {
    for (const k in drawn) delete drawn[k];
    build();
    $('teams').addEventListener('focusout', () => setTimeout(render, 400));
    updateTimers = timersCard($('timers'), act);
  }
  $('set-teams').hidden = state.teams.length > 0;
  $('set-judges').hidden = state.judges.length > 0;
  $('print').hidden = !state.judges.some((j) => !j.joined);
  updateTimers(state);
  draw('courses', courseCards(state));
  draw('finale', finaleCards(state));
  draw('teams', state.teams.map((t, i) => teamCard(t, i, state)).join(''));
  draw('judges', state.judges.map(seat).join(''));
}

app.addEventListener('submit', (e) => e.target.matches('.team') && e.preventDefault());
app.addEventListener('change', async (e) => {
  const form = e.target.closest('.team');
  if (!form) return;
  const f = new FormData(form);
  const saved = await act('save-team', { id: Number(form.dataset.id), name: f.get('name'), color: f.get('color'), dishes: [0, 1, 2].map((i) => f.get(`d${i}`)) });
  if (e.target.name === 'color') e.target.blur();
  if (!saved) drawn.teams = null;
});

app.addEventListener('click', async (e) => {
  const button = e.target.closest('[data-do]');
  if (!button) return;
  const action = button.dataset.do;
  const id = Number(button.dataset.id);
  const course = Number(button.dataset.course);
  const { n } = button.dataset;
  const name = COURSES[course];
  if (action === 'print') return print();
  if (action === 'set-teams' || action === 'set-judges') {
    const what = action === 'set-teams' ? 'team' : 'judge';
    const field = $(`${what}-count`);
    if (!field.reportValidity()) return;
    const count = Number(field.value);
    const line = `You can't change this number later, unless you start over.${what === 'team' ? ' Each team gets a random color, and you fill in names and dishes next.' : ''}`;
    if (await ask(`Set ${count} ${what}${count === 1 ? '' : 's'}?`, line, `Set ${what}s`)) act(action, { count });
    return;
  }
  if (action === 'freeze') return act(action, { on: !state.frozen });
  if (action === 'open-course') {
    if (state.courses[course].status === 'closed' && !(await ask(`Reopen ${name.toLowerCase()}?`, 'Judges will be able to vote and change their votes again.', 'Reopen'))) return;
    return act(action, { course }, `${name} voting is open.`);
  }
  if (action === 'close-course') {
    const gap = missing(state.courses[course]);
    const line = gap > 0 ? `${gap} votes are still missing. Dishes are averaged over the votes they have.` : 'Every judge has voted on every dish.';
    if (await ask(`Close ${name.toLowerCase()} voting?`, line, 'Close voting')) act(action, { course }, `${name} is closed.`);
    return;
  }
  if (action === 'reveal') {
    if (!state.revealed && !(await ask(`Start with ${PLACE[state.places[0]]}?`, 'Every phone and the big screen will switch to the reveal. After this, each click reveals the next place right away.', 'Start the reveal'))) return;
    // Hold the button while the dome lifts, so a double click can't give away the next place.
    clearTimeout(lifting);
    lifting = setTimeout(() => ((lifting = null), render()), 4000);
    render();
    return act(action, { step: state.revealed + 1 });
  }
  if (action === 'undo-reveal') {
    if (await ask('Undo the reveal?', 'Every screen goes back to the scoreboard, and the reveal starts from the beginning.', 'Undo')) act('reveal', { step: 0 });
    return;
  }
  if (action === 'replace-card') {
    if (await ask(`New card for judge ${n}?`, 'Their old card and phone stop working. Their votes still count, and stay hidden from whoever uses the new card.', 'Make a new card')) act(action, { id });
    return;
  }
  if (action === 'clear-votes' && (await ask('Clear all votes?', 'This cannot be undone. Teams, dishes and judge cards stay.', 'Clear votes', 'CLEAR'))) act(action, { confirm: 'CLEAR' }, 'Votes cleared. Ready to go.');
  if (action === 'start-over' && (await ask('Delete everything?', 'This cannot be undone. Teams, dishes, judge cards and votes are all deleted.', 'Start over', 'START OVER'))) act(action, { confirm: 'START OVER' }, 'Everything is cleared.');
});

const start = () => live('admin', { onState: (s) => ((state = s), render()), onDenied: login });
start();
