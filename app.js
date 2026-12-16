// Hula Doodle - step 3: Free draw and Challenge mode.

// ---------- Grab the things on the page ----------
const pad = document.getElementById("pad");
const ctx = pad.getContext("2d");
const tiny = document.getElementById("tiny");
const tinyCtx = tiny.getContext("2d", { willReadFrequently: true }); // we read its pixels often
const headline = document.getElementById("headline");
const bars = document.getElementById("bars");
const undoButton = document.getElementById("undo");
const clearButton = document.getElementById("clear");

// New in step 3
const modeFreeButton = document.getElementById("modeFree");
const modeChallengeButton = document.getElementById("modeChallenge");
const skipButton = document.getElementById("skip");
const playAgainButton = document.getElementById("playAgain");
const stage = document.getElementById("stage");               // the pad, guesses and challenge strip
const challengeBox = document.getElementById("challengeBox"); // the strip with the word and timer
const targetEl = document.getElementById("target");
const roundInfo = document.getElementById("roundInfo");
const streakEl = document.getElementById("streak");
const timerBar = document.getElementById("timer");
const timerFill = document.getElementById("timerFill");
const timerText = document.getElementById("timerText");
const resultsBox = document.getElementById("resultsBox");     // the screen after round 5
const gallery = document.getElementById("gallery");

// ---------- Our data ----------
// strokes is a list of lines. Each line is a list of [x, y] points (0 to 800).
const strokes = [];
let currentStroke = null;     // the line being drawn right now (null when the pointer is up)

let model = null;             // the neural network, once it has loaded
let labels = [];              // the 20 names, once they have loaded
let loadFailed = false;       // true if loading went wrong (so we keep the error message visible)

let mode = "free";            // "free" or "challenge"
let challenge = null;         // everything about the current Challenge game (null in free mode)

// ---------- Settings ----------
const LINE_WIDTH = 14;
const LINE_COLOR = "#2B1416";
const BACKGROUND = "#FFFBF3";

// These numbers must match how the network was trained. Do not change them.
const TINY_SIZE = 28;         // the network sees a 28 x 28 picture
const BOX_SIZE = 304;         // the drawing is centered in a box of 304 x 304 units
const MAX_DRAWING = 255;      // the larger side of the drawing is scaled to 255 units
const TINY_LINE_WIDTH = 16;   // line width, in box units

const GUESS_EVERY_MS = 90;    // guess at most once every 90 milliseconds
const MIN_POINTS = 5;         // do not guess with fewer points than this

// Challenge rules. Change these to make the game easier or harder.
const TOTAL_ROUNDS = 5;       // how many words in one game
const ROUND_SECONDS = 20;     // time for each word
const WIN_CONFIDENCE = 0.6;   // the top guess needs at least 60%...
const WIN_STREAK = 3;         // ...three guesses in a row
const MIN_LINE_LENGTH = 800;  // total line length in canvas units, so a tiny mark cannot win
const RESULT_PAUSE_MS = 2200; // how long we show "Got it!" before the next round
const THUMB_SIZE = 200;       // size of the small pictures on the results screen

// ---------- Drawing on the big pad ----------

function redraw() {
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, pad.width, pad.height);

  ctx.strokeStyle = LINE_COLOR;
  ctx.fillStyle = LINE_COLOR;
  ctx.lineWidth = LINE_WIDTH;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (const stroke of strokes) {
    if (stroke.length === 1) {
      const [x, y] = stroke[0];
      ctx.beginPath();
      ctx.arc(x, y, LINE_WIDTH / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(stroke[0][0], stroke[0][1]);
      for (let i = 1; i < stroke.length; i++) {
        ctx.lineTo(stroke[i][0], stroke[i][1]);
      }
      ctx.stroke();
    }
  }
}

// Turn a pointer position on the screen into canvas units (0 to 800).
function getPoint(event) {
  const box = pad.getBoundingClientRect();
  const x = (event.clientX - box.left) * (pad.width / box.width);
  const y = (event.clientY - box.top) * (pad.height / box.height);
  return [x, y];
}

// ---------- Preparing the picture for the network ----------

function countPoints() {
  let total = 0;
  for (const stroke of strokes) total += stroke.length;
  return total;
}

// The total length of all the lines, in canvas units (0 to 800).
function totalLineLength() {
  let total = 0;
  for (const stroke of strokes) {
    for (let i = 1; i < stroke.length; i++) {
      total += Math.hypot(stroke[i][0] - stroke[i - 1][0], stroke[i][1] - stroke[i - 1][1]);
    }
  }
  return total;
}

// Fill the tiny canvas with black.
function clearTiny() {
  tinyCtx.setTransform(1, 0, 0, 1, 0, 0);   // reset, so we fill real pixels
  tinyCtx.fillStyle = "black";
  tinyCtx.fillRect(0, 0, TINY_SIZE, TINY_SIZE);
}

