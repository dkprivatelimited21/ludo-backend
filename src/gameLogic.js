/**
 * Ludo Game Logic
 * Handles all game state, rules, and token movement
 */

// Safe squares on the main path (0-indexed, 0=start of red path)
// These are the colored safe squares on a standard Ludo board
const SAFE_SQUARES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

// Each color's starting position on the main track (0-based)
const COLOR_START = { red: 0, blue: 13, green: 26, yellow: 39 };

// Each color's home column entry point on the main track
const COLOR_HOME_ENTRY = { red: 51, blue: 12, green: 25, yellow: 38 };

// Total squares on the main track
const TRACK_LENGTH = 52;

// Home column length (squares before the final home)
const HOME_COLUMN_LENGTH = 6;

/**
 * Create initial token positions for a color
 */
function createTokens(color) {
  return [0, 1, 2, 3].map(i => ({
    id: i,
    color,
    state: 'base',    // 'base' | 'active' | 'home'
    trackPos: -1,     // position on main track (0-51)
    homePos: -1,      // position in home column (0-5, 5=home)
    steps: 0,         // total steps taken from start
  }));
}

/**
 * Initialize a fresh game state
 */
function initGame(players) {
  const colors = players.map(p => p.color);
  const tokens = {};
  colors.forEach(color => { tokens[color] = createTokens(color); });

  return {
    started: true,
    phase: 'playing',   // 'playing' | 'finished'
    players,
    turnIndex: 0,
    currentColor: players[0].color,
    dice: null,
    diceRolled: false,
    tokens,
    winner: null,
    moveCount: {},
    startTime: Date.now(),
  };
}

/**
 * Get the main track position for a token given its steps from start
 */
function getTrackPos(color, steps) {
  // steps: how many squares the token has moved from its start square
  return (COLOR_START[color] + steps) % TRACK_LENGTH;
}

/**
 * Check if a token can be moved by a given dice roll
 */
function canMove(token, dice, gameState) {
  if (token.state === 'home') return false;

  if (token.state === 'base') {
    return dice === 6;
  }

  // Token is active — check if move is valid
  const stepsAfterMove = token.steps + dice;
  const homeEntrySteps = getStepsToHomeEntry(token.color);

  if (stepsAfterMove > homeEntrySteps + HOME_COLUMN_LENGTH) {
    return false; // Would overshoot home
  }

  return true;
}

/**
 * How many steps from start to reach home column entry
 */
function getStepsToHomeEntry(color) {
  // From COLOR_START[color] going all the way around to the home entry
  // = 51 steps (the entire board minus the start square returns to entry)
  return 51;
}

/**
 * Move a token and return the new state
 * Returns { tokens, captured, extraTurn, winner }
 */
function moveToken(gameState, color, tokenId, dice) {
  const tokens = deepClone(gameState.tokens);
  const token = tokens[color][tokenId];
  let captured = false;
  let extraTurn = dice === 6;

  if (token.state === 'base') {
    // Bring out of base
    token.state = 'active';
    token.steps = 0;
    token.trackPos = COLOR_START[color];
    token.homePos = -1;
  } else {
    // Move along track
    const newSteps = token.steps + dice;
    const homeEntrySteps = 51;

    if (newSteps > homeEntrySteps) {
      // Enter home column
      const homeColPos = newSteps - homeEntrySteps - 1;
      token.homePos = homeColPos;
      token.trackPos = -1;
      token.steps = newSteps;

      if (homeColPos === HOME_COLUMN_LENGTH - 1) {
        token.state = 'home';
        extraTurn = true; // Extra turn on reaching home
      }
    } else {
      // Still on main track
      token.steps = newSteps;
      token.trackPos = getTrackPos(color, newSteps);
      token.homePos = -1;

      // Check for captures
      const landedPos = token.trackPos;
      if (!SAFE_SQUARES.has(landedPos)) {
        Object.keys(tokens).forEach(otherColor => {
          if (otherColor === color) return;
          tokens[otherColor].forEach(otherToken => {
            if (otherToken.state === 'active' && otherToken.trackPos === landedPos) {
              // Capture!
              otherToken.state = 'base';
              otherToken.steps = 0;
              otherToken.trackPos = -1;
              otherToken.homePos = -1;
              captured = true;
              extraTurn = true; // Extra turn on capture
            }
          });
        });
      }
    }
  }

  // Check for win
  const winner = tokens[color].every(t => t.state === 'home') ? color : null;

  // Update move count
  const moveCount = { ...gameState.moveCount };
  moveCount[color] = (moveCount[color] || 0) + 1;

  return { tokens, captured, extraTurn, winner, moveCount };
}

/**
 * Get valid token moves for the current player
 */
function getValidMoves(gameState) {
  const { currentColor, dice, tokens } = gameState;
  if (!dice || !currentColor) return [];

  const validMoves = [];
  tokens[currentColor].forEach(token => {
    if (canMove(token, dice, gameState)) {
      validMoves.push(token.id);
    }
  });
  return validMoves;
}

/**
 * Advance to next player's turn
 */
function nextTurn(gameState) {
  const state = deepClone(gameState);
  const playerCount = state.players.length;
  state.turnIndex = (state.turnIndex + 1) % playerCount;
  state.currentColor = state.players[state.turnIndex].color;
  state.dice = null;
  state.diceRolled = false;
  return state;
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

module.exports = {
  initGame,
  moveToken,
  getValidMoves,
  nextTurn,
  canMove,
  SAFE_SQUARES,
  COLOR_START,
  COLOR_HOME_ENTRY,
  TRACK_LENGTH,
  HOME_COLUMN_LENGTH,
};
