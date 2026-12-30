# Weekly Report Dashboard

A client-side PWA for tracking weekly status updates across multiple projects (Current/Closed), with per-project reports. No backend, no build step, no package.json — plain HTML/CSS/JS.

## Files

- `index.html` — app shell/markup
- `app.js` — all app logic and state management (DOM-driven, no framework)
- `styles.css` — styling
- `sw.js` — service worker; lists cached assets in `ASSETS` — keep in sync if files are added/renamed
- `manifest.webmanifest` — PWA install metadata
- `icon.svg` — app icon
- `week-templates.json` — editable master task plan, generated from the team's Google Sheet
  and organised into 5 phases (Kickoff, Staging Deployment, Production Deployment, Training
  and Use-Cases, Go Live). Each task carries `offsetByCycle` — its completion day offset from
  kickoff per cycle length. See "Master plan and cycle length" below.
- `demo-data/` — optional demo datasets; `index.json` lists what Settings offers
- `supabase-config.json` — Supabase URL + anon key; unused while sign-in is the local demo gate
- `supabase/schema.sql` — run once in the Supabase SQL editor to create tables, RLS and stats
- `tools/import-sheet.py` — re-import the master plan from the Google Sheet, with an alignment guard
- `plan-engine.js` — the shared scheduling engine (offsets, interpolation, week bucketing)
- `tools/generate-weekly-report.js` — plan generator and validator; `--artifacts` writes `artifacts/`
- `build-standalone.py` — bundles everything into `weekly-report-dashboard.html`
- `weekly-report-dashboard.html` — generated single-file build (do not edit by hand)

## Sign-in: email only, no list

Any `@webengage.com` address is let in (`ALLOWED_EMAIL_DOMAIN`). **No password, no role and no
list of people.** The greeting comes from the address itself — `userDisplayName()` turns
`name.surname@webengage.com` into "Name Surname" — which is why no stored names are needed. A
new joiner needs no commit and no deploy: they sign in on their first day.

`allowed-users.json` was removed on 21 October 2026, two weeks after it replaced
`roles-config.json` and its password hashes. With no server the check runs in the browser, so
**any list it compares against must be downloaded first**: the file was fetched before the
sign-in screen appeared and anyone could read it at its URL. It also protected nothing — each
person's data lives in their own browser under `USER_DATA_PREFIX` + their email, so an
unexpected address starts an empty dashboard rather than reading someone else's. It published
the team's addresses in exchange for nothing. Hashing the addresses would only have raised
reading them from "open the URL" to "run a script", since company addresses are
firstname.lastname.

A stored session is re-checked against the domain on every load, so a session saved under
another domain stops working rather than living for ever.

This is a **gate, not security**: anyone can type any company address, including one that is not
theirs, and DevTools steps straight past it. Any employee can open the tool, which costs nothing
while nothing is shared. **The day projects are shared between people** (in `BACKLOG.md`, and
blocked on a database) access control starts mattering, and only a server can both hide the list
and enforce it — `README-supabase.md` sketches it, `supabase/schema.sql` is written, and roles
would return with it.

Removed with the lists, 7 and 21 October 2026: password fields and SHA-256 checks, `ROLES` /
`ROLE_LABELS` / `PERMISSIONS`, `can()` / `requirePermission()` / `applyRolePermissions()`, every
`data-requires` attribute, 21 permission guards, `state.settings.role`, the role label under the
name in the header, Settings → Change password / Users & Roles, `tools/hash-password.py`, and
`findConfiguredUser()`.

**`TEAM_ROLES` is unrelated** — OBM, TSS, CSM and so on are job titles on a project's team, not
access levels, and they stay.

## Shared projects via Supabase (Google sign-in, three roles)

Project `dkiqptehifzxwejsduhy`; URL + publishable key in `supabase-config.json`. Setup and the
permission table are in `README-supabase.md`; `supabase/schema.sql` is the source of truth for
who may do what (RLS), the app only mirrors it. Empty config → the local email gate above.

**Tables**: `profiles` (role: `user` | `manager` | `admin`), `wr_projects` (one row per project:
`project` JSONB + `updates` JSONB array of its weeks, `owner_id`, `updated_at`),
`wr_project_shares` (project_id, email, `read`|`edit` — by email, so it works before the person
signs in), `wr_activity_log` (written by triggers; feeds `admin_usage()`).
`wr_role_assignments` (email → user|manager|admin; people with no row are Team members too) is the record of roles: it
is read by `handle_new_user` at sign-up and written only by `assign_role(email, role)`, which
also updates `profiles.role` for anyone already signed in, so roles can be given before a person
first signs in. `set_user_role()` (the Users & usage dropdown) goes through it too. Seeded with
three managers via `on conflict do nothing`, so re-running `schema.sql` never undoes an in-app
change. UI: Settings → People & roles (`loadRoleAssignments` / `assignRole` / `removeRole` → `remove_role()`); Team members can be listed ahead of sign-in too.
`wr_team_members` (manager_email, member_email) is a manager's team: `manages(owner_email)` gives
that manager full access (update/delete policies, and shares via `owns_project`) to those
people's projects (see, edit, delete, share). Managers have no default access to anyone
else's projects — only their own, their team's, and shares. Written only by the admin via
`add_team_member` / `remove_team_member`; `list_team_members()` returns all teams to the admin
and a manager's own team to that manager (the app loads it into `cloud.team` at sign-in and
marks those projects `"owner"` in `cloud.access`). UI: Settings → Teams (`loadTeams`).
Policies compare the row's own columns (`owner_id`, `owner_email`), never look the row up in
`wr_projects` — that lookup can't see a row being inserted and broke every non-admin insert.
The `wr_` prefix exists because this Supabase project already held an unrelated `projects`
table (uuid ids) and a `profiles` table from an earlier setup; `schema.sql` upgrades `profiles`
in place and never touches the old `projects`. Supabase Auth: Google provider (client in GCP
project `global-incline-501907-m0`, Internal consent screen); Site URL must be the bare URL —
a stray "Site URL: " prefix once made every callback 500.

**Sync model** — the app still works on `state.projects` / `state.updates` in memory.
`loadCloudProjects()` fills them from `wr_projects` and snapshots each project's JSON into
`cloud.synced`; `saveState()` → `scheduleCloudSave()` (1s debounce) → `pushCloudChanges()`
diffs against the snapshots and inserts / updates / deletes only what changed. Updates are
conditional on `updated_at` (optimistic concurrency): a concurrent save by someone else makes
ours affect 0 rows, and the app reloads instead of overwriting. Changes to a project the person
may not edit/delete are reverted from the snapshot, not sent (`restoreProject`).

