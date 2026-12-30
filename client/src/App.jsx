import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { io } from "socket.io-client";
import { useAuth } from "./AuthContext.jsx";
import { API_URL, ICE_SERVERS } from "./config.js";
import OfficeCanvas from "./OfficeCanvas.jsx";
import {
  computeSpatialGain,
  isAudioBlockedByObstacles,
} from "./spatialAudio.js";

const socket = io(API_URL, {
  autoConnect: false,
});

export default function App() {
  const { roomId: paramRoomId } = useParams();
  const [searchParams] = useSearchParams();
  const { user: currentUser, token } = useAuth();
  const roomId =
    paramRoomId?.trim() || searchParams.get("roomId")?.trim() || "main-office";

  const [status, setStatus] = useState("Connecting...");
  const [officeInfo, setOfficeInfo] = useState(null);
  const [officeMembers, setOfficeMembers] = useState([]);
  const [accessError, setAccessError] = useState("");
  const [copiedOfficeId, setCopiedOfficeId] = useState(false);
  const [copiedInviteLink, setCopiedInviteLink] = useState(false);
  const [avatarPosition, setAvatarPosition] = useState({
    x: 500,
    y: 590,
  });
  const [otherAvatars, setOtherAvatars] = useState({});
  const [roomObstacles, setRoomObstacles] = useState([]);
  const [micEnabled, setMicEnabled] = useState(false);
  const [audioStatus, setAudioStatus] = useState("Microphone off");
  const [remoteStreams, setRemoteStreams] = useState({});

  const localStreamRef = useRef(null);
  const peersRef = useRef(new Map());
  const avatarPositionRef = useRef(avatarPosition);
  const pendingCandidatesRef = useRef(new Map());
  const remoteAudioRefs = useRef({});
  const audioContextRef = useRef(null);
  const audioNodesRef = useRef({});
  const AUDIO_RANGE = 100;

  const disconnectAudioNodes = useCallback((peerId) => {
    const nodes = audioNodesRef.current[peerId];
    if (!nodes) return;

    try {
      nodes.source?.disconnect();
      nodes.filter?.disconnect();
      nodes.panner?.disconnect();
      nodes.gain?.disconnect();
    } catch (error) {
      console.warn("Error disconnecting audio nodes:", error);
    }

    delete audioNodesRef.current[peerId];
  }, []);

  const clearAllAudioNodes = useCallback(() => {
    Object.keys(audioNodesRef.current).forEach((peerId) => {
      disconnectAudioNodes(peerId);
    });
  }, [disconnectAudioNodes]);

  const closePeer = useCallback(
    (peerId) => {
      const peer = peersRef.current.get(peerId);
      if (peer) {
        peer.close();
        peersRef.current.delete(peerId);
      }
      pendingCandidatesRef.current.delete(peerId);
      disconnectAudioNodes(peerId);
      delete remoteAudioRefs.current[peerId];
      setRemoteStreams((previous) => {
        if (!(peerId in previous)) return previous;
        const updated = { ...previous };
        delete updated[peerId];
        return updated;
      });
    },
    [disconnectAudioNodes]
  );

  const createPeer = useCallback((peerId) => {
    let peer = peersRef.current.get(peerId);
    if (peer) return peer;

    peer = new RTCPeerConnection(ICE_SERVERS);
    peersRef.current.set(peerId, peer);

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        peer.addTrack(track, localStreamRef.current);
      });
    }

    peer.ontrack = (event) => {
      const stream = event.streams[0];
      if (stream) {
        setRemoteStreams((previous) => ({
          ...previous,
          [peerId]: stream,
        }));
      }
    };

    peer.onicecandidate = (event) => {
      if (event.candidate && socket.connected) {
        socket.emit("webrtc-ice-candidate", {
          targetSocketId: peerId,
          candidate: event.candidate,
        });
      }
    };

    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "failed") {
        setAudioStatus("Audio connection failed. Retrying when nearby...");
        closePeer(peerId);
      }
    };

    return peer;
  }, [closePeer]);

  const refreshNearbyUsers = useCallback(() => {
    if (!socket.connected) return;

    socket.emit("get-nearby-users", (result) => {
      if (!result?.success || !Array.isArray(result.users)) return;

      const nearbyIds = new Set(result.users.map((user) => user.id));

      for (const peerId of peersRef.current.keys()) {
        if (!nearbyIds.has(peerId)) closePeer(peerId);
      }

      if (!localStreamRef.current) return;

      result.users.forEach(async (user) => {
        if (socket.id.localeCompare(user.id) > 0) return;
        if (peersRef.current.has(user.id)) return;

        const peer = createPeer(user.id);

        try {
          const offer = await peer.createOffer();
          await peer.setLocalDescription(offer);

          socket.emit("webrtc-offer", {
            targetSocketId: user.id,
            offer: peer.localDescription,
          });
        } catch (error) {
          console.error("Could not create audio offer:", error);
          closePeer(user.id);
        }
      });
    });
  }, [closePeer, createPeer]);

  const toggleMicrophone = useCallback(async () => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;

      peersRef.current.forEach((peer) => peer.close());
      peersRef.current.clear();
      pendingCandidatesRef.current.clear();
      clearAllAudioNodes();
      remoteAudioRefs.current = {};
      setRemoteStreams({});
      setMicEnabled(false);
      setAudioStatus("Microphone off");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });

      localStreamRef.current = stream;
      setMicEnabled(true);
      setAudioStatus("Microphone enabled");
      refreshNearbyUsers();
    } catch (error) {
      console.error("Microphone access failed:", error);
      setAudioStatus("Microphone permission denied or unavailable");
    }
  }, [clearAllAudioNodes, refreshNearbyUsers]);

  const handleRoomLayoutChange = useCallback((room) => {
    setRoomObstacles(Array.isArray(room?.obstacles) ? room.obstacles : []);
  }, []);

  const handlePositionChange = useCallback((position) => {
    avatarPositionRef.current = position;
    setAvatarPosition(position);

    if (socket.connected) {
      socket.emit("avatar-move", position);
    }
  }, []);

  useEffect(() => {
    if (!token || roomId === "main-office") {
      setOfficeInfo(null);
      setOfficeMembers([]);
      return;
    }

    let cancelled = false;

  const fetchOfficeMembers = useCallback(async () => {
    if (!token || roomId === "main-office") {
      setOfficeInfo(null);
      setOfficeMembers([]);
      setAccessError("");
      return;
    }

    try {
      const response = await fetch(
        `${API_URL}/api/offices/room/${encodeURIComponent(roomId)}/members`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (response.status === 403 || response.status === 404) {
        const errData = await response.json().catch(() => ({}));
        setOfficeInfo(null);
        setOfficeMembers([]);
        setAccessError(
          errData.message || "You are not a member of this office."
        );
        return;
      }

      if (!response.ok) return;

      const data = await response.json();
      setAccessError("");
      setOfficeInfo(data.office || null);
      setOfficeMembers(Array.isArray(data.members) ? data.members : []);
    } catch {
      // Keep existing state on transient errors.
    }
  }, [roomId, token]);

  useEffect(() => {
    void fetchOfficeMembers();
  }, [fetchOfficeMembers]);

  const handleCopyOfficeId = useCallback(async () => {
    if (!officeInfo?.officeId) return;
    try {
      await navigator.clipboard.writeText(officeInfo.officeId);
      setCopiedOfficeId(true);
      window.setTimeout(() => setCopiedOfficeId(false), 1800);
    } catch (error) {
      console.error("Failed to copy Office ID:", error);
    }
  }, [officeInfo?.officeId]);

  const handleCopyInviteLink = useCallback(async () => {
    if (!officeInfo?.officeId) return;
    const inviteUrl = `${window.location.origin}/join/${encodeURIComponent(officeInfo.officeId)}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedInviteLink(true);
      window.setTimeout(() => setCopiedInviteLink(false), 1800);
    } catch (error) {
      console.error("Failed to copy invite link:", error);
    }
  }, [officeInfo?.officeId]);

  useEffect(() => {
    const joinAndSyncRoom = () => {
      socket.emit("join-room", { roomId }, (joinResult) => {
        if (!joinResult?.success) {
          setStatus(joinResult?.message || "Failed to join room");
          return;
        }

        setStatus("Connected");
        setOtherAvatars({});
        socket.emit("avatar-move", avatarPositionRef.current);

        socket.emit("get-connected-users", (result) => {
          if (!result?.success || !Array.isArray(result.users)) return;

          const updated = {};

          result.users.forEach((user) => {
            if (
              user.id &&
              user.id !== socket.id &&
              Number.isFinite(user.x) &&
              Number.isFinite(user.y)
            ) {
              updated[user.id] = {
                userId: user.userId || null,
                x: user.x,
                y: user.y,
                name: user.name || "Member",
              };
            }
          });

          setOtherAvatars(updated);
        });

        refreshNearbyUsers();
      });
    };

    const onConnect = () => {
      joinAndSyncRoom();
    };

    const onConnectError = (error) => {
      setStatus(error?.message ? `Connection failed: ${error.message}` : "Connection failed");
    };
    const onDisconnect = () => setStatus("Disconnected");

    const onAvatarMoved = (position) => {
      if (
        !position?.id ||
        !Number.isFinite(position.x) ||
        !Number.isFinite(position.y)
      ) return;

      setOtherAvatars((previous) => ({
        ...previous,
        [position.id]: {
          userId: position.userId || previous[position.id]?.userId || null,
          x: position.x,
          y: position.y,
          name: position.name || previous[position.id]?.name || "Member",
        },
      }));
    };

    const onUserLeft = (id) => {
      setOtherAvatars((previous) => {
        const updated = { ...previous };
        delete updated[id];
        return updated;
      });
      closePeer(id);
    };

    const onOffer = async ({ from, payload } = {}) => {
      if (!from || !payload) return;

      try {
        const peer = createPeer(from);
        await peer.setRemoteDescription(payload);

        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);

        socket.emit("webrtc-answer", {
          targetSocketId: from,
          answer: peer.localDescription,
        });

        const queued = pendingCandidatesRef.current.get(from) || [];
        for (const candidate of queued) {
          await peer.addIceCandidate(candidate);
        }
        pendingCandidatesRef.current.delete(from);
      } catch (error) {
        console.error("Could not answer audio offer:", error);
        setAudioStatus("Could not connect audio");
      }
    };

    const onAnswer = async ({ from, payload } = {}) => {
      const peer = peersRef.current.get(from);
      if (!peer || !payload) return;

      try {
        await peer.setRemoteDescription(payload);
        const queued = pendingCandidatesRef.current.get(from) || [];
        for (const candidate of queued) {
          await peer.addIceCandidate(candidate);
        }
        pendingCandidatesRef.current.delete(from);
      } catch (error) {
        console.error("Could not process audio answer:", error);
      }
    };

    const onCandidate = async ({ from, payload } = {}) => {
      if (!from || !payload) return;
      const peer = peersRef.current.get(from);

      if (!peer || !peer.remoteDescription) {
        const queued = pendingCandidatesRef.current.get(from) || [];
        queued.push(payload);
        pendingCandidatesRef.current.set(from, queued);
        return;
      }

      try {
        await peer.addIceCandidate(payload);
      } catch (error) {
        console.error("Could not add ICE candidate:", error);
      }
    };

    const onWebRTCError = ({ message } = {}) => {
      setAudioStatus(message || "Audio signaling error");
    };

    const onOfficeMembersUpdated = ({ roomId: updatedRoomId } = {}) => {
      if (!updatedRoomId || updatedRoomId === roomId) {
        void fetchOfficeMembers();
      }
    };

    socket.on("connect", onConnect);
    socket.on("connect_error", onConnectError);
    socket.on("disconnect", onDisconnect);
    socket.on("avatar-moved", onAvatarMoved);
    socket.on("user-left", onUserLeft);
    socket.on("webrtc-offer", onOffer);
    socket.on("webrtc-answer", onAnswer);
    socket.on("webrtc-ice-candidate", onCandidate);
    socket.on("webrtc-error", onWebRTCError);
    socket.on("office-members-updated", onOfficeMembersUpdated);

    socket.auth = { token: localStorage.getItem("token") };
    socket.connect();

    const nearbyTimer = window.setInterval(refreshNearbyUsers, 2000);

    return () => {
      window.clearInterval(nearbyTimer);
      socket.off("connect", onConnect);
      socket.off("connect_error", onConnectError);
      socket.off("disconnect", onDisconnect);
      socket.off("avatar-moved", onAvatarMoved);
      socket.off("user-left", onUserLeft);
      socket.off("webrtc-offer", onOffer);
      socket.off("webrtc-answer", onAnswer);
      socket.off("webrtc-ice-candidate", onCandidate);
      socket.off("webrtc-error", onWebRTCError);
      socket.off("office-members-updated", onOfficeMembersUpdated);
      socket.disconnect();

      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
      peersRef.current.forEach((peer) => peer.close());
      peersRef.current.clear();
      pendingCandidatesRef.current.clear();
      clearAllAudioNodes();
      remoteAudioRefs.current = {};
      if (audioContextRef.current) {
        audioContextRef.current.close().catch(() => {});
        audioContextRef.current = null;
      }
      setRemoteStreams({});
      setOtherAvatars({});
    };
  }, [roomId, clearAllAudioNodes, closePeer, createPeer, fetchOfficeMembers, refreshNearbyUsers]);

  useEffect(() => {
    Object.entries(remoteStreams).forEach(([id, stream]) => {
      const audio = remoteAudioRefs.current[id];
      if (!audio) return;

      const isNewStream = audio.srcObject !== stream;
      if (isNewStream) {
        audio.srcObject = stream;
      }

      // Create Web Audio graph (source -> lowpass filter -> panner -> gain) once per peer
      if (!audioNodesRef.current[id]) {
        const AudioContextClass =
          window.AudioContext || window.webkitAudioContext;

        if (!audioContextRef.current) {
          audioContextRef.current = new AudioContextClass();
        }

        const audioContext = audioContextRef.current;

        const source = audioContext.createMediaElementSource(audio);
        const filter = audioContext.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 20000;
        filter.Q.value = 0.7;

        const panner = audioContext.createPanner();
        panner.panningModel = "equalpower";
        panner.distanceModel = "linear";
        panner.rolloffFactor = 0;

        const gain = audioContext.createGain();
        gain.gain.value = 0;

        source.connect(filter);
        filter.connect(panner);
        panner.connect(gain);
        gain.connect(audioContext.destination);

        audioNodesRef.current[id] = {
          source,
          filter,
          panner,
          gain,
        };
      }

      if (audioContextRef.current.state === "suspended") {
        audioContextRef.current.resume().catch(() => {});
      }

      if (isNewStream) {
        audio.play().catch(() => {
          setAudioStatus("Click the page to allow remote audio playback");
        });
      }
    });
  }, [remoteStreams]);

  useEffect(() => {
    const audioContext = audioContextRef.current;
    if (!audioContext) return;

    const now = audioContext.currentTime;

    Object.keys(remoteStreams).forEach((id) => {
      const otherPosition = otherAvatars[id];
      const audioNodes = audioNodesRef.current[id];

      if (!otherPosition || !audioNodes) return;

      const dx = otherPosition.x - avatarPosition.x;
      const dy = otherPosition.y - avatarPosition.y;
      const distance = Math.hypot(dx, dy);

      const blocked = isAudioBlockedByObstacles(
        avatarPosition,
        otherPosition,
        roomObstacles
      );

      const targetGain = computeSpatialGain(distance, {
        audioRange: AUDIO_RANGE,
        fullVolumeRange: 20,
        blocked,
        blockedFactor: 0.25,
      });

      audioNodes.gain.gain.setTargetAtTime(targetGain, now, 0.05);
      audioNodes.filter.frequency.setTargetAtTime(
        blocked ? 650 : 20000,
        now,
        0.05
      );

      // Update 3D stereo audio position
      const panner = audioNodes.panner;
      const scale = 100;

      if (panner.positionX) {
        panner.positionX.setTargetAtTime(dx / scale, now, 0.05);
        panner.positionY.setTargetAtTime(-dy / scale, now, 0.05);
        panner.positionZ.setTargetAtTime(0, now, 0.05);
      } else {
        panner.setPosition(dx / scale, -dy / scale, 0);
      }
    });
  }, [avatarPosition, otherAvatars, remoteStreams, roomObstacles]);


  const onlineUserIds = new Set(
    Object.values(otherAvatars)
      .map((member) => member.userId)
      .filter(Boolean)
  );
  const offlineMembers = officeMembers.filter((member) => {
    const memberId = member._id?.toString();
    return memberId !== currentUser?.id && !onlineUserIds.has(memberId);
  });

  const nearbyCount = Object.values(otherAvatars).filter(
    (member) =>
      Math.hypot(member.x - avatarPosition.x, member.y - avatarPosition.y) <=
      AUDIO_RANGE
  ).length;
  const isConnectionError =
    status.toLowerCase().includes("failed") || status === "Disconnected";

  if (accessError) {
    return (
      <div className="office-page-shell">
        <main className="app">
          <section className="office-access-card">
            <h2>Can&apos;t enter this office yet</h2>
            <p>{accessError}</p>
            <p className="office-access-hint">
              Ask the owner to share their <strong>Invite Link</strong> or{" "}
              <strong>Office ID</strong>, then join from your Dashboard.
            </p>
            <Link to="/dashboard" className="mic-toggle-button" style={{ textDecoration: "none" }}>
              ← Back to Dashboard
            </Link>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="office-page-shell">
      <main className="app">
        <header className="app-header">
          <div className="app-header-left">
            <Link to="/dashboard" className="office-back-link">
              ← Dashboard
            </Link>
            <div>
              <h1>{officeInfo?.name || "Main Virtual Office"}</h1>
              <p>
                {officeInfo
                  ? `${officeInfo.visibility === "public" ? "Public" : "Private"} workspace · ${officeMembers.length} ${officeMembers.length === 1 ? "member" : "members"}`
                  : "Shared spatial audio workspace"}
              </p>
            </div>
          </div>

          <div className="app-header-right">
            {officeInfo?.officeId && (
              <div className="office-header-id">
                <span>ID:</span> <code>{officeInfo.officeId}</code>
                <button type="button" onClick={handleCopyOfficeId}>
                  {copiedOfficeId ? "Copied" : "Copy ID"}
                </button>
                <button
                  type="button"
                  className="copy-invite-button"
                  onClick={handleCopyInviteLink}
                >
                  {copiedInviteLink ? "Link Copied!" : "Invite Link"}
                </button>
              </div>
            )}
            <div
              className={
                isConnectionError
                  ? "connection-status is-error"
                  : "connection-status"
              }
            >
              <span
                className={
                  status === "Connected"
                    ? "status-dot online"
                    : isConnectionError
                    ? "status-dot error"
                    : "status-dot"
                }
              />
              {status}
            </div>
          </div>
        </header>

        <section className="office-section">
          <div className="section-heading">
            <div>
              <h2>Shared Floor Plan</h2>
              <p>
                {officeInfo?.description ||
                  "Walk near teammates to start a spatial audio conversation"}
              </p>
            </div>
            <span className="avatar-badge">
              {1 + Object.keys(otherAvatars).length} online
            </span>
          </div>

          <div className="office-layout">
            <div className="canvas-container">
              <OfficeCanvas
                roomId={roomId}
                onPositionChange={handlePositionChange}
                onRoomLayoutChange={handleRoomLayoutChange}
                otherAvatars={otherAvatars}
                roomObstacles={roomObstacles}
              />
            </div>

            <aside className="members-panel">
              <h3>
                Members ({officeMembers.length || 1 + Object.keys(otherAvatars).length})
              </h3>

              <div className="member-item">
                <span className="member-status-dot"></span>
                <span className="member-name">
                  {currentUser?.name ? `${currentUser.name} (You)` : "You"}
                </span>
              </div>

              {Object.entries(otherAvatars).map(([id, member], index) => {
                const distance = Math.hypot(
                  member.x - avatarPosition.x,
                  member.y - avatarPosition.y
                );
                const isNearby = distance <= AUDIO_RANGE;

                return (
                  <div className="member-item" key={id}>
                    <span
                      className="member-status-dot"
                      title={isNearby ? "In audio range" : "Out of audio range"}
                    ></span>
                    <span className="member-name">
                      {member.name || `Member ${index + 1}`}
                    </span>
                    {isNearby && <span className="member-nearby-tag">Nearby</span>}
                  </div>
                );
              })}

              {offlineMembers.length > 0 && (
                <>
                  <p className="members-group-label">Offline</p>
                  {offlineMembers.map((member) => (
                    <div className="member-item offline" key={member._id}>
                      <span className="member-status-dot offline"></span>
                      <span className="member-name">{member.name}</span>
                    </div>
                  ))}
                </>
              )}
            </aside>
          </div>

          <div className="canvas-footer-bar">
            <p className="canvas-note">
              Move with <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> or{" "}
              <kbd>↑</kbd> <kbd>↓</kbd> <kbd>←</kbd> <kbd>→</kbd>
            </p>
            <span className="coords-pill">
              X {avatarPosition.x} · Y {avatarPosition.y}
            </span>
          </div>

          <div className="audio-controls">
            <div className="audio-controls-left">
              <button
                type="button"
                className={
                  micEnabled ? "mic-toggle-button is-active" : "mic-toggle-button"
                }
                onClick={toggleMicrophone}
              >
                <span className={micEnabled ? "mic-dot live" : "mic-dot"} />
                {micEnabled ? "Turn microphone off" : "Enable microphone"}
              </button>
              <p className="audio-status-text">{audioStatus}</p>
            </div>
            <span className="audio-range-hint">
              {nearbyCount > 0
                ? `${nearbyCount} teammate${nearbyCount === 1 ? "" : "s"} in earshot (≤${AUDIO_RANGE}px)`
                : `Walk within ${AUDIO_RANGE}px of a teammate to talk`}
            </span>
          </div>

          {Object.entries(remoteStreams).map(([id]) => (
            <audio
              key={id}
              ref={(element) => {
                remoteAudioRefs.current[id] = element;
              }}
              autoPlay
              playsInline
            />
          ))}
        </section>
      </main>
    </div>
  );
}

