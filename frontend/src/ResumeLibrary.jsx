import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./ResumeLibrary.css";

export const resumeName = r => r?.fileName || r?.legacyLabel || (r?._id ? "Unnamed resume · " + String(r._id).slice(-6).toUpperCase() : "Unnamed resume");
const dateAndTime = value => value ? new Date(value).toLocaleString("en-IN", { day:"numeric", month:"short", year:"numeric", hour:"numeric", minute:"2-digit" }) : "Date unavailable";
const size = value => value ? value >= 1048576 ? (value / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(value / 1024)) + " KB" : "Text-only record";
export const originalAvailable = r => Boolean(r?.hasOriginalFile || (r?.fileName && r?.fileSize && r?.fileType));

function FileIcon() {
    return <span className="tn-r-file-icon" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></svg></span>;
}
const expired = value => !!value && Date.now() - new Date(value).getTime() >= 5 * 60 * 1000;
function ResumeBadge({ item }) {
    const status = item.status;
    const label = status === "processed" ? "Ready to apply" : status === "failed" ? "Processing failed" : status === "processing" ? "Processing" : "Awaiting processing";
    return <span className={"tn-r-badge " + (status === "processed" ? "ready" : status === "failed" ? "failed" : "pending")}>{label}</span>;
}
function Skills({values,empty="Not detected"}) {
    return <div className="tn-r-skills">{values?.length ? values.map((s,i)=><span key={i}>{s}</span>) : <small>{empty}</small>}</div>;
}
function Details({ item,onClose }) {
    const panel=useRef(null);
    useEffect(()=>{ panel.current?.scrollIntoView?.({block:"nearest",behavior:"smooth"}); },[item._id]);
    const projects=item.projectDetails?.length?item.projectDetails:(item.projects||[]).map(title=>({title}));
    return <section ref={panel} className="tn-r-detail-panel" aria-label="Resume details">
      <div className="tn-r-heading"><div><h3>{resumeName(item)}</h3><p>Extracted resume details</p></div><button type="button" className="secondary-button" onClick={onClose}>Close details</button></div>
      {item.analysisVersion !== 2 && item.status==="processed" && <p className="tn-r-meta">{item.previewRefreshed?"Updated extraction preview. Previously submitted evaluations remain unchanged.":"This resume uses an earlier analysis format. If already submitted, upload a new version for updated extraction."}</p>}
      <div className="tn-r-details">
        <dl><div><dt>Education</dt><dd>{item.education || "Not detected"}</dd></div><div><dt>Experience</dt><dd>{item.experience ?? 0} years</dd></div></dl>
        <div><strong>Technical skills</strong><Skills values={item.skills}/></div>
        <div><strong>Soft skills</strong><Skills values={item.softSkills}/></div>
        <div><strong>Projects {projects.length>0 && <span className="tn-r-count">{projects.length}</span>}</strong>
          {projects.length ? <div className="tn-r-projects">{projects.map((project,i)=><article className="tn-r-project" key={i}><div className="tn-r-project-heading"><h4>{project.title}</h4>{project.period&&<small>{project.period}</small>}</div>{!!project.technologies?.length&&<Skills values={project.technologies}/>}
          {!!project.descriptions?.length&&<ul>{project.descriptions.map((description,j)=><li key={j}>{description}</li>)}</ul>}</article>)}</div>:<p>Not detected</p>}
        </div>
        <div><strong>Certifications</strong>{item.certifications?.length?<ul>{item.certifications.map((v,i)=><li key={i}>{v}</li>)}</ul>:<p>Not detected</p>}</div>
      </div>
    </section>;
}
function LabelForm({ item,onRename,onCancel }) {
    const [label,setLabel]=useState(item.legacyLabel||"");
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState("");
    return <form className="tn-r-label-form" onSubmit={async e=>{
        e.preventDefault();if(!label.trim()||busy)return;setBusy(true);setError("");
        try { await onRename(item._id,label.trim());onCancel(); }
        catch(e){setError(e.message||"Could not save the label.");}
        finally{setBusy(false);}
    }}>
        <label>Resume label<input value={label} autoFocus maxLength={120} required onChange={e=>setLabel(e.target.value)} placeholder="e.g. Backend developer resume"/></label>
        <small>This is a label only, not the original filename.</small>
        {error&&<p role="alert" className="tn-r-warning">{error}</p>}
        <div className="tn-r-actions"><button type="submit" className="primary-button" disabled={busy||!label.trim()}>{busy?"Saving…":"Save name"}</button><button type="button" className="secondary-button" disabled={busy} onClick={onCancel}>Cancel</button></div>
    </form>;
}
function DeleteResumeDialog({ item, onDelete, onClose }) {
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState("");
    const pending=useRef(false);
    const cancelButton=useRef(null);
    const previousFocus=useRef(document.activeElement);
    const closeRef=useRef(onClose);
    closeRef.current=onClose;
    const panel=useRef(null);
    useEffect(()=>{
        cancelButton.current?.focus();
        const handler=e=>{
            if (e.key==="Escape" && !pending.current) { e.preventDefault(); closeRef.current(); }
            if (e.key==="Tab") {
                const controls=Array.from(panel.current?.querySelectorAll("button:not(:disabled)")||[]);
                if (!controls.length) { e.preventDefault(); return; }
                if(e.shiftKey && document.activeElement===controls[0]) { e.preventDefault(); controls.at(-1).focus(); }
                if(!e.shiftKey && document.activeElement===controls.at(-1)) { e.preventDefault(); controls[0].focus(); }
            }
        };
        document.addEventListener("keydown",handler);
        return ()=>{
            document.removeEventListener("keydown",handler);
            if(previousFocus.current?.isConnected) previousFocus.current.focus();
        };
    },[]);
    const confirm=async()=>{
        if(pending.current)return;
        pending.current=true;setBusy(true);setError("");
        try{await onDelete(item);onClose();}
        catch(e){setError(e.message||"Could not delete this resume.");}
        finally{pending.current=false;setBusy(false);}
    };
    return createPortal(<div className="tn-r-backdrop" onClick={()=>!busy&&onClose()}>
      <section ref={panel} className="tn-r-modal tn-r-delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="tn-delete-title" aria-describedby="tn-delete-desc" onClick={e=>e.stopPropagation()}>
        <div className="tn-r-heading"><h2 id="tn-delete-title">Delete resume?</h2></div>
        <p className="tn-r-delete-name">{resumeName(item)}</p>
        <p id="tn-delete-desc">Remove this resume from your saved library? You will need to upload it again to use it for future applications. Resumes already submitted to HR cannot be deleted.</p>
        {error&&<div role="alert" className="tn-r-alert">{error}</div>}
        <footer><button ref={cancelButton} type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button><button type="button" className="tn-r-delete-confirm" disabled={busy} onClick={confirm}>{busy?"Deleting…":"Delete resume"}</button></footer>
      </section>
    </div>,document.body);
}

