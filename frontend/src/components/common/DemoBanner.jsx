export default function DemoBanner({ user }) {
  if (!user) return null;
  return (
    <span
      className="demo-pill-badge"
      title="Demonstration transit environment — no external payment gateways connected."
    >
      <span className="demo-pill-dot" />
      DEMO / NOT LIVE TRANSIT
    </span>
  );
}
