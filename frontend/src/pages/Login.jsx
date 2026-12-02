import {
  ArrowRight,
  Bus,
  Eye,
  EyeOff,
  GitBranch,
  Loader2,
  Lock,
  Mail,
  Route,
  Shield,
  ShieldCheck,
  Ticket,
  Users,
} from "lucide-react";
import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { extractErrorMessage } from "../api/client";
import FormField from "../components/common/FormField";
import { useAuth } from "../hooks/useAuth";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "../utils/constants";

export default function Login() {
  const { isAuthenticated, login, register } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("admin@citybus.com");
  const [password, setPassword] = useState(DEMO_PASSWORD);
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login({ email, password });
      } else {
        await register({ email, password, full_name: fullName, phone: phone || null });
      }
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(extractErrorMessage(err, "Authentication failed"));
    } finally {
      setSubmitting(false);
    }
  }

  function handleRoleSelect(selectedEmail) {
    if (!selectedEmail) return;
    setMode("login");
    setEmail(selectedEmail);
    setPassword(DEMO_PASSWORD);
    setError(null);
  }

  return (
    <div className="login-split">
      {/* Left Panel — Clean City Bus Hero */}
      <div className="login-hero">
        <div className="login-hero-grid" />

        <div className="login-hero-content">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div className="sidebar-brand-icon">
                <Bus size={22} />
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 17, color: "#ffffff" }}>
                  City Bus Management System
                </div>
                <div style={{ fontSize: 12, color: "#cbd5e1" }}>MetroTransit</div>
              </div>
            </div>
            <span className="demo-pill-badge" style={{ border: "1px solid rgba(255,255,255,0.16)" }}>
              <span className="demo-pill-dot" />
              DEMO / NOT LIVE TRANSIT
            </span>
          </div>

          <div className="login-hero-badge">TRANSIT OPERATIONS SUITE</div>

          <h2>
            City Bus{" "}
            <span className="login-hero-highlight">Operations &amp; Ticketing</span>{" "}
            Management
          </h2>
          <p style={{ color: "#e2e8f0", fontSize: 15, margin: 0, maxWidth: 520, lineHeight: 1.6 }}>
            Centralized platform for managing bus routes, stops, schedules, fleet assignments, demo bookings, and operational reports.
          </p>
        </div>

        <div className="login-hero-bottom">
          <div className="login-stat-strip tabular">
            <span>
              <strong>7</strong> Role Workspaces
            </span>
            <span className="login-stat-divider" aria-hidden="true" />
            <span>
              <strong>100%</strong> Conflict-Checked
            </span>
            <span className="login-stat-divider" aria-hidden="true" />
            <span>Audit Logged</span>
          </div>

          <div className="login-modules-grid">
            <div className="login-module-card">
              <div className="login-module-icon login-module-icon-blue">
                <Route size={16} />
              </div>
              <div className="login-module-title">Routes &amp; Schedules</div>
              <div className="login-module-desc">
                Ordered stops, fare rules &amp; trip generation
              </div>
            </div>

            <div className="login-module-card">
              <div className="login-module-icon login-module-icon-amber">
                <GitBranch size={16} />
              </div>
              <div className="login-module-title">Smart Dispatch</div>
              <div className="login-module-desc">
                Conflict-checked bus &amp; driver assignments
              </div>
            </div>

            <div className="login-module-card">
              <div className="login-module-icon login-module-icon-emerald">
                <Ticket size={16} />
              </div>
              <div className="login-module-title">Ticketing &amp; Reports</div>
              <div className="login-module-desc">
                Capacity-safe demo bookings &amp; audit logs
              </div>
            </div>
          </div>

          <div className="login-hero-footer">
            MetroTransit Training &amp; Demo Environment • Fictional Corridors &amp; Sample Records
          </div>
        </div>
      </div>

      {/* Right Panel — Uncluttered 100vh Login Card */}
      <div className="login-form-pane">
        <div className="login-form-dots" aria-hidden="true" />
        <div className="login-card">
          <div className="login-card-accent" />
          <div className="login-card-body">
          <div className="auth-mode-switcher">
            <button
              type="button"
              className={`auth-mode-tab ${mode === "login" ? "active" : ""}`}
              onClick={() => {
                setMode("login");
                setError(null);
              }}
            >
              <Shield size={14} color="#2563eb" />
              Sign In
            </button>
            <button
              type="button"
              className={`auth-mode-tab ${mode === "register" ? "active" : ""}`}
              onClick={() => {
                setMode("register");
                setEmail("");
                setPassword("");
                setError(null);
              }}
            >
              Passenger Sign Up
            </button>
          </div>

          <div style={{ marginBottom: 16 }}>
            <h1 style={{ margin: "0 0 4px", fontSize: 22, fontWeight: 700, color: "#0f172a", letterSpacing: "-0.02em" }}>
              {mode === "login" ? "Sign in to your account" : "Create passenger account"}
            </h1>
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>
              {mode === "login"
                ? "Sign in to open your role-specific workspace."
                : "Register a fictional demo passenger account to book published trips."}
            </p>
          </div>

          {error && <div className="alert-error">{error}</div>}

          <form onSubmit={handleSubmit}>
            {mode === "register" && (
              <div className="form-grid">
                <FormField label="Full Name" required>
                  <input
                    className="input login-input"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ananya Sharma"
                    required
                  />
                </FormField>
                <FormField label="Demo Contact">
                  <input
                    className="input login-input"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91-90000-00199"
                  />
                </FormField>
              </div>
            )}

            <FormField label="Email Address" required>
              <div className="input-icon-wrap">
                <Mail size={16} className="input-leading-icon" />
                <input
                  type="email"
                  className="input login-input with-leading"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@citybus.com"
                  required
                />
              </div>
            </FormField>

            <FormField label="Password" required>
              <div className="input-icon-wrap">
                <Lock size={16} className="input-leading-icon" />
                <input
                  type={showPassword ? "text" : "password"}
                  className="input login-input with-leading with-trailing"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  required
                />
                <button
                  type="button"
                  className="input-trailing-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </FormField>

            <button
              type="submit"
              className="btn btn-metro-cta"
              style={{ width: "100%", marginTop: 4 }}
              disabled={submitting}
            >
              {submitting ? (
                <>
                  <Loader2 size={16} className="spin" />
                  Signing in...
                </>
              ) : mode === "login" ? (
                <>
                  Sign In
                  <ArrowRight size={16} />
                </>
              ) : (
                <>
                  Create Demo Account
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          </form>

          {/* Compact Quick-Fill Demo Role Selector */}
          <div className="login-credentials-box">
            <div className="login-credentials-head">
              <label
                htmlFor="demo-role-select"
                style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700, color: "#0f172a" }}
              >
                <Users size={14} color="#2563eb" />
                Quick-Fill Demo Role
              </label>
              <span className="login-password-chip tabular">
                Password: <code>{DEMO_PASSWORD}</code>
              </span>
            </div>
            <select
              id="demo-role-select"
              className="select"
              value={DEMO_ACCOUNTS.some((a) => a.email === email) ? email : ""}
              onChange={(e) => handleRoleSelect(e.target.value)}
            >
              <option value="" disabled>
                Choose a role to fill credentials...
              </option>
              {DEMO_ACCOUNTS.map((acc) => (
                <option key={acc.email} value={acc.email}>
                  {acc.label} — {acc.email}
                </option>
              ))}
            </select>
          </div>

          <div className="login-security-footer">
            <ShieldCheck size={16} color="#166534" style={{ flexShrink: 0 }} />
            <span>
              Protected by bcrypt hashing &amp; server-side role-based access control.
            </span>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
