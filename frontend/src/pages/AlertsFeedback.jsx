import { AlertTriangle, Bell, CheckCircle2, MessageSquarePlus, Star } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { fetchMyBookings } from "../api/bookings";
import { extractErrorMessage } from "../api/client";
import {
  createIncident,
  fetchFeedback,
  fetchIncidents,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  respondFeedback,
  submitFeedback,
  updateIncident,
} from "../api/engagement";
import { fetchTrips } from "../api/trips";
import DataTable from "../components/common/DataTable";
import FormField from "../components/common/FormField";
import StatusBadge from "../components/common/StatusBadge";
import { useAuth } from "../hooks/useAuth";
import { usePagination } from "../hooks/usePagination";
import { formatDateTime, formatLabel } from "../utils/formatters";
import { ROLES } from "../utils/roles";

const INCIDENT_TYPES = ["breakdown", "accident", "medical", "traffic_block", "passenger_issue", "other"];
const INCIDENT_SEVERITIES = ["low", "medium", "high", "critical"];
const FEEDBACK_CATEGORIES = ["punctuality", "cleanliness", "driver_behavior", "comfort", "ticketing"];

export default function AlertsFeedback() {
  const { user } = useAuth();
  const role = user?.role;
  const isPassenger = role === ROLES.PASSENGER;
  const canViewIncidents = [
    ROLES.ADMIN,
    ROLES.TRANSPORT_MANAGER,
    ROLES.DISPATCHER,
    ROLES.DRIVER,
    ROLES.AUDITOR,
  ].includes(role);
  const canManageIncidents = [ROLES.ADMIN, ROLES.TRANSPORT_MANAGER, ROLES.DISPATCHER].includes(role);
  const canReportIncident = [ROLES.ADMIN, ROLES.TRANSPORT_MANAGER, ROLES.DISPATCHER, ROLES.DRIVER].includes(role);
  const canViewFeedback = [ROLES.PASSENGER, ROLES.ADMIN, ROLES.TRANSPORT_MANAGER, ROLES.AUDITOR].includes(role);
  const canRespondFeedback = [ROLES.ADMIN, ROLES.TRANSPORT_MANAGER].includes(role);

  const [activeTab, setActiveTab] = useState("notifications");
  const [banner, setBanner] = useState(null);

  // Notifications
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifLoading, setNotifLoading] = useState(true);

  // Incidents
  const incPag = usePagination(10);
  const [incidents, setIncidents] = useState([]);
  const [incLoading, setIncLoading] = useState(false);
  const [incError, setIncError] = useState(null);
  const [trips, setTrips] = useState([]);
  const [showIncModal, setShowIncModal] = useState(false);
  const [incForm, setIncForm] = useState({
    trip_id: "",
    incident_type: "traffic_block",
    severity: "medium",
    location_note: "",
    description: "",
  });
  const [resolveTarget, setResolveTarget] = useState(null);
  const [resolveStatus, setResolveStatus] = useState("resolved");
  const [resolveNotes, setResolveNotes] = useState("");

  // Feedback
  const fbPag = usePagination(10);
  const [feedbackRows, setFeedbackRows] = useState([]);
  const [fbLoading, setFbLoading] = useState(false);
  const [fbError, setFbError] = useState(null);
  const [myBookings, setMyBookings] = useState([]);
  const [showFbModal, setShowFbModal] = useState(false);
  const [fbForm, setFbForm] = useState({
    booking_id: "",
    rating: 5,
    category: "punctuality",
    comment: "",
  });
  const [replyTarget, setReplyTarget] = useState(null);
  const [replyText, setReplyText] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState(null);

  const loadNotifications = useCallback(async () => {
    setNotifLoading(true);
    try {
      const res = await fetchNotifications({ limit: 50 });
      setNotifications(res.items || []);
      setUnreadCount(res.unread_count || 0);
    } finally {
      setNotifLoading(false);
    }
  }, []);

  const loadIncidents = useCallback(async () => {
    if (!canViewIncidents) return;
    setIncLoading(true);
    setIncError(null);
    try {
      const res = await fetchIncidents({ page: incPag.page, page_size: incPag.pageSize });
      setIncidents(res.items || []);
      incPag.updateMeta(res);
    } catch (err) {
      setIncError(extractErrorMessage(err, "Failed to load incidents"));
    } finally {
      setIncLoading(false);
    }
  }, [canViewIncidents, incPag.page, incPag.pageSize, incPag.updateMeta]);

  const loadFeedback = useCallback(async () => {
    if (!canViewFeedback) return;
    setFbLoading(true);
    setFbError(null);
    try {
      const res = await fetchFeedback({ page: fbPag.page, page_size: fbPag.pageSize });
      setFeedbackRows(res.items || []);
      fbPag.updateMeta(res);
    } catch (err) {
      setFbError(extractErrorMessage(err, "Failed to load feedback"));
    } finally {
      setFbLoading(false);
    }
  }, [canViewFeedback, fbPag.page, fbPag.pageSize, fbPag.updateMeta]);

  useEffect(() => {
    loadNotifications();
    if (canViewIncidents) {
      loadIncidents();
      fetchTrips({ page: 1, page_size: 40, mine: role === ROLES.DRIVER })
        .then((r) => setTrips(r.items || []))
        .catch(() => {});
    }
    if (canViewFeedback) {
      loadFeedback();
      if (isPassenger) {
        fetchMyBookings({ page: 1, page_size: 25 })
          .then((r) => setMyBookings(r.items || []))
          .catch(() => {});
      }
    }
  }, [loadNotifications, loadIncidents, loadFeedback, canViewIncidents, canViewFeedback, isPassenger, role]);

  async function handleReadOne(id) {
    await markNotificationRead(id);
    loadNotifications();
    window.dispatchEvent(new CustomEvent("cbms:notifications-updated"));
  }

  async function handleReadAll() {
    await markAllNotificationsRead();
    loadNotifications();
    window.dispatchEvent(new CustomEvent("cbms:notifications-updated"));
  }

  async function handleSubmitIncident(e) {
    e.preventDefault();
    setSubmitting(true);
    setModalError(null);
    try {
      await createIncident({
        trip_id: incForm.trip_id ? Number(incForm.trip_id) : null,
        incident_type: incForm.incident_type,
        severity: incForm.severity,
        location_note: incForm.location_note.trim() || null,
        description: incForm.description.trim(),
      });
      setShowIncModal(false);
      setBanner({ type: "success", text: "Emergency / incident alert submitted and operations notified." });
      loadIncidents();
      loadNotifications();
      window.dispatchEvent(new CustomEvent("cbms:notifications-updated"));
    } catch (err) {
      setModalError(extractErrorMessage(err, "Failed to submit incident"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateIncident(e) {
    e.preventDefault();
    if (!resolveTarget) return;
    setSubmitting(true);
    try {
      await updateIncident(resolveTarget.id, {
        status: resolveStatus,
        resolution_notes: resolveNotes.trim() || null,
      });
      setResolveTarget(null);
      setBanner({ type: "success", text: `Incident #${resolveTarget.id} updated.` });
      loadIncidents();
    } catch (err) {
      setBanner({ type: "error", text: extractErrorMessage(err, "Failed to update incident") });
      setResolveTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitFeedback(e) {
    e.preventDefault();
    setSubmitting(true);
    setModalError(null);
    try {
      await submitFeedback({
        booking_id: fbForm.booking_id ? Number(fbForm.booking_id) : null,
        rating: Number(fbForm.rating),
        category: fbForm.category,
        comment: fbForm.comment.trim(),
      });
      setShowFbModal(false);
      setBanner({ type: "success", text: "Thank you! Your feedback and rating have been recorded." });
      loadFeedback();
    } catch (err) {
      setModalError(extractErrorMessage(err, "Failed to submit feedback"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReplyFeedback(e) {
    e.preventDefault();
    if (!replyTarget) return;
    setSubmitting(true);
    try {
      await respondFeedback(replyTarget.id, replyText.trim());
      setReplyTarget(null);
      setBanner({ type: "success", text: "Response sent to passenger." });
      loadFeedback();
    } catch (err) {
      setBanner({ type: "error", text: extractErrorMessage(err, "Failed to reply") });
      setReplyTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  const incidentCols = [
    { key: "incident_type", label: "Type", render: (r) => <strong>{formatLabel(r.incident_type)}</strong> },
    { key: "severity", label: "Severity", render: (r) => <StatusBadge status={r.severity} /> },
    { key: "trip_code", label: "Trip / Bus", render: (r) => `${r.trip_code || "General"} • ${r.bus_number || "—"}` },
    {
      key: "description",
      label: "Description",
      render: (r) => (
        <div style={{ maxWidth: 280 }}>
          <div>{r.description}</div>
          {r.location_note && <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Loc: {r.location_note}</div>}
        </div>
      ),
    },
    { key: "reported_by_name", label: "Reported By" },
    { key: "status", label: "Status", render: (r) => <StatusBadge status={r.status} /> },
    ...(canManageIncidents
      ? [
          {
            key: "actions",
            label: "Actions",
            render: (r) =>
              r.status !== "resolved" ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setResolveTarget(r);
                    setResolveStatus("resolved");
                    setResolveNotes(r.resolution_notes || "");
                  }}
                >
                  Update / Resolve
                </button>
              ) : (
                <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{r.resolution_notes || "Resolved"}</span>
              ),
          },
        ]
      : []),
  ];

  const feedbackCols = [
    { key: "passenger_name", label: "Passenger" },
    { key: "trip_code", label: "Trip / Booking", render: (r) => `${r.trip_code || "General"} ${r.booking_reference ? `(${r.booking_reference})` : ""}` },
    {
      key: "rating",
      label: "Rating",
      tabular: true,
      render: (r) => (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontWeight: 700, color: "#b45309" }}>
          <Star size={14} fill="#f59e0b" color="#f59e0b" />
          {r.rating}/5
        </span>
      ),
    },
    { key: "category", label: "Category", render: (r) => formatLabel(r.category) },
    {
      key: "comment",
      label: "Feedback & Staff Reply",
      render: (r) => (
        <div style={{ maxWidth: 320 }}>
          <div>{r.comment}</div>
          {r.staff_response && (
            <div style={{ fontSize: 12, color: "#1d4ed8", marginTop: 4 }}>
              <strong>Reply:</strong> {r.staff_response}
            </div>
          )}
        </div>
      ),
    },
    { key: "status", label: "Status", render: (r) => <StatusBadge status={r.status} /> },
    ...(canRespondFeedback
      ? [
          {
            key: "actions",
            label: "Actions",
            render: (r) => (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setReplyTarget(r);
                  setReplyText(r.staff_response || "");
                }}
              >
                {r.staff_response ? "Edit Reply" : "Respond"}
              </button>
            ),
          },
        ]
      : []),
  ];

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>Alerts, Incidents &amp; Passenger Feedback</h2>
          <p>Delay/cancellation alerts, driver incident reporting, and passenger trip ratings.</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {canReportIncident && (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                setIncForm({ trip_id: "", incident_type: "traffic_block", severity: "medium", location_note: "", description: "" });
                setModalError(null);
                setShowIncModal(true);
              }}
            >
              <AlertTriangle size={15} />
              Report Incident / Alert
            </button>
          )}
          {isPassenger && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setFbForm({ booking_id: myBookings[0]?.id ? String(myBookings[0].id) : "", rating: 5, category: "punctuality", comment: "" });
                setModalError(null);
                setShowFbModal(true);
              }}
            >
              <MessageSquarePlus size={15} />
              Submit Feedback / Rating
            </button>
          )}
        </div>
      </div>

      {banner && (
        <div
          className={banner.type === "error" ? "alert-error" : "alert-success"}
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
        >
          <span>{banner.text}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setBanner(null)}>Dismiss</button>
        </div>
      )}

      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
        <button
          type="button"
          className={`btn ${activeTab === "notifications" ? "btn-primary" : "btn-secondary"}`}
          onClick={() => setActiveTab("notifications")}
        >
          <Bell size={15} />
          Notifications ({unreadCount} unread)
        </button>
        {canViewIncidents && (
          <button
            type="button"
            className={`btn ${activeTab === "incidents" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setActiveTab("incidents")}
          >
            <AlertTriangle size={15} />
            Incidents &amp; Emergency Alerts
          </button>
        )}
        {canViewFeedback && (
          <button
            type="button"
            className={`btn ${activeTab === "feedback" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setActiveTab("feedback")}
          >
            <Star size={15} />
            {isPassenger ? "My Feedback & Ratings" : "Passenger Feedback & Ratings"}
          </button>
        )}
      </div>

      {activeTab === "notifications" && (
        <div className="card">
          <div className="card-header">
            <h3>My Alerts &amp; Notifications</h3>
            {unreadCount > 0 && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleReadAll}>
                Mark all as read
              </button>
            )}
          </div>
          <div className="card-body">
            {notifLoading ? (
              <p style={{ color: "var(--text-muted)" }}>Loading notifications...</p>
            ) : notifications.length === 0 ? (
              <p style={{ color: "var(--text-muted)", margin: 0 }}>No notifications for your account.</p>
            ) : (
              <div style={{ display: "grid", gap: 10 }}>
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    style={{
                      padding: "12px 14px",
                      borderRadius: 10,
                      border: "1px solid var(--border)",
                      background: n.is_read ? "#ffffff" : "#eff6ff",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 12,
                    }}
                  >
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                        <strong>{n.title}</strong>
                        <StatusBadge status={n.severity} />
                        <span className="badge badge-neutral" style={{ fontSize: 10.5 }}>{formatLabel(n.category)}</span>
                      </div>
                      <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>{n.message}</div>
                      <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 4 }}>
                        {formatDateTime(n.created_at)}
                      </div>
                    </div>
                    {!n.is_read && (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleReadOne(n.id)}>
                        <CheckCircle2 size={13} />
                        Mark Read
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "incidents" && canViewIncidents && (
        <DataTable
          columns={incidentCols}
          rows={incidents}
          loading={incLoading}
          error={incError}
          onRetry={loadIncidents}
          page={incPag.page}
          pageSize={incPag.pageSize}
          totalPages={incPag.totalPages}
          total={incPag.total}
          onPageChange={incPag.setPage}
        />
      )}

      {activeTab === "feedback" && canViewFeedback && (
        <DataTable
          columns={feedbackCols}
          rows={feedbackRows}
          loading={fbLoading}
          error={fbError}
          onRetry={loadFeedback}
          page={fbPag.page}
          pageSize={fbPag.pageSize}
          totalPages={fbPag.totalPages}
          total={fbPag.total}
          onPageChange={fbPag.setPage}
        />
      )}

      {showIncModal && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header">
              <h3>Report Operational Incident / Alert</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowIncModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSubmitIncident}>
              <div className="modal-body">
                {modalError && <div className="alert-error">{modalError}</div>}
                <div className="form-grid">
                  <FormField label="Incident Type" required>
                    <select
                      className="select"
                      value={incForm.incident_type}
                      onChange={(e) => setIncForm((p) => ({ ...p, incident_type: e.target.value }))}
                    >
                      {INCIDENT_TYPES.map((t) => (
                        <option key={t} value={t}>{formatLabel(t)}</option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Severity" required>
                    <select
                      className="select"
                      value={incForm.severity}
                      onChange={(e) => setIncForm((p) => ({ ...p, severity: e.target.value }))}
                    >
                      {INCIDENT_SEVERITIES.map((s) => (
                        <option key={s} value={s}>{formatLabel(s)}</option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Related Trip (optional)">
                    <select
                      className="select"
                      value={incForm.trip_id}
                      onChange={(e) => setIncForm((p) => ({ ...p, trip_id: e.target.value }))}
                    >
                      <option value="">General / Not trip-specific</option>
                      {trips.map((t) => (
                        <option key={t.id} value={t.id}>{t.trip_code} ({t.route_code})</option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Location / Stop Note">
                    <input
                      className="input"
                      value={incForm.location_note}
                      onChange={(e) => setIncForm((p) => ({ ...p, location_note: e.target.value }))}
                      placeholder="e.g., Ameerpet Junction"
                    />
                  </FormField>
                </div>
                <FormField label="Description" required>
                  <textarea
                    className="textarea"
                    rows={3}
                    value={incForm.description}
                    onChange={(e) => setIncForm((p) => ({ ...p, description: e.target.value }))}
                    required
                  />
                </FormField>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowIncModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-danger" disabled={submitting}>
                  {submitting ? "Submitting..." : "Submit Alert"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {resolveTarget && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <h3>Update Incident #{resolveTarget.id}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setResolveTarget(null)}>✕</button>
            </div>
            <form onSubmit={handleUpdateIncident}>
              <div className="modal-body">
                <FormField label="Status" required>
                  <select className="select" value={resolveStatus} onChange={(e) => setResolveStatus(e.target.value)}>
                    <option value="investigating">Investigating</option>
                    <option value="resolved">Resolved</option>
                  </select>
                </FormField>
                <FormField label="Resolution Notes">
                  <textarea className="textarea" rows={3} value={resolveNotes} onChange={(e) => setResolveNotes(e.target.value)} />
                </FormField>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setResolveTarget(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>Save</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showFbModal && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 500 }}>
            <div className="modal-header">
              <h3>Submit Trip Feedback &amp; Rating</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowFbModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSubmitFeedback}>
              <div className="modal-body">
                {modalError && <div className="alert-error">{modalError}</div>}
                {myBookings.length > 0 && (
                  <FormField label="Related Booking (optional)">
                    <select
                      className="select"
                      value={fbForm.booking_id}
                      onChange={(e) => setFbForm((p) => ({ ...p, booking_id: e.target.value }))}
                    >
                      <option value="">General Service Feedback</option>
                      {myBookings.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.booking_reference} — {b.trip_code} ({b.route_code})
                        </option>
                      ))}
                    </select>
                  </FormField>
                )}
                <div className="form-grid">
                  <FormField label="Rating (1–5 Stars)" required>
                    <select
                      className="select"
                      value={fbForm.rating}
                      onChange={(e) => setFbForm((p) => ({ ...p, rating: Number(e.target.value) }))}
                    >
                      {[5, 4, 3, 2, 1].map((n) => (
                        <option key={n} value={n}>{n} Star{n > 1 ? "s" : ""}</option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Category" required>
                    <select
                      className="select"
                      value={fbForm.category}
                      onChange={(e) => setFbForm((p) => ({ ...p, category: e.target.value }))}
                    >
                      {FEEDBACK_CATEGORIES.map((c) => (
                        <option key={c} value={c}>{formatLabel(c)}</option>
                      ))}
                    </select>
                  </FormField>
                </div>
                <FormField label="Your Comments" required>
                  <textarea
                    className="textarea"
                    rows={3}
                    value={fbForm.comment}
                    onChange={(e) => setFbForm((p) => ({ ...p, comment: e.target.value }))}
                    placeholder="Share experience with punctuality, cleanliness, comfort..."
                    required
                  />
                </FormField>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowFbModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? "Submitting..." : "Submit Feedback"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {replyTarget && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <h3>Respond to Feedback #{replyTarget.id}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReplyTarget(null)}>✕</button>
            </div>
            <form onSubmit={handleReplyFeedback}>
              <div className="modal-body">
                <FormField label="Official Response" required>
                  <textarea
                    className="textarea"
                    rows={3}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    required
                  />
                </FormField>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setReplyTarget(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>Send Reply</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
