import { QrCode, ShieldCheck, Ticket } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  cancelBooking,
  fetchBookings,
  fetchMyBookings,
  updateBookingStatus,
  verifyTicketCode,
} from "../api/bookings";
import { extractErrorMessage } from "../api/client";
import ConfirmDialog from "../components/common/ConfirmDialog";
import DataTable from "../components/common/DataTable";
import FilterBar from "../components/common/FilterBar";
import FormField from "../components/common/FormField";
import StatusBadge from "../components/common/StatusBadge";
import TicketQrCode from "../components/common/TicketQrCode";
import { RouteBadge } from "../components/common/TransitWidgets";
import { useAuth } from "../hooks/useAuth";
import { usePagination } from "../hooks/usePagination";
import { BOOKING_STATUSES, CANCELLATION_CUTOFF_MINUTES } from "../utils/constants";
import { formatCurrency, formatDateTime, formatLabel } from "../utils/formatters";
import { ROLES } from "../utils/roles";
import { notifyTripsUpdated } from "../utils/transitCalculator";

export default function Bookings() {
  const { user } = useAuth();
  const isPassenger = user?.role === ROLES.PASSENGER;
  const isStaff = [ROLES.ADMIN, ROLES.BOOKING_CLERK].includes(user?.role);
  const canVerifyTicket = [ROLES.ADMIN, ROLES.BOOKING_CLERK, ROLES.DISPATCHER].includes(user?.role);
  const canModify = isStaff || isPassenger;
  const { page, pageSize, total, totalPages, setPage, updateMeta, resetPage } = usePagination(10);

  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [banner, setBanner] = useState(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [actionTarget, setActionTarget] = useState(null);
  const [actionStatus, setActionStatus] = useState("completed");
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState("");
  const [ticketTarget, setTicketTarget] = useState(null);
  const [showVerifyModal, setShowVerifyModal] = useState(false);
  const [verifyCode, setVerifyCode] = useState("");
  const [verifyMarkBoarded, setVerifyMarkBoarded] = useState(true);
  const [verifyResult, setVerifyResult] = useState(null);
  const [verifyError, setVerifyError] = useState(null);
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    setBookings([]);
    setBanner(null);
    setTicketTarget(null);
    setCancelTarget(null);
    setActionTarget(null);
  }, [user?.id]);

  const loadBookings = useCallback(async () => {
    if (!user?.id) {
      setBookings([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const fetcher = isPassenger ? fetchMyBookings : fetchBookings;
      const data = await fetcher({
        page,
        page_size: pageSize,
        search: search || undefined,
        status: statusFilter || undefined,
      });
      setBookings(data.items || []);
      updateMeta(data);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to load bookings"));
    } finally {
      setLoading(false);
    }
  }, [user?.id, isPassenger, page, pageSize, search, statusFilter, updateMeta]);

  useEffect(() => {
    loadBookings();
  }, [loadBookings]);

  async function handleConfirmStatus() {
    if (!actionTarget) return;
    setProcessing(true);
    try {
      await updateBookingStatus(actionTarget.id, actionStatus);
      setBanner({
        type: "success",
        text: `Booking ${actionTarget.booking_reference} marked as ${formatLabel(actionStatus)}.`,
      });
      setActionTarget(null);
      loadBookings();
    } catch (err) {
      setBanner({ type: "error", text: extractErrorMessage(err, "Failed to update booking status") });
      setActionTarget(null);
    } finally {
      setProcessing(false);
    }
  }

  async function handleVerifySubmit(e) {
    e.preventDefault();
    if (!verifyCode.trim()) return;
    setProcessing(true);
    setVerifyError(null);
    setVerifyResult(null);
    try {
      const res = await verifyTicketCode(verifyCode.trim(), verifyMarkBoarded);
      setVerifyResult(res);
      loadBookings();
    } catch (err) {
      setVerifyError(extractErrorMessage(err, "Ticket verification failed"));
    } finally {
      setProcessing(false);
    }
  }

  async function handleConfirmCancel(e) {
    e.preventDefault();
    if (!cancelTarget) return;
    setProcessing(true);
    try {
      await cancelBooking(cancelTarget.id, cancelReason || null);
      setBanner({
        type: "success",
        text: `Booking ${cancelTarget.booking_reference} cancelled and seats released.`,
      });
      setCancelTarget(null);
      setCancelReason("");
      notifyTripsUpdated();
      loadBookings();
    } catch (err) {
      setBanner({ type: "error", text: extractErrorMessage(err, "Cancellation rejected") });
      setCancelTarget(null);
    } finally {
      setProcessing(false);
    }
  }

  async function handleVerifySubmit(e) {
    e.preventDefault();
    if (!verifyCode.trim()) return;
    setProcessing(true);
    setVerifyError(null);
    setVerifyResult(null);
    try {
      const res = await verifyTicketCode(verifyCode.trim(), verifyMarkBoarded);
      setVerifyResult(res);
      loadBookings();
    } catch (err) {
      setVerifyError(extractErrorMessage(err, "Ticket verification failed"));
    } finally {
      setProcessing(false);
    }
  }

  const columns = [
    {
      key: "booking_reference",
      label: "Reference",
      tabular: true,
      render: (row) => <strong>{row.booking_reference}</strong>,
    },
    ...(isPassenger
      ? []
      : [
          {
            key: "passenger_name",
            label: "Passenger",
            render: (row) => (
              <div>
                <div style={{ fontWeight: 500 }}>{row.passenger_name}</div>
                <div style={{ fontSize: 12, color: "var(--text-muted)", textTransform: "capitalize" }}>
                  {row.passenger_type}
                </div>
              </div>
            ),
          },
        ]),
    {
      key: "trip_code",
      label: "Trip / Route",
      tabular: true,
      render: (row) => (
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <RouteBadge code={row.route_code} />
            <strong>{row.trip_code}</strong>
            {row.trip_status === "cancelled" && (
              <span className="badge badge-rose" style={{ fontSize: 10.5 }}>
                Trip Cancelled
              </span>
            )}
          </div>
          <div style={{ fontSize: 12, color: "var(--navy)", fontWeight: 600, marginTop: 2 }}>
            {row.boarding_stop_name || row.origin} → {row.alighting_stop_name || row.destination}
            {row.travel_distance_km ? ` (${row.travel_distance_km} km)` : ""}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 1 }}>
            Board: {formatDateTime(row.boarding_time || row.scheduled_departure)}
          </div>
        </div>
      ),
    },
    {
      key: "seat_count",
      label: isPassenger ? "Seats & Passengers" : "Seats",
      tabular: true,
      render: (row) => (
        <div>
          <div>{`${row.seat_count} seat(s) (${row.seat_numbers || "—"})`}</div>
          {isPassenger && row.passengers?.length > 0 && (
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
              {row.passengers.map((p) => `${p.seat_label}: ${p.name}`).join(" • ")}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "total_fare",
      label: "Fare & Payment",
      tabular: true,
      render: (row) => (
        <div>
          <div style={{ fontWeight: 600 }}>{formatCurrency(row.total_fare)}</div>
          <StatusBadge status={row.payment_status} />
        </div>
      ),
    },
    { key: "status", label: "Status", render: (row) => <StatusBadge status={row.status} /> },
    {
      key: "actions",
      label: "Actions",
      render: (row) => (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setTicketTarget(row)}
          >
            <Ticket size={13} />
            View Ticket / Passengers
          </button>
          {canModify && isStaff && row.status === "confirmed" && (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setActionTarget(row);
                  setActionStatus("completed");
                }}
              >
                Complete
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setActionTarget(row);
                  setActionStatus("no_show");
                }}
              >
                No-Show
              </button>
            </>
          )}
          {canModify && row.status === "confirmed" && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => {
                setCancelTarget(row);
                setCancelReason("");
              }}
            >
              Cancel
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <div className="page-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h2>{isPassenger ? "My Bookings & Tickets" : "Bookings & Tickets"}</h2>
            <span className="demo-pill-badge">
              <span className="demo-pill-dot" />
              DEMO / NOT LIVE TRANSIT
            </span>
          </div>
          <p>
            {isPassenger ? (
              <>
                View your personal reservations and demo tickets for{" "}
                <strong>{user?.full_name || user?.email}</strong>. Self-cancellation is permitted up to{" "}
                <strong>{CANCELLATION_CUTOFF_MINUTES} minutes</strong> before departure.
              </>
            ) : (
              <>
                Manage confirmed reservations and ticket issuance (no live payment gateway). Passenger self-cancellation is
                permitted up to <strong>{CANCELLATION_CUTOFF_MINUTES} minutes</strong> before departure.
              </>
            )}
          </p>
        </div>
        {canVerifyTicket && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setVerifyCode("");
              setVerifyResult(null);
              setVerifyError(null);
              setShowVerifyModal(true);
            }}
          >
            <QrCode size={15} />
            Verify Ticket (QR / Ref)
          </button>
        )}
      </div>

      {banner && (
        <div
          className={banner.type === "error" ? "alert-error" : "alert-success"}
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
        >
          <span>{banner.text}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setBanner(null)}>
            Dismiss
          </button>
        </div>
      )}

      <FilterBar
        onReset={() => {
          setSearch("");
          setStatusFilter("");
          resetPage();
        }}
      >
        <input
          className="input filter-input"
          placeholder={isPassenger ? "Search booking reference or trip..." : "Search reference, passenger, or trip..."}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            resetPage();
          }}
        />
        <select
          className="select filter-select"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            resetPage();
          }}
        >
          <option value="">All statuses</option>
          {BOOKING_STATUSES.map((st) => (
            <option key={st} value={st}>
              {formatLabel(st)}
            </option>
          ))}
        </select>
      </FilterBar>

      <DataTable
        columns={columns}
        rows={bookings}
        loading={loading}
        error={error}
        onRetry={loadBookings}
        page={page}
        pageSize={pageSize}
        totalPages={totalPages}
        total={total}
        onPageChange={setPage}
      />

      <ConfirmDialog
        open={Boolean(actionTarget)}
        title="Update Booking Status"
        message={
          actionTarget
            ? `Mark booking ${actionTarget.booking_reference} as "${formatLabel(actionStatus)}"?`
            : ""
        }
        confirmLabel="Confirm"
        loading={processing}
        onConfirm={handleConfirmStatus}
        onCancel={() => setActionTarget(null)}
      />

      {cancelTarget && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <h3>Cancel Booking {cancelTarget.booking_reference}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setCancelTarget(null)}
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleConfirmCancel}>
              <div className="modal-body">
                <p style={{ marginTop: 0, fontSize: 13, color: "var(--text-secondary)" }}>
                  Seats will be released back to the trip and fare payment marked as refunded.
                </p>
                <FormField label="Cancellation Reason">
                  <input
                    className="input"
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="e.g., Schedule change"
                  />
                </FormField>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setCancelTarget(null)}
                >
                  Keep Booking
                </button>
                <button type="submit" className="btn btn-danger" disabled={processing}>
                  {processing ? "Cancelling..." : "Confirm Cancellation"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {ticketTarget && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 620 }}>
            <div className="modal-header">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Ticket size={18} color="#2563eb" />
                <h3>Demo Ticket — {ticketTarget.booking_reference}</h3>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setTicketTarget(null)}
              >
                ✕
              </button>
            </div>
            <div className="modal-body">
              <div className="checkout-bus-strip" style={{ borderRadius: 10, marginBottom: 16 }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                    <RouteBadge code={ticketTarget.route_code} />
                    <strong>{ticketTarget.route_name}</strong>
                    <StatusBadge status={ticketTarget.status} />
                    <StatusBadge status={ticketTarget.payment_status} />
                  </div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--navy)" }}>
                    {ticketTarget.boarding_stop_name || ticketTarget.origin} →{" "}
                    {ticketTarget.alighting_stop_name || ticketTarget.destination}
                    {ticketTarget.travel_distance_km ? ` • ${ticketTarget.travel_distance_km} km` : ""}
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
                    Full Bus Corridor: {ticketTarget.origin} → {ticketTarget.destination}
                  </div>
                </div>
                <div className="tabular" style={{ fontSize: 12.5 }}>
                  <div>Trip: <strong>{ticketTarget.trip_code}</strong></div>
                  <div>Board: {formatDateTime(ticketTarget.boarding_time || ticketTarget.scheduled_departure)}</div>
                  <div>Est. Arrival: {formatDateTime(ticketTarget.expected_arrival_time || ticketTarget.scheduled_arrival)}</div>
                  {ticketTarget.bus_number && (
                    <div>
                      Bus: <strong>{ticketTarget.bus_number}</strong> •{" "}
                      {ticketTarget.bus_name || ticketTarget.bus_type || "Standard"}
                    </div>
                  )}
                  {ticketTarget.payment_reference && (
                    <div>
                      Payment: <strong>{ticketTarget.payment_method?.toUpperCase() || "DEMO"}</strong> ({ticketTarget.payment_reference})
                    </div>
                  )}
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: 16, alignItems: "center", marginBottom: 16 }}>
                <TicketQrCode
                  value={
                    ticketTarget.qr_payload ||
                    `CBMS|${ticketTarget.booking_reference}|${ticketTarget.trip_code}|S:${ticketTarget.seat_numbers || ""}`
                  }
                  size={104}
                />
                <div className="form-grid" style={{ marginBottom: 0 }}>
                  <div style={{ padding: "10px 12px", background: "var(--bg-app)", borderRadius: 8, border: "1px solid var(--border)" }}>
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Contact Phone</div>
                    <strong className="tabular">{ticketTarget.contact_phone || ticketTarget.passenger_phone || "—"}</strong>
                  </div>
                  <div style={{ padding: "10px 12px", background: "var(--bg-app)", borderRadius: 8, border: "1px solid var(--border)" }}>
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Contact Email</div>
                    <strong style={{ wordBreak: "break-word" }}>{ticketTarget.contact_email || "—"}</strong>
                  </div>
                  <div style={{ padding: "10px 12px", background: "var(--bg-app)", borderRadius: 8, border: "1px solid var(--border)" }}>
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Seats ({ticketTarget.seat_count})</div>
                    <strong className="tabular">{ticketTarget.seat_numbers || "—"}</strong>
                  </div>
                  <div style={{ padding: "10px 12px", background: "var(--bg-app)", borderRadius: 8, border: "1px solid var(--border)" }}>
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Total / Boarding</div>
                    <strong className="tabular">{formatCurrency(ticketTarget.total_fare)}</strong>
                    <div style={{ fontSize: 11, color: ticketTarget.boarded_at ? "#166534" : "var(--text-muted)", fontWeight: 600 }}>
                      {ticketTarget.boarded_at ? `Boarded: ${formatDateTime(ticketTarget.boarded_at)}` : "Not yet boarded"}
                    </div>
                  </div>
                </div>
              </div>

              <h4 style={{ margin: "0 0 8px", fontSize: 14, color: "var(--navy)" }}>
                Passenger Details ({ticketTarget.passengers?.length || ticketTarget.seat_count})
              </h4>
              <div className="table-wrapper" style={{ border: "1px solid var(--border)", borderRadius: 10 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Seat</th>
                      <th>Full Name</th>
                      <th>Age</th>
                      <th>Gender</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ticketTarget.passengers?.length > 0 ? (
                      ticketTarget.passengers.map((p, idx) => (
                        <tr key={`${p.seat_label}-${idx}`}>
                          <td className="tabular">
                            <span className="checkout-seat-pill">{p.seat_label}</span>
                          </td>
                          <td><strong>{p.name}</strong></td>
                          <td className="tabular">{p.age}</td>
                          <td>{p.gender}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td className="tabular">
                          <span className="checkout-seat-pill">
                            {ticketTarget.seat_numbers || "S1"}
                          </span>
                        </td>
                        <td><strong>{ticketTarget.passenger_name}</strong></td>
                        <td className="tabular">—</td>
                        <td style={{ textTransform: "capitalize" }}>{ticketTarget.passenger_type}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
                Print Ticket Pass
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setTicketTarget(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {showVerifyModal && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 520 }}>
            <div className="modal-header">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <ShieldCheck size={18} color="#2563eb" />
                <h3>Verify Digital Ticket / Boarding Check-In</h3>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowVerifyModal(false)}
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleVerifySubmit}>
              <div className="modal-body">
                {verifyError && <div className="alert-error">{verifyError}</div>}
                {verifyResult && (
                  <div
                    className={verifyResult.valid ? "alert-success" : "alert-error"}
                    style={{ marginBottom: 14 }}
                  >
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>{verifyResult.message}</div>
                    <div style={{ fontSize: 12.5 }}>
                      Trip: <strong>{verifyResult.booking.trip_code}</strong> • Seats:{" "}
                      <strong className="tabular">{verifyResult.booking.seat_numbers || "—"}</strong> •{" "}
                      Passenger: <strong>{verifyResult.booking.passenger_name}</strong>
                    </div>
                  </div>
                )}
                <FormField label="Booking Reference or Scanned QR Payload" required>
                  <input
                    className="input"
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value)}
                    placeholder="e.g. CB-1001A2B3 or CBMS|CB-...|..."
                    required
                  />
                </FormField>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={verifyMarkBoarded}
                    onChange={(e) => setVerifyMarkBoarded(e.target.checked)}
                  />
                  Mark passenger as boarded on successful verification
                </label>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowVerifyModal(false)}
                >
                  Close
                </button>
                <button type="submit" className="btn btn-primary" disabled={processing}>
                  {processing ? "Verifying..." : "Verify Ticket"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
