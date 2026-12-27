/*
 * I.T. Never Ends - screen reader support. v0.2.0
 * Plain web semantics only: roles, names, live regions and focus. The one key it adds: Escape closes dialogs the
 * game leaves open.
 * Runs in the page (main world), loaded from electron-preload.js, and never touches the game's bundle.
 * Game state is read from React props, whose names survive minification (card, onChoice, line...).
 */
(() => {
  'use strict';
  if (window.__itneA11y) window.__itneA11y.stop();

  // ---------- small helpers ----------
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const set = (el, attrs) => {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined) { if (el.hasAttribute(k)) el.removeAttribute(k); }
      else if (el.getAttribute(k) !== String(v)) el.setAttribute(k, v);
    }
    return el;
  };
  let uid = 0;
  const idOf = (el) => el.id || (el.id = `itne-a11y-${++uid}`);
  const shown = (el) => {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  /** Text as a screen reader gets it: no aria-hidden glitch layers, no <style>, none of our own nodes. */
  const textOf = (el, skipButtons = false) => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), out = [];
    while (w.nextNode()) if (!w.currentNode.parentElement.closest(`[aria-hidden="true"],style,script,[data-itne]${skipButtons ? ',button' : ''}`)) out.push(w.currentNode.data);
    return clean(out.join(' '));
  };
  const INTERACTIVE = 'button,a[href],input,select,textarea,[role="button"]';
  const own = (el) => el.nodeType === 1 && el.closest('[data-itne]');

  // ---------- React props ----------
  const reactKey = (el, prefix) => { for (const k of Object.keys(el)) if (k.startsWith(prefix)) return el[k]; return null; };
  const domProps = (el) => reactKey(el, '__reactProps$') || {};
  // A DOM node can point at the stale half of a fiber pair; walk down from the root to get the live one.
  const liveFiber = (fiber) => {
    const path = [];
    let n = fiber;
    while (n.return) { path.push(n); n = n.return; }
    let cur = n.stateNode && n.stateNode.current;
    if (!cur) return fiber;
    for (let i = path.length - 1; i >= 0; i--) {
      let c = cur.child;
      while (c && c !== path[i] && c.alternate !== path[i]) c = c.sibling;
      if (!c) return fiber;
      cur = c;
    }
    return cur;
  };
  /** Nearest component above el whose props pass test: { props, root } (root = its outermost DOM element). */
  const component = (el, test, max = 40) => {
    let f = reactKey(el, '__reactFiber$');
    if (!f) return null;
    f = liveFiber(f);
    let root = el;
    for (let i = 0; f && i < max; i++, f = f.return) {
      if (typeof f.type === 'string') { if (f.stateNode) root = f.stateNode; continue; }
      const p = f.memoizedProps;
      if (p && typeof p === 'object' && test(p)) return { props: p, root };
    }
    return null;
  };

  // ---------- visually hidden nodes and live regions ----------
  const style = document.createElement('style');
  style.dataset.itne = 'style';
  style.textContent = `.itne-sr{position:absolute!important;width:1px!important;height:1px!important;margin:-1px!important;padding:0!important;border:0!important;overflow:hidden!important;clip-path:inset(50%)!important;white-space:nowrap!important}
[data-itne-focus]:focus{outline:none}`;
  const live = {};
  const makeLive = (mode) => {
    const d = document.createElement('div');
    d.className = 'itne-sr';
    d.dataset.itne = 'live';
    set(d, { 'aria-live': mode, 'aria-relevant': 'additions', 'aria-atomic': 'false' });
    return d;
  };
  const ensureInfra = () => {
    if (!style.isConnected) document.head.append(style);
    for (const mode of ['polite', 'assertive']) {
      live[mode] ||= makeLive(mode);
      if (!live[mode].isConnected) document.body.append(live[mode]);
    }
  };
  const log = [], recent = [];
  const say = (text, mode = 'polite') => {
    text = clean(text);
    if (!text) return;
    ensureInfra();
    log.push(text); if (log.length > 200) log.shift();
    recent.push({ t: performance.now(), text });
    const line = document.createElement('div');
    line.textContent = text;
    live[mode].append(line);
    setTimeout(() => line.remove(), 15000);
  };
  const srNode = (parent, key, tag = 'span') => {
    let n = parent.querySelector(`:scope > [data-itne="${key}"]`);
    if (!n) {
      n = document.createElement(tag);
      n.dataset.itne = key;
      n.className = 'itne-sr';
      parent.append(n);
    }
    return n;
  };
  const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  const focus = (el) => {
    if (!el || !el.isConnected) return;
    if (!el.matches(INTERACTIVE) && !el.hasAttribute('tabindex')) { el.tabIndex = -1; el.dataset.itneFocus = ''; }
    el.focus({ preventScroll: true });
  };
  const focusIsLoose = () => {
    const a = document.activeElement;
    return !a || a === document.body || a === document.documentElement || !a.isConnected;
  };

  // ---------- recorded voices: never talk over them ----------
  const voices = new Set();
  const realPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    if (/sounds\/(vera|vera_lategame|voice_logs|archive_voices|review_board|reviews)\//.test(this.currentSrc || this.src)) voices.add(this);
    return realPlay.apply(this, args);
  };
  const voicePlaying = () => {
    for (const a of voices) {
      if (a.ended || a.paused || a.volume === 0 || a.muted) { if (a.ended) voices.delete(a); } else return true;
    }
    return false;
  };

  // ---------- keyboard: a focused button behaves like a button ----------
  // The game listens for Enter/Space on window and preventDefault()s them, which would press whatever the
  // game has highlighted instead of the focused control. Keep those keys away from it while a control has focus.
  const onKey = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (!(e.target instanceof Element)) return;
    const t = e.target.closest(INTERACTIVE);
    if (!t) return;
    e.stopImmediatePropagation();
    if (t.dataset.itne === 'meter') { e.preventDefault(); if (e.type === 'keydown' && !e.repeat) stopMeter(); return; } // timing game: do not wait for the key to come up
    if (e.type === 'keydown' && e.repeat && t.matches('button,[role="button"]')) return void e.preventDefault();
    if (e.type === 'keydown' && t.matches('[role="button"]:not(button)')) { e.preventDefault(); t.click(); }
  };

  // Escape closes the top dialog when the game itself does not react to it.
  const onEscape = (e) => {
    if (e.key !== 'Escape' || e.repeat) return;
    const d = topDialog();
    if (!d) return;
    setTimeout(() => {
      if (topDialog() !== d || !shown(d)) return;
      const b = $$('button', d).find((x) => /^(\W*)(close|back|cancel|resume|acknowledge|return)\b/i.test(nameOf(x)));
      if (b) b.click();
    }, 200);
  };

  // Real-time minigames by ear (games.js).
  const games = window.__itneGames?.({ say, set, focus, reactKey, liveFiber }) || null;
  const minigameCard = (root) => component(root.querySelector('div') || root, (p) => p.card?.minigameConfig || p.card?.type === 'firewall', 40)?.props.card;

  // ---------- generic clean-up of new content ----------
  const ICONS = { x: 'Close', minus: 'Decrease', plus: 'Increase', 'arrow-left': 'Back', 'chevron-left': 'Previous', 'chevron-right': 'Next',
    'chevron-up': 'Up', 'chevron-down': 'Down', 'refresh-cw': 'Refresh', 'trash-2': 'Delete', trash: 'Delete', archive: 'Archive', reply: 'Reply', star: 'Star', play: 'Play', pause: 'Pause' };
  const nameOf = (b) => clean(b.getAttribute('aria-label') || textOf(b) || b.title);
  const makeButton = (el, label) => {
    set(el, { role: 'button', tabindex: '0' });
    if (label) set(el, { 'aria-label': label });
  };
  const proxies = new Map(); // clickable box -> our button inside it
  const ownText = (el) => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), out = [];
    while (w.nextNode()) if (!w.currentNode.parentElement.closest('button,[data-itne]')) out.push(w.currentNode.data);
    return clean(out.join(' '));
  };
  const updateProxies = () => {
    for (const [el, b] of proxies) {
      if (!el.isConnected) { proxies.delete(el); continue; }
      setText(b, ownText(el));
    }
    for (const el of $$('[data-itne="proxy"],[role="dialog"] [role="button"]')) {
      const c = component(el.dataset.itne ? el.parentElement : el, (p) => typeof p.isSelected === 'boolean' && p.onSelect, 6);
      if (c) set(el, { 'aria-pressed': c.props.isSelected });
    }
  };
  // "Click anywhere to continue" and friends: screens with no button at all. Put one where the prompt is.
  const PROMPT = /^\[?(?:(?:a|enter) \/ )?click (?:anywhere )?to (continue|dismiss|skip)\]?$/i;
  const updatePrompts = () => {
    for (const el of $$('p,span,div')) {
      if (el.firstElementChild || own(el) || !PROMPT.test(clean(el.textContent)) || el.closest('button')) continue;
      let target = el;
      while (target && typeof domProps(target).onClick !== 'function') target = target.parentElement;
      if (!target || target.querySelector('button:not([data-itne])')) continue; // it has a real button already
      const verb = clean(el.textContent).match(PROMPT)[1].toLowerCase();
      const b = srNode(el.parentElement, 'prompt', 'button');
      if (b.textContent) continue;
      b.type = 'button';
      b.textContent = cap(verb);
      b.addEventListener('click', (e) => { e.stopPropagation(); target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); });
      set(el, { 'aria-hidden': 'true' });
    }
  };
  const nameButton = (b) => {
    const t = clean(b.innerText);
    if ((t === '_' || t === '□') && !domProps(b).onClick) return void set(b, { 'aria-hidden': 'true', tabindex: '-1' }); // painted-on window buttons
    if (b.hasAttribute('aria-label') && !b.dataset.itneIcon) return;
    if (t === 'X') return void set(b, { 'aria-label': 'Exit shift' });
    if (/[\p{L}\p{N}]/u.test(t) || b.title) return;
    if (!domProps(b).onClick) return void set(b, { 'aria-hidden': 'true', tabindex: '-1' }); // painted-on toolbar icons
    const icon = [...(b.querySelector('svg')?.classList || [])].map((c) => c.replace(/^lucide-/, '')).find((c) => ICONS[c]);
    const lone = icon === 'chevron-left' && !b.parentElement.querySelector('.lucide-chevron-right');
    if (icon) b.dataset.itneIcon = icon;
    if (icon) set(b, { 'aria-label': lone ? 'Back' : icon === 'minus' && b.closest('.win95-titlebar') ? 'Minimize' : ICONS[icon] });
  };
  const tidy = (root) => {
    const each = (sel, fn) => { if (root.matches?.(sel)) fn(root); $$(sel, root).forEach(fn); };
    each('svg:not([aria-hidden]):not([aria-label])', (s) => set(s, { 'aria-hidden': 'true' }));
    each('video:not([aria-hidden])', (v) => set(v, { 'aria-hidden': 'true', tabindex: '-1' }));
    each('canvas:not([aria-hidden]):not([aria-label])', (c) => set(c, { 'aria-hidden': 'true' }));
    each('button', nameButton);
    if (root.matches?.('svg')) { const b = root.closest('button[data-itne-icon]'); if (b) nameButton(b); } // Play turned into Pause
    each('span,div', (el) => { // lone emoji and block cursors
      if (!el.firstElementChild && /^[^\x00-\x7F\p{L}\p{N}]+$/u.test(clean(el.textContent)) && !el.closest('button')) set(el, { 'aria-hidden': 'true' });
    });
    each('h1', (h) => { if (h.childElementCount > 2 && [...h.children].every((c) => c.textContent.length <= 1)) set(h, { 'aria-label': clean(h.textContent.replace(/\u00a0/g, ' ')) }); });
    // React puts a no-op onclick on anything with onClick, so NVDA says "clickable" on every line inside.
    // Real fake-buttons become buttons; backdrops and stopPropagation wrappers just lose the no-op.
    each('div,span,p,li,section,main,img', (el) => {
      if (!el.onclick || own(el)) return;
      const act = domProps(el).onClick;
      const act2 = typeof act === 'function' && /\bcursor-pointer\b/.test(el.className) && !/\bfixed\b/.test(el.className) && !component(el, isCard, 6);
      if (act2 && !el.querySelector(INTERACTIVE) && clean(el.innerText).length < 120) makeButton(el);
      else {
        el.onclick = null;
        if (act2 && !proxies.has(el)) { // a clickable box with buttons inside it: give it a button of its own
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'itne-sr'; b.dataset.itne = 'proxy';
          b.addEventListener('click', (e) => { e.stopPropagation(); el.click(); });
          el.prepend(b);
          proxies.set(el, b);
        }
      }
    });
  };

  // ---------- typed-out text: speak it sentence by sentence as it completes ----------
  const typed = new WeakMap(); // Text node -> { text, steps, spoken, timer, voiced }
  const onTyped = (node, before) => {
    const el = node.parentElement;
    if (!el || own(el) || el.closest('[aria-live],[role="log"],[aria-hidden="true"],button')) return;
    const text = node.data;
    let s = typed.get(node);
    if (!s) typed.set(node, (s = { text: before || '', steps: 0, spoken: before && before.length > 12 ? before.length : 0, timer: 0, voiced: false }));
    if (text.startsWith(s.text)) { if (text.length > s.text.length) s.steps++; }
    else { // a typo being corrected, or new text: only what still stands counts as spoken
      let i = 0;
      while (i < text.length && text[i] === s.text[i]) i++;
      if (i < s.spoken) s.spoken = i;
      if (!i) s.voiced = false;
    }
    s.text = text;
    if (s.steps < 3) return;
    s.voiced ||= voicePlaying();
    clearTimeout(s.timer);
    const flush = (end) => { if (!s.voiced && end > s.spoken) say(text.slice(s.spoken, end)); s.spoken = Math.max(s.spoken, end); };
    const ends = [...text.matchAll(/[.!?…]["')\]]*\s|\n/g)];
    if (ends.length) { const m = ends[ends.length - 1]; flush(m.index + m[0].length); }
    s.timer = setTimeout(() => flush(text.length), 1200);
  };

  // ---------- dialogs ----------
  const DIALOG_NAMES = [[/REALITY_CONFIG/, 'Settings'], [/CHOOSE SHIFT FILE/, 'Save slots'], [/Ending Archive/, 'Endings'], [/^ABOUT I\.T/, 'Credits']];
  const dialogs = new Map(); // element -> { opener, hadButtons }
  const zOf = (el) => parseInt(getComputedStyle(el).zIndex, 10) || 0;
  const topDialog = () => [...dialogs.keys()].filter(shown).sort((a, b) => zOf(a) - zOf(b)).pop() || null;
  const dialogName = (el) => {
    const text = textOf(el);
    for (const [re, name] of DIALOG_NAMES) if (re.test(text)) return name;
    const h = el.querySelector('h1,h2,h3,.win95-titlebar span,.win95-titlebar');
    return (h && textOf(h)) || linesOf(el)[0] || text.slice(0, 60);
  };
  const enabledButtons = (d) => $$(INTERACTIVE, d).filter((b) => !b.disabled && b.getAttribute('aria-hidden') !== 'true' && !b.closest('[inert]') && shown(b));
  // Screens stay open while their content is replaced, which drops the focus on the page body.
  // Give it back to the way forward, described by the text that is new since the last time.
  const linesOf = (el) => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), out = [];
    while (w.nextNode()) {
      const named = w.currentNode.parentElement.closest('h1[aria-label]'); // animated titles are one element per letter
      if (named) { const t = named.getAttribute('aria-label'); if (out[out.length - 1] !== t) out.push(t); continue; }
      const t = clean(w.currentNode.data);
      if (t && !w.currentNode.parentElement.closest('[aria-hidden="true"],[inert],style,script,button,[role="button"],[role="log"],[data-itne]')) out.push(t);
    }
    return out;
  };
  const newState = () => ({ opener: null, buttons: '', lines: new Set(), looseAt: 0 });
  const settle = (el, st) => {
    const a = document.activeElement;
    const btns = enabledButtons(el).filter((b) => nameOf(b) && !/^(close|minimize|give up)$/i.test(nameOf(b))), lines = linesOf(el);
    const rest = st.quiet ? srNode(el, 'wait') : el.querySelector('[data-itne-board]') || el; // where to stand while there is nothing to press
    const names = btns.map(nameOf).join('; ');
    while (recent.length && performance.now() - recent[0].t > 20000) recent.shift();
    const heard = recent.map((r) => r.text).join(' '); // typed-out text has been spoken already
    const unread = () => (voicePlaying() || el.dataset.itneQuiet ? '' : lines.filter((l) => !st.lines.has(l) && !(l.length > 12 && heard.includes(l))).join(' ').slice(0, 900));
    if (st.bare && st.bare.button === a && performance.now() < st.bare.until) { // the button came a moment before its text
      const late = unread();
      if (late) { say(late); st.bare = null; st.lines = new Set(lines); }
    }
    const loose = focusIsLoose(), waiting = (a === el || a === rest) && btns.length > 0 && names !== st.buttons;
    if (loose && !btns.length) { // probably between two animations
      st.looseAt ||= performance.now();
      // a scene's Continue can take seconds to fade in; a game has to get the keys quickly
      if (performance.now() - st.looseAt < (dialogs.has(el) ? 5000 : 700)) { setTimeout(schedule, 200); return; }
    }
    st.looseAt = 0;
    if (el.dataset.itneMail && !btns.some((b) => /^(allocate|continue|confirm|dismiss|add to)/i.test(nameOf(b)))) { st.buttons = names; st.lines = new Set(lines); return; } // sorting mail: updateSpam has the focus, a link in a mail must never get it
    if (loose || waiting) {
      const fresh = unread();
      if (btns.length === 1) {
        const howTo = games && panels.has(el) && !el.dataset.itnePlayed ? games.howTo(minigameCard(el)) : '';
        if (howTo) el.dataset.itnePlayed = '1';
        set(btns[0], { 'aria-description': `${fresh} ${howTo}`.trim() || null });
        focus(btns[0]);
        st.bare = fresh ? null : { button: btns[0], until: performance.now() + 1500 };
      }
      else if (loose && !btns.length) { if (st.quiet) setText(rest, 'Waiting for a reply'); focus(rest); }
      else if (loose && !st.quiet) focus(el);
      else say(`${fresh ? `${fresh} ` : ''}Choices: ${names}`);
      st.lines = new Set(lines); // read up to here
      st.buttons = names;
    } else if (!btns.length || (a !== el && a !== rest)) st.buttons = names; // the player is on one of them, or elsewhere by choice
  };
  const openDialog = (el, opts = {}) => {
    if (dialogs.has(el)) return;
    const a = document.activeElement;
    dialogs.set(el, { ...newState(), opener: a && a !== document.body && !el.contains(a) ? a : null, buttons: enabledButtons(el).map(nameOf).join('; '), lines: new Set(linesOf(el)) });
    if (!el.getAttribute('role')) set(el, { role: 'dialog' });
    if (opts.modal !== false) set(el, { 'aria-modal': 'true' });
    if (!el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')) set(el, { 'aria-label': opts.name || dialogName(el) });
    if (opts.focus !== false && !el.contains(a)) focus(opts.focus || el);
    else if (el.contains(a) && a !== el && enabledButtons(el).length === 1) set(a, { 'aria-description': linesOf(el).join(' ').slice(0, 900) }); // the game focused its only button
  };
  const updateDialogs = () => {
    for (const el of $$('.fixed.inset-0,[role="dialog"]')) {
      if (dialogs.has(el) || own(el) || !shown(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.pointerEvents === 'none' || cs.position !== 'fixed') continue;
      if (el.getAttribute('role') !== 'dialog' && (zOf(el) < 40 || !clean(el.innerText))) continue;
      if (el.parentElement?.closest('[role="dialog"]') || el.querySelector('[role="dialog"]:not([data-itne-vera])')) continue;
      openDialog(el);
    }
    for (const [el, st] of dialogs) {
      if (el.isConnected && shown(el)) {
        if (topDialog() === el && !el.querySelector('div.cursor-pointer.select-none')) settle(el, st); // a ticket inside handles its own focus
        continue;
      }
      dialogs.delete(el);
      if (focusIsLoose()) {
        const below = topDialog();
        if (st.opener && shown(st.opener) && (!below || below.contains(st.opener))) focus(st.opener);
        else if (below) focus(below);
        else lastCard = null; // let the ticket take the focus again
      }
    }
  };

  // ---------- the ticket ----------
  let lastCard = null;
  const announced = new WeakSet();
  const isCard = (p) => p.card && p.onChoice && 'onHover' in p && 'exitDirection' in p && 'hoveredButton' in p;
  const cardClick = (root, side) => {
    const r = root.getBoundingClientRect();
    root.firstElementChild.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window,
      clientX: r.left + r.width * (side === 'left' ? 0.15 : side === 'right' ? 0.85 : 0.5), clientY: r.top + r.height / 2 }));
  };
  // The game ignores clicks for about a second after a ticket lands. Retry only until the game's own state says
  // the reply was taken: one click too many would count as a second click on the outcome.
  const choose = (root, side) => {
    let tries = 0;
    const go = () => {
      const c = root.isConnected && component(root, isCard, 8);
      if (!c || c.props.isAnimating || c.props.showOutcome || c.props.selectedChoiceIndex != null || c.props.veraContainmentChoiceLocked || ++tries > 12) return;
      cardClick(root, side);
      setTimeout(go, 150);
    };
    go();
  };
  // Dismissing an outcome applies its effects, so it is clicked exactly once, after the game's 350 ms double-click guard.
  const dismissed = new WeakSet();
  const dismiss = (root, out, since) => {
    if (dismissed.has(out.box)) return;
    dismissed.add(out.box);
    setTimeout(() => { if (out.box.isConnected) cardClick(root, 'middle'); }, Math.max(0, 450 - (performance.now() - since)));
  };
  const outcomeOf = (root) => {
    const label = $$('div', root).find((d) => !d.firstElementChild && d.textContent === 'OUTCOME');
    const p = label?.parentElement.querySelector('p');
    return p ? { box: label.parentElement.parentElement, p } : null;
  };
  const updateCard = () => {
    for (const wrap of $$('div.cursor-pointer.select-none')) {
      const c = component(wrap, isCard, 8);
      if (!c) continue;
      const { card, onHover } = c.props;
      const covered = [...panels.keys()].some((p) => p.isConnected && !p.contains(wrap)); // a minigame or call sits on top
      if (wrap.inert !== covered) wrap.inert = covered;
      const out = outcomeOf(wrap);
      if (wrap.dataset.itneCard !== card.id) {
        wrap.dataset.itneCard = card.id;
        wrap.onclick = null;
        const author = card.author ? `${card.author.name}, ${card.author.role}` : '';
        set(wrap, { role: 'group', 'aria-label': `Ticket: ${card.title}${author ? `. From ${author}` : ''}` });
        const title = $$('div', wrap).find((d) => !d.firstElementChild && d.textContent === card.title);
        if (title) set(title, { role: 'heading', 'aria-level': '2' });
        const body = title?.nextElementSibling;
        if (body) set(wrap, { 'aria-describedby': idOf(body) });
        const preview = body?.nextElementSibling;
        if (preview && preview.tagName !== 'BUTTON') set(preview, { 'aria-hidden': 'true' }); // label only shown while hovering; the buttons below replace it
        for (const v of $$('img', wrap)) if (v.alt === card.author?.name) set(v, { alt: '' });
        if (card.type !== 'minigame' && card.choices?.length >= 2) {
          // Same left/right mapping as the game: derived from the ticket id.
          const flip = [...card.id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 2 === 0;
          const box = srNode(wrap, 'choices', 'div');
          box.replaceChildren(...['left', 'right'].map((side) => {
            const index = side === 'left' ? +flip : +!flip;
            const choice = card.choices[index];
            const b = document.createElement('button');
            b.type = 'button';
            b.dataset.index = index;
            b.addEventListener('focus', () => onHover(side)); // shows the reply on screen too
            b.addEventListener('blur', () => onHover(null));
            b.addEventListener('click', (e) => { e.stopPropagation(); if (b.getAttribute('aria-disabled') !== 'true') choose(wrap, side); });
            return b;
          }));
        }
      }
      const box = wrap.querySelector(':scope > [data-itne="choices"]');
      if (box) box.hidden = !!out;
      for (const b of box?.children || []) { // one VERA scene rewrites and locks its replies as it goes
        const i = +b.dataset.index, choice = card.choices[i], live = c.props.veraContainmentChoiceLabels;
        const label = live ? live[i] : choice.label;
        const locked = c.props.veraContainmentChoiceLocked || (c.props.veraContainmentChoiceFilter && !c.props.veraContainmentChoiceFilter(i));
        setText(b, `${label || ''}${choice.endingAlreadyUnlocked ? ', ending already archived' : ''}`);
        b.hidden = !label;
        set(b, { 'aria-disabled': choice.endingAlreadyUnlocked || locked ? 'true' : null });
      }
      // A minigame result also shows here, but closes by itself and is announced by updateNotices.
      if (out && c.props.selectedChoiceIndex != null && !out.box.querySelector('[data-itne="continue"]')) {
        const b = srNode(out.box, 'continue', 'button');
        b.type = 'button';
        b.textContent = 'Continue';
        set(b, { 'aria-describedby': idOf(out.p) });
        const since = performance.now();
        b.addEventListener('click', (e) => { e.stopPropagation(); dismiss(wrap, out, since); });
        focus(b);
      }
      // Bring the player to a new ticket, unless they are busy somewhere else.
      if (!out && lastCard !== wrap && !covered && card.type !== 'multi-stage' && !blockedByOverlay(wrap)) {
        const a = document.activeElement;
        if (focusIsLoose() || a.closest('[data-itne-card],[data-itne-vera]') || (dialogs.has(a) && a.contains(wrap))) { lastCard = wrap; focus(wrap); }
        else if (wrap.contains(a)) lastCard = wrap;
        else if (!announced.has(wrap)) { announced.add(wrap); say(`New ticket: ${card.title}`); } // stays next in line for the focus
      }
    }
  };
  const blockedByOverlay = (el) => { const d = topDialog(); return !!d && !d.contains(el); };

  // Replies seen while playing with the game's own arrow keys or mouse.
  let lastReply = '', arrowAt = 0;
  const onArrow = (e) => { if (/^(ArrowLeft|ArrowRight|a|d)$/i.test(e.key)) { arrowAt = performance.now(); schedule(); } };
  const updateReplyPreview = () => {
    const p = document.querySelector('[data-itne-card] [aria-hidden="true"].border-dashed');
    const text = clean(p?.innerText);
    if (text === lastReply) return;
    lastReply = text;
    if (text && !/^Hover to respond$/i.test(text) && performance.now() - arrowAt < 1500) say(text);
  };

  // ---------- whole pages that are not overlays: endings, the crash screen, deployment history, main menu ----------
  let page = null; // { kind, st }
  const updatePage = () => {
    const main = document.querySelector('body > div.relative.z-10');
    if (!main) return;
    set(main, { role: 'main' });
    if (topDialog()) { page = null; return; }
    if ($$('div', main).some((d) => d.childElementCount <= 1 && d.textContent === 'SYSTEM STATUS')) { page = { kind: 'game' }; return; }
    const menu = $$('button', main).find((b) => /^NEW SHIFT$/i.test(textOf(b)));
    if (menu) {
      if (page?.kind !== 'menu' && page !== null && focusIsLoose()) focus(menu);
      page = { kind: 'menu' };
      return;
    }
    if (!linesOf(main).length) return;
    if (page?.kind !== 'page') page = { kind: 'page', st: newState() };
    settle(main, page.st);
  };

  // ---------- panels that replace the ticket: minigames, redaction, reviews, retirement ----------
  const panels = new Map(); // root -> state
  const addPanel = (el) => {
    const panel = component(el, (p) => p.card?.title && p.onComplete && !p.onChoice, 60);
    if (!panel || panels.has(panel.root)) return;
    set(panel.root, { role: 'group', 'aria-label': clean(panel.props.card.title) });
    const st = newState(), names = enabledButtons(panel.root).map(nameOf);
    if (names.length > 1) st.buttons = names.join('; '); // focusing the panel reads them
    panels.set(panel.root, st);
    if (!blockedByOverlay(el) && (focusIsLoose() || document.activeElement.closest('[data-itne-card],[data-itne-vera]'))) focus(panel.root);
  };
  const updatePanels = () => {
    for (const bar of $$('span')) if (bar.textContent === 'LIVE_CONNECTION') addPanel(bar); // minigames without a single button
    for (const [root, st] of panels) {
      if (!root.isConnected) {
        panels.delete(root);
        if (focusIsLoose()) lastCard = null;
      } else if (!blockedByOverlay(root)) settle(root, st);
    }
  };
  // VERA's choir (Simon): the game's own arrow keys sing the pads, so NVDA has to let them through.
  const PADS = [['rounded-t-full', 'Up', 'sweet, dear, small'], ['rounded-r-full', 'Right', 'dream, work, dear'], ['rounded-b-full', 'Down', 'byte, sign, core'], ['rounded-l-full', 'Left', 'once, now, then']];
  const updateChoir = (root) => {
    const pads = PADS.map(([cls]) => root.querySelector(`button.${cls}`));
    if (pads.some((b) => !b)) return;
    pads.forEach((b, i) => set(b, { 'aria-label': `${PADS[i][1]}: ${PADS[i][2]}` }));
    const box = pads[0].parentElement;
    const text = clean(box.parentElement.innerText + ' ' + (box.previousElementSibling?.innerText || ''));
    const on = /LISTEN TO VERA|SING IT BACK|VERSE \d+ COMPLETE/.test(text);
    set(box, { role: on ? 'application' : null, tabindex: on ? '0' : null, 'aria-label': on ? `Choir pads, arrow keys. ${PADS.map((x) => `${x[1]}: ${x[2]}`).join('. ')}` : null });
    if (on && !box.contains(document.activeElement)) focus(box);
    const status = $$('div,p', root).find((d) => !d.firstElementChild && /^(LISTEN TO VERA|SING IT BACK|VERSE \d+ COMPLETE|VERA HAS LOST|FULL CHORUS)/.test(d.textContent));
    const now = status ? status.textContent : '';
    if (now !== (root.dataset.itneChoir || '')) { root.dataset.itneChoir = now; if (now) say(now.toLowerCase()); }
  };
  // Point allocation: icon-only plus and minus buttons.
  const updateAllocation = () => {
    for (const b of $$('button')) {
      const kind = b.querySelector('.lucide-plus') ? 'Add to' : b.querySelector('.lucide-minus') ? 'Take from' : null;
      if (!kind) continue;
      const c = component(b, (p) => 'totalPoints' in p && p.onConfirm, 30);
      if (!c) continue;
      const row = b.parentElement.parentElement, stat = STATS.find((k) => textOf(row).toLowerCase().includes(k));
      if (!stat) continue;
      const points = (textOf(b.parentElement).match(/-?\+?\s*\d+/) || ['0'])[0].replace(/\s/g, '');
      const left = (textOf(c.root).match(/Remaining\s+(\d+)/i) || [])[1];
      set(b, { 'aria-label': `${kind} ${stat}` });
      const state = `${stat} ${points}, ${left} remaining`;
      if (row.dataset.itneAlloc && row.dataset.itneAlloc !== points) {
        const spent = focusIsLoose() || document.activeElement.disabled; // the last point disables the button that spent it
        if (spent || document.activeElement.closest('div') === b.parentElement) say(state);
        if (spent && left === '0') focus($$('button', c.root).find((x) => !x.disabled && /^CONFIRM/i.test(textOf(x))));
      }
      row.dataset.itneAlloc = points;
    }
  };
  // Spam filter: any key stops the meter, which clashes with reading the mail. Offer a real button instead.
  const stopMeter = () => window.dispatchEvent(new MouseEvent('mousedown')); // any press stops it in the game
  const updateSpam = (root) => {
    const card = minigameCard(root);
    if (card?.minigameConfig?.id !== 'spam_filter') return;
    root.dataset.itneQuiet = '1'; // the mails are read one by one below, not the whole inbox at once
    const memo = $$('div,span,p,h2', root).find((d) => !d.firstElementChild && d.textContent === 'INTERNAL MEMORANDUM')?.closest('.absolute.inset-0,.fixed.inset-0');
    if (memo) for (const k of memo.parentElement.children) if (k !== memo) k.inert = true;
    if (!memo) for (const k of $$('[inert]', root)) k.inert = false;
    const to = $$('div,span', root).find((d) => !d.firstElementChild && /^To: you@/.test(d.textContent));
    const hint = $$('div,span', root).find((d) => !d.firstElementChild && /^(CLICK \/ PRESS ANY KEY|STOPPED|[+-]2 POINTS)/.test(d.textContent));
    if (memo || !to || !hint) return;
    const box = srNode((hint.tagName === 'SPAN' ? hint.parentElement : hint).parentElement, 'meterbox');
    set(box, { role: 'application' });
    const b = srNode(box, 'meter', 'button');
    if (!b.textContent) {
      b.type = 'button';
      b.textContent = 'Stop the meter';
      b.addEventListener('mousedown', (e) => e.stopPropagation());
      b.addEventListener('click', (e) => { e.stopPropagation(); stopMeter(); });
    }
    let pane = to;
    while (pane !== root && !pane.querySelector('p')) pane = pane.parentElement;
    const mail = linesOf(pane).filter((l) => !/^(To: you@|GREEN|RED|KEEP|SPAM|CLICK|STOPPED|[+-]2 POINTS|=)/.test(l) && l.length > 1).join('. ');
    if (mail && root.dataset.itneMail !== mail) { root.dataset.itneMail = mail;
      set(b, { 'aria-description': null });
      say(`Email: ${mail}`);
      focus(b); // back from wherever the last mail left the player
      setTimeout(() => { if (root.dataset.itneMail === mail) set(b, { 'aria-description': mail }); }, 1500); // to hear it again; not at once, or it is read twice
    }
    const at = document.activeElement;
    if (focusIsLoose() || at === root) focus(b);
    const verdict = clean(hint.textContent);
    if (verdict !== root.dataset.itneVerdict) { root.dataset.itneVerdict = verdict; if (!/^(CLICK|STOPPED)/.test(verdict)) say(verdict.toLowerCase()); }
  };
  // Real-time games drawn on a canvas or grid: pass the keys through while they run, and speak how they end.
  const updateArcade = (root) => {
    const id = minigameCard(root);
    if (!id || root.querySelector('[role="application"]') || id.minigameConfig?.id === 'memory_sync' || id.minigameConfig?.id === 'spam_filter') return;
    const busy = !enabledButtons(root).filter((b) => !/^(UP|DOWN|LEFT|RIGHT|give up)$/i.test(nameOf(b)) && nameOf(b)).length;
    if (busy !== (root.getAttribute('role') === 'application')) {
      set(root, { role: busy ? 'application' : 'group' });
      if (!busy) { const t = textOf(root, true); if (t) say(t.slice(0, 500)); }
    }
  };
  const updateResults = (root) => {
    const h = $$('h2', root).find((x) => /^(REDACTION COMPLETE|CRITICAL FAILURE)$/.test(x.textContent));
    if (h && !h.dataset.itneSaid) { h.dataset.itneSaid = '1'; root.dataset.itneQuiet = '1'; say(textOf(h.parentElement)); }
  };
  const updateRedaction = (root) => {
    const words = $$('span[role="button"]', root);
    if (!words.length) return;
    const word = (w) => clean(w.firstChild?.data);
    for (const w of words) set(w, { 'aria-pressed': w.childElementCount > 0, 'aria-label': word(w) }); // a redacted word gets a REDACTED stamp inside
    if (root.dataset.itneDoc) return;
    root.dataset.itneDoc = '1';
    focus(words[0]);
    say(`Document: ${words.map(word).join(' ')}`);
  };

  // ---------- VERA's notes before a ticket ----------
  const updateVera = () => {
    for (const b of $$('button:not([data-itne-seen])')) {
      b.dataset.itneSeen = '';
      addPanel(b);
      const c = component(b, (p) => typeof p.line === 'string' && p.onContinue, 14);
      if (!c) continue;
      c.root.dataset.itneVera = '';
      const text = $$('p', c.root).find((p) => clean(p.textContent) === clean(c.props.line));
      set(c.root, { role: 'dialog', 'aria-label': `VERA, ${c.props.isOutcome ? 'assessment' : 'orientation'}` });
      if (text && !c.props.audioSrc) set(c.root, { 'aria-describedby': idOf(text) }); // otherwise her recorded voice reads it
    }
    // Also covers a note that arrived while the intro was still fading out on top of it.
    const note = document.querySelector('[data-itne-vera]');
    const next = note && enabledButtons(note)[0];
    if (next && !note.contains(document.activeElement) && !blockedByOverlay(next) && (focusIsLoose() || document.activeElement.closest('[data-itne-card]'))) focus(next);
  };

  // ---------- status panel ----------
  const STATS = ['productivity', 'morale', 'budget', 'entropy'];
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  const pct = (v) => Math.round((v / 200) * 100);
  let stats = null;
  const updateStats = () => {
    const panel = $$('div').find((d) => d.childElementCount <= 1 && d.textContent === 'SYSTEM STATUS')?.parentElement;
    if (!panel) { stats = null; return; }
    const c = component(panel, (p) => 'productivity' in p && 'entropy' in p && 'ticketsResolved' in p && 'getMeterColor' in p, 6);
    if (!c) return;
    const p = c.props;
    set(panel, { role: 'region', 'aria-label': 'System status' });
    for (const k of STATS) {
      const label = $$('span', panel).find((s) => !own(s) && s.textContent.toLowerCase() === k);
      const row = label?.parentElement.parentElement.parentElement;
      if (!row) continue;
      for (const kid of row.children) if (!own(kid)) set(kid, { 'aria-hidden': 'true' });
      const v = pct(p[k]);
      setText(srNode(row, 'stat'), p.metricsHidden ? '' : `${cap(k)}: ${v}%${k === 'entropy' ? (v >= 80 ? ', critical' : '') : v <= 20 ? ', critical' : ''}`);
    }
    const now = { day: p.day, hidden: p.metricsHidden };
    for (const k of STATS) now[k] = pct(p[k]);
    if (stats && !now.hidden) {
      const parts = STATS.filter((k) => now[k] !== stats[k]).map((k) => `${cap(k)} ${now[k] > stats[k] ? 'up' : 'down'} ${Math.abs(now[k] - stats[k])} to ${now[k]}%`);
      if (now.day !== stats.day) parts.unshift(`Day ${now.day}`);
      if (parts.length) say(parts.join('. ') + '.');
    }
    stats = now;
  };

  // ---------- the mail and network devices ----------
  const alerts = new WeakMap();
  const updateDevices = () => {
    for (const s of $$('span,div')) {
      if (s.firstElementChild || (s.textContent !== 'MAIL-01' && s.textContent !== 'NET-01')) continue;
      const mail = s.textContent === 'MAIL-01';
      const c = component(s, (p) => (mail ? 'inboxLevel' in p && p.onSort : 'packetLoss' in p && p.onMaintenance), 16);
      if (!c) continue;
      const p = c.props;
      let box = s;
      while (box.parentElement && box.parentElement !== c.root && !domProps(box).whileTap && !('onClick' in domProps(box))) box = box.parentElement;
      const ready = typeof domProps(box).onClick === 'function';
      const label = mail
        ? `Inbox, ${Math.round(p.inboxLevel)}% full, ${p.securityTokens} security token${p.securityTokens === 1 ? '' : 's'}${ready ? ', sort emails' : ''}`
        : `Network, packet loss ${Math.round(p.packetLoss)}%${p.maintenanceDoneToday ? ', maintenance done today' : ready ? ', run maintenance' : ''}`;
      set(box, { role: ready ? 'button' : 'img', tabindex: ready ? '0' : null, 'aria-label': label });
      const warn = [...c.root.children].filter((k) => k !== box && !k.contains(box)).map((k) => clean(k.innerText)).filter((t) => /IMMINENT|CRITICAL|FILLING/i.test(t)).join('. ');
      if (warn !== (alerts.get(c.root) || '')) { alerts.set(c.root, warn); if (warn) say(warn, 'assertive'); }
    }
  };

  // ---------- Riley's messenger ----------
  let lastUnread = 0;
  const updateMessenger = () => {
    const title = $$('span').find((s) => s.textContent === 'IT Instant Messenger');
    const banner = title && component(title, (p) => 'unreadCount' in p && 'latestMessage' in p, 14);
    if (banner) {
      if (banner.props.unreadCount > lastUnread) say('New message from Riley');
      lastUnread = banner.props.unreadCount;
    }
    const win = title?.closest('.win95-window');
    if (!win) return;
    const list = win.querySelector('.overflow-y-auto');
    if (list) set(list, { role: 'log', 'aria-label': 'Messages', tabindex: '0' });
    openDialog(win, { modal: false, name: 'IT Instant Messenger' });
    dialogs.get(win).quiet = true; // messages are a live log, so never re-read the window
  };

  // ---------- option groups and sliders (settings, feedback, calculators) ----------
  const nearLabel = (el, stop) => {
    for (let e = el.parentElement; e && e !== stop; e = e.parentElement) { const l = e.querySelector('label'); if (l) return l; }
    return null;
  };
  const updateOptions = () => {
    for (const d of dialogs.keys()) {
      if (games && d.getAttribute('aria-label') === 'Settings') games.settings(d);
      for (const b of $$('button', d)) {
        const on = /(^|\s)bg-primary(\s|$)/.test(b.className) || /(^|\s)border-primary(\s|$)/.test(b.className);
        const off = /hover:bg-white\/5|border-border text-muted-foreground/.test(b.className.replace(/\s+/g, ' '));
        if (b.parentElement.childElementCount < 2 || (!on && !off)) continue;
        const label = nearLabel(b, d);
        if (!label) continue;
        set(b, { 'aria-pressed': on });
        set(b.parentElement, { role: 'group', 'aria-labelledby': idOf(label) });
      }
      for (const s of $$('[role="slider"],input[type="range"]', d)) {
        if (own(s)) continue;
        const label = nearLabel(s, d);
        if (!label) continue;
        const value = clean(label.parentElement.innerText).replace(clean(label.innerText), '').trim();
        set(s, { 'aria-label': clean(label.innerText), 'aria-valuetext': value && value.length < 20 ? value : null });
      }
    }
  };

  // ---------- outcome boxes outside a ticket, process log ----------
  const saidOnce = new WeakSet();
  const updateProcessLog = () => {
    const d = topDialog();
    if (!d) return;
    const line = $$('.absolute', d).find((x) => !saidOnce.has(x) && /:$/.test(textOf(x.querySelector('.uppercase,.italic,.tracking-tight,.text-lg') || x)));
    if (!line) return;
    saidOnce.add(line);
    const text = textOf(line);
    setTimeout(() => { if (!voicePlaying()) say(text); }, 900);
  };
  const updateNotices = () => {
    for (const d of $$('div')) {
      if (d.firstElementChild || saidOnce.has(d) || !/^(OUTCOME|REVIEW COMPLETE)$/.test(d.textContent) || d.parentElement.parentElement.querySelector('[data-itne="continue"]') || d.closest('[data-itne-card]')) continue;
      const p = d.parentElement.querySelector('p');
      if (p) { saidOnce.add(d); say(`${d.textContent === 'OUTCOME' ? 'Outcome' : 'Review complete'}: ${p.innerText}`); }
    }
  };

  const updateMinigames = () => {
    if (games) for (const root of panels.keys()) games.update(root, minigameCard(root));
    for (const root of panels.keys()) for (const f of [updateChoir, updateRedaction, updateSpam, updateArcade, updateResults]) f(root);
    updateAllocation();
  };

  // ---------- run ----------
  const steps = [updateProxies, updatePrompts, updateMessenger, updateDialogs, updateVera, updatePanels, updateCard, updateMinigames, updatePanels, updatePage, updateReplyPreview, updateStats, updateDevices, updateOptions, updateProcessLog, updateNotices];
  let timer = 0;
  const scan = () => {
    timer = 0;
    ensureInfra();
    for (const step of steps) { try { step(); } catch (e) { console.error('[a11y]', step.name, e); } }
  };
  let stopped = false;
  const schedule = () => { if (!stopped) timer ||= setTimeout(scan, 60); };
  // Things that grow or fade in change by style only, which the observer does not see: look again now and then.
  const beat = setInterval(() => { if (!document.hidden) schedule(); }, 500);
  const observer = new MutationObserver((records) => {
    let relevant = false;
    for (const r of records) {
      const el = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      if (el && own(el)) continue;
      relevant = true;
      if (r.type === 'characterData') onTyped(r.target, r.oldValue);
      else for (const n of r.addedNodes) {
        if (n.nodeType === 1 && !own(n)) tidy(n);
        else if (n.nodeType === 3 && r.removedNodes.length) onTyped(n);
      }
    }
    if (relevant) schedule();
  });
  const start = () => {
    ensureInfra();
    tidy(document.body);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, characterDataOldValue: true });
    scan();
  };
  for (const type of ['keydown', 'keyup', 'keypress']) window.addEventListener(type, onKey, true);
  window.addEventListener('keydown', onEscape, true);
  window.addEventListener('keydown', onArrow, true);
  // Selected states change by class only, which the observer does not watch.
  for (const type of ['click', 'keyup', 'change']) window.addEventListener(type, schedule, true);
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });

  window.__itneA11y = {
    log, scan, games,
    // For tests: what the script thinks is open.
    state: () => ({ panels: [...panels].map(([el, st]) => [el.getAttribute('aria-label'), st.buttons]), dialogs: [...dialogs.keys()].map((d) => d.getAttribute('aria-label')), top: topDialog()?.getAttribute('aria-label') || null }),
    stop() {
      stopped = true; observer.disconnect(); clearTimeout(timer); clearInterval(beat); games?.stop();
      for (const type of ['keydown', 'keyup', 'keypress']) window.removeEventListener(type, onKey, true);
      window.removeEventListener('keydown', onEscape, true);
      window.removeEventListener('keydown', onArrow, true);
      for (const type of ['click', 'keyup', 'change']) window.removeEventListener(type, schedule, true);
      HTMLMediaElement.prototype.play = realPlay;
      $$('[data-itne]').forEach((n) => n.remove());
      $$('[data-itne-card]').forEach((n) => delete n.dataset.itneCard);
      $$('[data-itne-seen]').forEach((n) => delete n.dataset.itneSeen);
    },
  };
})();
