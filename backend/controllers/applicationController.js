// ---------------------------------------------
// IMPORT MODELS
// ---------------------------------------------

const Application = require("../models/Application");

const JobDescription = require("../models/JobDescription");

const CandidateProfile = require("../models/CandidateProfile");

const Resume = require("../models/Resume");

const Match = require("../models/Match");
const mongoose = require("mongoose");
const { selectedResumeFilter, sendOriginal } = require("../services/resumeLibraryService");
const { canApply, workflowError, decisionPlan, notification } = require("../services/workflowRules");
const { expireDueJobs, getProgress, kickWorkflow } = require("../services/recruitmentService");



// ---------------------------------------------
// APPLY FOR A JOB
// ---------------------------------------------

const applyForJob = async (req, res) => {

    try {

        const {
            jobId, resumeId
        } = req.body;



        if (!jobId) {
            return res.status(400).json({
                success: false,
                message: "Job ID is required."
            });
        }



        if (!mongoose.isObjectIdOrHexString(jobId) || !mongoose.isObjectIdOrHexString(resumeId)) {
            return res.status(400).json({ success: false, code: "RESUME_SELECTION_REQUIRED",
                message: "Select one of your processed resumes before applying." });
        }

        const job = await JobDescription.findById(jobId);



        if (!job) {
            return res.status(404).json({
                success: false,
                message: "Job not found."
            });
        }



        if (!canApply(job)) {
            return res.status(409).json({ success: false, code: "APPLICATIONS_CLOSED", message: "Applications are no longer open for this job." });
        }

        const existingApplication = await Application.findOne({
            candidate: req.user._id,
            job: jobId
        });



        if (existingApplication) {
            return res.status(409).json({
                success: false,
                message: "You have already applied for this job."
            });
        }



        const candidateProfile = await CandidateProfile.findOne({
            user: req.user._id
        });



        let application;
        // Application submission and job closure serialize on the same job document.
        // Atlas replica-set transactions ensure no new application slips in after closing.
        await mongoose.connection.transaction(async session => {
            const currentJob = await JobDescription.findById(jobId).session(session);
            if (!canApply(currentJob)) throw workflowError(409, "Applications are no longer open for this job.", "APPLICATIONS_CLOSED");
            const gate = await JobDescription.updateOne({ _id: currentJob._id, jobStatus: "Open", applicationDeadline: currentJob.applicationDeadline },
                { $inc: { applicationGateVersion: 1 } }, { session, timestamps: false });
            if (!gate.matchedCount || !canApply(currentJob)) throw workflowError(409, "Applications are no longer open for this job.", "APPLICATIONS_CLOSED");
            // Require exactly the resume selected by this candidate. Updating a
            // private counter in this transaction also serializes with edits/deletion.
            const candidateResume = await Resume.findOneAndUpdate(selectedResumeFilter(resumeId, req.user._id),
                { $inc: { applicationVersion: 1 } }, { session, new: true, timestamps: false }).select("_id");
            if (!candidateResume) throw workflowError(400, "The selected resume is unavailable or not processed. Choose a ready resume from your library.", "RESUME_REQUIRED");
            [application] = await Application.create([{
                candidate: req.user._id, job: currentJob._id, candidateProfile: candidateProfile?._id || null,
                resume: candidateResume._id, status: "Applied", analysisStatus: "pending",
                notifications: [notification(currentJob, "Applied", "submitted")]
            }], { session });
        });
        kickWorkflow();

        res.status(201).json({
            success: true,
            message: "Application submitted successfully.",
            data: { _id: application._id, job: application.job, resume: application.resume, status: application.status, createdAt: application.createdAt }
        });



    } catch (error) {

        if (error.code === 11000) return res.status(409).json({ success: false, message: "You have already applied for this job." });
        if (error.status) return res.status(error.status).json({ success: false, code: error.code, message: error.message });
        console.error(
            "Apply for job error:",
            error.message
        );

        res.status(500).json({
            success: false,
            message: "Failed to submit application."
        });

    }

};



// ---------------------------------------------
// GET MY APPLICATIONS
// ---------------------------------------------

