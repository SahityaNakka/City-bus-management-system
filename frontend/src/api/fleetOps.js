import { apiClient } from "./client";

export async function fetchFleetOpsSummary() {
  const { data } = await apiClient.get("/fleet-ops/summary");
  return data;
}

export async function fetchMaintenanceRecords(params = {}) {
  const { data } = await apiClient.get("/fleet-ops/maintenance", { params });
  return data;
}

export async function createMaintenanceRecord(payload) {
  const { data } = await apiClient.post("/fleet-ops/maintenance", payload);
  return data;
}

export async function updateMaintenanceRecord(id, payload) {
  const { data } = await apiClient.patch(`/fleet-ops/maintenance/${id}`, payload);
  return data;
}

export async function deleteMaintenanceRecord(id) {
  const { data } = await apiClient.delete(`/fleet-ops/maintenance/${id}`);
  return data;
}

export async function fetchFuelLogs(params = {}) {
  const { data } = await apiClient.get("/fleet-ops/fuel-logs", { params });
  return data;
}

export async function createFuelLog(payload) {
  const { data } = await apiClient.post("/fleet-ops/fuel-logs", payload);
  return data;
}

export async function updateFuelLog(id, payload) {
  const { data } = await apiClient.patch(`/fleet-ops/fuel-logs/${id}`, payload);
  return data;
}

export async function deleteFuelLog(id) {
  const { data } = await apiClient.delete(`/fleet-ops/fuel-logs/${id}`);
  return data;
}

export async function fetchDriverAttendance(params = {}) {
  const { data } = await apiClient.get("/fleet-ops/attendance", { params });
  return data;
}

export async function createAttendanceRecord(payload) {
  const { data } = await apiClient.post("/fleet-ops/attendance", payload);
  return data;
}

export async function updateAttendanceRecord(id, payload) {
  const { data } = await apiClient.patch(`/fleet-ops/attendance/${id}`, payload);
  return data;
}

export async function driverCheckIn(payload = { shift_name: "morning" }) {
  const { data } = await apiClient.post("/fleet-ops/attendance/check-in", payload);
  return data;
}

export async function driverCheckOut(payload = { shift_name: "morning" }) {
  const { data } = await apiClient.post("/fleet-ops/attendance/check-out", payload);
  return data;
}
