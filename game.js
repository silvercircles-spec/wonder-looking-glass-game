const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const startOverlay = document.getElementById("startOverlay");
const endOverlay = document.getElementById("endOverlay");
const dialogue = document.getElementById("dialogue");
const dialogueText = document.getElementById("dialogueText");
const memoryCount = document.getElementById("memoryCount");
const hearts = document.getElementById("hearts");
const controllerStatus = document.getElementById("controllerStatus");
const mercyToggle = document.getElementById("mercyToggle");
const touchControls = document.querySelectorAll("[data-control]");

const keys = {};
const touch = { left: false, right: false, jump: false };
let running = false;
let ended = false;
let lastTime = 0;
let cameraX = 0;
let collected = 0;
let invulnerable = 0;
let jumpBuffer = 0;
let coyoteTime = 0;
let wasJumpDown = false;
let doorWarned = false;
let checkpoint = { x: 170, y: 518 };
let gamepadName = "";
let deferredInstallPrompt = null;
let mercyPath = true;

const world = { width: 2400, height: 700 };
const player = { x: 170, y: 480, w: 34, h: 52, vx: 0, vy: 0, grounded: false, facing: 1 };

const platforms = [
  { x: 0, y: 570, w: 430, h: 130 },
  { x: 500, y: 545, w: 290, h: 155 },
  { x: 870, y: 500, w: 240, h: 200 },
  { x: 1180, y: 555, w: 300, h: 145 },
  { x: 1530, y: 510, w: 245, h: 190 },
  { x: 1835, y: 550, w: 565, h: 150 },
  { x: 330, y: 440, w: 125, h: 18 },
  { x: 650, y: 405, w: 125, h: 18 },
  { x: 910, y: 360, w: 130, h: 18 },
  { x: 1330, y: 420, w: 120, h: 18 },
  { x: 1590, y: 365, w: 120, h: 18 }
];

const memories = [
  { x: 380, y: 392, got: false, label: "a bright little mushroom" },
  { x: 705, y: 357, got: false, label: "a mooncap mushroom" },
  { x: 970, y: 312, got: false, label: "a looking-glass mushroom" },
  { x: 1385, y: 372, got: false, label: "a rose-gold mushroom" },
  { x: 1645, y: 317, got: false, label: "the rarest dream mushroom" }
];

const enemies = [
  { x: 530, y: 505, w: 48, h: 40, min: 510, max: 740, vx: 58 },
  { x: 1200, y: 515, w: 48, h: 40, min: 1190, max: 1410, vx: -65 },
  { x: 1845, y: 510, w: 48, h: 40, min: 1840, max: 2180, vx: 72 }
];

const door = { x: 2260, y: 410, w: 82, h: 140 };
let lives = 3;

function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function reset() {
  player.x = 170; player.y = 480; player.vx = 0; player.vy = 0;
  collected = 0; lives = 3; invulnerable = 0; cameraX = 0; ended = false;
  jumpBuffer = 0; coyoteTime = 0; checkpoint = { x: 170, y: 518 };
  doorWarned = false;
  mercyPath = mercyToggle.checked;
  memories.forEach(m => m.got = false);
  enemies[0].x = 530; enemies[1].x = 1200; enemies[2].x = 1845;
  updateHud();
  updateMercyStatus();
}

function updateHud() {
  memoryCount.textContent = `${collected} / 5`;
  hearts.textContent = mercyPath ? "♥ ♥ ♥" : Array(lives).fill("♥").join(" ");
}

function updateMercyStatus() {
  hearts.title = mercyPath ? "Mercy Path: no lives can be lost" : `${lives} lives remaining`;
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x &&
         a.y < b.y + b.h && a.y + a.h > b.y;
}

