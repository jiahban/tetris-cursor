// 게임 설정
const COLS = 10;
const ROWS = 20;
const CELL_SIZE = 30;
const DROP_INTERVAL_MS = 800;
const SPAWN_ROW = 0;
const LINE_SCORES = [0, 100, 300, 500, 800];
const ROTATION_KICKS = [-1, 1, -2, 2];

// 테트로미노 정의 (shape: 2D 배열, 1 = 블록 있음)
const PIECES = {
  I: {
    shape: [
      [0, 0, 0, 0],
      [1, 1, 1, 1],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ],
    color: "#00f0f0",
  },
  O: {
    shape: [
      [1, 1],
      [1, 1],
    ],
    color: "#f0f000",
  },
  T: {
    shape: [
      [0, 1, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
    color: "#a000f0",
  },
  S: {
    shape: [
      [0, 1, 1],
      [1, 1, 0],
      [0, 0, 0],
    ],
    color: "#00f000",
  },
  Z: {
    shape: [
      [1, 1, 0],
      [0, 1, 1],
      [0, 0, 0],
    ],
    color: "#f00000",
  },
  J: {
    shape: [
      [1, 0, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
    color: "#0000f0",
  },
  L: {
    shape: [
      [0, 0, 1],
      [1, 1, 1],
      [0, 0, 0],
    ],
    color: "#f0a000",
  },
};

const PIECE_TYPES = Object.keys(PIECES);

// DOM 요소
const boardElement = document.getElementById("game-board");
const scoreElement = document.getElementById("score");
const timerElement = document.getElementById("timer");
const gameStatusElement = document.getElementById("game-status");
const startBtn = document.getElementById("start-btn");
const restartBtn = document.getElementById("restart-btn");

// 게임 상태
let board = [];
let currentPiece = null;
let cellElements = [];
let isPlaying = false;
let isGameOver = false;
let isDropInProgress = false;
let fallTimerId = null;
let elapsedTimerId = null;
let elapsedSeconds = 0;
let score = 0;
let keyboardControlsBound = false;

/**
 * 빈 보드 상태 배열을 생성합니다.
 */
function initBoard() {
  board = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
}

/**
 * COLS × ROWS 크기의 셀 DOM을 생성합니다.
 */
function initBoardDOM() {
  boardElement.innerHTML = "";
  cellElements = [];

  boardElement.style.setProperty("--cell-size", `${CELL_SIZE}px`);
  boardElement.style.gridTemplateColumns = `repeat(${COLS}, ${CELL_SIZE}px)`;
  boardElement.style.gridTemplateRows = `repeat(${ROWS}, ${CELL_SIZE}px)`;
  boardElement.style.width = `${COLS * CELL_SIZE}px`;
  boardElement.style.height = `${ROWS * CELL_SIZE}px`;

  for (let row = 0; row < ROWS; row++) {
    cellElements[row] = [];
    for (let col = 0; col < COLS; col++) {
      const cell = document.createElement("div");
      cell.className = "cell";
      cell.dataset.row = row;
      cell.dataset.col = col;
      boardElement.appendChild(cell);
      cellElements[row][col] = cell;
    }
  }
}

/**
 * shape 배열을 복사합니다. (원본 PIECES 오염 방지)
 */
function copyShape(shape) {
  return shape.map((row) => [...row]);
}

/**
 * 새 테트로미노를 생성합니다.
 * @param {string} type - I, O, T, S, Z, J, L 중 하나
 */
function createPiece(type) {
  const pieceDef = PIECES[type];
  if (!pieceDef) {
    throw new Error(`Unknown piece type: ${type}`);
  }

  const shape = copyShape(pieceDef.shape);

  return {
    type,
    shape,
    color: pieceDef.color,
    row: SPAWN_ROW,
    col: Math.floor((COLS - shape[0].length) / 2),
  };
}

/**
 * 이동 후 블록이 차지하는 보드 좌표 목록을 반환합니다.
 */
function getPieceBoardCells(piece, dx = 0, dy = 0) {
  const { shape, row, col } = piece;
  const nextRow = row + dy;
  const nextCol = col + dx;
  const cells = [];

  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) {
        continue;
      }

      cells.push({
        row: nextRow + r,
        col: nextCol + c,
      });
    }
  }

  return cells;
}

/**
 * 한 칸이 이동 불가한지 검사합니다.
 */
function isCellBlocked(boardRow, boardCol, matrix) {
  if (boardCol < 0 || boardCol >= COLS) {
    return true;
  }

  if (boardRow < 0 || boardRow >= ROWS) {
    return true;
  }

  if (matrix[boardRow][boardCol]) {
    return true;
  }

  return false;
}

/**
 * 랜덤 타입의 테트로미노를 생성합니다.
 */
function createRandomPiece() {
  const type = PIECE_TYPES[Math.floor(Math.random() * PIECE_TYPES.length)];
  return createPiece(type);
}

/**
 * 이동 후 위치에서 충돌 없이 놓일 수 있는지 검사합니다.
 * @param {object} piece - 현재 블록
 * @param {number} dx - 열 방향 이동량
 * @param {number} dy - 행 방향 이동량
 * @param {Array<Array>} matrix - 고정 블록이 담긴 보드 배열
 */
function canMove(piece, dx, dy, matrix) {
  return getPieceBoardCells(piece, dx, dy).every(function (cell) {
    return !isCellBlocked(cell.row, cell.col, matrix);
  });
}

/**
 * 스폰 시에는 보이는 영역(row >= 0) 안에 완전히 들어와야 합니다.
 */
function canSpawn(piece, matrix) {
  return canMove(piece, 0, 0, matrix);
}

/**
 * 가득 찬 행을 삭제하고 위 블록을 내립니다.
 * @returns {number} 삭제된 줄 수
 */
function clearLines() {
  let linesCleared = 0;
  let row = ROWS - 1;

  while (row >= 0) {
    if (board[row].every(function (cell) {
      return cell !== null;
    })) {
      board.splice(row, 1);
      board.unshift(Array(COLS).fill(null));
      linesCleared += 1;
    } else {
      row -= 1;
    }
  }

  return linesCleared;
}

function getLineClearScore(linesCleared) {
  if (linesCleared <= 0) {
    return 0;
  }

  if (linesCleared < LINE_SCORES.length) {
    return LINE_SCORES[linesCleared];
  }

  return LINE_SCORES[4] + (linesCleared - 4) * 200;
}

function updateScoreDisplay() {
  scoreElement.textContent = String(score);
}

function addScore(linesCleared) {
  score += getLineClearScore(linesCleared);
  updateScoreDisplay();
}

/**
 * 현재 블록을 보드에 고정합니다.
 * @returns {boolean} 고정 성공 여부
 */
function lockPiece() {
  if (!currentPiece) {
    return true;
  }

  const { shape, row, col, color } = currentPiece;
  const cellsToLock = [];

  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) {
        continue;
      }

      cellsToLock.push({
        boardRow: row + r,
        boardCol: col + c,
        color,
      });
    }
  }

  for (let i = 0; i < cellsToLock.length; i++) {
    const { boardRow, boardCol } = cellsToLock[i];

    if (boardRow < 0 || boardRow >= ROWS || boardCol < 0 || boardCol >= COLS) {
      endGame(currentPiece);
      return false;
    }

    if (board[boardRow][boardCol] !== null) {
      endGame(currentPiece);
      return false;
    }
  }

  for (let i = 0; i < cellsToLock.length; i++) {
    const { boardRow, boardCol, color: cellColor } = cellsToLock[i];
    board[boardRow][boardCol] = cellColor;
  }

  return true;
}

