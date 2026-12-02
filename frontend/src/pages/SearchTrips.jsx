import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { extractErrorMessage } from "../api/client";
import { fetchRoutes } from "../api/routes";
import { fetchPublicTripFareQuote, fetchPublicTripSeats, searchPublicTrips } from "../api/trips";
import BusSeatMap from "../components/common/BusSeatMap";
import DataTable from "../components/common/DataTable";
import FilterBar from "../components/common/FilterBar";
import FormField from "../components/common/FormField";
import StatusBadge from "../components/common/StatusBadge";
import { RouteBadge, SeatCapacityBar, StopTimeline } from "../components/common/TransitWidgets";
import { usePagination } from "../hooks/usePagination";
import { CANCELLATION_CUTOFF_MINUTES, PASSENGER_TYPES } from "../utils/constants";
import { formatCurrency, formatDateTime } from "../utils/formatters";

function estimateUnitFare(baseFare, route, passengerType) {
  const base = Number(baseFare || 0);
  const rule = route?.fare_rules?.find(
    (r) => r.passenger_type === passengerType && r.is_active
  );
  if (!rule) return base;
  if (rule.flat_fare_override != null) return Number(rule.flat_fare_override);
  return Math.max(0, base * (1 - rule.discount_percent / 100));
}

export default function SearchTrips() {
  const navigate = useNavigate();
  const { page, pageSize, total, totalPages, setPage, updateMeta, resetPage } = usePagination(10);

  const [trips, setTrips] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [serviceDate, setServiceDate] = useState("");

  const [bookingTrip, setBookingTrip] = useState(null);
  const [seatMap, setSeatMap] = useState(null);
  const [seatMapLoading, setSeatMapLoading] = useState(false);
  const [seatMapError, setSeatMapError] = useState(null);
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [passengerType, setPassengerType] = useState("regular");
  const [boardingStopId, setBoardingStopId] = useState("");
  const [alightingStopId, setAlightingStopId] = useState("");
  const [fareQuote, setFareQuote] = useState(null);
  const [fareQuoteError, setFareQuoteError] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tripsRes, routesRes] = await Promise.all([
        searchPublicTrips({
          page,
          page_size: pageSize,
          search: searchQuery || undefined,
          origin: origin || undefined,
          destination: destination || undefined,
          service_date: serviceDate || undefined,
        }),
        fetchRoutes({ page: 1, page_size: 100 }),
      ]);
      setTrips(tripsRes.items || []);
      updateMeta(tripsRes);
      setRoutes(routesRes.items || []);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to load published trips"));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, searchQuery, origin, destination, serviceDate, updateMeta]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const refresh = () => loadData();
    window.addEventListener("cbms:trips-updated", refresh);
    return () => window.removeEventListener("cbms:trips-updated", refresh);
  }, [loadData]);

  const loadSeatMap = useCallback(async (tripId) => {
    setSeatMapLoading(true);
    setSeatMapError(null);
    try {
      const data = await fetchPublicTripSeats(tripId);
      setSeatMap(data);
    } catch (err) {
      setSeatMapError(extractErrorMessage(err, "Failed to load live bus seat availability"));
    } finally {
      setSeatMapLoading(false);
    }
  }, []);

  function openSeatSelection(trip) {
    setBookingTrip(trip);
    setSeatMap(null);
    setSelectedSeats([]);
    setPassengerType("regular");
    const routeObj = routes.find((r) => r.id === trip.route_id);
    const ordered = [...(routeObj?.stops || [])].sort((a, b) => a.stop_order - b.stop_order);
    let defaultBoard = ordered[0] || null;
    if (origin.trim() && ordered.length > 1) {
      const oLow = origin.trim().toLowerCase();
      const matched = ordered.slice(0, -1).find((s) => s.stop_name?.toLowerCase().includes(oLow));
      if (matched) defaultBoard = matched;
    }
    let defaultAlight = ordered[ordered.length - 1] || null;
    if (destination.trim() && defaultBoard) {
      const dLow = destination.trim().toLowerCase();
      const matched = ordered.find(
        (s) => s.stop_order > defaultBoard.stop_order && s.stop_name?.toLowerCase().includes(dLow)
      );
      if (matched) defaultAlight = matched;
    }
    setBoardingStopId(defaultBoard ? String(defaultBoard.stop_id) : "");
    setAlightingStopId(defaultAlight ? String(defaultAlight.stop_id) : "");
    setFareQuote(null);
    setFareQuoteError(null);
    loadSeatMap(trip.id);
  }

  useEffect(() => {
    if (!bookingTrip?.id) return;
    let cancelled = false;
    setFareQuoteError(null);
    fetchPublicTripFareQuote(bookingTrip.id, {
      passenger_type: passengerType,
      boarding_stop_id: boardingStopId ? Number(boardingStopId) : undefined,
      alighting_stop_id: alightingStopId ? Number(alightingStopId) : undefined,
    })
      .then((res) => {
        if (!cancelled) setFareQuote(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setFareQuote(null);
          setFareQuoteError(extractErrorMessage(err, "Invalid boarding/alighting stops"));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [bookingTrip?.id, passengerType, boardingStopId, alightingStopId]);

  function handleToggleSeat(seatNum) {
    setSelectedSeats((prev) => {
      if (prev.includes(seatNum)) {
        return prev.filter((n) => n !== seatNum);
      }
      const maxCap = Math.min(6, seatMap?.available_seats ?? bookingTrip?.available_seats ?? 6);
      if (prev.length >= maxCap) return prev;
      return [...prev, seatNum].sort((a, b) => a - b);
    });
  }

  function handleProceedToCheckout(e) {
    e.preventDefault();
    if (!bookingTrip || selectedSeats.length === 0 || fareQuoteError) return;
    const checkoutPayload = {
      trip: bookingTrip,
      route: selectedRoute || null,
      quantity: selectedSeats.length,
      selectedSeats,
      passengerType,
      boardingStopId,
      alightingStopId,
      quotedUnitFare: unitFare,
      segmentDistanceKm: fareQuote?.segment_distance_km ?? null,
    };
    try {
      sessionStorage.setItem("cbms_checkout_draft", JSON.stringify(checkoutPayload));
    } catch {
      // Ignore storage errors
    }
    setBookingTrip(null);
    navigate("/booking-checkout", { state: checkoutPayload });
  }

  const selectedRoute = bookingTrip
    ? routes.find((r) => r.id === bookingTrip.route_id)
    : null;
  const orderedStops = [...(selectedRoute?.stops || [])].sort(
    (a, b) => a.stop_order - b.stop_order
  );
  const selectedBoardingStop =
    orderedStops.find((s) => String(s.stop_id) === String(boardingStopId)) ||
    orderedStops[0] ||
    null;
  const downstreamStops = selectedBoardingStop
    ? orderedStops.filter((s) => s.stop_order > selectedBoardingStop.stop_order)
    : orderedStops.slice(1);
  const fallbackUnitFare = bookingTrip
    ? estimateUnitFare(bookingTrip.fare_amount, selectedRoute, passengerType)
    : 0;
  const unitFare = fareQuote?.unit_fare ?? fallbackUnitFare;
  const estTotal = Math.round(unitFare * selectedSeats.length * 100) / 100;

  const columns = [
    { key: "trip_code", label: "Trip", tabular: true, render: (row) => <strong>{row.trip_code}</strong> },
    {
      key: "route",
      label: "Route & Stop Timeline",
      render: (row) => {
        const r = routes.find((item) => item.id === row.route_id);
        return (
          <div style={{ maxWidth: 420 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
              <RouteBadge code={row.route_code} />
              <span style={{ fontWeight: 600 }}>{row.route_name}</span>
            </div>
            {r?.stops?.length ? (
              <StopTimeline stops={r.stops} />
            ) : (
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                {row.origin} → {row.destination}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: "schedule",
      label: "Est. Departure / Arrival",
      tabular: true,
      render: (row) => (
        <div style={{ fontSize: 12.5 }}>
          <div>Dep: {formatDateTime(row.scheduled_departure)}</div>
          <div style={{ color: "var(--text-muted)" }}>Arr: {formatDateTime(row.scheduled_arrival)}</div>
        </div>
      ),
    },
    {
      key: "bus_type",
      label: "Bus Details",
      render: (row) => (
        <div>
          <div style={{ fontWeight: 600 }}>{row.bus_number || "Dispatch Pending"}</div>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
            {row.bus_name || row.bus_type || "Standard"}
          </div>
        </div>
      ),
    },
    {
      key: "available_seats",
      label: "Seat Capacity",
      tabular: true,
      render: (row) => <SeatCapacityBar booked={row.booked_seats} total={row.total_seats} />,
    },
    { key: "fare_amount", label: "Base Fare", tabular: true, render: (row) => <strong>{formatCurrency(row.fare_amount)}</strong> },
    { key: "status", label: "Status", render: (row) => <StatusBadge status={row.status} /> },
    {
      key: "actions",
      label: "Action",
      render: (row) => {
        const bookable = !["completed", "cancelled"].includes(row.status) && row.available_seats > 0;
        return (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!bookable}
            onClick={() => openSeatSelection(row)}
          >
            Book Demo Ticket
          </button>
        );
      },
    },
  ];

  return (
    <div>
      <div className="page-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h2>Search &amp; Book Published Trips</h2>
            <span className="demo-pill-badge">
              <span className="demo-pill-dot" />
              DEMO / NOT LIVE TRANSIT
            </span>
          </div>
          <p>
            Fictional training routes only — no real payment gateway is connected. Self-cancellation
            is permitted up to <strong>{CANCELLATION_CUTOFF_MINUTES} minutes</strong> before departure.
          </p>
        </div>
      </div>

      <FilterBar
        onReset={() => {
          setSearchQuery("");
          setOrigin("");
          setDestination("");
          setServiceDate("");
          resetPage();
        }}
      >
        <input
          className="input filter-input"
          placeholder="Search trip or route code..."
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            resetPage();
          }}
        />
        <input
          className="input filter-input"
          placeholder="Boarding stop (e.g. JBS, Secunderabad)..."
          value={origin}
          onChange={(e) => {
            setOrigin(e.target.value);
            resetPage();
          }}
        />
        <input
          className="input filter-input"
          placeholder="Destination stop (e.g. Tarnaka, Uppal)..."
          value={destination}
          onChange={(e) => {
            setDestination(e.target.value);
            resetPage();
          }}
        />
        <input
          type="date"
          className="input filter-select"
          value={serviceDate}
          onChange={(e) => {
            setServiceDate(e.target.value);
            resetPage();
          }}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        rows={trips}
        loading={loading}
        error={error}
        onRetry={loadData}
        page={page}
        pageSize={pageSize}
        totalPages={totalPages}
        total={total}
        onPageChange={setPage}
      />

      {bookingTrip && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 920 }}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0 }}>Select Bus Seats — {bookingTrip.trip_code}</h3>
                <div style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 2 }}>
                  {bookingTrip.origin} → {bookingTrip.destination} • {formatDateTime(bookingTrip.scheduled_departure)}
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setBookingTrip(null)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleProceedToCheckout}>
              <div className="modal-body">
                <div className="seat-picker-modal-grid">
                  <BusSeatMap
                    seatMap={seatMap}
                    loading={seatMapLoading}
                    error={seatMapError}
                    selectedSeats={selectedSeats}
                    maxSelect={Math.min(6, seatMap?.available_seats ?? bookingTrip.available_seats)}
                    unitFare={unitFare}
                    onToggleSeat={handleToggleSeat}
                    onRetry={() => loadSeatMap(bookingTrip.id)}
                  />

                  <div className="seat-picker-side">
                    <div
                      style={{
                        background: "var(--primary-soft)",
                        border: "1px solid #bfdbfe",
                        borderRadius: 10,
                        padding: "12px 14px",
                        fontSize: 12.5,
                        color: "#1e3a8a",
                        marginBottom: 14,
                      }}
                    >
                      <div style={{ fontWeight: 700, marginBottom: 4 }}>
                        {bookingTrip.route_code} — {bookingTrip.route_name}
                      </div>
                      <div style={{ fontSize: 12, marginBottom: 4 }}>
                        Bus: <strong>{bookingTrip.bus_number || "Pending"}</strong>{" "}
                        ({fareQuote?.bus_name || bookingTrip.bus_name || bookingTrip.bus_type || "Standard"})
                      </div>
                      <div className="tabular">
                        Live Availability: <strong>{seatMap?.available_seats ?? bookingTrip.available_seats}</strong> of{" "}
                        {seatMap?.total_seats ?? bookingTrip.total_seats} seats open
                      </div>
                    </div>

                    <FormField label="Passenger Fare Tier" required>
                      <select
                        className="select"
                        value={passengerType}
                        onChange={(e) => setPassengerType(e.target.value)}
                      >
                        {PASSENGER_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        ))}
                      </select>
                    </FormField>

                    {orderedStops.length > 1 && (
                      <>
                        <FormField label="Boarding Point" required>
                          <select
                            className="select"
                            value={boardingStopId}
                            onChange={(e) => {
                              const nextBoardId = e.target.value;
                              setBoardingStopId(nextBoardId);
                              const nextBoardStop = orderedStops.find(
                                (s) => String(s.stop_id) === String(nextBoardId)
                              );
                              const currentAlightStop = orderedStops.find(
                                (s) => String(s.stop_id) === String(alightingStopId)
                              );
                              if (
                                nextBoardStop &&
                                (!currentAlightStop ||
                                  currentAlightStop.stop_order <= nextBoardStop.stop_order)
                              ) {
                                const firstDownstream = orderedStops.find(
                                  (s) => s.stop_order > nextBoardStop.stop_order
                                );
                                setAlightingStopId(
                                  firstDownstream ? String(firstDownstream.stop_id) : ""
                                );
                              }
                            }}
                          >
                            {orderedStops.slice(0, -1).map((rs) => (
                              <option key={rs.stop_id} value={rs.stop_id}>
                                #{rs.stop_order} {rs.stop_name} ({rs.distance_from_start_km} km)
                              </option>
                            ))}
                          </select>
                        </FormField>
                        <FormField label="Destination Stop (Downstream Only)" required>
                          <select
                            className="select"
                            value={alightingStopId}
                            onChange={(e) => setAlightingStopId(e.target.value)}
                          >
                            {downstreamStops.map((rs) => (
                              <option key={rs.stop_id} value={rs.stop_id}>
                                #{rs.stop_order} {rs.stop_name} ({rs.distance_from_start_km} km)
                              </option>
                            ))}
                          </select>
                        </FormField>
                      </>
                    )}

                    {fareQuote && (
                      <div
                        style={{
                          fontSize: 12,
                          color: "#1e3a8a",
                          background: "#eff6ff",
                          border: "1px solid #bfdbfe",
                          borderRadius: 8,
                          padding: "8px 10px",
                          marginBottom: 8,
                        }}
                      >
                        <div style={{ fontWeight: 700, marginBottom: 3 }}>
                          {fareQuote.boarding_stop_name || bookingTrip.origin} →{" "}
                          {fareQuote.alighting_stop_name || bookingTrip.destination}
                        </div>
                        <div className="tabular">
                          Distance: <strong>{fareQuote.segment_distance_km ?? fareQuote.route_distance_km} km</strong>{" "}
                          (of {fareQuote.route_distance_km} km full route)
                        </div>
                        {fareQuote.boarding_time && (
                          <div className="tabular" style={{ marginTop: 2 }}>
                            Board: {formatDateTime(fareQuote.boarding_time)} → Est. Arr:{" "}
                            {formatDateTime(fareQuote.expected_arrival_time)}
                          </div>
                        )}
                      </div>
                    )}
                    {fareQuoteError && (
                      <div className="alert-error" style={{ padding: "8px 10px", fontSize: 12, marginBottom: 8 }}>
                        {fareQuoteError}
                      </div>
                    )}

                    <div
                      style={{
                        padding: "12px 14px",
                        borderRadius: 10,
                        background: "#f8fafc",
                        border: "1px solid var(--border)",
                        marginTop: 8,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 6 }}>
                        <span>Fare per Seat ({passengerType})</span>
                        <strong className="tabular">{formatCurrency(unitFare)}</strong>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 8 }}>
                        <span>Selected Seats</span>
                        <strong className="tabular">
                          {selectedSeats.length > 0
                            ? selectedSeats.map((n) => `S${n}`).join(", ")
                            : "None"}
                        </strong>
                      </div>
                      <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8, display: "flex", justifyContent: "space-between", fontSize: 15, fontWeight: 700, color: "var(--navy)" }}>
                        <span>Total Price</span>
                        <span className="tabular">{formatCurrency(estTotal)}</span>
                      </div>
                    </div>

                    <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 10 }}>
                      Cancellation allowed &ge; {CANCELLATION_CUTOFF_MINUTES} min prior to departure.
                    </div>
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setBookingTrip(null)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={selectedSeats.length === 0 || seatMapLoading || Boolean(fareQuoteError)}
                >
                  Continue to Checkout ({selectedSeats.length} {selectedSeats.length === 1 ? "seat" : "seats"}) »
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
