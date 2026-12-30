const Application = require("../models/Application");
const JobDescription = require("../models/JobDescription");
const { claim, analyzeClaimed, eligible } = require("./applicationMatchingService");
const { deliverOne, emailConfigured } = require("./notificationService");
const { deadlinePassed, progressFromCounts, MAX_ANALYSIS_ATTEMPTS } = require("./workflowRules");

async function expireDueJobs(company, now = new Date()) {
    const filters = { jobStatus: { $in: ["Open", "Paused"] }, applicationDeadline: { $ne: null, $lte: now } };
    if (company) filters.company = company;
    const due = await JobDescription.find(filters).select("jobStatus applicationDeadline").lean();
    let closed = 0;
    for (const job of due) {
        if (!deadlinePassed(job, now)) continue;
        const result = await JobDescription.updateOne({ _id: job._id, jobStatus: job.jobStatus, applicationDeadline: job.applicationDeadline },
            { $set: { jobStatus: "Closed", closedAt: now, closureReason: "deadline" } });
        closed += result.modifiedCount;
    }
    return closed;
}
async function getProgress(job, session) {
    const aggregation = Application.aggregate([
        { $match: { job: job._id } }, { $group: { _id: { analysisStatus: "$analysisStatus", status: "$status" }, count: { $sum: 1 } } }
    ]);
    if (session) aggregation.session(session);
    return progressFromCounts(await aggregation, job.recruitmentCompletedAt);
}
async function getCompanyProgress(jobs) {
    const grouped = await Application.aggregate([
        { $match: { job: { $in: jobs.map(j => j._id) } } },
        { $group: { _id: { job: "$job", analysisStatus: "$analysisStatus", status: "$status" }, count: { $sum: 1 } } }
    ]);
    return jobs.map(job => ({ ...job.toObject(), workflow: progressFromCounts(grouped.filter(row => String(row._id.job) === String(job._id)), job.recruitmentCompletedAt) }));
}

let activeTick = null;
async function runTick() {
    if (activeTick) return activeTick;
    activeTick = (async () => {
        const closed = await expireDueJobs();
        // Include legacy closed jobs; no application-level queue is lost if the backend restarts.
        const jobs = await JobDescription.find({ jobStatus: "Closed", recruitmentCompletedAt: null }).select("_id").lean();
        const ids = jobs.map(j => j._id);
        const claimed = ids.length ? await claim({ job: { $in: ids } }) : null;
        const [analysisResult, emailResult] = await Promise.all([
            claimed ? analyzeClaimed(claimed).then(() => "complete").catch(() => "retry_or_failed") : Promise.resolve("idle"),
            deliverOne().catch(() => false)
        ]);
        const now = new Date();
        const moreMatches = ids.length && Boolean(await Application.exists({ job: { $in: ids },  $and: [eligible(now), { $or: [{ analysisAttempts: { $lt: MAX_ANALYSIS_ATTEMPTS } }, { analysisAttempts: { $exists: false } }] }] }));
        const moreEmails = emailConfigured() && Boolean(await Application.exists({ notifications: { $elemMatch: {
            emailState: "queued", $or: [{ emailNextAt: null }, { emailNextAt: { $lte: now } }]
        } } }));
        return { closed, analysis: analysisResult, emailProcessed: emailResult, more: Boolean(moreMatches || moreEmails) };
    })();
    try { return await activeTick; } finally { activeTick = null; }
}
function kickWorkflow() {
    // DB connection is established before starting the tick. A failed tick never stops HTTP serving.
    if (process.env.WORKFLOW_ENABLED === "false") return;
    runTick().catch(error => console.warn("Recruitment workflow tick failed:", error.name || "Error"));
}
function startWorkflow() {
    if (process.env.WORKFLOW_ENABLED === "false") return;
    kickWorkflow();
    const timer = setInterval(kickWorkflow, 30_000);
    timer.unref();
}
module.exports = { expireDueJobs, getProgress, getCompanyProgress, runTick, kickWorkflow, startWorkflow };