/**
 * 이동이 가능하면 블록 위치를 갱신합니다.
 */
function tryMove(piece, dx, dy, matrix) {
  if (!canMove(piece, dx, dy, matrix)) {
    return false;
  }

  piece.row += dy;
  piece.col += dx;
  return true;
}

/**
 * 한 칸 아래로 떨어뜨리거나, 불가능하면 고정 후 새 블록을 생성합니다.
 */
function dropPiece() {
  if (!isPlaying || !currentPiece || isDropInProgress) {
    return;
  }

  isDropInProgress = true;

  try {
    if (tryMove(currentPiece, 0, 1, board)) {
      renderBoard();
      return;
    }

    lockAndSpawnNext();
  } finally {
    isDropInProgress = false;
  }
}

function lockAndSpawnNext() {
  if (!lockPiece()) {
    renderBoard();
    return;
  }

  const linesCleared = clearLines();
  if (linesCleared > 0) {
    addScore(linesCleared);
  }

  currentPiece = null;
  renderBoard();
  spawnNextPiece();
  renderBoard();
}

function rotateShape(shape) {
  const rows = shape.length;
  const cols = shape[0].length;
  const rotated = Array.from({ length: cols }, function () {
    return Array(rows).fill(0);
  });

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      rotated[c][rows - 1 - r] = shape[r][c];
    }
  }

  return rotated;
}

