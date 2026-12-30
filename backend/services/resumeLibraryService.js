const { randomUUID } = require("node:crypto");
const Resume = require("../models/Resume");
const { extractResumeText } = require("./resumeParserService");
const { analyzeResume, ANALYSIS_VERSION } = require("./resumeIntelligenceService");
const Application = require("../models/Application");
const { indexDocument } = require("./aiService");

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_TEXT_LENGTH = 500_000;
const LEASE_MS = 5 * 60 * 1000;
const MAX_RAG_ATTEMPTS = 3;
const PDF = "application/pdf";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const neverSubmitted = { $or: [{ applicationVersion: { $exists: false } }, { applicationVersion: 0 }] };
const err = (status, message, code) => Object.assign(new Error(message), { status, code });

function fileMetadata(file) {
    if (!file?.buffer || !Buffer.isBuffer(file.buffer) || !file.buffer.length || file.buffer.length > MAX_BYTES) {
        throw err(400, "Choose a PDF or DOCX file up to 5 MB.", "RESUME_FILE_INVALID");
    }
    // Browser multipart filenames are UTF-8; Busboy/Multer may decode the
    // parameter as Latin-1. Decode only a valid UTF-8 byte sequence.
    let originalName=String(file.originalname || "");
    if (/[^\x00-\x7f]/.test(originalName) && [...originalName].every(c=>c.charCodeAt(0)<=255)) {
        try { originalName = new TextDecoder("utf-8", {fatal:true}).decode(Buffer.from(originalName,"latin1")); }
        catch { /* preserve a filename that was already decoded correctly */ }
    }
    const name = originalName.replace(/\\/g, "/").split("/").pop().replace(/[\x00-\x1f\x7f]/g, "").trim();
    const extension = name.toLowerCase().endsWith(".pdf") ? ".pdf" : name.toLowerCase().endsWith(".docx") ? ".docx" : "";
    const isPDF = extension === ".pdf" && file.buffer.subarray(0, 1024).includes(Buffer.from("%PDF-"));
    const isDOCX = extension === ".docx" && file.buffer.subarray(0, 4).equals(Buffer.from([80, 75, 3, 4]));
    if (!name || name.length > 255 || (!isPDF && !isDOCX)) throw err(400, "Choose a valid PDF or DOCX document.", "RESUME_FILE_INVALID");
    return { fileName: name, fileType: isPDF ? PDF : DOCX, fileSize: file.buffer.length };
}
function publicResume(doc) {
    const r = doc.toObject ? doc.toObject() : doc;
    // For submitted legacy records, correct the candidate's extraction preview
    // without modifying persisted matching inputs or historical evaluations.
    let preview;
    if (r.status === "processed" && !(r.analysisVersion >= ANALYSIS_VERSION) && r.resumeText?.trim()) {
        try { preview = analyzeResume(r.resumeText); } catch { /* keep saved fields */ }
    }
    return { _id: r._id, fileName: r.fileName || "", legacyLabel: r.legacyLabel || "", fileType: r.fileType || null, fileSize: r.fileSize || null,
        hasOriginalFile: Boolean(r.fileName && r.fileSize && r.fileType),
        candidateName: r.candidateName, skills: preview?.skills?.length ? preview.skills : r.skills || [], experience: r.experience || 0,
        education: r.education || "", projects: preview?.projects?.length ? preview.projects : r.projects || [], projectDetails: preview?.projectDetails?.length ? preview.projectDetails : r.projectDetails || [], softSkills: preview?.softSkills || r.softSkills || [], certifications: r.certifications || [], analysisVersion: r.analysisVersion || 1, previewRefreshed: Boolean(preview),
        status: r.status, processingError: r.processingError || "", processingStartedAt: r.processingStartedAt || null,
        createdAt: r.createdAt, updatedAt: r.updatedAt };
}
function selectedResumeFilter(id, candidate) {
    return { _id: id, candidate, status: "processed", resumeText: { $regex: /\S/ } };
}

