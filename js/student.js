// Student workspace: live API backend (Neon via Vercel). Requires js/auth.js.
const ALLOWED_EXT = ["pdf"];   // assignments are PDF only
const MAX_MB = 8, MAX_PAGES = 20;   // same limits as the server (backend/auth.js)

const session = requirePageRole("student");
let me = null;
let allSubjects = [];
let mySubs = [];               // fetched once, refreshed after each upload
const topicCache = {};         // subject_id -> topics, so redrawing doesn't refetch
let selectedSubject = null;
let selectedTopic = null;
let selectedCustomTopic = null;
let stagedFiles = [];
let uploading = false;

// Notices about published and corrected marks (the same rows will later be emailed).
async function loadNotices(){
  const r = await api("/notifications");
  const list = (r && r.notifications) || [], box = $("notices");
  box.hidden = !list.length;
  box.innerHTML = list.map(n=>`<div class="line"><span>${esc(n.message)}</span><span class="line-actions">${
    n.submission_id ? `<a class="link" href="marked.html?id=${encodeURIComponent(n.submission_id)}" data-read="${esc(n.id)}">See it</a>` : ""}<button class="quiet" type="button" data-dismiss="${esc(n.id)}">Dismiss</button></span></div>`).join("")
    + (list.length > 1 ? `<button class="quiet" type="button" data-dismiss-all>Dismiss all</button>` : "");
}
$("notices").addEventListener("click", async e=>{
  const one = e.target.closest("[data-dismiss]"), all = e.target.closest("[data-dismiss-all]"), open = e.target.closest("[data-read]");
  if(open){ api("/notifications", { method:"POST", body: JSON.stringify({ ids:[open.dataset.read] }) }); return; }   // let the link navigate
  if(!one && !all) return;
  await api("/notifications", { method:"POST", body: JSON.stringify(all ? { all:true } : { ids:[one.dataset.dismiss] }) });
  loadNotices();
});

async function init(){
  if(!session) return;
  setupMenu();
  setupViews(["hand-in", "work"]);
  loadNotices();
  await load();
}

async function load(){
  const [meRes, subjRes, subsRes] = await Promise.all([api("/me"), api("/subjects"), api("/submissions")]);
  if(showLoadError([meRes, subjRes, subsRes], load)) return;
  me = meRes.user;
  $("handingAs").textContent = `as ${me.name}, ${me.roll_no}`;
  allSubjects = subjRes.subjects || [];
  mySubs = subsRes.submissions || [];
  renderMySubs(); renderAll();
}

async function refreshSubs(){
  const data = await api("/submissions");
  if(data && data.ok) mySubs = data.submissions || [];
  renderMySubs();
}

// ---- step 1: subject ----
function renderSubjects(){
  const g = $("subjectGrid"); g.innerHTML = "";
  if(!allSubjects.length){
    // No section yet: let the student join one with the code their teacher/admin gave them.
    g.innerHTML = `<form id="joinForm"><label for="joinCode">You have no subjects yet. Enter the join code from your teacher.</label>
      <input id="joinCode" autocomplete="off" required>
      <p class="form-msg" role="alert"></p>
      <button class="btn primary small">Join</button></form>`;
    $("joinForm").onsubmit = async e=>{
      e.preventDefault();
      const r = await api("/enroll", { method:"POST", body: JSON.stringify({ join_code: $("joinCode").value.trim() }) });
      if(problemIn(r)){ g.querySelector(".form-msg").textContent = problemIn(r); return; }
      const s = await api("/subjects");
      allSubjects = (s && s.subjects) || [];
      renderAll();
      if(!allSubjects.length) g.querySelector(".form-msg").textContent = "You've joined. Your teacher hasn't added any subjects yet.";
    };
    return;
  }
  if(!allSubjects.some(s=>s.id===selectedSubject)) selectedSubject = allSubjects[0].id;
  g.innerHTML = `<div class="chips">${allSubjects.map(s=>`<button type="button" data-id="${esc(s.id)}" aria-pressed="${s.id===selectedSubject}">${esc(s.name)}</button>`).join("")}</div>`;
  g.querySelectorAll("button").forEach(b=>{ b.onclick = ()=>{
    selectedSubject = b.dataset.id; selectedTopic = null; selectedCustomTopic = null;
    delete topicCache[selectedSubject];   // places may have changed
    $("uploadMsg").innerHTML = "";
    renderAll();
    $("subjectGrid").querySelector('[aria-pressed="true"]').focus();   // the buttons were redrawn
  }; });
}

