const Resume = require("../models/Resume");
const Application = require("../models/Application");
const { processSavedResume, refreshOutdatedResume, kickResumeIndexing, publicResume } = require("../services/resumeLibraryService");

async function analyzeResumeController(req, res) {
    try {
        const candidate = req.user._id;
        let resume = await Resume.findOne({ _id: req.params.id, candidate });
        if (!resume) return res.status(404).json({ success: false, message: "Resume not found." });
        if (resume.status !== "processed") {
            if (await Application.exists({ candidate, resume: resume._id })) {
                return res.status(409).json({ success: false, message: "This resume is attached to an application. Upload a new version instead." });
            }
            resume = await processSavedResume(resume._id, candidate);
        } else {
            resume = await refreshOutdatedResume(resume, candidate);
        }
        // Indexing is internal and does not affect resume readiness.
        kickResumeIndexing(resume);
        return res.json({ success: true, message: resume.status === "processed" ? "Resume is ready to apply." : "Processing did not succeed. Check the resume details.",
            data: { ...publicResume(resume), resumeId: resume._id } });
    } catch (error) {
        return res.status(error.status || (error.name === "CastError" ? 400 : 500)).json({
            success: false, message: error.status ? error.message : "Could not process the resume. Please try again."
        });
    }
}
module.exports = { analyzeResumeController };
