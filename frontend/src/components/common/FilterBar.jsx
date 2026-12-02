export default function FilterBar({ children, onReset }) {
  return (
    <div className="card" style={{ padding: "12px 16px", marginBottom: 16 }}>
      <div className="filter-bar">
        {children}
        {onReset && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onReset}>
            Reset filters
          </button>
        )}
      </div>
    </div>
  );
}