function update(dt) {
  if (!running || ended) return;
  const input = readInput();
  const move = Math.abs(input.move) < .12 ? 0 : input.move;
  const targetSpeed = move * 285;
  const response = player.grounded ? 15 : 7;
  player.vx += (targetSpeed - player.vx) * Math.min(1, response * dt);
  if (Math.abs(player.vx) < 2) player.vx = 0;
  if (move) player.facing = Math.sign(move);

  if (input.jump && !wasJumpDown) jumpBuffer = .14;
  wasJumpDown = input.jump;
  jumpBuffer = Math.max(0, jumpBuffer - dt);
  coyoteTime = player.grounded ? .12 : Math.max(0, coyoteTime - dt);
  if (jumpBuffer > 0 && coyoteTime > 0) {
    player.vy = -590;
    player.grounded = false;
    coyoteTime = 0;
    jumpBuffer = 0;
  }
  if (!input.jump && player.vy < -210) player.vy *= .93;

  player.vy = Math.min(900, player.vy + 1450 * dt);
  player.x += player.vx * dt;
  player.x = Math.max(0, Math.min(world.width - player.w, player.x));
  const previousBottom = player.y + player.h;
  player.y += player.vy * dt;
  player.grounded = false;

  for (const p of platforms) {
    if (player.vy >= 0 && previousBottom <= p.y + 5 && player.y + player.h >= p.y &&
        player.x + player.w > p.x && player.x < p.x + p.w) {
      player.y = p.y - player.h;
      player.vy = 0;
      player.grounded = true;
      checkpoint = { x: Math.max(p.x + 18, Math.min(p.x + p.w - player.w - 18, player.x)), y: p.y - player.h };
    }
  }

  if (player.y > world.height + 100) {
    if (mercyPath) recoverAtCheckpoint();
    else hurt(true);
  }

  memories.forEach((m, i) => {
    if (!m.got && rectsOverlap(player, { x: m.x - 12, y: m.y - 12, w: 24, h: 24 })) {
      m.got = true;
      collected++;
      updateHud();
      showDialogue(`COLLIN POINT +1 — You found ${m.label}.`);
    }
  });

  enemies.forEach(e => {
    e.x += e.vx * dt;
    if (e.x < e.min || e.x > e.max) { e.vx *= -1; e.x = Math.max(e.min, Math.min(e.max, e.x)); }
    if (!mercyPath && invulnerable <= 0 && rectsOverlap(player, e)) hurt(false);
  });

  const atDoor = rectsOverlap(player, door);
  if (atDoor) {
    if (collected === memories.length) finish(true);
    else if (!doorWarned) {
      doorWarned = true;
      showDialogue("“The crimson door is hungry. Find all five Collin Points first.”");
    }
  }
  if (!atDoor) doorWarned = false;

  invulnerable = Math.max(0, invulnerable - dt);
  const scale = canvas.clientHeight / world.height;
  const viewWidth = canvas.clientWidth / scale;
  const cameraTarget = Math.max(0, Math.min(world.width - viewWidth, player.x - viewWidth * .38));
  cameraX += (cameraTarget - cameraX) * (1 - Math.exp(-7 * dt));
}

function readInput() {
  const left = keys.ArrowLeft || keys.KeyA || touch.left;
  const right = keys.ArrowRight || keys.KeyD || touch.right;
  let move = (right ? 1 : 0) - (left ? 1 : 0);
  let jump = Boolean(keys.ArrowUp || keys.KeyW || keys.Space || touch.jump);

  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const pad of pads) {
    if (!pad || !pad.connected) continue;
    gamepadName = pad.id;
    let axis = pad.axes[0] || 0;
    if (Math.abs(axis) < .16) axis = 0;
    if (pad.buttons[14]?.pressed) axis = -1;
    if (pad.buttons[15]?.pressed) axis = 1;
    if (axis) move = axis;
    jump ||= Boolean(pad.buttons[0]?.pressed || pad.buttons[1]?.pressed);
  }
  controllerStatus.textContent = gamepadName ? "GAMEPAD CONNECTED · LEFT STICK / D-PAD + A" : "KEYBOARD · CONNECT A CONTROLLER ANY TIME";
  return { move, jump };
}

function recoverAtCheckpoint() {
  player.x = checkpoint.x;
  player.y = checkpoint.y - 1;
  player.vx = 0;
  player.vy = 0;
  player.grounded = true;
  showDialogue("“The kind path catches you. No one is left behind.”");
}

function hurt(fell) {
  if (mercyPath) {
    recoverAtCheckpoint();
    return;
  }
  lives--;
  updateHud();
  updateMercyStatus();
  if (lives <= 0) {
    finish(false);
  } else {
    invulnerable = 1.8;
    player.x = fell ? 170 : Math.max(170, player.x - 140);
    player.y = 430;
    player.vx = 0;
    player.vy = 0;
    showDialogue(fell ? "“Down is only a direction, Alice. Try again.”" : "“The dream found a bruise in you.”");
  }
}

function showDialogue(text) {
  dialogueText.textContent = text;
  dialogue.classList.add("visible");
  clearTimeout(showDialogue.timer);
  showDialogue.timer = setTimeout(() => dialogue.classList.remove("visible"), 3200);
}

