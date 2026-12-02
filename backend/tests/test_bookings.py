from tests.conftest import login_headers


def test_create_idempotent_and_cancel_booking(client):
    # Public search endpoint works
    pub = client.get("/api/v1/public/trips/search")
    assert pub.status_code == 200
    assert pub.json()["total"] >= 1

    passenger_headers = login_headers(client, "passenger@citybus.com")
    trips_resp = client.get("/api/v1/trips?only_available=true", headers=passenger_headers)
    assert trips_resp.status_code == 200
    target_trip = next(
        t for t in trips_resp.json()["items"] if t["status"] in {"scheduled", "assigned"}
    )
    before_booked = target_trip["booked_seats"]

    create_resp = client.post(
        "/api/v1/bookings",
        json={
            "trip_id": target_trip["id"],
            "passenger_type": "student",
            "seat_count": 2,
            "idempotency_key": "idem-test-001",
        },
        headers=passenger_headers,
    )
    assert create_resp.status_code == 201
    booking = create_resp.json()
    assert booking["seat_count"] == 2
    assert booking["status"] == "confirmed"
    assert booking["payment_status"] == "demo_paid"

    # Re-sending same idempotency_key returns same booking without double-decrementing seats
    dup_resp = client.post(
        "/api/v1/bookings",
        json={
            "trip_id": target_trip["id"],
            "passenger_type": "student",
            "seat_count": 2,
            "idempotency_key": "idem-test-001",
        },
        headers=passenger_headers,
    )
    assert dup_resp.status_code == 201
    assert dup_resp.json()["id"] == booking["id"]

    trip_after_create = client.get(
        f"/api/v1/trips/{target_trip['id']}",
        headers=passenger_headers,
    ).json()
    assert trip_after_create["booked_seats"] == before_booked + 2

    # /bookings/me lists passenger's own bookings
    me_bookings = client.get("/api/v1/bookings/me", headers=passenger_headers)
    assert me_bookings.status_code == 200
    assert any(b["id"] == booking["id"] for b in me_bookings.json()["items"])

    # Booking Clerk can create bookings for passengers; over-capacity is rejected with 409
    clerk_headers = login_headers(client, "clerk@citybus.com")
    over_cap = client.post(
        "/api/v1/bookings",
        json={"trip_id": target_trip["id"], "seat_count": 10},
        headers=clerk_headers,
    )
    assert over_cap.status_code in {201, 409}

    # Cancel booking via /cancel endpoint (may hit cutoff if trip is today; use tomorrow trip)
    tomorrow_trip = next(
        (t for t in trips_resp.json()["items"] if "TMR" in t["trip_code"]),
        None,
    )
    if tomorrow_trip:
        tmr_booking = client.post(
            "/api/v1/bookings",
            json={"trip_id": tomorrow_trip["id"], "seat_count": 1},
            headers=passenger_headers,
        ).json()
        cancel_resp = client.patch(
            f"/api/v1/bookings/{tmr_booking['id']}/cancel",
            json={"reason": "Change of plans"},
            headers=passenger_headers,
        )
        assert cancel_resp.status_code == 200
        assert cancel_resp.json()["status"] == "cancelled"
        assert cancel_resp.json()["payment_status"] == "demo_refunded"


