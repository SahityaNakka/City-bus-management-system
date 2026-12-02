import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { extractErrorMessage } from "../api/client";
import {
  createUser,
  deleteUser,
  fetchRoles,
  fetchSystemSettings,
  fetchUsers,
  updateUser,
} from "../api/users";
import ConfirmDialog from "../components/common/ConfirmDialog";
import DataTable from "../components/common/DataTable";
import FilterBar from "../components/common/FilterBar";
import FormField from "../components/common/FormField";
import StatusBadge from "../components/common/StatusBadge";
import { useAuth } from "../hooks/useAuth";
import { usePagination } from "../hooks/usePagination";
import { formatDateTime, formatLabel } from "../utils/formatters";

const EMPTY_FORM = {
  email: "",
  full_name: "",
  phone: "",
  password: "",
  role_name: "passenger",
  is_active: true,
};

export default function Users() {
  const { user: currentUser } = useAuth();
  const { page, pageSize, total, totalPages, setPage, updateMeta, resetPage } = usePagination(10);
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [sysSettings, setSysSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [banner, setBanner] = useState(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");

  const [editing, setEditing] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [usersRes, rolesRes, settingsRes] = await Promise.all([
        fetchUsers({
          page,
          page_size: pageSize,
          search: search || undefined,
          role_name: roleFilter || undefined,
        }),
        fetchRoles(),
        fetchSystemSettings().catch(() => null),
      ]);
      setUsers(usersRes.items || []);
      updateMeta(usersRes);
      setRoles(rolesRes || []);
      setSysSettings(settingsRes);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to load users"));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search, roleFilter, updateMeta]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalError(null);
    setShowModal(true);
  }

  function openEdit(user) {
    setEditing(user);
    setForm({
      email: user.email,
      full_name: user.full_name,
      phone: user.phone || "",
      password: "",
      role_name: user.role_name,
      is_active: user.is_active,
    });
    setModalError(null);
    setShowModal(true);
  }

  async function handleSave(e) {
    e.preventDefault();
    setSubmitting(true);
    setModalError(null);
    try {
      if (editing) {
        await updateUser(editing.id, {
          email: form.email,
          full_name: form.full_name,
          phone: form.phone || null,
          role_name: form.role_name,
          is_active: form.is_active,
          password: form.password || undefined,
        });
        setBanner({ type: "success", text: `User ${form.email} updated successfully.` });
      } else {
        await createUser({
          email: form.email,
          full_name: form.full_name,
          phone: form.phone || null,
          password: form.password,
          role_name: form.role_name,
          is_active: form.is_active,
        });
        setBanner({ type: "success", text: `User ${form.email} created successfully.` });
      }
      setShowModal(false);
      loadData();
    } catch (err) {
      setModalError(extractErrorMessage(err, "Failed to save user"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      const res = await deleteUser(deleteTarget.id);
      setDeleteTarget(null);
      setBanner({ type: "success", text: res?.message || `User ${deleteTarget.email} removed.` });
      const wasDeactivated = (res?.message || "").toLowerCase().includes("deactivated");
      if (!wasDeactivated && users.length === 1 && page > 1) {
        setPage(page - 1);
      } else {
        loadData();
      }
    } catch (err) {
      setBanner({ type: "error", text: extractErrorMessage(err, "Cannot delete user") });
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  const columns = [
    { key: "full_name", label: "Full Name", render: (row) => <strong>{row.full_name}</strong> },
    { key: "email", label: "Email" },
    { key: "phone", label: "Phone", tabular: true },
    {
      key: "role_name",
      label: "Role",
      render: (row) => (
        <span style={{ textTransform: "capitalize" }}>{formatLabel(row.role_name)}</span>
      ),
    },
    {
      key: "is_active",
      label: "Status",
      render: (row) => <StatusBadge status={row.is_active ? "active" : "inactive"} />,
    },
    { key: "created_at", label: "Created", tabular: true, render: (row) => formatDateTime(row.created_at) },
    {
      key: "actions",
      label: "Actions",
      render: (row) => (
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(row)}>
            Edit
          </button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={currentUser?.id === row.id}
            title={currentUser?.id === row.id ? "Cannot delete your own active session account" : "Delete or deactivate user"}
            onClick={() => setDeleteTarget(row)}
          >
            Delete
          </button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>User &amp; Role Management</h2>
          <p>Provision accounts, assign system roles, and control access status.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={openCreate}>
          <Plus size={16} />
          Add User
        </button>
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
          setRoleFilter("");
          resetPage();
        }}
      >
        <input
          className="input filter-input"
          placeholder="Search name, email, or phone..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            resetPage();
          }}
        />
        <select
          className="select filter-select"
          value={roleFilter}
          onChange={(e) => {
            setRoleFilter(e.target.value);
            resetPage();
          }}
        >
          <option value="">All roles</option>
          {roles.map((r) => (
            <option key={r.id} value={r.name}>
              {formatLabel(r.name)}
            </option>
          ))}
        </select>
      </FilterBar>

      <DataTable
        columns={columns}
        rows={users}
        loading={loading}
        error={error}
        onRetry={loadData}
        page={page}
        pageSize={pageSize}
        totalPages={totalPages}
        total={total}
        onPageChange={setPage}
      />

      {roles.length > 0 && (
        <div className="card" style={{ marginTop: 20 }}>
          <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>System Roles &amp; Responsibilities</h3>
          </div>
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Responsibilities</th>
                </tr>
              </thead>
              <tbody>
                {roles.map((r) => (
                  <tr key={r.id}>
                    <td style={{ textTransform: "capitalize" }}>
                      <strong>{formatLabel(r.name)}</strong>
                    </td>
                    <td>{r.description || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {sysSettings && (
        <div className="card" style={{ marginTop: 20 }}>
          <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>System Settings &amp; Operational Thresholds</h3>
          </div>
          <div className="card-body">
            <div className="form-grid">
              <div>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Platform Name</div>
                <strong>{sysSettings.app_name}</strong>
              </div>
              <div>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Environment</div>
                <strong style={{ textTransform: "capitalize" }}>{sysSettings.app_env}</strong>
              </div>
              <div>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Passenger Self-Cancellation Cutoff</div>
                <strong className="tabular">{sysSettings.booking_cancellation_cutoff_minutes} minutes</strong>
              </div>
              <div>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Session Token TTL</div>
                <strong className="tabular">{sysSettings.access_token_expire_minutes} minutes</strong>
              </div>
            </div>
          </div>
        </div>
      )}

      {showModal && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header">
              <h3>{editing ? `Edit ${editing.email}` : "Create User"}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowModal(false)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleSave}>
              <div className="modal-body">
                {modalError && <div className="alert-error">{modalError}</div>}
                <div className="form-grid">
                  <FormField label="Email" required>
                    <input
                      type="email"
                      className="input"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      required
                    />
                  </FormField>
                  <FormField label="Full Name" required>
                    <input
                      className="input"
                      value={form.full_name}
                      onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                      required
                    />
                  </FormField>
                  <FormField label="Phone">
                    <input
                      className="input"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Role" required>
                    <select
                      className="select"
                      value={form.role_name}
                      onChange={(e) => setForm({ ...form, role_name: e.target.value })}
                    >
                      {roles.map((r) => (
                        <option key={r.id} value={r.name}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Account Status">
                    <select
                      className="select"
                      value={String(form.is_active)}
                      onChange={(e) => setForm({ ...form, is_active: e.target.value === "true" })}
                    >
                      <option value="true">Active</option>
                      <option value="false">Inactive</option>
                    </select>
                  </FormField>
                  <FormField label={editing ? "Reset Password (optional)" : "Password"} required={!editing}>
                    <input
                      type="password"
                      className="input"
                      value={form.password}
                      onChange={(e) => setForm({ ...form, password: e.target.value })}
                      required={!editing}
                      placeholder={editing ? "Leave blank to keep unchanged" : "Min 6 characters"}
                    />
                  </FormField>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? "Saving..." : "Save User"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete User"
        message={
          deleteTarget
            ? `Delete user ${deleteTarget.full_name} (${deleteTarget.email})? Referenced accounts will be safely deactivated.`
            : ""
        }
        confirmLabel="Delete"
        danger
        loading={submitting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
