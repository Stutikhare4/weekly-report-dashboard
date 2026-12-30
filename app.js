const LEGACY_STORAGE_KEY = "multi-project-weekly-dashboard";
const USER_DATA_PREFIX = "multi-project-dashboard-state:";
const STATE_KEY = "multi-project-dashboard-state";
/* "pending" means the work is deliberately being carried in the week it now sits in, rather
   than merely unfinished. It is a first-class status so the report and the accordion editor
   show it too, not just the week modal. */
const SUBTASK_STATUSES = ["not started", "in progress", "delayed", "blocked", "completed", "pending"];
/* Marking a task one of these says the work runs past this week, so it is copied into the next
   one. Completed, delayed and blocked all stop that: the work is done, or it is not moving. */
const FORWARDING_STATUSES = ["pending", "in progress"];
const WEEK_STATUSES = ["not started", "on track", "needs attention", "blocked", "completed"];

/* Master plan seed, generated from the team's Google Sheet by tools/import-sheet.py. A task's
   `scope` is the domain it is done against; the phase it belongs to comes from its stage.
   This is only the SEED — the editable copy lives in state.weekTemplates (Templates screen). */
/* The whole sign-in rule. There is no list of people: with no server, any list the browser
   checks has to be downloaded first, so publishing one was the only thing it reliably did —
   and it protected nothing, since each person's data lives in their own browser and someone
   signing in with an unknown address just gets an empty dashboard. */
const ALLOWED_EMAIL_DOMAIN = "webengage.com";

/* How a project is going, set by hand on its page. Three flags decide which dashboard cards it
   appears on, and each card reads them rather than naming stages of its own, so the dropdown and
   the cards cannot drift apart.

   `closes`  → Completed. Only "Completed" sets it: a cancelled integration has not gone live, and
             the Completed card is what gets shown when someone asks what shipped, so a
             cancellation filed there would overstate delivery.
   `ongoing` → Ongoing. At Risk and Parked keep it: that work is still live, just flagged.
             **Cancelled does not** — it is not work in progress, and listing it among the
             ongoing projects overstates what is actually being worked on.
   `alerts`  → Blocked / delayed.

   Cancelled is therefore the one stage on neither Ongoing nor Completed. It appears on Blocked /
   delayed, and on All projects, which is what makes "All" worth having: it is the only card where
   every project is accounted for, and ongoing + completed no longer adds up to it.

   `tone` is only how the stage is coloured wherever it is shown as a pill. */
const PROJECT_STAGES = [
  { value: "on track",     label: "On Track",     closes: false, ongoing: true,  alerts: false, tone: "good" },
  { value: "slow moving",  label: "Slow Moving",  closes: false, ongoing: true,  alerts: false, tone: "warn" },
  { value: "at risk",      label: "At Risk",      closes: false, ongoing: true,  alerts: true,  tone: "risk" },
  { value: "parked",       label: "Parked",       closes: false, ongoing: true,  alerts: true,  tone: "warn" },
  { value: "completed",    label: "Completed",    closes: true,  ongoing: false, alerts: false, tone: "done" },
  { value: "cancelled",    label: "Cancelled",    closes: false, ongoing: false, alerts: true,  tone: "muted" },
];

/* The states the dashboard's Blocked/Delayed tile counts. Kept on the stage table so the tile
   and the dropdown that sets it cannot drift apart. */
function alertingStages() {
  return PROJECT_STAGES.filter((stage) => stage.alerts).map((stage) => stage.value);
}

function stageLabel(value) {
  const stage = PROJECT_STAGES.find((item) => item.value === value);
  return stage ? stage.label : String(value || "");
}

function stageTone(value) {
  const stage = PROJECT_STAGES.find((item) => item.value === value);
  return stage ? stage.tone : "muted";
}

/* Whether a stage puts the project in the Completed folder. One reading of `closes`, so a
   screen can ask the question without re-deriving the rule. */
function stageCloses(value) {
  const stage = PROJECT_STAGES.find((item) => item.value === value);
  return Boolean(stage && stage.closes);
}

/* Whether a stage counts as work in progress. Not simply the opposite of `closes`: Cancelled
   closes nothing and is not ongoing either. */
function stageIsOngoing(value) {
  const stage = PROJECT_STAGES.find((item) => item.value === value);
  return Boolean(stage && stage.ongoing);
}

function blockedProjects() {
  const flagged = alertingStages();
  return state.projects.filter((project) => flagged.includes(projectStage(project)));
}

function projectStage(project) {
  const stored = String((project && project.stage) || "").toLowerCase();
  if (PROJECT_STAGES.some((stage) => stage.value === stored)) return stored;
  /* Projects created before this existed: derive from the folder they are in. */
  return project && project.status === "closed" ? "completed" : "on track";
}

function stageClass(value) {
  return `stage-${String(value || "on track").replace(/[^a-z]+/g, "-")}`;
}
let currentSession = null;

/* Read by debugLog() from anywhere, so it must be module-level, not inside boot(). */
const DEBUG_LOG = [];

const TEMPLATE_PRIORITIES = ["high", "medium", "low"];
const DEFAULT_CYCLE_WEEKS = 5;
const DEFAULT_TASK_DAYS = 7;
const BASE_CYCLE_WEEKS = 4;

/* Overwritten from week-templates.json when it loads. */
let templateMeta = { baseCycleWeeks: BASE_CYCLE_WEEKS, defaultTaskDays: DEFAULT_TASK_DAYS, cycleWeeksWithData: [4, 6, 12] };
const MIN_CYCLE_WEEKS = 2;
const MAX_CYCLE_WEEKS = 12;

/* Bump this whenever the master plan changes shape or content: a browser holding an older
   version re-seeds itself on the next load instead of silently keeping the stale plan. */
const WEEK_TEMPLATE_VERSION = "2026-11-20-audit-names";

const WEEK_TEMPLATE_SEED = [
  {
    week: 1,
    label: "Kickoff",
    elastic: true,
    tasks: [
      { scope: "Kickoff", title: "Kick-off Meeting", owner: "Webengage OBM", priority: "medium", platforms: [], channels: [], elastic: false, offsetByCycle: { "4": 0, "6": 0, "12": 0 } },
      { scope: "Kickoff", title: "Discovery", owner: "Webengage OBM", priority: "medium", platforms: [], channels: [], elastic: false, offsetByCycle: { "4": 0, "6": 0, "12": 0 } },
      { scope: "Kickoff", title: "Data Modelling", owner: "Webengage OBM", priority: "medium", platforms: [], channels: [], elastic: true, offsetByCycle: { "4": 3, "6": 5, "12": 10 } },
      { scope: "Kickoff", title: "Scope of Work", owner: "Webengage OBM", priority: "medium", platforms: [], channels: [], elastic: true, offsetByCycle: { "4": 0, "6": 3, "12": 3 } },
      { scope: "Kickoff", title: "Create Staging Dashboard", owner: "Webengage OBM", priority: "medium", platforms: [], channels: [], elastic: true, offsetByCycle: { "4": 0, "6": 0, "12": 3 } },
      { scope: "Kickoff", title: "Data Model Finalised", owner: "Client team", priority: "medium", platforms: [], channels: [], elastic: true, offsetByCycle: { "4": 5, "6": 7, "12": 14 } },
    ],
  },
  {
    week: 2,
    label: "Staging Deployment",
    elastic: true,
    tasks: [
      { scope: "Website", title: "SDK Set Up", owner: "Client tech team", priority: "medium", platforms: ["Website"], channels: [], elastic: false, fixedWeek: 1, offsetByCycle: { "4": 5, "6": 5, "12": 5 } },
      { scope: "Web App", title: "SDK Set Up", owner: "Client tech team", priority: "medium", platforms: ["Web App"], channels: [], elastic: false, fixedWeek: 1, offsetByCycle: { "4": 5, "6": 5, "12": 5 } },
      { scope: "Website", title: "User Tracking", owner: "Client tech team", priority: "medium", platforms: ["Website"], channels: [], elastic: false, fixedWeek: 2, offsetByCycle: { "4": 10, "6": 10, "12": 10 } },
      { scope: "Web App", title: "User Tracking", owner: "Client tech team", priority: "medium", platforms: ["Web App"], channels: [], elastic: false, fixedWeek: 2, offsetByCycle: { "4": 10, "6": 10, "12": 10 } },
      { scope: "Website", title: "Event Tracking", owner: "Client tech team", priority: "medium", platforms: ["Website"], channels: [], elastic: true, offsetByCycle: { "4": 10, "6": 15, "12": 21 } },
      { scope: "Web App", title: "Event Tracking", owner: "Client tech team", priority: "medium", platforms: ["Web App"], channels: [], elastic: true, offsetByCycle: { "4": 10, "6": 15, "12": 35 } },
      { scope: "Website", title: "Web Push Setup", owner: "Client tech team", priority: "medium", platforms: ["Website"], channels: ["Web Push", "Push"], elastic: true, offsetByCycle: { "4": 5, "6": 5, "12": 14 } },
      { scope: "Web App", title: "Web Push Setup", owner: "Client tech team", priority: "medium", platforms: ["Web App"], channels: ["Web Push", "Push"], elastic: true, offsetByCycle: { "4": 10, "6": 15, "12": 28 } },
      { scope: "Android", title: "SDK Set Up", owner: "Client tech team", priority: "medium", platforms: ["Android"], channels: [], elastic: false, fixedWeek: 1, offsetByCycle: { "4": 5, "6": 5, "12": 5 } },
      { scope: "Android", title: "User Tracking", owner: "Client tech team", priority: "medium", platforms: ["Android"], channels: [], elastic: false, fixedWeek: 2, offsetByCycle: { "4": 10, "6": 10, "12": 10 } },
      { scope: "Android", title: "Event Tracking", owner: "Client tech team", priority: "medium", platforms: ["Android"], channels: [], elastic: true, offsetByCycle: { "4": 10, "6": 15, "12": 35 } },
      { scope: "Android", title: "Push Setup", owner: "Client tech team", priority: "medium", platforms: ["Android"], channels: ["Push"], elastic: true, offsetByCycle: { "4": 10, "6": 15, "12": 28 } },
      { scope: "Android", title: "Screen Tracking", owner: "Client tech team", priority: "medium", platforms: ["Android"], channels: [], elastic: true, offsetByCycle: { "4": 10, "6": 15, "12": 35 } },
      { scope: "Android", title: "Deeplinks", owner: "Client tech team", priority: "medium", platforms: ["Android"], channels: [], elastic: true, offsetByCycle: { "4": 10, "6": 15, "12": 28 } },
      { scope: "Android", title: "Silent / Force Login", owner: "Client tech team", priority: "medium", platforms: ["Android"], channels: [], elastic: true, offsetByCycle: { "4": 10, "6": 15, "12": 28 } },
      { scope: "iOS", title: "SDK Set Up", owner: "Client tech team", priority: "medium", platforms: ["iOS"], channels: [], elastic: false, fixedWeek: 1, offsetByCycle: { "4": 5, "6": 5, "12": 5 } },
      { scope: "iOS", title: "User Tracking", owner: "Client tech team", priority: "medium", platforms: ["iOS"], channels: [], elastic: false, fixedWeek: 2, offsetByCycle: { "4": 10, "6": 10, "12": 10 } },
      { scope: "iOS", title: "Event Tracking", owner: "Client tech team", priority: "medium", platforms: ["iOS"], channels: [], elastic: true, offsetByCycle: { "4": 10, "6": 15, "12": 35 } },
      { scope: "iOS", title: "Push Setup", owner: "Client tech team", priority: "medium", platforms: ["iOS"], channels: ["Push"], elastic: true, offsetByCycle: { "4": 10, "6": 15, "12": 28 } },
      { scope: "iOS", title: "Rich Push Setup", owner: "Client tech team", priority: "medium", platforms: ["iOS"], channels: ["Push"], elastic: true, offsetByCycle: { "4": 10, "6": 15, "12": 28 } },
      { scope: "iOS", title: "Screen Tracking", owner: "Client tech team", priority: "medium", platforms: ["iOS"], channels: [], elastic: true, offsetByCycle: { "4": 10, "6": 15, "12": 35 } },
      { scope: "iOS", title: "Silent / Force Login", owner: "Client tech team", priority: "medium", platforms: ["iOS"], channels: [], elastic: true, offsetByCycle: { "4": 10, "6": 15, "12": 28 } },
      { scope: "iOS", title: "Deeplinks", owner: "Client tech team", priority: "medium", platforms: ["iOS"], channels: [], elastic: true, offsetByCycle: { "4": 10, "6": 15, "12": 28 } },
      { scope: "Communication Channels", title: "Email setup", owner: "Cpaas / Client team", priority: "medium", platforms: [], channels: ["Email"], elastic: true, offsetByCycle: { "4": 10, "6": 10, "12": 21 } },
      { scope: "Communication Channels", title: "SMS setup", owner: "Cpaas / Client team", priority: "medium", platforms: [], channels: ["SMS"], elastic: true, offsetByCycle: { "4": 10, "6": 10, "12": 21 } },
      { scope: "Communication Channels", title: "Whatsapp setup", owner: "Cpaas / Client team", priority: "medium", platforms: [], channels: ["WhatsApp"], elastic: true, offsetByCycle: { "4": 10, "6": 10, "12": 21 } },
      { scope: "Communication Channels", title: "RCS setup", owner: "Cpaas / Client team", priority: "medium", platforms: [], channels: ["RCS"], elastic: true, offsetByCycle: { "4": 10, "6": 10, "12": 21 } },
      { scope: "Communication Channels", title: "IVR setup", owner: "Cpaas / Client team", priority: "medium", platforms: [], channels: ["IVR"], elastic: true, offsetByCycle: { "4": 10, "6": 10, "12": 21 } },
      { scope: "Rest API", title: "User Tracking", owner: "Client tech team", priority: "medium", platforms: ["REST API"], channels: [], elastic: false, fixedWeek: 2, offsetByCycle: { "4": 10, "6": 10, "12": 10 } },
      { scope: "Rest API", title: "Event Tracking", owner: "Client tech team", priority: "medium", platforms: ["REST API"], channels: [], elastic: true, offsetByCycle: { "4": 10, "6": 15, "12": 35 } },
      { scope: "Website", title: "Website Staging Audit", owner: "Webengage OBM", priority: "medium", platforms: ["Website"], channels: [], elastic: true, offsetByCycle: { "4": 15, "6": 17, "12": 42 } },
      { scope: "Web App", title: "Web App Staging Audit", owner: "Webengage OBM", priority: "medium", platforms: ["Web App"], channels: [], elastic: true, offsetByCycle: { "4": 17, "6": 21, "12": 49 } },
      { scope: "Website", title: "WebPush Audit", owner: "Webengage OBM", priority: "medium", platforms: ["Website"], channels: ["Web Push", "Push"], elastic: true, offsetByCycle: { "4": 15, "6": 17, "12": 42 } },
      { scope: "Web App", title: "WebPush Audit", owner: "Webengage OBM", priority: "medium", platforms: ["Web App"], channels: ["Web Push", "Push"], elastic: true, offsetByCycle: { "4": 17, "6": 21, "12": 49 } },
      { scope: "Website", title: "Onsite Notification Audit", owner: "Webengage OBM", priority: "medium", platforms: ["Website"], channels: ["On-site Notification"], elastic: true, offsetByCycle: { "4": 15, "6": 17, "12": 42 } },
      { scope: "Web App", title: "Onsite Notification Audit", owner: "Webengage OBM", priority: "medium", platforms: ["Web App"], channels: ["On-site Notification"], elastic: true, offsetByCycle: { "4": 17, "6": 21, "12": 49 } },
      { scope: "Website", title: "Staging Fixes as per Audit Report", owner: "Client tech team", priority: "medium", platforms: ["Website"], channels: [], elastic: true, offsetByCycle: { "4": 17, "6": 21, "12": 42 } },
      { scope: "Web App", title: "Staging Fixes as per Audit Report", owner: "Client tech team", priority: "medium", platforms: ["Web App"], channels: [], elastic: true, offsetByCycle: { "4": 21, "6": 25, "12": 49 } },
      { scope: "Android", title: "Android Staging Audit", owner: "Webengage OBM", priority: "medium", platforms: ["Android"], channels: [], elastic: true, offsetByCycle: { "4": 17, "6": 21, "12": 49 } },
      { scope: "Android", title: "Push Android", owner: "Webengage OBM", priority: "medium", platforms: ["Android"], channels: ["Push"], elastic: true, offsetByCycle: { "4": 17, "6": 21, "12": 49 } },
      { scope: "Android", title: "In-App Android", owner: "Webengage OBM", priority: "medium", platforms: ["Android"], channels: ["In-App"], elastic: true, offsetByCycle: { "4": 17, "6": 21, "12": 49 } },
      { scope: "Android", title: "Deeplinks", owner: "Webengage OBM", priority: "medium", platforms: ["Android"], channels: [], elastic: true, offsetByCycle: { "4": 17, "6": 21, "12": 49 } },
      { scope: "Android", title: "Staging Fixes as per Audit Report", owner: "Client tech team", priority: "medium", platforms: ["Android"], channels: [], elastic: true, offsetByCycle: { "4": 21, "6": 25, "12": 49 } },
      { scope: "iOS", title: "iOS Staging Audit", owner: "Webengage OBM", priority: "medium", platforms: ["iOS"], channels: [], elastic: true, offsetByCycle: { "4": 17, "6": 21, "12": 49 } },
      { scope: "iOS", title: "Push, Rich Push iOS", owner: "Webengage OBM", priority: "medium", platforms: ["iOS"], channels: ["Push"], elastic: true, offsetByCycle: { "4": 17, "6": 21, "12": 49 } },
      { scope: "iOS", title: "In-App iOS", owner: "Webengage OBM", priority: "medium", platforms: ["iOS"], channels: ["In-App"], elastic: true, offsetByCycle: { "4": 17, "6": 21, "12": 49 } },
      { scope: "iOS", title: "Deeplinks", owner: "Webengage OBM", priority: "medium", platforms: ["iOS"], channels: [], elastic: true, offsetByCycle: { "4": 17, "6": 21, "12": 49 } },
      { scope: "iOS", title: "Staging Fixes as per Audit Report", owner: "Client tech team", priority: "medium", platforms: ["iOS"], channels: [], elastic: true, offsetByCycle: { "4": 21, "6": 25, "12": 49 } },
      { scope: "Rest API", title: "CRM Staging Audit", owner: "Webengage OBM", priority: "medium", platforms: ["REST API"], channels: [], elastic: true, offsetByCycle: { "4": 17, "6": 25, "12": 49 } },
      { scope: "Rest API", title: "Count Matching", owner: "Webengage team + Client team", priority: "medium", platforms: ["REST API"], channels: [], elastic: true, offsetByCycle: { "4": 17, "6": 25, "12": 49 } },
    ],
  },
  {
    week: 3,
    label: "Production Deployment",
    elastic: true,
    tasks: [
      { scope: "Production Deployment", title: "Create Production Dashboard", owner: "Webengage OBM", priority: "medium", platforms: [], channels: [], elastic: true, offsetByCycle: { "4": 21, "6": 21, "12": 42 } },
      { scope: "Website", title: "Production Migration", owner: "Client tech team", priority: "medium", platforms: ["Website"], channels: [], elastic: true, offsetByCycle: { "4": 22, "6": 27, "12": 56 } },
      { scope: "Web App", title: "Production Migration", owner: "Client tech team", priority: "medium", platforms: ["Web App"], channels: [], elastic: true, offsetByCycle: { "4": 22, "6": 27, "12": 56 } },
      { scope: "Website", title: "Web Push Setup on dashboard", owner: "Client tech team", priority: "medium", platforms: ["Website"], channels: ["Web Push", "Push"], elastic: true, offsetByCycle: { "4": 22, "6": 27, "12": 56 } },
      { scope: "Web App", title: "Web Push Setup on dashboard", owner: "Client tech team", priority: "medium", platforms: ["Web App"], channels: ["Web Push", "Push"], elastic: true, offsetByCycle: { "4": 22, "6": 27, "12": 56 } },
      { scope: "Android", title: "Production Migration", owner: "Client tech team", priority: "medium", platforms: ["Android"], channels: [], elastic: true, offsetByCycle: { "4": 22, "6": 27, "12": 56 } },
      { scope: "Android", title: "Push credentials", owner: "Client tech team", priority: "medium", platforms: ["Android"], channels: ["Push"], elastic: true, offsetByCycle: { "4": 22, "6": 27, "12": 56 } },
      { scope: "iOS", title: "Production Migration", owner: "Client tech team", priority: "medium", platforms: ["iOS"], channels: [], elastic: true, offsetByCycle: { "4": 22, "6": 27, "12": 56 } },
      { scope: "iOS", title: "Push credentials", owner: "Client tech team", priority: "medium", platforms: ["iOS"], channels: ["Push"], elastic: true, offsetByCycle: { "4": 22, "6": 27, "12": 56 } },
      { scope: "Rest API", title: "Production Migration", owner: "Client tech team", priority: "medium", platforms: ["REST API"], channels: [], elastic: true, offsetByCycle: { "4": 22, "6": 27, "12": 56 } },
      { scope: "Communication Channels", title: "Email setup", owner: "Cpaas / Client team", priority: "medium", platforms: [], channels: ["Email"], elastic: true, offsetByCycle: { "4": 22, "6": 10, "12": 21 } },
      { scope: "Communication Channels", title: "SMS setup", owner: "Cpaas / Client team", priority: "medium", platforms: [], channels: ["SMS"], elastic: true, offsetByCycle: { "4": 22, "6": 10, "12": 21 } },
      { scope: "Communication Channels", title: "Whatsapp setup", owner: "Cpaas / Client team", priority: "medium", platforms: [], channels: ["WhatsApp"], elastic: true, offsetByCycle: { "4": 22, "6": 10, "12": 21 } },
      { scope: "Communication Channels", title: "RCS setup", owner: "Cpaas / Client team", priority: "medium", platforms: [], channels: ["RCS"], elastic: true, offsetByCycle: { "4": 22, "6": 10, "12": 21 } },
      { scope: "Communication Channels", title: "IVR setup", owner: "Cpaas / Client team", priority: "medium", platforms: [], channels: ["IVR"], elastic: true, offsetByCycle: { "4": 23, "6": 10, "12": 21 } },
      { scope: "Website", title: "Website Production Audit", owner: "Webengage OBM", priority: "medium", platforms: ["Website"], channels: [], elastic: true, offsetByCycle: { "4": 23, "6": 28, "12": 63 } },
      { scope: "Web App", title: "Web App Production Audit", owner: "Webengage OBM", priority: "medium", platforms: ["Web App"], channels: [], elastic: true, offsetByCycle: { "4": 24, "6": 31, "12": 63 } },
      { scope: "Website", title: "WebPush Audit", owner: "Webengage OBM", priority: "medium", platforms: ["Website"], channels: ["Web Push", "Push"], elastic: true, offsetByCycle: { "4": 23, "6": 28, "12": 63 } },
      { scope: "Web App", title: "WebPush Audit", owner: "Webengage OBM", priority: "medium", platforms: ["Web App"], channels: ["Web Push", "Push"], elastic: true, offsetByCycle: { "4": 24, "6": 31, "12": 63 } },
      { scope: "Website", title: "Onsite Notification Audit", owner: "Webengage OBM", priority: "medium", platforms: ["Website"], channels: ["On-site Notification"], elastic: true, offsetByCycle: { "4": 23, "6": 28, "12": 63 } },
      { scope: "Web App", title: "Onsite Notification Audit", owner: "Webengage OBM", priority: "medium", platforms: ["Web App"], channels: ["On-site Notification"], elastic: true, offsetByCycle: { "4": 24, "6": 31, "12": 63 } },
      { scope: "Website", title: "Prod Fixes as per Audit Report", owner: "Client tech team", priority: "medium", platforms: ["Website"], channels: [], elastic: true, offsetByCycle: { "4": 24, "6": 31, "12": 63 } },
      { scope: "Web App", title: "Prod Fixes as per Audit Report", owner: "Client tech team", priority: "medium", platforms: ["Web App"], channels: [], elastic: true, offsetByCycle: { "4": 25, "6": 36, "12": 70 } },
      { scope: "Android", title: "Android Production Audit", owner: "Webengage OBM", priority: "medium", platforms: ["Android"], channels: [], elastic: true, offsetByCycle: { "4": 24, "6": 31, "12": 63 } },
      { scope: "Android", title: "Push Android", owner: "Webengage OBM", priority: "medium", platforms: ["Android"], channels: ["Push"], elastic: true, offsetByCycle: { "4": 24, "6": 31, "12": 63 } },
      { scope: "Android", title: "In-App Android", owner: "Webengage OBM", priority: "medium", platforms: ["Android"], channels: ["In-App"], elastic: true, offsetByCycle: { "4": 24, "6": 31, "12": 63 } },
      { scope: "Android", title: "Deeplinks", owner: "Webengage OBM", priority: "medium", platforms: ["Android"], channels: [], elastic: true, offsetByCycle: { "4": 24, "6": 31, "12": 63 } },
      { scope: "Android", title: "Prod Fixes as per Audit Report", owner: "Client tech team", priority: "medium", platforms: ["Android"], channels: [], elastic: true, offsetByCycle: { "4": 25, "6": 36, "12": 70 } },
      { scope: "iOS", title: "iOS Production Audit", owner: "Webengage OBM", priority: "medium", platforms: ["iOS"], channels: [], elastic: true, offsetByCycle: { "4": 24, "6": 31, "12": 63 } },
      { scope: "iOS", title: "Push, Rich Push iOS", owner: "Webengage OBM", priority: "medium", platforms: ["iOS"], channels: ["Push"], elastic: true, offsetByCycle: { "4": 24, "6": 31, "12": 63 } },
      { scope: "iOS", title: "In-App iOS", owner: "Webengage OBM", priority: "medium", platforms: ["iOS"], channels: ["In-App"], elastic: true, offsetByCycle: { "4": 24, "6": 31, "12": 63 } },
      { scope: "iOS", title: "Deeplinks", owner: "Webengage OBM", priority: "medium", platforms: ["iOS"], channels: [], elastic: true, offsetByCycle: { "4": 24, "6": 31, "12": 63 } },
      { scope: "iOS", title: "Prod Fixes as per Audit Report", owner: "Client tech team", priority: "medium", platforms: ["iOS"], channels: [], elastic: true, offsetByCycle: { "4": 24, "6": 36, "12": 70 } },
      { scope: "Rest API", title: "CRM Production Audit", owner: "Webengage OBM", priority: "medium", platforms: ["REST API"], channels: [], elastic: true, offsetByCycle: { "4": 25, "6": 37, "12": 70 } },
      { scope: "Rest API", title: "Count Matching", owner: "Webengage team + Client team", priority: "medium", platforms: ["REST API"], channels: [], elastic: true, offsetByCycle: { "4": 25, "6": 37, "12": 70 } },
      { scope: "Rest API", title: "Historical User Data Upload", owner: "Client team", priority: "medium", platforms: ["REST API"], channels: [], elastic: true, offsetByCycle: { "4": 23, "6": 31, "12": 63 } },
      { scope: "Rest API", title: "Historical Events Data Upload", owner: "Client team", priority: "medium", platforms: ["REST API"], channels: [], elastic: true, offsetByCycle: { "4": 23, "6": 31, "12": 63 } },
    ],
  },
  {
    week: 4,
    label: "Training and Use-Cases",
    elastic: true,
    tasks: [
      { scope: "Training and Use-Cases", title: "Training Session I", owner: "Webengage OBM", priority: "medium", platforms: [], channels: [], elastic: true, offsetByCycle: { "4": 23, "6": 36, "12": 77 } },
      { scope: "Training and Use-Cases", title: "Training Session II", owner: "Webengage OBM", priority: "medium", platforms: [], channels: [], elastic: true, offsetByCycle: { "4": 23, "6": 36, "12": 77 } },
      { scope: "Training and Use-Cases", title: "Training Session III", owner: "Webengage OBM", priority: "medium", platforms: [], channels: [], elastic: true, offsetByCycle: { "4": 23, "6": 36, "12": 77 } },
      { scope: "Communication Channels", title: "Email Warmup Journey Live", owner: "Webengage OBM", priority: "medium", platforms: [], channels: ["Email"], elastic: true, offsetByCycle: { "4": 23, "6": 36, "12": 77 } },
      { scope: "Communication Channels", title: "Whatsapp Warmup Journey Live", owner: "Webengage OBM", priority: "medium", platforms: [], channels: ["WhatsApp"], elastic: true, offsetByCycle: { "4": 23, "6": 36, "12": 77 } },
      { scope: "Communication Channels", title: "Send Dashboard Recording", owner: "Webengage OBM", priority: "medium", platforms: [], channels: [], elastic: true, offsetByCycle: { "4": 23, "6": 36, "12": 77 } },
    ],
  },
  {
    week: 5,
    label: "Go Live",
    elastic: true,
    tasks: [
      { scope: "All Integrated Domains", title: "Integration / Domains check", owner: "Webengage OBM", priority: "medium", platforms: [], channels: [], elastic: true, offsetByCycle: { "4": 27, "6": 40, "12": 82 } },
    ],
  },
];
const STATUS_FILL = {
  "not started": "var(--status-fill-not-started)",
  "in progress": "var(--status-fill-in-progress)",
  "delayed": "var(--status-fill-delayed)",
  "blocked": "var(--status-fill-blocked)",
  "completed": "var(--status-fill-completed)",
};

const nodes = {
  headerDisplayName: document.getElementById("headerDisplayName"),
  themeToggle: document.getElementById("themeToggle"),
  searchInput: document.getElementById("searchInput"),
  searchDropdown: document.getElementById("searchDropdown"),
  searchResults: document.getElementById("searchResults"),
  notifBell: document.getElementById("notifBell"),
  notifBadge: document.getElementById("notifBadge"),
  notifDropdown: document.getElementById("notifDropdown"),
  notifDropdownList: document.getElementById("notifDropdownList"),
  userWidget: document.getElementById("userWidget"),
  userDropdown: document.getElementById("userDropdown"),
  userDropdownSettingsLink: document.getElementById("userDropdownSettingsLink"),
  userDropdownSignOut: document.getElementById("userDropdownSignOut"),

  sidebarAddProject: document.getElementById("sidebarAddProject"),

  dashboardScreen: document.getElementById("dashboardScreen"),
  categoryScreen: document.getElementById("categoryScreen"),
  projectScreen: document.getElementById("projectScreen"),
  addProjectScreen: document.getElementById("addProjectScreen"),
  createReportScreen: document.getElementById("createReportScreen"),
  calendarScreen: document.getElementById("calendarScreen"),
  teamScreen: document.getElementById("teamScreen"),
  settingsScreen: document.getElementById("settingsScreen"),

  dashFolderGrid: document.getElementById("dashFolderGrid"),

  homeAddProject: document.getElementById("homeAddProject"),
  backToHome: document.getElementById("backToHome"),
  backToCategory: document.getElementById("backToCategory"),
  categoryEyebrow: document.getElementById("categoryEyebrow"),
  categoryTitle: document.getElementById("categoryTitle"),
  categoryBadge: document.getElementById("categoryBadge"),
  categoryList: document.getElementById("categoryList"),
  categorySubtitle: document.getElementById("categorySubtitle"),
  categoryMore: document.getElementById("categoryMore"),
  categoryCount: document.getElementById("categoryCount"),
  categoryLoadMore: document.getElementById("categoryLoadMore"),
  projectTitle: document.getElementById("projectTitle"),
  projectStatusBadge: document.getElementById("projectStatusBadge"),
  projStage: document.getElementById("projStage"),
  projStageNote: document.getElementById("projStageNote"),
  deleteProjectBtn: document.getElementById("deleteProjectBtn"),
  projKickoff: document.getElementById("projKickoff"),
  projGoLive: document.getElementById("projGoLive"),
  projDetailsForm: document.getElementById("projDetailsForm"),
  projEditToggle: document.getElementById("projEditToggle"),
  projCancelEdit: document.getElementById("projCancelEdit"),
  projName: document.getElementById("projName"),
  projCsm: document.getElementById("projCsm"),
  projOnboardingManager: document.getElementById("projOnboardingManager"),
  projSalesOwner: document.getElementById("projSalesOwner"),
  projCycleWeeks: document.getElementById("projCycleWeeks"),
  projTechTeam: document.getElementById("projTechTeam"),
  projVendorField: document.getElementById("projVendorField"),
  projVendorName: document.getElementById("projVendorName"),
  projNotes: document.getElementById("projNotes"),
  projTimelineNote: document.getElementById("projTimelineNote"),
  npCycleHint: document.getElementById("npCycleHint"),
  projectOverview: document.getElementById("projectOverview"),
  projectScope: document.getElementById("projectScope"),
  projectTimelineFields: document.getElementById("projectTimelineFields"),
  projectDetailsFields: document.getElementById("projectDetailsFields"),
  teamWebengage: document.getElementById("teamWebengage"),
  teamByProject: document.getElementById("teamByProject"),
  projectPhases: document.getElementById("projectPhases"),
  projScopeEdit: document.getElementById("projScopeEdit"),
  projScopeForm: document.getElementById("projScopeForm"),
  projScopeCancel: document.getElementById("projScopeCancel"),
  projPlatforms: document.getElementById("projPlatforms"),
  projChannels: document.getElementById("projChannels"),
  projScopeTechTeam: document.getElementById("projScopeTechTeam"),
  projScopeVendorField: document.getElementById("projScopeVendorField"),
  projScopeVendor: document.getElementById("projScopeVendor"),
  projScopeHistorical: document.getElementById("projScopeHistorical"),
  projScopeIdentifier: document.getElementById("projScopeIdentifier"),
  projTimelineEdit: document.getElementById("projTimelineEdit"),
  projPhasesEdit: document.getElementById("projPhasesEdit"),
  projectSummary: document.getElementById("projectSummary"),
  projectDetailsView: document.getElementById("projectDetailsView"),
  projectReportView: document.getElementById("projectReportView"),
  projectScreenHead: document.getElementById("projectScreenHead"),
  projectReportTitle: document.getElementById("projectReportTitle"),
  openWeeklyReport: document.getElementById("openWeeklyReport"),
  backToProjectDetails: document.getElementById("backToProjectDetails"),
  editWeeklyReports: document.getElementById("editWeeklyReports"),
  projectReportOutput: document.getElementById("projectReportOutput"),
  projectReportState: document.getElementById("projectReportState"),
  reportWeekSelect: document.getElementById("reportWeekSelect"),
  generateReport: document.getElementById("generateReport"),
  downloadReport: document.getElementById("downloadReport"),
  addWeekFromTemplate: document.getElementById("addWeekFromTemplate"),

  addProjectForm: document.getElementById("addProjectForm"),
  wizardSteps: document.getElementById("wizardSteps"),
  npNav: document.getElementById("npNav"),
  npBack: document.getElementById("npBack"),
  npNext: document.getElementById("npNext"),
  npProgress: document.getElementById("npProgress"),
  npSaveDraft: document.getElementById("npSaveDraft"),
  appError: document.getElementById("appError"),
  authOverlay: document.getElementById("authOverlay"),
  authTitle: document.getElementById("authTitle"),
  authIntro: document.getElementById("authIntro"),
  authError: document.getElementById("authError"),
  authEmail: document.getElementById("authEmail"),
  authHint: document.getElementById("authHint"),
  authForm: document.getElementById("authForm"),
  authLocalNote: document.getElementById("authLocalNote"),

  debugPanel: document.getElementById("debugPanel"),
  debugBody: document.getElementById("debugBody"),
  debugCopy: document.getElementById("debugCopy"),
  debugClose: document.getElementById("debugClose"),
  npError: document.getElementById("npError"),
  npSummaryPanel: document.getElementById("npSummaryPanel"),
  npSummary: document.getElementById("npSummary"),
  npReviewBody: document.getElementById("npReviewBody"),
  npPlatforms: document.getElementById("npPlatforms"),
  npVendorNameField: document.getElementById("npVendorNameField"),
  npPocList: document.getElementById("npPocList"),
  npAddPoc: document.getElementById("npAddPoc"),
  cancelAddProject: document.getElementById("cancelAddProject"),
  btnCancelAddProject: document.getElementById("btnCancelAddProject"),
  reportsIndexProject: document.getElementById("reportsIndexProject"),
  reportsIndexList: document.getElementById("reportsIndexList"),
  reportsNewBtn: document.getElementById("reportsNewBtn"),
  createReportTitle: document.getElementById("createReportTitle"),
  cancelCreateReport: document.getElementById("cancelCreateReport"),

  calendarGrid: document.getElementById("calendarGrid"),
  calendarMonthLabel: document.getElementById("calendarMonthLabel"),
  calendarSelectedList: document.getElementById("calendarSelectedList"),
  calendarPrev: document.getElementById("calendarPrev"),
  calendarNext: document.getElementById("calendarNext"),


  templatesScreen: document.getElementById("templatesScreen"),
  templatesList: document.getElementById("templatesList"),
  templatesAddWeek: document.getElementById("templatesAddWeek"),
  templatesReloadFile: document.getElementById("templatesReloadFile"),
  templatesReset: document.getElementById("templatesReset"),

  settingsForm: document.getElementById("settingsForm"),
  settingsDisplayName: document.getElementById("settingsDisplayName"),
  settingsSavedNote: document.getElementById("settingsSavedNote"),
  settingsOrigin: document.getElementById("settingsOrigin"),
  settingsExport: document.getElementById("settingsExport"),
  settingsImport: document.getElementById("settingsImport"),
  settingsImportFile: document.getElementById("settingsImportFile"),
  settingsClear: document.getElementById("settingsClear"),
  settingsDemoSelect: document.getElementById("settingsDemoSelect"),
  settingsDemoLoad: document.getElementById("settingsDemoLoad"),
  settingsDemoNote: document.getElementById("settingsDemoNote"),
  settingsDataStats: document.getElementById("settingsDataStats"),
  syncPreview: document.getElementById("syncPreview"),
  syncApply: document.getElementById("syncApply"),
  syncResult: document.getElementById("syncResult"),
  syncList: document.getElementById("syncList"),
  syncNote: document.getElementById("syncNote"),
  settingsAccount: document.getElementById("settingsAccount"),
};

const SCREEN_NODES = {
  "dashboard": nodes.dashboardScreen,
  "reports-category": nodes.categoryScreen,
  "reports-project": nodes.projectScreen,
  "create-report": nodes.createReportScreen,
  "calendar": nodes.calendarScreen,
  "team": nodes.teamScreen,
  "settings": nodes.settingsScreen,
  "templates": nodes.templatesScreen,
  "add-project": nodes.addProjectScreen,
};

let state = loadState();
state = ensureDefaults(state);
applyTheme(state.settings.theme);

let uiState = {
  screen: "dashboard",
  activeNav: "dashboard",
  category: "current",
  projectId: null,
  editingLastId: null,
  editingUpcomingId: null,
  returnScreen: null,
  calendarMonth: null,
  calendarSelectedDate: null,
  wizardStep: 1,
  wizardSavedId: null,
  projectView: "details",
  categoryShown: 12,
  openReportRows: new Set(),
  /* Carried rows ticked off in a later week's editor. They stay listed, struck through, until
     the next time the screen is opened, so a row does not vanish from under the pointer. */
  keepCarried: new Set(),
};
let latestReportText = "";
let taskCounter = 0;
let subtaskCounter = 0;

const NAV_HANDLERS = {
  "dashboard": openDashboard,
  "calendar": openCalendar,
  "team": openTeam,
  "templates": openTemplates,
};

/* All start-up work runs from here, invoked at the very end of this file. Module-level
   `const`s are in the temporal dead zone until their declaration is evaluated, so boot
   code must not run before them — several bugs came from exactly that.
   Function declarations hoist, so boot() itself can be called from the bottom. */
function boot() {
  document.querySelectorAll(".nav-item").forEach((button) => {
    button.addEventListener("click", () => {
      const handler = NAV_HANDLERS[button.dataset.navKey];
      if (handler) handler();
    });
  });

  /* The dashboard's four cards are rebuilt on every render, so their headings are wired up in
     renderDashFolderLists() rather than once here. */
  nodes.backToHome.addEventListener("click", () => openDashboard());
  nodes.backToCategory.addEventListener("click", () => openCategory(uiState.category));
  nodes.generateReport.addEventListener("click", () => generateReportPdf());
  nodes.downloadReport.addEventListener("click", () => copyReportHtml());

  nodes.sidebarAddProject.addEventListener("click", () => openAddProject());
  nodes.homeAddProject.addEventListener("click", () => openAddProject());
  nodes.cancelAddProject.addEventListener("click", () => navigateToScreen(uiState.returnScreen));
  nodes.btnCancelAddProject.addEventListener("click", () => navigateToScreen(uiState.returnScreen));
  nodes.addProjectForm.addEventListener("submit", (e) => handleWizardSubmit(e));
  nodes.npBack.addEventListener("click", () => goToWizardStep(uiState.wizardStep - 1));
  nodes.npSaveDraft.addEventListener("click", () => {
    showWizardError("");
    try {
      saveProject({ asDraft: true });
    } catch (error) {
      showWizardError(`Could not save draft: ${error.message}`);
      throw error;
    }
  });
  nodes.npAddPoc.addEventListener("click", () => addPocRow());
  nodes.addProjectForm.addEventListener("change", (e) => handleWizardChange(e));
  nodes.addProjectForm.addEventListener("input", (e) => {
    if (e.target.matches("input, select, textarea")) renderWizardSummary();
  });
  nodes.npSummary.addEventListener("click", (e) => {
    const edit = e.target.closest("[data-goto-step]");
    if (edit) goToWizardStep(Number(edit.dataset.gotoStep));
  });
  nodes.wizardSteps.addEventListener("click", (e) => {
    const step = e.target.closest(".wizard-step");
    if (step) goToWizardStep(Number(step.dataset.step));
  });

  nodes.openWeeklyReport.addEventListener("click", () => setProjectView("report"));
  nodes.backToProjectDetails.addEventListener("click", () => setProjectView("details"));
  nodes.reportWeekSelect.addEventListener("change", () => {
    uiState.reportWeekId = nodes.reportWeekSelect.value || null;
    renderReport(buildReport(uiState.projectId));
  });
  nodes.editWeeklyReports.addEventListener("click", () => openCreateReport(uiState.projectId, null, { editing: false }));
  nodes.addWeekFromTemplate.addEventListener("click", () => addWeekToProject(uiState.projectId));
  nodes.deleteProjectBtn.addEventListener("click", () => deleteProject(uiState.projectId));
  wireCloudControls();
  const addPoc = document.getElementById("projAddPoc");
  if (addPoc) addPoc.addEventListener("click", () => {
    const row = addProjectPocRow();
    if (row) row.querySelector('[data-key="name"]').focus();
  });
  wireImportControls();
  nodes.projEditToggle.addEventListener("click", () => toggleProjectDetails(true));
  /* Kickoff, go-live and cycle length live in the project details form, so the Timeline card's
     Edit opens that rather than duplicating the fields. */
  nodes.projTimelineEdit.addEventListener("click", () => toggleProjectDetails(true));
  nodes.projPhasesEdit.addEventListener("click", () => navigateToScreen("templates"));
  nodes.categoryLoadMore.addEventListener("click", () => {
    uiState.categoryShown += CATEGORY_PAGE_SIZE;
    renderCategoryScreen();
  });
  nodes.projScopeEdit.addEventListener("click", () => toggleProjectScope(true));
  nodes.projScopeCancel.addEventListener("click", () => toggleProjectScope(false));
  nodes.projScopeForm.addEventListener("submit", (e) => saveProjectScope(e));
  nodes.projScopeTechTeam.addEventListener("change", () => {
    nodes.projScopeVendorField.hidden = nodes.projScopeTechTeam.value !== "outsourced";
  });
  nodes.projCancelEdit.addEventListener("click", () => toggleProjectDetails(false));
  nodes.projDetailsForm.addEventListener("submit", (e) => saveProjectDetails(e));
  nodes.projStage.addEventListener("change", () => setProjectStage(nodes.projStage.value));
  nodes.projTechTeam.addEventListener("change", () => {
    nodes.projVendorField.hidden = nodes.projTechTeam.value !== "outsourced";
  });
  /* Only the cycle length moves go-live now; the kickoff is the call date and schedules
     nothing. */
  nodes.projCycleWeeks.addEventListener("change", () => {
    const project = state.projects.find((item) => item.id === uiState.projectId);
    const anchor = project ? projectAnchorDate(project) : nodes.projKickoff.value;
    nodes.projGoLive.value = computeGoLiveDate(anchor, nodes.projCycleWeeks.value);
  });
  ["npKickoffDate", "npCycleWeeks"].forEach((id) => {
    const node = document.getElementById(id);
    if (node) node.addEventListener("change", () => syncGoLiveFromCycle());
  });
  nodes.cancelCreateReport.addEventListener("click", () => navigateToScreen(uiState.returnScreen));
  nodes.reportsIndexProject.addEventListener("change", () => {
    uiState.projectId = nodes.reportsIndexProject.value || null;
    renderReportsIndex(nodes.reportsIndexProject.value);
  });
  nodes.reportsIndexList.addEventListener("click", (e) => handleReportsIndexClick(e));
  nodes.reportsIndexList.addEventListener("input", (e) => handleReportsIndexInput(e));
  nodes.reportsIndexList.addEventListener("change", (e) => handleReportsIndexInput(e));
  nodes.reportsNewBtn.addEventListener("click", () => {
    addWeeklyReport(nodes.reportsIndexProject.value || null);
  });

  nodes.calendarPrev.addEventListener("click", () => shiftCalendarMonth(-1));
  nodes.calendarNext.addEventListener("click", () => shiftCalendarMonth(1));

  nodes.settingsForm.addEventListener("submit", (e) => saveSettings(e));

  nodes.authForm.addEventListener("submit", (e) => handleEmailSignIn(e));

  nodes.syncPreview.addEventListener("click", () => previewTemplateSync());
  nodes.syncApply.addEventListener("click", () => applyTemplateSync());

  nodes.settingsExport.addEventListener("click", () => exportBackup());
  nodes.settingsClear.addEventListener("click", () => clearAllData({ keepTemplates: true }));
  nodes.settingsDemoLoad.addEventListener("click", () => loadDemoData(nodes.settingsDemoSelect.value));
  nodes.settingsDemoSelect.addEventListener("change", () => describeSelectedDemo());
  nodes.settingsImport.addEventListener("click", () => nodes.settingsImportFile.click());
  nodes.settingsImportFile.addEventListener("change", (e) => {
    if (e.target.files && e.target.files[0]) importBackup(e.target.files[0]);
    e.target.value = "";
  });

  nodes.templatesList.addEventListener("input", (e) => handleTemplatesInput(e));
  nodes.templatesList.addEventListener("change", (e) => handleTemplatesInput(e));
  nodes.templatesList.addEventListener("click", (e) => handleTemplatesClick(e));
  nodes.templatesAddWeek.addEventListener("click", () => addTemplateWeek());
  nodes.templatesReloadFile.addEventListener("click", () => reloadTemplatesFromFile());
  nodes.templatesReset.addEventListener("click", () => resetTemplatesToDefault());

  nodes.themeToggle.addEventListener("click", () => toggleTheme());
  nodes.searchInput.addEventListener("input", () => renderSearchResults());
  nodes.searchInput.addEventListener("focus", () => renderSearchResults());
  nodes.searchInput.addEventListener("click", (e) => e.stopPropagation());
  nodes.searchInput.addEventListener("keydown", (e) => handleSearchKeydown(e));
  nodes.notifBell.addEventListener("click", (e) => { e.stopPropagation(); toggleNotifDropdown(); });
  nodes.userWidget.addEventListener("click", (e) => { e.stopPropagation(); toggleUserDropdown(); });
  nodes.userDropdownSettingsLink.addEventListener("click", () => { closeDropdowns(); openSettings(); });
  nodes.userDropdownSignOut.addEventListener("click", () => { closeDropdowns(); signOutSession(); });
  document.addEventListener("click", () => closeDropdowns());

  /* Nothing should ever fail silently again: surface uncaught errors in the UI, not just
     the console, so a dead-looking button always says why it is dead. */
  /* ...but only the app's own errors. Browser extensions run scripts on the page too, and their
     failures arrive here as well (one surfaced as "reading 'M_ID'", from no file of ours). Those
     are logged for the debug panel and never shown as the app's error. */
  const isOwnError = (filename, stack) => {
    const ownSource = (text) => String(text || "").includes(location.origin) || String(text || "").startsWith("file:");
    if (filename) return ownSource(filename);
    return ownSource(stack);
  };
  window.addEventListener("error", (event) => {
    debugLog(`ERROR ${event.message} @ ${event.filename || "?"}:${event.lineno || "?"}`);
    if (!isOwnError(event.filename, event.error && event.error.stack)) return;
    showAppError(event.message);
  });
  window.addEventListener("unhandledrejection", (event) => {
    debugLog(`REJECTION ${String(event.reason)}`);
    if (!isOwnError("", event.reason && event.reason.stack)) return;
    showAppError(String(event.reason));
  });
  nodes.appError.addEventListener("click", () => dismissAppBanner());
  nodes.debugClose.addEventListener("click", () => setDebugPanel(false));
  nodes.debugCopy.addEventListener("click", () => copyDebugReport());
  document.addEventListener("keydown", (event) => {
    if (event.shiftKey && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") {
      event.preventDefault();
      setDebugPanel(nodes.debugPanel.hidden);
    }
  });

  document.title = "Weekly Report Dashboard";
  debugLog(`boot url=${location.href}`);
  renderAll();
  safeRender(registerServiceWorker);
  if (location.search.includes("debug") || location.hash.includes("debug")) {
    setDebugPanel(true);
  }

  /* ?login renders the sign-in page for design review without any backend configured. */
  if (location.search.includes("login")) {
    nodes.authOverlay.hidden = false;
    nodes.authLocalNote.hidden = false;
    nodes.authLocalNote.textContent = "Preview only — no backend configured, so signing in will not work yet.";
  }

  if (location.search.includes("reset")) {
    const wipeTemplates = location.search.includes("reset=all");
    /* Strip the flag before doing the work: leaving ?reset in the address bar means every
       later refresh silently wipes the data again. */
    clearResetFlagFromUrl();
    clearAllData({ keepTemplates: !wipeTemplates });
  }


  /* Supabase when supabase-config.json is filled in (magic-link accounts, data synced to the
     database); otherwise the local email gate, exactly as before. */
  initCloud()
    .then((enabled) => { if (!enabled) startSession(); })
    .catch((error) => {
      debugLog(`cloud init failed: ${error.message}`);
      startSession();
    });
renderDemoDataOptions();

  /* Prefer the editable JSON file over the copy compiled into app.js — on first run, and
     again whenever the master plan changes. Without the version check a browser kept the
     plan it first saw for ever: after the move to the team's sheet every task in a stale
     copy resolved to N+0 and piled into week 1. */
  if (!state.weekTemplatesSeeded || !templatesAreCurrent()) {
    const refreshing = state.weekTemplatesSeeded;
    state.weekTemplatesSeeded = true;
    saveState();
    seedTemplatesFromFile({ silent: true }).then((ok) => {
      if (ok && refreshing) {
        showAppInfo(`Master plan updated to the latest version — ${state.weekTemplates.length} phases, ${state.weekTemplates.reduce((total, week) => total + week.tasks.length, 0)} tasks. Existing projects keep the plan they were created with.`);
      }
    });
  }

  /* On load as well as on opening the reports screen: a week can run out while nobody is
     looking, and the work that outlived it should be on the next week's list by the time
     anyone reads the dashboard. */
  realignAllProjects();
  const carried = carryForwardOverdueTasks();
  if (carried) {
    renderAll();
    announceCarriedForward(carried);
  }
}

/* Stale either because the version moved on, or because the stored plan predates a field the
   scheduler needs — a task with no offsets would otherwise silently land in week 1. */
function templatesAreCurrent() {
  if ((state.weekTemplatesVersion || "") !== WEEK_TEMPLATE_VERSION) return false;
  return (state.weekTemplates || []).every((week) =>
    (week.tasks || []).every((task) => Object.keys(task.offsetByCycle || {}).length));
}

/* The project page has two views: its details, and the weekly report on its own. Kept as one
   screen so the project stays loaded and Back is instant, rather than a second screen that
   would have to re-resolve the project. */
function setProjectView(view) {
  uiState.projectView = view === "report" ? "report" : "details";
  const showingReport = uiState.projectView === "report";
  nodes.projectDetailsView.hidden = showingReport;
  nodes.projectReportView.hidden = !showingReport;
  nodes.projectScreenHead.hidden = showingReport;

  const project = state.projects.find((item) => item.id === uiState.projectId);
  nodes.projectReportTitle.textContent = project ? `${project.name} — Weekly Report` : "Weekly Report";
  nodes.projectScreen.scrollIntoView({ behavior: "smooth", block: "start" });
}


/* A task stays owned by the week it was planned in. Earlier weeks' unfinished work is shown
   here, labelled with where it came from, so the history of what a week actually contained is
   not rewritten every time someone opens a later week. Moving a task between weeks is the
   explicit "Shift to next week" action. */
/* Work carried from earlier weeks means work that is *late*: its week has ended and it is
   still not done. Counting everything unfinished in every earlier week instead would put
   "+14 carried" on week 6 of a project where nothing has started — which is not slippage, it
   is work that is not due yet. Both the count and the modal's list use this, so they agree. */
function weekHasEnded(week, today) {
  const end = toInputDate(shiftDays(new Date(`${week.weekStart}T00:00:00`), 6));
  return end < today;
}

function carriedTasksFor(weeks, index, keepIds) {
  const today = toInputDate(new Date());
  const carried = [];
  weeks.slice(0, index).forEach((week, position) => {
    if (!weekHasEnded(week, today)) return;
    (week.tasks || []).forEach((task) => {
      if (task.status === "completed" && !(keepIds && keepIds.has(task.id))) return;
      /* A task already continued into a later week is represented by that copy, so listing it
         here as well would show one job as two pieces of late work, then three. */
      if (taskWasForwarded(task, weeks, position)) return;
      carried.push({ task, from: position + 1, weekId: week.id });
    });
  });
  return carried;
}

function carriedCountFor(weeks, index, keepIds) {
  return carriedTasksFor(weeks, index, keepIds).length;
}

/* Built in one place because two renderers need it: the list, and the live refresh that
   rewrites this line on every keystroke in the inline editor. */
function reportRowSummary(update, tasks, carried) {
  const done = tasks.filter((task) => task.status === "completed").length;
  const label = update.templateLabel && !/^Week \d+$/.test(update.templateLabel)
    ? update.templateLabel
    : (tasks.length ? "Custom week" : "No tasks due");
  const own = `${tasks.length} task${tasks.length === 1 ? "" : "s"}`;
  const slip = carried ? ` <span class="carried-count">+ ${carried} carried</span>` : "";
  return `${escapeHtml(label)} · ${own}${slip} · ${done} completed`;
}

function clearResetFlagFromUrl() {
  try {
    const url = new URL(location.href);
    url.searchParams.delete("reset");
    history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  } catch (error) {
    debugLog(`could not clean the URL: ${error.message}`);
  }
}

/* One banner, three tones. Errors are red and say what to do about it; confirmations are
   green; neutral notices are blue. Everything is click-to-dismiss. */
const BANNER_DISMISS_MS = 10000;
let bannerTimer = null;

function showAppBanner(message, tone = "error") {
  if (!nodes.appError) {
    return;
  }

  const icon = tone === "error" ? "⚠" : (tone === "success" ? "✓" : "ℹ");
  const suffix = tone === "error" ? " — reload the page, or click to dismiss." : " — click to dismiss.";

  clearTimeout(bannerTimer);
  nodes.appError.className = `app-banner app-banner-${tone}`;
  nodes.appError.textContent = `${icon} ${message}${suffix}`;
  nodes.appError.hidden = false;
  nodes.appError.classList.remove("app-banner-leaving");

  /* Confirmations and notices clear themselves; errors stay until dismissed, since they
     usually need reading or acting on. */
  if (tone !== "error") {
    bannerTimer = setTimeout(() => dismissAppBanner(), BANNER_DISMISS_MS);
  }
}

/* Say what moved. Creating task rows on someone's behalf should not be silent. */
function announceCarriedForward(count) {
  if (!count) return;
  showAppInfo(`${count} ${count === 1 ? "task" : "tasks"} still pending or in progress carried forward into the following week.`);
}

function dismissAppBanner() {
  clearTimeout(bannerTimer);
  if (!nodes.appError || nodes.appError.hidden) return;

  nodes.appError.classList.add("app-banner-leaving");
  bannerTimer = setTimeout(() => {
    nodes.appError.hidden = true;
    nodes.appError.classList.remove("app-banner-leaving");
  }, 260);
}

function showAppError(message) {
  showAppBanner(message, "error");
}

function showAppInfo(message) {
  showAppBanner(message, "info");
}

function showAppSuccess(message) {
  showAppBanner(message, "success");
}

/* ---------- Debug panel (Ctrl/Cmd+Shift+D, or add ?debug to the URL) ---------- */

function debugLog(message) {
  const stamp = new Date().toLocaleTimeString("en-GB", { hour12: false });
  DEBUG_LOG.push(`${stamp}  ${message}`);
  if (DEBUG_LOG.length > 60) DEBUG_LOG.shift();
  if (nodes.debugPanel && !nodes.debugPanel.hidden) renderDebugPanel();
}

function setDebugPanel(visible) {
  nodes.debugPanel.hidden = !visible;
  if (visible) renderDebugPanel();
}

/* Storage is the usual suspect: VS Code's Simple Browser and other embedded webviews
   run the page in a partitioned frame where localStorage reads/writes throw. */
function probeStorage() {
  try {
    const probe = "__probe__";
    localStorage.setItem(probe, "1");
    localStorage.removeItem(probe);
    return "read/write OK";
  } catch (error) {
    return `BLOCKED (${error.name}: ${error.message})`;
  }
}

function buildDebugReport() {
  const lines = [
    `url            ${location.href}`,
    `origin         ${location.origin}`,
    `in iframe      ${window.top !== window.self}  ${window.top !== window.self ? "<-- embedded viewer" : ""}`,
    `secureContext  ${window.isSecureContext}`,
    `randomUUID     ${typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"}`,
    `localStorage   ${probeStorage()}`,
    `serviceWorker  ${navigator.serviceWorker && navigator.serviceWorker.controller ? "controlling" : "not controlling"}`,
    `viewport       ${window.innerWidth}x${window.innerHeight}`,
    "",
    `screen         ${uiState.screen}   (returnScreen=${uiState.returnScreen})`,
    `wizardStep     ${uiState.wizardStep}   savedId=${uiState.wizardSavedId}`,
    `projects       ${state.projects.length}   updates=${state.updates.length}`,
    `addProject DOM hidden=${nodes.addProjectScreen.hidden} display=${getComputedStyle(nodes.addProjectScreen).display}`,
    "",
    "--- log ---",
    ...DEBUG_LOG,
  ];
  return lines.join("\n");
}

function renderDebugPanel() {
  nodes.debugBody.textContent = buildDebugReport();
}

function copyDebugReport() {
  const report = buildDebugReport();
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(report).then(
      () => { nodes.debugCopy.textContent = "Copied"; setTimeout(() => { nodes.debugCopy.textContent = "Copy"; }, 1500); },
      () => selectDebugText(),
    );
    return;
  }

  selectDebugText();
}

function selectDebugText() {
  const range = document.createRange();
  range.selectNodeContents(nodes.debugBody);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

/* Screen visibility is applied FIRST and every content renderer is isolated. Previously a
   throw in any one of them aborted renderAll() before renderScreen() ran, so navigation
   silently did nothing — clicking "+ New Project" left you on the dashboard with no error. */
function renderAll() {
  safeRender(renderScreen);
  safeRender(renderHeader);
  safeRender(renderDashboardScreen);
  safeRender(renderCategoryScreen);
  safeRender(renderProjectScreen);
  safeRender(renderCalendarScreen);
  safeRender(renderTeamScreen);
  safeRender(renderSettingsScreen);
  safeRender(renderTemplatesScreen);
  safeRender(refreshReportsIndex);
  safeRender(renderProjectAccess);
  }

function safeRender(render) {
  try {
    render();
  } catch (error) {
    const name = render.name || "render";
    console.error(`${name}() failed:`, error);
    showAppError(`${name}() failed: ${error.message}`);
  }
}

function renderScreen() {
  Object.entries(SCREEN_NODES).forEach(([key, node]) => {
    node.hidden = uiState.screen !== key;
  });
  renderNavActiveState();
}

function renderNavActiveState() {
  document.querySelectorAll(".nav-item").forEach((el) => {
    el.classList.toggle("active", el.dataset.navKey === uiState.activeNav);
  });
}

function navigateToScreen(screen) {
  if (screen === "reports-category") {
    openCategory(uiState.category);
    return;
  }

  if (screen === "reports-project" && uiState.projectId) {
    openProject(uiState.projectId);
    return;
  }

  const handler = NAV_HANDLERS[screen];
  if (handler) {
    handler();
    return;
  }

  openDashboard();
}

/* ---------- Header (notifications + profile) ---------- */

/* Walks a carried task back to the week it started in. A task that outlives its week is copied
   forward, so the copy sitting in the current week may be the fourth link in a chain; its
   deadline is the end of the *first* week, not the one it has been pushed into. */
function taskOriginWeekIndex(task, weeks, index) {
  let current = task;
  let origin = index;
  /* Bounded: a corrupt `copiedFromTaskId` cycle must not hang the header render. */
  for (let step = 0; step < 60 && current && current.copiedFromTaskId; step += 1) {
    let foundAt = -1;
    let parent = null;
    for (let week = 0; week < origin; week += 1) {
      const hit = (weeks[week].tasks || []).find((item) => item.id === current.copiedFromTaskId);
      if (hit) {
        foundAt = week;
        parent = hit;
      }
    }
    if (foundAt === -1) break;
    origin = foundAt;
    current = parent;
  }
  return origin;
}

/* What the notification bell lists.

   **Overdue is the main one**: a task whose week has ended and which is not completed. The week
   end is the deadline — there is no separate per-task deadline to miss — so work still open when
   its week runs out is late, whatever its status says.

   Two things make this harder than it reads, and both were caught by testing rather than guessed:

   1. Unfinished work does not stay in the past. `carryForwardOverdueTasks()` copies pending and
      in-progress tasks into the current week, so by the time the bell looks, a task that missed
      its week is sitting in a week that has not ended. Asking "has *this* week ended" therefore
      missed exactly the tasks the feature is for. It asks `taskOriginWeekIndex()` instead — has
      the week this work *started* in ended — so carried work is reported as late, which it is.
   2. The same job must be counted once. A chain of copies is reported against its newest link
      only (`taskWasForwarded` skips the older ones), and a task already listed does not also
      list its sub-tasks, or one blocked job would show up as two rows and then three.

   Blocked and delayed are listed too, at both levels. They used to be read off `subtasks` alone,
   so a *task* marked Blocked or Delayed raised nothing — and sub-tasks are an optional extra
   level behind a "+ Sub" link, so most real data has none. The bell read "No blocked or delayed
   items" while the report printed delayed rows. */
function computeAlertItems() {
  const items = [];
  const today = toInputDate(new Date());

  state.projects.forEach((project) => {
    const weeks = projectWeeksSorted(project.id);

    weeks.forEach((week, index) => {
      (week.tasks || []).forEach((task) => {
        /* A later copy stands for this one — its sub-tasks included. */
        if (taskWasForwarded(task, weeks, index)) return;
        if (task.status === "completed") return;

        const origin = weeks[taskOriginWeekIndex(task, weeks, index)];
        const late = origin && origin.weekStart && weekHasEnded(origin, today);
        const flagged = task.status === "blocked" || task.status === "delayed";

        const base = {
          projectId: project.id,
          projectName: project.name || "Untitled project",
          context: week.weekRange || formatWeekRange(week.weekStart),
        };

        if (late) {
          /* Names the week it missed, not the one it has since been carried into — "Overdue"
             beside the current week's dates reads as a contradiction. */
          items.push({
            ...base,
            kind: "overdue",
            title: task.title,
            status: "delayed",
            label: "Overdue",
            context: `due ${origin.weekRange || formatWeekRange(origin.weekStart)}`,
          });
          return;
        }
        if (flagged) {
          items.push({ ...base, kind: "flagged", title: task.title, status: task.status, label: formatStatus(task.status) });
          return;
        }

        /* Only reached when the task itself raised nothing, so one job is never two rows. */
        (task.subtasks || []).forEach((sub) => {
          if (sub.status !== "blocked" && sub.status !== "delayed") return;
          items.push({
            ...base,
            kind: "flagged",
            title: `${task.title} → ${sub.title || "Sub-task"}`,
            status: sub.status,
            label: formatStatus(sub.status),
          });
        });
      });
    });
  });

  /* Overdue first: it is the one with a date already behind it. */
  return items.sort((left, right) => (left.kind === right.kind ? 0 : left.kind === "overdue" ? -1 : 1));
}

/* How far a project has actually got: completed tasks over all its tasks, across every week.
   Sub-tasks are not counted — a task is the unit the report prints and the accordion counts. */
function projectProgress(projectId) {
  let total = 0;
  let done = 0;
  state.updates
    .filter((update) => update.projectId === projectId)
    .forEach((update) => (update.tasks || []).forEach((task) => {
      total += 1;
      if (task.status === "completed") done += 1;
    }));
  return total ? Math.round((done / total) * 100) : 0;
}

function progressBarHtml(percent) {
  return `<span class="progress-track" role="img" aria-label="${percent}% of tasks completed" title="${percent}% of tasks completed">
    <span class="progress-fill" style="width: ${Math.max(2, percent)}%"></span>
  </span>`;
}

/* The dashboard's four cards, one per view in CATEGORY_VIEWS. The heading opens the full list,
   each row opens its project, and the count on the heading is the length of the same filter the
   list is drawn from — so a card cannot claim a number it does not show.

   These replaced a row of four small tiles. The tiles carried the same four numbers and nothing
   else, so the dashboard said how many projects were blocked without saying which. */
const DASH_CARD_LIMIT = 4;

function renderDashFolderLists() {
  const grid = nodes.dashFolderGrid;
  if (!grid) return;

  const today = toInputDate(new Date());

  /* What to say under a project's name. Week position is the useful thing for work in flight;
     on the blocked card it is the stage, because "Week 2 of 4" is not why that project is on
     that card. */
  const subtitle = (project, view) => {
    if (view.value === "blocked") return stageLabel(projectStage(project));
    const weeks = projectWeeksSorted(project.id);
    const position = weeks.findIndex((week) => isDateInUpdateWeek(today, week)) + 1;
    if (position) return `Week ${position} of ${weeks.length}`;
    return weeks.length ? `${weeks.length} week${weeks.length === 1 ? "" : "s"}` : "No weeks yet";
  };

  grid.innerHTML = CATEGORY_VIEWS.map((view) => {
    const projects = state.projects
      .filter((project) => view.match(project))
      .sort((left, right) => (projectLastActivity(right) || 0) - (projectLastActivity(left) || 0));
    const shown = projects.slice(0, DASH_CARD_LIMIT);
    const rest = projects.length - shown.length;

    const rows = shown.length
      ? shown.map((project) => `
          <button type="button" class="folder-card-row" data-project-id="${project.id}">
            <span class="folder-card-row-main">
              <span class="folder-card-row-name">${escapeHtml(project.name || "Untitled project")}</span>
              <span class="folder-card-row-meta">${escapeHtml(subtitle(project, view))}</span>
            </span>
            ${progressBarHtml(projectProgress(project.id))}
          </button>`).join("")
      : `<p class="muted small-note">${escapeHtml(view.hint)}</p>`;

    return `
      <section class="folder-card dash-card dash-card-${view.value}">
        <button class="folder-card-head" type="button" data-category="${view.value}">
          <span class="folder-label">${escapeHtml(view.title)}</span>
          <span class="folder-count">${projects.length}</span>
        </button>
        <div class="folder-card-list">${rows}</div>
        ${rest > 0 ? `<p class="muted small-note dash-card-more">+ ${rest} more</p>` : ""}
      </section>`;
  }).join("");

  grid.querySelectorAll(".folder-card-row").forEach((button) => {
    button.addEventListener("click", () => openProject(button.dataset.projectId));
  });
  grid.querySelectorAll(".folder-card-head").forEach((button) => {
    button.addEventListener("click", () => openCategory(button.dataset.category));
  });
}

function renderHeader() {
  nodes.headerDisplayName.textContent = state.settings.displayName;

  const alerts = computeAlertItems();
  nodes.notifBadge.textContent = `${alerts.length}`;
  nodes.notifBadge.hidden = alerts.length === 0;
  nodes.notifBell.title = alerts.length
    ? `${alerts.length} item${alerts.length === 1 ? "" : "s"} needing attention`
    : "Nothing overdue, blocked or delayed";

  nodes.notifDropdownList.innerHTML = alerts.length
    ? alerts
        .map(
          (item) => `
            <button type="button" class="notif-item btn-notif-item" data-project-id="${item.projectId}">
              <span class="status-badge ${statusClass(item.status)}">${escapeHtml(item.label)}</span>
              <span class="notif-item-text">${escapeHtml(item.title)}
                <span class="meta">${escapeHtml(item.projectName)} · ${escapeHtml(item.context)}</span>
              </span>
            </button>
          `
        )
        .join("")
    : `<div class="empty-state">Nothing overdue, blocked or delayed. Nice.</div>`;

  nodes.notifDropdownList.querySelectorAll(".btn-notif-item").forEach((button) => {
    button.addEventListener("click", () => {
      closeDropdowns();
      openProject(button.dataset.projectId);
    });
  });
}

function toggleNotifDropdown() {
  const isOpen = !nodes.notifDropdown.hidden;
  closeDropdowns();
  nodes.notifDropdown.hidden = isOpen;
}

function toggleUserDropdown() {
  const isOpen = !nodes.userDropdown.hidden;
  closeDropdowns();
  nodes.userDropdown.hidden = isOpen;
}

function closeDropdowns() {
  nodes.notifDropdown.hidden = true;
  nodes.userDropdown.hidden = true;
  nodes.searchDropdown.hidden = true;
}

function findMatchingProjects(query) {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  return state.projects
    .filter((project) => project.name.toLowerCase().includes(term))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function renderSearchResults() {
  const matches = findMatchingProjects(nodes.searchInput.value);

  if (!nodes.searchInput.value.trim()) {
    nodes.searchDropdown.hidden = true;
    return;
  }

  nodes.searchResults.innerHTML = matches.length
    ? matches
        .map(
          (project) => `
            <button type="button" class="search-result btn-search-result" data-project-id="${project.id}">
              <span class="search-result-name">${escapeHtml(project.name)}</span>
              <span class="status-badge ${statusClass(project.status)}">${escapeHtml(formatStatus(project.status))}</span>
            </button>
          `
        )
        .join("")
    : `<div class="empty-state">No projects match "${escapeHtml(nodes.searchInput.value.trim())}".</div>`;

  nodes.searchResults.querySelectorAll(".btn-search-result").forEach((button) => {
    button.addEventListener("click", () => goToSearchResult(button.dataset.projectId));
  });

  nodes.searchDropdown.hidden = false;
}

function handleSearchKeydown(event) {
  if (event.key === "Enter") {
    event.preventDefault();
    const matches = findMatchingProjects(nodes.searchInput.value);
    if (matches.length) {
      goToSearchResult(matches[0].id);
    }
  } else if (event.key === "Escape") {
    nodes.searchInput.value = "";
    nodes.searchDropdown.hidden = true;
    nodes.searchInput.blur();
  }
}

function goToSearchResult(projectId) {
  nodes.searchInput.value = "";
  nodes.searchDropdown.hidden = true;
  openProject(projectId);
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme === "light" ? "light" : "dark");
}

function toggleTheme() {
  state.settings.theme = state.settings.theme === "light" ? "dark" : "light";
  applyTheme(state.settings.theme);
  saveState();
}

/* ---------- Dashboard ---------- */

function openDashboard() {
  uiState.screen = "dashboard";
  uiState.activeNav = "dashboard";
  renderAll();
}

/* The dashboard is the four cards and nothing else. A "Recent updates" panel used to sit under
   them, one row per project showing its latest week — which the cards already list, with the same
   progress bar, so it was a second copy of the same information further down the page. */
function renderDashboardScreen() {
  renderDashFolderLists();
}

/* ---------- Weekly Reports (folder / category / project) ---------- */

function openCategory(value) {
  const category = categoryView(value).value;
  /* Only start again from the first page when the folder actually changes — coming back from a
     project should leave you where you were, not throw away a Load more. */
  if (uiState.category !== category) uiState.categoryShown = CATEGORY_PAGE_SIZE;
  uiState.screen = "reports-category";
  uiState.activeNav = "dashboard";
  uiState.category = category;
  uiState.projectId = null;
  renderAll();
  nodes.categoryScreen.scrollIntoView({ behavior: "smooth", block: "start" });
}

function openProject(projectId) {
  uiState.screen = "reports-project";
  uiState.activeNav = "dashboard";
  uiState.projectId = projectId;
  /* Every project opens on its live report (last week + this week); a week picked on another
     project's report does not follow. */
  uiState.reportWeekId = null;
  /* Before rendering, never during: see realignWeekOrder. */
  if (realignWeekOrder(projectId)) saveState();
  renderAll();
  setProjectView("details");
}

const CATEGORY_PAGE_SIZE = 12;

/* The four lists the dashboard tiles open. Each tile counts something, and clicking it shows
   exactly what it counted, so the number is a way in rather than a dead end — which means the
   filter here and the count on the tile have to be the same question asked once. "all" and
   "blocked" cut across the Ongoing/Completed folders rather than being folders themselves,
   which is why this matches on a predicate instead of on `status`. */
const CATEGORY_VIEWS = [
  {
    value: "all",
    eyebrow: "Projects",
    title: "Total Projects",
    subtitle: "Every project, whatever its status — the only card where all of them are counted",
    empty: "No projects yet",
    hint: "Create one to get started.",
    match: () => true,
  },
  {
    value: "current",
    eyebrow: "Folder",
    title: "Ongoing Projects",
    subtitle: "Integrations being worked on, including any flagged At Risk or Parked",
    empty: "No ongoing projects",
    hint: "Nothing is in progress right now.",
    /* Cancelled is excluded by `ongoing`, not by `status`: it is still not closed, it is just
       not in progress. It shows on Blocked / delayed instead. */
    match: (project) => project.status === "current" && stageIsOngoing(projectStage(project)),
  },
  {
    value: "closed",
    eyebrow: "Folder",
    title: "Completed Projects",
    subtitle: "Integrations that have gone live",
    empty: "No completed projects",
    hint: "Nothing has gone live yet.",
    match: (project) => project.status === "closed",
  },
  {
    value: "blocked",
    eyebrow: "Flagged",
    title: "Blocked / Delayed Projects",
    subtitle: "Anything marked At Risk, Parked or Cancelled",
    empty: "Nothing is blocked or delayed",
    hint: "No project is At Risk, Parked or Cancelled.",
    /* Reads the same stage table the tile's count does, so the two cannot drift. */
    match: (project) => alertingStages().includes(projectStage(project)),
  },
];

function categoryView(value) {
  return CATEGORY_VIEWS.find((view) => view.value === value) || CATEGORY_VIEWS[1];
}

/* Projects carry no "modified" stamp of their own, so activity is the most recent thing that
   happened to them: an explicit save, the project's own creation, or the newest weekly report
   added to it. Older projects predate the stamp and fall back to the other two. */
/* Editing a week is activity on its project: the folder list's "Updated ..." line reads
   `updatedAt`, and a week edited today should not leave a project looking untouched. */
function stampProjectActivity(projectId) {
  const project = state.projects.find((item) => item.id === projectId);
  if (project) project.updatedAt = new Date().toISOString();
}

function projectLastActivity(project) {
  const stamps = [project.updatedAt, project.createdAt];
  state.updates.forEach((update) => {
    if (update.projectId === project.id) stamps.push(update.createdAt);
  });
  const times = stamps.map((value) => Date.parse(value)).filter((value) => Number.isFinite(value));
  return times.length ? Math.max(...times) : null;
}

function relativeDay(time) {
  if (!time) return "No activity yet";
  const days = Math.floor((Date.now() - time) / 86400000);
  if (days <= 0) return "Updated today";
  if (days === 1) return "Updated yesterday";
  if (days < 30) return `Updated ${days} days ago`;
  return `Updated ${formatSummaryDate(toInputDate(new Date(time)))}`;
}

function renderCategoryScreen() {
  const view = categoryView(uiState.category);
  const projects = state.projects
    .filter((project) => view.match(project))
    .sort((left, right) => (projectLastActivity(right) || 0) - (projectLastActivity(left) || 0));

  if (nodes.categoryEyebrow) nodes.categoryEyebrow.textContent = view.eyebrow;
  nodes.categoryTitle.textContent = view.title;
  nodes.categorySubtitle.textContent = view.subtitle;
  nodes.categoryBadge.textContent = `${projects.length} project${projects.length === 1 ? "" : "s"}`;

  const shown = Math.min(uiState.categoryShown, projects.length);

  nodes.categoryList.innerHTML = projects.length
    ? projects.slice(0, shown).map((project) => {
        const activity = projectLastActivity(project);
        const stage = projectStage(project);
        const domains = (project.platforms || []).map(platformLabel).join(", ");
        return `
          <button class="project-card" type="button" data-project-id="${project.id}">
            <span class="project-card-head">
              <span class="project-card-name">${escapeHtml(project.name)}</span>
              <span class="project-card-status tone-${stageTone(stage)}">
                <span class="project-card-dot" aria-hidden="true"></span>${escapeHtml(stageLabel(stage))}
              </span>
            </span>
            <span class="project-card-rows">
              ${projectCardRow("Domains", domains || "None selected")}
              ${projectCardRow("Duration", `${project.cycleWeeks || DEFAULT_CYCLE_WEEKS} weeks`)}
              ${projectCardRow("Go live", project.goLiveDate ? formatSummaryDate(project.goLiveDate) : "Not set")}
            </span>
            <span class="project-card-foot">${escapeHtml(relativeDay(activity))}</span>
          </button>`;
      }).join("")
    : `<div class="empty-state">
         <p><strong>${escapeHtml(view.empty)}</strong></p>
         <p class="muted">${escapeHtml(view.hint)}</p>
       </div>`;

  const more = projects.length > shown;
  nodes.categoryMore.hidden = projects.length <= CATEGORY_PAGE_SIZE;
  nodes.categoryCount.textContent = `Showing ${shown} of ${projects.length}`;
  nodes.categoryLoadMore.hidden = !more;

  nodes.categoryList.querySelectorAll("[data-project-id]").forEach((button) => {
    button.addEventListener("click", () => openProject(button.dataset.projectId));
  });
}

function projectCardRow(label, value) {
  return `<span class="project-card-row"><span>${escapeHtml(label)}</span><span>${escapeHtml(value)}</span></span>`;
}

function renderProjectScreen() {
  const project = state.projects.find((item) => item.id === uiState.projectId);

  if (!project) {
    nodes.projectTitle.textContent = "Project";
    nodes.projectStatusBadge.textContent = "Waiting";
    nodes.projectOverview.innerHTML = `<p class="muted">Choose a project name to see its page.</p>`;
    nodes.projectSummary.innerHTML = "";
    nodes.projectReportState.textContent = "Waiting";
    nodes.projectReportOutput.innerHTML = `<p class="muted">Open a project name to generate a report for that project only.</p>`;
    return;
  }

  /* Chronological everywhere: Week 1 first, matching the report below. */
  const updates = state.updates
    .filter((update) => update.projectId === project.id)
    .sort((left, right) => left.weekStart.localeCompare(right.weekStart));
  const latestUpdate = updates[updates.length - 1];

  nodes.projectTitle.textContent = project.name;
  nodes.projectStatusBadge.textContent = formatStatus(project.status);
  nodes.projectStatusBadge.className = `pill pill-dark status-badge ${statusClass(project.status)}`;
  nodes.projectOverview.innerHTML = overviewFields([
    ["Status", formatStatus(project.status)],
    ["Notes", project.notes || "No notes yet"],
    ["Weekly updates", String(updates.length)],
    ["Latest range", latestUpdate ? latestUpdate.weekRange : "No weekly entries yet"],
    ["Latest status", latestUpdate ? latestUpdate.statusTag : "none"],
    /* Capped: a week can hold fifty tasks, and listing them all made this card several times
       the height of the one beside it. */
    ["Latest tasks", latestUpdate && (latestUpdate.tasks || []).length
      ? latestUpdate.tasks.slice(0, 4).map((task) => `${task.title} (${task.status})`).join(", ")
        + (latestUpdate.tasks.length > 4 ? ` … and ${latestUpdate.tasks.length - 4} more` : "")
      : "No tasks yet"],
  ]);

  renderProjectStage(project);
  nodes.projectDetailsFields.innerHTML = buildProjectDetailsHtml(project);
  nodes.projectScope.innerHTML = buildIntegrationScopeHtml(project);
  nodes.projectTimelineFields.innerHTML = overviewFields([
    ["Kickoff Date", project.kickoffDate ? formatSummaryDate(project.kickoffDate) : "Not set"],
    ["Go Live Date", project.goLiveDate ? formatSummaryDate(project.goLiveDate) : "Not set"],
    ["Cycle Length", `${project.cycleWeeks || DEFAULT_CYCLE_WEEKS} Weeks`],
  ]);
  renderProjectPhases(project, updates);

  if (uiState.projectView === "report") nodes.projectReportTitle.textContent = `${project.name} — Weekly Report`;

  renderProjectTimeline(project);
  renderProjectSummary(project.id);
  renderReport(buildReport(project.id));
}

function flattenTasksForReport(tasks) {
  const rows = [];
  (tasks || []).forEach((task) => {
    const subtasks = (task.subtasks && task.subtasks.length)
      ? task.subtasks
      : [{ title: task.title, owner: task.owner, status: task.status, priority: "medium", blocker: "", date: task.date || "", comments: task.comments || "" }];

    subtasks.forEach((sub) => {
      rows.push({
        phase: task.phase || "",
        domain: task.domain || "",
        scope: task.phase || task.title,
        title: sub.title,
        priority: sub.priority || "medium",
        owner: sub.owner || task.owner || "Unassigned",
        status: sub.status,
        blocker: sub.blocker || "",
        date: sub.date || "",
        comments: sub.comments || "",
      });
    });
  });
  return rows;
}

/* Report order (Dec 2026): a week's tasks are stored in working order — carried-over tasks first,
   arrivals at the end — which scattered one phase / domain over several blocks of the report
   table. The report groups them instead: phases in plan order, each domain's tasks together in
   plan order (Website, Android, iOS ...), and inside a domain the tasks with a Completed On date
   first, earliest first, then the rest as stored. Only the report is reordered; the stored
   week (and the edit screen) keep their own order. */
const REPORT_PHASE_ORDER = ["Kickoff", "Data Model", "Staging Deployment", "Production Deployment",
  "Use-Cases", "Training and Use-Cases", "Go Live"];
/* Domains in plan order, so Website, Android and iOS sit together under each phase. */
const REPORT_DOMAIN_ORDER = ["All", "Website", "Web App", "Android", "iOS", "Communication Channels",
  "Rest API", "CRM"];

/* Phase / domain names are typed by people too, so "Staging deployment " and "Staging Deployment"
   are the same group. */
function reportKey(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function sortReportRows(rows) {
  const rankIn = (list) => (value) => {
    const known = list.findIndex((name) => reportKey(name) === reportKey(value));
    return known === -1 ? list.length : known;
  };
  const phaseRank = rankIn(REPORT_PHASE_ORDER);
  const domainRank = rankIn(REPORT_DOMAIN_ORDER);
  const phaseSeen = new Map();
  const domainSeen = new Map();
  rows.forEach((row, index) => {
    const phase = reportKey(row.phase);
    const domain = `${phase}||${reportKey(row.domain)}`;
    if (!phaseSeen.has(phase)) phaseSeen.set(phase, index);
    if (!domainSeen.has(domain)) domainSeen.set(domain, index);
  });
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const pa = reportKey(a.row.phase);
      const pb = reportKey(b.row.phase);
      if (pa !== pb) return (phaseRank(pa) - phaseRank(pb)) || (phaseSeen.get(pa) - phaseSeen.get(pb));
      const da = reportKey(a.row.domain);
      const db = reportKey(b.row.domain);
      if (da !== db) {
        return (domainRank(da) - domainRank(db))
          || (domainSeen.get(`${pa}||${da}`) - domainSeen.get(`${pb}||${db}`));
      }
      if (a.row.date && b.row.date && a.row.date !== b.row.date) return a.row.date < b.row.date ? -1 : 1;
      if (Boolean(a.row.date) !== Boolean(b.row.date)) return a.row.date ? -1 : 1;
      return a.index - b.index;
    })
    .map((item) => item.row);
}

/* Merge equal, adjacent cells vertically. Phase groups on its own; Domain groups within a
   phase, so a domain repeated under two phases does not merge across the boundary. */
function withScopeSpans(rows) {
  const runs = (keyOf) => rows.map((row, index) => {
    const first = index === 0 || keyOf(rows[index - 1]) !== keyOf(row);
    let span = 0;
    if (first) {
      for (let i = index; i < rows.length && keyOf(rows[i]) === keyOf(row); i += 1) span += 1;
    }
    return { first, span };
  });

  const phases = runs((row) => reportKey(row.phase));
  const domains = runs((row) => `${reportKey(row.phase)}||${reportKey(row.domain)}`);

  return rows.map((row, index) => ({
    ...row,
    showPhase: phases[index].first,
    phaseSpan: phases[index].span,
    showDomain: domains[index].first,
    domainSpan: domains[index].span,
    showScope: phases[index].first,
    scopeSpan: phases[index].span,
  }));
}

function buildReport(projectId) {
  const project = projectId ? state.projects.find((item) => item.id === projectId) : null;

  if (!project) {
    latestReportText = "No project selected.";
    return latestReportText;
  }

  /* The report covers last week and this one — what was delivered, then what is in hand — not
     the whole history. Every week is still on the Project Reports screen. */
  const allWeeks = state.updates
    .filter((update) => update.projectId === project.id)
    .sort((left, right) => left.weekStart.localeCompare(right.weekStart));

  /* A week picked in "Report for" (uiState.reportWeekId) is reported on its own, with the
     executive summary counted up to it. A week that no longer exists (deleted) falls back to the
     live report. */
  const picked = allWeeks.find((week) => week.id === uiState.reportWeekId) || null;
  renderReportWeekPicker(allWeeks, picked);
  const weeks = selectReportWeeks(allWeeks, picked);

  latestReportText = [
    `Project weekly report: ${project.name}`,
    `Status: ${formatStatus(project.status)}`,
    `Project notes: ${project.notes || "No notes yet"}`,
    `Weekly updates: ${weeks.length}`,
    ...weeks.map((week) => `\n${weekHeading(week)}:\n${reportRowsToText(week.rows, true)}`),
  ].filter(Boolean).join("\n");

  return {
    projectName: project.name,
    projectStatus: project.status,
    projectNotes: project.notes || "No notes yet",
    csm: project.csm || "",
    onboardingManager: project.onboardingManager || "",
    clientPocs: (project.clientPocs || []).map(formatPoc).filter(Boolean).join(", "),
    kickoffDate: project.kickoffDate || "",
    goLiveDate: project.goLiveDate || "",
    totalUpdates: allWeeks.length,
    weeks,
    summary: buildExecutiveSummary(project, allWeeks, weeks),
  };
}

/* The executive summary above the week tables: Status, Completed till date, Pending. Written for
   someone who will not read the tables, which stay underneath unchanged.

   It is derived entirely from the tasks, so it cannot disagree with the tables below it, and the
   same three blocks are produced for every project and every week. */
/* The same task exists once per platform (SDK Set Up for Website and for Android), so the
   summary names the platform in brackets. Only platform domains — not "All" or
   "Communication Channels", which would add noise without telling two tasks apart. */
const SUMMARY_PLATFORMS = ["website", "android", "ios", "web app", "rest api"];

function summaryPlatformOf(task) {
  const domain = String(task.domain || "").trim();
  return SUMMARY_PLATFORMS.includes(domain.toLowerCase()) ? domain : "";
}

function summaryTaskLabel(task) {
  const title = String(task.title || "").trim();
  const platform = summaryPlatformOf(task);
  return platform ? `${title} (${platform})` : title;
}

function buildExecutiveSummary(project, allWeeks, reportWeeks) {
  const current = reportWeeks.find((week) => week.tag === "current") || reportWeeks[reportWeeks.length - 1];
  const currentStart = current ? current.weekStart : "";

  /* "Up to today" is every week from kickoff through the current one. Later weeks are excluded:
     work not yet scheduled is neither done nor outstanding. */
  const weeksToDate = allWeeks.filter((week) => !currentStart || week.weekStart <= currentStart);
  const previousStart = [...weeksToDate]
    .map((week) => week.weekStart)
    .filter((start) => start < currentStart)
    .sort()
    .pop() || "";

  /* ---- Completed till date ---- */

  /* Phase totals span every week, including later ones: a phase with work still scheduled ahead
     of today is not finished, however much of it is done so far. */
  const phaseTotals = new Map();
  allWeeks.forEach((week) => {
    (week.tasks || []).forEach((task) => {
      const phase = summaryPhaseOf(task);
      if (!phase) return;
      if (!phaseTotals.has(phase)) phaseTotals.set(phase, { total: 0, done: 0 });
      const entry = phaseTotals.get(phase);
      entry.total += 1;
      if (task.status === "completed") entry.done += 1;
    });
  });

  /* Phases in the order they are first worked on, so the line reads as the project ran. */
  const phaseOrder = [];
  const completedByPhase = new Map();
  weeksToDate.forEach((week) => {
    (week.tasks || []).forEach((task) => {
      const phase = summaryPhaseOf(task);
      if (!phase) return;
      if (!completedByPhase.has(phase)) {
        completedByPhase.set(phase, []);
        phaseOrder.push(phase);
      }
      if (task.status !== "completed") return;
      if (!String(task.title || "").trim()) return;
      const label = summaryTaskLabel(task);
      const list = completedByPhase.get(phase);
      if (!list.includes(label)) list.push(label);
    });
  });

  const completed = [];
  phaseOrder.forEach((phase) => {
    const totals = phaseTotals.get(phase) || { total: 0, done: 0 };
    if (totals.total && totals.done === totals.total) {
      completed.push(`${phase} \u2713`);
      return;
    }
    const titles = completedByPhase.get(phase) || [];
    if (titles.length) completed.push(`${phase}: ${titles.join(", ")}`);
  });

  /* ---- Pending ---- */

  /* One entry per task, however many weeks it has been carried through: the copies are one piece
     of work. `overdue` means it was already scheduled before this week and is still not done. */
  const pending = new Map();
  const finished = finishedChainTaskIds(allWeeks);
  weeksToDate.forEach((week) => {
    (week.tasks || []).forEach((task) => {
      if (task.status === "completed" || finished.has(task.id)) return;
      const title = (task.title || "").trim();
      if (!title) return;
      const owner = (task.owner || "").trim() || "Unassigned";
      const platform = summaryPlatformOf(task);
      /* Per platform as well: SDK Set Up on Website and on Android are two pieces of work. */
      const key = `${owner}\u0000${title}\u0000${platform}`;
      if (!pending.has(key)) {
        pending.set(key, { owner, title, platform, label: summaryTaskLabel(task), note: "", blocked: false, overdue: false });
      }
      const entry = pending.get(key);
      if (task.status === "blocked") entry.blocked = true;
      if (currentStart && week.weekStart < currentStart) entry.overdue = true;
      /* The comment is usually written once, on whichever copy someone was looking at. */
      if (!entry.note) entry.note = shortReason(task.blocker || task.comments || "");
    });
  });

  const byOwner = new Map();
  [...pending.values()].forEach((entry) => {
    if (!byOwner.has(entry.owner)) byOwner.set(entry.owner, { owner: entry.owner, tasks: [], overdue: 0 });
    const group = byOwner.get(entry.owner);
    group.tasks.push(entry);
    if (entry.overdue) group.overdue += 1;
  });

  /* Most overdue work first \u2014 that is who the reader needs to chase. Then the longest list, so
     the order is stable rather than whatever the weeks happened to yield. */
  const pendingGroups = [...byOwner.values()].sort((left, right) =>
    right.overdue - left.overdue || right.tasks.length - left.tasks.length || left.owner.localeCompare(right.owner));

  /* ---- Status ---- */

  const blockedCount = [...pending.values()].filter((entry) => entry.blocked).length;
  const carriedCount = [...pending.values()].filter((entry) => entry.overdue).length;

  const reasons = [];
  if (blockedCount) reasons.push(`${blockedCount} task${blockedCount === 1 ? "" : "s"} blocked`);
  if (carriedCount) {
    /* "last week" only when that is literally where they are from. */
    const allFromLastWeek = previousStart && [...pending.values()]
      .filter((entry) => entry.overdue).length === carriedCount
      && weeksToDate.filter((week) => week.weekStart < previousStart)
        .every((week) => (week.tasks || []).every((task) => task.status === "completed"));
    reasons.push(`${carriedCount} task${carriedCount === 1 ? "" : "s"} carried over from ${allFromLastWeek ? "last week" : "earlier weeks"}`);
  }

  /* The tasks behind "At risk", named on a line of their own: blocked first, then the ones
     carried over from earlier weeks, each once. */
  const atRisk = [];
  [...pending.values()].filter((entry) => entry.blocked)
    .concat([...pending.values()].filter((entry) => entry.overdue && !entry.blocked))
    .forEach((entry) => {
      const label = entry.blocked ? `${entry.label} – blocked` : entry.label;
      if (!atRisk.includes(label)) atRisk.push(label);
    });

  return {
    status: reasons.length
      ? { label: "At risk", tone: "risk", reason: reasons.join(", ") }
      : { label: "On track", tone: "good", reason: "" },
    atRisk,
    completed,
    pendingGroups,
  };
}

/* The phase a task is reported under in "Completed till date". Kickoff housekeeping (the call,
   discovery, scope of work, the staging dashboard) is left out: only its data-model tasks count,
   and they are reported as "Data Model" so the line reads from there. Every other phase is
   reported as itself. Pending and Status are unaffected. */
function summaryPhaseOf(task) {
  const phase = (task.phase || "").trim();
  if (phase.toLowerCase() !== "kickoff") return phase;
  return /data\s*model/i.test(task.title || "") ? "Data Model" : "";
}

/* A comment as written in the week editor, cut to about ten words. The full text is in the
   table's Comments column; this is for someone scanning three lines. */
function shortReason(text) {
  const words = String(text || "").replace(/\s+/g, " ").trim().replace(/[.;]+$/, "").split(" ").filter(Boolean);
  if (!words.length) return "";
  return words.length <= 10 ? words.join(" ") : `${words.slice(0, 10).join(" ")}\u2026`;
}

/* The summary as { label, value, tone, items }. The three report builders \u2014 on screen, printed,
   emailed \u2014 format this one set three ways rather than each deriving it again, which is what
   keeps the copies identical. */
function executiveSummaryLines(summary) {
  if (!summary) return [];

  const lines = [{
    label: "Status",
    value: summary.status.reason ? `${summary.status.label}: ${summary.status.reason}` : summary.status.label,
    tone: summary.status.tone,
  }];

  /* Which tasks the Status line is counting, so "7 tasks carried over" can be acted on. */
  if (summary.atRisk && summary.atRisk.length) {
    lines.push({ label: "At risk", value: summary.atRisk.join(", "), tone: "" });
  }

  lines.push({
    label: "Completed till date",
    value: summary.completed.length ? summary.completed.join(" \u00b7 ") : "Nothing completed yet",
    tone: "",
  });

  lines.push({
    label: "Pending",
    value: summary.pendingGroups.length ? "" : "None",
    tone: "",
    items: summary.pendingGroups.map((group) => {
      /* One bracket, not two: "(Blocked) (reason)" back to back reads as a stutter. */
      /* Platform, Blocked and the comment share one bracket: "(Android – Blocked: reason)". */
      const tasks = group.tasks.map((task) => {
        const parts = [];
        if (task.blocked) parts.push("Blocked");
        if (task.note) parts.push(task.note);
        const detail = [task.platform, parts.join(": ")].filter(Boolean).join(" – ");
        return detail ? `${task.title} (${detail})` : task.title;
      });
      return `${group.owner}: ${tasks.join(", ")}`;
    }),
  });

  return lines;
}

/* The week number, its dates, and whether it is last week or this one — nothing else. The phase
   label used to sit between them ("Week 5 (3rd September to 9th September) — Production
   Deployment — last week"), which on a multi-phase week ran to three phases joined by plus signs
   and pushed the part that matters, the dates, off to the side. The phase is still on every row
   of the table underneath, in its own column, so it is not lost.

   `week.label` stays on the report model: it is what the week is, it is just not printed here. */
function weekHeading(week) {
  const prefix = week.weekNumber ? `Week ${week.weekNumber}` : "Week";
  const tag = week.tag ? ` — ${week.tag} week` : "";
  return `${prefix} (${week.range})${tag}`;
}

/* Last week first, then this one: a reader wants what was delivered before what is still in
   hand. Current week = the one whose 7-day range contains today; after go-live it falls back to
   the last week that ended, so the report then shows the final two weeks of the project. */
function selectReportWeeks(weeksAsc, picked = null) {
  if (!weeksAsc.length) return [];

  const today = toInputDate(new Date());
  const endOf = (update) => toInputDate(shiftDays(new Date(`${update.weekStart}T00:00:00`), 6));

  const current = picked
    || weeksAsc.find((update) => update.weekStart <= today && today <= endOf(update))
    || [...weeksAsc].reverse().find((update) => endOf(update) < today)
    || null;

  /* Numbered by position in the project, the way the accordion numbers them. `templateWeek`
     holds the master-plan phase a week's first task came from, and several weeks can draw on
     the same phase — which printed "Week 2" twice in one report. */
  const numberOf = (update) => weeksAsc.indexOf(update) + 1;

  /* Before kickoff there is no current week and no last one, so the first week stands alone
     rather than the report coming out empty. */
  if (!current) return [toReportWeek(weeksAsc[0], "upcoming", 1)];

  /* A week picked in "Report for" is reported on its own, so each week can be shared
     separately. A week that has not started is the plan for it ("planned week"); the week
     containing today keeps "current week"; a past week carries no tag. */
  if (picked) {
    const tag = picked.weekStart > today ? "planned"
      : today <= endOf(picked) ? "current"
        : "";
    return [toReportWeek(picked, tag, numberOf(picked))];
  }

  /* Week 1 has no week before it. */
  const previous = [...weeksAsc].reverse().find((update) => update.weekStart < current.weekStart);

  return [
    previous ? toReportWeek(previous, "last", numberOf(previous)) : null,
    toReportWeek(current, "current", numberOf(current)),
  ].filter(Boolean);
}

/* The "Report for" dropdown: the live report first, then every week of the project. */
function renderReportWeekPicker(allWeeks, picked) {
  const select = nodes.reportWeekSelect;
  if (!select) return;
  const today = toInputDate(new Date());
  const endOf = (week) => toInputDate(shiftDays(new Date(`${week.weekStart}T00:00:00`), 6));
  select.innerHTML = [
    `<option value="">This week (live) — last week + this week</option>`,
    ...allWeeks.map((week, index) => {
      const note = week.weekStart > today ? " (planned)" : today <= endOf(week) ? " (this week)" : "";
      return `<option value="${escapeHtml(week.id)}">Week ${index + 1} · ${escapeHtml(week.weekRange || week.weekStart)}${note}</option>`;
    }),
  ].join("");
  select.value = picked ? picked.id : "";
  select.disabled = !allWeeks.length;
}

function toReportWeek(update, tag, weekNumber) {
  return {
    id: update.id,
    range: update.weekRange,
    weekStart: update.weekStart,
    weekNumber: weekNumber || update.templateWeek || null,
    label: update.templateLabel || "",
    statusTag: update.statusTag || "not started",
    tag,
    rows: withScopeSpans(sortReportRows(flattenTasksForReport(update.tasks))),
  };
}

function reportRowsToText(rows, includeStatusColumns) {
  if (!rows.length) return " (no tasks entered)";
  return rows.map((row) => {
    const where = [row.phase, row.domain].filter(Boolean).join(" / ") || row.scope;
    let line = ` - [${where}] ${row.title} (Owner: ${row.owner || "Unassigned"}`;
    if (includeStatusColumns) {
      line += `, Status: ${row.status}`;
    }
    line += ")";
    if (includeStatusColumns && row.date) line += ` — Completed On: ${formatOrdinalDate(new Date(`${row.date}T00:00:00`))}`;
    if (row.comments) line += ` — ${row.comments}`;
    return line;
  }).join("\n");
}

function statusCellHtml(status) {
  const normalized = String(status || "").toLowerCase();
  const colors = {
    "completed": "#15803d",
    "in progress": "#b45309",
    "blocked": "#dc2626",
    "delayed": "#dc2626",
    "not started": "#475569",
  };
  return `<span style="color:${colors[normalized] || "#475569"}; font-weight:800;">${escapeHtml(formatStatus(normalized))}</span>`;
}

function buildSheetReportTable(title, rows, includeStatusColumns) {
  const banner = title ? `<div class="sheet-report-banner">${escapeHtml(title)}</div>` : "";

  if (!rows.length) {
    return `
      <div class="sheet-report">
        ${banner}
        <div class="muted" style="padding: 12px;">No tasks entered for this week.</div>
      </div>
    `;
  }

  const headCells = includeStatusColumns
    ? ["Phase", "Domain", "Tasks", "Owner", "Completed On", "Status", "Comments"]
    : ["Phase", "Domain", "Tasks", "Owner", "Comments"];

  const bodyRows = rows.map((row) => `
    <tr>
      ${row.showPhase ? `<td rowspan="${row.phaseSpan}" class="sheet-scope-cell">${escapeHtml(row.phase || "—")}</td>` : ""}
      ${row.showDomain ? `<td rowspan="${row.domainSpan}" class="sheet-scope-cell">${escapeHtml(row.domain || "—")}</td>` : ""}
      <td>${escapeHtml(row.title)}</td>
      <td>${escapeHtml(row.owner || "Unassigned")}</td>
      ${includeStatusColumns ? `
        <td>${escapeHtml(row.date ? formatOrdinalDate(new Date(`${row.date}T00:00:00`)) : "")}</td>
        <td>${statusCellHtml(row.status)}</td>
      ` : ""}
      <td>${escapeHtml(row.comments || "")}</td>
    </tr>
  `).join("");

  return `
    <div class="sheet-report">
      ${banner}
      <div class="table-scroll">
        <table class="sheet-report-table">
          <thead><tr>${headCells.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderReport(report) {
  if (typeof report === "string") {
    nodes.projectReportState.textContent = "Waiting";
    nodes.projectReportOutput.innerHTML = `<p class="muted">${escapeHtml(report)}</p>`;
    return;
  }

  nodes.projectReportState.textContent = "Generated";

  const weekTables = report.weeks.length
    ? report.weeks.map((week) => buildSheetReportTable(weekHeading(week), week.rows, true)).join("")
    : `<div class="report-block"><div class="muted">No weekly reports for this project yet.</div></div>`;

  nodes.projectReportOutput.innerHTML = `
    ${buildProjectSummaryCard(report)}
    ${buildExecutiveSummaryCard(report)}
    ${weekTables}
  `;
}

/* The one card that stays — kept at the top so it lands in the first fold of the report. It is
   the project name and its two dates only: the onboarding manager, client POCs and project status
   were dropped, since the client reading this knows who they are dealing with and the internal
   status is not theirs to read. The same three rows come out of the printed and emailed copies,
   so a report never shows one thing on screen and another when it is sent. */
function buildProjectSummaryCard(report) {
  const rows = [
    ["Project name", report.projectName],
    ["Kickoff", report.kickoffDate ? formatSummaryDate(report.kickoffDate) : ""],
    ["Target go-live", report.goLiveDate ? formatSummaryDate(report.goLiveDate) : ""],
  ].filter(([, value]) => value);

  return `
    <div class="report-block project-summary-card">
      <h3>Project summary</h3>
      <div class="project-summary-grid">
        ${rows.map(([label, value]) => `
          <div><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</div>
        `).join("")}
      </div>
    </div>
  `;
}

/* Above the tables, under the project summary: what got finished and what is stuck, before any
   detail. The tables stay for whoever needs them. */
function buildExecutiveSummaryCard(report) {
  const lines = executiveSummaryLines(report.summary);
  if (!lines.length) return "";

  return `
    <div class="report-block exec-summary-card">
      <h3>Executive summary</h3>
      <dl class="exec-summary-list">
        ${lines.map((line) => `
          <dt>${escapeHtml(line.label)}</dt>
          <dd${line.tone ? ` class="exec-tone-${line.tone}"` : ""}>${line.items && line.items.length
            ? `<ul class="exec-pending">${line.items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
            : escapeHtml(line.value)}</dd>
        `).join("")}
      </dl>
    </div>
  `;
}

function buildReportPrintHtml(report) {
  const styles = `
    * { box-sizing: border-box; }
    /* Force browsers to keep background colors when printing to PDF. */
    html, body, .sheet-report, .sheet-report-banner, table, th, td, .sheet-scope-cell {
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body {
      margin: 0;
      padding: 28px;
      font-family: "Segoe UI", "Trebuchet MS", system-ui, sans-serif;
      color: #111827;
      background: #ffffff;
    }
    h1 { font-family: Georgia, "Times New Roman", serif; font-size: 1.5rem; margin: 0 0 4px; }
    .report-meta { color: #4b5563; font-size: 0.85rem; margin-bottom: 20px; }
    .report-meta span { margin-right: 16px; }
    .sheet-report { border-radius: 6px; overflow: hidden; border: 1px solid #d1d5db; margin-bottom: 22px; break-inside: avoid; }
    .sheet-report-banner { background: #fde047; color: #1f2937; font-weight: 800; text-align: center; padding: 10px; font-size: 0.95rem; }
    table { width: 100%; border-collapse: collapse; background: #ffffff; color: #111827; }
    th { background: #fef9c3; color: #1f2937; padding: 8px 10px; border: 1px solid #d1d5db; font-size: 0.76rem; text-align: left; }
    td { padding: 8px 10px; border: 1px solid #d1d5db; font-size: 0.82rem; vertical-align: top; }
    .sheet-scope-cell { font-weight: 700; background: #f9fafb; vertical-align: middle; }
    .empty-note { padding: 12px; color: #6b7280; }
    .summary-card { border: 1px solid #d1d5db; border-radius: 6px; padding: 14px 16px; margin-bottom: 22px; background: #f9fafb; break-inside: avoid; }
    .summary-card h2 { font-family: Georgia, "Times New Roman", serif; font-size: 1.05rem; margin: 0 0 10px; }
    .summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 6px 20px; font-size: 0.84rem; }
    .exec-line { font-size: 0.84rem; line-height: 1.5; margin: 0 0 4px; }
    .exec-line:last-child { margin-bottom: 0; }
    .exec-tone-good { color: #15803d; font-weight: bold; }
    .exec-tone-risk { color: #b91c1c; font-weight: bold; }
    .exec-bullet { font-size: 0.84rem; line-height: 1.5; margin: 0 0 3px 14px; }
    @page { size: landscape; margin: 12mm; }
    @media print { body { padding: 0; } }
  `;

  const execLines = executiveSummaryLines(report.summary);
  const weeksHtml = report.weeks.length
    ? report.weeks.map((week) => buildSheetReportTable(weekHeading(week), week.rows, true)).join("")
    : `<div class="sheet-report"><div class="empty-note">No weekly reports entered yet for this project.</div></div>`;

  const summaryRows = [
    ["Project name", report.projectName],
    ["Kickoff", report.kickoffDate ? formatSummaryDate(report.kickoffDate) : ""],
    ["Target go-live", report.goLiveDate ? formatSummaryDate(report.goLiveDate) : ""],
  ].filter(([, value]) => value);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(report.projectName)} — Weekly Report</title>
  <style>${styles}</style>
</head>
<body>
  <h1>${escapeHtml(report.projectName)} — Weekly Report</h1>
  <div class="summary-card">
    <h2>Project summary</h2>
    <div class="summary-grid">
      ${summaryRows.map(([label, value]) => `<div><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</div>`).join("")}
    </div>
  </div>
  ${execLines.length ? `<div class="summary-card exec-card">
    <h2>Executive summary</h2>
    ${execLines.map((line) => `<p class="exec-line"><strong>${escapeHtml(line.label)}:</strong> <span${line.tone ? ` class="exec-tone-${line.tone}"` : ""}>${escapeHtml(line.value)}</span></p>${line.items && line.items.length
      ? line.items.map((item) => `<p class="exec-bullet">\u2022 ${escapeHtml(item)}</p>`).join("")
      : ""}`).join("")}
  </div>` : ""}
  ${weeksHtml}
</body>
</html>`;
}

/* "Generate report" — opens the print dialog so the browser can save it as a PDF. */
function generateReportPdf() {
  const report = buildReport(uiState.projectId);
  if (typeof report === "string") {
    renderReport(report);
    return;
  }

  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    showAppError("Allow pop-ups for this site to generate the PDF.");
    return;
  }

  printWindow.document.open();
  printWindow.document.write(buildReportPrintHtml(report));
  printWindow.document.close();
  printWindow.addEventListener("load", () => {
    printWindow.focus();
    printWindow.print();
  });
}

/* Email clients strip <style> blocks, so the email build carries every rule as an inline
   style attribute. Pasting this into Gmail/Outlook keeps the tables intact. */
const EMAIL_STYLE = {
  wrap: "font-family:Arial,Helvetica,sans-serif;color:#111827;",
  h1: "font-size:20px;margin:0 0 12px;font-family:Georgia,'Times New Roman',serif;",
  card: "border:1px solid #d1d5db;border-radius:6px;padding:12px 14px;margin:0 0 18px;background:#f9fafb;",
  cardH: "font-size:15px;margin:0 0 8px;font-family:Georgia,'Times New Roman',serif;",
  cardRow: "font-size:13px;padding:2px 16px 2px 0;",
  execLine: "font-size:13px;line-height:1.5;margin:0 0 4px;",
  execGood: "color:#15803d;font-weight:bold;",
  execRisk: "color:#b91c1c;font-weight:bold;",
  execBullet: "font-size:13px;line-height:1.5;margin:0 0 3px 14px;",
  banner: "background:#fde047;color:#1f2937;font-weight:bold;text-align:center;padding:9px;font-size:14px;border:1px solid #d1d5db;border-bottom:0;",
  table: "width:100%;border-collapse:collapse;background:#ffffff;margin:0 0 18px;",
  th: "background:#fef9c3;color:#1f2937;padding:7px 9px;border:1px solid #d1d5db;font-size:12px;text-align:left;",
  td: "padding:7px 9px;border:1px solid #d1d5db;font-size:13px;vertical-align:top;",
  scope: "padding:7px 9px;border:1px solid #d1d5db;font-size:13px;vertical-align:middle;font-weight:bold;background:#f9fafb;",
};

function emailStatus(status) {
  const normalized = String(status || "").toLowerCase();
  const colors = { "completed": "#15803d", "in progress": "#b45309", "blocked": "#dc2626", "delayed": "#dc2626", "not started": "#475569" };
  return `<span style="color:${colors[normalized] || "#475569"};font-weight:bold;">${escapeHtml(formatStatus(normalized))}</span>`;
}

function buildReportEmailHtml(report) {
  const head = ["Phase", "Domain", "Tasks", "Owner", "Completed On", "Status", "Comments"];

  const summaryRows = [
    ["Project name", report.projectName],
    ["Kickoff", report.kickoffDate ? formatSummaryDate(report.kickoffDate) : ""],
    ["Target go-live", report.goLiveDate ? formatSummaryDate(report.goLiveDate) : ""],
  ].filter(([, value]) => value);

  const execLines = executiveSummaryLines(report.summary);
  const tables = report.weeks.map((week) => {
    const body = week.rows.map((row) => `
      <tr>
        ${row.showPhase ? `<td rowspan="${row.phaseSpan}" style="${EMAIL_STYLE.scope}">${escapeHtml(row.phase || "—")}</td>` : ""}
        ${row.showDomain ? `<td rowspan="${row.domainSpan}" style="${EMAIL_STYLE.scope}">${escapeHtml(row.domain || "—")}</td>` : ""}
        <td style="${EMAIL_STYLE.td}">${escapeHtml(row.title)}</td>
        <td style="${EMAIL_STYLE.td}">${escapeHtml(row.owner || "Unassigned")}</td>
        <td style="${EMAIL_STYLE.td}">${escapeHtml(row.date ? formatOrdinalDate(new Date(`${row.date}T00:00:00`)) : "")}</td>
        <td style="${EMAIL_STYLE.td}">${emailStatus(row.status)}</td>
        <td style="${EMAIL_STYLE.td}">${escapeHtml(row.comments || "")}</td>
      </tr>`).join("");

    return `<div style="${EMAIL_STYLE.banner}">${escapeHtml(weekHeading(week))}</div>
<table style="${EMAIL_STYLE.table}" cellspacing="0" cellpadding="0" border="0">
<thead><tr>${head.map((h) => `<th style="${EMAIL_STYLE.th}">${escapeHtml(h)}</th>`).join("")}</tr></thead>
<tbody>${body || `<tr><td style="${EMAIL_STYLE.td}" colspan="${head.length}">No tasks entered.</td></tr>`}</tbody>
</table>`;
  }).join("\n");

  return `<div style="${EMAIL_STYLE.wrap}">
<h1 style="${EMAIL_STYLE.h1}">${escapeHtml(report.projectName)} — Weekly Report</h1>
<div style="${EMAIL_STYLE.card}">
<div style="${EMAIL_STYLE.cardH}">Project summary</div>
<table cellspacing="0" cellpadding="0" border="0"><tr>${summaryRows.map(([l, v]) => `<td style="${EMAIL_STYLE.cardRow}"><strong>${escapeHtml(l)}:</strong> ${escapeHtml(v)}</td>`).join("")}</tr></table>
</div>
${execLines.length ? `<div style="${EMAIL_STYLE.card}">
<div style="${EMAIL_STYLE.cardH}">Executive summary</div>
${execLines.map((line) => `<div style="${EMAIL_STYLE.execLine}"><strong>${escapeHtml(line.label)}:</strong> ${line.tone ? `<span style="${line.tone === "risk" ? EMAIL_STYLE.execRisk : EMAIL_STYLE.execGood}">${escapeHtml(line.value)}</span>` : escapeHtml(line.value)}</div>${line.items && line.items.length
  ? line.items.map((item) => `<div style="${EMAIL_STYLE.execBullet}">\u2022 ${escapeHtml(item)}</div>`).join("")
  : ""}`).join("")}
</div>` : ""}
${tables}
</div>`;
}

/* Copies as text/html so pasting into an email renders the tables, with the raw markup
   also offered on screen for clients that only take plain text. */
async function copyReportHtml() {
  const report = buildReport(uiState.projectId);
  if (typeof report === "string") {
    renderReport(report);
    return;
  }

  const html = buildReportEmailHtml(report);

  try {
    if (!navigator.clipboard || !window.ClipboardItem) throw new Error("clipboard unavailable");
    await navigator.clipboard.write([new ClipboardItem({
      "text/html": new Blob([html], { type: "text/html" }),
      "text/plain": new Blob([html], { type: "text/plain" }),
    })]);
    showAppSuccess("Report copied — paste straight into your email. The raw HTML is shown below too.");
  } catch (error) {
    debugLog(`clipboard copy failed: ${error.message}`);
    showAppError("Could not reach the clipboard — select the HTML below and copy it manually.");
  }

  showReportHtmlSource(html);
}

function showReportHtmlSource(html) {
  const existing = document.getElementById("reportHtmlSource");
  if (existing) existing.remove();

  const block = document.createElement("div");
  block.id = "reportHtmlSource";
  block.className = "report-block";
  block.innerHTML = `
    <h3>HTML for email</h3>
    <p class="muted" style="margin-bottom:8px;font-size:0.82rem;">Already on your clipboard as rich HTML. This is the raw markup if you need to paste it into a template editor.</p>
    <textarea class="report-html-source" readonly></textarea>
  `;
  block.querySelector("textarea").value = html;
  nodes.projectReportOutput.append(block);
  block.querySelector("textarea").select();
}

/* ---------- Stat tiles (shared) ---------- */

function countSubtaskStatuses(subtasks) {
  const counts = { total: 0 };
  SUBTASK_STATUSES.forEach((status) => { counts[status] = 0; });
  subtasks.forEach((sub) => {
    counts.total += 1;
    if (counts[sub.status] !== undefined) {
      counts[sub.status] += 1;
    }
  });
  return counts;
}

function buildStatTileRow(counts) {
  const tiles = [
    { key: "total", label: "Total Tasks", tone: "" },
    { key: "completed", label: "Completed", tone: "tone-completed" },
    { key: "in progress", label: "In Progress", tone: "tone-in-progress" },
    { key: "delayed", label: "Delayed", tone: "tone-delayed" },
    { key: "blocked", label: "Blocked", tone: "tone-blocked" },
    { key: "not started", label: "Not Started", tone: "tone-not-started" },
  ];

  return `
    <div class="stat-tile-row">
      ${tiles.map((tile) => {
        const value = tile.key === "total" ? counts.total : counts[tile.key];
        const pct = counts.total ? Math.round((value / counts.total) * 100) : 0;
        return `
          <article class="stat-tile">
            <span class="stat-tile-label">${escapeHtml(tile.label)}</span>
            <span class="stat-tile-value ${tile.tone}">${value}</span>
            ${tile.key === "total" ? "" : `<span class="stat-tile-pct">${pct}%</span>`}
          </article>
        `;
      }).join("")}
    </div>
  `;
}

function computeProjectSubtaskSummary(projectId) {
  const subtasks = state.updates
    .filter((u) => u.projectId === projectId)
    .flatMap((u) => u.tasks || [])
    .flatMap((t) => t.subtasks || []);
  return countSubtaskStatuses(subtasks);
}

function renderProjectSummary(projectId) {
  /* Stat-tile summary cards removed — the report leads with the project summary card
     instead. The panel is hidden rather than left as an empty bordered box. */
  nodes.projectSummary.innerHTML = "";
  nodes.projectSummary.hidden = true;
}

/* ---------- Charts ---------- */

/* ---------- Calendar ---------- */

function isDateInUpdateWeek(dateStr, update) {
  const end = toInputDate(shiftDays(new Date(`${update.weekStart}T00:00:00`), 6));
  return dateStr >= update.weekStart && dateStr <= end;
}

function openCalendar() {
  uiState.returnScreen = uiState.screen;
  uiState.screen = "calendar";
  uiState.activeNav = "calendar";
  if (!uiState.calendarMonth) {
    const today = new Date();
    uiState.calendarMonth = { year: today.getFullYear(), month: today.getMonth() };
  }
  renderAll();
  nodes.calendarScreen.scrollIntoView({ behavior: "smooth", block: "start" });
}

function shiftCalendarMonth(delta) {
  let { year, month } = uiState.calendarMonth;
  month += delta;
  if (month < 0) { month = 11; year -= 1; }
  if (month > 11) { month = 0; year += 1; }
  uiState.calendarMonth = { year, month };
  renderCalendarScreen();
}

function renderCalendarScreen() {
  if (!uiState.calendarMonth) return;

  const { year, month } = uiState.calendarMonth;
  nodes.calendarMonthLabel.textContent = new Date(year, month, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });

  const firstDay = new Date(year, month, 1);
  const startOffset = firstDay.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayStr = toInputDate(new Date());

  const cells = [];
  for (let i = 0; i < startOffset; i += 1) {
    cells.push(`<div class="calendar-day calendar-day-empty"></div>`);
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateStr = toInputDate(new Date(year, month, day));
    const matches = state.updates.filter((update) => isDateInUpdateWeek(dateStr, update));
    const classes = ["calendar-day"];
    if (matches.length) classes.push("has-update");
    if (dateStr === todayStr) classes.push("today");
    if (dateStr === uiState.calendarSelectedDate) classes.push("selected");
    cells.push(`<button type="button" class="${classes.join(" ")}" data-date="${dateStr}">${day}${matches.length ? `<span class="calendar-dot"></span>` : ""}</button>`);
  }

  nodes.calendarGrid.innerHTML = cells.join("");
  nodes.calendarGrid.querySelectorAll("[data-date]").forEach((el) => {
    el.addEventListener("click", () => {
      uiState.calendarSelectedDate = el.dataset.date;
      renderCalendarScreen();
    });
  });

  renderCalendarSelectedList();
}

function renderCalendarSelectedList() {
  if (!uiState.calendarSelectedDate) {
    nodes.calendarSelectedList.innerHTML = `<div class="empty-state">Click a marked date to see the weekly update(s) covering it.</div>`;
    return;
  }

  const matches = state.updates.filter((update) => isDateInUpdateWeek(uiState.calendarSelectedDate, update));
  nodes.calendarSelectedList.innerHTML = matches.length
    ? matches
        .map(
          (update) => {
            /* Which week of its own project this is, by position — the same way the reports
               accordion numbers them. `templateWeek` holds the master-plan phase a week's first
               task came from, and several weeks can draw on one phase, so it is not a position. */
            const weeks = projectWeeksSorted(update.projectId);
            const position = weeks.findIndex((item) => item.id === update.id) + 1;
            const project = state.projects.find((item) => item.id === update.projectId);
            const goLive = project && project.goLiveDate
              ? `Go-live ${formatSummaryDate(project.goLiveDate)}`
              : "Go-live not set";

            return `
            <button type="button" class="project-name-card btn-calendar-update" data-project-id="${update.projectId}">
              <span class="project-name">${escapeHtml(update.projectName)}</span>
              <span class="project-meta">${position ? `Week ${position} of ${weeks.length} · ` : ""}${escapeHtml(update.weekRange)}</span>
              <span class="project-meta calendar-golive">${escapeHtml(goLive)}</span>
              <span class="status-badge ${statusClass(update.statusTag)}">${escapeHtml(update.statusTag)}</span>
            </button>
          `;
          }
        )
        .join("")
    : `<div class="empty-state">No weekly update covers ${escapeHtml(uiState.calendarSelectedDate)}.</div>`;

  nodes.calendarSelectedList.querySelectorAll(".btn-calendar-update").forEach((button) => {
    button.addEventListener("click", () => openProject(button.dataset.projectId));
  });
}

/* ---------- Team ---------- */


function openTeam() {
  uiState.returnScreen = uiState.screen;
  uiState.screen = "team";
  uiState.activeNav = "team";
  renderAll();
  nodes.teamScreen.scrollIntoView({ behavior: "smooth", block: "start" });
}







function renderTeamScreen() {
  renderWebengageTeam();
  renderClientTeamsByProject();
}

/* The WebEngage side, grouped by role rather than by person. These people are permanent — the
   same CSM runs several projects — so each is listed once per role, as a plain list of names.
   Someone who is CSM on one project and sales owner on another appears under both. The projects
   each person covers are still counted for the badge but no longer named underneath: the lines
   repeated the project names on every row and crowded the list. Nothing is stored here: the
   names are read from every project's Basic Details, the one place to edit them. */
const WEBENGAGE_ROLES = ["Onboarding Manager", "Sales Owner", "CSM"];

function renderWebengageTeam() {
  if (!nodes.teamWebengage) return;

  /* role -> person -> the projects where they hold that role */
  const byRole = new Map(WEBENGAGE_ROLES.map((role) => [role, new Map()]));
  state.projects.forEach((project) => {
    [["Onboarding Manager", project.onboardingManager], ["Sales Owner", project.salesOwner],
      ["CSM", project.csm]]
      .forEach(([role, raw]) => {
        const name = (raw || "").trim();
        if (!name) return;
        const people = byRole.get(role);
        const key = name.toLowerCase();
        if (!people.has(key)) people.set(key, { name, projects: new Set() });
        people.get(key).projects.add(project.name || "Untitled project");
      });
  });

  /* One row per person per role. The role cell is written only on the first of its rows, so a
     role held by several people reads as one block rather than as the word repeated down the
     column. A role nobody holds is left out entirely. */
  const rows = [];
  WEBENGAGE_ROLES.forEach((role) => {
    const people = [...byRole.get(role).values()].sort((a, b) => a.name.localeCompare(b.name));
    people.forEach((person, index) => {
      rows.push(`
        <tr${index === 0 && rows.length ? ' class="team-table-rule"' : ""}>
          <td class="team-table-role">${index === 0 ? escapeHtml(role) : ""}</td>
          <td class="team-table-name">${escapeHtml(person.name)}</td>
          <td class="team-table-count">${person.projects.size}</td>
        </tr>`);
    });
  });

  nodes.teamWebengage.innerHTML = rows.length
    ? `<table class="team-table">
         <thead><tr><th>Role</th><th>Name</th><th class="team-table-count">Projects</th></tr></thead>
         <tbody>${rows.join("")}</tbody>
       </table>`
    : `<p class="muted small-note">No CSM, onboarding manager or sales owner set on any project yet. They are captured when a project is created, and editable under a project's Basic Details.</p>`;
}

/* One row per client contact, with its project named once per group. Clients are the part that
   changes from project to project, which is why they are grouped this way round rather than
   pooled like the WebEngage team. */
function renderClientTeamsByProject() {
  if (!nodes.teamByProject) return;

  if (!state.projects.length) {
    nodes.teamByProject.innerHTML = `<p class="muted small-note">Create a project first — client contacts belong to a project.</p>`;
    return;
  }

  const projects = state.projects.slice().sort((a, b) => (a.name || "").localeCompare(b.name || ""));

  const rows = [];
  projects.forEach((project) => {
    const pocs = projectPeople(project).client;
    const name = escapeHtml(project.name || "Untitled project");
    const rule = rows.length ? ' class="team-table-rule"' : "";

    if (!pocs.length) {
      rows.push(`
        <tr${rule}>
          <td class="team-table-project">${name}</td>
          <td class="team-table-name muted">None captured</td>
        </tr>`);
      return;
    }

    /* Names only. The address is still captured on the project and still shown on its Basic
       Details card; this screen is for who is on which project, and a column of addresses was
       the widest thing on it while being the least read. */
    pocs.forEach((poc, index) => {
      rows.push(`
        <tr${index === 0 ? rule : ""}>
          <td class="team-table-project">${index === 0 ? name : ""}</td>
          <td class="team-table-name">${escapeHtml(poc.name)}</td>
        </tr>`);
    });
  });

  nodes.teamByProject.innerHTML = `
    <table class="team-table">
      <thead><tr><th>Project</th><th>Contacts</th></tr></thead>
      <tbody>${rows.join("")}</tbody>
    </table>`;
}


/* ---------- Settings ---------- */

function openSettings() {
  uiState.returnScreen = uiState.screen;
  uiState.screen = "settings";
  uiState.activeNav = "settings";
  renderAll();
  nodes.settingsScreen.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderSettingsScreen() {
  nodes.settingsDisplayName.value = state.settings.displayName;
  renderStorageStats();
  renderAccountPanel();
}

function saveSettings(event) {
  event.preventDefault();
  const displayName = nodes.settingsDisplayName.value.trim() || "Stuti";
  state.settings = { ...state.settings, displayName };
  saveState();
  renderHeader();

  nodes.settingsSavedNote.hidden = false;
  setTimeout(() => { nodes.settingsSavedNote.hidden = true; }, 2000);
}

/* ---------- Seed data / state persistence ---------- */


function loadState() {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        projects: Array.isArray(parsed.projects) ? parsed.projects : [],
        updates: Array.isArray(parsed.updates) ? parsed.updates : [],
        settings: (parsed.settings && typeof parsed.settings === "object") ? parsed.settings : null,
        templates: Array.isArray(parsed.templates) ? parsed.templates : [],
        /* Must be carried through: this whitelist silently dropped the master plan, so
           every edit on the Templates screen was discarded on the next page load. */
        weekTemplates: Array.isArray(parsed.weekTemplates) ? parsed.weekTemplates : null,
        weekTemplatesSeeded: Boolean(parsed.weekTemplatesSeeded),
        weekTemplatesVersion: parsed.weekTemplatesVersion || "",
        demoSeeded: Boolean(parsed.demoSeeded),
      };
    }

    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const legacyParsed = JSON.parse(legacyRaw);
      return {
        projects: Array.isArray(legacyParsed.projects) ? legacyParsed.projects : [],
        updates: Array.isArray(legacyParsed.updates) ? legacyParsed.updates : [],
        settings: null,
        templates: [],
        weekTemplates: null,
      };
    }

    const migratedState = loadAnyUserState();
    if (migratedState) {
      return migratedState;
    }
  } catch {
  }
  return { projects: [], updates: [], settings: null, templates: [], weekTemplates: null };
}

function ensureDefaults(targetState) {
  if (!targetState.settings || typeof targetState.settings !== "object") {
    targetState.settings = { displayName: "Stuti", theme: "light" };
  } else {
    targetState.settings.displayName = targetState.settings.displayName || "Stuti";
    targetState.settings.theme = targetState.settings.theme === "dark" ? "dark" : "light";
  }

  if (!Array.isArray(targetState.templates)) {
    targetState.templates = [];
  }

  /* The editable master plan. Seeded from WEEK_TEMPLATE_SEED only on first run — an empty
     array means the user deliberately cleared it, so it is left alone. "Reset to default"
     on the Templates screen is the way back. */
  if (!Array.isArray(targetState.weekTemplates)) {
    targetState.weekTemplates = WEEK_TEMPLATE_SEED.map((week) => ({
      week: week.week,
      label: week.label,
      tasks: week.tasks.map((task) => ({ id: newId(), ...task })),
    }));
  }

  targetState.weekTemplates.forEach((week) => {
    if (!Array.isArray(week.tasks)) week.tasks = [];
    if (week.label === undefined) week.label = `Week ${week.week}`;
    if (week.elastic === undefined) week.elastic = false;
    week.tasks.forEach((task) => {
      if (!task.id) task.id = newId();
      if (task.scope === undefined) task.scope = "";
      if (task.owner === undefined) task.owner = "";
      if (task.priority === undefined) task.priority = "medium";
      if (!Array.isArray(task.platforms)) task.platforms = [];
      if (!Array.isArray(task.channels)) task.channels = [];
      if (task.elastic === undefined) task.elastic = false;
      if (task.fixedWeek === undefined) task.fixedWeek = null;
      if (!task.offsetByCycle || typeof task.offsetByCycle !== "object") task.offsetByCycle = {};
    });
  });

  /* Tasks used to keep the domain in `phase`, because the report had a single "Integration
     Scope" column. Now that phase and domain are separate columns, move the old value across
     and recover the real phase from the master plan. */
  const phaseByTask = new Map();
  (targetState.weekTemplates || []).forEach((stage) => {
    (stage.tasks || []).forEach((task) => {
      const key = `${task.title}||${task.scope}`;
      if (!phaseByTask.has(key)) phaseByTask.set(key, new Set());
      phaseByTask.get(key).add(stage.label);
    });
  });

  targetState.projects.forEach((project) => {
    if (!project.stage) project.stage = project.status === "closed" ? "completed" : "on track";

    /* The folder is derived from the stage, never stored independently, so whatever the stage
       says wins. This is what moves projects marked Cancelled under the old rule — which filed
       them under Completed — back into Ongoing, where they are counted as Blocked/Delayed.
       Idempotent: once a project agrees with its stage there is nothing left to change. */
    const closed = stageCloses(projectStage(project)) ? "closed" : "current";
    if (project.status !== closed) project.status = closed;
  });

  targetState.updates.forEach((update) => {
    (update.tasks || []).forEach((task) => {
      if (task.domain === undefined) {
        const wasDomain = task.phase || "";
        const candidates = [...(phaseByTask.get(`${task.title}||${wasDomain}`) || [])];
        /* A title can appear in more than one phase (staging and production both audit), so
           prefer whichever phase this week is already labelled with. */
        const fromWeek = candidates.find((label) => (update.templateLabel || "").includes(label));
        const phase = fromWeek || (candidates.length === 1 ? candidates[0] : "")
          || (update.templateLabel || "").split(" + ")[0] || "";
        task.phase = /^Week \d+$/.test(phase) ? "" : phase;
        task.domain = (wasDomain && wasDomain === task.phase) ? "All" : wasDomain;
      }
      if (task.date === undefined) task.date = "";
      if (task.comments === undefined) task.comments = "";
      (task.subtasks || []).forEach((sub) => {
        if (sub.owner === undefined) sub.owner = task.owner || "";
        if (sub.date === undefined) sub.date = update.weekStart || "";
        if (sub.blocker === undefined) sub.blocker = "";
        if (sub.priority === undefined) sub.priority = "medium";
        if (sub.comments === undefined) sub.comments = "";
      });
    });
  });

  /* Project Owner and Onboarding Manager turned out to be the same person, so the two fields
     became one. The value moves across rather than being dropped: every existing project has a
     project owner and almost none has an onboarding manager, so deleting the field on its own
     would have emptied the column it was being merged into.

     Only fills a blank, so a project that already names an onboarding manager keeps it. */
  targetState.projects.forEach((project) => {
    const owner = (project.implementationOwner || "").trim();
    if (owner && !(project.onboardingManager || "").trim()) project.onboardingManager = owner;
    delete project.implementationOwner;
  });

  targetState.projects.forEach((project) => {
    if (!Array.isArray(project.platforms)) project.platforms = [];
    if (!Array.isArray(project.builtOn)) project.builtOn = [];
    if (project.platformLink === undefined) project.platformLink = "";
    if (project.isSpa === undefined) project.isSpa = "";
    if (project.techTeam === undefined) project.techTeam = "";
    if (project.vendorName === undefined) project.vendorName = "";
    if (project.crmTool === undefined) project.crmTool = "";

    ["csm", "salesOwner", "onboardingManager", "kickoffDate", "goLiveDate",
      "otherToolName", "cdpOtherName", "integrationRequirementOther", "accessRequiredOther", "specialRequirements",
      "knownBlockers", "dependencies", "additionalComments", "docsLink", "testEnvironment",
      "integrationNotes"].forEach((key) => {
      if (project[key] === undefined) project[key] = "";
    });

    if (project.isDraft === undefined) project.isDraft = false;
    if (!Number.isFinite(project.cycleWeeks)) project.cycleWeeks = DEFAULT_CYCLE_WEEKS;

    ["cdpTools", "otherTools", "channels", "integrationRequirements",
      "accessRequired", "events", "userAttributes", "clientPocs", "team"].forEach((key) => {
      if (!Array.isArray(project[key])) project[key] = [];
    });

    project.clientPocs = project.clientPocs
      .map((poc) => ({ name: String(poc.name || "").trim(), email: poc.email || "", addedFrom: poc.addedFrom || "project" }))
      .filter((poc) => poc.name);

    if (!project.catalog) project.catalog = { feedUrl: "", format: "", frequency: "" };
    if (!project.dataRequirements) {
      project.dataRequirements = { historicalMigration: "", userIdentifier: "" };
    }
  });

  return targetState;
}

/* Must never throw. Embedded webviews (VS Code's Simple Browser, some IDE previews) run the
   page in a partitioned frame where setItem raises SecurityError; an unguarded throw here
   aborted app boot and took the rest of the app down with it. */
function saveState() {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
    scheduleCloudSave();
    return true;
  } catch (error) {
    debugLog(`saveState FAILED ${error.name}: ${error.message}`);
    showAppError(`Changes are not being saved — browser storage is blocked (${error.name}). Embedded previews such as the VS Code Simple Browser block it; open http://localhost:8000 in a normal browser tab.`);
    return false;
  }
}

function loadAnyUserState() {
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key || !key.startsWith(USER_DATA_PREFIX)) {
        continue;
      }

      const raw = localStorage.getItem(key);
      if (!raw) {
        continue;
      }

      const parsed = JSON.parse(raw);
      return {
        projects: Array.isArray(parsed.projects) ? parsed.projects : [],
        updates: Array.isArray(parsed.updates) ? parsed.updates : [],
        settings: (parsed.settings && typeof parsed.settings === "object") ? parsed.settings : null,
        templates: Array.isArray(parsed.templates) ? parsed.templates : [],
        weekTemplates: Array.isArray(parsed.weekTemplates) ? parsed.weekTemplates : null,
      };
    }
  } catch {
  }

  return null;
}

function getLatestUpdateForProject(projectId) {
  return [...state.updates]
    .filter((update) => update.projectId === projectId)
    .sort((left, right) => right.weekStart.localeCompare(left.weekStart))[0];
}

/* ---------- Ids ---------- */

/* crypto.randomUUID() only exists in secure contexts (https / localhost) and on newer
   browsers, so it is missing when the app is opened over a plain LAN address such as
   http://192.168.0.5:8000. Without a fallback every "save" silently throws. */
function newId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  return `id-${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`;
}

/* ---------- Date / formatting helpers ---------- */

function formatWeekRange(startValue) {
  const start = new Date(`${startValue}T00:00:00`);
  const end = shiftDays(start, 6);
  return `${formatOrdinalDate(start)} to ${formatOrdinalDate(end)}`;
}

function formatOrdinalDate(date) {
  const day = date.getDate();
  const suffix = getOrdinalSuffix(day);
  const month = date.toLocaleDateString("en-US", { month: "long" });
  return `${day}${suffix} ${month}`;
}

function getOrdinalSuffix(day) {
  if (day >= 11 && day <= 13) {
    return "th";
  }

  switch (day % 10) {
    case 1:
      return "st";
    case 2:
      return "nd";
    case 3:
      return "rd";
    default:
      return "th";
  }
}

function shiftDays(date, amount) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + amount);
  return copy;
}

function toInputDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function statusClass(value) {
  const normalized = String(value).toLowerCase().replaceAll(" ", "-");

  if (normalized === "blocked") return "status-blocked";
  if (normalized === "delayed") return "status-delayed";
  if (normalized === "not-started") return "status-not-started";
  if (normalized === "pending") return "status-pending";
  if (normalized === "in-progress") return "status-in-progress";
  if (normalized === "completed") return "status-on-track";
  if (normalized === "needs-attention") return "status-needs-attention";
  if (normalized === "closed") return "status-closed";
  if (normalized === "on-track") return "status-on-track";

  return "status-on-track";
}

function priorityClass(value) {
  const normalized = String(value || "medium").toLowerCase();
  if (normalized === "high") return "priority-high";
  if (normalized === "low") return "priority-low";
  return "priority-medium";
}

const SPA_LABELS = { yes: "Yes", no: "No" };
const TECH_TEAM_LABELS = { "in-house": "In-house" };

function overviewFields(rows) {
  const kept = rows.filter(([, value]) => value !== undefined && value !== null && value !== "");
  if (!kept.length) return `<p class="muted">Nothing recorded yet.</p>`;
  return kept.map(([label, value]) => `
    <div class="overview-field">
      <span class="overview-label">${escapeHtml(label)}</span>
      <span class="overview-value">${escapeHtml(value)}</span>
    </div>`).join("");
}

/* Who is on a project, in the two groups the team thinks in: WebEngage staff and the client's
   people. The WebEngage side comes from the three fields the creation wizard already captures,
   plus anyone added for this project alone on the Team page — nothing here is entered twice. */
function projectPeople(project) {
  const webengage = [
    { name: (project.csm || "").trim(), role: "CSM" },
    { name: (project.onboardingManager || "").trim(), role: "Onboarding Manager" },
    { name: (project.salesOwner || "").trim(), role: "Sales Owner" },
    /* The Team page's "+ Add member" roster is gone, but anyone added through it before that
       is still read here, so existing data keeps working and those names stay assignable. */
    ...(project.team || []).map((member) => ({ name: (member.name || "").trim(), role: member.role || "Team" })),
  ].filter((person) => person.name);

  const client = (project.clientPocs || [])
    .map((poc) => ({ name: (poc.name || "").trim(), email: (poc.email || "").trim() }))
    .filter((poc) => poc.name);

  return { webengage, client };
}

/* The body of the Basic Details card. That card used to render nothing but two notes: the
   project name, CSM, onboarding manager, sales owner and client POCs were all captured by the
   wizard and stored, but visible only after clicking Edit — so the details a person had just
   typed in looked lost. The client POCs were shown, but under Integration Scope, a card about
   platforms and channels rather than people.
   
   These live in the Basic Details card itself rather than a card of their own, because that is
   the section the brief names and the one whose Edit form owns these fields. */
/* The status control on the project page. Changing it also moves the project between the
   Ongoing and Completed folders, so there is one place to say how a project is going rather
   than two that can disagree. */
function renderProjectStage(project) {
  if (!nodes.projStage) return;

  const current = projectStage(project);
  nodes.projStage.innerHTML = PROJECT_STAGES
    .map((stage) => `<option value="${stage.value}"${stage.value === current ? " selected" : ""}>${escapeHtml(stage.label)}</option>`)
    .join("");
  nodes.projStage.className = `stage-select ${stageClass(current)}`;

  /* Say which dashboard cards this choice puts the project on. Cancelled is on neither Ongoing
     nor Completed, which is surprising enough to spell out at the point of choosing it. */
  const stage = PROJECT_STAGES.find((item) => item.value === current);
  nodes.projStageNote.textContent = !stage ? ""
    : stage.closes ? "Filed under Completed projects."
    : !stage.ongoing ? "Shown under Blocked / delayed only — not Ongoing, not Completed."
    : stage.alerts ? "Stays under Ongoing projects, and counted as Blocked / delayed."
    : "Filed under Ongoing projects.";
}

function setProjectStage(value) {
  const project = state.projects.find((item) => item.id === uiState.projectId);
  const stage = PROJECT_STAGES.find((item) => item.value === value);
  if (!project || !stage) return;

  project.stage = stage.value;
  /* The folder follows the stage, and only Completed closes a project — see PROJECT_STAGES for
     why Cancelled does not. */
  project.status = stage.closes ? "closed" : "current";
  project.updatedAt = new Date().toISOString();
  saveState();
  renderAll();
  showAppSuccess(`${project.name || "Project"} marked ${stage.label}.`);
}

function buildProjectDetailsHtml(project) {
  const { webengage, client } = projectPeople(project);
  const group = (title, rows, empty) => `
    <div class="people-group">
      <p class="people-group-title">${escapeHtml(title)}</p>
      ${rows.length
        ? rows.map((row) => `<div class="overview-field">
            <span class="overview-label">${escapeHtml(row.role)}</span>
            <span class="overview-value">${escapeHtml(row.name)}</span>
          </div>`).join("")
        : `<p class="muted small-note">${escapeHtml(empty)}</p>`}
    </div>`;

  const name = `<div class="overview-field">
      <span class="overview-label">Project name</span>
      <span class="overview-value">${escapeHtml(project.name || "Untitled project")}</span>
    </div>`;

  return `<div class="people-group">${name}</div>`
    + group("WebEngage team", webengage, "No CSM, onboarding manager or sales owner set yet.")
    + group("Client team", client.map((poc) => ({
        role: "Client POC",
        /* The address belongs beside the name, not in the label column, where it read as
           though the email were the person's job title. */
        name: poc.email ? `${poc.name} · ${poc.email}` : poc.name,
      })), "No client points of contact captured yet.");
}

function buildIntegrationScopeHtml(project) {
  const data = project.dataRequirements || {};
  return overviewFields([
    ["Platform", (project.platforms || []).map(platformLabel).join(", ")],
    ["Built On", (project.builtOn || []).join(", ")],
    ["Platform Link(s)", project.platformLink],
    ["Website is SPA", project.isSpa ? (SPA_LABELS[project.isSpa] || project.isSpa) : ""],
    ["Technical Team", project.techTeam === "outsourced"
      ? `Outsourced${project.vendorName ? ` (${project.vendorName})` : ""}`
      : (project.techTeam ? (TECH_TEAM_LABELS[project.techTeam] || project.techTeam) : "")],
    ["Channels", (project.channels || []).join(", ")],
    ["Historical Data Migration", data.historicalMigration === "yes" ? "Yes" : (data.historicalMigration === "no" ? "No" : "")],
    ["User Identifier", data.userIdentifier],
  ]);
}

/* The phase strip reads the project's own tasks rather than a fixed picture: a phase is done
   when every one of its tasks is, active when it holds this week's work or anything already
   under way, and pending otherwise. Phases come from the master plan, so the strip follows
   the plan if the team edits it. */
/* Platforms and channels could only be set in the creation wizard, so a project whose scope
   changed later could not be corrected. This edits them in place; changing platforms or
   channels does not regenerate existing weeks, since that would discard entered status. */
function toggleProjectScope(editing) {
  const project = state.projects.find((item) => item.id === uiState.projectId);
  if (!project) return;

  nodes.projScopeForm.hidden = !editing;
  nodes.projectScope.hidden = editing;
  nodes.projScopeEdit.disabled = editing;
  nodes.projScopeEdit.textContent = editing ? "Editing…" : "Edit";
  if (!editing) return;

  const chosenPlatforms = project.platforms || [];
  nodes.projPlatforms.innerHTML = ALL_PLATFORMS.map((platform) => `
    <label class="overview-check"><input type="checkbox" value="${escapeHtml(platform)}"${chosenPlatforms.includes(platform) ? " checked" : ""} />
    <span>${escapeHtml(platformLabel(platform))}</span></label>`).join("");

  const chosenChannels = project.channels || [];
  nodes.projChannels.innerHTML = ALL_CHANNELS.map((channel) => `
    <label class="overview-check"><input type="checkbox" value="${escapeHtml(channel)}"${chosenChannels.includes(channel) ? " checked" : ""} />
    <span>${escapeHtml(channel)}</span></label>`).join("");

  const data = project.dataRequirements || {};
  nodes.projScopeTechTeam.value = project.techTeam || "in-house";
  nodes.projScopeVendor.value = project.vendorName || "";
  nodes.projScopeVendorField.hidden = nodes.projScopeTechTeam.value !== "outsourced";
  nodes.projScopeHistorical.value = data.historicalMigration || "";
  nodes.projScopeIdentifier.value = data.userIdentifier || "";
}

function saveProjectScope(event) {
  event.preventDefault();
  const project = state.projects.find((item) => item.id === uiState.projectId);
  if (!project) return;

  const picked = (container) => [...container.querySelectorAll("input:checked")].map((box) => box.value);
  const before = JSON.stringify([project.platforms || [], project.channels || []]);
  project.platforms = picked(nodes.projPlatforms);
  project.channels = picked(nodes.projChannels);
  const scopeChanged = before !== JSON.stringify([project.platforms, project.channels]);
  project.techTeam = nodes.projScopeTechTeam.value;
  project.vendorName = project.techTeam === "outsourced" ? nodes.projScopeVendor.value.trim() : "";
  project.dataRequirements = {
    ...(project.dataRequirements || {}),
    historicalMigration: nodes.projScopeHistorical.value,
    userIdentifier: nodes.projScopeIdentifier.value.trim(),
  };

  /* Domains or channels changed: bring the weekly tasks in line (see syncProjectScope). */
  const synced = scopeChanged ? syncProjectScope(project) : null;
  if (synced) realignWeekOrder(project.id);

  project.updatedAt = new Date().toISOString();
  saveState();
  toggleProjectScope(false);
  renderAll();
  if (!synced) {
    showAppInfo("Integration scope updated.");
  } else {
    const parts = [];
    if (synced.added) parts.push(`${synced.added} task(s) added`);
    if (synced.removed) parts.push(`${synced.removed} removed`);
    if (synced.kept) parts.push(`${synced.kept} kept because they already had updates`);
    showAppSuccess(`Integration scope updated${parts.length ? ` — ${parts.join(", ")}` : " — no task changes needed"}.`);
  }
}

/* ---- Keep a project's tasks in step with its Integration Scope ---- */

/* Asked for (Nov 2026): adding a domain or channel to a running project (iOS, CRM...) adds its
   master-plan tasks to the right weeks; removing one removes them. Tasks are matched to the plan
   by phase + title + domain, the way they were generated; hand-added tasks are never touched.
   Removing work that already has updates (a status, comment, blocker or completion date) is
   confirmed first. Returns { added, removed, kept }. */
/* Title compared loosely (case, punctuation, "set up"/"setup"…) so a project created under
   slightly different plan wording is not given a duplicate of a task it already has. */
function scopeTaskKey(phase, title, domain) {
  return [String(phase || "").trim().toLowerCase(), importWords(title), String(domain || "").trim().toLowerCase()].join("|");
}

function planTasksFor(project, { onlyMatching }) {
  const list = [];
  [...state.weekTemplates].sort((left, right) => left.week - right.week).forEach((stage) => {
    const tasks = onlyMatching ? templateTasksForProject(stage.tasks || [], project) : (stage.tasks || []);
    tasks.forEach((task) => {
      const domain = (task.scope && task.scope === stage.label) ? "All" : (task.scope || "");
      list.push({ task, phase: stage.label, key: scopeTaskKey(stage.label, task.title, domain) });
    });
  });
  return list;
}

function taskHasWork(task) {
  return (task.status && task.status !== "not started")
    || ["comments", "blocker", "date"].some((field) => String(task[field] || "").trim());
}

/* `addOnly` + `onlyPlatforms`: the quiet variant used when a project is opened — add the tasks of
   the given platforms, never remove anything, never ask. */
function syncProjectScope(project, { addOnly = false, onlyPlatforms = null } = {}) {
  /* Old audit names first, or the renamed plan tasks would look missing and be added twice. */
  renameLegacyAuditTasks(project.id);
  const weeks = projectWeeksSorted(project.id);
  const result = { added: 0, removed: 0, kept: 0 };
  if (!weeks.length) return result;

  const wanted = planTasksFor(project, { onlyMatching: true })
    .filter(({ task }) => !onlyPlatforms || (task.platforms || []).some((name) => onlyPlatforms.includes(name)));
  const wantedKeys = new Set(wanted.map((item) => item.key));
  const planKeys = new Set(planTasksFor(project, { onlyMatching: false }).map((item) => item.key));

  /* Keyed lists, not single entries: the plan can hold the same task twice (two "Deeplinks"
     rows for Android in staging), and each one counts. */
  const existing = new Map();
  weeks.forEach((week) => (week.tasks || []).forEach((task) => {
    if (task.copiedFromTaskId) return;
    const key = scopeTaskKey(task.phase, task.title, task.domain);
    if (!existing.has(key)) existing.set(key, []);
    existing.get(key).push({ task, week });
  }));

  /* Removed from scope: plan tasks no longer wanted. */
  const leaving = addOnly ? [] : [...existing.entries()]
    .filter(([key]) => planKeys.has(key) && !wantedKeys.has(key))
    .flatMap(([, entries]) => entries);
  const withWork = leaving.filter(({ task }) => taskHasWork(task));
  let removeWorked = true;
  if (withWork.length) {
    removeWorked = confirm(`${withWork.length} task(s) for the domains/channels you removed already have updates `
      + `(status, comments or dates):\n\n${withWork.slice(0, 8).map(({ task }) => `• ${task.title}${task.domain ? ` (${task.domain})` : ""}`).join("\n")}`
      + `${withWork.length > 8 ? "\n…" : ""}\n\nOK = remove them too.  Cancel = keep those, remove only the untouched ones.`);
  }
  leaving.forEach(({ task, week }) => {
    if (taskHasWork(task) && !removeWorked) {
      result.kept += 1;
      return;
    }
    const copies = new Set(taskContinuations(task, project.id).map((copy) => copy.id));
    weeks.forEach((item) => {
      if ((item.tasks || []).some((other) => copies.has(other.id))) item.tasks = item.tasks.filter((other) => !copies.has(other.id));
    });
    week.tasks = week.tasks.filter((other) => other.id !== task.id);
    result.removed += 1;
  });

  /* Added to scope: wanted plan tasks the project does not have yet, filed into the week the
     plan places them in (the last week if the project is shorter than that). */
  const cycleWeeks = Math.min(Math.max(Number(project.cycleWeeks) || weeks.length || DEFAULT_CYCLE_WEEKS,
    MIN_CYCLE_WEEKS), MAX_CYCLE_WEEKS);
  const anchor = new Date(`${projectAnchorDate(project)}T00:00:00`);
  /* As many of each as the plan has, minus those the project already holds. */
  const have = new Map([...existing.entries()].map(([key, entries]) => [key, entries.length]));
  wanted.forEach(({ task, phase, key }) => {
    if ((have.get(key) || 0) > 0) {
      have.set(key, have.get(key) - 1);
      return;
    }
    const index = Math.min(PlanEngine.placementFor(task, cycleWeeks, 0, templateMeta), weeks.length - 1);
    const week = weeks[index];
    const due = Number.isNaN(anchor.getTime()) ? "" : toInputDate(shiftDays(anchor, resolveTaskOffset(task, cycleWeeks)));
    week.tasks = week.tasks || [];
    week.tasks.push(templateTaskToUpdateTask(task, week.weekStart, due, phase));
    result.added += 1;
  });

  return result;
}

/* A platform in the project's scope with no tasks at all — ticked before scope changes synced
   tasks (Nov 2026: iOS added to Livguard on the live site, no iOS work appeared) — gets its plan
   tasks when the project is opened. Add-only; a platform that already has any task is left as
   it is, so tasks someone deleted by hand do not come back. */
const SCOPE_PLATFORM_DOMAINS = { "Website": "website", "Android": "android", "iOS": "ios", "Web App": "web app", "REST API": "rest api" };

function fillMissingPlatformTasks(projectId) {
  const project = state.projects.find((item) => item.id === projectId);
  if (!project) return false;
  const present = new Set(projectWeeksSorted(projectId)
    .flatMap((week) => week.tasks || [])
    .map((task) => String(task.domain || "").trim().toLowerCase()));
  const missing = (project.platforms || []).filter((name) => SCOPE_PLATFORM_DOMAINS[name] && !present.has(SCOPE_PLATFORM_DOMAINS[name]));
  if (!missing.length) return false;
  return syncProjectScope(project, { addOnly: true, onlyPlatforms: missing }).added > 0;
}

function renderProjectPhases(project, updates) {
  const tasks = (updates || []).flatMap((update) => update.tasks || []);
  const today = toInputDate(new Date());
  const currentWeek = (updates || []).find((update) => isDateInUpdateWeek(today, update));
  const thisWeeksPhases = new Set(((currentWeek && currentWeek.tasks) || []).map((task) => task.phase));

  const order = [...state.weekTemplates].sort((left, right) => left.week - right.week).map((stage) => stage.label);
  const phases = order.filter((label) => tasks.some((task) => task.phase === label));

  if (!phases.length) {
    nodes.projectPhases.innerHTML = `<p class="muted">No phases yet — this project has no weekly reports.</p>`;
    return;
  }

  nodes.projectPhases.innerHTML = phases.map((label, index) => {
    const mine = tasks.filter((task) => task.phase === label);
    const done = mine.filter((task) => task.status === "completed").length;
    const started = mine.some((task) => task.status !== "not started");
    const state_ = done === mine.length ? "done" : ((thisWeeksPhases.has(label) || started) ? "active" : "pending");
    /* The dot carries a tick once the phase is finished and its position otherwise, so the
       state reads without relying on colour alone. */
    const mark = state_ === "done" ? "&#10003;" : String(index + 1);
    return `
      <div class="phase-step is-${state_}">
        <span class="phase-dot">${mark}</span>
        <span class="phase-name">${escapeHtml(label)}</span>
        <span class="phase-count">${done}/${mine.length}</span>
      </div>`;
  }).join("");
}

function formatStatus(value) {
  if (value === "current") {
    return "Ongoing";
  }

  if (value === "closed") {
    return "Completed";
  }

  return String(value)
    .split("-")
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(" ");
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    return;
  }

  if (window.location.protocol === "file:") {
    return;
  }

  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

/* ---------- Add Project (5-step wizard) ---------- */

const WIZARD_NEXT_LABELS = {
  1: "Next: Platform Integration",
  2: "Next: Review & Summary",
  3: "Create Project",
};
const WIZARD_REVIEW_STEP = 3;
/* Three steps: the last one creates the project and opens it. There is no confirmation step —
   a screen whose only job is to say "done" and offer a button to go where the person was
   already going. */
const WIZARD_LAST_STEP = 3;

const ALL_PLATFORMS = ["Website", "Android", "iOS", "Web App", "REST API"];
const PLATFORM_SHORT = { "Website": "Web", "Android": "And", "iOS": "iOS", "Web App": "App", "REST API": "CRM" };
/* Display-only aliases. The stored platform value stays as the key, so template tags and
   saved projects are unaffected — only what the user reads changes. */
const PLATFORM_LABEL = { "REST API": "CRM" };

function platformLabel(name) {
  return PLATFORM_LABEL[name] || name;
}

const ALL_CHANNELS = ["Push", "Email", "SMS", "WhatsApp", "RCS", "IVR", "In-App", "Web Push", "On-site Notification"];

function field(id) {
  return document.getElementById(id);
}

function fieldValue(id) {
  const node = field(id);
  return node ? String(node.value).trim() : "";
}

function getCheckedValues(container) {
  if (!container) {
    return [];
  }

  return [...container.querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value);
}

function getRadioValue(name) {
  const checked = nodes.addProjectForm.querySelector(`input[name="${name}"]:checked`);
  return checked ? checked.value : "";
}

function openAddProject() {
  debugLog("openAddProject() called");
  uiState.returnScreen = uiState.screen === "add-project" ? uiState.returnScreen : uiState.screen;
  uiState.screen = "add-project";
  uiState.wizardStep = 1;
  uiState.wizardSavedId = null;

  /* Reveal the screen before touching the form, so a failure while resetting the wizard
     can never leave the button looking dead. */
  renderAll();
  safeRender(resetWizardForm);
  nodes.addProjectScreen.scrollIntoView({ behavior: "smooth", block: "start" });
  debugLog(`add-project screen hidden=${nodes.addProjectScreen.hidden}`);
}

function resetWizardForm() {
  nodes.addProjectForm.reset();
  showWizardError("");
  nodes.npPocList.innerHTML = "";
  addPocRow();
  syncWizardConditionalFields();
  renderWizardStep();
}

function handleWizardChange(event) {
  const target = event.target;

  if (target.id === "npTechTeam") {
    syncWizardConditionalFields();
  }



  renderWizardSummary();
}


function syncWizardConditionalFields() {
  nodes.npVendorNameField.hidden = fieldValue("npTechTeam") !== "outsourced";
}

/* ---- Step 3 repeatable rows ---- */

function addPocRow(poc = {}) {
  const row = document.createElement("div");
  row.className = "detail-row poc-row";
  row.innerHTML = `
    <input type="text" data-key="name" placeholder="Name (e.g. Apoorv)" />
    <input type="text" data-key="email" placeholder="Email (optional)" />
    <button type="button" class="row-remove">Remove</button>
  `;
  row.querySelector("[data-key='name']").value = poc.name || "";
  row.querySelector("[data-key='email']").value = poc.email || "";
  row.querySelector(".row-remove").addEventListener("click", () => {
    row.remove();
    renderWizardSummary();
  });
  nodes.npPocList.append(row);
}



function collectRows(container, keys) {
  return [...container.querySelectorAll(".detail-row")]
    .map((row) => {
      const entry = {};
      keys.forEach((key) => {
        entry[key] = row.querySelector(`[data-key="${key}"]`).value.trim();
      });
      return entry;
    })
    .filter((entry) => keys.some((key) => entry[key]));
}

/* ---- Navigation ---- */

function handleWizardSubmit(event) {
  event.preventDefault();
  showWizardError("");

  /* A throw in here used to leave the button looking dead, with the reason only in the
     console — surface it instead so a failed save is never silent. */
  try {
    if (uiState.wizardStep === WIZARD_REVIEW_STEP) {
      saveProject({ asDraft: false });
      return;
    }

    goToWizardStep(uiState.wizardStep + 1);
  } catch (error) {
    showWizardError(`Could not continue: ${error.message}`);
    throw error;
  }
}

function showWizardError(message) {
  nodes.npError.textContent = message;
  nodes.npError.hidden = !message;
}

function goToWizardStep(step) {
  const target = Math.min(Math.max(step, 1), WIZARD_LAST_STEP);

  if (target > uiState.wizardStep && !validateWizardUpTo(target)) {
    return;
  }

  uiState.wizardStep = target;
  renderWizardStep();
  nodes.addProjectScreen.scrollIntoView({ behavior: "smooth", block: "start" });
}

function validateWizardUpTo(target) {
  const nameField = field("npName");
  nameField.classList.remove("field-error");

  if (target > 1 && !nameField.value.trim()) {
    uiState.wizardStep = 1;
    renderWizardStep();
    nameField.classList.add("field-error");
    nameField.focus();
    return false;
  }

  return true;
}

function renderWizardStep() {
  const step = uiState.wizardStep;

  nodes.addProjectForm.querySelectorAll(".wizard-panel").forEach((panel) => {
    panel.hidden = Number(panel.dataset.panel) !== step;
  });

  nodes.wizardSteps.querySelectorAll(".wizard-step").forEach((item) => {
    const value = Number(item.dataset.step);
    item.classList.toggle("active", value === step);
    item.classList.toggle("done", value < step);
  });

  nodes.npBack.hidden = step === 1;
  nodes.npNext.textContent = WIZARD_NEXT_LABELS[step] || "Next";
  nodes.npProgress.textContent = `Step ${step} of ${WIZARD_LAST_STEP}`;

  if (step === WIZARD_REVIEW_STEP) {
    renderWizardReview();
  }

  renderWizardSummary();
}

/* ---- Data collection ---- */

function collectWizardData() {
  const platforms = getCheckedValues(nodes.npPlatforms);
  const techTeam = fieldValue("npTechTeam");

  return {
    name: fieldValue("npName"),
    status: "current", /* new projects are always Ongoing; closed via the project page */
    notes: fieldValue("npNotes"),
    csm: fieldValue("npCsm"),
    onboardingManager: fieldValue("npOnboardingManager"),
    clientPocs: collectRows(nodes.npPocList, ["name", "email"]),
    team: [],
    salesOwner: fieldValue("npSalesOwner"),
    kickoffDate: fieldValue("npKickoffDate"),
    goLiveDate: computeGoLiveDate(fieldValue("npKickoffDate"), Number(fieldValue("npCycleWeeks")) || DEFAULT_CYCLE_WEEKS),
    cycleWeeks: Number(fieldValue("npCycleWeeks")) || DEFAULT_CYCLE_WEEKS,
    techTeam,
    vendorName: techTeam === "outsourced" ? fieldValue("npVendorName") : "",

    platforms,
    platformLink: fieldValue("npPlatformLink"),

    channels: getCheckedValues(field("npChannels")),

    dataRequirements: {
      historicalMigration: getRadioValue("npHistorical"),
      userIdentifier: fieldValue("npUserIdentifier"),
    },


    additionalComments: fieldValue("npAdditionalComments"),


    /* legacy fields kept so older projects keep rendering */
    builtOn: [],
    isSpa: "",
    crmTool: "",
  };
}

/* ---- Summary sidebar ---- */


function formatPoc(poc) {
  return poc.name;
}

/* Who may own a task on this project: its delivery team, its client POCs, and whatever names
   are already recorded on its tasks. Strictly project-scoped — a name from another project is
   never offered, which is the point of keeping team and POCs on the project itself.

   The third group matters: the owner was a free-text field until now, so existing reports hold
   names like "Webengage OBM" and "Client tech team" that belong to no roster. A dropdown that
   omitted them would silently reassign work the first time someone opened the row. */
function projectOwnerOptions(projectId) {
  const project = state.projects.find((item) => item.id === projectId);
  if (!project) return { team: [], pocs: [], legacy: [] };

  const clean = (list) => [...new Set(list.map((name) => (name || "").trim()).filter(Boolean))];
  /* The CSM, onboarding manager and sales owner are on the project as much as anyone added by hand,
     so they are offered as task owners too — otherwise the people named in Basic Details could
     not be assigned any of the work. */
  const team = clean(projectPeople(project).webengage.map((person) => person.name));
  const pocs = clean((project.clientPocs || []).map(formatPoc)).filter((name) => !team.includes(name));

  const known = new Set([...team, ...pocs]);
  const used = [];
  state.updates
    .filter((update) => update.projectId === projectId)
    .forEach((update) => (update.tasks || []).forEach((task) => {
      used.push(task.owner);
      (task.subtasks || []).forEach((sub) => used.push(sub.owner));
    }));

  const legacy = clean(used).filter((name) => !known.has(name)).sort((a, b) => a.localeCompare(b));
  return { team, pocs, legacy };
}

/* The owner cell. A select rather than free text, so the same person is spelled one way across
   a project and the Workload grouping stays meaningful. The stored value is still the plain
   name, which is what the report prints. */
function ownerSelect(attr, value, owners) {
  const current = (value || "").trim();
  const option = (name) => `<option value="${escapeHtml(name)}"${name === current ? " selected" : ""}>${escapeHtml(name)}</option>`;
  const group = (label, names) => (names.length
    ? `<optgroup label="${escapeHtml(label)}">${names.map(option).join("")}</optgroup>`
    : "");

  const listed = [...owners.team, ...owners.pocs, ...owners.legacy];
  /* A value that somehow belongs to no group still gets an entry, so opening a row can never
     quietly blank out who owns the work. */
  const orphan = current && !listed.includes(current) ? option(current) : "";
  const empty = `<option value=""${current ? "" : " selected"}>Unassigned</option>`;
  const hint = (!owners.team.length && !owners.pocs.length)
    ? `<option value="" disabled>— add people on the Team page —</option>`
    : "";

  return `<select data-${attr}="owner" title="Only this project's team and client POCs are listed">`
    + empty + hint + orphan
    + group("Team", owners.team)
    + group("Client POCs", owners.pocs)
    + group("Already assigned", owners.legacy)
    + `</select>`;
}

function summaryRow(label, value) {
  return `<div class="summary-row"><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value || "—")}</dd></div>`;
}

function renderWizardSummary() {
  if (uiState.screen !== "add-project") return;

  const data = collectWizardData();
  const platformLines = ALL_PLATFORMS.map((platform) => {
    const detail = data.platforms.includes(platform) ? "Selected" : "Not Selected";
    return `<div class="summary-row"><dt>${escapeHtml(platformLabel(platform))}</dt><dd>${escapeHtml(detail)}</dd></div>`;
  }).join("") + (data.platformLink ? summaryRow("Platform Link(s)", data.platformLink) : "");



  const channelChips = ALL_CHANNELS
    .map((channel) => `<span class="summary-chip${data.channels.includes(channel) ? "" : " off"}">${escapeHtml(channel)}</span>`)
    .join("");

  nodes.npSummary.innerHTML = `
    <div class="summary-group">
      ${summaryGroupHead("Basic Details", 1)}
      ${summaryRow("Project Name", data.name)}
      ${summaryRow("CSM", data.csm)}
      ${summaryRow("Onboarding Manager", data.onboardingManager)}
      ${summaryRow("Client POCs", data.clientPocs.map(formatPoc).join(", "))}
      ${summaryRow("Sales Owner", data.salesOwner)}
      ${summaryRow("Kickoff Date", formatSummaryDate(data.kickoffDate))}
      ${summaryRow("Target Go-Live Date", formatSummaryDate(data.goLiveDate))}
    </div>
    <div class="summary-group">
      ${summaryGroupHead("Selected Platforms", 2)}
      ${platformLines}
    </div>
    <div class="summary-group">
      ${summaryGroupHead("Channels", 2)}
      <div class="summary-chips">${channelChips}</div>
    </div>
  `;
}

function summaryGroupHead(title, step) {
  return `<div class="summary-group-head"><span class="summary-group-title">${escapeHtml(title)}</span><button type="button" class="summary-edit" data-goto-step="${step}">Edit</button></div>`;
}

function formatSummaryDate(value) {
  if (!value) return "";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function capitalize(value) {
  const text = String(value || "");
  return text ? text[0].toUpperCase() + text.slice(1) : "";
}

/* ---- Review step ---- */

function reviewGroup(title, step, pairs) {
  const rows = pairs
    .filter(([, value]) => value)
    .map(([label, value]) => `<div><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</div>`)
    .join("");

  if (!rows) return "";

  return `
    <div class="review-group">
      <div class="summary-group-head">
        <h4>${escapeHtml(title)}</h4>
        <button type="button" class="summary-edit" data-goto-step="${step}">Edit</button>
      </div>
      <div class="review-grid">${rows}</div>
    </div>
  `;
}

function renderWizardReview() {
  const data = collectWizardData();
  const yesNo = (value) => (value === "yes" ? "Yes" : value === "no" ? "No" : "");


  const blocks = [
    reviewGroup("Basic Details", 1, [
      ["Project Name", data.name],
      ["CSM", data.csm],
      ["Onboarding Manager", data.onboardingManager],
      ["Client POCs", data.clientPocs.map(formatPoc).join(", ")],
      ["Sales Owner", data.salesOwner],
      ["Kickoff Date", formatSummaryDate(data.kickoffDate)],
      ["Target Go-Live Date", formatSummaryDate(data.goLiveDate)],
      ["Technical Team", data.techTeam === "outsourced" ? `Outsourced${data.vendorName ? ` (${data.vendorName})` : ""}` : "In-house"],
      ["Notes", data.notes],
    ]),
    reviewGroup("Platforms", 2, [
      ["Platforms", data.platforms.map(platformLabel).join(", ")],
      ["Platform Link(s)", data.platformLink],
    ]),
    reviewGroup("Channels", 2, [
      ["Channels", data.channels.join(", ")],
    ]),
    reviewGroup("Data Requirements", 2, [
      ["Historical Data Migration", yesNo(data.dataRequirements.historicalMigration)],
      ["User Identifier", data.dataRequirements.userIdentifier],
    ]),
    reviewGroup("Additional Comments", 2, [
      ["Comments", data.additionalComments],
    ]),
  ].filter(Boolean).join("");

  nodes.npReviewBody.innerHTML = blocks || `<p class="muted">Nothing captured yet — go back and fill in the earlier steps.</p>`;
  nodes.npReviewBody.querySelectorAll("[data-goto-step]").forEach((button) => {
    button.addEventListener("click", () => goToWizardStep(Number(button.dataset.gotoStep)));
  });
}

/* ---- Save ---- */

function saveProject({ asDraft } = { asDraft: false }) {
  const data = collectWizardData();

  if (!data.name) {
    uiState.wizardStep = 1;
    renderWizardStep();
    const nameField = field("npName");
    nameField.classList.add("field-error");
    nameField.focus();
    return;
  }

  const newProject = {
    id: newId(),
    ...data,
    isDraft: Boolean(asDraft),
    createdAt: new Date().toISOString(),
  };

  state.projects.push(newProject);
  const createdWeeks = generateWeeklyPlan(newProject);
  refreshProjectGoLive(newProject.id);
  saveState();
  uiState.wizardSavedId = newProject.id;

  openProject(newProject.id);

  /* The confirmation step used to carry this. It is worth saying once — the weeks appear
     without being asked for — so it survives as a banner that clears itself. */
  if (!asDraft) {
    showAppSuccess(`${newProject.name} created — ${createdWeeks} weekly report${createdWeeks === 1 ? "" : "s"} pre-created from the master template.`);
  }
}

/* ---------- Templates screen (editable master plan) ---------- */

function openTemplates() {
  uiState.screen = "templates";
  uiState.activeNav = "templates";
  renderAll();
}

function renderTemplatesScreen() {
  if (!nodes.templatesList) return;

  nodes.templatesList.innerHTML = state.weekTemplates
    .slice()
    .sort((left, right) => left.week - right.week)
    .map((entry) => renderTemplateWeek(entry))
    .join("") || `<p class="muted">No weeks defined. Use “+ Add week” to start.</p>`;
}

function renderTemplateWeek(entry) {
  const rows = entry.tasks.map((task) => `
    <div class="template-row" data-week="${entry.week}" data-task="${task.id}">
      <input type="text" data-field="scope" value="${escapeHtml(task.scope)}" placeholder="Integration scope" />
      <input type="text" data-field="title" value="${escapeHtml(task.title)}" placeholder="Task / milestone" />
      <div class="platform-chips">
        ${ALL_PLATFORMS.map((platform) => `
          <label class="platform-chip" title="${escapeHtml(platformLabel(platform))}">
            <input type="checkbox" data-platform="${escapeHtml(platform)}"${(task.platforms || []).includes(platform) ? " checked" : ""} />
            <span>${escapeHtml(PLATFORM_SHORT[platform])}</span>
          </label>`).join("")}
      </div>
      <select data-field="priority">
        ${TEMPLATE_PRIORITIES.map((value) => `<option value="${value}"${task.priority === value ? " selected" : ""}>${capitalize(value)}</option>`).join("")}
      </select>
      <input type="text" data-field="offsetByCycle" value="${escapeHtml(formatOffsets(task.offsetByCycle))}" placeholder="4:5, 6:5, 12:5" title="Completion day offset from the kickoff date, per cycle length — cycle:day, comma separated. A cycle not listed is interpolated between the nearest two." />
      <span class="template-elastic${task.elastic ? " is-elastic" : ""}" title="${task.elastic ? "Elastic — this task's completion date moves with the project length." : "Fixed — this task completes the same number of days after kickoff whatever the project length."}">${task.elastic ? "Elastic" : "Fixed"}</span>
      <button type="button" class="row-remove" data-action="remove-task">Remove</button>
    </div>
  `).join("");

  return `
    <section class="template-week" data-week="${entry.week}">
      <header class="template-week-head">
        <span class="template-week-badge">Phase ${entry.week}</span>
        <input type="text" class="template-week-label" data-field="label" value="${escapeHtml(entry.label)}" placeholder="Week label" />
        <span class="muted">${entry.tasks.length} task${entry.tasks.length === 1 ? "" : "s"}</span>
        <button type="button" class="ghost-button small-button" data-action="add-task">+ Task</button>
        <button type="button" class="row-remove" data-action="remove-week">Delete week</button>
      </header>
      <div class="template-rows">${rows || `<p class="muted">No tasks yet.</p>`}</div>
    </section>
  `;
}

/* "4:5, 6:5, 12:30" <-> { "4": 5, "6": 5, "12": 30 } — the completion day offset from kickoff
   for each cycle length the master sheet plans for, in one cell rather than a column each. */
function formatOffsets(map) {
  return Object.entries(map || {})
    .sort((left, right) => Number(left[0]) - Number(right[0]))
    .map(([cycle, day]) => `${cycle}:${day}`)
    .join(", ");
}

function parseOffsets(text) {
  const out = {};
  String(text || "").split(",").forEach((pair) => {
    const [cycle, day] = pair.split(":").map((part) => part.trim());
    if (Number(cycle) > 0 && Number(day) >= 0) out[String(Number(cycle))] = Number(day);
  });
  return out;
}

function findTemplateWeek(week) {
  return state.weekTemplates.find((entry) => entry.week === Number(week));
}

function handleTemplatesInput(event) {
  if (event.target.dataset.platform) {
    handleTemplatePlatformToggle(event.target);
    return;
  }

  const field = event.target.dataset.field;
  if (!field) return;

  const weekEl = event.target.closest(".template-week");
  const entry = findTemplateWeek(weekEl.dataset.week);
  if (!entry) return;

  if (field === "label") {
    entry.label = event.target.value;
    saveState();
    return;
  }

  const rowEl = event.target.closest(".template-row");
  const task = entry.tasks.find((item) => item.id === rowEl.dataset.task);
  if (!task) return;

  if (field === "offsetByCycle") {
    task.offsetByCycle = parseOffsets(event.target.value);
    task.elastic = PlanEngine.isElastic(task);
  } else {
    task[field] = event.target.value;
  }

  saveState();
}

function handleTemplatePlatformToggle(input) {
  const entry = findTemplateWeek(input.closest(".template-week").dataset.week);
  if (!entry) return;

  const rowEl = input.closest(".template-row");
  const task = entry.tasks.find((item) => item.id === rowEl.dataset.task);
  if (!task) return;

  const chosen = [...rowEl.querySelectorAll("[data-platform]")]
    .filter((box) => box.checked)
    .map((box) => box.dataset.platform);

  task.platforms = chosen.length === ALL_PLATFORMS.length ? [] : chosen;
  saveState();
}

function handleTemplatesClick(event) {
  const button = event.target.closest("[data-action]");
  if (!button) return;

  const weekEl = button.closest(".template-week");
  const entry = findTemplateWeek(weekEl.dataset.week);
  if (!entry) return;

  const action = button.dataset.action;

  if (action === "add-task") {
    entry.tasks.push({ id: newId(), scope: "", title: "", owner: "", priority: "medium", platforms: [], channels: [], elastic: false, offsetByCycle: {} });
  } else if (action === "remove-task") {
    const rowEl = button.closest(".template-row");
    const task = entry.tasks.find((item) => item.id === rowEl.dataset.task);
    if (task && !confirm(`Remove “${task.title || "this task"}” from Week ${entry.week}? This cannot be undone.`)) return;
    entry.tasks = entry.tasks.filter((item) => item.id !== rowEl.dataset.task);
  } else if (action === "remove-week") {
    if (!confirm(`Delete Week ${entry.week} and its ${entry.tasks.length} task(s) from the master plan?`)) return;
    state.weekTemplates = state.weekTemplates.filter((item) => item.week !== entry.week);
    state.weekTemplates.forEach((item, index) => { item.week = index + 1; });
  }

  saveState();
  renderTemplatesScreen();
}

function addTemplateWeek() {
  const nextWeek = state.weekTemplates.length + 1;
  state.weekTemplates.push({ week: nextWeek, label: `Week ${nextWeek}`, tasks: [] });
  saveState();
  renderTemplatesScreen();
}

function toTemplateWeeks(weeks) {
  return weeks.map((week, index) => ({
    week: Number(week.week) || index + 1,
    label: week.label || `Week ${index + 1}`,
    elastic: Boolean(week.elastic),
    tasks: (week.tasks || []).map((task) => ({
      id: newId(),
      scope: task.scope || "",
      elastic: Boolean(task.elastic),
      title: task.title || "",
      owner: task.owner || "",
      priority: TEMPLATE_PRIORITIES.includes(task.priority) ? task.priority : "medium",
      platforms: Array.isArray(task.platforms) ? task.platforms : [],
      channels: Array.isArray(task.channels) ? task.channels : [],
      offsetByCycle: (task.offsetByCycle && typeof task.offsetByCycle === "object") ? task.offsetByCycle : {},
      /* Must be carried: this whitelist rebuilds each task field by field, so anything not
         named here is silently dropped on the way in. */
      fixedWeek: Number(task.fixedWeek) > 0 ? Number(task.fixedWeek) : null,
    })),
  }));
}

/* The master plan ships as ./week-templates.json next to index.html so it can be edited
   without touching code. WEEK_TEMPLATE_SEED stays as the fallback for file:// use, where
   fetch of a local JSON file is blocked. */
/* The standalone single-file build inlines every data file into window.__BUNDLED_DATA__,
   so the app runs from disk with no server and no fetch. Served normally, this is absent
   and the files are fetched as usual. */
function bundled(key) {
  const data = window.__BUNDLED_DATA__;
  return data && data[key] ? data[key] : null;
}

async function fetchSeedTemplates() {
  const inlined = bundled("weekTemplates");
  if (inlined) {
    if (!Array.isArray(inlined.weeks) || !inlined.weeks.length) {
      throw new Error("bundled week templates are empty");
    }
    templateMeta = { baseCycleWeeks: inlined.baseCycleWeeks, defaultTaskDays: inlined.defaultTaskDays, cycleWeeksWithData: inlined.cycleWeeksWithData, version: inlined.version };
    return inlined.weeks;
  }

  const response = await fetch("./week-templates.json", { cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const data = await response.json();
  if (!Array.isArray(data.weeks) || !data.weeks.length) {
    throw new Error("week-templates.json has no 'weeks' array");
  }

  templateMeta = { baseCycleWeeks: data.baseCycleWeeks, defaultTaskDays: data.defaultTaskDays, cycleWeeksWithData: data.cycleWeeksWithData, version: data.version };
  return data.weeks;
}

async function seedTemplatesFromFile({ silent } = {}) {
  try {
    const weeks = await fetchSeedTemplates();
    state.weekTemplates = toTemplateWeeks(weeks);
    state.weekTemplatesVersion = templateMeta.version || WEEK_TEMPLATE_VERSION;
    saveState();
    renderTemplatesScreen();
    debugLog(`templates seeded from week-templates.json (${state.weekTemplates.length} weeks)`);
    if (!silent) showAppSuccess(`Master plan reloaded from week-templates.json — ${state.weekTemplates.length} weeks, ${state.weekTemplates.reduce((total, week) => total + week.tasks.length, 0)} tasks.`);
    return true;
  } catch (error) {
    debugLog(`week-templates.json load failed: ${error.message}`);
    if (!silent) showAppError(`Could not read week-templates.json (${error.message}). Falling back to the plan built into the app.`);
    return false;
  }
}

function reloadTemplatesFromFile() {
  if (!confirm("Replace the master plan with the contents of week-templates.json? Your edits on this screen will be lost.")) return;
  seedTemplatesFromFile({ silent: false });
}

function resetTemplatesToDefault() {
  if (!confirm("Replace the master plan with the default week-wise template built into the app? Your edits here will be lost.")) return;

  state.weekTemplates = toTemplateWeeks(WEEK_TEMPLATE_SEED);
  state.weekTemplatesVersion = WEEK_TEMPLATE_VERSION;
  saveState();
  renderTemplatesScreen();
}

/* ---------- Demo data ---------- */

/* Datasets live in ./demo-data/, listed by demo-data/index.json. Drop another JSON file in
   there and add it to that index to offer a second demo. Nothing loads automatically —
   the app starts empty and you pick a demo from Settings. */
async function listDemoData() {
  const inlined = bundled("demoIndex");
  if (inlined) {
    return Array.isArray(inlined.demos) ? inlined.demos : [];
  }

  const response = await fetch("./demo-data/index.json", { cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const data = await response.json();
  return Array.isArray(data.demos) ? data.demos : [];
}

async function renderDemoDataOptions() {
  if (!nodes.settingsDemoSelect) return;

  try {
    const demos = await listDemoData();
    nodes.settingsDemoSelect.innerHTML = demos
      .map((demo) => `<option value="${escapeHtml(demo.file)}">${escapeHtml(demo.name)}</option>`)
      .join("");
    nodes.settingsDemoNote.textContent = demos.length
      ? (demos.find((demo) => demo.file === nodes.settingsDemoSelect.value) || demos[0]).description || ""
      : "No demo datasets found in demo-data/.";
    uiState.demoCatalog = demos;
  } catch (error) {
    nodes.settingsDemoSelect.innerHTML = "";
    nodes.settingsDemoNote.textContent = `Could not read demo-data/index.json (${error.message}).`;
  }
}

function describeSelectedDemo() {
  const demos = uiState.demoCatalog || [];
  const match = demos.find((demo) => demo.file === nodes.settingsDemoSelect.value);
  nodes.settingsDemoNote.textContent = match ? (match.description || "") : "";
}

async function loadDemoData(file) {
  if (!file) return;

  try {
    const demos = bundled("demos");
    let data = demos ? demos[file] : null;

    if (!data) {
      const response = await fetch(`./demo-data/${file}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      data = await response.json();
    }

    if (!data.project || !Array.isArray(data.weeks)) {
      throw new Error("missing 'project' or 'weeks'");
    }

    const project = {
      ...data.project,
      id: newId(),
      isDraft: false,
      createdAt: new Date().toISOString(),
    };

    /* Appended, never replacing — loading a demo must not touch real projects. */
    state.projects.push(ensureDemoProjectShape(project));

    data.weeks.forEach((week, index) => {
      state.updates.push({
        id: newId(),
        projectId: project.id,
        projectName: project.name,
        weekStart: week.weekStart,
        weekRange: formatWeekRange(week.weekStart),
        statusTag: week.statusTag || "not started",
        fromTemplate: true,
        templateWeek: week.templateWeek || index + 1,
        templateLabel: week.templateLabel || `Week ${index + 1}`,
        tasks: (week.tasks || []).map((task) => ({
          id: newId(),
          title: task.title || "",
          phase: task.phase || "",
          owner: task.owner || "",
          status: task.status || "not started",
          date: task.date || "",
          blocker: task.blocker || "",
          priority: task.priority || "medium",
          comments: task.comments || "",
          subtasks: [],
        })),
        createdAt: new Date().toISOString(),
      });
    });

    state = ensureDefaults(state);
    saveState();
    openProject(project.id);
    showAppSuccess(`Loaded demo “${project.name}”: ${data.weeks.length} weeks, ${data.weeks.reduce((total, week) => total + (week.tasks || []).length, 0)} tasks. Delete it like any other project.`);
  } catch (error) {
    showAppError(`Could not load demo (${error.message}).`);
  }
}

function ensureDemoProjectShape(project) {
  if (!Array.isArray(project.clientPocs)) project.clientPocs = [];
  if (!Array.isArray(project.team)) project.team = [];
  if (!Number.isFinite(project.cycleWeeks)) project.cycleWeeks = DEFAULT_CYCLE_WEEKS;
  return project;
}



function isAllowedEmail(email) {
  const domain = ALLOWED_EMAIL_DOMAIN.toLowerCase().trim();
  if (!domain) return true;
  return String(email || "").toLowerCase().trim().endsWith(`@${domain}`);
}

/* The greeting comes from the address itself — stuti.khare@webengage.com reads as
   "Stuti Khare" — which is why no stored names are needed. */
function userDisplayName(email) {
  const local = String(email || "").split("@")[0];
  return local.split(/[._-]+/).filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ") || local;
}


/* ---------- Sign-in ---------- */

/* Email only: any @webengage.com address is let in, and that is the whole check. No password,
   no role, no list, no server. It identifies the person so the app can greet them by name and
   keep their data under their own key; it is a gate on an internal tool, not a security
   control — anyone can type any address, and DevTools steps straight past it.

   There is nothing behind it to take: each person's projects live in their own browser, so an
   unexpected colleague signing in starts an empty dashboard rather than reading yours. */
const SESSION_KEY = "multi-project-dashboard-session";

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

function saveSession(session) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch (error) {
    debugLog(`could not store session: ${error.message}`);
  }
}

/* A stored session is re-checked on every load, so a session saved under some other domain
   stops working rather than living for ever. */
function startSession() {
  const session = loadSession();

  if (session && isAllowedEmail(session.email)) {
    applySession({ ...session, name: userDisplayName(session.email) });
    return;
  }

  if (session) {
    debugLog("stored session is not a @" + ALLOWED_EMAIL_DOMAIN + " address - signing out");
    try { localStorage.removeItem(SESSION_KEY); } catch (error) { /* ignore */ }
  }

  showAuthOverlay();
}

function applySession(session) {
  currentSession = session;
  state.settings.displayName = session.name;
  saveState();
  nodes.authOverlay.hidden = true;
  renderAll();
  debugLog(`session: ${session.email}`);
}

function handleEmailSignIn(event) {
  event.preventDefault();
  showAuthError("");

  if (cloud.enabled) {
    signInWithGoogle();
    return;
  }

  const email = nodes.authEmail.value.trim().toLowerCase();

  if (!isAllowedEmail(email)) {
    showAuthError(`Use a @${ALLOWED_EMAIL_DOMAIN} address. Access is limited to the internal team.`);
    return;
  }


  const name = userDisplayName(email);
  saveSession({ email, name, signedInAt: new Date().toISOString() });
  applySession({ email, name });
}

function signOutSession() {
  if (cloud.enabled) {
    signOut();
    return;
  }
  if (!confirm("Sign out? Your projects stay in this browser.")) return;

  try {
    localStorage.removeItem(SESSION_KEY);
  } catch (error) {
    debugLog(`could not clear session: ${error.message}`);
  }

  currentSession = null;
  nodes.authEmail.value = "";
  showAuthOverlay();
}

/* ---------- Accounts & shared projects (Supabase) ---------- */

/* Entirely optional. With no credentials in supabase-config.json the app behaves exactly as
   it always has: the local email gate, everything in localStorage. Fill the config in and it
   becomes a shared, multi-user app:

   - Sign-in is Google. The database refuses any address outside @webengage.com
     (handle_new_user in supabase/schema.sql); the `hd` hint only filters Google's picker.
   - Projects live in `public.wr_projects`, one row per project holding the project and all its
     weekly reports. The app still works on `state.projects` / `state.updates` in memory;
     `pushCloudChanges()` diffs them against the last copy synced and writes only the
     projects that changed.
   - Who may see / edit / delete a project is decided by row-level security, not here.
     `cloud.access` mirrors it so the UI can hide what someone cannot do, and anything a
     person changes without the right to is put back rather than sent.

   Roles: user (own + shared), manager (own + their team's, full access; + shared), admin (all). */
const cloud = {
  client: null,
  user: null,
  role: "user",
  enabled: false,
  /* true once the shared projects have loaded; nothing is pushed before that, so whatever
     this browser held from local-only use can never be uploaded by accident */
  ready: false,
  saveTimer: null,
  pushing: false,
  /* projectId -> JSON of { project, updates } as last read from / written to the server */
  synced: new Map(),
  /* projectId -> updated_at on the server, for "someone else changed this" detection */
  versions: new Map(),
  /* projectId -> "owner" | "edit" | "read" */
  access: new Map(),
  /* projectId -> owner email */
  owners: new Map(),
  /* for a manager: emails of the Team members in their team (full access to their projects) */
  team: new Set(),
};

const ROLE_LABELS = { admin: "Admin", manager: "Manager", user: "Team member" };

async function initCloud() {
  let config = bundled("supabaseConfig");

  if (!config) {
    try {
      const response = await fetch("./supabase-config.json", { cache: "no-store" });
      config = response.ok ? await response.json() : null;
    } catch (error) {
      debugLog(`supabase-config.json not readable: ${error.message}`);
    }
  }

  if (!config || !config.url || !config.anonKey) {
    debugLog("cloud disabled - no Supabase credentials configured");
    return false;
  }

  /* file:// cannot receive the sign-in redirect, so the standalone file stays local. */
  if (location.protocol === "file:") {
    debugLog("cloud disabled - sign-in cannot return to a file:// page");
    return false;
  }

  if (!window.supabase || !window.supabase.createClient) {
    showAppError("Could not load the Supabase library — running local-only. Check your connection.");
    return false;
  }

  cloud.client = window.supabase.createClient(config.url, config.anonKey);
  cloud.enabled = true;
  document.body.classList.add("cloud-mode");

  /* Supabase calls must not be awaited inside this callback (it holds the auth lock), so the
     work is pushed to the next tick. */
  cloud.client.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_IN" && session && session.user) {
      setTimeout(() => onSignedIn(session.user), 0);
    } else if (event === "SIGNED_OUT") {
      cloud.user = null;
      cloud.ready = false;
      currentSession = null;
      showAuthOverlay();
    }
  });

  const { data } = await cloud.client.auth.getSession();
  if (data && data.session) {
    await onSignedIn(data.session.user);
  } else {
    showAuthOverlay();
  }

  /* Other people's edits arrive when this tab regains focus, and every minute while open. */
  window.addEventListener("focus", () => refreshFromCloud());
  setInterval(() => refreshFromCloud(), 60000);
  return true;
}

function showAuthOverlay() {
  nodes.authOverlay.hidden = false;
  showAuthError("");

  const emailLabel = nodes.authEmail ? nodes.authEmail.closest("label") : null;
  const submit = nodes.authForm.querySelector('button[type="submit"]');

  if (cloud.enabled) {
    if (emailLabel) emailLabel.hidden = true;
    if (nodes.authEmail) nodes.authEmail.required = false;
    if (submit) submit.textContent = "Sign in with Google";
    if (nodes.authHint) nodes.authHint.textContent = `Use your @${ALLOWED_EMAIL_DOMAIN} Google account.`;
  } else if (nodes.authHint) {
    nodes.authHint.textContent = "No password needed — your email is the sign-in.";
  }
}

function showAuthError(message) {
  nodes.authError.textContent = message;
  nodes.authError.hidden = !message;
}

async function signInWithGoogle() {
  showAuthError("");
  const { error } = await cloud.client.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${location.origin}${location.pathname}`,
      /* Pre-selects company accounts in Google's picker. The database is the real check. */
      queryParams: { hd: ALLOWED_EMAIL_DOMAIN, prompt: "select_account" },
    },
  });
  if (error) showAuthError(`Could not start Google sign-in (${error.message}).`);
}

async function onSignedIn(user) {
  /* getSession and the SIGNED_IN event can both report the same sign-in. */
  if (cloud.user && cloud.user.id === user.id) return;

  if (!isAllowedEmail(user.email)) {
    await cloud.client.auth.signOut();
    cloud.user = null;
    showAuthOverlay();
    showAuthError(`${user.email} is not a @${ALLOWED_EMAIL_DOMAIN} account. Access is restricted to company accounts.`);
    return;
  }

  cloud.user = user;
  nodes.authOverlay.hidden = true;

  /* supabase-js reads the token out of the URL after the Google redirect and clears it with
     `location.hash = ""`, which leaves a bare "#" behind. Tidy the address bar. */
  if (location.href.endsWith("#") && window.history && history.replaceState) {
    history.replaceState(null, "", location.pathname + location.search);
  }

  const email = String(user.email || "").toLowerCase();
  const meta = user.user_metadata || {};
  currentSession = { email, name: meta.full_name || meta.name || userDisplayName(email) };
  state.settings.displayName = currentSession.name;

  const { data: profile } = await cloud.client.from("profiles").select("role").eq("id", user.id).maybeSingle();
  cloud.role = (profile && profile.role) || "user";
  await loadMyTeam();

  cloud.client.rpc("touch_last_seen").then(() => {}, () => {});
  await loadCloudProjects();
  debugLog(`signed in as ${email} (${cloud.role})`);
}

/* A manager has full access to the projects of their team (Settings → Teams, set by the admin). */
async function loadMyTeam() {
  cloud.team = new Set();
  if (cloud.role !== "manager") return;
  const { data, error } = await cloud.client.rpc("list_team_members");
  if (error) {
    debugLog(`team not loaded: ${error.message}`);
    return;
  }
  (data || []).filter((row) => row.manager_email === currentSession.email)
    .forEach((row) => cloud.team.add(row.member_email));
}

/* ---- projects created here that the server has not accepted yet ---- */

/* Loading replaces the in-memory projects with the server's, so a project created in this
   browser whose first save failed would vanish on reload (Dec 2026: a Team member's new
   project, rejected by a policy bug, would have been lost to "reload to retry"). Their ids are
   remembered per user until the insert succeeds, and loading keeps them. */
const PENDING_CREATES_KEY = "wr-pending-creates";

function readPendingCreates(email) {
  try {
    const all = JSON.parse(localStorage.getItem(PENDING_CREATES_KEY) || "{}");
    return new Set(all[email] || []);
  } catch (error) {
    return new Set();
  }
}

function writePendingCreates(email, ids) {
  try {
    const all = JSON.parse(localStorage.getItem(PENDING_CREATES_KEY) || "{}");
    if (ids.size) all[email] = [...ids];
    else delete all[email];
    localStorage.setItem(PENDING_CREATES_KEY, JSON.stringify(all));
  } catch (error) {
    debugLog(`could not record pending projects: ${error.message}`);
  }
}

/* ---- reading ---- */

async function loadCloudProjects() {
  const [projectsResult, sharesResult] = await Promise.all([
    cloud.client.from("wr_projects").select("id, owner_id, owner_email, project, updates, updated_at"),
    cloud.client.from("wr_project_shares").select("project_id, email, access"),
  ]);

  if (projectsResult.error) {
    showAppError(`Could not load projects (${projectsResult.error.message}).`);
    return false;
  }

  const me = currentSession.email;
  const myShares = new Map((sharesResult.data || [])
    .filter((share) => share.email === me)
    .map((share) => [share.project_id, share.access]));

  cloud.synced.clear();
  cloud.versions.clear();
  cloud.access.clear();
  cloud.owners.clear();

  const projects = [];
  const updates = [];
  (projectsResult.data || []).forEach((row) => {
    projects.push({ ...row.project, id: row.id });
    (Array.isArray(row.updates) ? row.updates : []).forEach((update) => updates.push({ ...update, projectId: row.id }));
    cloud.versions.set(row.id, row.updated_at);
    cloud.owners.set(row.id, row.owner_email);
    const fullAccess = row.owner_id === cloud.user.id || cloud.role === "admin"
      || (cloud.role === "manager" && cloud.team.has(String(row.owner_email || "").toLowerCase()));
    cloud.access.set(row.id, fullAccess
      ? "owner"
      : myShares.get(row.id) === "edit" ? "edit" : "read");
  });

  /* Projects created here and not yet accepted by the server stay (see readPendingCreates). */
  const pending = readPendingCreates(me);
  const serverIds = new Set(projects.map((project) => project.id));
  const carried = state.projects.filter((project) => pending.has(project.id) && !serverIds.has(project.id));
  const carriedIds = new Set(carried.map((project) => project.id));
  const carriedUpdates = state.updates.filter((update) => carriedIds.has(update.projectId));

  state.projects = projects;
  state.updates = updates;
  state = ensureDefaults(state);
  state.projects.forEach((project) => cloud.synced.set(project.id, projectPayload(project.id)));
  if (carried.length) {
    state.projects.push(...carried);
    state.updates.push(...carriedUpdates);
    carried.forEach((project) => cloud.access.set(project.id, "owner"));
  }
  cloud.ready = true;
  /* Saved before the "arrivals go to the end" rule? Put it right; editable projects only, and
     the change is synced like any other edit. */
  realignAllProjects();
  if (carried.length) scheduleCloudSave();

  saveLocalOnly();
  if (uiState.projectId && !cloud.access.has(uiState.projectId)) {
    uiState.projectId = null;
    if (uiState.screen === "reports-project" || uiState.screen === "create-report") uiState.screen = "dashboard";
  }
  renderAll();
  return true;
}

/* Pulls other people's changes in, unless this tab has edits of its own still on the way
   or someone is mid-typing (re-rendering would steal their cursor). */
async function refreshFromCloud() {
  if (!cloud.enabled || !cloud.user || cloud.pushing || cloud.saveTimer) return;
  const active = document.activeElement;
  if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return;
  if (!nodes.authOverlay.hidden) return;
  if (hasUnsyncedChanges()) return;
  await loadCloudProjects();
}

/* ---- writing ---- */

function projectPayload(projectId) {
  const project = state.projects.find((item) => item.id === projectId);
  const updates = state.updates.filter((item) => item.projectId === projectId);
  return JSON.stringify({ project, updates });
}

function hasUnsyncedChanges() {
  if (state.projects.length !== cloud.synced.size) return true;
  return state.projects.some((project) => cloud.synced.get(project.id) !== projectPayload(project.id));
}

/* localStorage only — the cloud push is driven separately. */
function saveLocalOnly() {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch (error) {
    debugLog(`local cache failed: ${error.message}`);
  }
}

/* Debounced so typing does not fire a request per keystroke. */
function scheduleCloudSave() {
  if (!cloud.enabled || !cloud.user || !cloud.ready) return;
  clearTimeout(cloud.saveTimer);
  cloud.saveTimer = setTimeout(() => {
    cloud.saveTimer = null;
    pushCloudChanges();
  }, 1000);
}

function canEditProject(projectId) {
  if (!cloud.enabled) return true;
  if (!cloud.synced.has(projectId)) return true;            // new, not yet saved: it is yours
  const access = cloud.access.get(projectId);
  return access === "owner" || access === "edit";
}

function canDeleteProject(projectId) {
  if (!cloud.enabled) return true;
  if (!cloud.synced.has(projectId)) return true;
  return cloud.access.get(projectId) === "owner";
}

function canShareProject(projectId) {
  return cloud.enabled && cloud.access.get(projectId) === "owner";
}

/* Puts one project (and its weeks) back to the last synced copy. */
function restoreProject(projectId) {
  const snapshot = cloud.synced.get(projectId);
  if (!snapshot) return;
  const { project, updates } = JSON.parse(snapshot);
  state.projects = state.projects.filter((item) => item.id !== projectId);
  state.updates = state.updates.filter((item) => item.projectId !== projectId);
  if (project) state.projects.push(project);
  updates.forEach((update) => state.updates.push(update));
}

async function pushCloudChanges() {
  if (!cloud.enabled || !cloud.user || !cloud.ready || cloud.pushing) return;
  cloud.pushing = true;

  let reverted = 0;
  let conflict = false;
  const failures = [];

  try {
    const liveIds = new Set(state.projects.map((project) => project.id));

    /* Deleted here. */
    for (const projectId of [...cloud.synced.keys()]) {
      if (liveIds.has(projectId)) continue;
      if (!canDeleteProject(projectId)) {
        restoreProject(projectId);
        reverted += 1;
        continue;
      }
      const { error } = await cloud.client.from("wr_projects").delete().eq("id", projectId);
      if (error) {
        failures.push(error.message);
        restoreProject(projectId);
      } else {
        ["synced", "versions", "access", "owners"].forEach((key) => cloud[key].delete(projectId));
      }
    }

    /* Created or changed here. */
    for (const project of [...state.projects]) {
      const payload = projectPayload(project.id);
      if (cloud.synced.get(project.id) === payload) continue;

      const { project: body, updates } = JSON.parse(payload);
      const weeks = updates.map(({ projectId, ...rest }) => rest);

      if (!cloud.synced.has(project.id)) {
        const pending = readPendingCreates(currentSession.email);
        if (!pending.has(project.id)) {
          pending.add(project.id);
          writePendingCreates(currentSession.email, pending);
        }
        const { data, error } = await cloud.client.from("wr_projects")
          .insert({ id: project.id, owner_id: cloud.user.id, owner_email: currentSession.email, project: body, updates: weeks })
          .select("updated_at").single();
        if (error) {
          failures.push(error.message);
          continue;
        }
        cloud.versions.set(project.id, data.updated_at);
        cloud.access.set(project.id, "owner");
        cloud.owners.set(project.id, currentSession.email);
        cloud.synced.set(project.id, payload);
        const accepted = readPendingCreates(currentSession.email);
        accepted.delete(project.id);
        writePendingCreates(currentSession.email, accepted);
        continue;
      }

      if (!canEditProject(project.id)) {
        restoreProject(project.id);
        reverted += 1;
        continue;
      }

      /* Only if nobody else saved since we last read it; otherwise reload rather than
         overwrite their work. */
      const { data, error } = await cloud.client.from("wr_projects")
        .update({ project: body, updates: weeks })
        .eq("id", project.id)
        .eq("updated_at", cloud.versions.get(project.id))
        .select("updated_at");
      if (error) {
        failures.push(error.message);
      } else if (!data || !data.length) {
        conflict = true;
      } else {
        cloud.versions.set(project.id, data[0].updated_at);
        cloud.synced.set(project.id, payload);
      }
    }
  } finally {
    cloud.pushing = false;
  }

  if (conflict) {
    await loadCloudProjects();
    showAppError("Someone else saved this project at the same time. It has been reloaded with their changes — please re-apply yours.");
    return;
  }
  if (failures.length) {
    /* Never "reload to retry": a reload re-reads the server's copy. Retry from here instead. */
    showAppError(`Some changes did not reach the server yet (${failures[0]}). They are kept in this browser and retried automatically — keep this tab open until this message stops appearing.`);
    clearTimeout(cloud.retryTimer);
    cloud.retryTimer = setTimeout(() => pushCloudChanges(), 30000);
  }
  if (reverted) {
    saveLocalOnly();
    renderAll();
    showAppInfo("You have view-only access to that project, so the change was not saved. Ask its owner for edit access.");
  }
}

async function signOut() {
  if (!cloud.enabled) return;
  if (!confirm("Sign out? Your projects stay saved on the server.")) return;

  cloud.ready = false;
  clearTimeout(cloud.saveTimer);
  cloud.saveTimer = null;
  await cloud.client.auth.signOut();
  state.projects = [];
  state.updates = [];
  ["synced", "versions", "access", "owners"].forEach((key) => cloud[key].clear());
  saveLocalOnly();
  uiState.projectId = null;
  uiState.screen = "dashboard";
  renderAll();
  showAuthOverlay();
}

/* ---- read-only display and sharing on the project screens ---- */

/* Called from renderAll(): marks the project and week screens read-only when the open
   project is view-only, and fills in the owner / access line and the Share button. */
function renderProjectAccess() {
  const projectId = uiState.projectId;
  const readOnly = Boolean(projectId) && !canEditProject(projectId);
  nodes.projectScreen.classList.toggle("is-readonly", readOnly);
  nodes.createReportScreen.classList.toggle("is-readonly", readOnly);

  if (nodes.deleteProjectBtn) nodes.deleteProjectBtn.hidden = Boolean(projectId) && !canDeleteProject(projectId);

  const line = document.getElementById("projectAccessLine");
  const share = document.getElementById("shareProjectBtn");
  if (!line || !share) return;

  if (!cloud.enabled || !projectId || !cloud.synced.has(projectId)) {
    line.hidden = true;
    share.hidden = !(cloud.enabled && projectId);
    return;
  }

  const owner = cloud.owners.get(projectId) || "";
  const access = cloud.access.get(projectId);
  const mine = owner === currentSession.email;
  line.hidden = false;
  line.textContent = mine
    ? "Your project"
    : `Owner: ${userDisplayName(owner)} · ${access === "read" ? "View only"
        : access === "edit" ? "You can edit"
        : cloud.role === "admin" ? "Full access (admin)" : "Full access (your team)"}`;
  share.hidden = !canShareProject(projectId);
}

async function openShareDialog() {
  const projectId = uiState.projectId;
  if (!canShareProject(projectId)) return;
  if (!cloud.synced.has(projectId)) {
    showAppInfo("Saving the project first — try Share again in a moment.");
    return;
  }

  const overlay = document.getElementById("shareOverlay");
  const project = state.projects.find((item) => item.id === projectId);
  document.getElementById("shareTitle").textContent = `Share “${project ? project.name : "project"}”`;
  overlay.hidden = false;
  await renderShareList(projectId);
  document.getElementById("shareEmail").focus();
}

async function renderShareList(projectId) {
  const list = document.getElementById("shareList");
  const { data, error } = await cloud.client.from("wr_project_shares")
    .select("email, access").eq("project_id", projectId).order("email");

  if (error) {
    list.innerHTML = `<p class="auth-error">Could not load sharing (${escapeHtml(error.message)}).</p>`;
    return;
  }
  if (!data.length) {
    list.innerHTML = `<p class="muted">Not shared with anyone yet. The owner's manager and the admin always have access.</p>`;
    return;
  }

  list.innerHTML = data.map((share) => `
    <div class="share-row" data-email="${escapeHtml(share.email)}">
      <span class="share-who"><strong>${escapeHtml(userDisplayName(share.email))}</strong>
        <span class="muted">${escapeHtml(share.email)}</span></span>
      <select class="share-access" aria-label="Access for ${escapeHtml(share.email)}">
        <option value="read" ${share.access === "read" ? "selected" : ""}>Can view</option>
        <option value="edit" ${share.access === "edit" ? "selected" : ""}>Can edit</option>
      </select>
      <button type="button" class="row-remove share-remove">Remove</button>
    </div>`).join("");

  list.querySelectorAll(".share-row").forEach((row) => {
    const email = row.dataset.email;
    row.querySelector(".share-access").addEventListener("change", async (event) => {
      const { error: updateError } = await cloud.client.from("wr_project_shares")
        .update({ access: event.target.value }).eq("project_id", projectId).eq("email", email);
      if (updateError) showAppError(`Could not change access (${updateError.message}).`);
    });
    row.querySelector(".share-remove").addEventListener("click", async () => {
      const { error: deleteError } = await cloud.client.from("wr_project_shares")
        .delete().eq("project_id", projectId).eq("email", email);
      if (deleteError) showAppError(`Could not remove access (${deleteError.message}).`);
      renderShareList(projectId);
    });
  });
}

async function addShare(event) {
  event.preventDefault();
  const projectId = uiState.projectId;
  const input = document.getElementById("shareEmail");
  const error = document.getElementById("shareError");
  const email = input.value.trim().toLowerCase();
  error.hidden = true;

  if (!isAllowedEmail(email)) {
    error.textContent = `Use a @${ALLOWED_EMAIL_DOMAIN} address.`;
    error.hidden = false;
    return;
  }
  if (email === currentSession.email) {
    error.textContent = "That is you.";
    error.hidden = false;
    return;
  }

  const access = document.getElementById("shareAccess").value;
  const { error: upsertError } = await cloud.client.from("wr_project_shares")
    .upsert({ project_id: projectId, email, access }, { onConflict: "project_id,email" });
  if (upsertError) {
    error.textContent = `Could not share (${upsertError.message}).`;
    error.hidden = false;
    return;
  }
  input.value = "";
  renderShareList(projectId);
}

function closeShareDialog() {
  document.getElementById("shareOverlay").hidden = true;
}

function wireCloudControls() {
  const share = document.getElementById("shareProjectBtn");
  if (share) share.addEventListener("click", () => openShareDialog());
  const form = document.getElementById("shareForm");
  if (form) form.addEventListener("submit", (event) => addShare(event));
  const close = document.getElementById("shareClose");
  if (close) close.addEventListener("click", () => closeShareDialog());
  const overlay = document.getElementById("shareOverlay");
  if (overlay) overlay.addEventListener("click", (event) => { if (event.target === overlay) closeShareDialog(); });
}

/* ---- Settings → Account, and the admin's usage view ---- */

function renderAccountPanel() {
  if (!nodes.settingsAccount) return;

  if (!currentSession) {
    nodes.settingsAccount.innerHTML = `<p class="muted">Not signed in.</p>`;
    return;
  }

  const note = cloud.enabled
    ? `Signed in with Google as <strong>${escapeHtml(ROLE_LABELS[cloud.role] || cloud.role)}</strong>.
       Projects are saved to the shared database. ${
         cloud.role === "admin" ? "You have full access to every project."
         : cloud.role === "manager"
           ? `You have full access to your own projects and your team's${cloud.team.size ? ` (${cloud.team.size} ${cloud.team.size === 1 ? "person" : "people"})` : " (no one in your team yet — the admin adds them)"}, and can open projects shared with you.`
           : "You can create, edit and delete your own projects, and open those shared with you."}`
    : `Sign-in is your email alone — no password and no server, so this identifies you rather
       than protecting anything. Data stays in this browser.`;

  nodes.settingsAccount.innerHTML = `
    <p class="muted">Signed in as <strong>${escapeHtml(currentSession.email)}</strong>.</p>
    <p class="muted" style="margin-top:6px;font-size:0.8rem;">${note}</p>
    <div class="actions" style="margin-top: 12px;">
      <button type="button" id="settingsSignOut" class="ghost-button">Sign out</button>
    </div>
    ${cloud.enabled && cloud.role === "admin" ? `
      <h3 class="settings-head">People &amp; roles <span class="muted">(admin only)</span></h3>
      <p class="muted" style="font-size:0.8rem;margin-bottom:8px;">Add people ahead of their first sign-in and
        choose their role — it applies when they sign in. Anyone with a @${escapeHtml(ALLOWED_EMAIL_DOMAIN)} address
        can still sign in as a Team member without being listed.</p>
      <form id="roleAssignForm" class="share-form">
        <input type="email" id="roleAssignEmail" required placeholder="name.surname@webengage.com" aria-label="Email" />
        <select id="roleAssignRole" aria-label="Role">
          <option value="user">Team member</option>
          <option value="manager">Manager</option>
          <option value="admin">Admin</option>
        </select>
        <button type="submit" class="primary-button">Add</button>
      </form>
      <div id="roleAssignments" class="share-list" style="margin-top:8px;"><p class="muted">Loading…</p></div>
      <h3 class="settings-head">Teams <span class="muted">(admin only)</span></h3>
      <p class="muted" style="font-size:0.8rem;margin-bottom:8px;">A manager has full access — edit, delete,
        share — to the projects of the people in their team. Other projects only if shared with them.</p>
      <form id="teamAddForm" class="share-form">
        <select id="teamAddManager" aria-label="Manager"><option value="">Manager…</option></select>
        <input type="email" id="teamAddMember" required placeholder="team.member@webengage.com" aria-label="Team member email" />
        <button type="submit" class="primary-button">Add to team</button>
      </form>
      <div id="teamList" class="share-list" style="margin-top:8px;"><p class="muted">Loading…</p></div>
      <h3 class="settings-head">Users &amp; usage <span class="muted">(admin only)</span></h3>
      <div id="adminUsage" class="admin-usage"><p class="muted">Loading…</p></div>` : ""}`;
  document.getElementById("settingsSignOut").addEventListener("click", () => signOutSession());
  /* The Data & Backup notice was written for local-only mode; say what is true when synced. */
  const storage = document.querySelector(".storage-warning");
  if (storage && cloud.enabled) {
    storage.innerHTML = `<strong>Projects are saved to the shared database.</strong> Every change is saved
      automatically and is there on any browser or device you sign in from. Deletions inside the app are
      immediate and cannot be undone — export a backup before large changes if you want a copy.`;
  }
  if (cloud.enabled && cloud.role === "admin") {
    document.getElementById("roleAssignForm").addEventListener("submit", (event) => {
      event.preventDefault();
      const email = document.getElementById("roleAssignEmail").value.trim().toLowerCase();
      if (!isAllowedEmail(email)) {
        showAppError(`Use a @${ALLOWED_EMAIL_DOMAIN} address.`);
        return;
      }
      assignRole(email, document.getElementById("roleAssignRole").value);
    });
    document.getElementById("teamAddForm").addEventListener("submit", (event) => {
      event.preventDefault();
      const manager = document.getElementById("teamAddManager").value;
      const member = document.getElementById("teamAddMember").value.trim().toLowerCase();
      if (!manager) {
        showAppError("Choose the manager first.");
        return;
      }
      if (!isAllowedEmail(member)) {
        showAppError(`Use a @${ALLOWED_EMAIL_DOMAIN} address.`);
        return;
      }
      addTeamMember(manager, member);
    });
    loadRoleAssignments();
    loadAdminUsage();
  }
}

/* Teams (wr_team_members): which Team members each manager has full access to. */
async function loadTeams() {
  const list = document.getElementById("teamList");
  const select = document.getElementById("teamAddManager");
  if (!list || !select) return;

  const [teamsResult, rolesResult] = await Promise.all([
    cloud.client.rpc("list_team_members"),
    cloud.client.rpc("list_role_assignments"),
  ]);
  if (teamsResult.error) {
    list.innerHTML = `<p class="auth-error">Teams unavailable (${escapeHtml(teamsResult.error.message)}).</p>`;
    return;
  }

  const managers = (rolesResult.data || []).filter((row) => row.role === "manager").map((row) => row.email);
  const picked = select.value;
  select.innerHTML = `<option value="">Manager…</option>` + managers.map((email) =>
    `<option value="${escapeHtml(email)}" ${email === picked ? "selected" : ""}>${escapeHtml(userDisplayName(email))}</option>`).join("");

  const byManager = new Map(managers.map((email) => [email, []]));
  (teamsResult.data || []).forEach((row) => {
    if (!byManager.has(row.manager_email)) byManager.set(row.manager_email, []);
    byManager.get(row.manager_email).push(row);
  });
  if (!byManager.size) {
    list.innerHTML = `<p class="muted">No managers yet — give someone the Manager role above.</p>`;
    return;
  }

  list.innerHTML = [...byManager.entries()].map(([manager, members]) => `
    <div class="team-block">
      <div class="team-head"><strong>${escapeHtml(userDisplayName(manager))}</strong>
        <span class="muted">${escapeHtml(manager)}${managers.includes(manager) ? "" : " · no longer a manager"}</span></div>
      ${members.length ? members.map((row) => `
        <div class="share-row" data-manager="${escapeHtml(manager)}" data-member="${escapeHtml(row.member_email)}">
          <span class="share-who"><strong>${escapeHtml(userDisplayName(row.member_email))}</strong>
            <span class="muted">${escapeHtml(row.member_email)}${row.member_signed_in ? "" : " · not signed in yet"}</span></span>
          <span></span>
          <button type="button" class="row-remove team-remove">Remove</button>
        </div>`).join("") : `<p class="muted team-empty">No one in this team yet.</p>`}
    </div>`).join("");

  list.querySelectorAll(".team-remove").forEach((button) => {
    const row = button.closest(".share-row");
    button.addEventListener("click", () => {
      const { manager, member } = row.dataset;
      if (confirm(`Take ${member} out of ${userDisplayName(manager)}'s team?`)) removeTeamMember(manager, member);
    });
  });
}

async function addTeamMember(manager, member) {
  const { error } = await cloud.client.rpc("add_team_member", { manager, member });
  if (error) {
    showAppError(`Could not add to the team (${error.message}).`);
  } else {
    document.getElementById("teamAddMember").value = "";
    showAppSuccess(`${member} is now in ${userDisplayName(manager)}'s team. It applies the next time they load the app.`);
  }
  loadTeams();
}

async function removeTeamMember(manager, member) {
  const { error } = await cloud.client.rpc("remove_team_member", { manager, member });
  if (error) showAppError(`Could not remove (${error.message}).`);
  else showAppSuccess(`${member} taken out of ${userDisplayName(manager)}'s team.`);
  loadTeams();
}

/* Roles by email (wr_role_assignments): the admin's list of managers and admins, including
   people who have not signed in yet. Removing someone makes them a Team member again. */
async function loadRoleAssignments() {
  const target = document.getElementById("roleAssignments");
  if (!target) return;
  loadTeams();

  const { data, error } = await cloud.client.rpc("list_role_assignments");
  if (error) {
    target.innerHTML = `<p class="auth-error">Roles unavailable (${escapeHtml(error.message)}).</p>`;
    return;
  }
  if (!data || !data.length) {
    target.innerHTML = `<p class="muted">Nobody listed yet.</p>`;
    return;
  }

  target.innerHTML = data.map((row) => `
    <div class="share-row" data-email="${escapeHtml(row.email)}">
      <span class="share-who"><strong>${escapeHtml(userDisplayName(row.email))}</strong>
        <span class="muted">${escapeHtml(row.email)}${row.signed_in ? "" : " · not signed in yet"}</span></span>
      ${row.email === currentSession.email
        ? `<span class="muted">${escapeHtml(ROLE_LABELS[row.role] || row.role)} (you)</span><span></span>`
        : `<select class="share-access role-change" aria-label="Role for ${escapeHtml(row.email)}">
            <option value="user" ${row.role === "user" ? "selected" : ""}>Team member</option>
            <option value="manager" ${row.role === "manager" ? "selected" : ""}>Manager</option>
            <option value="admin" ${row.role === "admin" ? "selected" : ""}>Admin</option>
          </select>
          <button type="button" class="row-remove role-remove">Remove</button>`}
    </div>`).join("");

  target.querySelectorAll(".share-row").forEach((row) => {
    const email = row.dataset.email;
    const select = row.querySelector(".role-change");
    if (select) select.addEventListener("change", () => assignRole(email, select.value));
    const remove = row.querySelector(".role-remove");
    if (remove) remove.addEventListener("click", () => {
      if (confirm(`Remove ${email} from the list? They can still sign in as a Team member.`)) removeRole(email);
    });
  });
}

async function removeRole(email) {
  const { error } = await cloud.client.rpc("remove_role", { target_email: email });
  if (error) showAppError(`Could not remove (${error.message}).`);
  else showAppSuccess(`${email} removed from the list.`);
  loadRoleAssignments();
  loadAdminUsage();
}

async function assignRole(email, role) {
  const { error } = await cloud.client.rpc("assign_role", { target_email: email, new_role: role });
  if (error) {
    showAppError(`Could not change the role (${error.message}).`);
  } else {
    const input = document.getElementById("roleAssignEmail");
    if (input) input.value = "";
    showAppSuccess(`${email} is now ${ROLE_LABELS[role]}. It applies the next time they load the app.`);
  }
  loadRoleAssignments();
  loadAdminUsage();
}

function formatAgo(iso) {
  if (!iso) return "—";
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

async function loadAdminUsage() {
  const target = document.getElementById("adminUsage");
  if (!target) return;

  const { data, error } = await cloud.client.rpc("admin_usage");
  if (error) {
    target.innerHTML = `<p class="auth-error">Usage unavailable (${escapeHtml(error.message)}).</p>`;
    return;
  }

  const rows = data || [];
  const dayMs = 86400000;
  const activeWithin = (days) => rows.filter((row) => row.last_seen_at && Date.now() - new Date(row.last_seen_at).getTime() < days * dayMs).length;
  const totalProjects = rows.reduce((sum, row) => sum + Number(row.projects_owned || 0), 0);
  const totalEdits = rows.reduce((sum, row) => sum + Number(row.edits_30d || 0), 0);

  target.innerHTML = `
    <div class="admin-usage-stats">
      <div><strong>${rows.length}</strong><span>people signed up</span></div>
      <div><strong>${activeWithin(7)}</strong><span>active, last 7 days</span></div>
      <div><strong>${activeWithin(30)}</strong><span>active, last 30 days</span></div>
      <div><strong>${totalProjects}</strong><span>projects</span></div>
      <div><strong>${totalEdits}</strong><span>changes, last 30 days</span></div>
    </div>
    <div class="admin-usage-scroll">
      <table class="admin-usage-table">
        <thead><tr><th>Person</th><th>Role</th><th>Last seen</th><th>Projects</th><th>Sign-ins (30d)</th><th>Changes (30d)</th></tr></thead>
        <tbody>${rows.map((row) => `
          <tr>
            <td><strong>${escapeHtml(row.display_name || userDisplayName(row.email))}</strong><br><span class="muted">${escapeHtml(row.email)}</span></td>
            <td>${row.id === cloud.user.id
              ? escapeHtml(ROLE_LABELS[row.role] || row.role)
              : `<select class="admin-role" data-user="${escapeHtml(row.id)}">
                  ${Object.entries(ROLE_LABELS).map(([value, label]) =>
                    `<option value="${value}" ${row.role === value ? "selected" : ""}>${label}</option>`).join("")}
                </select>`}</td>
            <td>${formatAgo(row.last_seen_at)}</td>
            <td>${row.projects_owned}</td>
            <td>${row.signins_30d}</td>
            <td>${row.edits_30d}</td>
          </tr>`).join("")}
        </tbody>
      </table>
    </div>`;

  target.querySelectorAll(".admin-role").forEach((select) => {
    select.addEventListener("change", async () => {
      const { error: roleError } = await cloud.client.rpc("set_user_role", { target: select.dataset.user, new_role: select.value });
      if (roleError) {
        showAppError(`Could not change role (${roleError.message}).`);
        loadAdminUsage();
      } else {
        showAppSuccess("Role updated. It applies the next time they load the app.");
      }
    });
  });
}

/* ---------- Import status from an existing Google Sheet / Excel report ---------- */

/* People kept weekly reports in their own sheet layouts, so there is no template to rely on.
   The import needs only two columns — task name and status — and treats everything else as
   optional. It does not recreate the old sheet: the project is created with the standard plan
   first, and the sheet brings that plan up to date (status, owner, comments, completed date).

   1. Upload .xlsx / .xls / .csv (read in the browser; SheetJS is loaded only when needed)
   2. Pick the tab (or all tabs, later tabs winning) and confirm the guessed columns
   3. Each sheet row is matched to a task in the project by name; the person confirms or
      corrects each match, or adds the row as a new task, or skips it
   4. Apply — one ordinary edit, saved and synced like any other */

const XLSX_URL = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
const JSZIP_URL = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";

function loadScriptOnce(url, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = url;
    script.onload = () => (window[globalName] ? resolve(window[globalName]) : reject(new Error("library did not load")));
    script.onerror = () => reject(new Error("could not download the file reader — check your connection"));
    document.head.append(script);
  });
}

const IMPORT_FIELDS = [
  { key: "task", label: "Task", required: true, pattern: /task|activit|item|deliverable|description|particular|action|milestone/ },
  { key: "status", label: "Status", required: true, pattern: /status|state|progress/ },
  { key: "owner", label: "Owner", pattern: /owner|assignee|responsib|\bpoc\b|assigned|\bby\b/ },
  { key: "comments", label: "Comments", pattern: /comment|remark|note|update|blocker|dependenc/ },
  { key: "date", label: "Completed on", pattern: /complet|done on|date|\beta\b/ },
  { key: "domain", label: "Domain / platform", pattern: /domain|platform|channel|module|scope|sdk/ },
];

let importState = null;

function loadXlsxLibrary() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = XLSX_URL;
    script.onload = () => (window.XLSX ? resolve(window.XLSX) : reject(new Error("library did not load")));
    script.onerror = () => reject(new Error("could not download the spreadsheet reader — check your connection"));
    document.head.append(script);
  });
}

function openImportDialog() {
  const projectId = uiState.projectId;
  if (!projectId || !canEditProject(projectId)) {
    showAppInfo("You need edit access to this project to import into it.");
    return;
  }
  importState = { projectId, workbook: null, tab: "", headerRow: 0, mapping: {}, rows: [], matches: [] };
  const project = state.projects.find((item) => item.id === projectId);
  document.getElementById("importTitle").textContent = `Import status into “${project ? project.name : "project"}”`;
  document.getElementById("importOverlay").hidden = false;
  renderImportStep();
}

function closeImportDialog() {
  document.getElementById("importOverlay").hidden = true;
  importState = null;
}

/* ---- reading the file ---- */

async function handleImportFile(file) {
  const body = document.getElementById("importBody");
  body.querySelector(".import-status").textContent = "Reading the file…";
  try {
    const buffer = await file.arrayBuffer();
    importState.fileName = file.name;
    if (/\.docx$/i.test(file.name)) {
      await readDocxReport(buffer);
      renderImportStep();
      return;
    }
    const XLSX = await loadXlsxLibrary();
    importState.workbook = XLSX.read(buffer, { type: "array", cellDates: false });
    const tabs = importState.workbook.SheetNames;
    /* Tabs are usually one per week, newest last — the latest status. */
    importState.tab = tabs[tabs.length - 1];
    prepareImportRows({ guess: true });
    renderImportStep();
  } catch (error) {
    body.querySelector(".import-status").textContent = `Could not read that file (${error.message}).`;
  }
}

function sheetRows(tabName) {
  const sheet = importState.workbook.Sheets[tabName];
  if (!sheet) return [];
  return window.XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: "", blankrows: false });
}

const normaliseHeader = (value) => String(value || "").toLowerCase().replace(/\s+/g, " ").trim();

/* The header is the row, near the top, that names the most of the fields we know. */
function findHeaderRow(rows) {
  let best = 0;
  let bestScore = 0;
  rows.slice(0, 30).forEach((row, index) => {
    const score = row.filter((cell) => {
      const text = normaliseHeader(cell);
      return text && text.length < 40 && IMPORT_FIELDS.some((field) => field.pattern.test(text));
    }).length;
    if (score > bestScore) {
      best = index;
      bestScore = score;
    }
  });
  return best;
}

function guessMapping(headers) {
  const mapping = {};
  const taken = new Set();
  /* Status before task: "Task status" is a status column, not the task name. */
  ["status", "task", "owner", "comments", "date", "domain"].forEach((key) => {
    const field = IMPORT_FIELDS.find((item) => item.key === key);
    const index = headers.findIndex((header, position) => !taken.has(position) && field.pattern.test(normaliseHeader(header)));
    if (index >= 0) {
      mapping[key] = headers[index];
      taken.add(index);
    }
  });
  return mapping;
}

/* Rows from the chosen tab (or every tab, in order, so later tabs win), as objects keyed by
   field, using the header *names* in the mapping so tabs with shifted columns still line up. */
function prepareImportRows({ guess = false } = {}) {
  if (importState.kind === "docx") {
    const weeks = importState.tab === "*" ? importState.docWeeks : importState.docWeeks.filter((week) => week.label === importState.tab);
    importState.rows = weeks.flatMap((week) => week.rows);
    importState.matches = importState.rows.map((row) => suggestMatch(row));
    return;
  }
  const tabs = importState.tab === "*" ? importState.workbook.SheetNames : [importState.tab];
  const rows = [];
  let headersSeen = [];

  tabs.forEach((tab) => {
    const raw = sheetRows(tab);
    if (!raw.length) return;
    const headerIndex = findHeaderRow(raw);
    const headers = raw[headerIndex].map((cell) => String(cell || "").trim());
    headers.forEach((header) => { if (header && !headersSeen.includes(header)) headersSeen.push(header); });
    if (guess && !Object.keys(importState.mapping).length) importState.mapping = guessMapping(headers);

    raw.slice(headerIndex + 1).forEach((cells) => {
      const pick = (key) => {
        const header = importState.mapping[key];
        if (!header) return "";
        const index = headers.indexOf(header);
        return index >= 0 ? cells[index] : "";
      };
      const task = String(pick("task") || "").trim();
      if (!task) return;
      rows.push({
        tab,
        task,
        statusText: String(pick("status") || "").trim(),
        owner: String(pick("owner") || "").trim(),
        comments: String(pick("comments") || "").trim(),
        date: parseImportDate(pick("date")),
        domain: String(pick("domain") || "").trim(),
      });
    });
  });

  importState.headers = headersSeen;
  importState.rows = rows;
  importState.matches = rows.map((row) => suggestMatch(row));
}

/* ---- understanding the values ---- */

/* The sheet's own words → the app's statuses. Negatives first ("not done" is not "done"). */
function mapImportStatus(text) {
  const value = String(text || "").toLowerCase().trim();
  if (!value) return null;
  if (/not\s*started|yet\s*to\s*start|\bna\b|\btbd\b|not\s*yet/.test(value)) return "not started";
  /* "Will be done after integration" is a plan, not a completion. */
  if (/not\s*(done|complete)|incomplete|pending|to\s*do|todo|\bopen\b|await|waiting|will\s+be|to\s+be\b|needs?\s+to|planned/.test(value)) return "pending";
  if (/on\s*-?\s*going/.test(value)) return "in progress";
  if (/block|on\s*hold|\bhold\b|stuck/.test(value)) return "blocked";
  if (/delay|overdue|\blate\b/.test(value)) return "delayed";
  if (/progress|\bwip\b|ongoing|started|working|in-progress|partial/.test(value)) return "in progress";
  if (/done|complete|closed|\byes\b|^y$|live|finish|deliver|✓|✔|true/.test(value)) return "completed";
  return null;
}

/* Dates arrive as Excel serial numbers (date cells) or as text; text is read day-first
   (12/11/2026 is 12 November), the way these sheets are written. */
function parseImportDate(value) {
  if (value === "" || value === null || value === undefined) return "";
  if (typeof value === "number" && window.XLSX && window.XLSX.SSF) {
    const parts = window.XLSX.SSF.parse_date_code(value);
    if (parts && parts.y > 1990) return `${parts.y}-${String(parts.m).padStart(2, "0")}-${String(parts.d).padStart(2, "0")}`;
    return "";
  }
  const text = String(value).trim();
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
  match = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (match) {
    const year = match[3].length === 2 ? `20${match[3]}` : match[3];
    return `${year}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  }
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  match = text.toLowerCase().match(/(\d{1,2})(?:st|nd|rd|th)?[\s-]*([a-z]{3})[a-z]*[\s,-]*(\d{4})?/)
    || null;
  if (match && months.includes(match[2])) {
    const year = match[3] || String(new Date().getFullYear());
    return `${year}-${String(months.indexOf(match[2]) + 1).padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  }
  match = text.toLowerCase().match(/([a-z]{3})[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})?/);
  if (match && months.includes(match[1])) {
    const year = match[3] || String(new Date().getFullYear());
    return `${year}-${String(months.indexOf(match[1]) + 1).padStart(2, "0")}-${match[2].padStart(2, "0")}`;
  }
  return "";
}

/* ---- matching sheet rows to the project's tasks ---- */

/* Words people use for the same task: "SDK integration" is the plan's "SDK Set Up", and
   "finalisation" / "finalised" / "finalized" are one word. */
const IMPORT_SYNONYMS = { integration: "setup", integrate: "setup", integrated: "setup", implementation: "setup",
  configuration: "setup", configure: "setup", config: "setup", installation: "setup", install: "setup",
  kickoff: "kick", kick: "kick", meeting: "call", call: "call" };
const importStem = (word) => {
  if (IMPORT_SYNONYMS[word]) return IMPORT_SYNONYMS[word];
  return word.length > 5 ? word.replace(/(isation|ization|ised|ized|ise|ize|ation|ing|ed|es|e)$/, "") : word;
};
const importWords = (text) => String(text || "").toLowerCase().replace(/&/g, " and ")
  .replace(/set\s*-?\s*up/g, "setup").replace(/kick\s*-?\s*off/g, "kickoff")
  .replace(/[^a-z0-9]+/g, " ").trim()
  .split(" ").filter(Boolean).map(importStem).join(" ");

/* The project's own tasks, one per real task: forwarded copies are continuations of a task,
   not tasks of their own, so they are never import targets. */
function importTargets(projectId) {
  const weeks = projectWeeksSorted(projectId);
  const targets = [];
  weeks.forEach((week, index) => {
    (week.tasks || []).forEach((task) => {
      if (task.copiedFromTaskId) return;
      targets.push({ task, week, weekNumber: index + 1, words: importWords(task.title),
        domain: String(task.domain || "").trim().toLowerCase() });
    });
  });
  return targets;
}

/* Filler in report sentences ("SDK Integration for Android and iOS has been completed"). */
const IMPORT_STOPWORDS = new Set(["ha", "has", "been", "the", "to", "for", "and", "of", "on", "with", "is", "are", "be",
  "need", "needs", "by", "at", "in", "an", "their", "our", "both", "it", "as", "from", "will", "this", "that", "per",
  "android", "io", "ios", "web", "app", "websit", "webapp", "complet", "done", "shar"]);

function importSimilarity(left, right) {
  if (!left || !right) return 0;
  if (left === right || left.replace(/ /g, "") === right.replace(/ /g, "")) return 1;
  if (left.includes(right) || right.includes(left)) return 0.85;
  const words = (text) => new Set(text.split(" ").filter((word) => word.length > 1 && !IMPORT_STOPWORDS.has(word)));
  const a = words(left);
  const b = words(right);
  if (!a.size || !b.size) return 0;
  const shared = [...a].filter((word) => b.has(word)).length;
  const jaccard = shared / new Set([...a, ...b]).size;
  /* A task name found inside a longer sentence. Capped below "matched" (0.85) so a sentence
     match is always shown as "Check" for a person to confirm. */
  const coverage = (b.size >= 2 || [...b][0].length >= 6) ? (shared / b.size) * 0.8 : 0;
  return Math.max(jaccard, coverage);
}

/* Platforms a sentence or a domain cell names: "for Android and iOS", "Webapp SDK Setup". */
function mentionedPlatforms(text) {
  const value = String(text || "").toLowerCase();
  const found = [];
  if (/\bandroid\b/.test(value)) found.push("android");
  if (/\bios\b/.test(value)) found.push("ios");
  if (/web\s*-?\s*app/.test(value)) found.push("web app");
  if (/\bwebsite\b|\bweb\b(?!\s*-?\s*app)(?!\s*push)/.test(value)) found.push("website");
  if (/\bcrm\b|rest\s*api/.test(value)) found.push("rest api");
  return found;
}

/* A suggestion is a list of task ids (several when one title exists per domain and the sheet
   does not say which), how sure it is, and "skip" when nothing comes close. */
function suggestMatch(row) {
  const targets = importTargets(importState.projectId);
  const words = importWords(row.task);
  const domain = importWords(row.domain);

  let best = 0;
  targets.forEach((target) => { best = Math.max(best, importSimilarity(words, target.words)); });
  if (best < 0.5) return { value: "skip", confidence: 0 };

  const top = targets.filter((target) => importSimilarity(words, target.words) === best);
  let chosen = top;
  const mentions = mentionedPlatforms(`${row.domain || ""} ${row.task}`);
  if (mentions.length) {
    const byDomain = top.filter((target) => mentions.includes(target.domain));
    if (byDomain.length) chosen = byDomain;
  } else if (domain) {
    const byDomain = top.filter((target) => target.domain && (target.domain.includes(domain) || domain.includes(target.domain)));
    if (byDomain.length) chosen = byDomain;
  }
  /* One task, or the exact set the row names ("ids:" — e.g. SDK Set Up for Android and iOS). */
  const value = chosen.length === 1 ? chosen[0].task.id : `ids:${chosen.map((target) => target.task.id).join(",")}`;
  return { value, confidence: best };
}

function importOptionsHtml(selected) {
  const targets = importTargets(importState.projectId);
  const byTitle = new Map();
  targets.forEach((target) => {
    if (!byTitle.has(target.words)) byTitle.set(target.words, []);
    byTitle.get(target.words).push(target);
  });

  const options = [
    `<option value="skip" ${selected === "skip" ? "selected" : ""}>— Skip this row —</option>`,
    `<option value="new" ${selected === "new" ? "selected" : ""}>+ Add as a new task</option>`,
  ];
  if (String(selected).startsWith("ids:")) {
    const picked = selected.slice(4).split(",").map((id) => targets.find((target) => target.task.id === id)).filter(Boolean);
    const label = picked.map((target) => `${target.task.title}${target.task.domain ? ` (${target.task.domain})` : ""}`).join(" + ");
    options.push(`<option value="${escapeHtml(selected)}" selected>${escapeHtml(label)}</option>`);
  }
  [...byTitle.values()].forEach((group) => {
    if (group.length > 1) {
      const value = `title:${group[0].words}`;
      const where = group.map((item) => [item.task.phase, item.task.domain].filter(Boolean).join(" / ") || `Week ${item.weekNumber}`);
      options.push(`<option value="${escapeHtml(value)}" ${selected === value ? "selected" : ""}>${escapeHtml(group[0].task.title)} — all ${group.length} (${escapeHtml(where.join("; "))})</option>`);
    }
    group.forEach((target) => {
      const where = [target.task.phase, target.task.domain].filter(Boolean).join(" / ");
      const label = `${target.task.title}${where ? ` — ${where}` : ""} · Week ${target.weekNumber}`;
      options.push(`<option value="${escapeHtml(target.task.id)}" ${selected === target.task.id ? "selected" : ""}>${escapeHtml(label)}</option>`);
    });
  });
  return options.join("");
}

/* ---- Word (.docx) weekly reports ---- */

/* The team's Google Docs reports are one table per week: "Weekly Status Report (23/1 - 31/1)",
   label rows (Project name, Status, Platforms, Kick-off call, Go-Live) and sections of bullets —
   "What we've accomplished" (done that week), "What's blocked", "What's next" (still to do) —
   plus single-line items like "Dashboard Demo: TBD". Each bullet becomes a row with the status
   its section implies, dated to that week's end; weeks are applied in order, so an item that
   was "next" one week and "accomplished" the next ends completed. */
const DOCX_SECTIONS = [
  { key: "done", pattern: /accomplish|completed this|what.*done/, status: "Done" },
  { key: "blocked", pattern: /block/, status: "Blocked" },
  { key: "next", pattern: /next|upcoming|planned for/, status: "Pending" },
];
const DOCX_META = { "project name": "name", "status": "status", "platforms to be integrated": "platforms", "platforms": "platforms",
  "kick-off call": "kickoff", "kickoff call": "kickoff", "kick off call": "kickoff", "integration start date": "start",
  "go-live": "goLive", "go live": "goLive", "subscription start date": "subscription", "actions": "skip", "journeys planned": "journeys" };

async function readDocxReport(buffer) {
  const JSZip = await loadScriptOnce(JSZIP_URL, "JSZip");
  const zip = await JSZip.loadAsync(buffer);
  const entry = zip.file("word/document.xml");
  if (!entry) throw new Error("this .docx has no document body");
  const doc = new DOMParser().parseFromString(await entry.async("string"), "application/xml");
  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const kids = (node, name) => [...node.childNodes].filter((child) => child.localName === name && child.namespaceURI === W);
  const paragraphs = (cell) => [...cell.getElementsByTagNameNS(W, "p")].map((p) => ({
    text: [...p.getElementsByTagNameNS(W, "t")].map((t) => t.textContent).join("").replace(/\s+/g, " ").trim(),
    bullet: p.getElementsByTagNameNS(W, "numPr").length > 0,
  })).filter((para) => para.text);

  const body = doc.getElementsByTagNameNS(W, "body")[0];
  const tables = body ? kids(body, "tbl") : [];
  const meta = {};
  const weeks = [];

  tables.forEach((table) => {
    const rows = kids(table, "tr").map((tr) => kids(tr, "tc").map(paragraphs));
    const title = rows.flat(2).map((para) => para.text).find((text) => /status report|weekly/i.test(text)) || "";
    const range = title.match(/(\d{1,2})\s*\/\s*(\d{1,2})\s*-\s*(\d{1,2})\s*\/\s*(\d{1,2})/);
    const week = { label: `Week ${weeks.length + 1}${range ? ` (${range[1]}/${range[2]} – ${range[3]}/${range[4]})` : ""}`, rows: [], range };
    let section = null;

    rows.forEach((cells) => {
      if (cells.length < 2) return;
      const label = cells[0].map((para) => para.text).join(" ").trim();
      const values = cells.slice(1).flat();
      const key = label.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim();
      if (label) {
        section = DOCX_SECTIONS.find((item) => item.pattern.test(key)) || null;
        if (!section) {
          const metaKey = DOCX_META[key];
          const value = values.map((para) => para.text).join(" ").trim();
          if (metaKey) {
            if (metaKey !== "skip" && value) meta[metaKey] = value;
          } else if (value) {
            /* A one-line item with its own status: "Dashboard Demo: Completed". */
            week.rows.push({ tab: week.label, task: label, statusText: value, owner: "", comments: "", date: "", domain: "" });
          }
          return;
        }
      }
      if (!section) return;
      values.forEach((para) => {
        week.rows.push({
          tab: week.label,
          task: para.text.replace(/[.\s]+$/, ""),
          statusText: section.status,
          owner: "",
          comments: section.key === "done" ? "" : para.text,
          date: "",
          domain: "",
          section: section.key,
        });
      });
    });
    if (week.rows.length) weeks.push(week);
  });

  if (!weeks.length) throw new Error("no weekly-report tables found in this document");

  /* Completion date = the week's last day; the year comes from the kick-off date. */
  const yearMatch = String(meta.kickoff || meta.start || "").match(/(20\d{2})/);
  const year = yearMatch ? yearMatch[1] : String(new Date().getFullYear());
  weeks.forEach((week) => {
    if (!week.range) return;
    /* "27/2 - 7/2" is a typo for 7/3: an end before the start rolls into the next month. */
    let endMonth = Number(week.range[4]);
    const [startDay, startMonth, endDay] = [Number(week.range[1]), Number(week.range[2]), Number(week.range[3])];
    if (endMonth < startMonth || (endMonth === startMonth && endDay < startDay)) endMonth = startMonth === 12 ? 1 : startMonth + 1;
    const end = `${year}-${String(endMonth).padStart(2, "0")}-${String(endDay).padStart(2, "0")}`;
    week.rows.forEach((row) => { if (row.section === "done") row.date = end; });
  });

  importState.kind = "docx";
  importState.meta = meta;
  importState.docWeeks = weeks;
  importState.workbook = { SheetNames: weeks.map((week) => week.label) };
  importState.tab = "*";
  importState.headers = [];
  importState.mapping = {};
  prepareImportRows();
}

/* ---- the dialog ---- */

/* What the Word report says about the project, shown above the rows so the person can check the
   project they are importing into matches (name, platforms, dates). Read-only. */
function docxMetaHtml() {
  const meta = importState.meta || {};
  const project = state.projects.find((item) => item.id === importState.projectId) || {};
  const items = [
    ["Project", meta.name], ["Status", meta.status], ["Platforms", meta.platforms],
    ["Kick-off", meta.kickoff], ["Go-live", meta.goLive],
  ].filter(([, value]) => value);
  const wanted = mentionedPlatforms(meta.platforms || "");
  const have = (project.platforms || []).map((name) => String(name).toLowerCase());
  const missing = wanted.filter((name) => !have.includes(name === "rest api" ? "rest api" : name));
  return `
    <div class="import-meta">
      ${items.map(([label, value]) => `<span><span class="muted">${label}</span> ${escapeHtml(value)}</span>`).join("")}
    </div>
    ${missing.length ? `<p class="import-warning">The report lists ${escapeHtml(missing.join(", "))}, which this project's
      Integration Scope does not include — add ${missing.length === 1 ? "it" : "them"} there first so those tasks exist to import into.</p>` : ""}`;
}

function renderImportStep() {
  const body = document.getElementById("importBody");
  const apply = document.getElementById("importApply");

  if (!importState.workbook) {
    apply.hidden = true;
    body.innerHTML = `
      <p class="muted import-intro">Upload your existing weekly report:
        <strong>Google Docs</strong> → File → Download → <strong>Microsoft Word (.docx)</strong>, or
        <strong>Google Sheets</strong> → File → Download → <strong>Microsoft Excel (.xlsx)</strong> / CSV.
        Nothing changes until you press Apply.</p>
      <label class="import-drop">
        <input type="file" id="importFile" accept=".docx,.xlsx,.xls,.csv" />
        <span>Choose a .docx, .xlsx or .csv file</span>
      </label>
      <p class="muted import-status"></p>`;
    body.querySelector("#importFile").addEventListener("change", (event) => {
      if (event.target.files && event.target.files[0]) handleImportFile(event.target.files[0]);
    });
    return;
  }

  const tabs = importState.workbook.SheetNames;
  const fieldSelect = (field) => `
    <label class="import-map-field">${field.label}${field.required ? " *" : ""}
      <select data-import-field="${field.key}">
        <option value="">${field.required ? "— choose —" : "— none —"}</option>
        ${importState.headers.map((header) => `<option value="${escapeHtml(header)}" ${importState.mapping[field.key] === header ? "selected" : ""}>${escapeHtml(header)}</option>`).join("")}
      </select>
    </label>`;

  const isDoc = importState.kind === "docx";
  const ready = isDoc || (importState.mapping.task && importState.mapping.status);
  const rows = importState.rows;
  const counts = { matched: 0, check: 0, skipped: 0 };
  importState.matches.forEach((match) => {
    if (match.value === "skip") counts.skipped += 1;
    else if (match.value !== "new" && match.confidence < 0.85) counts.check += 1;
    else counts.matched += 1;
  });

  const previewRows = rows.map((row, index) => {
    const match = importState.matches[index];
    const status = mapImportStatus(row.statusText);
    const badge = match.value === "skip" ? `<span class="import-badge is-skip">Skip</span>`
      : match.value === "new" ? `<span class="import-badge is-new">New</span>`
        : match.confidence < 0.85 ? `<span class="import-badge is-check">Check</span>`
          : `<span class="import-badge is-ok">Matched</span>`;
    return `
      <tr class="${match.value === "skip" ? "is-skipped" : ""}">
        <td>${badge}</td>
        <td><strong>${escapeHtml(row.task)}</strong>${row.domain ? `<br><span class="muted">${escapeHtml(row.domain)}</span>` : ""}${isDoc && importState.tab === "*" ? `<br><span class="muted">${escapeHtml(row.tab)}</span>` : ""}</td>
        <td>${escapeHtml(row.statusText || "—")}${status ? `<br><span class="muted">→ ${escapeHtml(status.charAt(0).toUpperCase() + status.slice(1))}</span>` : row.statusText ? `<br><span class="muted">→ unchanged</span>` : ""}</td>
        <td>${escapeHtml(row.owner || "—")}</td>
        <td class="import-comment">${escapeHtml(row.comments || "")}</td>
        <td><select class="import-target" data-import-row="${index}">${importOptionsHtml(match.value)}</select></td>
      </tr>`;
  }).join("");

  body.innerHTML = `
    <div class="import-toolbar">
      <span class="muted">${escapeHtml(importState.fileName || "")}</span>
      ${tabs.length > 1 ? `
        <label class="import-map-field">${isDoc ? "Weeks" : "Tab"}
          <select id="importTab">
            <option value="*" ${importState.tab === "*" ? "selected" : ""}>${isDoc ? `All ${tabs.length} weeks (later weeks win)` : "All tabs (later tabs win)"}</option>
            ${tabs.map((tab) => `<option value="${escapeHtml(tab)}" ${importState.tab === tab ? "selected" : ""}>${escapeHtml(tab)}</option>`).join("")}
          </select>
        </label>` : ""}
      <button type="button" id="importRestart" class="ghost-button small-button">Choose another file</button>
    </div>
    ${isDoc ? docxMetaHtml() : `<div class="import-map">${IMPORT_FIELDS.map(fieldSelect).join("")}</div>`}
    ${ready ? `
      <p class="import-counts">
        <span class="import-badge is-ok">${counts.matched} matched</span>
        <span class="import-badge is-check">${counts.check} to check</span>
        <span class="import-badge is-skip">${counts.skipped} skipped</span>
        <span class="muted">— ${rows.length} rows. Change any “Apply to” before importing.</span>
      </p>
      <div class="import-table-wrap">
        <table class="import-table">
          <thead><tr><th></th><th>${isDoc ? "In the report" : "In the sheet"}</th><th>Status</th><th>Owner</th><th>Comments</th><th>Apply to</th></tr></thead>
          <tbody>${previewRows || `<tr><td colspan="6" class="muted">No rows with a task name under the header.</td></tr>`}</tbody>
        </table>
      </div>` : `<p class="muted">Choose which columns hold the <strong>Task</strong> and the <strong>Status</strong> to see the preview.</p>`}`;

  apply.hidden = false;
  apply.disabled = !ready || counts.matched + counts.check + importState.matches.filter((m) => m.value === "new").length === 0;

  body.querySelectorAll("[data-import-field]").forEach((select) => {
    select.addEventListener("change", () => {
      importState.mapping[select.dataset.importField] = select.value;
      prepareImportRows();
      renderImportStep();
    });
  });
  const tabSelect = body.querySelector("#importTab");
  if (tabSelect) tabSelect.addEventListener("change", () => {
    importState.tab = tabSelect.value;
    prepareImportRows();
    renderImportStep();
  });
  body.querySelector("#importRestart").addEventListener("click", () => {
    importState = { projectId: importState.projectId, workbook: null, tab: "", mapping: {}, rows: [], matches: [] };
    renderImportStep();
  });
  body.querySelectorAll(".import-target").forEach((select) => {
    select.addEventListener("change", () => {
      importState.matches[Number(select.dataset.importRow)] = { value: select.value, confidence: 1 };
      renderImportStep();
    });
  });
}

/* ---- applying ---- */

function applyImport() {
  const { projectId, rows, matches } = importState;
  const targets = importTargets(projectId);
  const byId = new Map(targets.map((target) => [target.task.id, target]));
  const touched = new Set();
  let added = 0;

  const update = (task, row) => {
    const status = mapImportStatus(row.statusText);
    /* Completed is final (the app's rule): a later week's "next" or "blocked" line that happens
       to mention a finished task does not reopen it, and a second "completed" keeps the date the
       work was first done. Applies to tasks completed in the app before the import too. */
    if (task.status === "completed") {
      if (status === "completed" && !task.date && row.date) task.date = row.date;
      touched.add(task.id);
      return;
    }
    if (status) {
      task.status = status;
      if (status === "completed") {
        if (row.date) task.date = row.date;
      } else {
        task.date = "";
      }
    }
    if (row.owner) task.owner = row.owner;
    if (row.comments) task.comments = row.comments;
    touched.add(task.id);
  };

  /* In sheet order, so a later row (or a later tab) wins over an earlier one. */
  rows.forEach((row, index) => {
    const value = matches[index].value;
    if (value === "skip") return;

    if (value === "new") {
      const weeks = projectWeeksSorted(projectId);
      const today = toInputDate(new Date());
      const week = [...weeks].reverse().find((item) => item.weekStart <= today) || weeks[0];
      if (!week) return;
      const task = templateTaskToUpdateTask({ title: row.task, scope: row.domain, owner: row.owner }, week.weekStart, null, "");
      week.tasks = week.tasks || [];
      week.tasks.push(task);
      update(task, row);
      added += 1;
      return;
    }

    const list = value.startsWith("title:")
      ? targets.filter((target) => target.words === value.slice(6))
      : value.startsWith("ids:")
        ? value.slice(4).split(",").map((id) => byId.get(id)).filter(Boolean)
        : [byId.get(value)].filter(Boolean);
    list.forEach((target) => update(target.task, row));
  });

  stampProjectActivity(projectId);
  saveState();
  closeImportDialog();
  renderAll();
  showAppSuccess(`Imported: ${touched.size - added} task(s) updated${added ? `, ${added} added` : ""}. Check the weekly reports, then share the report as usual.`);
}

function wireImportControls() {
  const open = document.getElementById("importSheetBtn");
  if (open) open.addEventListener("click", () => openImportDialog());
  const close = document.getElementById("importClose");
  if (close) close.addEventListener("click", () => closeImportDialog());
  const apply = document.getElementById("importApply");
  if (apply) apply.addEventListener("click", () => applyImport());
}

/* ---------- Re-apply template wording to existing projects ---------- */

/* Tasks are copied into a project when it is created, so later edits to the template do not
   reach them. This finds tasks that still look exactly as generated and refreshes their
   wording from the current template. A task anyone has started is never touched. */
let pendingTemplateSync = null;

function isUntouchedTask(task) {
  return (task.status || "not started") === "not started"
    && !String(task.owner || "").trim()
    && !String(task.date || "").trim()
    && !String(task.blocker || "").trim()
    && !String(task.comments || "").trim()
    && !(task.subtasks || []).length;
}

function titleTokens(text) {
  return new Set(String(text || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean));
}

/* Jaccard overlap — "Channel form shared" vs "Channel form" scores 0.67, while two
   unrelated tasks score near zero. */
function similarity(left, right) {
  const a = titleTokens(left);
  const b = titleTokens(right);
  if (!a.size || !b.size) return 0;

  let shared = 0;
  a.forEach((token) => { if (b.has(token)) shared += 1; });
  return shared / (a.size + b.size - shared);
}

function planTemplateSync() {
  const changes = [];

  state.updates.forEach((update) => {
    const template = state.weekTemplates.find((entry) => entry.week === update.templateWeek);
    if (!template) return;

    const project = state.projects.find((item) => item.id === update.projectId);
    const platforms = project ? project.platforms || [] : [];
    const candidates = templateTasksForProject(template.tasks, { platforms });
    const claimed = new Set();

    (update.tasks || []).forEach((task) => {
      if (!isUntouchedTask(task)) return;

      let best = null;
      let bestScore = 0;
      candidates.forEach((candidate, index) => {
        if (claimed.has(index)) return;
        const score = similarity(task.title, candidate.title);
        if (score > bestScore) { bestScore = score; best = { candidate, index }; }
      });

      if (!best || bestScore < 0.5) return;
      if (best.candidate.title === task.title && best.candidate.scope === task.phase) return;

      claimed.add(best.index);
      changes.push({
        taskId: task.id,
        updateId: update.id,
        projectName: update.projectName,
        week: update.templateWeek,
        from: { scope: task.phase, title: task.title },
        to: { scope: best.candidate.scope, title: best.candidate.title },
      });
    });
  });

  return changes;
}

function previewTemplateSync() {

  pendingTemplateSync = planTemplateSync();
  nodes.syncApply.disabled = !pendingTemplateSync.length;

  if (!pendingTemplateSync.length) {
    nodes.syncResult.hidden = true;
    nodes.syncNote.textContent = "Nothing to update — every untouched task already matches the template.";
    return;
  }

  nodes.syncList.value = pendingTemplateSync
    .map((change) => `${change.projectName} · W${change.week}\n   ${change.from.scope} | ${change.from.title}\n → ${change.to.scope} | ${change.to.title}`)
    .join("\n\n");
  nodes.syncResult.hidden = false;
  nodes.syncNote.textContent = `${pendingTemplateSync.length} task(s) would change. Nothing is saved until you press Apply.`;
}

function applyTemplateSync() {
  if (!pendingTemplateSync || !pendingTemplateSync.length) return;
  if (!confirm(`Update ${pendingTemplateSync.length} task(s) across your projects? Only untouched tasks change.`)) return;

  let applied = 0;
  pendingTemplateSync.forEach((change) => {
    const update = state.updates.find((item) => item.id === change.updateId);
    const task = update && (update.tasks || []).find((item) => item.id === change.taskId);
    if (!task || !isUntouchedTask(task)) return;

    task.phase = change.to.scope;
    task.title = change.to.title;
    applied += 1;
  });

  saveState();
  pendingTemplateSync = null;
  nodes.syncApply.disabled = true;
  nodes.syncResult.hidden = true;
  nodes.syncNote.textContent = "";
  renderAll();
  showAppSuccess(`Updated ${applied} task(s) from the template.`);
}

/* ---------- Backup / restore ---------- */

function renderStorageStats() {
  if (!nodes.settingsDataStats) return;

  nodes.settingsOrigin.textContent = location.origin || "this address";
  const bytes = new Blob([JSON.stringify(state)]).size;
  const weekTasks = state.weekTemplates.reduce((total, week) => total + week.tasks.length, 0);
  nodes.settingsDataStats.textContent =
    `Currently stored: ${state.projects.length} project(s), ${state.updates.length} weekly report(s), ` +
    `${state.weekTemplates.length} template week(s) / ${weekTasks} task(s) — about ${(bytes / 1024).toFixed(1)} KB.`;
}

/* Wipes projects and weekly reports. `keepTemplates` preserves the master week plan and your
   settings, which is what you almost always want after testing. Exposed as
   window.clearAllData() so it can be run from the browser console. */
function clearAllData({ keepTemplates = true, confirmFirst = true } = {}) {
  const summary = `${state.projects.length} project(s) and ${state.updates.length} weekly report(s)`;
  if (confirmFirst && !confirm(`Delete ${summary}? This cannot be undone — export a backup first if you need one.`)) {
    return false;
  }

  state.projects = [];
  state.updates = [];
  state.demoSeeded = true;

  if (!keepTemplates) {
    state.weekTemplates = [];
    state.weekTemplatesSeeded = false;
  }

  uiState.projectId = null;
  uiState.editingLastId = null;
  uiState.editingUpcomingId = null;

  saveState();
  openDashboard();
  showAppInfo(`Cleared ${summary}.${keepTemplates ? " Master template and settings kept." : " Master template reset from week-templates.json."}`);
  return true;
}

window.clearAllData = clearAllData;

function exportBackup() {
  const stamp = toInputDate(new Date());
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `weekly-report-backup-${stamp}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function importBackup(file) {
  const reader = new FileReader();

  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      if (!Array.isArray(parsed.projects) || !Array.isArray(parsed.updates)) {
        throw new Error("not a Weekly Report backup");
      }

      if (!confirm(`Replace everything currently in this browser with the backup (${parsed.projects.length} projects, ${parsed.updates.length} reports)? Your current data will be lost.`)) {
        return;
      }

      state = ensureDefaults(parsed);
      saveState();
      applyTheme(state.settings.theme);
      renderAll();
      showAppSuccess(`Backup restored: ${state.projects.length} projects, ${state.updates.length} weekly reports.`);
    } catch (error) {
      showAppError(`Could not import that file (${error.message}).`);
    }
  };

  reader.readAsText(file);
}

/* ---------- Per-project week management ---------- */

/* Removes a project and every weekly report belonging to it. There is no undo, so the
   confirmation spells out exactly what goes. */
function deleteProject(projectId) {
  const project = state.projects.find((item) => item.id === projectId);
  if (!project) return;
  if (!canDeleteProject(projectId)) {
    showAppInfo("Only the project's owner or the admin can delete it.");
    return;
  }

  const reports = state.updates.filter((item) => item.projectId === projectId);
  const taskCount = reports.reduce((total, update) => total + (update.tasks || []).length, 0);

  if (!confirm(`Delete “${project.name}” and its ${reports.length} weekly report(s) / ${taskCount} task(s)? This cannot be undone — export a backup first if you need one.`)) {
    return;
  }

  state.projects = state.projects.filter((item) => item.id !== projectId);
  state.updates = state.updates.filter((item) => item.projectId !== projectId);
  uiState.projectId = null;
  saveState();
  openDashboard();
  showAppInfo(`Deleted “${project.name}” and ${reports.length} weekly report(s).`);
}

function deleteUpdate(updateId) {
  const update = state.updates.find((item) => item.id === updateId);
  if (!update) return;

  const taskCount = (update.tasks || []).length;
  if (!confirm(`Delete the week of ${update.weekRange} and its ${taskCount} task(s)? This cannot be undone.`)) return;

  state.updates = state.updates.filter((item) => item.id !== updateId);
  saveState();
  renderAll();
}

/* Appends the next week after the project's latest one, pre-filled from the master plan
   when a template exists for that week number. */
function addWeekToProject(projectId) {
  const project = state.projects.find((item) => item.id === projectId);
  if (!project) return;

  const existing = state.updates
    .filter((item) => item.projectId === projectId)
    .sort((left, right) => left.weekStart.localeCompare(right.weekStart));

  const weekNumber = existing.length + 1;
  const weekStart = existing.length
    ? toInputDate(shiftDays(new Date(`${existing[existing.length - 1].weekStart}T00:00:00`), 7))
    : project.kickoffDate;

  const template = state.weekTemplates.find((entry) => entry.week === weekNumber);

  state.updates.push({
    id: newId(),
    projectId: project.id,
    projectName: project.name,
    weekStart,
    weekRange: formatWeekRange(weekStart),
    statusTag: "not started",
    fromTemplate: Boolean(template),
    templateWeek: weekNumber,
    templateLabel: template ? template.label : `Week ${weekNumber}`,
    tasks: template ? templateTasksToUpdateTasks(templateTasksForProject(template.tasks, project), weekStart, project.cycleWeeks, template.label) : [],
    createdAt: new Date().toISOString(),
  });

  saveState();
  renderAll();
}

/* A task with no platforms applies to every project; otherwise it is only generated when the
   project selected at least one of its platforms. Channel-specific work (Email setup, Push
   credentials, WebPush Audit...) is filtered the same way against the project's channels — but
   only once the project has chosen some, so an early draft still gets the full plan. */
function templateTasksForProject(tasks, project) {
  const platforms = project.platforms || [];
  const channels = project.channels || [];

  return tasks.filter((task) => {
    const wantedPlatforms = task.platforms || [];
    if (wantedPlatforms.length && !wantedPlatforms.some((name) => platforms.includes(name))) return false;

    const wantedChannels = task.channels || [];
    if (!channels.length || !wantedChannels.length) return true;
    return wantedChannels.some((name) => channels.includes(name));
  });
}

function templateTasksToUpdateTasks(tasks, weekStart, cycleWeeks, phase) {
  return tasks.map((task) => templateTaskToUpdateTask(task, weekStart,
    toInputDate(shiftDays(new Date(`${weekStart}T00:00:00`), resolveTaskOffset(task, cycleWeeks) % 7)), phase));
}

/* The master sheet gives a completion date, not a duration, so a task runs from the start of
   the week it is reported in to the day it is due. */
/* `phase` is the stage the work belongs to (Kickoff, Staging Deployment...) and `domain` is
   what it is done against (Website, Android...). A task whose scope just repeats its phase
   applies to the whole project, so its domain reads "All" rather than echoing the phase. */
function templateTaskToUpdateTask(task, weekStart, dueDate, phase) {
  const due = dueDate || taskDueDate(weekStart, templateDefaultDays());
  return {
    id: newId(),
    title: task.title,
    phase: phase || "",
    domain: (task.scope && task.scope === phase) ? "All" : (task.scope || ""),
    fixedWeek: task.fixedWeek || null,
    owner: task.owner || "",
    status: "not started",
    date: "",
    blocker: "",
    priority: task.priority || "medium",
    comments: "",
    days: daysBetweenInclusive(weekStart, due),
    startDate: weekStart || "",
    dueDate: due,
    subtasks: [],
  };
}

function daysBetweenInclusive(startValue, endValue) {
  if (!startValue || !endValue) return templateDefaultDays();
  const start = new Date(`${startValue}T00:00:00`);
  const end = new Date(`${endValue}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return templateDefaultDays();
  return Math.max(1, Math.round((end - start) / 86400000) + 1);
}

/* ---------- Timeline ---------- */

/* Whole-number weeks between two dates, so the plan spans the project rather than being a
   fixed count of 7-day steps hung off the kickoff date. */
function weeksBetween(startValue, endValue) {
  if (!startValue || !endValue) return 0;

  const start = new Date(`${startValue}T00:00:00`);
  const end = new Date(`${endValue}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return 0;

  return Math.max(1, Math.ceil((end - start) / (7 * 24 * 60 * 60 * 1000)));
}

/* Go-live is derived: kickoff + N whole weeks, landing on the last day of the final week. */
function computeGoLiveDate(kickoffValue, weeks) {
  if (!kickoffValue) return "";

  const kickoff = new Date(`${kickoffValue}T00:00:00`);
  if (Number.isNaN(kickoff.getTime())) return "";

  const count = Math.min(Math.max(Number(weeks) || DEFAULT_CYCLE_WEEKS, MIN_CYCLE_WEEKS), MAX_CYCLE_WEEKS);
  return toInputDate(shiftDays(kickoff, count * 7 - 1));
}

function syncGoLiveFromCycle() {
  const kickoff = fieldValue("npKickoffDate");
  const weeks = Number(fieldValue("npCycleWeeks")) || DEFAULT_CYCLE_WEEKS;
  const goLive = computeGoLiveDate(kickoff, weeks);

  field("npGoLiveDate").value = goLive;
  renderWizardSummary();
}

function syncCycleWeeksToDates() {
  const span = weeksBetween(fieldValue("npKickoffDate"), fieldValue("npGoLiveDate"));
  const templateWeeks = state.weekTemplates.length;

  if (!span) {
    nodes.npCycleHint.textContent = templateWeeks ? `Master plan has ${templateWeeks} weeks.` : "";
    return;
  }

  const weeks = Math.min(Math.max(span, MIN_CYCLE_WEEKS), MAX_CYCLE_WEEKS);
  field("npCycleWeeks").value = String(weeks);
  nodes.npCycleHint.textContent = span > templateWeeks
    ? `${span} weeks between your dates — the master plan covers ${templateWeeks}, later weeks start empty.`
    : (span < templateWeeks
      ? `${span} weeks between your dates — master plan weeks ${span + 1}–${templateWeeks} will not be created.`
      : `${span} weeks between your dates.`);
  renderWizardSummary();
}

/* Client team rows in the Basic Details form: name + email, removable, any number. */
function addProjectPocRow(poc = {}) {
  const list = document.getElementById("projPocList");
  if (!list) return;
  const row = document.createElement("div");
  row.className = "proj-poc-row";
  row.innerHTML = `
    <input type="text" data-key="name" placeholder="Name" aria-label="Client member name" />
    <input type="email" data-key="email" placeholder="Email (optional)" aria-label="Client member email" />
    <button type="button" class="row-remove">Remove</button>`;
  row.querySelector('[data-key="name"]').value = poc.name || "";
  row.querySelector('[data-key="email"]').value = poc.email || "";
  /* Anything else stored on the POC (from the creation wizard) rides along unchanged. */
  const { name, email, ...extra } = poc;
  if (Object.keys(extra).length) row.dataset.extra = JSON.stringify(extra);
  row.querySelector(".row-remove").addEventListener("click", () => row.remove());
  list.append(row);
  return row;
}

function fillProjectPocRows(project) {
  const list = document.getElementById("projPocList");
  if (!list) return;
  list.innerHTML = "";
  (project.clientPocs || []).forEach((poc) => addProjectPocRow(poc));
}

function readProjectPocRows() {
  return [...document.querySelectorAll("#projPocList .proj-poc-row")].map((row) => {
    const original = row.dataset.extra ? JSON.parse(row.dataset.extra) : {};
    return {
      ...original,
      name: row.querySelector('[data-key="name"]').value.trim(),
      email: row.querySelector('[data-key="email"]').value.trim(),
    };
  }).filter((poc) => poc.name);
}

function toggleProjectDetails(editing) {
  /* Filled when the form opens, not on every render, so a background refresh cannot wipe
     rows someone is in the middle of typing. */
  if (editing) fillProjectPocRows(state.projects.find((item) => item.id === uiState.projectId) || {});
  nodes.projDetailsForm.hidden = !editing;
  /* One or the other, never the same fields twice in one card. */
  nodes.projectDetailsFields.hidden = editing;
  nodes.projEditToggle.textContent = editing ? "Editing…" : "Edit";
  nodes.projEditToggle.disabled = editing;
  if (!editing) renderProjectTimeline(state.projects.find((item) => item.id === uiState.projectId));
}

/* Saves the whole details block. Changing the cycle length re-dates every weekly report for
   the project, so the plan stays consistent with the timeline. The kickoff is the call date and
   re-dates nothing. */
function saveProjectDetails(event) {
  event.preventDefault();

  const project = state.projects.find((item) => item.id === uiState.projectId);
  if (!project) return;

  const name = nodes.projName.value.trim();
  if (!name) {
    showAppError("A project needs a name.");
    return;
  }

  const kickoff = nodes.projKickoff.value;
  const weeks = Number(nodes.projCycleWeeks.value) || DEFAULT_CYCLE_WEEKS;
  /* Only a cycle-length change re-dates anything now. The kickoff is the call date: correcting
     it must not drag the weekly plan back to it, which is the whole point of letting the two
     differ. Week dates are moved by the week editor, which cascades. */
  const datesChanged = weeks !== project.cycleWeeks;

  project.name = name;
  project.csm = nodes.projCsm.value.trim();
  project.onboardingManager = nodes.projOnboardingManager.value.trim();
  project.salesOwner = nodes.projSalesOwner.value.trim();
  project.techTeam = nodes.projTechTeam.value;
  project.vendorName = project.techTeam === "outsourced" ? nodes.projVendorName.value.trim() : "";
  project.notes = nodes.projNotes.value.trim();
  /* Client team: edited, added and removed here. Task owners already set keep their names. */
  project.clientPocs = readProjectPocRows();
  project.kickoffDate = kickoff;
  project.cycleWeeks = weeks;
  const updates = state.updates
    .filter((item) => item.projectId === project.id)
    .sort((left, right) => left.weekStart.localeCompare(right.weekStart));

  const anchor = projectAnchorDate(project);
  if (datesChanged && anchor && updates.length) {
    /* Re-dated from where the weeks already start, not from the kickoff. */
    updates.forEach((update, index) => {
      update.weekStart = toInputDate(shiftDays(new Date(`${anchor}T00:00:00`), index * 7));
      update.weekRange = formatWeekRange(update.weekStart);
    });
  }

  state.updates.forEach((update) => {
    if (update.projectId === project.id) update.projectName = project.name;
  });

  /* Re-dating the weeks moves every task with them, then go-live follows the task ends. */
  if (datesChanged && anchor) {
    state.updates.filter((item) => item.projectId === project.id).forEach((update) => {
      (update.tasks || []).forEach((task) => {
        task.startDate = update.weekStart;
        task.dueDate = taskDueDate(update.weekStart, task.days || templateDefaultDays());
      });
    });
  }

  refileTasksIntoWeeks(project.id);
  project.updatedAt = new Date().toISOString();
  refreshProjectGoLive(project.id);
  saveState();
  toggleProjectDetails(false);
  renderAll();
  showAppSuccess(datesChanged && updates.length
    ? `Details saved. ${updates.length} week(s) re-dated from ${formatSummaryDate(anchor)}.`
    : "Project details saved.");
}

function renderProjectTimeline(project) {
  if (!project || !nodes.projName) return;

  nodes.projCycleWeeks.innerHTML = "";
  for (let weeks = MIN_CYCLE_WEEKS; weeks <= MAX_CYCLE_WEEKS; weeks += 1) {
    const option = document.createElement("option");
    option.value = String(weeks);
    option.textContent = `${weeks} weeks`;
    nodes.projCycleWeeks.append(option);
  }

  nodes.projName.value = project.name || "";
  nodes.projCsm.value = project.csm || "";
  nodes.projOnboardingManager.value = project.onboardingManager || "";
  nodes.projSalesOwner.value = project.salesOwner || "";
  nodes.projKickoff.value = project.kickoffDate || "";
  nodes.projCycleWeeks.value = String(project.cycleWeeks || DEFAULT_CYCLE_WEEKS);
  nodes.projGoLive.value = project.goLiveDate || computeGoLiveDate(projectAnchorDate(project), project.cycleWeeks);
  nodes.projTechTeam.value = project.techTeam || "in-house";
  nodes.projVendorField.hidden = nodes.projTechTeam.value !== "outsourced";
  nodes.projVendorName.value = project.vendorName || "";
  nodes.projNotes.value = project.notes || "";

  const updates = state.updates.filter((item) => item.projectId === project.id);
  nodes.projTimelineNote.textContent = updates.length
    ? `${updates.length} week(s) generated · go-live ${project.goLiveDate ? formatSummaryDate(project.goLiveDate) : "not set"}.`
    : "No weekly reports yet.";
}

/* ---------- Keeping tasks in the right week ---------- */

/* A task belongs to the week its planned start falls in. Change that date past the end of
   its week and the task moves to the week that now contains it, so the weekly report always
   shows what is actually starting then. Only existing weeks are used — nothing is invented. */
function weekContaining(updates, dateValue) {
  if (!dateValue) return null;

  return updates.find((update) => {
    const end = toInputDate(shiftDays(new Date(`${update.weekStart}T00:00:00`), 6));
    return update.weekStart <= dateValue && dateValue <= end;
  }) || null;
}

function refileTasksIntoWeeks(projectId) {
  const updates = state.updates
    .filter((item) => item.projectId === projectId)
    .sort((left, right) => left.weekStart.localeCompare(right.weekStart));

  if (updates.length < 2) return 0;

  const moves = [];

  updates.forEach((update) => {
    (update.tasks || []).forEach((task) => {
      if (!task.startDate) return;

      if (Number(task.fixedWeek)) return;
      const target = weekContaining(updates, task.startDate);
      if (target && target.id !== update.id) {
        moves.push({ task, from: update, to: target });
      }
    });
  });

  moves.forEach(({ task, from, to }) => {
    from.tasks = from.tasks.filter((item) => item.id !== task.id);
    /* Re-dated into another week: it joins the END of that week's list, so the order the week
       already had is left exactly as it was. */
    to.tasks.push(task);
  });

  return moves.length;
}

/* ---------- Task durations ---------- */

/* The cycle length the master sheet is written around; used when a task has no offset for
   the project's own cycle and one has to be scaled from the nearest plan. */
function templateBaseCycle() {
  return PlanEngine.baseCycle(templateMeta);
}

function templateDefaultDays() {
  const value = Number(templateMeta.defaultTaskDays);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_TASK_DAYS;
}

/* Durations now come from the master sheet's completion offsets (see resolveTaskOffset), so
   a task added by hand in the report editor is the only thing that still needs a default. */
function resolveTaskDays(task, cycleWeeks) {
  const offset = resolveTaskOffset(task, cycleWeeks);
  return offset ? Math.max(1, (offset % 7) + 1) : templateDefaultDays();
}

/* Parallel within a week: every task starts on its own week's Monday. A task longer than a
   week simply runs past it — the cycle is a plan, not a ceiling. */
function taskDueDate(startValue, days) {
  if (!startValue) return "";
  const start = new Date(`${startValue}T00:00:00`);
  if (Number.isNaN(start.getTime())) return "";
  return toInputDate(shiftDays(start, Math.max(1, Number(days) || 1) - 1));
}

/* When the project's weeks actually begin. `kickoffDate` is the day of the kickoff *call* and
   is reported as such; it seeds week 1 at creation, but the two are allowed to diverge after a
   week has been re-dated — a call on the 22nd and delivery starting on the 26th is an ordinary
   thing to want to record. Everything that schedules reads this instead. */
function projectAnchorDate(project) {
  const first = projectWeeksSorted(project.id)[0];
  return (first && first.weekStart) || project.kickoffDate || "";
}

/* Go-live is whichever is later: the end of the nominal cycle, or the last task to finish. */
function computeProjectGoLive(project, updates) {
  const nominal = computeGoLiveDate(projectAnchorDate(project), project.cycleWeeks);
  const ends = (updates || [])
    .flatMap((update) => update.tasks || [])
    .map((task) => task.dueDate)
    .filter(Boolean);

  if (!ends.length) return nominal;

  const latest = ends.sort()[ends.length - 1];
  return nominal && nominal > latest ? nominal : latest;
}

function refreshProjectGoLive(projectId) {
  const project = state.projects.find((item) => item.id === projectId);
  if (!project) return;

  project.goLiveDate = computeProjectGoLive(
    project,
    state.updates.filter((update) => update.projectId === projectId),
  );
}

/* ---------- Week-wise plan generation ---------- */

/* Turns the master template into real, fully editable weekly update records — one per week
   of the project's cycle. They behave exactly like hand-made reports, so tasks can be
   added, edited or removed per project from the Create Report screen afterwards. */
/* ---------- Fitting the master plan to the project's cycle ---------- */

/* The scheduling rules live in plan-engine.js so the app and the tooling in tools/ cannot
   disagree about when a task is due. See that file for how offsets and interpolation work. */
function templateCyclesWithData() {
  return PlanEngine.cyclesWithData(templateMeta);
}

function resolveTaskOffset(task, cycleWeeks) {
  return PlanEngine.resolveTaskOffset(task, cycleWeeks, templateMeta);
}

function generateWeeklyPlan(project) {
  const weeks = Math.min(Math.max(Number(project.cycleWeeks) || DEFAULT_CYCLE_WEEKS, MIN_CYCLE_WEEKS), MAX_CYCLE_WEEKS);
  /* Week 1 starts on the kickoff date itself, not on the Monday of the calendar week it falls
     in: a project beginning on a Wednesday runs Wed-Tue, and every later week follows from
     there. `lead` — how far into week 1 the kickoff sits — is therefore always 0. */
  const firstStart = project.kickoffDate || toInputDate(new Date());
  const base = new Date(`${firstStart}T00:00:00`);
  const lead = 0;
  const plan = Array.from({ length: weeks }, () => ({ labels: [], stageWeeks: [], tasks: [] }));

  [...state.weekTemplates].sort((left, right) => left.week - right.week).forEach((stage) => {
    templateTasksForProject(stage.tasks || [], project).forEach((task) => {
      const offset = resolveTaskOffset(task, weeks);
      const slot = plan[PlanEngine.placementFor(task, weeks, lead, templateMeta)];
      if (!slot.labels.includes(stage.label)) slot.labels.push(stage.label);
      if (!slot.stageWeeks.includes(stage.week)) slot.stageWeeks.push(stage.week);
      /* `base` is the kickoff, now that week 1 starts there, so a task's planned date is still
         kickoff + its offset from the master plan. */
      slot.tasks.push({ task, phase: stage.label, dueDate: toInputDate(shiftDays(base, offset)) });
    });
  });

  plan.forEach((slot, index) => {
    const weekStart = toInputDate(shiftDays(base, index * 7));
    state.updates.push({
      id: newId(),
      projectId: project.id,
      projectName: project.name,
      weekStart,
      weekRange: formatWeekRange(weekStart),
      statusTag: "not started",
      fromTemplate: true,
      templateWeek: slot.stageWeeks[0] || index + 1,
      templateLabel: slot.labels.join(" + ") || `Week ${index + 1}`,
      tasks: slot.tasks.map(({ task, phase, dueDate }) => templateTaskToUpdateTask(task, weekStart, dueDate, phase)),
      createdAt: new Date().toISOString(),
    });
  });

  return plan.length;
}

/* ---------- Create Report (task editor) ---------- */

function populateProjectPicker(selectEl, selectedId) {
  const ongoing = state.projects.filter((p) => p.status === "current");
  const closed = state.projects.filter((p) => p.status === "closed");
  const buildOptions = (list) => list.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join("");

  selectEl.innerHTML = `<option value="">Select a project…</option>` +
    (ongoing.length ? `<optgroup label="Ongoing">${buildOptions(ongoing)}</optgroup>` : "") +
    (closed.length ? `<optgroup label="Completed">${buildOptions(closed)}</optgroup>` : "");
  selectEl.value = selectedId || "";
}

function mondayOfThisWeek() {
  const today = new Date();
  const day = today.getDay();
  const diff = today.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(today);
  monday.setDate(diff);
  return toInputDate(monday);
}

/* Opening without `editing` shows the index of existing reports; the editor only appears
   once you pick one to edit or start a new one. */
/* Add the week after the project's last one, then open it for editing. */
function addWeeklyReport(projectId) {
  const project = state.projects.find((item) => item.id === projectId);
  if (!project) {
    showAppInfo("Pick a project first, then add a report to it.");
    return;
  }

  const existing = state.updates
    .filter((item) => item.projectId === project.id)
    .sort((left, right) => left.weekStart.localeCompare(right.weekStart));
  const last = existing[existing.length - 1];
  const weekStart = last
    ? toInputDate(shiftDays(new Date(`${last.weekStart}T00:00:00`), 7))
    : project.kickoffDate;

  const update = {
    id: newId(), projectId: project.id, projectName: project.name, weekStart,
    weekRange: formatWeekRange(weekStart), statusTag: "not started",
    fromTemplate: false, templateWeek: existing.length + 1, templateLabel: "",
    tasks: [], createdAt: new Date().toISOString(),
  };
  state.updates.push(update);
  saveState();

  uiState.openReportRows.clear();
  uiState.openReportRows.add(update.id);
  openCreateReport(project.id, null, { editing: false });
  setReportRowsOpenState();
}

function openCreateReport(projectId, focusUpdateId, { editing = Boolean(focusUpdateId) } = {}) {
  uiState.returnScreen = uiState.screen === "create-report" ? uiState.returnScreen : uiState.screen;
  uiState.screen = "create-report";
  /* Reached from a project rather than the sidebar, so the sidebar reads the same as it does
     on the project page itself instead of highlighting nothing. */
  uiState.activeNav = "dashboard";
  uiState.projectId = projectId || null;

  nodes.createReportTitle.textContent = "Project Reports";
  populateProjectPicker(nodes.reportsIndexProject, projectId);

  /* Rows kept visible after being ticked off are a within-visit courtesy, not stored state. */
  uiState.keepCarried.clear();

  /* Before the list is drawn, not during: renderAll() calls back into the index, and writing
     state from inside a render would re-enter it. */
  realignAllProjects();
  announceCarriedForward(carryForwardOverdueTasks());
  renderReportsIndex(projectId || "");
  renderAll();
  nodes.createReportScreen.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* ---------- Reports index (existing reports for a project) ---------- */

/* renderReportsIndex was missing from renderAll, so changing a week anywhere else left the
   accordion showing stale counts until the screen was reopened. It rebuilds the list, which
   would blow away a field being typed in, so it stands down while the editor has focus —
   field edits keep their own lighter refresh (refreshReportRowSummary). */
function refreshReportsIndex() {
  if (!nodes.reportsIndexList || uiState.screen !== "create-report") return;
  if (nodes.reportsIndexList.contains(document.activeElement)) return;
  renderReportsIndex(nodes.reportsIndexProject.value || "");
}

function renderReportsIndex(projectId) {
  if (!nodes.reportsIndexList) return;

  if (!projectId) {
    nodes.reportsIndexList.innerHTML = `<p class="muted">Pick a project to see its weekly reports.</p>`;
    return;
  }

  /* Built once for the whole list: every row's owner dropdown offers the same project-scoped
     people, so switching projects rebuilds the list and with it the options. */
  const owners = projectOwnerOptions(projectId);

  /* Which week contains today, so the list says where the project actually is. Compared as
     ISO strings: parsing "YYYY-MM-DD" with `new Date` reads it as UTC while `new Date()` is
     local, which puts the boundary a day out for anyone behind UTC. */
  const today = toInputDate(new Date());

  const updates = state.updates
    .filter((update) => update.projectId === projectId)
    .sort((left, right) => left.weekStart.localeCompare(right.weekStart));

  if (!updates.length) {
    nodes.reportsIndexList.innerHTML = `<p class="muted">No reports for this project yet. Use “+ New report” to add one.</p>`;
    return;
  }

  nodes.reportsIndexList.innerHTML = updates.map((update, index) => {
    const tasks = update.tasks || [];
    const done = tasks.filter((task) => task.status === "completed").length;
    const open = uiState.openReportRows.has(update.id);
    const isCurrentWeek = isDateInUpdateWeek(today, update);
    const carried = carriedCountFor(updates, index, uiState.keepCarried);

    return `
      <article class="report-row${isCurrentWeek ? " is-current-week" : ""}"${isCurrentWeek ? ' aria-current="date"' : ""}>
        <div class="report-row-week">
          <button type="button" class="report-row-toggle${open ? " is-open" : ""}" data-toggle-report="${update.id}"
            aria-expanded="${open ? "true" : "false"}" aria-controls="report-tasks-${update.id}"
            title="${open ? "Hide" : "Show"} this week's tasks">&#9656;</button>
          <span class="template-week-badge">Week ${index + 1}</span>
          ${isCurrentWeek ? `<span class="current-week-flag">This week</span>` : ""}
          <div>
            <div class="report-row-range">${escapeHtml(update.weekRange)}</div>
            <div class="meta">${reportRowSummary(update, tasks, carried)}</div>
          </div>
        </div>
        <div class="report-row-actions">
          <span class="status-badge ${statusClass(update.statusTag)}">${escapeHtml(update.statusTag)}</span>
          <button type="button" class="ghost-button small-button" data-edit-report="${update.id}">Edit</button>
          <button type="button" class="row-remove" data-delete-report="${update.id}">Delete</button>
        </div>
        <div class="report-row-tasks" id="report-tasks-${update.id}"${open ? "" : " hidden"}>
          ${renderReportRowTasks(update, updates, index, owners)}
        </div>
      </article>
    `;
  }).join("");

}

/* A read-only peek at the week's work, so the list can be scanned without opening each
   report for editing. */
function setReportRowsOpenState() {
  nodes.reportsIndexList.querySelectorAll("[data-toggle-report]").forEach((button) => {
    const open = uiState.openReportRows.has(button.dataset.toggleReport);
    const panel = document.getElementById(`report-tasks-${button.dataset.toggleReport}`);
    if (panel) panel.hidden = !open;
    button.classList.toggle("is-open", open);
    button.setAttribute("aria-expanded", open ? "true" : "false");
    button.title = `${open ? "Hide" : "Show"} this week's tasks`;
  });
}

function statusSelect(attr, value) {
  return `<select data-${attr}="status">${SUBTASK_STATUSES
    .map((status) => `<option value="${status}"${status === value ? " selected" : ""}>${capitalize(status)}</option>`)
    .join("")}</select>`;
}

/* The expanded week is where a week is edited: there is no separate form below the list, so
   the tasks are never shown twice. Every field writes straight to state on change. */
function applyWeekStructureChange(button) {
  const editor = button.closest(".week-editor");
  const update = state.updates.find((item) => item.id === editor.dataset.update);
  if (!update) return;
  update.tasks = update.tasks || [];

  /* A carried row is displayed here but owned by an earlier week, so removing a task or adding
     a sub-task has to act on the week that holds it — not on the week being edited. */
  const owner = rowOwnerWeek(button) || update;
  owner.tasks = owner.tasks || [];
  const taskId = button.dataset.addSubtask || button.dataset.removeTask || button.dataset.task;
  const task = owner.tasks.find((item) => item.id === taskId);

  if (button.dataset.addTask) {
    update.tasks.push({
      id: newId(), title: "", phase: "", domain: "", owner: "", status: "not started", date: "",
      blocker: "", priority: "medium", comments: "",
      days: templateDefaultDays(), startDate: update.weekStart || "",
      dueDate: taskDueDate(update.weekStart, templateDefaultDays()), subtasks: [],
    });
  } else if (button.dataset.removeTask && task) {
    owner.tasks = owner.tasks.filter((item) => item.id !== task.id);
  } else if (button.dataset.addSubtask && task) {
    task.subtasks = task.subtasks || [];
    task.subtasks.push({ id: newId(), title: "", owner: task.owner || "", status: "not started", date: "", blocker: "", priority: "medium", comments: "" });
  } else if (button.dataset.removeSubtask && task) {
    task.subtasks = (task.subtasks || []).filter((item) => item.id !== button.dataset.removeSubtask);
  }

  stampProjectActivity(update.projectId);

  saveState();
  renderReportsIndex(nodes.reportsIndexProject.value);
  setReportRowsOpenState();
}

/* The whole week is edited here: its status and start date, the work still open from earlier
   weeks, and its own tasks. Everything writes as it is typed — there is no draft, which is what
   lets several weeks be open at once without two of them disagreeing about the same task. */
function renderReportRowTasks(update, weeks, index, owners) {
  const tasks = update.tasks || [];
  const carried = carriedTasksFor(weeks || [update], index || 0, uiState.keepCarried);
  const moveTargets = (weeks || []).map((week, position) => ({ week, position }))
    .filter((entry) => entry.week.id !== update.id);

  const ownerChoices = owners || projectOwnerOptions(update.projectId);
  const carriedRows = carried
    .map(({ task, from, weekId }) => weekTaskRows(task, moveTargets, index, weekId, `⬅ Carried from Week ${from}`, ownerChoices))
    .join("");
  /* A task that arrived here from an earlier week keeps saying so, rather than looking as though
     it had always been this week's work — whether it was copied forward by its status or moved
     here by hand. */
  const ownRows = tasks.map((task) => weekTaskRows(task, moveTargets, index, update.id,
    taskSourceLabel(task, weeks), ownerChoices)).join("");
  const anyRows = carried.length || tasks.length;

  return `
    <div class="week-editor" data-update="${update.id}">
      <div class="week-editor-head">
        <label>Week status
          <select data-week-field="statusTag">${WEEK_STATUSES
            .map((status) => `<option value="${status}"${status === update.statusTag ? " selected" : ""}>${capitalize(status)}</option>`)
            .join("")}</select>
        </label>
        <label>Week starting
          <input type="date" data-week-field="weekStart" value="${escapeHtml(update.weekStart || "")}" />
        </label>
        ${carried.length ? `<span class="carried-indicator" title="Work from earlier weeks that is past its week and still open">${carried.length} carried</span>` : ""}
        <button type="button" class="btn-save" data-week-saved="${update.id}" disabled
          title="This editor saves as you type — there is nothing waiting to be saved.">Saved</button>
        <button type="button" class="secondary-button small-button" data-add-task="${update.id}">+ Add task</button>
      </div>
      ${anyRows ? `
        <div class="week-editor-scroll">
          <table class="report-row-task-table">
            <thead><tr><th>Phase</th><th>Domain</th><th>Task</th><th>Owner</th><th>Completed On</th><th>Status</th><th>Comments</th><th></th></tr></thead>
            <tbody>${carriedRows}${ownRows}</tbody>
          </table>
        </div>` : `<p class="muted">No tasks due this week. Use “+ Add task” to add one.</p>`}
      <div class="week-editor-foot">
        <button type="button" class="primary-button small-button" data-week-save="${update.id}"
          title="This week is already saved — every field writes as you type. Use this to confirm.">💾 Save Changes</button>
      </div>
    </div>
  `;
}

function taskSourceLabel(task, weeks) {
  if (task.copiedFromTaskId && task.copiedFrom) {
    return `⬅ Copied from ${weekLabelForStart(weeks, task.copiedFrom)}`;
  }
  if (task.carriedFrom) return `⬅ Carried from ${weekLabelForStart(weeks, task.carriedFrom)}`;
  return "";
}

function weekLabelForStart(weeks, weekStart) {
  const position = (weeks || []).findIndex((week) => week.weekStart === weekStart);
  return position >= 0 ? `Week ${position + 1}` : formatWeekRange(weekStart);
}

/* A task and its sub-tasks. `ownerWeekId` is the week the task belongs to, which for a carried
   row is an earlier week than the one being edited — edits follow the task, not the row. */
function weekTaskRows(task, moveTargets, here, ownerWeekId, source, owners) {
  const pinned = Number(task.fixedWeek) > 0;
  const pending = task.status === "pending";
  const classes = ["week-task-row"];
  /* A copied row is a continuation of earlier work, like a carried one, and reads the same way:
     two badge colours for "this is late" and "this was forwarded" would be a distinction the
     reader cannot act on. */
  if (source) classes.push("is-carried");
  /* Struck through from the renderer too, not only from the click that completed it, so it
     survives the rebuild that a status change now triggers. */
  if (source && task.status === "completed") classes.push("is-resolved");
  if (pinned) classes.push("is-pinned");
  if (pending) classes.push("is-pending");

  return `
    <tr class="${classes.join(" ")}" data-task="${task.id}" data-owner-week="${ownerWeekId}">
      <td><input type="text" data-task-field="phase" value="${escapeHtml(task.phase || "")}" placeholder="Phase" /></td>
      <td><input type="text" data-task-field="domain" value="${escapeHtml(task.domain || "")}" placeholder="Domain" /></td>
      <td>
        <input type="text" data-task-field="title" value="${escapeHtml(task.title || "")}" placeholder="Task" />
        ${pinned ? `<span class="week-task-lock" title="Fixed to week ${task.fixedWeek} — foundational work the rest of the plan depends on.">🔒 week ${task.fixedWeek}</span>` : ""}
        ${source ? `<span class="week-task-source">${escapeHtml(source)}</span>` : ""}
      </td>
      <td>${ownerSelect("task-field", task.owner, owners)}</td>
      <td><input type="date" data-task-field="date" value="${escapeHtml(task.date || "")}" title="The date the work actually finished — this is what the generated report prints" /></td>
      <td>${statusSelect("task-field", task.status)}</td>
      <td><input type="text" data-task-field="comments" value="${escapeHtml(task.comments || "")}" placeholder="Comments" /></td>
      <td class="week-task-actions">
        ${weekMoveSelect(task, moveTargets, here, pinned)}
        <button type="button" class="link-button" data-add-subtask="${task.id}" title="Add a sub-task">+ Sub</button>
        <button type="button" class="row-remove" data-remove-task="${task.id}" title="Remove this task">&times;</button>
      </td>
    </tr>
    ${(task.subtasks || []).map((sub) => `
      <tr class="week-subtask-row" data-task="${task.id}" data-owner-week="${ownerWeekId}" data-subtask="${sub.id}">
        <td></td>
        <td></td>
        <td class="week-subtask-title"><span aria-hidden="true">&#8627;</span><input type="text" data-subtask-field="title" value="${escapeHtml(sub.title || "")}" placeholder="Sub-task" /></td>
        <td>${ownerSelect("subtask-field", sub.owner, owners)}</td>
        <td><input type="date" data-subtask-field="date" value="${escapeHtml(sub.date || "")}" title="The date this sub-task finished" /></td>
        <td>${statusSelect("subtask-field", sub.status)}</td>
        <td><input type="text" data-subtask-field="comments" value="${escapeHtml(sub.comments || "")}" placeholder="Comments" /></td>
        <td class="week-task-actions">
          <button type="button" class="row-remove" data-remove-subtask="${sub.id}" data-task="${task.id}" title="Remove this sub-task">&times;</button>
        </td>
      </tr>`).join("")}
  `;
}

/* Move a task to any other week, nearest ahead first — a week further on is the usual
   destination, so it should not be reached past every earlier week. Pinned work cannot move,
   and pending work has just been deliberately placed where it is. */
function weekMoveSelect(task, moveTargets, here, pinned) {
  /* Only pinned work is barred. Pending used to be too, because Pending *moved* the task into
     the week being triaged and moving it again made no sense; now it copies the work forward
     instead, so this instance is an ordinary task that may be moved like any other. */
  const reason = pinned
    ? `Fixed to week ${task.fixedWeek} — foundational work the rest of the plan depends on.`
    : "";
  if (reason || !moveTargets.length) {
    return `<select class="week-task-move" disabled title="${escapeHtml(reason || "There is no other week to move this to.")}"><option>Move…</option></select>`;
  }

  const distance = ({ position }) => (position > here ? position - here : 1000 + (here - position));
  const ordered = [...moveTargets].sort((left, right) => distance(left) - distance(right));
  return `
    <select class="week-task-move" data-week-move="${task.id}" title="Move this task to another week">
      <option value="">Move…</option>
      ${ordered.map(({ week, position }) => `
        <option value="${week.id}">Week ${position + 1} · ${escapeHtml(week.weekRange)}</option>`).join("")}
    </select>`;
}

/* Editing in place: find what the field belongs to, write it, save. The row summary is
   refreshed by hand rather than re-rendering the list, which would blur the field mid-edit. */
function handleReportsIndexInput(event) {
  const field = event.target;
  const editor = field.closest(".week-editor");
  if (!editor) return;

  const update = state.updates.find((item) => item.id === editor.dataset.update);
  if (!update) return;

  const weekField = field.dataset.weekField;
  if (weekField === "weekStart") {
    /* Only on `change`. A date input fires `input` as each segment is typed, and rebuilding the
       list on a half-entered date would both blur the field and shift the weeks twice. */
    if (event.type !== "change") return;

    const next = field.value;
    if (!next) {
      /* Cleared or mid-edit: put the stored date back rather than writing an empty week. */
      field.value = update.weekStart;
      return;
    }

    const delta = Math.round(
      (Date.parse(`${next}T00:00:00`) - Date.parse(`${update.weekStart}T00:00:00`)) / 86400000,
    );
    if (!Number.isFinite(delta) || delta === 0) return;

    const moved = shiftWeeksFrom(update, delta);
    saveState();
    stampProjectActivity(update.projectId);
    renderReportsIndex(nodes.reportsIndexProject.value);
    setReportRowsOpenState();
    showAppSuccess(`All weeks updated (${delta > 0 ? "+" : "−"}${Math.abs(delta)} day${Math.abs(delta) === 1 ? "" : "s"}) — ${moved} week${moved === 1 ? "" : "s"} moved.`);
    return;
  }

  if (weekField) {
    update[weekField] = field.value;
    /* Week marked Completed → its open tasks are completed too, dated the day it was marked
       (Dec 2026, asked for). Tasks already completed keep their own date. Confirmed first,
       since it rewrites many rows at once; Cancel still sets the week's status. */
    /* `change` only: a select fires `input` and `change` for one pick, which would ask twice. */
    if (weekField === "statusTag" && field.value === "completed" && event.type === "change") {
      const open = (update.tasks || []).filter((task) => task.status !== "completed");
      if (open.length && confirm(`Mark all ${open.length} open task${open.length === 1 ? "" : "s"} in this week as completed, with Completed On today?`)) {
        const today = toInputDate(new Date());
        open.forEach((task) => {
          task.status = "completed";
          if (!task.date) task.date = today;
          (task.subtasks || []).forEach((sub) => {
            if (sub.status === "completed") return;
            sub.status = "completed";
            if (!sub.date) sub.date = today;
          });
          uiState.keepCarried.delete(task.id);
          removeLaterCopies(task, update.projectId);
        });
        saveState();
        stampProjectActivity(update.projectId);
        renderReportsIndex(nodes.reportsIndexProject.value);
        setReportRowsOpenState();
        showAppSuccess(`${open.length} task${open.length === 1 ? "" : "s"} marked completed.`);
        return;
      }
    }
    saveState();
    refreshReportRowSummary(update);
    flashInlineSaved(update);
    return;
  }

  /* Moving a task is a change of which week owns it, so the list is rebuilt afterwards rather
     than patched — the row has to leave this table and appear under another week. */
  if (field.dataset.weekMove) {
    moveTaskToWeek(field.dataset.weekMove, field.value, update);
    return;
  }

  const row = field.closest("[data-task]");
  if (!row) return;
  const owner = rowOwnerWeek(field) || update;
  const task = (owner.tasks || []).find((item) => item.id === row.dataset.task);
  if (!task) return;

  if (field.dataset.taskField) {
    task[field.dataset.taskField] = field.value;
    if (field.dataset.taskField === "dueDate") task.days = daysBetweenInclusive(task.startDate, field.value);
    /* Marking work done fills in when, so the report's "Completed On" column is not left
       blank by someone who only flipped the status. */
    if (field.dataset.taskField === "status" && field.value === "completed" && !task.date) {
      task.date = toInputDate(new Date());
      const cell = row.querySelector('[data-task-field="date"]');
      if (cell) cell.value = task.date;
    }
    if (field.dataset.taskField === "status") {
      /* A carried task ticked off here stays listed, struck through, instead of vanishing from
         under the pointer — remembered across the rebuild below. */
      if (field.value === "completed" && row.classList.contains("is-carried")) {
        uiState.keepCarried.add(task.id);
      } else {
        uiState.keepCarried.delete(task.id);
      }

      /* Marking work pending or in progress says it runs past this week, so it is copied into
         the next one. This replaced Pending's earlier behaviour of *moving* a carried task into
         the week being triaged: one status cannot both move a task and copy it. */
      if (FORWARDING_STATUSES.includes(field.value)) forwardTaskToNextWeek(task, update);
      /* Rule: a completed task cannot be in a later week. Copies already forwarded are removed
         (their comments kept on this task), instead of being carried on week after week. */
      if (field.value === "completed") removeLaterCopies(task, update.projectId);

      /* Then rebuild the whole list. Whether a task counts as carried is read off its status,
         and every *later* week shows it — so patching only this week's summary left finished
         work still listed as outstanding in each week after it, with the stale rows even
         showing the status it had before. A status change is a select, not typing, so a
         rebuild cannot interrupt anyone mid-keystroke. */
      saveState();
      stampProjectActivity(update.projectId);
      renderReportsIndex(nodes.reportsIndexProject.value);
      setReportRowsOpenState();
      return;
    }
  } else if (field.dataset.subtaskField) {
    const sub = (task.subtasks || []).find((item) => item.id === row.dataset.subtask);
    if (!sub) return;
    sub[field.dataset.subtaskField] = field.value;
  }

  saveState();
  stampProjectActivity(update.projectId);
  refreshReportRowSummary(update);
  /* Completing carried work changes the carried count on every later week, not just this one. */
  if (owner.id !== update.id) refreshReportRowSummary(owner);
  flashInlineSaved(update);
}

/* Moving a week's start date moves every week after it by the same number of days, so the cycle
   stays a run of consecutive weeks instead of developing a gap or an overlap. Each task travels
   with its week — `startDate` and `dueDate` shift by the same delta, which is what keeps a task
   inside the week it belongs to.

   Status, owner, comments and Completed On are deliberately left alone: those record what
   happened, and re-dating a plan should not rewrite the history of the work. */
function shiftWeeksFrom(startWeek, delta) {
  const weeks = projectWeeksSorted(startWeek.projectId);
  const from = weeks.findIndex((week) => week.id === startWeek.id);
  if (from < 0) return 0;

  const shift = (value) => (value
    ? toInputDate(shiftDays(new Date(`${value}T00:00:00`), delta))
    : value);

  const moved = weeks.slice(from);
  moved.forEach((week) => {
    week.weekStart = shift(week.weekStart);
    week.weekRange = formatWeekRange(week.weekStart);
    (week.tasks || []).forEach((task) => {
      task.startDate = shift(task.startDate);
      task.dueDate = shift(task.dueDate);
    });
  });

  /* Go-live follows the last task to finish, so it has to be recomputed after a shift. */
  refreshProjectGoLive(startWeek.projectId);
  return moved.length;
}

/* Which week owns the row a control sits in. A carried row is rendered under a later week but
   the task still belongs where it was planned, so every edit has to be written there. */
function rowOwnerWeek(element) {
  const row = element.closest("[data-owner-week]");
  if (!row) return null;
  return state.updates.find((item) => item.id === row.dataset.ownerWeek) || null;
}

/* Copy a task into the week after the one being edited, so work that runs past this week is
   already on next week's list. The copy is its own record with its own id, dates and status, so
   the two weeks can disagree: in progress in one, completed in the next.
   
   It copies rather than moves, so the week it was planned in keeps saying what it held. Nothing
   is ever removed by this: completing a task stops further copies but leaves the ones already
   made, because someone may have typed into them. Returns true when a copy was made. */
function forwardTaskToNextWeek(task, editingWeek, { auto = false } = {}) {
  const weeks = projectWeeksSorted(editingWeek.projectId);
  const here = weeks.findIndex((week) => week.id === editingWeek.id);
  const target = here >= 0 ? weeks[here + 1] : null;
  /* The last week has nowhere to forward to. Creating a week past the end of the cycle would
     silently extend the project and move a go-live date that is calculated, not entered. */
  if (!target) return false;

  target.tasks = target.tasks || [];
  /* One copy per source task per week, however many times the status is set. */
  if (target.tasks.some((item) => item.copiedFromTaskId === task.id)) return false;
  /* The automatic sweep must not undo a decision: once this hop has been made, deleting the
     copy keeps it deleted rather than having it reappear on the next load. Marking the status
     by hand again does re-create it, which is the way back. */
  if (auto && task.forwardedToWeek === target.id) return false;
  task.forwardedToWeek = target.id;

  /* Arrivals go to the top of the week, not the bottom: work carried over from the week before
     is what a person opening this week needs to see first. The report reads the same array, so
     the editor and the document agree on the order. */
  target.tasks.unshift({
    ...task,
    id: newId(),
    /* The copy is a continuation, not a second foundation: SDK Set Up and User Tracking are
       pinned so the *plan* places them in weeks 1 and 2, which says nothing about whether the
       work finishes there. Carrying the pin onto the copy would have it claim to be fixed to
       week 2 while sitting in week 3, wear a lock in the wrong week, and refuse to be moved. */
    fixedWeek: null,
    /* Completed On is per week: each copy records when the work finished in *its* week, so an
       inherited date would claim the work was done in a week it was not. */
    date: "",
    startDate: target.weekStart,
    dueDate: taskDueDate(target.weekStart, task.days || templateDefaultDays()),
    copiedFromTaskId: task.id,
    copiedFrom: editingWeek.weekStart,
    subtasks: (task.subtasks || []).map((sub) => ({ ...sub, id: newId(), date: "" })),
  });
  return true;
}

/* Work marked pending or in progress does not stop being due when its week runs out. Marking a
   task copies it forward there and then; this catches everything *already* marked when a week
   ends, so nothing has to be touched a second time to keep moving.
   
   Only weeks that have **ended** forward, which is what keeps this from fanning out: a task
   advances one week per real week, rather than a single click filling weeks 3 to 12 at once.
   Weeks are walked in order, so work stranded several weeks back steps forward through each of
   them and every week it was open in keeps a record of it. */
/* ---- A task and its forwarded copies are one job ---- */

/* Every later copy of a task (copies of copies included), found through copiedFromTaskId. */
function taskContinuations(task, projectId) {
  const all = projectWeeksSorted(projectId).flatMap((week) => week.tasks || []);
  const found = [];
  let frontier = [task.id];
  while (frontier.length) {
    const next = all.filter((item) => frontier.includes(item.copiedFromTaskId) && !found.includes(item));
    found.push(...next);
    frontier = next.map((item) => item.id);
  }
  return found;
}

/* Rule (asked for explicitly): once a task is marked completed it cannot be in any later week.
   Its forwarded copies — and copies of those — are removed from the later weeks. Anything typed
   only on a copy (a comment, an owner) is kept on the completed task first, so nothing is lost.
   Earlier links are left as they were: they record what that week actually looked like.
   Returns how many copies were removed. */
function removeLaterCopies(task, projectId) {
  const copies = taskContinuations(task, projectId);
  if (!copies.length) return 0;

  copies.forEach((copy) => {
    if (!String(task.comments || "").trim() && String(copy.comments || "").trim()) task.comments = copy.comments;
    if (!String(task.blocker || "").trim() && String(copy.blocker || "").trim()) task.blocker = copy.blocker;
    if (!String(task.owner || "").trim() && String(copy.owner || "").trim()) task.owner = copy.owner;
    if (!task.date && copy.status === "completed" && copy.date) task.date = copy.date;
  });

  const ids = new Set(copies.map((copy) => copy.id));
  projectWeeksSorted(projectId).forEach((week) => {
    if ((week.tasks || []).some((item) => ids.has(item.id))) {
      week.tasks = week.tasks.filter((item) => !ids.has(item.id));
    }
  });
  /* Nothing left downstream: let a later reopen forward afresh. */
  delete task.forwardedToWeek;
  return copies.length;
}

/* Data saved before the rule: a completed task that still has copies in later weeks. */
function completeFinishedChains(projectId) {
  let removed = 0;
  projectWeeksSorted(projectId).forEach((week) => {
    [...(week.tasks || [])].forEach((task) => {
      if (task.status === "completed") removed += removeLaterCopies(task, projectId);
    });
  });
  return removed > 0;
}

/* The ids of tasks whose job is finished: every link of a chain (original and copies) in
   which any link is completed. The summary uses it so an earlier "in progress" link of work
   completed later is not listed as pending or carried over. */
function finishedChainTaskIds(weeks) {
  const all = weeks.flatMap((week) => week.tasks || []);
  const byId = new Map(all.map((task) => [task.id, task]));
  const rootOf = (task) => {
    let current = task;
    const seen = new Set();
    while (current.copiedFromTaskId && byId.has(current.copiedFromTaskId) && !seen.has(current.id)) {
      seen.add(current.id);
      current = byId.get(current.copiedFromTaskId);
    }
    return current.id;
  };
  const doneRoots = new Set(all.filter((task) => task.status === "completed").map(rootOf));
  return new Set(all.filter((task) => doneRoots.has(rootOf(task))).map((task) => task.id));
}

/* ---- Audit task names (Nov 2026) ---- */

/* The plan renamed "Users and Events Audit" to "<Platform> Staging/Production Audit" and the
   REST API "Data Validation" to "CRM Staging/Production Audit". Tasks are copied into a project
   when it is created, so projects made before keep the old names until renamed here. Status,
   owner, comments and dates are untouched — it is a rename only. Returns how many changed. */
const AUDIT_RENAME_PLATFORMS = { "website": "Website", "web app": "Web App", "android": "Android", "ios": "iOS" };

function renamedAuditTitle(task) {
  const phase = String(task.phase || "");
  const stage = /^staging/i.test(phase) ? "Staging" : /^production/i.test(phase) ? "Production" : "";
  if (!stage) return "";
  const domain = String(task.domain || "").trim().toLowerCase();
  const title = String(task.title || "").trim().toLowerCase();
  if (title === "users and events audit" && AUDIT_RENAME_PLATFORMS[domain]) return `${AUDIT_RENAME_PLATFORMS[domain]} ${stage} Audit`;
  if (title === "data validation" && domain === "rest api") return `CRM ${stage} Audit`;
  return "";
}

function renameLegacyAuditTasks(projectId) {
  let changed = 0;
  projectWeeksSorted(projectId).forEach((week) => {
    (week.tasks || []).forEach((task) => {
      const renamed = renamedAuditTitle(task);
      if (renamed && renamed !== task.title) {
        task.title = renamed;
        changed += 1;
      }
    });
  });
  return changed > 0;
}

/* ---- Keep each week in plan order: arrivals at the end ---- */

/* The master-plan week a task belongs to, as a 0-based index into the project's weeks, or null
   when the task is not in the master plan (a hand-added task) — those are never moved. A moved
   task's dates are rewritten, so the plan is the only lasting record of where it belongs. */
function plannedWeekIndexOf(task, project, cycleWeeks) {
  const title = String(task.title || "").trim().toLowerCase();
  const phase = String(task.phase || "").trim().toLowerCase();
  if (!title) return null;

  let match = null;
  [...(state.weekTemplates || [])].forEach((stage) => {
    if (match) return;
    if (phase && String(stage.label || "").trim().toLowerCase() !== phase) return;
    const found = templateTasksForProject(stage.tasks || [], project)
      .find((item) => String(item.title || "").trim().toLowerCase() === title);
    if (found) match = found;
  });
  if (!match) return null;
  return PlanEngine.placementFor(match, cycleWeeks, 0, templateMeta);
}

/* Within every week of a project: forwarded copies first (this week's carried-over work), then
   the tasks the plan puts in this week, in the order they already have, then tasks that belong
   to another week (moved or re-dated in) at the end. Stable, so nothing else is reordered.
   Asked for explicitly: a task pushed into a week goes to the end of it, never above that
   week's own tasks — and data saved before that rule had them at the top. */
function realignWeekOrder(projectId) {
  const project = state.projects.find((item) => item.id === projectId);
  if (!project || !canEditProject(projectId)) return false;

  /* Same pass, same moments: renames from the plan first (so the plan lookup below finds the
     tasks), then chains saved before the "completed is never in a later week" rule. */
  let changed = renameLegacyAuditTasks(projectId);
  changed = completeFinishedChains(projectId) || changed;
  changed = fillMissingPlatformTasks(projectId) || changed;

  const weeks = projectWeeksSorted(projectId);
  const cycleWeeks = Math.min(Math.max(Number(project.cycleWeeks) || weeks.length || DEFAULT_CYCLE_WEEKS,
    MIN_CYCLE_WEEKS), MAX_CYCLE_WEEKS);

  weeks.forEach((week, index) => {
    const tasks = week.tasks || [];
    if (tasks.length < 2) return;
    const rank = (task) => {
      if (task.copiedFromTaskId) return 0;
      const planned = plannedWeekIndexOf(task, project, cycleWeeks);
      return planned === null || planned === index ? 1 : 2;
    };
    const ordered = tasks.map((task, position) => ({ task, position, rank: rank(task) }))
      .sort((left, right) => left.rank - right.rank || left.position - right.position)
      .map((entry) => entry.task);
    if (ordered.some((task, position) => task !== tasks[position])) {
      week.tasks = ordered;
      changed = true;
    }
  });

  return changed;
}

function realignAllProjects() {
  const changed = state.projects.map((project) => realignWeekOrder(project.id)).some(Boolean);
  if (changed) saveState();
  return changed;
}

function carryForwardOverdueTasks() {
  const today = toInputDate(new Date());
  let carried = 0;

  state.projects.forEach((project) => {
    /* A view-only project is someone else's to move along; writing here would only be
       reverted and announced as a refused change the viewer never made. */
    if (!canEditProject(project.id)) return;
    const weeks = projectWeeksSorted(project.id);
    weeks.slice(0, -1).forEach((week) => {
      if (!weekHasEnded(week, today)) return;
      /* A snapshot per week, because forwarding writes into the *next* week's array — which is
         then visited in this same pass, so a chain advances as far as the current week. */
      [...(week.tasks || [])].forEach((task) => {
        if (!FORWARDING_STATUSES.includes(task.status)) return;
        if (forwardTaskToNextWeek(task, week, { auto: true })) carried += 1;
      });
    });
  });

  if (carried) saveState();
  return carried;
}

/* Has this task already been continued into a later week? Such a task is not listed as carried:
   its continuation stands for it, and counting both would show one job as two pieces of late
   work, then three. */
function taskWasForwarded(task, weeks, fromIndex) {
  return weeks.slice(fromIndex + 1)
    .some((week) => (week.tasks || []).some((item) => item.copiedFromTaskId === task.id));
}

function projectWeeksSorted(projectId) {
  return state.updates
    .filter((item) => item.projectId === projectId)
    .sort((left, right) => left.weekStart.localeCompare(right.weekStart));
}

/* The explicit Move control: the task is moved, not copied, and re-dated into its new week. */
function moveTaskToWeek(taskId, weekId, editing) {
  const target = state.updates.find((item) => item.id === weekId);
  if (!target) {
    renderReportsIndex(nodes.reportsIndexProject.value);
    setReportRowsOpenState();
    return;
  }

  const owner = state.updates.find((week) => (week.tasks || []).some((task) => task.id === taskId));
  const task = owner && owner.tasks.find((item) => item.id === taskId);
  if (!task || owner.id === target.id || Number(task.fixedWeek)) return;

  if (!task.carriedFrom && owner.id !== editing.id) task.carriedFrom = owner.weekStart;
  owner.tasks = owner.tasks.filter((item) => item.id !== task.id);
  task.startDate = target.weekStart;
  task.dueDate = taskDueDate(target.weekStart, task.days || templateDefaultDays());
  target.tasks = target.tasks || [];
  /* End of the list: a task moved into a week — earlier or later — is appended, so the tasks
     already there keep their sequence. */
  target.tasks.push(task);

  saveState();
  stampProjectActivity(target.projectId);
  renderReportsIndex(nodes.reportsIndexProject.value);
  setReportRowsOpenState();
}

/* The inline editor writes on every change, so its Save can never sit in a "you have unsaved
   work" state — there is never any. It reports instead: a green flash confirming the write
   landed, then back to resting. Anything else would be a button that lies. */
let inlineSavedTimers = [];

function flashInlineSaved(update) {
  const button = nodes.reportsIndexList.querySelector(`[data-week-saved="${update.id}"]`);
  if (!button) return;

  inlineSavedTimers.forEach(clearTimeout);
  inlineSavedTimers = [];

  button.textContent = "Saving…";
  button.classList.remove("saved");
  inlineSavedTimers.push(setTimeout(() => {
    button.textContent = "Saved ✓";
    button.classList.add("saved");
  }, 120));
  inlineSavedTimers.push(setTimeout(() => {
    button.textContent = "Saved";
    button.classList.remove("saved");
  }, 1800));
}

let weekSavedTimers = [];

/* Say so on the button itself, so a click is visibly acknowledged rather than appearing to do
   nothing — which is exactly how it would read, since there was nothing outstanding. */
function confirmWeekSaved(button) {
  weekSavedTimers.forEach(clearTimeout);
  weekSavedTimers = [];
  button.textContent = "✓ Saved";
  button.classList.add("is-confirmed");
  weekSavedTimers.push(setTimeout(() => {
    button.textContent = "💾 Save Changes";
    button.classList.remove("is-confirmed");
  }, 1800));
}

/* Keep the collapsed summary honest while its week is open and being edited. */
function refreshReportRowSummary(update) {
  const editor = nodes.reportsIndexList.querySelector(`.week-editor[data-update="${update.id}"]`);
  const article = editor && editor.closest(".report-row");
  if (!article) return;

  const tasks = update.tasks || [];
  const weeks = state.updates
    .filter((item) => item.projectId === update.projectId)
    .sort((left, right) => left.weekStart.localeCompare(right.weekStart));
  const carried = carriedCountFor(weeks, weeks.findIndex((item) => item.id === update.id), uiState.keepCarried);

  article.querySelector(".report-row-range").textContent = update.weekRange;
  /* innerHTML, not textContent: the carried count carries a span of its own, and this line is
     rewritten on every keystroke in the editor. */
  article.querySelector(".meta").innerHTML = reportRowSummary(update, tasks, carried);
  const badge = article.querySelector(".report-row-actions .status-badge");
  badge.textContent = update.statusTag;
  badge.className = `status-badge ${statusClass(update.statusTag)}`;
}

function handleReportsIndexClick(event) {
  const toggle = event.target.closest("[data-toggle-report]");
  if (toggle) {
    /* Any number of weeks may be open at once. Nothing is held in a draft, so two open weeks
       cannot disagree about the same task. */
    const id = toggle.dataset.toggleReport;
    if (uiState.openReportRows.has(id)) uiState.openReportRows.delete(id);
    else uiState.openReportRows.add(id);
    setReportRowsOpenState();
    return;
  }

  /* Save Changes on a surface that has already saved everything. It was asked for by name, so
     it is here and it works — it writes state and confirms — but it can never have anything
     pending to commit: the editor writes on every keystroke, which is what allows more than one
     week to be open without two drafts fighting over the same carried task. */
  const save = event.target.closest("[data-week-save]");
  if (save) {
    const update = state.updates.find((item) => item.id === save.dataset.weekSave);
    if (!update) return;
    saveState();
    stampProjectActivity(update.projectId);
    flashInlineSaved(update);
    confirmWeekSaved(save);
    return;
  }

  const structural = event.target.closest("[data-add-task], [data-remove-task], [data-add-subtask], [data-remove-subtask]");
  if (structural) {
    applyWeekStructureChange(structural);
    return;
  }

  const edit = event.target.closest("[data-edit-report]");
  if (edit) {
    openEditUpdate(edit.dataset.editReport);
    return;
  }

  const remove = event.target.closest("[data-delete-report]");
  if (remove) {
    deleteUpdate(remove.dataset.deleteReport);
    renderReportsIndex(nodes.reportsIndexProject.value);
  }
}

/* "Edit" and the chevron do the same thing: fold this week's editor open or shut. */
function openEditUpdate(updateId) {
  const update = state.updates.find((item) => item.id === updateId);
  if (!update) return;
  const project = state.projects.find((item) => item.id === update.projectId);
  if (!project) return;

  const opening = !uiState.openReportRows.has(updateId);
  if (opening) uiState.openReportRows.add(updateId);
  else uiState.openReportRows.delete(updateId);

  openCreateReport(project.id, null, { editing: false });
  setReportRowsOpenState();
  if (!opening) return;

  const editor = nodes.reportsIndexList.querySelector(`.week-editor[data-update="${updateId}"]`);
  if (editor) editor.scrollIntoView({ behavior: "smooth", block: "center" });
}



/* Everything above is declarations; start the app. */
boot();
