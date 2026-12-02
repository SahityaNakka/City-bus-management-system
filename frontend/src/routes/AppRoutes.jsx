import { Navigate, Route, Routes } from "react-router-dom";
import MainLayout from "../components/layout/MainLayout";
import AlertsFeedback from "../pages/AlertsFeedback";
import AuditLogs from "../pages/AuditLogs";
import BookingCheckout from "../pages/BookingCheckout";
import Bookings from "../pages/Bookings";
import Buses from "../pages/Buses";
import Dashboard from "../pages/Dashboard";
import Drivers from "../pages/Drivers";
import FleetOperations from "../pages/FleetOperations";
import Login from "../pages/Login";
import NotFound from "../pages/NotFound";
import Reports from "../pages/Reports";
import RoutesPage from "../pages/Routes";
import Schedules from "../pages/Schedules";
import SearchTrips from "../pages/SearchTrips";
import Stops from "../pages/Stops";
import Trips from "../pages/Trips";
import Users from "../pages/Users";
import { ROLE_NAV_ACCESS } from "../utils/roles";
import ProtectedRoute from "./ProtectedRoute";

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<Navigate to="/dashboard" replace />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<MainLayout />}>
          <Route path="/dashboard" element={<Dashboard />} />

          <Route element={<ProtectedRoute allowedRoles={ROLE_NAV_ACCESS.routes} />}>
            <Route path="/routes" element={<RoutesPage />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={ROLE_NAV_ACCESS.searchTrips} />}>
            <Route path="/search-trips" element={<SearchTrips />} />
            <Route path="/booking-checkout" element={<BookingCheckout />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={ROLE_NAV_ACCESS.bookings} />}>
            <Route path="/bookings" element={<Bookings />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={ROLE_NAV_ACCESS.trips} />}>
            <Route path="/trips" element={<Trips />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={ROLE_NAV_ACCESS.schedules} />}>
            <Route path="/schedules" element={<Schedules />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={ROLE_NAV_ACCESS.stops} />}>
            <Route path="/stops" element={<Stops />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={ROLE_NAV_ACCESS.buses} />}>
            <Route path="/buses" element={<Buses />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={ROLE_NAV_ACCESS.drivers} />}>
            <Route path="/drivers" element={<Drivers />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={ROLE_NAV_ACCESS.fleetOps} />}>
            <Route path="/fleet-ops" element={<FleetOperations />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={ROLE_NAV_ACCESS.alertsFeedback} />}>
            <Route path="/alerts-feedback" element={<AlertsFeedback />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={ROLE_NAV_ACCESS.reports} />}>
            <Route path="/reports" element={<Reports />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={ROLE_NAV_ACCESS.users} />}>
            <Route path="/users" element={<Users />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={ROLE_NAV_ACCESS.auditLogs} />}>
            <Route path="/audit-logs" element={<AuditLogs />} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
