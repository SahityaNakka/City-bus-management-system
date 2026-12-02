import { Inbox } from "lucide-react";

export default function EmptyState({
  title = "No records found",
  description = "There are no items matching your criteria.",
  action = null,
}) {
  return (
    <div className="card state-box">
      <div style={{ display: "inline-flex", padding: 12, borderRadius: 999, background: "#f1f5f9", marginBottom: 10 }}>
        <Inbox size={24} color="#64748b" />
      </div>
      <h3 style={{ margin: "0 0 6px", fontSize: 16, color: "var(--text-primary)" }}>{title}</h3>
      <p style={{ margin: "0 0 14px", fontSize: 14 }}>{description}</p>
      {action}
    </div>
  );
}
