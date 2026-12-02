import { useMemo } from "react";

const GRID_SIZE = 21;

function isFinderCell(r, c) {
  const topLeft = r < 7 && c < 7;
  const topRight = r < 7 && c >= GRID_SIZE - 7;
  const bottomLeft = r >= GRID_SIZE - 7 && c < 7;
  return topLeft || topRight || bottomLeft;
}

function finderValue(r, c) {
  const lr = r >= GRID_SIZE - 7 ? r - (GRID_SIZE - 7) : r;
  const lc = c >= GRID_SIZE - 7 ? c - (GRID_SIZE - 7) : c;
  if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true;
  if (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4) return true;
  return false;
}

function hashSeed(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export default function TicketQrCode({ value = "", size = 112 }) {
  const cells = useMemo(() => {
    const payload = String(value || "CBMS-DEMO-TICKET");
    let state = hashSeed(payload);
    const matrix = [];
    for (let r = 0; r < GRID_SIZE; r += 1) {
      const row = [];
      for (let c = 0; c < GRID_SIZE; c += 1) {
        if (isFinderCell(r, c)) {
          row.push(finderValue(r, c));
        } else if (r === 6 || c === 6) {
          row.push((r + c) % 2 === 0);
        } else {
          state = (Math.imul(state, 1664525) + 1013904223 + r * 31 + c) >>> 0;
          row.push((state & 1) === 1 || ((state >>> 4) & 3) === 0);
        }
      }
      matrix.push(row);
    }
    return matrix;
  }, [value]);

  return (
    <div
      style={{
        display: "inline-flex",
        flexDirection: "column",
        alignItems: "center",
        padding: 8,
        background: "#ffffff",
        border: "1px solid var(--border)",
        borderRadius: 10,
      }}
      title={`QR Payload: ${value}`}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${GRID_SIZE} ${GRID_SIZE}`}
        shapeRendering="crispEdges"
        aria-label={`Digital ticket QR code for ${value}`}
      >
        <rect x={0} y={0} width={GRID_SIZE} height={GRID_SIZE} fill="#ffffff" />
        {cells.map((row, r) =>
          row.map((filled, c) =>
            filled ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0f172a" /> : null
          )
        )}
      </svg>
      <div
        className="tabular"
        style={{ fontSize: 10, color: "var(--text-muted)", marginTop: 4, letterSpacing: "0.04em" }}
      >
        DIGITAL PASS QR
      </div>
    </div>
  );
}
