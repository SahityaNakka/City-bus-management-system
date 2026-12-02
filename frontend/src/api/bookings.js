import { apiClient } from "./client";

export async function fetchBookings(params = {}) {
  const { data } = await apiClient.get("/bookings", { params });
  return data;
}

export async function fetchMyBookings(params = {}) {
  const { data } = await apiClient.get("/bookings/me", { params });
  return data;
}

export async function createBooking(payload, options = {}) {
  const idemKey = options.idempotencyKey || payload?.idempotency_key;
  const config = idemKey ? { headers: { "Idempotency-Key": idemKey } } : undefined;
  const { data } = await apiClient.post("/bookings", payload, config);
  return data;
}

export async function updateBookingStatus(id, status, reason = null) {
  const { data } = await apiClient.patch(`/bookings/${id}/status`, { status, reason });
  return data;
}

export async function cancelBooking(id, reason = null) {
  const { data } = await apiClient.patch(`/bookings/${id}/cancel`, { reason });
  return data;
}

export async function verifyTicketCode(ticketCode, markBoarded = false) {
  const { data } = await apiClient.post("/bookings/verify-ticket", {
    ticket_code: ticketCode,
    mark_boarded: markBoarded,
  });
  return data;
}
