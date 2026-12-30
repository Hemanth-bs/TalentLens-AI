import { Fragment, useEffect, useRef, useState } from "react";
import { JobWorkflowCard, WorkflowProgress, DecisionControl, NotificationCenter, InterviewDetails, AnalysisStatus } from "./RecruitmentWorkflow.jsx";
import { GoogleLogin, GoogleOAuthProvider } from "@react-oauth/google";
import "./TalentLensTheme.css";
import { ThemeProvider, ThemeToggle, AppearanceSettings, useTalentNovaTheme } from "./Theme.jsx";
import { ResumeLibrary, ApplicationResumeDialog, SubmittedResume, resumeName, originalAvailable } from "./ResumeLibrary.jsx";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5000";
const jobInputStyle = {
  width: "100%",
  boxSizing: "border-box",
  padding: "10px 12px",
  border: "1px solid var(--tn-border-strong, #d0d5dd)",
  borderRadius: "9px",
  background: "var(--tn-surface, #ffffff)",
  color: "var(--tn-fg, #101828)",
  fontSize: "13px",
  outline: "none"
};

const jobTextareaStyle = {
  ...jobInputStyle,
  resize: "vertical",
  lineHeight: 1.5
};


function formatAiAnalysisLabel(key) {
  return String(key)
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function renderAiAnalysis(analysis) {
  if (!analysis) return null;

  if (typeof analysis === "string") {
    return <p style={{ margin: 0, lineHeight: 1.7, color: "var(--tn-text-secondary, #475569)" }}>{analysis}</p>;
  }

  if (typeof analysis !== "object") {
    return <p style={{ margin: 0, lineHeight: 1.7, color: "var(--tn-text-secondary, #475569)" }}>{String(analysis)}</p>;
  }

  const renderValue = (value) => {
    if (Array.isArray(value)) {
      if (!value.length) return <span>None identified.</span>;
      return (
        <ul style={{ margin: "8px 0 0 20px", padding: 0, color: "var(--tn-text-secondary, #475569)", lineHeight: 1.7 }}>
          {value.map((item, index) => (
            <li key={index}>
              {typeof item === "object" && item !== null
                ? Object.entries(item).map(([key, val], itemIndex) => (
                    <span key={key}>
                      {itemIndex > 0 ? " · " : ""}
                      <strong>{formatAiAnalysisLabel(key)}:</strong> {Array.isArray(val) ? val.join(", ") : String(val)}
                    </span>
                  ))
                : String(item)}
            </li>
          ))}
        </ul>
      );
    }

    if (value && typeof value === "object") {
      return (
        <div style={{ marginTop: "8px", display: "grid", gap: "6px", color: "var(--tn-text-secondary, #475569)", lineHeight: 1.7 }}>
          {Object.entries(value).map(([key, val]) => (
            <div key={key}>
              <strong>{formatAiAnalysisLabel(key)}:</strong> {Array.isArray(val) ? val.join(", ") : String(val)}
            </div>
          ))}
        </div>
      );
    }

    return <p style={{ margin: "8px 0 0", lineHeight: 1.7, color: "var(--tn-text-secondary, #475569)" }}>{String(value ?? "None identified.")}</p>;
  };

  const preferredOrder = [
    "matched_skills",
    "missing_skills",
    "transferable_skills",
    "relevant_experience",
    "strengths",
    "areas_for_improvement",
    "hr_recommendation",
    "candidate_feedback"
  ];

  const keys = [
    ...preferredOrder.filter((key) => Object.prototype.hasOwnProperty.call(analysis, key)),
    ...Object.keys(analysis).filter((key) => !preferredOrder.includes(key))
  ];

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      {keys.map((key) => (
        <div key={key}>
          <strong>{formatAiAnalysisLabel(key)}</strong>
          {renderValue(analysis[key])}
        </div>
      ))}
    </div>
  );
}

function TalentLensPipeline({ applications, loading, error }) {
  const items = Array.isArray(applications) ? applications : [];
  const buckets = [
    { label: "Applied", color: "#8dd4e8", count: 0 },
    { label: "Shortlisted", color: "#f2d492", count: 0 },
    { label: "Selected", color: "#a5edc6", count: 0 },
    { label: "Rejected", color: "#eea1a2", count: 0 },
    { label: "Other", color: "#b2c6be", count: 0 }
  ];
  for (const item of items) {
    const value = String(item?.status || "Applied").trim().toLowerCase();
    const bucket = buckets.find(entry => entry.label.toLowerCase() === value) || buckets[4];
    bucket.count += 1;
  }
  const total = items.length;
  return (
    <div className="tl-pipeline">
      <h3>Application pipeline</h3>
      {error ? <p>Application data unavailable.</p> : loading ? <p>Loading applications…</p> : (
        <>
          <div className="tl-pipeline-total"><strong>{total.toLocaleString()}</strong><span>Total applications</span></div>
          {total > 0 ? (
            <>
              <div className="tl-pipeline-track" role="img"
                aria-label={buckets.map(item => item.label + ": " + item.count).join(", ")}>
                {buckets.filter(item => item.count > 0).map(item => (
                  <span key={item.label} style={{ flex: item.count, backgroundColor: item.color }} />
                ))}
              </div>
              <div className="tl-pipeline-legend">
                {buckets.filter(item => item.label !== "Other" || item.count > 0).map(item => (
                  <div key={item.label}><i aria-hidden="true" style={{ backgroundColor: item.color }} /><span>{item.label}</span><b>{item.count}</b></div>
                ))}
              </div>
            </>
          ) : <p>Applications will appear here as candidates apply.</p>}
        </>
      )}
    </div>
  );
}

