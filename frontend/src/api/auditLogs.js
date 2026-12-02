import { apiClient } from "./client";

export async function fetchAuditLogs(params = {}) {
  const { data } = await apiClient.get("/audit-logs", { params });
  return data;
}
