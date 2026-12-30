// =====================================================
// JOB DESCRIPTION CONTROLLER
// =====================================================

const JobDescription = require("../models/JobDescription");
const Match = require("../models/Match");
const Application = require("../models/Application");
const { parseDeadline, canApply, deadlinePassed, jobTransition, workflowError } = require("../services/workflowRules");
const { expireDueJobs, getCompanyProgress, kickWorkflow } = require("../services/recruitmentService");

const {
    indexDocument
} = require("../services/aiService");


// =====================================================
// HELPER: GET HR COMPANY
// =====================================================
// The company always comes from the authenticated HR.
// We never trust company information from req.body.
// =====================================================

const getHRCompany = (req) => {
    return req.user.company
        ? req.user.company.trim()
        : "";
};


// =====================================================
// HELPER: NORMALIZE STRING ARRAY
// =====================================================

const normalizeStringArray = (value) => {

    if (!Array.isArray(value)) {
        return [];
    }

    return value
        .map((item) => String(item).trim())
        .filter((item) => item.length > 0);
};


// =====================================================
// HELPER: VALIDATE APPLICATION DEADLINE
// =====================================================

const parseApplicationDeadline = parseDeadline;


// =====================================================
// CREATE JOB DESCRIPTION
// =====================================================

const createJobDescription = async (req, res) => {

    try {

        // ---------------------------------------------
        // GET HR COMPANY
        // ---------------------------------------------

        const company = getHRCompany(req);

        if (!company) {
            return res.status(400).json({
                success: false,
                message: "HR company information is required."
            });
        }


        // ---------------------------------------------
        // READ REQUEST BODY
        // ---------------------------------------------

        const {
            title,
            description,
            responsibilities,
            location,
            workMode,
            employmentType,
            salary,
            contractPeriod,
            minimumExperience,
            education,
            applicationDeadline,
            requiredSkills,
            preferredSkills,
            evaluationCriteria,
            internalNotes,
            jobStatus
        } = req.body;


        // ---------------------------------------------
        // REQUIRED FIELD VALIDATION
        // ---------------------------------------------

        if (!title || !title.trim()) {
            return res.status(400).json({
                success: false,
                message: "Job title is required."
            });
        }

        if (!description || !description.trim()) {
            return res.status(400).json({
                success: false,
                message: "Job description is required."
            });
        }


        // ---------------------------------------------
        // EXPERIENCE VALIDATION
        // ---------------------------------------------

        const experience =
            minimumExperience === undefined ||
            minimumExperience === null ||
            minimumExperience === ""
                ? 0
                : Number(minimumExperience);

        if (
            Number.isNaN(experience) ||
            experience < 0
        ) {
            return res.status(400).json({
                success: false,
                message:
                    "Minimum experience must be a valid non-negative number."
            });
        }


        // ---------------------------------------------
        // APPLICATION DEADLINE
        // ---------------------------------------------

        const parsedDeadline =
            parseApplicationDeadline(applicationDeadline);

        if (parsedDeadline === "INVALID_DATE") {
            return res.status(400).json({
                success: false,
                message:
                    "Application deadline must be a valid date."
            });
        }


        // ---------------------------------------------
        // JOB STATUS
        // ---------------------------------------------

        const allowedJobStatuses = [
            "Draft",
            "Open",
            "Closed"
        ];

        const finalJobStatus =
            jobStatus || "Draft";

        if (!allowedJobStatuses.includes(finalJobStatus) || finalJobStatus === "Closed") {
            return res.status(400).json({
                success: false,
                message: "Invalid job status."
            });
        }


        // ---------------------------------------------
        // CREATE JOB
        // ---------------------------------------------

        if (finalJobStatus === "Open" && (!parsedDeadline || parsedDeadline <= new Date())) {
            return res.status(400).json({ success: false, message: "Set a future application deadline before opening applications." });
        }

        const job = await JobDescription.create({

            title: title.trim(),

            company: company,

            description: description.trim(),

            responsibilities:
                normalizeStringArray(responsibilities),

            location:
                location
                    ? location.trim()
                    : "",

            workMode:
                workMode || "On-site",

            employmentType:
                employmentType || "Full-time",

            salary:
                salary
                    ? salary.trim()
                    : "",

            contractPeriod:
                contractPeriod
                    ? contractPeriod.trim()
                    : "",

            minimumExperience:
                experience,

            education:
                education
                    ? education.trim()
                    : "",

            applicationDeadline:
                parsedDeadline,

            requiredSkills:
                normalizeStringArray(requiredSkills),

            preferredSkills:
                normalizeStringArray(preferredSkills),

            evaluationCriteria:
                normalizeStringArray(evaluationCriteria),

            internalNotes:
                internalNotes
                    ? internalNotes.trim()
                    : "",

            jobStatus:
                finalJobStatus,

            processingStatus:
                "created"
        });


        // ---------------------------------------------
        // RAG INDEXING
        // ---------------------------------------------

        try {

            await indexDocument(
                job._id.toString(),
                job.description,
                {
                    type: "job",
                    company: job.company,
                    title: job.title
                }
            );

            job.processingStatus = "processed";

            await job.save();

        } catch (ragError) {

            console.error(
                "RAG job indexing error:",
                ragError.message
            );

            job.processingStatus = "failed";

            await job.save();

            return res.status(500).json({
                success: false,
                message:
                    "Job was created, but RAG indexing failed.",
                data: {
                    jobId: job._id,
                    processingStatus:
                        job.processingStatus
                }
            });
        }


        // ---------------------------------------------
        // SUCCESS RESPONSE
        // ---------------------------------------------

        return res.status(201).json({
            success: true,
            message:
                "Job description created and indexed successfully.",
            data: job
        });

    } catch (error) {

        console.error(
            "Create job description error:",
            error.message
        );

        return res.status(500).json({
            success: false,
            message:
                "Failed to create job description."
        });
    }
};


