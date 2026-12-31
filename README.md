# TruConnect

TruConnect is a Ghana-focused directory that helps customers find skilled local service providers. Phases 1–5 established the project, UI, backend, database models, and authentication. Phase 6 feature wiring is in progress and still needs hands-on verification before it can be called complete.

## Architecture

- `public/` holds the framework-free HTML, CSS, and browser JavaScript served to users. Pages include the landing page, live professional discovery and profiles, login, registration, and customer, worker, and admin dashboards.
- `server.js` starts the Express application and mounts the API routes.
- `src/app.js` creates and configures the Express app; `src/config/env.js` loads and validates the port setting.
- `src/config/` contains shared configuration such as the database connection.
- `src/models/` contains Mongoose models and database relationships for users, workers, categories, verification requests, reviews, and reports.
- `src/services/` contains database operations used by controllers.
- `src/services/auth.service.js` manages session rotation and the safe public user shape.
- `src/routes/` defines REST API endpoints; `src/controllers/` handles their request logic.
- `src/middleware/` holds reusable authentication, authorization, validation, and error handling.
- `src/config/session.js` configures HTTP-only sessions stored in MongoDB; `scripts/promote-admin.js` provisions administrator access for an existing account.
- `src/utils/` contains shared server-side helpers.
- `uploads/private/` stores sensitive verification files outside the static web directory. For deployment, move these files to durable private storage and retain administrator-only access.

The browser communicates with the Express REST API. Express uses Mongoose to access MongoDB. Uploaded identity and verification documents are kept outside `public/` and are served only by an authenticated administrator route. Public worker profile pictures use generated filenames and are kept under `public/uploads/profiles/`.

## Initial setup

Requirements: Node.js 20 or newer. A MongoDB connection string is required for database and account features; the frontend preview can start without one. No database credentials are included in this repository.

```sh
npm install
```

Copy `.env.example` to `.env` when configuring a local environment, then set `MONGODB_URI` to your own MongoDB Atlas connection string. Add the development machine's IP address to the Atlas project's network access list and use a database user with only the permissions this application needs. Set `SESSION_SECRET` to at least 32 bytes of random secret text in production. If HTTPS is terminated at a reverse proxy, set `TRUST_PROXY_HOPS` to the number of trusted proxy hops; leave it at `0` when Node handles HTTPS directly. Do not commit `.env` or share its secrets.

```sh
npm run dev
```

With no `MONGODB_URI`, the site starts in frontend-preview mode and database-backed API routes return `503`. With a URI configured, startup waits for MongoDB before listening. `GET /api/health` and `GET /api/v1/health` report liveness and database state; `GET /api/health/ready` and `GET /api/v1/health/ready` report readiness. `GET /api/v1/categories` returns active categories from MongoDB. Schemas use timestamps, references, validation, and query indexes. Development automatically builds indexes; production disables automatic index creation so indexes can be managed during deployment. Worker search supports name, skill, service category, city or region, availability, verification, minimum rating, sorting, and pagination.

Authentication endpoints: `GET /api/v1/auth/csrf`, `POST /api/v1/auth/register`, `POST /api/v1/auth/verify-email`, `POST /api/v1/auth/login`, `GET /api/v1/auth/me`, and `POST /api/v1/auth/logout`. Sessions use HTTP-only, SameSite cookies stored in MongoDB and encrypted in the session collection. Account changes require a CSRF token; login and registration have a stricter IP rate limit. Public registration accepts customer and worker roles only; workers start unverified. New accounts must confirm their email within 24 hours before logging in; registration requires SMTP settings. Password reset also requires SMTP. Configure SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM, and PUBLIC_BASE_URL in .env. To provision an administrator, first create and confirm a normal account, then run `npm run promote-admin -- email@example.com` on a trusted machine with database access. Customer, worker, and admin dashboard pages enforce the matching role. Worker endpoints support profile edits, public pictures, private verification submissions, and public profile data. Customers can submit one moderated review per worker and report a worker; admins can review verification files, moderate reviews, manage reports and accounts, and maintain categories. Customer review history is available at `GET /api/v1/customer/reviews`.

Authentication was checked against a temporary local MongoDB instance: customer and worker registration, bcrypt hashing, login, invalid-password rejection, CSRF handling, logout, session persistence, unverified-worker default, and role-specific dashboard access all passed. Atlas connectivity still requires your own connection string and network access configuration.

The last active administrator must assign another active administrator before deleting their account.

### Booking messages

Customers and workers can open a conversation from a booking or the Messages section of their dashboard. Conversations refresh every five seconds while the tab is visible. New unread messages trigger an inbox notification and queue an email, with further notifications suppressed until the recipient reads the conversation.

### Service bookings

Customers can open a professional’s public profile and send a booking request with job details, location, and a preferred date. Customers track requests under My bookings. Workers respond under Booking requests and mark accepted jobs completed. Customers can then submit a review for moderation. Reviews remain limited to one per customer and professional.

Booking requests and status changes queue email notifications. Bookings are removed when either associated account is deleted. The API is available under /api/v1/bookings.

### Email notifications

TruConnect queues emails for account suspension and reactivation, verification decisions, review moderation, report status changes, and service category changes. Suspension requires an admin-provided reason, which is included in the email.

Configure the SMTP settings described above and keep the server running to deliver queued messages. Failed deliveries are retried with increasing delays up to one hour. Notifications remain queued while SMTP is unconfigured. Email delivery depends on the configured SMTP provider.

## Phase 1 structure

### Account deletion

Customers, workers, and administrators can delete their own accounts from Account settings on their dashboard. The form requires the current password and confirmation. `DELETE /api/v1/auth/me` accepts a JSON `password` and requires an authenticated session and CSRF token. Deletion removes the account and associated profiles, favorites, reviews, reports, verification records, and stored uploads. It is permanent. Existing sessions stop working once the account is removed.

```text
public/                  Static frontend assets
  css/                   Responsive styles
  js/                    Browser-side JavaScript
src/
  config/                Environment, MongoDB, and session configuration
  controllers/           API request handlers
  middleware/            Shared request middleware
  models/                Mongoose data models
  routes/                REST API route definitions
  services/              Database and account operations
scripts/                 Trusted admin provisioning command
uploads/private/         Private upload storage; never served publicly
server.js                Connects services and starts Express
```

## Development sequence

Work through one phase at a time: structure and planning, frontend layouts, backend foundation, database integration, and authentication/authorization are in place. Core feature UI and API wiring are in progress and require a manual walkthrough before phase 6 is complete. Verification documents are represented by private storage metadata and remain excluded from normal queries. A worker is not verified at registration; only administrator approval changes that status.
