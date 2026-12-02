export default function LoadingState({ message = "Loading records..." }) {
  return (
    <div className="card state-box">
      <p style={{ margin: 0, fontWeight: 500 }}>{message}</p>
    </div>
  );
}
