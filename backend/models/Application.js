const mongoose = require("mongoose");

// ---------------------------------------------
// APPLICATION SCHEMA
// ---------------------------------------------
// Stores one candidate's application for one job.
const interviewSchema = new mongoose.Schema({
    startAt: { type: Date, required: true },
    timezone: { type: String, default: "Asia/Kolkata" },
    durationMinutes: { type: Number, required: true, min: 15, max: 180 },
    round: { type: String, required: true },
    mode: { type: String, enum: ["Online", "In-person"], required: true },
    location: { type: String, required: true },
    instructions: { type: String, default: "" }
}, { _id: false });

const notificationSchema = new mongoose.Schema({
    type: { type: String, enum: ["submitted", "status", "interview", "rescheduled"], required: true },
    title: String,
    message: String,
    jobTitle: String,
    company: String,
    status: String,
    interview: { type: interviewSchema, default: null },
    createdAt: { type: Date, default: Date.now },
    readAt: { type: Date, default: null },
    emailState: { type: String, enum: ["queued", "sending", "sent", "failed"], default: "queued" },
    emailAttempts: { type: Number, default: 0 },
    emailNextAt: { type: Date, default: null },
    emailLeaseId: String,
    emailLeaseUntil: Date
});

const applicationSchema = new mongoose.Schema(
    {
        // Candidate who submitted the application.
        candidate: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        // Job the candidate applied for.
        job: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "JobDescription",
            required: true
        },

        // Candidate profile snapshot/reference.
        candidateProfile: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "CandidateProfile",
            default: null
        },

        // Resume reference.
        resume: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Resume",
            default: null
        },

        // Current application status.
        status: {
            type: String,
            enum: [
                "Applied",
                "Shortlisted",
                "Rejected",
                "Selected"
            ],
            default: "Applied"
        },
        interview: { type: interviewSchema, default: null },
        decisionAt: Date,
        decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        manualReviewReason: { type: String, default: "", select: false },
        analysisStatus: {
            type: String, enum: ["pending", "running", "retry", "complete", "failed"], default: "pending"
        },
        analysisAttempts: { type: Number, default: 0, select: false },
        analysisNextAt: { type: Date, default: null, select: false },
        analysisLeaseId: { type: String, select: false },
        analysisLeaseUntil: { type: Date, select: false },
        analysisError: { type: String, default: "", select: false },
        notifications: { type: [notificationSchema], default: [], select: false }
    },
    {
        timestamps: true
    }
);

// ---------------------------------------------
// PREVENT DUPLICATE APPLICATIONS
// ---------------------------------------------
// One candidate can apply only once to a job.
applicationSchema.index(
    {
        candidate: 1,
        job: 1
    },
    {
        unique: true
    }
);

applicationSchema.index({ job: 1, analysisStatus: 1, analysisNextAt: 1 });
applicationSchema.index({ candidate: 1, "notifications.createdAt": -1 });

module.exports = mongoose.model(
    "Application",
    applicationSchema
);