// ---- step 2: topic ----
// Returns the topics, or null if they couldn't be loaded.
async function getTopics(subjectId){
  if(!topicCache[subjectId]){
    const data = await api(`/topics?subject_id=${encodeURIComponent(subjectId)}`);
    if(!data || !data.ok) return null;
    topicCache[subjectId] = data.topics || [];
  }
  return topicCache[subjectId];
}

const topicMeta = t => [`${t.total_marks} marks`, t.deadline ? `due ${niceDate(t.deadline)}` : ""].filter(Boolean).join(", ");
const topicText = t => `${t.overview ? `<p>${esc(t.overview)}</p>` : ""}${t.requirements ? `<p><b>Requirements:</b> ${esc(t.requirements)}</p>` : ""}`;
const placesLeft = t => Math.max(0, (t.capacity ?? 1) - (t.taken || 0));

// The topic being answered, in full.
function chosenTopic(t, meta){
  const d = document.createElement("div"); d.className = "chosen";
  d.innerHTML = `<h3>${esc(t.title)}</h3>${meta ? `<p class="item-meta">${esc(meta)}</p>` : ""}${topicText(t)}`;
  return d;
}
function quietButton(label, fn){
  const b = document.createElement("button"); b.type = "button"; b.className = "quiet"; b.textContent = label; b.onclick = fn; return b;
}
// A topic that can be opened, read and chosen.
function topicChoice(t, { side = "", label, choose }){
  const d = listItem("p:" + t.id, { title: esc(t.title), meta: esc(topicMeta(t)), side: esc(side),
    body: (topicText(t) || `<p class="muted">Your teacher hasn't added any details.</p>`) + (choose ? `<div class="bar"><button class="btn primary small" type="button">${esc(label)}</button></div>` : "") });
  if(choose) d.querySelector("button").onclick = choose;
  return d;
}

async function renderTopics(){
  const box = $("topicList"), sub = allSubjects.find(s=>s.id===selectedSubject);
  if(!sub){ box.innerHTML = `<p>Choose a subject first.</p>`; renderUploadInfo(); return; }
  const mode = sub.assignment_mode || "single";
  const topics = await getTopics(sub.id);
  if(sub.id !== selectedSubject) return;   // switched subject while loading
  box.innerHTML = "";
  if(!topics){
    box.innerHTML = `<div class="alert bad">Couldn't load the topics. <button class="linklike" type="button">Try again</button></div>`;
    box.querySelector("button").onclick = renderTopics;
    selectedTopic = null; renderUploadInfo(); return;
  }
  if(mode === "multiple") renderPicks(box, sub, topics);
  else if(mode === "custom") renderProposals(box, topics);
  else renderAssigned(box, topics);
  if(!topics.length && mode !== "custom") box.innerHTML = `<p>Your teacher hasn't added a topic yet.</p>`;
  renderUploadInfo();
}

