import { apiClient } from "./client";

export async function fetchBuses(params = {}) {
  const { data } = await apiClient.get("/buses", { params });
  return data;
}

export async function createBus(payload) {
  const { data } = await apiClient.post("/buses", payload);
  return data;
}

export async function updateBus(id, payload) {
  const { data } = await apiClient.put(`/buses/${id}`, payload);
  return data;
}

export async function deleteBus(id) {
  const { data } = await apiClient.delete(`/buses/${id}`);
  return data;
}
