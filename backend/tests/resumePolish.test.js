const test=require("node:test");
const assert=require("node:assert/strict");
const mongoose=require("mongoose");
const Resume=require("../models/Resume");
const Application=require("../models/Application");
const {analyzeResume,ANALYSIS_VERSION}=require("../services/resumeIntelligenceService");
const {refreshOutdatedResume,publicResume,indexSavedResume,eligibleIndex}=require("../services/resumeLibraryService");
const {labelResume}=require("../controllers/resumeController");
const id=()=>new mongoose.Types.ObjectId().toString();
const candidate=id(), resumeId=id();
// Representative text layout based on the provided resume screenshot; no private contact details.
const sample=`Professional Summary
Software developer familiar with REST APIs.
Technical Skills
Programming Languages: Python, Java, C
Databases: MySQL, PostgreSQL, MongoDB
Data and Machine Learning: Pandas, Scikit-learn, Machine Learning, SHAP, Graph Analytics
Development Tools: Git, GitHub, VS Code, Postman
Soft Skills
• Analytical Thinking
• Problem Solving
• Communication
• Team Collaboration
• Attention to Detail
• Adaptability
• Continuous Learning
Projects
TalentLens AI – Resume Matching Platform    Jul 2026 – Dec 2026
Python, React, FastAPI, MongoDB, RAG
• Developed a full-stack recruitment application supporting resume processing, job management and candidate-job matching
workflows.
• Built backend REST APIs and integrated MongoDB with the application for data management.
• Implemented hybrid matching using skill-based, keyword and semantic similarity techniques, with AI-generated resume analysis
and feedback.
Financial Fraud Detection and Risk Analytics System    Feb 2026 – Sep 2026
Python, Pandas, Scikit-learn, FastAPI, PostgreSQL, SHAP, igraph
• Developed a hybrid machine learning system for transaction fraud detection using behavioral features and dynamic risk scoring.
• Applied graph analytics to examine transaction relationships and SHAP to interpret model predictions and influential features.
Agriculens – Crop Leaf Disease Detection    Aug 2025 – Nov 2025
Python, CNN, Vision Transformer, Flask, React, MongoDB
• Built a crop leaf disease classification application using Convolutional Neural Networks and Vision Transformers.
• Integrated model inference through Flask APIs and developed chatbot and multilingual application features.
Certifications
Data Analytics Essentials – Cisco Networking Academy    Jul 2026
Achievements
Secured 2nd Prize in a college-level project competition.
Languages Known
English, Kannada, Hindi, Telugu`;
test("screenshot layout: three projects, independent technologies, dates, descriptions, technical and soft skills",()=>{
    const a=analyzeResume(sample);
    assert.deepEqual(a.projects,["TalentLens AI – Resume Matching Platform","Financial Fraud Detection and Risk Analytics System","Agriculens – Crop Leaf Disease Detection"]);
    assert.deepEqual(a.projectDetails[0].technologies,["Python","React","FastAPI","MongoDB","RAG"]);
    assert.equal(a.projectDetails[0].period,"Jul 2026 – Dec 2026");
    assert.equal(a.projectDetails[0].descriptions.length,3);
    assert.match(a.projectDetails[0].descriptions[0],/matching workflows\./);
    assert.equal(a.projectDetails[1].descriptions.length,2);
    for(const skill of ["RAG","Graph Analytics","VS Code","Postman","Vision Transformer"]) assert.ok(a.skills.includes(skill),skill);
    assert.equal(a.softSkills.length,7);
    assert.ok(a.softSkills.includes("Problem Solving"));
    assert.ok(!a.skills.includes("Communication"));
    assert.ok(!a.skills.includes("English"));
    assert.equal(a.certifications.length,1);
});
test("generic titles, labeled technologies and new explicit skills, no hard-coded project names",()=>{
    const a=analyzeResume(`Technical Skills: COBOL, Redis, JavaScript, C++
Projects
Project Management System 2025 - 2026
Tech Stack: Redis, Go, HTMX
• Built a project tracker.
Search, Rank and Recommend
Technologies: Solr, Python, Qdrant
• Developed search functionality.
Certifications
Example certificate`);
    assert.deepEqual(a.projects,["Project Management System","Search, Rank and Recommend"]);
    assert.deepEqual(a.projectDetails[0].technologies,["Redis","Go","HTMX"]);
    for(const skill of ["COBOL","Qdrant","HTMX","C++","JavaScript"]) assert.ok(a.skills.includes(skill),skill);
    assert.ok(!a.skills.includes("C"));assert.ok(!a.skills.includes("Java"));
});
test("uses explicit headings, not the word projects in a summary",()=>{
    assert.deepEqual(analyzeResume("Summary\nWorked on projects\nTechnical Skills\nPython").projects,[]);
});
test("new analysis fields validate and are exposed but internal index state is not",async()=>{
    const doc=new Resume({candidate,candidateName:"Demo",email:"demo@example.test",resumeText:sample,analysisVersion:ANALYSIS_VERSION,...analyzeResume(sample),legacyLabel:"Backend version"});
    await doc.validate();
    const r=publicResume(doc);
    assert.equal(r.legacyLabel,"Backend version");assert.equal(r.projectDetails.length,3);assert.equal(r.softSkills.length,7);
    for(const key of ["ragStatus","ragAttempts","ragNextAt","ragLeaseId","resumeText","originalFile","matchScore"])assert.equal(Object.hasOwn(r,key),false);
});
test("only unused older records are upgraded and snapshot race is protected",async t=>{
    const old={_id:resumeId,candidate,status:"processed",resumeText:sample};
    t.mock.method(Application,"exists",async filter=>{assert.equal(filter.candidate,candidate);assert.equal(filter.resume,resumeId);return null;});
    t.mock.method(Resume,"findOneAndUpdate",async(filter,update)=>{
        assert.equal(filter.candidate,candidate);assert.equal(filter.resumeText,sample);
        assert.ok(filter.$and[0].$or.some(x=>x.applicationVersion===0));
        assert.equal(update.$set.analysisVersion,2);assert.equal(update.$set.projects.length,3);
        assert.ok(!Object.hasOwn(update.$set,"fileName"));assert.ok(!Object.hasOwn(update.$set,"originalFile"));
        return {...old,...update.$set};
    });
    const fixed=await refreshOutdatedResume(old,candidate);
    assert.equal(fixed.projectDetails.length,3);
});
test("a submitted legacy resume is not rewritten",async t=>{
    const old={_id:resumeId,candidate,status:"processed",resumeText:sample};
    t.mock.method(Application,"exists",async()=>({_id:id()}));
    t.mock.method(Resume,"findOneAndUpdate",async()=>{assert.fail("Submitted resume must not be rewritten");});
    assert.equal(await refreshOutdatedResume(old,candidate),old);
});
function response(){return {code:200,body:null,status(n){this.code=n;return this;},json(v){this.body=v;return this;}};}
test("legacy labels belong to owner only and never overwrite original filenames",async t=>{
    t.mock.method(Application,"exists",async()=>null);
    t.mock.method(Resume,"findOneAndUpdate",async(filter,update)=>{
        assert.equal(filter._id,resumeId);assert.equal(filter.candidate,candidate);
        assert.deepEqual(filter.fileName,{$in:[null,""]});assert.deepEqual(filter.fileSize,{$in:[null,0]});
        assert.deepEqual(update.$set,{legacyLabel:"Backend version"});
        return {_id:resumeId,status:"processed",legacyLabel:"Backend version"};
    });
    const res=response();await labelResume({params:{id:resumeId},user:{_id:candidate},body:{label:" Backend version "}},res);
    assert.equal(res.code,200);assert.equal(res.body.data.legacyLabel,"Backend version");assert.equal(res.body.data.hasOriginalFile,false);
    const invalid=response();await labelResume({params:{id:resumeId},user:{_id:candidate},body:{label:"  "}},invalid);assert.equal(invalid.code,400);
});
test("index jobs use per-resume IDs and attempt limits; failure does not change readiness",async t=>{
    const second=id();const seen=[];const updates=[];
    t.mock.method(Resume,"findOneAndUpdate",(filter,update)=>{
        assert.equal(update.$inc.ragAttempts,1);assert.equal(filter.candidate,candidate);
        assert.equal(filter.status,"processed");seen.push(filter._id);
        return {select:async()=>({_id:filter._id,candidate,resumeText:"Python",ragAttempts:3})};
    });
    t.mock.method(Resume,"updateOne",async(filter,update)=>{updates.push({filter,update});});
    const previous=process.env.AI_SERVICE_TOKEN;process.env.AI_SERVICE_TOKEN="test";
    t.after(()=>{if(previous===undefined)delete process.env.AI_SERVICE_TOKEN;else process.env.AI_SERVICE_TOKEN=previous;});
    t.mock.method(global,"fetch",async()=>new Response('{"success":false}',{status:503}));
    await Promise.all([indexSavedResume(resumeId,candidate),indexSavedResume(second,candidate)]);
    assert.deepEqual(seen,[resumeId,second]);assert.equal(updates.length,2);
    for(const {filter,update} of updates){assert.ok(filter.ragLeaseId);assert.deepEqual(update.$set,{ragStatus:"failed"});}
    assert.ok(JSON.stringify(eligibleIndex(new Date())).includes('"$lt":3'));
});
test("older submitted records show improved preview without modifying saved skills or projects",()=>{
    const old={_id:resumeId,candidate,status:"processed",resumeText:sample,skills:["Python"],projects:["Old incorrect project"]};
    const view=publicResume(old);
    assert.equal(view.previewRefreshed,true);
    assert.equal(view.projectDetails.length,3);
    assert.ok(view.skills.includes("RAG"));
    assert.deepEqual(old.skills,["Python"]);assert.deepEqual(old.projects,["Old incorrect project"]);
});
