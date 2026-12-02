import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { fetchBookings } from "../api/bookings";
import { fetchBuses } from "../api/buses";
import { extractErrorMessage } from "../api/client";
import { fetchDrivers } from "../api/drivers";
import { fetchRoutes } from "../api/routes";
import { fetchSchedules } from "../api/schedules";
import {
  assignTrip,
  createTrip,
  deleteTrip,
  fetchTrips,
  recordTripEvent,
  updateTrip,
  updateTripStatus,
} from "../api/trips";
import ConfirmDialog from "../components/common/ConfirmDialog";
import DataTable from "../components/common/DataTable";
import FilterBar from "../components/common/FilterBar";
import FormField from "../components/common/FormField";
import StatusBadge from "../components/common/StatusBadge";
import { RouteBadge, SeatCapacityBar, StopTimeline } from "../components/common/TransitWidgets";
import { useAuth } from "../hooks/useAuth";
import { usePagination } from "../hooks/usePagination";
import { DELAY_REASONS, TRIP_STATUSES } from "../utils/constants";
import { formatCurrency, formatDateTime, formatLabel, getLocalDateString } from "../utils/formatters";
import { ROLES } from "../utils/roles";
import { notifyTripsUpdated } from "../utils/transitCalculator";

export default function Trips() {
  const { user } = useAuth();
  const canCreate = [ROLES.ADMIN, ROLES.TRANSPORT_MANAGER].includes(user?.role);
  const canAssign = [ROLES.ADMIN, ROLES.TRANSPORT_MANAGER, ROLES.DISPATCHER].includes(user?.role);
  const canOperate = [
    ROLES.ADMIN,
    ROLES.TRANSPORT_MANAGER,
    ROLES.DISPATCHER,
    ROLES.DRIVER,
  ].includes(user?.role);
  const { page, pageSize, total, totalPages, setPage, updateMeta, resetPage } = usePagination(10);

  const [trips, setTrips] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [buses, setBuses] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [banner, setBanner] = useState(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [editingTrip, setEditingTrip] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({
    trip_code: "",
    route_id: "",
    schedule_id: "",
    bus_id: "",
    driver_id: "",
    service_date: getLocalDateString(),
    scheduled_departure: "",
    scheduled_arrival: "",
    fare_amount: "",
    notes: "",
  });

  const [assignTarget, setAssignTarget] = useState(null);
  const [assignForm, setAssignForm] = useState({ bus_id: "", driver_id: "", reason: "" });

  const [statusTrip, setStatusTrip] = useState(null);
  const [nextStatus, setNextStatus] = useState("boarding");
  const [delayMinutes, setDelayMinutes] = useState(0);
  const [delayReason, setDelayReason] = useState("");
  const [statusNotes, setStatusNotes] = useState("");

  const [eventTrip, setEventTrip] = useState(null);
  const [eventForm, setEventForm] = useState({
    event_type: "departure",
    stop_id: "",
    passenger_count: "",
    delay_minutes: 0,
    delay_reason: "traffic",
    notes: "",
  });

  const [timelineTrip, setTimelineTrip] = useState(null);
  const [timelineBookings, setTimelineBookings] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState(null);

  async function openTimeline(trip) {
    setTimelineTrip(trip);
    setTimelineBookings([]);
    if ([ROLES.ADMIN, ROLES.TRANSPORT_MANAGER, ROLES.BOOKING_CLERK].includes(user?.role)) {
      try {
        const res = await fetchBookings({ trip_id: trip.id, page: 1, page_size: 50 });
        setTimelineBookings(res.items || []);
      } catch {
        setTimelineBookings([]);
      }
    }
  }

  const loadTrips = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchTrips({
        page,
        page_size: pageSize,
        search: search || undefined,
        status: statusFilter || undefined,
        mine: user?.role === ROLES.DRIVER,
      });
      setTrips(res.items || []);
      updateMeta(res);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to load trips"));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search, statusFilter, user?.role, updateMeta]);

  useEffect(() => {
    loadTrips();
  }, [loadTrips]);

  useEffect(() => {
    fetchRoutes({ page: 1, page_size: 100 })
      .then((r) => setRoutes(r.items || []))
      .catch(() => {});

    if (canAssign) {
      Promise.all([
        fetchBuses({ page: 1, page_size: 100 }),
        fetchDrivers({ page: 1, page_size: 100 }),
        fetchSchedules({ page: 1, page_size: 100 }).catch(() => ({ items: [] })),
      ])
        .then(([b, d, s]) => {
          setBuses(b.items || []);
          setDrivers(d.items || []);
          setSchedules(s.items || []);
        })
        .catch(() => {});
    }
  }, [canAssign]);

  function toLocalDateTimeInput(value) {
    if (!value) return "";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function openCreateTripModal() {
    setEditingTrip(null);
    setCreateForm({
      trip_code: "",
      route_id: "",
      schedule_id: "",
      bus_id: "",
      driver_id: "",
      service_date: getLocalDateString(),
      scheduled_departure: "",
      scheduled_arrival: "",
      fare_amount: "",
      notes: "",
    });
    setModalError(null);
    setShowCreate(true);
  }

  function openEditTripModal(trip) {
    setEditingTrip(trip);
    setCreateForm({
      trip_code: trip.trip_code || "",
      route_id: trip.route_id || "",
      schedule_id: trip.schedule_id || "",
      bus_id: trip.bus_id || "",
      driver_id: trip.driver_id || "",
      service_date: trip.service_date || getLocalDateString(),
      scheduled_departure: toLocalDateTimeInput(trip.scheduled_departure),
      scheduled_arrival: toLocalDateTimeInput(trip.scheduled_arrival),
      fare_amount: trip.fare_amount ?? "",
      notes: trip.notes || "",
    });
    setModalError(null);
    setShowCreate(true);
  }

  async function handleCreateTrip(e) {
    e.preventDefault();
    setSubmitting(true);
    setModalError(null);
    try {
      if (editingTrip) {
        await updateTrip(editingTrip.id, {
          bus_id: createForm.bus_id ? Number(createForm.bus_id) : null,
          driver_id: createForm.driver_id ? Number(createForm.driver_id) : null,
          scheduled_departure: new Date(createForm.scheduled_departure).toISOString(),
          scheduled_arrival: new Date(createForm.scheduled_arrival).toISOString(),
          fare_amount: createForm.fare_amount !== "" ? Number(createForm.fare_amount) : null,
          notes: createForm.notes || null,
        });
        setBanner({ type: "success", text: `Trip ${editingTrip.trip_code} updated.` });
      } else {
        const created = await createTrip({
          trip_code: createForm.trip_code || null,
          route_id: Number(createForm.route_id),
          schedule_id: createForm.schedule_id ? Number(createForm.schedule_id) : null,
          bus_id: createForm.bus_id ? Number(createForm.bus_id) : null,
          driver_id: createForm.driver_id ? Number(createForm.driver_id) : null,
          service_date: createForm.service_date,
          scheduled_departure: new Date(createForm.scheduled_departure).toISOString(),
          scheduled_arrival: new Date(createForm.scheduled_arrival).toISOString(),
          fare_amount: createForm.fare_amount ? Number(createForm.fare_amount) : null,
          notes: createForm.notes || null,
        });
        setBanner({ type: "success", text: `Trip ${created.trip_code} dispatched.` });
      }
      setShowCreate(false);
      setEditingTrip(null);
      notifyTripsUpdated();
      loadTrips();
    } catch (err) {
      setModalError(extractErrorMessage(err, editingTrip ? "Failed to update trip" : "Failed to create trip"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteTrip() {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      await deleteTrip(deleteTarget.id);
      setBanner({ type: "success", text: `Trip ${deleteTarget.trip_code} deleted.` });
      setDeleteTarget(null);
      notifyTripsUpdated();
      if (trips.length === 1 && page > 1) {
        setPage(page - 1);
      } else {
        loadTrips();
      }
    } catch (err) {
      setBanner({ type: "error", text: extractErrorMessage(err, "Cannot delete trip") });
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAssignSubmit(e) {
    e.preventDefault();
    if (!assignTarget) return;
    setSubmitting(true);
    setModalError(null);
    try {
      await assignTrip(assignTarget.id, {
        bus_id: Number(assignForm.bus_id),
        driver_id: Number(assignForm.driver_id),
        reason: assignForm.reason || null,
      });
      setAssignTarget(null);
      notifyTripsUpdated();
      loadTrips();
    } catch (err) {
      setModalError(extractErrorMessage(err, "Assignment conflict or invalid resource"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStatusUpdate(e) {
    e.preventDefault();
    if (!statusTrip) return;
    setSubmitting(true);
    setModalError(null);
    try {
      await updateTripStatus(statusTrip.id, {
        status: nextStatus,
        delay_minutes: Number(delayMinutes),
        delay_reason: nextStatus === "delayed" && delayReason ? delayReason : null,
        notes: statusNotes || null,
      });
      setStatusTrip(null);
      notifyTripsUpdated();
      loadTrips();
    } catch (err) {
      setModalError(extractErrorMessage(err, "Failed to update trip status"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEventSubmit(e) {
    e.preventDefault();
    if (!eventTrip) return;
    setSubmitting(true);
    setModalError(null);
    try {
      await recordTripEvent(eventTrip.id, {
        event_type: eventForm.event_type,
        stop_id: eventForm.stop_id ? Number(eventForm.stop_id) : null,
        passenger_count:
          eventForm.passenger_count === "" ? null : Number(eventForm.passenger_count),
        delay_minutes:
          eventForm.event_type === "delay" ? Number(eventForm.delay_minutes || 0) : null,
        delay_reason: eventForm.event_type === "delay" ? eventForm.delay_reason : null,
        notes: eventForm.notes || null,
      });
      setEventTrip(null);
      notifyTripsUpdated();
      loadTrips();
    } catch (err) {
      setModalError(extractErrorMessage(err, "Failed to log trip event"));
    } finally {
      setSubmitting(false);
    }
  }

  const timelineRoute = timelineTrip
    ? routes.find((r) => r.id === timelineTrip.route_id)
    : null;
  const eventRoute = eventTrip ? routes.find((r) => r.id === eventTrip.route_id) : null;

  const columns = [
    { key: "trip_code", label: "Trip Code", tabular: true, render: (row) => <strong>{row.trip_code}</strong> },
    {
      key: "route",
      label: "Route",
      render: (row) => (
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <RouteBadge code={row.route_code} />
            <span style={{ fontWeight: 500 }}>{row.route_name}</span>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
            {row.origin} → {row.destination}
          </div>
        </div>
      ),
    },
    { key: "scheduled_departure", label: "Departure", tabular: true, render: (row) => formatDateTime(row.scheduled_departure) },
    {
      key: "bus_driver",
      label: "Bus / Driver",
      render: (row) => (
        <div>
          <div>{row.bus_number || <span style={{ color: "var(--amber-ink)", fontWeight: 600 }}>Unassigned</span>}</div>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
            {row.driver_name || "Unassigned"}
          </div>
        </div>
      ),
    },
    {
      key: "seats",
      label: "Capacity / Pax",
      tabular: true,
      render: (row) => (
        <div>
          <SeatCapacityBar booked={row.booked_seats} total={row.total_seats} />
          {row.passenger_count != null && (
            <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 3 }}>
              Boarded: {row.passenger_count}
            </div>
          )}
        </div>
      ),
    },
    { key: "fare_amount", label: "Fare", tabular: true, render: (row) => <strong>{formatCurrency(row.fare_amount)}</strong> },
    {
      key: "status",
      label: "Status",
      render: (row) => (
        <div>
          <StatusBadge status={row.status} />
          {row.delay_minutes > 0 && (
            <div style={{ fontSize: 11, color: "var(--warning)" }}>
              +{row.delay_minutes}m {row.delay_reason ? `(${formatLabel(row.delay_reason)})` : ""}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "actions",
      label: "Operations",
      render: (row) => {
        const closed = ["completed", "cancelled"].includes(row.status);
        return (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => openTimeline(row)}
            >
              Timeline ({row.events?.length || 0})
            </button>
            {canAssign && !closed && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setAssignTarget(row);
                  setAssignForm({
                    bus_id: row.bus_id || "",
                    driver_id: row.driver_id || "",
                    reason: "",
                  });
                  setModalError(null);
                }}
              >
                Assign
              </button>
            )}
            {canOperate && !closed && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setEventTrip(row);
                    setEventForm({
                      event_type: "departure",
                      stop_id: "",
                      passenger_count: row.passenger_count ?? "",
                      delay_minutes: row.delay_minutes || 0,
                      delay_reason: row.delay_reason || "traffic",
                      notes: "",
                    });
                    setModalError(null);
                  }}
                >
                  Log Event
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setStatusTrip(row);
                    setNextStatus(
                      row.status === "scheduled" || row.status === "assigned"
                        ? "boarding"
                        : "in_progress"
                    );
                    setDelayMinutes(row.delay_minutes || 0);
                    setDelayReason(row.delay_reason || "");
                    setStatusNotes("");
                    setModalError(null);
                  }}
                >
                  Status
                </button>
              </>
            )}
            {canCreate && !closed && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => openEditTripModal(row)}
              >
                Edit
              </button>
            )}
            {canCreate && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => setDeleteTarget(row)}
              >
                Delete
              </button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>Live Trips &amp; Dispatch</h2>
          <p>
            {user?.role === ROLES.DRIVER
              ? "Your assigned trips, route stops, and departure/arrival/passenger logging."
              : "Assign buses & drivers with overlap checks, manage statuses, and review operational events."}
          </p>
        </div>
        {canCreate && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={openCreateTripModal}
          >
            <Plus size={16} />
            Dispatch New Trip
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
          placeholder="Search trip code or route..."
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
          {TRIP_STATUSES.map((st) => (
            <option key={st} value={st}>
              {formatLabel(st)}
            </option>
          ))}
        </select>
      </FilterBar>

      <DataTable
        columns={columns}
        rows={trips}
        loading={loading}
        error={error}
        onRetry={loadTrips}
        page={page}
        pageSize={pageSize}
        totalPages={totalPages}
        total={total}
        onPageChange={setPage}
      />

      {showCreate && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header">
              <h3>{editingTrip ? `Edit Trip ${editingTrip.trip_code}` : "Dispatch New Trip"}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setShowCreate(false);
                  setEditingTrip(null);
                }}
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleCreateTrip}>
              <div className="modal-body">
                {modalError && <div className="alert-error">{modalError}</div>}
                <div className="form-grid">
                  {!editingTrip && (
                    <>
                      <FormField label="Trip Number (optional)">
                        <input
                          className="input"
                          value={createForm.trip_code}
                          onChange={(e) => setCreateForm({ ...createForm, trip_code: e.target.value })}
                          placeholder="Auto-generated if blank"
                        />
                      </FormField>
                      <FormField label="Linked Schedule (optional)">
                        <select
                          className="select"
                          value={createForm.schedule_id}
                          onChange={(e) => setCreateForm({ ...createForm, schedule_id: e.target.value })}
                        >
                          <option value="">Ad-hoc / No schedule</option>
                          {schedules.map((s) => (
                            <option key={s.id} value={s.id}>
                              #{s.id} {s.route_code} ({String(s.departure_time).slice(0, 5)})
                            </option>
                          ))}
                        </select>
                      </FormField>
                      <FormField label="Route" required>
                        <select
                          className="select"
                          value={createForm.route_id}
                          onChange={(e) => setCreateForm({ ...createForm, route_id: e.target.value })}
                          required
                        >
                          <option value="">Select route</option>
                          {routes.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.code} — {r.name}
                            </option>
                          ))}
                        </select>
                      </FormField>
                      <FormField label="Service Date" required>
                        <input
                          type="date"
                          className="input"
                          value={createForm.service_date}
                          onChange={(e) => setCreateForm({ ...createForm, service_date: e.target.value })}
                          required
                        />
                      </FormField>
                    </>
                  )}
                  <FormField label="Bus (optional)">
                    <select
                      className="select"
                      value={createForm.bus_id}
                      onChange={(e) => setCreateForm({ ...createForm, bus_id: e.target.value })}
                    >
                      <option value="">Assign later</option>
                      {buses.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.bus_number} ({b.capacity} seats, {b.status})
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Driver (optional)">
                    <select
                      className="select"
                      value={createForm.driver_id}
                      onChange={(e) => setCreateForm({ ...createForm, driver_id: e.target.value })}
                    >
                      <option value="">Assign later</option>
                      {drivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.full_name} ({d.status})
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Scheduled Departure" required>
                    <input
                      type="datetime-local"
                      className="input"
                      value={createForm.scheduled_departure}
                      onChange={(e) => setCreateForm({ ...createForm, scheduled_departure: e.target.value })}
                      required
                    />
                  </FormField>
                  <FormField label="Scheduled Arrival" required>
                    <input
                      type="datetime-local"
                      className="input"
                      value={createForm.scheduled_arrival}
                      onChange={(e) => setCreateForm({ ...createForm, scheduled_arrival: e.target.value })}
                      required
                    />
                  </FormField>
                </div>
                <FormField label="Fare Override (optional)">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="input"
                    value={createForm.fare_amount}
                    onChange={(e) => setCreateForm({ ...createForm, fare_amount: e.target.value })}
                    placeholder="Uses route base fare if blank"
                  />
                </FormField>
                <FormField label="Dispatch Notes">
                  <textarea
                    rows={2}
                    className="textarea"
                    value={createForm.notes}
                    onChange={(e) => setCreateForm({ ...createForm, notes: e.target.value })}
                  />
                </FormField>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setShowCreate(false);
                    setEditingTrip(null);
                  }}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? "Saving..." : editingTrip ? "Save Trip" : "Create Trip"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {assignTarget && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 460 }}>
            <div className="modal-header">
              <h3>Assign Bus &amp; Driver — {assignTarget.trip_code}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAssignTarget(null)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleAssignSubmit}>
              <div className="modal-body">
                {modalError && <div className="alert-error">{modalError}</div>}
                <FormField label="Bus" required>
                  <select
                    className="select"
                    value={assignForm.bus_id}
                    onChange={(e) => setAssignForm({ ...assignForm, bus_id: e.target.value })}
                    required
                  >
                    <option value="">Select eligible bus</option>
                    {buses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bus_number} — {b.bus_type} ({b.capacity} seats, {b.status})
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Driver" required>
                  <select
                    className="select"
                    value={assignForm.driver_id}
                    onChange={(e) => setAssignForm({ ...assignForm, driver_id: e.target.value })}
                    required
                  >
                    <option value="">Select eligible driver</option>
                    {drivers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.full_name} ({d.employee_code}, {d.status})
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Assignment Reason">
                  <input
                    className="input"
                    value={assignForm.reason}
                    onChange={(e) => setAssignForm({ ...assignForm, reason: e.target.value })}
                    placeholder="e.g., Shift allocation / vehicle swap"
                  />
                </FormField>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setAssignTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? "Assigning..." : "Save Assignment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {eventTrip && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <h3>Log Trip Event — {eventTrip.trip_code}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEventTrip(null)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleEventSubmit}>
              <div className="modal-body">
                {modalError && <div className="alert-error">{modalError}</div>}
                <div className="form-grid">
                  <FormField label="Event Type" required>
                    <select
                      className="select"
                      value={eventForm.event_type}
                      onChange={(e) => setEventForm({ ...eventForm, event_type: e.target.value })}
                    >
                      <option value="departure">Departure</option>
                      <option value="arrival">Arrival (Complete Trip)</option>
                      <option value="passenger_count">Passenger Count Update</option>
                      <option value="delay">Delay Report</option>
                      <option value="note">General Note</option>
                    </select>
                  </FormField>
                  <FormField label={`Passenger Count (max ${eventTrip.total_seats})`}>
                    <input
                      type="number"
                      min={0}
                      max={eventTrip.total_seats}
                      className="input"
                      value={eventForm.passenger_count}
                      onChange={(e) =>
                        setEventForm({ ...eventForm, passenger_count: e.target.value })
                      }
                      placeholder="0"
                    />
                  </FormField>
                </div>
                {eventRoute?.stops?.length > 0 && (
                  <FormField label="Stop (optional)">
                    <select
                      className="select"
                      value={eventForm.stop_id}
                      onChange={(e) => setEventForm({ ...eventForm, stop_id: e.target.value })}
                    >
                      <option value="">No specific stop</option>
                      {eventRoute.stops.map((rs) => (
                        <option key={rs.stop_id} value={rs.stop_id}>
                          #{rs.stop_order} {rs.stop_name}
                        </option>
                      ))}
                    </select>
                  </FormField>
                )}
                {eventForm.event_type === "delay" && (
                  <div className="form-grid">
                    <FormField label="Delay (minutes)" required>
                      <input
                        type="number"
                        min={1}
                        max={600}
                        className="input"
                        value={eventForm.delay_minutes}
                        onChange={(e) =>
                          setEventForm({ ...eventForm, delay_minutes: e.target.value })
                        }
                        required
                      />
                    </FormField>
                    <FormField label="Delay Reason" required>
                      <select
                        className="select"
                        value={eventForm.delay_reason}
                        onChange={(e) =>
                          setEventForm({ ...eventForm, delay_reason: e.target.value })
                        }
                      >
                        {DELAY_REASONS.map((r) => (
                          <option key={r} value={r}>
                            {formatLabel(r)}
                          </option>
                        ))}
                      </select>
                    </FormField>
                  </div>
                )}
                <FormField label="Notes">
                  <textarea
                    rows={2}
                    className="textarea"
                    value={eventForm.notes}
                    onChange={(e) => setEventForm({ ...eventForm, notes: e.target.value })}
                    placeholder="Operational details..."
                  />
                </FormField>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setEventTrip(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? "Logging..." : "Record Event"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {statusTrip && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 460 }}>
            <div className="modal-header">
              <h3>Update Status — {statusTrip.trip_code}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStatusTrip(null)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleStatusUpdate}>
              <div className="modal-body">
                {modalError && <div className="alert-error">{modalError}</div>}
                <FormField label="New Status" required>
                  <select
                    className="select"
                    value={nextStatus}
                    onChange={(e) => setNextStatus(e.target.value)}
                  >
                    {TRIP_STATUSES.filter(
                      (st) => user?.role !== ROLES.DRIVER || st !== "cancelled"
                    ).map((st) => (
                      <option key={st} value={st}>
                        {formatLabel(st)}
                      </option>
                    ))}
                  </select>
                </FormField>
                <div className="form-grid">
                  <FormField label="Delay (minutes)">
                    <input
                      type="number"
                      min={0}
                      max={600}
                      className="input"
                      value={delayMinutes}
                      onChange={(e) => setDelayMinutes(e.target.value)}
                    />
                  </FormField>
                  {nextStatus === "delayed" && (
                    <FormField label="Delay Category">
                      <select
                        className="select"
                        value={delayReason}
                        onChange={(e) => setDelayReason(e.target.value)}
                      >
                        <option value="">Select reason</option>
                        {DELAY_REASONS.map((r) => (
                          <option key={r} value={r}>
                            {formatLabel(r)}
                          </option>
                        ))}
                      </select>
                    </FormField>
                  )}
                </div>
                <FormField label="Event Note / Cancellation Reason">
                  <textarea
                    rows={2}
                    className="textarea"
                    value={statusNotes}
                    onChange={(e) => setStatusNotes(e.target.value)}
                    placeholder="Optional operational update..."
                  />
                </FormField>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setStatusTrip(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? "Saving..." : "Save Status"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {timelineTrip && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 620 }}>
            <div className="modal-header">
              <h3>{timelineTrip.trip_code} — Route Stops &amp; Event History</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTimelineTrip(null)}>
                ✕
              </button>
            </div>
            <div className="modal-body">
              {timelineRoute?.stops?.length > 0 && (
                <div style={{ marginBottom: 18 }}>
                  <strong style={{ fontSize: 13 }}>Route Stop Timeline</strong>
                  <div style={{ marginTop: 8, padding: "10px 12px", background: "var(--bg-app)", borderRadius: 10, border: "1px solid var(--border)" }}>
                    <StopTimeline stops={timelineRoute.stops} />
                  </div>
                </div>
              )}

              <strong style={{ fontSize: 13 }}>Operational Events</strong>
              {timelineTrip.events?.length ? (
                <table className="data-table" style={{ marginTop: 8 }}>
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Event</th>
                      <th>Actor</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {timelineTrip.events.map((ev) => (
                      <tr key={ev.id}>
                        <td style={{ fontSize: 12 }}>{formatDateTime(ev.recorded_at)}</td>
                        <td>
                          <StatusBadge status={ev.status} />{" "}
                          <span style={{ fontSize: 12 }}>{formatLabel(ev.event_type)}</span>
                        </td>
                        <td style={{ fontSize: 12 }}>{ev.recorded_by_name || "System"}</td>
                        <td style={{ fontSize: 13 }}>
                          {ev.notes || "—"}
                          {ev.passenger_count != null ? ` (Pax: ${ev.passenger_count})` : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p style={{ color: "var(--text-muted)" }}>No events recorded yet.</p>
              )}

              {user?.role !== ROLES.DRIVER && (
                <div style={{ marginTop: 18 }}>
                  <strong style={{ fontSize: 13 }}>
                    Existing Bookings ({timelineBookings.length})
                    {timelineTrip.status === "cancelled" ? " — Staff Follow-up" : ""}
                  </strong>
                  {timelineBookings.length ? (
                    <table className="data-table" style={{ marginTop: 8 }}>
                      <thead>
                        <tr>
                          <th>Reference</th>
                          <th>Passenger</th>
                          <th>Seats</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {timelineBookings.map((b) => (
                          <tr key={b.id}>
                            <td><strong>{b.booking_reference}</strong></td>
                            <td>
                              {b.passenger_name}{" "}
                              <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                                {b.passenger_phone || ""}
                              </span>
                            </td>
                            <td>{b.seat_count} ({b.seat_numbers || "—"})</td>
                            <td><StatusBadge status={b.status} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p style={{ color: "var(--text-muted)", fontSize: 13 }}>
                      No bookings on this trip.
                    </p>
                  )}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setTimelineTrip(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Trip"
        message={deleteTarget ? `Delete trip ${deleteTarget.trip_code}?` : ""}
        confirmLabel="Delete"
        danger
        loading={submitting}
        onConfirm={handleDeleteTrip}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