// A candidate's selected resume stays stable: editing and processing must not race
// against the transaction that attaches a processed resume to an application.
async function processSavedResume(id, candidate) {
    const now = new Date();
    const lease = randomUUID();
    const doc = await Resume.findOneAndUpdate({
        _id: id, candidate, $and: [neverSubmitted, { $or: [
            { status: { $in: ["uploaded", "failed"] } },
            { status: "processing", processingLeaseUntil: { $lte: now } }
        ] }]
    }, { $set: { status: "processing", processingError: "", processingStartedAt: now,
        processingLeaseId: lease, processingLeaseUntil: new Date(+now + LEASE_MS) } }, { new: true }).select("+originalFile");
    if (!doc) throw err(409, "Resume is not available to process, or processing is already running.", "RESUME_PROCESS_BUSY");
    const guard = { _id: doc._id, candidate, processingLeaseId: lease, status: "processing" };
    let text, result;
    try {
        text = doc.originalFile?.length ? await extractResumeText({
            buffer: Buffer.from(doc.originalFile), originalname: doc.fileName, mimetype: doc.fileType
        }) : doc.resumeText;
        if (!text || !String(text).trim()) throw err(422, "No readable text found. Upload a text-based PDF or DOCX (not a scan).", "RESUME_NO_TEXT");
        text = text.trim();
        if (text.length > MAX_TEXT_LENGTH) throw err(422, "The resume contains too much text. Upload a shorter document.", "RESUME_TEXT_LIMIT");
        result = analyzeResume(text);
    } catch (error) {
        const reason = error.status === 422 ? error.message : "Could not read or analyze this document. Try Retry processing or upload a new PDF/DOCX.";
        console.warn("Resume processing failed:", error.code || error.name || "Error");
        const failed = await Resume.findOneAndUpdate(guard, {
            $set: { status: "failed", processingError: reason },
            $unset: { processingLeaseId: "", processingLeaseUntil: "" }
        }, { new: true });
        if (!failed) throw err(409, "Resume processing changed; refresh the library.", "RESUME_PROCESS_BUSY");
        return failed;
    }
    const processed = await Resume.findOneAndUpdate(guard, { $set: {
        resumeText: text, skills: result.skills || [], experience: result.experience || 0,
        education: result.education || "", projects: result.projects || [], projectDetails: result.projectDetails || [], softSkills: result.softSkills || [], certifications: result.certifications || [],
        analysisVersion: ANALYSIS_VERSION, status: "processed", processingError: "", ragStatus: "pending", ragAttempts: 0, ragNextAt: new Date()
    }, $unset: { processingLeaseId: "", processingLeaseUntil: "" } }, { new: true, runValidators: true });
    if (!processed) throw err(409, "Resume processing changed; refresh the library.", "RESUME_PROCESS_BUSY");
    return processed;
}

// Resume matching uses the selected resume's stored text directly and retrieves
// job RAG data by job ID. Resume indexing is supplemental, never a readiness gate.
// Versioned local extraction is safe to refresh for unused records only.
// Submitted versions (including legacy submissions without applicationVersion)
// remain unchanged. A concurrent application increments applicationVersion in
// the same transaction, so the conditional write cannot overwrite its snapshot.
async function refreshOutdatedResume(doc, candidate) {
    if (doc.status !== "processed" || doc.analysisVersion >= ANALYSIS_VERSION || !doc.resumeText?.trim()) return doc;
    if (await Application.exists({ candidate, resume: doc._id })) return doc;
    const analysis = analyzeResume(doc.resumeText);
    const updated = await Resume.findOneAndUpdate({
        _id: doc._id, candidate, status: "processed",
        $and: [neverSubmitted, { $or: [{ analysisVersion: { $exists: false } }, { analysisVersion: { $lt: ANALYSIS_VERSION } }] }],
        resumeText: doc.resumeText
    }, { $set: { ...analysis, analysisVersion: ANALYSIS_VERSION } }, { new: true, runValidators: true });
    return updated || doc;
}

