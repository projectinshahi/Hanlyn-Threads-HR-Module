# MR Garments Attendance & Payroll

MongoDB, Express, React (Vite) and Node. `prototype.html` is the reference for screens and rules; `CONTRACTS.md` describes the API and how the parts fit together.

## Run it

Needs Node 22 or newer and MongoDB on `127.0.0.1:27017`.

```bash
npm install
npm run seed       # demo data in the database "mrg_attendance"; refuses if it already has data
npm run dev        # app on http://localhost:5173, API on http://localhost:4000
```

To change ports, database or secrets, copy `server/.env.example` to `server/.env`. Run `npm run seed -- --reset` to replace all data with fresh demo data.

One process instead of two: `npm run build`, then `npm start`, and open http://localhost:4000.

## Test it

```bash
npm test                                # shared, server and client tests; needs MongoDB
npm run build && npm run test:e2e       # browser checks; needs Google Chrome
npm run golden                          # recreates the answer key from prototype.html
```

Tests use their own temporary databases and never touch `mrg_attendance`.

## Folders

| Folder | Contents |
|---|---|
| `shared` | Names, defaults, dates and money used by both sides |
| `server/src/core` | Sessions, permissions, validation, clock, audit |
| `server/src/features` | One folder per area: routes and logic |
| `server/src/seed` | Demo data |
| `client/src/app`, `components`, `lib` | Menu and page frame, shared components, helpers |
| `client/src/features` | One folder per area: pages |
| `tools` | Runs the prototype's own calculations to make the test answer key |

## Before real use

Set `NODE_ENV=production`, `DEMO_MODE=false` and long random values for `JWT_SECRET` and `SECRETS_KEY`, and serve over HTTPS. Behind a reverse proxy, also set `TRUST_PROXY=1`. PF, ESI and professional tax are off and unverified: confirm the current rules with an accountant before enabling them.
