# CareSync Server

REST API for CareSync, a telehealth and specialist booking platform. Built with Express, TypeScript and MongoDB Atlas.

- **Live site:** <https://caresync-client-front.vercel.app>
- **API:** <https://caresync-server-back.vercel.app/api/health>
- **Website code, with all features:** <https://github.com/ArifsCreative/caresync-client>

## Test logins

| Role | Email | Password |
| --- | --- | --- |
| Patient | `patient@caresync.com` | `Patient@1234` |
| Doctor (operator) | `doctor@caresync.com` | `Doctor@1234` |
| Admin | `caresyncadmin@gmail.com` | Supplied with the submission |

`npm run seed:demo` creates the first two and resets their passwords.

## Run it locally

You need Node.js 22 or newer and a MongoDB Atlas cluster.

1. Install the packages: `npm install`
2. Create your private settings file: `npm run env:update`
3. Open `.env` and fill in `MONGODB_URI`
4. Add the admin and the demo data: `npm run seed:admin`, then `npm run seed:demo`
5. Start the server: `npm run dev`
6. Open <http://localhost:5000/api/health>. It shows `"database": "up"` when MongoDB is connected

| Setting | What it is |
| --- | --- |
| `CLIENT_ORIGIN` | Address of the website. Requests that change something are refused from anywhere else |
| `MONGODB_URI`, `MONGODB_DB` | The Atlas connection string and the database name |
| `JWT_SECRET` | Signs the login cookies. `env:update` makes a random one |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | The admin account that `seed:admin` creates |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google login |
| `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_IS_LIVE` | Payments. Keep `false` for the sandbox |
| `GEMINI_API_KEY` | AI Health Assistant |
| `IMGBB_API_KEY` | Profile photos |

The site also runs without the Google, SSLCommerz, Gemini and ImgBB settings. Only those features are then switched off. Never commit `.env`. Git already ignores it.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the API and restarts it when a file changes |
| `npm run env:update` | Creates `.env`, or adds settings that are new. It keeps every value you filled in |
| `npm run seed:admin` | Creates the admin account, or resets its password |
| `npm run seed:demo` | Adds the demo departments, clinics, doctors, reviews, test logins and 60 days of open slots. Safe to run again |
| `npm run typecheck` | Checks the TypeScript types |
| `npm run lint` | Checks code quality |
| `npm test` | Runs the tests. Set `TEST_MONGODB_URI` to include the database tests |

## How it is organised

Each folder in `src/modules` holds one part of the platform: its model, checks, service and routes.

| Route | Who can use it |
| --- | --- |
| `/api/doctors`, `/api/departments`, `/api/clinics`, `/api/reviews` | Everyone |
| `/api/auth`, `/api/profile`, `/api/support`, `/api/assistant` | Logging in, and people who are logged in. The contact form is open to everyone |
| `/api/appointments`, `/api/payments`, `/api/saved` | Patients |
| `/api/slots`, `/api/operator`, `/api/analytics/operator` | Doctors |
| `/api/admin/*` | Admins |

## The four technical challenges

1. **Aggregation:** `GET /api/analytics/operator` uses `$match`, `$group` and `$project` for total revenue, monthly appointments and the average rating. See `src/modules/analytics`.
2. **Double booking:** a booking takes its slot in one atomic update, and unique indexes in MongoDB refuse overlapping slots and a second paid booking. The loser gets a clear 409 answer. See `src/modules/slots` and `src/modules/appointments`.
3. **Roles:** the login is a JWT in an httpOnly cookie. The middleware answers 401 without a login and 403 for the wrong role. See `src/middleware/require-auth.ts`.
4. **Search:** `GET /api/doctors` combines department, fee, city, visit type and words, with sorting, `.skip()` and `.limit()`. See `src/modules/doctors`.

## Security

- Passwords are hashed with scrypt, and logins are limited per person and address
- A payment counts only after SSLCommerz itself confirms it. The redirect alone is never trusted
- Symptoms and prescriptions are for the patient and their doctor. Admins cannot open them
- Licence pictures are private and only admins can open them
- Every request is validated with Zod, and database operators in user input are refused
