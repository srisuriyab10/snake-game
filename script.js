"use strict";

// Game settings (easy to tweak!)
const GRID_SIZE = 20;
const SPEED_LEVELS = [
  { label: "Very Slow", stepMs: 260 },
  { label: "Slow", stepMs: 210 },
  { label: "Normal", stepMs: 160 },
  { label: "Fast", stepMs: 115 },
  { label: "Very Fast", stepMs: 75 },
];
const DEFAULT_SPEED_INDEX = 2; // Normal
const NORMAL_FOOD_PER_BONUS = 5;
const BONUS_POINTS = 3;
const BONUS_DURATION_MS = 7000;
const FLOATING_TEXT_DURATION_MS = 1100;
const HIGH_SCORE_KEY = "snake_high_score_v1";
const MIN_SWIPE_DISTANCE = 24;

// Direction vectors
const DIRECTIONS = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

// Map keyboard keys (Arrow keys and WASD) to directions
const KEY_TO_DIRECTION = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  w: "up",
  W: "up",
  s: "down",
  S: "down",
  a: "left",
  A: "left",
  d: "right",
  D: "right",
};

const CODE_TO_DIRECTION = {
  KeyW: "up",
  KeyS: "down",
  KeyA: "left",
  KeyD: "right",
};

// Page elements
const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");
const scoreEl = document.getElementById("score");
const highScoreEl = document.getElementById("highScore");
const speedBadgeEl = document.getElementById("speedBadge");
const speedLabelEl = document.getElementById("speedLabel");
const speedStepTextEl = document.getElementById("speedStepText");
const speedDownBtn = document.getElementById("speedDownBtn");
const speedUpBtn = document.getElementById("speedUpBtn");
const speedLevelButtons = Array.from(document.querySelectorAll(".speed-level-btn"));
const bonusHudEl = document.getElementById("bonusHud");
const bonusTimerTextEl = document.getElementById("bonusTimerText");
const bonusProgressBarEl = document.getElementById("bonusProgressBar");
const overlayEl = document.getElementById("overlay");
const overlayEyebrowEl = document.getElementById("overlayEyebrow");
const overlayTitleEl = document.getElementById("overlayTitle");
const overlayMessageEl = document.getElementById("overlayMessage");
const bestNoticeEl = document.getElementById("bestNotice");
const startBtn = document.getElementById("startBtn");
const pauseBtn = document.getElementById("pauseBtn");
const restartBtn = document.getElementById("restartBtn");
const dpadButtons = Array.from(document.querySelectorAll(".dpad-btn"));

// Game state
let snake = createInitialSnake();
let direction = { ...DIRECTIONS.right };
let directionQueue = [];
let food = placeFood(snake);
let bonusFood = null;
let bonusTimeLeftMs = 0;
let normalFoodEaten = 0;
let floatingTexts = [];
let lastBonusTimerLabel = "";
let score = 0;
let highScore = loadHighScore();
let beatHighScore = false;
let speedIndex = DEFAULT_SPEED_INDEX;
let gameState = "idle"; // "idle" | "playing" | "paused" | "gameover" | "win"

// Timing and rendering state
let cellSize = canvas.width / GRID_SIZE;
let accumulatorMs = 0;
let lastTimestamp = 0;
let foodPulseTime = 0;
let touchStartPoint = null;

// --- High Score Storage ---

