import { AlertTriangle } from "lucide-react";

export default function ErrorState({ message = "Failed to load data.", onRetry }) {
  return (
    <div className="card state-box">
      <div style={{ display: "inline-flex", padding: 12, borderRadius: 999, background: "var(--danger-soft)", marginBottom: 10 }}>
        <AlertTriangle size={24} color="var(--danger)" />
      </div>
      <h3 style={{ margin: "0 0 6px", fontSize: 16, color: "var(--text-primary)" }}>Error Loading Data</h3>
      <p style={{ margin: "0 0 14px", fontSize: 14 }}>{message}</p>
      {onRetry && (
        <button type="button" className="btn btn-secondary" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}