function rotateCurrentPiece() {
  if (!isPlaying || !currentPiece || isGameOver || isDropInProgress) {
    return;
  }

  const previousShape = currentPiece.shape;
  currentPiece.shape = rotateShape(previousShape);

  if (canMove(currentPiece, 0, 0, board)) {
    renderBoard();
    return;
  }

  for (let i = 0; i < ROTATION_KICKS.length; i++) {
    if (tryMove(currentPiece, ROTATION_KICKS[i], 0, board)) {
      renderBoard();
      return;
    }
  }

  currentPiece.shape = previousShape;
}

function moveCurrentPiece(dx, dy) {
  if (!isPlaying || !currentPiece || isGameOver || isDropInProgress) {
    return;
  }

  if (tryMove(currentPiece, dx, dy, board)) {
    renderBoard();
  }
}

function softDrop() {
  if (!isPlaying || !currentPiece || isGameOver || isDropInProgress) {
    return;
  }

  dropPiece();
}

function hardDrop() {
  if (!isPlaying || !currentPiece || isGameOver || isDropInProgress) {
    return;
  }

  isDropInProgress = true;

  try {
    while (tryMove(currentPiece, 0, 1, board)) {}

    lockAndSpawnNext();
  } finally {
    isDropInProgress = false;
  }
}

function handleKeyDown(event) {
  const keyActions = {
    ArrowLeft: function () {
      moveCurrentPiece(-1, 0);
    },
    ArrowRight: function () {
      moveCurrentPiece(1, 0);
    },
    ArrowDown: function () {
      softDrop();
    },
    ArrowUp: function () {
      rotateCurrentPiece();
    },
    Space: function () {
      hardDrop();
    },
  };

  const action = keyActions[event.code];
  if (!action) {
    return;
  }

  event.preventDefault();
  action();
}

function endGame(blockedPiece) {
  isPlaying = false;
  isGameOver = true;
  currentPiece = blockedPiece || null;
  stopFallTimer();
  stopElapsedTimer();
  updateGameStatus("게임 오버");
  updateStartButton();
}

/**
 * 새 블록을 생성합니다. 스폰 위치에 공간이 없으면 게임을 종료합니다.
 */
function spawnNextPiece() {
  const nextPiece = createRandomPiece();

  if (!canSpawn(nextPiece, board)) {
    endGame(nextPiece);
    return;
  }

  currentPiece = nextPiece;
}

function startFallTimer() {
  stopFallTimer();

  if (!isPlaying) {
    return;
  }

  fallTimerId = setInterval(function onFallTick() {
    if (!isPlaying) {
      stopFallTimer();
      return;
    }

    dropPiece();
  }, DROP_INTERVAL_MS);
}

function stopFallTimer() {
  if (fallTimerId !== null) {
    clearInterval(fallTimerId);
    fallTimerId = null;
  }
}

function clearCell(cell) {
  cell.className = "cell";
  cell.style.backgroundColor = "";
}

function paintCell(cell, color, isActive = false, isGameOverPiece = false) {
  cell.classList.add("filled");
  if (isActive) {
    cell.classList.add("active-piece");
  }
  if (isGameOverPiece) {
    cell.classList.add("game-over-piece");
  }
  cell.style.backgroundColor = color;
}