const getMyApplications = async (req, res) => {

    try {

        const applications = await Application.find({
            candidate: req.user._id
        })
            .populate(
                "job",
                "title company description minimumExperience education"
            )
            .populate(
                "resume",
                "candidateName email skills experience education status fileName legacyLabel fileSize fileType createdAt"
            )
            .sort({
                createdAt: -1
            });



        res.status(200).json({
            success: true,
            message: "Applications fetched successfully.",
            data: applications
        });



    } catch (error) {

        console.error(
            "Get my applications error:",
            error.message
        );

        res.status(500).json({
            success: false,
            message: "Failed to fetch applications."
        });

    }

};



// ---------------------------------------------
// GET HR APPLICATIONS
// ---------------------------------------------

const getHRApplications = async (req, res) => {

    try {

        await expireDueJobs(req.user.company);
        kickWorkflow();
        const jobs = await JobDescription.find({
            company: req.user.company
        }).select("_id");



        const jobIds = jobs.map(
            (job) => job._id
        );



        const applications = await Application.find({
            job: {
                $in: jobIds
            }
        })
            .populate(
                "candidate",
                "name email"
            )
            .populate(
                "candidateProfile",
                "phone location bio skills education experience projects certifications linkedin github"
            )
            .populate(
                "resume",
                "candidateName email skills experience education resumeText matchScore status fileName legacyLabel fileSize fileType createdAt"
            )
            .populate(
                "job",
                "title company description minimumExperience education responsibilities jobStatus recruitmentCompletedAt"
            )
            .sort({
                createdAt: -1
            });



        res.status(200).json({
            success: true,
            message: "HR applications fetched successfully.",
            data: applications
        });



    } catch (error) {

        console.error(
            "Get HR applications error:",
            error.message
        );

        res.status(500).json({
            success: false,
            message: "Failed to fetch applications."
        });

    }

};



// ---------------------------------------------
// GET HR CANDIDATE ANALYSIS
// ---------------------------------------------

const getHRCandidateAnalysis = async (req, res) => {

    try {

        const {
            applicationId
        } = req.params;



        if (!applicationId) {
            return res.status(400).json({
                success: false,
                message: "Application ID is required."
            });
        }



        const application =
            await Application.findById(applicationId)
                .populate(
                    "candidate",
                    "name email"
                )
                .populate(
                    "candidateProfile",
                    "phone location bio skills education experience projects certifications linkedin github"
                )
                .populate(
                    "resume",
                    "candidateName email skills experience education projects certifications resumeText matchScore status fileName legacyLabel fileSize fileType createdAt"
                )
                .populate(
                    "job",
                    "title company description responsibilities location workMode employmentType salary contractPeriod minimumExperience education applicationDeadline jobStatus"
                );



        if (!application) {
            return res.status(404).json({
                success: false,
                message: "Application not found."
            });
        }



        if (
            !application.job ||
            application.job.company !== req.user.company
        ) {
            return res.status(403).json({
                success: false,
                message:
                    "You are not authorized to view this candidate analysis."
            });
        }



        const match = await Match.findOne({
            applicationId: application._id,
            resumeId: application.resume
                ? application.resume._id
                : null,
            jobId: application.job
                ? application.job._id
                : null
        });



        if (!match) {
            return res.status(404).json({
                success: false,
                message:
                    "Candidate analysis is not available yet. Match the candidate first."
            });
        }



        return res.status(200).json({

            success: true,

            message:
                "HR candidate analysis fetched successfully.",

            data: {

                application: {

                    id:
                        application._id,

                    status:
                        application.status,

                    appliedAt:
                        application.createdAt
                },



                candidate: {

                    id:
                        application.candidate
                            ? application.candidate._id
                            : null,

                    name:
                        application.candidate
                            ? application.candidate.name
                            : null,

                    email:
                        application.candidate
                            ? application.candidate.email
                            : null
                },



                candidateProfile:
                    application.candidateProfile,



                resume:
                    application.resume,



                job: {

                    id:
                        application.job
                            ? application.job._id
                            : null,

                    title:
                        application.job
                            ? application.job.title
                            : null,

                    company:
                        application.job
                            ? application.job.company
                            : null,

                    description:
                        application.job
                            ? application.job.description
                            : null,

                    responsibilities:
                        application.job
                            ? application.job.responsibilities
                            : [],

                    location:
                        application.job
                            ? application.job.location
                            : null,

                    workMode:
                        application.job
                            ? application.job.workMode
                            : null,

                    employmentType:
                        application.job
                            ? application.job.employmentType
                            : null,

                    salary:
                        application.job
                            ? application.job.salary
                            : null,

                    contractPeriod:
                        application.job
                            ? application.job.contractPeriod
                            : null,

                    minimumExperience:
                        application.job
                            ? application.job.minimumExperience
                            : null,

                    education:
                        application.job
                            ? application.job.education
                            : null,

                    applicationDeadline:
                        application.job
                            ? application.job.applicationDeadline
                            : null,

                    jobStatus:
                        application.job
                            ? application.job.jobStatus
                            : null
                },



                match: {

                    id:
                        match._id,

                    applicationId:
                        match.applicationId,

                    resumeId:
                        match.resumeId,

                    jobId:
                        match.jobId,

                    traditionalScore:
                        match.traditionalScore,

                    requiredSkillsScore:
                        match.requiredSkillsScore,

                    preferredSkillsScore:
                        match.preferredSkillsScore,

                    experienceScore:
                        match.experienceScore,

                    educationScore:
                        match.educationScore,

                    aiScore:
                        match.aiScore,

                    keywordScore:
                        match.keywordScore,

                    semanticScore:
                        match.semanticScore,

                    finalScore:
                        match.finalScore,

                    matchedRequiredSkills:
                        match.matchedRequiredSkills,

                    missingRequiredSkills:
                        match.missingRequiredSkills,

                    aiMatchedWords:
                        match.aiMatchedWords
                }

            }

        });



    } catch (error) {

        console.error(
            "Get HR candidate analysis error:",
            error.message
        );

        return res.status(500).json({
            success: false,
            message:
                "Failed to fetch HR candidate analysis."
        });

    }

};