// Subjects where everyone does every topic. A single topic is opened straight away; with more, the student
// chooses which one the upload is for. Topics without work yet come first.
function renderAssigned(box, topics){
  const handedIn = t => mySubs.some(x=>x.topic_type !== "custom" && x.topic_id === t.id);
  const t = topics.length === 1 ? topics[0] : topics.find(x=>x.id===selectedTopic);
  selectedTopic = t ? t.id : null;
  if(t){
    box.appendChild(chosenTopic(t, topicMeta(t) + (handedIn(t) ? ", handed in" : "")));
    if(topics.length > 1) box.appendChild(quietButton("Show all topics", ()=>openTopic(null)));
    return;
  }
  if(!topics.length) return;
  box.insertAdjacentHTML("beforeend", `<p>Do all of these. Open one to read it and hand in your work.</p>`);
  [...topics].sort((a, b)=>handedIn(a) - handedIn(b)).forEach(x=>box.appendChild(topicChoice(x, {
    side: handedIn(x) ? "Handed in" : "", label: handedIn(x) ? "Hand in again" : "Hand in work for this",
    choose: ()=>openTopic(x.id) })));
}
function openTopic(id){
  selectedTopic = id; $("uploadMsg").innerHTML = "";   // the last message was about another topic
  renderTopics();
}

// 'Choose a topic' subjects: first come, first served. The pick is held on the server; uploads go to it.
function renderPicks(box, sub, topics){
  const mine = topics.find(t=>t.mine), locked = mySubs.some(x=>x.subject_id===sub.id);
  selectedTopic = mine ? mine.id : null;
  const others = topics.filter(t=>!t.mine).sort((a, b)=>(placesLeft(b) > 0) - (placesLeft(a) > 0));   // free ones first
  const rows = others.map(t=>{
    const left = placesLeft(t);
    return topicChoice(t, {
      side: !left ? "Taken" : (t.capacity ?? 1) === 1 ? "Free" : `${left} ${left === 1 ? "place" : "places"} left`,
      label: mine ? "Switch to this topic" : "Take this topic",
      choose: left && !locked ? ()=>pickTopic(sub, t, mine ? `Switch from "${mine.title}" to "${t.title}"? "${mine.title}" becomes free for others.` : null) : null,
    });
  });
  if(!mine){
    if(topics.length) box.insertAdjacentHTML("beforeend", locked ? `<p>You've already handed in work for this subject.</p>` : `<p>First come, first served. Open a topic to read it, then take it.</p>`);
    box.append(...rows); return;
  }
  box.appendChild(chosenTopic(mine, topicMeta(mine)));
  if(locked){ box.insertAdjacentHTML("beforeend", `<p class="small">This is fixed now that you've handed in work.</p>`); return; }
  if(rows.length){
    const f = document.createElement("details"); f.className = "fold";
    f.innerHTML = `<summary>Switch to another topic</summary>`; f.append(...rows); box.appendChild(f);
  }
  box.appendChild(quietButton("Give up this topic", ()=>pickTopic(sub, null, `Give up "${mine.title}"? Someone else may take it.`)));
}

async function pickTopic(sub, t, question){
  if(question && !confirm(question)) return;
  const r = await api("/topic_claims", { method:"POST", body: JSON.stringify(t ? { topic_id: t.id } : { action:"release", subject_id: sub.id }) });
  delete topicCache[sub.id];   // places changed: fetch the latest
  await renderTopics();
  if(problemIn(r)) $("topicList").insertAdjacentHTML("afterbegin", `<div class="alert bad" role="alert">${esc(problemIn(r))}</div>`);
}

// Subjects where students may propose their own topic.
function renderProposals(box, topics){
  const t = selectedCustomTopic || topics.find(x=>x.id===selectedTopic);
  if(t){
    box.appendChild(chosenTopic(selectedCustomTopic ? { title:t.title, overview:t.summary } : t, selectedCustomTopic ? "Your own topic" : topicMeta(t)));
    box.appendChild(quietButton("Choose something else", ()=>{ selectedTopic = null; selectedCustomTopic = null; renderTopics(); }));
    return;
  }
  topics.forEach(x=>box.appendChild(topicChoice(x, { label:"Choose this topic", choose:()=>{ selectedTopic = x.id; renderTopics(); } })));
  const b = document.createElement("button"); b.type = "button"; b.className = "btn small own-topic"; b.textContent = "Propose your own topic";
  b.onclick = ()=>{ $("customTopicTitle").value = ""; $("customTopicSummary").value = ""; openDialog("customDialog"); };
  box.appendChild(b);
}
dialogForm("customDialog", async ()=>{
  const title = $("customTopicTitle").value.trim(), summary = $("customTopicSummary").value.trim();
  const r = await api("/custom_topics", { method:"POST", body: JSON.stringify({ subject_id: selectedSubject, title, summary }) });
  if(r && r.ok){ selectedCustomTopic = { id: r.id, title, summary }; selectedTopic = null; renderTopics(); }
  return problemIn(r);
});

