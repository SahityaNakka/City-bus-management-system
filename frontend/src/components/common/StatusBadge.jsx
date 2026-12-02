import { formatLabel } from "../../utils/formatters";

const STATUS_CLASS_MAP = {
  // Emerald: Available / Completed / Confirmed / Active / Paid / GPS Online
  active: "badge-emerald",
  available: "badge-emerald",
  completed: "badge-emerald",
  confirmed: "badge-emerald",
  paid: "badge-emerald",
  demo_paid: "badge-emerald",
  online: "badge-emerald",

  // Sky Blue: Scheduled / Assigned
  scheduled: "badge-sky",
  assigned: "badge-sky",

  // Indigo: Boarding / In Progress
  boarding: "badge-indigo",
  in_progress: "badge-indigo",

  // Amber: Delayed / Maintenance / Unpaid / No Show / GPS Stale
  delayed: "badge-amber",
  maintenance: "badge-amber",
  unpaid: "badge-amber",
  demo_unpaid: "badge-amber",
  no_show: "badge-amber",
  stale: "badge-amber",

  // Rose: Cancelled / Inactive / GPS Offline
  cancelled: "badge-rose",
  inactive: "badge-rose",
  offline: "badge-rose",

  // Slate: Neutral
  on_leave: "badge-slate",
  refunded: "badge-slate",
  demo_refunded: "badge-slate",
};

export default function StatusBadge({ status }) {
  const key = String(status || "").toLowerCase();
  const variant = STATUS_CLASS_MAP[key] || "badge-slate";
  return <span className={`badge ${variant}`}>{formatLabel(status)}</span>;
}