// Make the 28 x 28 picture exactly like the training data.
// Returns a Float32Array with 784 numbers between 0 and 1.
function makeTinyPicture() {
  // 1. Find the box that holds all the points.
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const stroke of strokes) {
    for (const [x, y] of stroke) {
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  const width = right - left;
  const height = bottom - top;

  // 2. Scale so the larger side becomes 255 units.
  //    (Math.max with 1 stops us dividing by zero if every point is the same spot.)
  const larger = Math.max(width, height, 1);
  const scale = MAX_DRAWING / larger;

  // 3. Center the scaled drawing in the 304 x 304 box.
  const offsetX = (BOX_SIZE - width * scale) / 2;
  const offsetY = (BOX_SIZE - height * scale) / 2;

  // 4. Fill the tiny canvas with black, then shrink our drawing units (304) to pixels (28).
  clearTiny();
  tinyCtx.setTransform(TINY_SIZE / BOX_SIZE, 0, 0, TINY_SIZE / BOX_SIZE, 0, 0);

  // 5. Draw all the lines in white.
  tinyCtx.strokeStyle = "white";
  tinyCtx.fillStyle = "white";
  tinyCtx.lineWidth = TINY_LINE_WIDTH;
  tinyCtx.lineCap = "round";
  tinyCtx.lineJoin = "round";

  for (const stroke of strokes) {
    // Move each point into the box
    const points = stroke.map(([x, y]) => [
      (x - left) * scale + offsetX,
      (y - top) * scale + offsetY,
    ]);

    if (points.length === 1) {
      tinyCtx.beginPath();
      tinyCtx.arc(points[0][0], points[0][1], TINY_LINE_WIDTH / 2, 0, Math.PI * 2);
      tinyCtx.fill();
    } else {
      tinyCtx.beginPath();
      tinyCtx.moveTo(points[0][0], points[0][1]);
      for (let i = 1; i < points.length; i++) {
        tinyCtx.lineTo(points[i][0], points[i][1]);
      }
      tinyCtx.stroke();
    }
  }

  // 6. Read the pixels. Each pixel is 4 numbers (red, green, blue, alpha).
  //    The picture is black and white, so we keep only red, divided by 255.
  const pixels = tinyCtx.getImageData(0, 0, TINY_SIZE, TINY_SIZE).data;
  const picture = new Float32Array(TINY_SIZE * TINY_SIZE);
  for (let i = 0; i < picture.length; i++) {
    picture[i] = pixels[i * 4] / 255;
  }
  return picture;
}

// ---------- Showing results ----------

// Some names may use underscores. Show them as spaces.
function prettyName(label) {
  return String(label).replace(/_/g, " ");
}

// The text shown in the headline before there is a guess.
function idleText() {
  if (!model) return "Loading the brain...";
  return mode === "challenge" ? "Start drawing" : "Draw anything";
}

// Go back to the starting look (unless an error message is showing).
function showIdle() {
  bars.replaceChildren();
  clearTiny();
  if (!loadFailed) {
    headline.textContent = idleText();
  }
}

// ---------- Guessing ----------

function guess() {
  if (model === null) return;               // the network is not ready yet

  // In Challenge mode, only guess while a round is running.
  if (mode === "challenge" && !(challenge && challenge.roundActive)) return;

  if (countPoints() < MIN_POINTS) {
    if (mode === "challenge") {
      challenge.streak = 0;                 // nothing to judge, so the streak starts over
      renderStreak();
    }
    showIdle();                             // too little to guess from
    return;
  }

  const picture = makeTinyPicture();

  // tf.tidy cleans up the temporary tensors so the browser's memory does not fill up.
  const output = tf.tidy(() => {
    const input = tf.tensor4d(picture, [1, TINY_SIZE, TINY_SIZE, 1]);
    return model.predict(input);
  });
  const scores = Array.from(output.dataSync());
  output.dispose();                         // free the output tensor too

  // Sort the numbers 0..19 so the highest score comes first.
  const order = scores.map((score, index) => index);
  order.sort((a, b) => scores[b] - scores[a]);

  headline.textContent = "I guess: " + prettyName(labels[order[0]]);

  bars.replaceChildren();
  for (const index of order.slice(0, 3)) {
    const percent = Math.round(scores[index] * 100);
    const item = document.createElement("li");
    item.textContent = prettyName(labels[index]) + " " + percent + "%";
    item.style.setProperty("--pct", percent + "%");   // the CSS uses this to fill a gold bar
    bars.appendChild(item);
  }

  if (mode === "challenge") {
    checkWin(order[0], scores[order[0]]);
  }
}

// Call guess() at most once every 90 ms, even if we are asked many times.
let lastGuessTime = 0;
let guessTimer = null;

function scheduleGuess() {
  if (guessTimer !== null) return;          // a guess is already waiting its turn

  const wait = Math.max(0, GUESS_EVERY_MS - (performance.now() - lastGuessTime));
  guessTimer = setTimeout(() => {
    guessTimer = null;
    lastGuessTime = performance.now();
    guess();
  }, wait);
}

// ---------- Challenge mode ----------

// Can the player draw right now?
function isDrawingAllowed() {
  if (mode === "free") return true;
  return challenge !== null && challenge.roundActive;
}

// Pick the words for one game: different random words, in random order.
function pickWords() {
  const pool = labels.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];     // swap
  }
  return pool.slice(0, TOTAL_ROUNDS);
}

