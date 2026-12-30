const JobDescription = require("../models/JobDescription");
const Application = require("../models/Application");
const { analyzeManual } = require("../services/applicationMatchingService");
const { workflowError } = require("../services/workflowRules");

const matchResumeToJob = async (req, res) => {
    try {
        const { resumeId, jobId } = req.body;
        if (!resumeId || !jobId) throw workflowError(400, "resumeId and jobId are required.");
        const job = await JobDescription.findOne({ _id: jobId, company: req.user.company });
        if (!req.user.company || !job) throw workflowError(404, "Job not found or access denied.");
        const application = await Application.findOne({ job: job._id, resume: resumeId });
        if (!application) throw workflowError(404, "No application found for this resume and job.");
        const data = await analyzeManual(application, job);
        return res.json({ success: true, message: "Candidate analysis is available. Record an HR decision in Rankings.", data });
    } catch (error) {
        return res.status(error.status || (error.name === "CastError" ? 400 : 500)).json({
            success: false, message: error.status ? error.message : "Failed to match resume with job."
        });
    }
};
module.exports = { matchResumeToJob };
