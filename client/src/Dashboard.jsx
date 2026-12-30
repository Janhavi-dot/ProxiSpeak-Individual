import { Link, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { useAuth } from "./AuthContext.jsx";
import { API_URL } from "./config.js";
import "./Dashboard.css";

const DEFAULT_TASKS = [
  { id: "join-workspace", label: "Join your virtual workspace", done: false },
  { id: "connect-team", label: "Connect with your teammates", done: false },
  { id: "test-audio", label: "Test proximity audio", done: false },
  { id: "explore-office", label: "Explore the office environment", done: false },
];

const TASKS_STORAGE_KEY = "proxispeak_dashboard_tasks";
const THEME_STORAGE_KEY = "proxispeak_theme";

function loadSavedTasks() {
  try {
    const saved = JSON.parse(localStorage.getItem(TASKS_STORAGE_KEY) || "null");
    if (Array.isArray(saved) && saved.length === DEFAULT_TASKS.length) {
      return DEFAULT_TASKS.map((task) => {
        const match = saved.find((item) => item.id === task.id);
        return match ? { ...task, done: Boolean(match.done) } : task;
      });
    }
  } catch {
    // Ignore malformed localStorage entries.
  }
  return DEFAULT_TASKS;
}

export default function Dashboard() {
  const { user, token, logout } = useAuth();
  const [offices, setOffices] = useState([]);
  const [publicOffices, setPublicOffices] = useState([]);
  const [loadingOffices, setLoadingOffices] = useState(true);
  const [officeError, setOfficeError] = useState("");
  const [joiningPublicId, setJoiningPublicId] = useState("");
  const [showCreateOffice, setShowCreateOffice] = useState(false);
  const [officeName, setOfficeName] = useState("");
  const [officeDescription, setOfficeDescription] = useState("");
  const [officeVisibility, setOfficeVisibility] = useState("private");
  const [creatingOffice, setCreatingOffice] = useState(false);
  const [createOfficeError, setCreateOfficeError] = useState("");
  const [showJoinOffice, setShowJoinOffice] = useState(false);
  const [joinOfficeId, setJoinOfficeId] = useState("");
  const [joiningOffice, setJoiningOffice] = useState(false);
  const [joinOfficeError, setJoinOfficeError] = useState("");
  const [tasks, setTasks] = useState(loadSavedTasks);
  const [darkTheme, setDarkTheme] = useState(
    () => localStorage.getItem(THEME_STORAGE_KEY) === "dark"
  );
  const [copiedOfficeId, setCopiedOfficeId] = useState("");
  const [copiedLinkId, setCopiedLinkId] = useState("");

  const navigate = useNavigate();

  const userName = user?.name || "User";
  const userEmail = user?.email || "";
  const userInitial = userName.charAt(0).toUpperCase();
  const completedTasks = tasks.filter((task) => task.done).length;

  useEffect(() => {
    localStorage.setItem(THEME_STORAGE_KEY, darkTheme ? "dark" : "light");
  }, [darkTheme]);

  useEffect(() => {
    localStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(tasks));
  }, [tasks]);

  useEffect(() => {
    if (!showCreateOffice && !showJoinOffice) return;

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setShowCreateOffice(false);
        setShowJoinOffice(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showCreateOffice, showJoinOffice]);

  const handleCopyOfficeId = async (officeId) => {
    if (!officeId) return;
    try {
      await navigator.clipboard.writeText(officeId);
      setCopiedOfficeId(officeId);
      window.setTimeout(() => {
        setCopiedOfficeId((current) => (current === officeId ? "" : current));
      }, 1800);
    } catch (error) {
      console.error("Failed to copy Office ID:", error);
    }
  };

  const handleCopyInviteLink = async (officeId) => {
    if (!officeId) return;
    const inviteUrl = `${window.location.origin}/join/${encodeURIComponent(officeId)}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedLinkId(officeId);
      window.setTimeout(() => {
        setCopiedLinkId((current) => (current === officeId ? "" : current));
      }, 1800);
    } catch (error) {
      console.error("Failed to copy invite link:", error);
    }
  };

  useEffect(() => {
    const fetchOffices = async () => {
      try {
        const [myRes, publicRes] = await Promise.all([
          fetch(`${API_URL}/api/offices`, {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }),
          fetch(`${API_URL}/api/offices/public`, {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }),
        ]);

        const data = await myRes.json();

        if (!myRes.ok) {
          throw new Error(data.message || "Failed to load offices.");
        }

        setOffices(data.offices || []);

        if (publicRes.ok) {
          const publicData = await publicRes.json();
          setPublicOffices(publicData.offices || []);
        }
      } catch (error) {
        console.error("Error fetching offices:", error);
        setOfficeError(error.message);
      } finally {
        setLoadingOffices(false);
      }
    };

    fetchOffices();
  }, [token]);

  const handleLogout = () => {
    logout();
    navigate("/login", { replace: true });
  };

  const handleJoinPublicOffice = async (office) => {
    if (!office?.officeId) return;
    setJoiningPublicId(office.officeId);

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
      if (!response.ok && !(response.status === 400 && data.message?.includes("already"))) {
        throw new Error(data.message || "Unable to join office.");
      }

      const targetRoomId = data.office?.roomId || office.roomId;
      navigate(`/office/${encodeURIComponent(targetRoomId)}`);
    } catch (error) {
      console.error("Join public office error:", error);
      setOfficeError(error.message);
    } finally {
      setJoiningPublicId("");
    }
  };

  const handleJoinOffice = async () => {
    if (!joinOfficeId.trim()) {
      setJoinOfficeError("Please enter an Office ID.");
      return;
    }

    setJoiningOffice(true);
    setJoinOfficeError("");

    try {
      const response = await fetch(
        `${API_URL}/api/offices/${encodeURIComponent(
          joinOfficeId.trim()
        )}/join`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Unable to join office.");
      }

      if (data.office) {
        setOffices((previous) => {
          const exists = previous.some((item) => item._id === data.office._id);
          return exists ? previous : [data.office, ...previous];
        });
        setPublicOffices((previous) =>
          previous.filter((item) => item._id !== data.office._id)
        );
      }

      setShowJoinOffice(false);
      setJoinOfficeId("");

      // Drop the user straight into the office they just joined.
      if (data.office?.roomId) {
        navigate(`/office/${encodeURIComponent(data.office.roomId)}`);
      }
    } catch (error) {
      setJoinOfficeError(error.message);
    } finally {
      setJoiningOffice(false);
    }
  };

  const handleCreateOffice = async (e) => {
    e.preventDefault();

    setCreatingOffice(true);
    setCreateOfficeError("");

    try {
      const response = await fetch(`${API_URL}/api/offices`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: officeName,
          description: officeDescription,
          visibility: officeVisibility,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to create office.");
      }

      if (data.office) {
        setOffices((previous) => [data.office, ...previous]);
      } else {
        const officesResponse = await fetch(`${API_URL}/api/offices`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        const officesData = await officesResponse.json();

        if (!officesResponse.ok) {
          throw new Error(
            officesData.message || "Office created, but refresh failed."
          );
        }

        setOffices(officesData.offices || []);
      }

      setOfficeName("");
      setOfficeDescription("");
      setOfficeVisibility("private");
      setShowCreateOffice(false);
    } catch (error) {
      console.error("Create office error:", error);
      setCreateOfficeError(error.message);
    } finally {
      setCreatingOffice(false);
    }
  };

  const handleTaskToggle = (taskId) => {
    setTasks((previous) =>
      previous.map((task) =>
        task.id === taskId ? { ...task, done: !task.done } : task
      )
    );
  };

  return (
    <div className={darkTheme ? "dashboard-page dark-theme" : "dashboard-page"}>
      {/* Left Sidebar */}
      <aside className="dashboard-sidebar">
        <Link to="/" className="dashboard-logo">
          Proxi<span>Speak</span>
        </Link>

        <nav className="sidebar-menu">
          <Link to="/dashboard" className="sidebar-link active">
            <span>▦</span> Dashboard
          </Link>

          <a href="#offices" className="sidebar-link">
            <span>⊞</span> My Offices
          </a>

          <Link to="/office/main-office" className="sidebar-link">
            <span>⌂</span> Virtual Office
          </Link>

          <a href="#tasks" className="sidebar-link">
            <span>✓</span> My Tasks
          </a>

          <a href="#news" className="sidebar-link">
            <span>◈</span> News &amp; Updates
          </a>
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-profile">
            <div className="profile-avatar">{userInitial}</div>
            <div className="sidebar-profile-text">
              <strong>{userName}</strong>
              <small>{userEmail || "Workspace Member"}</small>
            </div>
          </div>

          <button
            type="button"
            className="sidebar-link"
            onClick={handleLogout}
          >
            <span>↪</span> Logout
          </button>
        </div>
      </aside>

      {/* Main Dashboard */}
      <main className="dashboard-content">
        {/* Top Bar */}
        <header className="dashboard-topbar">
          <div className="dashboard-topbar-left">
            <span className="dashboard-page-title">Workspace Overview</span>
            <span className="dashboard-date">
              {new Date().toLocaleDateString(undefined, {
                weekday: "short",
                month: "short",
                day: "numeric",
              })}
            </span>
          </div>
          <div className="dashboard-top-actions">
            <Link to="/office/main-office" className="topbar-office-link">
              Enter Main Office →
            </Link>
            <button
              className="theme-button"
              type="button"
              aria-label={darkTheme ? "Switch to light mode" : "Switch to dark mode"}
              title={darkTheme ? "Switch to light mode" : "Switch to dark mode"}
              onClick={() => setDarkTheme((prev) => !prev)}
            >
              {darkTheme ? "☽" : "☼"}
            </button>
          </div>
        </header>

        {/* Dashboard Grid */}
        <div className="dashboard-grid">
          <div className="dashboard-center">
            {/* Welcome Banner */}
            <section className="welcome-banner">
              <div className="welcome-copy">
                <p className="dashboard-eyebrow">YOUR WORKSPACE</p>
                <h1>Welcome back, {userName}!</h1>
                <p>
                  Your space to connect, collaborate, and feel closer to your
                  team.
                </p>
              </div>

              <div className="welcome-art" aria-hidden="true">
                <div className="art-circle"></div>
                <div className="art-person person-one">●</div>
                <div className="art-person person-two">●</div>
                <div className="art-person person-three">●</div>
                <div className="art-desk"></div>
                <div className="art-laptop">▰</div>
                <div className="art-sparkle">✦</div>
              </div>
            </section>

            {/* My Offices */}
            <section className="dashboard-panel offices-panel" id="offices">
              <div className="panel-heading">
                <div>
                  <h2>My Offices</h2>
                  <p>Your created and joined workspaces</p>
                </div>

                <div className="office-actions">
                  <button
                    className="create-office-button"
                    onClick={() => setShowCreateOffice(true)}
                    type="button"
                  >
                    + Create Office
                  </button>

                  <button
                    className="secondary-office-button"
                    type="button"
                    onClick={() => {
                      setJoinOfficeError("");
                      setJoinOfficeId("");
                      setShowJoinOffice(true);
                    }}
                  >
                    Join Office
                  </button>
                </div>
              </div>

              {loadingOffices ? (
                <p>Loading your offices...</p>
              ) : officeError ? (
                <p className="office-error">{officeError}</p>
              ) : offices.length === 0 ? (
                <div className="empty-offices">
                  <p>You haven&apos;t joined or created any offices yet.</p>
                  <p>Create your first workspace or join a teammate using their Office ID.</p>
                  <div className="empty-cta-row">
                    <button
                      type="button"
                      className="create-office-button"
                      onClick={() => setShowCreateOffice(true)}
                    >
                      + Create Your First Office
                    </button>
                    <button
                      type="button"
                      className="secondary-office-button"
                      onClick={() => {
                        setJoinOfficeError("");
                        setJoinOfficeId("");
                        setShowJoinOffice(true);
                      }}
                    >
                      Join with Office ID
                    </button>
                  </div>
                </div>
              ) : (
                <div className="offices-list">
                  {offices.map((office) => (
                    <article className="office-card" key={office._id}>
                      <div className="office-card-info">
                        <h3>{office.name}</h3>

                        <p>{office.description || "Your virtual workspace"}</p>

                        <div className="office-card-meta">
                          <span className="office-visibility">
                            {office.visibility}
                          </span>
                          <span className="office-member-count">
                            {office.members?.length || 1}{" "}
                            {(office.members?.length || 1) === 1
                              ? "member"
                              : "members"}
                          </span>
                          {office.officeId && (
                            <span className="office-id-badge">
                              ID: <code>{office.officeId}</code>
                              <button
                                type="button"
                                className="copy-office-id-button"
                                onClick={() => handleCopyOfficeId(office.officeId)}
                              >
                                {copiedOfficeId === office.officeId
                                  ? "Copied"
                                  : "Copy ID"}
                              </button>
                              <button
                                type="button"
                                className="copy-office-id-button copy-link-variant"
                                onClick={() => handleCopyInviteLink(office.officeId)}
                              >
                                {copiedLinkId === office.officeId
                                  ? "Link Copied!"
                                  : "Copy Link"}
                              </button>
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        className="enter-office-button"
                        type="button"
                        onClick={() =>
                          navigate(
                            `/office/${encodeURIComponent(office.roomId)}`
                          )
                        }
                      >
                        Enter Office →
                      </button>
                    </article>
                  ))}
                </div>
              )}
            </section>

            {/* Discover Public Offices */}
            {publicOffices.length > 0 && (
              <section className="dashboard-panel offices-panel">
                <div className="panel-heading">
                  <div>
                    <h2>Discover Public Offices</h2>
                    <p>Open workspaces you can join in one click</p>
                  </div>
                </div>

                <div className="offices-list">
                  {publicOffices.map((office) => (
                    <article className="office-card" key={office._id}>
                      <div className="office-card-info">
                        <h3>{office.name}</h3>
                        <p>{office.description || `Hosted by ${office.ownerName}`}</p>
                        <div className="office-card-meta">
                          <span className="office-visibility">public</span>
                          <span className="office-member-count">
                            Host: {office.ownerName}
                          </span>
                          <span className="office-member-count">
                            {office.memberCount}{" "}
                            {office.memberCount === 1 ? "member" : "members"}
                          </span>
                        </div>
                      </div>

                      <button
                        className="create-office-button"
                        type="button"
                        disabled={joiningPublicId === office.officeId}
                        onClick={() => handleJoinPublicOffice(office)}
                      >
                        {joiningPublicId === office.officeId
                          ? "Joining..."
                          : "Join & Enter →"}
                      </button>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {/* Tasks */}
            <section className="dashboard-panel task-panel" id="tasks">
              <div className="panel-heading">
                <div>
                  <h2>To-do List</h2>
                  <p>
                    {completedTasks} of {tasks.length} tasks completed
                  </p>
                </div>
                <span className="panel-icon">✓</span>
              </div>

              <div className="task-progress">
                <span
                  style={{
                    width: `${(completedTasks / tasks.length) * 100}%`,
                  }}
                ></span>
              </div>

              {tasks.map((task) => (
                <label className="task-item" key={task.id}>
                  <input
                    type="checkbox"
                    checked={task.done}
                    onChange={() => handleTaskToggle(task.id)}
                  />
                  <span>{task.label}</span>
                </label>
              ))}
            </section>

            {/* Highlight Card */}
            <section className="dashboard-highlight" id="messages">
              <span className="highlight-label">TEAMWORK</span>
              <h2>Great things happen when we connect.</h2>
              <p>
                Move around your virtual office and have natural conversations
                with teammates nearby.
              </p>
            </section>
          </div>

          {/* Right Column */}
          <aside className="dashboard-right">
            {/* News */}
            <section className="dashboard-panel news-panel" id="news">
              <div className="panel-heading">
                <div>
                  <h2>News & Updates</h2>
                  <p>What's happening in ProxiSpeak</p>
                </div>
              </div>

              <article className="news-item">
                <span className="news-tag">FEATURE</span>
                <h3>Your virtual office awaits</h3>
                <p>
                  Enter the office and explore your interactive workspace.
                </p>
              </article>

              <article className="news-item">
                <span className="news-tag yellow-tag">COLLABORATION</span>
                <h3>Connect through proximity</h3>
                <p>Move closer to other avatars to start a conversation.</p>
              </article>

              <article className="news-item">
                <span className="news-tag">TIP</span>
                <h3>Check your microphone</h3>
                <p>
                  Allow microphone access when you want to use office audio.
                </p>
              </article>
            </section>

            {/* Time Tracker Preview */}
            <section className="dashboard-panel time-panel">
              <div className="panel-heading">
                <div>
                  <h2>Workspace</h2>
                  <p>Ready for collaboration?</p>
                </div>
                <span className="online-indicator"></span>
              </div>

              <div className="workspace-status">
                <span>●</span> Ready to connect
              </div>

              <Link
                to={
                  offices[0]?.roomId
                    ? `/office/${encodeURIComponent(offices[0].roomId)}`
                    : "/office/main-office"
                }
                className="dashboard-primary-button full-button"
              >
                {offices[0] ? `Enter ${offices[0].name} →` : "Open Virtual Office →"}
              </Link>
            </section>
          </aside>
        </div>

        <footer className="dashboard-footer">
          <span>ProxiSpeak</span>
          <span>Work together. Feel closer.</span>
        </footer>
      </main>

      {/* Join Office Modal */}
      {showJoinOffice && (
        <div
          className="modal-overlay"
          onClick={() => setShowJoinOffice(false)}
        >
          <div
            className="modal-content"
            role="dialog"
            aria-modal="true"
            aria-labelledby="join-office-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="join-office-header">
              <div className="join-office-icon">⌂</div>
              <h2 id="join-office-title">Join a Workspace</h2>
              <p>Connect with your team in their virtual office.</p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleJoinOffice();
              }}
            >
              <label htmlFor="office-id">Office ID</label>
              <input
                id="office-id"
                type="text"
                placeholder="e.g. E21C5181"
                value={joinOfficeId}
                onChange={(e) => setJoinOfficeId(e.target.value.trim().toUpperCase())}
                autoComplete="off"
              />

              <p className="join-office-hint">
                Ask the office owner to share their Office ID with you.
              </p>

              {joinOfficeError && (
                <p className="modal-error" role="alert">{joinOfficeError}</p>
              )}

              <div className="modal-actions">
                <button
                  type="button"
                  onClick={() => {
                    setShowJoinOffice(false);
                    setJoinOfficeId("");
                    setJoinOfficeError("");
                  }}
                >
                  Cancel
                </button>

                <button type="submit" disabled={joiningOffice}>
                  {joiningOffice ? "Joining..." : "Join Workspace →"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Office Modal */}
      {showCreateOffice && (
        <div
          className="office-modal-overlay"
          onClick={() => {
            setShowCreateOffice(false);
            setCreateOfficeError("");
          }}
        >
          <div
            className="office-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-office-title"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="office-modal-close"
              aria-label="Close modal"
              onClick={() => {
                setShowCreateOffice(false);
                setCreateOfficeError("");
              }}
            >
              ×
            </button>

            <h2 id="create-office-title">Create a New Office</h2>

            <p className="office-modal-subtitle">
              Set up your own persistent virtual workspace.
            </p>

            <form onSubmit={handleCreateOffice}>
              <label htmlFor="create-office-name">Office Name</label>
              <input
                id="create-office-name"
                type="text"
                placeholder="Enter office name"
                value={officeName}
                onChange={(e) => setOfficeName(e.target.value)}
                required
              />

              <label htmlFor="create-office-description">Description</label>
              <textarea
                id="create-office-description"
                placeholder="Describe your workspace"
                value={officeDescription}
                onChange={(e) => setOfficeDescription(e.target.value)}
              />

              <label htmlFor="create-office-visibility">Office Visibility</label>
              <select
                id="create-office-visibility"
                value={officeVisibility}
                onChange={(e) => setOfficeVisibility(e.target.value)}
              >
                <option value="private">Private</option>
                <option value="public">Public</option>
              </select>

              {createOfficeError && (
                <p className="office-error" role="alert">{createOfficeError}</p>
              )}

              <button
                type="submit"
                className="create-office-submit"
                disabled={creatingOffice}
              >
                {creatingOffice ? "Creating..." : "Create Office →"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}