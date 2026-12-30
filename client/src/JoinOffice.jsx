import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "./AuthContext.jsx";
import { API_URL } from "./config.js";
import "./Auth.css";

export default function JoinOffice() {
  const { officeId } = useParams();
  const navigate = useNavigate();
  const { token } = useAuth();

  const [office, setOffice] = useState(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!officeId || !token) return;

    let cancelled = false;
    setLoading(true);
    setError("");

    fetch(
      `${API_URL}/api/offices/invite/${encodeURIComponent(officeId.trim())}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    )
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.message || "Unable to load office invite.");
        }
        return data;
      })
      .then((data) => {
        if (!cancelled) {
          setOffice(data.office);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message || "Office not found.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [officeId, token]);

  const handleJoin = async () => {
    if (!office) return;

    if (office.alreadyMember) {
      navigate(`/office/${encodeURIComponent(office.roomId)}`, {
        replace: true,
      });
      return;
    }

    setJoining(true);
    setError("");

    try {
      const response = await fetch(
        `${API_URL}/api/offices/${encodeURIComponent(office.officeId)}/join`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 400 && data.message?.includes("already")) {
          navigate(`/office/${encodeURIComponent(office.roomId)}`, {
            replace: true,
          });
          return;
        }
        throw new Error(data.message || "Unable to join office.");
      }

      const targetRoomId = data.office?.roomId || office.roomId;
      navigate(`/office/${encodeURIComponent(targetRoomId)}`, {
        replace: true,
      });
    } catch (err) {
      setError(err.message || "Unable to join office.");
    } finally {
      setJoining(false);
    }
  };

  return (
    <main className="auth-page">
      <Link to="/dashboard" className="auth-brand">
        Proxi<span>Speak</span>
      </Link>

      <section className="auth-card">
        <div className="auth-decoration">
          <span className="auth-decoration-dot" />
          Workspace Invite
        </div>

        {loading ? (
          <>
            <h1>Loading invite...</h1>
            <p className="auth-subtitle">Checking workspace details.</p>
          </>
        ) : error && !office ? (
          <>
            <h1>Invite not found</h1>
            <p className="auth-error" role="alert">
              {error}
            </p>
            <Link
              to="/dashboard"
              className="auth-submit"
              style={{ textDecoration: "none" }}
            >
              Back to Dashboard →
            </Link>
          </>
        ) : (
          <>
            <h1>{office.name}</h1>
            <p className="auth-subtitle">
              {office.description ||
                `Hosted by ${office.ownerName} · ${office.visibility} workspace · ${office.memberCount} ${office.memberCount === 1 ? "member" : "members"}`}
            </p>

            <div className="invite-meta-row">
              <span className="invite-pill">{office.visibility}</span>
              <span className="invite-pill">
                {office.memberCount}{" "}
                {office.memberCount === 1 ? "member" : "members"}
              </span>
              <span className="invite-pill">
                Host: {office.ownerName}
              </span>
            </div>

            {error && (
              <p className="auth-error" role="alert">
                {error}
              </p>
            )}

            <button
              type="button"
              className="auth-submit"
              disabled={joining}
              onClick={handleJoin}
            >
              {office.alreadyMember
                ? "Enter Office →"
                : joining
                ? "Joining..."
                : "Join & Enter Office →"}
            </button>

            <Link to="/dashboard" className="auth-home-link">
              ← Back to dashboard
            </Link>
          </>
        )}
      </section>
    </main>
  );
}
