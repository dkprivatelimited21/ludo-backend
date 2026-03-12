/**
 * Room Manager
 * Handles room creation, player management, and reconnection
 */

const { v4: uuidv4 } = require('uuid');
const { initGame, moveToken, getValidMoves, nextTurn } = require('./gameLogic');

const COLORS = ['red', 'blue', 'green', 'yellow'];
const MAX_PLAYERS = 4;
const MIN_PLAYERS = 2;
const RECONNECT_TIMEOUT = 30000; // 30 seconds

// In-memory store: roomId -> roomData
const rooms = new Map();

function createRoom(hostSocketId, hostName) {
  const roomId = uuidv4().substring(0, 8).toUpperCase();
  const player = {
    id: hostSocketId,
    name: hostName,
    color: COLORS[0],
    isHost: true,
    connected: true,
    joinTime: Date.now(),
  };

  const room = {
    id: roomId,
    players: [player],
    usedColors: new Set([COLORS[0]]),
    gameState: null,
    chat: [],
    createdAt: Date.now(),
    disconnectTimers: {},
  };

  rooms.set(roomId, room);
  return { roomId, player };
}

function joinRoom(roomId, socketId, playerName) {
  const room = rooms.get(roomId);
  if (!room) return { error: 'Room not found' };
  if (room.players.length >= MAX_PLAYERS) return { error: 'Room is full' };
  if (room.gameState && room.gameState.started) return { error: 'Game already in progress' };

  // Check if name is already taken (case-insensitive)
  const nameTaken = room.players.some(
    p => p.name.toLowerCase() === playerName.toLowerCase() && p.connected
  );
  if (nameTaken) return { error: 'Name already taken in this room' };

  // Assign unused color
  const availableColor = COLORS.find(c => !room.usedColors.has(c));
  if (!availableColor) return { error: 'No colors available' };

  const player = {
    id: socketId,
    name: playerName,
    color: availableColor,
    isHost: false,
    connected: true,
    joinTime: Date.now(),
  };

  room.players.push(player);
  room.usedColors.add(availableColor);

  // Auto-start if 4 players
  if (room.players.length === MAX_PLAYERS) {
    room.gameState = initGame(room.players);
  }

  return { player, room };
}

function reconnectPlayer(roomId, socketId, playerName) {
  const room = rooms.get(roomId);
  if (!room) return { error: 'Room not found' };

  const player = room.players.find(
    p => p.name.toLowerCase() === playerName.toLowerCase() && !p.connected
  );

  if (!player) return { error: 'No disconnected player with that name' };

  // Cancel disconnect timer
  if (room.disconnectTimers[player.id]) {
    clearTimeout(room.disconnectTimers[player.id]);
    delete room.disconnectTimers[player.id];
  }

  // Update socket ID
  const oldId = player.id;
  player.id = socketId;
  player.connected = true;

  // Update in gameState if needed
  if (room.gameState) {
    const gp = room.gameState.players.find(p => p.id === oldId);
    if (gp) gp.id = socketId;
  }

  return { player, room, reconnected: true };
}

function handleDisconnect(socketId, io) {
  for (const [roomId, room] of rooms) {
    const player = room.players.find(p => p.id === socketId);
    if (!player) continue;

    player.connected = false;

    // Set timer to remove player from room
    room.disconnectTimers[socketId] = setTimeout(() => {
      removePlayer(roomId, socketId, io);
    }, RECONNECT_TIMEOUT);

    // If it's their turn, auto-advance (after a short delay)
    if (room.gameState && room.gameState.currentColor === player.color) {
      setTimeout(() => {
        const r = rooms.get(roomId);
        if (r && r.gameState && r.gameState.currentColor === player.color) {
          r.gameState = nextTurn(r.gameState);
          io.to(roomId).emit('gameState', r.gameState);
          io.to(roomId).emit('turnChanged', { color: r.gameState.currentColor });
        }
      }, 5000);
    }

    io.to(roomId).emit('playerDisconnected', {
      name: player.name,
      color: player.color,
      reconnectWindow: RECONNECT_TIMEOUT / 1000,
    });
    break;
  }
}