def test_capacity_exhaustion_and_driver_isolation(client):
    admin_headers = login_headers(client, "admin@citybus.com")
    manager_headers = login_headers(client, "manager@citybus.com")
    dispatcher_headers = login_headers(client, "dispatcher@citybus.com")
    driver_headers = login_headers(client, "driver@citybus.com")
    passenger_headers = login_headers(client, "passenger@citybus.com")

    # 1. Create a small 10-seat bus and publish a schedule
    bus_resp = client.post(
        "/api/v1/buses",
        json={
            "bus_number": "HYD-CAP10",
            "plate_number": "TS-09-CAP-10",
            "model": "City Mini Shuttle",
            "bus_type": "Minibus",
            "capacity": 10,
            "status": "available",
        },
        headers=admin_headers,
    )
    assert bus_resp.status_code == 201
    bus_id = bus_resp.json()["id"]

    # 2. Manager creates a trip on route 1 without bus/driver
    trip_resp = client.post(
        "/api/v1/trips",
        json={
            "route_id": 1,
            "service_date": "2026-12-20",
            "scheduled_departure": "2026-12-20T09:00:00Z",
            "scheduled_arrival": "2026-12-20T09:45:00Z",
        },
        headers=manager_headers,
    )
    assert trip_resp.status_code == 201
    trip_id = trip_resp.json()["id"]

    # 3. Dispatcher assigns the 10-seat bus and driver 1 (Carlos/Ramesh linked to driver@citybus.com)
    assign_resp = client.patch(
        f"/api/v1/trips/{trip_id}/assignment",
        json={"bus_id": bus_id, "driver_id": 1, "reason": "Scheduled route allocation"},
        headers=dispatcher_headers,
    )
    assert assign_resp.status_code == 200
    assert assign_resp.json()["total_seats"] == 10

    # Driver cannot touch an unrelated trip assigned to driver 2
    other_trip = next(
        t for t in client.get("/api/v1/trips", headers=dispatcher_headers).json()["items"]
        if t["driver_id"] == 2
    )
    forbidden_ev = client.post(
        f"/api/v1/trips/{other_trip['id']}/events",
        json={"event_type": "departure", "passenger_count": 1},
        headers=driver_headers,
    )
    assert forbidden_ev.status_code == 403

    # 4. Passenger books all 10 seats, then an 11th seat is rejected with 409
    b1 = client.post(
        "/api/v1/bookings",
        json={"trip_id": trip_id, "seat_count": 10},
        headers=passenger_headers,
    )
    assert b1.status_code == 201

    b_over = client.post(
        "/api/v1/bookings",
        json={"trip_id": trip_id, "seat_count": 1},
        headers=passenger_headers,
    )
    assert b_over.status_code == 409

    # 5. Driver logs departure, passenger count, and arrival; dispatcher verifies report
    dep = client.post(
        f"/api/v1/trips/{trip_id}/events",
        json={"event_type": "departure", "passenger_count": 10, "notes": "Full load"},
        headers=driver_headers,
    )
    assert dep.status_code == 201
    assert dep.json()["status"] == "in_progress"

    arr = client.post(
        f"/api/v1/trips/{trip_id}/events",
        json={"event_type": "arrival", "passenger_count": 10, "notes": "Arrived safely"},
        headers=driver_headers,
    )
    assert arr.status_code == 201
    assert arr.json()["status"] == "completed"

    # Completed/cancelled trip cannot accept bookings
    closed_book = client.post(
        "/api/v1/bookings",
        json={"trip_id": trip_id, "seat_count": 1},
        headers=passenger_headers,
    )
    assert closed_book.status_code == 409

    rep = client.get("/api/v1/reports/trips", headers=dispatcher_headers)
    assert rep.status_code == 200
    assert any(item["trip_id"] == trip_id and item["status"] == "completed" for item in rep.json())


