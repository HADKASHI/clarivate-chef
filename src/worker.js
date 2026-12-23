import { DurableObject } from 'cloudflare:workers';
import {
  COLORS, COURSES, Refused, addTime, adminView, defaultTimers, dishProblem, freeze, judgeView, pauseTimer, podium, publicView, refuse, resetTimer,
  setTimer, startReadyTimers, startTimer,
} from './contest.js';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
const DRUMROLL = 3000; // ms between the Admin's click and the name leaving the server
const MIN_TEAMS = 2;
const MAX_JUDGES = 40;
const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const contest = env.CONTEST.get(env.CONTEST.idFromName('season-3'));
    if (url.pathname.startsWith('/api/') || url.pathname === '/ws') return contest.fetch(request);
    // Judges must not see scores, so their phone is sent back to the voting page.
    if (cookie(request, 'judge') && (await contest.isJudgeOnly(request.headers.get('Cookie')))) {
      return new Response(null, { status: 302, headers: { Location: '/judge', 'Cache-Control': 'no-store' } });
    }
    const page = await env.ASSETS.fetch(request);
    const response = new Response(page.body, page);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  },
};

export class Contest extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS lineup (id INTEGER PRIMARY KEY, name TEXT NOT NULL, color TEXT UNIQUE, dishes TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS judges (id INTEGER PRIMARY KEY, n INTEGER NOT NULL, code TEXT NOT NULL UNIQUE, joined INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS votes (
        judge INTEGER NOT NULL, team INTEGER NOT NULL, course INTEGER NOT NULL, score INTEGER NOT NULL,
        hidden INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (judge, team, course));
    `);
    // The first release kept teams in a table that required a color. Move any that are there.
    if (this.rows("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'teams'").length) {
      ctx.storage.transactionSync(() => {
        this.sql.exec('INSERT INTO lineup SELECT id, name, color, dishes FROM teams');
        this.sql.exec('DROP TABLE teams');
      });
    }
    // An earlier release let teams wait for a color. Give any that still do a random free one.
    const waiting = this.rows('SELECT id FROM lineup WHERE color IS NULL');
    if (waiting.length) {
      const used = this.rows('SELECT color FROM lineup').map((t) => t.color);
      const free = shuffled(COLORS.filter((c) => !used.includes(c)));
      waiting.forEach(({ id }, i) => this.sql.exec('UPDATE lineup SET color = ? WHERE id = ?', free[i], id));
    }
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // ---- storage ----
  rows(query, ...args) {
    return this.sql.exec(query, ...args).toArray();
  }
  meta(key, fallback) {
    const row = this.rows('SELECT value FROM meta WHERE key = ?', key)[0];
    return row ? JSON.parse(row.value) : fallback;
  }
  setMeta(key, value) {
    this.sql.exec('INSERT OR REPLACE INTO meta VALUES (?, ?)', key, JSON.stringify(value));
  }
  // Kept in memory between changes, so 200 people connecting doesn't mean 200 reads of every row.
  state() {
    return (this.cached ??= {
      teams: this.rows('SELECT * FROM lineup ORDER BY id').map((t) => ({ ...t, dishes: JSON.parse(t.dishes) })),
      judges: this.rows('SELECT * FROM judges ORDER BY n').map((j) => ({ ...j, joined: !!j.joined })),
      votes: this.rows('SELECT * FROM votes').map((v) => ({ ...v, hidden: !!v.hidden })),
      status: this.meta('status', ['pending', 'pending', 'pending']),
      frozen: this.meta('frozen', null),
      holding: !!this.drumroll,
      revealed: Number(this.meta('revealed', 0)),
      timers: this.meta('timers', defaultTimers()), // a contest from before there were timers has none stored
    });
  }

  // ---- who is asking ----
  judgeFrom(request) {
    const code = cookie(request, 'judge');
    return code ? this.rows('SELECT * FROM judges WHERE code = ?', code)[0] : undefined;
  }
  async isAdmin(request) {
    const given = cookie(request, 'admin');
    return !!given && passwordProblem(this.env) === null && same(given, await adminToken(this.env));
  }
  async isJudgeOnly(cookies) {
    const request = new Request('https://x/', { headers: { Cookie: cookies } });
    return !!this.judgeFrom(request) && !(await this.isAdmin(request));
  }

  // ---- requests ----
  async fetch(request) {
    const { pathname, searchParams, origin } = new URL(request.url);
    const from = request.headers.get('Origin');
    if (from && from !== origin) return json({ error: 'Wrong origin.' }, 403);
    if (pathname === '/ws') return this.connect(request, searchParams.get('view'));
    if (request.method !== 'POST') return json({ error: 'Not found.' }, 404);
    try {
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== 'object') refuse('That request could not be read.');
      const [, , role, action] = pathname.split('/');
      if (role === 'admin' && action === 'login') return await this.adminLogin(body);
      if (role === 'judge' && action === 'login') return this.judgeLogin(body);
      if (role === 'judge' && action === 'vote') {
        const judge = this.judgeFrom(request);
        if (!judge) return json({ error: 'Please scan your judge card again.' }, 401);
        this.vote(judge, body);
      } else if (role === 'admin' && Object.hasOwn(this.actions, action)) {
        if (!(await this.isAdmin(request))) return json({ error: 'Please sign in again.' }, 401);
        this.ctx.storage.transactionSync(() => this.actions[action](body));
      } else return json({ error: 'Not found.' }, 404);
      this.broadcast();
      return json({ ok: true });
    } catch (error) {
      if (error instanceof Refused) return json({ error: error.message }, 400);
      throw error;
    }
  }

  async adminLogin({ password }) {
    const problem = passwordProblem(this.env);
    if (problem) return json({ error: problem }, 503);
    if (!(await same(String(password ?? ''), this.env.ADMIN_PASSWORD))) return json({ error: 'That password is not right.' }, 401);
    return json({ ok: true }, 200, { 'Set-Cookie': setCookie('admin', await adminToken(this.env)) });
  }

  judgeLogin({ code }) {
    const clean = String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const judge = this.rows('SELECT * FROM judges WHERE code = ?', clean)[0];
    if (!judge) return json({ error: 'That code is not on the list. Check it, or ask the organizer.' }, 401);
    this.sql.exec('UPDATE judges SET joined = 1 WHERE id = ?', judge.id);
    this.broadcast();
    return json({ ok: true }, 200, { 'Set-Cookie': setCookie('judge', judge.code) });
  }

  vote(judge, { team, course, score }) {
    if (!Number.isInteger(score) || score < 1 || score > 10) refuse('Scores go from 1 to 10.');
    if (!Number.isInteger(course) || this.meta('status', [])[course] !== 'open') refuse('Voting for this course has closed.');
    if (!this.rows('SELECT id FROM lineup WHERE id = ?', Number(team)).length) refuse('That dish is no longer in the contest.');
    this.sql.exec('INSERT OR REPLACE INTO votes VALUES (?, ?, ?, ?, 0)', judge.id, Number(team), course, score);
  }

  /** Replaces one Course's timer with what `change` makes of it. */
  changeTimer(course, change) {
    if (!Number.isInteger(course) || !COURSES[course]) refuse('Unknown course.');
    this.setMeta('timers', this.state().timers.map((t, c) => (c === course ? change(t) : t)));
  }

  actions = {
    // The numbers of teams and judges are set once. Only "Start over" allows setting them again.
    'set-teams': ({ count }) => {
      if (this.state().teams.length) refuse('The number of teams is already set.');
      if (!Number.isInteger(count) || count < MIN_TEAMS || count > COLORS.length) refuse(`Choose ${MIN_TEAMS} to ${COLORS.length} teams.`);
      // Random, but from the front of the list, where the easiest colors to tell apart are.
      for (const color of shuffled(COLORS.slice(0, count))) this.sql.exec('INSERT INTO lineup (name, color, dishes) VALUES (?, ?, ?)', '', color, JSON.stringify(['', '', '']));
    },
    'save-team': ({ id, name, color, dishes }) => {
      const { teams } = this.state();
      const team = teams.find((t) => t.id === id) ?? refuse('That team no longer exists.');
      if (!COLORS.includes(color)) refuse('Pick a color from the list.');
      if (!Array.isArray(dishes) || dishes.length !== COURSES.length) refuse('Each team has three dishes.');
      const holder = teams.find((t) => t.color === color && t.id !== id);
      if (holder) {
        // Swap. Colors are unique, so let go of this team's color first.
        this.sql.exec('UPDATE lineup SET color = NULL WHERE id = ?', id);
        this.sql.exec('UPDATE lineup SET color = ? WHERE id = ?', team.color, holder.id);
      }
      const names = dishes.map((d) => text(d, 60));
      const open = this.state().status.indexOf('open');
      if (open >= 0 && names[open] !== team.dishes[open]) {
        const problem = dishProblem({ teams: teams.map((t) => (t === team ? { ...t, dishes: names } : t)) }, open);
        if (problem) refuse(`Judges are voting right now. ${problem}`);
      }
      this.sql.exec('UPDATE lineup SET name = ?, color = ?, dishes = ? WHERE id = ?', text(name, 40), color, JSON.stringify(names), id);
    },
    'set-judges': ({ count }) => {
      if (this.state().judges.length) refuse('The number of judges is already set.');
      if (!Number.isInteger(count) || count < 1 || count > MAX_JUDGES) refuse(`Choose 1 to ${MAX_JUDGES} judges.`);
      for (let n = 1; n <= count; n++) this.sql.exec('INSERT INTO judges (n, code) VALUES (?, ?)', n, newCode());
    },
    // A lost card: the seat keeps its votes, but whoever scans the new card cannot read them.
    'replace-card': ({ id }) => {
      this.sql.exec('UPDATE judges SET code = ?, joined = 0 WHERE id = ?', newCode(), Number(id));
      this.sql.exec('UPDATE votes SET hidden = 1 WHERE judge = ?', Number(id));
    },
    'open-course': ({ course }) => {
      const { teams, judges, revealed } = this.state();
      const status = [...this.state().status];
      if (!Number.isInteger(course) || !COURSES[course]) refuse('Unknown course.');
      if (revealed) refuse('The winner has been revealed. Undo the reveal first.');
      if (!teams.length || !judges.length) refuse('Set the number of teams and judges first.');
      if (status.includes('open')) refuse('Close the course that is open first.');
      const problem = dishProblem(this.state(), course);
      if (problem) refuse(problem);
      status[course] = 'open';
      this.setMeta('status', status);
    },
    'close-course': ({ course }) => {
      const status = [...this.state().status];
      if (status[course] !== 'open') refuse('That course is not open.');
      status[course] = 'closed';
      this.setMeta('status', status);
    },
    // Timers run apart from voting: neither starts or stops the other.
    'set-timer': ({ course, seconds }) => this.changeTimer(course, (t) => setTimer(t, seconds, Date.now())),
    'start-timer': ({ course }) => this.changeTimer(course, (t) => startTimer(t, Date.now())),
    'pause-timer': ({ course }) => this.changeTimer(course, (t) => pauseTimer(t, Date.now())),
    'add-time': ({ course, seconds }) => this.changeTimer(course, (t) => addTime(t, seconds, Date.now())),
    'reset-timer': ({ course }) => this.changeTimer(course, resetTimer),
    'start-all-timers': () => this.setMeta('timers', startReadyTimers(this.state().timers, Date.now())),
    freeze: ({ on }) => this.setMeta('frozen', on ? freeze(this.state()) : null),
    // One place per click. The step is sent along so a double click cannot reveal two places.
    reveal: ({ step }) => {
      if (step !== 0) {
        const { status, votes, teams, revealed } = this.state();
        if (!status.every((s) => s === 'closed')) refuse('Close all three courses first.');
        if (!votes.length) refuse('There are no votes yet.');
        if (teams.some((t) => !t.name)) refuse('Give every team a name first.');
        if (step !== revealed + 1 || step > podium(this.state()).length) refuse('That place is already revealed.');
      }
      this.setMeta('revealed', step);
      this.stopDrumroll();
      if (step) {
        this.drumroll = setTimeout(() => {
          this.stopDrumroll();
          this.broadcast();
        }, DRUMROLL);
      }
    },
    'clear-votes': ({ confirm }) => {
      if (confirm !== 'CLEAR') refuse('Type CLEAR to confirm.');
      const { timers } = this.state();
      this.sql.exec('DELETE FROM votes');
      this.sql.exec('DELETE FROM meta');
      this.setMeta('timers', timers.map(resetTimer)); // ready again, at the lengths the Admin chose
    },
    'start-over': ({ confirm }) => {
      if (confirm !== 'START OVER') refuse('Type START OVER to confirm.');
      for (const table of ['votes', 'meta', 'lineup', 'judges']) this.sql.exec(`DELETE FROM ${table}`);
    },
  };

  stopDrumroll() {
    clearTimeout(this.drumroll);
    this.drumroll = null;
  }

  // ---- live updates ----
  async connect(request, view) {
    if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'Expected a WebSocket.' }, 426);
    const admin = await this.isAdmin(request);
    const judge = this.judgeFrom(request);
    const access = { public: admin || !judge, big: admin || !judge, judge: !!judge, admin };
    const allowed = Object.hasOwn(access, view) && access[view];
    const [client, server] = Object.values(new WebSocketPair());
    if (!allowed) {
      // Accept, then close with a code: browsers hide the reason for a refused upgrade.
      server.accept();
      server.close(view === 'judge' || view === 'admin' ? 4001 : 4003, 'not allowed');
      return new Response(null, { status: 101, webSocket: client });
    }
    this.ctx.acceptWebSocket(server);
    // Remember the code too, so a replaced card signs the old phone out.
    server.serializeAttachment({ view, judge: judge?.id, code: judge?.code });
    this.send(server, this.state(), {});
    return new Response(null, { status: 101, webSocket: client });
  }

  send(socket, state, cache) {
    const { view, judge, code } = socket.deserializeAttachment();
    if (view === 'judge') {
      if (!state.judges.some((j) => j.id === judge && j.code === code)) return socket.close(4001, 'signed out');
      return socket.send(JSON.stringify(judgeView(state, judge)));
    }
    cache[view] ??= JSON.stringify(view === 'admin' ? adminView(state) : publicView(state, { big: view === 'big' }));
    socket.send(cache[view]);
  }

  broadcast() {
    this.cached = null;
    const state = this.state();
    const cache = {};
    for (const socket of this.ctx.getWebSockets()) {
      try {
        this.send(socket, state, cache);
      } catch {
        // This phone just disconnected; it gets the current state when it reconnects.
      }
    }
  }

  webSocketMessage() {}
  webSocketClose(socket, code) {
    try {
      socket.close(code === 1005 || code === 1006 ? 1000 : code);
    } catch {
      // Already closed.
    }
  }
}

// ---- helpers ----
const text = (value, max) => String(value ?? '').trim().slice(0, max);

function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function newCode() {
  let code = '';
  while (code.length < 8) {
    const byte = crypto.getRandomValues(new Uint8Array(1))[0];
    if (byte < 248) code += ALPHABET[byte % ALPHABET.length]; // 248 = 31 * 8, keeps letters equally likely
  }
  return code;
}

function cookie(request, name) {
  const found = (request.headers.get('Cookie') ?? '').split(/;\s*/).find((c) => c.startsWith(`${name}=`));
  return found?.slice(name.length + 1);
}
const setCookie = (name, value) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`;

function passwordProblem(env) {
  if (!env.ADMIN_PASSWORD) return 'No admin password is set yet. Add ADMIN_PASSWORD in Cloudflare (see the README).';
  if (env.ADMIN_PASSWORD.length < 12) return 'ADMIN_PASSWORD is too short. Use at least 12 characters.';
  return null;
}
const bytes = (s) => new TextEncoder().encode(s);
async function same(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', bytes(s))));
  return crypto.subtle.timingSafeEqual(x, y);
}
async function adminToken(env) {
  const key = await crypto.subtle.importKey('raw', bytes(env.ADMIN_PASSWORD), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, bytes('clarivate-chef admin session'));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
