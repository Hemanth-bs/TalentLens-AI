"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {decisionPlan}=require("../services/workflowRules");
const now=new Date("2027-01-01T07:30:00.000Z");
const ready={pending:0,running:0,retry:0};
const job={jobStatus:"Closed"};
const app={status:"Applied",analysisStatus:"complete"};
const interview={startAt:"2027-01-01T13:00:00+05:30",durationMinutes:30,round:"Technical interview",mode:"Online",location:"https://meet.example.com/test"};
const shortlisted={...app,status:"Shortlisted",interview};
const later={...interview,startAt:"2027-01-02T13:00:00+05:30"};
const rejected = e => e.status===409 && e.code==="DECISION_FINAL";
test("Selected/Rejected are final: no status transition or duplicate notification",()=>{
  for(const currentStatus of ["Selected","Rejected"]) for(const status of ["Selected","Rejected","Shortlisted"]) {
    assert.throws(()=>decisionPlan({...app,status:currentStatus},job,{status,interview:later},ready,now),rejected);
  }
});
test("Applied workflow still permits direct selection, rejection, and scheduling",()=>{
  assert.equal(decisionPlan(app,job,{status:"Selected"},ready,now).status,"Selected");
  assert.equal(decisionPlan(app,job,{status:"Rejected"},ready,now).status,"Rejected");
  assert.equal(decisionPlan(app,job,{status:"Shortlisted",interview:later},ready,now).type,"interview");
});
test("Before and during interview, only reschedule and reject are available",()=>{
  for(const t of ["2027-01-01T07:29:59.999Z","2027-01-01T07:30:00.000Z","2027-01-01T07:59:59.999Z"]){
    const current=new Date(t);
    assert.throws(()=>decisionPlan(shortlisted,job,{status:"Selected"},ready,current),e=>e.status===409&&e.code==="INTERVIEW_NOT_ENDED");
    assert.equal(decisionPlan(shortlisted,job,{status:"Rejected"},ready,current).status,"Rejected");
    assert.equal(decisionPlan(shortlisted,job,{status:"Shortlisted",interview:later},ready,current).type,"rescheduled");
  }
});
test("Selection unlocks at the scheduled interview end, including timezone and duration",()=>{
  assert.equal(decisionPlan(shortlisted,job,{status:"Selected"},ready,new Date("2027-01-01T08:00:00.000Z")).status,"Selected");
  assert.equal(decisionPlan(shortlisted,job,{status:"Selected"},ready,new Date("2027-01-01T09:00:00.000Z")).status,"Selected");
});
test("Missing or malformed interview never unlocks selection",()=>{
 for(const old of [null,{}, {...interview,durationMinutes:0},{...interview,startAt:"bad"}]) {
   assert.throws(()=>decisionPlan({...shortlisted,interview:old},job,{status:"Selected"},ready,new Date("2027-01-02")),e=>e.code==="INTERVIEW_NOT_ENDED");
 }
});
test("Rescheduling to future re-locks selection; analysis and completion gates still apply",()=>{
 const plan=decisionPlan(shortlisted,job,{status:"Shortlisted",interview:later},ready,now);
 assert.throws(()=>decisionPlan({...shortlisted,interview:plan.interview},job,{status:"Selected"},ready,new Date("2027-01-01T08:00:00Z")),e=>e.code==="INTERVIEW_NOT_ENDED");
 assert.throws(()=>decisionPlan(shortlisted,{...job,recruitmentCompletedAt:now},{status:"Rejected"},ready,now),/locked/);
 assert.throws(()=>decisionPlan(shortlisted,job,{status:"Rejected"},{...ready,pending:1},now),/Wait for all/);
});