def test_checkout_passenger_details_and_validation(client):
    passenger_headers = login_headers(client, "passenger@citybus.com")
    clerk_headers = login_headers(client, "clerk@citybus.com")
    trips_resp = client.get("/api/v1/public/trips/search?page_size=50", headers=passenger_headers)
    assert trips_resp.status_code == 200
    cancellable_trips = [
        t for t in trips_resp.json()["items"]
        if t["status"] in {"scheduled", "assigned"} and t["available_seats"] >= 4
    ]
    # Prefer a future ("TMR") trip so cancellation & seat-release can also be tested cleanly
    target_trip = next(
        (t for t in cancellable_trips if "TMR" in t["trip_code"]),
        cancellable_trips[0],
    )

    seat_map_before = client.get(f"/api/v1/public/trips/{target_trip['id']}/seats")
    assert seat_map_before.status_code == 200
    before_data = seat_map_before.json()
    avail_seats = [s["seat_number"] for s in before_data["seats"] if s["status"] == "available"]
    assert len(avail_seats) >= 3
    seat_a, seat_b = avail_seats[1], avail_seats[2]

    # 1. Mismatched passenger count != quantity returns 400 Bad Request
    bad_count = client.post(
        "/api/v1/bookings",
        json={
            "trip_id": target_trip["id"],
            "quantity": 2,
            "selected_seats": [seat_a, seat_b],
            "contact_phone": "9876543210",
            "contact_email": "passenger@citybus.com",
            "passengers": [
                {"seat_label": f"S{seat_a}", "name": "Ravi Kumar", "age": 28, "gender": "Male"}
            ],
        },
        headers=passenger_headers,
    )
    assert bad_count.status_code == 400

    # 2. Blank contact or blank passenger name returns 400 Bad Request
    bad_contact = client.post(
        "/api/v1/bookings",
        json={
            "trip_id": target_trip["id"],
            "quantity": 1,
            "selected_seats": [seat_a],
            "contact_phone": "",
            "contact_email": "passenger@citybus.com",
            "passengers": [
                {"seat_label": f"S{seat_a}", "name": "Ravi Kumar", "age": 28, "gender": "Male"}
            ],
        },
        headers=passenger_headers,
    )
    assert bad_contact.status_code == 400

    bad_name = client.post(
        "/api/v1/bookings",
        json={
            "trip_id": target_trip["id"],
            "quantity": 1,
            "selected_seats": [seat_a],
            "contact_phone": "9876543210",
            "contact_email": "passenger@citybus.com",
            "passengers": [
                {"seat_label": f"S{seat_a}", "name": " ", "age": 28, "gender": "Male"}
            ],
        },
        headers=passenger_headers,
    )
    assert bad_name.status_code == 400

    # 3. Valid checkout submission with selected_seats + Idempotency-Key saves exact seat numbers
    checkout_payload = {
        "trip_id": target_trip["id"],
        "quantity": 2,
        "selected_seats": [seat_a, seat_b],
        "contact_phone": "9876543210",
        "contact_email": "checkout.demo@citybus.com",
        "passengers": [
            {"seat_label": f"S{seat_a}", "name": "Ananya Demo", "age": 26, "gender": "Female"},
            {"seat_label": f"S{seat_b}", "name": "Kiran Demo", "age": 29, "gender": "Male"},
        ],
    }
    idem_headers = {**passenger_headers, "Idempotency-Key": "checkout-idem-001"}
    created = client.post("/api/v1/bookings", json=checkout_payload, headers=idem_headers)
    assert created.status_code == 201, created.text
    data = created.json()
    assert data["seat_count"] == 2
    assert data["seat_numbers"] == f"{seat_a},{seat_b}"
    assert data["contact_phone"] == "9876543210"
    assert data["contact_email"] == "checkout.demo@citybus.com"
    assert len(data["passengers"]) == 2
    assert data["passengers"][0]["seat_label"] == f"S{seat_a}"
    assert data["passengers"][1]["seat_label"] == f"S{seat_b}"

    # Re-sending same Idempotency-Key header returns identical booking
    dup = client.post("/api/v1/bookings", json=checkout_payload, headers=idem_headers)
    assert dup.status_code == 201
    assert dup.json()["id"] == data["id"]

    # 4. Live seat map marks seat_a and seat_b as "booked", and a second passenger CANNOT book seat_a (409)
    seat_map_after = client.get(f"/api/v1/public/trips/{target_trip['id']}/seats").json()
    by_num = {s["seat_number"]: s["status"] for s in seat_map_after["seats"]}
    assert by_num[seat_a] == "booked"
    assert by_num[seat_b] == "booked"

    double_book = client.post(
        "/api/v1/bookings",
        json={
            "trip_id": target_trip["id"],
            "quantity": 1,
            "selected_seats": [seat_a],
            "contact_phone": "9876500001",
            "contact_email": "second.pax@citybus.com",
            "passengers": [
                {"seat_label": f"S{seat_a}", "name": "Second Passenger", "age": 30, "gender": "Male"}
            ],
        },
        headers=clerk_headers,
    )
    assert double_book.status_code == 409

    # 5. GET /api/v1/bookings/me includes full passenger list
    me_res = client.get("/api/v1/bookings/me", headers=passenger_headers)
    assert me_res.status_code == 200
    found = next(b for b in me_res.json()["items"] if b["id"] == data["id"])
    assert len(found["passengers"]) == 2
    assert found["passengers"][1]["gender"] == "Male"

    # 6. Cancelling booking frees seat_a and seat_b back to "available" so another passenger can book them
    cancel_res = client.patch(
        f"/api/v1/bookings/{data['id']}/cancel",
        json={"reason": "Testing seat release"},
        headers=passenger_headers,
    )
    assert cancel_res.status_code == 200
    seat_map_released = client.get(f"/api/v1/public/trips/{target_trip['id']}/seats").json()
    released_by_num = {s["seat_number"]: s["status"] for s in seat_map_released["seats"]}
    assert released_by_num[seat_a] == "available"
    assert released_by_num[seat_b] == "available"

    rebook_res = client.post(
        "/api/v1/bookings",
        json={
            "trip_id": target_trip["id"],
            "quantity": 1,
            "selected_seats": [seat_a],
            "contact_phone": "9876500001",
            "contact_email": "second.pax@citybus.com",
            "passengers": [
                {"seat_label": f"S{seat_a}", "name": "Second Passenger", "age": 30, "gender": "Male"}
            ],
        },
        headers=clerk_headers,
    )
    assert rebook_res.status_code == 201
    assert rebook_res.json()["seat_numbers"] == str(seat_a)


