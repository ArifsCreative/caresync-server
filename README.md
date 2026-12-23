# CareSync Server

REST API for CareSync, a doctor booking and telehealth platform. Built with Express, TypeScript and MongoDB Atlas.

## Run it locally

You need Node.js 22 or newer and a MongoDB Atlas cluster.

1. Install the packages: `npm install`
2. Create your private settings file: `npm run env:update`
3. Open `.env` and fill in `MONGODB_URI`
4. Start the server: `npm run dev`
5. Open <http://localhost:5000/api/health>. It shows `"database": "up"` when MongoDB is connected

Never commit `.env`. Git already ignores it.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the API and restarts it when a file changes |
| `npm run env:update` | Creates `.env`, or adds settings that are new. It keeps every value you filled in |
| `npm run seed:admin` | Creates the admin account, or resets its password |
| `npm run seed:demo` | Adds the demo departments, clinics, doctors, reviews and 60 days of open slots. Safe to run again |
| `npm run typecheck` | Checks the TypeScript types |
| `npm run lint` | Checks code quality |
| `npm test` | Runs the tests. Set `TEST_MONGODB_URI` to include the database tests |