// Show the streak as dots, like ●●○
function renderStreak() {
  const count = challenge ? challenge.streak : 0;
  streakEl.textContent = "●".repeat(count) + "○".repeat(WIN_STREAK - count);
  streakEl.setAttribute("aria-label", "Correct guesses in a row: " + count + " of " + WIN_STREAK);
}

// Called after every guess in Challenge mode.
function checkWin(topIndex, topScore) {
  const rightWord = labels[topIndex] === challenge.target;
  const sureEnough = topScore >= WIN_CONFIDENCE;
  const bigEnough = totalLineLength() >= MIN_LINE_LENGTH;   // a tiny mark can never win

  if (rightWord && sureEnough && bigEnough) {
    challenge.streak++;
  } else {
    challenge.streak = 0;
  }
  renderStreak();

  if (challenge.streak >= WIN_STREAK) {
    endRound("won");
  }
}

// A small picture of the pad, for the results screen.
// (This is only for showing to the player. The network never sees it.)
function takeSnapshot() {
  const small = document.createElement("canvas");
  small.width = THUMB_SIZE;
  small.height = THUMB_SIZE;
  const smallCtx = small.getContext("2d");
  smallCtx.fillStyle = BACKGROUND;
  smallCtx.fillRect(0, 0, THUMB_SIZE, THUMB_SIZE);
  smallCtx.drawImage(pad, 0, 0, THUMB_SIZE, THUMB_SIZE);
  return small.toDataURL("image/png");
}

// ----- the timer -----

function startTimer() {
  challenge.endTime = performance.now() + ROUND_SECONDS * 1000;
  updateTimer();
  challenge.timerId = setInterval(updateTimer, 100);
}

function updateTimer() {
  const left = Math.max(0, challenge.endTime - performance.now());   // milliseconds left
  const seconds = Math.ceil(left / 1000);

  timerFill.style.width = (left / (ROUND_SECONDS * 1000)) * 100 + "%";
  timerText.textContent = seconds + " s";
  timerBar.setAttribute("aria-valuenow", seconds);
  timerBar.classList.toggle("low", left <= 5000);                    // turns red in the last 5 seconds

  if (left <= 0) {
    endRound("time");
  }
}

// ----- rounds -----

function nextRound() {
  challenge.round++;
  challenge.target = challenge.words[challenge.round - 1];
  challenge.streak = 0;
  challenge.roundActive = true;

  strokes.length = 0;                       // a fresh pad
  currentStroke = null;
  redraw();
  showIdle();

  targetEl.textContent = "Draw: " + prettyName(challenge.target);
  roundInfo.textContent = "Round " + challenge.round + " of " + challenge.words.length;
  renderStreak();
  skipButton.disabled = false;
  startTimer();
}

// result is "won", "time" or "skipped"
function endRound(result) {
  if (!challenge || !challenge.roundActive) return;

  challenge.roundActive = false;
  clearInterval(challenge.timerId);
  challenge.timerId = null;
  clearTimeout(guessTimer);                 // forget any guess that was waiting
  guessTimer = null;
  currentStroke = null;                     // stop any line still being drawn
  skipButton.disabled = true;

  const won = result === "won";
  challenge.picks.push({
    word: challenge.target,
    won: won,
    picture: takeSnapshot(),
  });

  if (won) {
    headline.textContent = "Got it: " + prettyName(challenge.target);
  } else {
    headline.textContent = result === "time" ? "Time’s up!" : "Skipped";
    targetEl.textContent = "It was: " + prettyName(challenge.target);
  }

  // Wait a moment, then go on.
  challenge.pauseId = setTimeout(() => {
    challenge.pauseId = null;
    if (challenge.round < challenge.words.length) {
      nextRound();
    } else {
      showResults();
    }
  }, RESULT_PAUSE_MS);
}

