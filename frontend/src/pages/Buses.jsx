import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { createBus, deleteBus, fetchBuses, updateBus } from "../api/buses";
import { extractErrorMessage } from "../api/client";
import { fetchTrips } from "../api/trips";
import ConfirmDialog from "../components/common/ConfirmDialog";
import DataTable from "../components/common/DataTable";
import FilterBar from "../components/common/FilterBar";
import FormField from "../components/common/FormField";
import StatusBadge from "../components/common/StatusBadge";
import { useAuth } from "../hooks/useAuth";
import { usePagination } from "../hooks/usePagination";
import { BUS_STATUSES, BUS_TYPES } from "../utils/constants";
import { formatDate, formatDateTime, formatLabel } from "../utils/formatters";
import { ROLES } from "../utils/roles";

const EMPTY_FORM = {
  bus_number: "",
  plate_number: "",
  model: "",
  bus_type: "Standard",
  capacity: 40,
  status: "available",
  is_active: true,
  mileage_km: 0,
  last_service_date: "",
  notes: "",
};

export default function Buses() {
  const { user } = useAuth();
  const canEdit = [ROLES.ADMIN, ROLES.TRANSPORT_MANAGER].includes(user?.role);
  const { page, pageSize, total, totalPages, setPage, updateMeta, resetPage } = usePagination(10);
  const [buses, setBuses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [banner, setBanner] = useState(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [editingBus, setEditingBus] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [historyBus, setHistoryBus] = useState(null);
  const [historyTrips, setHistoryTrips] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  async function openHistory(bus) {
    setHistoryBus(bus);
    setHistoryLoading(true);
    try {
      const res = await fetchTrips({ bus_id: bus.id, page: 1, page_size: 25 });
      setHistoryTrips(res.items || []);
    } catch {
      setHistoryTrips([]);
    } finally {
      setHistoryLoading(false);
    }
  }

  const loadBuses = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchBuses({
        page,
        page_size: pageSize,
        search: search || undefined,
        status: statusFilter || undefined,
      });
      setBuses(res.items || []);
      updateMeta(res);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to load buses"));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search, statusFilter, updateMeta]);

  useEffect(() => {
    loadBuses();
  }, [loadBuses]);

  function openCreate() {
    setEditingBus(null);
    setForm(EMPTY_FORM);
    setModalError(null);
    setShowModal(true);
  }

  function openEdit(bus) {
    setEditingBus(bus);
    setForm({
      bus_number: bus.bus_number,
      plate_number: bus.plate_number,
      model: bus.model,
      bus_type: bus.bus_type || "Standard",
      capacity: bus.capacity,
      status: bus.status,
      is_active: bus.is_active,
      mileage_km: bus.mileage_km,
      last_service_date: bus.last_service_date || "",
      notes: bus.notes || "",
    });
    setModalError(null);
    setShowModal(true);
  }

  async function handleSave(e) {
    e.preventDefault();
    setSubmitting(true);
    setModalError(null);
    try {
      const payload = {
        ...form,
        capacity: Number(form.capacity),
        mileage_km: Number(form.mileage_km),
        last_service_date: form.last_service_date || null,
        notes: form.notes || null,
      };
      if (editingBus) {
        await updateBus(editingBus.id, payload);
        setBanner({ type: "success", text: `Bus ${payload.bus_number} updated successfully.` });
      } else {
        await createBus(payload);
        setBanner({ type: "success", text: `Bus ${payload.bus_number} added to fleet.` });
      }
      setShowModal(false);
      loadBuses();
    } catch (err) {
      setModalError(extractErrorMessage(err, "Failed to save bus"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      await deleteBus(deleteTarget.id);
      setBanner({ type: "success", text: `Bus ${deleteTarget.bus_number} deleted.` });
      setDeleteTarget(null);
      if (buses.length === 1 && page > 1) {
        setPage(page - 1);
      } else {
        loadBuses();
      }
    } catch (err) {
      setBanner({ type: "error", text: extractErrorMessage(err, "Cannot delete bus") });
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  const columns = [
    { key: "bus_number", label: "Bus #", tabular: true, render: (row) => <strong>{row.bus_number}</strong> },
    { key: "plate_number", label: "Registration (Demo)", tabular: true },
    {
      key: "model",
      label: "Model & Type",
      render: (row) => (
        <div>
          <div>{row.model}</div>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{row.bus_type}</div>
        </div>
      ),
    },
    { key: "capacity", label: "Capacity", tabular: true },
    { key: "mileage_km", label: "Mileage", tabular: true, render: (row) => `${row.mileage_km.toLocaleString()} km` },
    { key: "last_service_date", label: "Last Service", tabular: true, render: (row) => formatDate(row.last_service_date) },
    {
      key: "status",
      label: "Status",
      render: (row) => (
        <div>
          <StatusBadge status={row.status} />
          {!row.is_active && (
            <div style={{ fontSize: 11, color: "var(--danger)" }}>Inactive</div>
          )}
        </div>
      ),
    },
    {
      key: "actions",
      label: "Actions",
      render: (row) => (
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => openHistory(row)}>
            History
          </button>
          {canEdit && (
            <>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(row)}>
                Edit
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
          <h2>Bus Fleet Management</h2>
          <p>Maintain bus capacities, types, demo registrations, and operational availability status.</p>
        </div>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <Plus size={16} />
            Add Bus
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
          placeholder="Search bus #, registration, model, or type..."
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
          {BUS_STATUSES.map((st) => (
            <option key={st} value={st}>
              {formatLabel(st)}
            </option>
          ))}
        </select>
      </FilterBar>

      <DataTable
        columns={columns}
        rows={buses}
        loading={loading}
        error={error}
        onRetry={loadBuses}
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
              <h3>{editingBus ? `Edit ${editingBus.bus_number}` : "Add New Bus"}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowModal(false)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleSave}>
              <div className="modal-body">
                {modalError && <div className="alert-error">{modalError}</div>}
                <div className="form-grid">
                  <FormField label="Bus Number" required>
                    <input
                      className="input"
                      value={form.bus_number}
                      onChange={(e) => setForm({ ...form, bus_number: e.target.value })}
                      required
                    />
                  </FormField>
                  <FormField label="Registration (Demo)" required>
                    <input
                      className="input"
                      value={form.plate_number}
                      onChange={(e) => setForm({ ...form, plate_number: e.target.value })}
                      required
                    />
                  </FormField>
                  <FormField label="Model" required>
                    <input
                      className="input"
                      value={form.model}
                      onChange={(e) => setForm({ ...form, model: e.target.value })}
                      required
                    />
                  </FormField>
                  <FormField label="Bus Type" required>
                    <select
                      className="select"
                      value={form.bus_type}
                      onChange={(e) => setForm({ ...form, bus_type: e.target.value })}
                    >
                      {BUS_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Capacity" required>
                    <input
                      type="number"
                      min={1}
                      max={120}
                      className="input"
                      value={form.capacity}
                      onChange={(e) => setForm({ ...form, capacity: e.target.value })}
                      required
                    />
                  </FormField>
                  <FormField label="Status" required>
                    <select
                      className="select"
                      value={form.status}
                      onChange={(e) => setForm({ ...form, status: e.target.value })}
                    >
                      {BUS_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {formatLabel(st)}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Active Flag">
                    <select
                      className="select"
                      value={String(form.is_active)}
                      onChange={(e) => setForm({ ...form, is_active: e.target.value === "true" })}
                    >
                      <option value="true">Active</option>
                      <option value="false">Inactive</option>
                    </select>
                  </FormField>
                  <FormField label="Mileage (km)">
                    <input
                      type="number"
                      min={0}
                      className="input"
                      value={form.mileage_km}
                      onChange={(e) => setForm({ ...form, mileage_km: e.target.value })}
                    />
                  </FormField>
                </div>
                <FormField label="Last Service Date">
                  <input
                    type="date"
                    className="input"
                    value={form.last_service_date}
                    onChange={(e) => setForm({ ...form, last_service_date: e.target.value })}
                  />
                </FormField>
                <FormField label="Notes">
                  <textarea
                    rows={2}
                    className="textarea"
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  />
                </FormField>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? "Saving..." : "Save Bus"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Bus"
        message={deleteTarget ? `Delete bus ${deleteTarget.bus_number}?` : ""}
        confirmLabel="Delete"
        danger
        loading={submitting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {historyBus && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 640 }}>
            <div className="modal-header">
              <h3>Assignment History — {historyBus.bus_number}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setHistoryBus(null)}>
                ✕
              </button>
            </div>
            <div className="modal-body">
              {historyLoading ? (
                <p style={{ color: "var(--text-muted)" }}>Loading assignment history...</p>
              ) : historyTrips.length === 0 ? (
                <p style={{ color: "var(--text-muted)" }}>No trips assigned to this bus yet.</p>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Trip</th>
                      <th>Route</th>
                      <th>Departure</th>
                      <th>Driver</th>
                      <th>Status / Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyTrips.map((t) => {
                      const assignEv = t.events?.find((e) => e.event_type === "assignment");
                      return (
                        <tr key={t.id}>
                          <td className="tabular"><strong>{t.trip_code}</strong></td>
                          <td className="tabular">{t.route_code}</td>
                          <td className="tabular" style={{ fontSize: 12 }}>{formatDateTime(t.scheduled_departure)}</td>
                          <td>{t.driver_name || "Unassigned"}</td>
                          <td>
                            <StatusBadge status={t.status} />
                            {assignEv?.notes && (
                              <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>
                                {assignEv.notes}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setHistoryBus(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