// =====================================================
// GET ALL JOB DESCRIPTIONS
// =====================================================
// HR:
//     Full job information.
//
// Candidate:
//     Candidate-safe information.
//
// Authentication is required at the route level.
// =====================================================

const getJobDescriptions = async (req, res) => {

    try {

        // ---------------------------------------------
        // CANDIDATE VIEW
        // ---------------------------------------------

        if (req.user.role === "candidate") {

            const jobs =
                await JobDescription
                    .find({
                        jobStatus: "Open"
                    })
                    .select(
                        "title company description responsibilities location workMode employmentType salary contractPeriod minimumExperience education applicationDeadline jobStatus createdAt updatedAt"
                    )
                    .sort({
                        createdAt: -1
                    });

            return res.status(200).json({
                success: true,
                message:
                    "Candidate jobs fetched successfully.",
                data: jobs.filter(job => canApply(job))
            });
        }


        // ---------------------------------------------
        // HR VIEW
        // ---------------------------------------------

        if (req.user.role === "hr") {

            const company =
                getHRCompany(req);

            if (!company) {
                return res.status(400).json({
                    success: false,
                    message:
                        "HR company information is required."
                });
            }

            await expireDueJobs(company);
            kickWorkflow();
            const jobs =
                await JobDescription
                    .find({
                        company: company
                    })
                    .sort({
                        createdAt: -1
                    });

            return res.status(200).json({
                success: true,
                message:
                    "HR job descriptions fetched successfully.",
                data: await getCompanyProgress(jobs)
            });
        }


        // ---------------------------------------------
        // UNKNOWN ROLE
        // ---------------------------------------------

        return res.status(403).json({
            success: false,
            message: "Access denied."
        });

    } catch (error) {

        console.error(
            "Get job descriptions error:",
            error.message
        );

        return res.status(500).json({
            success: false,
            message:
                "Failed to fetch job descriptions."
        });
    }
};


// =====================================================
// GET CANDIDATE-SAFE JOBS
// =====================================================
// Only OPEN jobs are visible to candidates.
// HR-only evaluation information is excluded.
// =====================================================

const getCandidateJobs = async (req, res) => {

    try {

        const jobs =
            await JobDescription
                .find({
                    jobStatus: "Open"
                })
                .select(
                    "title company description responsibilities location workMode employmentType salary contractPeriod minimumExperience education applicationDeadline jobStatus createdAt updatedAt"
                )
                .sort({
                    createdAt: -1
                });

        return res.status(200).json({
            success: true,
            message:
                "Candidate jobs fetched successfully.",
            data: jobs.filter(job => canApply(job))
        });

    } catch (error) {

        console.error(
            "Get candidate jobs error:",
            error.message
        );

        return res.status(500).json({
            success: false,
            message:
                "Failed to fetch available jobs."
        });
    }
};


// =====================================================
// GET JOB DESCRIPTION BY ID
// =====================================================
// HR:
//     Can see complete job.
//
// Candidate:
//     Can see only safe information.
//
// Candidate can only see OPEN jobs.
// =====================================================

