import { apiClient } from "./client";

export async function fetchUsers(params = {}) {
  const { data } = await apiClient.get("/users", { params });
  return data;
}

export async function fetchRoles() {
  const { data } = await apiClient.get("/users/roles");
  return data;
}

export async function fetchSystemSettings() {
  const { data } = await apiClient.get("/users/system-settings");
  return data;
}

export async function createUser(payload) {
  const { data } = await apiClient.post("/users", payload);
  return data;
}

export async function updateUser(id, payload) {
  const { data } = await apiClient.patch(`/users/${id}`, payload);
  return data;
}

export async function deleteUser(id) {
  const { data } = await apiClient.delete(`/users/${id}`);
  return data;
}
