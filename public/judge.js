import { app, cloche, esc, live, logo, paint, post } from './common.js';

let state, current, busy = false, message = '';
const picks = new Map(); // scores chosen but not sent yet, by course and team
const key = (d) => `${state.course.index}:${d.team}`;

function login(error = '') {
  app.innerHTML = `<form class="login">${logo}<h1>Judges only</h1><label for="code">Scan your judge card, or type its code</label>
    <input id="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12" required><button class="go">Take my seat</button><p class="error" role="alert"></p></form>`;
  app.querySelector('.error').textContent = error;
  app.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    join(document.getElementById('code').value);
  };
}

async function join(code) {
  try {
    await post('judge/login', { code });
    start();
  } catch (e) {
    login(e.message);
  }
}

const waiting = (color, title, line) => `<div class="judge">${logo}<div class="wait">${cloche(color)}<h1>${title}</h1><p class="soft">${line}</p></div></div>`;

function render() {
  const focus = document.activeElement?.dataset?.key;
  const s = state;
  if (s.winners) {
    const names = s.winners.map((w) => esc(w.name)).join(' and ');
    app.innerHTML = waiting(s.winners[0].color, `${names} ${s.winners.length > 1 ? 'win' : 'wins'}`, 'Thank you for judging Season 3.');
    return;
  }
  if (!s.course) {
    app.innerHTML = s.finished
      ? waiting('', 'All votes are in', 'Thank you. The winner will appear here at the reveal.')
      : waiting('', `Welcome, judge ${s.n}`, 'Voting is closed right now. Keep this page open, and the dishes will appear when it opens.');
    return;
  }
  let d = s.dishes.find((x) => x.team === current);
  if (!d) {
    d = s.dishes.find((x) => !x.voted) ?? s.dishes[0];
    current = d.team;
  }
  const pick = picks.get(key(d)) ?? d.score ?? 0;
  const saved = d.voted && (pick === d.score || !pick);
  const next = s.dishes.find((x) => !x.voted && x.team !== d.team);
  const left = s.dishes.filter((x) => !x.voted).length;
  const label = saved ? (next ? 'Next dish' : 'All done') : pick ? `${d.voted ? 'Change to' : 'Send my'} ${pick}` : 'Pick a score';
  const note = saved
    ? `Vote saved. You can change it until voting closes.${left ? ` ${left} left to rate.` : ''}`
    : 'Your vote is anonymous. The app never shows who gave which score.';
  const numbers = Array.from({ length: 10 }, (_, i) => {
    const a = ((-162 + i * 36) * Math.PI) / 180;
    return `<button data-key="n${i + 1}" data-n="${i + 1}" aria-pressed="${pick === i + 1}" style="--x:${Math.sin(a)};--y:${-Math.cos(a)}">${i + 1}</button>`;
  }).join('');
  app.innerHTML = `<div class="judge">${logo}
    <div class="pick">${s.dishes.map((x) => `<button data-key="t${x.team}" data-team="${x.team}" style="${paint(x.color)}" aria-label="${x.color}${x.voted ? ', voted' : ''}" aria-pressed="${x === d}">${x.voted ? '✓' : ''}</button>`).join('')}</div>
    <h1>${esc(d.name || `The ${d.color} dish`)}</h1><p class="soft">${d.color}, ${s.course.name.toLowerCase()}</p>
    <div class="knob" style="--v:${pick};--r:${pick ? -162 + (pick - 1) * 36 : -180}deg">${numbers}<div class="dial"><span aria-hidden="true">${pick || (d.voted ? '✓' : '?')}</span></div></div>
    <button class="go" data-key="go" id="go" ${busy || (!pick && !saved) || (saved && !next) ? 'disabled' : ''}>${label}</button>
    <p class="${message ? 'error' : 'soft'}" role="status" style="margin-top:12px">${esc(message || note)}</p></div>`;
  if (focus) app.querySelector(`[data-key="${focus}"]`)?.focus({ preventScroll: true });

  app.querySelector('#go').onclick = async () => {
    if (saved) {
      current = next.team;
      message = '';
      return render();
    }
    busy = true;
    render();
    const slot = key(d);
    try {
      await post('judge/vote', { team: d.team, course: s.course.index, score: pick });
      // The live update may still be on its way, so show the vote as saved now.
      const mine = state.course?.index === s.course.index && state.dishes.find((x) => x.team === d.team);
      if (mine) Object.assign(mine, { voted: true, score: pick });
      picks.delete(slot);
      message = '';
    } catch (e) {
      message = e.message;
    }
    busy = false;
    render();
  };
}

app.addEventListener('click', (e) => {
  const { n, team } = e.target.closest('button')?.dataset ?? {};
  if (busy || !(n || team)) return;
  if (n) picks.set(`${state.course.index}:${current}`, Number(n));
  else current = Number(team);
  message = '';
  render();
});

function start() {
  live('judge', {
    onState(s) {
      if (s.course?.index !== state?.course?.index) current = null;
      if (!s.course) picks.clear();
      state = s;
      render();
    },
    onDenied: () => login(),
  });
}

// The card's QR code opens /judge#CODE. The part after # never reaches a server log.
const card = location.hash.slice(1);
if (card) {
  history.replaceState(null, '', '/judge');
  join(card);
} else start();
addEventListener('hashchange', () => location.reload());
