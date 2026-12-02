import { Disc, DoorOpen } from "lucide-react";
import { formatCurrency } from "../../utils/formatters";

function Seat3DButton({ seat, isSelected, disabled, onToggle }) {
  const stateClass = isSelected
    ? "seat-3d-selected"
    : seat.status === "booked"
    ? "seat-3d-booked"
    : seat.status === "unavailable"
    ? "seat-3d-unavailable"
    : "seat-3d-available";

  const titleText =
    seat.status === "booked"
      ? `${seat.seat_label} — Booked`
      : seat.status === "unavailable"
      ? `${seat.seat_label} — Unavailable`
      : isSelected
      ? `${seat.seat_label} — Selected (click to deselect)`
      : `${seat.seat_label} — Available (click to select)`;

  const isDisabled = seat.status !== "available" || (disabled && !isSelected);

  return (
    <button
      type="button"
      className={`seat-3d ${stateClass}`}
      disabled={isDisabled}
      aria-pressed={isSelected}
      aria-label={titleText}
      title={titleText}
      onClick={() => onToggle(seat.seat_number)}
    >
      <span className="seat-3d-headrest" aria-hidden="true" />
      <span className="seat-3d-body">
        <span className="seat-3d-num tabular">{seat.seat_number}</span>
      </span>
      <span className="seat-3d-arm-l" aria-hidden="true" />
      <span className="seat-3d-arm-r" aria-hidden="true" />
    </button>
  );
}

export default function BusSeatMap({
  seatMap,
  loading = false,
  error = null,
  selectedSeats = [],
  maxSelect = 6,
  unitFare = 0,
  onToggleSeat,
  onRetry,
}) {
  if (loading) {
    return (
      <div className="bus-seat-loading">
        Loading live bus seat layout...
      </div>
    );
  }

  if (error) {
    return (
      <div className="alert-error" style={{ marginBottom: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <span>{error}</span>
          {onRetry && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
              Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!seatMap || !seatMap.seats) {
    return null;
  }

  const seats = seatMap.seats;
  const rowsMap = new Map();
  seats.forEach((seat) => {
    const arr = rowsMap.get(seat.row) || [];
    arr.push(seat);
    rowsMap.set(seat.row, arr);
  });
  const rows = Array.from(rowsMap.entries()).sort((a, b) => a[0] - b[0]);

  const maxReached = selectedSeats.length >= maxSelect;
  const totalAmount = Math.round(Number(unitFare || seatMap.fare_amount || 0) * selectedSeats.length * 100) / 100;

  return (
    <div className="bus-seat-layout-wrap">
      {/* Legend Bar */}
      <div className="seat-legend-bar">
        <div className="seat-legend-items">
          <span className="seat-legend-item">
            <span className="seat-legend-dot seat-dot-available" />
            Available ({seatMap.available_seats})
          </span>
          <span className="seat-legend-item">
            <span className="seat-legend-dot seat-dot-selected" />
            Selected ({selectedSeats.length})
          </span>
          <span className="seat-legend-item">
            <span className="seat-legend-dot seat-dot-booked" />
            Booked ({seatMap.booked_seats})
          </span>
          <span className="seat-legend-item">
            <span className="seat-legend-dot seat-dot-unavailable" />
            Unavailable ({seatMap.unavailable_seats ?? 0})
          </span>
        </div>
        <span className="tabular" style={{ fontSize: 12, color: "var(--text-muted)" }}>
          Max {maxSelect} seats per booking
        </span>
      </div>

      {/* 3D Coach Shell */}
      <div className="bus-coach-perspective">
        <div className="bus-coach-shell">
          <div className="bus-windshield-cap">
            <span className="bus-headlight" />
            <span className="bus-coach-plate tabular">
              {seatMap.bus_number || seatMap.trip_code} • {seatMap.bus_type || "Standard Coach"}
            </span>
            <span className="bus-headlight" />
          </div>

          {/* Driver Cabin & Front Entry */}
          <div className="bus-driver-cabin">
            <div className="bus-entry-door">
              <DoorOpen size={15} />
              <span>Front Entry</span>
            </div>
            <div className="bus-driver-box">
              <Disc size={18} className="bus-steering-icon" />
              <span>Driver Cabin</span>
            </div>
          </div>

          {/* 2 + Aisle + 2 Passenger Seat Grid */}
          <div className="bus-deck-body">
            <div className="bus-col-headers" aria-hidden="true">
              <span>W</span>
              <span>A</span>
              <span className="bus-aisle-tag">AISLE</span>
              <span>A</span>
              <span>W</span>
            </div>

            {rows.map(([rowNum, rowSeats]) => {
              const col1 = rowSeats.find((s) => s.column === 1);
              const col2 = rowSeats.find((s) => s.column === 2);
              const col3 = rowSeats.find((s) => s.column === 3);
              const col4 = rowSeats.find((s) => s.column === 4);

              return (
                <div key={rowNum} className="bus-seat-row">
                  <div className="bus-seat-pair">
                    {col1 ? (
                      <Seat3DButton
                        seat={col1}
                        isSelected={selectedSeats.includes(col1.seat_number)}
                        disabled={maxReached}
                        onToggle={onToggleSeat}
                      />
                    ) : (
                      <span className="seat-3d-spacer" />
                    )}
                    {col2 ? (
                      <Seat3DButton
                        seat={col2}
                        isSelected={selectedSeats.includes(col2.seat_number)}
                        disabled={maxReached}
                        onToggle={onToggleSeat}
                      />
                    ) : (
                      <span className="seat-3d-spacer" />
                    )}
                  </div>

                  <div className="bus-aisle-lane">
                    <span className="tabular">R{rowNum}</span>
                  </div>

                  <div className="bus-seat-pair">
                    {col3 ? (
                      <Seat3DButton
                        seat={col3}
                        isSelected={selectedSeats.includes(col3.seat_number)}
                        disabled={maxReached}
                        onToggle={onToggleSeat}
                      />
                    ) : (
                      <span className="seat-3d-spacer" />
                    )}
                    {col4 ? (
                      <Seat3DButton
                        seat={col4}
                        isSelected={selectedSeats.includes(col4.seat_number)}
                        disabled={maxReached}
                        onToggle={onToggleSeat}
                      />
                    ) : (
                      <span className="seat-3d-spacer" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bus-rear-bumper">
            <span>REAR COACH • {seatMap.total_seats} SEATS</span>
          </div>
        </div>
      </div>

      {/* Live Selected Summary Strip */}
      <div className="bus-selection-footer">
        <div>
          <div style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 600 }}>
            Selected Seats ({selectedSeats.length})
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
            {selectedSeats.length === 0 ? (
              <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                Click any green seat to select
              </span>
            ) : (
              selectedSeats.map((n) => (
                <span key={n} className="seat-selected-chip tabular">
                  S{n}
                </span>
              ))
            )}
          </div>
        </div>

        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 600 }}>
            Total Ticket Price
          </div>
          <div className="tabular" style={{ fontSize: 20, fontWeight: 800, color: "var(--navy)" }}>
            {formatCurrency(totalAmount)}
          </div>
        </div>
      </div>
    </div>
  );
}