const getJobDescriptionById = async (req, res) => {

    try {

        const job =
            await JobDescription.findById(
                req.params.id
            );

        if (!job) {
            return res.status(404).json({
                success: false,
                message:
                    "Job description not found."
            });
        }


        // ---------------------------------------------
        // CANDIDATE VIEW
        // ---------------------------------------------

        if (req.user.role === "candidate") {

            if (!canApply(job)) {
                return res.status(404).json({
                    success: false,
                    message:
                        "Job is not currently available."
                });
            }

            return res.status(200).json({
                success: true,
                message:
                    "Job description fetched successfully.",
                data: {

                    _id: job._id,

                    title: job.title,

                    company: job.company,

                    description: job.description,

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
                        job.jobStatus,

                    createdAt:
                        job.createdAt,

                    updatedAt:
                        job.updatedAt
                }
            });
        }


        // ---------------------------------------------
        // HR VIEW
        // ---------------------------------------------

        if (req.user.role === "hr") {

            const company =
                getHRCompany(req);

            if (
                !company ||
                job.company !== company
            ) {
                return res.status(403).json({
                    success: false,
                    message:
                        "You are not authorized to view this job."
                });
            }

            return res.status(200).json({
                success: true,
                message:
                    "Job description fetched successfully.",
                data: job
            });
        }


        return res.status(403).json({
            success: false,
            message: "Access denied."
        });

    } catch (error) {

        console.error(
            "Get job description error:",
            error.message
        );

        return res.status(500).json({
            success: false,
            message:
                "Failed to fetch job description."
        });
    }
};


// =====================================================
// UPDATE JOB DESCRIPTION
// =====================================================
// HR can update only jobs belonging to their company.
// =====================================================

