import { Fuel, Plus, Wrench } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { fetchBuses } from "../api/buses";
import { extractErrorMessage } from "../api/client";
import {
  createFuelLog,
  createMaintenanceRecord,
  deleteFuelLog,
  deleteMaintenanceRecord,
  fetchFleetOpsSummary,
  fetchFuelLogs,
  fetchMaintenanceRecords,
  updateFuelLog,
  updateMaintenanceRecord,
} from "../api/fleetOps";
import ConfirmDialog from "../components/common/ConfirmDialog";
import DataTable from "../components/common/DataTable";
import FilterBar from "../components/common/FilterBar";
import FormField from "../components/common/FormField";
import StatusBadge from "../components/common/StatusBadge";
import { useAuth } from "../hooks/useAuth";
import { usePagination } from "../hooks/usePagination";
import { formatCurrency, formatDate, formatLabel, getLocalDateString } from "../utils/formatters";
import { ROLES } from "../utils/roles";

const MAINTENANCE_TYPES = ["routine_service", "repair", "inspection", "tire_brake", "battery_hvac"];
const MAINTENANCE_STATUSES = ["scheduled", "in_progress", "completed"];
const FUEL_UNITS = ["diesel", "cng", "kwh", "petrol"];

export default function FleetOperations() {
  const { user } = useAuth();
  const canEdit = [ROLES.ADMIN, ROLES.TRANSPORT_MANAGER, ROLES.DISPATCHER].includes(user?.role);

  const [activeTab, setActiveTab] = useState("maintenance");
  const [summary, setSummary] = useState(null);
  const [buses, setBuses] = useState([]);
  const [banner, setBanner] = useState(null);

  const maintPag = usePagination(10);
  const [maintRows, setMaintRows] = useState([]);
  const [maintLoading, setMaintLoading] = useState(true);
  const [maintError, setMaintError] = useState(null);
  const [maintSearch, setMaintSearch] = useState("");
  const [maintStatus, setMaintStatus] = useState("");

  const fuelPag = usePagination(10);
  const [fuelRows, setFuelRows] = useState([]);
  const [fuelLoading, setFuelLoading] = useState(true);
  const [fuelError, setFuelError] = useState(null);
  const [fuelSearch, setFuelSearch] = useState("");
  const [fuelUnit, setFuelUnit] = useState("");

  const [showMaintModal, setShowMaintModal] = useState(false);
  const [editingMaint, setEditingMaint] = useState(null);
  const [maintForm, setMaintForm] = useState({
    bus_id: "",
    maintenance_type: "routine_service",
    description: "",
    service_date: getLocalDateString(),
    next_due_date: "",
    odometer_km: 0,
    cost: 0,
    vendor: "",
    status: "scheduled",
  });

  const [showFuelModal, setShowFuelModal] = useState(false);
  const [editingFuel, setEditingFuel] = useState(null);
  const [fuelForm, setFuelForm] = useState({
    bus_id: "",
    fill_date: getLocalDateString(),
    liters_or_kwh: "",
    unit_type: "kwh",
    total_cost: "",
    odometer_km: 0,
    station_name: "",
    notes: "",
  });

  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const loadSummaryAndBuses = useCallback(async () => {
    try {
      const [sumRes, busesRes] = await Promise.all([
        fetchFleetOpsSummary(),
        fetchBuses({ page: 1, page_size: 100 }),
      ]);
      setSummary(sumRes);
      setBuses(busesRes.items || []);
    } catch {
      // Non-fatal
    }
  }, []);

  const loadMaintenance = useCallback(async () => {
    setMaintLoading(true);
    setMaintError(null);
    try {
      const res = await fetchMaintenanceRecords({
        page: maintPag.page,
        page_size: maintPag.pageSize,
        search: maintSearch || undefined,
        status: maintStatus || undefined,
      });
      setMaintRows(res.items || []);
      maintPag.updateMeta(res);
    } catch (err) {
      setMaintError(extractErrorMessage(err, "Failed to load maintenance records"));
    } finally {
      setMaintLoading(false);
    }
  }, [maintPag.page, maintPag.pageSize, maintSearch, maintStatus, maintPag.updateMeta]);

  const loadFuel = useCallback(async () => {
    setFuelLoading(true);
    setFuelError(null);
    try {
      const res = await fetchFuelLogs({
        page: fuelPag.page,
        page_size: fuelPag.pageSize,
        search: fuelSearch || undefined,
        unit_type: fuelUnit || undefined,
      });
      setFuelRows(res.items || []);
      fuelPag.updateMeta(res);
    } catch (err) {
      setFuelError(extractErrorMessage(err, "Failed to load fuel & energy logs"));
    } finally {
      setFuelLoading(false);
    }
  }, [fuelPag.page, fuelPag.pageSize, fuelSearch, fuelUnit, fuelPag.updateMeta]);

  useEffect(() => {
    loadSummaryAndBuses();
  }, [loadSummaryAndBuses]);

  useEffect(() => {
    loadMaintenance();
  }, [loadMaintenance]);

  useEffect(() => {
    loadFuel();
  }, [loadFuel]);

  function openCreateMaint() {
    setEditingMaint(null);
    setMaintForm({
      bus_id: buses[0]?.id ? String(buses[0].id) : "",
      maintenance_type: "routine_service",
      description: "",
      service_date: getLocalDateString(),
      next_due_date: "",
      odometer_km: buses[0]?.mileage_km || 0,
      cost: 0,
      vendor: "",
      status: "scheduled",
    });
    setModalError(null);
    setShowMaintModal(true);
  }

  function openEditMaint(row) {
    setEditingMaint(row);
    setMaintForm({
      bus_id: String(row.bus_id),
      maintenance_type: row.maintenance_type,
      description: row.description,
      service_date: row.service_date,
      next_due_date: row.next_due_date || "",
      odometer_km: row.odometer_km,
      cost: row.cost,
      vendor: row.vendor || "",
      status: row.status,
    });
    setModalError(null);
    setShowMaintModal(true);
  }

  async function handleSaveMaint(e) {
    e.preventDefault();
    setSubmitting(true);
    setModalError(null);
    try {
      const payload = {
        bus_id: Number(maintForm.bus_id),
        maintenance_type: maintForm.maintenance_type,
        description: maintForm.description.trim(),
        service_date: maintForm.service_date,
        next_due_date: maintForm.next_due_date || null,
        odometer_km: Number(maintForm.odometer_km || 0),
        cost: Number(maintForm.cost || 0),
        vendor: maintForm.vendor.trim() || null,
        status: maintForm.status,
      };
      if (editingMaint) {
        await updateMaintenanceRecord(editingMaint.id, payload);
        setBanner({ type: "success", text: `Maintenance record updated (${formatLabel(payload.status)}).` });
      } else {
        await createMaintenanceRecord(payload);
        setBanner({ type: "success", text: "Maintenance work order added." });
      }
      setShowMaintModal(false);
      loadMaintenance();
      loadSummaryAndBuses();
    } catch (err) {
      setModalError(extractErrorMessage(err, "Failed to save maintenance record"));
    } finally {
      setSubmitting(false);
    }
  }

  function openCreateFuel() {
    setEditingFuel(null);
    setFuelForm({
      bus_id: buses[0]?.id ? String(buses[0].id) : "",
      fill_date: getLocalDateString(),
      liters_or_kwh: "",
      unit_type: "kwh",
      total_cost: "",
      odometer_km: buses[0]?.mileage_km || 0,
      station_name: "",
      notes: "",
    });
    setModalError(null);
    setShowFuelModal(true);
  }

  function openEditFuel(row) {
    setEditingFuel(row);
    setFuelForm({
      bus_id: String(row.bus_id),
      fill_date: row.fill_date,
      liters_or_kwh: String(row.liters_or_kwh),
      unit_type: row.unit_type,
      total_cost: String(row.total_cost),
      odometer_km: row.odometer_km,
      station_name: row.station_name || "",
      notes: row.notes || "",
    });
    setModalError(null);
    setShowFuelModal(true);
  }

  async function handleSaveFuel(e) {
    e.preventDefault();
    setSubmitting(true);
    setModalError(null);
    try {
      const payload = {
        bus_id: Number(fuelForm.bus_id),
        fill_date: fuelForm.fill_date,
        liters_or_kwh: Number(fuelForm.liters_or_kwh),
        unit_type: fuelForm.unit_type,
        total_cost: Number(fuelForm.total_cost || 0),
        odometer_km: Number(fuelForm.odometer_km || 0),
        station_name: fuelForm.station_name.trim() || null,
        notes: fuelForm.notes.trim() || null,
      };
      if (editingFuel) {
        await updateFuelLog(editingFuel.id, payload);
        setBanner({ type: "success", text: "Fuel/energy log updated." });
      } else {
        await createFuelLog(payload);
        setBanner({ type: "success", text: "Fuel/energy expense logged." });
      }
      setShowFuelModal(false);
      loadFuel();
      loadSummaryAndBuses();
    } catch (err) {
      setModalError(extractErrorMessage(err, "Failed to save fuel log"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteConfirmed() {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      if (deleteTarget.kind === "maintenance") {
        await deleteMaintenanceRecord(deleteTarget.row.id);
        setBanner({ type: "success", text: "Maintenance record deleted." });
        loadMaintenance();
      } else {
        await deleteFuelLog(deleteTarget.row.id);
        setBanner({ type: "success", text: "Fuel log deleted." });
        loadFuel();
      }
      loadSummaryAndBuses();
      setDeleteTarget(null);
    } catch (err) {
      setBanner({ type: "error", text: extractErrorMessage(err, "Delete failed") });
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  const maintColumns = [
    {
      key: "bus_number",
      label: "Bus",
      render: (r) => (
        <div>
          <strong>{r.bus_number}</strong>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{r.model}</div>
        </div>
      ),
    },
    { key: "maintenance_type", label: "Type", render: (r) => formatLabel(r.maintenance_type) },
    { key: "description", label: "Work Details", render: (r) => <div style={{ maxWidth: 280 }}>{r.description}</div> },
    {
      key: "service_date",
      label: "Service / Next Due",
      tabular: true,
      render: (r) => (
        <div style={{ fontSize: 12.5 }}>
          <div>Service: {formatDate(r.service_date)}</div>
          <div style={{ color: "var(--text-muted)" }}>Next: {r.next_due_date ? formatDate(r.next_due_date) : "—"}</div>
        </div>
      ),
    },
    { key: "cost", label: "Cost", tabular: true, render: (r) => <strong>{formatCurrency(r.cost)}</strong> },
    { key: "status", label: "Status", render: (r) => <StatusBadge status={r.status} /> },
    ...(canEdit
      ? [
          {
            key: "actions",
            label: "Actions",
            render: (r) => (
              <div style={{ display: "flex", gap: 6 }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEditMaint(r)}>
                  Edit
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => setDeleteTarget({ kind: "maintenance", row: r })}
                >
                  Delete
                </button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const fuelColumns = [
    { key: "bus_number", label: "Bus", render: (r) => <strong>{r.bus_number}</strong> },
    { key: "fill_date", label: "Date", tabular: true, render: (r) => formatDate(r.fill_date) },
    {
      key: "liters_or_kwh",
      label: "Quantity",
      tabular: true,
      render: (r) => `${r.liters_or_kwh} ${r.unit_type.toUpperCase()}`,
    },
    { key: "total_cost", label: "Total Cost", tabular: true, render: (r) => <strong>{formatCurrency(r.total_cost)}</strong> },
    { key: "cost_per_unit", label: "Rate / Unit", tabular: true, render: (r) => formatCurrency(r.cost_per_unit) },
    { key: "odometer_km", label: "Odometer", tabular: true, render: (r) => `${r.odometer_km.toLocaleString()} km` },
    { key: "station_name", label: "Depot / Station", render: (r) => r.station_name || "—" },
    ...(canEdit
      ? [
          {
            key: "actions",
            label: "Actions",
            render: (r) => (
              <div style={{ display: "flex", gap: 6 }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEditFuel(r)}>
                  Edit
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => setDeleteTarget({ kind: "fuel", row: r })}
                >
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
          <h2>Fleet Maintenance &amp; Fuel Expenses</h2>
          <p>Service bay work orders, scheduled inspections, odometer updates, and fuel/EV charging logs.</p>
        </div>
        {canEdit && (
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={openCreateFuel}>
              <Fuel size={15} />
              Log Fuel / Charge
            </button>
            <button type="button" className="btn btn-primary" onClick={openCreateMaint}>
              <Plus size={15} />
              Add Service Order
            </button>
          </div>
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

      {summary && (
        <div className="stats-grid-4">
          <div className="stat-card stat-card-amber">
            <div className="stat-card-top">
              <span>Scheduled / In-Bay</span>
              <Wrench size={17} color="#b45309" />
            </div>
            <div className="stat-card-value">
              {summary.scheduled_maintenance + summary.in_progress_maintenance}
            </div>
            <div className="stat-card-sub">
              {summary.in_progress_maintenance} currently in repair bay
            </div>
          </div>
          <div className="stat-card stat-card-emerald">
            <div className="stat-card-top">
              <span>Completed Services</span>
              <Wrench size={17} color="#15803d" />
            </div>
            <div className="stat-card-value">{summary.completed_maintenance}</div>
            <div className="stat-card-sub">Logged service completions</div>
          </div>
          <div className="stat-card stat-card-indigo">
            <div className="stat-card-top">
              <span>Maintenance Spend</span>
              <Wrench size={17} color="#3730a3" />
            </div>
            <div className="stat-card-value">{formatCurrency(summary.total_maintenance_cost)}</div>
            <div className="stat-card-sub">Across all service orders</div>
          </div>
          <div className="stat-card stat-card-blue">
            <div className="stat-card-top">
              <span>Fuel &amp; EV Energy Spend</span>
              <Fuel size={17} color="#2563eb" />
            </div>
            <div className="stat-card-value">{formatCurrency(summary.total_fuel_cost)}</div>
            <div className="stat-card-sub">{summary.fuel_log_count} refill/charge records</div>
          </div>
        </div>
      )}

      <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
        <button
          type="button"
          className={`btn ${activeTab === "maintenance" ? "btn-primary" : "btn-secondary"}`}
          onClick={() => setActiveTab("maintenance")}
        >
          <Wrench size={15} />
          Maintenance &amp; Repairs
        </button>
        <button
          type="button"
          className={`btn ${activeTab === "fuel" ? "btn-primary" : "btn-secondary"}`}
          onClick={() => setActiveTab("fuel")}
        >
          <Fuel size={15} />
          Fuel &amp; Energy Logs
        </button>
      </div>

      {activeTab === "maintenance" ? (
        <>
          <FilterBar
            onReset={() => {
              setMaintSearch("");
              setMaintStatus("");
              maintPag.resetPage();
            }}
          >
            <input
              className="input filter-input"
              placeholder="Search bus number or repair..."
              value={maintSearch}
              onChange={(e) => {
                setMaintSearch(e.target.value);
                maintPag.resetPage();
              }}
            />
            <select
              className="select filter-select"
              value={maintStatus}
              onChange={(e) => {
                setMaintStatus(e.target.value);
                maintPag.resetPage();
              }}
            >
              <option value="">All statuses</option>
              {MAINTENANCE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {formatLabel(s)}
                </option>
              ))}
            </select>
          </FilterBar>
          <DataTable
            columns={maintColumns}
            rows={maintRows}
            loading={maintLoading}
            error={maintError}
            onRetry={loadMaintenance}
            page={maintPag.page}
            pageSize={maintPag.pageSize}
            totalPages={maintPag.totalPages}
            total={maintPag.total}
            onPageChange={maintPag.setPage}
          />
        </>
      ) : (
        <>
          <FilterBar
            onReset={() => {
              setFuelSearch("");
              setFuelUnit("");
              fuelPag.resetPage();
            }}
          >
            <input
              className="input filter-input"
              placeholder="Search bus number or station..."
              value={fuelSearch}
              onChange={(e) => {
                setFuelSearch(e.target.value);
                fuelPag.resetPage();
              }}
            />
            <select
              className="select filter-select"
              value={fuelUnit}
              onChange={(e) => {
                setFuelUnit(e.target.value);
                fuelPag.resetPage();
              }}
            >
              <option value="">All fuel / energy types</option>
              {FUEL_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u.toUpperCase()}
                </option>
              ))}
            </select>
          </FilterBar>
          <DataTable
            columns={fuelColumns}
            rows={fuelRows}
            loading={fuelLoading}
            error={fuelError}
            onRetry={loadFuel}
            page={fuelPag.page}
            pageSize={fuelPag.pageSize}
            totalPages={fuelPag.totalPages}
            total={fuelPag.total}
            onPageChange={fuelPag.setPage}
          />
        </>
      )}

      {showMaintModal && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header">
              <h3>{editingMaint ? `Edit Maintenance #${editingMaint.id}` : "Add Maintenance Record"}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowMaintModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSaveMaint}>
              <div className="modal-body">
                {modalError && <div className="alert-error">{modalError}</div>}
                <div className="form-grid">
                  <FormField label="Bus" required>
                    <select
                      className="select"
                      value={maintForm.bus_id}
                      onChange={(e) => setMaintForm((p) => ({ ...p, bus_id: e.target.value }))}
                      disabled={Boolean(editingMaint)}
                      required
                    >
                      <option value="">Select bus...</option>
                      {buses.map((b) => (
                        <option key={b.id} value={b.id}>{b.bus_number} — {b.model}</option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Maintenance Type" required>
                    <select
                      className="select"
                      value={maintForm.maintenance_type}
                      onChange={(e) => setMaintForm((p) => ({ ...p, maintenance_type: e.target.value }))}
                    >
                      {MAINTENANCE_TYPES.map((t) => (
                        <option key={t} value={t}>{formatLabel(t)}</option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Service Date" required>
                    <input
                      type="date"
                      className="input"
                      value={maintForm.service_date}
                      onChange={(e) => setMaintForm((p) => ({ ...p, service_date: e.target.value }))}
                      required
                    />
                  </FormField>
                  <FormField label="Next Due Date">
                    <input
                      type="date"
                      className="input"
                      value={maintForm.next_due_date}
                      onChange={(e) => setMaintForm((p) => ({ ...p, next_due_date: e.target.value }))}
                    />
                  </FormField>
                  <FormField label="Odometer (km)" required>
                    <input
                      type="number"
                      min={0}
                      className="input"
                      value={maintForm.odometer_km}
                      onChange={(e) => setMaintForm((p) => ({ ...p, odometer_km: e.target.value }))}
                      required
                    />
                  </FormField>
                  <FormField label="Estimated / Actual Cost" required>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      className="input"
                      value={maintForm.cost}
                      onChange={(e) => setMaintForm((p) => ({ ...p, cost: e.target.value }))}
                      required
                    />
                  </FormField>
                  <FormField label="Service Status" required>
                    <select
                      className="select"
                      value={maintForm.status}
                      onChange={(e) => setMaintForm((p) => ({ ...p, status: e.target.value }))}
                    >
                      {MAINTENANCE_STATUSES.map((s) => (
                        <option key={s} value={s}>{formatLabel(s)}</option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Workshop / Vendor">
                    <input
                      className="input"
                      value={maintForm.vendor}
                      onChange={(e) => setMaintForm((p) => ({ ...p, vendor: e.target.value }))}
                      placeholder="e.g., Miyapur Depot Bay"
                    />
                  </FormField>
                </div>
                <FormField label="Work Description" required>
                  <textarea
                    className="textarea"
                    rows={3}
                    value={maintForm.description}
                    onChange={(e) => setMaintForm((p) => ({ ...p, description: e.target.value }))}
                    required
                  />
                </FormField>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowMaintModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? "Saving..." : "Save Service Order"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showFuelModal && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header">
              <h3>{editingFuel ? `Edit Fuel Log #${editingFuel.id}` : "Log Fuel / EV Charging Expense"}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowFuelModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSaveFuel}>
              <div className="modal-body">
                {modalError && <div className="alert-error">{modalError}</div>}
                <div className="form-grid">
                  <FormField label="Bus" required>
                    <select
                      className="select"
                      value={fuelForm.bus_id}
                      onChange={(e) => setFuelForm((p) => ({ ...p, bus_id: e.target.value }))}
                      disabled={Boolean(editingFuel)}
                      required
                    >
                      <option value="">Select bus...</option>
                      {buses.map((b) => (
                        <option key={b.id} value={b.id}>{b.bus_number} — {b.model}</option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Fill / Charge Date" required>
                    <input
                      type="date"
                      className="input"
                      value={fuelForm.fill_date}
                      onChange={(e) => setFuelForm((p) => ({ ...p, fill_date: e.target.value }))}
                      required
                    />
                  </FormField>
                  <FormField label="Fuel / Energy Type" required>
                    <select
                      className="select"
                      value={fuelForm.unit_type}
                      onChange={(e) => setFuelForm((p) => ({ ...p, unit_type: e.target.value }))}
                    >
                      {FUEL_UNITS.map((u) => (
                        <option key={u} value={u}>{u.toUpperCase()}</option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Quantity (Liters / kWh)" required>
                    <input
                      type="number"
                      min="0.1"
                      step="0.1"
                      className="input"
                      value={fuelForm.liters_or_kwh}
                      onChange={(e) => setFuelForm((p) => ({ ...p, liters_or_kwh: e.target.value }))}
                      required
                    />
                  </FormField>
                  <FormField label="Total Cost" required>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className="input"
                      value={fuelForm.total_cost}
                      onChange={(e) => setFuelForm((p) => ({ ...p, total_cost: e.target.value }))}
                      required
                    />
                  </FormField>
                  <FormField label="Odometer (km)" required>
                    <input
                      type="number"
                      min={0}
                      className="input"
                      value={fuelForm.odometer_km}
                      onChange={(e) => setFuelForm((p) => ({ ...p, odometer_km: e.target.value }))}
                      required
                    />
                  </FormField>
                </div>
                <FormField label="Station / Depot Charger Name">
                  <input
                    className="input"
                    value={fuelForm.station_name}
                    onChange={(e) => setFuelForm((p) => ({ ...p, station_name: e.target.value }))}
                    placeholder="e.g., Secunderabad EV Fast Bay"
                  />
                </FormField>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowFuelModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? "Saving..." : "Save Fuel Log"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Record"
        message="Delete this fleet operations record permanently?"
        confirmLabel="Delete"
        danger
        loading={submitting}
        onConfirm={handleDeleteConfirmed}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
