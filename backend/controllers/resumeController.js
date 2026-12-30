// Import the Resume model
const Resume = require("../models/Resume");
const Application = require("../models/Application");
const { publicResume: safeResume, neverSubmitted, refreshOutdatedResume, sendOriginal, MAX_TEXT_LENGTH } = require("../services/resumeLibraryService");


// ---------------------------------------------
// CREATE RESUME
// ---------------------------------------------
// Creates a resume for the currently logged-in candidate.
// The candidate ID always comes from the JWT user,
// not from frontend input.
const createResume = async (req, res) => {
    try {
        const {
            candidateName,
            email,
            skills,
            experience,
            education,
            resumeText,
            jobDescription
        } = req.body;

        if (typeof resumeText !== "string" || resumeText.length > MAX_TEXT_LENGTH) {
            return res.status(400).json({ success: false, message: "Provide valid resume text." });
        }
        const resume = await Resume.create({
            candidate: req.user._id,
            candidateName: req.user.name || candidateName,
            email: req.user.email || email,
            skills,
            experience,
            education,
            resumeText,
            jobDescription,
            status: "uploaded"
        });

        res.status(201).json({
            success: true,
            message: "Resume created successfully",
            data: safeResume(resume)
        });

    } catch (error) {
        console.error(
            "Create resume error:",
            error.message
        );

        res.status(500).json({
            success: false,
            message: "Failed to create resume"
        });
    }
};


// ---------------------------------------------
// GET MY RESUMES
// ---------------------------------------------
// Returns only resumes belonging to the
// currently logged-in candidate.
const getResumes = async (req, res) => {
    try {
        const resumes = await Resume.find({
            candidate: req.user._id
        }).select("-jobDescription").sort({
            createdAt: -1
        });

        res.status(200).json({
            success: true,
            count: resumes.length,
            data: (await Promise.all(resumes.map(async r => {
                try { return await refreshOutdatedResume(r, req.user._id); }
                catch (error) { console.warn("Resume analysis refresh:", error.name || "Error"); return r; }
            }))).map(safeResume)
        });

    } catch (error) {
        console.error(
            "Get resumes error:",
            error.message
        );

        res.status(500).json({
            success: false,
            message: "Failed to retrieve resumes"
        });
    }
};


// ---------------------------------------------
// GET SINGLE RESUME
// ---------------------------------------------
// A candidate can retrieve only their own resume.
const getResumeById = async (req, res) => {
    try {
        const resume = await Resume.findOne({
            _id: req.params.id,
            candidate: req.user._id
        });

        if (!resume) {
            return res.status(404).json({
                success: false,
                message: "Resume not found or access denied"
            });
        }

        res.status(200).json({
            success: true,
            data: safeResume(await refreshOutdatedResume(resume, req.user._id))
        });

    } catch (error) {
        console.error(
            "Get resume error:",
            error.message
        );

        res.status(500).json({
            success: false,
            message: "Failed to retrieve resume"
        });
    }
};


// ---------------------------------------------
// UPDATE RESUME
// ---------------------------------------------
// Updates only a resume belonging to the
// currently logged-in candidate.
const updateResume = async (req, res) => {
    try {
        const resumeId = req.params.id;
        if (await Application.exists({ candidate: req.user._id, resume: resumeId })) {
            return res.status(409).json({ success: false, message: "This resume belongs to a submitted application. Upload a new resume instead." });
        }

        // Prevent the client from changing ownership.
        const updateData = {};
        for (const key of ["candidateName", "email", "skills", "experience", "education", "resumeText", "jobDescription"]) {
            if (Object.hasOwn(req.body, key)) updateData[key] = req.body[key];
        }
        // Edits invalidate processing; users must upload/process again.
        if ("resumeText" in updateData && (typeof updateData.resumeText !== "string" || updateData.resumeText.length > MAX_TEXT_LENGTH)) {
            return res.status(400).json({ success: false, message: "Invalid resume text." });
        }
        updateData.status = "uploaded";
        updateData.ragStatus = "pending";
        updateData.ragAttempts = 0;
        updateData.ragNextAt = new Date();

        const updatedResume =
            await Resume.findOneAndUpdate(
                {
                    _id: resumeId,
                    candidate: req.user._id,
                    fileSize: null,
                    status: { $nin: ["processing"] },
                    ragStatus: { $ne: "indexing" },
                    ...neverSubmitted
                },
                updateData,
                {
                    new: true,
                    runValidators: true
                }
            );

        if (!updatedResume) {
            return res.status(404).json({
                success: false,
                message: "Resume is unavailable for editing. Upload a new version instead."
            });
        }

        res.status(200).json({
            success: true,
            message: "Resume updated successfully",
            data: safeResume(updatedResume)
        });

    } catch (error) {
        console.error(
            "Update resume error:",
            error.message
        );

        res.status(500).json({
            success: false,
            message: "Failed to update resume"
        });
    }
};


// ---------------------------------------------
// DELETE RESUME
// ---------------------------------------------
// Deletes only a resume belonging to the
// currently logged-in candidate.
const deleteResume = async (req, res) => {
    try {
        const resumeId = req.params.id;
        if (await Application.exists({ candidate: req.user._id, resume: resumeId })) {
            return res.status(409).json({ success: false, message: "This resume belongs to a submitted application. Upload a new resume instead." });
        }

        const deletedResume =
            await Resume.findOneAndDelete({
                _id: resumeId,
                candidate: req.user._id,
                status: { $ne: "processing" },
                ragStatus: { $ne: "indexing" },
                ...neverSubmitted
            });

        if (!deletedResume) {
            return res.status(404).json({
                success: false,
                message: "Resume not found or access denied"
            });
        }

        res.status(200).json({
            success: true,
            message: "Resume deleted successfully",
            data: safeResume(deletedResume)
        });

    } catch (error) {
        console.error(
            "Delete resume error:",
            error.message
        );

        res.status(500).json({
            success: false,
            message: "Failed to delete resume"
        });
    }
};


async function downloadResume(req, res) {
    try {
        const doc = await Resume.findOne({ _id: req.params.id, candidate: req.user._id }).select("+originalFile");
        return sendOriginal(res, doc);
    } catch (error) {
        return res.status(error.name === "CastError" ? 400 : 500).json({ success: false, message: "Could not download resume." });
    }
}

async function labelResume(req, res) {
    const label = typeof req.body?.label === "string" ? req.body.label.trim() : "";
    if (!label || label.length > 120 || /[\x00-\x1f\x7f]/.test(label)) {
        return res.status(400).json({ success: false, message: "Enter a resume label of 1–120 characters." });
    }
    try {
        if (await Application.exists({ candidate: req.user._id, resume: req.params.id })) {
            return res.status(409).json({ success: false, message: "This resume has already been submitted. Upload the original file as a new resume instead." });
        }
        const doc = await Resume.findOneAndUpdate({ _id: req.params.id, candidate: req.user._id,
            fileName: { $in: [null, ""] }, fileSize: { $in: [null, 0] }, ...neverSubmitted }, { $set: { legacyLabel: label } }, { new: true, runValidators: true });
        if (!doc) return res.status(404).json({ success: false, message: "Only your older text-only resumes can be named." });
        return res.json({ success: true, data: safeResume(doc) });
    } catch (error) {
        return res.status(error.name === "CastError" ? 400 : 500).json({ success: false, message: "Could not save resume label." });
    }
}

module.exports = {
    labelResume,
    downloadResume,
    createResume,
    getResumes,
    getResumeById,
    updateResume,
    deleteResume
};