function eligibleIndex(now) {
    return { status: "processed", $or: [
        { ragStatus: { $in: ["pending", "failed"] }, $and: [
            { $or: [{ ragAttempts: { $exists: false } }, { ragAttempts: { $lt: MAX_RAG_ATTEMPTS } }] },
            { $or: [{ ragNextAt: { $exists: false } }, { ragNextAt: { $lte: now } }] }
        ] },
        // Recover an expired worker lease, but never repeatedly claim an exhausted record.
        { ragStatus: "indexing", ragLeaseUntil: { $lte: now }, $or: [
            { ragAttempts: { $exists: false } }, { ragAttempts: { $lt: MAX_RAG_ATTEMPTS } }
        ] }
    ] };
}
async function indexSavedResume(id, candidate) {
    const now = new Date();
    const lease = randomUUID();
    const doc = await Resume.findOneAndUpdate({
        _id: id, candidate, ...eligibleIndex(now)
    }, { $set: { ragStatus: "indexing", ragStartedAt: now, ragLeaseId: lease,
        ragLeaseUntil: new Date(+now + LEASE_MS) }, $inc: { ragAttempts: 1 } }, { new: true }).select("+ragAttempts");
    if (!doc) return;
    let ragStatus = "indexed";
    const attempts = Number(doc.ragAttempts || 1);
    let ragNextAt;
    try {
        const response = await indexDocument(String(doc._id), doc.resumeText,
            { type: "resume", candidateId: String(candidate), candidateName: doc.candidateName, fileName: doc.fileName || "" });
        if (response?.success === false) throw new Error("Indexing rejected");
    } catch (error) {
        ragStatus = "failed";
        // Never expose the provider error body, resume text, or service token.
        const httpStatus = String(error.message || "").match(/returned status (\d{3}):/)?.[1];
        console.warn("Resume RAG indexing failed:", httpStatus ? "HTTP " + httpStatus : /AI_SERVICE_TOKEN is not configured/.test(error.message || "") ? "AI_SERVICE_TOKEN missing" : error.name || "Error");
        if (attempts < MAX_RAG_ATTEMPTS) ragNextAt = new Date(Date.now() + attempts * 60_000);
    }
    await Resume.updateOne({ _id: doc._id, candidate, ragLeaseId: lease }, {
        $set: { ragStatus, ...(ragNextAt ? { ragNextAt } : {}) },
        $unset: { ragLeaseId: "", ragLeaseUntil: "", ...(!ragNextAt ? { ragNextAt: "" } : {}) }
    }, { timestamps: false });
}
let activeIndexWorker = false;
let indexWorkerTimer;
async function runResumeIndexTick() {
    if (activeIndexWorker) return;
    activeIndexWorker = true;
    try {
        const now = new Date();
        // Repair the final expired lease after a process dies on its last attempt.
        await Resume.updateMany({ status: "processed", ragStatus: "indexing",
            ragLeaseUntil: { $lte: now }, ragAttempts: { $gte: MAX_RAG_ATTEMPTS } },
            { $set: { ragStatus: "failed" }, $unset: { ragLeaseId: "", ragLeaseUntil: "", ragNextAt: "" } }, { timestamps: false });
        const next = await Resume.findOne(eligibleIndex(now)).sort({ ragNextAt: 1, createdAt: 1 }).select("_id candidate");
        if (next) await indexSavedResume(next._id, next.candidate);
    } catch (error) {
        console.warn("Resume indexing worker:", error.name || "Error");
    } finally { activeIndexWorker = false; }
}
function startResumeIndexWorker() {
    if (indexWorkerTimer) return;
    indexWorkerTimer = setInterval(runResumeIndexTick, 30_000);
    indexWorkerTimer.unref?.();
    void runResumeIndexTick();
}
function kickResumeIndexing(doc) {
    // Each new file schedules a persisted job; the worker controls concurrency.
    if (doc?.status === "processed" && indexWorkerTimer) void runResumeIndexTick();
}

function sendOriginal(res, doc) {
    if (!doc?.originalFile?.length || ![PDF, DOCX].includes(doc.fileType)) {
        return res.status(404).json({ success: false, message: "Original file is not available for this resume. Older uploads may contain only extracted text." });
    }
    res.set("Cache-Control", "private, no-store");
    res.set("X-Content-Type-Options", "nosniff");
    return res.attachment(doc.fileName).type(doc.fileType).send(Buffer.from(doc.originalFile));
}
module.exports = { MAX_BYTES, MAX_TEXT_LENGTH, LEASE_MS, neverSubmitted, fileMetadata, publicResume, selectedResumeFilter, processSavedResume, refreshOutdatedResume, indexSavedResume, kickResumeIndexing, startResumeIndexWorker, eligibleIndex, sendOriginal };
