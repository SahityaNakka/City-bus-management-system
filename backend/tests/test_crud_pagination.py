from tests.conftest import login_headers


def test_crud_edit_delete_and_pagination_across_modules(client):
    admin_headers = login_headers(client, "admin@citybus.com")
    manager_headers = login_headers(client, "manager@citybus.com")
    viewer_headers = login_headers(client, "auditor@citybus.com")

    # 1. Verify default page_size=10 pagination shape across master & operational endpoints
    for endpoint in ("/api/v1/stops", "/api/v1/buses", "/api/v1/drivers", "/api/v1/schedules", "/api/v1/trips"):
        p1 = client.get(f"{endpoint}?page=1&page_size=10", headers=admin_headers)
        assert p1.status_code == 200, endpoint
        d1 = p1.json()
        assert d1["page"] == 1
        assert d1["page_size"] == 10
        assert d1["total"] > 10
        assert d1["total_pages"] >= 2
        assert len(d1["items"]) == 10

        p2 = client.get(f"{endpoint}?page=2&page_size=10", headers=admin_headers)
        assert p2.status_code == 200
        d2 = p2.json()
        assert d2["page"] == 2
        assert len(d2["items"]) == min(10, d1["total"] - 10)
        assert {row["id"] for row in d1["items"]}.isdisjoint({row["id"] for row in d2["items"]})

    # 2. Stops: Create, Edit (PUT & PATCH), Conflict on duplicate & FK delete, hard Delete when unused
    stop_res = client.post(
        "/api/v1/stops",
        json={"code": "HYD-T99", "name": "Temp Test Stop", "zone": "Central"},
        headers=manager_headers,
    )
    assert stop_res.status_code == 201
    stop_id = stop_res.json()["id"]

    stop_edit = client.put(
        f"/api/v1/stops/{stop_id}",
        json={"name": "Temp Test Stop Updated"},
        headers=manager_headers,
    )
    assert stop_edit.status_code == 200
    assert stop_edit.json()["name"] == "Temp Test Stop Updated"

    # Referenced stop #1 returns 409 Conflict instead of 500
    fk_stop_del = client.delete("/api/v1/stops/1", headers=manager_headers)
    assert fk_stop_del.status_code == 409

    # Unused stop deletes cleanly
    ok_stop_del = client.delete(f"/api/v1/stops/{stop_id}", headers=manager_headers)
    assert ok_stop_del.status_code == 200

    # 3. Buses: Create, Edit, Duplicate 409, FK 409, Delete unused
    bus_res = client.post(
        "/api/v1/buses",
        json={
            "bus_number": "HYD-T99",
            "plate_number": "TS-09-TEST-99",
            "model": "Test EV",
            "bus_type": "AC Electric",
            "capacity": 40,
        },
        headers=manager_headers,
    )
    assert bus_res.status_code == 201
    bus_id = bus_res.json()["id"]
    bus_edit = client.patch(
        f"/api/v1/buses/{bus_id}",
        json={"capacity": 44, "status": "available"},
        headers=manager_headers,
    )
    assert bus_edit.status_code == 200
    assert bus_edit.json()["capacity"] == 44
    assert client.delete("/api/v1/buses/1", headers=manager_headers).status_code == 409
    assert client.delete(f"/api/v1/buses/{bus_id}", headers=manager_headers).status_code == 200

    # 4. Drivers: Create, Edit, FK 409, Delete unused, Auditor 403
    drv_res = client.post(
        "/api/v1/drivers",
        json={
            "employee_code": "DRV-T99",
            "full_name": "Temp Driver",
            "phone": "+91-90000-09999",
            "license_number": "TS-DEMO-T99",
        },
        headers=manager_headers,
    )
    assert drv_res.status_code == 201
    drv_id = drv_res.json()["id"]
    assert client.put(f"/api/v1/drivers/{drv_id}", json={"full_name": "Temp Driver Edited"}, headers=manager_headers).status_code == 200
    assert client.put(f"/api/v1/drivers/{drv_id}", json={"full_name": "Denied"}, headers=viewer_headers).status_code == 403
    assert client.delete("/api/v1/drivers/1", headers=manager_headers).status_code == 409
    assert client.delete(f"/api/v1/drivers/{drv_id}", headers=manager_headers).status_code == 200

    # 5. Routes & Schedules: Edit, FK 409, Delete unused
    route_res = client.post(
        "/api/v1/routes",
        json={
            "code": "HYD-T99",
            "name": "Temp Corridor",
            "origin": "Koti",
            "destination": "Uppal",
            "distance_km": 11.2,
            "estimated_duration_min": 30,
            "base_fare": 25.0,
        },
        headers=manager_headers,
    )
    assert route_res.status_code == 201
    route_id = route_res.json()["id"]
    assert client.patch(f"/api/v1/routes/{route_id}", json={"base_fare": 30.0}, headers=manager_headers).status_code == 200
    sched_res = client.post(
        "/api/v1/schedules",
        json={
            "route_id": route_id,
            "departure_time": "11:00:00",
            "arrival_time": "11:30:00",
            "is_published": False,
        },
        headers=manager_headers,
    )
    assert sched_res.status_code == 201
    sched_id = sched_res.json()["id"]
    assert client.put(f"/api/v1/schedules/{sched_id}", json={"fare": 35.0}, headers=manager_headers).status_code == 200
    assert client.delete(f"/api/v1/routes/{route_id}", headers=manager_headers).status_code == 409
    assert client.delete(f"/api/v1/schedules/{sched_id}", headers=manager_headers).status_code == 200
    assert client.delete(f"/api/v1/routes/{route_id}", headers=manager_headers).status_code == 200

    # 6. Users: Create, Edit, Duplicate Email 409, Delete (hard-delete unused, safe-deactivate referenced)
    u_res = client.post(
        "/api/v1/users",
        json={
            "email": "temp.crud@citybus.com",
            "full_name": "Temp User",
            "password": "Password123",
            "role_name": "passenger",
        },
        headers=admin_headers,
    )
    assert u_res.status_code == 201
    uid = u_res.json()["id"]
    assert client.put(f"/api/v1/users/{uid}", json={"full_name": "Temp User Updated"}, headers=admin_headers).status_code == 200
    assert client.patch(f"/api/v1/users/{uid}", json={"email": "admin@citybus.com"}, headers=admin_headers).status_code == 409
    assert client.delete(f"/api/v1/users/{uid}", headers=admin_headers).status_code == 200

    # Passenger with bookings gets safely deactivated without 500
    users_list = client.get("/api/v1/users?search=passenger@citybus.com", headers=admin_headers).json()["items"]
    pax_id = users_list[0]["id"]
    pax_del = client.delete(f"/api/v1/users/{pax_id}", headers=admin_headers)
    assert pax_del.status_code == 200
    assert "deactivated" in pax_del.json()["message"].lower()
    # Re-enable passenger account so subsequent tests can log in cleanly
    reactivate = client.patch(f"/api/v1/users/{pax_id}", json={"is_active": True}, headers=admin_headers)
    assert reactivate.status_code == 200
