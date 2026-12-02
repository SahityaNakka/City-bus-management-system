from datetime import date, timedelta

from tests.conftest import login_headers


def test_list_and_generate_trips_and_assignment_conflicts(client):
    dispatcher_headers = login_headers(client, "dispatcher@citybus.com")
    manager_headers = login_headers(client, "manager@citybus.com")

    list_resp = client.get("/api/v1/trips", headers=dispatcher_headers)
    assert list_resp.status_code == 200
    items = list_resp.json()["items"]
    assert list_resp.json()["total"] >= 4

    # Route with fewer than 2 stops cannot publish a schedule
    route_resp = client.post(
        "/api/v1/routes",
        json={
            "code": "R-TEST1",
            "name": "Single Stop Route",
            "origin": "Origin Stop A",
            "destination": "Destination Stop B",
            "distance_km": 5.0,
            "estimated_duration_min": 15,
            "base_fare": 2.0,
            "stops": [],
        },
        headers=manager_headers,
    )
    assert route_resp.status_code == 201
    bad_sched = client.post(
        "/api/v1/schedules",
        json={
            "route_id": route_resp.json()["id"],
            "departure_time": "09:00:00",
            "arrival_time": "09:30:00",
            "is_published": True,
        },
        headers=manager_headers,
    )
    assert bad_sched.status_code == 422

    # Generate trips for future date
    target_date = (date.today() + timedelta(days=5)).isoformat()
    gen_resp = client.post(
        "/api/v1/schedules/generate-trips",
        json={"service_date": target_date},
        headers=manager_headers,
    )
    assert gen_resp.status_code == 200
    assert "Generated" in gen_resp.json()["message"]

    # Dispatcher cannot assign a bus in maintenance (CB-104 is id=4)
    unassigned = next((t for t in items if t["status"] == "scheduled"), None)
    assert unassigned is not None
    maint_assign = client.patch(
        f"/api/v1/trips/{unassigned['id']}/assignment",
        json={"bus_id": 4, "driver_id": 2, "reason": "Test maintenance rejection"},
        headers=dispatcher_headers,
    )
    assert maint_assign.status_code == 409

    # Valid assignment succeeds
    ok_assign = client.patch(
        f"/api/v1/trips/{unassigned['id']}/assignment",
        json={"bus_id": 2, "driver_id": 2, "reason": "Assign available bus & driver"},
        headers=dispatcher_headers,
    )
    assert ok_assign.status_code == 200
    assert ok_assign.json()["status"] == "assigned"

    # Overlapping trip assignment for same bus on same date & time window is rejected
    conflict_trip = client.post(
        "/api/v1/trips",
        json={
            "route_id": 1,
            "bus_id": 2,
            "driver_id": 3,
            "service_date": unassigned["service_date"],
            "scheduled_departure": unassigned["scheduled_departure"],
            "scheduled_arrival": unassigned["scheduled_arrival"],
        },
        headers=manager_headers,
    )
    assert conflict_trip.status_code == 409


def test_driver_trip_status_and_events(client):
    driver_headers = login_headers(client, "driver@citybus.com")
    trips_resp = client.get("/api/v1/trips?mine=true", headers=driver_headers)
    assert trips_resp.status_code == 200
    items = trips_resp.json()["items"]
    assert len(items) >= 1

    assigned_trip = next((t for t in items if t["status"] in {"scheduled", "assigned"}), None)
    assert assigned_trip is not None

    patch_resp = client.patch(
        f"/api/v1/trips/{assigned_trip['id']}/status",
        json={"status": "boarding", "notes": "Doors open at terminal"},
        headers=driver_headers,
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["status"] == "boarding"

    # Passenger count above bus capacity is rejected
    bad_ev = client.post(
        f"/api/v1/trips/{assigned_trip['id']}/events",
        json={"event_type": "passenger_count", "passenger_count": 999},
        headers=driver_headers,
    )
    assert bad_ev.status_code == 422

    # Valid departure event with passenger count
    ev_resp = client.post(
        f"/api/v1/trips/{assigned_trip['id']}/events",
        json={"event_type": "departure", "passenger_count": 12, "notes": "Departed on time"},
        headers=driver_headers,
    )
    assert ev_resp.status_code == 201
    assert ev_resp.json()["status"] == "in_progress"
    assert ev_resp.json()["passenger_count"] == 12
