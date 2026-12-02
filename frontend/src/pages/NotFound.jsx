import { Link } from "react-router-dom";

export default function NotFound() {
  return (
    <div
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        background: "#081229",
        padding: 24,
      }}
    >
      <div className="login-card" style={{ textAlign: "center" }}>
        <h1 style={{ fontSize: 44, margin: "0 0 8px", color: "var(--primary)" }} className="tabular">
          404
        </h1>
        <h2 style={{ margin: "0 0 8px", color: "var(--navy)" }}>Page Not Found</h2>
        <p style={{ color: "var(--text-secondary)", marginBottom: 20 }}>
          The route you requested does not exist in MetroTransit.
        </p>
        <Link to="/dashboard" className="btn btn-primary">
          Back to Dashboard
        </Link>
      </div>
    </div>
  );
}
