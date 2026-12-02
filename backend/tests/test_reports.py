from tests.conftest import login_headers


def test_dashboard_and_reports_endpoints(client):
    admin_headers = login_headers(client, "admin@citybus.com")

    dash_resp = client.get("/api/v1/dashboard/summary", headers=admin_headers)
    assert dash_resp.status_code == 200
    dash = dash_resp.json()
    assert dash["total_buses"] >= 10
    assert dash["active_routes"] >= 6
    assert "unassigned_count" in dash
    assert "status_breakdown" in dash
    expected_statuses = {
        "scheduled",
        "assigned",
        "boarding",
        "in_progress",
        "completed",
        "delayed",
        "cancelled",
    }
    assert set(dash["status_breakdown"].keys()) == expected_statuses
    assert all(dash["status_breakdown"][k] >= 1 for k in expected_statuses)
    assert sum(dash["status_breakdown"].values()) == dash["total_today"] == dash["today_trips"]
    assert "recent_events" in dash
    # Verify grouped KPI totals match exact status_breakdown sums
    breakdown_sum = (
        dash["today_scheduled_trips"]
        + dash["active_trips"]
        + dash["delayed_trips"]
        + dash["today_completed_trips"]
        + dash["today_cancelled_trips"]
    )
    assert breakdown_sum == dash["today_trips"]

    # Live breakdown update check: move one 'assigned' trip today -> 'boarding'
    trips_today = client.get(
        f"/api/v1/trips?service_date={dash['service_date']}&status=assigned",
        headers=admin_headers,
    ).json()["items"]
    assert len(trips_today) >= 1
    target = trips_today[0]
    before_assigned = dash["status_breakdown"]["assigned"]
    before_boarding = dash["status_breakdown"]["boarding"]

    patch_resp = client.patch(
        f"/api/v1/trips/{target['id']}/status",
        json={"status": "boarding", "notes": "Live dashboard sync test"},
        headers=admin_headers,
    )
    assert patch_resp.status_code == 200

    dash_after = client.get("/api/v1/dashboard/summary", headers=admin_headers).json()
    assert dash_after["status_breakdown"]["assigned"] == before_assigned - 1
    assert dash_after["status_breakdown"]["boarding"] == before_boarding + 1
    assert sum(dash_after["status_breakdown"].values()) == dash_after["total_today"]

    # Route distance/duration estimate endpoint check (known Hyderabad places + unknown fallback)
    est_ok = client.get(
        "/api/v1/routes/estimate?origin=Secunderabad%20Junction&destination=HITEC%20City%20Cyber%20Towers",
        headers=admin_headers,
    )
    assert est_ok.status_code == 200
    assert est_ok.json()["matched"] is True
    assert est_ok.json()["distance_km"] > 0
    assert est_ok.json()["estimated_duration_min"] > 0

    est_unknown = client.get(
        "/api/v1/routes/estimate?origin=CustomStopX&destination=CustomStopY",
        headers=admin_headers,
    )
    assert est_unknown.status_code == 200
    assert est_unknown.json()["matched"] is False

    rep_resp = client.get("/api/v1/reports/overview", headers=admin_headers)
    assert rep_resp.status_code == 200
    rep = rep_resp.json()
    assert len(rep["route_performance"]) >= 3
    assert len(rep["fleet_utilization"]) >= 4
    assert len(rep["driver_assignments"]) >= 3

    trips_rep = client.get("/api/v1/reports/trips", headers=admin_headers)
    assert trips_rep.status_code == 200
    assert len(trips_rep.json()) >= 4

    bookings_rep = client.get("/api/v1/reports/bookings", headers=admin_headers)
    assert bookings_rep.status_code == 200
    assert len(bookings_rep.json()) >= 3

    passenger_headers = login_headers(client, "passenger@citybus.com")
    denied = client.get("/api/v1/reports/overview", headers=passenger_headers)
    assert denied.status_code == 403
