import {
  BarChart3,
  BellRing,
  Bus,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Compass,
  LayoutDashboard,
  MapPin,
  Route as RouteIcon,
  Search,
  Ticket,
  UserCheck,
  Users,
  Wrench,
} from "lucide-react";
import { NavLink } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth";
import { formatLabel } from "../../utils/formatters";
import { hasRole, ROLE_NAV_ACCESS, ROLES } from "../../utils/roles";

function getNavSections(role) {
  const isPassenger = role === ROLES.PASSENGER;
  const isDriver = role === ROLES.DRIVER;

  return [
    {
      label: isPassenger ? "Passenger Portal" : "Overview",
      items: [
        {
          to: "/dashboard",
          label: isPassenger ? "My Portal" : "Dashboard",
          icon: LayoutDashboard,
          roles: ROLE_NAV_ACCESS.dashboard,
        },
        {
          to: "/search-trips",
          label: "Search & Book",
          icon: Search,
          roles: ROLE_NAV_ACCESS.searchTrips,
        },
        {
          to: "/bookings",
          label: isPassenger ? "My Bookings" : "Bookings",
          icon: Ticket,
          roles: ROLE_NAV_ACCESS.bookings,
        },
      ],
    },
    {
      label: "Transit Operations",
      items: [
        {
          to: "/trips",
          label: isDriver ? "My Assigned Trips" : "Trips & Dispatch",
          icon: Compass,
          roles: ROLE_NAV_ACCESS.trips,
        },
        { to: "/schedules", label: "Schedules", icon: CalendarClock, roles: ROLE_NAV_ACCESS.schedules },
        { to: "/routes", label: "Routes & Fares", icon: RouteIcon, roles: ROLE_NAV_ACCESS.routes },
        { to: "/stops", label: "Bus Stops", icon: MapPin, roles: ROLE_NAV_ACCESS.stops },
      ],
    },
    {
      label: "Fleet & Crew",
      items: [
        { to: "/buses", label: "Buses", icon: Bus, roles: ROLE_NAV_ACCESS.buses },
        { to: "/drivers", label: "Drivers & Duty", icon: UserCheck, roles: ROLE_NAV_ACCESS.drivers },
        { to: "/fleet-ops", label: "Maintenance & Fuel", icon: Wrench, roles: ROLE_NAV_ACCESS.fleetOps },
      ],
    },
    {
      label: "Support & Admin",
      items: [
        { to: "/alerts-feedback", label: "Alerts & Support", icon: BellRing, roles: ROLE_NAV_ACCESS.alertsFeedback },
        { to: "/reports", label: "Reports", icon: BarChart3, roles: ROLE_NAV_ACCESS.reports },
        { to: "/users", label: "Users", icon: Users, roles: ROLE_NAV_ACCESS.users },
        { to: "/audit-logs", label: "Audit Logs", icon: ClipboardList, roles: ROLE_NAV_ACCESS.auditLogs },
      ],
    },
  ];
}

function getInitials(name = "") {
  return (
    name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join("") || "MT"
  );
}

export default function Sidebar({ open, collapsed, onToggleCollapse, onClose }) {
  const { user } = useAuth();
  const sections = getNavSections(user?.role);

  return (
    <>
      <div className={`sidebar-backdrop ${open ? "open" : ""}`} onClick={onClose} />
      <aside className={`sidebar ${open ? "open" : ""} ${collapsed ? "collapsed" : ""}`}>
        <div className="sidebar-brand">
          <div className="sidebar-brand-left">
            <div className="sidebar-brand-icon">
              <Bus size={20} />
            </div>
            {!collapsed && (
              <div className="sidebar-brand-text">
                <h1>MetroTransit</h1>
                <span>City Bus Operations</span>
              </div>
            )}
          </div>
          <button
            type="button"
            className="sidebar-collapse-btn"
            onClick={onToggleCollapse}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
          </button>
        </div>

        <nav className="sidebar-nav">
          {sections.map((section) => {
            const visibleItems = section.items.filter((item) => hasRole(user, item.roles));
            if (visibleItems.length === 0) return null;
            return (
              <div key={section.label}>
                <div className="sidebar-section-label">
                  {collapsed ? "•••" : section.label}
                </div>
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      title={collapsed ? item.label : undefined}
                      onClick={onClose}
                      className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
                    >
                      <Icon size={17} />
                      {!collapsed && <span>{item.label}</span>}
                    </NavLink>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {user && (
          <div className="sidebar-user-card" title={`${user.full_name} (${formatLabel(user.role)})`}>
            <div className="sidebar-avatar">{getInitials(user.full_name)}</div>
            {!collapsed && (
              <div className="sidebar-user-meta">
                <div className="sidebar-user-name">{user.full_name}</div>
                <div className="sidebar-user-role">{formatLabel(user.role)}</div>
              </div>
            )}
          </div>
        )}
      </aside>
    </>
  );
}
