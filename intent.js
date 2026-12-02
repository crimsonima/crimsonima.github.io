// A tiny grid world: every press is recorded, but presses into a wall
// (or off the edge) change nothing. Filled square = the press took effect,
// open square = recorded, no effect.
(function () {
  const MAP = [
    ".......",
    ".P#.##.",
    "...#...",
    "##...#.",
    "...#...",
  ];
  const MOVES = {
    up:    { dx: 0,  dy: -1, label: "Up",    arrow: "↑" },
    down:  { dx: 0,  dy: 1,  label: "Down",  arrow: "↓" },
    left:  { dx: -1, dy: 0,  label: "Left",  arrow: "←" },
    right: { dx: 1,  dy: 0,  label: "Right", arrow: "→" },
  };
  const KEYS = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
  const LOG_LENGTH = 5;

  const board = document.getElementById("demo-board");
  const log = document.getElementById("demo-log");
  const tally = document.getElementById("demo-tally");
  const announce = document.getElementById("demo-announce");
  if (!board || !log || !tally) return;

  const rows = MAP.length;
  const cols = MAP[0].length;
  const walls = new Set();
  let pos = { x: 0, y: 0 };
  MAP.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === "#") walls.add(x + "," + y);
    if (ch === "P") pos = { x, y };
  }));

  const cells = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const cell = document.createElement("div");
      cell.className = "cell" + (walls.has(x + "," + y) ? " wall" : "");
      cell.setAttribute("aria-hidden", "true");
      board.appendChild(cell);
      cells.push(cell);
    }
  }

  let pressed = 0;
  let wasted = 0;
  let blockedTimer = null;

  function cellAt(p) { return cells[p.y * cols + p.x]; }

  function draw(blocked) {
    cells.forEach((c) => c.classList.remove("player", "blocked"));
    const c = cellAt(pos);
    c.classList.add("player");
    if (blocked) c.classList.add("blocked");
  }

  function record(dir, moved) {
    const item = document.createElement("li");
    const mark = document.createElement("span");
    mark.className = "mark " + (moved ? "mark-done" : "mark-open");
    mark.setAttribute("aria-hidden", "true");
    const key = document.createElement("span");
    key.className = "key";
    key.textContent = MOVES[dir].arrow + " " + MOVES[dir].label;
    const result = document.createElement("span");
    result.textContent = moved ? "moved" : "recorded, no effect";
    item.append(mark, key, result);
    log.prepend(item);
    while (log.children.length > LOG_LENGTH) log.lastElementChild.remove();

    pressed += 1;
    if (!moved) wasted += 1;
    const presses = pressed === 1 ? "press" : "presses";
    const summary = wasted + " of " + pressed + " " + presses + " had no effect.";
    tally.textContent = summary;
    if (announce) announce.textContent = MOVES[dir].label + ": " + result.textContent + ". " + summary;
  }

  function step(dir) {
    const m = MOVES[dir];
    const next = { x: pos.x + m.dx, y: pos.y + m.dy };
    const inside = next.x >= 0 && next.x < cols && next.y >= 0 && next.y < rows;
    const moved = inside && !walls.has(next.x + "," + next.y);
    if (moved) pos = next;
    draw(!moved);
    clearTimeout(blockedTimer);
    if (!moved) blockedTimer = setTimeout(() => draw(false), 450);
    record(dir, moved);
  }

  board.addEventListener("keydown", (e) => {
    const dir = KEYS[e.key];
    if (!dir) return;
    e.preventDefault();
    step(dir);
  });
  board.addEventListener("click", () => board.focus());
  document.querySelectorAll(".demo-pad button").forEach((b) => {
    b.addEventListener("click", () => step(b.dataset.dir));
  });

  draw(false);
})();
