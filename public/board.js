import { app, cloche, dome, esc, fix, live, logo, plate, PAINT } from './common.js';
import { buildPass } from './pass.js';
import { qrcode } from './qrcode.mjs';
import { syncClock } from './timers.js';

const big = document.body.classList.contains('big');
const flame = (n, h, fill) => {
  const w = 1200 / n;
  let d = 'M0 110';
  for (let i = 0; i < n; i++) {
    const x = i * w;
    const y = 110 - h * (0.55 + 0.45 * Math.abs(Math.sin(i * 2.3 + h)));
    d += `C${x + w * 0.05} 80 ${x + w * 0.55} 75 ${x + w * 0.45} ${y}C${x + w * 0.8} ${y + 30} ${x + w * 0.95} 85 ${x + w} 98`;
  }
  return `<path fill="${fill}" d="${d}V110z"/>`;
};

function joinCard() {
  const code = qrcode(0, 'M');
  code.addData(location.origin);
  code.make();
  return `<div class="join">${code.createSvgTag({ scalable: true, margin: 8 })}<span>Scan to follow on your phone</span></div>`;
}

function headline(s) {
  if (s.frozen) return ['Scores are under wraps', 'The scoreboard is frozen until the winner is revealed.'];
  const open = s.courses.find((c) => c.status === 'open');
  if (open) {
    const progress = `${open.votes} of ${open.expected} votes are in.`;
    return [`${open.name} voting is open`, `${progress} ${big ? 'Scores appear when voting closes.' : 'A dish shows its score after 3 votes.'}`];
  }
  const next = s.courses.find((c) => c.status === 'pending');
  if (!next) return ['All the votes are in', 'The winner will be revealed soon.'];
  if (s.courses.every((c) => c.status === 'pending')) return ['The kitchen is heating up', 'Scores appear here once the judges start tasting.'];
  return [`Next up: ${next.name.toLowerCase()}`, 'Here is how things stand so far.'];
}

// The timers count down here, apart from the scoreboard, which only changes when the server sends something.
let timers, drawTimers;
setInterval(() => drawTimers?.(timers), 100);

function build() {
  app.innerHTML = `<div class="show"><section class="pass" id="pass" aria-label="Timers"></section><section class="scores" aria-label="Scoreboard"><header class="top"><div><h1 id="head"></h1><p id="sub"></p></div>${big ? joinCard() : ''}${logo}</header>
    <div class="stage"><svg class="beam" viewBox="0 0 1200 600" preserveAspectRatio="none" aria-hidden="true"><path d="M180-10L20 600h420zM600-10L380 600h440zM1020-10L760 600h420z" fill="#ffb27c18"/></svg>
    <div class="cols" id="cols"></div><p class="hint" id="hint" hidden>The teams will take their places here.</p>
    <svg class="fire" viewBox="0 0 1200 110" preserveAspectRatio="none" aria-hidden="true"><g>${flame(13, 95, '#e2401c')}</g><g>${flame(19, 62, '#ff9a3c')}</g></svg></div></section></div>
    ${big ? '' : '<div class="courses" id="courses"></div>'}`;
  drawTimers = buildPass(document.getElementById('pass'));
}

const LABEL = { pending: 'Coming up', open: 'Voting now', closed: 'Closed' };
const courseList = (s) =>
  s.courses
    .map((course, c) => {
      const teams = [...s.teams].sort((a, b) => (b.dishes[c].score ?? 0) - (a.dishes[c].score ?? 0));
      const rows = teams.map((t) => {
        const d = t.dishes[c];
        const votes = course.status === 'open' ? `<br><small>${d.votes} of ${s.judges} votes</small>` : '';
        return `<div class="dish">${cloche(t.color)}<span>${t.color}${votes}</span><span class="num">${fix(d.score)}</span></div>`;
      });
      return `<section><h2>${course.name}<small>${LABEL[course.status]}</small></h2>${rows.join('')}</section>`;
    })
    .join('');

