import { useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth";
import Header from "./Header";
import Sidebar from "./Sidebar";

const PAGE_META = {
  "/dashboard": { section: "Overview", title: "Dashboard" },
  "/search-trips": { section: "Ticketing", title: "Search & Book Trips" },
  "/booking-checkout": { section: "Ticketing", title: "Booking Checkout" },
  "/bookings": { section: "Ticketing", title: "Demo Bookings" },
  "/trips": { section: "Operations", title: "Trips & Dispatch" },
  "/schedules": { section: "Operations", title: "Service Schedules" },
  "/routes": { section: "Operations", title: "Routes & Fare Rules" },
  "/stops": { section: "Operations", title: "Bus Stops" },
  "/buses": { section: "Fleet & Crew", title: "Bus Fleet" },
  "/drivers": { section: "Fleet & Crew", title: "Drivers & Duty Roster" },
  "/fleet-ops": { section: "Fleet & Crew", title: "Maintenance & Fuel Expenses" },
  "/alerts-feedback": { section: "Support & Operations", title: "Alerts, Incidents & Feedback" },
  "/reports": { section: "Administration", title: "Operational Reports" },
  "/users": { section: "Administration", title: "User Management" },
  "/audit-logs": { section: "Administration", title: "Audit Logs" },
};

export default function MainLayout() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const meta = PAGE_META[pathname] || { section: "Console", title: "City Bus Management" };

  return (
    <div className="app-shell">
      <Sidebar
        open={sidebarOpen}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        onClose={() => setSidebarOpen(false)}
      />
      <div className="main-area">
        <div className="workspace-dot-grid" aria-hidden="true" />
        <div className="workspace-watermark" aria-hidden="true" />
        <Header
          section={meta.section}
          title={meta.title}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
        />
        <main className="page-content">
          <Outlet key={user?.id || "anon"} />
        </main>
      </div>
    </div>
  );
}
