import { CalendarPlus, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { fetchBuses } from "../api/buses";
import { extractErrorMessage } from "../api/client";
import { fetchDrivers } from "../api/drivers";
import { fetchRoutes } from "../api/routes";
import {
  createSchedule,
  deleteSchedule,
  fetchSchedules,
  generateTripsForDate,
  updateSchedule,
} from "../api/schedules";
import ConfirmDialog from "../components/common/ConfirmDialog";
import DataTable from "../components/common/DataTable";
import FilterBar from "../components/common/FilterBar";
import FormField from "../components/common/FormField";
import StatusBadge from "../components/common/StatusBadge";
import { RouteBadge } from "../components/common/TransitWidgets";
import { useAuth } from "../hooks/useAuth";
import { usePagination } from "../hooks/usePagination";
import { formatCurrency, formatTime, getLocalDateString } from "../utils/formatters";
import { ROLES } from "../utils/roles";
import {
  addMinutesToTimeString,
  estimateOriginDestination,
  notifyTripsUpdated,
} from "../utils/transitCalculator";

const EMPTY_FORM = {
  route_id: "",
  bus_id: "",
  driver_id: "",
  departure_time: "08:00",
  arrival_time: "08:45",
  fare: "",
  days_of_week: "Mon,Tue,Wed,Thu,Fri,Sat,Sun",
  effective_from: "",
  effective_to: "",
  is_published: true,
  is_active: true,
};

export default function Schedules() {
  const { user } = useAuth();
  const canEdit = [ROLES.ADMIN, ROLES.TRANSPORT_MANAGER].includes(user?.role);
  const { page, pageSize, total, totalPages, setPage, updateMeta, resetPage } = usePagination(10);
  const [schedules, setSchedules] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [buses, setBuses] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [routeFilter, setRouteFilter] = useState("");
  const [activeFilter, setActiveFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [autoDurationMin, setAutoDurationMin] = useState(null);
  const [arrivalAuto, setArrivalAuto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const [generateDate, setGenerateDate] = useState(() => getLocalDateString());
  const [bannerMsg, setBannerMsg] = useState(null);
  const [actionError, setActionError] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [schedRes, routesRes, busesRes, driversRes] = await Promise.all([
        fetchSchedules({
          page,
          page_size: pageSize,
          route_id: routeFilter ? Number(routeFilter) : undefined,
          is_active: activeFilter === "" ? undefined : activeFilter === "true",
        }),
        fetchRoutes({ page: 1, page_size: 100 }),
        fetchBuses({ page: 1, page_size: 100 }),
        fetchDrivers({ page: 1, page_size: 100 }),
      ]);
      setSchedules(schedRes.items || []);
      updateMeta(schedRes);
      setRoutes(routesRes.items || []);
      setBuses(busesRes.items || []);
      setDrivers(driversRes.items || []);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to load schedules"));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, routeFilter, activeFilter, updateMeta]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function resolveRouteDurationMin(route) {
    if (!route) return null;
    if (route.estimated_duration_min > 0) return Number(route.estimated_duration_min);
    const est = estimateOriginDestination(
      route.origin,
      route.destination,
      [],
      Math.max(0, (route.stops?.length || 0) - 2)
    );
    return est.matched ? est.durationMin : null;
  }

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setAutoDurationMin(null);
    setArrivalAuto(false);
    setModalError(null);
    setShowModal(true);
  }

  function openEdit(item) {
    setEditing(item);
    const route = routes.find((r) => r.id === item.route_id);
    setForm({
      route_id: item.route_id,
      bus_id: item.bus_id || "",
      driver_id: item.driver_id || "",
      departure_time: formatTime(item.departure_time),
      arrival_time: formatTime(item.arrival_time),
      fare: item.fare ?? "",
      days_of_week: item.days_of_week,
      effective_from: item.effective_from || "",
      effective_to: item.effective_to || "",
      is_published: item.is_published,
      is_active: item.is_active,
    });
    setAutoDurationMin(item.duration_minutes || resolveRouteDurationMin(route));
    setArrivalAuto(false);
    setModalError(null);
    setShowModal(true);
  }

  function handleRouteChange(nextRouteId) {
    const route = routes.find((r) => String(r.id) === String(nextRouteId));
    const estMin = resolveRouteDurationMin(route);
    setAutoDurationMin(estMin);
    if (estMin) {
      setArrivalAuto(true);
      setForm({
        ...form,
        route_id: nextRouteId,
        arrival_time: addMinutesToTimeString(form.departure_time, estMin),
        fare: form.fare === "" && route?.base_fare != null ? route.base_fare : form.fare,
      });
    } else {
      setArrivalAuto(false);
      setForm({ ...form, route_id: nextRouteId });
    }
  }

  function handleDepartureChange(nextDepTime) {
    if (autoDurationMin && (arrivalAuto || !editing)) {
      setArrivalAuto(true);
      setForm({
        ...form,
        departure_time: nextDepTime,
        arrival_time: addMinutesToTimeString(nextDepTime, autoDurationMin),
      });
    } else {
      setForm({ ...form, departure_time: nextDepTime });
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    setSubmitting(true);
    setModalError(null);
    try {
      const payload = {
        route_id: Number(form.route_id),
        bus_id: form.bus_id ? Number(form.bus_id) : null,
        driver_id: form.driver_id ? Number(form.driver_id) : null,
        departure_time: form.departure_time,
        arrival_time: form.arrival_time,
        fare: form.fare === "" ? null : Number(form.fare),
        days_of_week: form.days_of_week,
        effective_from: form.effective_from || null,
        effective_to: form.effective_to || null,
        is_published: Boolean(form.is_published),
        is_active: Boolean(form.is_active),
      };
      if (editing) {
        await updateSchedule(editing.id, payload);
        setBannerMsg(`Schedule #${editing.id} updated successfully.`);
      } else {
        await createSchedule(payload);
        setBannerMsg("Schedule created successfully.");
      }
      setShowModal(false);
      loadData();
    } catch (err) {
      setModalError(extractErrorMessage(err, "Failed to save schedule"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGenerateTrips() {
    try {
      const res = await generateTripsForDate(generateDate);
      setBannerMsg(res.message);
      notifyTripsUpdated();
    } catch (err) {
      setModalError(null);
      setDeleteTarget(null);
      setActionError(extractErrorMessage(err, "Failed to generate trips"));
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      await deleteSchedule(deleteTarget.id);
      setBannerMsg(`Schedule #${deleteTarget.id} deleted.`);
      setDeleteTarget(null);
      if (schedules.length === 1 && page > 1) {
        setPage(page - 1);
      } else {
        loadData();
      }
    } catch (err) {
      setActionError(extractErrorMessage(err, "Cannot delete schedule"));
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  const columns = [
    {
      key: "route_code",
      label: "Route",
      render: (row) => (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <RouteBadge code={row.route_code} />
          <span>{row.route_name}</span>
        </div>
      ),
    },
    {
      key: "window",
      label: "Window",
      tabular: true,
      render: (row) => `${formatTime(row.departure_time)} → ${formatTime(row.arrival_time)} (${row.duration_minutes}m)`,
    },
    { key: "fare", label: "Fare", tabular: true, render: (row) => <strong>{formatCurrency(row.fare)}</strong> },
    {
      key: "bus_number",
      label: "Default Bus / Driver",
      render: (row) => `${row.bus_number || "Unassigned"} • ${row.driver_name || "Unassigned"}`,
    },
    { key: "days_of_week", label: "Service Days" },
    {
      key: "is_published",
      label: "Published / Active",
      render: (row) => (
        <div style={{ display: "flex", gap: 4 }}>
          <StatusBadge status={row.is_published ? "confirmed" : "scheduled"} />
          <StatusBadge status={row.is_active ? "active" : "inactive"} />
        </div>
      ),
    },
    ...(canEdit
      ? [
          {
            key: "actions",
            label: "Actions",
            render: (row) => (
              <div style={{ display: "flex", gap: 6 }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(row)}>
                  Edit
                </button>
                <button type="button" className="btn btn-danger btn-sm" onClick={() => setDeleteTarget(row)}>
                  Delete
                </button>
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>Service Schedules</h2>
          <p>Publish recurring timetables (routes must have ≥ 2 stops) and generate trips for selected dates.</p>
        </div>
        {canEdit && (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <input
              type="date"
              className="input"
              style={{ width: 160 }}
              value={generateDate}
              onChange={(e) => setGenerateDate(e.target.value)}
            />
            <button type="button" className="btn btn-secondary" onClick={handleGenerateTrips}>
              <CalendarPlus size={16} />
              Generate Trips
            </button>
            <button type="button" className="btn btn-primary" onClick={openCreate}>
              <Plus size={16} />
              New Schedule
            </button>
          </div>
        )}
      </div>

      {actionError && (
        <div className="alert-error" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>{actionError}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setActionError(null)}>
            Dismiss
          </button>
        </div>
      )}

      {bannerMsg && (
        <div className="alert-success" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>{bannerMsg}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setBannerMsg(null)}>
            Dismiss
          </button>
        </div>
      )}

      <FilterBar
        onReset={() => {
          setRouteFilter("");
          setActiveFilter("");
          resetPage();
        }}
      >
        <select
          className="select filter-select"
          value={routeFilter}
          onChange={(e) => {
            setRouteFilter(e.target.value);
            resetPage();
          }}
        >
          <option value="">All routes</option>
          {routes.map((r) => (
            <option key={r.id} value={r.id}>
              {r.code} — {r.name}
            </option>
          ))}
        </select>
        <select
          className="select filter-select"
          value={activeFilter}
          onChange={(e) => {
            setActiveFilter(e.target.value);
            resetPage();
          }}
        >
          <option value="">All statuses</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
      </FilterBar>

      <DataTable
        columns={columns}
        rows={schedules}
        loading={loading}
        error={error}
        onRetry={loadData}
        page={page}
        pageSize={pageSize}
        totalPages={totalPages}
        total={total}
        onPageChange={setPage}
      />

      {showModal && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header">
              <h3>{editing ? `Edit Schedule #${editing.id}` : "Create Schedule"}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowModal(false)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleSave}>
              <div className="modal-body">
                {modalError && <div className="alert-error">{modalError}</div>}
                <div className="form-grid">
                  <FormField label="Route" required>
                    <select
                      className="select"
                      value={form.route_id}
                      onChange={(e) => handleRouteChange(e.target.value)}
                      required
                    >
                      <option value="">Select route</option>
                      {routes.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.code} — {r.name} ({r.distance_km} km • {r.estimated_duration_min}m)
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Fare (₹)">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="input"
                      value={form.fare}
                      onChange={(e) => setForm({ ...form, fare: e.target.value })}
                      placeholder="Uses route base fare if blank"
                    />
                  </FormField>
                  <FormField label="Default Bus (optional)">
                    <select
                      className="select"
                      value={form.bus_id}
                      onChange={(e) => setForm({ ...form, bus_id: e.target.value })}
                    >
                      <option value="">Assign later</option>
                      {buses.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.bus_number} ({b.status})
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Default Driver (optional)">
                    <select
                      className="select"
                      value={form.driver_id}
                      onChange={(e) => setForm({ ...form, driver_id: e.target.value })}
                    >
                      <option value="">Assign later</option>
                      {drivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.full_name} ({d.status})
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Departure Time" required>
                    <input
                      type="time"
                      className="input"
                      value={form.departure_time}
                      onChange={(e) => handleDepartureChange(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField
                    label={
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        Arrival Time
                        {arrivalAuto && autoDurationMin ? (
                          <span className="auto-calc-badge">Auto ({autoDurationMin}m)</span>
                        ) : (
                          autoDurationMin && (
                            <button
                              type="button"
                              className="auto-calc-reset"
                              onClick={() => {
                                setArrivalAuto(true);
                                setForm({
                                  ...form,
                                  arrival_time: addMinutesToTimeString(
                                    form.departure_time,
                                    autoDurationMin
                                  ),
                                });
                              }}
                            >
                              Use {autoDurationMin}m
                            </button>
                          )
                        )}
                      </span>
                    }
                    required
                  >
                    <input
                      type="time"
                      className="input"
                      value={form.arrival_time}
                      onChange={(e) => {
                        setArrivalAuto(false);
                        setForm({ ...form, arrival_time: e.target.value });
                      }}
                      required
                    />
                  </FormField>
                  <FormField label="Published">
                    <select
                      className="select"
                      value={String(form.is_published)}
                      onChange={(e) => setForm({ ...form, is_published: e.target.value === "true" })}
                    >
                      <option value="true">Published</option>
                      <option value="false">Draft</option>
                    </select>
                  </FormField>
                  <FormField label="Active">
                    <select
                      className="select"
                      value={String(form.is_active)}
                      onChange={(e) => setForm({ ...form, is_active: e.target.value === "true" })}
                    >
                      <option value="true">Active</option>
                      <option value="false">Inactive</option>
                    </select>
                  </FormField>
                </div>
                <FormField label="Days of Week" required>
                  <input
                    className="input"
                    value={form.days_of_week}
                    onChange={(e) => setForm({ ...form, days_of_week: e.target.value })}
                    placeholder="Mon,Tue,Wed,Thu,Fri"
                    required
                  />
                </FormField>
                <div className="form-grid">
                  <FormField label="Service Effective From">
                    <input
                      type="date"
                      className="input"
                      value={form.effective_from}
                      onChange={(e) => setForm({ ...form, effective_from: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Service Effective To">
                    <input
                      type="date"
                      className="input"
                      value={form.effective_to}
                      onChange={(e) => setForm({ ...form, effective_to: e.target.value })}
                    />
                  </FormField>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? "Saving..." : "Save Schedule"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Schedule"
        message={deleteTarget ? `Delete schedule #${deleteTarget.id}?` : ""}
        confirmLabel="Delete"
        danger
        loading={submitting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
