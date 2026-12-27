/*
 * I.T. Never Ends - the real-time minigames by ear.
 * Loaded before a11y.js, which calls it with its helpers. Sounds are rendered files (cues/), played with Web Audio.
 *
 * One mapping everywhere, always relative to what the player controls:
 *   pan = left/right, pitch = up/down on screen, repetition and volume = closeness, timbre = what it is.
 * Cues say where things are, never what to do.
 */
window.__itneGames = (api) => {
  'use strict';
  const { say, set, focus, reactKey, liveFiber } = api;
  const clamp = (v, lo = -1, hi = 1) => Math.min(hi, Math.max(lo, v));

  // ---------- sound ----------
  const VOLUME_KEY = 'itne-a11y-cues';
  const volume = () => { const v = parseFloat(localStorage.getItem(VOLUME_KEY)); return Number.isFinite(v) ? clamp(v, 0, 100) : 70; };
  const cueLog = [];
  const buffers = {};
  let ctx = null, master = null;
  const audio = () => {
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      master = ctx.createGain();
      master.gain.value = volume() / 100;
      master.connect(ctx.destination);
      for (const [name, b64] of Object.entries(window.__itneCues || {})) {
        ctx.decodeAudioData(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer).then((b) => { buffers[name] = b; });
      }
    }
    if (ctx.state === 'suspended' && !document.hidden) ctx.resume();
    return ctx;
  };
  // A hidden window stops drawing, so the game stands still: the sounds have to stand still with it.
  const onVisible = () => { if (ctx && running.size) { if (document.hidden) ctx.suspend(); else ctx.resume(); } };
  document.addEventListener('visibilitychange', onVisible);
  const setVolume = (v) => { localStorage.setItem(VOLUME_KEY, String(v)); if (master) master.gain.setTargetAtTime(v / 100, ctx.currentTime, 0.015); };
  /** Seconds between asking for a sound and hearing it. Timing cues are asked for that much earlier. */
  const lag = () => (ctx ? (ctx.baseLatency || 0) + (ctx.outputLatency || 0) : 0) + 0.008; // plus half a frame
  const RISE = 0.7; // octaves from the middle of the screen to its top
  /** up: -1 bottom .. 1 top. */
  const play = (name, { pan = 0, up = 0, gain = 1 } = {}) => {
    pan = clamp(pan); up = clamp(up);
    // For tests: what was played where, and when it is heard.
    cueLog.push({ t: performance.now() + lag() * 1000, name, pan: +pan.toFixed(2), up: +up.toFixed(2), gain: +gain.toFixed(2) });
    if (cueLog.length > 4000) cueLog.splice(0, 1000);
    const c = audio(), buffer = buffers[name];
    if (!buffer) return;
    const src = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner();
    src.buffer = buffer;
    src.playbackRate.value = 2 ** (up * RISE);
    g.gain.value = gain;
    p.pan.value = pan;
    src.connect(g).connect(p).connect(master);
    src.start();
  };
  /** A sustained sound whose place is updated every frame. */
  const allTones = new Set();
  class Tone {
    constructor(name) { this.name = name; this.node = null; this.state = { pan: 0, up: 0, gain: 0 }; }
    set({ pan = 0, up = 0, gain = 0 }) {
      allTones.add(this);
      this.state = { pan: clamp(pan), up: clamp(up), gain };
      const c = audio();
      if (!this.node) {
        if (!buffers[this.name] || gain <= 0.001) return;
        const src = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner();
        src.buffer = buffers[this.name];
        src.loop = true;
        g.gain.value = 0;
        p.pan.value = clamp(pan);
        src.connect(g).connect(p).connect(master);
        src.start();
        this.node = { src, g, p };
      }
      const t = c.currentTime;
      this.node.g.gain.setTargetAtTime(gain, t, 0.012);
      this.node.p.pan.setTargetAtTime(clamp(pan), t, 0.012);
      this.node.src.playbackRate.setTargetAtTime(2 ** (clamp(up) * RISE), t, 0.012);
    }
    stop() {
      allTones.delete(this);
      if (!this.node) return;
      const { src, g } = this.node;
      g.gain.setTargetAtTime(0, ctx.currentTime, 0.012);
      src.stop(ctx.currentTime + 0.1);
      this.node = null;
      this.state = { pan: 0, up: 0, gain: 0 };
    }
  }
  /** A repeating cue; the interval is re-read every frame, so it speeds up as soon as something gets closer. */
  class Pulse {
    constructor() { this.last = -1e9; }
    tick(now, interval, name, place) { if (now - this.last >= interval) { this.last = now; play(name, place); } }
  }

  // ---------- reading a game's state from React hooks ----------
  const hooksOf = (fiber) => {
    const out = [];
    for (let h = fiber.memoizedState; h && typeof h === 'object' && 'next' in h; h = h.next) out.push(h.memoizedState);
    return out;
  };
  /** The component inside root whose hooks pass test. read() returns its current hooks, or null once it is gone. */
  const findState = (root, test) => {
    const seen = new Set();
    for (const el of root.querySelectorAll('*')) {
      let f = reactKey(el, '__reactFiber$');
      if (!f) continue;
      for (f = liveFiber(f); f && !seen.has(f); f = f.return) {
        seen.add(f);
        if (typeof f.type === 'string' || typeof f.type === 'symbol' || !f.memoizedState) continue;
        if (!test(hooksOf(f), f.memoizedProps || {})) continue;
        const type = f.type;
        let from = el;
        return {
          read() {
            if (!from.isConnected) { const again = root.isConnected && findState(root, test); if (!again) return null; from = again.from; }
            let g = liveFiber(reactKey(from, '__reactFiber$'));
            while (g && g.type !== type) g = g.return;
            return g ? hooksOf(g) : null;
          },
          from,
        };
      }
    }
    return null;
  };
  const refWith = (hooks, test) => hooks.find((h) => h && typeof h === 'object' && 'current' in h && h.current && typeof h.current === 'object' && test(h.current));

  const steps = (n, one, other) => (n ? `${Math.abs(n)} ${n > 0 ? one : other}` : '');
  const where = (dx, dy) => [steps(dx, 'right', 'left'), steps(dy, 'up', 'down')].filter(Boolean).join(', ') || 'right here';
  const DIRS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  const isPress = (e) => e.key === 'Enter' || e.key === ' ';

  /** Makes a drawn board reachable: the screen reader hands the keys to the page while it has the focus. */
  const board = (el, label, onKey) => {
    if (el.dataset.itneBoard === undefined) {
      el.dataset.itneBoard = '';
      el.addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.altKey || e.metaKey || e.key === 'Tab') return;
        if (onKey(e)) { e.preventDefault(); e.stopPropagation(); }
      });
    }
    set(el, { role: 'application', tabindex: '0', 'aria-label': label });
    const at = document.activeElement;
    if (!at || at === document.body || !at.isConnected || (at.matches('[role="group"],[role="application"]') && at.contains(el))) focus(el); // straight away: the clock may be running
  };
  /** Drags on a canvas exactly as a mouse would, in the canvas's own coordinates. */
  const pointer = (canvas, width, height) => {
    canvas.setPointerCapture = () => {};
    canvas.releasePointerCapture = () => {};
    return (type, x, y) => {
      const r = canvas.getBoundingClientRect();
      canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, button: type === 'pointermove' ? -1 : 0,
        buttons: type === 'pointerup' ? 0 : 1, clientX: r.left + (x * r.width) / (width || r.width), clientY: r.top + (y * r.height) / (height || r.height) }));
    };
  };

  // ---------- SNAKE ----------
  const snake = (root) => {
    const state = findState(root, (h) => Array.isArray(h[1]) && h[1][0]?.x !== undefined && h[2]?.x !== undefined && typeof h[3]?.current === 'string');
    if (!state) return null;
    const food = new Pulse(), wall = new Pulse();
    let score = 0, lined = false, phase = '', cell = '';
    return {
      tick(now) {
        const h = state.read();
        if (!h) return false;
        const [mode, body, target, dir] = h;
        const head = body[0], dx = target.x - head.x, dy = head.y - target.y;
        if (mode !== phase) {
          phase = mode;
          if (mode === 'waiting') { score = 0; say(`Food: ${where(dx, dy)}. Press an arrow key to start.`); }
        }
        if (mode !== 'playing') return true;
        const place = { pan: dx / 8, up: dy / 8 };
        const distance = Math.abs(dx) + Math.abs(dy);
        if (h[5] > score) { score = h[5]; play('hit'); }
        food.tick(now, clamp(80 + distance * 25, 110, 480), 'goal', { ...place, gain: clamp(1.1 - distance / 40, 0.45, 1) });
        const here = `${head.x},${head.y}`;
        if (here !== cell) {
          cell = here;
          const now2 = !dx || !dy; // in line with the food: this is where to turn
          if (now2 && !lined) play('aligned', place);
          lined = now2;
        }
        const [vx, vy] = { LEFT: [-1, 0], RIGHT: [1, 0], UP: [0, -1], DOWN: [0, 1] }[dir.current];
        let free = 0;
        for (let x = head.x + vx, y = head.y + vy; free < 5 && x >= 0 && x < 20 && y >= 0 && y < 20 && !body.some((b) => b.x === x && b.y === y); x += vx, y += vy) free++;
        if (free < 5) wall.tick(now, 60 + free * 45, 'wall', { pan: vx, up: -vy });
        return true;
      },
    };
  };

  // ---------- STACKER ----------
  const stacker = (root) => {
    const state = findState(root, (h) => !!refWith(h, (c) => typeof c.placeBlock === 'function'));
    const engine = state && refWith(state.read() || [], (c) => typeof c.placeBlock === 'function')?.current;
    if (!engine) return null;
    const hum = new Tone('hum');
    let count = 0, last = null, way = 0;
    return {
      stop: () => hum.stop(),
      tick() {
        const { blocks } = engine;
        if (engine.state !== 'playing' || blocks.length < 2) { hum.stop(); count = blocks.length; return root.isConnected; }
        if (blocks.length !== count) {
          if (blocks.length > count && count > 1) {
            const placed = blocks[blocks.length - 2], before = blocks[blocks.length - 3];
            const size = placed.dimension[placed.workingDimension], was = before.dimension[placed.workingDimension];
            say(size > was - 0.31 ? 'Perfect' : `${Math.round((size / 10) * 100)} percent wide`);
          }
          count = blocks.length;
          last = null;
        }
        const block = blocks[blocks.length - 1], plane = block.workingPlane;
        const off = block.position[plane] - block.targetBlock.position[plane];
        hum.set({ pan: off / 10, gain: 0.2 + 0.4 * (1 - Math.min(1, Math.abs(off) / 12)) });
        const heard = off + block.direction * lag(); // where the block is by the time the tick is heard
        if (last !== null && Math.sign(heard) !== Math.sign(last)) play('aligned');
        if (way && Math.sign(block.direction) !== way) play('step', { pan: Math.sign(off), gain: 1 });
        way = Math.sign(block.direction);
        last = heard;
        return true;
      },
    };
  };

  // ---------- SPAM FILTER: the meter ----------
  // Zones of this build, in percent of the meter: green keeps the mail, red bins it.
  const ZONES = [[15, 'keep'], [35, 'spam'], [50, 'keep'], [70, 'spam'], [85, 'keep'], [101, 'spam']];
  const meter = (root) => {
    const state = findState(root, (h, p) => 'skipIntroMemo' in p && 'onSecretEnding' in p);
    if (!state) return null;
    const tones = { keep: new Tone('keep'), spam: new Tone('spam') };
    let quietUntil = 0, mail = null, was = null, speed = 0;
    const silence = () => Object.values(tones).forEach((t) => t.stop());
    return {
      stop: silence,
      tick(now) {
        const h = state.read();
        if (!h) { silence(); return false; }
        const real = h[10]?.current, stopped = h[8];
        let pos = real;
        const v = was && now > was.now ? Math.abs(real - was.real) / (now - was.now) : 0; // percent per ms
        if (v > 0.03) speed = speed ? speed * 0.8 + v * 0.2 : v;
        if (typeof real === 'number' && speed) { // a zone lasts little over a tenth of a second, so play where the meter will be when it is heard
          pos = real + (h[11]?.current || 1) * speed * lag() * 1000;
          pos = pos < 0 ? -pos : pos > 100 ? 200 - pos : pos;
        }
        was = { now, real };
        if (h[0] !== 'playing' || stopped || typeof pos !== 'number' || !root.querySelector('[data-itne="meter"]')) { silence(); return true; }
        if (h[3] && h[3].id !== mail) { mail = h[3].id; quietUntil = now + Math.min(9000, `${h[3].from}${h[3].subject}${h[3].preview}`.length * 55); }
        const zone = ZONES.find(([end]) => pos < end)[1];
        const level = now < quietUntil ? 0.08 : 0.4; // stay under the mail while it is being read
        for (const [name, tone] of Object.entries(tones)) tone.set({ pan: (pos - 50) / 50, gain: name === zone ? level : 0 });
        return true;
      },
    };
  };

  // ---------- FIREWALL ----------
  const firewall = (root) => {
    const canvas = root.querySelector('canvas');
    const state = canvas && findState(root, (h) => !!refWith(h, (c) => 'pulling' in c));
    if (!state) return null;
    const hooks = state.read();
    if (hooks[1] !== 'playing') return null;
    const [, enemies] = hooks.filter((h) => h && typeof h === 'object' && 'current' in h && Array.isArray(h.current)); // shots, enemies, particles
    const sling = refWith(hooks, (c) => 'pulling' in c);
    const drag = pointer(canvas, 340, 280);
    const pulses = new WeakMap(), health = new WeakMap();
    let angle = 0, known = [], onTarget = null, ten = false;
    const started = performance.now();
    const aim = () => {
      const a = (angle * Math.PI) / 180;
      if (!sling.current.pulling) drag('pointerdown', 170, 240);
      drag('pointermove', 170 - 79 * Math.sin(a), 240 + 79 * Math.cos(a));
    };
    const place = (e) => ({ pan: (e.x - 170) / 140, up: 1 - e.y / 130 });
    const underAim = () => enemies.current.filter((e) => e.y > -5).find((e) => {
      const dx = e.x - 170, dy = 240 - e.y;
      return dy > 0 && Math.abs(Math.atan2(dx, dy) - (angle * Math.PI) / 180) < Math.asin(Math.min(1, (16 + e.size) / 2 / Math.hypot(dx, dy)));
    });
    board(canvas.parentElement, 'Firewall. Left and right arrows aim, Space fires.', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        angle = clamp(angle + (e.key === 'ArrowLeft' ? -4 : 4), -76, 76);
        aim();
        play('step', { pan: angle / 60, gain: 0.8 });
        return true;
      }
      if (isPress(e)) {
        if (!e.repeat) { aim(); drag('pointerup', 0, 0); aim(); }
        return true;
      }
      return false;
    });
    return {
      board: canvas.parentElement,
      tick(now) {
        const h = state.read();
        if (!h || !canvas.isConnected) return false;
        if (h[1] !== 'playing') return true;
        const list = enemies.current;
        for (const e of known) if (!list.includes(e)) play(e.y > 250 ? 'lost' : 'hit', place(e));
        for (const e of list) { if (health.has(e) && e.health < health.get(e)) play('aligned', place(e)); health.set(e, e.health); }
        known = [...list];
        for (const e of [...list].sort((a, b) => b.y - a.y).slice(0, 3)) {
          if (e.y < 0) continue;
          if (!pulses.has(e)) pulses.set(e, new Pulse());
          pulses.get(e).tick(now, 620 - 460 * clamp(e.y / 250, 0, 1), 'danger', { ...place(e), gain: 0.45 + 0.5 * clamp(e.y / 250, 0, 1) });
        }
        const t = underAim();
        if (t && t !== onTarget) play('aligned', place(t));
        onTarget = t || null;
        if (!ten && now - started > 10000) { ten = true; say('10 seconds'); }
        return true;
      },
    };
  };

  // ---------- PACKET ROUTER (cross twenty lanes) ----------
  // Its state lives in a closure, but everything on screen is a three.js object: catch the scene as it is built.
    const onLoad = (e) => {
    if (!/three\.min\.js/.test(e.target?.src || '') || !window.THREE?.Scene) return;
    const proto = window.THREE.Scene.prototype, add = proto.add;
    proto.add = function (...items) { window.__itneScene = this; return add.apply(this, items); };
  };
  document.addEventListener('load', onLoad, true); // runs before the script element's own onload

  const CELL = 84, EDGE = 714 - 42;
  const widthOf = (group) => group.children?.[0]?.geometry?.parameters?.width;
  const router = (root) => {
    const canvas = root.querySelector('canvas');
    const mine = window.__itneScene;
    if (!canvas || !mine) return null;
    const player = mine.children.find((c) => widthOf(c) === 30);
    const lanes = new Map();
    for (const c of mine.children) {
      if (widthOf(c) !== 1428) continue;
      const vehicles = c.children.filter((v) => widthOf(v) === 80 || widthOf(v) === 200);
      const racks = c.children.filter((v) => widthOf(v) === 36).map((v) => Math.round((v.position.x + EDGE) / CELL));
      lanes.set(Math.round(c.position.y / CELL), { vehicles, racks, half: widthOf(vehicles[0] || {}) === 200 ? 105 : 60, trucks: widthOf(vehicles[0] || {}) === 200,
        leftward: vehicles[0] ? Math.abs(vehicles[0].rotation.z) < 1 : false });
    }
    if (!player || lanes.size < 20) return null;
    const ahead = [new Tone('hum'), new Tone('hum')], behind = new Tone('hum');
    const blocked = new Pulse(), blockedBehind = new Pulse(), beside = new Pulse(), coming = new Pulse();
    let at = '', lane = -1;
    const cell = () => [Math.round((player.position.x + EDGE) / CELL), Math.round(player.position.y / CELL)];
    const describe = (n, col) => {
      const l = lanes.get(n);
      if (n >= 20) return 'exit ahead';
      if (!l) return '';
      if (l.vehicles.length) return `${l.trucks ? 'trucks' : 'cars'} from the ${l.leftward ? 'right' : 'left'}`;
      if (l.racks.length) return l.racks.includes(col) ? `server rack in front, ${gaps(l, col, lanes.get(n - 1))}` : 'server racks, open in front';
      return 'open';
    };
    const gaps = (l, col, own) => { // only gaps that can be reached along the player's own lane
      const free = (d) => { for (let i = 1; i < 17; i++) { const c = col + d * i; if (c < 0 || c > 16 || own?.racks.includes(c)) return 0; if (!l.racks.includes(c)) return i; } return 0; };
      return [free(-1) && `gap ${free(-1)} left`, free(1) && `gap ${free(1)} right`].filter(Boolean).join(' or ') || 'no way round from here, go back';
    };
    const silence = () => { ahead.forEach((t) => t.stop()); behind.stop(); };
    const onKey = (e) => {
      const d = DIRS[e.key];
      if (!d || e.repeat || !player.parent) return;
      const [col, row] = cell(), c = col + d[0], r = row + d[1];
      if (c < 0 || c > 16 || r < 0 || lanes.get(r)?.racks.includes(c)) play('wall', { pan: d[0], up: d[1] });
    };
    window.addEventListener('keydown', onKey, true);
    return {
      stop() { silence(); window.removeEventListener('keydown', onKey, true); if (window.__itneScene === mine && !canvas.isConnected) window.__itneScene = null; },
      tick(now) {
        if (!canvas.isConnected) return false;
        if (!player.parent) { silence(); return true; } // hit: the game takes the player off the board
        const [col, row] = cell(), x = player.position.x;
        if (row >= 20) { silence(); return true; }
        if (`${col},${row}` !== at) {
          const moved = at !== '';
          at = `${col},${row}`;
          if (moved) play('step', { gain: 1 });
          if (row !== lane) { lane = row; say(`${row ? `Lane ${row}, ` : ''}${describe(row + 1, col)}`); }
          else if (lanes.get(row + 1)?.racks.length) say(describe(row + 1, col));
        }
        const next = lanes.get(row + 1);
        const traffic = (l) => (l?.vehicles || []).map((v) => v.position.x - x).sort((a, b) => Math.abs(a) - Math.abs(b));
        const near = traffic(next), back = lanes.get(row - 1), rear = traffic(back);
        // One hum per side: the nearest two could both be driving away, hiding the one that is coming.
        [near.find((d) => d < 0), near.find((d) => d >= 0)].forEach((dx, i) => {
          const tone = ahead[i];
          if (dx === undefined || Math.abs(dx) > 560) tone.set({ gain: 0 });
          else tone.set({ pan: dx / 420, up: 0.7, gain: 0.55 * (1 - Math.abs(dx) / 560) ** 1.4 });
        });
        if (near.length && Math.abs(near[0]) < next.half + 15) blocked.tick(now, 90, 'wall', { pan: near[0] / 420, up: 0.7, gain: 0.9 });
        const follow = rear.find((d) => Math.abs(d) < back.half + 15 || (back.leftward ? d > 0 : d < 0)); // behind: only what is on its way to that spot
        if (follow !== undefined && Math.abs(follow) < 560) behind.set({ pan: follow / 420, up: -0.7, gain: 0.35 * (1 - Math.abs(follow) / 560) ** 1.4 });
        else behind.set({ gain: 0 });
        if (rear.length && Math.abs(rear[0]) < back.half + 15) blockedBehind.tick(now, 110, 'wall', { pan: rear[0] / 420, up: -0.7, gain: 0.7 });
        // Something in the player's own lane, on its way here.
        const own = lanes.get(row);
        const tail = traffic(own).find((dx) => (own.leftward ? dx < 0 : dx > 0) && Math.abs(dx) < own.half + 15 + CELL);
        if (tail !== undefined) beside.tick(now, 100, 'wall', { pan: Math.sign(tail), gain: 0.7 });
        const threat = (own?.vehicles || []).map((v) => v.position.x - x).filter((dx) => (own.leftward ? dx > -own.half : dx < own.half)).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
        if (threat !== undefined && Math.abs(threat) < 620) {
          const gap = Math.max(0, Math.abs(threat) - own.half - 15);
          coming.tick(now, 90 + gap * 0.75, 'danger', { pan: threat / 420, gain: clamp(1.1 - gap / 650, 0.3, 1) });
        }
        return true;
      },
    };
  };

  // ---------- CABLE CONNECT ----------
  const STEP = 26, SNAP = 38;
  const crosses = (a, b, c, d) => {
    const side = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
    return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
  };
  const cables = (root) => {
    const canvas = root.querySelector('canvas');
    const state = canvas && findState(root, (h, p) => 'levelIndex' in p && 'onLevelComplete' in p);
    if (!state) return null;
    const hooks = state.read();
    const nodesRef = refWith(hooks, (c) => Array.isArray(c) && c[0]?.kind), wiresRef = refWith(hooks, (c) => Array.isArray(c) && c[0]?.sourceId);
    const liveRef = refWith(hooks, (c) => 'startedFrom' in c && 'path' in c);
    if (!nodesRef || !wiresRef || !liveRef) return null;
    const drag = pointer(canvas), beacon = new Pulse();
    const side = (kind) => nodesRef.current.filter((n) => n.kind === kind).sort((a, b) => a.y - b.y);
    const socket = (color) => nodesRef.current.find((n) => n.kind === 'target' && n.color === color);
    const wire = (color) => wiresRef.current.find((w) => w.color === color);
    const size = () => canvas.getBoundingClientRect();
    const place = (from, to) => ({ pan: (to.x - from.x) / (size().width / 3), up: (from.y - to.y) / (size().height / 3) });
    const inWay = (from, to, color) => wiresRef.current.find((w) => w.color !== color && w.path.length > 1 && w.path.some((p, i) => i && crosses(from, to, w.path[i - 1], p)));
    const at = (p) => `${Math.round(p.x / STEP)} across, ${Math.round(p.y / STEP)} down`; // in key presses from the top left corner
    let chosen = 0, carrying = null, spot = null, over = null;
    const plugName = (n) => `${n.color} plug${wire(n.color).targetId ? ', connected' : ''}`;
    const list = (kind) => side(kind).map((n) => `${n.color} ${at(n)}`).join('; ');
    const overview = () => `Board ${Math.round(size().width / STEP)} across, ${Math.round(size().height / STEP)} down. Plugs: ${list('source')}. Sockets: ${list('target')}.`;
    const drop = (x, y) => { drag('pointerup', x, y); carrying = null; };
    board(canvas.parentElement, 'Cable board. Up and down arrows choose a plug, left or right repeats the layout. Enter picks a plug up, arrows carry it, Enter says where you are, Escape puts it back.', (e) => {
      const d = DIRS[e.key];
      const plugs = side('source');
      if (!carrying) {
        if (d && d[1]) {
          chosen = clamp(chosen - d[1], 0, plugs.length - 1);
          const n = plugs[chosen], s = socket(n.color);
          say(`${plugName(n)}, ${at(n)}. Socket ${at(s)}`);
          play('goal', place(n, s));
          return true;
        }
        if (isPress(e) && !e.repeat) {
          const n = plugs[chosen];
          drag('pointerdown', n.x, n.y);
          if (!liveRef.current.color) return true;
          carrying = n.color;
          spot = { x: n.x, y: n.y };
          over = n;
          say(`Carrying ${n.color}`);
          return true;
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { if (!e.repeat) say(overview()); return true; }
        return false;
      }
      if (e.key === 'Escape' || e.key === 'Backspace') { const c = carrying; drop(-500, -500); say(`${c} put back`); return true; }
      if (!d) { if (isPress(e) && !e.repeat) say(at(spot)); return isPress(e); }
      const r = size(), to = { x: clamp(spot.x + d[0] * STEP, 5, r.width - 5), y: clamp(spot.y - d[1] * STEP, 5, r.height - 5) };
      if (Math.hypot(to.x - spot.x, to.y - spot.y) < 6) { play('wall', { pan: d[0], up: d[1] }); return true; }
      const hit = inWay(spot, to, carrying);
      if (hit) { play('wall', { pan: d[0], up: d[1] }); if (!e.repeat) say(`${hit.color} cable`); return true; } // cables are solid: crossing one burns the board
      drag('pointermove', to.x, to.y);
      spot = to;
      play('step', { gain: 0.8 });
      const s = socket(carrying);
      if (Math.hypot(s.x - spot.x, s.y - spot.y) < SNAP && !inWay(spot, s, carrying)) {
        const c = carrying;
        drop(s.x, s.y);
        const left = wiresRef.current.filter((w) => !w.targetId).length;
        play('hit');
        say(`${c} connected. ${left ? `${left} left` : 'All connected'}`);
        chosen = Math.max(0, plugs.findIndex((n) => !wire(n.color).targetId));
        return true;
      }
      const under = nodesRef.current.find((n) => Math.hypot(n.x - spot.x, n.y - spot.y) < SNAP - 6 && n.color !== carrying) || null;
      if (under && under !== over) say(`over ${under.color} ${under.kind === 'source' ? 'plug' : 'socket'}`); // running over it could seal it off
      over = under;
      for (const [dx, dy] of Object.values(DIRS)) { // a cable within two steps on that side
        if (inWay(spot, { x: spot.x + dx * STEP * 2, y: spot.y - dy * STEP * 2 }, carrying)) play('wall', { pan: dx, up: dy, gain: 0.45 });
      }
      return true;
    });
    say(overview());
    return {
      board: canvas.parentElement,
      tick(now) {
        if (!canvas.isConnected) return false;
        if (!carrying) return true;
        if (!liveRef.current.color) { carrying = null; return true; } // the game let go of it
        const s = socket(carrying), distance = Math.hypot(s.x - spot.x, s.y - spot.y);
        beacon.tick(now, clamp(120 + distance * 0.6, 140, 700), 'goal', place(spot, s));
        return true;
      },
    };
  };

  // ---------- which game is on ----------
  const GAMES = {
    daemon_hunter: [snake, 'By ear: the wooden bell is the food. Left and right is where it sounds, higher means further up, faster means closer. A sharp tick means you are in line with it. A rattle is a wall or your own tail coming up.'],
    legacy_stack: [stacker, 'By ear: the first Space lays the base. Then a hum slides from side to side with the block, and a sharp tick sounds each time it is exactly over the tower. Press Space on the tick.'],
    packet_router: [router, 'Cross 20 lanes with the arrow keys. There is no time limit. The hum is traffic, where it is from left to right: high is the lane ahead, low is the lane behind you. A rattle means that spot is taken right now, so the way is free when it stops. Harsh pings are traffic coming at you in your own lane; you hop faster than it drives.'],
    cable_connect: [cables, 'Cables must not cross. Positions are counted in key presses from the top left corner. The wooden bell is the socket for the cable you carry; a rattle is another cable close by, on that side. Pick a connected plug up again to redo it. The clock starts when you pick up the first plug, so plan before that.'],
    spam_filter: [meter, 'By ear: a clear tone means keep, a low buzz means spam, and they move with the meter from left to right. The buzz lasts longest at the right end and the clear tone at the left end.'],
    firewall: [firewall, 'By ear: harsh pings are attackers. Left and right is where they are, they get lower and faster as they fall. A sharp tick means one is in your line of fire. Left and right arrows aim, Space fires.'],
  };
  const idOf = (card) => (card?.type === 'firewall' ? 'firewall' : card?.minigameConfig?.id);
  const running = new Map(); // panel root -> game
  let frame = 0;
  const loop = (now) => {
    for (const [root, game] of running) {
      let alive = false;
      try { alive = root.isConnected && game.tick(now); } catch (e) { console.error('[a11y] game', e); }
      if (!alive) { try { game.stop?.(); } catch {} running.delete(root); }
    }
    frame = running.size ? requestAnimationFrame(loop) : 0;
    if (!frame && ctx) setTimeout(() => { if (!frame && ctx.state === 'running') ctx.suspend(); }, 1500);
  };
  const update = (root, card) => {
    const entry = GAMES[idOf(card)];
    if (!entry || running.has(root)) return;
    audio();
    const game = entry[0](root);
    if (!game) return;
    running.set(root, game);
    if (idOf(card) === 'packet_router') say(entry[1]);
    if (!frame) frame = requestAnimationFrame(loop);
  };

  // ---------- volume and "what does it sound like", inside the game's own Settings ----------
  const GLOSSARY = [
    ['Goal', 'goal', 'food, or the socket for your cable'], ['Danger', 'danger', 'attackers, or traffic coming at you'],
    ['Moving', 'hum', 'traffic in the lane ahead or behind, or the sliding block'], ['Obstacle', 'wall', 'a wall, a rack, a cable, or a taken spot'],
    ['In line', 'aligned', 'lined up with something'], ['Success', 'hit', 'eaten, hit or connected'], ['Breach', 'lost', 'an attacker got through'],
    ['Keep', 'keep', 'meter on green'], ['Spam', 'spam', 'meter on red'],
  ];
  const sample = (name) => {
    audio();
    const at = (i, place) => setTimeout(() => {
      if (!['hum', 'keep', 'spam'].includes(name)) return play(name, place);
      const t = new Tone(name); t.set({ ...place, gain: 0.5 }); setTimeout(() => t.stop(), 350);
    }, 120 + i * 480);
    [{ pan: -1 }, { pan: 0 }, { pan: 1 }].forEach((p, i) => at(i, p));
  };
  const settings = (dialog) => {
    const host = [...dialog.querySelectorAll('.overflow-y-auto')].pop();
    if (!host || host.querySelector('[data-itne="cues"]')) return;
    const box = document.createElement('div');
    box.dataset.itne = 'cues';
    box.className = 'space-y-2 p-2 border border-primary/20 rounded bg-primary/5';
    set(box, { role: 'group', 'aria-label': 'Minigame sounds' });
    const label = document.createElement('label');
    label.className = 'text-xs font-mono block';
    label.textContent = 'Minigame sounds volume';
    const range = document.createElement('input');
    Object.assign(range, { type: 'range', min: 0, max: 100, step: 5, value: volume(), className: 'w-full' });
    const name = () => set(range, { 'aria-label': 'Minigame sounds volume', 'aria-valuetext': range.value === '0' ? 'off' : `${range.value}%` });
    name();
    range.addEventListener('input', () => { setVolume(+range.value); name(); });
    range.addEventListener('change', () => { audio(); play('goal'); });
    const list = document.createElement('ul');
    set(list, { 'aria-label': 'Listen to each sound: left, centre, right' });
    for (const [title, cue, meaning] of GLOSSARY) {
      const li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button';
      b.className = 'text-xs font-mono underline text-left';
      b.textContent = `${title}: ${meaning}`;
      b.addEventListener('click', () => sample(cue));
      li.append(b);
      list.append(li);
    }
    box.append(label, range, list);
    host.append(box);
  };

  return {
    update, settings, cueLog, running, lag,
    howTo: (card) => GAMES[idOf(card)]?.[1] || '',
    boardOf: (root) => running.get(root)?.board || null,
    tones: () => [...allTones].map((t) => ({ name: t.name, ...t.state })), // for tests: what is sounding now
    stop() {
      document.removeEventListener('load', onLoad, true);
      document.removeEventListener('visibilitychange', onVisible);
      for (const g of running.values()) g.stop?.();
      running.clear();
      cancelAnimationFrame(frame);
      ctx?.close();
    },
  };
};