const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
function scoreboard(s) {
  if (!document.getElementById('cols')) build();
  const [head, sub] = headline(s);
  document.getElementById('head').textContent = head;
  document.getElementById('sub').textContent = sub;
  document.getElementById('hint').hidden = s.teams.length > 0;
  const cols = document.getElementById('cols');
  cols.classList.toggle('many', s.teams.length > 6);
  const before = new Map([...cols.children].map((el) => [el.dataset.team, el.offsetLeft]));
  for (const el of [...cols.children]) if (!s.teams.some((t) => t.color === el.dataset.color)) el.remove();
  // Heights show the distance to the leader. Three points or more fills the whole stage; closer races look closer.
  const totals = s.teams.map((t) => t.total);
  const lead = Math.max(...totals);
  const range = Math.max(lead - Math.min(...totals), 3);
  s.teams.forEach((t, rank) => {
    let el = cols.querySelector(`[data-color="${t.color}"]`);
    if (!el) {
      el = document.createElement('div');
      el.className = 'col';
      el.dataset.color = t.color;
      cols.append(el);
    }
    el.innerHTML = `${cloche(t.color)}<div class="ped"><span class="num">${t.total ? fix(t.total) : '–'}</span><b>${t.color}</b></div>`;
    el.style.setProperty('--share', lead ? 1 - (lead - t.total) / range : 0);
    el.style.order = rank;
  });
  if (!still) {
    for (const el of cols.children) {
      const shift = before.get(el.dataset.team) - el.offsetLeft;
      if (shift) el.animate([{ translate: `${shift}px 0` }, { translate: '0 0' }], { duration: 700, easing: 'cubic-bezier(.2,.9,.3,1)' });
    }
  }
  if (!big) document.getElementById('courses').innerHTML = courseList(s);
}

const PLACE = { 1: 'the winner', 2: 'second place', 3: 'third place' };
const names = (teams) => teams.map((t) => esc(t.name)).join(' and ');

// The server holds back the newest name while the dome rattles, then sends it. That is when the dome lifts.
let staged, lifted;
function reveal(r) {
  const now = r.shown.at(-1);
  if (staged !== now.place) {
    staged = now.place;
    lifted = false;
    const earlier = r.shown.slice(0, -1).reverse();
    app.innerHTML = `<section class="win">${logo}<h1>And ${PLACE[now.place]} is</h1><div class="lift wait"><svg viewBox="0 0 120 91" aria-hidden="true"><g transform="translate(0 17)">${plate}</g></svg><div class="prize" aria-live="polite"></div><svg viewBox="0 0 120 91" aria-hidden="true"><g class="dome"><g transform="translate(0 17)">${dome('#b9b2b4')}</g></g></svg></div>
      <div class="podium">${earlier.map((p) => `<div>${cloche(p.teams[0].color)}<span><small>${p.place === 2 ? 'Second' : 'Third'} place, ${fix(p.total)}</small><br>${names(p.teams)}</span></div>`).join('')}</div><div class="after"></div></section>`;
    app.offsetWidth; // start from the closed dome, so lifting it animates
  }
  if (!now.teams || lifted) return;
  lifted = true;
  const page = app.querySelector('.win');
  if (now.place === 1) page.querySelector('h1').textContent = now.teams.length > 1 ? 'Season 3 is a tie' : 'Season 3 has a champion';
  page.querySelector('.lift').classList.remove('wait');
  page.querySelector('.shell').setAttribute('fill', PAINT[now.teams[0].color][0]);
  // Long names, or several tied ones, shrink to stay clear of the dome.
  const letters = now.teams.map((t) => t.name).join(' and ').length;
  page.querySelector('.prize').style.setProperty('--fit', letters > 45 ? 0.5 : letters > 22 ? 0.7 : 1);
  page.querySelector('.prize').innerHTML = `<b>${names(now.teams)}</b><span>${now.teams.map((t) => t.color).join(' and ')}, ${fix(now.total)} out of 30</span>`;
  page.querySelector('.after').innerHTML = r.awards
    ? `<div class="awards">${r.awards.filter((a) => a.teams.length).map((a) => `<div><p>Best ${a.course.toLowerCase()}, ${fix(a.score)}</p><h3>${names(a.teams)}</h3><p>${a.teams.map((t) => esc(t.dish)).filter(Boolean).join(' and ')}</p></div>`).join('')}</div>`
    : '';
  page.classList.add('open');
}

live(big ? 'big' : 'public', {
  onState(s) {
    if (s.result) {
      drawTimers = null;
      return reveal(s.result);
    }
    staged = null;
    syncClock(s.now);
    timers = s.timers;
    scoreboard(s);
    drawTimers(timers);
  },
  onDenied: () => location.replace('/judge'),
});
