import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./RecruitmentWorkflow.css";

const label = { pending: "Queued", running: "Analyzing", retry: "Retry queued", complete: "Analyzed", failed: "Manual review needed" };
const deadlineDisplay = value => {
  const d = new Date(value);
  if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0) return fmt(d.toISOString().slice(0, 10) + "T23:59:59.999+05:30");
  return fmt(value);
};
const fmt = (date) => date ? new Date(date).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) + " IST" : "—";
export function AnalysisStatus({ status }) {
  return <span className={`tn-badge tn-${status || "pending"}`}>{label[status] || "Queued"}</span>;
}
export function InterviewDetails({ interview }) {
  if (!interview?.startAt) return null;
  const online = interview.mode === "Online" && /^https:\/\//i.test(interview.location || "");
  return <div className="tn-interview">
    <strong>Interview · {interview.round}</strong>
    <div className="tn-interview-grid"><span><small>When</small>{fmt(interview.startAt)}</span><span><small>Duration</small>{interview.durationMinutes} minutes</span><span><small>Mode</small>{interview.mode}</span></div>
    <p><strong>{online ? "Meeting link: " : "Venue: "}</strong>{online ? <a href={interview.location} target="_blank" rel="noopener noreferrer">Join meeting ↗</a> : interview.location}</p>
    {interview.instructions && <p>{interview.instructions}</p>}
  </div>;
}
export function WorkflowProgress({ job, workflow = job?.workflow }) {
  if (!job) return null;
  const p = workflow;
  return <section className="tn-workflow-progress">
    <div className="tn-workflow-heading"><strong>Recruitment workflow</strong><span className={`tn-badge ${p?.completed ? "tn-complete" : ""}`}>{p?.completed ? "Completed" : job.jobStatus === "Closed" ? (p?.ready ? "HR review" : "AI analysis") : job.jobStatus}</span></div>
    {job.applicationDeadline && <p>Application deadline: {deadlineDisplay(job.applicationDeadline)}</p>}
    {job.jobStatus !== "Closed" ? <p>{job.jobStatus === "Paused" ? "New applications are paused. Resume before the deadline or close to start analysis." : "AI analysis starts automatically when applications close."}</p> : p ? <>
      <progress value={p.total ? p.complete + p.failed : 1} max={p.total || 1} aria-label="Analysis progress" />
      <div className="tn-workflow-stats"><span><b>{p.total}</b> Applicants</span><span><b>{p.complete}</b> Analyzed</span><span><b>{p.pending + p.running + p.retry}</b> In queue</span><span><b>{p.failed}</b> Failed</span><span><b>{p.awaitingDecision}</b> Awaiting decision</span><span><b>{p.shortlisted}</b> Shortlisted</span><span><b>{p.selected}</b> Selected</span><span><b>{p.rejected}</b> Rejected</span></div>
      <p>{p.completed ? "All final decisions recorded." : !p.ready ? "Analysis runs in the background. Decisions unlock once all attempts resolve." : p.failed ? "Retry failures or document a human review. Failed analyses are not ranked." : p.shortlisted ? "Interview shortlisted candidates, then record Selected or Rejected." : "Record a human decision for every applicant to complete recruitment."}</p>
    </> : <p>Loading analysis progress…</p>}
  </section>;
}
export function JobWorkflowCard({ job, busy, onStatus, onRetry, onComplete, onRankings }) {
  return <div className="tn-job-workflow">
    <WorkflowProgress job={job}/>
    <div className="tn-actions">
      {["Draft", "Paused"].includes(job.jobStatus) && <button type="button" className="primary-button" disabled={busy} onClick={() => onStatus(job._id, "Open")}>{job.jobStatus === "Paused" ? "Resume applications" : "Publish job"}</button>}
      {job.jobStatus === "Open" && <button type="button" className="secondary-button" disabled={busy} onClick={() => onStatus(job._id, "Paused")}>Pause applications</button>}
      {["Open", "Paused"].includes(job.jobStatus) && <button type="button" className="tn-close" disabled={busy} onClick={() => onStatus(job._id, "Closed")}>Close & start analysis</button>}
      {job.jobStatus === "Closed" && <><button type="button" className="primary-button" onClick={() => onRankings(job._id)}>View rankings</button>
      {!job.workflow?.completed && !!job.workflow?.failed && <button type="button" className="secondary-button" disabled={busy} onClick={() => onRetry(job._id)}>Retry failed analysis</button>}
      {!job.workflow?.completed && <button type="button" className="secondary-button" disabled={busy || !job.workflow?.canComplete} onClick={() => onComplete(job._id)}>Complete recruitment</button>}</>}
    </div>
  </div>;
}
function initialInterview(old) {
  const date = old?.startAt ? new Date(old.startAt) : null;
  const ist = date && Number.isFinite(+date) ? new Date(+date + 330 * 60000).toISOString().slice(0, 16) : "";
  return { when: ist, durationMinutes: old?.durationMinutes || 30, round: old?.round || "Technical interview", mode: old?.mode || "Online", location: old?.location || "", instructions: old?.instructions || "" };
}
function interviewEndMs(interview) {
  if (!interview?.startAt) return null;
  const start = new Date(interview.startAt).getTime();
  const duration = Number(interview.durationMinutes);
  if (!Number.isFinite(start) || !Number.isInteger(duration) || duration < 15 || duration > 180) return null;
  const end = start + duration * 60000;
  return Number.isFinite(end) ? end : null;
}
export function DecisionControl({ application, job, workflow = job?.workflow, busy, onSave }) {
  const [choice, setChoice] = useState("");
  const [form, setForm] = useState(initialInterview(application?.interview));
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const id = application?._id || application?.id;
  const status = application?.status || "Applied";
  const failed = application?.analysisStatus === "failed";
  const ready = job?.jobStatus === "Closed" && workflow?.ready && !workflow?.completed && ["complete", "failed"].includes(application?.analysisStatus);
  const final = status === "Selected" || status === "Rejected";
  const end = status === "Shortlisted" ? interviewEndMs(application?.interview) : null;
  const [clock, setClock] = useState(() => Date.now());
  // Wake exactly at the scheduled end (or the browser's maximum timeout).
  // The status also refreshes through the existing application polling.
  useEffect(() => {
    if (end === null || Date.now() >= end) return;
    const timer = setTimeout(() => setClock(Date.now()), Math.min(2147483647, Math.max(1, end-Date.now())));
    return () => clearTimeout(timer);
  }, [end,clock]);
  const interviewFinished = end !== null && Math.max(clock, Date.now()) >= end;
  const canChoose = next => Boolean(ready && !final && ["Applied","Shortlisted"].includes(status) &&
    !(status === "Shortlisted" && next === "Selected" && !interviewFinished));
  const allBusy = Boolean(busy || saving);
  const locked = next => allBusy || !canChoose(next);
  const lockNote = final ? "Final decision recorded. Changes are locked." :
    !ready ? (workflow?.completed ? "Recruitment completed." : job?.jobStatus !== "Closed" ? "Decisions unlock after applications close." : "Waiting for analysis to finish.") :
    status === "Shortlisted" && !interviewFinished ? (end === null ? "Reschedule the interview before selecting." : "Select unlocks when the scheduled interview ends.") : "";
  const open = (next) => { if (locked(next)) return; setChoice(next); setForm(initialInterview(application?.interview)); setError(""); setReason(""); };
  const field = (key) => (e) => setForm(f => ({ ...f, [key]: e.target.value }));
  const submit = async e => {
    e.preventDefault(); setError("");
    if (allBusy || !canChoose(choice)) { setError("This decision is currently locked. Refresh the application."); return; }
    const interview = choice === "Shortlisted" ? { startAt: form.when + ":00+05:30", durationMinutes: Number(form.durationMinutes), round: form.round, mode: form.mode, location: form.location, instructions: form.instructions } : null;
    if (interview && (!form.when || new Date(interview.startAt) <= new Date())) { setError("Choose a future interview date and time (IST)."); return; }
    setSaving(true);
    try {
      const result = await onSave(id, choice, interview, reason);
      if (result === true) setChoice("");
      else setError(typeof result === "string" ? result : "Could not save the decision. Please refresh and try again.");
    } finally { setSaving(false); }
  };
  return <div className="tn-decision">
    <div className="tn-actions"><AnalysisStatus status={application?.analysisStatus}/><span className="tn-badge">{status}</span></div>
    <div className="tn-actions tn-decision-actions">
      <button className="tn-choice" type="button" disabled={locked("Shortlisted")} onClick={() => open("Shortlisted")}>{status === "Shortlisted" ? "Reschedule interview" : "Shortlist"}</button>
      <button className="tn-choice tn-accept" type="button" disabled={locked("Selected")} onClick={() => open("Selected")}>Select</button>
      <button className="tn-choice tn-reject" type="button" disabled={locked("Rejected")} onClick={() => open("Rejected")}>Reject</button>
    </div>
    {lockNote && <small className="tn-decision-lock-note">{lockNote}</small>}
    {status === "Shortlisted" && <InterviewDetails interview={application.interview}/>}
    {choice && canChoose(choice) && createPortal(<div className="tn-modal-backdrop" onClick={() => !saving && setChoice("")}>
      <section className="tn-modal" role="dialog" aria-modal="true" aria-label="Record HR decision" onClick={e => e.stopPropagation()}>
        <div className="tn-workflow-heading"><h2>{choice === "Shortlisted" ? (status === "Shortlisted" ? "Reschedule interview" : "Schedule interview") : `Confirm ${choice.toLowerCase()}`}</h2><button type="button" className="tn-icon-button" aria-label="Close" disabled={saving} onClick={() => setChoice("")}>×</button></div>
        <p>The candidate receives an in-app notification. Email is sent if configured.</p>
        <form onSubmit={submit}>
          {choice === "Shortlisted" && <>
            <div className="tn-form-grid"><label>Interview date & time (IST)<input required type="datetime-local" value={form.when} onChange={field("when")}/></label><label>Duration (minutes)<input required type="number" min="15" max="180" value={form.durationMinutes} onChange={field("durationMinutes")}/></label><label>Round<input required maxLength="100" value={form.round} onChange={field("round")}/></label><label>Mode<select value={form.mode} onChange={field("mode")}><option>Online</option><option>In-person</option></select></label></div>
            <label>{form.mode === "Online" ? "HTTPS meeting link" : "Interview venue"}<input required type={form.mode === "Online" ? "url" : "text"} maxLength="500" value={form.location} onChange={field("location")}/></label>
            <label>Instructions (optional)<textarea maxLength="1500" rows="3" value={form.instructions} onChange={field("instructions")}/></label>
          </>}
          {failed && <label>Manual review reason (HR only)<textarea required maxLength="1000" rows="3" value={reason} onChange={e => setReason(e.target.value)} placeholder="Explain your independent resume review."/></label>}
          {error && <p role="alert" className="tn-error">{error}</p>}
          <div className="tn-actions tn-modal-actions"><button type="button" className="secondary-button" disabled={saving} onClick={() => setChoice("")}>Cancel</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "Saving…" : choice === "Shortlisted" ? "Save interview & notify" : "Confirm & notify"}</button></div>
        </form>
      </section></div>, document.body)}
  </div>;
}
export function NotificationCenter({ apiBase, userKey }) {
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const boxRef = useRef(null);
  const request = async (path = "", method = "GET") => {
    const token = localStorage.getItem("talentlens_token");
    if (!token) throw new Error("Please sign in.");
    const response = await fetch(`${apiBase}/api/workflow/notifications${path}`, { method, headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json();
    if (!response.ok) throw new Error(body.message || "Could not load notifications.");
    return body;
  };
  const refresh = async () => {
    try { const body = await request(); setItems(body.data || []); setUnread(body.unreadCount || 0); setError(""); }
    catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    setItems([]); setUnread(0); setLoading(true); refresh();
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, 30000);
    return () => clearInterval(timer);
  }, [apiBase, userKey]);
  useEffect(() => {
    if (!open) return;
    const close = e => { if (!boxRef.current?.contains(e.target)) setOpen(false); };
    const escape = e => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close); document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, [open]);
  const read = async (id) => { try { await request(id ? `/${id}/read` : "/read-all", "PATCH"); await refresh(); } catch (e) { setError(e.message); } };
  return <div className="tn-notification-root" ref={boxRef}>
    <button className="tn-bell" type="button" aria-label={`Notifications, ${unread} unread`} aria-expanded={open} onClick={() => { setOpen(!open); if (!open) refresh(); }}>
      <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
      {unread > 0 && <span>{unread > 99 ? "99+" : unread}</span>}
    </button>
    {open && <section className="tn-notifications" aria-label="Notification history"><div className="tn-workflow-heading"><h3>Notifications</h3><button type="button" className="tn-choice" disabled={!unread} onClick={() => read()}>Mark all read</button></div>
      {error && <p className="tn-error" role="alert">{error} <button type="button" className="tn-choice" onClick={refresh}>Retry</button></p>}
      {loading ? <p>Loading…</p> : items.length === 0 ? <p>No notifications yet.</p> : <div className="tn-notification-list">{items.map(n => <article className={`tn-notice ${n.readAt ? "" : "tn-unread"}`} key={n.id || n._id}>
        <div className="tn-workflow-heading"><strong>{n.title}</strong>{!n.readAt && <button className="tn-choice" type="button" onClick={() => read(n.id || n._id)}>Mark read</button>}</div><p>{n.message}</p><small>{fmt(n.createdAt)}</small>{n.interview && <InterviewDetails interview={n.interview}/>}
      </article>)}</div>}
    </section>}
  </div>;
}
