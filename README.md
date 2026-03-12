# 🎲 Ludo Online — Real-time Multiplayer

A fully-featured real-time multiplayer Ludo game built with Node.js, Express, and Socket.io.

## ✨ Features
- **Real-time multiplayer** (2-4 players per room)
- **Full Ludo rules** — captures, safe squares, home column, exact rolls to finish
- **Room system** with shareable links
- **Live chat** with anti-spam protection
- **Reconnection support** (30-second window)
- **Winner screen** with game stats
- **Responsive** — works on desktop and mobile

---

## 🚀 Quick Start

### 1. Install Dependencies
```bash
cd ludo-game
npm install
```

### 2. Start the Server
```bash
npm start
```
> The server will start on **http://localhost:3000**

### 3. Play!
- Open **http://localhost:3000** in your browser
- Enter your name
- Click **Create Room** to create a new game
- Share the room link with friends (e.g. `http://localhost:3000/room/ABCD1234`)
- Friends open the link, enter their name, and auto-join
- Host clicks **Start Game** (or it auto-starts when 4 players join)

---

## 🎮 How to Play

| Action | How |
|--------|-----|
| Roll dice | Click the **ROLL** button on your turn |
| Move token | Click a **highlighted token** after rolling |
| Get out of base | Roll a **6** |
| Extra turn | Roll a **6**, capture an opponent, or reach home |
| Win | Be first to get all 4 tokens home |

### Safe Squares
Green star (⭐) squares are safe — tokens cannot be captured there.

---

## 🧩 Project Structure

```
ludo-game/
├── server.js              # Express + Socket.io server
├── src/
│   ├── gameLogic.js       # Ludo game rules & state
│   └── roomManager.js     # Room & player management
├── public/
│   ├── index.html         # Main SPA HTML
│   ├── css/
│   │   └── style.css      # All styles
│   └── js/
│       ├── board.js       # Canvas board renderer
│       └── app.js         # Client-side app logic
└── package.json
```

---

## 🌐 Multiplayer on LAN

To play on a local network, find your IP address and share it:

```bash
# Find your IP
# Windows: ipconfig
# Mac/Linux: ifconfig or ip addr

# Then share: http://YOUR_IP:3000/room/ROOMID
```

## 🌍 Deploying Online (Render / Railway)

1. Push to GitHub
2. Connect to [Render.com](https://render.com) or [Railway.app](https://railway.app)
3. Set build command: `npm install`
4. Set start command: `npm start`
5. Done! Get your URL and share rooms publicly

---

## 🛠 Tech Stack

- **Backend**: Node.js + Express
- **Real-time**: Socket.io v4
- **Frontend**: Vanilla HTML/CSS/JS + Canvas API
- **Fonts**: Google Fonts (Baloo 2, Nunito)

---

## 📝 License

MIT — free to use and modify.