function finish(won) {
  ended = true;
  running = false;
  document.getElementById("endEyebrow").textContent = won ? "TRIAL COMPLETE" : "THE DREAM CLOSED";
  document.getElementById("endTitle").textContent = won ? "The dream remembers you." : "You were almost awake.";
  document.getElementById("endText").textContent = won
    ? `${collected} Collin Points gathered. The looking-glass opens.`
    : "The fragments faded, but Wonderland will try again.";
  endOverlay.classList.add("visible");
}

function draw() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  ctx.clearRect(0, 0, w, h);

  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#30233a");
  sky.addColorStop(.55, "#25313b");
  sky.addColorStop(1, "#171824");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.translate(-cameraX, 0);
  const scale = h / world.height;
  ctx.scale(scale, scale);

  drawBackground(w / scale);

  for (const p of platforms) {
    ctx.fillStyle = p.h > 30 ? "#1a1821" : "#6f6372";
    ctx.fillRect(p.x, p.y, p.w, p.h);
    if (p.h <= 30) {
      ctx.fillStyle = "#ad9f91";
      ctx.fillRect(p.x, p.y, p.w, 5);
      ctx.fillStyle = "#4a3d51";
      ctx.fillRect(p.x, p.y + 5, p.w, 13);
    } else {
      ctx.fillStyle = "#28232d";
      ctx.fillRect(p.x, p.y, p.w, 8);
      ctx.fillStyle = "rgba(190,170,180,.08)";
      for (let x = p.x + 20; x < p.x + p.w; x += 60) ctx.fillRect(x, p.y + 20, 2, p.h);
    }
  }

  memories.forEach(m => {
    if (m.got) return;
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(performance.now() * .0015);
    ctx.fillStyle = "#d7bf7d";
    ctx.strokeStyle = "#eee1b5";
    ctx.fillRect(-3, 1, 6, 12);
    ctx.beginPath();
    ctx.ellipse(0, 0, 12, 8, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  });

  drawDoor();

  enemies.forEach(e => {
    ctx.fillStyle = mercyPath ? "#536d62" : "#5d263c";
    ctx.beginPath();
    ctx.moveTo(e.x, e.y + e.h);
    ctx.quadraticCurveTo(e.x + e.w / 2, e.y - 18, e.x + e.w, e.y + e.h);
    ctx.fill();
    ctx.fillStyle = mercyPath ? "#d9dfbd" : "#d3b1bc";
    ctx.fillRect(e.x + 12, e.y + 12, 5, 5);
    ctx.fillRect(e.x + 31, e.y + 12, 5, 5);
  });

  drawPlayer();
  ctx.restore();

  const vignette = ctx.createRadialGradient(w / 2, h / 2, h * .15, w / 2, h / 2, h * .75);
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, "rgba(10,8,15,.58)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
}

