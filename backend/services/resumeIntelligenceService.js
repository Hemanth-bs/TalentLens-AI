
 // ---------------------------------------------
 // RESUME INTELLIGENCE SERVICE
 // ---------------------------------------------

 // ---------------------------------------------
 // KNOWN SKILLS
 // ---------------------------------------------

 const knownSkills = [
     "Python", "Java", "C", "C++", "C#", "JavaScript", "TypeScript",
     "React", "Angular", "Vue", "Node.js", "Express.js", "FastAPI",
     "Flask", "MongoDB", "PostgreSQL", "MySQL", "SQL", "REST APIs",
     "Git", "GitHub", "Docker", "AWS", "Azure", "HTML", "HTML5",
     "CSS", "CSS3", "Vite", "Mongoose", "Machine Learning",
     "Deep Learning", "Generative AI", "Scikit-learn", "TensorFlow",
     "PyTorch", "Pandas", "NumPy", "SHAP", "igraph", "CNN",
     "Vision Transformer", "RAG", "Graph Analytics", "VS Code", "Postman",
     "Data Structures", "Algorithms", "Object-Oriented Programming",
     "Linux", "Bash", "PowerShell", "Kubernetes", "Redis", "SQLite",
     "Django", "Spring Boot", "Next.js", "NestJS", "Tailwind CSS",
     "Flutter", "Kotlin", "Swift", "Go", "Rust", "Ruby", "PHP",
     "Selenium", "Jest", "JUnit", "Pytest", "Power BI", "Tableau",
     "Excel", "Apache Spark", "Kafka", "CI/CD", "Jenkins", "Terraform",
     "GCP", "REST", "GraphQL", "JWT", "OAuth", "NLP", "LLM",
     "Computer Vision", "FAISS", "OpenCV", "XGBoost", "LightGBM"
 ];
 const aliases = new Map([
     ...knownSkills.map(x => [x.toLowerCase(), x]),
     ["react.js","React"], ["reactjs","React"], ["nodejs","Node.js"],
     ["express","Express.js"], ["postgres","PostgreSQL"], ["scikit learn","Scikit-learn"],
     ["sklearn","Scikit-learn"], ["rest api","REST APIs"], ["restful apis","REST APIs"],
     ["rest","REST APIs"], ["visual studio code","VS Code"], ["oops","Object-Oriented Programming"],
     ["oop","Object-Oriented Programming"], ["retrieval-augmented generation","RAG"]
 ]);
 const unique = values => [...new Map(values.filter(Boolean).map(x=>[x.toLowerCase(), x])).values()];
 const canonical = value => aliases.get(value.toLowerCase()) || value;
 // Match complete tokens, not Java inside JavaScript, C inside C++, or Git inside GitHub.
 const extractKnownSkills = text => unique([...aliases].filter(([alias]) => {
     if (["go","rest"].includes(alias)) return false;
     const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
     return new RegExp(`(^|[^a-z0-9+#.])${escaped}(?=$|[^a-z0-9+#.]|\\.(?=\\s|$))`, "i").test(String(text || ""));
 }).map(([,name])=>aliases.get(name.toLowerCase()) || name));
 const skillCategory = /^(?:programming(?: languages)?|languages|coding languages|frontend(?: technologies)?|front.end|backend(?: technologies)?|back.end|web(?: technologies| development)?|frameworks(?: and libraries)?|libraries|databases?|database management|data(?: and machine learning| science| analysis| analytics)?|machine learning|ai(?: and ml)?|development tools|developer tools|tools(?: and platforms)?|cloud(?: and devops)?|devops|operating systems|core(?: computer science| concepts)?|technical skills|technical expertise|version control|software|technologies|tech stack|stack|skills|soft skills|interpersonal skills)\s*[:：]\s*/i;
 const splitSkillList = line => unique(cleanBullet(line)
     .replace(skillCategory,"")
     .split(/[,;|•●▪◦]|\s+[–—]\s+/)
     .map(x=>cleanBullet(x).replace(/[.;]+$/,"").trim())
     .filter(x=>x && x.length<=70 && x.split(/\s+/).length<=7 && !/https?:|@|[!?]/.test(x))
     .map(canonical));
 const knownSoft = /^(?:communication(?: skills)?|teamwork|team collaboration|leadership|adaptability|continuous learning|analytical thinking|critical thinking|problem[ -]solving|attention to detail|time management|creativity|decision[ -]making|interpersonal skills|self[- ]motivation|collaboration|organizational skills)$/i;
 // ---------------------------------------------
 // EXTRACT EXPERIENCE
 // ---------------------------------------------

 const extractExperience = (text) => {
     const source = String(text || "");

     const patterns = [
         /\b(\d+)\s*\+?\s*years?\s*(?:of\s*)?experience\b/i,
         /\b(\d+)\s*\+?\s*years?\s*of\s*work\b/i,
         /\bexperience\s*[:\-]?\s*(\d+)\s*years?\b/i
     ];

     for (const pattern of patterns) {
         const match = source.match(pattern);
         if (match) return Number(match[1]);
     }

     return 0;
 };

 // ---------------------------------------------
 // NORMALIZE BULLET
 // ---------------------------------------------

 const cleanBullet = (line) => {
     return String(line || "")
         .replace(/^[\s•●▪◦*+\-–—]+/, "")
         .replace(/^â€¢\s*/, "")
         .replace(/^\u2022\s*/, "")
         .trim();
 };

 // ---------------------------------------------
 // SECTION HEADING HELPERS
 // ---------------------------------------------

 const normalizeHeading = (line) => {
     return cleanBullet(line)
         .replace(/\u00a0/g, " ")
         .replace(/\s+/g, " ")
         .replace(/^[\s:|]+|[\s:|]+$/g, "")
         .replace(/[:：\-–—]+$/g, "")
         .trim()
         .toLowerCase();
 };

 const SECTION_GROUPS = {
     projects: [
         "Projects", "Project", "Project Experience", "Academic Projects",
         "Academic Project", "Personal Projects", "Key Projects",
         "Selected Projects", "Relevant Projects", "Projects Undertaken",
         "Project Work", "Major Projects", "Mini Projects",
         "Technical Projects", "Academic and Personal Projects",
         "Projects and Research", "Research Projects"
     ],
     certifications: [
         "Certifications", "Certification", "Certificates", "Certificate",
         "Licenses and Certifications", "Licenses & Certifications",
         "Professional Certifications", "Courses and Certifications",
         "Certifications and Courses", "Certifications & Courses",
         "Training and Certifications", "Training & Certifications",
         "Courses", "Professional Courses", "Certifications / Courses",
         "Certificates and Courses"
     ],
     education: [
         "Education", "Educational Qualifications", "Academic Qualifications",
         "Academic Background", "Education Details", "Qualification",
         "Qualifications"
     ],
     experience: [
         "Experience", "Work Experience", "Professional Experience",
         "Employment History", "Employment", "Internship", "Internships",
         "Work History", "Professional Background"
     ],
     skills: [
         "Skills", "Technical Skills", "Core Skills", "Key Skills",
         "Relevant Skills", "Technical Expertise", "Technical Summary",
         "Technology Stack", "Tech Stack", "Skills Summary",
         "Areas of Expertise", "Competencies"
     ],
     softSkills: ["Soft Skills", "Interpersonal Skills", "Professional Skills", "Personal Skills"],
     other: [
         "Achievements", "Awards", "Publications", "Interests", "Hobbies",
         "Languages", "Languages Known", "Additional Information",
         "Personal Details", "Declaration", "References",
         "Volunteer Experience", "Leadership Experience",
         "Positions of Responsibility", "Extracurricular Activities",
         "Activities", "Objective", "Career Objective",
         "Professional Summary", "Profile Summary", "Summary"
     ]
 };

 const ALL_SECTION_NAMES = [
     ...new Set(Object.values(SECTION_GROUPS).flat())
 ];

 // A heading is a whole line or an explicit label, not a prefix of a project title.
 const headingMatch = (line, names) => {
     const plain = cleanBullet(line);
     if (names.some(name=>normalizeHeading(plain)===normalizeHeading(name))) return { inline:"" };
     const colon = plain.indexOf(":") >= 0 ? plain.indexOf(":") : plain.indexOf("：");
     if (colon >= 0 && names.some(name=>normalizeHeading(plain.slice(0,colon))===normalizeHeading(name))) {
         return { inline:plain.slice(colon+1).trim() };
     }
     return null;
 };
 const isSectionHeading = (line, names = ALL_SECTION_NAMES) => Boolean(headingMatch(line,names));
 const getSection = (text, sectionNames, nextSections = ALL_SECTION_NAMES) => {
     const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n").map(line=>line.trim());
     const collected = [];
     let inside = false;
     for (const line of lines) {
         const heading = headingMatch(line,sectionNames);
         if (heading) {
             inside=true;
             if (heading.inline) collected.push(heading.inline);
             continue;
         }
         if (inside && isSectionHeading(line,nextSections)) break;
         if (inside && line) collected.push(line);
     }
     return collected;
 };
 const extractSkills = (text, projectDetails) => {
     const explicit = getSection(text,SECTION_GROUPS.skills,
         ALL_SECTION_NAMES.filter(x=>!SECTION_GROUPS.skills.includes(x) && x!=="Languages"));
     const listed = explicit.flatMap(line=>{
         const cleaned=cleanBullet(line);
         if (looksLikeDescription(cleaned) && !skillCategory.test(cleaned)) return [];
         // Only trust short skill-list entries, not resume paragraphs.
         if (!skillCategory.test(cleaned) && !/[,;|•]/.test(cleaned) && cleaned.split(/\s+/).length>5) return [];
         return splitSkillList(cleaned);
     });
     const softSkills=unique([...getSection(text,SECTION_GROUPS.softSkills).flatMap(splitSkillList),...listed.filter(x=>knownSoft.test(x))]);
     const softSet=new Set(softSkills.map(s=>s.toLowerCase()));
     const skills=unique([...extractKnownSkills(text),...listed,...projectDetails.flatMap(p=>p.technologies)])
         .filter(s=>!knownSoft.test(s)&&!softSet.has(s.toLowerCase()));
     return {skills,softSkills};
 };

 // ---------------------------------------------
 // EXTRACT EDUCATION
 // ---------------------------------------------

 const extractEducation = (text) => {
     const source = String(text || "");
     const lines = source
         .split(/\r?\n/)
         .map((line) => line.trim())
         .filter(Boolean);

     const educationIndex = lines.findIndex((line) =>
         /^education\s*[:\-–—]*$/i.test(line)
     );

     const degreePattern =
         /\b(?:B\.?\s?E\.?|B\.?\s?Tech|Bachelor(?:'s)?|M\.?\s?E\.?|M\.?\s?Tech|Master(?:'s)?|Ph\.?\s?D\.?)\b/i;

     if (educationIndex !== -1) {
         for (
             let i = educationIndex + 1;
             i < Math.min(educationIndex + 10, lines.length);
             i++
         ) {
             if (degreePattern.test(lines[i])) return lines[i];

             if (isSectionHeading(lines[i], [
                 "Projects", "Project Experience", "Academic Projects",
                 "Personal Projects", "Key Projects", "Certifications",
                 "Experience", "Work Experience", "Technical Skills",
                 "Skills", "Achievements", "Awards"
             ])) {
                 break;
             }
         }
     }

     const degreeMatch = source.match(
         /(?:\bB\.?\s?E\.?\b|\bB\.?\s?Tech\b|\bBachelor(?:'s)?\b|\bM\.?\s?E\.?\b|\bM\.?\s?Tech\b|\bMaster(?:'s)?\b|\bPh\.?\s?D\.?\b)[^\r\n]*/i
     );

     return degreeMatch ? degreeMatch[0].trim() : "";
 };

 // ---------------------------------------------
 // PROJECT TITLE HELPERS
 // ---------------------------------------------

 const looksLikeDescription = (text) => {
     const line = String(text || "").trim();
     if (!line) return true;

     if (/^(?:i\s+|we\s+|my\s+role\b|responsible\s+for\b|responsibilities\b|develop(?:ed|ing)?\b|design(?:ed|ing)?\b|implement(?:ed|ing)?\b|build(?:ing|s)?\b|built\b|creat(?:ed|ing)?\b|assist(?:ed|ing)?\b|help(?:ed|ing)?\b|work(?:ed|ing)?\s+on\b|us(?:ed|ing)\b|integrat(?:ed|ing)\b|train(?:ed|ing)\b|deploy(?:ed|ing)\b|configur(?:ed|ing)\b|optimi[sz](?:ed|ing)\b|analys(?:ed|ing)\b|analyz(?:ed|ing)\b|manag(?:ed|ing)\b|maintain(?:ed|ing)\b|automat(?:ed|ing)\b|leverag(?:ed|ing)\b|appli(?:ed|ying)\b|contribut(?:ed|ing)\b|collaborat(?:ed|ing)\b|provid(?:ed|ing)\b|enabl(?:ed|ing)\b|achiev(?:ed|ing)\b|perform(?:ed|ing)\b|participat(?:ed|ing)\b|the\s+project\b|this\s+project\b|the\s+system\b|the\s+application\b|the\s+website\b|the\s+model\b|using\b|leveraging\b)/i.test(line)) {
         return true;
     }

     if (/^(?:tech stack|technologies|technology|tools|description|overview|features|responsibilities|role|duration|team size|project link|github|live demo|source code|url|urls|objective|outcomes|results)\s*:/i.test(line)) {
         return true;
     }

     if (/^(?:https?:\/\/|www\.)/i.test(line)) return true;
     if (/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(line)) return true;

     return false;
 };

 const cleanProjectTitle = (line) => {
     return cleanBullet(line)
         .replace(/^(?:project title|project name)\s*:\s*/i, "")
         .replace(/^\s*(?:project|title)\s*[-:]\s*/i, "")
         .replace(/\s*[|–—-]\s*(?:github|live demo|demo|source code)\s*$/i, "")
         .replace(/\s*\((?:github|live demo|source code)\)\s*$/i, "")
         .replace(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{4}\b/gi, "")
         .replace(/\b\d{4}\s*[-–—]\s*(?:\d{4}|Present|Current)\b/gi, "")
         .replace(/[\s|:;,–—-]+$/g, "")
         .replace(/^[\s|:;,–—-]+/g, "")
         .replace(/\s{2,}/g, " ")
         .trim();
 };

 const isLikelyProjectTitle = (line) => {
     const title = cleanProjectTitle(line);

     if (title.length < 4 || title.length > 100) return false;
     if (looksLikeDescription(title) || isSectionHeading(title)) return false;
     if (/^(?:url|urls|link|links|github|demo|website|description|overview|technologies|technology|tools|tech stack|skills|features|role|responsibilities|duration|team size|project|projects)\s*:?$/i.test(title)) return false;
     if (title.split(/\s+/).length > 12) return false;
     if (/[.!?]$/.test(title)) return false;

     return /^[A-Z0-9]/.test(title) ||
         /^project\s+(?:title|name)\s*:/i.test(line);
 };

 // ---------------------------------------------
 // EXTRACT PROJECTS
 // ---------------------------------------------

 const month = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
 const periodPattern = new RegExp(`(?:${month}\\.?\\s+)?(?:19|20)\\d{2}\\s*[-–—]\\s*(?:(?:${month}\\.?\\s+)?(?:19|20)\\d{2}|Present|Current|Now)\\b`, "i");
 const periodOnly = (line)=> {
     const match=line.match(periodPattern);
     return match && line.replace(match[0],"").trim().length===0;
 };
 const stackLabel = /^(?:tech(?:nology)? stack|technologies(?: used)?|technology|tools(?: used)?|frameworks|languages|built with|stack)\s*[:：]\s*/i;
 const extractStack = (line, hasProject) => {
     const labeled = stackLabel.test(line);
     const values=splitSkillList(line.replace(stackLabel,""));
     if (!values.length) return null;
     if (labeled) return values;
     const known=values.filter(v=>aliases.has(v.toLowerCase())).length;
     if (hasProject && known && known/values.length>=0.6 && (values.length>1 || known===1 && values.length===1)) return values;
     return null;
 };
 const extractProjectDetails = text => {
     const lines=getSection(text,SECTION_GROUPS.projects,ALL_SECTION_NAMES.filter(x=>!SECTION_GROUPS.projects.includes(x) && !["Tech Stack","Technology Stack","Languages"].includes(x)));
     const result=[], byTitle=new Map();
     let current=null;
     for (const raw of lines) {
         let line=cleanBullet(raw);
         if (!line) continue;
         if (periodOnly(line)) { if(current&&!current.period) current.period=line; continue; }
         const stack=extractStack(line,Boolean(current));
         if (stack) { if(current) current.technologies=unique([...current.technologies,...stack]); continue; }
         if (looksLikeDescription(line)) {
             if(current && !/^(?:https?:|www\.|(?:description|overview|features|responsibilities|role|duration|team size|project link|github|live demo|source code|urls?|objective|outcomes|results)\s*:)/i.test(line)) {
                 current.descriptions.push(line);
             }
             continue;
         }
         const period=line.match(periodPattern)?.[0] || "";
         const title=cleanProjectTitle(period ? line.replace(period,"") : line);
         if (!isLikelyProjectTitle(title)) {
             if (current && current.descriptions.length && /^[a-z]/.test(line)) {
                 current.descriptions[current.descriptions.length-1]+=" "+line;
             }
             continue;
         }
         // Wrapped prose and generic bullet sentences are not additional projects.
         const words=title.match(/[A-Za-z][\w'-]*/g) || [];
         const important=words.filter(w=>!/^(?:a|an|and|the|of|for|with|to|in|on|or|by|at)$/i.test(w));
         const titleCase=important.filter(w=>/^[A-Z]/.test(w)).length;
         if (!period && !/^project (?:title|name)\s*:/i.test(line) && important.length>2 && titleCase/important.length<0.5) continue;
         const key=title.toLowerCase().replace(/\s+/g," ");
         if (!byTitle.has(key)) { current={title,technologies:[],period,descriptions:[]}; byTitle.set(key,current);result.push(current); }
         else current=byTitle.get(key);
     }
     return result;
 };

 // ---------------------------------------------
 // EXTRACT CERTIFICATIONS
 // ---------------------------------------------

 const looksLikeCertificationDescription = (line) => {
     const value = normalizeHeading(cleanBullet(line));

     if (!value || isSectionHeading(value)) return true;

     if (/^(?:description|responsibilities|technologies|skills|duration|credential id|credential url|certificate url|verification url)\s*:/i.test(value)) {
         return true;
     }

     if (/^(?:completed|learned|learnt|studied|participated in|attended|trained in)\b/i.test(value)) {
         return true;
     }

     if (/^(?:https?:\/\/|www\.)/i.test(value)) return true;

     return value.length > 200;
 };

 const extractCertifications = (text) => {
     const lines = getSection(
         text,
         SECTION_GROUPS.certifications,
         ALL_SECTION_NAMES.filter(
             name => !SECTION_GROUPS.certifications.includes(name)
         )
     );

     const certifications = [];
     const seen = new Set();

     for (const rawLine of lines) {
         const cleaned = cleanBullet(rawLine)
             .replace(/^[|:;,\s]+/, "")
             .replace(/[|;,\s]+$/, "")
             .trim();

         if (cleaned.length < 3 || looksLikeCertificationDescription(cleaned)) {
             continue;
         }

         const key = cleaned.toLowerCase().replace(/\s+/g, " ");

         if (!seen.has(key)) {
             seen.add(key);
             certifications.push(cleaned);
         }
     }

     return certifications;
 };

 // ---------------------------------------------
 // ANALYZE RESUME
 // ---------------------------------------------

 const analyzeResume = (resumeText) => {
     if (!resumeText || !String(resumeText).trim()) {
         throw new Error("Resume text is empty");
     }

     const text = String(resumeText);

     const projectDetails = extractProjectDetails(text);
     const result = {
         ...extractSkills(text, projectDetails),
         projectDetails,
         experience: extractExperience(text),
         education: extractEducation(text),
         projects: projectDetails.map(project=>project.title),
         certifications: extractCertifications(text)
     };

     return result;
 };

 // ---------------------------------------------
 // EXPORT
 // ---------------------------------------------

 module.exports = {
     analyzeResume,
     ANALYSIS_VERSION: 2
 };
