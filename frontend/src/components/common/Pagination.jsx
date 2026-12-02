export default function Pagination({
  page,
  totalPages,
  total,
  pageSize = 10,
  onPageChange,
}) {
  const safeTotalPages = Math.max(1, totalPages || 1);
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  return (
    <div className="pagination">
      <span className="tabular">
        Showing <strong>{start}–{end}</strong> of <strong>{total}</strong> records (Page{" "}
        <strong>{page}</strong> of <strong>{safeTotalPages}</strong>)
      </span>
      <div className="pagination-controls">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={page >= safeTotalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}