function showResults() {
  const score = challenge.picks.filter((pick) => pick.won).length;
  headline.textContent = "Score: " + score + " / " + challenge.picks.length;

  gallery.replaceChildren();
  for (const pick of challenge.picks) {
    const item = document.createElement("li");
    item.className = pick.won ? "won" : "missed";

    const picture = document.createElement("img");
    picture.src = pick.picture;
    picture.alt = "Your drawing for " + prettyName(pick.word);

    const caption = document.createElement("span");
    caption.textContent = (pick.won ? "✓ " : "✗ ") + prettyName(pick.word);

    item.append(picture, caption);
    gallery.appendChild(item);
  }

  showScreen("results");
}

// ----- switching between screens and modes -----

// "play" shows the pad. "results" shows the score screen.
function showScreen(name) {
  const showingResults = name === "results";
  stage.hidden = showingResults;
  resultsBox.hidden = !showingResults;
  challengeBox.hidden = mode !== "challenge";
  skipButton.hidden = mode !== "challenge";
}

function updateModeButtons() {
  modeFreeButton.setAttribute("aria-pressed", mode === "free");
  modeChallengeButton.setAttribute("aria-pressed", mode === "challenge");
}

// Stop every timer, so nothing from an old game can leak into the next one.
function stopEverything() {
  if (challenge) {
    challenge.roundActive = false;
    clearInterval(challenge.timerId);
    clearTimeout(challenge.pauseId);
  }
  clearTimeout(guessTimer);
  guessTimer = null;
}

function startFreeDraw() {
  stopEverything();
  mode = "free";
  challenge = null;

  strokes.length = 0;
  currentStroke = null;
  redraw();

  updateModeButtons();
  showScreen("play");
  showIdle();
}

function startChallenge() {
  if (model === null) return;               // the button is disabled until the model is ready
  stopEverything();
  mode = "challenge";
  challenge = {
    words: pickWords(),     // the words for this game
    picks: [],              // one entry per finished round: { word, won, picture }
    round: 0,
    target: "",
    streak: 0,
    roundActive: false,
    endTime: 0,
    timerId: null,
    pauseId: null,
  };

  updateModeButtons();
  showScreen("play");
  nextRound();
}

// ---------- Pointer events (mouse, finger and pen) ----------

pad.addEventListener("pointerdown", (event) => {
  if (!isDrawingAllowed()) return;          // no drawing between rounds
  pad.setPointerCapture(event.pointerId);
  currentStroke = [getPoint(event)];
  strokes.push(currentStroke);
  redraw();
  scheduleGuess();
});

pad.addEventListener("pointermove", (event) => {
  if (currentStroke === null) return;
  currentStroke.push(getPoint(event));
  redraw();
  scheduleGuess();
});

function endStroke() {
  if (currentStroke === null) return;
  currentStroke = null;
  scheduleGuess();                          // one last guess with the finished line
}
pad.addEventListener("pointerup", endStroke);
pad.addEventListener("pointercancel", endStroke);

// ---------- Buttons ----------

undoButton.addEventListener("click", () => {
  if (!isDrawingAllowed()) return;
  strokes.pop();
  redraw();
  scheduleGuess();                          // guess() shows the idle look if little is left
});

clearButton.addEventListener("click", () => {
  if (!isDrawingAllowed()) return;
  strokes.length = 0;
  redraw();
  scheduleGuess();
});

skipButton.addEventListener("click", () => endRound("skipped"));   // a skipped word scores no point
modeFreeButton.addEventListener("click", startFreeDraw);
modeChallengeButton.addEventListener("click", startChallenge);
playAgainButton.addEventListener("click", startChallenge);

// ---------- Loading the model and the names ----------

async function loadEverything() {
  headline.textContent = "Loading the brain...";

  try {
    if (typeof tf === "undefined") {
      throw new Error("TensorFlow.js did not load. Check your internet connection.");
    }

    model = await tf.loadLayersModel("model/model.json");

    const response = await fetch("model/labels.json");
    if (!response.ok) {
      throw new Error("Could not read model/labels.json (status " + response.status + ").");
    }
    labels = await response.json();

    // Safety check: one name for every score the network gives.
    const outputSize = model.outputs[0].shape[1];
    if (!Array.isArray(labels) || labels.length !== outputSize) {
      throw new Error("labels.json has " + (labels.length) + " names, but the model gives " + outputSize + " scores.");
    }

    modeChallengeButton.disabled = false;   // Challenge needs the model, so it unlocks now
    headline.textContent = "Draw anything";
    guess();                                // in case the person started drawing while we loaded
  } catch (error) {
    console.error(error);
    model = null;
    loadFailed = true;
    headline.textContent =
      "Could not load the model. Open the page from a local web server and check the model folder.";
  }
}

// ---------- Start ----------
redraw();
clearTiny();
loadEverything();