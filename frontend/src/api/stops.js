import { apiClient } from "./client";

export async function fetchStops(params = {}) {
  const { data } = await apiClient.get("/stops", { params });
  return data;
}

export async function createStop(payload) {
  const { data } = await apiClient.post("/stops", payload);
  return data;
}

export async function updateStop(id, payload) {
  const { data } = await apiClient.put(`/stops/${id}`, payload);
  return data;
}

export async function deleteStop(id) {
  const { data } = await apiClient.delete(`/stops/${id}`);
  return data;
}
