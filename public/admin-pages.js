// The page behind each area of the control desk.
import { cloche, esc } from './common.js';
import {
  AREAS, allClosed, chair, counts, covers, gaugeButton, givesAway, meter, minute, nameless, openCourse, plural, qr, revealButtons,
  revealText, timerClass, timerWord, todo, toggle,
} from './admin-parts.js';

const address = (path) => `<span class="nb">${location.host}</span>${path ? `<span class="nb">${path}</span>` : ''}`;
const setter = (what, start, min, max, line) => `<div data-key="set-${what}"><p class="soft lead">${line}</p><div class="row"><label for="${what}-count">How many ${what}s?</label>
  <input id="${what}-count" class="count" type="number" inputmode="numeric" min="${min}" max="${max}" value="${start}" required><button class="go" data-do="set-${what}s">Set ${what}s</button></div></div>`;

function courseCard(s, c, i) {
  const open = openCourse(s);
  const why = s.revealed ? 'Undo the reveal to change this.'
    : !s.teams.length || !s.judges.length ? 'Set the teams and judges first.'
    : open >= 0 && open !== i ? `Close ${s.courses[open].name.toLowerCase()} first.`
    : c.status !== 'open' && c.problem ? c.problem : '';
  const button = c.status === 'open'
    ? `<button class="go" data-do="close-course" data-course="${i}">Close voting</button>`
    : `<button class="${c.status === 'closed' || why ? 'plain' : 'go'}" data-do="open-course" data-course="${i}" ${why ? 'disabled' : ''}>${c.status === 'closed' ? 'Reopen' : 'Open voting'}</button>${why ? `<span class="soft say">${why}</span>` : ''}`;
  return `<div class="card ${c.status === 'open' ? 'live' : ''}"><h2>${c.name}</h2><p>${{ pending: 'Not started', open: 'Voting is open', closed: 'Closed' }[c.status]}</p>${meter(c)}
    <p class="soft">${c.votes} of ${c.expected} votes</p>${c.status === 'pending' ? '' : counts(s, c)}<div class="row">${button}</div></div>`;
}

function timerCard(t) {
  const reset = `<button class="plain" data-do="reset-timer" data-course="${t.course}" ${t.status === 'ready' ? 'disabled' : ''}>Reset</button>`;
  const buttons = t.status === 'done' ? reset + minute(t, 1) : toggle(t, t.status === 'running' ? 'plain' : 'go') + minute(t, -1) + minute(t, 1) + reset;
  return `<div class="card tcard ${timerClass(t)}">${gaugeButton(t)}<h2>${t.name}</h2><p class="state">${timerWord(t)}</p><div class="btns">${buttons}</div></div>`;
}

function teamForm(s, index) {
  const t = s.teams[index];
  const field = (name, label, value, max) => `<label>${label}<input name="${name}" value="${esc(value)}" maxlength="${max}" autocomplete="off"></label>`;
  const option = (color) => {
    const holder = s.teams.findIndex((x) => x.color === color && x !== t);
    return `<option value="${color}" ${color === t.color ? 'selected' : ''}>${color}${holder >= 0 ? ` (swap with team ${holder + 1})` : ''}</option>`;
  };
  const warning = !t.name ? 'Needs a team name before the reveal.' : givesAway(t) ? 'A dish name contains part of the team name, which could give it away.' : '';
  return `<div class="card team" data-key="team${t.id}" data-id="${t.id}"><div class="who">${cloche(t.color)}<h2 id="team-h" tabindex="-1">Team ${index + 1}</h2></div>
    <div class="fields">${field('name', 'Team name (secret until the reveal)', t.name, 40)}<label>Color<select name="color">${s.colors.map(option).join('')}</select></label>
      ${s.courses.map((c, i) => field(`d${i}`, `${c.name} dish`, t.dishes[i], 60)).join('')}</div>
    <p class="warn" ${warning ? '' : 'hidden'}>${warning}</p>
    ${index < s.teams.length - 1 ? `<div class="row"><button class="plain" data-do="pick-team" data-index="${index + 1}" data-next="1">Next: team ${index + 2}</button></div>` : ''}</div>`;
}

