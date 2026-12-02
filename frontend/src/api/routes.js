import { apiClient } from "./client";

export async function fetchRoutes(params = {}) {
  const { data } = await apiClient.get("/routes", { params });
  return data;
}

export async function fetchRouteById(id) {
  const { data } = await apiClient.get(`/routes/${id}`);
  return data;
}

export async function estimateRouteMetrics(params = {}) {
  const { data } = await apiClient.get("/routes/estimate", { params });
  return data;
}

export async function createRoute(payload) {
  const { data } = await apiClient.post("/routes", payload);
  return data;
}

export async function updateRoute(id, payload) {
  const { data } = await apiClient.put(`/routes/${id}`, payload);
  return data;
}

export async function deleteRoute(id) {
  const { data } = await apiClient.delete(`/routes/${id}`);
  return data;
}

export async function createFareRule(routeId, payload) {
  const { data } = await apiClient.post(`/routes/${routeId}/fare-rules`, payload);
  return data;
}

export async function deleteFareRule(routeId, ruleId) {
  const { data } = await apiClient.delete(`/routes/${routeId}/fare-rules/${ruleId}`);
  return data;
}