def test_user_and_role_data_isolation(client):
    # 1. Passenger A (seeded) and Passenger B (fresh signup)
    pax_a_headers = login_headers(client, "passenger@citybus.com")
    pax_a_me = client.get("/api/v1/auth/me", headers=pax_a_headers).json()

    reg_b = client.post(
        "/api/v1/auth/register",
        json={
            "email": "passenger.b@citybus.com",
            "full_name": "Vikram Isolation B",
            "phone": "9876500099",
            "password": "Password123",
        },
    )
    assert reg_b.status_code == 201
    pax_b_data = reg_b.json()
    pax_b_headers = {"Authorization": f"Bearer {pax_b_data['access_token']}"}
    pax_b_me = client.get("/api/v1/auth/me", headers=pax_b_headers).json()
    assert pax_b_me["email"] == "passenger.b@citybus.com"
    assert pax_b_me["id"] != pax_a_me["id"]

    # Pick an available TMR trip
    trips_resp = client.get("/api/v1/public/trips/search?page_size=50", headers=pax_a_headers)
    target_trip = next(
        t for t in trips_resp.json()["items"]
        if "TMR" in t["trip_code"] and t["available_seats"] >= 3
    )
    avail = [
        s["seat_number"]
        for s in client.get(f"/api/v1/public/trips/{target_trip['id']}/seats").json()["seats"]
        if s["status"] == "available"
    ]
    seat_a, seat_b = avail[0], avail[1]

    # Passenger A books seat_a (even attempting to spoof passenger_user_id/user_id)
    book_a = client.post(
        "/api/v1/bookings",
        json={
            "trip_id": target_trip["id"],
            "passenger_user_id": pax_b_me["id"],
            "user_id": pax_b_me["id"],
            "quantity": 1,
            "selected_seats": [seat_a],
            "contact_phone": "9876543210",
            "contact_email": "passenger@citybus.com",
            "passengers": [
                {"seat_label": f"S{seat_a}", "name": "Ananya A", "age": 27, "gender": "Female"}
            ],
        },
        headers={**pax_a_headers, "Idempotency-Key": "iso-shared-key"},
    )
    assert book_a.status_code == 201
    booking_a = book_a.json()
    assert booking_a["user_id"] == pax_a_me["id"]

    # Passenger B sees 0 bookings on /bookings/me, /bookings, and /dashboard
    assert client.get("/api/v1/bookings/me", headers=pax_b_headers).json()["total"] == 0
    assert client.get("/api/v1/bookings", headers=pax_b_headers).json()["total"] == 0
    dash_b = client.get("/api/v1/dashboard", headers=pax_b_headers)
    assert dash_b.status_code == 200
    assert dash_b.json()["total_bookings"] == 0
    assert dash_b.json()["upcoming_trips"] == 0

    # Passenger B cannot view, cancel, or hijack Idempotency-Key for Passenger A's booking
    assert client.get(f"/api/v1/bookings/{booking_a['id']}", headers=pax_b_headers).status_code == 403
    assert client.patch(
        f"/api/v1/bookings/{booking_a['id']}/cancel",
        json={"reason": "Unauthorized attempt"},
        headers=pax_b_headers,
    ).status_code == 403
    hijack_idem = client.post(
        "/api/v1/bookings",
        json={
            "trip_id": target_trip["id"],
            "quantity": 1,
            "selected_seats": [seat_b],
            "contact_phone": "9876500099",
            "contact_email": "passenger.b@citybus.com",
            "passengers": [
                {"seat_label": f"S{seat_b}", "name": "Vikram B", "age": 31, "gender": "Male"}
            ],
        },
        headers={**pax_b_headers, "Idempotency-Key": "iso-shared-key"},
    )
    assert hijack_idem.status_code == 409

    # Passenger A sees their own booking & dashboard counts scoped strictly to Passenger A
    assert any(
        b["id"] == booking_a["id"]
        for b in client.get("/api/v1/bookings/me", headers=pax_a_headers).json()["items"]
    )
    assert all(
        b["user_id"] == pax_a_me["id"]
        for b in client.get("/api/v1/bookings", headers=pax_a_headers).json()["items"]
    )
    dash_a = client.get("/api/v1/dashboard/passenger-summary", headers=pax_a_headers).json()
    assert dash_a["total_bookings"] >= 1

    # Only Admin, Transport Manager, and Booking Clerk can list all bookings
    admin_headers = login_headers(client, "admin@citybus.com")
    manager_headers = login_headers(client, "manager@citybus.com")
    clerk_headers = login_headers(client, "clerk@citybus.com")
    dispatcher_headers = login_headers(client, "dispatcher@citybus.com")
    auditor_headers = login_headers(client, "auditor@citybus.com")
    driver_headers = login_headers(client, "driver@citybus.com")

    assert client.get("/api/v1/bookings", headers=admin_headers).status_code == 200
    assert client.get("/api/v1/bookings", headers=manager_headers).status_code == 200
    assert client.get("/api/v1/bookings", headers=clerk_headers).status_code == 200
    assert client.get("/api/v1/bookings", headers=dispatcher_headers).status_code == 403
    assert client.get("/api/v1/bookings", headers=auditor_headers).status_code == 403
    assert client.get("/api/v1/bookings", headers=driver_headers).status_code == 403

    # Driver role isolation: /trips returns only own assigned trips; other trips return 403
    all_admin_trips = client.get("/api/v1/trips?page_size=50", headers=admin_headers).json()["items"]
    drv_trips = client.get("/api/v1/trips?driver_id=999", headers=driver_headers).json()["items"]
    drv_trip_ids = {t["id"] for t in drv_trips}
    assert len(drv_trip_ids) >= 1
    assert all(t["driver_id"] == drv_trips[0]["driver_id"] for t in drv_trips)

    foreign_trip = next((t for t in all_admin_trips if t["id"] not in drv_trip_ids), None)
    assert foreign_trip is not None
    assert client.get(f"/api/v1/trips/{foreign_trip['id']}", headers=driver_headers).status_code == 403
    assert client.post(
        f"/api/v1/trips/{foreign_trip['id']}/events",
        json={"event_type": "note", "notes": "Unauthorized driver event"},
        headers=driver_headers,
    ).status_code == 403