function removePlayer(roomId, socketId, io) {
  const room = rooms.get(roomId);
  if (!room) return;

  const idx = room.players.findIndex(p => p.id === socketId);
  if (idx === -1) return;

  const [removed] = room.players.splice(idx, 1);
  room.usedColors.delete(removed.color);

  if (room.players.length === 0) {
    rooms.delete(roomId);
    return;
  }

  // Reassign host if needed
  if (removed.isHost && room.players.length > 0) {
    room.players[0].isHost = true;
    io.to(roomId).emit('hostChanged', { name: room.players[0].name });
  }

  io.to(roomId).emit('playerLeft', { name: removed.name, color: removed.color });
}

function startGame(roomId, socketId) {
  const room = rooms.get(roomId);
  if (!room) return { error: 'Room not found' };

  const player = room.players.find(p => p.id === socketId);
  if (!player || !player.isHost) return { error: 'Only the host can start the game' };
  if (room.players.length < MIN_PLAYERS) return { error: `Need at least ${MIN_PLAYERS} players` };
  if (room.gameState && room.gameState.started) return { error: 'Game already started' };

  room.gameState = initGame(room.players);
  return { gameState: room.gameState };
}

function rollDice(roomId, socketId) {
  const room = rooms.get(roomId);
  if (!room || !room.gameState) return { error: 'No active game' };

  const gs = room.gameState;
  const player = room.players.find(p => p.id === socketId);
  if (!player) return { error: 'Player not found' };
  if (player.color !== gs.currentColor) return { error: 'Not your turn' };
  if (gs.diceRolled) return { error: 'Already rolled' };

  const dice = Math.floor(Math.random() * 6) + 1;
  gs.dice = dice;
  gs.diceRolled = true;

  const validMoves = getValidMoves(gs);

  // If no valid moves, advance turn (unless rolled 6 with no tokens to bring out)
  if (validMoves.length === 0) {
    room.gameState = nextTurn(gs);
    return { dice, validMoves: [], autoAdvanced: true, gameState: room.gameState };
  }

  return { dice, validMoves, gameState: gs };
}

function makeMove(roomId, socketId, tokenId) {
  const room = rooms.get(roomId);
  if (!room || !room.gameState) return { error: 'No active game' };

  const gs = room.gameState;
  const player = room.players.find(p => p.id === socketId);
  if (!player) return { error: 'Player not found' };
  if (player.color !== gs.currentColor) return { error: 'Not your turn' };
  if (!gs.diceRolled) return { error: 'Roll the dice first' };

  const validMoves = getValidMoves(gs);
  if (!validMoves.includes(tokenId)) return { error: 'Invalid move' };

  const result = moveToken(gs, player.color, tokenId, gs.dice);
  gs.tokens = result.tokens;
  gs.moveCount = result.moveCount;

  if (result.winner) {
    gs.phase = 'finished';
    gs.winner = result.winner;
    gs.endTime = Date.now();
    room.gameState = gs;
    return { gameState: gs, winner: result.winner };
  }

  // Extra turn on 6, capture, or home
  if (result.extraTurn) {
    gs.diceRolled = false;
    gs.dice = null;
    room.gameState = gs;
  } else {
    room.gameState = nextTurn(gs);
  }

  return { gameState: room.gameState, captured: result.captured, extraTurn: result.extraTurn };
}

function addChat(roomId, socketId, message) {
  const room = rooms.get(roomId);
  if (!room) return { error: 'Room not found' };

  const player = room.players.find(p => p.id === socketId);
  if (!player) return { error: 'Player not found' };

  const chat = {
    id: uuidv4(),
    name: player.name,
    color: player.color,
    message: message.substring(0, 120),
    time: Date.now(),
  };

  room.chat.push(chat);
  if (room.chat.length > 100) room.chat.shift();

  return { chat };
}

function getRoom(roomId) {
  return rooms.get(roomId);
}

function resetGame(roomId) {
  const room = rooms.get(roomId);
  if (!room) return { error: 'Room not found' };
  room.gameState = null;
  return { room };
}

module.exports = {
  createRoom,
  joinRoom,
  reconnectPlayer,
  handleDisconnect,
  startGame,
  rollDice,
  makeMove,
  addChat,
  getRoom,
  resetGame,
};
