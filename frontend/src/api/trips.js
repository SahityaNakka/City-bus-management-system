import { apiClient } from "./client";

export async function fetchTrips(params = {}) {
  const { data } = await apiClient.get("/trips", { params });
  return data;
}

export async function searchPublicTrips(params = {}) {
  const { data } = await apiClient.get("/public/trips/search", { params });
  return data;
}

export async function fetchTripById(id) {
  const { data } = await apiClient.get(`/trips/${id}`);
  return data;
}

export async function fetchPublicTripSeats(id) {
  const { data } = await apiClient.get(`/public/trips/${id}/seats`);
  return data;
}

export async function fetchPublicTripFareQuote(id, params = {}) {
  const { data } = await apiClient.get(`/public/trips/${id}/fare-quote`, { params });
  return data;
}

export async function fetchTripSeats(id) {
  const { data } = await apiClient.get(`/trips/${id}/seats`);
  return data;
}

export async function createTrip(payload) {
  const { data } = await apiClient.post("/trips", payload);
  return data;
}

export async function updateTrip(id, payload) {
  const { data } = await apiClient.put(`/trips/${id}`, payload);
  return data;
}

export async function assignTrip(id, payload) {
  const { data } = await apiClient.patch(`/trips/${id}/assignment`, payload);
  return data;
}

export async function updateTripStatus(id, payload) {
  const { data } = await apiClient.patch(`/trips/${id}/status`, payload);
  return data;
}

export async function recordTripEvent(id, payload) {
  const { data } = await apiClient.post(`/trips/${id}/events`, payload);
  return data;
}

export async function deleteTrip(id) {
  const { data } = await apiClient.delete(`/trips/${id}`);
  return data;
}
