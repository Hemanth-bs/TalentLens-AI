// Import Mongoose
// Mongoose helps us define the structure of our MongoDB documents
const mongoose = require("mongoose");


// ---------------------------------------------
// RESUME SCHEMA
// ---------------------------------------------

const resumeSchema = new mongoose.Schema(
    {
        // -----------------------------------------
        // CANDIDATE REFERENCE
        // -----------------------------------------
        // Links this resume to the authenticated
        // candidate who uploaded it.
        candidate: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        // -----------------------------------------
        // CANDIDATE NAME
        // -----------------------------------------
        candidateName: {
            type: String,
            required: true,
            trim: true
        },

        // -----------------------------------------
        // CANDIDATE EMAIL
        // -----------------------------------------
        email: {
            type: String,
            required: true,
            trim: true
        },

        // -----------------------------------------
        // EXTRACTED SKILLS
        // -----------------------------------------
        skills: {
            type: [String],
            default: []
        },

        // -----------------------------------------
        // EXPERIENCE
        // -----------------------------------------
        experience: {
            type: Number,
            default: 0
        },

        // -----------------------------------------
        // EDUCATION
        // -----------------------------------------
        education: {
            type: String,
            default: ""
        },

        // Store each version independently, including its original file.
        // Binary data and internal workflow state never appear in list responses.
        fileName: { type: String, trim: true, maxlength: 255 },
        fileType: { type: String, enum: ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"] },
        fileSize: { type: Number, min: 1, max: 5 * 1024 * 1024 },
        originalFile: { type: Buffer, select: false },
        // Older text-only uploads may be given a user-chosen display label.
        legacyLabel: { type: String, trim: true, maxlength: 120 },
        projects: { type: [String], default: [] },
        projectDetails: { type: [{ _id: false, title: String, technologies: [String], period: String, descriptions: [String] }], default: [] },
        softSkills: { type: [String], default: [] },
        analysisVersion: Number,
        certifications: { type: [String], default: [] },
        applicationVersion: { type: Number, default: 0, select: false },
        processingError: { type: String, default: "" },
        processingLeaseId: { type: String, select: false },
        processingLeaseUntil: { type: Date, select: false },
        processingStartedAt: Date,
        ragStatus: { type: String, enum: ["pending", "indexing", "indexed", "failed"], default: "pending" },
        ragStartedAt: Date,
        ragLeaseId: { type: String, select: false },
        ragLeaseUntil: { type: Date, select: false },
        ragAttempts: { type: Number, select: false },
        ragNextAt: { type: Date, select: false },

        // -----------------------------------------
        // ORIGINAL RESUME TEXT
        // -----------------------------------------
        resumeText: {
            type: String,
            default: ""
        },

        // -----------------------------------------
        // JOB DESCRIPTION
        // -----------------------------------------
        jobDescription: {
            type: String,
            default: ""
        },

        // -----------------------------------------
        // AI MATCHING SCORE
        // -----------------------------------------
        matchScore: {
            type: Number,
            default: 0,
            select: false
        },

        // -----------------------------------------
        // CURRENT PROCESSING STATUS
        // -----------------------------------------
        status: {
            type: String,
            enum: [
                "uploaded",
                "processing",
                "processed",
                "failed"
            ],
            default: "uploaded"
        }
    },

    // ---------------------------------------------
    // AUTOMATIC TIMESTAMPS
    // ---------------------------------------------
    {
        timestamps: true
    }
);


// ---------------------------------------------
// CREATE MODEL
// ---------------------------------------------

resumeSchema.index({ candidate: 1, createdAt: -1 });
resumeSchema.index({ status: 1, ragStatus: 1, ragNextAt: 1 });

const Resume = mongoose.model(
    "Resume",
    resumeSchema
);


// ---------------------------------------------
// EXPORT
// ---------------------------------------------

module.exports = Resume;