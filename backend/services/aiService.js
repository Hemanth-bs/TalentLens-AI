// ---------------------------------------------
// TALENTLENS AI - AI SERVICE
// ---------------------------------------------

const AI_SERVICE_URL = (
    process.env.AI_SERVICE_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");


// ---------------------------------------------
// COMMON AUTHENTICATED AI REQUEST
// ---------------------------------------------

const postToAI = async (endpoint, body, serviceName) => {

    const token = process.env.AI_SERVICE_TOKEN;

    if (!token) {
        throw new Error(
            "AI_SERVICE_TOKEN is not configured"
        );
    }

    const response = await fetch(
        `${AI_SERVICE_URL}${endpoint}`,
        {
            method: "POST",
            signal: AbortSignal.timeout(180_000),

            headers: {
                "Content-Type": "application/json",
                "X-AI-Service-Token": token
            },

            body: JSON.stringify(body)
        }
    );

    if (!response.ok) {

        const errorText = await response.text();

        throw new Error(
            `${serviceName} returned status ${response.status}: ${errorText}`
        );
    }

    return await response.json();
};


// ---------------------------------------------
// BASIC AI MATCHING
// ---------------------------------------------

const getAIMatch = async (
    resumeText,
    jobDescription
) => {

    return postToAI(
        "/match",
        {
            resume_text: resumeText,
            job_description: jobDescription
        },
        "AI matching service"
    );
};


// ---------------------------------------------
// COMPLETE AI ANALYSIS
// ---------------------------------------------

const getAIAnalysis = async (
    resumeText,
    jobDescription,
    documentId
) => {

    return postToAI(
        "/analyze",
        {
            resume_text: resumeText,
            job_description: jobDescription,
            document_id: documentId
        },
        "AI analysis service"
    );
};


// ---------------------------------------------
// RAG DOCUMENT INDEXING
// ---------------------------------------------

const indexDocument = async (
    documentId,
    text,
    metadata = {}
) => {

    return postToAI(
        "/rag/index",
        {
            document_id: documentId,
            text: text,
            metadata: metadata
        },
        "RAG indexing service"
    );
};


// ---------------------------------------------
// EXPORT FUNCTIONS
// ---------------------------------------------

module.exports = {
    getAIMatch,
    getAIAnalysis,
    indexDocument
};