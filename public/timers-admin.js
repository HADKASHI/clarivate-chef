// The admin's timer controls, as one self-contained card.
import { STATUS, cells, clock, heat, lineUp, seconds, serverTime, syncClock, write } from './timers.js';

const LONGEST = 5 * 3600; // seconds, as on the server
const MAIN = { ready: 'Start', running: 'Pause', paused: 'Resume', done: 'Set again' };
const MAIN_ACTION = { ready: 'start-timer', running: 'pause-timer', paused: 'start-timer', done: 'reset-timer' };

/** Seconds from the two fields of the form, or a sentence saying what is wrong with them. */
export function parseTime(minutes, secs) {
  const [m, s] = [minutes, secs].map((text) => text.trim() || '0');
  if (!/^\d+$/.test(m + s)) return 'Use numbers only.';
  if (Number(s) > 59) return 'Seconds go up to 59.';
  const total = Number(m) * 60 + Number(s);
  if (total > LONGEST) return 'Set 5 hours at most.';
  return total || 'Set at least 1 second.';
}

/** One timer: its time, its buttons, and the form and question that take the buttons' place. */
function timerRow({ course, name }, act) {
  const el = document.createElement('div');
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', `${name} timer`);
  el.innerHTML = `<div class="about"><b>${name}</b><span></span></div><button class="time"></button>
    <div class="acts"><button class="main"></button><button class="plain less" aria-label="Take 1 minute off ${name}">−1 min</button><button class="plain more" aria-label="Add 1 minute to ${name}">+1 min</button><button class="plain reset" aria-label="Reset ${name}">Reset</button></div>
    <div class="sure" hidden><p></p><button class="plain yes">Reset</button><button class="go no">Keep going</button></div>
    <form class="edit" novalidate hidden><label><input name="m" inputmode="numeric" maxlength="3" autocomplete="off" aria-label="Minutes for ${name}">min</label><label><input name="s" inputmode="numeric" maxlength="2" autocomplete="off" aria-label="Seconds for ${name}">sec</label>
      <button class="go">Set</button><button type="button" class="plain cancel">Cancel</button><p class="error" role="alert"></p></form>`;
  const $ = (selector) => el.querySelector(selector);
  const form = $('form');
  let t; // the timer as it is now
  let large = false; // whether viewers see it in the big spot
  let mode = ''; // '', 'edit' or 'sure'
  const send = (action, body) => act(action, { course, ...body });

  function draw() {
    const hot = heat(t);
    write(el, 'className', `timer${hot ? ' hot' : ''}${hot === 2 ? ' last' : ''}${mode === 'edit' ? ' editing' : ''}`);
    write($('.about span'), 'textContent', `${t.calling ? 'Time’s up' : STATUS[t.status]}${large ? ', shown large' : ''}`);
    write($('.time'), 'innerHTML', cells(t.left));
    write($('.time'), 'aria-label', `Change ${name}, ${STATUS[t.status].toLowerCase()}`);
    write($('.main'), 'textContent', MAIN[t.status]);
    write($('.main'), 'aria-label', `${MAIN[t.status]} ${name}`);
    write($('.main'), 'className', `main ${t.status === 'ready' || t.status === 'paused' ? 'go' : 'plain'}`);
    write($('.less'), 'disabled', t.left <= 60000); // taking a minute off should not all but end a timer
    write($('.reset'), 'disabled', t.status === 'ready' || t.status === 'done');
    write($('.sure p'), 'textContent', `Back to ${clock(t.duration * 1000)}?`);
    write($('.acts'), 'hidden', mode !== '');
    write($('.sure'), 'hidden', mode !== 'sure');
    write(form, 'hidden', mode !== 'edit');
  }
  function show(next, focus) {
    mode = next;
    draw();
    $(focus).focus();
  }

  $('.main').onclick = () => send(MAIN_ACTION[t.status]);
  $('.more').onclick = () => send('add-time', { seconds: 60 });
  $('.less').onclick = () => send('add-time', { seconds: -60 });
  $('.reset').onclick = () => show('sure', '.no');
  $('.no').onclick = () => show('', '.reset');
  $('.yes').onclick = () => {
    show('', '.main');
    send('reset-timer');
  };
  $('.time').onclick = () => {
    const now = t.status === 'done' ? t.duration : seconds(t.left);
    form.m.value = Math.floor(now / 60);
    form.s.value = String(now % 60).padStart(2, '0');
    $('.error').textContent = '';
    show('edit', '[name=m]');
  };
  for (const field of [form.m, form.s]) field.onfocus = () => field.select();
  $('.cancel').onclick = () => show('', '.time');
  el.onkeydown = (e) => {
    if (e.key === 'Escape' && mode) show('', mode === 'edit' ? '.time' : '.reset');
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const time = parseTime(form.m.value, form.s.value);
    $('.error').textContent = typeof time === 'string' ? time : '';
    if (typeof time === 'number' && (await send('set-timer', { seconds: time }))) show('', '.time');
  };

  return {
    el,
    update(timer, first) {
      t = timer;
      large = first;
      draw();
    },
  };
}

/**
 * Builds the card inside `host`. `act(action, body)` sends an action and resolves to whether it worked.
 * Returns the function to call with every state from the server; in between, the card counts down by itself.
 */
export function timersCard(host, act) {
  host.className = 'card timers';
  host.innerHTML = `<div class="head"><div><h3>Timers</h3><p class="soft">Press a time to change it.</p></div><button class="go">Start all ready</button></div>`;
  const all = host.querySelector('.go');
  all.onclick = () => act('start-all-timers', {});
  let timers;
  let rows;
  const draw = () => {
    if (!host.isConnected) return clearInterval(ticking); // the page was rebuilt
    const line = lineUp(timers, serverTime());
    line.forEach((t, i) => rows[t.course].update(t, i === 0));
    write(all, 'disabled', !line.some((t) => t.status === 'ready'));
  };
  const ticking = setInterval(() => timers && draw(), 100);
  return (state) => {
    syncClock(state.now);
    timers = state.timers;
    if (!rows) {
      rows = timers.map((t) => timerRow(t, act));
      host.append(...rows.map((r) => r.el));
    }
    draw();
  };
}
