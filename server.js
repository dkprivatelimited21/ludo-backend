/**
 * Ludo Multiplayer Server
 * Express + Socket.io real-time game server
 */

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const cors = require('cors');
const {
  createRoom, joinRoom, reconnectPlayer, handleDisconnect,
  startGame, rollDice, makeMove, addChat, getRoom, resetGame,
} = require('./src/roomManager');

const app = express();
const server = http.createServer(app);

// ─── CORS CONFIGURATION ────────────────────────────────────────────────────
// Allows your Vercel frontend + local development
const ALLOWED_ORIGINS = [
  'https://play-ludo-online.vercel.app',
  'http://localhost:3000',
  'http://localhost:5173',
];

app.use(cors({
  origin: ALLOWED_ORIGINS,
  methods: ['GET', 'POST'],
  credentials: false,
}));

const io = new Server(server, {
  cors: {
    origin: ALLOWED_ORIGINS,
    methods: ['GET', 'POST'],
    credentials: false,
  },
  pingTimeout: 60000,
});

app.use(express.json());

// ─── HEALTH / KEEP-ALIVE ENDPOINT ─────────────────────────────────────────
app.get('/ping', (req, res) => res.json({ status: 'ok', time: Date.now() }));
app.get('/', (req, res) => res.json({ status: '🎲 Ludo server is running' }));

// Anti-spam: track last message time per socket
const lastMessageTime = new Map();