const PAGES = {
  courses: (s) => `<p class="soft lead">One course can be open for voting at a time.</p><div class="three">${s.courses.map((c, i) => courseCard(s, c, i)).join('')}</div>`,

  timers(s) {
    const ready = s.timers.filter((t) => t.status === 'ready').length;
    return `<p class="soft lead">Press a time to change it, even while it runs. Timers don’t open or close voting.</p><div class="three">${s.timers.map(timerCard).join('')}</div>
      ${ready > 1 ? `<div class="row"><button class="plain" data-do="start-all-timers">Start all ${ready} ready timers</button></div>` : ''}`;
  },

  reveal: (s) => `<div class="stagebox">${covers(s, true)}<p>${revealText(s)}</p><div class="row">${revealButtons(s)}${allClosed(s) && !s.revealed && nameless(s) ? '<button class="plain" data-go="teams">Name the teams</button>' : ''}</div></div>
    <section><h2>Freeze the scores</h2><p class="soft lead">${s.frozen ? 'Viewers still see the scores from when you froze them. Votes keep counting.' : 'Stops the public scoreboard from updating, to keep the ending a surprise.'}</p>
      <div class="row"><button class="plain" data-do="freeze" ${s.revealed ? 'disabled' : ''}>${s.frozen ? 'Unfreeze scores' : 'Freeze scores'}</button></div></section>`,

  teams(s) {
    const n = s.teams.length;
    if (!n) return setter('team', 6, 2, 10, 'You can set this once. Each team then gets a random color, and you fill in names and dishes.');
    const pick = (t, i) => `<button data-do="pick-team" data-index="${i}" aria-pressed="${i === s.team}"><span class="d ${todo(t) ? 'mark' : ''}">${cloche(t.color)}</span><span><b>Team ${i + 1}<span class="wide">${t.name ? `, ${esc(t.name)}` : ''}</span></b><small class="wide">${todo(t) || 'Complete'}</small></span></button>`;
    return `<p class="soft lead">Viewers see only colors. Judges see only dish names, so give every dish its own name and leave out anything that hints at the cook. Changes save when you leave a field.</p>
      <div class="crew"><div class="tlist" style="--m:${n > 5 ? Math.ceil(n / 2) : n}" role="group" aria-label="Choose a team">${s.teams.map(pick).join('')}</div>${teamForm(s, s.team)}</div>`;
  },

  judges(s) {
    if (!s.judges.length) return setter('judge', 5, 1, 40, 'You can set this once. Each judge gets a card with a code to scan.');
    const waiting = s.judges.filter((j) => !j.joined);
    const joined = s.judges.filter((j) => j.joined);
    const card = (j) => `<div class="seat" data-key="card${j.id}"><h3>Judge ${j.n}</h3>${qr(`${location.origin}/judge#${j.code}`)}<p class="code">${j.code.slice(0, 4)}-${j.code.slice(4)}</p><p class="soft say">${address('/judge')}</p></div>`;
    const seat = (j) => `<li data-key="seat${j.id}">${chair(true)}<span>Judge ${j.n}<br><small class="soft say">Joined</small></span><button class="plain" data-do="replace-card" data-id="${j.id}" data-n="${j.n}">New card</button></li>`;
    return `${waiting.length ? `<p class="soft lead">Each judge scans one card. Shuffle the printed cards and let judges draw one, so even you don’t know who has which. A code disappears from here once it’s used.</p><div class="row"><button class="plain" data-do="print">Print cards</button></div>
      <section class="cards"><h2>Waiting for ${plural(waiting.length, 'judge')}</h2><div class="waiting">${waiting.map(card).join('')}</div></section>` : ''}
      ${joined.length ? `<section data-key="joined"><h2>${waiting.length ? `${joined.length} joined` : 'Every judge has joined'}</h2><ul class="joined">${joined.map(seat).join('')}</ul></section>` : ''}`;
  },

  links() {
    const link = (path, title, line) => `<div class="card"><div><h2>${title}</h2><p class="soft">${line}</p><a class="link" href="${path || '/'}" target="_blank" rel="noopener">${address(path)}</a></div>${qr(location.origin + path)}</div>`;
    const reset = (title, line, action) => `<div class="reset"><div><h3>${title}</h3><p class="soft">${line}</p></div><button class="plain" data-do="${action}">${title}</button></div>`;
    return `<div class="sharing">${link('', 'Viewers', 'For everyone. Live scores and the reveal.')}${link('/screen', 'Big screen', 'For the projector. Hides a course until its voting closes.')}</div>
      <section class="resets"><h2>Reset</h2>${reset('Clear votes', 'Use this after testing. Deletes all votes, closes every course, resets the timers and undoes the reveal. Teams, dishes and judge cards stay.', 'clear-votes')}
        ${reset('Start over', 'Deletes everything, including teams and judge cards. Printed cards stop working.', 'start-over')}</section>`;
  },
};

export const page = (s, area) => `<div class="wrap" data-key="${area}"><div class="hd"><button class="plain back" data-go="">← Control desk</button><h1 id="page-h" tabindex="-1">${AREAS[area]}</h1></div><div>${PAGES[area](s)}</div></div>`;
