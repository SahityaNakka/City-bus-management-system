import { apiClient } from "./client";

export async function fetchDrivers(params = {}) {
  const { data } = await apiClient.get("/drivers", { params });
  return data;
}

export async function createDriver(payload) {
  const { data } = await apiClient.post("/drivers", payload);
  return data;
}

export async function updateDriver(id, payload) {
  const { data } = await apiClient.put(`/drivers/${id}`, payload);
  return data;
}

export async function deleteDriver(id) {
  const { data } = await apiClient.delete(`/drivers/${id}`);
  return data;
}
