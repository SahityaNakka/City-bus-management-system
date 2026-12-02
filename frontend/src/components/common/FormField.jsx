export default function FormField({ label, error, required = false, children }) {
  return (
    <div className="form-field">
      {label && (
        <label>
          {label} {required && <span style={{ color: "var(--danger)" }}>*</span>}
        </label>
      )}
      {children}
      {error && <span className="field-error">{error}</span>}
    </div>
  );
}