**Policies must not look up the row they guard (Dec 2026 bug).** The `wr_projects` policies
compare the row's own `owner_id` with `auth.uid()`. They used to call `can_read_project(id)`,
which queries `wr_projects` — and a query cannot see a row its own statement is inserting, so
every non-admin's `insert … select` failed with "new row violates row-level security policy".
Admins passed through `is_admin()`. **Projects created here and not yet accepted** are kept by id
in localStorage (`wr-pending-creates`, per user) and carried through `loadCloudProjects()`, so a
reload no longer wipes them; failed pushes retry every 30s and the banner no longer says
"reload to retry" (a reload re-reads the server's copy).

`cloud.ready` gates every push until the first load finishes, so leftover local-only data can
never be uploaded at sign-in. Refresh happens on window focus and every 60s, skipped while
anything is unsynced or an input has focus.

`canEditProject` / `canDeleteProject` / `canShareProject` drive the UI: `renderProjectAccess()`
(called from `renderAll`) sets `.is-readonly` on the project and week screens (CSS makes
inputs inert and hides edit/add/delete controls), the owner line, and the Share button.
`carryForwardOverdueTasks()` skips view-only projects. Admin sees Settings → Users & usage
(`admin_usage()`, role picker via `set_user_role()`).

Not shared: the master plan (`state.weekTemplates`) and settings stay per browser.
`build-standalone.py` strips the supabase-js tag; the single file is always local-only.

## Import from sheet (existing weekly reports)

Project page → **⬆ Import from sheet** (`openImportDialog`, editors only). **Switched off for now** (the button carries `hidden` in `index.html`) until it has been tried on real sheets — remove the attribute to turn it on. People kept weekly
reports in their own sheet layouts — **there is no template, by the user's decision; this tool is
the standard** — so the import needs only a task column and a status column, and does not
recreate the old sheet: the project is created with the standard plan first, and the sheet
updates that plan's tasks (status, owner, comments, completed date).

- Reads .xlsx/.xls/.csv in the browser with SheetJS, **loaded on demand** from cdnjs
  (`XLSX_URL`, ~880 KB) so normal page loads do not pay for it. Not in `sw.js` ASSETS.
- Header row = the row in the first 30 that names the most known fields; columns are guessed
  by `IMPORT_FIELDS` patterns (status guessed before task, so "Task status" is status) and kept
  by **header name**, so "All tabs" lines up tabs whose columns moved. Default tab = the last
  one (newest week); "All tabs" applies rows in order, later tabs winning.
- Status words → app statuses in `mapImportStatus` (negatives first: "not done" ≠ "done");
  unknown words leave the status unchanged. Dates: Excel serials, ISO, day-first d/m/y, "12th Nov".
- Matching (`suggestMatch`): normalised words with stems and synonyms (`IMPORT_SYNONYMS`:
  integration/config/install → setup, meeting → call), exact/contains/word-overlap, ≥0.5 to
  suggest, <0.85 flagged "Check"; domain column narrows ties. A title that exists in several
  places (SDK Set Up per platform, Email setup in staging and production) is offered as one
  "all N" option plus each individually. Forwarded copies are never targets.
- **Word reports (.docx)** — the team's real reports are Google Docs, one table per week
  ("Weekly Status Report (23/1 - 31/1)") with label rows and bullet sections. `readDocxReport()`
  (JSZip, loaded on demand) turns "What we've accomplished" bullets into completed rows dated to
  the week's end, "What's blocked" into blocked, "What's next" into pending, one-line items
  ("Dashboard Demo: TBD") into their own rows, and Project name / Platforms / Kick-off / Go-live
  into `importState.meta`, shown above the rows with a warning if the report names a platform
  the project's scope lacks. Weeks apply in order. Tested on the Sternx report (7 weeks).
- Sentence matching: stopwords, `mentionedPlatforms()` ("for Android and iOS" → those tasks,
  as an `ids:` value), and task-name coverage inside a sentence capped at 0.8 so it shows as
  "Check". **The importer's scorer is `importSimilarity`** — it was once called `similarity`,
  which collided with the template-sync function of that name further down the file and was
  silently replaced by it (function declarations hoist; the last one wins).
- **Completed is final in an import too**: a later row never reopens a completed task (one
  completed in the app included), and a second "completed" keeps the first date.
- Status words: future tense ("will be done", "needs to") is pending, "on going" in progress.
- Unmatched rows are skipped by default; "+ Add as a new task" appends to the current week.
  Apply is one ordinary edit (`saveState`), synced like any other.

## Master plan and cycle length

`week-templates.json` carries a `version`, mirrored by `WEEK_TEMPLATE_VERSION` in `app.js`.
**Bump both whenever the plan changes**: a browser stores the plan it first loaded, and without
a version change it keeps that copy for ever — after the move to the sheet, a stale copy had no
offsets, so every task resolved to N+0 and piled into week 1. `templatesAreCurrent()` re-seeds
on a version change, or when a stored task is missing offsets.

`week-templates.json` is generated from the team's Google Sheet (its URL is in `source`), which
has one tab per planned cycle length — **Week 4, Week 6, Week 12** — holding the *same* 86 tasks
with different timings. Each task carries `offsetByCycle`, the completion date as a day offset
from kickoff per cycle: `{"4": 10, "6": 15, "12": 35}` for Android event tracking (elastic)
versus `{"4": 5, "6": 5, "12": 5}` for SDK setup (fixed — and pinned, see below). Elasticity is therefore data, not
a rule the code applies — `elastic` on a task is just "this offset varies", derived on edit.

**Re-importing the sheet:** `python3 tools/import-sheet.py` checks it and reports drift without
writing; `--write` rewrites `week-templates.json` and `app.js`'s `WEEK_TEMPLATE_SEED`. Then bump
`version` and `WEEK_TEMPLATE_VERSION` so browsers re-seed, and re-run `build-standalone.py`.

Rows are matched across tabs **by position**, not by title, because the tabs have drifted apart
on wording. The importer refuses to run if the positions stop agreeing — a row inserted into one
tab alone would otherwise pair every task below it with another task's offsets, silently. Wording
drift is only a warning; `Week 4`'s wording wins.

The scheduling rules live in **`plan-engine.js`**, loaded as a plain script by the browser and
required as a module by `tools/`, so the dashboard and the generated artifacts cannot drift
apart. `tools/generate-weekly-report.js` builds a plan for any cycle and validates it;
`--artifacts` writes `artifacts/task_registry.json`, `interpolation_test.json` and
`sample_5_week_report.json`. Re-run it after changing the master plan.

`resolveTaskOffset()` returns the offset for the project's cycle: exact when a tab exists,
linearly interpolated between the two nearest when not (8 weeks sits between the 6- and
12-week plans), scaled from the nearest outside the range. A new cycle length needs no edit.

`generateWeeklyPlan()` files each task into the week containing kickoff + offset, so **every
task appears at every cycle length** and the dates are the sheet's own. A week with nothing due
would show as empty, which would reflect a real gap in the plan rather than a bug; with the
current sheet no cycle from 2 to 12 weeks has an empty week.

### Weeks start on the kickoff date, then go their own way

**Week 1 begins on the project's kickoff date, not on the Monday of the calendar week it falls
in.** A project starting Wednesday 30 September runs Wed–Tue: 30 Sep–6 Oct, 7–13 Oct, 14–20 Oct,
21–27 Oct, 28 Oct–3 Nov, go-live 3 November. Every project is anchored this way whatever weekday
it starts on, and `computeGoLiveDate()` is kickoff + weeks×7 − 1, which already agreed.

Five places anchored weeks and all five now use the kickoff: `generateWeeklyPlan`, the first week
of "+ Add week from template" and of "+ New report", and the re-dating done when the cycle length
changes. `mondayOnOrBefore` and `mondayOnOrAfter` were deleted with the last of
their callers; `tools/generate-weekly-report.js` anchors identically, since the whole point of
the shared engine is that the app and the generated artifacts cannot disagree.

Because week 1 now starts at the kickoff, **`lead` is structurally 0** and is passed as a
literal. It stays in the engine's signature so a caller that anchors differently still gets right
answers. That also retires the reason `fixedWeek` pinning was load-bearing: with the old Monday
anchor, `lead` pushed an N+5 task into week 2 for any project starting Wednesday or later. N+5
and N+10 now land in weeks 1 and 2 on their own, so the pin states intent rather than correcting
for the calendar — verified, SDK Set Up → week 1 and User Tracking → week 2 on a Wednesday start.

#### `kickoffDate` seeds the schedule; it does not own it

The kickoff is **the date of the kickoff call**, and the report prints it as that. It seeds week 1
when a project is created, and after that the two are allowed to diverge: a call on the 15th with
delivery beginning on the 19th is an ordinary thing to want to record, and correcting the call
date months later must not drag a plan people have been working to back onto it.

So **nothing schedules off `project.kickoffDate` any more.** `projectAnchorDate(project)` returns
the first week's `weekStart`, falling back to the kickoff only when a project has no weeks yet,
and every calculation reads that: `computeProjectGoLive`, the go-live preview on the details form,
and the re-dating in `saveProjectDetails`. Saving the details form treats only a **cycle-length**
change as a re-date; editing the kickoff field writes `kickoffDate` and touches nothing else.

Week dates are moved in one place only, the week editor on Project Reports, where changing a
week's start cascades the same offset onto every later week via `shiftWeeksFrom()`. That function
deliberately leaves `kickoffDate` alone.

An earlier `alignWeeksToKickoff()` migration, which re-dated every week to kickoff + index×7 on
load, has been **deleted**. It was the direct cause of a cascade appearing to revert on reload,
and under the rule above it is not merely unnecessary but wrong: it would erase exactly the
divergence the feature exists to allow.

Tasks are filtered to the project twice: by `platforms` (domain) and by `channels`. Channel
filtering only applies once the project has chosen channels, so an early draft still gets the
full plan.

The 14 **Web App** tasks are not in the sheet — they mirror the Website tasks with Android/iOS
timing, per the team's instruction. Regenerate them if the sheet gains a Web App domain.

**Audit task names (Nov 2026, asked for).** The sheet's per-platform "Users and Events Audit" is
named "<Platform> Staging Audit" / "<Platform> Production Audit" (Website, Web App, Android,
iOS), and REST API's "Data Validation" (WebEngage OBM) is "CRM Staging/Production Audit" — CRM is
the REST API domain (`PLATFORM_SHORT`). Applied by `audit_title()` in `tools/import-sheet.py`, so a
re-import keeps them; plan version `2026-11-20-audit-names`. Projects created before are renamed
in place by `renameLegacyAuditTasks()` (inside `realignWeekOrder`) — title only. WebPush Audit,
Onsite Notification Audit and the "Fixes as per Audit Report" tasks keep their names.

Known data slip in the sheet, imported as written rather than silently corrected: the five
*Production* channel-setup rows (Email/SMS/WhatsApp/RCS/IVR) are due at N+10 in the Week 6 tab
and N+21 in Week 12 — before Create Production Dashboard (N+21 and N+42), so they schedule
ahead of the dashboard they configure. The Week 4 tab has them after it (N+22/23 vs N+21).

## Fixed foundational weeks

SDK Set Up and User Tracking are pinned: `fixedWeek: 1` and `fixedWeek: 2` on the task, with
offsets flattened to 5 and 10 across every cycle. `PlanEngine.placementFor()` puts a pinned task
in its named week directly rather than deriving one from its offset — offset alone only holds
for a Monday or Tuesday kickoff, since `lead` slides an N+5 task into week 2 for a project
starting Wednesday or later.

Nothing was added to do this; the tasks already existed in Staging Deployment and were moved
rather than copied. There is no CRM SDK Set Up, by decision. Domain filtering still applies — a
website-only project gets the Website one only.

The pin is applied by **`tools/import-sheet.py`** (`PINNED_WEEKS`), not by hand, so a re-import
cannot hand these tasks back their elastic offsets. It is carried through `toTemplateWeeks`,
`ensureDefaults` and the seed writer; that whitelist rebuilds each task field by field, so a new
field not named in all three is silently dropped.

In the week editor a pinned task shows a lock and cannot be moved. Marking it pending or in
progress does copy it into the next week, as an unpinned continuation. Its status stays editable — the point is that the work happens first, not that nobody may
record it.

## Create-project wizard

Three steps — Basic Details, Platform Integration, Review & Summary — inside one screen as
`.wizard-panel` elements, not separate screens. `WIZARD_LAST_STEP` is 3; step 3's button reads
"Create Project" and creates the project, then opens it. There is no confirmation step: a screen
whose only job was to say "done" and offer a button to where the person was already going. What
it usefully said — how many weeks were pre-created — survives as a self-clearing banner.

## There is no Project Owner

Project Owner and Onboarding Manager were the same person, so the two fields are one. **The one
that survived is `onboardingManager`** — `implementationOwner` is gone from the model, both forms,
the wizard's review step, the Team page's role grouping, `projectPeople()`, the printed report and
the dashboard avatar's initials.

`ensureDefaults` **moves the value across** rather than deleting the field: every project had a
project owner and almost none had an onboarding manager, so dropping the field alone would have
emptied the one it was being merged into. It only fills a blank, so a project naming both keeps
its onboarding manager — which does mean a differing project owner is discarded, on the grounds
that they were asserted to be the same person. It is idempotent: once the key is deleted there is
nothing left to move.

Onboarding Manager had been added days earlier as a *fourth* role beside Project Owner, on the
explicit basis that they were different people. If a second owner-like role is ever wanted again,
note that `projectLeadName()` (the dashboard avatar) and `projectOwnerOptions()` (the week
editor's owner dropdown) both read whichever field is canonical, so both move together.

## Which card a project appears on

Three flags on `PROJECT_STAGES`, read by the cards rather than each card naming stages of its own:

| stage | `closes` | `ongoing` | `alerts` | appears on |
| --- | --- | --- | --- | --- |
| On Track, Slow Moving | — | yes | — | All, Ongoing |
| At Risk, Parked | — | yes | yes | All, Ongoing, Blocked |
| Completed | yes | — | — | All, Completed |
| Cancelled | — | — | yes | All, Blocked |

`ongoing` is **not** the negation of `closes`: Cancelled closes nothing and is not ongoing either,
which is the whole reason the flag exists. It went in when Cancelled was taken out of Ongoing —
until then it had been left there and merely flagged, because Completed was the only other card to
put it on, and that reasoning died with the four-card dashboard. `project.status` still follows
`closes` alone, so a cancelled project stays `"current"`: it is not closed, it is just not in
progress.

Because of this, **ongoing + completed does not equal total.** That is the point of the All
projects card, and why the three counts should never be presented as a breakdown of each other.

## The report's executive summary

Three blocks above the week tables, for someone who will not read the tables. The tables are
untouched beneath it.

```
Status               On track | At risk: <reason>      green / red
Completed till date  <finished phases> ✓ · <part-done phase>: <its completed tasks>
Pending              • <owner>: <task> (Blocked: <reason>), <task> (<reason>)
                     • <owner>: …                          one line per owner, or "None"
```

`buildExecutiveSummary()` derives it, `executiveSummaryLines()` returns `{label, value, tone,
items}`, and the three report builders format that one set three ways — which is what keeps the
HTML, PDF and email copies identical. The Status colour reaches each differently: a token-based
CSS class on screen so dark mode holds, a class in the print stylesheet, and an inline `style` in
the email, since email clients strip `<style>`.

The rules, and why they are what they are:

- **"Up to today" means every week from kickoff through the current one.** Later weeks are
  excluded from both blocks: work not yet scheduled is neither done nor outstanding. A task in
  next week's list must never appear under Pending.
- **A phase shows as `✓` only when every task in it is completed, counted across _all_ weeks** —
  including weeks still ahead. A phase with work scheduled later is not finished however much of
  it is done so far. Phases that are part-done list their completed task names instead; phases
  with nothing completed are left out.
- **Kickoff is reported from the data model only.** `summaryPhaseOf()` drops the Kickoff
  housekeeping tasks (Kick-off Meeting, Discovery, Scope of Work, Create Staging Dashboard) from
  Completed till date and reports Data Modelling / Data Model Finalised under "Data Model". That
  phase's ✓ therefore means both data-model tasks are done. Pending and Status still see every
  task.
- **Pending is one entry per task, however many weeks it has been carried through.** The copies
  are one piece of work. The comment is taken from whichever copy carries one, since people write
  it once, on whichever week they were looking at.
- **Owners are ordered by overdue count**, then by how many tasks they hold, then by name — so the
  person to chase is first and the order is stable rather than whatever the weeks happened to
  yield.
- **Status is At risk when anything is blocked _or_ anything from an earlier week is still open**,
  with a counted reason. It says "from last week" only when that is literally true, and "from
  earlier weeks" otherwise. It never reads the project's own stage: that is an internal judgement
  and was deliberately kept out of this report.
- **Platform in brackets** (Nov 2026, asked for): the same task exists once per platform, so
  completed, at-risk and pending tasks name it — `SDK Set Up (Android)`. Only platform domains
  (`SUMMARY_PLATFORMS`: Website, Android, iOS, Web App, Rest API); "All" and "Communication
  Channels" get no bracket. Pending entries are now per owner + title + platform.
- **An "At risk" line follows Status** whenever anything is blocked or carried over, naming the
  tasks the Status count refers to: blocked first (`– blocked`), then carried-over, each once.
- **Platform, Blocked and a comment share one bracket** — `(Android – Blocked: reason)`. Two
  adjacent bracket groups read as a stutter.

Earlier versions of this block listed every completed and incomplete task by name under a
progress percentage, then became four lines ending in a "Next" line. Both were replaced; the
second was accurate but counted only the current week, which understated what had been delivered.

## What the notification bell lists

`computeAlertItems()`. **Overdue is the main case**: a task whose week has ended and which is not
completed. The week end *is* the deadline — there is no separate per-task deadline — so work still
open when its week runs out is late whatever its status says.

Two things make it harder than it reads, and testing found both:

1. **Unfinished work does not stay in the past.** `carryForwardOverdueTasks()` copies pending and
   in-progress tasks into the current week, so by the time the bell looks, a task that missed its
   week is sitting in a week that has not ended. Asking "has *this* week ended" therefore missed
   exactly the tasks the feature exists for — it reported 2 of 4 overdue cases. It asks
   `taskOriginWeekIndex()` instead: has the week this work *started* in ended. The row names that
   week too ("due 5th October to 11th October"), since "Overdue" beside the current week's dates
   reads as a contradiction.
2. **One job, one row.** A chain of copies is reported against its newest link only
   (`taskWasForwarded` skips the older ones), and a task that is already listed does not also list
   its sub-tasks. Without the second rule a blocked sub-task on a carried task appeared twice.

Blocked and delayed are listed as well, at **both** levels. They used to be read off `subtasks`
alone, so a *task* marked Blocked or Delayed raised nothing at all — and sub-tasks are an optional
extra level behind a "+ Sub" link, so most real data has none. The bell read "No blocked or
delayed items. Nice." while the report printed delayed rows, which is worse than no bell: it
actively reassures.

Not to be confused with the dashboard's **Blocked / Delayed Projects** card, which counts whole
projects by their Status stage. Different unit, different source.

## Two icon files, on purpose

- **`favicon.svg`** — the browser tab, and the header's `.brand-mark` inlines the same artwork.
  Four bars and a line rising over them on a dark rounded square. Stripped to what survives 16px:
  no calendar, no body text.
- **`icon.svg`** — the manifest, so the phone home screen and installed-app icon. The fuller
  composition: a report sheet with the bar chart, a rising line, three lines of body text, a
  purple sheet behind it and a spiral-bound calendar over the corner.

They are deliberately not one file. `icon.svg` reads well at 96px and up and turns to mud at 16px,
which is the size a tab favicon is actually drawn at.

Three things move together when either changes: `ASSETS` in `sw.js` (plus a `CACHE_NAME` bump),
the `<link rel="icon">` in `index.html`, and the data-URI replacement in `build-standalone.py` —
that last one matches the link tag **by its exact text** and now asserts rather than silently
leaving the standalone file pointing at a file it cannot load. The script's "external references
remaining" line is what catches this; it should always say `none`.

## Fitting 1440×900

**The page itself never scrolls.** Each `.screen` is capped at `calc(100vh - 87px)` (69px sticky
top bar plus `.content` padding) and scrolls inside itself, with its `.card-head` / `.screen-head`
sticky at the top of that pane. Measured at 1280×800, 1440×900 and 1920×1080, light and dark:
zero vertical and zero horizontal page overflow on every screen.

This is the honest reading of "fit everything on screen without scrolling". Templates alone is 100
tasks across five phases — roughly 4,500px of content. No spacing pass fits that in 900px, and the
brief also said to keep every feature and all the data, so the pane scrolls in place instead and
nothing is hidden. How much of each screen is visible at once, with six projects and three weeks
of tasks:

| screen | visible at once |
| --- | --- |
| Dashboard, Calendar, Team, Projects list | 100% |
| Settings | 95% |
| Project Details | 79% |
| Project Reports (the printed preview) | 64% |
| Templates | 17% |

Two of those earned their fit structurally rather than by tightening numbers, and both are worth
keeping. **Basic Details** runs its label/value pairs two abreast, since it carries more fields
than any other card. And the **Team** screen is two tables side by side — `#teamWebengage` is Role
/ Name / Projects, `#teamByProject` is Project / Contacts, each group's label written only on its
first row with a rule above it. Client **addresses are deliberately not on this screen**: it
answers who is on which project, and a column of addresses was the widest thing on it while being
the least read. They are still captured on the project and still shown on its Basic Details card,
so nothing was lost. Every entry on that screen is a name plus at most one other
field, so a bordered card per name made the page mostly whitespace: 1883px originally, 699px after
it became columns of cards, **427px as tables**, against 811px of room.

`.screen[hidden] { display: none }` has to be restated here: `.screen` now sets `overflow`, and
other rules give screens a display value, so without it every screen renders at once.

Before changing spacing, note the density baseline: `.content` gap 14 / padding 12-18,
`.card` padding 13-16, `.folder-card` 11-13, `.overview-card` 12-14, `.team-roster-row` 7-11,
`.template-row` inputs 4-8. These were tuned together against the measurements above; raising one
in isolation is what will push a screen back over.

## Dashboard cards

Four full cards in a 2×2 grid, one per view in `CATEGORY_VIEWS`: Total Projects, Ongoing
Projects, Completed Projects, Blocked / Delayed Projects. Each has a heading that opens the full list, a count, up to
`DASH_CARD_LIMIT` projects with their week position and progress bar, and a "+ N more" line.

All of it is built in `renderDashFolderLists()` from the same `CATEGORY_VIEWS` entry, so a card's
count is the length of the filter its own list is drawn from — a card cannot claim a number it
does not show. Each view carries a `match` predicate rather than a `status` value, because `all`
and `blocked` cut across the Ongoing/Completed folders instead of being folders; `blocked` reads
`alertingStages()`, the same table the Status dropdown writes. On the blocked card the line under
each name is the **stage**, not the week position — "Week 2 of 4" is not why that project is on
that card.

What this replaced, in order: a row of five small tiles (one of them Weekly Updates, which counted
reports rather than projects), then four clickable tiles plus two folder cards below a "Weekly
Reports" heading — which listed Ongoing and Completed twice over, once as a number and once as a
list. The headings are wired up inside the renderer rather than once in `boot()`, because the
cards are rebuilt on every render.

`.stat-tile` still exists, but only for `buildStatTileRow()` — the task-status tiles on a
project's weekly report. Removing the dashboard's tile CSS took that row's base styles with it
once; they are back, with a comment saying who owns them.

Each card is tinted — purple, blue, green, red — with a matching 3px top edge. The tints are
`color-mix` over `--surface-2` from `--card-accent`, `--card-info`, `--card-done` and
`--card-risk` rather than second hex values, so the same four rules hold in dark mode: a tenth of
a bright hue over a dark surface reads as a tint there just as it does over a light one. The rows
inside need their own `86%` surface to stay legible on a tint; the near-transparent one they use
on a plain card disappears into it.

`.folder-card.dash-card` is qualified deliberately: `.folder-card` sets both the `border` and
`background` shorthands and is defined later in the file, so an unqualified `.dash-card` loses
both its accent border and its tint.

## All projects is not a table

All four dashboard tiles open the same stacked card list; `CATEGORY_VIEWS` differs only in which
projects each one shows. **All projects was twice built as a table and twice rejected** — first as
the team's eight-column sheet with an editable cell per column, then cut back to the six fields a
project already has. The first read as a grid of input chrome rather than a list; the second said
nothing the cards did not. If it comes back, the two things that cost time were `#categoryScreen`
needing `min-width: 0` (`.content` is a grid, and a grid item grows to its widest child instead of
letting it scroll) and sorting by `createdAt` rather than activity, so edits do not renumber rows.

## Projects list (folder screen)

Dashboard → Ongoing / Completed opens the folder screen as a stacked list: one full-width row
per project, the name and its **stage** on the first line, the domains, cycle length, go-live and
last-touched time sharing the second. The whole row opens the project.

The pill used to read **Active** or **Idle** off a 7-day recency window. It now reads the stage
— On Track, Slow Moving, At Risk, Parked, Completed, Cancelled — coloured by `tone` on
`PROJECT_STAGES`. Recency was saying less than the "Updated today" line directly below it, and on
a completed or cancelled project it flatly contradicted the stage: the Completed folder listed
every project as "Active". `ACTIVE_WINDOW_DAYS` went with it.

Both folder buttons call `openCategory()`. They used to jump straight to the first project by
name whenever the folder had one, so the list only appeared when a folder was empty. That jump
was removed, restored on request, and removed again — if it comes back, it is the two listeners
next to `openCurrent` / `openClosed`.

Activity has no field of its own on a project, so `projectLastActivity()` takes the newest of
`updatedAt`, `createdAt` and the project's weekly reports' `createdAt` — older projects predate
the stamp and fall back to the other two. `updatedAt` is stamped when details, scope or a week
are saved. Active means activity inside `ACTIVE_WINDOW_DAYS` (7).

12 per page with Load more. `uiState.categoryShown` only resets when the folder changes, so
coming back from a project leaves the page where it was.

## Project page: two views

The details view is a card grid: Overview and Integration Scope side by side, Project Details
and Timeline below them, a full-width phase strip, then the action buttons. Card accents come
from `--card-accent` / `--card-done` tokens rather than fixed hex, so the page keeps its look in
dark mode.

The phase strip is derived, not drawn: phases come from the master plan, and each is done when
every one of its tasks is, active when it holds this week's work or anything already started,
pending otherwise. Editing phases means editing the plan, so its Edit button goes to Templates.

Integration Scope is editable in place — platforms, channels, technical team, historical
migration and user identifier. Changing platforms or channels **updates the weekly tasks** (`syncProjectScope`, asked for in
Nov 2026): master-plan tasks for an added domain/channel are filed into the week the plan places
them in; tasks for a removed one are deleted with their forwarded copies. Tasks are matched to the
plan by phase + loosely-compared title + domain (`scopeTaskKey`), counted per key because the plan
repeats some tasks (two "Deeplinks" rows for Android in staging). Removing tasks that already
have updates (status, comments, blocker, date) is confirmed first — Cancel keeps those. Hand-added
tasks are never touched. Verified: a project synced up or down ends with the same task count as a
fresh project generated with that scope. Platforms ticked **before** this existed (iOS on Livguard) are
caught on open by `fillMissingPlatformTasks()` (inside `realignWeekOrder`): a platform in scope
with **no** tasks at all gets its plan tasks, add-only, never a removal or a prompt; a platform
that has any task is left alone, so hand-deleted tasks do not return.


The project page holds two views of one project, toggled by `setProjectView()`: **details**
(overview, integration scope, editable project details, and a View Report button) and
**report** (the generated weekly report on its own, with its own Back button and heading).
Opening a project always lands on details. They are two views of one screen rather than two
screens, so the project stays loaded and Back is instant.

The old "Weekly updates" list on the project page is gone — it was a third rendering of the
same weeks, after the report itself and the reports accordion. Adding and editing weeks all
happens on the Project Reports screen, reachable from the details view.

## Weekly reports screen: weeks edited in place

Weeks are an accordion: collapsed to a summary line (week number, dates, phase, task count,
carried count, completed count, status). **The open week is the editor**, and **any number of
weeks may be open at once** — "Edit" and the chevron both fold a week open or shut, and
`uiState.openReportRows` is a Set, not a single id. "+ New report" appends a week and opens it
alone, since that is the week the person just asked for.

There was also a **week modal** ("Open week"), a second editor over a deep copy of the project's
weeks with its own Save Changes and unsaved-work prompts. It is gone: `#weekModalOverlay`, the
15 `weekDraft`/`weekModal*` functions, `let weekDraft` and the beforeunload/Escape draft guards
were all removed, and everything they did now happens in the accordion. Two editors over the
same weeks meant two places a count could disagree.

**Nothing is held in a draft.** Every field writes straight to state on change, which is what
lets several weeks be open together: two drafts over the same task would silently clobber each
other, and the one saved last would win.

The footer's **💾 Save Changes** button therefore confirms rather than commits — it calls
`saveState()`, flashes the header indicator and turns green reading "✓ Saved" for 1.8s. It can
never have anything outstanding to save. It exists because it was asked for by name, twice,
after the conflict was explained; the alternative offered was a permanently disabled button,
which reads as broken, so it is enabled and reports success. **There is no unsaved-changes
prompt and no dirty state anywhere** — with several weeks open there is nothing coherent for one
to describe. The header's **Save state** reports likewise: grey "Saved", flashing green
"Saved ✓" as each write lands. A blue "click to save" would be a lie.

If a real draft is ever wanted here, it costs multi-open: one week at a time, a snapshot taken
on open, `weekDraftDirty()`-style comparison, and leave prompts on Back/Escape/reload. That is a
behaviour change, not a button.

Columns run **Phase | Domain | Task | Owner | Completed On | Status | Comments**, plus an actions
cell (Move… / + Sub / ×), in the editor and in every report output, so what is edited and what is
sent read the same way. `table-layout: fixed` sizes them, so the actions cell needs a pixel width
— a percentage clips its three controls, since fixed layout never grows a column to fit content.
`.week-task-actions` is a plain cell: `display: flex` on a `<td>` takes it out of the table's
column flow and the row spills into an anonymous cell beside it. The eight widths must sum to
exactly 100% — mixing a pixel column in among percentages made them total more than the table,
so the last column overflowed even on a wide screen.

The table is wider than a phone, so it scrolls inside `.week-editor-scroll`. That only works
because **`.content` and `.report-row` carry `min-width: 0`**: a grid item defaults to
`min-width: auto` and grows to its widest child, which handed the overflow to the page — the
whole app scrolled sideways at every width, `.shell`'s `minmax(0, 1fr)` notwithstanding, since
that sizes the track and not the item in it. Anything wide added to a screen needs the same
check: the page must not scroll horizontally, only the wide thing's own box.

**Completed On** is `task.date` — what actually happened, and what the report prints. Setting a
task's status to completed fills it with today if it is still blank. `task.dueDate` is still the
planned date from the master plan and still decides which week a task sits in, but it is no
longer editable: it is set at generation and adjusted when the project is re-dated.

The week containing today is marked with a left rule, a tinted row and a "This week" badge.
Membership comes from `isDateInUpdateWeek`, which compares ISO date strings — parsing
`YYYY-MM-DD` with `new Date` reads it as UTC while `new Date()` is local, which would put the
boundary a day out for anyone behind UTC. Nothing is marked when today falls outside the cycle.

Structural changes (add/remove a task or sub-task, Move, a pending move) re-render the list and
restore every open row; field edits patch the summary line by hand instead, since re-rendering
would blur the input mid-edit. Editing any week stamps `updatedAt` on its project
(`stampProjectActivity`), so a week worked on today does not leave the project reading Idle.

### Carried work

**Carried means late**, not merely unfinished: `carriedTasksFor()` collects tasks from earlier
weeks that have **ended** and are still not completed. Counting everything incomplete instead
put "+14 carried" on week 6 of a project where nothing had started — work that is not due yet,
not slippage. The accordion summary shows it as "4 tasks + 2 carried" and the open editor as a
badge in its header, both from the same function as the rows themselves, so a count never
disagrees with what it stands for. The generated report shows none of it.

Carryover is **display only**. A task stays owned by the week it was planned in; earlier weeks'
unfinished work appears in later editors as amber rows labelled "⬅ Carried from Week N", so
opening a later week never rewrites what an earlier one contained.

That makes the row's owner and the panel it appears in two different weeks, which every handler
has to respect: `rowOwnerWeek()` reads `data-owner-week` off the row and edits are written to
*that* week. Writing to the panel's week instead would fork the task into a copy under the later
week — the original still late, the copy holding the edit. `applyWeekStructureChange` uses it
too, so × and + Sub on a carried row act on the task rather than on a lookalike.

Carried work ticked off here keeps its row, struck through (`.is-resolved`), instead of vanishing
from under the pointer; it leaves the carried list the next time the list is rebuilt.

### Move

Moving a task between weeks is the explicit **Move…** control on its row — a native select rather
than a floating menu, because the editor scrolls and would clip an absolutely positioned one. It
lists every other week, nearest ahead first, **moves** the task rather than copying it, and
re-dates it into the target. Only **pinned** tasks are barred: a forwarded copy is an ordinary
task and moving one instance out of its week is a stated part of auto-forwarding.

A pinned task (see "Fixed foundational weeks") shows a lock and cannot be moved, though it *is*
copied forward when marked pending or in progress. Its status stays editable — the point is that the work happens first, not that nobody
may record it.

### Auto-forwarding: Pending and In Progress copy into the next week

Marking a task **pending** or **in progress** (`FORWARDING_STATUSES`) copies it into the week
after the one being edited, so work that runs past this week is already on next week's list.
`forwardTaskToNextWeek()` does it; **completed, delayed and blocked do not forward** — the work
is either done or not moving.

The copy is **its own record**: a new `id`, `startDate`/`dueDate` re-dated into the target week,
sub-tasks re-idded, and a **blank Completed On** — that date is per week, so inheriting it would
claim the work finished in a week it did not. It carries `copiedFromTaskId` (lineage) and
`copiedFrom` (the source week's start), and its row reads "⬅ Copied from Week N" in the same
amber as a carried row: two badge colours for "this is late" and "this was forwarded" would be a
distinction the reader cannot act on.

Rules that keep it from running away:

- **One copy per source task per week.** Re-marking the same status does nothing, because the
  target week is checked for an existing task whose `copiedFromTaskId` matches.
- **Two triggers.** Marking the status copies the task forward immediately. A sweep,
  `carryForwardOverdueTasks()`, then catches work *already* marked when its week runs out, so a
  task set to pending weeks ago does not sit stranded in a week nobody is looking at any more.
  It runs at app start and when the reports screen opens — before the render, not during it,
  since `renderAll()` calls back into the index and writing state from inside a render would
  re-enter it.
- **Only weeks that have ENDED forward.** That is the whole safeguard against fanning out: a
  task advances one week per real week, instead of one click filling weeks 3–12 at once. Weeks
  are walked in order, so work stranded several weeks back steps through each of them in a
  single pass and arrives in the current week, with every week it was open in keeping a record.
  The chain stops at the current week, which has not ended.
- **The sweep never undoes a decision.** `forwardedToWeek` is stamped on the source when a hop
  is made, and the sweep skips a stamped hop — so a copy someone deleted stays deleted instead
  of reappearing on the next load. Marking the status by hand again re-creates it, which is the
  way back.
- **It says what it did.** `announceCarriedForward()` shows a self-clearing notice; creating task
  rows on someone's behalf should not be silent.
- **The last week does not forward.** Creating a week past the end of the cycle would silently
  extend the project and move a go-live date that is calculated, not entered.
- **Pinned work does forward, and the copy is not pinned.** `fixedWeek` decides where the
  *master plan places* a task when a project is generated; it says nothing about whether the
  work finishes there. Refusing to forward it was wrong — Android User Tracking marked in
  progress in week 2 simply vanished from week 3 — and it contradicted the app's own carryover,
  which has always shown incomplete pinned tasks in later weeks. The copy clears `fixedWeek`:
  keeping it would have the copy claim to be fixed to week 2 while sitting in week 3, wear a
  lock in the wrong week, and refuse to be moved. The original keeps its pin and its lock.
- **Where an arriving task lands.** A task **moved** into a week (Move…) or **re-dated** into it
  (`refileTasksIntoWeeks`) is `push`ed to the **end** of that week's list, in either direction, so
  the sequence the week already had is untouched — asked for explicitly (Nov 2026), replacing the
  earlier "arrivals go to the top". A **forwarded copy** (pending / in progress → next week) is
  still `unshift`ed to the top, since that is this week's carried-over work. The report reads the
  same array, so the editor and the document agree on the order. `+ Add task` appends.
- **`realignWeekOrder()` keeps every week in that order, including data saved before the rule.**
  Within a week: forwarded copies first, then tasks the master plan puts in this week (existing
  order kept), then tasks that belong to another week, at the end. A task's home week comes from
  the master plan (`plannedWeekIndexOf`: title + phase → `PlanEngine.placementFor`), because a
  moved task's dates are rewritten; tasks not in the plan are never moved. Stable and idempotent.
  Runs on load, after the shared projects load (so fixes sync for editable projects), when a
  project is opened, and when the reports screen opens — always before a render, never inside one.
- **Rule: a completed task is never in a later week** (Nov 2026, the user's rule, after a bug:
  SDK Set Up was marked completed in week 2 after the sweep had forwarded it to week 3, and the
  copy kept being carried). Setting a task to completed calls `removeLaterCopies()`, which
  **deletes** every later link of its chain (`copiedFromTaskId`) — the one deliberate exception
  to "nothing is auto-deleted" below. Text typed only on a copy (comments, blocker, owner, a
  completion date) is moved onto the completed task first. Earlier links keep their status as
  history. `completeFinishedChains()` applies the rule to older data inside `realignWeekOrder()`.
  The summary also treats a chain as one job (`finishedChainTaskIds`).
- **Nothing is ever auto-deleted.** Completing a task stops *further* copies but leaves the ones
  already made, because someone may have typed into them. The brief asked for completion to
  "remove it from future weeks"; that cannot hold alongside copies being independently editable
  records, and it would throw away entered work without warning.

`taskWasForwarded()` keeps the carried count honest: a task already continued into a later week
is **not** also listed as carried, because its copy stands for it. Without that, one job would
show as two pieces of late work, then three, and "+5 carried" would stop meaning anything.

**Pending no longer moves a task.** It used to move a carried task into the week being triaged,
recording `carriedFrom`; one status cannot both move a task and copy it. `carriedFrom` is still
written by Move and still rendered, so weeks moved by hand before this change still read right.

**Known consequence:** each week's report table prints that week's own tasks, so a task forwarded
across six weeks prints six times in the client report — once per week, each with that week's own
status. That is the cost of copies over one record with a status per week.

(Headless Chrome's virtual clock does not advance CSS transitions, so a test that reads a
button's `background` straight after a change sees the start colour. Disable the transition in
tests; `cursor`, which does not animate, flips immediately.)

## What the report covers

`selectReportWeeks()` returns **last week then the current week**, in that order: a reader wants
what was delivered before what is still in hand. The current week is the one whose 7-day range
contains today; week 1 has no week before it and stands alone; before kickoff there is neither,
so the first week is shown rather than an empty report; after go-live "current" falls back to the
last week that ended, so the report shows the project's final two weeks. Every week is still on
the Project Reports screen — this only scopes the generated document.

Weeks are numbered **by position in the project**, passed into `toReportWeek()`. They used to
come from `update.templateWeek`, which holds the master-plan phase a week's first task came from
(`slot.stageWeeks[0]`); several weeks can draw on one phase, so a report printed "Week 2" twice
and a 6-week project's last two weeks read as "Week 3" and "Week 4". `templateWeek` is still the
right field for finding which template a week came from — it is just not a position.

**Report for (week picker).** The report header's dropdown (`renderReportWeekPicker`) lists
"This week (live)" — last week + this week, as above — and then every week of the project, each
marked "(this week)" or "(planned)" where it applies. Picking a week stores
`uiState.reportWeekId`; `selectReportWeeks(weeks, picked)` then returns **that week alone**, so
each week's report can be shared separately (asked for explicitly: Week 1, Week 2 and the
upcoming week's plan as separate reports). Its heading tag is "planned week" if it has not
started, "current week" if it contains today, none if past. The screen, PDF and email copies all
follow, and the executive summary counts up to the picked week. Task statuses are today's: a past
week shows the tasks it contained with their present status, not a snapshot of how it looked
then. Opening a project resets the picker to live.

## People: WebEngage team vs client team

`projectPeople(project)` is the one source of truth, returning two groups:

- **WebEngage team** — the project's `csm`, `implementationOwner` and `salesOwner`, plus anyone
  added for that project alone on the Team page (`project.team`)
- **Client team** — `project.clientPocs`

All four were captured by the creation wizard and stored all along, but the **Basic Details**
card rendered nothing but two notes: name, CSM, project owner and sales owner were visible only
after clicking Edit, so details someone had just typed in looked lost. The POCs were shown, but
under **Integration Scope** — a card about platforms and channels, not people.

`buildProjectDetailsHtml()` now fills that card with the values read-only, grouped **WebEngage
team** / **Client team**, and the POC row moved out of Integration Scope into it. They belong in
Basic Details rather than a card of their own: that is the section whose Edit form owns these
fields, and a separate "People" card (built first, and wrong) left Basic Details still empty.
`toggleProjectDetails()` hides the read-only block while the form is open, so the card never
shows the same fields twice.

The client team is editable in that same form (Nov 2026, asked for): a **Client team** list of
name + email rows with Remove, and **+ Add client member** (`addProjectPocRow`). Rows are filled
when the form opens (`fillProjectPocRows` in `toggleProjectDetails(true)`), not on every render,
so a background refresh cannot wipe what someone is typing; any other fields a POC carries from
the creation wizard are kept (`data-extra`). Removing a POC does not touch task owners already set.

The Team screen is built from the same function, grouped the way the team thinks:

- **Permanent WebEngage Team** — one common section, since the same CSM runs several projects.
  Each person is listed once with their role(s) and the projects they are on, derived from every
  project's three fields. Nothing is stored here: Basic Details stays the only place to edit
  them, so the two screens cannot disagree.
- **Client teams, by project** — one section per project, headed by its name, listing that
  project's POCs. Clients are the part that changes per project, which is why this grouping is
  the other way round from the WebEngage one.
- **Extra members for one project** — the former "+ Add member" roster, kept because it feeds the
  owner dropdown and holds anyone who is neither staff nor a client contact.

`projectOwnerOptions()` now draws its **Team** group from `projectPeople().webengage` rather than
`project.team` alone, so the CSM, project owner and sales owner can actually be assigned work —
until now the people named in Basic Details were the only ones who could not own a task.

## Owner is a project-scoped dropdown

The Owner cell in the week editor is a `<select>`, built by `ownerSelect()` from
`projectOwnerOptions(projectId)`, which returns three groups:

- **Team** — `project.team` names, added on the Team page
- **Client POCs** — `project.clientPocs`, via `formatPoc`
- **Already assigned** — owner values already recorded on this project's tasks that belong to
  neither roster

That third group is the point. Owner was free text until now, so existing reports hold names
like "Webengage OBM" and "Client tech team" that come from the master plan's role names rather
than from any roster. A dropdown without them would silently reassign work the first time
someone opened a row. A value belonging to no group at all still gets its own option, so opening
a row can never blank out who owns the work.

Options are **scoped to the project** and built once per `renderReportsIndex()`, so switching
projects rebuilds the list with them — no name from another project is ever offered. The stored
value stays a plain name, which is what the report prints and what `computeTeamRoster()` groups
the Team page's Workload by, so that grouping is unaffected. A project with no team and no POCs
gets a disabled "— add people on the Team page —" option alongside Unassigned.

This replaced a `<datalist id="ownerOptions">` fed by `refreshOwnerOptions()`, which was already
project-scoped but allowed free text and could not group. Both are gone, as is
`syncOwnersIntoProjectPocs()` — dead since the modal save path was removed, and premised on
owners being typed.

## Phase and domain on a task

A task carries both: `phase` is the stage it belongs to (Kickoff, Staging Deployment, ...) and
`domain` is what it is done against (Website, Android, Communication Channels, ...). The report
shows them as the first two columns, each merged vertically over its run of rows — domain groups
*within* a phase, so a domain appearing under two phases does not merge across the boundary.

A task whose master-plan `scope` merely repeats its phase applies to the whole project, so its
domain reads "All" rather than echoing the phase. An empty scope stays empty.

Tasks saved before this split kept the domain in `phase`; `ensureDefaults` moves it to `domain`
and recovers the phase from the master plan, preferring whichever phase the week is labelled
with when a title appears in more than one (staging and production both run audits).

## Task timeline

Tasks run in parallel within their week: each starts on its week's Monday and ends
`days - 1` later, so a task longer than a week simply overruns. A project's go-live is
whichever is later — the nominal end of the cycle, or the last task to finish — which means
the cycle length is a plan, not a ceiling. Durations and planned dates stay editable per task
in the report editor. A task whose start date moves outside its week is re-filed into the week
that now contains it (`refileTasksIntoWeeks`).

## State

All data lives in the browser's `localStorage` (see `STATE_KEY` / `USER_DATA_PREFIX` in `app.js`). There is no server-side persistence — data is scoped per-origin, so serving from a different host/port shows empty state.

## Running locally

See `README.md` for start/stop commands (`python3 -m http.server 8000`). Any static file server works — no build tooling required. A `weekly-report-dashboard:serve` skill (workspace-level, at `../.claude/skills/serve/SKILL.md`) automates start/stop/restart on port 8000 — use it instead of ad-hoc commands when asked to run/serve/preview this app.

## Standalone build

`python3 build-standalone.py` inlines `styles.css`, `app.js`, `week-templates.json` and every
demo dataset into a single portable `weekly-report-dashboard.html` that runs by double-clicking
— no server, and no `fetch` (which `file://` blocks). Re-run it after changing any of those
files. The three data loaders in `app.js` read `window.__BUNDLED_DATA__` when present and fall
back to fetching the files when served normally.

Note `app.js` contains `</head>` and `</body>` inside `buildReportPrintHtml`'s template
literal — anything rewriting the bundled HTML must target the first/last occurrence, not
replace all.

## Section heights

**`.wizard-section` must not carry `height: 100%`.** It did, and as a grid item whose containing
block is a definite height handed down from `.shell`, every section stretched to the full height
of the screen it sat in — which made the screen taller, so the next section stretched further.
The Team page grew from two sections to four and came out **6194px tall for ~1200px of content**,
with a blank gap under every heading, a page that scrolled into emptiness, and the sticky
sidebar and header scrolling away because the page dwarfed them. Removing that one line put
every screen within 6px of its content and fixed all three symptoms at once.

Grid already stretches side-by-side sections to equal heights (`align-items: stretch` is the
default), which is the only thing the rule was wanted for, so the wizard is unaffected.

A screen whose content is shorter than the viewport still reports "trailing blank space" — that
is `.app-shell`'s `min-height`, filling the window rather than extra scroll, and is correct.

## Theme: the WebEngage studio palette

The light theme matches the Atlas studio: a near-white page, flat white cards defined by a 1px
rule rather than a drop shadow, 10px corners, and an **indigo accent** (`#5b4fe3`) in place of
the orange that used to carry buttons. The dark theme keeps the same roles at higher contrast
(`#8b80ff` accent) so the app reads in both.

The **sidebar is dark navy in both themes**, which is the most recognisable part of the studio's
chrome. That is why it has tokens of its own — `--sidebar-text`, `--sidebar-text-muted`,
`--sidebar-active-bg`, `--sidebar-active-text`, `--sidebar-hover-bg`. `.nav-item` used to read
`--muted` and `--active-nav-text`, which flip with the theme and would have left the rail's text
near-invisible on navy in light mode. The active item is a solid indigo pill, not a translucent
wash.

Everything else came from retuning tokens rather than rewriting components: `--bg*`, `--border*`,
`--text`/`--muted`, `--shadow`, `--radius`, `--accent*` and the `--card-*` set. The two
background washes (`--bg-wash-1/2`, previously orange and sky) are `transparent` in light mode —
the studio has no colour behind its content.

Three component rules hard-coded colour and had to change with them: `.primary-button` and
`.secondary-button` (gradients → flat indigo, and an outlined secondary), and the Ongoing /
Completed folder cards, whose orange and sky gradient fills became plain surfaces with a
coloured top rule.

Status colours are deliberately untouched: green, amber and red carry meaning, not branding.

## Typography

One font for the whole app — `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, …` — and one
scale: h1 18px/600, h2 and h3 14px/600, body 13px, muted and small 12px, buttons and inputs 13px.
The Georgia serif that used to carry every heading is gone from `styles.css`; heading colours use
`--card-value` / `--card-label` rather than fixed hex, so they still adapt in dark mode.

Two deliberate exceptions. The printed and emailed report keeps its serif headings — those styles
live in `app.js` (`buildReportPrintHtml`, `EMAIL_STYLE`) and go to clients as a document, not as
app chrome. And the `.brand-mark` square in the header is hidden, so the header is the wordmark
alone.

## Conventions

- Keep this a dependency-free static app unless the user explicitly asks to add a framework/build step or backend.
- If you add/rename a top-level asset file, update the `ASSETS` array in `sw.js` and bump `CACHE_NAME`, or the service worker will serve stale/missing files.

RTK usage instructions live in the workspace-level `CLAUDE.md` (`../CLAUDE.md`) — always prefix shell commands with `rtk` per those instructions.

**Report row order** (`sortReportRows`, applied in `toReportWeek`, so the view, email HTML and
text all follow it): phases in `REPORT_PHASE_ORDER` (unknown phases after, by first appearance),
each phase's domains grouped together in `REPORT_DOMAIN_ORDER` (plan order; unknown after, by first appearance; names compared trimmed and case-insensitive via `reportKey`, also in `withScopeSpans`), and within a domain dated rows
first (Completed On, earliest first), then undated rows in stored order. Stored week order and the
edit screen are untouched — they keep the "arrivals go to the end" rule.

**Week marked Completed completes its tasks** (Dec 2026, asked for): choosing Completed in a week's
status select (on `change` only — a select fires `input` too, which would ask twice) confirms,
then sets every open task and sub-task in that week to completed with Completed On = today; tasks
already completed keep their date. Each goes through `removeLaterCopies`, like a single task
does. Cancel still sets the week's status and leaves the tasks alone. Carried rows from earlier
weeks are not touched — they belong to their own week.

