import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { extractErrorMessage } from "../api/client";
import { createStop, deleteStop, fetchStops, updateStop } from "../api/stops";
import ConfirmDialog from "../components/common/ConfirmDialog";
import DataTable from "../components/common/DataTable";
import FilterBar from "../components/common/FilterBar";
import FormField from "../components/common/FormField";
import StatusBadge from "../components/common/StatusBadge";
import { useAuth } from "../hooks/useAuth";
import { usePagination } from "../hooks/usePagination";
import { ROLES } from "../utils/roles";

const EMPTY_FORM = {
  code: "",
  name: "",
  zone: "Central",
  address: "",
  latitude: "",
  longitude: "",
  is_active: true,
};

export default function Stops() {
  const { user } = useAuth();
  const canEdit = [ROLES.ADMIN, ROLES.TRANSPORT_MANAGER].includes(user?.role);
  const { page, pageSize, total, totalPages, setPage, updateMeta, resetPage } = usePagination(10);
  const [stops, setStops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [banner, setBanner] = useState(null);
  const [search, setSearch] = useState("");
  const [zoneFilter, setZoneFilter] = useState("");

  const [editing, setEditing] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const loadStops = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchStops({
        page,
        page_size: pageSize,
        search: search || undefined,
        zone: zoneFilter || undefined,
      });
      setStops(res.items || []);
      updateMeta(res);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to load stops"));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search, zoneFilter, updateMeta]);

  useEffect(() => {
    loadStops();
  }, [loadStops]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalError(null);
    setShowModal(true);
  }

  function openEdit(stop) {
    setEditing(stop);
    setForm({
      code: stop.code,
      name: stop.name,
      zone: stop.zone,
      address: stop.address || "",
      latitude: stop.latitude ?? "",
      longitude: stop.longitude ?? "",
      is_active: stop.is_active,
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
        code: form.code,
        name: form.name,
        zone: form.zone,
        address: form.address || null,
        latitude: form.latitude === "" ? null : Number(form.latitude),
        longitude: form.longitude === "" ? null : Number(form.longitude),
        is_active: Boolean(form.is_active),
      };
      if (editing) {
        await updateStop(editing.id, payload);
        setBanner({ type: "success", text: `Stop ${payload.code} (${payload.name}) updated.` });
      } else {
        await createStop(payload);
        setBanner({ type: "success", text: `Stop ${payload.code} (${payload.name}) created.` });
      }
      setShowModal(false);
      loadStops();
    } catch (err) {
      setModalError(extractErrorMessage(err, "Failed to save stop"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      await deleteStop(deleteTarget.id);
      setBanner({ type: "success", text: `Stop ${deleteTarget.code} (${deleteTarget.name}) deleted.` });
      setDeleteTarget(null);
      if (stops.length === 1 && page > 1) {
        setPage(page - 1);
      } else {
        loadStops();
      }
    } catch (err) {
      setBanner({ type: "error", text: extractErrorMessage(err, "Cannot delete stop") });
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  const columns = [
    { key: "code", label: "Code", tabular: true, render: (row) => <strong>{row.code}</strong> },
    { key: "name", label: "Stop Name" },
    { key: "zone", label: "Area / Zone" },
    { key: "address", label: "Address" },
    {
      key: "is_active",
      label: "Status",
      render: (row) => <StatusBadge status={row.is_active ? "active" : "inactive"} />,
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
          <h2>Bus Stops Directory</h2>
          <p>Manage city stations, areas, and active status used across route corridors.</p>
        </div>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <Plus size={16} />
            Add Stop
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
          setZoneFilter("");
          resetPage();
        }}
      >
        <input
          className="input filter-input"
          placeholder="Search code, name, or address..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            resetPage();
          }}
        />
        <input
          className="input filter-select"
          placeholder="Filter area/zone..."
          value={zoneFilter}
          onChange={(e) => {
            setZoneFilter(e.target.value);
            resetPage();
          }}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        rows={stops}
        loading={loading}
        error={error}
        onRetry={loadStops}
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
              <h3>{editing ? `Edit ${editing.code}` : "Add Bus Stop"}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowModal(false)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleSave}>
              <div className="modal-body">
                {modalError && <div className="alert-error">{modalError}</div>}
                <div className="form-grid">
                  <FormField label="Stop Code" required>
                    <input
                      className="input"
                      value={form.code}
                      onChange={(e) => setForm({ ...form, code: e.target.value })}
                      required
                    />
                  </FormField>
                  <FormField label="Stop Name" required>
                    <input
                      className="input"
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      required
                    />
                  </FormField>
                  <FormField label="Area / Zone" required>
                    <input
                      className="input"
                      value={form.zone}
                      onChange={(e) => setForm({ ...form, zone: e.target.value })}
                      required
                    />
                  </FormField>
                  <FormField label="Status">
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
                <FormField label="Street Address">
                  <input
                    className="input"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                  />
                </FormField>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? "Saving..." : "Save Stop"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Bus Stop"
        message={deleteTarget ? `Delete stop ${deleteTarget.code} (${deleteTarget.name})?` : ""}
        confirmLabel="Delete"
        danger
        loading={submitting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