const getCandidateFeedback = async (req, res) => {
    try {
        const { applicationId } = req.params;

        if (!applicationId) {
            return res.status(400).json({
                success: false,
                message: "Application ID is required."
            });
        }

        const application = await Application.findOne({
            _id: applicationId,
            candidate: req.user._id
        })
            .populate(
                "job",
                "title company description responsibilities location workMode employmentType salary contractPeriod minimumExperience education applicationDeadline jobStatus"
            )
            .populate(
                "resume",
                "skills experience education status"
            );

        if (!application) {
            return res.status(404).json({
                success: false,
                message: "Application not found."
            });
        }

        if (!application.resume || !application.job) {
            return res.status(409).json({
                success: false,
                message: "The application does not have a linked resume or job."
            });
        }

        const match = await Match.findOne({
            applicationId: application._id,
            resumeId: application.resume._id,
            jobId: application.job._id
        });

        if (!match || match.matchStatus !== "current" || application.analysisStatus !== "complete") {
    return res.status(404).json({
        success: false,
        code: "FEEDBACK_PENDING",
        message: application.analysisStatus === "failed" ? "AI feedback is unavailable for this application. HR can review your application manually." : "Your application has not been analyzed yet. AI feedback will be available after the evaluation is complete."
    });
}

        const matchedSkills = Array.isArray(match.matchedRequiredSkills)
            ? match.matchedRequiredSkills
            : [];

        const missingSkills = Array.isArray(match.missingRequiredSkills)
            ? match.missingRequiredSkills
            : [];

        const aiMatchedWords = Array.isArray(match.aiMatchedWords)
            ? match.aiMatchedWords
            : [];

        const candidateSkills = Array.isArray(application.resume.skills)
            ? application.resume.skills
            : [];

        // Use the match results as the source of truth for skill gaps.
        const skillsToImprove = missingSkills.map((skill) => ({
            skill,
            recommendation: `Build practical experience with ${skill} and add a relevant project to your portfolio.`
        }));

        const feedbackSummary = missingSkills.length > 0
            ? `You matched ${matchedSkills.length} required skill(s). Focus on developing ${missingSkills.length} additional skill(s) to improve your fit for this role.`
            : "You have no missing required skills recorded for this evaluation. Review the job requirements and continue strengthening your practical experience.";

        return res.status(200).json({
            success: true,
            message: "Candidate feedback fetched successfully.",
            data: {
                application: {
                    id: application._id,
                    status: application.status,
                    appliedAt: application.createdAt
                },
                job: {
                    id: application.job._id,
                    title: application.job.title,
                    company: application.job.company,
                    description: application.job.description,
                    responsibilities: application.job.responsibilities,
                    location: application.job.location,
                    workMode: application.job.workMode,
                    employmentType: application.job.employmentType,
                    salary: application.job.salary,
                    contractPeriod: application.job.contractPeriod,
                    minimumExperience: application.job.minimumExperience,
                    education: application.job.education,
                    applicationDeadline: application.job.applicationDeadline
                },
                feedback: {
                    summary: feedbackSummary,
                    candidateSkills,
                    matchedSkills,
                    missingSkills,
                    skillsToImprove,
                    aiMatchedWords
                },
                match: {
                    status: "evaluated"
                }
            }
        });
    } catch (error) {
        console.error(
            "Get candidate feedback error:",
            error.message
        );

        return res.status(500).json({
            success: false,
            message: "Failed to fetch candidate feedback."
        });
    }
};




