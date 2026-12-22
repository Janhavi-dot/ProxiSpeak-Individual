export const API_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:5000"
).replace(/\/+$/, "");

const iceServers = [{ urls: "stun:stun.l.google.com:19302" }];

if (import.meta.env.VITE_TURN_URL) {
  const turnServer = { urls: import.meta.env.VITE_TURN_URL };
  if (import.meta.env.VITE_TURN_USERNAME) {
    turnServer.username = import.meta.env.VITE_TURN_USERNAME;
  }
  if (import.meta.env.VITE_TURN_CREDENTIAL) {
    turnServer.credential = import.meta.env.VITE_TURN_CREDENTIAL;
  }
  iceServers.push(turnServer);
}

export const ICE_SERVERS = { iceServers };
