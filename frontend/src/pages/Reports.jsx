import { useCallback, useEffect, useState } from "react";
import { fetchBuses } from "../api/buses";
import { extractErrorMessage } from "../api/client";
import { fetchDrivers } from "../api/drivers";
import { fetchReportsOverview, fetchTripOperationsReport } from "../api/reports";
import { fetchRoutes } from "../api/routes";
import ErrorState from "../components/common/ErrorState";
import FilterBar from "../components/common/FilterBar";
import LoadingState from "../components/common/LoadingState";
import Pagination from "../components/common/Pagination";
import StatusBadge from "../components/common/StatusBadge";
import { TRIP_STATUSES } from "../utils/constants";
import { formatCurrency, formatDateTime, formatLabel } from "../utils/formatters";

export default function Reports() {
  const [report, setReport] = useState(null);
  const [tripOps, setTripOps] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [buses, setBuses] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [filterRouteId, setFilterRouteId] = useState("");
  const [filterBusId, setFilterBusId] = useState("");
  const [filterDriverId, setFilterDriverId] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [tripOpsPage, setTripOpsPage] = useState(1);
  const tripOpsPageSize = 10;

  useEffect(() => {
    Promise.all([
      fetchRoutes({ page: 1, page_size: 100 }),
      fetchBuses({ page: 1, page_size: 100 }),
      fetchDrivers({ page: 1, page_size: 100 }),
    ])
      .then(([r, b, d]) => {
        setRoutes(r.items || []);
        setBuses(b.items || []);
        setDrivers(d.items || []);
      })
      .catch(() => {});
  }, []);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const routeId = filterRouteId ? Number(filterRouteId) : undefined;
      const busId = filterBusId ? Number(filterBusId) : undefined;
      const driverId = filterDriverId ? Number(filterDriverId) : undefined;

      const [overviewData, tripOpsData] = await Promise.all([
        fetchReportsOverview({
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          route_id: routeId,
          bus_id: busId,
          driver_id: driverId,
        }),
        fetchTripOperationsReport({
          service_date: dateFrom && dateFrom === dateTo ? dateFrom : undefined,
          route_id: routeId,
          bus_id: busId,
          driver_id: driverId,
          status: filterStatus || undefined,
        }),
      ]);
      setReport(overviewData);
      setTripOps(tripOpsData || []);
      setTripOpsPage(1);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to load reports"));
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, filterRouteId, filterBusId, filterDriverId, filterStatus]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  if (loading) return <LoadingState message="Compiling operational reports..." />;
  if (error) return <ErrorState message={error} onRetry={loadReports} />;

  const tripOpsTotalPages = Math.max(1, Math.ceil(tripOps.length / tripOpsPageSize));
  const safeTripOpsPage = Math.min(tripOpsPage, tripOpsTotalPages);
  const pagedTripOps = tripOps.slice(
    (safeTripOpsPage - 1) * tripOpsPageSize,
    safeTripOpsPage * tripOpsPageSize
  );

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>Operational &amp; Booking Reports</h2>
          <p>
            Trip operations, route schedules, booking summary, bus utilization, driver assignments,
            and cancellations.
          </p>
        </div>
      </div>

      <div className="stats-grid-4">
        <div className="stat-card">
          <div className="stat-card-top">On-Time Performance</div>
          <div className="stat-card-value">{report.on_time_rate_percent}%</div>
          <div className="stat-card-sub">
            {report.completed_trips} completed • {report.cancelled_trips} cancelled
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-card-top">Total Trips</div>
          <div className="stat-card-value">{report.total_trips}</div>
          <div className="stat-card-sub">Matching current filters</div>
        </div>
        <div className="stat-card">
          <div className="stat-card-top">Total Bookings</div>
          <div className="stat-card-value">{report.total_bookings}</div>
          <div className="stat-card-sub">{report.cancelled_bookings} cancelled</div>
        </div>
                <div className="stat-card">
                  <div className="stat-card-top">Demo Ticket Value</div>
                  <div className="stat-card-value">{formatCurrency(report.total_revenue)}</div>
                  <div className="stat-card-sub">Excludes cancelled tickets</div>
                </div>
      </div>

      <FilterBar
        onReset={() => {
          setDateFrom("");
          setDateTo("");
          setFilterRouteId("");
          setFilterBusId("");
          setFilterDriverId("");
          setFilterStatus("");
        }}
      >
        <input
          type="date"
          className="input filter-select"
          title="From date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
        />
        <input
          type="date"
          className="input filter-select"
          title="To date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
        />
        <select
          className="select filter-select"
          value={filterRouteId}
          onChange={(e) => setFilterRouteId(e.target.value)}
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
          value={filterBusId}
          onChange={(e) => setFilterBusId(e.target.value)}
        >
          <option value="">All buses</option>
          {buses.map((b) => (
            <option key={b.id} value={b.id}>
              {b.bus_number}
            </option>
          ))}
        </select>
        <select
          className="select filter-select"
          value={filterDriverId}
          onChange={(e) => setFilterDriverId(e.target.value)}
        >
          <option value="">All drivers</option>
          {drivers.map((d) => (
            <option key={d.id} value={d.id}>
              {d.full_name}
            </option>
          ))}
        </select>
        <select
          className="select filter-select"
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
        >
          <option value="">All trip statuses</option>
          {TRIP_STATUSES.map((st) => (
            <option key={st} value={st}>
              {formatLabel(st)}
            </option>
          ))}
        </select>
      </FilterBar>

      <div className="card" style={{ marginBottom: 20 }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>1. Trip Operations Report</h3>
        </div>
        <div className="table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th>Trip</th>
                <th>Date</th>
                <th>Route</th>
                <th>Bus / Driver</th>
                <th>Scheduled</th>
                <th>Actual</th>
                <th>Booked / Pax</th>
                <th>Delay</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {tripOps.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: "center", color: "var(--text-muted)" }}>
                    No trips match these filters.
                  </td>
                </tr>
              ) : (
                pagedTripOps.map((t) => (
                  <tr key={t.trip_id}>
                    <td className="tabular"><strong>{t.trip_code}</strong></td>
                    <td className="tabular">{t.service_date}</td>
                    <td className="tabular">{t.route_code}</td>
                    <td>{t.bus_number || "Unassigned"} • {t.driver_name || "Unassigned"}</td>
                    <td className="tabular" style={{ fontSize: 12 }}>{formatDateTime(t.scheduled_departure)}</td>
                    <td className="tabular" style={{ fontSize: 12 }}>
                      {t.actual_departure ? formatDateTime(t.actual_departure) : "—"}
                    </td>
                    <td className="tabular">{t.booked_seats} / {t.passenger_count ?? "—"}</td>
                    <td className="tabular">{t.delay_minutes > 0 ? `+${t.delay_minutes}m (${t.delay_reason || "—"})` : "On time"}</td>
                    <td><StatusBadge status={t.status} /></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {tripOps.length > 0 && (
          <Pagination
            page={safeTripOpsPage}
            pageSize={tripOpsPageSize}
            totalPages={tripOpsTotalPages}
            total={tripOps.length}
            onPageChange={setTripOpsPage}
          />
        )}
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>2. Route Schedule Report</h3>
        </div>
        <div className="table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th>Route</th>
                <th>Stop Sequence</th>
                <th>Departure → Arrival</th>
                <th>Days</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {(report.route_schedules || []).map((rs) => (
                <tr key={rs.schedule_id}>
                  <td><strong>{rs.route_code}</strong> — {rs.route_name}</td>
                  <td style={{ fontSize: 12 }}>{rs.stop_sequence}</td>
                  <td>{rs.departure_time} → {rs.arrival_time}</td>
                  <td style={{ fontSize: 12 }}>{rs.days_of_week}</td>
                  <td><StatusBadge status={rs.is_active ? "active" : "inactive"} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {tripOps.length > 0 && (
          <Pagination
            page={safeTripOpsPage}
            pageSize={tripOpsPageSize}
            totalPages={tripOpsTotalPages}
            total={tripOps.length}
            onPageChange={setTripOpsPage}
          />
        )}
      </div>

      <div className="grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>3. Booking Summary by Route</h3>
          </div>
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Route</th>
                  <th>Confirmed</th>
                  <th>Completed</th>
                  <th>Cancelled</th>
                  <th>Seats</th>
                  <th>Value</th>
                </tr>
              </thead>
              <tbody>
                {report.route_performance.map((item) => (
                  <tr key={item.route_id}>
                    <td className="tabular"><strong>{item.route_code}</strong></td>
                    <td className="tabular">{item.confirmed_count}</td>
                    <td className="tabular">{item.completed_count}</td>
                    <td className="tabular">{item.cancelled_count}</td>
                    <td className="tabular">{item.seats_sold}</td>
                    <td className="tabular"><strong>{formatCurrency(item.revenue)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>4. Driver Assignment Report</h3>
          </div>
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Driver</th>
                  <th>Assigned</th>
                  <th>Completed</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {report.driver_assignments.map((d) => (
                  <tr key={d.driver_id}>
                    <td><strong>{d.employee_code}</strong></td>
                    <td>{d.full_name}</td>
                    <td>{d.trips_assigned}</td>
                    <td>{d.completed_trips}</td>
                    <td><StatusBadge status={d.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>5. Bus Utilization</h3>
          </div>
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Bus</th>
                  <th>Type</th>
                  <th>Cap.</th>
                  <th>Trips</th>
                  <th>Pax</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {report.fleet_utilization.map((bus) => (
                  <tr key={bus.bus_id}>
                    <td><strong>{bus.bus_number}</strong></td>
                    <td>{bus.bus_type}</td>
                    <td>{bus.capacity}</td>
                    <td>{bus.trips_assigned}</td>
                    <td>{bus.passenger_count_total}</td>
                    <td><StatusBadge status={bus.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>6. Cancellation Report</h3>
          </div>
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Ref</th>
                  <th>Route</th>
                  <th>Cancelled At</th>
                  <th>Reason</th>
                  <th>Authorized User</th>
                </tr>
              </thead>
              <tbody>
                {report.cancellations.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)" }}>
                      No cancellations recorded.
                    </td>
                  </tr>
                ) : (
                  report.cancellations.map((c, idx) => (
                    <tr key={`${c.entity_type}-${c.reference}-${idx}`}>
                      <td style={{ textTransform: "capitalize" }}>{c.entity_type}</td>
                      <td><strong>{c.reference}</strong></td>
                      <td>{c.route_code}</td>
                      <td style={{ fontSize: 12 }}>{formatDateTime(c.cancelled_at)}</td>
                      <td>{c.reason || "—"}</td>
                      <td style={{ fontSize: 12 }}>{c.actor_email || "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 20 }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>7. Peak-Hour &amp; Passenger Demand Analysis</h3>
        </div>
        <div className="table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th>Time Window (IST)</th>
                <th>Trips</th>
                <th>Seats Sold</th>
                <th>Capacity</th>
                <th>Load Factor</th>
                <th>Demo Value</th>
              </tr>
            </thead>
            <tbody>
              {!report.peak_hours || report.peak_hours.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)" }}>
                    No trip demand data for the selected filters.
                  </td>
                </tr>
              ) : (
                report.peak_hours.map((slot) => (
                  <tr key={slot.hour_slot}>
                    <td className="tabular"><strong>{slot.hour_slot}</strong></td>
                    <td className="tabular">{slot.trips_count}</td>
                    <td className="tabular">{slot.seats_sold}</td>
                    <td className="tabular">{slot.total_capacity}</td>
                    <td style={{ minWidth: 160 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div className="breakdown-track" style={{ flex: 1 }}>
                          <div
                            className="breakdown-fill"
                            style={{
                              width: `${Math.min(100, slot.load_factor_percent)}%`,
                              background: slot.load_factor_percent >= 70 ? "#dc2626" : "#2563eb",
                            }}
                          />
                        </div>
                        <span className="tabular" style={{ fontSize: 12, fontWeight: 600 }}>
                          {slot.load_factor_percent}%
                        </span>
                      </div>
                    </td>
                    <td className="tabular"><strong>{formatCurrency(slot.revenue)}</strong></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
