const express = require("express");
const mongoose = require("mongoose");
const { timingSafeEqual } = require("node:crypto");
const { protect, requireRole } = require("../middleware/authMiddleware");
const JobDescription = require("../models/JobDescription");
const Application = require("../models/Application");
const { getProgress, runTick, kickWorkflow } = require("../services/recruitmentService");
const { publicNotification } = require("../services/notificationService");
const { workflowError } = require("../services/workflowRules");

const router = express.Router();
const handle = action => async (req, res) => {
    try { await action(req, res); }
    catch (error) { res.status(error.status || (error.name === "CastError" ? 400 : 500)).json({
        success: false, code: error.status ? error.code : undefined, message: error.status ? error.message : "Recruitment workflow request failed."
    }); }
};
function schedulerAuthorized(req) {
    const known = process.env.WORKFLOW_TOKEN || "";
    const provided = req.get("X-Workflow-Token") || "";
    if (known.length < 32 || Buffer.byteLength(known) !== Buffer.byteLength(provided)) return false;
    return timingSafeEqual(Buffer.from(known), Buffer.from(provided));
}
// Dedicated secret, independent of user JWT and AI service token.
router.post("/tick", handle(async (req, res) => {
    if (!schedulerAuthorized(req)) throw workflowError(401, "Unauthorized workflow request.");
    if (process.env.WORKFLOW_ENABLED === "false") throw workflowError(503, "Workflow automation disabled.");
    res.json({ success: true, data: await runTick() });
}));

// Retry all terminal failures for a job. Do not overwrite already reviewed candidates.
router.post("/jobs/:id/retry", protect, requireRole("hr"), handle(async (req, res) => {
    let count = 0;
    await mongoose.connection.transaction(async session => {
        const job = await JobDescription.findOne({ _id: req.params.id, company: req.user.company }).session(session);
        if (!req.user.company || !job) throw workflowError(404, "Job not found.");
        const gate = await JobDescription.updateOne({ _id: job._id, jobStatus: "Closed", recruitmentCompletedAt: null },
            { $inc: { applicationGateVersion: 1 } }, { session, timestamps: false });
        if (!gate.matchedCount) throw workflowError(409, "Close applications first; completed recruitment is locked.");
        const result = await Application.updateMany({ job: job._id, analysisStatus: "failed", status: "Applied" },
            { $set: { analysisStatus: "pending", analysisAttempts: 0, analysisNextAt: null, analysisError: "" } }, { session });
        count = result.modifiedCount;
    });
    kickWorkflow();
    res.json({ success: true, message: count ? `${count} failed analysis attempt(s) queued again.` : "No unreviewed failed applications to retry." });
}));

// A shortlist is an interview stage, not a final outcome. Complete only when every application has Selected/Rejected.
router.post("/jobs/:id/complete", protect, requireRole("hr"), handle(async (req, res) => {
    await mongoose.connection.transaction(async session => {
        const job = await JobDescription.findOne({ _id: req.params.id, company: req.user.company }).session(session);
        if (!req.user.company || !job) throw workflowError(404, "Job not found.");
        if (job.jobStatus !== "Closed") throw workflowError(409, "Close applications before completing recruitment.");
        if (job.recruitmentCompletedAt) return;
        const progress = await getProgress(job, session);
        if (!progress.canComplete) throw workflowError(409, "Wait for analysis and record Selected or Rejected for every applicant, including shortlisted candidates.");
        await JobDescription.updateOne({ _id: job._id, recruitmentCompletedAt: null }, {
            $set: { recruitmentCompletedAt: new Date() }, $inc: { applicationGateVersion: 1 }
        }, { session });
    });
    res.json({ success: true, message: "Recruitment completed. All applicants have a final HR decision." });
}));

router.get("/notifications", protect, requireRole("candidate"), handle(async (req, res) => {
    const apps = await Application.find({ candidate: req.user._id }).select("+notifications").lean();
    const all = apps.flatMap(app => (app.notifications || []).map(event => publicNotification(event, app._id)));
    all.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    // Count is over the full history. Return all page records for mark-as-read one by one.
    res.json({ success: true, data: all, unreadCount: all.filter(n => !n.readAt).length });
}));
router.patch("/notifications/read-all", protect, requireRole("candidate"), handle(async (req, res) => {
    await Application.updateMany({ candidate: req.user._id, notifications: { $elemMatch: { readAt: null } } },
        { $set: { "notifications.$[event].readAt": new Date() } }, { arrayFilters: [{ "event.readAt": null }], timestamps: false });
    res.json({ success: true });
}));
router.patch("/notifications/:id/read", protect, requireRole("candidate"), handle(async (req, res) => {
    const result = await Application.updateOne({ candidate: req.user._id, "notifications._id": req.params.id },
        { $set: { "notifications.$.readAt": new Date() } }, { timestamps: false });
    if (!result.matchedCount) throw workflowError(404, "Notification not found.");
    res.json({ success: true });
}));
module.exports = router;
