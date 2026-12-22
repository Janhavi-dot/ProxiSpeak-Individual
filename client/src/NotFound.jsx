import { Link } from "react-router-dom";
import { useAuth } from "./AuthContext.jsx";
import "./Auth.css";

export default function NotFound() {
  const { status } = useAuth();
  const isAuthenticated = status === "authenticated";

  return (
    <main className="auth-page">
      <Link to="/" className="auth-brand">
        Proxi<span>Speak</span>
      </Link>

      <section className="auth-card">
        <div className="auth-decoration">
          <span className="auth-decoration-dot" />
          404 · Page Not Found
        </div>

        <h1>We couldn&apos;t find that page</h1>
        <p className="auth-subtitle">
          The link may be broken or the workspace URL may have changed.
        </p>

        <Link
          to={isAuthenticated ? "/dashboard" : "/"}
          className="auth-submit"
          style={{ textDecoration: "none" }}
        >
          {isAuthenticated ? "Go to Dashboard" : "Back to Homepage"}
          <span aria-hidden="true">→</span>
        </Link>

        {isAuthenticated && (
          <Link to="/" className="auth-home-link">
            ← Back to homepage
          </Link>
        )}
      </section>
    </main>
  );
}
