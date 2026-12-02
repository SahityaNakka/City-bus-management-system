from datetime import date, timedelta

from tests.conftest import login_headers


def test_distance_fare_quote_and_qr_ticket_verification(client):
    passenger_headers = login_headers(client, "passenger@citybus.com")
    clerk_headers = login_headers(client, "clerk@citybus.com")
    driver_headers = login_headers(client, "driver@citybus.com")
    admin_headers = login_headers(client, "admin@citybus.com")

    # Find a trip with ordered stops on its route
    trips = client.get("/api/v1/public/trips/search?page_size=30", headers=passenger_headers).json()["items"]
    trip = next(t for t in trips if "TMR" in t["trip_code"] and t["available_seats"] >= 2)
    route = client.get(f"/api/v1/routes/{trip['route_id']}", headers=passenger_headers).json()
    stops = sorted(route["stops"], key=lambda s: s["stop_order"])
    assert len(stops) >= 3

    first_stop = stops[0]["stop_id"]
    mid_stop = stops[len(stops) // 2]["stop_id"]
    last_stop = stops[-1]["stop_id"]

    # Invalid stop order (alighting <= boarding) rejects with 400
    bad_quote = client.get(
        f"/api/v1/public/trips/{trip['id']}/fare-quote",
        params={"boarding_stop_id": last_stop, "alighting_stop_id": first_stop},
    )
    assert bad_quote.status_code == 400

    # Segment quote should be <= full route quote
    full_quote = client.get(
        f"/api/v1/public/trips/{trip['id']}/fare-quote",
        params={"boarding_stop_id": first_stop, "alighting_stop_id": last_stop},
    )
    seg_quote = client.get(
        f"/api/v1/public/trips/{trip['id']}/fare-quote",
        params={"boarding_stop_id": first_stop, "alighting_stop_id": mid_stop},
    )
    assert full_quote.status_code == 200
    assert seg_quote.status_code == 200
    assert seg_quote.json()["unit_fare"] <= full_quote.json()["unit_fare"]
    assert seg_quote.json()["segment_distance_km"] > 0

    # Create booking using segment stops & verify QR payload + verification check-in
    seats = [
        s["seat_number"]
        for s in client.get(f"/api/v1/public/trips/{trip['id']}/seats").json()["seats"]
        if s["status"] == "available"
    ]
    booked = client.post(
        "/api/v1/bookings",
        json={
            "trip_id": trip["id"],
            "quantity": 1,
            "selected_seats": [seats[0]],
            "boarding_stop_id": first_stop,
            "alighting_stop_id": mid_stop,
            "contact_phone": "9876543210",
            "contact_email": "passenger@citybus.com",
            "passengers": [{"seat_label": f"S{seats[0]}", "name": "QR Rider", "age": 25, "gender": "Female"}],
        },
        headers=passenger_headers,
    )
    assert booked.status_code == 201
    b_data = booked.json()
    assert abs(b_data["total_fare"] - seg_quote.json()["unit_fare"]) < 0.01
    assert b_data["qr_payload"].startswith(f"CBMS|{b_data['booking_reference']}|")

    # Verify via QR payload as booking clerk & mark boarded
    verify_res = client.post(
        "/api/v1/bookings/verify-ticket",
        json={"ticket_code": b_data["qr_payload"], "mark_boarded": True},
        headers=clerk_headers,
    )
    assert verify_res.status_code == 200
    assert verify_res.json()["valid"] is True
    assert verify_res.json()["booking"]["boarded_at"] is not None

    # Driver attempting to verify ticket for a trip not assigned to them gets 403
    drv_trips = {t["id"] for t in client.get("/api/v1/trips?page_size=50", headers=driver_headers).json()["items"]}
    if trip["id"] not in drv_trips:
        drv_deny = client.post(
            "/api/v1/bookings/verify-ticket",
            json={"ticket_code": b_data["booking_reference"], "mark_boarded": False},
            headers=driver_headers,
        )
        assert drv_deny.status_code == 403

    # Passenger notification generated automatically on booking confirmation
    pax_notes = client.get("/api/v1/engagement/notifications", headers=passenger_headers)
    assert pax_notes.status_code == 200
    assert any(b_data["booking_reference"] in n["title"] for n in pax_notes.json()["items"])

    # Peak hours demand analytics populated in reports overview
    rep = client.get("/api/v1/reports/overview", headers=admin_headers).json()
    assert len(rep["peak_hours"]) >= 1
    assert "load_factor_percent" in rep["peak_hours"][0]


def test_fleet_ops_driver_duty_incidents_and_feedback(client):
    admin_headers = login_headers(client, "admin@citybus.com")
    dispatcher_headers = login_headers(client, "dispatcher@citybus.com")
    driver_headers = login_headers(client, "driver@citybus.com")
    pax_a_headers = login_headers(client, "passenger@citybus.com")

    # 1. Maintenance record lifecycle syncs bus.last_service_date on completion
    buses = client.get("/api/v1/buses", headers=admin_headers).json()["items"]
    target_bus = buses[0]
    maint = client.post(
        "/api/v1/fleet-ops/maintenance",
        json={
            "bus_id": target_bus["id"],
            "maintenance_type": "inspection",
            "description": "Pre-monsoon brake & door interlock check",
            "service_date": date.today().isoformat(),
            "next_due_date": (date.today() + timedelta(days=90)).isoformat(),
            "odometer_km": target_bus["mileage_km"] + 150,
            "cost": 3200.0,
            "status": "completed",
        },
        headers=dispatcher_headers,
    )
    assert maint.status_code == 201
    updated_bus = client.get(f"/api/v1/buses/{target_bus['id']}", headers=admin_headers).json()
    assert updated_bus["mileage_km"] == target_bus["mileage_km"] + 150

    # 2. Fuel / EV log creation & unit cost calculation
    fuel = client.post(
        "/api/v1/fleet-ops/fuel-logs",
        json={
            "bus_id": target_bus["id"],
            "fill_date": date.today().isoformat(),
            "liters_or_kwh": 100.0,
            "unit_type": "kwh",
            "total_cost": 900.0,
            "odometer_km": updated_bus["mileage_km"] + 25,
            "station_name": "Depot Charger 2",
        },
        headers=dispatcher_headers,
    )
    assert fuel.status_code == 201
    assert fuel.json()["cost_per_unit"] == 9.0

    # 3. Driver self duty check-in and check-out
    chk_in = client.post(
        "/api/v1/fleet-ops/attendance/check-in",
        json={"shift_name": "evening", "notes": "Starting evening express shift"},
        headers=driver_headers,
    )
    assert chk_in.status_code == 200
    assert chk_in.json()["status"] == "checked_in"
    chk_out = client.post(
        "/api/v1/fleet-ops/attendance/check-out",
        json={"shift_name": "evening", "notes": "Completed shift safely"},
        headers=driver_headers,
    )
    assert chk_out.status_code == 200
    assert chk_out.json()["status"] == "completed"

    # 4. Incident reporting (driver allowed on own trip; dispatcher resolves)
    drv_trips = client.get("/api/v1/trips", headers=driver_headers).json()["items"]
    inc = client.post(
        "/api/v1/engagement/incidents",
        json={
            "trip_id": drv_trips[0]["id"],
            "incident_type": "traffic_block",
            "severity": "high",
            "location_note": "Ameerpet X Road",
            "description": "Waterlogging slowing corridor by 10 minutes",
        },
        headers=driver_headers,
    )
    assert inc.status_code == 201
    resolved = client.patch(
        f"/api/v1/engagement/incidents/{inc.json()['id']}",
        json={"status": "resolved", "resolution_notes": "Traffic cleared by control team"},
        headers=dispatcher_headers,
    )
    assert resolved.status_code == 200
    assert resolved.json()["status"] == "resolved"

    # 5. Passenger feedback submission & admin response + isolation check
    reg_b = client.post(
        "/api/v1/auth/register",
        json={
            "email": "pax.feedback.b@citybus.com",
            "full_name": "Meera B",
            "phone": "9876540002",
            "password": "Password123",
        },
    ).json()
    pax_b_headers = {"Authorization": f"Bearer {reg_b['access_token']}"}

    fb = client.post(
        "/api/v1/engagement/feedback",
        json={"rating": 4, "category": "punctuality", "comment": "Smooth boarding and helpful driver."},
        headers=pax_a_headers,
    )
    assert fb.status_code == 201

    # Passenger B must not see Passenger A's feedback
    fb_b_list = client.get("/api/v1/engagement/feedback", headers=pax_b_headers).json()
    assert fb_b_list["total"] == 0

    replied = client.patch(
        f"/api/v1/engagement/feedback/{fb.json()['id']}/respond",
        json={"staff_response": "Appreciated! Passing kudos to our crew."},
        headers=admin_headers,
    )
    assert replied.status_code == 200
    assert replied.json()["status"] == "reviewed"


def test_dynamic_destination_jbs_to_tarnaka_booking_flow(client):
    passenger_headers = login_headers(client, "passenger@citybus.com")

    # 1. Searching intermediate stops: JBS -> Tarnaka finds HYD-25S (JBS -> Habsiguda -> Tarnaka -> Nacharam -> Uppal)
    forward_search = client.get(
        "/api/v1/public/trips/search",
        params={"origin": "JBS", "destination": "Tarnaka"},
        headers=passenger_headers,
    )
    assert forward_search.status_code == 200
    fwd_items = forward_search.json()["items"]
    assert any(t["route_code"] == "HYD-25S" for t in fwd_items)
    jbs_trip = next(t for t in fwd_items if "TMR" in t["trip_code"] and t["route_code"] == "HYD-25S")
    assert jbs_trip["bus_name"] is not None

    # Reverse stop order in search (Tarnaka -> JBS) returns 0 matches for HYD-25S
    reverse_search = client.get(
        "/api/v1/public/trips/search",
        params={"origin": "Tarnaka", "destination": "JBS"},
        headers=passenger_headers,
    )
    assert reverse_search.status_code == 200
    assert not any(t["route_code"] == "HYD-25S" for t in reverse_search.json()["items"])

    # Fetch ordered route stops dynamically
    route = client.get(f"/api/v1/routes/{jbs_trip['route_id']}", headers=passenger_headers).json()
    ordered = sorted(route["stops"], key=lambda s: s["stop_order"])
    jbs_stop = next(s for s in ordered if "JBS" in s["stop_name"])
    tarnaka_stop = next(s for s in ordered if "Tarnaka" in s["stop_name"])
    uppal_stop = next(s for s in ordered if "Uppal" in s["stop_name"])
    assert jbs_stop["stop_order"] < tarnaka_stop["stop_order"] < uppal_stop["stop_order"]

    # 2. Prevent selecting destination before boarding point (400 Bad Request)
    bad_order = client.get(
        f"/api/v1/public/trips/{jbs_trip['id']}/fare-quote",
        params={"boarding_stop_id": tarnaka_stop["stop_id"], "alighting_stop_id": jbs_stop["stop_id"]},
    )
    assert bad_order.status_code == 400

    # 3. Distance-based quote for JBS -> Tarnaka is strictly less than full JBS -> Uppal corridor
    full_q = client.get(
        f"/api/v1/public/trips/{jbs_trip['id']}/fare-quote",
        params={"boarding_stop_id": jbs_stop["stop_id"], "alighting_stop_id": uppal_stop["stop_id"]},
    ).json()
    seg_q = client.get(
        f"/api/v1/public/trips/{jbs_trip['id']}/fare-quote",
        params={"boarding_stop_id": jbs_stop["stop_id"], "alighting_stop_id": tarnaka_stop["stop_id"]},
    ).json()
    assert seg_q["bus_number"] == jbs_trip["bus_number"]
    assert seg_q["bus_name"] == jbs_trip["bus_name"]
    assert seg_q["boarding_stop_name"] == jbs_stop["stop_name"]
    assert seg_q["alighting_stop_name"] == tarnaka_stop["stop_name"]
    assert seg_q["boarding_time"] is not None
    assert seg_q["expected_arrival_time"] is not None
    assert seg_q["segment_distance_km"] < full_q["segment_distance_km"]
    assert seg_q["unit_fare"] < full_q["unit_fare"]

    # 4. Book JBS -> Tarnaka and verify exact segment fare, payment status & QR ticket persisted in DB
    avail = [
        s["seat_number"]
        for s in client.get(f"/api/v1/public/trips/{jbs_trip['id']}/seats").json()["seats"]
        if s["status"] == "available"
    ]
    res = client.post(
        "/api/v1/bookings",
        json={
            "trip_id": jbs_trip["id"],
            "quantity": 2,
            "selected_seats": avail[:2],
            "boarding_stop_id": jbs_stop["stop_id"],
            "alighting_stop_id": tarnaka_stop["stop_id"],
            "payment_method": "upi",
            "contact_phone": "9876543210",
            "contact_email": "passenger@citybus.com",
            "passengers": [
                {"seat_label": f"S{avail[0]}", "name": "Ravi Teja", "age": 27, "gender": "Male"},
                {"seat_label": f"S{avail[1]}", "name": "Sneha Rao", "age": 24, "gender": "Female"},
            ],
        },
        headers=passenger_headers,
    )
    assert res.status_code == 201, res.text
    ticket = res.json()
    assert ticket["boarding_stop_name"] == jbs_stop["stop_name"]
    assert ticket["alighting_stop_name"] == tarnaka_stop["stop_name"]
    assert ticket["travel_distance_km"] == seg_q["segment_distance_km"]
    assert abs(ticket["total_fare"] - round(seg_q["unit_fare"] * 2, 2)) < 0.01
    assert ticket["payment_status"] == "demo_paid"
    assert ticket["payment_method"] == "upi"
    assert ticket["payment_reference"].startswith("PAY-")
    assert ticket["qr_payload"].startswith(f"CBMS|{ticket['booking_reference']}|")
    assert ticket["boarding_time"] is not None
    assert ticket["expected_arrival_time"] is not None

