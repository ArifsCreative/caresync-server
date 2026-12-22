# CareSync Server

REST API for CareSync, a doctor booking and telehealth platform. Built with Express, TypeScript and MongoDB Atlas.

## Run it locally

You need Node.js 22 or newer and a MongoDB Atlas cluster.

1. Install the packages: `npm install`
2. Copy `.env.example` to a new file named `.env` and fill in the phase 1 values
3. Start the server: `npm run dev`
4. Open <http://localhost:5000/api/health>. It shows `"database": "up"` when MongoDB is connected

Never commit `.env`. Git already ignores it.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the API and restarts it when a file changes |
| `npm run typecheck` | Checks the TypeScript types |
| `npm run lint` | Checks code quality |
| `npm test` | Runs the tests |
