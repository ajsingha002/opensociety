# OpenSociety (Eastern Groves)

**OpenSociety** is a mobile-first residential housing society amenity booking and management platform (branded **Eastern Groves** in the UI). It handles resident onboarding with admin approval, fair flat-based facility booking with automatic waitlist promotion, two-tier administrative role controls, no-show attendance enforcement, and automated transactional email notifications.

---

## Table of Contents

1. [Architecture & Tech Stack](#architecture--tech-stack)
2. [Features & Business Rules](#features--business-rules)
3. [Role-Based Access Control (RBAC)](#role-based-access-control-rbac)
4. [Repository Structure](#repository-structure)
5. [Environment Variables Reference](#environment-variables-reference)
6. [Local Development Setup](#local-development-setup)
7. [Deployment Guide 1: Without Docker (Ubuntu / Linux Bare-Metal)](#deployment-guide-1-without-docker-ubuntu--linux-bare-metal)
8. [Deployment Guide 2: With Docker & Docker Compose (CLI)](#deployment-guide-2-with-docker--docker-compose-cli)
9. [Deployment Guide 3: Portainer (GUI Stack Deployment)](#deployment-guide-3-portainer-gui-stack-deployment)
10. [First-Time Initialization, Seeding & Admin Promotion](#first-time-initialization-seeding--admin-promotion)
11. [API Reference](#api-reference)
12. [Backups, Upgrades & Troubleshooting](#backups-upgrades--troubleshooting)

---

## Architecture & Tech Stack

```text
Mobile / Desktop Browser
        │
        ▼
┌──────────────────────────────────────────┐
│  Nginx (Frontend SPA + Reverse Proxy)    │
│   • /        → Angular 21 Static Bundle  │
│   • /api/*   → Proxies to backend:3000/* │
└───────────────────┬──────────────────────┘
                    │ HTTP (internal network)
                    ▼
┌──────────────────────────────────────────┐
│  NestJS 11 REST API (Node.js 22)         │
│   • Passport JWT + Live-DB RolesGuard    │
│   • Prisma 7 (@prisma/adapter-pg)        │
│   • Nodemailer SMTP / Dev JSON Transport │
└─────────┬──────────────────────┬─────────┘
          │                      │
          ▼                      ▼
┌──────────────────┐   ┌───────────────────┐
│  PostgreSQL 16   │   │  SMTP Mail Server │
│  (pgdata volume) │   │ (Gmail/SES/Brevo) │
└──────────────────┘   └───────────────────┘
```

| Layer | Technology |
|---|---|
| **Backend API** | NestJS 11, TypeScript, Passport JWT, `bcryptjs`, `class-validator`, `nodemailer` |
| **ORM & Database** | Prisma 7 (`@prisma/adapter-pg` + `pg`), PostgreSQL 16 |
| **Frontend SPA** | Angular 21 (standalone components, Signals, `OnPush`, native control flow), Tailwind CSS v4, `jwt-decode` |
| **Testing** | Backend: Jest (36 tests / 12 suites) · Frontend: Vitest (11 tests / 11 files) |
| **Containerization** | Multi-stage Node 22 Alpine + Nginx 1.27 Alpine + PostgreSQL 16 Alpine |

---

## Features & Business Rules

### Resident Experience (Mobile-First)
- **Self-Registration with Admin Approval:** Residents sign up with personal details, Wing (`A`–`F`), Flat Number, Residence Status (`RESIDING_OWNER` / `TENANT`), email, and 10-digit phone number. Accounts start as `PENDING_APPROVAL` and cannot sign in until an admin approves them.
- **Email-Based Password Recovery:** Secure `/forgot-password` and `/reset-password` flows using cryptographically random 32-byte tokens stored as SHA-256 hashes (single-use, 30-minute expiry, anti-enumeration responses).
- **Mobile-First Navigation:** Sticky top bar + interactive Profile sheet (`Wing · Flat`, role badge, active suspension status, Sign Out) and a fixed safe-area bottom tab bar on mobile (`Amenities`, `Bookings`, and conditional `Admin`).
- **Amenities Directory:** Lists all facilities with location, operating hours, slot duration, slot capacity, booking window rules, and an active suspension warning banner if applicable.
- **Smart Slot Booking:**
  - Horizontal 7-day quick date strip plus native date picker using local calendar dates (no UTC midnight date shifting).
  - Visual distinction between **Available** (with remaining capacity when `capacity > 1`), **Full / Waitlist**, **Maintenance Blocked** (non-clickable with reason), and **Your Slot** (`Booked` / `Waitlisted`).
  - Bottom-sheet confirmation dialogs on mobile (centered modals on desktop) with `Escape`/backdrop close.
- **My Bookings:** Segmented `Upcoming` and `History` (past, cancelled, no-show) tabs, waitlist-promotion indicator, no-show audit trail, and an in-app cancellation bottom sheet that warns upfront if cancelling inside the penalty window (or confirms penalty waiver for promoted slots).

### Booking Engine Rules & Reliability
- **Society Timezone Consistency:** All day/week/month boundaries, opening windows, weekend detection, and email timestamps use `SOCIETY_TIMEZONE` (default `Asia/Kolkata`).
- **Concurrency Safety:** Booking creation, cancellation, and no-show transitions run inside PostgreSQL transactions guarded by `pg_advisory_xact_lock` per `(amenityId, date)` to prevent double-booking race conditions.
- **Wing + Flat Scoped Quotas:** Flat booking limits (`DAY`, `WEEK`, `MONTH`) are enforced per `(wing, flatNumber)`, so Wing `A-402` and Wing `B-402` never collide.
- **Capacity-Aware Waitlisting:** Bookings confirm immediately while overlapping confirmed bookings are below `amenity.capacity`; additional requests join the FIFO `PENDING` waitlist.
- **Maintenance Blockages:** Supports **daily recurring** (`dayOfWeek = null, specificDate = null`), **weekly recurring** (`dayOfWeek` 0–6), and **specific-date** blockages with full interval-overlap detection.
- **Daily Guardrails:** Max 1 `CONFIRMED` booking per resident per amenity per day; max 4 active (`CONFIRMED` + `PENDING`) requests per resident per amenity per day; past slots and outside-operational-hour slots are rejected.
- **Waitlist Auto-Promotion:** When a `CONFIRMED` booking is cancelled, the earliest eligible `PENDING` resident (active account, not suspended, no confirmed slot that day, within flat quotas) is automatically promoted to `CONFIRMED` (`wasPromoted = true`), their other same-day pending requests for that amenity are cleaned up, and they receive a confirmation email.
- **Penalties & Waivers:**
  - Late cancellations (within `penaltyHours` before start) and confirmed No-Shows apply `penaltyDays` (Mon–Fri) or `weekendPenaltyDays` (Sat–Sun) to `blockedUntil` (preserving any existing longer suspension).
  - **Waitlist-promoted bookings (`wasPromoted = true`) are exempt** from both late-cancellation and no-show penalties.

### Admin Console & No-Show Attendance
- **10-Minute to 24-Hour No-Show Window:** Admins can mark a `CONFIRMED` booking as `NO_SHOW` starting **10 minutes after commencement** and up to **24 hours after commencement**. The Admin Bookings screen runs a live 30-second ticker that unlocks the `"Mark No-Show"` button automatically at the 10-minute mark.
- **Slot Behavior on No-Show:** Marking `NO_SHOW` transitions status to `NO_SHOW`, records `markedAsNoShowBy` and `noShowMarkedAt`, applies the default penalty (unless `wasPromoted = true`), and **leaves the slot unblocked** without auto-promoting waitlisted residents mid-slot.
- **Resident Lifecycle Management:** Searchable resident directory with live Pending Approval callout, status/role filters, Approve/Reject/Activate/Deactivate controls (with optional reason sent via email), and a full Resident Details drawer (personal info, DOB, clickable `tel:`/`mailto:`, booking & no-show stats, and recent bookings). Deactivating a user immediately revokes active JWT sessions on their next API call.
- **Super Admin Amenity Builder:** Create, edit, and remove amenities (with 409 conflict safeguard if upcoming bookings exist unless force-deleted) and configure slot duration, operating hours (`operationalStart`–`operationalEnd`), booking window, cancellation/no-show penalties, flat quotas, and maintenance blockages right from the UI.

### Transactional Email Notifications
Non-blocking HTML + plain-text emails are dispatched after database commits for:
1. **Booking Confirmed** (with date/time, location, and cancellation policy)
2. **Added to Waitlist** (explaining FIFO auto-confirmation and penalty exemption)
3. **Waitlist Auto-Confirmed on Cancellation** (notifying the promoted resident immediately)
4. **Booking Cancelled**
5. **Registration Received (Pending Approval)**
6. **Account Approved / Activated**, **Rejected**, or **Deactivated** (including optional admin note)
7. **Password Reset Link** (30-minute single-use URL) & **Password Changed Security Notice**

---

## Role-Based Access Control (RBAC)

Every admin route enforces `JwtAuthGuard` + live PostgreSQL `RolesGuard` (role changes and account deactivations take effect immediately without waiting for JWT expiry):

| Capability | `RESIDENT` | `BOOKING_ADMIN` | `SUPER_ADMIN` |
|---|:---:|:---:|:---:|
| Browse amenities, book/waitlist slots, cancel own bookings | Yes | Yes | Yes |
| View all daily bookings & filter/search (`/admin/bookings`) | No | Yes | Yes |
| Mark `NO_SHOW` (10 min – 24h after start) & admin-cancel slots | No | Yes | Yes |
| Search resident directory & view full profile details (`/admin/users`) | No | Yes | Yes |
| Approve / Reject / Activate / Deactivate `RESIDENT` accounts | No | Yes | Yes |
| Activate / Deactivate admin accounts (except self / last Super Admin) | No | No | Yes |
| Assign roles (`RESIDENT` / `BOOKING_ADMIN` / `SUPER_ADMIN`) & lift bans | No | No | Yes |
| Add, edit, remove amenities & configure hours, quotas, penalties, blockages | No | No | Yes |

---

## Repository Structure

```text
opensociety/
├── docker-compose.yml              # 3-container production stack (db, backend, frontend)
├── .env.docker.example             # Template env file for Docker Compose & Portainer
├── backend/
│   ├── Dockerfile                  # Multi-stage Node 22 build + auto Prisma migrate on start
│   ├── .env.example                # Backend local/bare-metal env template
│   ├── prisma/
│   │   ├── schema.prisma           # PostgreSQL models, enums, relations & indexes
│   │   └── migrations/             # Versioned SQL migrations
│   └── src/
│       ├── auth/                   # JWT strategy (live active check), RolesGuard, @Roles
│       ├── amenities/              # Booking engine, No-Show, Admin CRUD & DTOs
│       ├── common/                 # Society-timezone date/window utilities
│       ├── mail/                   # Nodemailer SMTP service & HTML/text templates
│       ├── prisma/                 # PrismaService (@prisma/adapter-pg) & seed.ts
│       └── users/                  # Signup, login, /me, forgot/reset password
└── frontend/
    ├── Dockerfile                  # Multi-stage Angular 21 build + Nginx 1.27 Alpine
    ├── nginx.conf                  # SPA routing + /api/* reverse proxy to backend:3000
    └── src/app/
        ├── admin/                  # AdminShell, Bookings/No-Show, Amenities CRUD, Users
        ├── amenities/              # AmenityList, BookingForm, MyBookings
        ├── components/             # Login, Register, ForgotPassword, ResetPassword, Navbar
        ├── core/                   # Models & API route constants
        └── services/               # AuthService, authGuard, adminGuard, authInterceptor
```

---

## Environment Variables Reference

### Backend Variables (`backend/.env` or Docker/Portainer Environment)

| Variable | Required | Default | Description |
|---|---|---|---|
| `DATABASE_URL` | **Yes** | — | PostgreSQL connection URL (`postgresql://user:pass@host:5432/opensociety?schema=public`) |
| `JWT_SECRET` | **Yes (prod)** | dev fallback | Random secret for signing JWTs. Generate with `openssl rand -hex 32`. Fails fast in production if unset. |
| `NODE_ENV` | Recommended | `development` | Set to `production` for deployed environments. |
| `PORT` | No | `3000` | Port NestJS listens on. |
| `CORS_ORIGIN` | **Yes (prod)** | `http://localhost:4200` | Comma-separated allowed browser origins (e.g. `https://society.example.com`). In non-prod, localhost and RFC1918 LAN `:4200` origins are also allowed. |
| `FRONTEND_URL` | **Yes (prod)** | `http://localhost:4200` | Base URL embedded in password-reset and account-approval email links (no trailing slash). |
| `SOCIETY_TIMEZONE` | No | `Asia/Kolkata` | IANA timezone for booking windows, quotas, weekend penalties, and formatted emails. |
| `SMTP_HOST` | Optional | *(empty)* | SMTP server hostname (e.g. `smtp.gmail.com`, `smtp-relay.brevo.com`, `email-smtp.ap-south-1.amazonaws.com`). If empty, emails are logged to stdout/container logs instead of crashing. |
| `SMTP_PORT` | No | `587` | SMTP port (`587` for STARTTLS, `465` for implicit TLS). |
| `SMTP_SECURE` | No | `false` | Set `true` only when using port `465` (implicit TLS); keep `false` for port `587` (STARTTLS). |
| `SMTP_USER` | If SMTP | — | SMTP username / email address. |
| `SMTP_PASS` | If SMTP | — | SMTP password or Gmail 16-character App Password. |
| `MAIL_FROM` | No | `Eastern Groves <no-reply@easterngroves.local>` | Sender header for outgoing emails. |

### Additional Docker / Portainer Stack Variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `APP_PORT` | No | `8080` | Host port mapped to the Nginx frontend container (`80`). |
| `POSTGRES_USER` | No | `opensociety` | PostgreSQL username created by the `db` container. |
| `POSTGRES_PASSWORD` | **Yes** | — | PostgreSQL password. Avoid URL-reserved characters (`@`, `:`, `/`, `?`, `#`) since it is interpolated into `DATABASE_URL`. |
| `POSTGRES_DB` | No | `opensociety` | PostgreSQL database name. |

> **Gmail SMTP Tip:** Enable 2-Step Verification on your Google account, create an **App Password** under Google Account → Security → App Passwords, and set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `SMTP_USER=you@gmail.com`, `SMTP_PASS=<16-char-app-password>`.

---

## Local Development Setup

### Prerequisites
- **Node.js 22+** (or 24+) and **npm 10+**
- **PostgreSQL 16+** running locally

### Steps

```bash
# 1. Clone the repository
git clone https://github.com/ajsingha002/opensociety.git
cd opensociety

# 2. Configure Backend
cd backend
cp .env.example .env
# Edit .env with your local DATABASE_URL and JWT_SECRET

npm install
npx prisma generate
npx prisma migrate deploy

# Optional: Seed sample amenities and test accounts
npx ts-node src/prisma/seed.ts

# Start NestJS API in watch mode (http://localhost:3000)
npm run start:dev
```

In a second terminal:

```bash
# 3. Configure & Start Frontend
cd opensociety/frontend
npm install

# Start Angular dev server (http://localhost:4200)
# To test from a phone on the same Wi-Fi, pass --host 0.0.0.0:
npx ng serve --host 0.0.0.0 --port 4200
```

> **Mobile LAN testing:** `frontend/src/environments/environment.development.ts` automatically resolves `http://${window.location.hostname}:3000`, and `backend/src/main.ts` permits local LAN origins in non-production mode. Opening `http://<your-computer-lan-ip>:4200` on your phone connects directly to your local backend.

### Running Tests

```bash
# Backend unit tests (Jest)
cd backend && npm run build && npm test

# Frontend unit tests (Vitest)
cd frontend && npm run build && npx ng test --watch=false
```

---

## Deployment Guide 1: Without Docker (Ubuntu / Linux Bare-Metal)

Tested workflow for **Ubuntu 22.04 / 24.04 LTS** using Node.js 22, PostgreSQL 16, `systemd`, Nginx, and Certbot HTTPS.

### Step 1: Install System Packages

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git nginx postgresql postgresql-contrib ufw build-essential

# Install Node.js 22 LTS from NodeSource
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

# Verify versions
node -v   # v22.x+
npm -v
psql --version
```

### Step 2: Provision PostgreSQL Database & Role

```bash
sudo -u postgres psql <<'SQL'
CREATE USER opensociety WITH PASSWORD 'replace_with_strong_password';
CREATE DATABASE opensociety OWNER opensociety;
GRANT ALL PRIVILEGES ON DATABASE opensociety TO opensociety;
SQL
```

*(Tip: use an alphanumeric/underscore password so it requires no URL-encoding in `DATABASE_URL`.)*

### Step 3: Clone Application & Create Service User

```bash
sudo useradd --system --create-home --shell /bin/bash opensociety || true
sudo mkdir -p /opt/opensociety /var/www/opensociety
sudo chown -R opensociety:opensociety /opt/opensociety /var/www/opensociety

sudo -u opensociety git clone https://github.com/ajsingha002/opensociety.git /opt/opensociety
```

### Step 4: Configure & Build the Backend

```bash
sudo -u opensociety cp /opt/opensociety/backend/.env.example /opt/opensociety/backend/.env
```

Generate a strong JWT secret:

```bash
openssl rand -hex 32
```

Edit `/opt/opensociety/backend/.env` (restrict permissions with `chmod 600`):

```dotenv
NODE_ENV=production
PORT=3000
DATABASE_URL="postgresql://opensociety:replace_with_strong_password@127.0.0.1:5432/opensociety?schema=public"
JWT_SECRET="<paste-64-char-hex-from-openssl>"
CORS_ORIGIN="https://society.example.com"
FRONTEND_URL="https://society.example.com"
SOCIETY_TIMEZONE="Asia/Kolkata"

# SMTP (configure for real booking/reset emails)
SMTP_HOST="smtp.gmail.com"
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER="society.notifications@gmail.com"
SMTP_PASS="<16-char-app-password>"
MAIL_FROM="Eastern Groves <society.notifications@gmail.com>"
```

Install dependencies, generate Prisma client, run migrations, and build:

```bash
sudo chmod 600 /opt/opensociety/backend/.env
sudo -u opensociety bash -c '
  cd /opt/opensociety/backend
  npm ci
  npx prisma generate
  npx prisma migrate deploy
  npm run build
'
```

*(Optional initial seed — see [First-Time Initialization](#first-time-initialization-seeding--admin-promotion) before seeding in production.)*

### Step 5: Build & Publish the Frontend Static Bundle

Production Angular builds (`npm run build`) use `frontend/src/environments/environment.ts` (`apiUrl: '/api'`), which Nginx proxies to the local NestJS backend.

```bash
sudo -u opensociety bash -c '
  cd /opt/opensociety/frontend
  npm ci
  NG_CLI_ANALYTICS=false npm run build
  rm -rf /var/www/opensociety/*
  cp -r dist/frontend/browser/* /var/www/opensociety/
'
```

### Step 6: Create a `systemd` Service for the Backend API

Create `/etc/systemd/system/opensociety-backend.service`:

```ini
[Unit]
Description=OpenSociety NestJS API
After=network.target postgresql.service
Wants=postgresql.service

[Service]
Type=simple
User=opensociety
Group=opensociety
WorkingDirectory=/opt/opensociety/backend
EnvironmentFile=/opt/opensociety/backend/.env
ExecStart=/usr/bin/node /opt/opensociety/backend/dist/main.js
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

Enable and start the service:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now opensociety-backend
sudo systemctl status opensociety-backend

# Verify local API responds
curl -sf http://127.0.0.1:3000/amenities && echo "API OK"
```

View logs anytime with:

```bash
sudo journalctl -u opensociety-backend -f
```

### Step 7: Configure Nginx Reverse Proxy

Create `/etc/nginx/sites-available/opensociety`:

```nginx
server {
    listen 80;
    server_name society.example.com;  # Replace with your domain or server IP

    root /var/www/opensociety;
    index index.html;

    client_max_body_size 5m;

    gzip on;
    gzip_vary on;
    gzip_min_length 1024;
    gzip_types text/plain text/css text/xml application/json application/javascript application/xml image/svg+xml;

    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    # Proxy /api/* to NestJS on localhost:3000 (trailing slash strips /api)
    location /api/ {
        proxy_pass http://127.0.0.1:3000/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }

    location ~* \.(?:js|css|woff2?|svg|png|jpg|jpeg|ico)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        try_files $uri =404;
    }

    location = /index.html {
        add_header Cache-Control "no-cache, no-store, must-revalidate";
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

Enable site and reload Nginx:

```bash
sudo ln -sf /etc/nginx/sites-available/opensociety /etc/nginx/sites-enabled/opensociety
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
```

### Step 8: Enable Firewall & HTTPS (Let's Encrypt Certbot)

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw --force enable

# If deploying on a public domain, issue a free TLS certificate:
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d society.example.com
```

### Updating a Bare-Metal Deployment

```bash
sudo -u opensociety bash -c '
  cd /opt/opensociety
  git pull origin main
  cd backend && npm ci && npx prisma generate && npx prisma migrate deploy && npm run build
  cd ../frontend && npm ci && NG_CLI_ANALYTICS=false npm run build
  rm -rf /var/www/opensociety/* && cp -r dist/frontend/browser/* /var/www/opensociety/
'
sudo systemctl restart opensociety-backend
sudo systemctl reload nginx
```

---

## Deployment Guide 2: With Docker & Docker Compose (CLI)

The repository includes production-ready multi-stage Dockerfiles ([`backend/Dockerfile`](backend/Dockerfile), [`frontend/Dockerfile`](frontend/Dockerfile)), [`frontend/nginx.conf`](frontend/nginx.conf), and [`docker-compose.yml`](docker-compose.yml).

### What the Stack Runs
- **`opensociety-db`** (`postgres:16-alpine`): Stores data in persistent volume `opensociety_pgdata` with a `pg_isready` healthcheck.
- **`opensociety-backend`** (`backend/Dockerfile`): Waits until `db` is healthy, automatically runs `npx prisma migrate deploy`, then starts `node dist/main.js` as non-root user `node`.
- **`opensociety-frontend`** (`frontend/Dockerfile`): Serves the compiled Angular 21 bundle via Nginx and reverse-proxies `/api/*` → `http://backend:3000/`. Exposed on host port `${APP_PORT:-8080}`.

### Step 1: Install Docker Engine & Compose Plugin (Ubuntu)

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
# Log out and back in (or run `newgrp docker`)
docker --version && docker compose version
```

### Step 2: Clone Repo & Configure `.env`

```bash
git clone https://github.com/ajsingha002/opensociety.git
cd opensociety
cp .env.docker.example .env
chmod 600 .env
```

Generate a JWT secret (`openssl rand -hex 32`) and edit `.env`:

```dotenv
APP_PORT=8080
POSTGRES_USER=opensociety
POSTGRES_PASSWORD=ReplaceWithStrongDbPass123
POSTGRES_DB=opensociety
JWT_SECRET=<paste-64-char-hex-secret>
CORS_ORIGIN=http://192.168.1.50:8080
FRONTEND_URL=http://192.168.1.50:8080
SOCIETY_TIMEZONE=Asia/Kolkata
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your.society@gmail.com
SMTP_PASS=your-16-char-app-password
MAIL_FROM=Eastern Groves <your.society@gmail.com>
```

> **Important:** Set `CORS_ORIGIN` and `FRONTEND_URL` to the exact URL residents will open in their browser (e.g. `https://society.example.com` if behind a TLS reverse proxy, or `http://<server-ip>:8080` on a local LAN).

### Step 3: Build & Start the Stack

```bash
docker compose up -d --build
```

### Step 4: Verify Health & Logs

```bash
# All 3 containers should show "(healthy)" within ~20 seconds
docker compose ps

# Inspect backend migration & startup logs
docker compose logs -f backend
```

Open `http://<server-ip>:8080` in your browser or phone!

### Step 5: Seed Data or Promote Your First Super Admin

```bash
# Option A: Run demo seed (creates sample amenities + 4 test accounts — wipes existing rows!)
docker compose exec backend node dist/prisma/seed.js

# Option B (Recommended for real societies): Register yourself in the UI,
# then approve and promote yourself to SUPER_ADMIN in PostgreSQL:
docker compose exec db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c \
  "UPDATE \"AmenityUser\" SET role = 'SUPER_ADMIN', \"accountStatus\" = 'ACTIVE', \"approvedAt\" = NOW() WHERE username = '<your-username>';"
```

### Updating a Docker Compose Deployment

```bash
git pull origin main
docker compose up -d --build
# Prisma migrations run automatically when opensociety-backend restarts
```

---

## Deployment Guide 3: Portainer (GUI Stack Deployment)

This section walks through deploying OpenSociety on **Portainer CE / BE** cleanly, including the key Portainer build-context gotcha and HTTPS reverse-proxy integration.

> **Key Portainer Note:** `docker-compose.yml` intentionally uses `${VAR}` interpolation instead of `env_file: .env`, so it works natively with Portainer's **Environment variables** UI without requiring a `.env` file committed to Git.

---

### Method 1 (Recommended): Deploy as a Portainer Git Repository Stack

Deploying via **Repository** lets Portainer clone this repo and build `backend/Dockerfile` and `frontend/Dockerfile` directly on your Docker host (even for private GitHub repositories).

#### Step 1: Create a Read-Only GitHub Token (for Private Repos)
1. On GitHub, go to **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Under **Repository access**, select **Only select repositories** → `ajsingha002/opensociety`.
3. Under **Permissions → Repository permissions**, set **Contents: Read-only**.
4. Copy the generated token.

#### Step 2: Create the Stack in Portainer
1. Log into Portainer and select your Docker environment (e.g. **local**).
2. In the left sidebar, click **Stacks** → **+ Add stack**.
3. Set **Name** to `opensociety`.
4. Under **Build method**, choose **Repository**.
5. Fill in the Git repository details:
   - **Repository URL:** `https://github.com/ajsingha002/opensociety`
   - **Repository reference:** `refs/heads/main` *(or whichever branch you want to deploy)*
   - **Compose path:** `docker-compose.yml`
   - Toggle **Authentication** ON (for private repos):
     - **Username:** `ajsingha002`
     - **Personal Access Token:** paste the read-only token from Step 1
6. *(Optional)* Toggle **GitOps updates** ON if you want Portainer to automatically pull and redeploy when you push commits (via polling interval or a GitHub Webhook URL).

#### Step 3: Load Environment Variables in Portainer
Scroll down to the **Environment variables** section and either:
- Click **Load variables from .env file** and upload a filled-in copy of `.env.docker.example`, **OR**
- Click **+ add an environment variable** for each required variable:

| Name | Example Value |
|---|---|
| `APP_PORT` | `8080` *(host port; or omit/change if behind Nginx Proxy Manager on a shared Docker network)* |
| `POSTGRES_USER` | `opensociety` |
| `POSTGRES_PASSWORD` | `StrongDbPass2026` *(avoid `@`, `:`, `/`, `#`)* |
| `POSTGRES_DB` | `opensociety` |
| `JWT_SECRET` | `<output of openssl rand -hex 32>` |
| `CORS_ORIGIN` | `https://society.example.com` *(or `http://<server-ip>:8080`)* |
| `FRONTEND_URL` | `https://society.example.com` *(or `http://<server-ip>:8080`)* |
| `SOCIETY_TIMEZONE` | `Asia/Kolkata` |
| `SMTP_HOST` | `smtp.gmail.com` *(leave blank to log emails in container logs)* |
| `SMTP_PORT` | `587` |
| `SMTP_SECURE` | `false` |
| `SMTP_USER` | `your.society@gmail.com` |
| `SMTP_PASS` | `<16-char-app-password>` |
| `MAIL_FROM` | `Eastern Groves <your.society@gmail.com>` |

#### Step 4: Deploy & Monitor
1. Click **Deploy the stack**. (First deploy takes ~1–3 minutes while Docker builds the NestJS and Angular images.)
2. Open **Stacks → opensociety** and wait until all 3 containers show **healthy**:
   - `opensociety-db`
   - `opensociety-backend`
   - `opensociety-frontend`
3. Click the **Logs** icon on `opensociety-backend` to confirm Prisma applied all migrations (`All migrations have been successfully applied` / Nest listening on port 3000).

---

### Method 2: Deploy via Portainer Web Editor (Pre-Built Images)

> **Why Web Editor needs pre-built images:** Portainer's **Web editor** writes only the pasted YAML to a temporary directory and does **not** have the `backend/` or `frontend/` source folders, so `build: ./backend` will fail with `path not found`.

If you prefer the Portainer **Web editor**, build the two images once (either on the Docker host or pushed to GHCR like `ghcr.io/ajsingha002/opensociety-backend:latest`):

```bash
# Build images on the Docker host (or tag & push to GHCR / Docker Hub)
docker build -t opensociety-backend:latest ./backend
docker build -t opensociety-frontend:latest ./frontend
```

Then in Portainer go to **Stacks → + Add stack → Web editor**, name it `opensociety`, paste the YAML below, fill the same Environment Variables from Method 1, and click **Deploy the stack**:

```yaml
services:
  db:
    image: postgres:16-alpine
    container_name: opensociety-db
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER:-opensociety}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?Set POSTGRES_PASSWORD}
      POSTGRES_DB: ${POSTGRES_DB:-opensociety}
    volumes:
      - opensociety_pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER:-opensociety} -d ${POSTGRES_DB:-opensociety}"]
      interval: 10s
      timeout: 5s
      retries: 5
    networks:
      - opensociety_net

  backend:
    image: opensociety-backend:latest   # Or ghcr.io/ajsingha002/opensociety-backend:latest
    container_name: opensociety-backend
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    environment:
      NODE_ENV: production
      PORT: 3000
      DATABASE_URL: postgresql://${POSTGRES_USER:-opensociety}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB:-opensociety}?schema=public
      JWT_SECRET: ${JWT_SECRET:?Set JWT_SECRET}
      CORS_ORIGIN: ${CORS_ORIGIN:-http://localhost:8080}
      FRONTEND_URL: ${FRONTEND_URL:-http://localhost:8080}
      SOCIETY_TIMEZONE: ${SOCIETY_TIMEZONE:-Asia/Kolkata}
      SMTP_HOST: ${SMTP_HOST:-}
      SMTP_PORT: ${SMTP_PORT:-587}
      SMTP_SECURE: ${SMTP_SECURE:-false}
      SMTP_USER: ${SMTP_USER:-}
      SMTP_PASS: ${SMTP_PASS:-}
      MAIL_FROM: ${MAIL_FROM:-Eastern Groves <no-reply@easterngroves.local>}
    networks:
      - opensociety_net

  frontend:
    image: opensociety-frontend:latest  # Or ghcr.io/ajsingha002/opensociety-frontend:latest
    container_name: opensociety-frontend
    restart: unless-stopped
    depends_on:
      backend:
        condition: service_healthy
    ports:
      - "${APP_PORT:-8080}:80"
    networks:
      - opensociety_net

volumes:
  opensociety_pgdata:

networks:
  opensociety_net:
    driver: bridge
```

---

### Post-Deploy Operations Inside Portainer

#### 1. Seed or Promote Your First Super Admin Using Portainer Exec Console
You don't need SSH access to promote your first Super Admin:
1. Open the deployed app at `http://<server-ip>:8080/register` and register your own account.
2. In Portainer, go to **Containers → `opensociety-db`** → click **Exec Console (`>_`)** → select `/bin/sh` → click **Connect**.
3. Run:
   ```sh
   psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c \
     "UPDATE \"AmenityUser\" SET role = 'SUPER_ADMIN', \"accountStatus\" = 'ACTIVE', \"approvedAt\" = NOW() WHERE username = '<your-username>';"
   ```
4. Sign in at `/login` — you now have full Super Admin access to create amenities, approve new residents, and appoint `BOOKING_ADMIN` users right from the UI!

*(Alternatively, for a demo/staging stack, open **Exec Console** on `opensociety-backend` and run `node dist/prisma/seed.js` — note that `seed.js` clears existing tables first.)*

#### 2. Adding HTTPS via Nginx Proxy Manager / Caddy / Traefik
If your Portainer host runs **Nginx Proxy Manager (NPM)** or **Caddy**:
1. Point your domain DNS (`society.example.com`) to your server IP.
2. In NPM, add a **Proxy Host**:
   - **Domain Names:** `society.example.com`
   - **Scheme:** `http`
   - **Forward Hostname / IP:** `<docker-host-ip>` (or `opensociety-frontend` if connected to NPM's shared Docker network)
   - **Forward Port:** `8080` (or `80` on a shared network)
   - Enable **Block Common Exploits**, **SSL → Request a new SSL Certificate (Let's Encrypt)**, and **Force SSL**.
3. In Portainer → **Stacks → opensociety → Editor**, update both `CORS_ORIGIN` and `FRONTEND_URL` to `https://society.example.com` and click **Update the stack**.

#### 3. Updating the Stack in Portainer
- **Git Repository Stack:** Open **Stacks → opensociety** → click **Pull and redeploy** (check **Re-pull image and redeploy** if base images updated).
- **Important:** Never remove the `opensociety_pgdata` volume when redeploying — all residents, amenities, and bookings are stored safely inside it.

---

## First-Time Initialization, Seeding & Admin Promotion

If you run the optional seed script (`npx ts-node src/prisma/seed.ts` locally or `node dist/prisma/seed.js` in production/Docker), it creates 3 sample amenities (**Badminton Court**, **Gymnasium**, **Swimming Pool**) and 4 test accounts (all sharing default password `Password123`):

| Username | Role | Account Status | Purpose |
|---|---|---|---|
| `argha_superadmin` | `SUPER_ADMIN` | `ACTIVE` | Full amenity CRUD, rules, roles, bookings & no-show |
| `argha_admin` | `BOOKING_ADMIN` | `ACTIVE` | Daily bookings, no-show, resident approval & activation |
| `argha_maker` | `RESIDENT` | `ACTIVE` | Standard resident booking flow |
| `new_resident_c304` | `RESIDENT` | `PENDING_APPROVAL` | Ready to test the Admin approval queue |

> **Warning:** `seed.ts` wipes all tables before inserting sample data. Never run it on a live production database with real resident data, and immediately change or delete seeded passwords if you use it to bootstrap an environment.

---

## API Reference

All routes below are served directly on `:3000` (and via `/api/*` through the production Nginx reverse proxy).

### Auth & Users (`/users`)
- `POST /users/signup` — Register new resident (`PENDING_APPROVAL`, sends registration-received email)
- `POST /users/login` — Authenticate active resident and receive 24h JWT + user profile
- `GET /users/me` *(JWT)* — Fetch fresh authenticated profile, role, account status, and `blockedUntil`
- `POST /users/forgot-password` — Request 30-minute single-use password reset link by email
- `GET /users/reset-password/validate?token=...` — Verify whether a reset link is still valid
- `POST /users/reset-password` — Consume single-use token and update password

### Resident Amenities & Bookings (`/amenities`)
- `GET /amenities` — List all amenities with config, quotas, and blockages
- `GET /amenities/:id` — Fetch single amenity details
- `GET /amenities/:id/booked-slots?date=YYYY-MM-DD` *(JWT)* — Per-slot occupancy, capacity, and caller's own booking status
- `POST /amenities/:id/book` *(JWT)* — Create booking (`CONFIRMED` or `PENDING` waitlist) and dispatch email
- `GET /amenities/my-bookings` *(JWT)* — Caller's upcoming and historical bookings
- `DELETE /amenities/booking/:id` *(JWT)* — Cancel own upcoming booking, trigger late-cancel penalty if applicable, auto-promote next eligible waitlisted resident, and send emails

### Admin Tier 1 — `BOOKING_ADMIN` & `SUPER_ADMIN` (`/admin`)
- `GET /admin/bookings?date=&amenityId=&status=&search=` — Daily bookings with live 10m–24h No-Show eligibility fields
- `PATCH /admin/bookings/:id/no-show` — Mark confirmed booking `NO_SHOW` (10 min – 24h after start), apply penalty unless waitlist-promoted, leave slot unblocked
- `DELETE /admin/bookings/:id` — Admin cancel upcoming slot without penalizing resident
- `GET /admin/users?search=&role=&status=` — Searchable resident directory with booking & no-show counts
- `GET /admin/users/:id` — Full resident profile details & recent bookings
- `PATCH /admin/users/:id/status` — Approve (`ACTIVE`), Reject (`REJECTED`), or Deactivate (`DEACTIVATED`) residents (`BOOKING_ADMIN` scoped to `RESIDENT` accounts)

### Admin Tier 2 — `SUPER_ADMIN` Only (`/admin`)
- `GET /admin/amenities`, `POST /admin/amenities`, `PATCH /admin/amenities/:id`, `DELETE /admin/amenities/:id?force=true`
- `PATCH /admin/amenities/:id/config`
- `POST /admin/amenities/:id/quota`, `DELETE /admin/amenities/:id/quota/:quotaId`
- `POST /admin/amenities/:id/blockage`, `DELETE /admin/amenities/:id/blockage/:blockageId`
- `PATCH /admin/users/:id/role`, `PATCH /admin/users/:id/unblock`

---

## Backups, Upgrades & Troubleshooting

### PostgreSQL Backup & Restore

```bash
# Docker / Portainer backup
docker exec opensociety-db pg_dump -U opensociety opensociety | gzip > "opensociety_$(date +%F).sql.gz"

# Docker / Portainer restore
gunzip -c opensociety_2026-12-28.sql.gz | docker exec -i opensociety-db psql -U opensociety opensociety

# Bare-metal backup
sudo -u postgres pg_dump opensociety | gzip > "opensociety_$(date +%F).sql.gz"
```

### Troubleshooting

- **`Origin ... not allowed by CORS`:** Make sure `CORS_ORIGIN` matches the exact scheme, host, and port in your browser address bar (e.g. `https://society.example.com` vs `http://192.168.1.50:8080`, no trailing slash).
- **Password reset link points to `http://localhost:4200`:** Set `FRONTEND_URL` to your real public/LAN URL and restart the backend container/service.
- **Emails not arriving in development:** If `SMTP_HOST` is blank, `MailService` logs full email text and password-reset URLs directly to stdout (`docker compose logs backend` or Portainer container logs). For real delivery, configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, and `SMTP_PASS`.
- **Newly registered user gets 403 on login:** Expected behavior — all new registrations start as `PENDING_APPROVAL` and must be approved under **Admin → Users** (or promoted via SQL for the very first Super Admin).
- **User immediately logged out after admin action:** Expected behavior — deactivating an account causes `JwtStrategy` to reject the user's token with `401` on the next request, and the Angular interceptor signs them out cleanly.
- **Portainer Web Editor fails with `build path not found`:** Switch the stack build method to **Repository** (Method 1) or use pre-built images (Method 2).