// ---------------------------------------------
// GET HR CANDIDATE RANKING
// ---------------------------------------------

const getHRCandidateRanking = async (req, res) => {

    try {

        const {
            jobId
        } = req.params;



        if (!jobId) {
            return res.status(400).json({
                success: false,
                message: "Job ID is required."
            });
        }



        await expireDueJobs(req.user.company);
        const job = await JobDescription.findById(jobId).select(
            "title company description responsibilities location workMode employmentType salary contractPeriod minimumExperience education applicationDeadline jobStatus closedAt closureReason recruitmentCompletedAt"
        );



        if (!job) {
            return res.status(404).json({
                success: false,
                message: "Job not found."
            });
        }



        if (job.company !== req.user.company) {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to view this job ranking."
            });
        }



        kickWorkflow();
        const workflow = await getProgress(job);
        const applications = await Application.find({
            job: job._id
        })
            .populate(
                "candidate",
                "name email"
            )
            .populate(
                "candidateProfile",
                "phone location bio skills education experience projects certifications linkedin github"
            )
            .populate(
                "resume",
                "candidateName email skills experience education status matchScore fileName legacyLabel fileSize fileType createdAt"
            )
            .sort({
                createdAt: 1
            });



        const applicationIds = applications.map(
            (application) => application._id
        );



        const matches = await Match.find({
            applicationId: {
                $in: applicationIds
            },
            jobId: job._id
        });



        const matchMap = new Map(
            matches.map(
                (match) => [
                    match.applicationId.toString(),
                    match
                ]
            )
        );



        const ranking = applications

            .map((application) => {

                const storedMatch = matchMap.get(application._id.toString());
                const match = storedMatch && storedMatch.matchStatus === "current" && application.analysisStatus === "complete" ? storedMatch : null;

                return {

                    application: {

                        id:
                            application._id,

                        status:
                            application.status,

                        analysisStatus: application.analysisStatus || "pending",
                        interview: application.interview || null,
                        appliedAt:
                            application.createdAt
                    },



                    candidate: {

                        id:
                            application.candidate
                                ? application.candidate._id
                                : null,

                        name:
                            application.candidate
                                ? application.candidate.name
                                : null,

                        email:
                            application.candidate
                                ? application.candidate.email
                                : null
                    },



                    candidateProfile:
                        application.candidateProfile,



                    resume:
                        application.resume,



                    match: match

                        ? {

                            id:
                                match._id,

                            traditionalScore:
                                match.traditionalScore,

                            requiredSkillsScore:
                                match.requiredSkillsScore,

                            preferredSkillsScore:
                                match.preferredSkillsScore,

                            experienceScore:
                                match.experienceScore,

                            educationScore:
                                match.educationScore,

                            aiScore:
                                match.aiScore,

                            keywordScore:
                                match.keywordScore,

                            semanticScore:
                                match.semanticScore,

                            finalScore:
                                match.finalScore,

                            // IMPORTANT:
                            // Expose the actual persisted
                            // Match status.
                            //
                            // "current" = match is based on
                            // current job/resume data.
                            //
                            // "stale" = relevant data changed
                            // after the match was generated.

                            matchStatus:
                                match.matchStatus,

                            matchedRequiredSkills:
                                match.matchedRequiredSkills,

                            missingRequiredSkills:
                                match.missingRequiredSkills,

                            aiMatchedWords:
                                match.aiMatchedWords

                        }

                        : null

                };

            })



            // ---------------------------------------------
            // SORT BY FINAL SCORE
            // ---------------------------------------------

            .sort((a, b) => {
                if (a.match && !b.match) return -1;
                if (!a.match && b.match) return 1;
                return a.match && b.match ? Number(b.match.finalScore) - Number(a.match.finalScore) : 0;
            })
            .map((candidate, index) => ({ rank: candidate.match ? index + 1 : null, ...candidate }));

        return res.status(200).json({

            success: true,

            message:
                "Candidate ranking fetched successfully.",

            data: {

                job: {

                    id:
                        job._id,

                    title:
                        job.title,

                    company:
                        job.company,

                    description:
                        job.description,

                    responsibilities:
                        job.responsibilities,

                    location:
                        job.location,

                    workMode:
                        job.workMode,

                    employmentType:
                        job.employmentType,

                    salary:
                        job.salary,

                    contractPeriod:
                        job.contractPeriod,

                    minimumExperience:
                        job.minimumExperience,

                    education:
                        job.education,

                    applicationDeadline:
                        job.applicationDeadline,

                    jobStatus:
                        job.jobStatus

                },



                workflow,
                totalApplicants:
                    ranking.length,



                rankedCandidates:
                    ranking

            }

        });



    } catch (error) {

        console.error(
            "Get HR candidate ranking error:",
            error.message
        );

        return res.status(500).json({

            success: false,

            message:
                "Failed to fetch candidate ranking."

        });

    }

};



