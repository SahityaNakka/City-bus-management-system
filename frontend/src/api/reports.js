import { apiClient } from "./client";

export async function fetchReportsOverview(params = {}) {
  const { data } = await apiClient.get("/reports/overview", { params });
  return data;
}

export async function fetchTripOperationsReport(params = {}) {
  const { data } = await apiClient.get("/reports/trips", { params });
  return data;
}

export async function fetchBookingSummaryReport(params = {}) {
  const { data } = await apiClient.get("/reports/bookings", { params });
  return data;
}

export async function fetchRouteScheduleReport(params = {}) {
  const { data } = await apiClient.get("/reports/route-schedules", { params });
  return data;
}