function loadHighScore() {
  try {
    const saved = window.localStorage.getItem(HIGH_SCORE_KEY);
    if (!saved || !/^\d+$/.test(saved)) {
      return 0;
    }
    const parsed = Number.parseInt(saved, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function saveHighScore(value) {
  try {
    window.localStorage.setItem(HIGH_SCORE_KEY, String(value));
  } catch {
    // Ignore storage errors (for example, restricted browser privacy settings)
  }
}

// --- Core Game Helpers ---

function createInitialSnake() {
  const centerY = Math.floor(GRID_SIZE / 2);
  const centerX = Math.floor(GRID_SIZE / 2);
  return [
    { x: centerX, y: centerY },
    { x: centerX - 1, y: centerY },
    { x: centerX - 2, y: centerY },
  ];
}

function isCellOccupied(x, y, segments) {
  return segments.some((segment) => segment.x === x && segment.y === y);
}

function placeRandomEmptyCell(segments, excludedCells = []) {
  const openCells = [];
  for (let y = 0; y < GRID_SIZE; y += 1) {
    for (let x = 0; x < GRID_SIZE; x += 1) {
      const blockedByExtra = excludedCells.some(
        (cell) => cell && cell.x === x && cell.y === y
      );
      if (!blockedByExtra && !isCellOccupied(x, y, segments)) {
        openCells.push({ x, y });
      }
    }
  }

  if (openCells.length === 0) {
    return null;
  }

  const randomIndex = Math.floor(Math.random() * openCells.length);
  return openCells[randomIndex];
}

function placeFood(segments, excludedCells = []) {
  return placeRandomEmptyCell(segments, excludedCells);
}

function spawnBonusFood() {
  const cell = placeRandomEmptyCell(snake, food ? [food] : []);
  if (!cell) {
    clearBonusFood();
    return false;
  }

  bonusFood = cell;
  bonusTimeLeftMs = BONUS_DURATION_MS;
  lastBonusTimerLabel = "";
  updateBonusHud();
  return true;
}

function clearBonusFood() {
  bonusFood = null;
  bonusTimeLeftMs = 0;
  lastBonusTimerLabel = "";
  updateBonusHud();
}

function updateBonusTimer(deltaMs) {
  if (!bonusFood) {
    return;
  }

  bonusTimeLeftMs -= deltaMs;
  if (bonusTimeLeftMs <= 0) {
    clearBonusFood();
    return;
  }

  updateBonusHud();
}

function addFloatingText(text, x, y) {
  floatingTexts.push({
    text,
    x,
    y,
    elapsedMs: 0,
    durationMs: FLOATING_TEXT_DURATION_MS,
  });
}

function updateFloatingTexts(deltaMs) {
  if (floatingTexts.length === 0) {
    return;
  }

  floatingTexts = floatingTexts
    .map((item) => ({ ...item, elapsedMs: item.elapsedMs + deltaMs }))
    .filter((item) => item.elapsedMs < item.durationMs);
}

function getCurrentSpeed() {
  return SPEED_LEVELS[speedIndex];
}

function getStepIntervalMs() {
  return getCurrentSpeed().stepMs;
}

function setSpeed(nextIndex) {
  if (!Number.isInteger(nextIndex)) {
    return;
  }

  const clamped = Math.max(0, Math.min(SPEED_LEVELS.length - 1, nextIndex));
  speedIndex = clamped;

  // Apply changes immediately without jumping multiple cells at once when speeding up
  if (gameState === "playing") {
    accumulatorMs = Math.min(accumulatorMs, getStepIntervalMs());
  }

  updateSpeedUI();
}

function changeSpeed(delta) {
  setSpeed(speedIndex + delta);
}

function isOppositeDirection(a, b) {
  return a.x === -b.x && a.y === -b.y;
}

function isSameDirection(a, b) {
  return a.x === b.x && a.y === b.y;
}

function resetGameData() {
  snake = createInitialSnake();
  direction = { ...DIRECTIONS.right };
  directionQueue = [];
  bonusFood = null;
  bonusTimeLeftMs = 0;
  normalFoodEaten = 0;
  floatingTexts = [];
  lastBonusTimerLabel = "";
  food = placeFood(snake);
  score = 0;
  beatHighScore = false;
  accumulatorMs = 0;
  updateHud();
  updateBonusHud();
}

function startGame(initialDirName) {
  if (gameState === "playing") {
    return;
  }

  if (gameState === "paused") {
    resumeGame();
    return;
  }

  resetGameData();

  if (initialDirName && DIRECTIONS[initialDirName]) {
    const requested = DIRECTIONS[initialDirName];
    if (!isOppositeDirection(requested, direction)) {
      direction = { ...requested };
    }
  }

  gameState = "playing";
  lastTimestamp = performance.now();
  updateControls();
  hideOverlay();
}

function pauseGame() {
  if (gameState !== "playing") {
    return;
  }
  gameState = "paused";
  updateControls();
  showOverlay({
    eyebrow: "Paused",
    title: "Take a breath",
    message: "Press Pause or Space to keep playing.",
    variant: "paused",
    showBest: false,
  });
}

function resumeGame() {
  if (gameState !== "paused") {
    return;
  }
  gameState = "playing";
  accumulatorMs = 0;
  lastTimestamp = performance.now();
  updateControls();
  hideOverlay();
}

function togglePause() {
  if (gameState === "playing") {
    pauseGame();
  } else if (gameState === "paused") {
    resumeGame();
  }
}

function restartGame() {
  resetGameData();
  gameState = "playing";
  lastTimestamp = performance.now();
  updateControls();
  hideOverlay();
}

function endGame(didWin) {
  gameState = didWin ? "win" : "gameover";
  clearBonusFood();
  updateControls();

  if (didWin) {
    showOverlay({
      eyebrow: "Perfect run",
      title: "You Win!",
      message: `You filled the entire board with a score of ${score}.`,
      variant: "win",
      showBest: beatHighScore,
    });
    return;
  }

  showOverlay({
    eyebrow: "Game Over",
    title: `Score: ${score}`,
    message: "Press Start or Restart to try again.",
    variant: "gameover",
    showBest: beatHighScore,
  });
}

function queueDirection(dirName) {
  const nextDir = DIRECTIONS[dirName];
  if (!nextDir) {
    return;
  }

  // Allow pressing a direction key right away to start from idle
  if (gameState === "idle") {
    if (!isOppositeDirection(nextDir, direction)) {
      startGame(dirName);
    }
    return;
  }

  if (gameState !== "playing") {
    return;
  }

  // Compare with the last queued move so rapid turns feel smooth and safe
  const reference =
    directionQueue.length > 0
      ? directionQueue[directionQueue.length - 1]
      : direction;

  if (isOppositeDirection(nextDir, reference) || isSameDirection(nextDir, reference)) {
    return;
  }

  if (directionQueue.length < 2) {
    directionQueue.push({ ...nextDir });
  }
}

function stepGame() {
  if (directionQueue.length > 0) {
    direction = directionQueue.shift();
  }

  const head = snake[0];
  // Wrap smoothly to the opposite edge when crossing a wall
  const nextHead = {
    x: (head.x + direction.x + GRID_SIZE) % GRID_SIZE,
    y: (head.y + direction.y + GRID_SIZE) % GRID_SIZE,
  };

  const willEatFood = food !== null && nextHead.x === food.x && nextHead.y === food.y;
  const willEatBonus =
    bonusFood !== null && nextHead.x === bonusFood.x && nextHead.y === bonusFood.y;
  const willGrow = willEatFood || willEatBonus;

  // When not growing, the tail moves out of its cell on this same step
  const bodyToCheck = willGrow ? snake : snake.slice(0, -1);
  if (isCellOccupied(nextHead.x, nextHead.y, bodyToCheck)) {
    endGame(false);
    return;
  }

  snake.unshift(nextHead);

  if (willEatFood) {
    score += 1;
    normalFoodEaten += 1;
    if (score > highScore) {
      highScore = score;
      beatHighScore = true;
      saveHighScore(highScore);
    }

    food = placeFood(snake, bonusFood ? [bonusFood] : []);

    // Every 5 normal red dots, spawn one timed bonus dot
    if (normalFoodEaten >= NORMAL_FOOD_PER_BONUS) {
      normalFoodEaten = 0;
      spawnBonusFood();
    }

    updateHud();

    if (food === null && bonusFood === null) {
      endGame(true);
    }
  } else if (willEatBonus) {
    const collected = bonusFood;
    score += BONUS_POINTS;
    if (score > highScore) {
      highScore = score;
      beatHighScore = true;
      saveHighScore(highScore);
    }

    clearBonusFood();
    addFloatingText(`+${BONUS_POINTS} Bonus!`, collected.x, collected.y);

    if (food === null) {
      food = placeFood(snake);
    }

    updateHud();

    if (food === null && bonusFood === null) {
      endGame(true);
    }
  } else {
    snake.pop();
  }
}

// --- UI Updates ---

function updateSpeedUI() {
  const current = getCurrentSpeed();
  speedBadgeEl.textContent = current.label;
  speedLabelEl.textContent = current.label;
  speedStepTextEl.textContent = `${speedIndex + 1} / ${SPEED_LEVELS.length}`;
  speedDownBtn.disabled = speedIndex <= 0;
  speedUpBtn.disabled = speedIndex >= SPEED_LEVELS.length - 1;

  speedLevelButtons.forEach((button) => {
    const idx = Number.parseInt(button.dataset.speedIndex, 10);
    const isActive = idx === speedIndex;
    const isFilled = idx < speedIndex;
    button.classList.toggle("is-active", isActive);
    button.classList.toggle("is-filled", isFilled);
    button.setAttribute("aria-pressed", String(isActive));
  });
}

function updateBonusHud() {
  if (!bonusFood || bonusTimeLeftMs <= 0) {
    bonusHudEl.classList.add("is-hidden");
    bonusHudEl.classList.remove("is-urgent");
    bonusProgressBarEl.style.width = "0%";
    return;
  }

  const secondsText = `${(bonusTimeLeftMs / 1000).toFixed(1)}s`;
  if (secondsText !== lastBonusTimerLabel) {
    bonusTimerTextEl.textContent = secondsText;
    lastBonusTimerLabel = secondsText;
  }

  const percent = Math.max(0, Math.min(100, (bonusTimeLeftMs / BONUS_DURATION_MS) * 100));
  bonusProgressBarEl.style.width = `${percent.toFixed(2)}%`;
  bonusHudEl.classList.remove("is-hidden");
  bonusHudEl.classList.toggle("is-urgent", bonusTimeLeftMs <= 2000);
}

function updateHud() {
  scoreEl.textContent = String(score);
  highScoreEl.textContent = String(highScore);
  updateSpeedUI();
}

function updateControls() {
  if (gameState === "playing") {
    startBtn.disabled = true;
    startBtn.textContent = "Start";
    pauseBtn.disabled = false;
    pauseBtn.textContent = "Pause";
  } else if (gameState === "paused") {
    startBtn.disabled = true;
    startBtn.textContent = "Start";
    pauseBtn.disabled = false;
    pauseBtn.textContent = "Resume";
  } else {
    startBtn.disabled = false;
    startBtn.textContent = "Start";
    pauseBtn.disabled = true;
    pauseBtn.textContent = "Pause";
  }
}

function showOverlay({ eyebrow, title, message, variant, showBest }) {
  overlayEyebrowEl.textContent = eyebrow;
  overlayTitleEl.textContent = title;
  overlayMessageEl.textContent = message;
  bestNoticeEl.hidden = !showBest;

  overlayEl.classList.remove("is-hidden", "is-gameover", "is-win", "is-paused");
  if (variant === "gameover") {
    overlayEl.classList.add("is-gameover");
  } else if (variant === "win") {
    overlayEl.classList.add("is-win");
  } else if (variant === "paused") {
    overlayEl.classList.add("is-paused");
  }
}

function hideOverlay() {
  overlayEl.classList.add("is-hidden");
}

function flashDirectionButton(dirName) {
  const button = dpadButtons.find((btn) => btn.dataset.direction === dirName);
  if (!button) {
    return;
  }
  button.classList.add("is-active");
  window.setTimeout(() => {
    button.classList.remove("is-active");
  }, 110);
}

// --- Canvas Sizing & Drawing ---

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const size = Math.max(200, Math.round(rect.width));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cellSize = size / GRID_SIZE;
}

function drawRoundedRect(x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawBoard() {
  const boardPx = cellSize * GRID_SIZE;
  ctx.fillStyle = "#0e1628";
  ctx.fillRect(0, 0, boardPx, boardPx);

  // Subtle checkerboard grid helps players line up turns
  ctx.fillStyle = "rgba(30, 41, 59, 0.36)";
  for (let y = 0; y < GRID_SIZE; y += 1) {
    for (let x = 0; x < GRID_SIZE; x += 1) {
      if ((x + y) % 2 === 0) {
        ctx.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
      }
    }
  }
}

function drawFood() {
  if (!food) {
    return;
  }

  const centerX = food.x * cellSize + cellSize / 2;
  const centerY = food.y * cellSize + cellSize / 2;
  const pulse = 1 + Math.sin(foodPulseTime * 0.006) * 0.08;
  const radius = cellSize * 0.34 * pulse;

  // Soft red outer glow
  const glow = ctx.createRadialGradient(
    centerX,
    centerY,
    radius * 0.2,
    centerX,
    centerY,
    cellSize * 0.68
  );
  glow.addColorStop(0, "rgba(251, 113, 133, 0.55)");
  glow.addColorStop(1, "rgba(251, 113, 133, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(centerX, centerY, cellSize * 0.68, 0, Math.PI * 2);
  ctx.fill();

  // Main food berry
  const berry = ctx.createRadialGradient(
    centerX - radius * 0.3,
    centerY - radius * 0.3,
    radius * 0.12,
    centerX,
    centerY,
    radius
  );
  berry.addColorStop(0, "#fda4af");
  berry.addColorStop(0.55, "#f43f5e");
  berry.addColorStop(1, "#be123c");
  ctx.fillStyle = berry;
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  ctx.fill();

  // Tiny shine dot
  ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
  ctx.beginPath();
  ctx.arc(
    centerX - radius * 0.32,
    centerY - radius * 0.32,
    Math.max(1.5, radius * 0.2),
    0,
    Math.PI * 2
  );
  ctx.fill();

  // Little leaf at the top
  ctx.fillStyle = "#86efac";
  ctx.beginPath();
  ctx.ellipse(
    centerX + radius * 0.28,
    centerY - radius * 0.85,
    radius * 0.3,
    radius * 0.16,
    -0.45,
    0,
    Math.PI * 2
  );
  ctx.fill();
}

function drawBonusFood() {
  if (!bonusFood) {
    return;
  }

  const centerX = bonusFood.x * cellSize + cellSize / 2;
  const centerY = bonusFood.y * cellSize + cellSize / 2;
  const pulse = 1 + Math.sin(foodPulseTime * 0.01) * 0.07;
  const radius = cellSize * 0.44 * pulse;
  const timeRatio = Math.max(0, Math.min(1, bonusTimeLeftMs / BONUS_DURATION_MS));

  // Large intense glowing red halo
  const glow = ctx.createRadialGradient(
    centerX,
    centerY,
    radius * 0.18,
    centerX,
    centerY,
    cellSize * 0.98
  );
  glow.addColorStop(0, "rgba(255, 99, 132, 0.78)");
  glow.addColorStop(0.55, "rgba(244, 63, 94, 0.3)");
  glow.addColorStop(1, "rgba(244, 63, 94, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(centerX, centerY, cellSize * 0.98, 0, Math.PI * 2);
  ctx.fill();

  // Subtle circular countdown ring around the bonus dot
  ctx.save();
  ctx.strokeStyle = timeRatio <= 0.3 ? "#fde68a" : "rgba(254, 205, 211, 0.85)";
  ctx.lineWidth = Math.max(2, cellSize * 0.09);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(
    centerX,
    centerY,
    cellSize * 0.56,
    -Math.PI / 2,
    -Math.PI / 2 + Math.PI * 2 * timeRatio
  );
  ctx.stroke();
  ctx.restore();

  // Main oversized red bonus berry
  const berry = ctx.createRadialGradient(
    centerX - radius * 0.3,
    centerY - radius * 0.3,
    radius * 0.12,
    centerX,
    centerY,
    radius
  );
  berry.addColorStop(0, "#fecdd3");
  berry.addColorStop(0.45, "#fb7185");
  berry.addColorStop(0.75, "#e11d48");
  berry.addColorStop(1, "#9f1239");
  ctx.fillStyle = berry;
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  ctx.fill();

  // Glossy highlight dot
  ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
  ctx.beginPath();
  ctx.arc(
    centerX - radius * 0.3,
    centerY - radius * 0.3,
    Math.max(2, radius * 0.22),
    0,
    Math.PI * 2
  );
  ctx.fill();

  // Bright little leaf on top
  ctx.fillStyle = "#86efac";
  ctx.beginPath();
  ctx.ellipse(
    centerX + radius * 0.24,
    centerY - radius * 0.82,
    radius * 0.28,
    radius * 0.14,
    -0.45,
    0,
    Math.PI * 2
  );
  ctx.fill();
}

function drawFloatingTexts() {
  if (floatingTexts.length === 0) {
    return;
  }

  const boardPx = cellSize * GRID_SIZE;
  const fontSize = Math.max(14, Math.round(cellSize * 0.72));
  const marginX = Math.min(boardPx / 2, fontSize * 3.1);

  ctx.save();
  ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";

  for (const item of floatingTexts) {
    const progress = Math.min(1, item.elapsedMs / item.durationMs);
    const alpha = progress < 0.65 ? 1 : (1 - progress) / 0.35;
    const rawX = item.x * cellSize + cellSize / 2;
    const rawY = item.y * cellSize + cellSize / 2 - progress * cellSize * 2.2;
    const x = Math.max(marginX, Math.min(boardPx - marginX, rawX));
    const y = Math.max(fontSize, Math.min(boardPx - fontSize * 0.6, rawY));

    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.lineWidth = Math.max(3, fontSize * 0.22);
    ctx.strokeStyle = "rgba(7, 11, 20, 0.92)";
    ctx.strokeText(item.text, x, y);
    ctx.fillStyle = "#fde68a";
    ctx.fillText(item.text, x, y);
  }

  ctx.restore();
}

function drawSnakeEyes(headX, headY, size) {
  const eyeRadius = Math.max(1.8, size * 0.11);
  const offset = size * 0.2;
  const forward = size * 0.16;
  const centerX = headX + size / 2;
  const centerY = headY + size / 2;

  let eye1;
  let eye2;

  if (direction.x === 1) {
    eye1 = { x: centerX + forward, y: centerY - offset };
    eye2 = { x: centerX + forward, y: centerY + offset };
  } else if (direction.x === -1) {
    eye1 = { x: centerX - forward, y: centerY - offset };
    eye2 = { x: centerX - forward, y: centerY + offset };
  } else if (direction.y === -1) {
    eye1 = { x: centerX - offset, y: centerY - forward };
    eye2 = { x: centerX + offset, y: centerY - forward };
  } else {
    eye1 = { x: centerX - offset, y: centerY + forward };
    eye2 = { x: centerX + offset, y: centerY + forward };
  }

  ctx.fillStyle = "#052e16";
  ctx.beginPath();
  ctx.arc(eye1.x, eye1.y, eyeRadius, 0, Math.PI * 2);
  ctx.arc(eye2.x, eye2.y, eyeRadius, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#f0fdf4";
  ctx.beginPath();
  ctx.arc(eye1.x - eyeRadius * 0.25, eye1.y - eyeRadius * 0.25, eyeRadius * 0.36, 0, Math.PI * 2);
  ctx.arc(eye2.x - eyeRadius * 0.25, eye2.y - eyeRadius * 0.25, eyeRadius * 0.36, 0, Math.PI * 2);
  ctx.fill();
}

function drawSnake() {
  const maxIndex = Math.max(1, snake.length - 1);

  // Draw tail first so the bright head always sits on top
  for (let i = snake.length - 1; i >= 0; i -= 1) {
    const segment = snake[i];
    const isHead = i === 0;
    const progress = i / maxIndex;
    const inset = isHead ? cellSize * 0.05 : cellSize * (0.08 + progress * 0.08);
    const size = cellSize - inset * 2;
    const x = segment.x * cellSize + inset;
    const y = segment.y * cellSize + inset;
    const radius = isHead ? size * 0.36 : size * 0.3;

    if (isHead) {
      ctx.save();
      ctx.shadowColor = "rgba(74, 222, 128, 0.55)";
      ctx.shadowBlur = Math.max(8, cellSize * 0.45);
      const headGradient = ctx.createLinearGradient(x, y, x + size, y + size);
      headGradient.addColorStop(0, "#86efac");
      headGradient.addColorStop(1, "#22c55e");
      ctx.fillStyle = headGradient;
      drawRoundedRect(x, y, size, size, radius);
      ctx.fill();
      ctx.restore();

      drawSnakeEyes(x, y, size);
    } else {
      const green = Math.round(220 - progress * 55);
      const red = Math.round(62 - progress * 32);
      const blue = Math.round(115 - progress * 45);
      ctx.fillStyle = `rgb(${red}, ${green}, ${blue})`;
      drawRoundedRect(x, y, size, size, radius);
      ctx.fill();
    }
  }
}

function render() {
  drawBoard();
  drawFood();
  drawBonusFood();
  drawSnake();
  drawFloatingTexts();
}

// --- Main Animation Loop ---

function gameLoop(timestamp) {
  if (!lastTimestamp) {
    lastTimestamp = timestamp;
  }

  // Clamp delta so switching browser tabs never causes a sudden jump
  const deltaMs = Math.min(timestamp - lastTimestamp, 100);
  lastTimestamp = timestamp;
  foodPulseTime += deltaMs;

  if (gameState === "playing") {
    updateBonusTimer(deltaMs);
    updateFloatingTexts(deltaMs);
    accumulatorMs += deltaMs;

    while (gameState === "playing") {
      const stepInterval = getStepIntervalMs();
      if (accumulatorMs < stepInterval) {
        break;
      }
      stepGame();
      accumulatorMs -= stepInterval;
    }
  }

  render();
  window.requestAnimationFrame(gameLoop);
}

// --- Input Handlers ---

function handleKeyDown(event) {
  // Never block browser/OS shortcuts such as Cmd+W, Cmd+R, Ctrl+S, or Ctrl+A
  if (event.metaKey || event.ctrlKey || event.altKey) {
    return;
  }

  const dirName = KEY_TO_DIRECTION[event.key] || CODE_TO_DIRECTION[event.code];
  if (dirName) {
    event.preventDefault();
    queueDirection(dirName);
    flashDirectionButton(dirName);
    return;
  }

  if (event.code === "Space" || event.key === " ") {
    event.preventDefault();
    if (gameState === "playing" || gameState === "paused") {
      togglePause();
    } else {
      startGame();
    }
    return;
  }

  if (event.key === "p" || event.key === "P") {
    if (gameState === "playing" || gameState === "paused") {
      togglePause();
    }
  } else if (event.key === "Enter" && (gameState === "idle" || gameState === "gameover" || gameState === "win")) {
    event.preventDefault();
    startGame();
  }
}

function handleTouchStart(event) {
  if (event.touches.length !== 1) {
    return;
  }
  const touch = event.touches[0];
  touchStartPoint = { x: touch.clientX, y: touch.clientY };
}

function handleTouchMove(event) {
  // Prevent scrolling while swiping on the board
  event.preventDefault();
}

function handleTouchEnd(event) {
  if (!touchStartPoint || event.changedTouches.length === 0) {
    return;
  }

  const touch = event.changedTouches[0];
  const dx = touch.clientX - touchStartPoint.x;
  const dy = touch.clientY - touchStartPoint.y;
  touchStartPoint = null;

  if (Math.abs(dx) < MIN_SWIPE_DISTANCE && Math.abs(dy) < MIN_SWIPE_DISTANCE) {
    return;
  }

  if (Math.abs(dx) > Math.abs(dy)) {
    const dirName = dx > 0 ? "right" : "left";
    queueDirection(dirName);
    flashDirectionButton(dirName);
  } else {
    const dirName = dy > 0 ? "down" : "up";
    queueDirection(dirName);
    flashDirectionButton(dirName);
  }
}

// Wire up events
startBtn.addEventListener("click", () => startGame());
pauseBtn.addEventListener("click", () => togglePause());
restartBtn.addEventListener("click", () => restartGame());
speedDownBtn.addEventListener("click", () => changeSpeed(-1));
speedUpBtn.addEventListener("click", () => changeSpeed(1));

speedLevelButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const idx = Number.parseInt(button.dataset.speedIndex, 10);
    setSpeed(idx);
  });
});

dpadButtons.forEach((button) => {
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    const dirName = button.dataset.direction;
    queueDirection(dirName);
    flashDirectionButton(dirName);
  });

  // Also support keyboard activation (detail === 0 means Enter/Space press)
  button.addEventListener("click", (event) => {
    if (event.detail === 0) {
      const dirName = button.dataset.direction;
      queueDirection(dirName);
      flashDirectionButton(dirName);
    }
  });
});

canvas.addEventListener("touchstart", handleTouchStart, { passive: true });
canvas.addEventListener("touchmove", handleTouchMove, { passive: false });
canvas.addEventListener("touchend", handleTouchEnd, { passive: true });

window.addEventListener("keydown", handleKeyDown, { passive: false });
window.addEventListener("resize", () => {
  resizeCanvas();
  render();
});

window.addEventListener("orientationchange", () => {
  window.setTimeout(() => {
    resizeCanvas();
    render();
  }, 120);
});

// Automatically pause if the user switches to another tab or app
document.addEventListener("visibilitychange", () => {
  if (document.hidden && gameState === "playing") {
    pauseGame();
  }
});

// Initial setup
updateHud();
updateBonusHud();
updateControls();
resizeCanvas();
render();
window.requestAnimationFrame(gameLoop);
