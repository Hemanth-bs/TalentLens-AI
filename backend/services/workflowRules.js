// Pure workflow rules shared by controllers, matching and tests.
const MAX_ANALYSIS_ATTEMPTS = 3;
const MAX_EMAIL_ATTEMPTS = 3;
const LEASE_MS = 5 * 60 * 1000;
const IST = "Asia/Kolkata";

function workflowError(status, message, code) {
    return Object.assign(new Error(message), { status, code });
}

// Date-only deadlines include the entire chosen calendar day in India.
// Legacy date-only values were persisted as UTC midnight by the previous code.
function parseDeadline(value) {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const calendar = new Date(value + "T00:00:00.000Z");
        if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== value) return "INVALID_DATE";
        return new Date(value + "T23:59:59.999+05:30");
    }
    const result = new Date(value);
    return Number.isFinite(result.getTime()) ? result : "INVALID_DATE";
}
function effectiveDeadline(value) {
    if (!value) return null;
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return null;
    if (date.getUTCHours() === 0 && date.getUTCMinutes() === 0 &&
        date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0) {
        return parseDeadline(date.toISOString().slice(0, 10));
    }
    return date;
}
function deadlinePassed(job, now = new Date()) {
    const deadline = effectiveDeadline(job?.applicationDeadline);
    return Boolean(deadline && deadline <= now);
}
function canApply(job, now = new Date()) {
    return Boolean(job && job.jobStatus === "Open" &&
        effectiveDeadline(job.applicationDeadline) && !deadlinePassed(job, now));
}
function jobTransition(job, next, now = new Date()) {
    if (!["Draft", "Open", "Paused", "Closed"].includes(next)) throw workflowError(400, "Invalid job status.");
    if (job.jobStatus === next) return {};
    if (job.jobStatus === "Closed" || job.recruitmentCompletedAt) throw workflowError(409, "Closed recruitment cannot be reopened. Create a new job instead.");
    if (next === "Draft" && job.jobStatus !== "Draft") throw workflowError(409, "Use Pause Applications instead of returning a published job to Draft.");
    if (next === "Paused" && job.jobStatus !== "Open") throw workflowError(409, "Only an open job can be paused.");
    if (next === "Open" && (!effectiveDeadline(job.applicationDeadline) || deadlinePassed(job, now))) {
        throw workflowError(409, "Set a future application deadline before opening applications.");
    }
    if (next === "Closed") return { jobStatus: "Closed", closedAt: now, closureReason: "manual" };
    return { jobStatus: next };
}
const clean = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
function validateInterview(input, now = new Date()) {
    if (!input || typeof input !== "object") throw workflowError(400, "Interview details are required when shortlisting.", "INTERVIEW_REQUIRED");
    const startAt = new Date(input.startAt);
    const durationMinutes = Number(input.durationMinutes);
    const round = clean(input.round, 100);
    const mode = input.mode;
    const location = clean(input.location, 500);
    const instructions = clean(input.instructions, 1500);
    // An explicit time zone offset or UTC Z is required, not ambiguous local server time.
    if (typeof input.startAt !== "string" || !/(Z|[+-]\d\d:\d\d)$/.test(input.startAt) ||
        !Number.isFinite(startAt.getTime()) || startAt <= now ||
        !Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 180 ||
        !round || !["Online", "In-person"].includes(mode) || !location) {
        throw workflowError(400, "Enter a future interview time, duration (15–180 minutes), round, mode and meeting link or venue.", "INTERVIEW_REQUIRED");
    }
    if (mode === "Online") {
        try { const url = new URL(location); if (url.protocol !== "https:" || url.username || url.password) throw new Error(); }
        catch { throw workflowError(400, "Enter a valid HTTPS meeting link.", "INTERVIEW_REQUIRED"); }
    }
    return { startAt, durationMinutes, round, mode, location, instructions, timezone: IST };
}
function interviewEqual(a, b) {
    if (!a || !b) return false;
    return new Date(a.startAt).getTime() === new Date(b.startAt).getTime() &&
        ["durationMinutes", "round", "mode", "location", "instructions"].every(key => (a[key] || "") === (b[key] || ""));
}
// A shortlisted applicant is eligible for selection only when the scheduled
// interview (including its duration) has ended. A missing or invalid schedule
// must be repaired by rescheduling, never treated as a completed interview.
function interviewEndMs(interview) {
    if (!interview?.startAt) return null;
    const start = new Date(interview.startAt).getTime();
    const duration = Number(interview.durationMinutes);
    if (!Number.isFinite(start) || !Number.isInteger(duration) || duration < 15 || duration > 180) return null;
    const end = start + duration * 60000;
    return Number.isFinite(end) ? end : null;
}
function decisionPlan(application, job, body, progress, now = new Date()) {
    const status = body.status;
    if (!["Shortlisted", "Selected", "Rejected"].includes(status)) throw workflowError(400, "Choose Shortlisted, Selected or Rejected.");
    if (job.jobStatus !== "Closed" || job.recruitmentCompletedAt) throw workflowError(409, "Close applications before recording decisions. Completed recruitment is locked.");
    if (progress.pending || progress.running || progress.retry) throw workflowError(409, "Wait for all applications to finish analysis or exhaust retries before deciding.");
    if (application.analysisStatus !== "complete" && application.analysisStatus !== "failed") throw workflowError(409, "This application is not ready for HR review.");
    const currentStatus = application.status || "Applied";
    if (["Selected", "Rejected"].includes(currentStatus)) {
        throw workflowError(409, "This application already has a final decision and cannot be changed.", "DECISION_FINAL");
    }
    if (!["Applied", "Shortlisted"].includes(currentStatus)) {
        throw workflowError(409, "Application status is unavailable for review. Refresh and try again.", "DECISION_LOCKED");
    }
    if (currentStatus === "Shortlisted" && status === "Selected") {
        const end = interviewEndMs(application.interview);
        if (end === null || now.getTime() < end) {
            throw workflowError(409, "Selection becomes available after the scheduled interview ends. Reschedule or reject the application in the meantime.", "INTERVIEW_NOT_ENDED");
        }
    }
    const manualReviewReason = clean(body.manualReviewReason, 1000);
    if (application.analysisStatus === "failed" && !manualReviewReason) throw workflowError(400, "Record a manual review reason because AI analysis failed.");
    const interview = status === "Shortlisted" ? validateInterview(body.interview, now) : null;
    if (status === application.status && (status !== "Shortlisted" || interviewEqual(interview, application.interview))) return null;
    const type = status === "Shortlisted" ? (application.status === "Shortlisted" ? "rescheduled" : "interview") : "status";
    return { status, interview, type, manualReviewReason };
}
function notification(job, status, type, interview = null, now = new Date()) {
    const title = type === "submitted" ? "Application received" :
        type === "rescheduled" ? "Interview rescheduled" :
        status === "Shortlisted" ? "Interview scheduled" :
        status === "Selected" ? "You have been selected" : "Application update";
    const message = type === "submitted" ? `Your application for ${job.title} at ${job.company} has been received.` :
        status === "Shortlisted" ? `You have been shortlisted for ${job.title} at ${job.company}. Check your interview details.` :
        status === "Selected" ? `You have been selected for ${job.title} at ${job.company}. Please await the recruiter's next instructions.` :
        `Your application for ${job.title} at ${job.company} was not selected. Thank you for applying.`;
    return { type, title, message, jobTitle: job.title, company: job.company, status, interview, createdAt: now, emailState: "queued" };
}
function progressFromCounts(counts, completedAt) {
    const p = { total: 0, pending: 0, running: 0, retry: 0, complete: 0, failed: 0, awaitingDecision: 0, shortlisted: 0, selected: 0, rejected: 0, completed: Boolean(completedAt) };
    for (const entry of counts) {
        const state = entry._id.analysisStatus || "pending";
        const n = entry.count;
        p.total += n;
        p[["pending", "running", "retry", "complete", "failed"].includes(state) ? state : "pending"] += n;
        const status = entry._id.status;
        if (status === "Shortlisted") p.shortlisted += n;
        else if (status === "Selected") p.selected += n;
        else if (status === "Rejected") p.rejected += n;
        else p.awaitingDecision += n;
    }
    p.ready = !p.pending && !p.running && !p.retry;
    p.canComplete = p.ready && !p.awaitingDecision && !p.shortlisted && !p.completed;
    return p;
}
module.exports = { MAX_ANALYSIS_ATTEMPTS, MAX_EMAIL_ATTEMPTS, LEASE_MS, IST, workflowError, parseDeadline, effectiveDeadline, deadlinePassed, canApply, jobTransition, validateInterview, decisionPlan, notification, progressFromCounts };