function drawBackground(w) {
  // Vast, overgrown looking-glass landscape.
  ctx.fillStyle = "rgba(236,218,205,.08)";
  ctx.beginPath();
  ctx.arc(860, 118, 58, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(236,218,205,.14)";
  ctx.beginPath();
  ctx.arc(860, 118, 36, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(25,22,34,.58)";
  ctx.beginPath();
  ctx.arc(841, 104, 18, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(190,175,190,.04)";
  for (let x = -400; x < w + 2600; x += 220) {
    ctx.fillRect(x, 205 + (x % 3) * 20, 100, 3);
  }

  ctx.fillStyle = "rgba(12,13,20,.72)";
  for (let x = -200; x < world.width; x += 330) {
    ctx.beginPath();
    ctx.moveTo(x, 570);
    ctx.quadraticCurveTo(x + 40, 420, x + 90, 570);
    ctx.fill();
  }

  // Impossible trees and twisted branches.
  ctx.strokeStyle = "rgba(8,9,16,.9)";
  ctx.lineWidth = 13;
  for (let x = 40; x < world.width; x += 470) {
    ctx.beginPath();
    ctx.moveTo(x, 570);
    ctx.bezierCurveTo(x - 30, 430, x + 55, 370, x + 20, 245);
    ctx.stroke();
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(x + 20, 330);
    ctx.quadraticCurveTo(x - 60, 300, x - 90, 250);
    ctx.moveTo(x + 20, 290);
    ctx.quadraticCurveTo(x + 95, 260, x + 120, 205);
    ctx.stroke();
    ctx.lineWidth = 13;
  }

  // Mushrooms, chess fragments, and distant ruins.
  for (let x = 220; x < world.width; x += 520) {
    ctx.fillStyle = "rgba(20,17,25,.94)";
    ctx.fillRect(x, 500, 18, 70);
    ctx.fillStyle = "#7d5267";
    ctx.beginPath();
    ctx.ellipse(x + 9, 500, 48, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(230,206,196,.25)";
    ctx.beginPath();
    ctx.arc(x - 8, 494, 5, 0, Math.PI * 2);
    ctx.arc(x + 18, 488, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "rgba(14,15,23,.82)";
  for (let x = 760; x < world.width; x += 900) {
    ctx.fillRect(x, 330, 8, 240);
    ctx.fillRect(x - 38, 330, 84, 8);
    ctx.fillRect(x - 22, 300, 52, 30);
  }
  ctx.fillStyle = "#d1c7a8";
  ctx.globalAlpha = .12;
  for (let i = 0; i < 30; i++) {
    const x = (i * 137) % world.width;
    const y = 170 + (i * 61) % 260;
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.globalAlpha = 1;
}

function drawDoor() {
  ctx.fillStyle = "#321727";
  ctx.fillRect(door.x - 10, door.y - 12, door.w + 20, door.h + 12);
  ctx.fillStyle = "#9b3454";
  ctx.fillRect(door.x, door.y, door.w, door.h);
  ctx.strokeStyle = "#d1a7b4";
  ctx.lineWidth = 3;
  ctx.strokeRect(door.x + 10, door.y + 12, door.w - 20, door.h - 12);
  ctx.fillStyle = "#d8c99e";
  ctx.beginPath();
  ctx.arc(door.x + door.w - 20, door.y + 76, 4, 0, Math.PI * 2);
  ctx.fill();
}

function drawPlayer() {
  ctx.save();
  ctx.translate(player.x + player.w / 2, player.y + player.h / 2);
  if (invulnerable > 0 && Math.floor(invulnerable * 10) % 2) ctx.globalAlpha = .35;
  const walking = Math.abs(player.vx) > 25 && player.grounded;
  const step = walking ? Math.sin(performance.now() * .018) * 4 : 0;
  ctx.scale(player.facing, 1);
  ctx.fillStyle = "#d8d4c8";
  ctx.fillRect(-10, -23, 20, 23);
  ctx.fillStyle = "#eee8d9";
  ctx.beginPath();
  ctx.arc(0, -28, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#c3a96e";
  ctx.fillRect(-8, -34, 16, 5);
  ctx.fillStyle = "#9c4563";
  ctx.beginPath();
  ctx.moveTo(-12, 0);
  ctx.lineTo(12, 0);
  ctx.lineTo(18, 26);
  ctx.lineTo(-18, 26);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#e9e3d5";
  ctx.fillRect(-5, 26, 5, 18 + step);
  ctx.fillRect(6, 26, 5, 18 - step);
  ctx.restore();
}

function loop(time) {
  const dt = Math.min((time - lastTime) / 1000 || 0, .033);
  lastTime = time;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}

window.addEventListener("resize", resize);
window.addEventListener("keydown", e => {
  keys[e.code] = true;
  if (["ArrowLeft", "ArrowRight", "ArrowUp", "Space"].includes(e.code)) e.preventDefault();
});
window.addEventListener("keyup", e => { keys[e.code] = false; });
window.addEventListener("gamepadconnected", event => {
  gamepadName = event.gamepad.id;
  controllerStatus.textContent = "GAMEPAD CONNECTED · LEFT STICK / D-PAD + A";
});
window.addEventListener("gamepaddisconnected", () => { gamepadName = ""; });
window.addEventListener("blur", () => {
  Object.keys(keys).forEach(code => keys[code] = false);
  touch.left = touch.right = touch.jump = false;
});

touchControls.forEach(button => {
  const control = button.dataset.control;
  const release = event => {
    event.preventDefault();
    touch[control] = false;
    button.classList.remove("active");
  };
  button.addEventListener("pointerdown", event => {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    touch[control] = true;
    button.classList.add("active");
  });
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
  button.addEventListener("lostpointercapture", release);
});

mercyToggle.addEventListener("change", () => {
  mercyPath = mercyToggle.checked;
  updateHud();
  updateMercyStatus();
});

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  deferredInstallPrompt = event;
  const installButton = document.getElementById("installButton");
  installButton.hidden = false;
  installButton.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installButton.hidden = true;
  }, { once: true });
});

document.getElementById("startButton").addEventListener("click", () => {
  startOverlay.classList.add("hidden");
  running = true;
  reset();
  showDialogue("“You’re late, Alice. The dream will decide whether it keeps you.”");
});

document.getElementById("restartButton").addEventListener("click", () => {
  endOverlay.classList.remove("visible");
  reset();
  running = true;
});

resize();
reset();
requestAnimationFrame(loop);