// ---- step 3: upload ----
function currentTarget(){
  if(selectedCustomTopic) return { id: selectedCustomTopic.id, type: "custom" };
  return { id: selectedTopic, type: "teacher" };
}

function renderUploadInfo(){
  const ready = !!currentTarget().id;
  $("uploadTopicInfo").textContent = ready ? "" : "Choose a topic first.";
  $("uploadTopicInfo").hidden = ready;
  $("uploadBox").hidden = !ready;
  $("uploadBar").hidden = !stagedFiles.length;
  $("uploadBtn").disabled = uploading || !ready || !stagedFiles.length;
}

// Pages in a PDF, or null if it can't be opened (damaged or password-protected).
async function pdfPageCount(file){
  try{
    pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    return (await pdfjsLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise).numPages;
  }catch(e){ return null; }
}

async function stageFiles(fileList){
  $("uploadMsg").innerHTML = "";
  const reject = msg => { $("uploadMsg").innerHTML += `<div class="alert bad">${msg}</div>`; };
  for(const f of [...fileList]){
    const ext = f.name.includes(".") ? f.name.split(".").pop().toLowerCase() : "";
    if(!ALLOWED_EXT.includes(ext)){ reject(`${esc(f.name)} isn't a PDF. Save or export it as a PDF and upload that.`); continue; }
    if(f.size/1024/1024 > MAX_MB){
      reject(`${esc(f.name)} is ${(f.size/1048576).toFixed(1)} MB; the limit is ${MAX_MB} MB. Save it again with a smaller file size (in Word: File, Save as PDF, "Minimum size"), or scan at a lower resolution (150–200 dpi is plenty).`); continue;
    }
    if(window.pdfjsLib){
      const pages = await pdfPageCount(f);
      if(pages == null){ reject(`${esc(f.name)} couldn't be opened. It may be damaged or password-protected; export it as a PDF again.`); continue; }
      if(pages > MAX_PAGES){ reject(`${esc(f.name)} has ${pages} pages; assignments can be up to ${MAX_PAGES}.`); continue; }
    }
    stagedFiles.push({ file:f, name:f.name, type:ext, sizeKB:Math.round(f.size/1024) });
  }
  $("fileInput").value = "";
  renderFileList(); renderUploadInfo();
}

function renderFileList(){
  $("fileList").innerHTML = stagedFiles.map((f,i)=>
    `<div class="line"><span>${esc(f.name)} <span class="item-meta">${f.sizeKB} KB</span></span><button class="quiet" type="button" data-i="${i}" aria-label="Remove ${esc(f.name)}">Remove</button></div>`).join("");
  $("fileList").querySelectorAll("button").forEach(b=>{ b.onclick = ()=>{ if(uploading) return; stagedFiles.splice(+b.dataset.i,1); renderFileList(); renderUploadInfo(); }; });
}

