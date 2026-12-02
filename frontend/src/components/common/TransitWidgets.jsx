export function RouteBadge({ code }) {
  if (!code) return null;
  return <span className="route-pill">{code}</span>;
}

export function SeatCapacityBar({ booked = 0, total = 40 }) {
  const safeTotal = Math.max(1, Number(total || 1));
  const safeBooked = Math.max(0, Number(booked || 0));
  const pct = Math.min(100, Math.round((safeBooked / safeTotal) * 100));

  let barColor = "#16a34a";
  if (pct >= 90) barColor = "#dc2626";
  else if (pct >= 70) barColor = "#f59e0b";

  return (
    <div className="seat-bar-wrap">
      <div className="seat-bar-label">
        <span>
          {safeBooked}/{safeTotal} seats
        </span>
        <span style={{ color: "var(--text-muted)" }}>{pct}%</span>
      </div>
      <div className="seat-bar-track">
        <div
          className="seat-bar-fill"
          style={{ width: `${pct}%`, backgroundColor: barColor }}
        />
      </div>
    </div>
  );
}

export function StopTimeline({ stops = [] }) {
  if (!stops || stops.length === 0) {
    return (
      <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
        No ordered stops configured.
      </span>
    );
  }

  const ordered = [...stops].sort((a, b) => a.stop_order - b.stop_order);

  return (
    <div className="stop-timeline">
      {ordered.map((st, idx) => {
        const isFirst = idx === 0;
        const isLast = idx === ordered.length - 1;
        return (
          <div key={st.id || `${st.stop_id}-${idx}`} className="stop-node">
            <div className="stop-node-track">
              <div className={`stop-line ${isFirst ? "hidden" : ""}`} />
              <div className="stop-dot" />
              <div className={`stop-line ${isLast ? "hidden" : ""}`} />
            </div>
            <div className="stop-node-name">{st.stop_name}</div>
            <div className="stop-node-offset">
              {st.minutes_from_start === 0
                ? "Origin"
                : `+${st.minutes_from_start}m • ${st.distance_from_start_km} km`}
            </div>
          </div>
        );
      })}
    </div>
  );
}
