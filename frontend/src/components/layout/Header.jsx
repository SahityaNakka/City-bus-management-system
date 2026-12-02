import { Bell, CheckCheck, ChevronRight, LogOut, Menu } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../../api/engagement";
import DemoBanner from "../common/DemoBanner";
import { useAuth } from "../../hooks/useAuth";
import { formatDateTime, formatLabel } from "../../utils/formatters";

export default function Header({ section, title, onToggleSidebar }) {
  const { user, logout } = useAuth();
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const dropdownRef = useRef(null);

  const loadNotifications = useCallback(async () => {
    if (!user?.id) return;
    try {
      const res = await fetchNotifications({ limit: 15 });
      setNotifications(res.items || []);
      setUnreadCount(res.unread_count || 0);
    } catch {
      // Non-blocking notification fetch
    }
  }, [user?.id]);

  useEffect(() => {
    loadNotifications();
    const onUpdate = () => loadNotifications();
    window.addEventListener("focus", onUpdate);
    window.addEventListener("cbms:trips-updated", onUpdate);
    window.addEventListener("cbms:notifications-updated", onUpdate);
    return () => {
      window.removeEventListener("focus", onUpdate);
      window.removeEventListener("cbms:trips-updated", onUpdate);
      window.removeEventListener("cbms:notifications-updated", onUpdate);
    };
  }, [loadNotifications]);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setNotifOpen(false);
      }
    }
    if (notifOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [notifOpen]);

  async function handleMarkRead(id) {
    try {
      await markNotificationRead(id);
      loadNotifications();
    } catch {
      // Ignore error
    }
  }

  async function handleMarkAllRead() {
    try {
      await markAllNotificationsRead();
      loadNotifications();
    } catch {
      // Ignore error
    }
  }

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="btn btn-secondary btn-sm mobile-menu-btn"
          onClick={onToggleSidebar}
          aria-label="Toggle navigation"
        >
          <Menu size={18} />
        </button>

        <nav className="breadcrumb" aria-label="Breadcrumb">
          <span className="breadcrumb-root">MetroTransit</span>
          <ChevronRight size={14} className="breadcrumb-sep" />
          <span className="breadcrumb-section">{section}</span>
          <ChevronRight size={14} className="breadcrumb-sep" />
          <span className="breadcrumb-current">{title}</span>
        </nav>
      </div>

      <div className="topbar-right">
        <DemoBanner user={user} />

        {user && (
          <div style={{ position: "relative" }} ref={dropdownRef}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setNotifOpen((prev) => !prev);
                loadNotifications();
              }}
              aria-label="Notifications"
              style={{ position: "relative" }}
            >
              <Bell size={15} />
              {unreadCount > 0 && (
                <span
                  className="tabular"
                  style={{
                    background: "#dc2626",
                    color: "#fff",
                    fontSize: 10.5,
                    fontWeight: 700,
                    borderRadius: 999,
                    padding: "1px 5px",
                    marginLeft: 2,
                  }}
                >
                  {unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div
                style={{
                  position: "absolute",
                  right: 0,
                  top: "calc(100% + 8px)",
                  width: 340,
                  maxWidth: "90vw",
                  background: "#ffffff",
                  border: "1px solid var(--border)",
                  borderRadius: 12,
                  boxShadow: "0 14px 36px rgba(15, 23, 42, 0.14)",
                  zIndex: 60,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "10px 14px",
                    borderBottom: "1px solid var(--border)",
                    background: "var(--bg-app)",
                  }}
                >
                  <strong style={{ fontSize: 13 }}>Alerts &amp; Notifications</strong>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={handleMarkAllRead}
                      style={{ fontSize: 11.5, padding: "2px 6px" }}
                    >
                      <CheckCheck size={13} />
                      Mark all read
                    </button>
                  )}
                </div>

                <div style={{ maxHeight: 300, overflowY: "auto" }}>
                  {notifications.length === 0 ? (
                    <div style={{ padding: 20, textAlign: "center", fontSize: 12.5, color: "var(--text-muted)" }}>
                      No alerts yet.
                    </div>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        onClick={() => !n.is_read && handleMarkRead(n.id)}
                        style={{
                          padding: "10px 14px",
                          borderBottom: "1px solid var(--border)",
                          background: n.is_read ? "#ffffff" : "#eff6ff",
                          cursor: n.is_read ? "default" : "pointer",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 6, marginBottom: 2 }}>
                          <strong style={{ fontSize: 12.5, color: "var(--navy)" }}>{n.title}</strong>
                          {!n.is_read && (
                            <span style={{ width: 7, height: 7, borderRadius: 999, background: "#2563eb", marginTop: 4 }} />
                          )}
                        </div>
                        <div style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.4 }}>
                          {n.message}
                        </div>
                        <div style={{ fontSize: 10.5, color: "var(--text-muted)", marginTop: 4 }}>
                          {formatDateTime(n.created_at)}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div style={{ padding: "8px 14px", borderTop: "1px solid var(--border)", textAlign: "right" }}>
                  <Link
                    to="/alerts-feedback"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setNotifOpen(false)}
                    style={{ fontSize: 12 }}
                  >
                    Open Alerts &amp; Support Center »
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}

        {user && <span className="role-pill">{formatLabel(user.role)}</span>}
        <button type="button" className="btn btn-secondary btn-sm" onClick={logout}>
          <LogOut size={15} />
          Logout
        </button>
      </div>
    </header>
  );
}