io.on('connection', (socket) => {
  console.log(`[+] Socket connected: ${socket.id}`);

  // ─── CREATE ROOM ───────────────────────────────────────────────────────────
  socket.on('createRoom', ({ playerName }, callback) => {
    if (!playerName || playerName.trim().length < 1) {
      return callback({ error: 'Name required' });
    }
    const { roomId, player } = createRoom(socket.id, playerName.trim().substring(0, 20));
    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.playerName = player.name;
    console.log(`[ROOM] Created: ${roomId} by ${player.name}`);
    callback({ roomId, player, players: [player] });
  });

  // ─── JOIN ROOM ─────────────────────────────────────────────────────────────
  socket.on('joinRoom', ({ roomId, playerName }, callback) => {
    if (!roomId || !playerName) return callback({ error: 'Room ID and name required' });

    const room = getRoom(roomId);
    if (!room) return callback({ error: 'Room not found' });

    // Check if this could be a reconnect
    const disconnectedPlayer = room.players.find(
      p => p.name.toLowerCase() === playerName.trim().toLowerCase() && !p.connected
    );

    let result;
    if (disconnectedPlayer) {
      result = reconnectPlayer(roomId, socket.id, playerName.trim());
      if (!result.error) {
        socket.join(roomId);
        socket.data.roomId = roomId;
        socket.data.playerName = result.player.name;
        io.to(roomId).emit('playerReconnected', { name: result.player.name, color: result.player.color });
        callback({
          roomId, player: result.player,
          players: result.room.players,
          gameState: result.room.gameState,
          chat: result.room.chat,
          reconnected: true,
        });
        return;
      }
    }

    result = joinRoom(roomId, socket.id, playerName.trim().substring(0, 20));
    if (result.error) return callback({ error: result.error });

    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.playerName = result.player.name;

    // Notify existing players
    socket.to(roomId).emit('playerJoined', {
      player: result.player,
      players: result.room.players,
    });

    callback({
      roomId,
      player: result.player,
      players: result.room.players,
      gameState: result.room.gameState,
      chat: result.room.chat,
    });

    // Auto-start if 4 players
    if (result.room.gameState) {
      io.to(roomId).emit('gameStarted', { gameState: result.room.gameState });
    }

    console.log(`[ROOM] ${playerName} joined ${roomId}`);
  });

  // ─── START GAME ────────────────────────────────────────────────────────────
  socket.on('startGame', (_, callback) => {
    const roomId = socket.data.roomId;
    const result = startGame(roomId, socket.id);
    if (result.error) return callback({ error: result.error });
    io.to(roomId).emit('gameStarted', { gameState: result.gameState });
    callback({ success: true });
    console.log(`[GAME] Started in room ${roomId}`);
  });

  // ─── ROLL DICE ─────────────────────────────────────────────────────────────
  socket.on('rollDice', (_, callback) => {
    const roomId = socket.data.roomId;
    const result = rollDice(roomId, socket.id);
    if (result.error) return callback({ error: result.error });

    io.to(roomId).emit('diceRolled', {
      dice: result.dice,
      color: result.gameState.currentColor,
      validMoves: result.validMoves,
      autoAdvanced: result.autoAdvanced,
      gameState: result.gameState,
    });

    callback({ success: true });
  });

  // ─── MAKE MOVE ─────────────────────────────────────────────────────────────
  socket.on('makeMove', ({ tokenId }, callback) => {
    const roomId = socket.data.roomId;
    const result = makeMove(roomId, socket.id, tokenId);
    if (result.error) return callback({ error: result.error });

    io.to(roomId).emit('moveMade', {
      gameState: result.gameState,
      captured: result.captured,
      extraTurn: result.extraTurn,
      winner: result.winner,
    });

    if (result.winner) {
      const room = getRoom(roomId);
      const winnerPlayer = room?.players.find(p => p.color === result.winner);
      io.to(roomId).emit('gameOver', {
        winner: result.winner,
        winnerName: winnerPlayer?.name || result.winner,
        gameState: result.gameState,
        stats: buildStats(result.gameState, room),
      });
    }

    callback({ success: true });
  });

  // ─── CHAT ──────────────────────────────────────────────────────────────────
  socket.on('chat', ({ message }, callback) => {
    if (!message || message.trim().length === 0) return callback({ error: 'Empty message' });

    // Anti-spam: 2 second cooldown
    const now = Date.now();
    const last = lastMessageTime.get(socket.id) || 0;
    if (now - last < 2000) return callback({ error: 'Too fast! Wait a moment.' });
    lastMessageTime.set(socket.id, now);

    const roomId = socket.data.roomId;
    const result = addChat(roomId, socket.id, message.trim());
    if (result.error) return callback({ error: result.error });

    io.to(roomId).emit('chatMessage', result.chat);
    callback({ success: true });
  });

  // ─── PLAY AGAIN ────────────────────────────────────────────────────────────
  socket.on('playAgain', (_, callback) => {
    const roomId = socket.data.roomId;
    const room = getRoom(roomId);
    if (!room) return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player?.isHost) return callback({ error: 'Only host can restart' });

    resetGame(roomId);
    io.to(roomId).emit('gameReset', { players: room.players });
    callback({ success: true });
  });

  // ─── DISCONNECT ────────────────────────────────────────────────────────────
  socket.on('disconnect', () => {
    console.log(`[-] Socket disconnected: ${socket.id}`);
    lastMessageTime.delete(socket.id);
    handleDisconnect(socket.id, io);
  });
});

function buildStats(gameState, room) {
  if (!gameState || !room) return {};
  const duration = gameState.endTime
    ? Math.round((gameState.endTime - gameState.startTime) / 1000)
    : 0;
  const minutes = Math.floor(duration / 60);
  const seconds = duration % 60;
  return {
    duration: `${minutes}m ${seconds}s`,
    moveCounts: gameState.moveCount || {},
    playerNames: Object.fromEntries(room.players.map(p => [p.color, p.name])),
  };
}

// ─── KEEP-ALIVE SELF-PING ──────────────────────────────────────────────────
// Prevents Render free tier from sleeping during active sessions (pings every 14 min)
if (process.env.RENDER_EXTERNAL_URL) {
  const keepAliveUrl = `${process.env.RENDER_EXTERNAL_URL}/ping`;
  setInterval(() => {
    fetch(keepAliveUrl)
      .then(() => console.log('[ping] keep-alive ok'))
      .catch(err => console.warn('[ping] keep-alive failed:', err.message));
  }, 14 * 60 * 1000);
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n🎲 Ludo Multiplayer Server running on http://localhost:${PORT}`);
  console.log(`   Allowed origins: ${ALLOWED_ORIGINS.join(', ')}\n`);
});