export function ResumeLibrary({ resumes, loading, error, uploadIssues, uploading, uploadLabel, retrying, onRefresh, onUpload, onRetry, onDownload, onRename, onDelete }) {
    const [expanded,setExpanded] = useState(null);
    const [naming,setNaming] = useState(null);
    const [deleteTarget,setDeleteTarget] = useState(null);
    const detail=resumes.find(r=>r._id===expanded);
    const isRetrying=id=>Array.isArray(retrying)?retrying.includes(id):retrying===id;
    return <section className="tn-r-library">
      <div className="tn-r-heading"><div><h2>Resume library</h2><p>Keep different versions for different roles. Your submitted resumes stay unchanged.</p></div><button className="secondary-button" type="button" disabled={loading} onClick={onRefresh}>Refresh</button></div>
      <div className="tn-r-upload"><FileIcon/><div><h3>Add a resume</h3><p>PDF or DOCX · Up to 5 MB per file · Select multiple files if needed</p><p>{uploading ? uploadLabel || "Saving and processing..." : "Each file is saved with its original name and processed separately."}</p></div><button className="primary-button" type="button" disabled={uploading} onClick={onUpload}>{uploading ? "Uploading…" : "Upload resumes"}</button></div>
      {!!uploadIssues?.length && <div className="tn-r-alert" role="alert">{uploadIssues.map((issue,i)=><p key={i}>{issue}</p>)}</div>}
      {error && <div className="tn-r-alert" role="alert">{error}</div>}
      <div className="tn-r-heading tn-r-subhead"><h3>Saved resumes <span className="tn-r-count">{resumes.length}</span></h3><span>{resumes.filter(r=>r.status==="processed").length} ready to apply</span></div>
      {loading && !resumes.length ? <div className="tn-r-empty">Loading your resumes…</div> : !resumes.length ? <div className="tn-r-empty">{error ? "Couldn't load resumes. Try refreshing." : "No resumes yet. Upload your first PDF or DOCX above."}</div> : <div className="tn-r-grid">{resumes.map(item => {
        const canRetry = item.status === "failed" || item.status === "uploaded" || item.status === "processing" && expired(item.processingStartedAt);
        const legacy=!item.fileName&&!item.fileSize;
        return <article key={item._id} className={"tn-r-card"+(expanded===item._id?" tn-r-card-active":"")}>
          <div className="tn-r-card-top"><FileIcon/><ResumeBadge item={item}/></div>
          <h3 title={resumeName(item)}>{resumeName(item)}</h3><p className="tn-r-meta">{dateAndTime(item.createdAt)} · {size(item.fileSize)}</p>
          {legacy && <p className="tn-r-meta">Original file not stored. Name this copy or upload the original again.</p>}
          {item.status === "failed" && <p className="tn-r-warning">{item.processingError || "Processing did not finish. Retry or upload a new file."}</p>}
          {item.status === "processed" && <Skills values={(item.skills||[]).slice(0,4)} empty="No technical skills detected"/>}
          <div className="tn-r-actions">
            <button type="button" className="secondary-button" aria-expanded={expanded===item._id} onClick={()=>setExpanded(expanded===item._id?null:item._id)}>{expanded===item._id?"Hide details":"Details"}</button>
            {originalAvailable(item) && <button type="button" className="secondary-button" onClick={()=>onDownload(item)}>Download</button>}
            {legacy && naming!==item._id && <button type="button" className="secondary-button" onClick={()=>setNaming(item._id)}>{item.legacyLabel?"Edit name":"Name resume"}</button>}
            {canRetry && <button type="button" className="primary-button" disabled={isRetrying(item._id)} onClick={()=>onRetry(item._id)}>{isRetrying(item._id)?"Processing…":"Retry processing"}</button>}
            <button type="button" className="tn-r-delete" title={item.status==="processing"||isRetrying(item._id)?"Wait until processing finishes":"Delete this saved resume"} aria-label={"Delete "+resumeName(item)} disabled={item.status==="processing"||isRetrying(item._id)} onClick={()=>setDeleteTarget(item)}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 15H6L5 6M10 10v7M14 10v7"/></svg>Delete</button>
          </div>
          {legacy&&naming===item._id&&<LabelForm key={item._id} item={item} onRename={onRename} onCancel={()=>setNaming(null)}/>}
        </article>;
      })}</div>}
      {detail&&<Details item={detail} onClose={()=>setExpanded(null)}/>}
      {deleteTarget&&<DeleteResumeDialog key={deleteTarget._id} item={deleteTarget} onDelete={async item=>{await onDelete(item);if(expanded===item._id)setExpanded(null);if(naming===item._id)setNaming(null);}} onClose={()=>setDeleteTarget(null)}/>}
    </section>;
}

