// What the viewer and admin pages share about timers: the time left, which one comes first, and how it reads.
const HOLD = 6000; // ms a finished timer keeps the big spot
const URGENT = 10; // seconds

// The server's clock, because a phone's own can be wrong. A message only ever arrives late, so the largest
// difference seen is the closest one. performance.now() is used because changing the phone's clock can't move it.
let ahead = -Infinity;
export const syncClock = (serverNow) => (ahead = Math.max(ahead, serverNow - performance.now()));
export const serverTime = () => performance.now() + ahead;

export const seconds = (ms) => Math.ceil(ms / 1000);

/** The timer as it is at `now`. The server sends the end time once, and pages count down by themselves. */
function read(t, now) {
  if (t.status !== 'running') return t;
  const left = Math.max(0, t.endsAt - now);
  return { ...t, status: left ? 'running' : 'done', left };
}

/** 0, 1 in the last minute, 2 in the last ten seconds. */
export function heat(t) {
  if (t.status !== 'running' && t.status !== 'paused') return 0;
  return seconds(t.left) <= URGENT ? 2 : seconds(t.left) <= 60 ? 1 : 0;
}

const RANK = { running: 0, paused: 1, ready: 2, done: 3 };
/**
 * All timers, the upcoming one first: the running one that ends soonest, else the paused one with the least left,
 * else the first ready one. A timer that just finished goes before them for a moment, marked `calling`, unless
 * a running one is in its last seconds.
 */
export function lineUp(timers, now) {
  const all = timers.map((t) => read(t, now));
  const within = { running: (a, b) => a.left - b.left, paused: (a, b) => a.left - b.left, ready: () => 0, done: (a, b) => b.endsAt - a.endsAt };
  all.sort((a, b) => RANK[a.status] - RANK[b.status] || within[a.status](a, b) || a.course - b.course);
  if (all[0].status === 'running' && heat(all[0]) === 2) return all;
  // Timers that finished at the same moment take turns.
  const latest = Math.max(...all.filter((t) => t.status === 'done').map((t) => t.endsAt));
  const calling = all.filter((t) => t.status === 'done' && t.endsAt === latest)[Math.floor(Math.max(0, now - latest) / HOLD)];
  return calling ? [{ ...calling, calling: true }, ...all.filter((t) => t !== calling)] : all;
}

/** m:ss, or h:mm:ss from an hour up. */
export function clock(ms) {
  const n = seconds(ms);
  const two = (x) => String(x).padStart(2, '0');
  const h = Math.floor(n / 3600);
  const m = Math.floor(n / 60) % 60;
  return h ? `${h}:${two(m)}:${two(n % 60)}` : `${m}:${two(n % 60)}`;
}
/** The same, with every character in its own cell so the digits never shift. */
export const cells = (ms) => [...clock(ms)].map((c) => `<i${c === ':' ? ' class="colon"' : ''}>${c}</i>`).join('');

/** Seconds from what was typed as minutes and seconds, or a sentence saying what is wrong with it. */
export function parseTime(minutes, secs) {
  const [m, s] = [minutes, secs].map((text) => text.trim() || '0');
  if (!/^\d+$/.test(m + s)) return 'Use numbers only.';
  if (Number(s) > 59) return 'Seconds go up to 59.';
  const total = Number(m) * 60 + Number(s);
  if (total > 5 * 3600) return 'Set 5 hours at most.';
  return total || 'Set at least 1 second.';
}

export const STATUS = { ready: 'Ready', running: 'Running', paused: 'Paused', done: 'Finished' };

/** Pages redraw several times a second; this touches the page only when something changed. */
const written = new WeakMap();
export function write(el, key, value) {
  const past = written.get(el) ?? written.set(el, {}).get(el);
  if (past[key] === value) return;
  past[key] = value;
  if (key in el) el[key] = value;
  else el.setAttribute(key, value);
}
