import {
  Armchair,
  ArrowLeft,
  Bus,
  CheckCircle2,
  CreditCard,
  Info,
  Mail,
  Phone,
  Ticket,
  User,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { createBooking } from "../api/bookings";
import { extractErrorMessage } from "../api/client";
import { fetchRouteById } from "../api/routes";
import { fetchPublicTripFareQuote, fetchPublicTripSeats } from "../api/trips";
import BusSeatMap from "../components/common/BusSeatMap";
import StatusBadge from "../components/common/StatusBadge";
import TicketQrCode from "../components/common/TicketQrCode";
import { RouteBadge } from "../components/common/TransitWidgets";
import { useAuth } from "../hooks/useAuth";
import { CANCELLATION_CUTOFF_MINUTES } from "../utils/constants";
import { formatCurrency, formatDate, formatDateTime, formatTime } from "../utils/formatters";
import { notifyTripsUpdated } from "../utils/transitCalculator";

const CHECKOUT_STORAGE_KEY = "cbms_checkout_draft";
const GENDERS = ["Male", "Female", "Other"];

function normalizePhoneDigits(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length > 10 && digits.startsWith("91")) {
    return digits.slice(-10);
  }
  return digits.slice(0, 10);
}

function createEmptyPassenger(seatNum) {
  return {
    seat_label: `S${seatNum}`,
    name: "",
    age: "",
    gender: "",
  };
}

function estimateUnitFare(baseFare, route, passengerType) {
  const base = Number(baseFare || 0);
  const rule = route?.fare_rules?.find(
    (r) => r.passenger_type === passengerType && r.is_active
  );
  if (!rule) return base;
  if (rule.flat_fare_override != null) return Number(rule.flat_fare_override);
  return Math.max(0, base * (1 - rule.discount_percent / 100));
}

