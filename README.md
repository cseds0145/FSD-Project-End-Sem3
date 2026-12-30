# Anti To-Do List — Full-Stack Web Application & REST API

A full-stack **Anti To-Do List** application (**FSD End-Sem 3 Project**) built with **Node.js, Express, MongoDB/Mongoose, JWT Authentication, Chart.js, Three.js, and Swagger (OpenAPI)**.

It combines traditional task management with anti-habit tracking, timeline reviews, live analytics, and an interactive 3D anti-gravity visualization served directly from the Express backend.

---

## Table of Contents

- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [Environment Variables](#environment-variables)
- [Getting Started](#getting-started)
- [Docker Setup](#docker-setup)
- [API Reference](#api-reference)
- [Testing & Linting](#testing--linting)
- [Deployment (Render + MongoDB Atlas)](#deployment-render--mongodb-atlas)
- [4-Minute Demo Walkthrough](#4-minute-demo-walkthrough)
- [Viva Questions & Answers](#viva-questions--answers)
- [Author & License](#author--license)

---

## Features

### 1. Authentication & Role-Based Access Control (RBAC)
- **Register & Login** via `/api/auth/register` and `/api/auth/login` using `bcryptjs` password hashing and `7d` JWT Bearer tokens.
- **Per-User Data Isolation**: Every task is scoped to `req.user.id`; users can only view, edit, or delete their own tasks.
- **Explicit Admin Promotion**: Newly registered users always receive `role: "user"`. Admin accounts are promoted explicitly via `npm run make-admin -- <email>` and unlock `/api/admin/users` and `/api/admin/tasks`.

### 2. Task Management & Workflow
- **Full CRUD**: Create, list, inspect, update (`PUT` / `PATCH`), soft-delete (`deletedAt`), and undo/restore (`POST /api/tasks/:id/restore`).
- **Controlled Status Transitions** (`ALLOWED_TRANSITIONS` in `src/models/Task.js`):
  - `pending` → `in-progress`
  - `in-progress` → `completed` | `pending`
  - `completed` → `pending` (automatically sets or clears `completedAt`)
- **Subtasks & Bulk Operations**: Add, toggle, or remove subtasks (`PATCH /api/tasks/:id/subtasks`), and perform bulk `complete`, `delete`, or `priority` updates (`PATCH /api/tasks/bulk`).
- **Filtering, Search, Sorting & Pagination**: Query by `status`, `priority`, `category`, `type`, case-insensitive `search` (with ReDoS-safe regex escaping), `sort` (`newest`, `oldest`, `due`, `priority`, `title`), `page`, and `limit`.

### 3. Avoid Habits & Streak Tracking
- Create `type: "avoid"` habits (e.g., *"Do not check phone in class"*, *"No late-night doomscrolling"*).
- Daily check-ins via `POST /api/tasks/:id/checkin` with `resisted` or `slipped`.
- Tracks `streak.current`, `streak.best`, `streak.lastCheckIn`, and `streak.history` (14-day history strip in the UI).

### 4. Multi-View Frontend (`/login` & `/app`)
- **Views**: List, Grid, Kanban Board, **3D Anti-Gravity View** (Three.js), **Avoid Habits**, **Done Timeline** (weekly summary), and **Dashboard** (Chart.js).
- **3D Anti-Gravity Scene** (`public/scene3d.js`): Completed tasks float upward, in-progress tasks hover mid-air, pending tasks rest low, overdue tasks tint coral `#FF634A`, and avoid habits render as vertical streak towers.
- **Built-in Developer Tools**: Light/Dark theme toggle, keyboard shortcuts (`N` for new task, `/` for search), built-in **API Console**, and Swagger UI at `/api-docs`.
- **Data Export**: Download tasks as **CSV** or **JSON** via `/api/export?format=csv|json`.

### 5. Security Hardening
- `helmet` security headers and `.env`-configurable `CORS_ORIGIN`.
- `express-rate-limit` on `/api` (200 req / 15 min) and stricter throttling on `/api/auth` (30 req / 15 min).
- Custom `sanitizeMongo` middleware stripping `$`-prefixed operators and dotted keys from `req.body` and `req.query` to prevent NoSQL injection.
- `escapeRegex()` for safe search queries and XSS-safe DOM rendering using `textContent` instead of `innerHTML`.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Runtime & Framework** | Node.js (20 LTS), Express `^4.21.0` |
| **Database & ODM** | MongoDB, Mongoose `^8.7.0` |
| **Auth & Security** | `jsonwebtoken`, `bcryptjs`, `helmet`, `cors`, `express-rate-limit`, custom `sanitizeMongo` |
| **Frontend** | HTML5, CSS3, Vanilla ES Modules, Three.js `^0.188.0`, Chart.js `^4.6.4` |
| **API Docs & Testing** | `swagger-ui-express` (OpenAPI), Jest `^29.7.0`, Supertest `^7.0.0`, Postman Collection |
| **Dev & Deployment** | ESLint `^10.17.0`, Nodemon, Docker & Docker Compose |

---

## Architecture

```mermaid
flowchart LR
  Browser["Browser (/login, /app, /api-docs)"] --> Express["Express App (Helmet, CORS, Rate Limit, Sanitize)"]
  Express --> Auth["/api/auth (JWT + bcryptjs)"]
  Express --> Tasks["/api/tasks (CRUD, Status, Subtasks, Bulk, Check-in, Restore)"]
  Express --> Stats["/api/stats & /api/export"]
  Express --> Admin["/api/admin (RBAC: admin)"]
  Auth --> Mongo[(MongoDB / Mongoose)]
  Tasks --> Mongo
  Stats --> Mongo
  Admin --> Mongo
```

---

## Project Structure

```text
anti-todo-api/
├── public/                                 # Frontend static assets served at /app & /login
│   ├── app.js                              # Main SPA logic, views, API client & Chart.js dashboard
│   ├── index.html                          # Main app shell (Tasks, Avoid habits, Timeline, Dashboard)
│   ├── login.html                          # Login / Register page
│   ├── scene3d.js                          # Three.js 3D Anti-Gravity task & streak visualization
│   └── style.css                           # Responsive themeable styles (light/dark + reduced motion)
├── src/                                    # Backend Express API
│   ├── controllers/
│   │   ├── adminController.js              # Admin list users & list all tasks handlers
│   │   ├── authController.js               # Register, login, and current user (/me)
│   │   ├── statsController.js              # Aggregated metrics (/api/stats) & CSV/JSON export
│   │   └── taskController.js               # Task CRUD, status workflow, subtasks, bulk, check-in
│   ├── middleware/
│   │   ├── auth.js                         # JWT protect & requireAdmin middleware
│   │   ├── errorHandler.js                 # 404 handler & central JSON error formatter
│   │   └── sanitize.js                     # NoSQL operator ($) & dotted-key sanitizer
│   ├── models/
│   │   ├── Task.js                         # Task & Subtask/CheckIn schemas + ALLOWED_TRANSITIONS
│   │   └── User.js                         # User schema (username, unique email, passwordHash, role)
│   ├── routes/
│   │   ├── adminRoutes.js                  # /api/admin/*
│   │   ├── authRoutes.js                   # /api/auth/*
│   │   ├── statsRoutes.js                  # /api/stats & /api/export
│   │   └── taskRoutes.js                   # /api/tasks/*
│   ├── app.js                              # Express app setup, security middleware, static & API mounts
│   ├── openapi.json                        # OpenAPI 3 specification for Swagger UI
│   └── server.js                           # MongoDB connection & HTTP server bootstrap
├── scripts/
│   ├── makeAdmin.js                        # Promote an existing user to admin by email
│   └── seed.js                             # Seed demo user (demo@example.com) + 25 sample tasks
├── tests/
│   ├── auth.test.js                        # Auth, per-user isolation, and RBAC tests
│   └── tasks.test.js                       # Task CRUD, workflow, streak, stats & security tests
├── postman/
│   └── anti-todo-api.postman_collection.json
├── .env.example                            # Sample environment configuration
├── .gitignore
├── Dockerfile
├── docker-compose.yml
├── eslint.config.mjs
├── package.json
└── README.md
```

---

## Environment Variables

Copy `.env.example` to `.env` and configure values for your environment:

| Variable | Default | Description |
|---|---|---|
| `PORT` | `5000` | Port the Express server listens on |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/anti_todo` | MongoDB local or Atlas connection string |
| `JWT_SECRET` | *(required in prod)* | Secret key used to sign and verify JWTs |
| `CORS_ORIGIN` | `http://localhost:5000` | Allowed origin(s), comma-separated or `*` |
| `NODE_ENV` | `development` | `development`, `production`, or `test` |

---

## Getting Started

### Prerequisites
- **Node.js** (v18+ or v20 LTS)
- **MongoDB Community Server** (running locally on `27017`) or a **MongoDB Atlas** URI

### Installation & Local Run

1. **Clone the repository**
   ```bash
   git clone https://github.com/cseds0145/FSD-Project-End-Sem3.git
   cd FSD-Project-End-Sem3
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Configure environment variables**
   ```bash
   # Windows PowerShell
   copy .env.example .env

   # macOS / Linux
   cp .env.example .env
   ```

4. **Seed demo data** *(optional — creates `demo@example.com` / `Demo@1234` with 25 tasks & avoid habits)*
   ```bash
   npm run seed
   ```

5. **Start the server**
   ```bash
   npm start
   # or for hot-reload during development:
   npm run dev
   ```

6. **Open in browser**
   - **Login Page**: [http://localhost:5000/login](http://localhost:5000/login)
   - **Main App**: [http://localhost:5000/app](http://localhost:5000/app)
   - **Swagger API Docs**: [http://localhost:5000/api-docs](http://localhost:5000/api-docs)

### Available NPM Scripts

| Script | Command | Description |
|---|---|---|
| `npm start` | `node src/server.js` | Start production server |
| `npm run dev` | `nodemon src/server.js` | Start dev server with auto-reload |
| `npm test` | `jest --verbose` | Run Jest + Supertest suite (in-memory stubs, no DB needed) |
| `npm run test:coverage` | `jest --coverage` | Run tests with coverage report |
| `npm run lint` | `eslint src tests scripts public/app.js public/scene3d.js` | Lint backend, tests, scripts, and frontend JS |
| `npm run seed` | `node scripts/seed.js` | Populate MongoDB with demo account & sample tasks |
| `npm run make-admin -- <email>` | `node scripts/makeAdmin.js <email>` | Promote an existing user to `admin` role |

---

## Docker Setup

Run both the Express app and MongoDB 7 using Docker Compose:

```bash
docker compose up --build
```

- App will be served on `http://localhost:5000`
- MongoDB will be exposed on `localhost:27017` with persistent `mongo_data` volume.

---

## API Reference

### Web & Health Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/` | Public | API health check (`200`) |
| `GET` | `/login` | Public | Serves login/registration page |
| `GET` | `/app` | Public | Serves main SPA frontend |
| `GET` | `/api-docs` | Public | Interactive Swagger UI with Bearer auth |

### Authentication (`/api/auth`)

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `POST` | `/api/auth/register` | Public | Register a new user (`role: "user"`) → `201` + JWT |
| `POST` | `/api/auth/login` | Public | Authenticate user → `200` + JWT (`7d`) |
| `GET` | `/api/auth/me` | Bearer | Get current logged-in user profile |

### Tasks (`/api/tasks`)

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `POST` | `/api/tasks` | Bearer | Create a `todo` or `avoid` task → `201` |
| `GET` | `/api/tasks` | Bearer | List tasks (`?status=`, `?priority=`, `?category=`, `?type=`, `?search=`, `?sort=`, `?page=`, `?limit=`) |
| `GET` | `/api/tasks/:id` | Bearer | Fetch a single task by ID |
| `PUT` / `PATCH` | `/api/tasks/:id` | Bearer | Update task fields |
| `DELETE` | `/api/tasks/:id` | Bearer | Soft-delete task (sets `deletedAt`) |
| `POST` | `/api/tasks/:id/restore` | Bearer | Restore a soft-deleted task |
| `PATCH` | `/api/tasks/:id/status` | Bearer | Transition status (`pending` → `in-progress` → `completed` / reopen) |
| `PATCH` | `/api/tasks/:id/subtasks` | Bearer | Add, toggle, or remove subtasks |
| `PATCH` | `/api/tasks/bulk` | Bearer | Bulk `complete`, `delete`, or `priority` update |
| `POST` | `/api/tasks/:id/checkin` | Bearer | Daily `resisted` or `slipped` check-in for `avoid` tasks |

### Analytics, Export & Admin

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/stats` | Bearer | Completion rate, overdue count, best streak, 7d & 30d series |
| `GET` | `/api/export?format=csv\|json` | Bearer | Download user tasks as CSV or JSON |
| `GET` | `/api/admin/users` | Admin | List all registered users (password hashes excluded) |
| `GET` | `/api/admin/tasks` | Admin | List all tasks across all users |

### Response Contract
- **Success**: `{ "success": true, "data": ..., "count": ..., "total": ..., "page": ..., "pages": ... }`
- **Error**: `{ "success": false, "error": "Error message", "details": ["..."] }`

A ready-to-import Postman collection is also available at `postman/anti-todo-api.postman_collection.json`.

---

## Testing & Linting

The automated test suite (`tests/auth.test.js` and `tests/tasks.test.js`) stubs Mongoose persistence with an in-memory array while exercising real Express middleware, routes, controllers, JWT verification, and Mongoose schema validation—so tests run with zero external database setup:

```bash
npm test
npm run lint
```

Latest verified run:
- **Tests**: `2 passed, 2 total` suites (`23 passed, 23 total` tests)
- **Lint**: `0 errors`

---

## Deployment (Render + MongoDB Atlas)

1. Create a cluster on **MongoDB Atlas** and copy the connection URI.
2. Create a **Web Service** on **Render** pointing to this repository:
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
3. Set the following Environment Variables in Render:
   - `PORT=5000`
   - `MONGO_URI=<your-atlas-connection-string>`
   - `JWT_SECRET=<long-random-secret>`
   - `CORS_ORIGIN=https://<your-render-app>.onrender.com`
   - `NODE_ENV=production`

---

## 4-Minute Demo Walkthrough

1. **0:00–0:45 (Login & Security):** Open `/login`, demonstrate Register/Login toggle, and log in with `demo@example.com` / `Demo@1234`.
2. **0:45–1:45 (Tasks, Subtasks & Undo):** Create a task, edit it, toggle a subtask inside the detail dialog, soft-delete a task and click **Undo** on the toast, and run a bulk action.
3. **1:45–2:30 (Avoid Habits & Timeline):** Open the **Avoid habits** tab, click **Resisted** to inspect the 14-day history strip, then view the **Timeline** tab for the weekly summary.
4. **2:30–3:15 (Dashboard & Export):** Switch to **Dashboard** to view live Chart.js visualizations and click **Export CSV**.
5. **3:15–4:00 (3D View & Swagger):** Toggle **3D** in Tasks (orbit camera, hover tooltip, double-click to complete a task), then open `/api-docs` and execute an endpoint with Bearer authentication.

---

## Viva Questions & Answers

1. **Why Node.js + Express?** Non-blocking event loop for I/O-heavy REST APIs and clean middleware chaining.
2. **Why Mongoose?** Enforces schema validation, casting, defaults, and timestamps on top of MongoDB.
3. **How is password security handled?** `bcryptjs` hashes passwords with a salt; plain passwords are never stored.
4. **How does JWT authentication work?** `POST /api/auth/login` signs a 7-day JWT; `protect` middleware verifies `Authorization: Bearer <token>`.
5. **How do you ensure users only see their own tasks?** Every task has a `user` ObjectId; all queries filter by `{ user: req.user.id }`.
6. **Why doesn't the first user become admin automatically?** Prevents privilege escalation; admins are promoted explicitly via `npm run make-admin -- email`.
7. **How does soft delete + undo work?** `DELETE` sets `deletedAt = new Date()` instead of removing the document; `POST /restore` sets `deletedAt = null`.
8. **How are status transitions enforced?** `ALLOWED_TRANSITIONS` in `Task.js` maps each status to valid next statuses and blocks invalid jumps with `400`.
9. **How does `completedAt` stay accurate?** Set when `status` becomes `completed` and cleared (`null`) when reopened.
10. **How does the avoid-habit streak work?** `POST /checkin` allows 1 check-in/day; `resisted` increments `current` only if `lastCheckIn` was yesterday, otherwise resets to `1`; `slipped` resets to `0`.
11. **How do you prevent NoSQL injection?** Custom `sanitizeMongo` middleware strips keys starting with `$` or containing `.` from `req.body` and `req.query`.
12. **How do you prevent ReDoS in search?** `escapeRegex()` escapes special regex characters before building `new RegExp(..., 'i')`.
13. **How do you prevent XSS in the frontend?** All user-provided text is rendered with `textContent`, never `innerHTML`.
14. **Why `express-rate-limit` and `helmet`?** `helmet` sets secure HTTP headers; `express-rate-limit` throttles brute-force requests (stricter on `/api/auth`).
15. **How does pagination work?** `GET /api/tasks?page=&limit=` slices results and returns `count`, `total`, `page`, `pages`.
16. **Why Three.js offline?** Served from `node_modules/three` via `/vendor/three` + `<script type="importmap">` so no CDN is needed.
17. **How is the 3D view kept performant?** Caps at 150 objects, limits `pixelRatio` to 2, pauses when tab/view is hidden, disposes geometries/materials, and falls back to List if WebGL is missing.
18. **How is `prefers-reduced-motion` respected?** CSS disables transitions/animations and the 3D scene skips idle oscillation.
19. **How do tests run without MongoDB?** `tests/tasks.test.js` and `tests/auth.test.js` stub Mongoose methods with an in-memory array while exercising real Express routes and Mongoose validation.
20. **What is the API response contract?** Every endpoint returns `{ success: true, ... }` or `{ success: false, error, details? }`.

---

## Author & License

- **Author**: Ansh Prajapati (`cseds0145`)
- **License**: ISC
