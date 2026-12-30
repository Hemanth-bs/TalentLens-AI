const test = require("node:test");
const assert = require("node:assert/strict");
const { parseDeadline, effectiveDeadline, deadlinePassed, canApply, jobTransition, validateInterview, decisionPlan, notification, progressFromCounts } = require("../services/workflowRules");
const { buildMatchingData, eligible } = require("../services/applicationMatchingService");
const { publicNotification, emailText } = require("../services/notificationService");
const Application = require("../models/Application");
const JobDescription = require("../models/JobDescription");
const now = new Date("2027-01-01T12:00:00Z");
const job = { _id: "job", title: "Developer", company: "Test", jobStatus: "Open", applicationDeadline: parseDeadline("2027-01-01") };
const closed = { ...job, jobStatus: "Closed" };
const app = { _id: "application", status: "Applied", analysisStatus: "complete" };
const interview = { startAt: "2027-01-05T10:00:00+05:30", durationMinutes: 30, round: "Technical", mode: "Online", location: "https://meet.example.com/abc", instructions: "Bring portfolio" };
const ready = { pending: 0, running: 0, retry: 0 };
test("India date-only deadline includes the whole calendar day; rejects invalid dates", () => {
  assert.equal(job.applicationDeadline.toISOString(), "2027-01-01T18:29:59.999Z");
  assert.equal(effectiveDeadline("2027-01-01T00:00:00.000Z").toISOString(), job.applicationDeadline.toISOString());
  assert.equal(parseDeadline("2027-02-30"), "INVALID_DATE");
  assert.equal(canApply(job, now), true);
  assert.equal(canApply(job, new Date("2027-01-01T18:30:00Z")), false);
  assert.equal(deadlinePassed(job, new Date("2027-01-01T18:30:00Z")), true);
});
test("pause blocks applications; resume requires future deadline; closure irreversible", () => {
  assert.equal(jobTransition(job,"Paused",now).jobStatus,"Paused");
  const paused={...job,jobStatus:"Paused"};
  assert.equal(canApply(paused,now),false);
  assert.equal(jobTransition(paused,"Open",now).jobStatus,"Open");
  assert.throws(()=>jobTransition(paused,"Open",new Date("2027-01-02")), /future/);
  assert.equal(jobTransition(paused,"Closed",now).closureReason,"manual");
  assert.throws(()=>jobTransition(closed,"Open",now), /cannot be reopened/);
});
test("human decision is gated by closure and analysis; Applied is not a decision", () => {
  assert.throws(()=>decisionPlan(app,job,{status:"Selected"},ready,now), /Close applications/);
  assert.throws(()=>decisionPlan(app,closed,{status:"Selected"},{...ready,running:1},now), /Wait for all/);
  assert.throws(()=>decisionPlan(app,closed,{status:"Applied"},ready,now), /Choose/);
  assert.equal(decisionPlan(app,closed,{status:"Selected"},ready,now).status,"Selected");
  assert.equal(decisionPlan(app,closed,{status:"Rejected"},ready,now).status,"Rejected");
  assert.throws(()=>decisionPlan(app,{...closed,recruitmentCompletedAt:now},{status:"Selected"},ready,now), /locked/);
});
test("shortlisting needs a valid future interview; reschedules are explicit", () => {
  assert.throws(()=>decisionPlan(app,closed,{status:"Shortlisted"},ready,now), /Interview details/);
  assert.throws(()=>validateInterview({...interview,startAt:"2026-01-01T10:00:00+05:30"},now), /future/);
  assert.throws(()=>validateInterview({...interview,location:"javascript:alert(1)"},now), /HTTPS/);
  assert.throws(()=>validateInterview({...interview,startAt:"2027-01-05T10:00"},now), /future/);
  const plan=decisionPlan(app,closed,{status:"Shortlisted",interview},ready,now);
  assert.equal(plan.type,"interview");
  assert.equal(plan.interview.startAt.toISOString(),"2027-01-05T04:30:00.000Z");
  const shortlisted={...app,status:"Shortlisted",interview:plan.interview};
  assert.equal(decisionPlan(shortlisted,closed,{status:"Shortlisted",interview},ready,now),null);
  assert.equal(decisionPlan(shortlisted,closed,{status:"Shortlisted",interview:{...interview,startAt:"2027-01-06T10:00:00+05:30"}},ready,now).type,"rescheduled");
});
test("failed AI analysis does not reject anyone and needs manual review reason", () => {
  const failed = {...app,analysisStatus:"failed"};
  assert.throws(()=>decisionPlan(failed,closed,{status:"Selected"},ready,now), /manual review reason/);
  assert.equal(decisionPlan(failed,closed,{status:"Selected",manualReviewReason:"Reviewed portfolio independently."},ready,now).status,"Selected");
});
test("completion requires all final decisions; shortlisting is not final", () => {
  let p=progressFromCounts([{_id:{analysisStatus:"complete",status:"Shortlisted"},count:1},{_id:{analysisStatus:"failed",status:"Applied"},count:1}]);
  assert.equal(p.ready,true); assert.equal(p.canComplete,false);
  p=progressFromCounts([{_id:{analysisStatus:"complete",status:"Selected"},count:1},{_id:{analysisStatus:"failed",status:"Rejected"},count:1}]);
  assert.equal(p.canComplete,true); assert.equal(p.total,2);
  assert.equal(progressFromCounts([{_id:{status:"Applied"},count:1}]).pending,1);
});
test("existing hybrid score calculation is preserved; malformed responses cannot produce false scores", () => {
  const traditional={overallScore:70,requiredSkills:{score:80,matched:["Python"],missing:[]},preferredSkills:{score:30},experience:{score:100},education:{score:100}};
  const result={success:true,data:{match:{final_score:90,keyword_score:80,semantic_score:95,matched_words:["Python"]}}};
  const data=buildMatchingData(app,{_id:"resume"},job,result,traditional);
  assert.equal(data.finalScore,82);
  assert.equal(data.applicationId,"application");
  assert.throws(()=>buildMatchingData(app,{_id:"resume"},job,{success:false},traditional), /Invalid AI/);
  assert.throws(()=>buildMatchingData(app,{_id:"resume"},job,{success:true,data:{match:{final_score:null}}},traditional), /Invalid score/);
  assert.ok(eligible(now).$or.some(x=>x.analysisStatus==="running" && x.analysisLeaseUntil.$lte===now));
});
test("notifications exclude match scores, internal manual review and email queue metadata", () => {
  const n={...notification(job,"Shortlisted","interview",validateInterview(interview,now),now),_id:"notice",emailLeaseId:"private",finalScore:98,manualReviewReason:"private"};
  const publicData=publicNotification(n,"application");
  assert.equal(publicData.title,"Interview scheduled"); assert.equal(publicData.interview.round,"Technical");
  for(const key of ["finalScore","manualReviewReason","emailLeaseId","emailState"]) assert.equal(Object.hasOwn(publicData,key),false);
  assert.match(emailText(n),/IST/); assert.doesNotMatch(emailText(n),/finalScore|98|private/);
});
test("Mongoose schemas validate workflow records and keep sensitive fields excluded by default", async () => {
  const mongoose=require("mongoose");
  const a=new Application({candidate:new mongoose.Types.ObjectId(),job:new mongoose.Types.ObjectId(),status:"Shortlisted",interview:validateInterview(interview,now),notifications:[notification(job,"Shortlisted","interview",validateInterview(interview,now),now)]});
  await a.validate();
  assert.ok(a.notifications[0]._id);
  assert.equal(a.notifications[0].emailAttempts,0);
  assert.equal(Application.schema.path("notifications").options.select,false);
  assert.equal(Application.schema.path("manualReviewReason").options.select,false);
  assert.ok(JobDescription.schema.path("jobStatus").enumValues.includes("Paused"));
});
test("protected workflow endpoints reject unauthenticated callers", async () => {
  const express=require("express");
  const server=express().use(express.json()).use("/api/workflow",require("../routes/workflowRoutes")).listen(0,"127.0.0.1");
  await new Promise(resolve=>server.once("listening",resolve));
  const base="http://127.0.0.1:"+server.address().port+"/api/workflow";
  try {
    assert.equal((await fetch(base+"/tick",{method:"POST"})).status,401);
    assert.equal((await fetch(base+"/notifications")).status,401);
    assert.equal((await fetch(base+"/notifications/read-all",{method:"PATCH"})).status,401);
    assert.equal((await fetch(base+"/jobs/000000000000000000000000/complete",{method:"POST"})).status,401);
    assert.equal((await fetch(base+"/jobs/000000000000000000000000/retry",{method:"POST"})).status,401);
  } finally { await new Promise(resolve=>server.close(resolve)); }
});
