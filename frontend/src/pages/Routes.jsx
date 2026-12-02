import { Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { extractErrorMessage } from "../api/client";
import {
  createFareRule,
  createRoute,
  deleteFareRule,
  deleteRoute,
  fetchRoutes,
  updateRoute,
} from "../api/routes";
import { fetchSchedules } from "../api/schedules";
import { fetchStops } from "../api/stops";
import ConfirmDialog from "../components/common/ConfirmDialog";
import DataTable from "../components/common/DataTable";
import FilterBar from "../components/common/FilterBar";
import FormField from "../components/common/FormField";
import StatusBadge from "../components/common/StatusBadge";
import { RouteBadge, StopTimeline } from "../components/common/TransitWidgets";
import { useAuth } from "../hooks/useAuth";
import { usePagination } from "../hooks/usePagination";
import { PASSENGER_TYPES } from "../utils/constants";
import { formatCurrency, getLocalDateString } from "../utils/formatters";
import { ROLES } from "../utils/roles";
import {
  calculateRouteStopsMetrics,
  estimateOriginDestination,
  HYDERABAD_SUGGESTIONS,
} from "../utils/transitCalculator";

const EMPTY_FORM = {
  code: "",
  name: "",
  origin: "",
  destination: "",
  distance_km: 12,
  distance_note: "",
  estimated_duration_min: 35,
  base_fare: 30,
  is_active: true,
  stops: [],
};

export default function RoutesPage() {
  const { user } = useAuth();
  const canEdit = [ROLES.ADMIN, ROLES.TRANSPORT_MANAGER].includes(user?.role);
  const { page, pageSize, total, totalPages, setPage, updateMeta, resetPage } = usePagination(10);

  const [routes, setRoutes] = useState([]);
  const [allStops, setAllStops] = useState([]);
  const [allSchedules, setAllSchedules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [banner, setBanner] = useState(null);
  const [search, setSearch] = useState("");

  const [editing, setEditing] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [distanceAuto, setDistanceAuto] = useState(false);
  const [durationAuto, setDurationAuto] = useState(false);
  const [stopsAuto, setStopsAuto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const [viewStopsRoute, setViewStopsRoute] = useState(null);
  const [fareRoute, setFareRoute] = useState(null);
  const [fareForm, setFareForm] = useState({
    schedule_id: "",
    passenger_type: "student",
    discount_percent: 20,
    flat_fare_override: "",
    effective_date: getLocalDateString(),
    is_active: true,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [routesRes, stopsRes, schedRes] = await Promise.all([
        fetchRoutes({ page, page_size: pageSize, search: search || undefined }),
        fetchStops({ page: 1, page_size: 200, is_active: true }),
        fetchSchedules({ page: 1, page_size: 100 }).catch(() => ({ items: [] })),
      ]);
      setRoutes(routesRes.items || []);
      updateMeta(routesRes);
      setAllStops(stopsRes.items || []);
      setAllSchedules(schedRes.items || []);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to load routes"));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search, updateMeta]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setDistanceAuto(false);
    setDurationAuto(false);
    setStopsAuto(false);
    setModalError(null);
    setShowModal(true);
  }

  function openEdit(route) {
    setEditing(route);
    setForm({
      code: route.code,
      name: route.name,
      origin: route.origin,
      destination: route.destination,
      distance_km: route.distance_km,
      distance_note: route.distance_note || "",
      estimated_duration_min: route.estimated_duration_min,
      base_fare: route.base_fare,
      is_active: route.is_active,
      stops: (route.stops || []).map((s) => ({
        stop_id: s.stop_id,
        stop_order: s.stop_order,
        distance_from_start_km: s.distance_from_start_km,
        minutes_from_start: s.minutes_from_start,
      })),
    });
    setDistanceAuto(false);
    setDurationAuto(false);
    setStopsAuto(false);
    setModalError(null);
    setShowModal(true);
  }

  function handlePlaceChange(field, value) {
    const nextForm = { ...form, [field]: value };
    const est = estimateOriginDestination(
      nextForm.origin,
      nextForm.destination,
      allStops,
      Math.max(0, nextForm.stops.length - 2)
    );
    if (est.matched && nextForm.stops.length < 2) {
      nextForm.distance_km = est.distanceKm;
      nextForm.estimated_duration_min = est.durationMin;
      setDistanceAuto(true);
      setDurationAuto(true);
    } else if (!est.matched && nextForm.stops.length < 2) {
      setDistanceAuto(false);
      setDurationAuto(false);
    }
    setForm(nextForm);
  }

  function applyStopAutoCalculation(nextStops, baseForm = form) {
    const calc = calculateRouteStopsMetrics(nextStops, allStops);
    if (calc.matched) {
      setStopsAuto(true);
      setDistanceAuto(true);
      setDurationAuto(true);
      return {
        ...baseForm,
        stops: calc.stops,
        distance_km: calc.totalDistanceKm,
        estimated_duration_min: calc.totalDurationMin,
      };
    }
    // Fallback if stops don't have coordinates yet: try origin -> destination
    const pairEst = estimateOriginDestination(
      baseForm.origin,
      baseForm.destination,
      allStops,
      Math.max(0, nextStops.length - 2)
    );
    if (pairEst.matched) {
      setStopsAuto(false);
      setDistanceAuto(true);
      setDurationAuto(true);
      return {
        ...baseForm,
        stops: calc.stops,
        distance_km: pairEst.distanceKm,
        estimated_duration_min: pairEst.durationMin,
      };
    }
    setStopsAuto(false);
    return { ...baseForm, stops: nextStops };
  }

  function recalculateFromPlacesOrStops() {
    if (form.stops.length >= 2) {
      setForm(applyStopAutoCalculation(form.stops, form));
      return;
    }
    const est = estimateOriginDestination(form.origin, form.destination, allStops, 0);
    if (est.matched) {
      setDistanceAuto(true);
      setDurationAuto(true);
      setForm({
        ...form,
        distance_km: est.distanceKm,
        estimated_duration_min: est.durationMin,
      });
    }
  }

  function addStopRow() {
    const nextOrder = form.stops.length + 1;
    const usedIds = new Set(form.stops.map((s) => Number(s.stop_id)));
    const nextCandidate = allStops.find((s) => !usedIds.has(s.id)) || allStops[0];
    const nextStops = [
      ...form.stops,
      {
        stop_id: nextCandidate?.id || "",
        stop_order: nextOrder,
        distance_from_start_km: 0,
        minutes_from_start: 0,
      },
    ];
    setForm(applyStopAutoCalculation(nextStops, form));
  }

  function updateStopRow(idx, key, val) {
    const nextStops = form.stops.map((row, i) =>
      i === idx ? { ...row, [key]: val === "" ? "" : Number(val) } : row
    );
    if (key === "stop_id" || key === "stop_order") {
      setForm(applyStopAutoCalculation(nextStops, form));
    } else {
      setStopsAuto(false);
      setForm({ ...form, stops: nextStops });
    }
  }

  function removeStopRow(idx) {
    const nextStops = form.stops
      .filter((_, i) => i !== idx)
      .map((row, i) => ({ ...row, stop_order: i + 1 }));
    setForm(applyStopAutoCalculation(nextStops, form));
  }

  async function handleSave(e) {
    e.preventDefault();
    setSubmitting(true);
    setModalError(null);
    try {
      const payload = {
        ...form,
        distance_km: Number(form.distance_km),
        distance_note: form.distance_note || null,
        estimated_duration_min: Number(form.estimated_duration_min),
        base_fare: Number(form.base_fare),
        stops: form.stops
          .filter((s) => s.stop_id)
          .map((s, idx) => ({
            stop_id: Number(s.stop_id),
            stop_order: Number(s.stop_order || idx + 1),
            distance_from_start_km: Number(s.distance_from_start_km || 0),
            minutes_from_start: Number(s.minutes_from_start || 0),
          })),
      };
      if (editing) {
        await updateRoute(editing.id, payload);
        setBanner({ type: "success", text: `Route ${payload.code} updated successfully.` });
      } else {
        await createRoute(payload);
        setBanner({ type: "success", text: `Route ${payload.code} created successfully.` });
      }
      setShowModal(false);
      loadData();
    } catch (err) {
      setModalError(extractErrorMessage(err, "Failed to save route"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddFareRule(e) {
    e.preventDefault();
    if (!fareRoute) return;
    setSubmitting(true);
    setModalError(null);
    try {
      await createFareRule(fareRoute.id, {
        schedule_id: fareForm.schedule_id ? Number(fareForm.schedule_id) : null,
        passenger_type: fareForm.passenger_type,
        discount_percent: Number(fareForm.discount_percent || 0),
        flat_fare_override:
          fareForm.flat_fare_override === "" ? null : Number(fareForm.flat_fare_override),
        effective_date: fareForm.effective_date || null,
        is_active: Boolean(fareForm.is_active),
      });
      await loadData();
      setFareRoute(null);
    } catch (err) {
      setModalError(extractErrorMessage(err, "Failed to add fare rule"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteFareRule(routeId, ruleId) {
    try {
      await deleteFareRule(routeId, ruleId);
      await loadData();
      setFareRoute((prev) =>
        prev ? { ...prev, fare_rules: prev.fare_rules.filter((r) => r.id !== ruleId) } : null
      );
    } catch (err) {
      setModalError(extractErrorMessage(err, "Failed to remove fare rule"));
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      await deleteRoute(deleteTarget.id);
      setBanner({ type: "success", text: `Route ${deleteTarget.code} deleted.` });
      setDeleteTarget(null);
      if (routes.length === 1 && page > 1) {
        setPage(page - 1);
      } else {
        loadData();
      }
    } catch (err) {
      setBanner({ type: "error", text: extractErrorMessage(err, "Cannot delete route") });
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  const columns = [
    { key: "code", label: "Code", tabular: true, render: (row) => <RouteBadge code={row.code} /> },
    {
      key: "name",
      label: "Route & Corridor",
      render: (row) => (
        <div>
          <div style={{ fontWeight: 600 }}>{row.name}</div>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
            {row.origin} → {row.destination}
          </div>
        </div>
      ),
    },
    {
      key: "distance_km",
      label: "Distance / Duration",
      tabular: true,
      render: (row) => (
        <div>
          <div>{row.distance_km} km • {row.estimated_duration_min} min</div>
          {row.distance_note && (
            <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{row.distance_note}</div>
          )}
        </div>
      ),
    },
    { key: "base_fare", label: "Base Fare", tabular: true, render: (row) => <strong>{formatCurrency(row.base_fare)}</strong> },
    {
      key: "stops",
      label: "Route Stop Timeline & Rules",
      render: (row) => (
        <div style={{ maxWidth: 420 }}>
          {row.stops?.length ? (
            <StopTimeline stops={row.stops} />
          ) : (
            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>No stops configured</span>
          )}
          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
            {row.stops?.length || 0} stop(s) • {row.fare_rules?.length || 0} fare rule(s)
          </div>
        </div>
      ),
    },
    {
      key: "is_active",
      label: "Status",
      render: (row) => <StatusBadge status={row.is_active ? "active" : "inactive"} />,
    },
    {
      key: "actions",
      label: "Actions",
      render: (row) => (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setViewStopsRoute(row)}
          >
            View Stops
          </button>
          {canEdit && (
            <>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(row)}>
                Edit
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setModalError(null);
                  setFareRoute(row);
                }}
              >
                Fare Rules
              </button>
              <button type="button" className="btn btn-danger btn-sm" onClick={() => setDeleteTarget(row)}>
                Delete
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>Routes &amp; Fare Rules</h2>
          <p>Define transit corridors, ordered stops (min 2 required to publish schedules), and fare rules.</p>
        </div>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <Plus size={16} />
            Create Route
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
          resetPage();
        }}
      >
        <input
          className="input filter-input"
          placeholder="Search route code, origin, or destination..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            resetPage();
          }}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        rows={routes}
        loading={loading}
        error={error}
        onRetry={loadData}
        page={page}
        pageSize={pageSize}
        totalPages={totalPages}
        total={total}
        onPageChange={setPage}
      />

      {viewStopsRoute && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header">
              <h3>
                {viewStopsRoute.code} — Ordered Stops
              </h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setViewStopsRoute(null)}>
                ✕
              </button>
            </div>
            <div className="modal-body">
              {viewStopsRoute.stops?.length > 0 && (
                <div style={{ marginBottom: 16, padding: "10px 12px", background: "var(--bg-app)", borderRadius: 10, border: "1px solid var(--border)" }}>
                  <StopTimeline stops={viewStopsRoute.stops} />
                </div>
              )}
              {viewStopsRoute.stops?.length ? (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Seq</th>
                      <th>Stop</th>
                      <th>Zone</th>
                      <th>Offset</th>
                    </tr>
                  </thead>
                  <tbody>
                    {viewStopsRoute.stops.map((st) => (
                      <tr key={st.id}>
                        <td><strong>#{st.stop_order}</strong></td>
                        <td>{st.stop_code} — {st.stop_name}</td>
                        <td>{st.stop_zone}</td>
                        <td>{st.distance_from_start_km} km • +{st.minutes_from_start}m</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p style={{ color: "var(--text-muted)" }}>No stops configured for this route.</p>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setViewStopsRoute(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {showModal && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 680 }}>
            <div className="modal-header">
              <h3>{editing ? `Edit Route ${editing.code}` : "Create Route"}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowModal(false)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleSave}>
              <div className="modal-body">
                {modalError && <div className="alert-error">{modalError}</div>}
                <div className="form-grid">
                  <FormField label="Route Code" required>
                    <input
                      className="input"
                      value={form.code}
                      onChange={(e) => setForm({ ...form, code: e.target.value })}
                      required
                    />
                  </FormField>
                  <FormField label="Route Name" required>
                    <input
                      className="input"
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      required
                    />
                  </FormField>
                  <FormField label="Origin" required>
                    <input
                      className="input"
                      list="hyderabad-places-datalist"
                      placeholder="Select or type origin place..."
                      value={form.origin}
                      onChange={(e) => handlePlaceChange("origin", e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label="Destination" required>
                    <input
                      className="input"
                      list="hyderabad-places-datalist"
                      placeholder="Select or type destination place..."
                      value={form.destination}
                      onChange={(e) => handlePlaceChange("destination", e.target.value)}
                      required
                    />
                  </FormField>
                  <datalist id="hyderabad-places-datalist">
                    {Array.from(
                      new Set([
                        ...allStops.map((s) => s.name),
                        ...HYDERABAD_SUGGESTIONS,
                      ])
                    ).map((placeName) => (
                      <option key={placeName} value={placeName} />
                    ))}
                  </datalist>
                  <FormField
                    label={
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        Distance (km)
                        {distanceAuto ? (
                          <span className="auto-calc-badge">Auto-calculated</span>
                        ) : (
                          estimateOriginDestination(form.origin, form.destination, allStops).matched && (
                            <button
                              type="button"
                              className="auto-calc-reset"
                              onClick={recalculateFromPlacesOrStops}
                            >
                              Auto-calc
                            </button>
                          )
                        )}
                      </span>
                    }
                    required
                  >
                    <input
                      type="number"
                      step="0.1"
                      min="0.5"
                      className="input"
                      value={form.distance_km}
                      onChange={(e) => {
                        setDistanceAuto(false);
                        setForm({ ...form, distance_km: e.target.value });
                      }}
                      required
                    />
                  </FormField>
                  <FormField
                    label={
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        Est. Duration (min)
                        {durationAuto && <span className="auto-calc-badge">Auto-calculated</span>}
                      </span>
                    }
                    required
                  >
                    <input
                      type="number"
                      min="1"
                      className="input"
                      value={form.estimated_duration_min}
                      onChange={(e) => {
                        setDurationAuto(false);
                        setForm({ ...form, estimated_duration_min: e.target.value });
                      }}
                      required
                    />
                  </FormField>
                  <FormField label="Base Fare (₹)" required>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="input"
                      value={form.base_fare}
                      onChange={(e) => setForm({ ...form, base_fare: e.target.value })}
                      required
                    />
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
                <FormField label="Distance Note">
                  <input
                    className="input"
                    value={form.distance_note}
                    onChange={(e) => setForm({ ...form, distance_note: e.target.value })}
                    placeholder="e.g., 18.5 km via Paradise & Ameerpet"
                  />
                </FormField>

                <div style={{ marginTop: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <strong style={{ fontSize: 13 }}>Ordered Route Stops (Seq # / Stop / Dist km / Offset min)</strong>
                      {stopsAuto && <span className="auto-calc-badge">Auto-calculated</span>}
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      {form.stops.length >= 2 && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setForm(applyStopAutoCalculation(form.stops, form))}
                        >
                          Recalculate Timings
                        </button>
                      )}
                      <button type="button" className="btn btn-secondary btn-sm" onClick={addStopRow}>
                        + Add Stop
                      </button>
                    </div>
                  </div>
                  {form.stops.map((st, idx) => (
                    <div
                      key={idx}
                      style={{ display: "grid", gridTemplateColumns: "68px 2fr 1fr 1fr auto", gap: 8, marginBottom: 8 }}
                    >
                      <input
                        type="number"
                        min="1"
                        className="input"
                        title="Sequence number"
                        value={st.stop_order}
                        onChange={(e) => updateStopRow(idx, "stop_order", e.target.value)}
                      />
                      <select
                        className="select"
                        value={st.stop_id}
                        onChange={(e) => updateStopRow(idx, "stop_id", e.target.value)}
                      >
                        {allStops.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.code} — {option.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        className="input"
                        placeholder="km"
                        value={st.distance_from_start_km}
                        onChange={(e) => updateStopRow(idx, "distance_from_start_km", e.target.value)}
                      />
                      <input
                        type="number"
                        min="0"
                        className="input"
                        placeholder="min"
                        value={st.minutes_from_start}
                        onChange={(e) => updateStopRow(idx, "minutes_from_start", e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => removeStopRow(idx)}
                      >
                        <Trash2 size={15} color="var(--danger)" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? "Saving..." : "Save Route"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {fareRoute && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header">
              <h3>Fare Rules — {fareRoute.code}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFareRoute(null)}>
                ✕
              </button>
            </div>
            <div className="modal-body">
              {modalError && <div className="alert-error">{modalError}</div>}
              <div style={{ marginBottom: 16 }}>
                <strong style={{ fontSize: 13 }}>Existing Rules</strong>
                {fareRoute.fare_rules?.length ? (
                  <ul style={{ paddingLeft: 18, margin: "8px 0" }}>
                    {fareRoute.fare_rules.map((rule) => (
                      <li
                        key={rule.id}
                        style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}
                      >
                        <span>
                          <strong style={{ textTransform: "capitalize" }}>{rule.passenger_type}</strong>:{" "}
                          {rule.flat_fare_override != null
                            ? `Flat ${formatCurrency(rule.flat_fare_override)}`
                            : `${rule.discount_percent}% discount`}
                          {" • "}
                          <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                            {rule.schedule_id ? `Sched #${rule.schedule_id}` : "Route-wide"}
                            {rule.effective_date ? ` • Eff. ${rule.effective_date}` : ""}
                            {rule.is_active ? "" : " (Inactive)"}
                          </span>
                        </span>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDeleteFareRule(fareRoute.id, rule.id)}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p style={{ color: "var(--text-muted)", fontSize: 13 }}>No custom fare rules yet.</p>
                )}
              </div>

              <form onSubmit={handleAddFareRule}>
                <div className="form-grid">
                  <FormField label="Applies To (Route or Schedule)">
                    <select
                      className="select"
                      value={fareForm.schedule_id}
                      onChange={(e) => setFareForm({ ...fareForm, schedule_id: e.target.value })}
                    >
                      <option value="">Entire Route ({fareRoute.code})</option>
                      {allSchedules
                        .filter((s) => s.route_id === fareRoute.id)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            Schedule #{s.id} ({String(s.departure_time).slice(0, 5)})
                          </option>
                        ))}
                    </select>
                  </FormField>
                  <FormField label="Passenger Type" required>
                    <select
                      className="select"
                      value={fareForm.passenger_type}
                      onChange={(e) => setFareForm({ ...fareForm, passenger_type: e.target.value })}
                    >
                      {PASSENGER_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Discount (%)">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      className="input"
                      value={fareForm.discount_percent}
                      onChange={(e) => setFareForm({ ...fareForm, discount_percent: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Flat Fare Amount (optional ₹)">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className="input"
                      value={fareForm.flat_fare_override}
                      onChange={(e) => setFareForm({ ...fareForm, flat_fare_override: e.target.value })}
                      placeholder="Leave empty to use discount %"
                    />
                  </FormField>
                  <FormField label="Effective Date">
                    <input
                      type="date"
                      className="input"
                      value={fareForm.effective_date}
                      onChange={(e) => setFareForm({ ...fareForm, effective_date: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Active Status">
                    <select
                      className="select"
                      value={String(fareForm.is_active)}
                      onChange={(e) => setFareForm({ ...fareForm, is_active: e.target.value === "true" })}
                    >
                      <option value="true">Active</option>
                      <option value="false">Inactive</option>
                    </select>
                  </FormField>
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setFareRoute(null)}>
                    Close
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={submitting}>
                    Add Fare Rule
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Route"
        message={deleteTarget ? `Delete route ${deleteTarget.code}?` : ""}
        confirmLabel="Delete"
        danger
        loading={submitting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
