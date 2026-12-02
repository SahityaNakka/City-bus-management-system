# City Bus Management System (MetroTransit — Demo)

> **Training / Demo Notice:** This is a training/demo web application using fictional routes, fleet, driver, and passenger records. It does **not** connect to real GPS devices, payment gateways, or live transit operations.

A full-stack **City Bus Management System** built with **FastAPI**, **SQLAlchemy 2.0**, **Alembic**, and **React + Vite**.

---

## Tech Stack

- **Backend:** Python 3.11+, FastAPI, SQLAlchemy 2.0, Alembic, Pydantic v2, JWT (`python-jose`), bcrypt (`passlib`)
- **Database:** SQLite by default (`sqlite:///./city_bus.db`) and MySQL / PostgreSQL via `DATABASE_URL`
- **Frontend:** React 18, Vite 6, React Router 6, Axios, Lucide React
- **Testing:** Pytest + FastAPI `TestClient`

---

## Demo Accounts (All 7 Roles)

When `AUTO_SEED_DEMO_DATA=true` (enabled by default), the backend seeds the 7 roles, demo users, buses, drivers, stops, routes, fare rules, schedules, trips, and sample demo bookings on startup.

| Role | Email | Password |
| --- | --- | --- |
| Administrator | `admin@citybus.com` | `Demo@1234` |
| Transport Manager | `manager@citybus.com` | `Demo@1234` |
| Dispatcher | `dispatcher@citybus.com` | `Demo@1234` |
| Driver | `driver@citybus.com` | `Demo@1234` |
| Booking Clerk | `clerk@citybus.com` | `Demo@1234` |
| Passenger | `passenger@citybus.com` | `Demo@1234` |
| Auditor / Viewer | `auditor@citybus.com` | `Demo@1234` |

---

## Quick Start

### 1. Backend Setup

```bash
cd backend
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\python.exe -m ...
pip install -r requirements.txt
copy .env.example .env
alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

API documentation & health check:
- Swagger UI: `http://127.0.0.1:8000/docs`
- Health check: `http://127.0.0.1:8000/health`

Both `/api/v1/...` and `/api/...` route prefixes are supported.

### 2. Frontend Setup

```bash
cd frontend
copy .env.example .env
npm.cmd install
npm.cmd run dev
```

Open `http://localhost:5173` in your browser.

---

## Running Backend Tests

```bash
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```
