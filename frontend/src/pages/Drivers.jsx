import { CalendarCheck, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { extractErrorMessage } from "../api/client";
import { createDriver, deleteDriver, fetchDrivers, updateDriver } from "../api/drivers";
import {
  createAttendanceRecord,
  fetchDriverAttendance,
  updateAttendanceRecord,
} from "../api/fleetOps";
import { fetchTrips } from "../api/trips";
import ConfirmDialog from "../components/common/ConfirmDialog";
import DataTable from "../components/common/DataTable";
import FilterBar from "../components/common/FilterBar";
import FormField from "../components/common/FormField";
import StatusBadge from "../components/common/StatusBadge";
import { useAuth } from "../hooks/useAuth";
import { usePagination } from "../hooks/usePagination";
import { DRIVER_STATUSES } from "../utils/constants";
import { formatDate, formatDateTime, formatLabel, getLocalDateString } from "../utils/formatters";
import { ROLES } from "../utils/roles";

const EMPTY_FORM = {
  employee_code: "",
  full_name: "",
  phone: "",
  license_number: "",
  license_expiry: "",
  status: "available",
};

export default function Drivers() {
  const { user } = useAuth();
  const canEdit = [ROLES.ADMIN, ROLES.TRANSPORT_MANAGER].includes(user?.role);
  const canManageDuty = [ROLES.ADMIN, ROLES.TRANSPORT_MANAGER, ROLES.DISPATCHER].includes(user?.role);
  const { page, pageSize, total, totalPages, setPage, updateMeta, resetPage } = usePagination(10);
  const attPag = usePagination(10);
  const [activeTab, setActiveTab] = useState("directory");
  const [drivers, setDrivers] = useState([]);
  const [attendanceRows, setAttendanceRows] = useState([]);
  const [attLoading, setAttLoading] = useState(false);
  const [attError, setAttError] = useState(null);
  const [showAttModal, setShowAttModal] = useState(false);
  const [attForm, setAttForm] = useState({
    driver_id: "",
    duty_date: getLocalDateString(),
    shift_name: "morning",
    status: "scheduled",
    notes: "",
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [banner, setBanner] = useState(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [editing, setEditing] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [historyDriver, setHistoryDriver] = useState(null);
  const [historyTrips, setHistoryTrips] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  async function openHistory(driver) {
    setHistoryDriver(driver);
    setHistoryLoading(true);
    try {
      const res = await fetchTrips({ driver_id: driver.id, page: 1, page_size: 25 });
      setHistoryTrips(res.items || []);
    } catch {
      setHistoryTrips([]);
    } finally {
      setHistoryLoading(false);
    }
  }

  const loadDrivers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchDrivers({
        page,
        page_size: pageSize,
        search: search || undefined,
        status: statusFilter || undefined,
      });
      setDrivers(res.items || []);
      updateMeta(res);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to load drivers"));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search, statusFilter, updateMeta]);

  const loadAttendance = useCallback(async () => {
    setAttLoading(true);
    setAttError(null);
    try {
      const res = await fetchDriverAttendance({ page: attPag.page, page_size: attPag.pageSize });
      setAttendanceRows(res.items || []);
      attPag.updateMeta(res);
    } catch (err) {
      setAttError(extractErrorMessage(err, "Failed to load attendance records"));
    } finally {
      setAttLoading(false);
    }
  }, [attPag.page, attPag.pageSize, attPag.updateMeta]);

  useEffect(() => {
    loadDrivers();
  }, [loadDrivers]);

  useEffect(() => {
    if (activeTab === "attendance") {
      loadAttendance();
    }
  }, [activeTab, loadAttendance]);

  async function handleSaveAttendance(e) {
    e.preventDefault();
    setSubmitting(true);
    setModalError(null);
    try {
      await createAttendanceRecord({
        driver_id: Number(attForm.driver_id),
        duty_date: attForm.duty_date,
        shift_name: attForm.shift_name,
        status: attForm.status,
        notes: attForm.notes.trim() || null,
      });
      setShowAttModal(false);
      setBanner({ type: "success", text: "Driver shift attendance saved." });
      loadAttendance();
    } catch (err) {
      setModalError(extractErrorMessage(err, "Failed to save attendance"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateAttStatus(row, nextStatus) {
    try {
      await updateAttendanceRecord(row.id, { status: nextStatus });
      setBanner({ type: "success", text: `${row.driver_name} marked as ${formatLabel(nextStatus)}.` });
      loadAttendance();
    } catch (err) {
      setBanner({ type: "error", text: extractErrorMessage(err, "Failed to update attendance") });
    }
  }

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalError(null);
    setShowModal(true);
  }

  function openEdit(driver) {
    setEditing(driver);
    setForm({
      employee_code: driver.employee_code,
      full_name: driver.full_name,
      phone: driver.phone,
      license_number: driver.license_number,
      license_expiry: driver.license_expiry || "",
      status: driver.status,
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
        license_expiry: form.license_expiry || null,
      };
      if (editing) {
        await updateDriver(editing.id, payload);
        setBanner({ type: "success", text: `Driver ${payload.full_name} updated.` });
      } else {
        await createDriver(payload);
        setBanner({ type: "success", text: `Driver ${payload.full_name} added.` });
      }
      setShowModal(false);
      loadDrivers();
    } catch (err) {
      setModalError(extractErrorMessage(err, "Failed to save driver"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      await deleteDriver(deleteTarget.id);
      setBanner({ type: "success", text: `Driver ${deleteTarget.full_name} deleted.` });
      setDeleteTarget(null);
      if (drivers.length === 1 && page > 1) {
        setPage(page - 1);
      } else {
        loadDrivers();
      }
    } catch (err) {
      setBanner({ type: "error", text: extractErrorMessage(err, "Cannot delete driver") });
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  const columns = [
    { key: "employee_code", label: "Code", tabular: true, render: (row) => <strong>{row.employee_code}</strong> },
    { key: "full_name", label: "Driver Name" },
    { key: "phone", label: "Contact (Demo)", tabular: true },
    { key: "license_number", label: "License (Demo)", tabular: true },
    { key: "license_expiry", label: "License Expiry", tabular: true, render: (row) => formatDate(row.license_expiry) },
    { key: "status", label: "Status", render: (row) => <StatusBadge status={row.status} /> },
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

  const attColumns = [
    {
      key: "driver_name",
      label: "Driver",
      render: (r) => (
        <div>
          <strong>{r.driver_name}</strong>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{r.employee_code}</div>
        </div>
      ),
    },
    { key: "duty_date", label: "Duty Date", tabular: true, render: (r) => formatDate(r.duty_date) },
    { key: "shift_name", label: "Shift", render: (r) => formatLabel(r.shift_name) },
    { key: "status", label: "Status", render: (r) => <StatusBadge status={r.status} /> },
    {
      key: "check_in_time",
      label: "Check-In / Out",
      tabular: true,
      render: (r) => (
        <div style={{ fontSize: 12 }}>
          <div>In: {r.check_in_time ? formatDateTime(r.check_in_time) : "—"}</div>
          <div style={{ color: "var(--text-muted)" }}>Out: {r.check_out_time ? formatDateTime(r.check_out_time) : "—"}</div>
        </div>
      ),
    },
    ...(canManageDuty
      ? [
          {
            key: "actions",
            label: "Actions",
            render: (r) => (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {r.status !== "checked_in" && r.status !== "completed" && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleUpdateAttStatus(r, "checked_in")}
                  >
                    Check In
                  </button>
                )}
                {r.status === "checked_in" && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleUpdateAttStatus(r, "completed")}
                  >
                    Check Out
                  </button>
                )}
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
          <h2>Drivers &amp; Duty Roster</h2>
          <p>Manage active driver profiles, commercial licenses, and shift attendance logs.</p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {canManageDuty && activeTab === "attendance" && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setAttForm({
                  driver_id: drivers[0]?.id ? String(drivers[0].id) : "",
                  duty_date: getLocalDateString(),
                  shift_name: "morning",
                  status: "scheduled",
                  notes: "",
                });
                setModalError(null);
                setShowAttModal(true);
              }}
            >
              <CalendarCheck size={15} />
              Schedule Shift
            </button>
          )}
          {canEdit && activeTab === "directory" && (
            <button type="button" className="btn btn-primary" onClick={openCreate}>
              <Plus size={16} />
              Add Driver
            </button>
          )}
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
        <button
          type="button"
          className={`btn ${activeTab === "directory" ? "btn-primary" : "btn-secondary"}`}
          onClick={() => setActiveTab("directory")}
        >
          Drivers Directory
        </button>
        <button
          type="button"
          className={`btn ${activeTab === "attendance" ? "btn-primary" : "btn-secondary"}`}
          onClick={() => setActiveTab("attendance")}
        >
          <CalendarCheck size={15} />
          Attendance &amp; Duty Shifts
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

      {activeTab === "directory" ? (
        <>
          <FilterBar
            onReset={() => {
              setSearch("");
              setStatusFilter("");
              resetPage();
            }}
          >
            <input
              className="input filter-input"
              placeholder="Search code, name, or license..."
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
              {DRIVER_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {formatLabel(st)}
                </option>
              ))}
            </select>
          </FilterBar>

          <DataTable
            columns={columns}
            rows={drivers}
            loading={loading}
            error={error}
            onRetry={loadDrivers}
            page={page}
            pageSize={pageSize}
            totalPages={totalPages}
            total={total}
            onPageChange={setPage}
          />
        </>
      ) : (
        <DataTable
          columns={attColumns}
          rows={attendanceRows}
          loading={attLoading}
          error={attError}
          onRetry={loadAttendance}
          page={attPag.page}
          pageSize={attPag.pageSize}
          totalPages={attPag.totalPages}
          total={attPag.total}
          onPageChange={attPag.setPage}
        />
      )}

      {showModal && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header">
              <h3>{editing ? `Edit ${editing.full_name}` : "Add Driver"}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowModal(false)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleSave}>
              <div className="modal-body">
                {modalError && <div className="alert-error">{modalError}</div>}
                <div className="form-grid">
                  <FormField label="Employee Code" required>
                    <input
                      className="input"
                      value={form.employee_code}
                      onChange={(e) => setForm({ ...form, employee_code: e.target.value })}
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
                  <FormField label="Contact (Demo)" required>
                    <input
                      className="input"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      required
                    />
                  </FormField>
                  <FormField label="License (Demo)" required>
                    <input
                      className="input"
                      value={form.license_number}
                      onChange={(e) => setForm({ ...form, license_number: e.target.value })}
                      required
                    />
                  </FormField>
                  <FormField label="License Expiry">
                    <input
                      type="date"
                      className="input"
                      value={form.license_expiry}
                      onChange={(e) => setForm({ ...form, license_expiry: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Status" required>
                    <select
                      className="select"
                      value={form.status}
                      onChange={(e) => setForm({ ...form, status: e.target.value })}
                    >
                      {DRIVER_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {formatLabel(st)}
                        </option>
                      ))}
                    </select>
                  </FormField>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? "Saving..." : "Save Driver"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Driver"
        message={deleteTarget ? `Delete driver ${deleteTarget.full_name}?` : ""}
        confirmLabel="Delete"
        danger
        loading={submitting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {historyDriver && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 640 }}>
            <div className="modal-header">
              <h3>Assignment History — {historyDriver.full_name}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setHistoryDriver(null)}>
                ✕
              </button>
            </div>
            <div className="modal-body">
              {historyLoading ? (
                <p style={{ color: "var(--text-muted)" }}>Loading assignment history...</p>
              ) : historyTrips.length === 0 ? (
                <p style={{ color: "var(--text-muted)" }}>No trips assigned to this driver yet.</p>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Trip</th>
                      <th>Route</th>
                      <th>Departure</th>
                      <th>Bus</th>
                      <th>Status / Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyTrips.map((t) => {
                      const assignEv = t.events?.find((e) => e.event_type === "assignment");
                      return (
                        <tr key={t.id}>
                          <td><strong>{t.trip_code}</strong></td>
                          <td>{t.route_code}</td>
                          <td style={{ fontSize: 12 }}>{formatDateTime(t.scheduled_departure)}</td>
                          <td>{t.bus_number || "Unassigned"}</td>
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
              <button type="button" className="btn btn-secondary" onClick={() => setHistoryDriver(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {showAttModal && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 460 }}>
            <div className="modal-header">
              <h3>Schedule / Log Driver Shift</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowAttModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSaveAttendance}>
              <div className="modal-body">
                {modalError && <div className="alert-error">{modalError}</div>}
                <FormField label="Driver" required>
                  <select
                    className="select"
                    value={attForm.driver_id}
                    onChange={(e) => setAttForm((p) => ({ ...p, driver_id: e.target.value }))}
                    required
                  >
                    <option value="">Select driver...</option>
                    {drivers.map((d) => (
                      <option key={d.id} value={d.id}>{d.employee_code} — {d.full_name}</option>
                    ))}
                  </select>
                </FormField>
                <div className="form-grid">
                  <FormField label="Duty Date" required>
                    <input
                      type="date"
                      className="input"
                      value={attForm.duty_date}
                      onChange={(e) => setAttForm((p) => ({ ...p, duty_date: e.target.value }))}
                      required
                    />
                  </FormField>
                  <FormField label="Shift" required>
                    <select
                      className="select"
                      value={attForm.shift_name}
                      onChange={(e) => setAttForm((p) => ({ ...p, shift_name: e.target.value }))}
                    >
                      <option value="morning">Morning</option>
                      <option value="afternoon">Afternoon</option>
                      <option value="evening">Evening</option>
                      <option value="night">Night</option>
                    </select>
                  </FormField>
                </div>
                <FormField label="Status" required>
                  <select
                    className="select"
                    value={attForm.status}
                    onChange={(e) => setAttForm((p) => ({ ...p, status: e.target.value }))}
                  >
                    <option value="scheduled">Scheduled</option>
                    <option value="checked_in">Checked In</option>
                    <option value="completed">Completed</option>
                    <option value="on_leave">On Leave</option>
                    <option value="absent">Absent</option>
                  </select>
                </FormField>
                <FormField label="Notes">
                  <input
                    className="input"
                    value={attForm.notes}
                    onChange={(e) => setAttForm((p) => ({ ...p, notes: e.target.value }))}
                    placeholder="Optional shift remark"
                  />
                </FormField>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowAttModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? "Saving..." : "Save Shift"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
