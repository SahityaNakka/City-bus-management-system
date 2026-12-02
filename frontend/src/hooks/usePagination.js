import { useCallback, useState } from "react";

export function usePagination(initialPageSize = 15) {
  const [page, setPage] = useState(1);
  const [pageSize] = useState(initialPageSize);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const updateMeta = useCallback((responseData) => {
    setTotal(responseData?.total ?? 0);
    setTotalPages(responseData?.total_pages ?? 1);
  }, []);

  const resetPage = useCallback(() => {
    setPage(1);
  }, []);

  return {
    page,
    pageSize,
    total,
    totalPages,
    setPage,
    updateMeta,
    resetPage,
  };
}