const updateJobDescription = async (req, res) => {

    try {

        const jobId =
            req.params.id;

        const company =
            getHRCompany(req);

        if (!company) {
            return res.status(400).json({
                success: false,
                message:
                    "HR company information is required."
            });
        }


        await expireDueJobs(company);
        const existing = await JobDescription.findOne({ _id: jobId, company });
        if (!existing) return res.status(404).json({ success: false, message: "Job not found or access denied." });
        if (existing.jobStatus === "Closed") return res.status(409).json({ success: false, message: "Closed job requirements are locked for a fair evaluation." });

        // ---------------------------------------------
        // READ REQUEST BODY
        // ---------------------------------------------

        const {
            title,
            description,
            responsibilities,
            location,
            workMode,
            employmentType,
            salary,
            contractPeriod,
            minimumExperience,
            education,
            applicationDeadline,
            requiredSkills,
            preferredSkills,
            evaluationCriteria,
            internalNotes,
            jobStatus
        } = req.body;


        // ---------------------------------------------
        // BUILD SAFE UPDATE OBJECT
        // ---------------------------------------------

        const updateData = {};


        // ---------------------------------------------
        // MATCH INVALIDATION
        // ---------------------------------------------
        // These fields can affect candidate-job matching.
        // If any of them are changed, existing match results
        // are marked stale.
        // ---------------------------------------------

        const matchingFieldsChanged =
            title !== undefined ||
            description !== undefined ||
            responsibilities !== undefined ||
            minimumExperience !== undefined ||
            education !== undefined ||
            requiredSkills !== undefined ||
            preferredSkills !== undefined ||
            evaluationCriteria !== undefined;


        // ---------------------------------------------
        // TITLE
        // ---------------------------------------------

        if (title !== undefined) {

            if (!title || !title.trim()) {
                return res.status(400).json({
                    success: false,
                    message:
                        "Job title cannot be empty."
                });
            }

            updateData.title =
                title.trim();
        }


        // ---------------------------------------------
        // DESCRIPTION
        // ---------------------------------------------

        if (description !== undefined) {

            if (
                !description ||
                !description.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message:
                        "Job description cannot be empty."
                });
            }

            updateData.description =
                description.trim();
        }


        // ---------------------------------------------
        // RESPONSIBILITIES
        // ---------------------------------------------

        if (responsibilities !== undefined) {

            if (!Array.isArray(responsibilities)) {
                return res.status(400).json({
                    success: false,
                    message:
                        "Responsibilities must be an array."
                });
            }

            updateData.responsibilities =
                normalizeStringArray(
                    responsibilities
                );
        }


        // ---------------------------------------------
        // LOCATION
        // ---------------------------------------------

        if (location !== undefined) {

            updateData.location =
                location
                    ? location.trim()
                    : "";
        }


        // ---------------------------------------------
        // WORK MODE
        // ---------------------------------------------

        if (workMode !== undefined) {
            updateData.workMode =
                workMode;
        }


        // ---------------------------------------------
        // EMPLOYMENT TYPE
        // ---------------------------------------------

        if (employmentType !== undefined) {
            updateData.employmentType =
                employmentType;
        }


        // ---------------------------------------------
        // SALARY
        // ---------------------------------------------

        if (salary !== undefined) {

            updateData.salary =
                salary
                    ? salary.trim()
                    : "";
        }


        // ---------------------------------------------
        // CONTRACT PERIOD
        // ---------------------------------------------

        if (contractPeriod !== undefined) {

            updateData.contractPeriod =
                contractPeriod
                    ? contractPeriod.trim()
                    : "";
        }


        // ---------------------------------------------
        // MINIMUM EXPERIENCE
        // ---------------------------------------------

        if (minimumExperience !== undefined) {

            const experience =
                Number(minimumExperience);

            if (
                Number.isNaN(experience) ||
                experience < 0
            ) {
                return res.status(400).json({
                    success: false,
                    message:
                        "Minimum experience must be a valid non-negative number."
                });
            }

            updateData.minimumExperience =
                experience;
        }


        // ---------------------------------------------
        // EDUCATION
        // ---------------------------------------------

        if (education !== undefined) {

            updateData.education =
                education
                    ? education.trim()
                    : "";
        }


        // ---------------------------------------------
        // APPLICATION DEADLINE
        // ---------------------------------------------

        if (applicationDeadline !== undefined) {

            const parsedDeadline =
                parseApplicationDeadline(
                    applicationDeadline
                );

            if (
                parsedDeadline ===
                "INVALID_DATE"
            ) {
                return res.status(400).json({
                    success: false,
                    message:
                        "Application deadline must be a valid date."
                });
            }

            updateData.applicationDeadline =
                parsedDeadline;
        }


        // ---------------------------------------------
        // REQUIRED SKILLS
        // ---------------------------------------------

        if (requiredSkills !== undefined) {

            if (!Array.isArray(requiredSkills)) {
                return res.status(400).json({
                    success: false,
                    message:
                        "Required skills must be an array."
                });
            }

            updateData.requiredSkills =
                normalizeStringArray(
                    requiredSkills
                );
        }


        // ---------------------------------------------
        // PREFERRED SKILLS
        // ---------------------------------------------

        if (preferredSkills !== undefined) {

            if (!Array.isArray(preferredSkills)) {
                return res.status(400).json({
                    success: false,
                    message:
                        "Preferred skills must be an array."
                });
            }

            updateData.preferredSkills =
                normalizeStringArray(
                    preferredSkills
                );
        }


        // ---------------------------------------------
        // EVALUATION CRITERIA
        // ---------------------------------------------

        if (evaluationCriteria !== undefined) {

            if (!Array.isArray(evaluationCriteria)) {
                return res.status(400).json({
                    success: false,
                    message:
                        "Evaluation criteria must be an array."
                });
            }

            updateData.evaluationCriteria =
                normalizeStringArray(
                    evaluationCriteria
                );
        }


        // ---------------------------------------------
        // INTERNAL NOTES
        // ---------------------------------------------

        if (internalNotes !== undefined) {

            updateData.internalNotes =
                internalNotes
                    ? internalNotes.trim()
                    : "";
        }


        // ---------------------------------------------
        // JOB STATUS
        // ---------------------------------------------

        if (jobStatus !== undefined && jobStatus !== existing.jobStatus) {
            return res.status(409).json({ success: false, message: "Use the job's publish, pause, resume or close action to change application status." });
        }
        if (existing.jobStatus === "Open" && !canApply({ jobStatus: "Open", applicationDeadline: updateData.applicationDeadline !== undefined ? updateData.applicationDeadline : existing.applicationDeadline })) {
            return res.status(400).json({ success: false, message: "Open jobs require a future application deadline." });
        }

        // ---------------------------------------------
        // FIND AND UPDATE OWN JOB
        // ---------------------------------------------

        const updatedJob =
            await JobDescription.findOneAndUpdate(

                {
                    _id: jobId,
                    company: company,
                    jobStatus: existing.jobStatus,
                    updatedAt: existing.updatedAt
                },

                updateData,

                {
                    new: true,
                    runValidators: true
                }
            );


        if (!updatedJob) {
            return res.status(404).json({
                success: false,
                message:
                    "Job not found or access denied."
            });
        }


        // ---------------------------------------------
        // MARK EXISTING MATCHES AS STALE
        // ---------------------------------------------
        // The old score was calculated against the
        // previous version of the job.
        //
        // We keep the old Match record for history,
        // but mark it stale so it is not considered
        // the current evaluation.
        // ---------------------------------------------

        if (matchingFieldsChanged) {

            await Match.updateMany(
                {
                    jobId: updatedJob._id
                },
                {
                    $set: {
                        matchStatus: "stale"
                    }
                }
            );
        }


        // ---------------------------------------------
        // RE-INDEX JOB IF DESCRIPTION CHANGED
        // ---------------------------------------------

        if (
            updateData.description !==
            undefined
        ) {

            try {

                await indexDocument(
                    updatedJob._id.toString(),
                    updatedJob.description,
                    {
                        type: "job",
                        company: updatedJob.company,
                        title: updatedJob.title
                    }
                );

                updatedJob.processingStatus =
                    "processed";

                await updatedJob.save();

            } catch (ragError) {

                console.error(
                    "RAG job re-indexing error:",
                    ragError.message
                );

                updatedJob.processingStatus =
                    "failed";

                await updatedJob.save();

                return res.status(500).json({
                    success: false,
                    message:
                        "Job updated, but RAG re-indexing failed.",
                    data: {
                        jobId:
                            updatedJob._id,
                        processingStatus:
                            updatedJob.processingStatus
                    }
                });
            }
        }


        // ---------------------------------------------
        // SUCCESS RESPONSE
        // ---------------------------------------------

        return res.status(200).json({
            success: true,
            message:
                "Job description updated successfully.",
            data: updatedJob
        });

    } catch (error) {

        console.error(
            "Update job description error:",
            error.message
        );

        return res.status(500).json({
            success: false,
            message:
                "Failed to update job description."
        });
    }
};


