# Contracts

What each part of the app promises the others. The six parts are built separately, so **this file wins over memory and over guesses**. Only the main agent edits it. `prototype.html` decides screens, wording, colours and business rules wherever this file is silent.

Contents: [1 Parts and folders](#1-parts-and-folders) · [2 Formats](#2-formats) · [3 Signing in, roles and scope](#3-signing-in-roles-and-scope) · [4 Shared shapes](#4-shared-shapes) · [5 Attendance engine](#5-attendance-engine) · [6 Endpoints](#6-endpoints) · [7 Server building blocks](#7-server-building-blocks) · [8 Client building blocks](#8-client-building-blocks) · [9 Seed and tests](#9-seed-and-tests) · [10 Differences from the prototype](#10-differences-from-the-prototype)

---

## 1. Parts and folders

`S` = `server/src/features`, `C` = `client/src/features`.

| Part | Screens | Folders it may edit |
|---|---|---|
| **A** Auth and admin | Login, change password, users, permissions, profile, audit, settings | `S` and `C`: `auth users permissions profile audit settings` |
| **B** Workforce | Employees, employee profile, departments | `S` and `C`: `employees departments` |
| **C** Attendance | Daily, monthly, calendar, late, early, incomplete, day pop-up, timeline | `S` and `C`: `attendance` |
| **D** Devices | Machines, machine detail, areas, API integration, notifications, bell | `S` and `C`: `machines areas integration notifications` |
| **E** Payroll | All ten payroll screens, salary tab | `S` and `C`: `payroll` |
| **F** Insights | Dashboard, live presence, reports, global search | `S` and `C`: `dashboard live reports search` |

Each part also owns tests named `server/test/<folder>*.test.js`, `client/e2e/<folder>*.e2e.mjs`, and any `*.test.jsx` inside its own client folders.

Everything else belongs to the main agent: `shared/`, models, `server/src/core`, `server/src/app.js`, `client/src/{app,components,lib,styles,test}`, every `package.json`, and this file. Need a change there? Report it; do not make it.

A file that already exists as a stub keeps its **path and export names**. Add as many files as you like beside it.

## 2. Formats

| Thing | Format | Example |
|---|---|---|
| Calendar date | `YYYY-MM-DD`, factory time (IST) | `"2026-12-29"` |
| Payroll month | `YYYY-MM` | `"2026-11"` |
| Time of day in attendance data | Minutes after IST midnight, a number with at most 1 decimal | `940` = 03:40 PM |
| Time of day in rules and forms | `HH:mm`, 24 hour | `"09:00"` |
| Moment | ISO 8601 UTC | `"2026-12-29T10:10:00.000Z"` |
| Duration | Minutes (number). Overtime and payroll hours are in **hours** and the name ends in `Hours` | `insideMinutes: 480` |
| Money | JSON number of rupees, at most 2 decimals. Every money result goes through `r2()` | `5211.54` |
| Percentage | Number 0–100, not rounded by the server | `84.6774` |
| Missing value | `null`, never `""` or `0`. In **request** bodies `""` also means "none" for optional links | `lastOut: null` |

Only the client turns these into text, using `@mrg/shared`: `fmtDate` → `29 Dec 2026`, `fmtTime` → `03:40 PM`, `fmtDur` → `8h 05m`, `fmtStamp`, `fmtMonth`, `inr` → `₹5,211.54`, `inr0` → `₹5,212`, `inWords`.

**Lists** come back whole as `{ rows: [...] }`, already filtered by scope and query. Tables sort and page in the browser. Lists that can grow without limit say so and take `limit`.

**Success** is `200` with the changed object, or `201` when something is created. **Errors** always look like this:

```json
{ "error": { "code": "VALIDATION", "message": "Enter the full name", "fields": { "name": "Enter the full name" } } }
```

`fields` keys equal the request body keys, so forms can show them beside the input.

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION`, `BAD_REQUEST` | Input is wrong |
| 401 | `UNAUTHENTICATED` | Not signed in, expired, deactivated or signed out elsewhere |
| 403 | `FORBIDDEN` | The role lacks the permission |
| 403 | `PASSWORD_CHANGE_REQUIRED` | A temporary password must be replaced first |
| 404 | `NOT_FOUND` | Missing **or outside the caller's department** — deliberately the same answer |
| 409 | `CONFLICT`, `DUPLICATE`, or a specific code listed with the endpoint | The current state does not allow it. A value that must be unique but is taken is always `DUPLICATE`, with `fields` when it belongs to a form field |
| 429 | `TOO_MANY_ATTEMPTS` | Too many failed sign-ins |

## 3. Signing in, roles and scope

- The session is a JWT in the httpOnly, SameSite=Strict cookie `mrg_session`, valid 8 hours. "Remember me" keeps the cookie after the browser closes; it does not extend the 8 hours. `Authorization: Bearer` works too.
- Signing out ends that session on the server too (`User.endedSessions`, by token ID, until the token would have expired). Other devices stay signed in.
- Raising a user's `tokenVersion` signs them out everywhere. Do it on password change or reset, deactivation, and role or department change.
- `X-Preview-Role` is honoured **only** for a Super Admin and can only take rights away. Previewing Department Manager uses Production (`PRD`). Audit entries still carry the real user.
- **Scope.** A Department Manager sees one department everywhere: lists, totals, search, reports, exports, notifications, machine activity. No assigned department means no data. Other roles see the whole company.
- Assigned areas on a user are information only, as in the prototype.

Permission levels: `–` none, `V` view, `E` view and change. These are the defaults; a Super Admin can change every column except their own.

| Module key | Screen | Super Admin | HR Manager | Payroll Admin | Management | Dept Manager | Read-only |
|---|---|:-:|:-:|:-:|:-:|:-:|:-:|
| `dashboard` | Dashboard | E | V | V | V | V | V |
| `live` | Live Presence | E | V | – | V | V | V |
| `employees` | Employees | E | E | V | V | V | – |
| `departments` | Departments | E | E | – | V | – | – |
| `attendance` | Attendance (6 screens) | E | E | V | V | V | V |
| `machines` | Machines & Devices | E | V | – | V | – | – |
| `areas` | Areas | E | V | – | V | – | – |
| `reports` | Reports (`E` = export) | E | E | V | E | E | V |
| `notifications` | Notifications | E | E | V | V | V | – |
| `integration` | API Integration | E | – | – | – | – | – |
| `users` | User Management | E | – | – | – | – | – |
| `audit` | Audit Logs | E | V | – | – | – | – |
| `settings` | Settings | E | E | – | – | – | – |
| `payroll` | Payroll Dashboard | E | V | V | V | – | – |
| `paySetup` | Salary Structure, Salary Setup | E | E | V | – | – | – |
| `payRun` | Processing, Calculation, Overtime, Adjustments | E | E | E | V | – | – |
| `payApprove` | Approve payroll | E | – | – | E | – | – |
| `payslips` | Payslips | E | E | E | – | – | – |
| `payReports` | Payroll Reports (`E` = export) | E | V | E | E | – | – |
| `paySettings` | Payroll Settings | E | V | E | – | – | – |

In the endpoint tables, "`employees` E" means `requires('employees', 'edit')`; "any of" means `requiresAny(...)`; "signed in" means every role.

## 4. Shared shapes

```ts
EmployeeRef  { id, name, department, designation, category }          // department is a code such as "PRD"
Employee     EmployeeRef & { email, phone, joinDate, managerId, deviceUserId, machineId, status: "Active"|"Inactive" }

DayRecord {                                    // made only by the attendance engine
  employeeId, date,
  status: "Present"|"Late"|"Half Day"|"Absent"|"On Leave"|"Incomplete"|"Weekly Off"|"Holiday"|"Not Joined",
  leaveType: "Paid Leave"|"Unpaid Leave"|null,
  punches,                                     // number of non-duplicate punches received
  firstIn, firstInMachineId, lastOut, lastOutMachineId,
  insideMinutes, netMinutes,                   // null when the day has an exception or no punches
  lateBy, earlyBy,                             // 0 when not late / not early
  provisional,                                 // true: still inside today, figures are "so far"
  delayed,                                     // see engine rule 9
  state: "inside"|"outside"|"verify",          // past days are always "outside"
  open: { since, machineId } | null,           // current stay, today only
  lastEvent: { minute, machineId, direction } | null,
  flags: [{ type: "Missing IN"|"Missing OUT"|"Ambiguous punch"|"No gate punch", message, minute, machineId }],
  pairs: [{ in, out, minutes, inMachineId, outMachineId }]
}
DayRow       DayRecord & { employee: EmployeeRef, review: Review|null }

Summary      { date, workDay, total, present, late, absent, leave, half, incomplete, early,
               inside, outside, verify, averageNet: number|null, attendancePct }
             // present counts Present + Late + Half Day + Incomplete. attendancePct = present / total * 100
EmployeeSummary { employeeId, workDays, present, absent, leave, late, early, half, incomplete,
               daysCounted, averageNet: number|null, attendancePct, totalInside, totalNet }
             // counts and averages use working days only; totalInside/totalNet use every finished day (a day still in progress is left out)
             // attendancePct = (present - half * 0.5) / workDays * 100

Punch        { id, eventId, machineId, employeeId, date, minute, at, rawState: "IN"|"OUT"|null,
               direction: "IN"|"OUT"|"PUNCH"|"UNKNOWN", duplicate }
Review       { employeeId, date, remark, reportedTime: "HH:mm"|null, reviewedBy, reviewedAt }
Machine      { id, name, serial, location, areaId, floor, type, role: "Premises Gate"|"Internal",
               direction: "IN"|"OUT"|"General Punch", apiDeviceId, status, enabled, backlog, lastSyncedAt }
             // status here is the displayed one from machineStatus(): Online, Offline, Sync Error, Sync Pending, Disabled
             // connection holds the stored one: Online, Offline, Sync Error
Rules        { start, end, grace, breakMin, breakMode: "fixed"|"outside", breakAfter, halfDay, fullDay,
               lateFrom: "start"|"grace", earlyGrace, staleMin, weeklyOff: [0..6], holidays: [{ date, name }] }
```

Outside the database, `_id` is always sent as `id` (or `code` for departments). Password hashes, token ciphers and full account numbers are never sent.

## 5. Attendance engine

`server/src/features/attendance/engine.js` is the **only** place attendance is worked out. Pure functions: no database, no clock. `service.js` loads data and calls it; other parts import `service.js` only.

### engine.js

```js
eventDirection(punch, machine)            // -> "IN" | "OUT" | "PUNCH" | "UNKNOWN"
markDuplicates(punches)                   // -> same punches in time order, each with duplicate: boolean
isWorkDay(date, rules)                    // -> boolean
holidayOn(date, rules)                    // -> { date, name } | null
breakDeduction(insideMinutes, outsideMinutes, rules)  // -> minutes
calcDay({ employee, date, punches, machines, rules, leaveType, now })   // -> DayRecord
        // punches: that person's raw punches for the date; machines: Map(id -> machine);
        // now: { date, minute }. Punches later than now are ignored.
isInsideAt(punches, machines, minute)     // -> boolean, last IN/OUT up to that minute
buildTimeline({ record, punches, machines, now })     // -> TimelineItem[]
summarise(records, date, rules)           // -> Summary, from one day's records
summariseEmployee(records, rules)         // -> EmployeeSummary, from one person's records
```

```ts
TimelineItem = { kind: "punch", minute, machineId, eventId, direction, duplicate }
             | { kind: "inside"|"outside", minutes }
             | { kind: "unpaired", from: "IN"|"OUT", to: "IN"|"OUT" }
             | { kind: "open", minutes }        // still inside
             | { kind: "noOut" }                // past day that ends with IN
```

### Rules

1. **Direction.** Internal machine → `PUNCH` (location only). Gate set to IN or OUT → that. Gate set to General Punch → the key pressed on the device, else `UNKNOWN`.
2. **Duplicates.** Same employee, machine and key within 60 seconds of the last one kept → `duplicate: true`. Kept in the register, shown in the timeline, ignored everywhere else. A repeated `deviceEventId` is refused earlier, by the database.
3. **Pairs.** Only gate IN→OUT pairs make time. IN while inside → flag `Missing OUT`, and the later IN starts the stay. OUT while outside → flag `Missing IN`. `UNKNOWN` → flag `Ambiguous punch`. Still inside at the end of a past day → flag `Missing OUT`; today → `open`. Only internal punches → flag `No gate punch`.
4. **Any flag** → `Incomplete`, no durations. Time is never invented.
5. **No punches** → On Leave, else Weekly Off, else Holiday, else Absent. Before the joining date → Not Joined.
6. **Late** if first IN > start + grace. Counted from shift start, or from the end of grace if `lateFrom = "grace"`.
7. **Early** if a complete day's last OUT < end − earlyGrace. `earlyBy = end − last OUT`.
8. **Net** = inside − break. No break is deducted until inside > `breakAfter` hours. `fixed` takes the whole break; `outside` takes the break minus time already spent outside. Net below `halfDay` hours on a finished day → Half Day; otherwise Late if late, else Present.
9. **Delayed** (today only): the person has a *received* punch today at a gate whose displayed status is not Online. The prototype also peeks at punches still on the device, so golden `delayed` can be true where ours is false; every other field must match.
10. A day belongs to its calendar date. A 02:14 AM punch counts on the day it happened, as in the prototype.

### service.js

```js
getDayRecords({ from, to, department, category, employeeIds, includeInactive = false })  // -> DayRecord[]
        // ordered by date, then employee ID. Leaves out days before joining, before the first date with data, and after today.
        // First date with data: the first punch, or the days off directly before it.
getDayRecord(employeeId, date)            // -> DayRecord, or null for an unknown employee or a date without data
getSummaries({ from, to, department, category })          // -> Summary[], one per date that has data
getEmployeeSummaries({ from, to, department, category, employeeIds })   // -> EmployeeSummary[], people active and joined by `to`
getInsideSeries({ date, minutes: number[], department, category })      // -> number[], people inside at each minute
getPunches({ from, to, employeeIds, machineIds, department, includeDuplicates = false }) // -> Punch[], oldest first
getReviews({ from, to, employeeIds })     // -> Review[]
createReviews({ items: [{ employeeId, date }], remark, reportedTime = null, user })      // -> number created
        // skips days that are not Incomplete or already reviewed; emits changed('attendance')
```

These functions **do not check permission or scope**: callers pass `department: scopeOf(req) || filter`, normally via `departmentFilter(req, filter)`. Results are cached; the cache clears on `changed('attendance')`, and today's records also refresh each minute. A full month for everyone must answer in under one second.

## 6. Endpoints

All paths start with `/api`. `?a&b` lists optional query filters. Text rules for each field follow the prototype's validation messages.

### Already built (main agent)

| Method and path | Access | Response |
|---|---|---|
| GET `/health` | public | `{ ok: true }` |
| GET `/bootstrap` | signed in | `{ user, role, preview, permissions, departmentScope, clock: { date, minute, demo }, departments: [{ code, name, active }], areas: [{ id, name }], machines: [{ id, name, areaId, role, status }], rules: { start, end, grace, weeklyOff, holidays, lateFrom, earlyGrace }, unreadNotifications }` |

### A — Auth and admin

`User = { id, name, email, role, department, areas, status, mustChangePassword, lastLoginAt }`

| Method and path | Access | Request | Response and notes |
|---|---|---|---|
| POST `/auth/login` | public | `{ email, password, remember }` — `email` may be the part before `@`. If several accounts share that part, the password decides; if it fits more than one, 401 asks for the full address | `{ user }` and the cookie. Wrong email and wrong password give the same 401. Deactivated: 403 `ACCOUNT_INACTIVE`, only after a correct password. Limited to 10 failures per 15 minutes per address and account |
| POST `/auth/forgot-password` | public | `{ email }` | `{ message }`, the same whether or not the account exists. No email is sent (simulated, as in the prototype) |
| GET `/auth/login-info` | public | | `{ demo, inside, total, machines: [{ name, status }] }` for the login artwork. In non-demo mode only `{ demo: false }` |
| POST `/auth/logout` | signed in | | `{ ok: true }` |
| GET `/users` | `users` V | | `{ rows: User[] }` |
| POST `/users` | `users` E | `{ name, email, role, department, areas, status, password }` | 201 `User`; `mustChangePassword` is true |
| PUT `/users/:id` | `users` E | the same without `password` | `User` |
| PATCH `/users/:id/status` | `users` E | `{ status }` | `User`. 409 `SELF` on yourself |
| POST `/users/:id/reset-password` | `users` E | | `{ temporaryPassword }`, random, shown once. 409 `SELF` on yourself |
| GET `/permissions` | `users` V | | `{ roles: { [role]: { [module]: "none"\|"view"\|"edit" } } }` |
| PATCH `/permissions` | `users` E | `{ role, module, level }` | the same. 409 `LOCKED` for Super Admin |
| POST `/permissions/reset` | `users` E | | the same, back to defaults |
| GET `/profile` | signed in | | `{ user, permissions, activity: AuditEntry[10] }` |
| PUT `/profile/password` | signed in | `{ currentPassword, newPassword, remember? }` | `{ ok: true }` and a fresh cookie; other sessions end |
| GET `/audit` `?from&to&module&user&q` | `audit` V | | `{ rows: AuditEntry[], modules: [], users: [], truncated }`, newest first, at most 5,000. A department-limited user gets only their own entries and entries that name nobody outside their department |
| POST `/audit/exports` | signed in | `{ module: "Reports"\|"Payroll Reports", title, format }` | `{ ok: true }`. Needs `reports` E or `payReports` E to match the module |
| GET `/settings` | `settings` V | | `{ rules: Rules, lateToday, exampleNet, demo: { on, employees, days, punches, auditEntries } }` |
| PUT `/settings/rules` | `settings` E | `Rules` without `staleMin`, `weeklyOff`, `holidays` | `{ rules, lateBefore, lateAfter }` |
| POST `/settings/rules/reset` | `settings` E | | the same; weekly off and holidays stay |
| PUT `/settings/weekly-off` | `settings` E | `{ days: [0] }`, at most 3 | `{ rules }` |
| POST `/settings/holidays` | `settings` E | `{ date, name }` | 201 `{ rules }`. 409 `DUPLICATE` |
| DELETE `/settings/holidays/:date` | `settings` E | | `{ rules }` |
| PUT `/settings/alerts` | `settings` E | `{ staleMin }` | `{ rules }` |
| POST `/settings/demo/clock-reset` | `settings` E, demo only | | `{ clock }` |
| POST `/settings/demo/reset` | `settings` E, demo only | `{ confirm: "RESET" }` | `{ ok: true }`; signs everyone out. Runs `seedDatabase()` |

`AuditEntry = { id, user, role, action, module, description, at, ip }`. There must always be one active Super Admin: breaking that gives 409 `LAST_ADMIN`. Outside demo mode the demo endpoints answer 404. A role preview cannot change anything its role could not.

`exampleNet` = net minutes of the worked example on the Settings screen (8 hours inside, 1 outside), from `breakDeduction`.

Someone with `users` E who is not a Super Admin gets 403 for: touching a Super Admin account or granting that role; changing their own role, department or their own role's permissions; restoring default permissions. Nobody can deactivate themselves (409 `SELF`). New passwords are at most 72 bytes, bcrypt's limit.

### B — Workforce

| Method and path | Access | Request | Response and notes |
|---|---|---|---|
| GET `/employees` | `employees` V | | `{ rows: Employee[] }`, all in scope including inactive |
| GET `/employees/options` | any of `employees attendance reports payRun paySetup payReports departments` V | | `{ rows: (EmployeeRef & { status })[] }`, by name. For pickers |
| GET `/employees/new-defaults` | `employees` E | | `{ id, deviceUserId }`, the next free numbers |
| GET `/employees/:id` | `employees` V or `attendance` V | | `{ employee: Employee, manager: EmployeeRef\|null }`. Without `employees` V: `email` and `phone` are `null` |
| POST `/employees` | `employees` E | `Employee` | 201 `Employee`. Emits `changed('attendance')` and `changed('payroll')` |
| PUT `/employees/:id` | `employees` E | `Employee`; `id` cannot change | `Employee`, same events. Audit lists the changed fields |
| PATCH `/employees/:id/status` | `employees` E | `{ status }` | `Employee`, same events |
| GET `/departments` | `departments` V | | `{ rows: [{ code, name, head: EmployeeRef\|null, description, active, total, presentToday, absentToday, leaveToday, attendancePct }] }` |
| POST `/departments` | `departments` E | `{ code, name, headId, description, active }` | 201, the same row |
| PUT `/departments/:code` | `departments` E | the same; `code` cannot change | row |
| PATCH `/departments/:code/status` | `departments` E | `{ active }` | row |

A new or changed `deviceUserId` applies to punches that arrive afterwards; raw punches keep the employee they were matched to on arrival. The employee profile page takes its history from C (`/attendance/employee/:id`) and its salary tab from E.

### C — Attendance

| Method and path | Access | Request | Response and notes |
|---|---|---|---|
| GET `/attendance/daily` `?date&department&category` | `attendance` V | | `{ date, workDay, holiday: name\|null, rows: DayRow[] }`. Search and status filter in the browser, so the status buttons can show counts |
| GET `/attendance/monthly` `?month&department` | `attendance` V | | `{ month, from, to, months: ["2026-12", ...], rows: (EmployeeSummary & { employee })[] }` |
| GET `/attendance/calendar` `?month&employeeId` | `attendance` V | | `{ month, months, firstDate, employee: EmployeeRef\|null, days: [{ date, workDay, holiday, record: DayRecord\|null, summary: Summary\|null }] }`. `record` with an employee, else `summary`; both `null` for days without data |
| GET `/attendance/calendar/:date` | `attendance` V | | `{ summary: Summary, departments: [{ code, name, attendancePct }] }`, the day pop-up |
| GET `/attendance/late` `?from&to&department` | `attendance` V | | `{ from, to, rows: DayRow[] }` |
| GET `/attendance/early` `?from&to&department` | `attendance` V | | the same |
| GET `/attendance/incomplete` `?from&to&department` | `attendance` V | | `{ from, to, rows: (DayRow & { lastValid: { minute, direction }\|null })[] }`, reviewed and pending |
| GET `/attendance/day` `?employeeId&date` | any of `attendance live dashboard payRun` V | | `DayDetail = { employee, record, review, timeline: TimelineItem[], rules: { breakMin, breakMode, breakAfter }, now: { date, minute } }` |
| GET `/attendance/employee/:id` `?days=30` | `employees` V or `attendance` V | | `{ summary: EmployeeSummary, today: DayRecord, rows: DayRow[] }`, newest first. `days` at most 92 |
| POST `/attendance/reviews` | `attendance` E | `{ employeeId, date, remark, reportedTime }` | 201 `Review`. 409 `NOT_INCOMPLETE` or `ALREADY_REVIEWED`. Remark at least 5 characters |

`from`–`to` may span at most 92 days, and dates after today are cut to today. There is **no** endpoint that edits or deletes a punch.

### D — Devices and notifications

| Method and path | Access | Request | Response and notes |
|---|---|---|---|
| GET `/machines` | `machines` V | | `{ rows: (Machine & { connection, punchesToday })[] }` |
| GET `/machines/:id` | `machines` V | | `{ machine: Machine & { connection }, stats: { punchesToday, employeesToday, waiting: number\|null }, errors: [{ at, code, message }], punches: (Punch & { employee })[], syncs: [{ id, at, records, status }] }`. `punches` = today, newest first, duplicates included. `waiting` = punches still on the device, `null` when unknown or for a department-scoped role. A punch from an unknown device user has `employee: null` and `deviceUserId` |
| POST `/machines` | `machines` E | `{ id, name, serial, location, areaId, floor, type, role, direction, apiDeviceId, connection }` | 201 `Machine` |
| PUT `/machines/:id` | `machines` E | the same; `id` cannot change | `Machine`. Emits `changed('attendance')` |
| PATCH `/machines/:id/enabled` | `machines` E | `{ enabled }` | `Machine` |
| POST `/machines/:id/reconnect` | `machines` E, demo only | | `Machine`, now Sync Pending |
| GET `/areas` | `areas` V | | `{ rows: [{ id, name, floor, zone, active, machines: Machine[], insideNow, punchesToday, employeesToday }] }` |
| POST `/areas` · PUT `/areas/:id` | `areas` E | `{ name, floor, zone }` | 201 / 200 row |
| GET `/integration` | `integration` V | | `{ settings: { baseUrl, authType, tokenSet, tokenTail, frequency, enabled }, connection: { label, tone }, lastSuccessAt, nextSyncAt, totals: { received, processed, failed, duplicates }, machines: Machine[], syncs: SyncLog[] }`. The latest 200 syncs |
| PUT `/integration` | `integration` E | `{ baseUrl, authType, frequency, enabled, token? }` | the same. Blank token keeps the old one. The token is never sent back |
| POST `/integration/test` | `integration` E | | `{ ok, latencyMs, message }` |
| POST `/integration/sync` | `integration` E | | `SyncLog`. 409 `SYNC_RUNNING` |
| GET `/notifications` `?limit` | signed in | | `{ rows: [{ id, category, title, body, link, at, read }], unread }`, newest first, limit 200 by default |
| POST `/notifications/:id/read` | signed in | | `{ unread }` |
| POST `/notifications/read-all` | signed in | | `{ unread: 0 }` |

`SyncLog = { id, startedAt, completedAt, trigger, received, processed, failed, duplicates, status, note, machines: [{ machineId, received, status }] }`

**How punches arrive.** `integration/ingest.js` is the only writer of `PunchEvent`. It asks the machine's adapter for `(lastSyncedAt, now]`, saves new events, ignores repeated `deviceEventId`s, moves `lastSyncedAt` forward and emits `changed('attendance')`. An Online machine without a backlog streams: `startDeviceScheduler()` pulls it about every 15 seconds. A reconnected machine has a backlog until a sync fetches it; punches made after the reconnection stream normally. Only `adapters/simulator.js` may read `SimulatedPunch`. The adapter interface is documented in `integration/adapters/index.js`.

Notifications are read per user. They are filtered by the module they belong to and by department scope. `link` is a client address (section 8). The scheduler adds "Machine Offline" once when an enabled machine has sent nothing for `staleMin` minutes *and* its connection is not Online.

### E — Payroll

```ts
PayRecord {                                    // made only by payroll/engine.js
  employee: EmployeeRef & { joinDate }, month, salaryId, type, templateId, templateName,
  gross, basisDays, dailyRate, hourlyRate,
  attendance: { calendarDays, workDays, present, half, halfOff, paidLeave, unpaidLeave, absent, incomplete, incompletePending,
                late, early, workHours, notJoined, upcoming, overtimePending },
  paidDays, earnings: PayLine[], deductions: PayLine[],
  overtimeHours, overtimeAmount, totalEarnings, totalDeductions, rounding, net,
  flags: [{ level: "block"|"warn"|"info", message }],
  status: "Not Generated"|"Calculated"|"Needs Review"|"Approved"|"Processed"|"Paid",
  frozen, snapshotAt, paymentMethod, bankMasked,
  payslip: { number, at }|null, payment: { at, reference, method }|null }
PayLine      { code, name, amount, adjustmentId? }   // codes: component codes, WAGES OT ADJ LOP ATT LATE EARLY ADV LOAN PF ESI PT
PayTotals    { employees, gross, earnings, deductions, overtime, overtimeHours, net, needsReview, approved, processed, paid }
Run          { month, status, generatedBy, generatedAt, calculatedAt, approvedBy, approvedAt, processedAt, paidAt, log: [{ at, by, description }] }
Salary       { id, employeeId, effectiveFrom, type, templateId, gross, daily, hourly, otEligible, otMultiplier, paymentMethod,
               bank, accountLast4, ifscMasked, bankMasked, pf, esi, pt, status, reason, changedBy, changedAt }
Template     { id, name, type, appliesTo, components: [{ code, name, basis, value }], employees }
Adjustment   { id, employee: EmployeeRef, month, type, kind: "earn"|"ded", amount, description, remarks, status, createdBy, createdAt, locked, canApprove,
               history: [{ at, by, what }] }
OvertimeRow  { employee: EmployeeRef, date, holiday, exit, potentialHours, approvedHours, multiplier, hourlyRate, amount, status, remarks }
```

| Method and path | Access | Request | Response and notes |
|---|---|---|---|
| GET `/payroll/months` | any payroll module V | | `{ rows: [{ month, status, inProgress, locked }], current, previous }`: months with a run, plus the previous and current month |
| GET `/payroll/dashboard` `?month` | `payroll` V | | `{ month, status, activeEmployees, totals: PayTotals, flow: [{ label, count }], departments: [{ code, name, earnings, net }], impact: { present, absent, leave, unpaid, late, overtimeHours, exceptions }, activity: AuditEntry[7] }`. Totals only, no individual pay |
| GET `/payroll/templates` | `paySetup` V | | `{ rows: (Template & { example: PayLine[]\|null })[] }`, example at ₹25,000 |
| POST `/payroll/templates` · PUT `/payroll/templates/:id` | `paySetup` E | `{ name, type, appliesTo, components }` | 201 / 200 `Template` |
| POST `/payroll/templates/preview` | `paySetup` V | `{ components, gross }` | `{ lines: PayLine[], error }` |
| POST `/payroll/templates/:id/assign` | `paySetup` E | `{ department, category, effectiveFrom }` | `{ assigned }` |
| GET `/payroll/salaries` | `paySetup` V | | `{ rows: [{ employee, salary: Salary\|null, templateName }], missing, earliestMonth }`, active employees |
| GET `/payroll/salaries/:employeeId` | `paySetup` V | | `{ employee, current: Salary\|null, upcoming, history: Salary[], breakdown: PayLine[], dailyRate, hourlyRate, latest: PayRecord\|null, defaults, earliestMonth, lockedUpTo, payroll: [{ month, status, totalEarnings, totalDeductions, net }] }` |
| POST `/payroll/salaries/:employeeId` | `paySetup` E | `Salary` fields plus `accountNumber`, `ifsc` | 201 `Salary`. Always a new row; only the last 4 digits are kept. Changing the bank needs a new account number and drops the old IFSC. 409 `MONTH_LOCKED` |
| POST `/payroll/salaries/:employeeId/preview` | `paySetup` V | `{ type, templateId, gross, daily, hourly, otMultiplier }` | `{ lines, dailyRate, hourlyRate, overtimeRate, error }` |
| GET `/payroll/runs/:month` | `payRun` V | | `{ run: Run\|null, status, totals, rows: PayRecord[], missing: EmployeeRef[], leftOut: EmployeeRef[], exceptions: [{ employeeId, days: [{ date, type }] }], absentPolicy, pendingAdjustments, duplicates, unusual, eligible }` |
| POST `/payroll/runs/:month/generate` | `payRun` E | | 201, the same. 409 `ALREADY_GENERATED` |
| POST `/payroll/runs/:month/recalculate` | `payRun` E | | the same. From Draft or Calculated |
| POST `/payroll/runs/:month/submit` | `payRun` E | | the same → Under Review |
| POST `/payroll/runs/:month/reopen` | `payRun` E | | the same → Draft. Only from Under Review |
| POST `/payroll/runs/:month/approve` | `payApprove` E | | the same → Approved; freezes every record. Only from Under Review. 409 `NEEDS_REVIEW` with the names in `message`, `MONTH_NOT_COMPLETE` |
| POST `/payroll/runs/:month/reverse` | **Super Admin, not previewing** | `{ reason }`, at least 10 characters | the same → Under Review. Only from Approved. Corrections raised for this month become Rejected, because the next approval pays the current figures in full. 409 `ALREADY_PAID`; 409 `CORRECTION_LOCKED` when an approved correction is already part of another approved payroll |
| POST `/payroll/runs/:month/process` | `payRun` E or `payslips` E | | the same → Processed; numbers the payslips |
| POST `/payroll/runs/:month/pay` | `payRun` E | `{ date, reference }` | the same → Paid. Only from Processed |
| POST `/payroll/runs/:month/exceptions` | `payRun` E **and** `attendance` E | `{ employeeIds, remark }` | `{ reviewed }`, through `createReviews()` |
| GET `/payroll/records/:month/:employeeId` | `payRun` V, `paySetup` V or `payslips` V | | `{ record: PayRecord, changed: { net, difference }\|null, days: [{ date, record: DayRecord\|null, treatment }]\|null, policy, pendingDays: [{ date, type }] }`. `changed` = what a frozen record would be today; it also has `corrected`, the amount already carried to other months |
| POST `/payroll/records/:month/:employeeId/approve` | `payApprove` E | | `PayRecord`, frozen. Run must be Calculated or Under Review |
| POST `/payroll/records/:month/:employeeId/correction` | `payRun` E | | 201 `Adjustment` in the next open month. The server works out the amount |
| GET `/payroll/overtime` `?month` | `payRun` V | | `{ month, locked, rows: OvertimeRow[], policy: { min, block } }` |
| PUT `/payroll/overtime/:employeeId/:date` | `payRun` E | `{ status: "Approved"\|"Rejected", hours, remarks }` | `OvertimeRow`. Hours at most the potential, which the server recalculates, compared at two decimals; entering that maximum approves the exact potential |
| POST `/payroll/overtime/approve` | `payRun` E | `{ month, items: [{ employeeId, date }] }` | `{ approved, hours }`, full potential hours |
| GET `/payroll/adjustments` | `payRun` V | | `{ rows: Adjustment[] }` |
| POST `/payroll/adjustments` · PUT `/payroll/adjustments/:id` | `payRun` E | `{ employeeId, month, type, amount, description, remarks, status: "Draft"\|"Pending Approval", confirmed }` | 201 / 200 `Adjustment`. `confirmed` is required for Unpaid Leave and Attendance Adjustment. 409 `MONTH_LOCKED` |
| POST `/payroll/adjustments/:id/decide` | `payRun` E | `{ status: "Approved"\|"Rejected" }` | `Adjustment`. 409 `SAME_PERSON` when approving your own |
| GET `/payroll/payslips` `?month` | `payslips` V | | `{ month, status, rows: PayRecord[] }`, frozen records only |
| GET `/payroll/payslips/:month/:employeeId` | `payslips` V | | `{ record: PayRecord, statutoryConfigured, period: { from, to } }`. 409 `NOT_PROCESSED` |
| POST `/payroll/payslips/:month` | `payslips` E | `{ employeeId? }`, all when missing | `{ generated }`. Run must be approved |
| POST `/payroll/payslips/:month/:employeeId/downloaded` | `payslips` V | | `{ ok: true }`; writes the audit entry for a payslip PDF, which the browser makes |
| GET `/payroll/reports/:id` `?month&year&department&employeeId&status` | `payReports` V | | `{ title, columns, rows, chart, months, years, employees }`, same table shape as F's reports. `id`: `summary emp dept attded ot lop adv loan net paystat` |
| GET `/payroll/settings` | `paySettings` V | | `PayrollSettings` as `defaultPayrollSettings()` in `shared/src/constants.js` |
| PUT `/payroll/settings/:section` | `paySettings` E | the fields of `period`, `attendance`, `overtime`, `salary` or `statutory` | `PayrollSettings` plus `impact`, the effect on open payroll |

**Status flow.** Not Generated → Calculated → Under Review → Approved → Processed → Paid. Reopen goes Under Review → Draft, then Recalculate → Calculated; a Draft cannot be submitted directly. Run steps, templates and payroll settings belong to the whole company: 403 for a department-limited user. Any other step is 409 `WRONG_STATUS`. Two people acting at once: the second gets 409.

**Salary engine**, `payroll/engine.js`, pure:

```js
attendanceForPay({ employee, month, records, reviews, overtime, settings, rules, today })   // -> PayInput
computePay({ employee, month, input, salary, template, adjustments, settings })             // -> PayRecord figures
componentAmounts(components, gross)                                                         // -> PayLine[]
```

It reads days from C's `getDayRecords()` and never works out attendance itself. The order of steps and rounding follows `payAtt`, `payCompute` and `compsFor` in the prototype and must reproduce `golden-payroll.json` to the paisa. One exception: month hours exactly on a rounding tie are always rounded up, where the prototype depended on floating-point noise. That adds 0.01 h (₹0.95) for two hourly employees in the demo's December. Statutory deductions apply only when `on` **and** `verified`; switching one on without verifying it is a 400.

### F — Insights

| Method and path | Access | Response and notes |
|---|---|---|
| GET `/dashboard` `?date&department&category` | `dashboard` V | `{ date, previousDate, now: { date, minute }, summary: Summary, previous: Summary\|null, live: Summary, previousInside: number\|null, history: Summary[7], insideSeries: number[], departments: [{ code, name, present, total, attendancePct }], machines: [{ id, name, areaId, role, status, employeesToday, punchesToday }], recent: (Punch & { employee })[10], people: PresenceRow[], lastReceivedAt, notSynced }` |
| GET `/dashboard/trend` `?range=today\|7\|30\|custom&from&to&department&category` | `dashboard` V | `today`: `{ kind: "today", points: [{ minute, inside, arrived }], live: Summary }`; otherwise `{ kind: "days", days: Summary[] }`, working days only |
| GET `/live` | `live` V | `{ now, total, counts: { inside, outside, verify }, areas: [{ id, name, inside }], lastReceivedAt, machinesOnline, machinesTotal, notSynced, rows: PresenceRow[] }`. `notSynced: [{ id, name, areaId, role, status, lastSyncedAt }]` |
| GET `/reports/:id` `?from&to&department&employeeId&areaId` | `reports` V | `{ title, from, to, note, columns: [{ key, label, type, align, digits? }], rows: [{ key, ...values }], chart: { type, stacked, horizontal, labels, sets: [{ label, tone, data }] }\|null }`. `id`: `daily monthly employee dept late early hours occ machine inc`. 400 on `employeeId` when `employee` has none |
| GET `/search` `?q` | signed in | `{ groups: [{ label, items: [{ kind, id, title, subtitle, link, date? }] }] }`. Each group needs its own module: employees, attendance, departments or employees, machines, attendance |

`PresenceRow = { employee: EmployeeRef, state, status, since, lastOut, lastOutMachineId, lastEvent, delayed, punches, issue: { type, message }|null }`

Report column `type`: `text date time duration number percent money status`. The client formats by type, so screen, CSV, Excel and PDF agree. `tone` is a key of `COLORS`. Searching inside a report happens in the browser.

## 7. Server building blocks

| Import from `core/` | Use |
|---|---|
| `auth.js` | `requires(module, level)`, `requiresAny([m, l], ...)`, `can(req, m, l)`, `scopeOf(req)`, `departmentFilter(req, asked)`, `assertInScope(req, employee)`, `setSession`, `clearSession` |
| `validate.js` | `parse(schema, input)` with `z`, `zDate`, `zMonth`, `zFilter` |
| `errors.js` | `badRequest(message, fields)`, `forbidden()`, `notFound()`, `conflict(message, code)` |
| `clock.js` | `clock.now()` → `{ date, minute, at }`. **Never `new Date()` for business time** |
| `settings.js` | `getRules()`, `getPayrollSettings()` |
| `audit.js` | `audit(req, action, module, description)`, `notify({ category, title, body, link, employeeId, module })`, `visibleNotifications(req, ids)` |
| `bus.js` | `changed('attendance'\|'payroll')`, `onChanged(topic, fn)` |
| `ids.js`, `passwords.js`, `secrets.js` | `nextId(prefix)`, `hashPassword`, `encrypt` |

Rules: every route has an access check, also when the menu hides it. Every change writes an audit entry worded as in the prototype, without secrets. Express 5 catches errors in async handlers. `PunchEvent` and `AuditLog` refuse updates and deletes.

**Imports between parts** are limited to: `attendance/service.js` and `isWorkDay`, `holidayOn`, `eventDirection`, `breakDeduction` from `attendance/engine.js` (everyone), and `integration/scheduler.js` (the server start; `whilePaused` for the demo reset).

## 8. Client building blocks

- `components/index.js`: `Table Modal useModal toast Chart ExportButtons PageHead Card Kpi Badge StatusBadge PresenceBadge EventBadge Person Avatar Field Button IconButton Tabs Segmented Note Empty Loaded KeyValues Mini Bar Ring Legend Select SearchInput DateInput DepartmentSelect AreaSelect CategorySelect …`. Usage is in the comment above each one.
- `app/AppContext.jsx`: `useApp()` → bootstrap data, `can()`, `departmentName()`, `areaName()`, `machineName()`; `useNow()`.
- `lib/query.js`: `useApi(path, params, options)`, `useAction(fn, { success })`. Live screens pass `{ refetchInterval: LIVE_MS }`.
- `lib/useFilters.js`: filters live in the address, so links can open a page already filtered. Names are fixed: `date from to month department designation category status q area employee tab`.
- `app/crumb.js`: detail pages call `useCrumb(name)`.
- Style with the prototype's class names in `styles/theme.css`. Colours come from CSS variables so both themes work. Text and values are rendered by React, never as raw HTML.

**Addresses:** `/dashboard /live /employees /employees/:id(?tab=salary) /departments /attendance/{daily,monthly,calendar,late,early,incomplete} /machines /machines/:id /areas /reports(?report=hours) /payroll /payroll/{structure,salaries,run,calculation,overtime,adjustments,payslips,reports,settings} /notifications /integration /users /audit /settings /profile`

`status=attended` on the daily page means "Present (all)". `tab=inside|outside|verify` on the live page.

**Components one part offers to others:**

| Component | From | Used by |
|---|---|---|
| `attendance/DayModal.jsx` → `<DayModal employeeId date />` | C | B, E, F |
| `attendance/Timeline.jsx` → `<Timeline detail />`, `<DayExplanation detail />`; `detail` = `DayDetail` | C | B, E, F |
| `live/EmployeeModal.jsx` → `<EmployeeModal employeeId />` | F | F |
| `payroll/SalaryTab.jsx` → `<SalaryTab employeeId />` | E | B |
| `notifications/BellMenu.jsx`, `search/GlobalSearch.jsx` | D, F | shell |
| `auth/LoginPage.jsx` → `<LoginPage message onSignedIn />`, `auth/ChangePasswordPage.jsx` → `<ChangePasswordPage onChanged />` | A | shell |

## 9. Seed and tests

- `npm run seed` fills an empty database for today; `-- --reset` replaces it. Core data comes from `server/src/seed`. Parts fill in their own hooks, run in this order: `integration/seed.js` (D), `audit/seed.js` (A), `notifications/seed.js` (D), `payroll/seed.js` (E). Each gets `{ today, now }`.
- **Answer key.** `server/test/fixtures/golden-*.json` holds what the prototype's own code calculates on 2026-12-29 at 03:40 PM. Engines must reproduce it. Never edit these files; `npm run golden` recreates them.
- `server/test/helpers.js`: `useDatabase()` gives each test file its own database at that moment; `await as('hr')` gives a signed-in caller. `client/src/test/render.jsx`: `renderPage()` with a fake server. `client/e2e/lib.mjs`: real Chrome.
- Each part tests at least: every endpoint for a role that may and a role that may not use it; department scope; validation; the figures against the answer key.

## 10. Differences from the prototype

Deliberate, because data now lives on a shared server:

1. The demo clock starts at 03:40 PM when the data is seeded and is reset with the button, not at each login.
2. Reading a notification marks it for that user only.
3. A Department Manager without a department sees nothing. The prototype fell back to Production.
4. Only the last 4 digits of an account number and the last 4 characters of the API token are ever shown; the token is encrypted.
5. The user menu has a System / Light / Dark choice. The prototype only followed the system.
6. Reviewing attendance exceptions from payroll also needs permission to change attendance.
7. An approved payroll is only reachable through Under Review.
8. The notification category tick boxes in Settings → Alerts did nothing in the prototype. They are shown ticked and disabled.

**Decided by the owner.** These replace the prototype's behaviour:

| # | Rule |
|---|---|
| Q1 | A `Half Day` on a weekly off or holiday costs a monthly or contract employee **nothing**. It still counts in `attendance.half`, and is also counted in `attendance.halfOff`; the deduction and `paidDays` use `half - halfOff`. Daily wage staff are still paid half a day for it |
| Q2 | When deductions exceed earnings the flag reads "Deductions exceed earnings — net capped at ₹0; ₹X not recovered", with the real amount. HR can raise an adjustment. Nothing is carried automatically |
| Q3 | `GET /payroll/runs/:month` returns `leftOut`: inactive employees who attended at least one day that month and have no frozen record. The payroll screen shows them as a warning. No leaving date yet |
| Q4 | Whoever created or last edited an adjustment cannot approve it: 409 `SAME_PERSON`. They may still reject it. Compare user IDs (`createdById`, `updatedById`), never names; a role preview does not change who the person is. This includes corrections, and the button is hidden with an explanation when `canApprove` is false |
| Q5 | Read-only has no access to Payroll Reports by default |

Where Q1 or Q2 changes a figure or text in `golden-payroll.json`, the test must name the affected employees and show that nothing else differs.
