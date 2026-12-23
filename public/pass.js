// The pass: the counter where dishes wait to go out. It holds one timer per course, the upcoming one large under the lamp.
import { STATUS, cells, clock, heat, lineUp, seconds, serverTime, write } from './timers.js';

const RADIUS = 84.5;
const AROUND = 2 * Math.PI * RADIUS;
const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
const move = { duration: 750, easing: 'cubic-bezier(.3,.9,.3,1)' };

const lamp = `<svg class="lamp" viewBox="0 0 200 90" preserveAspectRatio="xMidYMax meet" aria-hidden="true"><path d="M97-200h6V26h-6z" fill="#77737a"/><path d="M84 22h32l5 14H79z" fill="#f0b36a"/><path d="M79 36h42c26 6 48 24 54 46H25c6-22 28-40 54-46z" fill="#b5562c"/><path d="M121 36c26 6 48 24 54 46h-34c-2-20-10-36-20-46z" fill="#0004"/><path d="M46 70c6-11 15-18 27-22" stroke="#fffb" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M25 82h150l-6 7H31z" fill="#ffe7b8"/></svg>`;

// Like a wind-up kitchen timer, the scale turns under a fixed pointer: the number at the top is the time left.
function clockArt() {
  const around = (i) => `transform="rotate(${i * 6} 100 100)"`;
  const scale = Array.from({ length: 60 }, (_, i) =>
    i % 5 ? `<path d="M100 8.5v5" ${around(i)} stroke="#3a0e0c" stroke-width="1.2"/>` : `<text x="100" y="19.6" ${around(i)}>${i}</text>`).join('');
  return `<svg viewBox="0 0 200 208" aria-hidden="true"><g class="body"><path d="M38 176l-14 30h24l14-16zM162 176l14 30h-24l-14-16z" fill="#4c474f"/>
    <circle cx="100" cy="100" r="99" fill="#e39a4c"/><path d="M128 5a99 99 0 0 1 0 190a118 118 0 0 0 0-190z" fill="#0004"/><path d="M4.500 82A97 97 0 0 1 52 16" stroke="#fffb" stroke-width="3" fill="none" stroke-linecap="round"/>
    <circle cx="100" cy="100" r="93" fill="#f6e4d0"/><g class="ring"><circle class="arc" cx="100" cy="100" r="${RADIUS}" fill="none" stroke="#ff7a35" stroke-width="17" transform="rotate(-90 100 100)"/><g class="scale">${scale}</g></g>
    <circle class="face" cx="100" cy="100" r="76"/><path d="M91-1h18l-9 15z" fill="#26121a" stroke="#fff3e2" stroke-width="2" stroke-linejoin="round"/>
    <g class="reading"></g><path class="mark if-paused" d="M80 72v56M120 72v56"/><path class="mark if-done" d="M66 102l24 24 46-50"/></g></svg>`;
}

function reading(t) {
  if (t.calling) return '<text class="words" x="100" y="95">Time’s</text><text class="words" x="100" y="132">up</text>';
  if (t.status === 'done') return '<text class="words" x="100" y="112">Done</text>';
  const text = [...clock(t.left)];
  const wide = text.map((c) => (c === ':' ? 0.3 : 0.6));
  const total = wide.reduce((a, b) => a + b);
  const size = Math.min(68, 137 / total);
  let x = 100 - (total * size) / 2;
  return text.map((c, i) => {
    const middle = x + (wide[i] * size) / 2;
    x += wide[i] * size;
    return `<text x="${middle.toFixed(1)}" y="${(100 + size * 0.35).toFixed(1)}" font-size="${size.toFixed(1)}">${c}</text>`;
  }).join('');
}

const minutes = (length) => (length % 60 ? clock(length * 1000) : `${length / 60} ${length === 60 ? 'minute' : 'minutes'}`);
function note(t) {
  if (t.calling || t.status === 'running') return `Set for ${minutes(t.duration)}`;
  return t.status === 'ready' ? 'Ready to start' : STATUS[t.status];
}