/**
 * 현재 활성 블록을 보드 위에 그립니다.
 */
function drawPiece() {
  if (!currentPiece) {
    return;
  }

  const { shape, row: pieceRow, col: pieceCol, color } = currentPiece;

  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) {
        continue;
      }

      const boardRow = pieceRow + r;
      const boardCol = pieceCol + c;

      if (boardRow < 0 || boardRow >= ROWS || boardCol < 0 || boardCol >= COLS) {
        continue;
      }

      paintCell(
        cellElements[boardRow][boardCol],
        color,
        !isGameOver,
        isGameOver
      );
    }
  }
}

/**
 * 보드 전체를 다시 그립니다. (고정 블록 + 현재 블록)
 */
function renderBoard() {
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const cell = cellElements[row][col];
      clearCell(cell);

      const fixed = board[row][col];
      if (fixed) {
        paintCell(cell, fixed);
      }
    }
  }

  drawPiece();
}

function formatElapsedTime(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function resetScore() {
  score = 0;
  updateScoreDisplay();
}

function resetElapsedTimer() {
  elapsedSeconds = 0;
  timerElement.textContent = formatElapsedTime(0);
}

function stopElapsedTimer() {
  if (elapsedTimerId !== null) {
    clearInterval(elapsedTimerId);
    elapsedTimerId = null;
  }
}

function startElapsedTimer() {
  stopElapsedTimer();

  if (!isPlaying) {
    return;
  }

  elapsedTimerId = setInterval(function onElapsedTick() {
    if (!isPlaying) {
      stopElapsedTimer();
      return;
    }

    elapsedSeconds += 1;
    timerElement.textContent = formatElapsedTime(elapsedSeconds);
  }, 1000);
}

function updateGameStatus(message) {
  gameStatusElement.textContent = message;
}

function updateStartButton() {
  startBtn.disabled = isPlaying || isGameOver;
}

function startGame() {
  if (isPlaying || isGameOver || fallTimerId !== null || elapsedTimerId !== null) {
    return;
  }

  if (!currentPiece) {
    currentPiece = createRandomPiece();
  }

  if (!canSpawn(currentPiece, board)) {
    endGame(currentPiece);
    renderBoard();
    return;
  }

  isPlaying = true;
  updateGameStatus("");
  updateStartButton();
  startFallTimer();
  startElapsedTimer();
  renderBoard();
}

function restartGame() {
  stopFallTimer();
  stopElapsedTimer();
  isPlaying = false;
  isGameOver = false;
  isDropInProgress = false;

  initBoard();
  resetScore();
  resetElapsedTimer();
  currentPiece = createRandomPiece();

  if (!canSpawn(currentPiece, board)) {
    endGame(currentPiece);
    renderBoard();
    return;
  }

  isPlaying = true;
  renderBoard();
  updateGameStatus("");
  updateStartButton();
  startFallTimer();
  startElapsedTimer();
}

function prepareInitialState() {
  stopFallTimer();
  stopElapsedTimer();
  isPlaying = false;
  isGameOver = false;
  isDropInProgress = false;

  initBoard();
  resetScore();
  resetElapsedTimer();
  currentPiece = createRandomPiece();
  renderBoard();
  updateGameStatus("");
  updateStartButton();
}

startBtn.addEventListener("click", startGame);

restartBtn.addEventListener("click", restartGame);

document.getElementById("move-left-btn").addEventListener("click", function () {
  moveCurrentPiece(-1, 0);
});

document.getElementById("move-right-btn").addEventListener("click", function () {
  moveCurrentPiece(1, 0);
});

document.getElementById("soft-drop-btn").addEventListener("click", softDrop);

document.getElementById("rotate-btn").addEventListener("click", rotateCurrentPiece);

document.getElementById("hard-drop-btn").addEventListener("click", hardDrop);

function bindKeyboardControls() {
  if (keyboardControlsBound) {
    return;
  }

  document.addEventListener("keydown", handleKeyDown);
  keyboardControlsBound = true;
}

initBoardDOM();
prepareInitialState();
bindKeyboardControls();