// =====================================================
// UPDATE JOB STATUS
// =====================================================
// Dedicated endpoint for:
// Draft → Open → Closed
// =====================================================

const updateJobStatus = async (req, res) => {
    try {
        const company = getHRCompany(req);
        if (!company) throw workflowError(403, "HR company information is required.");
        await expireDueJobs(company);
        const job = await JobDescription.findOne({ _id: req.params.id, company });
        if (!job) throw workflowError(404, "Job not found or access denied.");
        const changes = jobTransition(job, req.body.jobStatus);
        if (Object.keys(changes).length) {
            const result = await JobDescription.findOneAndUpdate({
                _id: job._id, company, jobStatus: job.jobStatus, applicationDeadline: job.applicationDeadline
            }, { $set: changes }, { new: true, runValidators: true });
            if (!result) throw workflowError(409, "Job changed. Refresh and try again.");
        }
        if (req.body.jobStatus === "Closed") kickWorkflow();
        return res.json({ success: true, message: req.body.jobStatus === "Closed" ?
            "Applications closed. AI analysis has been queued." : "Job status updated successfully." });
    } catch (error) {
        return res.status(error.status || (error.name === "CastError" ? 400 : 500)).json({ success: false, message: error.status ? error.message : "Failed to update job status." });
    }
};

// =====================================================
// DELETE JOB DESCRIPTION
// =====================================================

const deleteJobDescription = async (req, res) => {

    try {

        const company =
            getHRCompany(req);

        if (!company) {
            return res.status(400).json({
                success: false,
                message:
                    "HR company information is required."
            });
        }


        // Delete only a job that cannot receive new applications, and never erase applicants/decisions.
        const job = await JobDescription.findOne({ _id: req.params.id, company });
        if (!job) return res.status(404).json({ success: false, message: "Job not found or access denied." });
        if (job.jobStatus === "Open" || await Application.exists({ job: job._id })) {
            return res.status(409).json({ success: false, message: "Jobs with applicants cannot be deleted. Pause or close applications instead." });
        }
        const deletedJob = await JobDescription.findOneAndDelete({ _id: job._id, company, jobStatus: job.jobStatus });

        if (!deletedJob) {
            return res.status(404).json({
                success: false,
                message:
                    "Job not found or access denied."
            });
        }


        return res.status(200).json({
            success: true,
            message:
                "Job description deleted successfully.",
            data:
                deletedJob
        });

    } catch (error) {

        console.error(
            "Delete job description error:",
            error.message
        );

        return res.status(500).json({
            success: false,
            message:
                "Failed to delete job description."
        });
    }
};


// =====================================================
// EXPORT CONTROLLERS
// =====================================================

module.exports = {

    createJobDescription,

    getJobDescriptions,

    getCandidateJobs,

    getJobDescriptionById,

    updateJobDescription,

    updateJobStatus,

    deleteJobDescription

};