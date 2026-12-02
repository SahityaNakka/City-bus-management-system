import { apiClient } from "./client";

export async function fetchNotifications(params = {}) {
  const { data } = await apiClient.get("/engagement/notifications", { params });
  return data;
}

export async function markNotificationRead(id) {
  const { data } = await apiClient.patch(`/engagement/notifications/${id}/read`);
  return data;
}

export async function markAllNotificationsRead() {
  const { data } = await apiClient.post("/engagement/notifications/read-all");
  return data;
}

export async function fetchIncidents(params = {}) {
  const { data } = await apiClient.get("/engagement/incidents", { params });
  return data;
}

export async function createIncident(payload) {
  const { data } = await apiClient.post("/engagement/incidents", payload);
  return data;
}

export async function updateIncident(id, payload) {
  const { data } = await apiClient.patch(`/engagement/incidents/${id}`, payload);
  return data;
}

export async function fetchFeedback(params = {}) {
  const { data } = await apiClient.get("/engagement/feedback", { params });
  return data;
}

export async function submitFeedback(payload) {
  const { data } = await apiClient.post("/engagement/feedback", payload);
  return data;
}

export async function respondFeedback(id, staffResponse) {
  const { data } = await apiClient.patch(`/engagement/feedback/${id}/respond`, {
    staff_response: staffResponse,
  });
  return data;
}
