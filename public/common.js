export const PAINT = {
  Red: ['#d9252f', '#fff'], Blue: ['#2467df', '#fff'], Green: ['#188a2b', '#fff'], Yellow: ['#ffcb1f', '#111'],
  Purple: ['#7443dc', '#fff'], Orange: ['#ff8426', '#111'], Pink: ['#ff7fbf', '#111'], Teal: ['#25c4c0', '#111'],
  White: ['#f6f3ef', '#111'], Brown: ['#8a5a34', '#fff'],
};
export const app = document.getElementById('app');
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const fix = (n) => (n == null ? '–' : n.toFixed(1));
export const logo = '<img class="logo" src="/logo.png" alt="Clarivate Chef, season 3" width="900" height="554">';
export const paint = (color) => `--c:${PAINT[color][0]};--i:${PAINT[color][1]}`;

export const dome = (c) =>
  `<path class="shell" d="M14 62C14 30 34 17 60 17s46 13 46 45z" fill="${c}"/><path d="M78 20c19 6 28 20 28 42H86c3-18 0-32-8-42z" fill="#0004"/><path d="M26 54c1-15 9-24 20-28" stroke="#fffb" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="60" cy="12" r="6" fill="#f0b36a"/>`;
export const plate = '<path d="M4 62h112c-3 8-12 10-20 10H24C16 72 7 70 4 62z" fill="#e9dcd2"/><path d="M4 62h112l-2 4H6z" fill="#fff"/>';
export const cloche = (color) => `<svg viewBox="0 0 120 74" aria-hidden="true">${dome(PAINT[color]?.[0] ?? '#b9b2b4')}${plate}</svg>`;

export async function post(path, body = {}) {
  let response;
  try {
    response = await fetch(`/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('No connection. Check your internet and try again.');
  }
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(answer.error ?? 'Something went wrong. Try again.');
}

/** Keeps a live connection, and quietly reconnects when a phone wakes up or changes network. */
export function live(view, { onState, onDenied }) {
  const offline = document.getElementById('offline');
  let socket, retry, delay = 500, lastHeard = 0, note;
  const open = () => {
    clearTimeout(retry);
    const mine = (socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/ws?view=${view}`));
    lastHeard = Date.now();
    mine.onmessage = ({ data }) => {
      if (mine !== socket) return;
      lastHeard = Date.now();
      delay = 500;
      clearTimeout(note);
      note = null;
      offline.hidden = true;
      if (data !== 'pong') onState(JSON.parse(data));
    };
    mine.onclose = ({ code }) => {
      if (mine !== socket) return;
      if (code === 4001 || code === 4003) {
        clearInterval(beat);
        document.removeEventListener('visibilitychange', wake);
        return onDenied?.();
      }
      note ??= setTimeout(() => (offline.hidden = false), 1500);
      retry = setTimeout(open, delay * (0.7 + Math.random() * 0.6));
      delay = Math.min(delay * 2, 8000);
    };
  };
  const again = () => {
    const old = socket;
    old.onclose = null;
    open();
    old.close();
  };
  const beat = setInterval(() => {
    if (socket.readyState !== 1) return;
    if (Date.now() - lastHeard > 45000) again();
    else socket.send('ping');
  }, 20000);
  // A sleeping phone's clock may stand still, so ask for the current state again; the timers depend on it.
  const wake = () => {
    if (!document.hidden && (socket.readyState > 1 || Date.now() - lastHeard > 2000)) again();
  };
  document.addEventListener('visibilitychange', wake);
  open();
}