function AppContent() {
  const { theme } = useTalentNovaTheme();
  // ---------------------------------------------
  // AUTHENTICATION STATE
  // ---------------------------------------------

  const [isLoggedIn, setIsLoggedIn] = useState(() => {
  try {
    return Boolean(
      localStorage.getItem("talentlens_token") &&
      localStorage.getItem("talentlens_user")
    );
  } catch {
    return false;
  }
});

  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("talentlens_user")) || null;
    } catch {
      return null;
    }
  });

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);
  const [selectedRole, setSelectedRole] = useState(() => user?.role || "");

  // ---------------------------------------------
  // CANDIDATE PROFILE STATE
  // ---------------------------------------------

  const emptyCandidateProfile = {
    phone: "",
    location: "",
    bio: "",
    skills: [],
    education: "",
    experience: 0,
    projects: [],
    certifications: [],
    linkedin: "",
    github: ""
  };

  const [candidateProfile, setCandidateProfile] = useState(emptyCandidateProfile);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMessage, setProfileMessage] = useState("");
  const [profileError, setProfileError] = useState("");
  const [skillsInput, setSkillsInput] = useState("");
  const [projectsInput, setProjectsInput] = useState("");
  const [certificationsInput, setCertificationsInput] = useState("");

  // ---------------------------------------------
  // CANDIDATE JOBS STATE
  // ---------------------------------------------

  const [candidateJobs, setCandidateJobs] = useState([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [jobsError, setJobsError] = useState("");

  // ---------------------------------------------
  // HR JOBS STATE
  // ---------------------------------------------

  const [hrJobs, setHrJobs] = useState([]);
  const [hrJobsLoading, setHrJobsLoading] = useState(false);
  const [hrJobsError, setHrJobsError] = useState("");

  // ---------------------------------------------
  // HR CREATE JOB STATE
  // ---------------------------------------------

  const emptyJobForm = {
    title: "",
    description: "",
    responsibilities: "",
    location: "",
    workMode: "On-site",
    employmentType: "Full-time",
    salary: "",
    contractPeriod: "",
    minimumExperience: "",
    education: "",
    applicationDeadline: "",
    requiredSkills: "",
    preferredSkills: "",
    evaluationCriteria: "",
    internalNotes: "",
    jobStatus: "Draft"
  };

  const [jobForm, setJobForm] = useState(emptyJobForm);
  const [showJobForm, setShowJobForm] = useState(false);
  const [creatingJob, setCreatingJob] = useState(false);
  const [createJobError, setCreateJobError] = useState("");
  const [editingJobId, setEditingJobId] = useState(null);
  const [updatingJob, setUpdatingJob] = useState(false);

  // ---------------------------------------------
  // HR JOB UPDATE
  // ---------------------------------------------

  const handleUpdateJobSubmit = async (event) => {
    event.preventDefault();

    const token = localStorage.getItem("talentlens_token");

    if (!token) {
      setCreateJobError("Your session has expired. Please log in again.");
      return;
    }

    if (!editingJobId) {
      setCreateJobError("The job being edited could not be identified.");
      return;
    }

    if (!jobForm.title.trim()) {
      setCreateJobError("Job title is required.");
      return;
    }

    if (!jobForm.description.trim()) {
      setCreateJobError("Job description is required.");
      return;
    }

    if (
      jobForm.minimumExperience === "" ||
      Number.isNaN(Number(jobForm.minimumExperience)) ||
      Number(jobForm.minimumExperience) < 0
    ) {
      setCreateJobError(
        "Minimum experience must be a valid non-negative number."
      );
      return;
    }

    if (!jobForm.applicationDeadline) {
      setCreateJobError("Application deadline is required.");
      return;
    }

    if (!jobForm.jobStatus) {
      setCreateJobError("Job status is required.");
      return;
    }

    setUpdatingJob(true);
    setCreateJobError("");
    setMessage("");
    setError("");

    try {
      const response = await fetch(
        `${API_BASE}/api/jobs/${editingJobId}`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            title: jobForm.title.trim(),
            description: jobForm.description.trim(),
            responsibilities: splitJobFormList(
              jobForm.responsibilities
            ),
            location: jobForm.location.trim(),
            workMode: jobForm.workMode,
            employmentType: jobForm.employmentType,
            salary: jobForm.salary.trim(),
            contractPeriod: jobForm.contractPeriod.trim(),
            minimumExperience: Number(jobForm.minimumExperience),
            education: jobForm.education.trim(),
            applicationDeadline: jobForm.applicationDeadline,
            requiredSkills: splitJobFormList(
              jobForm.requiredSkills
            ),
            preferredSkills: splitJobFormList(
              jobForm.preferredSkills
            ),
            evaluationCriteria: splitJobFormList(
              jobForm.evaluationCriteria
            ),
            internalNotes: jobForm.internalNotes.trim(),
            jobStatus: jobForm.jobStatus
          })
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result?.message || "Failed to update job."
        );
      }

      setMessage(
        result?.message || "Job updated successfully."
      );

      resetJobForm();

      // Refresh the real HR job list from MongoDB.
      await loadHRJobs();
    } catch (error) {
      console.error("Update job error:", error);

      // Keep the form open and preserve all entered values.
      setCreateJobError(
        error.message || "Failed to update job."
      );
    } finally {
      setUpdatingJob(false);
    }
  };

  // ---------------------------------------------
  // CANDIDATE APPLICATIONS STATE
  // ---------------------------------------------

  const [candidateApplications, setCandidateApplications] = useState([]);
  const [applicationsLoading, setApplicationsLoading] = useState(false);
  const [applicationsError, setApplicationsError] = useState("");

  // ---------------------------------------------
  // FULL HR WORKFLOW STATE
  // ---------------------------------------------

  const [hrApplications, setHrApplications] = useState([]);
  const [hrApplicationsLoading, setHrApplicationsLoading] = useState(false);
  const [hrApplicationsError, setHrApplicationsError] = useState("");

  const [matchingJobId, setMatchingJobId] = useState("");
  const [matchingApplicationId, setMatchingApplicationId] = useState("");
  const [matchingLoading, setMatchingLoading] = useState(false);
  const [matchResult, setMatchResult] = useState(null);

  const [rankingJobId, setRankingJobId] = useState("");
  const [rankingLoading, setRankingLoading] = useState(false);
  const [rankingError, setRankingError] = useState("");
  const [rankingData, setRankingData] = useState(null);
  const rankingRequest = useRef(0);

  const [analysisApplicationId, setAnalysisApplicationId] = useState("");
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState("");
  const [analysisData, setAnalysisData] = useState(null);
  const [candidateJobFilterId, setCandidateJobFilterId] = useState("");

  const [statusUpdatingId, setStatusUpdatingId] = useState("");
  const [deletingJobId, setDeletingJobId] = useState("");

  const [candidateFeedback, setCandidateFeedback] = useState({});
  const [feedbackLoading, setFeedbackLoading] = useState({});
  const [candidateResumes, setCandidateResumes] = useState([]);
  const [candidateResumesLoading, setCandidateResumesLoading] = useState(false);
  const [candidateResumesError, setCandidateResumesError] = useState("");
  const [resumeUploadIssues, setResumeUploadIssues] = useState([]);
  const [resumeUploadLabel, setResumeUploadLabel] = useState("");
  const [retryingResumeIds, setRetryingResumeIds] = useState([]);
  const resumeRetryBusy = useRef(new Set());
  const resumeListRequest = useRef(0);
  const resumeUploadBusy = useRef(false);

  // ---------------------------------------------
  // RESUME STATE
  // ---------------------------------------------

  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const [resumeId, setResumeId] = useState(null);
  const [resume, setResume] = useState(null);


  const [analyzing, setAnalyzing] = useState(false);

  // ---------------------------------------------
  // HR APPLICATIONS
  // ---------------------------------------------

  const loadHRApplications = async (quiet = false) => {
    const token = localStorage.getItem("talentlens_token");
    if (!token || user?.role !== "hr") return;

    if (!quiet) setHrApplicationsLoading(true);
    if (!quiet) setHrApplicationsError("");

    try {
      const response = await fetch(`${API_BASE}/api/applications/hr`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.message || "Failed to load HR applications.");
      }
      setHrApplications(Array.isArray(result?.data) ? result.data : []);
    } catch (error) {
      console.error("HR applications load error:", error);
      setHrApplicationsError(error.message || "Failed to load HR applications.");
    } finally {
      if (!quiet) setHrApplicationsLoading(false);
    }
  };

  // ---------------------------------------------
  // HR JOB STATUS
  // ---------------------------------------------

  const handleJobStatusChange = async (jobId, jobStatus) => {
    const token = localStorage.getItem("talentlens_token");
    if (!token || !jobId) return;

    if (jobStatus === "Closed" && !window.confirm("Close applications permanently and start automatic analysis? No new applications will be accepted.")) return;
    setStatusUpdatingId(jobId);
    setMessage("");
    setError("");

    try {
      const response = await fetch(`${API_BASE}/api/jobs/${jobId}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ jobStatus })
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.message || "Failed to update job status.");
      }
      setMessage(result?.message || "Job status updated successfully.");
      await loadHRJobs();
      await loadHRApplications();
    } catch (error) {
      console.error("Job status update error:", error);
      setError(error.message || "Failed to update job status.");
    } finally {
      setStatusUpdatingId("");
    }
  };

  // ---------------------------------------------
  // HR DELETE JOB
  // ---------------------------------------------

  const handleWorkflowAction = async (jobId, action) => {
    if (action === "complete" && !window.confirm("Complete recruitment? All decisions will be locked.")) return;
    setStatusUpdatingId(jobId);
    setError(""); setMessage("");
    try {
      const response = await fetch(`${API_BASE}/api/workflow/jobs/${jobId}/${action}`, {
        method: "POST", headers: { Authorization: `Bearer ${localStorage.getItem("talentlens_token")}` }
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Workflow action failed.");
      setMessage(result.message); await loadHRJobs(); await loadHRApplications();
      if (rankingJobId === jobId) await loadRanking(jobId);
    } catch (e) { setError(e.message); }
    finally { setStatusUpdatingId(""); }
  };
  const openRankings = (jobId) => {
    setRankingJobId(jobId); setRankingData(null); setActiveSection("Rankings");
    loadRanking(jobId);
  };

  const handleDeleteJob = async (job) => {
    if (!job?._id) return;
    const confirmed = window.confirm(
      `Delete "${job.title || "this job"}"? This action cannot be undone.`
    );
    if (!confirmed) return;

    const token = localStorage.getItem("talentlens_token");
    setDeletingJobId(job._id);
    setMessage("");
    setError("");

    try {
      const response = await fetch(`${API_BASE}/api/jobs/${job._id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.message || "Failed to delete job.");
      }
      setMessage(result?.message || "Job deleted successfully.");
      await loadHRJobs();
    } catch (error) {
      console.error("Delete job error:", error);
      setError(error.message || "Failed to delete job.");
    } finally {
      setDeletingJobId("");
    }
  };

  // ---------------------------------------------
  // AI MATCHING
  // ---------------------------------------------

  const handleRunMatching = async () => {
    const token = localStorage.getItem("talentlens_token");
    const application = hrApplications.find(
      (item) => String(item?._id) === String(matchingApplicationId)
    );

    if (!matchingJobId || !matchingApplicationId) {
      setError("Select both a job and an applicant before starting AI matching.");
      return;
    }

    if (application && (application.status || "Applied") !== "Applied") {
      setError("This application has already been reviewed. View the saved analysis instead.");
      return;
    }
    const resumeId = application?.resume?._id || application?.resume;
    if (!resumeId) {
      setError("This applicant does not have a processed resume linked to the application.");
      return;
    }

    setMatchingLoading(true);
    setMatchResult(null);
    setMessage("");
    setError("");

    try {
      const response = await fetch(`${API_BASE}/api/matches`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          resumeId,
          jobId: matchingJobId
        })
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.message || "AI matching failed.");
      }
      setMatchResult(result?.data || null);
      setMessage(result?.message || "Candidate matched successfully.");
      await loadHRApplications();
      await loadHRJobs();
    } catch (error) {
      console.error("AI matching error:", error);
      setError(error.message || "AI matching failed.");
    } finally {
      setMatchingLoading(false);
    }
  };

  // ---------------------------------------------
  // HR RANKING
  // ---------------------------------------------

  const loadRanking = async (jobId = rankingJobId, quiet = false) => {
    const token = localStorage.getItem("talentlens_token");
    if (!jobId) {
      setRankingError("Select a job to view ranking.");
      return;
    }

    const requestId = ++rankingRequest.current;
    if (!quiet) setRankingLoading(true);
    if (!quiet) setRankingError("");

    try {
      const response = await fetch(
        `${API_BASE}/api/applications/job/${jobId}/ranking`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.message || "Failed to load ranking.");
      }
      if (requestId === rankingRequest.current) { setRankingData(result?.data || null); setRankingError(""); }
    } catch (error) {
      console.error("Ranking load error:", error);
      if (requestId === rankingRequest.current && !quiet) { setRankingError(error.message || "Failed to load ranking."); setRankingData(null); }
    } finally {
      if (requestId === rankingRequest.current) setRankingLoading(false);
    }
  };

  // ---------------------------------------------
  // HR CANDIDATE ANALYSIS
  // ---------------------------------------------

  const loadCandidateAnalysis = async (applicationId = analysisApplicationId) => {
    const token = localStorage.getItem("talentlens_token");
    if (!applicationId) {
      setAnalysisError("Select an application to view analysis.");
      return;
    }

    setAnalysisLoading(true);
    setAnalysisError("");

    try {
      const response = await fetch(
        `${API_BASE}/api/applications/${applicationId}/analysis`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.message || "Candidate analysis is not available yet. Match the candidate first.");
      }
      setAnalysisData(result?.data || null);
    } catch (error) {
      console.error("Candidate analysis load error:", error);
      setAnalysisError(error.message || "Failed to load candidate analysis.");
      setAnalysisData(null);
    } finally {
      setAnalysisLoading(false);
    }
  };

  // ---------------------------------------------
  // HR APPLICATION STATUS
  // ---------------------------------------------

  const handleApplicationStatusChange = async (applicationId, status, interview, manualReviewReason) => {
    const token = localStorage.getItem("talentlens_token");
    setStatusUpdatingId(applicationId);
    setMessage("");
    setError("");

    try {
      const response = await fetch(
        `${API_BASE}/api/applications/${applicationId}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ status, interview, manualReviewReason })
        }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.message || "Failed to update application status.");
      }
      setMessage(result?.message || "Application status updated successfully.");
      await loadHRApplications();
      await loadHRJobs();
      if (rankingJobId) await loadRanking(rankingJobId);
      return true;
    } catch (error) {
      console.error("Application status update error:", error);
      setError(error.message || "Failed to update application status.");
      return error.message || "Failed to update application status.";
    } finally {
      setStatusUpdatingId("");
    }
  };

  // ---------------------------------------------
  // CANDIDATE FEEDBACK
  // ---------------------------------------------

  const loadCandidateFeedback = async (applicationId) => {
  const token = localStorage.getItem("talentlens_token");

  if (!applicationId) return;

  setFeedbackLoading((current) => ({ ...current, [applicationId]: true }));
  setError("");
  setApplicationNotice(null);

  try {
    const response = await fetch(
      `${API_BASE}/api/applications/${applicationId}/feedback`,
      {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    const result = await response.json();

    if (!response.ok) {
      if (result.code === "FEEDBACK_PENDING") {
        setCandidateFeedback((current) => ({
          ...current,
          [applicationId]: null
        }));

        setApplicationNotice({
          type: "info",
          message: result.message ||
            "Your application has not been analyzed yet. Please check again later."
        });

        return;
      }

      throw new Error(
        result.message || "Unable to fetch AI feedback."
      );
    }

    setCandidateFeedback((current) => ({
      ...current,
      [applicationId]: result.data || null
    }));

  } catch (error) {
    console.error("Candidate feedback error:", error);

    setCandidateFeedback((current) => ({
      ...current,
      [applicationId]: null
    }));

    setApplicationNotice({
      type: "info",
      message: error.message || "Unable to fetch feedback. Please try again."
    });

  } finally {
    setFeedbackLoading((current) => ({ ...current, [applicationId]: false }));
  }
};

  // ---------------------------------------------
  // CANDIDATE RESUME LIST / E2E
  // ---------------------------------------------

  const loadCandidateResumes = async (quiet = false) => {
    const token = localStorage.getItem("talentlens_token");
    if (!token || user?.role !== "candidate") return null;
    const request = ++resumeListRequest.current;
    if (!quiet) { setCandidateResumesLoading(true); setCandidateResumesError(""); }
    try {
      const response = await fetch(`${API_BASE}/api/resumes`, { headers: { Authorization: `Bearer ${token}` } });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Failed to load saved resumes.");
      const resumes = Array.isArray(result.data) ? result.data : [];
      if (localStorage.getItem("talentlens_token") === token && request === resumeListRequest.current) {
        setCandidateResumes(resumes); setCandidateResumesError("");
      }
      return resumes;
    } catch (e) {
      if (localStorage.getItem("talentlens_token") === token && request === resumeListRequest.current) setCandidateResumesError(e.message || "Could not load saved resumes.");
      return null;
    } finally {
      if (localStorage.getItem("talentlens_token") === token && request === resumeListRequest.current) setCandidateResumesLoading(false);
    }
  };

  // ---------------------------------------------
  // UI STATE
  // ---------------------------------------------

  const [activeSection, setActiveSection] = useState(() => {
  try {
    return sessionStorage.getItem("talentlens_section") || "Dashboard";
  } catch {
    return "Dashboard";
  }
});

useEffect(() => {
  try {
    sessionStorage.setItem("talentlens_section", activeSection);
  } catch {
    // ignore storage errors
  }
}, [activeSection]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [applicationConfirmJob, setApplicationConfirmJob] = useState(null);
  const [applicationSubmitError, setApplicationSubmitError] = useState("");
  const [applying, setApplying] = useState(false);
  const [applicationNotice, setApplicationNotice] = useState(null);

  // ---------------------------------------------
  // OPEN FILE SELECTOR
  // ---------------------------------------------

  const handleUploadResume = () => {
    document.getElementById("resume-upload-input")?.click();
  };

  // ---------------------------------------------
  // RESUME UPLOAD
  // ---------------------------------------------

  const handleFileSelected = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    const token = localStorage.getItem("talentlens_token");
    if (!files.length || !token || resumeUploadBusy.current) return;
    resumeUploadBusy.current = true;
    setUploading(true); setSelectedFile(files[0]); setMessage(""); setError("");
    setApplicationNotice(null); setResumeUploadIssues([]);
    let ready = 0;
    const issues = [];
    try {
      for (let i = 0; i < files.length; i++) {
        if (localStorage.getItem("talentlens_token") !== token) break;
        const file = files[i];
        setResumeUploadLabel(`Saving ${i+1}/${files.length}: ${file.name}`);
        if (!/\.(pdf|docx)$/i.test(file.name) || file.size > 5 * 1024 * 1024 || !file.size) {
          issues.push(`${file.name}: Choose a PDF or DOCX up to 5 MB.`); continue;
        }
        try {
          const formData = new FormData(); formData.append("resume", file);
          const response = await fetch(`${API_BASE}/api/resumes/upload`, {
            method: "POST", headers: { Authorization: `Bearer ${token}` }, body: formData
          });
          const result = await response.json().catch(()=>({}));
          if (!response.ok) throw new Error(result.message || `Upload returned HTTP ${response.status}.`);
          if (!result.data?.fileName || result.data?.hasOriginalFile !== true || Number(result.data?.fileSize) !== file.size) {
            throw new Error("The server did not confirm saving the original file. Check that your updated backend is running and your frontend API URL points to it, then refresh the library before retrying.");
          }
          if (result.data?.status === "processed") {
            ready++;
            if (localStorage.getItem("talentlens_token") === token) { setResumeId(result.data._id || result.data.resumeId); setResume(result.data); }
          } else {
            issues.push(`${file.name}: ${result.data?.processingError || result.message || "Saved; processing did not complete."}`);
          }
        } catch (e) { issues.push(`${file.name}: ${e.message || "Could not save the resume."}`); }
        if (localStorage.getItem("talentlens_token") === token) setResumeUploadIssues([...issues]);
      }
      if (localStorage.getItem("talentlens_token") === token) {
        await loadCandidateResumes();
        if (ready) setApplicationNotice({ type:"success", message: `${ready} resume${ready===1?"":"s"} saved and ready to apply.` });
        else if (issues.length) setApplicationNotice({ type:"error", message:"Resume upload or processing needs attention. See the details in your resume library." });
      }
    } finally {
      resumeUploadBusy.current = false;
      setUploading(false); setSelectedFile(null); setResumeUploadLabel("");
    }
  };

  const handleAnalyzeResume = async (id) => {
    const target = typeof id === "string" ? id : resumeId;
    const token = localStorage.getItem("talentlens_token");
    if (!token || !target || resumeRetryBusy.current.has(target)) return;
    resumeRetryBusy.current.add(target); setRetryingResumeIds([...resumeRetryBusy.current]); setAnalyzing(true); setResumeUploadIssues([]); setApplicationNotice(null);
    try {
      const response = await fetch(`${API_BASE}/api/resumes/${target}/analyze`, {
        method:"POST", headers:{Authorization:`Bearer ${token}`}
      });
      const result = await response.json().catch(()=>({}));
      if (!response.ok) throw new Error(result.message || "Processing retry failed.");
      if (localStorage.getItem("talentlens_token") === token) {
        if (result.data?.status === "processed") setApplicationNotice({type:"success",message:"Resume ready to apply."});
        else setResumeUploadIssues([result.data?.processingError || result.message || "Processing failed."]);
      }
    } catch(e) {
      if (localStorage.getItem("talentlens_token") === token) setResumeUploadIssues([e.message]);
    } finally {
      if (localStorage.getItem("talentlens_token") === token) await loadCandidateResumes();
      resumeRetryBusy.current.delete(target); setRetryingResumeIds([...resumeRetryBusy.current]); setAnalyzing(resumeRetryBusy.current.size > 0);
    }
  };

  const renameSavedResume = async (id,label) => {
    const token=localStorage.getItem("talentlens_token");
    if(!token) throw new Error("Sign in again to name this resume.");
    const response=await fetch(`${API_BASE}/api/resumes/${id}/label`,{method:"PATCH",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify({label})});
    const result=await response.json().catch(()=>({}));
    if(!response.ok||!result.success) throw new Error(result.message||"Could not save resume label.");
    if(localStorage.getItem("talentlens_token")===token){
      await loadCandidateResumes();
      setApplicationNotice({type:"success",message:"Resume name saved."});
    }
  };

  const deleteSavedResume = async (item) => {
    const token = localStorage.getItem("talentlens_token");
    if (!token || user?.role !== "candidate" || !item?._id) {
      throw new Error("Sign in again to delete this resume.");
    }
    const response = await fetch(API_BASE + "/api/resumes/" + encodeURIComponent(item._id), {
      method: "DELETE", headers: { Authorization: "Bearer " + token }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.success !== true) {
      throw new Error(response.status === 404
        ? "This resume is unavailable or still being processed or indexed. Refresh and try again."
        : result.message || "Could not delete this resume. Please try again.");
    }
    if (localStorage.getItem("talentlens_token") !== token) return;
    // Ignore any refresh that began before the deletion was confirmed.
    resumeListRequest.current++;
    setCandidateResumes(current => current.filter(r => String(r._id) !== String(item._id)));
    setResumeId(current => String(current) === String(item._id) ? null : current);
    setResume(current => String(current?._id || current?.resumeId) === String(item._id) ? null : current);
    setCandidateResumesError("");
    setApplicationNotice({type:"success",message:"Resume deleted from your library."});
    await loadCandidateResumes(true);
  };

  const downloadSavedResume = async (item, applicationId = null) => {
    const token = localStorage.getItem("talentlens_token");
    if (!token || !item) return;
    try {
      const endpoint = applicationId ? `/api/applications/${applicationId}/resume/file` : `/api/resumes/${item._id}/file`;
      const response = await fetch(API_BASE+endpoint,{headers:{Authorization:`Bearer ${token}`}});
      if (!response.ok) {
        const body = await response.json().catch(()=>({})); throw new Error(body.message || "Unable to download this resume.");
      }
      const blob = await response.blob();
      if (localStorage.getItem("talentlens_token") !== token) return;
      const url = URL.createObjectURL(blob); const link=document.createElement("a");
      link.href=url; link.download=item.fileName || "resume";document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    } catch(e) {
      if (user?.role === "candidate") setApplicationNotice({type:"error",message:e.message || "Unable to download this resume."});
      else setError(e.message || "Unable to download this resume.");
    }
  };

  // ---------------------------------------------
  // HR LOGIN
  // ---------------------------------------------

  const handleLogin = async (event) => {
    event.preventDefault();
    setLoggingIn(true);
    setLoginError("");

    try {
      const response = await fetch(`${API_BASE}/api/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          email: loginEmail,
          password: loginPassword
        })
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Login failed");
      }

      const loggedInUser = result?.data?.user;

      if (!loggedInUser?.role || loggedInUser.role !== selectedRole) {
        throw new Error(
          `This account is not authorized for the ${selectedRole === "candidate" ? "Candidate" : "HR"} portal.`
        );
      }

      localStorage.setItem("talentlens_token", result.data.token);
      localStorage.setItem("talentlens_user", JSON.stringify(loggedInUser));

      setUser(loggedInUser);
      setIsLoggedIn(true);
      setLoginEmail("");
      setLoginPassword("");
      setLoginError("");
    } catch (error) {
      console.error("Login error:", error);
      setLoginError(error.message || "Login failed");
    } finally {
      setLoggingIn(false);
    }
  };

  // ---------------------------------------------
  // GOOGLE SIGN-IN (CANDIDATES ONLY)
  // ---------------------------------------------

  const handleGoogleLogin = async (credentialResponse) => {
    if (selectedRole !== "candidate") {
      setLoginError("Google sign-in is available only for candidates.");
      return;
    }

    if (!credentialResponse?.credential) {
      setLoginError("Google sign-in did not return a valid credential. Please try again.");
      return;
    }

    setLoggingIn(true);
    setLoginError("");

    try {
      const response = await fetch(`${API_BASE}/api/auth/google`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credential: credentialResponse.credential })
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.message || "Google sign-in failed.");
      }

      const loggedInUser = result?.data?.user;
      const token = result?.data?.token;

      if (!token || loggedInUser?.role !== "candidate") {
        throw new Error("Google sign-in is available only for candidate accounts.");
      }

      localStorage.setItem("talentlens_token", token);
      localStorage.setItem("talentlens_user", JSON.stringify(loggedInUser));
      setUser(loggedInUser);
      setIsLoggedIn(true);
      setLoginEmail("");
      setLoginPassword("");
      setLoginError("");
    } catch (error) {
      console.error("Google sign-in error:", error);
      setLoginError(error.message || "Google sign-in failed.");
    } finally {
      setLoggingIn(false);
    }
  };

  // ---------------------------------------------
  // CANDIDATE PROFILE API
  // ---------------------------------------------

  const loadCandidateProfile = async () => {
    const token = localStorage.getItem("talentlens_token");
    if (!token || user?.role !== "candidate") return;

    setProfileLoading(true);
    setProfileError("");

    try {
      const response = await fetch(`${API_BASE}/api/candidates/profile`, {
        headers: { Authorization: `Bearer ${token}` }
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Failed to load profile");
      }

      if (result?.data) {
        setCandidateProfile({
          ...emptyCandidateProfile,
          ...result.data
        });
      }
    } catch (error) {
      console.error("Candidate profile load error:", error);
      setProfileError(error.message || "Failed to load profile");
    } finally {
      setProfileLoading(false);
    }
  };

  // ---------------------------------------------
  // CANDIDATE JOBS API
  // ---------------------------------------------

  const loadCandidateJobs = async () => {
    const token = localStorage.getItem("talentlens_token");
    if (!token || user?.role !== "candidate") return;

    setJobsLoading(true);
    setJobsError("");

    try {
      const response = await fetch(`${API_BASE}/api/jobs/candidate`, {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.message || "Failed to load available jobs"
        );
      }

      setCandidateJobs(
        Array.isArray(result?.data)
          ? result.data
          : []
      );
    } catch (error) {
      console.error("Candidate jobs load error:", error);
      setJobsError(
        error.message || "Failed to load available jobs"
      );
    } finally {
      setJobsLoading(false);
    }
  };

  // ---------------------------------------------
  // HR JOBS API
  // ---------------------------------------------
  // Loads jobs belonging to the authenticated HR company.

  const loadHRJobs = async (quiet = false) => {
    const token = localStorage.getItem("talentlens_token");

    if (!token || user?.role !== "hr") {
      return;
    }

    if (!quiet) setHrJobsLoading(true);
    if (!quiet) setHrJobsError("");

    try {
      const response = await fetch(`${API_BASE}/api/jobs`, {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.message || "Failed to load jobs"
        );
      }

      setHrJobs(
        Array.isArray(result?.data)
          ? result.data
          : []
      );
    } catch (error) {
      console.error("HR jobs load error:", error);

      setHrJobsError(
        error.message || "Failed to load jobs"
      );
    } finally {
      if (!quiet) setHrJobsLoading(false);
    }
  };

  useEffect(() => {
    if (isLoggedIn && user?.role === "candidate") {
      loadCandidateProfile();
    }
  }, [isLoggedIn, user?.role]);

  useEffect(() => {
    if (
      isLoggedIn &&
      user?.role === "candidate" &&
      (activeSection === "Find Jobs" || activeSection === "Dashboard")
    ) {
      loadCandidateJobs();
    }
  }, [isLoggedIn, user?.role, activeSection]);

  // ---------------------------------------------
  // HR JOBS LOAD EFFECT
  // ---------------------------------------------

  useEffect(() => {
    if (
      isLoggedIn &&
      user?.role === "hr" &&
      activeSection === "Jobs"
    ) {
      loadHRJobs();
    }
  }, [isLoggedIn, user?.role, activeSection]);

  useEffect(() => {
    if (isLoggedIn && user?.role === "hr" && ["Dashboard", "Candidates", "AI Matching", "Rankings"].includes(activeSection)) {
      loadHRApplications();
      loadHRJobs();
    }
  }, [isLoggedIn, user?.role, activeSection]);

  useEffect(() => {
    if (isLoggedIn && user?.role === "candidate" && activeSection === "Resume") {
      loadCandidateResumes();
    }
  }, [isLoggedIn, user?.role, activeSection]);
  useEffect(() => {
    if (!isLoggedIn || user?.role !== "candidate" || (activeSection !== "Resume" && !applicationConfirmJob)) return;
    const timer = setInterval(() => {
      if (!document.hidden && !resumeUploadBusy.current) loadCandidateResumes(true);
    }, 15000);
    return () => clearInterval(timer);
  }, [isLoggedIn, user?.role, activeSection, applicationConfirmJob?._id]);

  // ---------------------------------------------
  // APPLY FOR A JOB
  // ---------------------------------------------
  // Sends the selected job ID to the backend.

  const handleCandidateApplyClick = (job) => {
    setMessage(""); setError(""); setApplicationNotice(null); setApplicationSubmitError("");
    setResumeUploadIssues([]);
    setApplicationConfirmJob(job);
    loadCandidateResumes();
  };

  const handleApplyForJob = async (jobId, chosenResumeId) => {
    const token = localStorage.getItem("talentlens_token");
    if (!token || !jobId || !chosenResumeId || applying) return;
    setApplying(true); setApplicationSubmitError(""); setApplicationNotice(null);
    try {
      const response = await fetch(`${API_BASE}/api/applications`, {
        method:"POST", headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},
        body:JSON.stringify({jobId, resumeId:chosenResumeId})
      });
      const result = await response.json().catch(()=>({}));
      if (!response.ok) throw new Error(result.message || "Failed to submit application.");
      if (localStorage.getItem("talentlens_token") !== token) return;
      setApplicationConfirmJob(null);
      setApplicationNotice({type:"success",message:result.message || "Application submitted successfully."});
      await loadCandidateApplications();
    } catch(e) {
      if (localStorage.getItem("talentlens_token") === token) {
        setApplicationSubmitError(e.message || "Unable to submit application.");
        await loadCandidateResumes();
      }
    } finally { setApplying(false); }
  };

  // ---------------------------------------------
  // LOAD CANDIDATE APPLICATIONS
  // ---------------------------------------------

  const loadCandidateApplications = async (quiet = false) => {
    const token = localStorage.getItem("talentlens_token");

    if (!token || user?.role !== "candidate") return;

    if (!quiet) setApplicationsLoading(true);
    if (!quiet) setApplicationsError("");

    try {
      const response = await fetch(
        `${API_BASE}/api/applications/my`,
        {
          headers: {
            Authorization: `Bearer ${token}`
          }
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.message || "Failed to load applications"
        );
      }

      setCandidateApplications(
        Array.isArray(result?.data)
          ? result.data
          : []
      );
    } catch (error) {
      console.error(
        "Candidate applications load error:",
        error
      );

      setApplicationsError(
        error.message || "Failed to load applications"
      );
    } finally {
      if (!quiet) setApplicationsLoading(false);
    }
  };

  useEffect(() => {
    if (
      isLoggedIn &&
      user?.role === "candidate" &&
      (activeSection === "My Applications" || activeSection === "Dashboard")
    ) {
      loadCandidateApplications();
    }
  }, [isLoggedIn, user?.role, activeSection]);

  useEffect(() => {
    if (!isLoggedIn || user?.role !== "hr" || !["Jobs", "AI Matching", "Rankings", "Candidates", "Dashboard"].includes(activeSection)) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      loadHRJobs(true); loadHRApplications(true);
      if (activeSection === "Rankings" && rankingJobId && !rankingLoading) loadRanking(rankingJobId, true);
    }, 15000);
    return () => clearInterval(timer);
  }, [isLoggedIn, user?.role, activeSection, rankingJobId, rankingLoading]);
  useEffect(() => {
    if (!isLoggedIn || user?.role !== "candidate" || !["My Applications", "Dashboard"].includes(activeSection)) return;
    const timer = setInterval(() => { if (!document.hidden) loadCandidateApplications(true); }, 30000);
    return () => clearInterval(timer);
  }, [isLoggedIn, user?.role, activeSection]);

  const handleCandidateProfileChange = (field, value) => {
    setCandidateProfile((current) => ({
      ...current,
      [field]: value
    }));
  };

  const addProfileItem = (field, value, clearInput) => {
    const cleanValue = value.trim();

    if (!cleanValue) return;

    setCandidateProfile((current) => ({
      ...current,
      [field]: [
        ...(current[field] || []),
        cleanValue
      ]
    }));

    clearInput("");
  };

  const removeProfileItem = (field, index) => {
    setCandidateProfile((current) => ({
      ...current,
      [field]: current[field].filter(
        (_, itemIndex) => itemIndex !== index
      )
    }));
  };

  const handleSaveCandidateProfile = async (event) => {
    event.preventDefault();

    setProfileSaving(true);
    setProfileMessage("");
    setProfileError("");

    try {
      const token = localStorage.getItem("talentlens_token");

      const response = await fetch(
        `${API_BASE}/api/candidates/profile`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify(candidateProfile)
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.message || "Failed to save profile"
        );
      }

      if (result?.data) {
        setCandidateProfile({
          ...emptyCandidateProfile,
          ...result.data
        });
      }

      setProfileMessage(
        "Profile saved successfully."
      );
    } catch (error) {
      console.error(
        "Candidate profile save error:",
        error
      );

      setProfileError(
        error.message || "Failed to save profile"
      );
    } finally {
      setProfileSaving(false);
    }
  };

  // ---------------------------------------------
  // HR LOGOUT
  // ---------------------------------------------

  const handleLogout = () => {
    localStorage.removeItem("talentlens_token");
    localStorage.removeItem("talentlens_user");
    sessionStorage.removeItem("talentlens_section");

    setUser(null);
    setIsLoggedIn(false);
    setLoginEmail("");
    setLoginPassword("");
    setLoginError("");
    setSelectedRole("");

    resumeListRequest.current++;
    setCandidateResumes([]); setCandidateResumesLoading(false); setCandidateResumesError(""); setResumeUploadIssues([]);
    setResumeId(null); setResume(null); setSelectedFile(null); setApplicationConfirmJob(null); setApplicationNotice(null);
    setCandidateProfile(emptyCandidateProfile);
    setProfileMessage("");
    setProfileError("");
  };

  useEffect(() => {
  const token = localStorage.getItem("talentlens_token");
  if (!isLoggedIn || !token) return;

  let cancelled = false;

  const verifySession = async () => {
    try {
      const response = await fetch(`${API_BASE}/api/auth/profile`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      // Log out ONLY if the server says the token is invalid or expired.
      if (!cancelled && (response.status === 401 || response.status === 403)) {
        handleLogout();
      }
    } catch {
      // Network error or a sleeping Render server: stay logged in.
    }
  };

  verifySession();

  return () => {
    cancelled = true;
  };
}, []);

  // ---------------------------------------------
  // NAVIGATION
  // ---------------------------------------------

  const handleNavigation = (section) => {
    setActiveSection(section);

    // Normal Candidates navigation shows all applications.
    // Ranking -> Analysis navigation sets a specific job filter directly.
    setCandidateJobFilterId("");

    setMessage("");
    setError("");
  };

  // ---------------------------------------------
  // HR JOB CREATION
  // ---------------------------------------------

  const handleCreateJob = () => {
    setActiveSection("Jobs");
    setEditingJobId(null);
    setJobForm(emptyJobForm);
    setShowJobForm(true);
    setCreateJobError("");
    setMessage("");
    setError("");
  };

  const handleJobFormChange = (event) => {
    const { name, value } = event.target;

    setJobForm((current) => ({
      ...current,
      [name]: value
    }));

    if (createJobError) {
      setCreateJobError("");
    }
  };

  const resetJobForm = () => {
    setJobForm(emptyJobForm);
    setShowJobForm(false);
    setCreateJobError("");
    setEditingJobId(null);
    setCreatingJob(false);
    setUpdatingJob(false);
  };

  const formatDateForJobForm = (value) => {
    if (!value) return "";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "";
    }

    return date.toISOString().slice(0, 10);
  };

  const joinJobFormList = (value) =>
    Array.isArray(value) ? value.join("\n") : "";

  const handleEditJob = (job) => {
    if (!job?._id) {
      setError("Job ID is missing.");
      return;
    }

    setActiveSection("Jobs");
    setEditingJobId(job._id);
    setCreateJobError("");
    setMessage("");
    setError("");

    setJobForm({
      title: job.title || "",
      description: job.description || "",
      responsibilities: joinJobFormList(job.responsibilities),
      location: job.location || "",
      workMode: job.workMode || "On-site",
      employmentType: job.employmentType || "Full-time",
      salary: job.salary || "",
      contractPeriod: job.contractPeriod || "",
      minimumExperience:
        job.minimumExperience === undefined ||
        job.minimumExperience === null
          ? ""
          : String(job.minimumExperience),
      education: job.education || "",
      applicationDeadline: formatDateForJobForm(
        job.applicationDeadline
      ),
      requiredSkills: joinJobFormList(job.requiredSkills),
      preferredSkills: joinJobFormList(job.preferredSkills),
      evaluationCriteria: joinJobFormList(job.evaluationCriteria),
      internalNotes: job.internalNotes || "",
      jobStatus: job.jobStatus || "Draft"
    });

    setShowJobForm(true);
  };

  const splitJobFormList = (value) =>
    value
      .split(/[,\n]/)
      .map((item) => item.trim())
      .filter(Boolean);

  const handleCreateJobSubmit = async (event) => {
    event.preventDefault();

    const token = localStorage.getItem("talentlens_token");

    if (!token) {
      setCreateJobError("Your session has expired. Please log in again.");
      return;
    }

    if (!jobForm.title.trim()) {
      setCreateJobError("Job title is required.");
      return;
    }

    if (!jobForm.description.trim()) {
      setCreateJobError("Job description is required.");
      return;
    }

    if (
      jobForm.minimumExperience === "" ||
      Number.isNaN(Number(jobForm.minimumExperience)) ||
      Number(jobForm.minimumExperience) < 0
    ) {
      setCreateJobError(
        "Minimum experience must be a valid non-negative number."
      );
      return;
    }

    if (!jobForm.applicationDeadline) {
      setCreateJobError("Application deadline is required.");
      return;
    }

    if (!jobForm.jobStatus) {
      setCreateJobError("Job status is required.");
      return;
    }

    setCreatingJob(true);
    setCreateJobError("");
    setMessage("");
    setError("");

    try {
      const response = await fetch(`${API_BASE}/api/jobs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          title: jobForm.title.trim(),
          description: jobForm.description.trim(),
          responsibilities: splitJobFormList(jobForm.responsibilities),
          location: jobForm.location.trim(),
          workMode: jobForm.workMode,
          employmentType: jobForm.employmentType,
          salary: jobForm.salary.trim(),
          contractPeriod: jobForm.contractPeriod.trim(),
          minimumExperience: Number(jobForm.minimumExperience),
          education: jobForm.education.trim(),
          applicationDeadline: jobForm.applicationDeadline,
          requiredSkills: splitJobFormList(jobForm.requiredSkills),
          preferredSkills: splitJobFormList(jobForm.preferredSkills),
          evaluationCriteria: splitJobFormList(
            jobForm.evaluationCriteria
          ),
          internalNotes: jobForm.internalNotes.trim(),
          jobStatus: jobForm.jobStatus
        })
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result?.message || "Failed to create job."
        );
      }

      setMessage(
        result?.message || "Job created successfully."
      );

      resetJobForm();

      // Refresh the real HR job list from MongoDB.
      await loadHRJobs();
    } catch (error) {
      console.error("Create job error:", error);

      // Keep the form open and preserve all entered values.
      setCreateJobError(
        error.message || "Failed to create job."
      );
    } finally {
      setCreatingJob(false);
    }
  };

  // ---------------------------------------------
  // FEATURE BUTTONS
  // ---------------------------------------------

  const handleMatching = () => {
    setActiveSection("AI Matching");

    setMessage(
      "AI Matching will be connected after the Job module."
    );
  };

  const handleRanking = () => {
    setActiveSection("Rankings");

    setMessage(
      "Candidate Ranking will be connected after Matching."
    );
  };

  // ---------------------------------------------
  // COMMON ROLE SELECTION + LOGIN SCREEN
  // ---------------------------------------------

  if (!isLoggedIn) {
    const choosingRole = !selectedRole;
    const isCandidate = selectedRole === "candidate";
    return (
      <main className="tl-entry">
        <div className="tl-entry-shell">
          <aside className="tl-entry-intro">
            <div className="tl-brand">
              <span className="tl-mark" aria-hidden="true">T</span>
              <div>
                <span className="tl-brand-name">TalentNova</span>
                <span className="tl-brand-sub">AI Recruitment</span>
              </div>
            </div>
            <div className="tl-intro-copy">
              {choosingRole ? (
                <>
                  <h1>Find the right people.<br /><em>Find your next opportunity.</em></h1>
                  <p>One workspace for recruiters and candidates, with AI-assisted resume analysis and job matching.</p>
                </>
              ) : isCandidate ? (
                <>
                  <h1>Move your career <em>forward.</em></h1>
                  <p>Build your profile, discover open roles and track your applications in one place.</p>
                </>
              ) : (
                <>
                  <h1>Make better <em>hiring decisions.</em></h1>
                  <p>Manage job postings, evaluate candidate skills and review application insights from a single workspace.</p>
                </>
              )}
            </div>
          </aside>
          <section className="tl-entry-panel" aria-label={choosingRole ? "Choose portal" : "Sign in"}>
            <div className="tn-entry-theme"><ThemeToggle /></div>
            {choosingRole ? (
              <>
                <h2>Choose your portal</h2>
                <p>Select the workspace that matches your role.</p>
                <div className="tl-role-list">
                  <button type="button" className="tl-role-card"
                    onClick={() => { setSelectedRole("hr"); setLoginError(""); }}>
                    <span className="tl-role-icon" aria-hidden="true">HR</span>
                    <span><strong>HR Portal</strong><small>Post jobs, review applications and evaluate candidates.</small></span>
                    <span className="tl-role-arrow" aria-hidden="true">→</span>
                  </button>
                  <button type="button" className="tl-role-card"
                    onClick={() => { setSelectedRole("candidate"); setLoginError(""); }}>
                    <span className="tl-role-icon" aria-hidden="true">CV</span>
                    <span><strong>Candidate Portal</strong><small>Find opportunities, upload your resume and apply.</small></span>
                    <span className="tl-role-arrow" aria-hidden="true">→</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <button type="button" className="tl-back"
                  onClick={() => { setSelectedRole(""); setLoginError(""); }}>← Choose another portal</button>
                <div className="tl-portal-label">{isCandidate ? "Candidate portal" : "HR portal"}</div>
                <h2>Welcome back</h2>
                <p className="tl-login-desc">{isCandidate
                  ? "Sign in with your Google account to continue."
                  : "Sign in to access your recruitment workspace."}</p>
                {loginError && <div className="tl-auth-error" role="alert">{loginError}</div>}
                {isCandidate ? (
                  <>
                    <div className="tl-google-box">
                      <GoogleLogin
                        onSuccess={handleGoogleLogin}
                        onError={() => setLoginError("Google sign-in was cancelled or failed. Please try again.")}
                        theme={theme === "dark" ? "filled_black" : "outline"}
                        text="continue_with"
                        shape="rectangular"
                        width="280"
                        useOneTap={false}
                      />
                    </div>
                    <p className="tl-login-foot">Candidate accounts only. No separate password required.</p>
                  </>
                ) : (
                  <form className="tl-login-form" onSubmit={handleLogin}>
                    <label htmlFor="tl-hr-email">HR email</label>
                    <input id="tl-hr-email" type="email" autoComplete="email"
                      value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)}
                      placeholder="Enter HR email" required />
                    <label htmlFor="tl-hr-password">Password</label>
                    <input id="tl-hr-password" type="password" autoComplete="current-password"
                      value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)}
                      placeholder="Enter password" required />
                    <button className="tl-login-submit" type="submit" disabled={loggingIn}>
                      {loggingIn ? "Signing in..." : "Sign in as HR"}
                    </button>
                  </form>
                )}
              </>
            )}
          </section>
        </div>
      </main>
    );
  }

  // ---------------------------------------------
  // CANDIDATE PORTAL
  // ---------------------------------------------

  if (isLoggedIn && user?.role === "candidate") {
    const fieldStyle = {
      width: "100%",
      boxSizing: "border-box",
      padding: "12px 14px",
      border: "1px solid var(--tn-border-strong, #d1d5db)",
      borderRadius: "10px",
      fontSize: "14px",
      background: "var(--tn-surface, #fff)"
    };

    const labelStyle = {
      display: "block",
      marginBottom: "7px",
      fontSize: "13px",
      fontWeight: "700",
      color: "var(--tn-text-secondary, #374151)"
    };

    return (
      <div
        className="candidate-portal"
        style={{
          minHeight: "100vh",
          background: "var(--tn-surface-subtle, #f8fafc)",
          color: "var(--tn-fg, #111827)"
        }}
      >
        <input id="resume-upload-input" type="file" accept=".pdf,.docx" multiple onChange={handleFileSelected} style={{display:"none"}}/>
        <header className="candidate-topbar">
          <div className="tl-brand">
            <span className="tl-mark" aria-hidden="true">T</span>
            <div>
              <span className="tl-brand-name">TalentNova</span>
              <span className="tl-brand-sub">Candidate Portal</span>
            </div>
          </div>
          <div className="tl-user">
            <span className="tl-avatar" aria-hidden="true">
              {String(user?.name || "Candidate").trim().slice(0, 1).toUpperCase() || "C"}
            </span>
            <div className="tl-user-details">
              <strong>{user?.name || "Candidate"}</strong>
              <small>Candidate account</small>
            </div>
            <ThemeToggle />
            <NotificationCenter apiBase={API_BASE} userKey={user?._id || user?.email} />
            <button type="button" className="secondary-button" onClick={handleLogout}>Logout</button>
          </div>
        </header>


        <main
          className="candidate-main"
          data-section={activeSection}
          style={{
            maxWidth: "none",
            margin: "0 auto",
            padding: "38px clamp(24px, 5vw, 76px) 64px"
          }}
        >
          <div className="tl-candidate-hero" style={{ marginBottom: "28px" }}>
            <p
              style={{
                margin: 0,
                color: "var(--tn-link, #2563eb)",
                fontSize: "12px",
                fontWeight: "800",
                letterSpacing: "0.08em"
              }}
            >
              CANDIDATE WORKSPACE
            </p>

            <h1
              style={{
                margin: "8px 0 6px",
                fontSize: "32px"
              }}
            >
              Welcome, {user?.name || "Candidate"}
            </h1>

            <p
              style={{
                margin: 0,
                color: "var(--tn-muted, #64748b)"
              }}
            >
              Build your profile once and let TalentNova use it for intelligent job matching.
            </p>
          </div>

          <nav
            className="candidate-nav"
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "10px",
              marginBottom: "30px"
            }}
          >
            {[
              "Dashboard",
              "Find Jobs",
              "My Applications",
              "Resume",
              "Profile",
              "Settings"
            ].map((section) => (
              <button
                key={section}
                type="button"
                aria-current={activeSection === section ? "page" : undefined}
                onClick={() =>
                  handleNavigation(section)
                }
                style={{
                  border: "1px solid",
                  borderColor:
                    activeSection === section
                      ? "var(--tn-focus, #2563eb)"
                      : "var(--tn-border, #e5e7eb)",
                  background:
                    activeSection === section
                      ? "var(--tn-info-bg, #eff6ff)"
                      : "var(--tn-surface, #ffffff)",
                  color:
                    activeSection === section
                      ? "var(--tn-info-fg, #1d4ed8)"
                      : "var(--tn-text-secondary, #475569)",
                  borderRadius: "9px",
                  padding: "9px 13px",
                  fontWeight: "700",
                  cursor: "pointer"
                }}
              >
                <span className="tl-nav-icon" aria-hidden="true">{{"Dashboard":"⌂","Find Jobs":"▣","My Applications":"▤","Resume":"▥","Profile":"◎","Settings":"⚙︎"}[section]}</span>
                {section}
              </button>
            ))}
          </nav>

          {activeSection === "Find Jobs" ? (
            <section>
              <div style={{ marginBottom: "20px" }}>
                <h2 style={{ margin: 0 }}>
                  Find Jobs
                </h2>

                <p
                  style={{
                    margin: "6px 0 0",
                    color: "var(--tn-muted, #64748b)"
                  }}
                >
                  Explore available opportunities. Internal HR evaluation criteria are not shown here.
                </p>
              </div>

              {jobsLoading && (
                <div
                  style={{
                    background: "var(--tn-surface, #fff)",
                    border: "1px solid var(--tn-border, #e5e7eb)",
                    borderRadius: "14px",
                    padding: "22px",
                    color: "var(--tn-muted, #64748b)"
                  }}
                >
                  Loading available jobs...
                </div>
              )}

              {jobsError && (
                <div
                  style={{
                    marginBottom: "16px",
                    padding: "12px 14px",
                    borderRadius: "10px",
                    background: "var(--tn-danger-bg, #fef2f2)",
                    color: "var(--tn-danger-fg, #b91c1c)",
                    border: "1px solid var(--tn-danger-line, #fecaca)",
                    fontWeight: "600"
                  }}
                >
                  ⚠ {jobsError}
                </div>
              )}

              {!jobsLoading &&
                !jobsError &&
                candidateJobs.length === 0 && (
                  <div
                    style={{
                      background: "var(--tn-surface, #fff)",
                      border: "1px solid var(--tn-border, #e5e7eb)",
                      borderRadius: "14px",
                      padding: "28px",
                      color: "var(--tn-muted, #64748b)"
                    }}
                  >
                    No jobs are currently available.
                  </div>
                )}

              <div
                className="tl-job-grid"
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    "repeat(auto-fit, minmax(300px, 1fr))",
                  gap: "18px"
                }}
              >
                {candidateJobs.map((job) => (
                  <article
                    className="tl-job-card"
                    key={job._id}
                    style={{
                      background: "var(--tn-surface, #fff)",
                      border: "1px solid var(--tn-border, #e5e7eb)",
                      borderRadius: "16px",
                      padding: "22px",
                      boxShadow:
                        "0 5px 16px rgba(15, 23, 42, 0.05)"
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: "12px",
                        alignItems: "flex-start"
                      }}
                    >
                      <div>
                        <h3
                          style={{
                            margin: 0,
                            fontSize: "20px"
                          }}
                        >
                          {job.title || "Untitled Job"}
                        </h3>

                        <p
                          style={{
                            margin: "5px 0 0",
                            color: "var(--tn-link, #2563eb)",
                            fontWeight: "700"
                          }}
                        >
                          {job.company || "Company"}
                        </p>
                      </div>

                      <span
                        style={{
                          padding: "6px 9px",
                          borderRadius: "16px",
                          background: "var(--tn-success-bg, #ecfdf5)",
                          color: "var(--tn-success-fg, #047857)",
                          fontSize: "12px",
                          fontWeight: "700",
                          whiteSpace: "nowrap"
                        }}
                      >
                        Open
                      </span>
                    </div>

                    <p
                      style={{
                        color: "var(--tn-text-secondary, #475569)",
                        lineHeight: 1.6,
                        margin: "16px 0"
                      }}
                    >
                      {job.description ||
                        "No job description provided."}
                    </p>

                    <div
                      style={{
                        display: "grid",
                        gap: "9px",
                        fontSize: "13px",
                        color: "var(--tn-text-secondary, #475569)",
                        marginBottom: "16px"
                      }}
                    >
                      <div>
                        <strong>Education:</strong>{" "}
                        {job.education || "Not specified"}
                      </div>

                      <div>
                        <strong>Experience:</strong>{" "}
                        {job.minimumExperience ?? 0} years minimum
                      </div>
                    </div>

                    {Array.isArray(job.responsibilities) &&
                      job.responsibilities.length > 0 && (
                        <div style={{ marginBottom: "18px" }}>
                          <strong
                            style={{ fontSize: "13px" }}
                          >
                            Responsibilities
                          </strong>

                          <ul
                            style={{
                              margin: "8px 0 0",
                              paddingLeft: "20px",
                              color: "var(--tn-muted, #64748b)",
                              fontSize: "13px",
                              lineHeight: 1.6
                            }}
                          >
                            {job.responsibilities.map(
                              (item, index) => (
                                <li key={index}>
                                  {item}
                                </li>
                              )
                            )}
                          </ul>
                        </div>
                      )}

                    <button
                      type="button"
                      onClick={() => handleCandidateApplyClick(job)}
                      disabled={candidateResumesLoading}
                      style={{
                        width: "100%",
                        border: "none",
                        borderRadius: "10px",
                        padding: "12px",
                        background: "var(--tn-action-solid, #111827)",
                        color: "var(--tn-on-solid, #fff)",
                        fontWeight: "700",
                        cursor: "pointer"
                      }}
                    >
                      {candidateResumesLoading ? "Checking resume..." : "Apply Now"}
                    </button>
                  </article>
                ))}
              </div>
            </section>
          ) : activeSection === "Profile" ? (
            <section
              style={{
                background: "var(--tn-surface, #fff)",
                border: "1px solid var(--tn-border, #e5e7eb)",
                borderRadius: "18px",
                padding: "28px"
              }}
            >
              <div style={{ marginBottom: "24px" }}>
                <h2 style={{ margin: 0 }}>
                  My Profile
                </h2>

                <p
                  style={{
                    margin: "6px 0 0",
                    color: "var(--tn-muted, #64748b)"
                  }}
                >
                  Add information that helps TalentNova understand your professional background.
                </p>
              </div>

              {profileLoading && (
                <div
                  style={{
                    marginBottom: "16px",
                    color: "var(--tn-muted, #64748b)"
                  }}
                >
                  Loading profile...
                </div>
              )}

              {profileMessage && (
                <div
                  style={{
                    marginBottom: "16px",
                    padding: "12px 14px",
                    borderRadius: "10px",
                    background: "var(--tn-success-bg, #ecfdf5)",
                    color: "var(--tn-success-fg, #047857)",
                    border: "1px solid var(--tn-success-line, #a7f3d0)",
                    fontWeight: "600"
                  }}
                >
                  ✓ {profileMessage}
                </div>
              )}

              {profileError && (
                <div
                  style={{
                    marginBottom: "16px",
                    padding: "12px 14px",
                    borderRadius: "10px",
                    background: "var(--tn-danger-bg, #fef2f2)",
                    color: "var(--tn-danger-fg, #b91c1c)",
                    border: "1px solid var(--tn-danger-line, #fecaca)",
                    fontWeight: "600"
                  }}
                >
                  ⚠ {profileError}
                </div>
              )}

              <form
                onSubmit={handleSaveCandidateProfile}
              >
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns:
                      "repeat(auto-fit, minmax(240px, 1fr))",
                    gap: "18px"
                  }}
                >
                  <div>
                    <label style={labelStyle}>
                      Phone
                    </label>

                    <input
                      value={candidateProfile.phone}
                      onChange={(e) =>
                        handleCandidateProfileChange(
                          "phone",
                          e.target.value
                        )
                      }
                      style={fieldStyle}
                      placeholder="Phone number"
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>
                      Location
                    </label>

                    <input
                      value={candidateProfile.location}
                      onChange={(e) =>
                        handleCandidateProfileChange(
                          "location",
                          e.target.value
                        )
                      }
                      style={fieldStyle}
                      placeholder="City, State"
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>
                      Education
                    </label>

                    <input
                      value={candidateProfile.education}
                      onChange={(e) =>
                        handleCandidateProfileChange(
                          "education",
                          e.target.value
                        )
                      }
                      style={fieldStyle}
                      placeholder="B.E. Computer Science"
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>
                      Experience (years)
                    </label>

                    <input
                      type="number"
                      min="0"
                      value={candidateProfile.experience}
                      onChange={(e) =>
                        handleCandidateProfileChange(
                          "experience",
                          Number(e.target.value)
                        )
                      }
                      style={fieldStyle}
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>
                      LinkedIn
                    </label>

                    <input
                      value={candidateProfile.linkedin}
                      onChange={(e) =>
                        handleCandidateProfileChange(
                          "linkedin",
                          e.target.value
                        )
                      }
                      style={fieldStyle}
                      placeholder="LinkedIn URL"
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>
                      GitHub
                    </label>

                    <input
                      value={candidateProfile.github}
                      onChange={(e) =>
                        handleCandidateProfileChange(
                          "github",
                          e.target.value
                        )
                      }
                      style={fieldStyle}
                      placeholder="GitHub URL"
                    />
                  </div>
                </div>

                <div style={{ marginTop: "18px" }}>
                  <label style={labelStyle}>
                    Professional Bio
                  </label>

                  <textarea
                    value={candidateProfile.bio}
                    onChange={(e) =>
                      handleCandidateProfileChange(
                        "bio",
                        e.target.value
                      )
                    }
                    rows="4"
                    style={{
                      ...fieldStyle,
                      resize: "vertical"
                    }}
                    placeholder="Briefly describe your professional background."
                  />
                </div>

                <div style={{ marginTop: "22px" }}>
                  <label style={labelStyle}>
                    Skills
                  </label>

                  <div
                    style={{
                      display: "flex",
                      gap: "10px"
                    }}
                  >
                    <input
                      value={skillsInput}
                      onChange={(e) =>
                        setSkillsInput(e.target.value)
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();

                          addProfileItem(
                            "skills",
                            skillsInput,
                            setSkillsInput
                          );
                        }
                      }}
                      style={{
                        ...fieldStyle,
                        flex: 1
                      }}
                      placeholder="Type a skill and press Enter"
                    />

                    <button
                      type="button"
                      onClick={() =>
                        addProfileItem(
                          "skills",
                          skillsInput,
                          setSkillsInput
                        )
                      }
                      style={{
                        border: "none",
                        background: "var(--tn-action-solid, #2563eb)",
                        color: "var(--tn-on-solid, #fff)",
                        borderRadius: "10px",
                        padding: "0 18px",
                        cursor: "pointer"
                      }}
                    >
                      Add
                    </button>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "8px",
                      marginTop: "10px"
                    }}
                  >
                    {candidateProfile.skills.map(
                      (item, index) => (
                        <span
                          key={`${item}-${index}`}
                          style={{
                            padding: "7px 10px",
                            background: "var(--tn-info-bg, #eff6ff)",
                            color: "var(--tn-info-fg, #1d4ed8)",
                            borderRadius: "18px",
                            fontSize: "13px"
                          }}
                        >
                          {item}{" "}

                          <button
                            type="button"
                            onClick={() =>
                              removeProfileItem(
                                "skills",
                                index
                              )
                            }
                            style={{
                              border: 0,
                              background:
                                "transparent",
                              color: "var(--tn-info-fg, #1d4ed8)",
                              cursor: "pointer"
                            }}
                          >
                            ×
                          </button>
                        </span>
                      )
                    )}
                  </div>
                </div>

                <div style={{ marginTop: "22px" }}>
                  <label style={labelStyle}>
                    Projects
                  </label>

                  <div
                    style={{
                      display: "flex",
                      gap: "10px"
                    }}
                  >
                    <input
                      value={projectsInput}
                      onChange={(e) =>
                        setProjectsInput(e.target.value)
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();

                          addProfileItem(
                            "projects",
                            projectsInput,
                            setProjectsInput
                          );
                        }
                      }}
                      style={{
                        ...fieldStyle,
                        flex: 1
                      }}
                      placeholder="Project name or description"
                    />

                    <button
                      type="button"
                      onClick={() =>
                        addProfileItem(
                          "projects",
                          projectsInput,
                          setProjectsInput
                        )
                      }
                      style={{
                        border: "none",
                        background: "var(--tn-action-solid, #2563eb)",
                        color: "var(--tn-on-solid, #fff)",
                        borderRadius: "10px",
                        padding: "0 18px",
                        cursor: "pointer"
                      }}
                    >
                      Add
                    </button>
                  </div>

                  <div
                    style={{ marginTop: "10px" }}
                  >
                    {candidateProfile.projects.map(
                      (item, index) => (
                        <div
                          key={`${item}-${index}`}
                          style={{
                            display: "flex",
                            justifyContent:
                              "space-between",
                            gap: "12px",
                            padding: "9px 12px",
                            background: "var(--tn-surface-subtle, #f8fafc)",
                            borderRadius: "8px",
                            marginBottom: "6px",
                            fontSize: "13px"
                          }}
                        >
                          <span>
                            • {item}
                          </span>

                          <button
                            type="button"
                            onClick={() =>
                              removeProfileItem(
                                "projects",
                                index
                              )
                            }
                            style={{
                              border: 0,
                              background:
                                "transparent",
                              cursor: "pointer"
                            }}
                          >
                            Remove
                          </button>
                        </div>
                      )
                    )}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={
                    profileSaving ||
                    profileLoading
                  }
                  style={{
                    marginTop: "28px",
                    border: "none",
                    borderRadius: "10px",
                    padding: "13px 22px",
                    background: "var(--tn-action-solid, #111827)",
                    color: "var(--tn-on-solid, #fff)",
                    fontWeight: "700",
                    cursor: profileSaving
                      ? "not-allowed"
                      : "pointer",
                    opacity: profileSaving
                      ? 0.7
                      : 1
                  }}
                >
                  {profileSaving
                    ? "Saving Profile..."
                    : "Save Profile"}
                </button>
              </form>
            </section>
          ) : activeSection === "My Applications" ? (
            <section>
              <div style={{ marginBottom: "20px" }}>
                <h2 style={{ margin: 0 }}>
                  My Applications
                </h2>

                <p
                  style={{
                    margin: "6px 0 0",
                    color: "var(--tn-muted, #64748b)"
                  }}
                >
                  Track the jobs you have applied for and monitor your application status.
                </p>
              </div>

              {applicationsLoading && (
                <div
                  style={{
                    background: "var(--tn-surface, #fff)",
                    border: "1px solid var(--tn-border, #e5e7eb)",
                    borderRadius: "14px",
                    padding: "22px",
                    color: "var(--tn-muted, #64748b)"
                  }}
                >
                  Loading your applications...
                </div>
              )}

              {applicationsError && (
                <div
                  style={{
                    marginBottom: "16px",
                    padding: "12px 14px",
                    borderRadius: "10px",
                    background: "var(--tn-danger-bg, #fef2f2)",
                    color: "var(--tn-danger-fg, #b91c1c)",
                    border: "1px solid var(--tn-danger-line, #fecaca)",
                    fontWeight: "600"
                  }}
                >
                  ⚠ {applicationsError}
                </div>
              )}

              {!applicationsLoading &&
                !applicationsError &&
                candidateApplications.length === 0 && (
                  <div
                    style={{
                      background: "var(--tn-surface, #fff)",
                      border: "1px solid var(--tn-border, #e5e7eb)",
                      borderRadius: "14px",
                      padding: "28px",
                      color: "var(--tn-muted, #64748b)"
                    }}
                  >
                    You have not applied for any jobs yet.
                  </div>
                )}

              <div
                style={{
                  display: "grid",
                  gap: "16px"
                }}
              >
                {candidateApplications.map(
                  (application) => {
                    const job =
                      application.job || {};

                    const status =
                      application.status ||
                      "Applied";

                    return (
                      <article
                        className="candidate-application-card"
                        key={application._id}
                        style={{
                          background: "var(--tn-surface, #fff)",
                          border: "1px solid var(--tn-border, #e5e7eb)",
                          borderRadius: "16px",
                          padding: "22px",
                          boxShadow:
                            "0 5px 16px rgba(15, 23, 42, 0.05)"
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent:
                              "space-between",
                            alignItems:
                              "flex-start",
                            gap: "16px",
                            flexWrap: "wrap"
                          }}
                        >
                          <div>
                            <h3
                              style={{
                                margin: 0,
                                fontSize: "20px"
                              }}
                            >
                              {job.title || "Job"}
                            </h3>

                            <p
                              style={{
                                margin:
                                  "5px 0 0",
                                color: "var(--tn-link, #2563eb)",
                                fontWeight: "700"
                              }}
                            >
                              {job.company ||
                                "Company"}
                            </p>
                          </div>

                          <span
                            style={{
                              padding:
                                "7px 12px",
                              borderRadius:
                                "18px",
                              background:
                                status ===
                                "Rejected"
                                  ? "var(--tn-danger-bg, #fef2f2)"
                                  : status ===
                                    "Selected"
                                    ? "var(--tn-success-bg, #ecfdf5)"
                                    : status ===
                                      "Shortlisted"
                                      ? "var(--tn-info-bg, #eff6ff)"
                                      : "var(--tn-surface-raised, #f3f4f6)",
                              color:
                                status ===
                                "Rejected"
                                  ? "var(--tn-danger-fg, #b91c1c)"
                                  : status ===
                                    "Selected"
                                    ? "var(--tn-success-fg, #047857)"
                                    : status ===
                                      "Shortlisted"
                                      ? "var(--tn-info-fg, #1d4ed8)"
                                      : "var(--tn-text-secondary, #475569)",
                              fontSize: "12px",
                              fontWeight: "800",
                              whiteSpace:
                                "nowrap"
                            }}
                          >
                            {status}
                          </span>
                        </div>

                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns:
                              "repeat(auto-fit, minmax(180px, 1fr))",
                            gap: "10px",
                            marginTop: "18px",
                            paddingTop: "16px",
                            borderTop:
                              "1px solid var(--tn-border, #f1f5f9)",
                            fontSize: "13px",
                            color: "var(--tn-text-secondary, #475569)"
                          }}
                        >
                          <div>
                            <strong>
                              Education:
                            </strong>{" "}
                            {job.education ||
                              "Not specified"}
                          </div>

                          <div>
                            <strong>
                              Experience:
                            </strong>{" "}
                            {job.minimumExperience ??
                              0}{" "}
                            years minimum
                          </div>

                          <div>
                            <strong>
                              Applied:
                            </strong>{" "}
                            {application.createdAt
                              ? new Date(
                                  application.createdAt
                                ).toLocaleDateString()
                              : "Recently"}
                          </div>
                        </div>

                        <SubmittedResume resume={application.resume} onDownload={()=>downloadSavedResume(application.resume)}/>
                        {status === "Shortlisted" && <InterviewDetails interview={application.interview}/>}
                        <div style={{ marginTop: "16px" }}>
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => {
                              if (candidateFeedback[application._id]) {
                                setCandidateFeedback((current) => ({
                                  ...current,
                                  [application._id]: null
                                }));
                              } else {
                                loadCandidateFeedback(application._id);
                              }
                            }}
                            aria-expanded={Boolean(candidateFeedback[application._id])}
                            disabled={Boolean(feedbackLoading[application._id])}
                          >
                            {feedbackLoading[application._id]
                              ? "Loading Feedback..."
                              : candidateFeedback[application._id]
                                ? "Hide AI Feedback"
                                : "View AI Feedback"}
                          </button>

                          {candidateFeedback[application._id] && (
                            <div className="tl-feedback"
                              style={{
                                marginTop: "14px",
                                padding: "18px",
                                background: "var(--tn-surface-subtle, #f8fafc)",
                                border: "1px solid var(--tn-border, #e2e8f0)",
                                borderRadius: "12px",
                                display: "grid",
                                gap: "16px"
                              }}
                            >
                              <div>
                                <strong style={{ fontSize: "16px", color: "var(--tn-fg, #0f172a)" }}>
                                  Candidate-safe AI Feedback
                                </strong>
                              </div>

                              <div>
                                <strong style={{ fontSize: "13px", color: "var(--tn-fg, #0f172a)" }}>
                                  Feedback Summary
                                </strong>
                                <p style={{ margin: "6px 0 0", color: "var(--tn-text-secondary, #475569)", lineHeight: 1.7, fontSize: "13px" }}>
                                  {candidateFeedback[application._id]?.feedback?.summary ||
                                    "A detailed feedback summary is not available for this evaluation."}
                                </p>
                              </div>

                              <div>
                                <strong style={{ fontSize: "13px", color: "var(--tn-fg, #0f172a)" }}>
                                  Matched Skills
                                </strong>
                                <div style={{ display: "flex", flexWrap: "wrap", gap: "7px", marginTop: "8px" }}>
                                  {(candidateFeedback[application._id]?.feedback?.matchedSkills || []).length > 0 ? (
                                    candidateFeedback[application._id].feedback.matchedSkills.map((skill, index) => (
                                      <span
                                        key={`${skill}-${index}`}
                                        style={{
                                          padding: "6px 10px",
                                          borderRadius: "20px",
                                          background: "var(--tn-success-bg, #dcfce7)",
                                          color: "var(--tn-success-fg, #166534)",
                                          fontSize: "12px"
                                        }}
                                      >
                                        {skill}
                                      </span>
                                    ))
                                  ) : (
                                    <span style={{ color: "var(--tn-muted, #64748b)", fontSize: "13px" }}>
                                      No matched skills recorded.
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div>
                                <strong style={{ fontSize: "13px", color: "var(--tn-fg, #0f172a)" }}>
                                  Skills to Improve
                                </strong>
                                <div style={{ display: "grid", gap: "10px", marginTop: "8px" }}>
                                  {(candidateFeedback[application._id]?.feedback?.skillsToImprove || []).length > 0 ? (
                                    candidateFeedback[application._id].feedback.skillsToImprove.map((item, index) => (
                                      <div
                                        key={`${item.skill || "skill"}-${index}`}
                                        style={{
                                          padding: "12px",
                                          borderRadius: "10px",
                                          background: "var(--tn-warning-bg, #fff7ed)",
                                          border: "1px solid var(--tn-warning-line, #fed7aa)"
                                        }}
                                      >
                                        <strong style={{ fontSize: "13px", color: "var(--tn-warning-fg, #9a3412)" }}>
                                          {typeof item === "string" ? item : item.skill || "Skill development"}
                                        </strong>
                                        {typeof item === "object" && item?.recommendation && (
                                          <p style={{ margin: "5px 0 0", color: "var(--tn-text-secondary, #475569)", fontSize: "13px", lineHeight: 1.6 }}>
                                            {item.recommendation}
                                          </p>
                                        )}
                                      </div>
                                    ))
                                  ) : (candidateFeedback[application._id]?.feedback?.missingSkills || []).length > 0 ? (
                                    candidateFeedback[application._id].feedback.missingSkills.map((skill, index) => (
                                      <div
                                        key={`${skill}-${index}`}
                                        style={{
                                          padding: "10px 12px",
                                          borderRadius: "10px",
                                          background: "var(--tn-warning-bg, #fff7ed)",
                                          color: "var(--tn-warning-fg, #9a3412)",
                                          fontSize: "13px"
                                        }}
                                      >
                                        <strong>{skill}</strong>
                                        <p style={{ margin: "5px 0 0", color: "var(--tn-text-secondary, #475569)" }}>
                                          Focus on developing practical experience with this skill.
                                        </p>
                                      </div>
                                    ))
                                  ) : (
                                    <p style={{ margin: 0, color: "var(--tn-text-secondary, #475569)", fontSize: "13px", lineHeight: 1.6 }}>
                                      No missing required skills were recorded for this evaluation. Continue strengthening your practical experience.
                                    </p>
                                  )}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  }
                )}
              </div>
            </section>
          ) : activeSection === "Resume" ? (
            <ResumeLibrary resumes={candidateResumes} loading={candidateResumesLoading} error={candidateResumesError}
              uploadIssues={resumeUploadIssues} uploading={uploading} uploadLabel={resumeUploadLabel} retrying={retryingResumeIds}
              onRefresh={()=>loadCandidateResumes()} onUpload={handleUploadResume} onRetry={handleAnalyzeResume} onDownload={r=>downloadSavedResume(r)} onRename={renameSavedResume} onDelete={deleteSavedResume}/>
          ) : activeSection === "Dashboard" ? (
            <section style={{ display: "grid", gap: "20px" }}>
              <div className="tl-dashboard-overview" style={{ background: "var(--tn-surface, #fff)", border: "1px solid var(--tn-border, #e5e7eb)", borderRadius: "18px", padding: "26px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "16px", flexWrap: "wrap" }}>
                  <div>
                    <p style={{ margin: "0 0 8px", color: "var(--tn-link, #2563eb)", fontSize: "12px", fontWeight: "800", letterSpacing: "0.08em" }}>YOUR OVERVIEW</p>
                    <h2 style={{ margin: "0 0 8px", fontSize: "24px" }}>Your career journey starts here</h2>
                    <p style={{ margin: 0, color: "var(--tn-muted, #64748b)", lineHeight: 1.6 }}>Keep your profile current, upload your resume, and explore opportunities that fit your skills.</p>
                  </div>
                  <button type="button" onClick={() => handleNavigation("Find Jobs")} style={{ border: 0, borderRadius: "10px", background: "var(--tn-action-solid, #2563eb)", color: "var(--tn-on-solid, #fff)", padding: "11px 16px", fontWeight: "700", cursor: "pointer" }}>Explore jobs →</button>
                </div>
              </div>
              <div className="tl-candidate-metrics" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "16px" }}>
                {[
                  { label: "Profile skills", value: Array.isArray(candidateProfile.skills) ? candidateProfile.skills.length : 0, note: "Skills added to your profile", action: "Profile", cta: "Update profile" },
                  { label: "Applications", value: applicationsLoading ? "…" : candidateApplications.length, note: "Applications you have submitted", action: "My Applications", cta: "View applications" },
                  { label: "Available jobs", value: jobsLoading ? "…" : candidateJobs.length, note: "Jobs open for applying", action: "Find Jobs", cta: "Browse jobs" }
                ].map((item) => (
                  <article className="tl-candidate-stat" key={item.label} style={{ background: "var(--tn-surface, #fff)", border: "1px solid var(--tn-border, #e5e7eb)", borderRadius: "16px", padding: "20px" }}>
                    <p style={{ margin: 0, color: "var(--tn-muted, #64748b)", fontSize: "13px", fontWeight: "600" }}>{item.label}</p>
                    <p style={{ margin: "10px 0 6px", fontSize: "30px", fontWeight: "800", color: "var(--tn-fg, #111827)" }}>{item.value}</p>
                    <p style={{ margin: "0 0 16px", color: "var(--tn-muted, #64748b)", fontSize: "12px" }}>{item.note}</p>
                    <button type="button" onClick={() => handleNavigation(item.action)} style={{ border: 0, background: "transparent", padding: 0, color: "var(--tn-link, #2563eb)", fontWeight: "700", cursor: "pointer" }}>{item.cta} →</button>
                  </article>
                ))}
              </div>
              <div className="tl-dashboard-actions" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "16px" }}>
                <article style={{ background: "var(--tn-surface, #fff)", border: "1px solid var(--tn-border, #e5e7eb)", borderRadius: "16px", padding: "22px" }}>
                  <h3 style={{ margin: "0 0 8px" }}>Complete your profile</h3>
                  <p style={{ color: "var(--tn-muted, #64748b)", lineHeight: 1.6, margin: "0 0 16px" }}>Add your skills, education, experience, and links so your candidate profile is ready for review.</p>
                  <button type="button" onClick={() => handleNavigation("Profile")} style={{ border: "1px solid var(--tn-border-strong, #d1d5db)", background: "var(--tn-surface, #fff)", borderRadius: "9px", padding: "9px 12px", fontWeight: "700", cursor: "pointer" }}>Edit profile</button>
                </article>
                <article style={{ background: "var(--tn-surface, #fff)", border: "1px solid var(--tn-border, #e5e7eb)", borderRadius: "16px", padding: "22px" }}>
                  <h3 style={{ margin: "0 0 8px" }}>Track your progress</h3>
                  <p style={{ color: "var(--tn-muted, #64748b)", lineHeight: 1.6, margin: "0 0 16px" }}>Check application statuses and review updates from employers in one place.</p>
                  <button type="button" onClick={() => handleNavigation("My Applications")} style={{ border: "1px solid var(--tn-border-strong, #d1d5db)", background: "var(--tn-surface, #fff)", borderRadius: "9px", padding: "9px 12px", fontWeight: "700", cursor: "pointer" }}>View applications</button>
                </article>
              </div>
            </section>
          ) : activeSection === "Settings" ? (
            <section style={{ display: "grid", gap: "18px" }}>
              <AppearanceSettings />
              <div style={{ background: "var(--tn-surface, #fff)", border: "1px solid var(--tn-border, #e5e7eb)", borderRadius: "18px", padding: "26px" }}>
                <h2 style={{ margin: "0 0 8px" }}>Account settings</h2>
                <p style={{ color: "var(--tn-muted, #64748b)", lineHeight: 1.6, margin: "0 0 22px" }}>Review your signed-in account and manage your candidate profile.</p>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "16px" }}>
                  <div style={{ padding: "16px", background: "var(--tn-surface-subtle, #f8fafc)", border: "1px solid var(--tn-border, #e5e7eb)", borderRadius: "12px" }}>
                    <p style={{ margin: "0 0 6px", color: "var(--tn-muted, #64748b)", fontSize: "12px", fontWeight: "700" }}>FULL NAME</p>
                    <p style={{ margin: 0, fontWeight: "700" }}>{user?.name || "Candidate"}</p>
                  </div>
                  <div style={{ padding: "16px", background: "var(--tn-surface-subtle, #f8fafc)", border: "1px solid var(--tn-border, #e5e7eb)", borderRadius: "12px" }}>
                    <p style={{ margin: "0 0 6px", color: "var(--tn-muted, #64748b)", fontSize: "12px", fontWeight: "700" }}>EMAIL ADDRESS</p>
                    <p style={{ margin: 0, fontWeight: "700", overflowWrap: "anywhere" }}>{user?.email || "Email not available"}</p>
                  </div>
                  <div style={{ padding: "16px", background: "var(--tn-surface-subtle, #f8fafc)", border: "1px solid var(--tn-border, #e5e7eb)", borderRadius: "12px" }}>
                    <p style={{ margin: "0 0 6px", color: "var(--tn-muted, #64748b)", fontSize: "12px", fontWeight: "700" }}>ACCOUNT TYPE</p>
                    <p style={{ margin: 0, fontWeight: "700" }}>Candidate</p>
                  </div>
                </div>
              </div>
              <div style={{ background: "var(--tn-surface, #fff)", border: "1px solid var(--tn-border, #e5e7eb)", borderRadius: "18px", padding: "26px" }}>
                <h3 style={{ margin: "0 0 8px" }}>Profile and privacy</h3>
                <p style={{ color: "var(--tn-muted, #64748b)", lineHeight: 1.6, margin: "0 0 16px" }}>Update the profile information shared with TalentNova. Your password and Google account security are managed by your sign-in provider.</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
                  <button type="button" onClick={() => handleNavigation("Profile")} style={{ border: 0, borderRadius: "9px", background: "var(--tn-action-solid, #2563eb)", color: "var(--tn-on-solid, #fff)", padding: "10px 14px", fontWeight: "700", cursor: "pointer" }}>Edit candidate profile</button>
                  <button type="button" onClick={handleLogout} style={{ border: "1px solid var(--tn-danger-line, #fecaca)", borderRadius: "9px", background: "var(--tn-danger-bg, #fff7f7)", color: "var(--tn-danger-fg, #b91c1c)", padding: "10px 14px", fontWeight: "700", cursor: "pointer" }}>Sign out</button>
                </div>
              </div>
            </section>
          ) : (
            <section style={{ background: "var(--tn-surface, #fff)", border: "1px solid var(--tn-border, #e5e7eb)", borderRadius: "18px", padding: "28px" }}>
              <h2 style={{ marginTop: 0 }}>{activeSection}</h2>
              <p style={{ color: "var(--tn-muted, #64748b)", lineHeight: 1.6 }}>Choose a section from the navigation above to manage your candidate workspace.</p>
            </section>
          )}
        </main>

        {applicationNotice && (
          <div className="tl-notification" data-tone={applicationNotice.type} role="status" aria-live="polite"
            style={{
              position: "fixed",
              top: "24px",
              left: "50%",
              transform: "translateX(-50%)",
              zIndex: 10001,
              width: "min(92vw, 520px)",
              background: applicationNotice.type === "success" ? "var(--tn-success-bg, #ecfdf5)" : applicationNotice.type === "error" ? "var(--tn-danger-bg, #fef2f2)" : "var(--tn-info-bg, #eff6ff)",
              border: `1px solid ${applicationNotice.type === "success" ? "var(--tn-success-line, #86efac)" : applicationNotice.type === "error" ? "var(--tn-danger-line, #fca5a5)" : "var(--tn-info-line, #93c5fd)"}`,
              color: applicationNotice.type === "success" ? "var(--tn-success-fg, #166534)" : applicationNotice.type === "error" ? "var(--tn-danger-fg, #b91c1c)" : "var(--tn-info-fg, #1d4ed8)",
              borderRadius: "12px",
              padding: "14px 18px",
              boxShadow: "0 12px 30px rgba(15, 23, 42, 0.18)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "14px",
              fontWeight: "700"
            }}
          >
            <span>{applicationNotice.message}</span>
            <button
              type="button"
              onClick={() => setApplicationNotice(null)}
              aria-label="Close notification"
              style={{
                border: "none",
                background: "transparent",
                color: "inherit",
                fontSize: "20px",
                lineHeight: 1,
                cursor: "pointer",
                padding: "2px 6px"
              }}
            >
              ×
            </button>
          </div>
        )}

        {applicationConfirmJob && <ApplicationResumeDialog key={applicationConfirmJob._id} job={applicationConfirmJob}
          resumes={candidateResumes} loading={candidateResumesLoading} uploading={uploading} uploadLabel={resumeUploadLabel}
          uploadIssues={resumeUploadIssues} error={applicationSubmitError || candidateResumesError} submitting={applying}
          onUpload={handleUploadResume} onRefresh={()=>loadCandidateResumes()}
          onClose={()=>{setApplicationConfirmJob(null);setApplicationSubmitError("");}}
          onConfirm={id=>handleApplyForJob(applicationConfirmJob._id,id)}/>}
      </div>
    );
  }

  // ---------------------------------------------
  // HR WORKFLOW PAGES
  // ---------------------------------------------

  const hrShell = (title, subtitle, content) => (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">T</div>
          <div><h2>TalentNova</h2><span>AI Recruitment</span></div>
        </div>
        <nav className="navigation">
          <p className="nav-title">MAIN MENU</p>
          {["Dashboard", "Jobs", "AI Matching", "Rankings"].map((section) => (
            <button key={section} className={`nav-item ${activeSection === section ? "active" : ""}`} onClick={() => handleNavigation(section)}>
              <span>{section === "Dashboard" ? "⌂" : section === "Jobs" ? "▣" : section === "AI Matching" ? "✦" : "↗"}</span>{section}
            </button>
          ))}
          <p className="nav-title">MANAGEMENT</p>
          <button className={`nav-item ${activeSection === "Candidates" ? "active" : ""}`} onClick={() => handleNavigation("Candidates")}><span>♙</span>Candidates</button>
          <button className={`nav-item ${activeSection === "Settings" ? "active" : ""}`} onClick={() => handleNavigation("Settings")}><span>⚙︎</span>Settings</button>
        </nav>
        <div className="ai-status"><div className="status-dot"></div><div><strong>AI Service Online</strong><span>All systems operational</span></div></div>
      </aside>
      <main className="main-content">
        <header className="topbar">
          <div><p className="breadcrumb">Workspace / {title}</p><h1>{title}</h1></div>
          <div className="top-actions"><ThemeToggle /><div className="profile"><div className="profile-avatar">HR</div><div><strong>{user?.name || "HR"}</strong><span>{user?.company || "Talent Acquisition"}</span></div></div><button className="secondary-button" onClick={handleLogout} style={{ marginLeft: "10px" }}>Logout</button></div>
        </header>
        {message && <div style={{ margin: "0 0 18px", padding: "13px 18px", borderRadius: "10px", background: "var(--tn-success-bg, #ecfdf5)", color: "var(--tn-success-fg, #047857)", border: "1px solid var(--tn-success-line, #a7f3d0)", fontWeight: "600" }}>✓ {message}</div>}
        {error && <div style={{ margin: "0 0 18px", padding: "13px 18px", borderRadius: "10px", background: "var(--tn-danger-bg, #fef2f2)", color: "var(--tn-danger-fg, #b91c1c)", border: "1px solid var(--tn-danger-line, #fecaca)", fontWeight: "600" }}>⚠ {error}</div>}
        <section className="section">
          <div className="section-heading tl-page-summary"><p>{subtitle}</p></div>
          {content}
        </section>
      </main>
    </div>
  );

  if (isLoggedIn && user?.role === "hr" && activeSection === "AI Matching") {
    const availableApplications = hrApplications.filter((application) => {
      if (!matchingJobId) return true;
      return String(application?.job?._id || application?.job) === String(matchingJobId);
    });
    const selectedJob = hrJobs.find(j => String(j._id) === String(matchingJobId));
    const selectedApplication = availableApplications.find(a => String(a._id) === String(matchingApplicationId));
    return hrShell("AI Matching", "Analysis automatically runs when a job closes. Inspect or retry individual applications.", (
      <div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(250px,1fr))", gap: "14px" }}>
          <label style={{ display: "grid", gap: "7px" }}><strong>Job</strong><select value={matchingJobId} onChange={(e) => { setMatchingJobId(e.target.value); setMatchingApplicationId(""); setMatchResult(null); }} style={jobInputStyle}><option value="">Select a job</option>{hrJobs.map((job) => <option key={job._id} value={job._id}>{job.title} — {job.jobStatus}</option>)}</select></label>
          <label style={{ display: "grid", gap: "7px" }}><strong>Applicant</strong><select value={matchingApplicationId} onChange={(e) => { setMatchingApplicationId(e.target.value); setMatchResult(null); }} style={jobInputStyle}><option value="">Select applicant</option>{availableApplications.map((application) => <option key={application._id} value={application._id}>{application.candidateName || application.candidate?.name || application.resume?.candidateName || "Candidate"} — {application.job?.title || "Job"}</option>)}</select></label>
        </div>
        <WorkflowProgress job={selectedJob}/>
        {selectedApplication?.resume && <SubmittedResume resume={selectedApplication.resume} onDownload={()=>downloadSavedResume(selectedApplication.resume,selectedApplication._id)}/>}
        <div className="tn-actions"><button type="button" className="primary-button" onClick={handleRunMatching} disabled={matchingLoading || selectedJob?.jobStatus !== "Closed" || selectedJob?.workflow?.completed || !selectedApplication || (selectedApplication.status || "Applied") !== "Applied" || selectedApplication.analysisStatus === "running"}>{matchingLoading ? "Running AI Matching..." : selectedApplication?.analysisStatus === "complete" ? "View saved AI match" : "Analyze / retry applicant"}</button>
        {selectedJob?.jobStatus === "Closed" && <button type="button" className="secondary-button" onClick={() => openRankings(selectedJob._id)}>View rankings</button>}</div>
        {selectedApplication && <DecisionControl key={selectedApplication._id} application={selectedApplication} job={selectedJob} busy={statusUpdatingId === selectedApplication._id || matchingLoading} onSave={handleApplicationStatusChange}/>}

        {matchResult && <div style={{ marginTop: "22px", display: "grid", gap: "16px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: "12px" }}>
            {[['Final Score', matchResult.matchScore], ['Traditional', matchResult.traditionalMatch?.overallScore], ['AI Score', matchResult.aiMatch?.finalScore ?? matchResult.aiMatch?.final_score ?? matchResult.aiMatch?.score ?? matchResult.aiMatch?.ai_score ?? matchResult.aiScore], ['Keyword', matchResult.aiMatch?.keyword_score], ['Semantic', matchResult.aiMatch?.semantic_score]].map(([label,value]) => <div key={label} style={{ background: "var(--tn-surface-subtle, #f8fafc)", border: "1px solid var(--tn-border, #e5e7eb)", borderRadius: "12px", padding: "16px" }}><small>{label}</small><h3 style={{ margin: "6px 0 0" }}>{value ?? "—"}</h3></div>)}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: "14px" }}>
            <div style={{ background: "var(--tn-surface-subtle, #f8fafc)", borderRadius: "12px", padding: "16px" }}><strong>Matched Required Skills</strong><p>{(matchResult.traditionalMatch?.requiredSkills?.matched || []).join(", ") || "None"}</p></div>
            <div style={{ background: "var(--tn-surface-subtle, #f8fafc)", borderRadius: "12px", padding: "16px" }}><strong>Missing Required Skills</strong><p>{(matchResult.traditionalMatch?.requiredSkills?.missing || []).join(", ") || "None"}</p></div>
            <div style={{ background: "var(--tn-surface-subtle, #f8fafc)", borderRadius: "12px", padding: "16px" }}><strong>AI Matched Words</strong><p>{(matchResult.aiMatch?.matched_words || []).join(", ") || "None"}</p></div>
          </div>
          {matchResult.analysis && <div style={{ background: "var(--tn-surface-subtle, #f8fafc)", borderRadius: "12px", padding: "16px" }}><strong>AI Analysis</strong><div style={{ marginTop: "14px" }}>{renderAiAnalysis(matchResult.analysis)}</div></div>}
          <div style={{ background: "var(--tn-surface-subtle, #f8fafc)", borderRadius: "12px", padding: "16px" }}><strong>RAG Evidence</strong>{Array.isArray(matchResult.ragEvidence) && matchResult.ragEvidence.length ? matchResult.ragEvidence.map((item,index) => <div key={index} style={{ marginTop: "10px", padding: "10px", background: "var(--tn-surface, #fff)", borderRadius: "8px" }}>{typeof item === "string" ? item : item?.text || JSON.stringify(item)}</div>) : <p>No RAG evidence returned.</p>}</div>
        </div>}
      </div>
    ));
  }

  if (isLoggedIn && user?.role === "hr" && activeSection === "Rankings") {
    const rankedJob = hrJobs.find(j => String(j._id) === String(rankingJobId)) || rankingData?.job;
    return hrShell("Candidate Rankings", "Review the analyzed applications, schedule interviews and record final decisions.", (
      <div>
        <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}><select value={rankingJobId} onChange={(e) => { rankingRequest.current++; setRankingJobId(e.target.value); setRankingData(null); setRankingError(""); if (e.target.value) loadRanking(e.target.value); }} style={{ ...jobInputStyle, maxWidth: "360px" }}><option value="">Select a job</option>{hrJobs.map((job) => <option key={job._id} value={job._id}>{job.title}</option>)}</select><button className="primary-button" onClick={() => loadRanking()} disabled={rankingLoading || !rankingJobId}>{rankingLoading ? "Loading..." : "Refresh ranking"}</button></div>
        <WorkflowProgress job={rankedJob} workflow={rankingData?.workflow || rankedJob?.workflow}/>
        {rankingError && <p style={{ color: "var(--tn-danger-fg, #b91c1c)" }}>⚠ {rankingError}</p>}
        {rankingData && <div style={{ marginTop: "20px", overflowX: "auto" }}><p><strong>{rankingData.job?.title}</strong> · {rankingData.totalApplicants} applicants</p><table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}><thead><tr>{["Rank","Candidate","Status","Final","Traditional","AI","Required","Preferred","Experience","Education","Match Status","Actions"].map((h)=><th key={h} style={{ textAlign:"left", padding:"10px", borderBottom:"1px solid var(--tn-border, #e5e7eb)" }}>{h}</th>)}</tr></thead><tbody>{(rankingData.rankedCandidates || []).map((row)=>{
          const rowApplicationId = row.application?.id;
          const isAnalysisOpen = analysisApplicationId === rowApplicationId;
          const rowAnalysis = isAnalysisOpen ? analysisData : null;

          return <Fragment key={rowApplicationId}>
            <tr>
              <td style={{padding:"10px"}}>{row.rank == null ? "—" : "#" + row.rank}</td>
              <td style={{padding:"10px"}}>{row.candidate?.name}<br/><small>{row.candidate?.email}</small>{row.resume && <div style={{marginTop:7,fontSize:11,overflowWrap:"anywhere"}}>{resumeName(row.resume)}{originalAvailable(row.resume)&&<button className="secondary-button" type="button" onClick={()=>downloadSavedResume(row.resume,rowApplicationId)} style={{display:"block",marginTop:5}}>Download resume</button>}</div>}</td>
              <td style={{padding:"10px"}}>{row.application?.status}</td>
              <td style={{padding:"10px",fontWeight:800}}>{row.match?.finalScore ?? "—"}</td>
              <td style={{padding:"10px"}}>{row.match?.traditionalScore ?? "—"}</td>
              <td style={{padding:"10px"}}>{row.match?.aiScore ?? "—"}</td>
              <td style={{padding:"10px"}}>{row.match?.requiredSkillsScore ?? "—"}</td>
              <td style={{padding:"10px"}}>{row.match?.preferredSkillsScore ?? "—"}</td>
              <td style={{padding:"10px"}}>{row.match?.experienceScore ?? "—"}</td>
              <td style={{padding:"10px"}}>{row.match?.educationScore ?? "—"}</td>
              <td style={{padding:"10px"}}><AnalysisStatus status={row.application?.analysisStatus}/></td>
              <td style={{padding:"10px"}}>
                <button
                  className="secondary-button"
                  style={{ color: "var(--tn-on-solid, #ffffff)", background: "var(--tn-action-solid, #4f46e5)", borderColor: "var(--tn-action-solid, #4f46e5)", fontWeight: "600" }}
                  onClick={() => {
                    if (isAnalysisOpen) {
                      setAnalysisApplicationId("");
                      setAnalysisData(null);
                      setAnalysisError("");
                      return;
                    }
                    setAnalysisApplicationId(rowApplicationId);
                    setAnalysisData(null);
                    loadCandidateAnalysis(rowApplicationId);
                  }}
                >
                  {isAnalysisOpen ? "Hide Analysis" : "Analysis"}
                </button>
                <DecisionControl application={row.application} job={rankedJob} workflow={rankingData.workflow} busy={statusUpdatingId === rowApplicationId} onSave={handleApplicationStatusChange}/>
              </td>
            </tr>
            {isAnalysisOpen && (
              <tr>
                <td colSpan={12} style={{ padding: "0 10px 16px" }}>
                  <div style={{ marginTop: "8px", padding: "18px", background: "var(--tn-surface-subtle, #f8fafc)", border: "1px solid var(--tn-border, #e5e7eb)", borderRadius: "12px" }}>
                    {analysisLoading && <p style={{ color: "var(--tn-muted, #64748b)", margin: 0 }}>Loading analysis...</p>}
                    {analysisError && <p style={{ color: "var(--tn-danger-fg, #b91c1c)", margin: 0 }}>⚠ {analysisError}</p>}
                    {rowAnalysis && (
                      <div>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", marginBottom: "14px" }}>
                          <div>
                            <strong style={{ fontSize: "16px" }}>Candidate Analysis</strong>
                            <p style={{ margin: "5px 0 0", color: "var(--tn-muted, #64748b)" }}>
                              {rowAnalysis.candidate?.name || row.candidate?.name || "Candidate"} · {rowAnalysis.job?.title || rankingData.job?.title || "Job"}
                            </p>
                          </div>
                          <div style={{ fontWeight: 800, fontSize: "18px" }}>
                            Final Score: {rowAnalysis.match?.finalScore ?? "—"}
                          </div>
                        </div>

                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: "10px" }}>
                          <div style={{ background: "var(--tn-surface, #ffffff)", borderRadius: "10px", padding: "12px" }}><strong>Traditional</strong><p style={{ margin: "6px 0 0" }}>{rowAnalysis.match?.traditionalScore ?? "—"}</p></div>
                          <div style={{ background: "var(--tn-surface, #ffffff)", borderRadius: "10px", padding: "12px" }}><strong>AI</strong><p style={{ margin: "6px 0 0" }}>{rowAnalysis.match?.aiScore ?? "—"}</p></div>
                          <div style={{ background: "var(--tn-surface, #ffffff)", borderRadius: "10px", padding: "12px" }}><strong>Semantic</strong><p style={{ margin: "6px 0 0" }}>{rowAnalysis.match?.semanticScore ?? "—"}</p></div>
                          <div style={{ background: "var(--tn-surface, #ffffff)", borderRadius: "10px", padding: "12px" }}><strong>Keyword</strong><p style={{ margin: "6px 0 0" }}>{rowAnalysis.match?.keywordScore ?? "—"}</p></div>
                        </div>

                        <div style={{ marginTop: "14px", display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: "12px" }}>
                          <div style={{ background: "var(--tn-surface, #ffffff)", borderRadius: "10px", padding: "14px" }}>
                            <strong>Matched Skills</strong>
                            <p style={{ margin: "8px 0 0", color: "var(--tn-text-secondary, #475569)" }}>{(rowAnalysis.match?.matchedRequiredSkills || []).join(", ") || "None"}</p>
                          </div>
                          <div style={{ background: "var(--tn-surface, #ffffff)", borderRadius: "10px", padding: "14px" }}>
                            <strong>Missing Skills</strong>
                            <p style={{ margin: "8px 0 0", color: "var(--tn-text-secondary, #475569)" }}>{(rowAnalysis.match?.missingRequiredSkills || []).join(", ") || "None"}</p>
                          </div>
                          <div style={{ background: "var(--tn-surface, #ffffff)", borderRadius: "10px", padding: "14px" }}>
                            <strong>AI Matched Words</strong>
                            <p style={{ margin: "8px 0 0", color: "var(--tn-text-secondary, #475569)" }}>{(rowAnalysis.match?.aiMatchedWords || []).join(", ") || "None"}</p>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </td>
              </tr>
            )}
          </Fragment>;
        })}</tbody></table></div>}
      </div>
    ));
  }

  if (isLoggedIn && user?.role === "hr" && activeSection === "Candidates") {
    const candidatesForCurrentView = candidateJobFilterId
      ? hrApplications.filter((application) =>
          String(application.job?._id || application.job) === String(candidateJobFilterId)
        )
      : hrApplications;

    const filteredJobTitle = candidatesForCurrentView.find(
      (application) =>
        String(application.job?._id || application.job) === String(candidateJobFilterId)
    )?.job?.title;

    return hrShell(
      filteredJobTitle
        ? `Candidate Analysis · ${filteredJobTitle}`
        : "Candidates & Applications",
      filteredJobTitle
        ? `Reviewing the applicant and analysis for ${filteredJobTitle}.`
        : "Review applicants, run analysis and update recruitment status.",
      (
      <div>
        {hrApplicationsLoading && <p>Loading applications...</p>}
        {hrApplicationsError && <p style={{ color: "var(--tn-danger-fg, #b91c1c)" }}>⚠ {hrApplicationsError}</p>}
        {!hrApplicationsLoading && candidatesForCurrentView.length === 0 && <div style={{ padding: "24px", background: "var(--tn-surface-subtle, #f8fafc)", borderRadius: "12px" }}>No applications found{filteredJobTitle ? ` for ${filteredJobTitle}.` : " for your company."}</div>}
        <div style={{ display: "grid", gap: "14px" }}>{candidatesForCurrentView.map((application) => {
          const candidateName = application.candidateName || application.candidate?.name || application.resume?.candidateName || "Candidate";
          const applicationId = application._id;
          return <article key={applicationId} style={{ background: "var(--tn-surface, #fff)", border: "1px solid var(--tn-border, #e5e7eb)", borderRadius: "14px", padding: "18px" }}>
            <div style={{ display:"flex", justifyContent:"space-between", gap:"14px", flexWrap:"wrap" }}><div><h3 style={{margin:0}}>{candidateName}</h3><p style={{margin:"5px 0",color:"var(--tn-muted, #64748b)"}}>{application.candidate?.email || application.email || ""} · {application.job?.title || "Job"}</p></div><DecisionControl application={application} job={hrJobs.find(j => String(j._id) === String(application.job?._id || application.job)) || application.job} busy={statusUpdatingId === applicationId} onSave={handleApplicationStatusChange}/></div>
            <div style={{ marginTop:"12px", display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))", gap:"10px", fontSize:"13px", color:"var(--tn-text-secondary, #475569)" }}><div><strong>Resume:</strong> {resumeName(application.resume)}</div><div><strong>Experience:</strong> {application.resume?.experience ?? 0} years</div><div><strong>Skills:</strong> {(application.resume?.skills || []).slice(0,5).join(", ") || "—"}</div></div>
            <div style={{ marginTop:"14px", display:"flex", gap:"8px", flexWrap:"wrap" }}><button className="secondary-button" style={{ color: "var(--tn-text-secondary, #344054)", background: "var(--tn-surface, #ffffff)", borderColor: "var(--tn-border-strong, #d0d5dd)", fontWeight: "600" }} onClick={()=>{setAnalysisApplicationId(applicationId);loadCandidateAnalysis(applicationId);}}>View Analysis</button><button className="secondary-button" style={{ color: "var(--tn-on-solid, #ffffff)", background: "var(--tn-action-solid, #4f46e5)", borderColor: "var(--tn-action-solid, #4f46e5)", fontWeight: "600" }} disabled={(application.status || "Applied") !== "Applied"} title={(application.status || "Applied") !== "Applied" ? "Application already reviewed; use View Analysis" : "Open AI matching"} onClick={()=>{setMatchingJobId(application.job?._id || application.job);setMatchingApplicationId(applicationId);setActiveSection("AI Matching");}}>Match with AI</button></div>
            <SubmittedResume resume={application.resume} onDownload={()=>downloadSavedResume(application.resume,applicationId)}/>
            {analysisApplicationId===applicationId && analysisData && <div style={{ marginTop:"14px", padding:"16px", background:"var(--tn-surface-subtle, #f8fafc)", borderRadius:"12px" }}><strong>Candidate Analysis</strong><p>Final Score: <b>{analysisData.match?.finalScore ?? "—"}</b></p><p>Traditional: {analysisData.match?.traditionalScore ?? "—"} · AI: {analysisData.match?.aiScore ?? "—"} · Semantic: {analysisData.match?.semanticScore ?? "—"} · Keyword: {analysisData.match?.keywordScore ?? "—"}</p><p><strong>Matched:</strong> {(analysisData.match?.matchedRequiredSkills || []).join(", ") || "None"}</p><p><strong>Missing:</strong> {(analysisData.match?.missingRequiredSkills || []).join(", ") || "None"}</p><p><strong>AI words:</strong> {(analysisData.match?.aiMatchedWords || []).join(", ") || "None"}</p></div>}
            {analysisApplicationId===applicationId && analysisLoading && <p style={{color:"var(--tn-muted, #64748b)"}}>Loading analysis...</p>}
          </article>;
        })}</div>
      </div>
    ));
  }

  if (isLoggedIn && user?.role === "hr" && activeSection === "Settings") {
    return hrShell("Settings", "Review the authenticated HR account used by this workspace.", (
      <div className="tn-settings-stack"><AppearanceSettings />
      <div style={{ background: "var(--tn-surface-subtle, #f8fafc)", borderRadius: "14px", padding: "20px" }}>
        <p><strong>Name:</strong> {user?.name || "—"}</p>
        <p><strong>Email:</strong> {user?.email || "—"}</p>
        <p><strong>Role:</strong> {user?.role || "—"}</p>
        <p><strong>Company:</strong> {user?.company || "—"}</p>
        <p style={{ color: "var(--tn-muted, #64748b)" }}>Authentication and company ownership are controlled by the backend JWT; this page does not allow changing protected identity fields.</p>
      </div></div>
    ));
  }

  // ---------------------------------------------
  // HR JOBS PAGE
  // ---------------------------------------------
  // Render a separate Jobs workspace when HR selects Jobs.

  if (
    isLoggedIn &&
    user?.role === "hr" &&
    activeSection === "Jobs"
  ) {
    return (
      <div className="app">

        <aside className="sidebar">

          <div className="brand">

            <div className="brand-icon">
              T
            </div>

            <div>
              <h2>TalentNova</h2>
              <span>AI Recruitment</span>
            </div>

          </div>

          <nav className="navigation">

            <p className="nav-title">
              MAIN MENU
            </p>

            <button
              className="nav-item"
              onClick={() =>
                handleNavigation("Dashboard")
              }
            >
              <span>⌂</span>
              Dashboard
            </button>

            <button
              className="nav-item active"
              onClick={() =>
                handleNavigation("Jobs")
              }
            >
              <span>▣</span>
              Jobs
            </button>

            <button
              className="nav-item"
              onClick={() =>
                handleNavigation("AI Matching")
              }
            >
              <span>✦</span>
              AI Matching
            </button>

            <button
              className="nav-item"
              onClick={() =>
                handleNavigation("Rankings")
              }
            >
              <span>↗</span>
              Rankings
            </button>

            <p className="nav-title">
              MANAGEMENT
            </p>

            <button
              className="nav-item"
              onClick={() =>
                handleNavigation("Candidates")
              }
            >
              <span>♙</span>
              Candidates
            </button>

            <button
              className="nav-item"
              onClick={() =>
                handleNavigation("Settings")
              }
            >
              <span>⚙︎</span>
              Settings
            </button>

          </nav>

          <div className="ai-status">

            <div className="status-dot"></div>

            <div>
              <strong>AI Service Online</strong>
              <span>All systems operational</span>
            </div>

          </div>

        </aside>

        <main className="main-content">

          <header className="topbar">

            <div>

              <p className="breadcrumb">
                Workspace / Jobs
              </p>

              <h1>
                Job Management
              </h1>

            </div>

            <div className="top-actions"><ThemeToggle />

              <div className="profile">

                <div className="profile-avatar">
                  HR
                </div>

                <div>

                  <strong>
                    {user?.name || "HR"}
                  </strong>

                  <span>
                    {user?.company ||
                      "Talent Acquisition"}
                  </span>

                </div>

              </div>

              <button
                className="secondary-button"
                onClick={handleLogout}
                style={{ marginLeft: "10px" }}
              >
                Logout
              </button>

            </div>

          </header>

          <section className="section">

            <div className="section-heading">

              <div>

                <span>
                  HR WORKSPACE
                </span>

                <h2>
                  Manage Jobs
                </h2>

                <p>
                  Create, manage and monitor job openings for your company.
                </p>

              </div>

              <button
                className="primary-button"
                onClick={handleCreateJob}
              >
                + Create Job
              </button>

            </div>

            {showJobForm && (
              <form
                onSubmit={
                  editingJobId
                    ? handleUpdateJobSubmit
                    : handleCreateJobSubmit
                }
                style={{
                  marginTop: "20px",
                  background: "var(--tn-surface, #ffffff)",
                  border: "1px solid var(--tn-border, #e5e7eb)",
                  borderRadius: "16px",
                  padding: "24px",
                  boxShadow: "0 5px 16px rgba(15, 23, 42, 0.05)"
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: "16px",
                    marginBottom: "20px"
                  }}
                >
                  <div>
                    <span
                      style={{
                        color: "var(--tn-violet-fg, #6941c6)",
                        fontSize: "10px",
                        fontWeight: "800",
                        letterSpacing: "1px"
                      }}
                    >
                      NEW JOB
                    </span>
                    <h3
                      style={{
                        margin: "6px 0 0",
                        color: "var(--tn-fg, #101828)"
                      }}
                    >
                      {editingJobId
                        ? "Edit Job Opening"
                        : "Create Job Opening"}
                    </h3>
                    <p
                      style={{
                        margin: "6px 0 0",
                        color: "var(--tn-muted, #667085)",
                        fontSize: "12px"
                      }}
                    >
                      Enter the public job information and the private HR/AI
                      evaluation criteria.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={resetJobForm}
                    style={{
                      border: "1px solid var(--tn-border, #e4e7ec)",
                      background: "var(--tn-surface, #ffffff)",
                      color: "var(--tn-text-secondary, #475467)",
                      borderRadius: "8px",
                      padding: "8px 12px",
                      cursor: "pointer"
                    }}
                  >
                    Cancel
                  </button>
                </div>

                {createJobError && (
                  <div
                    style={{
                      marginBottom: "18px",
                      background: "var(--tn-danger-bg, #fef2f2)",
                      border: "1px solid var(--tn-danger-line, #fecaca)",
                      color: "var(--tn-danger-fg, #b91c1c)",
                      borderRadius: "10px",
                      padding: "12px 14px",
                      fontSize: "13px",
                      fontWeight: "600"
                    }}
                  >
                    ⚠ {createJobError}
                  </div>
                )}

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns:
                      "repeat(auto-fit, minmax(230px, 1fr))",
                    gap: "16px"
                  }}
                >
                  <label style={{ display: "grid", gap: "7px" }}>
                    <span style={{ fontWeight: "700", fontSize: "12px" }}>
                      Job Title *
                    </span>
                    <input
                      name="title"
                      value={jobForm.title}
                      onChange={handleJobFormChange}
                      placeholder="e.g. Full Stack Developer"
                      required
                      style={jobInputStyle}
                    />
                  </label>

                  <label style={{ display: "grid", gap: "7px" }}>
                    <span style={{ fontWeight: "700", fontSize: "12px" }}>
                      Location
                    </span>
                    <input
                      name="location"
                      value={jobForm.location}
                      onChange={handleJobFormChange}
                      placeholder="e.g. Bengaluru"
                      style={jobInputStyle}
                    />
                  </label>

                  <label style={{ display: "grid", gap: "7px" }}>
                    <span style={{ fontWeight: "700", fontSize: "12px" }}>
                      Work Mode
                    </span>
                    <select
                      name="workMode"
                      value={jobForm.workMode}
                      onChange={handleJobFormChange}
                      style={jobInputStyle}
                    >
                      <option value="On-site">On-site</option>
                      <option value="Hybrid">Hybrid</option>
                      <option value="Remote">Remote</option>
                    </select>
                  </label>

                  <label style={{ display: "grid", gap: "7px" }}>
                    <span style={{ fontWeight: "700", fontSize: "12px" }}>
                      Employment Type
                    </span>
                    <select
                      name="employmentType"
                      value={jobForm.employmentType}
                      onChange={handleJobFormChange}
                      style={jobInputStyle}
                    >
                      <option value="Full-time">Full-time</option>
                      <option value="Part-time">Part-time</option>
                      <option value="Internship">Internship</option>
                      <option value="Contract">Contract</option>
                    </select>
                  </label>

                  <label style={{ display: "grid", gap: "7px" }}>
                    <span style={{ fontWeight: "700", fontSize: "12px" }}>
                      Salary
                    </span>
                    <input
                      name="salary"
                      value={jobForm.salary}
                      onChange={handleJobFormChange}
                      placeholder="e.g. ₹6–10 LPA"
                      style={jobInputStyle}
                    />
                  </label>

                  <label style={{ display: "grid", gap: "7px" }}>
                    <span style={{ fontWeight: "700", fontSize: "12px" }}>
                      Contract Period
                    </span>
                    <input
                      name="contractPeriod"
                      value={jobForm.contractPeriod}
                      onChange={handleJobFormChange}
                      placeholder="e.g. 12 months"
                      style={jobInputStyle}
                    />
                  </label>

                  <label style={{ display: "grid", gap: "7px" }}>
                    <span style={{ fontWeight: "700", fontSize: "12px" }}>
                      Minimum Experience (years) *
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      name="minimumExperience"
                      value={jobForm.minimumExperience}
                      onChange={handleJobFormChange}
                      placeholder="e.g. 2"
                      required
                      style={jobInputStyle}
                    />
                  </label>

                  <label style={{ display: "grid", gap: "7px" }}>
                    <span style={{ fontWeight: "700", fontSize: "12px" }}>
                      Education
                    </span>
                    <input
                      name="education"
                      value={jobForm.education}
                      onChange={handleJobFormChange}
                      placeholder="e.g. B.E. / B.Tech in CSE"
                      style={jobInputStyle}
                    />
                  </label>

                  <label style={{ display: "grid", gap: "7px" }}>
                    <span style={{ fontWeight: "700", fontSize: "12px" }}>
                      Application Deadline (11:59 PM IST) *
                    </span>
                    <input
                      type="date"
                      name="applicationDeadline"
                      value={jobForm.applicationDeadline}
                      onChange={handleJobFormChange}
                      required
                      style={jobInputStyle}
                    />
                  </label>

                  <label style={{ display: "grid", gap: "7px" }}>
                    <span style={{ fontWeight: "700", fontSize: "12px" }}>
                      Job Status *
                    </span>
                    <select
                      name="jobStatus"
                      disabled={Boolean(editingJobId)}
                      value={jobForm.jobStatus}
                      onChange={handleJobFormChange}
                      required
                      style={jobInputStyle}
                    >
                      <option value="Draft">Draft</option>
                      <option value="Open">Open</option>
                      {editingJobId && jobForm.jobStatus === "Paused" && <option value="Paused">Paused</option>}
                    </select>
                  </label>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns:
                      "repeat(auto-fit, minmax(300px, 1fr))",
                    gap: "16px",
                    marginTop: "16px"
                  }}
                >
                  <label style={{ display: "grid", gap: "7px" }}>
                    <span style={{ fontWeight: "700", fontSize: "12px" }}>
                      Description *
                    </span>
                    <textarea
                      name="description"
                      value={jobForm.description}
                      onChange={handleJobFormChange}
                      placeholder="Describe the role, required work and expected outcomes."
                      required
                      rows="5"
                      style={jobTextareaStyle}
                    />
                  </label>

                  <label style={{ display: "grid", gap: "7px" }}>
                    <span style={{ fontWeight: "700", fontSize: "12px" }}>
                      Responsibilities
                    </span>
                    <textarea
                      name="responsibilities"
                      value={jobForm.responsibilities}
                      onChange={handleJobFormChange}
                      placeholder="One responsibility per line or separate with commas."
                      rows="5"
                      style={jobTextareaStyle}
                    />
                  </label>
                </div>

                <div
                  style={{
                    marginTop: "22px",
                    paddingTop: "18px",
                    borderTop: "1px solid var(--tn-border, #eaecf0)"
                  }}
                >
                  <h4
                    style={{
                      margin: "0 0 5px",
                      color: "var(--tn-text-secondary, #344054)",
                      fontSize: "14px"
                    }}
                  >
                    Private HR / AI Evaluation
                  </h4>
                  <p
                    style={{
                      margin: "0 0 15px",
                      color: "var(--tn-muted, #667085)",
                      fontSize: "11px"
                    }}
                  >
                    These fields are sent only to the HR job API and must not
                    be exposed by candidate-facing job responses.
                  </p>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fit, minmax(280px, 1fr))",
                      gap: "16px"
                    }}
                  >
                    <label style={{ display: "grid", gap: "7px" }}>
                      <span style={{ fontWeight: "700", fontSize: "12px" }}>
                        Required Skills
                      </span>
                      <textarea
                        name="requiredSkills"
                        value={jobForm.requiredSkills}
                        onChange={handleJobFormChange}
                        placeholder="Node.js, React, MongoDB"
                        rows="3"
                        style={jobTextareaStyle}
                      />
                    </label>

                    <label style={{ display: "grid", gap: "7px" }}>
                      <span style={{ fontWeight: "700", fontSize: "12px" }}>
                        Preferred Skills
                      </span>
                      <textarea
                        name="preferredSkills"
                        value={jobForm.preferredSkills}
                        onChange={handleJobFormChange}
                        placeholder="Docker, Redis, AWS"
                        rows="3"
                        style={jobTextareaStyle}
                      />
                    </label>

                    <label style={{ display: "grid", gap: "7px" }}>
                      <span style={{ fontWeight: "700", fontSize: "12px" }}>
                        Evaluation Criteria
                      </span>
                      <textarea
                        name="evaluationCriteria"
                        value={jobForm.evaluationCriteria}
                        onChange={handleJobFormChange}
                        placeholder="Strong backend fundamentals, API design..."
                        rows="3"
                        style={jobTextareaStyle}
                      />
                    </label>

                    <label style={{ display: "grid", gap: "7px" }}>
                      <span style={{ fontWeight: "700", fontSize: "12px" }}>
                        Internal Notes
                      </span>
                      <textarea
                        name="internalNotes"
                        value={jobForm.internalNotes}
                        onChange={handleJobFormChange}
                        placeholder="Internal hiring notes..."
                        rows="3"
                        style={jobTextareaStyle}
                      />
                    </label>
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "flex-end",
                    gap: "10px",
                    marginTop: "22px"
                  }}
                >
                  <button
                    type="button"
                    onClick={resetJobForm}
                    className="secondary-button"
                    style={{
                      color: "var(--tn-text-secondary, #344054)",
                      background: "var(--tn-surface, #ffffff)",
                      borderColor: "var(--tn-border-strong, #d0d5dd)"
                    }}
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    className="primary-button"
                    disabled={creatingJob}
                  >
                    {editingJobId
                      ? updatingJob
                        ? "Saving Changes..."
                        : "Save Changes"
                      : creatingJob
                        ? "Creating Job..."
                        : "Create Job"}
                  </button>
                </div>
              </form>
            )}

            <div style={{ marginTop: "20px" }}>

              {hrJobsLoading && (
                <div
                  style={{
                    background: "var(--tn-surface, #ffffff)",
                    border: "1px solid var(--tn-border, #e5e7eb)",
                    borderRadius: "16px",
                    padding: "28px",
                    color: "var(--tn-muted, #64748b)"
                  }}
                >
                  Loading jobs...
                </div>
              )}

              {hrJobsError && (
                <div
                  style={{
                    background: "var(--tn-danger-bg, #fef2f2)",
                    border: "1px solid var(--tn-danger-line, #fecaca)",
                    color: "var(--tn-danger-fg, #b91c1c)",
                    borderRadius: "12px",
                    padding: "14px 16px",
                    fontWeight: "600"
                  }}
                >
                  ⚠ {hrJobsError}
                </div>
              )}

              {!hrJobsLoading &&
                !hrJobsError &&
                hrJobs.length === 0 && (
                  <div
                    style={{
                      background: "var(--tn-surface, #ffffff)",
                      border: "1px solid var(--tn-border, #e5e7eb)",
                      borderRadius: "16px",
                      padding: "28px",
                      color: "var(--tn-muted, #64748b)"
                    }}
                  >
                    No jobs found for your company.
                  </div>
                )}

              {!hrJobsLoading &&
                !hrJobsError &&
                hrJobs.length > 0 && (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fit, minmax(300px, 1fr))",
                      gap: "18px"
                    }}
                  >
                    {hrJobs.map((job) => (
                      <article
                        className="tl-hr-job-card"
                        key={job._id}
                        style={{
                          background: "var(--tn-surface, #ffffff)",
                          border: "1px solid var(--tn-border, #e5e7eb)",
                          borderRadius: "16px",
                          padding: "22px",
                          boxShadow:
                            "0 5px 16px rgba(15, 23, 42, 0.05)"
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent:
                              "space-between",
                            gap: "12px",
                            alignItems:
                              "flex-start"
                          }}
                        >
                          <div>

                            <h3
                              style={{
                                margin: 0
                              }}
                            >
                              {job.title ||
                                "Untitled Job"}
                            </h3>

                            <p
                              style={{
                                margin:
                                  "6px 0 0",
                                color: "var(--tn-link, #2563eb)",
                                fontWeight: "700"
                              }}
                            >
                              {job.company ||
                                user?.company}
                            </p>

                          </div>

                          <span
                            style={{
                              padding:
                                "6px 10px",
                              borderRadius:
                                "16px",
                              background:
                                job.jobStatus ===
                                "Open"
                                  ? "var(--tn-success-bg, #ecfdf5)"
                                  : job.jobStatus ===
                                    "Closed"
                                    ? "var(--tn-danger-bg, #fef2f2)"
                                    : "var(--tn-surface-raised, #f3f4f6)",
                              color:
                                job.jobStatus ===
                                "Open"
                                  ? "var(--tn-success-fg, #047857)"
                                  : job.jobStatus ===
                                    "Closed"
                                    ? "var(--tn-danger-fg, #b91c1c)"
                                    : "var(--tn-text-secondary, #475569)",
                              fontSize: "12px",
                              fontWeight: "700"
                            }}
                          >
                            {job.jobStatus ||
                              "Draft"}
                          </span>

                        </div>

                        <p
                          style={{
                            margin: "16px 0",
                            color: "var(--tn-text-secondary, #475569)",
                            lineHeight: 1.6
                          }}
                        >
                          {job.description ||
                            "No description provided."}
                        </p>

                        <div
                          style={{
                            display: "grid",
                            gap: "8px",
                            color: "var(--tn-muted, #64748b)",
                            fontSize: "13px"
                          }}
                        >

                          <div>
                            <strong>
                              Location:
                            </strong>{" "}
                            {job.location ||
                              "Not specified"}
                          </div>

                          <div>
                            <strong>
                              Experience:
                            </strong>{" "}
                            {job.minimumExperience ??
                              0}{" "}
                            years
                          </div>

                          <div>
                            <strong>
                              Education:
                            </strong>{" "}
                            {job.education ||
                              "Not specified"}
                          </div>

                          <div>
                            <strong>
                              Employment:
                            </strong>{" "}
                            {job.employmentType ||
                              "Not specified"}
                          </div>

                        </div>

                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "10px",
                            flexWrap: "wrap",
                            marginTop: "18px"
                          }}
                        >
                          <JobWorkflowCard job={job} busy={statusUpdatingId === job._id} onStatus={handleJobStatusChange} onRetry={id => handleWorkflowAction(id, "retry")} onComplete={id => handleWorkflowAction(id, "complete")} onRankings={openRankings}/>

                          <div style={{ display: "flex", gap: "8px" }}>
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() => handleEditJob(job)}
                              disabled={job.jobStatus === "Closed"}
                              style={{
                                padding: "9px 14px",
                                color: "var(--tn-text-secondary, #344054)",
                                background: "var(--tn-surface, #ffffff)",
                                borderColor: "var(--tn-border-strong, #d0d5dd)"
                              }}
                            >
                              Edit Job
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteJob(job)}
                              disabled={deletingJobId === job._id || job.jobStatus === "Open" || (job.workflow?.total || 0) > 0}
                              style={{
                                padding: "9px 14px",
                                border: "1px solid var(--tn-danger-line, #fecaca)",
                                borderRadius: "8px",
                                background: "var(--tn-danger-bg, #fff7f7)",
                                color: "var(--tn-danger-fg, #b91c1c)",
                                cursor: "pointer",
                                fontWeight: "700"
                              }}
                            >
                              {deletingJobId === job._id ? "Deleting..." : "Delete"}
                            </button>
                          </div>
                        </div>

                      </article>
                    ))}
                  </div>
                )}

            </div>

          </section>

        </main>

      </div>
    );
  }

  // ---------------------------------------------
  // HR DASHBOARD
  // ---------------------------------------------

  return (
    <div className="app">

      {/* --------------------------------------------- */}
      {/* SIDEBAR */}
      {/* --------------------------------------------- */}

      <aside className="sidebar">

        <div className="brand">

          <div className="brand-icon">
            T
          </div>

          <div>
            <h2>TalentNova</h2>
            <span>AI Recruitment</span>
          </div>

        </div>

        <nav className="navigation">

          <p className="nav-title">
            MAIN MENU
          </p>

          <button
            className={`nav-item ${
              activeSection === "Dashboard"
                ? "active"
                : ""
            }`}
            onClick={() =>
              handleNavigation("Dashboard")
            }
          >
            <span>⌂</span>
            Dashboard
          </button>

          <button
            className={`nav-item ${
              activeSection === "Jobs"
                ? "active"
                : ""
            }`}
            onClick={() =>
              handleNavigation("Jobs")
            }
          >
            <span>▣</span>
            Jobs
          </button>

          <button
            className={`nav-item ${
              activeSection === "AI Matching"
                ? "active"
                : ""
            }`}
            onClick={() =>
              handleNavigation("AI Matching")
            }
          >
            <span>✦</span>
            AI Matching
          </button>

          <button
            className={`nav-item ${
              activeSection === "Rankings"
                ? "active"
                : ""
            }`}
            onClick={() =>
              handleNavigation("Rankings")
            }
          >
            <span>↗</span>
            Rankings
          </button>

          <p className="nav-title">
            MANAGEMENT
          </p>

          <button
            className="nav-item"
            onClick={() =>
              handleNavigation("Candidates")
            }
          >
            <span>♙</span>
            Candidates
          </button>

          <button
            className="nav-item"
            onClick={() =>
              handleNavigation("Settings")
            }
          >
            <span>⚙︎</span>
            Settings
          </button>

        </nav>

        <div className="ai-status">

          <div className="status-dot"></div>

          <div>
            <strong>AI Service Online</strong>
            <span>All systems operational</span>
          </div>

        </div>

      </aside>

      {/* --------------------------------------------- */}
      {/* MAIN */}
      {/* --------------------------------------------- */}

      <main className="main-content">

        {/* TOP BAR */}

        <header className="topbar">

          <div>

            <p className="breadcrumb">
              Workspace / {activeSection}
            </p>

            <h1>
              Hi, {user?.name || "HR"} 
            </h1>

          </div>

          <div className="top-actions"><ThemeToggle />

            <button className="icon-button">
              
            </button>

            <div className="profile">

              <div className="profile-avatar">
                HR
              </div>

              <div>

                <strong>
                  {user?.name || "HR"}
                </strong>

                <span>
                  {user?.company ||
                    "Talent Acquisition"}
                </span>

              </div>

            </div>

            <button
              className="secondary-button"
              onClick={handleLogout}
              style={{ marginLeft: "10px" }}
            >
              Logout
            </button>

          </div>

        </header>

        {/* --------------------------------------------- */}
        {/* GLOBAL MESSAGE */}
        {/* --------------------------------------------- */}

        {message && (

          <div
            style={{
              margin: "0 0 18px",
              padding: "13px 18px",
              borderRadius: "10px",
              background: "var(--tn-success-bg, #ecfdf5)",
              color: "var(--tn-success-fg, #047857)",
              border: "1px solid var(--tn-success-line, #a7f3d0)",
              fontWeight: "600"
            }}
          >
            ✓ {message}
          </div>

        )}

        {error && (

          <div
            style={{
              margin: "0 0 18px",
              padding: "13px 18px",
              borderRadius: "10px",
              background: "var(--tn-danger-bg, #fef2f2)",
              color: "var(--tn-danger-fg, #b91c1c)",
              border: "1px solid var(--tn-danger-line, #fecaca)",
              fontWeight: "600"
            }}
          >
            ⚠ {error}
          </div>

        )}

        {/* --------------------------------------------- */}
        {/* HERO */}
        {/* --------------------------------------------- */}

        <section className="hero-section tl-hr-hero" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>

          <div className="hero-content">

            <div className="hero-badge">
              ✦ AI-POWERED RECRUITMENT
            </div>

            <h2>
              Find the right talent,
              <br />
              <span>
                faster and smarter.
              </span>
            </h2>

            <p>
              Analyze resumes, understand job requirements
              and discover the strongest candidates using
              intelligent AI matching.
            </p>

            <div className="hero-buttons">

              <button
                className="secondary-button"
                onClick={handleCreateJob}
              >
                Create Job
              </button>

            </div>

            {selectedFile && (

              <div
                style={{
                  marginTop: "12px",
                  fontSize: "13px",
                  opacity: 0.8
                }}
              >
                Selected: {selectedFile.name}
              </div>

            )}

            {/* ANALYZE BUTTON */}

            {resumeId && (

              <button
                className="primary-button"
                onClick={handleAnalyzeResume}
                disabled={analyzing}
                style={{
                  marginTop: "14px"
                }}
              >
                {analyzing
                  ? "Analyzing Resume..."
                  : "✦ Analyze Resume"}
              </button>

            )}

          </div>
          <TalentLensPipeline applications={hrApplications} loading={hrApplicationsLoading} error={hrApplicationsError} />
        </section>

        {/* --------------------------------------------- */}
        {/* RESUME RESULT */}

        {/* --------------------------------------------- */}

        {resume && (

          <section className="section">

            <div className="section-heading">

              <div>

                <span>
                  RESUME INTELLIGENCE
                </span>

                <h2>
                  {resume.candidateName ||
                    "Candidate Profile"}
                </h2>

              </div>

              <span
                style={{
                  padding: "7px 12px",
                  borderRadius: "20px",
                  background: "var(--tn-success-bg, #dcfce7)",
                  color: "var(--tn-success-fg, #15803d)",
                  fontWeight: "700",
                  fontSize: "12px"
                }}
              >
                {resume.status ||
                  "processed"}
              </span>

            </div>

            <div className="feature-grid">

              {/* SKILLS */}

              <div className="feature-card purple-card">

                <div className="feature-icon">
                  ◉
                </div>

                <div className="feature-content">

                  <h3>
                    Skills
                  </h3>

                  <p>
                    {resume.skills?.length || 0}
                    {" "}skills identified.
                  </p>

                  {resume.skills?.length > 0 && (

                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: "6px",
                        marginTop: "10px"
                      }}
                    >

                      {resume.skills.map(
                        (skill, index) => (

                          <span
                            key={index}
                            style={{
                              padding: "5px 9px",
                              borderRadius: "14px",
                              background:
                                "rgba(124,58,237,0.1)",
                              fontSize: "12px"
                            }}
                          >
                            {skill}
                          </span>

                        )
                      )}

                    </div>

                  )}

                </div>

              </div>

              {/* EXPERIENCE */}

              <div className="feature-card blue-card">

                <div className="feature-icon">
                  ↗
                </div>

                <div className="feature-content">

                  <h3>
                    Experience
                  </h3>

                  <p>
                    {resume.experience || 0}
                    {" "}years of experience detected.
                  </p>

                </div>

              </div>

              {/* EDUCATION */}

              <div className="feature-card green-card">

                <div className="feature-icon">
                  ✦
                </div>

                <div className="feature-content">

                  <h3>
                    Education
                  </h3>

                  <p>
                    {resume.education ||
                      "Not available"}
                  </p>

                </div>

              </div>

              {/* PROJECTS */}

              <div className="feature-card orange-card">

                <div className="feature-icon">
                  ▣
                </div>

                <div className="feature-content">

                  <h3>
                    Projects
                  </h3>

                  <p>
                    {resume.projects?.length || 0}
                    {" "}projects identified.
                  </p>

                  {resume.projects?.length > 0 && (

                    <div
                      style={{
                        marginTop: "8px"
                      }}
                    >

                      {resume.projects.map(
                        (project, index) => (

                          <div
                            key={index}
                            style={{
                              fontSize: "13px",
                              marginBottom: "4px"
                            }}
                          >
                            • {project}
                          </div>

                        )
                      )}

                    </div>

                  )}

                </div>

              </div>

            </div>

          </section>

        )}

        {/* --------------------------------------------- */}
        {/* STATISTICS */}
        {/* Counts below are calculated from the authenticated HR account's API data. */}

        {(() => {
          const getJobStatus = (job) =>
            String(job?.jobStatus || job?.status || "Draft").toLowerCase();
          const activeJobCount = hrJobs.filter((job) =>
            ["active", "open", "published", "live"].includes(getJobStatus(job))
          ).length;
          const resumeIds = new Set(
            hrApplications
              .map((application) => {
                const resumeValue = application?.resume;
                return typeof resumeValue === "object"
                  ? resumeValue?._id
                  : resumeValue;
              })
              .filter(Boolean)
              .map(String)
          );
          const matchedCount = hrApplications.filter((application) =>
            application?.matchScore != null ||
            application?.match?.score != null ||
            application?.aiMatchScore != null ||
            application?.analysis?.matchScore != null
          ).length;
          const shortlistedCount = hrApplications.filter((application) =>
            ["shortlisted", "interview", "interview scheduled", "selected", "hired"].includes(
              String(application?.status || "").toLowerCase()
            )
          ).length;

          return (
            <section className="stats-grid">
              <div className="stat-card">
                <div className="stat-icon purple">◉</div>
                <div>
                  <span>Applicants with Resumes</span>
                  <strong>{resumeIds.size.toLocaleString()}</strong>
                  <small>Based on loaded applications</small>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-icon blue">▣</div>
                <div>
                  <span>Active Jobs</span>
                  <strong>{activeJobCount.toLocaleString()}</strong>
                  <small>From your job postings</small>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-icon green">✦</div>
                <div>
                  <span>Applications</span>
                  <strong>{hrApplications.length.toLocaleString()}</strong>
                  <small>Total applications loaded</small>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-icon orange">↗</div>
                <div>
                  <span>Shortlisted</span>
                  <strong>{shortlistedCount.toLocaleString()}</strong>
                  <small>Shortlisted or further-stage candidates</small>
                </div>
              </div>
            </section>
          );
        })()}

        {/* LIVE RECRUITMENT DATA */}
        <section className="section" style={{ marginTop: "26px" }}>
          <div className="section-heading">
            <div>
              <span>LIVE DATA</span>
              <h2>Recruitment Overview</h2>
            </div>
            <button
              className="view-button"
              onClick={() => {
                loadHRJobs();
                loadHRApplications();
              }}
              disabled={hrJobsLoading || hrApplicationsLoading}
            >
              {hrJobsLoading || hrApplicationsLoading ? "Refreshing..." : "Refresh data ↻"}
            </button>
          </div>

          {(hrJobsError || hrApplicationsError) && (
            <p style={{ color: "var(--tn-danger-fg, #b91c1c)", margin: "0 0 14px" }}>
              {hrJobsError || hrApplicationsError}
            </p>
          )}

          <div style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
            gap: "18px"
          }}>
            <div style={{
              background: "var(--tn-surface, #fff)",
              border: "1px solid var(--tn-border, #e5e7eb)",
              borderRadius: "16px",
              padding: "20px",
              minWidth: 0
            }}>
              <h3 style={{ margin: "0 0 14px", fontSize: "17px" }}>Recent Job Postings</h3>
              {hrJobsLoading ? (
                <p style={{ color: "var(--tn-muted, #64748b)" }}>Loading jobs from your account…</p>
              ) : hrJobs.length === 0 ? (
                <p style={{ color: "var(--tn-muted, #64748b)", lineHeight: 1.6 }}>
                  No job postings found yet. Use Create Job to publish your first role.
                </p>
              ) : (
                <div style={{ display: "grid", gap: "12px" }}>
                  {[...hrJobs]
                    .sort((a, b) => new Date(b?.createdAt || 0) - new Date(a?.createdAt || 0))
                    .slice(0, 5)
                    .map((job) => (
                      <div key={job?._id || job?.id || job?.title} style={{
                        paddingBottom: "11px",
                        borderBottom: "1px solid var(--tn-border, #eef2f7)"
                      }}>
                        <strong style={{ display: "block", color: "var(--tn-fg, #111827)" }}>
                          {job?.title || "Untitled position"}
                        </strong>
                        <span style={{ color: "var(--tn-muted, #64748b)", fontSize: "13px" }}>
                          {job?.location || "Location not specified"} · {job?.jobStatus || job?.status || "Draft"}
                        </span>
                      </div>
                    ))}
                </div>
              )}
              <button className="view-button" style={{ marginTop: "12px" }} onClick={() => handleNavigation("Jobs")}>
                Manage jobs →
              </button>
            </div>

            <div style={{
              background: "var(--tn-surface, #fff)",
              border: "1px solid var(--tn-border, #e5e7eb)",
              borderRadius: "16px",
              padding: "20px",
              minWidth: 0
            }}>
              <h3 style={{ margin: "0 0 14px", fontSize: "17px" }}>Recent Applications</h3>
              {hrApplicationsLoading ? (
                <p style={{ color: "var(--tn-muted, #64748b)" }}>Loading applications from your account…</p>
              ) : hrApplications.length === 0 ? (
                <p style={{ color: "var(--tn-muted, #64748b)", lineHeight: 1.6 }}>
                  No applications found yet. Applications will appear here when candidates apply to your jobs.
                </p>
              ) : (
                <div style={{ display: "grid", gap: "12px" }}>
                  {[...hrApplications]
                    .sort((a, b) => new Date(b?.createdAt || 0) - new Date(a?.createdAt || 0))
                    .slice(0, 5)
                    .map((application) => {
                      const candidateName =
                        application?.candidate?.name ||
                        application?.user?.name ||
                        application?.resume?.candidateName ||
                        application?.resume?.name ||
                        "Candidate";
                      const jobTitle =
                        application?.job?.title ||
                        application?.jobTitle ||
                        "Job posting";
                      return (
                        <div key={application?._id || application?.id} style={{
                          paddingBottom: "11px",
                          borderBottom: "1px solid var(--tn-border, #eef2f7)"
                        }}>
                          <strong style={{ display: "block", color: "var(--tn-fg, #111827)" }}>{candidateName}</strong>
                          <span style={{ color: "var(--tn-muted, #64748b)", fontSize: "13px" }}>
                            {jobTitle} · {application?.status || "Applied"}
                          </span>
                        </div>
                      );
                    })}
                </div>
              )}
              <button className="view-button" style={{ marginTop: "12px" }} onClick={() => handleNavigation("Candidates")}>
                View candidates →
              </button>
            </div>
          </div>
        </section>

        {/* WORKSPACE */}
        {/* --------------------------------------------- */}

        <section className="section">

          <div className="section-heading">

            <div>

              <span>
                WORKSPACE
              </span>

              <h2>
                Recruitment Intelligence
              </h2>

            </div>


          </div>

          <div className="feature-grid">

            {/* JOB INTELLIGENCE */}

            <div className="feature-card blue-card">

              <div className="feature-icon">
                ▣
              </div>

              <div className="feature-content">

                <h3>
                  Job Intelligence
                </h3>

                <p>
                  Analyze job descriptions and identify
                  required and preferred candidate skills.
                </p>

                <button
                  onClick={handleCreateJob}
                >
                  Manage Jobs →
                </button>

              </div>

            </div>

            {/* AI MATCHING */}

            <div className="feature-card green-card">

              <div className="feature-icon">
                ✦
              </div>

              <div className="feature-content">

                <h3>
                  AI Matching
                </h3>

                <p>
                  Combine keyword and semantic intelligence
                  to calculate accurate candidate-job matches.
                </p>

                <button
                  onClick={handleMatching}
                >
                  Start Matching →
                </button>

              </div>

            </div>

            {/* RANKING */}

            <div className="feature-card orange-card">

              <div className="feature-icon">
                ↗
              </div>

              <div className="feature-content">

                <h3>
                  Candidate Ranking
                </h3>

                <p>
                  Automatically rank candidates and identify
                  the strongest applicants for every job.
                </p>

                <button
                  onClick={handleRanking}
                >
                  View Rankings →
                </button>

              </div>

            </div>

          </div>

        </section>

        {/* --------------------------------------------- */}
        {/* CURRENT RESUME DETAILS */}
        {/* --------------------------------------------- */}

        {resume && (

          <section className="bottom-grid">

            <div className="panel">

              <div className="panel-heading">

                <div>

                  <span>
                    ANALYZED RESUME
                  </span>

                  <h2>
                    Candidate Details
                  </h2>

                </div>

              </div>

              <div className="candidate-row">

                <div className="candidate-avatar">
                  {(
                    resume.candidateName ||
                    "UC"
                  )
                    .split(" ")
                    .map(
                      word => word[0]
                    )
                    .slice(0, 2)
                    .join("")
                    .toUpperCase()}
                </div>

                <div className="candidate-info">

                  <strong>
                    {resume.candidateName ||
                      "Uploaded Candidate"}
                  </strong>

                  <span>
                    {resume.education ||
                      "Education not available"}
                  </span>

                </div>

                <div className="candidate-score">

                  <strong>
                    {resume.experience || 0}
                  </strong>

                  <span>
                    Years
                  </span>

                </div>

              </div>

              {resume.certifications?.length > 0 && (

                <div
                  style={{
                    marginTop: "15px"
                  }}
                >

                  <strong>
                    Certifications
                  </strong>

                  {resume.certifications.map(
                    (cert, index) => (

                      <div
                        key={index}
                        style={{
                          marginTop: "6px",
                          fontSize: "13px"
                        }}
                      >
                        ✓ {cert}
                      </div>

                    )
                  )}

                </div>

              )}

            </div>

            {/* AI OVERVIEW */}

            <div className="panel ai-overview">

              <div className="panel-heading">

                <div>

                  <span>
                    AI ENGINE
                  </span>

                  <h2>
                    Analysis Overview
                  </h2>

                </div>

              </div>

              <div className="progress-item">

                <div>

                  <span>
                    Skills Identified
                  </span>

                  <strong>
                    {resume.skills?.length || 0}
                  </strong>

                </div>

                <div className="progress">

                  <div
                    style={{
                      width:
                        resume.skills?.length
                          ? "100%"
                          : "0%"
                    }}
                  ></div>

                </div>

              </div>

              <div className="progress-item">

                <div>

                  <span>
                    Experience Analysis
                  </span>

                  <strong>
                    {resume.experience
                      ? `${resume.experience} yrs`
                      : "0"}
                  </strong>

                </div>

                <div className="progress">

                  <div
                    style={{
                      width:
                        resume.experience
                          ? "100%"
                          : "0%"
                    }}
                  ></div>

                </div>

              </div>

              <div className="progress-item">

                <div>

                  <span>
                    Analysis Status
                  </span>

                  <strong>
                    {resume.status ||
                      "completed"}
                  </strong>

                </div>

                <div className="progress">

                  <div
                    style={{
                      width:
                        resume.status ===
                        "processed"
                          ? "100%"
                          : "0%"
                    }}
                  ></div>

                </div>

              </div>

            </div>

          </section>

        )}

      </main>

    </div>
  );
}

function App() {
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

  if (!googleClientId) {
    console.error("VITE_GOOGLE_CLIENT_ID is not configured in frontend/.env.");
  }

  return (
    <ThemeProvider>
      <GoogleOAuthProvider clientId={googleClientId || "missing-google-client-id"}>
        <AppContent />
      </GoogleOAuthProvider>
    </ThemeProvider>
  );
}

export default App;
