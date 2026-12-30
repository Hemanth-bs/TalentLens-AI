const mongoose = require("mongoose");
const { randomUUID } = require("node:crypto");
const Application = require("../models/Application");
const JobDescription = require("../models/JobDescription");
const Resume = require("../models/Resume");
const Match = require("../models/Match");
const { matchCandidateToJob } = require("./matchingService");
const { getAIAnalysis } = require("./aiService");
const { LEASE_MS, MAX_ANALYSIS_ATTEMPTS, workflowError } = require("./workflowRules");

const leaseFields = "+analysisAttempts +analysisNextAt +analysisLeaseId +analysisLeaseUntil +analysisError";
function eligible(now = new Date()) {
    return { $or: [
        { analysisStatus: { $exists: false } },
        { analysisStatus: "pending" },
        { analysisStatus: "retry", analysisNextAt: { $lte: now } },
        { analysisStatus: "running", analysisLeaseUntil: { $lte: now } }
    ] };
}
async function claim(filter = {}, now = new Date()) {
    // A process that died on its last attempt must not leave a job permanently running.
    await Application.updateMany({ ...filter, analysisStatus: "running", analysisLeaseUntil: { $lte: now }, analysisAttempts: { $gte: MAX_ANALYSIS_ATTEMPTS } },
        { $set: { analysisStatus: "failed", analysisError: "Analysis interrupted. HR can retry or review manually." }, $unset: { analysisLeaseId: "", analysisLeaseUntil: "" } });
    const leaseId = randomUUID();
    return Application.findOneAndUpdate({
        ...filter, $and: [eligible(now), { $or: [{ analysisAttempts: { $lt: MAX_ANALYSIS_ATTEMPTS } }, { analysisAttempts: { $exists: false } }] }]
    }, { $set: { analysisStatus: "running", analysisLeaseId: leaseId, analysisLeaseUntil: new Date(now.getTime() + LEASE_MS), analysisError: "" },
        $inc: { analysisAttempts: 1 } }, { new: true, sort: { createdAt: 1 } }).select(leaseFields);
}
function boundedScore(value) {
    if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value))) throw new Error("Invalid score from matching service.");
    return Math.max(0, Math.min(100, Number(value)));
}
function buildMatchingData(application, resume, job, aiResult, traditionalMatch) {
    if (aiResult?.success !== true || !aiResult?.data?.match) throw new Error("Invalid AI analysis response.");
    const aiMatch = aiResult.data.match;
    const aiScore = boundedScore(aiMatch.final_score);
    const traditionalScore = boundedScore(traditionalMatch.overallScore);
    const finalScore = Number((traditionalScore * 0.40 + aiScore * 0.60).toFixed(2));
    return {
        applicationId: application._id, resumeId: resume._id, jobId: job._id,
        traditionalScore,
        requiredSkillsScore: traditionalMatch.requiredSkills.score,
        preferredSkillsScore: traditionalMatch.preferredSkills.score,
        experienceScore: traditionalMatch.experience.score,
        educationScore: traditionalMatch.education.score,
        aiScore, keywordScore: boundedScore(aiMatch.keyword_score), semanticScore: boundedScore(aiMatch.semantic_score),
        finalScore,
        matchedRequiredSkills: traditionalMatch.requiredSkills.matched,
        missingRequiredSkills: traditionalMatch.requiredSkills.missing,
        aiMatchedWords: Array.isArray(aiMatch.matched_words) ? aiMatch.matched_words : [],
        aiAnalysis: aiResult.data.analysis || null,
        ragEvidence: Array.isArray(aiResult.data.rag_chunks) ? aiResult.data.rag_chunks : [],
        matchStatus: "current"
    };
}
function matchResponse(match, job, resume, traditionalMatch) {
    return {
        matchId: match._id, applicationId: match.applicationId, resumeId: match.resumeId, jobId: match.jobId,
        candidateName: resume?.candidateName, jobTitle: job.title, company: job.company,
        matchScore: match.finalScore,
        traditionalMatch: traditionalMatch || { overallScore: match.traditionalScore, requiredSkills: { matched: match.matchedRequiredSkills, missing: match.missingRequiredSkills } },
        aiMatch: { final_score: match.aiScore, keyword_score: match.keywordScore, semantic_score: match.semanticScore, matched_words: match.aiMatchedWords },
        analysis: match.aiAnalysis, ragEvidence: match.ragEvidence, persisted: true, applicationLinked: true, status: "matched"
    };
}

