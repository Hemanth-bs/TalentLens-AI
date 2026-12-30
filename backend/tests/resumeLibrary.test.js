const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Resume = require("../models/Resume");
const Application = require("../models/Application");
const JobDescription = require("../models/JobDescription");
const CandidateProfile = require("../models/CandidateProfile");
const { publicResume, fileMetadata, processSavedResume, indexSavedResume, selectedResumeFilter, sendOriginal, MAX_BYTES } = require("../services/resumeLibraryService");
const { applyForJob, downloadApplicationResume } = require("../controllers/applicationController");
const { downloadResume } = require("../controllers/resumeController");
const { uploadResume } = require("../controllers/resumeUploadController");

const id = () => new mongoose.Types.ObjectId().toString();
const candidateId = id(), jobId = id(), chosenId = id(), newestId = id();
function response() {
    return { statusCode:200, body:null, headers:{}, status(n){this.statusCode=n;return this;}, json(b){this.body=b;return this;}, set(k,v){this.headers[k]=v;return this;}, attachment(v){this.file=v;return this;}, type(v){this.contentType=v;return this;}, send(v){this.body=v;return this;} };
}
// A real synthetic, text-based single-page PDF (no private data).
function makePdf() {
    const text = "BT /F1 12 Tf 72 720 Td (Demo candidate - Python Java SQL React) Tj ET";
    const parts = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        "<< /Length "+Buffer.byteLength(text)+" >>\nstream\n"+text+"\nendstream"
    ];
    let out = "%PDF-1.4\n", offsets = [0];
    for (let i=0;i<parts.length;i++) { offsets.push(Buffer.byteLength(out)); out+=(i+1)+" 0 obj\n"+parts[i]+"\nendobj\n"; }
    const xref=Buffer.byteLength(out);out+="xref\n0 "+offsets.length+"\n0000000000 65535 f \n";
    for (const offset of offsets.slice(1)) out+=String(offset).padStart(10,"0")+" 00000 n \n";
    out+="trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
    return Buffer.from(out);
}
const pdf=makePdf(), meta={fileName:"Python resume.pdf",fileType:"application/pdf",fileSize:pdf.length};
test("PDF file validation and original file metadata", () => {
    assert.deepEqual(fileMetadata({originalname:"Python resume.pdf",buffer:pdf}),meta);
    const unicode="ರಿಸ್ಯೂಮ್ résumé.pdf";
    assert.equal(fileMetadata({originalname:Buffer.from(unicode,"utf8").toString("latin1"),buffer:pdf}).fileName,unicode);
    assert.equal(fileMetadata({originalname:unicode,buffer:pdf}).fileName,unicode);
    assert.throws(()=>fileMetadata({originalname:"file.exe",buffer:pdf}),/valid PDF or DOCX/);
    assert.throws(()=>fileMetadata({originalname:"file.pdf",buffer:Buffer.alloc(MAX_BYTES+1)}),/5 MB/);
});
test("saved resume list never leaks original bytes, resume text or scores", async () => {
    const resume=new Resume({candidate:candidateId,candidateName:"Demo",email:"demo@example.test",...meta,originalFile:pdf,resumeText:"Private test text",status:"processed",matchScore:77,projects:["Demo Project"]});
    await resume.validate();
    const data=publicResume(resume);
    assert.equal(data.fileName,meta.fileName);assert.equal(data.hasOriginalFile,true);assert.equal(data.projects[0],"Demo Project");
    for (const key of ["originalFile","resumeText","matchScore","applicationVersion","ragLeaseId"]) assert.ok(!Object.hasOwn(data,key));
    assert.equal(Resume.schema.path("originalFile").options.select,false);
    const legacy=publicResume({status:"processed",createdAt:new Date()});assert.equal(legacy.hasOriginalFile,false);
});
test("upload stores original bytes, then actually parses and analyzes a synthetic PDF; supplemental index may be unavailable", async t => {
    let created, saved, calls=0;
    t.mock.method(Resume,"create",async data=>{created=data;return {_id:chosenId,...data};});
    t.mock.method(Resume,"findOneAndUpdate",(filter, update)=>{
        calls++;
        if (calls===1) {
            assert.equal(filter._id,chosenId);assert.equal(filter.candidate,candidateId);
            return {select:async()=>({_id:chosenId,...created})};
        }
        if (calls===2) {
            saved=update.$set;
            return Promise.resolve({_id:chosenId,candidate:candidateId,...meta,...saved});
        }
        // Background index claim is unavailable: does not change the upload response.
        return Promise.resolve(null);
    });
    const res=response();
    await uploadResume({user:{_id:candidateId,name:"Demo",email:"demo@example.test"},file:{originalname:meta.fileName,buffer:pdf}},res);
    assert.equal(res.statusCode,201);assert.equal(res.body.data.status,"processed");
    assert.ok(pdf.equals(created.originalFile));assert.equal(created.status,"uploaded");
    assert.match(saved.resumeText,/Python Java SQL React/);
    assert.ok(saved.skills.some(x=>x.toLowerCase()==="python"));
    assert.equal(saved.ragStatus,"pending");
    assert.equal(res.body.data.hasOriginalFile,true);
    assert.equal(res.body.data.fileName,meta.fileName);
    assert.equal(res.body.data.fileSize,pdf.length);
});
test("unreadable file is retained and produces actionable processing failure",async t=>{
    let calls=0;
    t.mock.method(Resume,"findOneAndUpdate",(filter,update)=>{
        if(++calls===1)return {select:async()=>({_id:chosenId,candidate:candidateId,...meta,originalFile:Buffer.from("%PDF-1.4\nBAD")})};
        assert.equal(update.$set.status,"failed");
        return Promise.resolve({_id:chosenId,...meta,...update.$set});
    });
    const result=await processSavedResume(chosenId,candidateId);
    assert.equal(result.status,"failed");assert.match(result.processingError,/read or analyze/);
});
test("RAG failure changes only indexing status; locally processed resume remains eligible",async t=>{
    t.mock.method(Resume,"findOneAndUpdate",()=>({select:async()=>({_id:chosenId,candidate:candidateId,status:"processed",resumeText:"Python",fileName:meta.fileName,ragAttempts:1})}));
    const previous=process.env.AI_SERVICE_TOKEN;process.env.AI_SERVICE_TOKEN="test-placeholder";
    t.after(()=>{if(previous===undefined)delete process.env.AI_SERVICE_TOKEN;else process.env.AI_SERVICE_TOKEN=previous;});
    t.mock.method(global,"fetch",async()=>new Response(JSON.stringify({detail:"Unauthorized AI service request"}),{status:401}));
    let changes;
    t.mock.method(Resume,"updateOne",async(_filter,update)=>{changes=update.$set;return {matchedCount:1};});
    await indexSavedResume(chosenId,candidateId);
    assert.equal(changes.ragStatus,"failed");assert.ok(changes.ragNextAt instanceof Date);
    assert.deepEqual(selectedResumeFilter(chosenId,candidateId),{_id:chosenId,candidate:candidateId,status:"processed",resumeText:{$regex:/\S/}});
});
function mockApplicationDeps(t, ownsResume=true) {
    const job={_id:jobId,title:"Developer",company:"Demo company",jobStatus:"Open",applicationDeadline:new Date(Date.now()+86400000)};
    t.mock.method(JobDescription,"findById",()=>Object.assign(Promise.resolve(job),{session:async()=>job}));
    t.mock.method(JobDescription,"updateOne",async()=>({matchedCount:1}));
    t.mock.method(Application,"findOne",async()=>null);
    t.mock.method(CandidateProfile,"findOne",async()=>null);
    t.mock.method(mongoose.connection,"transaction",async cb=>cb({mock:"session"}));
    const captured=[];
    t.mock.method(Resume,"findOneAndUpdate",(filter,update,options)=>{
        assert.notEqual(filter._id,newestId);
        assert.equal(filter._id,chosenId);assert.equal(filter.candidate,candidateId);assert.equal(filter.status,"processed");
        assert.equal(update.$inc.applicationVersion,1);assert.ok(options.session);
        return {select: async()=>ownsResume?{_id:chosenId}:null};
    });
    t.mock.method(Application,"create",async data=>{captured.push(data[0]);return [{_id:id(),...data[0]}];});
    const previous=process.env.WORKFLOW_ENABLED;process.env.WORKFLOW_ENABLED="false";
    t.after(()=>{if(previous===undefined)delete process.env.WORKFLOW_ENABLED;else process.env.WORKFLOW_ENABLED=previous;});
    return captured;
}
test("application requires explicit resume selection; missing selection rejected before DB access",async()=>{
    const res=response();await applyForJob({user:{_id:candidateId},body:{jobId}},res);
    assert.equal(res.statusCode,400);assert.equal(res.body.code,"RESUME_SELECTION_REQUIRED");
});
test("application links selected older resume, not latest upload; locks it in same transaction",async t=>{
    const captured=mockApplicationDeps(t);
    const res=response();await applyForJob({user:{_id:candidateId},body:{jobId,resumeId:chosenId}},res);
    assert.equal(res.statusCode,201);assert.equal(captured[0].resume,chosenId);assert.equal(res.body.data.resume,chosenId);
});
test("unowned, missing or unprocessed resume cannot be attached",async t=>{
    const captured=mockApplicationDeps(t,false);
    const res=response();await applyForJob({user:{_id:candidateId},body:{jobId,resumeId:chosenId}},res);
    assert.equal(res.statusCode,400);assert.equal(res.body.code,"RESUME_REQUIRED");assert.equal(captured.length,0);
});
test("only owner can download a resume; attachment bytes are exact",async t=>{
    t.mock.method(Resume,"findOne",filter=>{assert.equal(filter.candidate,candidateId);assert.equal(filter._id,chosenId);return {select:async()=>({...meta,originalFile:pdf})};});
    const res=response();await downloadResume({user:{_id:candidateId},params:{id:chosenId}},res);
    assert.equal(res.file,meta.fileName);assert.ok(pdf.equals(res.body));assert.equal(res.headers["Cache-Control"],"private, no-store");
    const absent=response();sendOriginal(absent,null);assert.equal(absent.statusCode,404);
});
test("HR from another company cannot download someone else's submitted resume",async t=>{
    t.mock.method(Application,"findById",()=>({select:async()=>({job:jobId,candidate:candidateId,resume:chosenId})}));
    t.mock.method(JobDescription,"exists",async filter=>{assert.equal(filter.company,"Wrong company");return null;});
    const res=response();await downloadApplicationResume({user:{company:"Wrong company"},params:{applicationId:id()}},res);
    assert.equal(res.statusCode,404);
});