function formatTimeOnly(isoStr) {
  if (!isoStr) return "—";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return formatTime(isoStr);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function computeTripDurationMin(trip, route) {
  if (trip?.scheduled_departure && trip?.scheduled_arrival) {
    const dep = new Date(trip.scheduled_departure).getTime();
    const arr = new Date(trip.scheduled_arrival).getTime();
    if (!Number.isNaN(dep) && !Number.isNaN(arr) && arr > dep) {
      return Math.round((arr - dep) / 60000);
    }
  }
  return route?.estimated_duration_min || 45;
}

export default function BookingCheckout() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const checkoutContext = useMemo(() => {
    if (location.state?.trip) {
      try {
        sessionStorage.setItem(CHECKOUT_STORAGE_KEY, JSON.stringify(location.state));
      } catch {
        // Ignore storage errors
      }
      return location.state;
    }
    try {
      const saved = sessionStorage.getItem(CHECKOUT_STORAGE_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  }, [location.state]);

  const trip = checkoutContext?.trip || null;
  const initialRoute = checkoutContext?.route || null;
  const passengerType = checkoutContext?.passengerType || "regular";
  const [routeDetail, setRouteDetail] = useState(initialRoute);
  const [boardingStopId, setBoardingStopId] = useState(
    () => (checkoutContext?.boardingStopId ? String(checkoutContext.boardingStopId) : "")
  );
  const [alightingStopId, setAlightingStopId] = useState(
    () => (checkoutContext?.alightingStopId ? String(checkoutContext.alightingStopId) : "")
  );
  const [fareQuote, setFareQuote] = useState(null);
  const [fareQuoteError, setFareQuoteError] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState("upi");
  const route = routeDetail || initialRoute;
  const maxSeats = Math.max(1, Math.min(6, trip?.available_seats || 6));
  const initialSelectedSeats = useMemo(() => {
    if (Array.isArray(checkoutContext?.selectedSeats) && checkoutContext.selectedSeats.length > 0) {
      return checkoutContext.selectedSeats.map(Number).filter((n) => Number.isInteger(n) && n > 0);
    }
    const qty = Math.max(1, Math.min(maxSeats, Number(checkoutContext?.quantity || 1)));
    return Array.from({ length: qty }, (_, idx) => idx + 1);
  }, [checkoutContext, maxSeats]);

  const [selectedSeats, setSelectedSeats] = useState(initialSelectedSeats);
  const [seatMap, setSeatMap] = useState(null);
  const [seatMapLoading, setSeatMapLoading] = useState(false);
  const [seatMapError, setSeatMapError] = useState(null);
  const [showSeatPicker, setShowSeatPicker] = useState(false);
  const [contactName, setContactName] = useState(() => user?.full_name || "");
  const [contactPhone, setContactPhone] = useState(() => normalizePhoneDigits(user?.phone));
  const [contactEmail, setContactEmail] = useState(() => user?.email || "");

  useEffect(() => {
    setContactName((prev) => prev || user?.full_name || "");
    setContactEmail((prev) => prev || user?.email || "");
    setContactPhone((prev) => prev || normalizePhoneDigits(user?.phone));
  }, [user?.id, user?.full_name, user?.email, user?.phone]);
  const [passengers, setPassengers] = useState(() =>
    initialSelectedSeats.map((seatNum) => createEmptyPassenger(seatNum))
  );
  const [idempotencyKey] = useState(
    () => `cbms-${trip?.id || "trip"}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  );

  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmedBooking, setConfirmedBooking] = useState(null);

  const refreshLiveSeats = useCallback(async () => {
    if (!trip?.id) return;
    setSeatMapLoading(true);
    setSeatMapError(null);
    try {
      const data = await fetchPublicTripSeats(trip.id);
      setSeatMap(data);
      const availableSet = new Set(
        (data.seats || []).filter((s) => s.status === "available").map((s) => s.seat_number)
      );
      setSelectedSeats((prev) => {
        const filtered = prev.filter((n) => availableSet.has(n));
        if (filtered.length !== prev.length) {
          setPassengers((oldPax) =>
            filtered.map((n) => {
              const existing = oldPax.find((p) => p.seat_label === `S${n}`);
              return existing || createEmptyPassenger(n);
            })
          );
          setSubmitError(
            "One or more previously selected seats are no longer available. Please review the updated seat layout."
          );
          setShowSeatPicker(true);
        }
        return filtered;
      });
    } catch (err) {
      setSeatMapError(extractErrorMessage(err, "Failed to verify live seat availability"));
    } finally {
      setSeatMapLoading(false);
    }
  }, [trip?.id]);

  useEffect(() => {
    refreshLiveSeats();
  }, [refreshLiveSeats]);

  useEffect(() => {
    if (!trip?.route_id) return;
    if (routeDetail?.stops?.length) return;
    fetchRouteById(trip.route_id)
      .then((res) => setRouteDetail(res))
      .catch(() => {});
  }, [trip?.route_id, routeDetail?.stops?.length]);

  const orderedStops = useMemo(
    () => [...(route?.stops || [])].sort((a, b) => a.stop_order - b.stop_order),
    [route?.stops]
  );

  useEffect(() => {
    if (orderedStops.length < 2) return;
    if (!boardingStopId) {
      setBoardingStopId(String(orderedStops[0].stop_id));
    }
    if (!alightingStopId) {
      setAlightingStopId(String(orderedStops[orderedStops.length - 1].stop_id));
    }
  }, [orderedStops, boardingStopId, alightingStopId]);

  useEffect(() => {
    if (!trip?.id) return;
    let cancelled = false;
    setFareQuoteError(null);
    fetchPublicTripFareQuote(trip.id, {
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
          setFareQuoteError(extractErrorMessage(err, "Invalid stop selection for this route"));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [trip?.id, passengerType, boardingStopId, alightingStopId]);

  if (!trip) {
    return (
      <div className="card">
        <div className="card-body" style={{ textAlign: "center", padding: "48px 24px" }}>
          <h3 style={{ marginTop: 0 }}>No Trip Selected for Checkout</h3>
          <p style={{ color: "var(--text-secondary)", marginBottom: 20 }}>
            Please select a published trip and seat quantity from Search &amp; Book first.
          </p>
          <Link to="/search-trips" className="btn btn-primary">
            <ArrowLeft size={15} />
            Back to Search Trips
          </Link>
        </div>
      </div>
    );
  }

  const quantity = selectedSeats.length;
  const fallbackFare =
    checkoutContext?.quotedUnitFare != null
      ? Number(checkoutContext.quotedUnitFare)
      : estimateUnitFare(trip.fare_amount, route, passengerType);
  const unitFare = fareQuote?.unit_fare ?? fallbackFare;
  const totalDemoAmount = Math.round(unitFare * quantity * 100) / 100;
  const fullRouteTotal = Math.round(Number(trip.fare_amount || unitFare) * quantity * 100) / 100;
  const displayBoardingName = fareQuote?.boarding_stop_name || trip.origin;
  const displayDestinationName = fareQuote?.alighting_stop_name || trip.destination;
  const displayBoardingTime = fareQuote?.boarding_time || trip.scheduled_departure;
  const displayArrivalTime = fareQuote?.expected_arrival_time || trip.scheduled_arrival;
  const displayDistanceKm =
    fareQuote?.segment_distance_km ?? fareQuote?.route_distance_km ?? route?.distance_km ?? null;
  const durationMin = fareQuote?.travel_duration_min ?? computeTripDurationMin(trip, route);
  const displayBusName = fareQuote?.bus_name || trip.bus_name || trip.bus_type || "Standard Coach";
  const selectedBoardingStop =
    orderedStops.find((s) => String(s.stop_id) === String(boardingStopId)) || orderedStops[0] || null;
  const downstreamStops = selectedBoardingStop
    ? orderedStops.filter((s) => s.stop_order > selectedBoardingStop.stop_order)
    : orderedStops.slice(1);

  function handleToggleSeat(seatNum) {
    setSelectedSeats((prev) => {
      const exists = prev.includes(seatNum);
      const maxCap = Math.min(6, seatMap?.available_seats ?? maxSeats);
      if (!exists && prev.length >= maxCap) return prev;
      const nextSeats = exists
        ? prev.filter((n) => n !== seatNum)
        : [...prev, seatNum].sort((a, b) => a - b);

      setPassengers((oldPax) =>
        nextSeats.map((n) => {
          const found = oldPax.find((p) => p.seat_label === `S${n}`);
          return found || createEmptyPassenger(n);
        })
      );
      setFieldErrors({});
      setSubmitError(null);
      return nextSeats;
    });
  }

  function updatePassengerField(idx, key, value) {
    setPassengers((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [key]: value } : row))
    );
    setFieldErrors((prev) => {
      const errorKey = `pax_${idx}_${key}`;
      if (!prev[errorKey]) return prev;
      const copy = { ...prev };
      delete copy[errorKey];
      return copy;
    });
  }

  function validateForm() {
    const errs = {};
    if (selectedSeats.length === 0) {
      errs.selectedSeats = "Select at least 1 seat from the bus layout.";
    }
    if (!contactName.trim() || contactName.trim().length < 2) {
      errs.contactName = "Enter contact full name (min 2 chars).";
    }
    const phoneDigits = contactPhone.replace(/\D/g, "");
    if (!/^\d{10}$/.test(phoneDigits)) {
      errs.contactPhone = "Enter a valid 10-digit demo phone number.";
    }
    if (!contactEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) {
      errs.contactEmail = "Enter a valid email address.";
    }

    passengers.forEach((pax, idx) => {
      if (!pax.name.trim() || pax.name.trim().length < 2) {
        errs[`pax_${idx}_name`] = "Full name (min 2 chars) is required.";
      }
      const ageNum = Number(pax.age);
      if (pax.age === "" || !Number.isInteger(ageNum) || ageNum < 1 || ageNum > 120) {
        errs[`pax_${idx}_age`] = "Enter a valid age (1–120).";
      }
      if (!GENDERS.includes(pax.gender)) {
        errs[`pax_${idx}_gender`] = "Select a gender.";
      }
    });

    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleConfirmBooking(e) {
    e.preventDefault();
    setSubmitError(null);
    if (!validateForm()) {
      setSubmitError("Please fix the highlighted contact and passenger fields before confirming.");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        trip_id: trip.id,
        quantity: selectedSeats.length,
        seat_count: selectedSeats.length,
        selected_seats: selectedSeats,
        passenger_type: passengerType,
        payment_method: paymentMethod,
        contact_phone: contactPhone.replace(/\D/g, ""),
        contact_email: contactEmail.trim(),
        boarding_stop_id: boardingStopId ? Number(boardingStopId) : null,
        alighting_stop_id: alightingStopId ? Number(alightingStopId) : null,
        idempotency_key: idempotencyKey,
        passengers: passengers.map((p) => ({
          seat_label: p.seat_label,
          name: p.name.trim(),
          age: Number(p.age),
          gender: p.gender,
        })),
      };
      const created = await createBooking(payload, { idempotencyKey });
      try {
        sessionStorage.removeItem(CHECKOUT_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      notifyTripsUpdated();
      window.dispatchEvent(new CustomEvent("cbms:notifications-updated"));
      setConfirmedBooking(created);
    } catch (err) {
      setSubmitError(extractErrorMessage(err, "Unable to complete demo booking."));
      refreshLiveSeats();
    } finally {
      setSubmitting(false);
    }
  }

  if (confirmedBooking) {
    return (
      <div style={{ maxWidth: 820, margin: "0 auto" }}>
        <div className="checkout-card" style={{ padding: 28 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 18 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div className="checkout-check-icon" style={{ width: 38, height: 38 }}>
                <CheckCircle2 size={22} />
              </div>
              <div>
                <h2 style={{ margin: 0, fontSize: 22, color: "var(--navy)" }}>Demo Booking Confirmed!</h2>
                <p style={{ margin: "2px 0 0", fontSize: 13.5, color: "var(--text-secondary)" }}>
                  Reference <strong className="tabular">{confirmedBooking.booking_reference}</strong> • Demo ticket issued
                </p>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <StatusBadge status={confirmedBooking.status} />
              <StatusBadge status={confirmedBooking.payment_status} />
            </div>
          </div>

          <div className="checkout-bus-strip" style={{ borderRadius: 10, marginBottom: 18 }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                <RouteBadge code={confirmedBooking.route_code} />
                <strong>{confirmedBooking.route_name}</strong>
                <span style={{ color: "var(--text-muted)" }}>•</span>
                <span className="tabular">{confirmedBooking.trip_code}</span>
              </div>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--navy)" }}>
                {confirmedBooking.boarding_stop_name || confirmedBooking.origin} →{" "}
                {confirmedBooking.alighting_stop_name || confirmedBooking.destination}
                {confirmedBooking.travel_distance_km ? ` (${confirmedBooking.travel_distance_km} km)` : ""}
              </div>
            </div>
            <div className="tabular" style={{ fontSize: 13, textAlign: "right" }}>
              <div>
                Board: <strong>{formatDateTime(confirmedBooking.boarding_time || confirmedBooking.scheduled_departure)}</strong>
              </div>
              <div>
                Est. Arrival: <strong>{formatDateTime(confirmedBooking.expected_arrival_time || confirmedBooking.scheduled_arrival)}</strong>
              </div>
              <div>
                Seats: <strong>{confirmedBooking.seat_numbers || confirmedBooking.seat_count}</strong> • Paid:{" "}
                <strong>{formatCurrency(confirmedBooking.total_fare)}</strong>
              </div>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: 16, alignItems: "center", marginBottom: 18 }}>
            <TicketQrCode
              value={
                confirmedBooking.qr_payload ||
                `CBMS|${confirmedBooking.booking_reference}|${confirmedBooking.trip_code}|S:${confirmedBooking.seat_numbers || ""}`
              }
              size={104}
            />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: 12, fontSize: 13.5 }}>
              <div style={{ padding: "10px 14px", background: "var(--bg-app)", borderRadius: 10, border: "1px solid var(--border)" }}>
                <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: 2 }}>Bus Number &amp; Name</div>
                <strong className="tabular">
                  {confirmedBooking.bus_number || "Dispatch"} • {confirmedBooking.bus_name || confirmedBooking.bus_type || "Standard"}
                </strong>
              </div>
              <div style={{ padding: "10px 14px", background: "var(--bg-app)", borderRadius: 10, border: "1px solid var(--border)" }}>
                <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: 2 }}>Demo Payment Ref</div>
                <strong className="tabular">
                  {(confirmedBooking.payment_method || "UPI").toUpperCase()} • {confirmedBooking.payment_reference || confirmedBooking.payment_status}
                </strong>
              </div>
              <div style={{ padding: "10px 14px", background: "var(--bg-app)", borderRadius: 10, border: "1px solid var(--border)" }}>
                <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: 2 }}>Contact Phone / Email</div>
                <strong className="tabular">{confirmedBooking.contact_phone || "—"}</strong>
                <div style={{ fontSize: 11.5, color: "var(--text-secondary)", wordBreak: "break-word" }}>
                  {confirmedBooking.contact_email || "—"}
                </div>
              </div>
            </div>
          </div>

          <h4 style={{ margin: "0 0 10px", fontSize: 14, color: "var(--navy)" }}>Passenger Manifest</h4>
          <div className="table-wrapper" style={{ border: "1px solid var(--border)", borderRadius: 10, marginBottom: 20 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Seat</th>
                  <th>Passenger Name</th>
                  <th>Age</th>
                  <th>Gender</th>
                </tr>
              </thead>
              <tbody>
                {(confirmedBooking.passengers || []).map((p, i) => (
                  <tr key={`${p.seat_label}-${i}`}>
                    <td className="tabular">
                      <span className="checkout-seat-pill">{p.seat_label}</span>
                    </td>
                    <td><strong>{p.name}</strong></td>
                    <td className="tabular">{p.age}</td>
                    <td>{p.gender}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }}>
            <Link to="/search-trips" className="btn btn-secondary">
              Search More Trips
            </Link>
            <Link to="/bookings" className="btn btn-primary">
              <Ticket size={15} />
              View My Bookings
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h2>Booking Checkout</h2>
            <span className="demo-pill-badge">
              <span className="demo-pill-dot" />
              DEMO / NOT LIVE TRANSIT
            </span>
          </div>
          <p>
            Review trip itinerary, link contact details, and fill passenger information for each seat.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => navigate("/search-trips")}
        >
          <ArrowLeft size={15} />
          Back to Search
        </button>
      </div>

      {submitError && (
        <div className="alert-error" style={{ marginBottom: 16 }}>
          {submitError}
        </div>
      )}

      <form onSubmit={handleConfirmBooking} noValidate>
        <div className="checkout-grid">
          {/* Left Column (~68%): 3 Stacked White Cards */}
          <div className="checkout-left-col">
            {/* 1. Trip & Segment Details Card */}
            <section className="checkout-card">
              <div className="checkout-card-header">
                <span className="checkout-check-icon">
                  <CheckCircle2 size={17} />
                </span>
                <div>
                  <h3>Journey &amp; Segment Details</h3>
                  <p>
                    Boarding point, destination stop, travel distance, and expected timings
                  </p>
                </div>
              </div>

              {orderedStops.length > 1 && (
                <div className="checkout-card-body" style={{ paddingBottom: 0 }}>
                  <div className="form-grid" style={{ marginBottom: 4 }}>
                    <div className="form-field" style={{ marginBottom: 0 }}>
                      <label htmlFor="checkout-boarding-stop">Boarding Point</label>
                      <select
                        id="checkout-boarding-stop"
                        className="select"
                        value={boardingStopId}
                        onChange={(e) => {
                          const nextBoardId = e.target.value;
                          setBoardingStopId(nextBoardId);
                          const nextBoard = orderedStops.find(
                            (s) => String(s.stop_id) === String(nextBoardId)
                          );
                          const currAlight = orderedStops.find(
                            (s) => String(s.stop_id) === String(alightingStopId)
                          );
                          if (
                            nextBoard &&
                            (!currAlight || currAlight.stop_order <= nextBoard.stop_order)
                          ) {
                            const nextDownstream = orderedStops.find(
                              (s) => s.stop_order > nextBoard.stop_order
                            );
                            setAlightingStopId(nextDownstream ? String(nextDownstream.stop_id) : "");
                          }
                        }}
                      >
                        {orderedStops.slice(0, -1).map((rs) => (
                          <option key={rs.stop_id} value={rs.stop_id}>
                            #{rs.stop_order} {rs.stop_name} ({rs.distance_from_start_km} km)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="form-field" style={{ marginBottom: 0 }}>
                      <label htmlFor="checkout-dest-stop">Destination Point (Downstream)</label>
                      <select
                        id="checkout-dest-stop"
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
                    </div>
                  </div>
                  {fareQuoteError && (
                    <div className="alert-error" style={{ marginTop: 10, marginBottom: 0 }}>
                      {fareQuoteError}
                    </div>
                  )}
                </div>
              )}

              <div className="checkout-timeline">
                <div className="checkout-endpoint">
                  <div className="checkout-endpoint-label">Boarding Point</div>
                  <div className="checkout-endpoint-name">{displayBoardingName}</div>
                  <div className="checkout-endpoint-time tabular">
                    {formatDate(displayBoardingTime)} • {formatTimeOnly(displayBoardingTime)}
                  </div>
                </div>

                <div className="checkout-duration-track" aria-hidden="true">
                  <div className="checkout-duration-line" />
                  <span className="checkout-duration-pill tabular">
                    {displayDistanceKm != null ? `${displayDistanceKm} km • ` : ""}
                    {durationMin} min
                  </span>
                  <div className="checkout-duration-line" />
                </div>

                <div className="checkout-endpoint checkout-endpoint-right">
                  <div className="checkout-endpoint-label">Destination Point</div>
                  <div className="checkout-endpoint-name">{displayDestinationName}</div>
                  <div className="checkout-endpoint-time tabular">
                    Est. Arrival • {formatTimeOnly(displayArrivalTime)}
                  </div>
                </div>
              </div>

              <div className="checkout-bus-strip">
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <RouteBadge code={trip.route_code} />
                  <span style={{ fontWeight: 600, color: "var(--navy)" }}>{trip.route_name}</span>
                  <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    (Full bus run: {trip.origin} → {trip.destination})
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: 13 }}>
                  <span className="tabular" style={{ display: "inline-flex", alignItems: "center", gap: 5, fontWeight: 600, color: "#1e3a8a" }}>
                    <Bus size={14} />
                    {trip.bus_number || "Dispatch Pending"} • {displayBusName}
                  </span>
                  <span className="badge badge-info">{trip.bus_type || "Standard Coach"}</span>
                  <span className="tabular" style={{ color: "var(--text-secondary)" }}>
                    Trip: <strong>{trip.trip_code}</strong>
                  </span>
                </div>
              </div>
            </section>

            {/* 2. Contact Details Card */}
            <section className="checkout-card">
              <div className="checkout-card-header">
                <span className="checkout-check-icon">
                  <CheckCircle2 size={17} />
                </span>
                <div>
                  <h3>Contact Details</h3>
                  <p>Your demo ticket reference and trip info will be linked here.</p>
                </div>
              </div>

              <div className="checkout-card-body">
                <div className="form-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
                  <div className="form-field">
                    <label htmlFor="checkout-contact-name">
                      Contact Name <span style={{ color: "var(--danger)" }}>*</span>
                    </label>
                    <div className="input-icon-wrap">
                      <User size={15} className="input-icon-left" />
                      <input
                        id="checkout-contact-name"
                        type="text"
                        className={`input with-leading ${fieldErrors.contactName ? "input-invalid" : ""}`}
                        placeholder="Full name"
                        value={contactName}
                        onChange={(e) => {
                          setContactName(e.target.value);
                          if (fieldErrors.contactName) {
                            setFieldErrors((prev) => ({ ...prev, contactName: undefined }));
                          }
                        }}
                      />
                    </div>
                    {fieldErrors.contactName && (
                      <div className="field-error-text">{fieldErrors.contactName}</div>
                    )}
                  </div>

                  <div className="form-field">
                    <label htmlFor="checkout-phone">
                      Demo Phone Number <span style={{ color: "var(--danger)" }}>*</span>
                    </label>
                    <div className="input-icon-wrap">
                      <Phone size={15} className="input-icon-left" />
                      <input
                        id="checkout-phone"
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        className={`input with-leading ${fieldErrors.contactPhone ? "input-invalid" : ""}`}
                        placeholder="10-digit mobile (e.g. 9876543210)"
                        value={contactPhone}
                        onChange={(e) => {
                          setContactPhone(e.target.value.replace(/\D/g, "").slice(0, 10));
                          if (fieldErrors.contactPhone) {
                            setFieldErrors((prev) => ({ ...prev, contactPhone: undefined }));
                          }
                        }}
                      />
                    </div>
                    {fieldErrors.contactPhone && (
                      <div className="field-error-text">{fieldErrors.contactPhone}</div>
                    )}
                  </div>

                  <div className="form-field">
                    <label htmlFor="checkout-email">
                      Email Address <span style={{ color: "var(--danger)" }}>*</span>
                    </label>
                    <div className="input-icon-wrap">
                      <Mail size={15} className="input-icon-left" />
                      <input
                        id="checkout-email"
                        type="email"
                        className={`input with-leading ${fieldErrors.contactEmail ? "input-invalid" : ""}`}
                        placeholder="passenger@citybus.com"
                        value={contactEmail}
                        onChange={(e) => {
                          setContactEmail(e.target.value);
                          if (fieldErrors.contactEmail) {
                            setFieldErrors((prev) => ({ ...prev, contactEmail: undefined }));
                          }
                        }}
                      />
                    </div>
                    {fieldErrors.contactEmail && (
                      <div className="field-error-text">{fieldErrors.contactEmail}</div>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* 3. Passenger Details Card (Dynamic Rows per Seat) */}
            <section className="checkout-card">
              <div className="checkout-card-header" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
                <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                  <span className="checkout-check-icon" style={{ background: "#eff6ff", color: "#2563eb" }}>
                    <Users size={17} />
                  </span>
                  <div>
                    <h3>Passenger Details</h3>
                    <p>Fill passenger details corresponding to each seat</p>
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--text-secondary)" }}>
                    Selected:
                  </span>
                  {selectedSeats.length === 0 ? (
                    <span style={{ fontSize: 12.5, color: "var(--danger)", fontWeight: 600 }}>No seats</span>
                  ) : (
                    selectedSeats.map((n) => (
                      <span key={n} className="seat-selected-chip tabular">
                        S{n}
                      </span>
                    ))
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowSeatPicker((prev) => !prev)}
                  >
                    {showSeatPicker ? "Hide Seat Map" : "Change Seats"}
                  </button>
                </div>
              </div>

              <div className="checkout-card-body">
                {showSeatPicker && (
                  <div style={{ marginBottom: 18 }}>
                    <BusSeatMap
                      seatMap={seatMap}
                      loading={seatMapLoading}
                      error={seatMapError}
                      selectedSeats={selectedSeats}
                      maxSelect={Math.min(6, seatMap?.available_seats ?? maxSeats)}
                      unitFare={unitFare}
                      onToggleSeat={handleToggleSeat}
                      onRetry={refreshLiveSeats}
                    />
                  </div>
                )}

                {passengers.length === 0 && (
                  <div className="alert-error" style={{ marginBottom: 0 }}>
                    No seats selected. Click <strong>Change Seats</strong> above to pick available seats on the bus.
                  </div>
                )}

                {passengers.map((pax, idx) => {
                  const nameErr = fieldErrors[`pax_${idx}_name`];
                  const ageErr = fieldErrors[`pax_${idx}_age`];
                  const genderErr = fieldErrors[`pax_${idx}_gender`];

                  return (
                    <div key={pax.seat_label} className="checkout-pax-row">
                      <div className="checkout-pax-seat">
                        <span className="checkout-seat-pill tabular">
                          <Armchair size={14} />
                          {pax.seat_label}
                        </span>
                      </div>

                      <div className="checkout-pax-fields">
                        <div className="form-field" style={{ marginBottom: 0 }}>
                          <label htmlFor={`pax-name-${idx}`}>
                            Full Name <span style={{ color: "var(--danger)" }}>*</span>
                          </label>
                          <input
                            id={`pax-name-${idx}`}
                            type="text"
                            className={`input ${nameErr ? "input-invalid" : ""}`}
                            placeholder={`Passenger ${idx + 1} full name`}
                            value={pax.name}
                            onChange={(e) => updatePassengerField(idx, "name", e.target.value)}
                          />
                          {nameErr && <div className="field-error-text">{nameErr}</div>}
                        </div>

                        <div className="form-field" style={{ marginBottom: 0 }}>
                          <label htmlFor={`pax-age-${idx}`}>
                            Age <span style={{ color: "var(--danger)" }}>*</span>
                          </label>
                          <input
                            id={`pax-age-${idx}`}
                            type="number"
                            min={1}
                            max={120}
                            className={`input tabular ${ageErr ? "input-invalid" : ""}`}
                            placeholder="Age"
                            value={pax.age}
                            onChange={(e) => updatePassengerField(idx, "age", e.target.value)}
                          />
                          {ageErr && <div className="field-error-text">{ageErr}</div>}
                        </div>

                        <div className="form-field" style={{ marginBottom: 0 }}>
                          <label>
                            Gender <span style={{ color: "var(--danger)" }}>*</span>
                          </label>
                          <div
                            className={`gender-segment ${genderErr ? "gender-segment-invalid" : ""}`}
                            role="group"
                            aria-label={`Gender for ${pax.seat_label}`}
                          >
                            {GENDERS.map((g) => (
                              <button
                                key={g}
                                type="button"
                                aria-pressed={pax.gender === g}
                                className={`gender-segment-btn ${pax.gender === g ? "active" : ""}`}
                                onClick={() => updatePassengerField(idx, "gender", g)}
                              >
                                {g}
                              </button>
                            ))}
                          </div>
                          {genderErr && <div className="field-error-text">{genderErr}</div>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Right Column (~32%): Sticky Fare Summary Card */}
          <aside className="checkout-right-col">
            <div className="checkout-card checkout-summary-card">
              <div className="checkout-card-header">
                <div>
                  <h3>Fare Details</h3>
                  <p style={{ textTransform: "capitalize" }}>
                    {passengerType} demo fare • {seatMap?.available_seats ?? trip.available_seats} seat(s) left
                  </p>
                </div>
              </div>

              <div className="checkout-card-body">
                <div className="fare-line-row">
                  <span>Selected Segment</span>
                  <strong style={{ fontSize: 12.5, textAlign: "right" }}>
                    {displayBoardingName} → {displayDestinationName}
                  </strong>
                </div>
                {displayDistanceKm != null && (
                  <div className="fare-line-row" style={{ color: "var(--text-secondary)", fontSize: 12.5 }}>
                    <span>Travel Distance</span>
                    <strong className="tabular">
                      {displayDistanceKm} km
                      {fareQuote?.route_distance_km ? ` / ${fareQuote.route_distance_km} km` : ""}
                    </strong>
                  </div>
                )}
                <div className="fare-line-row">
                  <span>
                    Segment Fare (<span className="tabular">{formatCurrency(unitFare)}</span> ×{" "}
                    <span className="tabular">{quantity}</span> {quantity === 1 ? "seat" : "seats"})
                  </span>
                  <strong className="tabular">{formatCurrency(totalDemoAmount)}</strong>
                </div>
                {fullRouteTotal > totalDemoAmount && (
                  <div className="fare-line-row" style={{ color: "#15803d", fontSize: 12 }}>
                    <span>Full-route fare saved</span>
                    <strong className="tabular">
                      -{formatCurrency(fullRouteTotal - totalDemoAmount)}
                    </strong>
                  </div>
                )}

                <div className="fare-line-row" style={{ color: "var(--text-muted)", fontSize: 12.5 }}>
                  <span>Seats Selected</span>
                  <span className="tabular">
                    {passengers.length > 0
                      ? passengers.map((p) => p.seat_label).join(", ")
                      : "None"}
                  </span>
                </div>

                <div className="fare-divider" />

                <div className="fare-total-row">
                  <span>Amount Payable</span>
                  <strong className="tabular">{formatCurrency(totalDemoAmount)}</strong>
                </div>

                <div className="form-field" style={{ marginTop: 12, marginBottom: 10 }}>
                  <label htmlFor="checkout-pay-method" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <CreditCard size={14} />
                    Payment Mode (Demo Integration)
                  </label>
                  <select
                    id="checkout-pay-method"
                    className="select"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                  >
                    <option value="upi">UPI / Instant QR Pay (Demo)</option>
                    <option value="card">Debit / Credit Card (Demo)</option>
                    <option value="wallet">MetroTransit Wallet (Demo)</option>
                  </select>
                </div>

                <div className="checkout-demo-note">
                  <Info size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>
                    <strong>DEMO PAYMENT</strong> — Only paying for{" "}
                    <strong>
                      {displayBoardingName} → {displayDestinationName}
                    </strong>{" "}
                    ({displayDistanceKm ?? "—"} km). Cancellation allowed &ge;{" "}
                    {CANCELLATION_CUTOFF_MINUTES} min prior.
                  </span>
                </div>

                <button
                  type="submit"
                  className="btn btn-checkout-cta"
                  disabled={submitting || selectedSeats.length === 0 || Boolean(fareQuoteError)}
                >
                  {submitting
                    ? "Processing Demo Payment..."
                    : `Pay ${formatCurrency(totalDemoAmount)} & Issue QR Ticket »`}
                </button>

                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ width: "100%", marginTop: 10 }}
                  onClick={() => navigate("/search-trips")}
                >
                  ← Back to Search
                </button>
              </div>
            </div>
          </aside>
        </div>
      </form>
    </div>
  );
}
