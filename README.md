# ProxiSpeak – Real-Time Virtual Office with Proximity-Based Audio

ProxiSpeak is a real-time 2D virtual office platform designed to create an interactive and collaborative digital workspace. It enables users to navigate a shared virtual office through customizable avatars, interact with other connected participants, and experience proximity-aware communication.

Built using React, Node.js, Express.js, Socket.IO, MongoDB, and Redis, ProxiSpeak combines interactive Canvas rendering, real-time avatar synchronization, room-based collaboration, and spatial audio functionality to provide an immersive virtual office experience.

---

## Key Features

### 1. Interactive 2D Virtual Office
- Canvas-based virtual office environment.
- Keyboard-controlled avatar movement.
- Interactive office floor plan and workspace rendering.
- Real-time visual representation of connected users.
- Shared virtual environment for multiple participants.

### 2. Real-Time Avatar Synchronization
- Socket.IO-based real-time communication.
- Live broadcasting of avatar position updates.
- Synchronization of avatar movements across connected clients.
- Dynamic updates when participants move within the virtual workspace.
- Handling of user connection and disconnection events.

### 3. Room-Based Collaboration
- Organized virtual office and room structure.
- Dedicated room and office data models.
- Persistent room and office information using MongoDB.
- Functionality for joining virtual office spaces.
- Structured workspace management for collaboration.

### 4. Proximity-Based Audio
- Spatial audio functionality based on participant positions.
- Proximity-aware audio processing.
- Client-side spatial audio module.
- Audio interaction designed around the relative positions of avatars.

### 5. Scalable Real-Time Infrastructure
- Socket.IO for bidirectional client-server communication.
- Redis integration using the Socket.IO Redis Adapter.
- Redis Pub/Sub for distributing real-time events across backend instances.
- MongoDB Atlas for persistent application data.
- Modular backend architecture using Express.js.

### 6. Reliability and Testing
- Modular middleware architecture.
- Request rate-limiting functionality.
- Environment-based application configuration.
- Automated tests for selected backend functionality.

---

##  Architecture

ProxiSpeak follows a modular client-server architecture integrating a React frontend, Node.js backend, MongoDB Atlas database, and Redis-based real-time communication infrastructure.

### System Architecture

![ProxiSpeak System Architecture](docs/proxispeak-architecture.png)

### Architecture Components

| Layer | Technology | Responsibility |
|---|---|---|
| Frontend | React 19, Vite | User interface and application rendering |
| Virtual Environment | HTML Canvas | Office rendering and avatar movement |
| Real-Time Communication | Socket.IO | Live avatar synchronization |
| Spatial Audio | JavaScript | Proximity-aware audio processing |
| Backend | Node.js, Express.js | Server-side application logic |
| Database | MongoDB Atlas, Mongoose | Persistent application data |
| Event Distribution | Redis | Real-time event distribution |
| Infrastructure | Docker | Redis container management |
##  Technology Stack

### Frontend
- React 19
- Vite
- JavaScript
- HTML Canvas
- CSS
- Socket.IO Client

### Backend
- Node.js
- Express.js
- Socket.IO
- Mongoose

### Database and Infrastructure
- MongoDB Atlas
- Redis
- Docker
- Socket.IO Redis Adapter

### Development and Testing
- Git and GitHub
- Visual Studio Code
- npm
- Node.js testing tools

---

##  Repository Structure

```text
ProxiSpeak-Individual/
│
├── client/
│   ├── public/
│   │   └── favicon.svg
│   │
│   ├── src/
│   │   ├── App.jsx
│   │   ├── AuthContext.jsx
│   │   ├── config.js
│   │   ├── Dashboard.jsx
│   │   ├── Dashboard.css
│   │   ├── Auth.css
│   │   ├── HomePage.jsx
│   │   ├── HomePage.css
│   │   ├── JoinOffice.jsx
│   │   ├── NotFound.jsx
│   │   ├── OfficeCanvas.jsx
│   │   ├── ProtectedRoute.jsx
│   │   ├── SignUp.jsx
│   │   ├── spatialAudio.js
│   │   ├── main.jsx
│   │   └── style.css
│   │
│   ├── .env.example
│   ├── .gitignore
│   ├── index.html
│   ├── package.json
│   ├── package-lock.json
│   └── vite.config.js
│
├── server/
│   ├── middleware/
│   │   ├── auth.js
│   │   └── rateLimit.js
│   │
│   ├── models/
│   │   ├── Account.js
│   │   ├── office.js
│   │   ├── Room.js
│   │   └── User.js
│   │
│   ├── routes/
│   │   ├── auth.js
│   │   ├── offices.js
│   │   └── rooms.js
│   │
│   ├── sockets/
│   │   └── index.js
│   │
│   ├── tests/
│   │   ├── rateLimit.test.js
│   │   └── spatialAudio.test.js
│   │
│   ├── .env.example
│   ├── package.json
│   ├── package-lock.json
│   └── server.js
│
├── .gitignore
└── README.md
```

---

##  Project

**ProxiSpeak – Individual Project**

Developed using React, Node.js, Express.js, Socket.IO, MongoDB, and Redis.

**Repository:** [ProxiSpeak-Individual](https://github.com/Janhavi-dot/ProxiSpeak-Individual)