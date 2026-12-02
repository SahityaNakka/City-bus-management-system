export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "/api/v1";

export const TOKEN_STORAGE_KEY = "cbms_access_token";
export const USER_STORAGE_KEY = "cbms_user";

export const BUS_STATUSES = ["available", "assigned", "maintenance", "inactive"];
export const BUS_TYPES = [
  "AC Electric",
  "Metro Express",
  "Deluxe",
  "City Ordinary",
  "Standard",
  "Electric",
  "Articulated",
  "Minibus",
];
export const DRIVER_STATUSES = ["available", "assigned", "on_leave", "inactive"];
export const TRIP_STATUSES = [
  "scheduled",
  "assigned",
  "boarding",
  "in_progress",
  "delayed",
  "completed",
  "cancelled",
];
export const DELAY_REASONS = [
  "traffic",
  "weather",
  "mechanical",
  "driver_delay",
  "route_diversion",
  "other",
];
export const BOOKING_STATUSES = ["confirmed", "completed", "no_show", "cancelled"];
export const PASSENGER_TYPES = ["regular", "student", "senior", "child"];

export const CANCELLATION_CUTOFF_MINUTES = 30;

export const DEMO_ACCOUNTS = [
  { label: "Administrator", email: "admin@citybus.com", role: "admin" },
  { label: "Transport Manager", email: "manager@citybus.com", role: "transport_manager" },
  { label: "Dispatcher", email: "dispatcher@citybus.com", role: "dispatcher" },
  { label: "Driver", email: "driver@citybus.com", role: "driver" },
  { label: "Booking Clerk", email: "clerk@citybus.com", role: "booking_clerk" },
  { label: "Passenger", email: "passenger@citybus.com", role: "passenger" },
  { label: "Auditor / Viewer", email: "auditor@citybus.com", role: "auditor" },
];

export const DEMO_PASSWORD = "Demo@1234";
