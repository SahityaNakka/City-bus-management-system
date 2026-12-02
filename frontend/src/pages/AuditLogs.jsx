import { useCallback, useEffect, useState } from "react";
import { fetchAuditLogs } from "../api/auditLogs";
import { extractErrorMessage } from "../api/client";
import DataTable from "../components/common/DataTable";
import FilterBar from "../components/common/FilterBar";
import { usePagination } from "../hooks/usePagination";
import { formatDateTime } from "../utils/formatters";

export default function AuditLogs() {
  const { page, pageSize, total, totalPages, setPage, updateMeta, resetPage } = usePagination(10);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState("");
  const [entityType, setEntityType] = useState("");

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAuditLogs({
        page,
        page_size: pageSize,
        search: search || undefined,
        entity_type: entityType || undefined,
      });
      setLogs(res.items || []);
      updateMeta(res);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to load audit logs"));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search, entityType, updateMeta]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const columns = [
    { key: "created_at", label: "Timestamp", tabular: true, render: (row) => formatDateTime(row.created_at) },
    { key: "actor_email", label: "Actor", render: (row) => row.actor_email || "System" },
    { key: "action", label: "Action", render: (row) => <strong>{row.action}</strong> },
    { key: "entity_type", label: "Entity" },
    { key: "entity_id", label: "Record ID", tabular: true },
    { key: "details", label: "Details" },
  ];

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>System Audit Logs</h2>
          <p>Chronological trail of administrative, dispatch, and ticketing mutations.</p>
        </div>
      </div>

      <FilterBar
        onReset={() => {
          setSearch("");
          setEntityType("");
          resetPage();
        }}
      >
        <input
          className="input filter-input"
          placeholder="Search actor, action, or details..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            resetPage();
          }}
        />
        <select
          className="select filter-select"
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value);
            resetPage();
          }}
        >
          <option value="">All entities</option>
          <option value="auth">auth</option>
          <option value="user">user</option>
          <option value="bus">bus</option>
          <option value="driver">driver</option>
          <option value="stop">stop</option>
          <option value="route">route</option>
          <option value="schedule">schedule</option>
          <option value="trip">trip</option>
          <option value="booking">booking</option>
        </select>
      </FilterBar>

      <DataTable
        columns={columns}
        rows={logs}
        loading={loading}
        error={error}
        onRetry={loadLogs}
        page={page}
        pageSize={pageSize}
        totalPages={totalPages}
        total={total}
        onPageChange={setPage}
      />
    </div>
  );
}
