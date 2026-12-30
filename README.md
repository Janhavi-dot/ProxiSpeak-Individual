# ProxiSpeak — Geospatial Proximity Audio Ecosystem

A 2D virtual office where teammates move freely on an HTML5 Canvas and naturally fade into WebRTC voice conversations when within earshot (`100px`), complete with 3D stereo panning, audio-blocking obstacles, persistent rooms, and multi-instance Redis Pub/Sub scaling.

## Architecture

- **Frontend (`client/`):** React 19, Vite, React Router 7, HTML5 Canvas (60 FPS `requestAnimationFrame` + HiDPI offscreen caching), WebRTC, Web Audio API (`BiquadFilterNode` + `PannerNode` + `GainNode`), Socket.IO client.
- **Backend (`server/`):** Node.js, Express 5, MongoDB + Mongoose (`$near` + `2d` geospatial index), Socket.IO with JWT auth & Redis Pub/Sub adapter, bcryptjs.

```text
client/
  src/
    App.jsx             # Virtual office room, Socket.IO, WebRTC & Web Audio mixer
    AuthContext.jsx     # Shared auth state & /api/auth/me check
    config.js           # Env-driven API_URL and STUN/TURN ICE_SERVERS
    Dashboard.jsx       # Create/join offices, copy Office ID, tasks, theme toggle
    HomePage.jsx        # Landing page with auth-aware CTAs
    Login.jsx           # Login form with deep-link redirect support
    NotFound.jsx        # 404 page
    OfficeCanvas.jsx    # 60 FPS HiDPI canvas, room layout & obstacle rendering
    ProtectedRoute.jsx  # Route guard preserving target URL
    SignUp.jsx          # Registration form
    spatialAudio.js     # Obstacle line-of-sight clipping & spatial gain math

server/
  server.js             # Entrypoint: env validation, security headers, DB + Redis, graceful shutdown
  middleware/
    auth.js             # JWT verification & room membership guard
    rateLimit.js        # Fixed-window rate limiter for auth & join routes
  models/
    Account.js          # User accounts
    office.js           # Persistent offices & shareable Office IDs
    Room.js             # Room layouts, furniture & audio-blocking obstacles
    User.js             # Live avatar positions (2d geospatial index, room-scoped)
  routes/
    auth.js             # /api/auth/{signup,login,me}
    offices.js          # /api/offices, /room/:roomId/members, /:officeId/join
    rooms.js            # /api/room (GET/PUT with membership auth)
  sockets/
    index.js            # JWT Socket.IO auth, room isolation, $near proximity, WebRTC relay
  tests/
    rateLimit.test.js
    spatialAudio.test.js
```

## Prerequisites

- Node.js 20+
- MongoDB running locally or remotely
- Redis running locally or remotely

## Environment Setup

1. Copy the backend example file and fill in your values:
   ```bash
   cp server/.env.example server/.env
   ```
   Required backend variables: `MONGODB_URI`, `JWT_SECRET`, `REDIS_URL`.  
   Optional: `PORT` (default `5000`), `CLIENT_ORIGIN` (default `http://localhost:5173`, supports comma-separated origins).

2. Copy the frontend example file if connecting to a non-local backend or configuring TURN:
   ```bash
   cp client/.env.example client/.env
   ```

## Running Locally

```bash
# Terminal 1 — Backend (with auto-reload)
cd server
npm install
npm run dev

# Terminal 2 — Frontend
cd client
npm install
npm run dev
```

Frontend runs at `http://localhost:5173`, backend at `http://localhost:5000`.

## Scripts

- **Server:** `npm run dev`, `npm start`, `npm test`
- **Client:** `npm run dev`, `npm run build`, `npm run preview`

## Routes

| Route | Auth | Purpose |
| --- | --- | --- |
| `/` | Public | Landing page (auth-aware CTAs) |
| `/login` | Public | Sign in (preserves deep links) |
| `/signup` | Public | Register account |
| `/dashboard` | Protected | Manage/create/join offices, copy Office IDs, tasks, dark mode |
| `/office/:roomId` | Protected | Interactive 2D office & proximity audio (`main-office` for shared default) |
| `/office` | Protected | Alias for `/office/main-office` (also accepts `?roomId=...`) |