async function analyzeClaimed(application) {
    const leaseId = application.analysisLeaseId;
    const leaseFilter = { _id: application._id, analysisStatus: "running", analysisLeaseId: leaseId };
    try {
        const [job, resume] = await Promise.all([JobDescription.findById(application.job), Resume.findById(application.resume)]);
        if (!job || job.jobStatus !== "Closed" || job.recruitmentCompletedAt ||
            !resume || String(resume.candidate) !== String(application.candidate) || resume.status !== "processed" ||
            typeof resume.resumeText !== "string" || !resume.resumeText.trim()) throw new Error("Missing processed application resume or closed job.");
        // A valid persisted result can be reused on an interrupted/replayed tick.
        const existing = await Match.findOne({ applicationId: application._id, jobId: job._id, resumeId: resume._id, matchStatus: "current" });
        const traditionalMatch = matchCandidateToJob(resume, job);
        const data = existing ? null : buildMatchingData(application, resume, job,
            await getAIAnalysis(resume.resumeText, job.description, String(job._id)), traditionalMatch);
        let saved;
        // Persist match + completion together. Atlas supports replica-set transactions.
        await mongoose.connection.transaction(async session => {
            const accepted = await Application.updateOne(leaseFilter, {
                $set: { analysisStatus: "complete", analysisError: "", analysisNextAt: null },
                $unset: { analysisLeaseId: "", analysisLeaseUntil: "" }
            }, { session });
            if (!accepted.matchedCount) throw workflowError(409, "Analysis lease expired. A later evaluation will retry.");
            saved = existing || await Match.findOneAndUpdate({ resumeId: resume._id, jobId: job._id }, data, {
                new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true, session
            });
            // The per-job score lives in Match; do not expose it via the candidate's resume.
        });
        return matchResponse(saved, job, resume, traditionalMatch);
    } catch (error) {
        const terminal = application.analysisAttempts >= MAX_ANALYSIS_ATTEMPTS;
        await Application.updateOne(leaseFilter, {
            $set: { analysisStatus: terminal ? "failed" : "retry",
                analysisNextAt: terminal ? null : new Date(Date.now() + 60_000 * Math.pow(2, application.analysisAttempts - 1)),
                analysisError: terminal ? "AI analysis failed after retries. Retry or review manually." : "AI analysis did not complete. Retry scheduled." },
            $unset: { analysisLeaseId: "", analysisLeaseUntil: "" }
        });
        // Do not expose errors from the AI provider (they may contain sensitive content).
        console.warn("Recruitment analysis attempt failed:", error.name || "Error");
        throw workflowError(503, terminal ? "AI analysis failed. Retry or review manually." : "AI analysis could not complete; a retry has been scheduled.");
    }
}

async function analyzeManual(application, job) {
    if (job.jobStatus !== "Closed" || job.recruitmentCompletedAt) throw workflowError(409, "Close applications before analyzing candidates. Completed recruitment is locked.");
    if ((application.status || "Applied") !== "Applied") throw workflowError(409, "This application has already been reviewed. View the saved analysis instead.", "DECISION_LOCKED");
    if (application.analysisStatus === "complete") {
        const existing = await Match.findOne({ applicationId: application._id, jobId: job._id, resumeId: application.resume, matchStatus: "current" });
        if (existing) return matchResponse(existing, job, await Resume.findById(application.resume));
        // Repairs legacy/inconsistent data without repeatedly reranking an evaluated application.
        await Application.updateOne({ _id: application._id, analysisStatus: "complete", status: "Applied" }, { $set: { analysisStatus: "pending", analysisAttempts: 0 } });
    }
    await Application.updateOne({ _id: application._id, analysisStatus: { $in: ["retry", "failed"] }, status: "Applied" },
        { $set: { analysisStatus: "pending", analysisAttempts: 0, analysisNextAt: null, analysisError: "" } });
    const claimed = await claim({ _id: application._id, job: job._id, status: "Applied" });
    if (!claimed) throw workflowError(409, "This application is already being analyzed or has been reviewed. Refresh the rankings.");
    return analyzeClaimed(claimed);
}
module.exports = { claim, analyzeClaimed, analyzeManual, buildMatchingData, matchResponse, eligible };