// ---------------------------------------------
// UPDATE APPLICATION STATUS
// ---------------------------------------------

const updateApplicationStatus = async (req, res) => {
    try {
        let changed = false;
        await mongoose.connection.transaction(async session => {
            const application = await Application.findById(req.params.applicationId).session(session);
            if (!application) throw workflowError(404, "Application not found.");
            const job = await JobDescription.findOne({ _id: application.job, company: req.user.company }).session(session);
            if (!req.user.company || !job) throw workflowError(403, "You are not authorized to update this application.");
            const progress = await getProgress(job, session);
            const plan = decisionPlan(application, job, req.body, progress);
            if (!plan) return;
            const gate = await JobDescription.updateOne({ _id: job._id, jobStatus: "Closed", recruitmentCompletedAt: null },
                { $inc: { applicationGateVersion: 1 } }, { session, timestamps: false });
            if (!gate.matchedCount) throw workflowError(409, "Recruitment has already been completed.");
            const record = { status: plan.status, decidedBy: req.user._id, decisionAt: new Date(), manualReviewReason: plan.manualReviewReason };
            record.interview = plan.interview;
            const result = await Application.updateOne({ _id: application._id, status: application.status, updatedAt: application.updatedAt },
                { $set: record, $push: { notifications: notification(job, plan.status, plan.type, plan.interview) } },
                { session, runValidators: true });
            if (!result.matchedCount) throw workflowError(409, "Application changed. Refresh and try again.");
            changed = true;
        });
        if (changed) kickWorkflow();
        return res.json({ success: true, message: changed ? "Decision saved. Candidate notification created." : "No changes to application status." });
    } catch (error) {
        return res.status(error.status || (error.name === "CastError" ? 400 : 500)).json({
            success: false, code: error.code, message: error.status ? error.message : "Failed to update application status."
        });
    }
};

// ---------------------------------------------
// EXPORT CONTROLLERS
// ---------------------------------------------

// HR can download the exact submitted file only for an application to their own company.
async function downloadApplicationResume(req, res) {
    try {
        if (!req.user.company) return res.status(403).json({ success: false, message: "Company access required." });
        const application = await Application.findById(req.params.applicationId).select("job candidate resume");
        if (!application || !(await JobDescription.exists({ _id: application.job, company: req.user.company }))) {
            return res.status(404).json({ success: false, message: "Application not found." });
        }
        const doc = await Resume.findOne({ _id: application.resume, candidate: application.candidate }).select("+originalFile");
        return sendOriginal(res, doc);
    } catch (error) {
        return res.status(error.name === "CastError" ? 400 : 500).json({ success: false, message: "Could not download the submitted resume." });
    }
}

module.exports = {
    downloadApplicationResume,

    applyForJob,

    getMyApplications,

    getHRApplications,

    getHRCandidateAnalysis,

    getCandidateFeedback,

    getHRCandidateRanking,

    updateApplicationStatus

};