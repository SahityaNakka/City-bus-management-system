import {
  Activity,
  BarChart3,
  Bus,
  ClipboardList,
  Compass,
  DollarSign,
  Search,
  Ticket,
  UserCheck,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { fetchMyBookings } from "../api/bookings";
import { extractErrorMessage } from "../api/client";
import { fetchDashboardSummary, fetchPassengerDashboardSummary } from "../api/dashboard";
import { driverCheckIn, driverCheckOut, fetchDriverAttendance } from "../api/fleetOps";
import { fetchRoutes } from "../api/routes";
import { fetchTrips, searchPublicTrips } from "../api/trips";
import ErrorState from "../components/common/ErrorState";
import LoadingState from "../components/common/LoadingState";
import StatusBadge from "../components/common/StatusBadge";
import { RouteBadge, SeatCapacityBar, StopTimeline } from "../components/common/TransitWidgets";
import { useAuth } from "../hooks/useAuth";
import { formatCurrency, formatDateTime, formatLabel, getLocalDateString } from "../utils/formatters";
import { ROLES } from "../utils/roles";

const TRIP_STATUS_BREAKDOWN_CONFIG = [
  { key: "scheduled", label: "Scheduled", color: "#0284c7" },
  { key: "assigned", label: "Assigned", color: "#2563eb" },
  { key: "boarding", label: "Boarding", color: "#7c3aed" },
  { key: "in_progress", label: "In Progress", color: "#4f46e5" },
  { key: "completed", label: "Completed", color: "#16a34a" },
  { key: "delayed", label: "Delayed", color: "#f59e0b" },
  { key: "cancelled", label: "Cancelled", color: "#dc2626" },
];

export default function Dashboard() {
  const { user } = useAuth();
  const role = user?.role;

  const [serviceDate, setServiceDate] = useState(() => getLocalDateString());
  const [summary, setSummary] = useState(null);
  const [passengerSummary, setPassengerSummary] = useState(null);
  const [trips, setTrips] = useState([]);
  const [myBookings, setMyBookings] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [driverAttendance, setDriverAttendance] = useState([]);
  const [dutyBusy, setDutyBusy] = useState(false);
  const [dutyMessage, setDutyMessage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    setSummary(null);
    setPassengerSummary(null);
    setMyBookings([]);
    setTrips([]);
    setRoutes([]);
  }, [user?.id]);

  const loadData = useCallback(
    async ({ silent = false } = {}) => {
      if (!user?.id) {
        setLoading(false);
        return;
      }
      if (!silent) {
        setLoading(true);
      }
      setError(null);
      try {
        if (role === ROLES.PASSENGER) {
          const [paxStats, bookingsRes, pubTripsRes] = await Promise.all([
            fetchPassengerDashboardSummary(),
            fetchMyBookings({ page: 1, page_size: 6 }),
            searchPublicTrips({ page: 1, page_size: 6 }),
          ]);
          setPassengerSummary(paxStats);
          setMyBookings(bookingsRes.items || []);
          setTrips(pubTripsRes.items || []);
        } else if (role === ROLES.DRIVER) {
          const [driverTripsRes, routesRes, attRes] = await Promise.all([
            fetchTrips({ page: 1, page_size: 12, mine: true }),
            fetchRoutes({ page: 1, page_size: 100 }),
            fetchDriverAttendance({ page: 1, page_size: 5 }),
          ]);
          setTrips(driverTripsRes.items || []);
          setRoutes(routesRes.items || []);
          setDriverAttendance(attRes.items || []);
        } else {
          const [sumData, tripsData] = await Promise.all([
            fetchDashboardSummary({ service_date: serviceDate || undefined }),
            fetchTrips({ page: 1, page_size: 6, service_date: serviceDate || undefined }),
          ]);
          setSummary(sumData);
          setTrips(tripsData.items || []);
        }
      } catch (err) {
        setError(extractErrorMessage(err, "Failed to load dashboard"));
      } finally {
        setLoading(false);
      }
    },
    [user?.id, role, serviceDate]
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const refreshLive = () => loadData({ silent: true });
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        refreshLive();
      }
    };

    window.addEventListener("focus", refreshLive);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("cbms:trips-updated", refreshLive);

    let channel = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel("cbms_updates");
        channel.onmessage = () => refreshLive();
      } catch {
        channel = null;
      }
    }

    return () => {
      window.removeEventListener("focus", refreshLive);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("cbms:trips-updated", refreshLive);
      if (channel) channel.close();
    };
  }, [loadData]);

  if (loading) return <LoadingState message="Loading workspace overview..." />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  // 1. Dedicated Passenger Portal
  if (role === ROLES.PASSENGER) {
    const activeBookingsCount =
      passengerSummary?.confirmed_bookings ??
      myBookings.filter((b) => b.status === "confirmed").length;
    const totalBookingsCount = passengerSummary?.total_bookings ?? myBookings.length;
    const cancelledCount =
      passengerSummary?.cancelled_bookings ??
      myBookings.filter((b) => b.status === "cancelled").length;
    const upcomingTripsCount = passengerSummary?.upcoming_trips ?? activeBookingsCount;
    const totalSeats =
      passengerSummary?.reserved_seats ??
      myBookings
        .filter((b) => b.status === "confirmed")
        .reduce((acc, b) => acc + (b.seat_count || 0), 0);
    const availableTripsCount = passengerSummary?.published_trips_available ?? trips.length;

    return (
      <div>
        <div className="dashboard-control-banner">
          <div>
            <h2>Passenger Portal</h2>
            <p>
              Welcome, <strong>{user?.full_name}</strong> ({user?.email}) — your personal demo bookings &amp; Hyderabad trip search.
            </p>
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <Link to="/search-trips" className="btn btn-primary">
              <Search size={15} />
              Search &amp; Book Trips
            </Link>
            <Link to="/bookings" className="btn btn-secondary">
              <Ticket size={15} />
              My Bookings
            </Link>
          </div>
        </div>

        <div className="stats-grid-4">
          <div className="stat-card stat-card-emerald">
            <div className="stat-card-top">
              <span>My Total Bookings</span>
              <div className="stat-icon-box" style={{ background: "#dcfce7", color: "#166534" }}>
                <Ticket size={18} />
              </div>
            </div>
            <div className="stat-card-value">{totalBookingsCount}</div>
            <div className="stat-card-sub">
              {activeBookingsCount} confirmed • {cancelledCount} cancelled
            </div>
          </div>
          <div className="stat-card stat-card-blue">
            <div className="stat-card-top">
              <span>Upcoming Trips / Seats</span>
              <div className="stat-icon-box" style={{ background: "#eff6ff", color: "#2563eb" }}>
                <Bus size={18} />
              </div>
            </div>
            <div className="stat-card-value">{upcomingTripsCount}</div>
            <div className="stat-card-sub">{totalSeats} reserved seat(s) active</div>
          </div>
          <div className="stat-card stat-card-indigo">
            <div className="stat-card-top">
              <span>Published Trips Available</span>
              <div className="stat-icon-box" style={{ background: "#e0e7ff", color: "#3730a3" }}>
                <Compass size={18} />
              </div>
            </div>
            <div className="stat-card-value">{availableTripsCount}</div>
            <div className="stat-card-sub">Open for demo seat reservation</div>
          </div>
          <div className="stat-card stat-card-amber">
            <div className="stat-card-top">
              <span>Environment</span>
              <div className="stat-icon-box" style={{ background: "#fef3c7", color: "#92400e" }}>
                <DollarSign size={18} />
              </div>
            </div>
            <div className="stat-card-value" style={{ fontSize: 20 }}>DEMO ONLY</div>
            <div className="stat-card-sub">No real payment gateway connected</div>
          </div>
        </div>

        <div className="card" style={{ marginBottom: 20 }}>
          <div className="card-header">
            <h3>My Recent Demo Bookings</h3>
            <Link to="/bookings" className="btn btn-ghost btn-sm">
              Manage all bookings
            </Link>
          </div>
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Trip / Route</th>
                  <th>Departure</th>
                  <th>Seats</th>
                  <th>Demo Fare</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {myBookings.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)" }}>
                      No bookings yet. Visit Search &amp; Book to reserve seats.
                    </td>
                  </tr>
                ) : (
                  myBookings.map((b) => (
                    <tr key={b.id}>
                      <td className="tabular"><strong>{b.booking_reference}</strong></td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <RouteBadge code={b.route_code} />
                          <span>{b.trip_code}</span>
                        </div>
                      </td>
                      <td className="tabular">{formatDateTime(b.scheduled_departure)}</td>
                      <td className="tabular">{b.seat_count} ({b.seat_numbers || "—"})</td>
                      <td className="tabular"><strong>{formatCurrency(b.total_fare)}</strong></td>
                      <td><StatusBadge status={b.status} /></td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3>Published Trips Available</h3>
            <Link to="/search-trips" className="btn btn-ghost btn-sm">
              Search all trips
            </Link>
          </div>
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Trip</th>
                  <th>Route</th>
                  <th>Departure</th>
                  <th>Seats</th>
                  <th>Fare</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {trips.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)" }}>
                      No published trips currently available.
                    </td>
                  </tr>
                ) : (
                  trips.map((t) => (
                    <tr key={t.id}>
                      <td className="tabular"><strong>{t.trip_code}</strong></td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <RouteBadge code={t.route_code} />
                          <span>{t.route_name}</span>
                        </div>
                        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                          {t.origin} → {t.destination}
                        </div>
                      </td>
                      <td className="tabular">{formatDateTime(t.scheduled_departure)}</td>
                      <td><SeatCapacityBar booked={t.booked_seats} total={t.total_seats} /></td>
                      <td className="tabular"><strong>{formatCurrency(t.fare_amount)}</strong></td>
                      <td><StatusBadge status={t.status} /></td>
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

  // 2. Dedicated Driver Dashboard (Assigned Trips & Ordered Stops Only)
  if (role === ROLES.DRIVER) {
    const activeCount = trips.filter((t) => ["boarding", "in_progress"].includes(t.status)).length;
    const assignedCount = trips.filter((t) => ["scheduled", "assigned"].includes(t.status)).length;
    const completedCount = trips.filter((t) => t.status === "completed").length;
    const todayIso = getLocalDateString();
    const todayDuty = driverAttendance.find((a) => a.duty_date === todayIso);

    async function handleDriverDuty(action) {
      setDutyBusy(true);
      setDutyMessage(null);
      try {
        const res =
          action === "in"
            ? await driverCheckIn({ shift_name: todayDuty?.shift_name || "morning" })
            : await driverCheckOut({ shift_name: todayDuty?.shift_name || "morning" });
        setDutyMessage(`Duty status updated: ${formatLabel(res.status)} (${res.shift_name} shift).`);
        loadData({ silent: true });
      } catch (err) {
        setDutyMessage(extractErrorMessage(err, "Unable to update duty status"));
      } finally {
        setDutyBusy(false);
      }
    }

    return (
      <div>
        <div className="dashboard-control-banner">
          <div>
            <h2>Driver Assignment Workspace</h2>
            <p>
              Welcome, <strong>{user?.full_name}</strong> — your assigned trips, ordered route stops, and departure/arrival logging.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={dutyBusy || todayDuty?.status === "checked_in" || todayDuty?.status === "completed"}
              onClick={() => handleDriverDuty("in")}
            >
              {todayDuty?.status === "checked_in" ? "Shift Checked In" : "Duty Check-In"}
            </button>
            {todayDuty?.status === "checked_in" && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={dutyBusy}
                onClick={() => handleDriverDuty("out")}
              >
                Duty Check-Out
              </button>
            )}
            <Link to="/trips" className="btn btn-primary">
              <Compass size={15} />
              Open My Assigned Trips
            </Link>
          </div>
        </div>

        {dutyMessage && (
          <div className="alert-success" style={{ marginBottom: 16 }}>
            {dutyMessage}
          </div>
        )}

        <div className="stats-grid-4">
          <div className="stat-card stat-card-blue">
            <div className="stat-card-top">
              <span>Assigned Trips</span>
              <div className="stat-icon-box" style={{ background: "#eff6ff", color: "#2563eb" }}>
                <Compass size={18} />
              </div>
            </div>
            <div className="stat-card-value">{trips.length}</div>
            <div className="stat-card-sub">{assignedCount} awaiting departure</div>
          </div>
          <div className="stat-card stat-card-indigo">
            <div className="stat-card-top">
              <span>In Progress / Boarding</span>
              <div className="stat-icon-box" style={{ background: "#e0e7ff", color: "#3730a3" }}>
                <Activity size={18} />
              </div>
            </div>
            <div className="stat-card-value">{activeCount}</div>
            <div className="stat-card-sub">Currently on route</div>
          </div>
          <div className="stat-card stat-card-emerald">
            <div className="stat-card-top">
              <span>Completed</span>
              <div className="stat-icon-box" style={{ background: "#dcfce7", color: "#166534" }}>
                <Bus size={18} />
              </div>
            </div>
            <div className="stat-card-value">{completedCount}</div>
            <div className="stat-card-sub">Recorded arrivals</div>
          </div>
          <div className="stat-card stat-card-amber">
            <div className="stat-card-top">
              <span>Next Departure</span>
              <div className="stat-icon-box" style={{ background: "#fef3c7", color: "#92400e" }}>
                <UserCheck size={18} />
              </div>
            </div>
            <div className="stat-card-value" style={{ fontSize: 18 }}>
              {trips[0] ? trips[0].trip_code : "None"}
            </div>
            <div className="stat-card-sub">
              {trips[0] ? formatDateTime(trips[0].scheduled_departure) : "No upcoming trips"}
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3>My Assigned Trips &amp; Route Stop Timelines</h3>
            <Link to="/trips" className="btn btn-ghost btn-sm">
              Record Departure / Arrival
            </Link>
          </div>
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Trip</th>
                  <th>Route &amp; Ordered Stops</th>
                  <th>Schedule</th>
                  <th>Assigned Bus</th>
                  <th>Booked / Boarded</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {trips.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)" }}>
                      No trips assigned to your driver profile.
                    </td>
                  </tr>
                ) : (
                  trips.map((trip) => {
                    const routeObj = routes.find((r) => r.id === trip.route_id);
                    return (
                      <tr key={trip.id}>
                        <td className="tabular"><strong>{trip.trip_code}</strong></td>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                            <RouteBadge code={trip.route_code} />
                            <strong>{trip.route_name}</strong>
                          </div>
                          {routeObj?.stops?.length ? (
                            <StopTimeline stops={routeObj.stops} />
                          ) : (
                            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                              {trip.origin} → {trip.destination}
                            </span>
                          )}
                        </td>
                        <td className="tabular" style={{ fontSize: 12.5 }}>
                          <div>Dep: {formatDateTime(trip.scheduled_departure)}</div>
                          <div style={{ color: "var(--text-muted)" }}>
                            Arr: {formatDateTime(trip.scheduled_arrival)}
                          </div>
                        </td>
                        <td className="tabular">{trip.bus_number || "—"}</td>
                        <td className="tabular">
                          {trip.booked_seats}/{trip.total_seats}
                          {trip.passenger_count != null && (
                            <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                              Boarded: {trip.passenger_count}
                            </div>
                          )}
                        </td>
                        <td><StatusBadge status={trip.status} /></td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // 3. Staff / Operations / Dispatch / Booking Clerk / Auditor Dashboards
  if (!summary) return <LoadingState message="Loading dashboard summary..." />;
  const isBookingClerk = role === ROLES.BOOKING_CLERK;
  const isDispatcher = role === ROLES.DISPATCHER;
  const isAuditor = role === ROLES.AUDITOR;
  const canSearchTrips = [ROLES.ADMIN, ROLES.BOOKING_CLERK].includes(role);
  const canManageTrips = [ROLES.ADMIN, ROLES.TRANSPORT_MANAGER, ROLES.DISPATCHER].includes(role);

  const headingByRole = isBookingClerk
    ? "Ticketing & Booking Counter"
    : isDispatcher
    ? "Daily Dispatch Operations"
    : isAuditor
    ? "Operational Audit & Reporting Overview"
    : "Operations Control Center";

  const totalTodayCount = summary.total_today ?? summary.today_trips ?? 0;
  const unassignedCount = summary.unassigned_count ?? summary.unassigned_trips ?? 0;
  const breakdownCounts = summary.status_breakdown || {
    scheduled: 0,
    assigned: summary.today_scheduled_trips ?? 0,
    boarding: 0,
    in_progress: summary.active_trips ?? 0,
    completed: summary.today_completed_trips ?? 0,
    delayed: summary.delayed_trips ?? 0,
    cancelled: summary.today_cancelled_trips ?? 0,
  };
  const breakdownItems = TRIP_STATUS_BREAKDOWN_CONFIG.map((item) => {
    const count = Number(breakdownCounts[item.key] ?? 0);
    const pct = totalTodayCount > 0 ? Math.round((count / totalTodayCount) * 100) : 0;
    return { ...item, count, pct };
  });

  return (
    <div>
      {/* Top Control Header Banner */}
      <div className="dashboard-control-banner">
        <div>
          <h2>{headingByRole}</h2>
          <p>
            Welcome, <strong>{user?.full_name}</strong> — date-filtered snapshot for{" "}
            <strong className="tabular">{summary.service_date}</strong>.
          </p>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <input
            type="date"
            className="input"
            style={{ width: 160 }}
            aria-label="Dashboard service date"
            value={serviceDate}
            onChange={(e) => setServiceDate(e.target.value)}
          />
          {canSearchTrips && (
            <Link to="/search-trips" className="btn btn-primary">
              <Search size={15} />
              Search &amp; Book Trip
            </Link>
          )}
          {canManageTrips && (
            <Link to="/trips" className="btn btn-secondary">
              <Compass size={15} />
              Trips &amp; Dispatch
            </Link>
          )}
          {isAuditor && (
            <>
              <Link to="/reports" className="btn btn-primary">
                <BarChart3 size={15} />
                Operational Reports
              </Link>
              <Link to="/audit-logs" className="btn btn-secondary">
                <ClipboardList size={15} />
                Audit Logs
              </Link>
            </>
          )}
        </div>
      </div>

      {/* 4-column Enterprise KPI Grid */}
      <div className="stats-grid-4">
        <div className="stat-card stat-card-blue">
          <div className="stat-card-top">
            <span>Fleet Ready</span>
            <div className="stat-icon-box" style={{ background: "#eff6ff", color: "#2563eb" }}>
              <Bus size={18} />
            </div>
          </div>
          <div className="stat-card-value">
            {summary.active_buses} / {summary.total_buses}
          </div>
          <div className="stat-card-sub">
            {summary.maintenance_buses} maintenance / inactive
          </div>
        </div>

        <div className="stat-card stat-card-emerald">
          <div className="stat-card-top">
            <span>Drivers Available</span>
            <div className="stat-icon-box" style={{ background: "#dcfce7", color: "#166534" }}>
              <UserCheck size={18} />
            </div>
          </div>
          <div className="stat-card-value">
            {summary.available_drivers} / {summary.total_drivers}
          </div>
          <div className="stat-card-sub">{summary.assigned_drivers} assigned to trips</div>
        </div>

        <div className="stat-card stat-card-indigo">
          <div className="stat-card-top">
            <span>Today&apos;s Trips</span>
            <div className="stat-icon-box" style={{ background: "#e0e7ff", color: "#3730a3" }}>
              <Compass size={18} />
            </div>
          </div>
          <div className="stat-card-value">{totalTodayCount}</div>
          <div className="stat-card-sub">
            {unassignedCount} unassigned • {summary.active_routes} active routes
          </div>
        </div>

        <div className="stat-card stat-card-amber">
          <div className="stat-card-top">
            <span>Demo Ticket Value</span>
            <div className="stat-icon-box" style={{ background: "#fef3c7", color: "#92400e" }}>
              <DollarSign size={18} />
            </div>
          </div>
          <div className="stat-card-value">{formatCurrency(summary.total_revenue)}</div>
          <div className="stat-card-sub">
            {summary.confirmed_bookings} active of {summary.total_bookings} bookings on {summary.service_date}
          </div>
        </div>
      </div>

      {/* Trip Status Breakdown (5 cols) & Recent Operational Events (7 cols) */}
      <div className="grid-12" style={{ marginBottom: 20 }}>
        <div className="card col-span-5" style={{ display: "flex", flexDirection: "column" }}>
          <div className="card-header">
            <h3>Today&apos;s Trip Status Breakdown</h3>
            <span className="tabular" style={{ fontSize: 12, color: "var(--text-muted)" }}>
              {totalTodayCount} total on {summary.service_date}
            </span>
          </div>
          <div className="card-body" style={{ flex: 1 }}>
            {breakdownItems.map((item, index) => (
              <div
                key={item.key}
                className="breakdown-row"
                style={index === breakdownItems.length - 1 ? { marginBottom: 0 } : undefined}
              >
                <div className="breakdown-head">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 999,
                        background: item.color,
                        display: "inline-block",
                      }}
                    />
                    <span>{item.label}</span>
                  </span>
                  <span className="tabular">
                    <strong>{item.count}</strong>{" "}
                    <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>
                      ({item.pct}%)
                    </span>
                  </span>
                </div>
                <div className="breakdown-track">
                  <div
                    className="breakdown-fill"
                    style={{ width: `${Math.min(100, item.pct)}%`, background: item.color }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="card col-span-7" style={{ display: "flex", flexDirection: "column" }}>
          <div className="card-header">
            <h3>Recent Operational Events</h3>
            <Activity size={16} color="var(--text-muted)" />
          </div>
          <div className="table-wrapper" style={{ maxHeight: 330, flex: 1 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Trip</th>
                  <th>Event</th>
                  <th>Notes</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {!summary.recent_events || summary.recent_events.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ textAlign: "center", color: "var(--text-muted)" }}>
                      No operational events recorded yet.
                    </td>
                  </tr>
                ) : (
                  summary.recent_events.map((ev) => (
                    <tr key={ev.id}>
                      <td className="tabular"><strong>{ev.trip_code}</strong></td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <StatusBadge status={ev.status} />
                          <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                            {formatLabel(ev.event_type)}
                          </span>
                        </div>
                      </td>
                      <td style={{ fontSize: 13 }}>{ev.notes || "—"}</td>
                      <td className="tabular" style={{ fontSize: 12.5, color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                        {formatDateTime(ev.recorded_at)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Full-Width Scheduled Trips Table */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header">
          <h3>Scheduled Trips ({summary.service_date})</h3>
          <Link
            to={canSearchTrips && !canManageTrips ? "/search-trips" : "/trips"}
            className="btn btn-ghost btn-sm"
          >
            View all trips
          </Link>
        </div>
        <div className="table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th>Trip</th>
                <th>Route</th>
                <th>Departure</th>
                <th>Bus / Driver</th>
                <th>Occupancy</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {trips.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)" }}>
                    No trips scheduled for {summary.service_date}.
                  </td>
                </tr>
              ) : (
                trips.map((trip) => (
                  <tr key={trip.id}>
                    <td className="tabular"><strong>{trip.trip_code}</strong></td>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <RouteBadge code={trip.route_code} />
                        <span style={{ fontWeight: 600 }}>{trip.route_name}</span>
                      </div>
                      <div style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 2 }}>
                        {trip.origin} → {trip.destination}
                      </div>
                    </td>
                    <td className="tabular">{formatDateTime(trip.scheduled_departure)}</td>
                    <td>
                      <div>{trip.bus_number || <span style={{ color: "var(--amber-ink)", fontWeight: 600 }}>Unassigned</span>}</div>
                      <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                        {trip.driver_name || "Unassigned"}
                      </div>
                    </td>
                    <td>
                      <SeatCapacityBar booked={trip.booked_seats} total={trip.total_seats} />
                    </td>
                    <td>
                      <StatusBadge status={trip.status} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Analytics Row (7 cols Route / 5 cols Date) */}
      {!isDispatcher && (
        <div className="grid-12" style={{ alignItems: "stretch" }}>
          <div className="card col-span-7" style={{ display: "flex", flexDirection: "column" }}>
            <div className="card-header">
              <h3>Booking Totals by Route ({summary.service_date})</h3>
            </div>
            <div className="table-wrapper" style={{ flex: 1 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Route</th>
                    <th>Confirmed</th>
                    <th>Seats Sold</th>
                    <th>Demo Value</th>
                  </tr>
                </thead>
                <tbody>
                  {(summary.bookings_by_route || []).map((item) => (
                    <tr key={item.route_id}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <RouteBadge code={item.route_code} />
                          <span>{item.route_name}</span>
                        </div>
                      </td>
                      <td className="tabular">{item.confirmed_count}</td>
                      <td className="tabular">{item.seats_sold}</td>
                      <td className="tabular"><strong>{formatCurrency(item.revenue)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card col-span-5" style={{ display: "flex", flexDirection: "column" }}>
            <div className="card-header">
              <h3>Booking Totals by Date</h3>
            </div>
            <div className="table-wrapper" style={{ flex: 1 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Service Date</th>
                    <th>Bookings</th>
                    <th>Seats Sold</th>
                    <th>Demo Value</th>
                  </tr>
                </thead>
                <tbody>
                  {!summary.bookings_by_date || summary.bookings_by_date.length === 0 ? (
                    <tr>
                      <td colSpan={4} style={{ textAlign: "center", color: "var(--text-muted)" }}>
                        No bookings yet.
                      </td>
                    </tr>
                  ) : (
                    summary.bookings_by_date.map((d) => (
                      <tr key={d.service_date}>
                        <td className="tabular"><strong>{d.service_date}</strong></td>
                        <td className="tabular">{d.bookings_count}</td>
                        <td className="tabular">{d.seats_sold}</td>
                        <td className="tabular"><strong>{formatCurrency(d.revenue)}</strong></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