async function doUpload(){
  const target = currentTarget();
  if(!target.id || !stagedFiles.length || uploading) return;
  if(!window.blobUpload){ $("uploadMsg").innerHTML = `<div class="alert bad">Uploader is still loading, try again in a moment.</div>`; return; }
  uploading = true; renderUploadInfo();
  $("uploadMsg").innerHTML = `<div class="alert">Uploading…</div>`;
  const folder = `submissions/${encodeURIComponent(me.reg_no)}/`;
  let done = 0;
  try{
    for(const f of [...stagedFiles]){
      let b;
      try{
        b = await window.blobUpload(folder + f.name, f.file, {
          access: "private",
          handleUploadUrl: API_BASE + "/upload",
          headers: { Authorization: "Bearer " + session.token },
          contentType: "application/pdf",
        });
      }catch(err){
        $("uploadMsg").innerHTML = `<div class="alert bad">Could not upload ${esc(f.name)}: ${esc((err && err.message) || err)}</div>`;
        return;
      }
      const res = await api("/submissions", {
        method:"POST",
        body: JSON.stringify({ subject_id: selectedSubject, topic_id: target.id, topic_type: target.type,
          file_name: f.name, file_type: f.type, size_kb: f.sizeKB, file_url: b.url })
      });
      if(!res || !res.ok){
        $("uploadMsg").innerHTML = `<div class="alert bad">Could not save ${esc(f.name)}: ${esc((res && res.error) || "unknown error")}</div>`;
        return;
      }
      stagedFiles.splice(stagedFiles.indexOf(f), 1);
      done++;
    }
    $("uploadMsg").innerHTML = `<div class="alert ok">Handed in. <a class="link" href="#work">See your work</a></div>`;
  } finally {
    uploading = false;
    renderFileList(); renderUploadInfo();
    if(done) refreshSubs().then(renderTopics);   // a pick locks once work is uploaded
  }
}

// ---- your work: everything handed in, with its mark once published ----
function renderMySubs(){
  const box = $("mySubs");
  if(!mySubs.length){ box.innerHTML = `<p class="muted">Nothing handed in yet. <a class="link" href="#hand-in">Hand in your first assignment</a></p>`; return; }
  box.innerHTML = mySubs.map(s=>{
    const marked = s.published && s.teacher_marks != null, fixed = Array.isArray(s.corrections) && s.corrections.length;
    return `<div class="line work">
      <span class="item-main"><span class="item-title">${esc(s.topic_title || s.file_name)}${s.late ? ` <span class="tag late">late</span>` : ""}</span>
        <span class="item-meta">${esc([s.subject_name, niceDate(s.submitted_at)].filter(Boolean).join(", "))}</span></span>
      <span class="work-mark">${marked
        ? `<span class="mark">${esc(s.teacher_marks)}</span><span class="item-meta">${s.total_marks != null ? ` / ${esc(s.total_marks)}` : ""}${fixed ? ", corrected" : ""}</span>`
        : `<span class="item-meta">Waiting for your teacher</span>`}</span>
      <span class="line-actions">${marked ? `<a class="link" href="marked.html?id=${encodeURIComponent(s.id)}">See marked work</a>` : ""}${
        s.file_url ? `<button class="quiet" type="button" data-dl="${esc(s.id)}" aria-label="Download ${esc(s.file_name)}">Download</button>` : ""}</span></div>`;
  }).join("");
  box.querySelectorAll("[data-dl]").forEach(b=>{ b.onclick = ()=>downloadSubmission(mySubs.find(s=>s.id===b.dataset.dl)); });
}

function renderAll(){ renderSubjects(); renderTopics(); renderFileList(); renderUploadInfo(); }

$("fileInput").addEventListener("change", e=>stageFiles(e.target.files));
const dz = $("dropZone");
dz.onclick = ()=>$("fileInput").click();
["dragover","dragenter"].forEach(ev=>dz.addEventListener(ev,e=>{e.preventDefault();dz.classList.add("dragover");}));
["dragleave","drop"].forEach(ev=>dz.addEventListener(ev,e=>{e.preventDefault();dz.classList.remove("dragover");}));
dz.addEventListener("drop", e=>stageFiles(e.dataTransfer.files));
$("uploadBtn").onclick = doUpload;

init();
