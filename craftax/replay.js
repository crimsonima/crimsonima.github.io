/* Replay of a processed Craftax recording.
   replay/frames-<n>.webp hold the agent-view frames as lossless atlases of
   `chunk` frames each, loaded in order so playback can start early;
   replay/replay.json
   holds one row per transition: action, key, input source, effective
   (1, 0 or -1 for not judged), outcome, frame after the step, reward. */
(() => {
  "use strict";
  const root = document.querySelector("[data-replay]");
  if (!root) return;
  const base = root.dataset.replay;
  const film = root.hasAttribute("data-film");

  const screen = root.querySelector(".rp-screen");
  const sctx = screen.getContext("2d");
  const strip = root.querySelector(".rp-strip");
  const tctx = strip.getContext("2d");
  const now = root.querySelector(".rp-now");
  const elStep = root.querySelector(".rp-step");
  const elVerdict = root.querySelector(".rp-verdict");
  const elMark = elVerdict.querySelector(".mark");
  const elPhrase = root.querySelector(".rp-phrase");
  const elAction = root.querySelector(".rp-action");
  const elCode = root.querySelector(".rp-code code");
  const elLog = root.querySelector(".rp-log");
  const elTally = root.querySelector(".rp-tally");
  const btnPlay = root.querySelector('[data-act="play"]');

  const PHRASES = {
    moved: "Moved",
    moved_and_turned: "Turned and moved",
    turned_only: "Turned to face that way",
    mined_tree: "Collected wood",
    mined_stone: "Mined stone",
    mined_coal: "Mined coal",
    drank_water: "Drank water",
    attacked_mob: "Hit a creature",
    killed_mob: "Killed a hostile creature",
    killed_passive_mob: "Killed a passive creature",
    collected_sapling: "Found a sapling",
    opened_chest: "Opened a chest",
    placed_crafting_table: "Placed a crafting table",
    placed_stone: "Placed a stone block",
    placed_plant: "Planted a sapling",
    descended: "Climbed down to the next floor",
    ascended: "Climbed back up",
    started_sleeping: "Lay down to sleep",
    levelled_up_dexterity: "Raised dexterity",
    sapling_attempt_no_drop: "Searched grass, found nothing",
    missing_required_pickaxe: "Hit stone without a pickaxe",
    water_already_full_no_effect: "Drank with thirst already full",
    no_effect_path: "Hit bare ground",
    no_effect_sand: "Hit sand, nothing to take",
    blocked_while_already_facing: "Walked into a block it faced",
  };
  const phrase = (code) => {
    if (PHRASES[code]) return PHRASES[code];
    let m;
    if ((m = /^crafted_(.+)$/.exec(code))) return "Crafted a " + m[1].replace(/_/g, " ");
    const s = code.replace(/_/g, " ");
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  const KEYNAMES = { SPACE: "Space", TAB: "Tab", "": "auto" };
  const keyName = (k) => (k in KEYNAMES ? KEYNAMES[k] : k);

  let data, steps, N, fw, fh, cols, chunk;
  const imgs = [];         // atlas images by chunk, filled as they load
  let pos = 0;               // transitions applied so far
  let playing = false;       // currently advancing
  let userPaused = false;    // paused by a person, so do not autoplay
  let visible = false;
  let acc = 0, last = 0, holdUntil = 0, raf = 0;
  let judgedBefore, ineffBefore; // prefix counts
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  function frameAt(p) { return p === 0 ? 0 : steps[p - 1][5]; }

  const loaded = (p) => !!imgs[Math.floor(frameAt(p) / chunk)];

  function drawFrame() {
    const f = frameAt(pos);
    const img = imgs[Math.floor(f / chunk)];
    if (!img) return;                       // keeps the last frame until this part arrives
    const k = f % chunk;
    const sx = (k % cols) * fw, sy = Math.floor(k / cols) * fh;
    sctx.imageSmoothingEnabled = false;
    sctx.drawImage(img, sx, sy, fw, fh, 0, 0, fw, fh);
  }

  function describe(t) {
    const [a, k, src, eff, o] = steps[t];
    const action = data.actions[a];
    if (src >= 2) return { kind: "auto", phrase: "Asleep (automatic step)",
      action: "Automatic no-op", code: src === 2 ? "NOOP_SLEEP" : "NOOP_REST", key: "auto" };
    if (src === 1) return { kind: "noop", phrase: "Waited a step", action: "NOOP from the Q key",
      code: "no-op, not judged", key: "Q" };
    const key = keyName(data.keys[k]);
    return {
      kind: eff === 1 ? "done" : eff === 0 ? "open" : "none",
      phrase: o >= 0 ? phrase(data.outcomes[o]) : "Not judged",
      action: action + " from the " + key + " key",
      code: o >= 0 ? data.outcomes[o] : "",
      key,
    };
  }

  function setMark(el, kind) {
    el.className = "mark" + (kind === "done" ? " mark-done" : kind === "open" ? " mark-open" : "");
    el.style.visibility = kind === "done" || kind === "open" ? "visible" : "hidden";
  }

  function renderText() {
    if (pos === 0) {
      elStep.textContent = "Start of the game";
      setMark(elMark, "none");
      elPhrase.textContent = "Nothing pressed yet";
      elAction.textContent = "";
      elCode.textContent = "";
    } else {
      const d = describe(pos - 1);
      elStep.textContent = "Step " + pos.toLocaleString("en") + " of " + N.toLocaleString("en");
      setMark(elMark, d.kind);
      elPhrase.textContent = d.phrase;
      elAction.textContent = d.action;
      elCode.textContent = d.code;
    }
    // earlier presses, newest first; runs of automatic steps collapse into one line
    const rows = [];
    let t = pos - 2;
    while (t >= 0 && rows.length < 7) {
      if (steps[t][2] >= 2) {
        let n = 0;
        while (t >= 0 && steps[t][2] >= 2) { n++; t--; }
        rows.push({ kind: "auto", key: "", text: "Asleep, " + n + " automatic step" + (n === 1 ? "" : "s") });
      } else {
        const d = describe(t);
        rows.push({ kind: d.kind, key: d.key, text: d.phrase });
        t--;
      }
    }
    elLog.replaceChildren(...rows.map((r) => {
      const li = document.createElement("li");
      if (r.kind === "auto") li.className = "auto";
      const m = document.createElement("span");
      m.className = "mark" + (r.kind === "done" ? " mark-done" : r.kind === "open" ? " mark-open" : "");
      m.setAttribute("aria-label", r.kind === "done" ? "had an effect" : r.kind === "open" ? "no effect" : "");
      const k = document.createElement("span");
      k.className = "key"; k.textContent = r.key;
      const x = document.createElement("span");
      x.textContent = r.text;
      li.append(m, k, x);
      return li;
    }));
    const j = judgedBefore[pos], z = ineffBefore[pos];
    elTally.textContent = j === 0 ? "No presses judged yet."
      : j.toLocaleString("en") + " presses judged so far, " + z + " with no effect.";
    strip.setAttribute("aria-valuenow", String(pos));
    strip.setAttribute("aria-valuetext", "Step " + pos + " of " + N);
  }

  function drawStrip() {
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, Math.round(strip.clientWidth * dpr));
    const H = Math.max(1, Math.round(strip.clientHeight * dpr));
    if (strip.width !== W || strip.height !== H) { strip.width = W; strip.height = H; }
    const c = { surface: css("--surface"), wall: css("--wall"), muted: css("--muted"),
                signal: css("--signal"), ink: css("--ink"), paper: css("--paper") };
    tctx.fillStyle = c.surface;
    tctx.fillRect(0, 0, W, H);
    const sw = W / N;
    // sleep runs
    for (let i = 0; i < N; ) {
      if (steps[i][2] >= 2) {
        let j = i; while (j < N && steps[j][2] >= 2) j++;
        const x0 = Math.round(i * sw), x1 = Math.round(j * sw);
        tctx.fillStyle = c.wall;
        tctx.globalAlpha = 0.45;
        tctx.fillRect(x0, 0, x1 - x0, H);
        tctx.globalAlpha = 1;
        if (x1 - x0 > 60 * dpr) {
          tctx.fillStyle = c.muted;
          tctx.font = `600 ${Math.round(11.5 * dpr)}px "Schibsted Grotesk", sans-serif`;
          tctx.textBaseline = "middle";
          tctx.fillText("asleep", x0 + 8 * dpr, H / 2);
        }
        i = j;
      } else i++;
    }
    // presses: effective as short ticks, no-effect as full-height ticks
    const eh = Math.round(H * 0.3), ey = Math.round((H - eh) / 2);
    for (let i = 0; i < N; i++) {
      const e = steps[i][3];
      if (e !== 1) continue;
      tctx.fillStyle = i < pos ? c.muted : c.wall;
      tctx.fillRect(Math.floor(i * sw), ey, Math.max(1, Math.floor(sw) - (sw > 2.5 ? 1 : 0)), eh);
    }
    const ow = Math.max(2 * dpr, sw);
    tctx.fillStyle = c.signal;
    for (let i = 0; i < N; i++) {
      if (steps[i][3] === 0) tctx.fillRect(Math.round(i * sw), 0, ow, H);
    }
    // playhead
    const px = Math.min(W - 2 * dpr, Math.round(pos * sw));
    tctx.fillStyle = c.ink;
    tctx.fillRect(px - dpr, 0, 2 * dpr, H);
  }

  function render() {
    drawFrame();
    renderText();
    drawStrip();
  }

  function seek(p, announce) {
    pos = Math.max(0, Math.min(N, p | 0));
    now.setAttribute("aria-live", announce ? "polite" : "off");
    render();
  }

  // ------------------------------------------------------------ playback
  function setPlaying(on) {
    playing = on;
    btnPlay.textContent = on ? "Pause" : "Play";
    if (on && !raf) { last = performance.now(); acc = 0; raf = requestAnimationFrame(tick); }
  }
  function tick(ts) {
    raf = 0;
    if (!playing) return;
    const dt = Math.min(250, ts - last); last = ts;
    if (ts < holdUntil) { raf = requestAnimationFrame(tick); return; }
    acc += dt;
    let moved = false;
    for (;;) {
      if (pos >= N) { holdUntil = ts + 2200; pos = 0; moved = true; acc = 0; break; }
      if (!loaded(pos + 1)) { acc = 0; break; }   // wait for the next part of the frames
      const interval = steps[pos][2] >= 2 ? 22 : 125;
      if (acc < interval) break;
      acc -= interval; pos++; moved = true;
      if (pos >= N) { holdUntil = ts + 2200; acc = 0; break; }
    }
    if (moved) { now.setAttribute("aria-live", "off"); render(); }
    raf = requestAnimationFrame(tick);
  }
  function maybeAutoplay() {
    const want = visible && !userPaused && !reduce.matches && !film;
    if (want !== playing) setPlaying(want);
  }
  function userPause() { userPaused = true; setPlaying(false); }

  // ------------------------------------------------------------ input
  root.querySelector(".rp-controls").addEventListener("click", (ev) => {
    const b = ev.target.closest("button");
    if (!b || !data) return;
    const act = b.dataset.act;
    if (act === "play") {
      if (playing) userPause();
      else { userPaused = false; if (pos >= N) seek(0); setPlaying(true); }
    } else if (act === "back") { userPause(); seek(pos - 1, true); }
    else if (act === "next") { userPause(); seek(pos + 1, true); }
    else if (act === "seek-open") {
      userPause();
      let t = steps.findIndex((s, i) => i >= pos && s[3] === 0);
      if (t < 0) t = steps.findIndex((s) => s[3] === 0);
      seek(t + 1, true);
    }
  });

  let dragging = false;
  const posFromX = (x) => {
    const r = strip.getBoundingClientRect();
    return Math.round(((x - r.left) / r.width) * N);
  };
  strip.addEventListener("pointerdown", (ev) => {
    if (!data) return;
    dragging = true; strip.setPointerCapture(ev.pointerId);
    userPause(); seek(posFromX(ev.clientX), false);
  });
  strip.addEventListener("pointermove", (ev) => { if (dragging) seek(posFromX(ev.clientX), false); });
  const endDrag = () => { if (dragging) { dragging = false; seek(pos, true); } };
  strip.addEventListener("pointerup", endDrag);
  strip.addEventListener("pointercancel", endDrag);
  strip.addEventListener("keydown", (ev) => {
    if (!data) return;
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: -1, ArrowUp: 1, PageDown: -25, PageUp: 25 }[ev.key];
    if (d !== undefined) { userPause(); seek(pos + d, true); ev.preventDefault(); }
    else if (ev.key === "Home") { userPause(); seek(0, true); ev.preventDefault(); }
    else if (ev.key === "End") { userPause(); seek(N, true); ev.preventDefault(); }
    else if (ev.key === " " ) { btnPlay.click(); ev.preventDefault(); }
  });

  // ------------------------------------------------------------ load
  async function load() {
    const fetchImage = (name) => new Promise((res, rej) => {
      const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = base + name;
    });
    data = await fetch(base + "replay.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
    steps = data.steps; N = steps.length;
    fw = data.frame.w; fh = data.frame.h; cols = data.frame.cols; chunk = data.frame.chunk;
    imgs[0] = await fetchImage(data.frame.files[0]);
    (async () => {                            // the rest load in order, in the background
      for (let c = 1; c < data.frame.files.length; c++) {
        try { imgs[c] = await fetchImage(data.frame.files[c]); } catch (e) { return; }
        if (Math.floor(frameAt(pos) / chunk) === c) drawFrame();
      }
    })();
    screen.width = fw; screen.height = fh;
    strip.setAttribute("aria-valuemax", String(N));
    judgedBefore = new Int32Array(N + 1); ineffBefore = new Int32Array(N + 1);
    for (let i = 0; i < N; i++) {
      judgedBefore[i + 1] = judgedBefore[i] + (steps[i][3] >= 0 ? 1 : 0);
      ineffBefore[i + 1] = ineffBefore[i] + (steps[i][3] === 0 ? 1 : 0);
    }
    render();
    if ("IntersectionObserver" in window) {
      new IntersectionObserver((es) => { visible = es[0].isIntersecting; maybeAutoplay(); },
        { threshold: 0.35 }).observe(screen);
    } else { visible = true; maybeAutoplay(); }
    if (!film) maybeAutoplay(); else setPlaying(false);
    new ResizeObserver(() => drawStrip()).observe(strip);
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", drawStrip);
    reduce.addEventListener("change", maybeAutoplay);
  }
  const ready = load().catch(() => {
    elStep.textContent = "The recording could not be loaded. Reload the page to try again.";
  });
  window.__replay = {
    ready, seek: (p) => seek(p, false), get length() { return N; },
    get allLoaded() { return !!data && imgs.filter(Boolean).length === data.frame.files.length; },
  };
})();