/** Builds the pass inside `host`, and returns the function that draws the timers as they are right now. */
export function buildPass(host) {
  host.innerHTML = `<div class="scene"><div class="glow"></div><div class="cone"></div>${lamp}<div class="spot" role="timer"></div></div><div class="steel"></div>
    <div class="ticket upcoming"><b></b><span></span></div><div class="shelf"></div><div class="sr" role="status"></div>`;
  const $ = (selector) => host.querySelector(selector);
  const [spot, shelf, ticket, say] = [$('.spot'), $('.shelf'), $('.upcoming'), $('[role=status]')];
  const parts = [];
  const partFor = (t) => (parts[t.course] ??= (() => {
    const dial = document.createElement('div');
    dial.innerHTML = clockArt();
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.innerHTML = `<div class="steel"></div><div class="ticket"><b>${t.name}</b><div class="time"></div><span></span></div>`;
    return { dial, slot };
  })());

  let order = '';
  let big;
  // Clocks move to their new place, brief enough not to miss a second.
  function arrange(all) {
    const next = all.map((t) => t.course).join();
    if (next === order) return;
    const before = order && all.map((t) => partFor(t).dial.getBoundingClientRect());
    order = next;
    all.forEach((t, i) => {
      const { dial, slot } = partFor(t);
      for (const a of dial.getAnimations()) a.cancel();
      if (i) {
        slot.prepend(dial);
        shelf.append(slot);
      } else {
        slot.remove();
        spot.replaceChildren(dial);
      }
    });
    const left = big;
    big = all[0].course;
    if (!before || still) return;
    all.forEach((t, i) => {
      const { dial, slot } = partFor(t);
      const [a, b] = [before[i], dial.getBoundingClientRect()];
      if (Math.abs(a.left - b.left) + Math.abs(a.top - b.top) > 1) {
        dial.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${a.width / b.width})` }, { transform: 'none' }], move);
      }
      if (i && t.course === left) slot.querySelector('.ticket').animate([{ opacity: 0 }, { opacity: 1 }], move);
    });
    if (big !== left) ticket.animate([{ opacity: 0 }, { opacity: 1 }], move);
  }

  return (timers) => {
    const all = lineUp(timers, serverTime());
    arrange(all);
    all.forEach((t, i) => {
      const { dial, slot } = partFor(t);
      const hot = heat(t);
      write(dial, 'className', `clock ${t.status}${hot ? ' hot' : ''}${hot === 2 ? ' last' : ''}${t.calling ? ' calling' : ''}`);
      // In the last minute the dial winds up once more, to count seconds.
      const n = seconds(t.left);
      const turn = n <= 60 ? n * 6 : n / 10;
      write(dial.querySelector('.ring'), 'style', `transform:rotate(${-turn}deg)`);
      write(dial.querySelector('.arc'), 'style', `stroke-dasharray:${(Math.min(turn, 360) / 360) * AROUND} ${AROUND * 2}`);
      write(dial.querySelector('.reading'), 'innerHTML', reading(t));
      if (!i) return;
      const time = slot.querySelector('.time');
      write(slot, 'className', `slot${hot ? ' hot' : ''}`);
      write(time, 'className', `time${t.left > 3599000 ? ' long' : ''}`);
      write(time, 'innerHTML', t.status === 'done' ? 'Done' : cells(t.left));
      write(slot.querySelector('span'), 'textContent', t.status === 'done' ? 'Time’s up' : STATUS[t.status]);
    });
    const [top] = all;
    write(host, 'data-heat', top.calling ? 2 : heat(top));
    write(spot, 'aria-label', top.status === 'done' ? 'Time’s up' : `${clock(top.left)} left`);
    write(ticket.querySelector('b'), 'textContent', top.name);
    write(ticket.querySelector('span'), 'textContent', note(top));
    write(say, 'textContent', top.calling ? `${top.name}: time’s up` : top.status === 'running' && heat(top) ? `${top.name}: last minute` : '');
  };
}
