from tests.conftest import login_headers


def test_login_demo_admin_and_roles(client):
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@citybus.com", "password": "Demo@1234"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["token_type"] == "bearer"
    assert data["user"]["role"] == "admin"

    me_resp = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {data['access_token']}"},
    )
    assert me_resp.status_code == 200
    assert me_resp.json()["email"] == "admin@citybus.com"

    # Verify all 7 roles exist and can sign in
    for email, expected_role in [
        ("manager@citybus.com", "transport_manager"),
        ("dispatcher@citybus.com", "dispatcher"),
        ("driver@citybus.com", "driver"),
        ("clerk@citybus.com", "booking_clerk"),
        ("passenger@citybus.com", "passenger"),
        ("auditor@citybus.com", "auditor"),
    ]:
        r = client.post("/api/v1/auth/login", json={"email": email, "password": "Demo@1234"})
        assert r.status_code == 200, email
        assert r.json()["user"]["role"] == expected_role


def test_register_passenger_and_role_restriction(client):
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "new.rider@citybus.com",
            "full_name": "New Rider",
            "phone": "+1-555-9999",
            "password": "Password123",
        },
    )
    assert reg.status_code == 201
    token = reg.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Passenger cannot access admin users endpoint or create buses
    assert client.get("/api/v1/users", headers=headers).status_code == 403
    assert client.get("/api/v1/audit-logs", headers=headers).status_code == 403

    # Auditor can read reports and audit logs, but cannot write
    auditor_headers = login_headers(client, "auditor@citybus.com")
    assert client.get("/api/v1/audit-logs", headers=auditor_headers).status_code == 200
    assert client.get("/api/v1/reports/overview", headers=auditor_headers).status_code == 200

    # Admin can access users, update via PATCH, and read system settings
    admin_headers = login_headers(client, "admin@citybus.com")
    ok = client.get("/api/v1/users", headers=admin_headers)
    assert ok.status_code == 200
    assert ok.json()["total"] >= 7
    first_user_id = ok.json()["items"][0]["id"]
    patch_resp = client.patch(
        f"/api/v1/users/{first_user_id}",
        json={"is_active": True},
        headers=admin_headers,
    )
    assert patch_resp.status_code == 200
    settings_resp = client.get("/api/v1/users/system-settings", headers=admin_headers)
    assert settings_resp.status_code == 200
    assert settings_resp.json()["booking_cancellation_cutoff_minutes"] >= 1


def test_seven_role_rbac_boundaries(client):
    manager_headers = login_headers(client, "manager@citybus.com")
    dispatcher_headers = login_headers(client, "dispatcher@citybus.com")
    driver_headers = login_headers(client, "driver@citybus.com")
    clerk_headers = login_headers(client, "clerk@citybus.com")
    passenger_headers = login_headers(client, "passenger@citybus.com")
    auditor_headers = login_headers(client, "auditor@citybus.com")

    # Transport Manager & Dispatcher cannot manage users or system settings
    assert client.get("/api/v1/users", headers=manager_headers).status_code == 403
    assert client.get("/api/v1/users/system-settings", headers=dispatcher_headers).status_code == 403

    # Transport Manager cannot create bookings; Booking Clerk can
    assert client.post(
        "/api/v1/bookings",
        json={"trip_id": 1, "seat_count": 1},
        headers=manager_headers,
    ).status_code == 403

    # Dispatcher cannot modify schedules/routes/buses/drivers; Booking Clerk cannot modify trips
    assert client.post(
        "/api/v1/schedules/generate-trips",
        json={"service_date": "2026-12-28"},
        headers=dispatcher_headers,
    ).status_code == 403
    assert client.post(
        "/api/v1/buses",
        json={"bus_number": "DSP-999", "plate_number": "TS-09-DSP-99", "model": "Test"},
        headers=dispatcher_headers,
    ).status_code == 403
    assert client.post(
        "/api/v1/trips",
        json={
            "route_id": 1,
            "service_date": "2026-12-28",
            "scheduled_departure": "2026-12-28T08:00:00Z",
            "scheduled_arrival": "2026-12-28T09:00:00Z",
        },
        headers=clerk_headers,
    ).status_code == 403

    # Driver cannot cancel trips
    drv_trips = client.get("/api/v1/trips?mine=true", headers=driver_headers).json()["items"]
    assert len(drv_trips) >= 1
    assert client.patch(
        f"/api/v1/trips/{drv_trips[0]['id']}/status",
        json={"status": "cancelled"},
        headers=driver_headers,
    ).status_code == 403

    # Passenger cannot read system audit logs or operational reports
    assert client.get("/api/v1/audit-logs", headers=passenger_headers).status_code == 403
    assert client.get("/api/v1/reports/overview", headers=passenger_headers).status_code == 403

    # Auditor can read audit logs & reports, but cannot mutate operational data
    assert client.get("/api/v1/audit-logs", headers=auditor_headers).status_code == 200
    assert client.get("/api/v1/reports/overview", headers=auditor_headers).status_code == 200
    assert client.post(
        "/api/v1/buses",
        json={"bus_number": "AUD-999", "plate_number": "TS-09-AUD-99", "model": "Test"},
        headers=auditor_headers,
    ).status_code == 403
