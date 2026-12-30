const Resume = require("../models/Resume");
const { fileMetadata, publicResume, processSavedResume, kickResumeIndexing } = require("../services/resumeLibraryService");

async function uploadResume(req, res) {
    if (!req.user) return res.status(401).json({ success: false, message: "Authentication required." });
    let stored;
    try {
        const meta = fileMetadata(req.file);
        // Store the original bytes before attempting parsing or reaching the AI service.
        stored = await Resume.create({
            candidate: req.user._id, candidateName: req.user.name, email: req.user.email,
            ...meta, originalFile: req.file.buffer, status: "uploaded", ragStatus: "pending"
        });
        const processed = await processSavedResume(stored._id, req.user._id);
        kickResumeIndexing(processed);
        return res.status(201).json({
            success: true,
            message: processed.status === "processed" ? "Resume saved and ready to use in applications." : "Original file saved, but processing failed. Review the resume library.",
            data: { ...publicResume(processed), resumeId: processed._id }
        });
    } catch (error) {
        console.warn("Resume upload error:", error.code || error.name || "Error");
        return res.status(error.status || 500).json({
            success: false, code: error.code,
            message: error.status ? error.message : stored ? "Your file was saved, but processing could not finish. Retry from your resume library." : "Could not save the resume. Please try again.",
            ...(stored ? { data: { resumeId: stored._id } } : {})
        });
    }
}
module.exports = { uploadResume };