export function ApplicationResumeDialog({ job,resumes,loading,uploading,uploadLabel,uploadIssues,error,submitting,onUpload,onRefresh,onClose,onConfirm }) {
    const [chosen,setChosen] = useState("");
    const ready = resumes.filter(r=>r.status==="processed");
    const selected = ready.some(r=>String(r._id)===chosen);
    useEffect(()=>{ const handler=e=>{if(e.key==="Escape"&&!submitting)onClose();};document.addEventListener("keydown",handler);return ()=>document.removeEventListener("keydown",handler); },[submitting,onClose]);
    return createPortal(<div className="tn-r-backdrop" onClick={()=>!submitting&&onClose()}><section className="tn-r-modal" role="dialog" aria-modal="true" aria-label="Select resume for application" onClick={e=>e.stopPropagation()}>
      <div className="tn-r-heading"><h2>Select your resume</h2><button type="button" className="tn-r-close" aria-label="Close" disabled={submitting} onClick={onClose}>×</button></div>
      <p className="tn-r-modal-job">{job.title} <span>· {job.company || "Job application"}</span></p>
      <p>Choose the resume you want HR to evaluate for this job. You cannot change it after submitting.</p>
      <div className="tn-r-options">{loading&&!resumes.length?<p>Loading your resume library…</p>:!ready.length?<div className="tn-r-empty">No processed resumes available. Upload a resume below or return to the library to retry a failed file.</div>:ready.map(r=><label key={r._id} className={"tn-r-option"+(chosen===String(r._id)?" selected":"")}><input type="radio" name="application-resume" value={String(r._id)} checked={chosen===String(r._id)} disabled={submitting} onChange={e=>setChosen(e.target.value)}/><FileIcon/><div><strong>{resumeName(r)}</strong><small>{dateAndTime(r.createdAt)} · {size(r.fileSize)}</small></div><ResumeBadge item={r}/></label>)}</div>
      {resumes.length>ready.length && <p className="tn-r-meta">{resumes.length-ready.length} saved resume(s) are not ready yet.</p>}
      {!!uploadIssues?.length && <div className="tn-r-alert" role="alert">{uploadIssues.map((issue,i)=><p key={i}>{issue}</p>)}</div>}
      {error && <div className="tn-r-alert" role="alert">{error}</div>}
      <div className="tn-r-actions"><button type="button" className="secondary-button" disabled={uploading||submitting} onClick={onUpload}>{uploading?uploadLabel||"Uploading…":"Upload another resume"}</button><button type="button" className="secondary-button" disabled={loading||submitting||uploading} onClick={onRefresh}>Refresh</button></div>
      <footer><button type="button" className="secondary-button" disabled={submitting} onClick={onClose}>Cancel</button><button type="button" className="primary-button" disabled={!selected||uploading||loading||submitting} onClick={()=>onConfirm(chosen)}>{submitting?"Submitting…":"Submit application"}</button></footer>
    </section></div>,document.body);
}

export function SubmittedResume({ resume,onDownload }) {
    if (!resume) return null;
    return <div className="tn-r-submitted"><FileIcon/><div><strong>{resumeName(resume)}</strong><small>Resume submitted with this application</small></div>{originalAvailable(resume)&&<button className="secondary-button" type="button" onClick={onDownload}>Download</button>}</div>;
}
