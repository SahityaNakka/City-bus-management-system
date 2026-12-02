import { apiClient } from "./client";

export async function fetchSchedules(params = {}) {
  const { data } = await apiClient.get("/schedules", { params });
  return data;
}

export async function createSchedule(payload) {
  const { data } = await apiClient.post("/schedules", payload);
  return data;
}

export async function updateSchedule(id, payload) {
  const { data } = await apiClient.put(`/schedules/${id}`, payload);
  return data;
}

export async function deleteSchedule(id) {
  const { data } = await apiClient.delete(`/schedules/${id}`);
  return data;
}

export async function generateTripsForDate(serviceDate) {
  const { data } = await apiClient.post("/schedules/generate-trips", {
    service_date: serviceDate,
  });
  return data;
}
