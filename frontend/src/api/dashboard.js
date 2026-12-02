import { apiClient } from "./client";

export async function fetchDashboardSummary(params = {}) {
  const { data } = await apiClient.get("/dashboard/summary", { params });
  return data;
}

export async function fetchPassengerDashboardSummary() {
  const { data } = await apiClient.get("/dashboard/passenger-summary");
  return data;
}
