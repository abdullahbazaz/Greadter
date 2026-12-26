// Teacher workspace: live API backend (Neon via Vercel). Requires js/auth.js.
const session = requirePageRole("teacher");
let checked = new Set();
let allSubjects = [], allTopics = [], allSubmissions = [], mySections = [];
let scopeRestored = false;

async function init(){
  if(!session) return;
  setupMenu();
  setupViews(["submissions", "topics"]);
  const me = await api("/me");
  if(!me || !me.ok){ clearSession(); location.replace(LOGIN_PAGE.teacher); return; }
  setFlagThresholds(me.user.flag_settings);
  await loadData();
}

// One parallel round-trip for everything; filters and search then run client-side.
async function loadData(){
  const [s, t, subs, sec] = await Promise.all([api("/subjects"), api("/topics"), api("/submissions_admin"), api("/sections")]);
  if(showLoadError([s, t, subs, sec], loadData)) return;
  allSubjects = s.subjects || [];
  const subjectIds = new Set(allSubjects.map(x=>x.id));
  allTopics = (t.topics || []).filter(x=>subjectIds.has(x.subject_id));
  mySections = sec.sections || [];
  allSubmissions = subs.submissions || [];
  const saved = scopeRestored ? null : loadScope();
  scopeRestored = true;
  fillScope(saved);
  renderAll();
}

function renderAll(){ renderSubjects(); renderSubs(); renderThresholds(); }

// Two levels of scope: a class (one of the teacher's sections, i.e. a semester) and a subject in it.
const subjectById = id => allSubjects.find(x=>x.id===id);
function subjectInScope(sub){
  if(!sub) return false;
  const fs = $("fSub").value, fc = $("fSec").value;
  if(fs) return sub.id === fs;
  return !fc || sub.section_id === fc;
}
// Works for submissions and topics (anything with subject_id) and for subjects themselves.
const inScope = x => subjectInScope(x.subject_id !== undefined ? subjectById(x.subject_id) : x);
const classOf = x => mySections.find(sec=>sec.id === (subjectById(x.subject_id) || x).section_id);

// Classes grouped by the semester they're in now; finished ones go last as "Past classes".
function fillClassSelect(sel, placeholder){
  const cur = sel.value;
  sel.innerHTML = placeholder ? `<option value="">${esc(placeholder)}</option>` : "";
  const groups = new Map();
  [...mySections].sort((a, b)=>(semesterOf(a.batch_year) ?? 99) - (semesterOf(b.batch_year) ?? 99) || sectionLabel(a).localeCompare(sectionLabel(b)))
    .forEach(sec=>{
      const sem = semesterOf(sec.batch_year);
      const g = sem == null ? "No admission year set" : sem > SEMESTERS ? "Past classes" : sem < 1 ? "Not started yet" : `Semester ${sem}`;
      if(!groups.has(g)) groups.set(g, []);
      groups.get(g).push(sec);
    });
  groups.forEach((list, g)=>{
    const og = document.createElement("optgroup"); og.label = g;
    list.forEach(sec=>{ const o = document.createElement("option"); o.value = sec.id; o.textContent = sectionLabel(sec); og.appendChild(o); });
    sel.appendChild(og);
  });
  if([...sel.options].some(o=>o.value===cur)) sel.value = cur;
}

// Remember the last class/subject on this device, so the dashboard opens where the teacher left it.
const SCOPE_KEY = "greadter_teacher_scope";
function saveScope(){ try{ localStorage.setItem(SCOPE_KEY, JSON.stringify({ sec:$("fSec").value, sub:$("fSub").value })); }catch(e){} }
function loadScope(){ try{ return JSON.parse(localStorage.getItem(SCOPE_KEY) || "{}") || {}; }catch(e){ return {}; } }

function fillSelect(sel, items, {placeholder, label=x=>x.name}={}){
  const cur = sel.value;
  sel.innerHTML = placeholder ? `<option value="">${esc(placeholder)}</option>` : "";
  items.forEach(x=>{ const o=document.createElement("option"); o.value=x.id; o.textContent=label(x); sel.appendChild(o); });
  if([...sel.options].some(o=>o.value===cur)) sel.value = cur;
}

// The class picker is hidden when there's only one class; the topic picker appears once a subject is chosen.
function fillScope(saved){
  fillClassSelect($("fSec"), "All classes");
  if(saved && mySections.some(x=>x.id===saved.sec)) $("fSec").value = saved.sec;
  $("fSec").hidden = mySections.length < 2;
  const fc = $("fSec").value;
  const list = allSubjects.filter(s=>!fc || s.section_id===fc);
  fillSelect($("fSub"), list, { placeholder:"All subjects", label:s=>fc || mySections.length < 2 ? s.name : `${s.name} (${sectionLabel(classOf(s))})` });
  if(saved && list.some(x=>x.id===saved.sub)) $("fSub").value = saved.sub;
  const topics = allTopics.filter(t=>t.subject_id===$("fSub").value);
  fillSelect($("fTopic"), topics, { placeholder:"All topics", label:t=>t.title });
  $("fTopic").hidden = topics.length < 2;
}
function scopeChanged(){ fillScope(); saveScope(); renderAll(); }
$("fSec").addEventListener("change", scopeChanged);
$("fSub").addEventListener("change", scopeChanged);
$("fTopic").addEventListener("change", renderSubs);
$("fSearch").addEventListener("input", renderSubs);

// ---- submissions: one list, filtered by where each piece of work is ----
const isFlagged = s => { const f = reviewFlags(s); return f.aiFlag || f.simFlag; };
const STATES = [
  ["review", "To review", s=>!s.published && !s.verified_at],
  ["flagged", "Flagged", s=>!s.published && isFlagged(s)],
  ["publish", "To publish", s=>!s.published && !!s.verified_at],
  ["published", "Published", s=>!!s.published],
  ["all", "All", ()=>true],
];
// Kept for this tab only, so coming back from a review returns to the same list.
const STATE_KEY = "greadter_teacher_list";
let listState = "review";
try{ const v = sessionStorage.getItem(STATE_KEY); if(STATES.some(x=>x[0]===v)) listState = v; }catch(e){}

const reviewLink = s => `review.html?id=${encodeURIComponent(s.id)}`;
const scopedSubs = () => allSubmissions.filter(s=>inScope(s) && (!$("fTopic").value || s.topic_id===$("fTopic").value));

function visibleSubs(){
  const q = $("fSearch").value.trim().toLowerCase(), match = STATES.find(x=>x[0]===listState)[2];
  return scopedSubs().filter(s=>match(s) && (!q || [s.student_name, s.roll_no, s.reg_no].join(" ").toLowerCase().includes(q)))
    // Most urgent first: failed checks, then ready to review (flagged ones on top), then the rest; newest first.
    .sort((x, y)=>reviewState(x).rank - reviewState(y).rank || isFlagged(y) - isFlagged(x) || String(y.submitted_at).localeCompare(String(x.submitted_at)));
}

function emptyText(){
  if(!mySections.length) return "No classes are assigned to you yet. Ask an admin to assign them.";
  if($("fSearch").value.trim()) return "No student here matches that search.";
  if(!allSubmissions.length) return "No submissions yet. They appear here when students upload work.";
  return { review:"You're up to date. Nothing to review.", flagged:"Nothing is flagged.", publish:"No marks are waiting. Verify a mark on its review page and it appears here.",
    published:"No marks published yet.", all:"No submissions here yet." }[listState];
}

// The mark (red pen is yours; the AI's suggestion stays plain) or why there isn't one yet.
function resultCell(s){
  const st = reviewState(s), r = s.ai_review || {}, outOf = s.total_marks != null ? ` / ${esc(s.total_marks)}` : "";
  let h;
  if(s.teacher_marks != null && (s.published || s.verified_at))
    h = `<span class="mark">${esc(s.teacher_marks)}</span><span class="item-meta">${outOf}${s.published ? (st.label === "Published" ? "" : ", corrected") : listState === "publish" ? "" : ", not published"}</span>`;
  else if(st.key === "ready" && r.suggested_marks != null) h = `AI suggests <b>${esc(r.suggested_marks)}</b><span class="item-meta">${outOf}</span>`;
  else h = `<span class="${st.key === "failed" ? "problem" : "item-meta"}">${esc(st.label)}</span>`;
  const flags = flagTags(s);
  return h + (flags ? `<span class="flags">${flags}</span>` : "");
}

function renderSubs(){
  const scoped = scopedSubs(), rows = visibleSubs();
  // Only what's on screen can be selected, so an action never touches hidden work.
  const shown = new Set(rows.map(s=>s.id));
  checked = new Set([...checked].filter(id=>shown.has(id)));

  $("stateChips").innerHTML = STATES.map(([key, label, match])=>
    `<button type="button" data-state="${key}" aria-pressed="${key===listState}">${label} <span class="num">${scoped.filter(match).length}</span></button>`).join("");

  const showClass = !$("fSec").value && mySections.length > 1;
  const list = $("submissionList");
  list.innerHTML = rows.map(s=>`<li class="sub">
      <input type="checkbox" data-id="${esc(s.id)}" ${checked.has(s.id)?"checked":""} aria-label="Select ${esc(s.student_name)}">
      <div class="sub-who"><span class="item-title">${esc(s.student_name)}</span><span class="item-meta">${esc(s.roll_no)}</span></div>
      <div class="sub-what">${esc(s.topic_title||"")}<span class="item-meta">${esc([s.subject_name, showClass ? sectionLabel(classOf(s)) : ""].filter(Boolean).join(", "))}</span></div>
      <div class="sub-result">${resultCell(s)}</div>
      <div class="sub-act"><a class="link" href="${reviewLink(s)}" aria-label="${s.verified_at||s.published?"Open":"Review"} ${esc(s.student_name)}, ${esc(s.topic_title||"")}">${s.verified_at||s.published?"Open":"Review"}</a>${
        s.verified_at && !s.published ? `<button class="btn small ok" type="button" data-pub="${esc(s.id)}">Publish</button>` : ""}</div></li>`).join("")
    || `<li class="muted">${esc(emptyText())}</li>`;
  list.querySelectorAll("[data-id]").forEach(c=>{ c.onchange = ()=>{ c.checked ? checked.add(c.dataset.id) : checked.delete(c.dataset.id); renderBar(rows); }; });
  list.querySelectorAll("[data-pub]").forEach(b=>{ b.onclick = ()=>publishOne(b.dataset.pub); });
  renderBar(rows);
  $("flagTools").hidden = listState !== "flagged";
  if(listState === "flagged") renderSim();
}

// Actions appear only when they apply: with a selection, the bulk actions; without one, the list's own action.
function renderBar(rows){
  const n = checked.size, chosen = rows.filter(s=>checked.has(s.id));
  $("listBar").hidden = !rows.length;
  $("selAll").checked = n > 0 && n === rows.length;
  $("selAll").indeterminate = n > 0 && n < rows.length;
  $("selCount").textContent = n ? `${n} selected` : "Select all";
  $("bulkAi").hidden = !chosen.some(canRunAi);
  $("bulkDl").hidden = !n;
  $("pubAll").hidden = !!n || listState !== "publish" || !rows.length;
  $("pubAll").textContent = `Publish all ${rows.length}`;
  $("csvBtn").hidden = !!n || !["published", "all"].includes(listState);
}
$("stateChips").addEventListener("click", e=>{
  const b = e.target.closest("[data-state]"); if(!b) return;
  listState = b.dataset.state;
  try{ sessionStorage.setItem(STATE_KEY, listState); }catch(err){}
  checked.clear(); $("bulkMsg").innerHTML = "";
  renderSubs();
  $("stateChips").querySelector(`[data-state="${listState}"]`).focus();   // the buttons were redrawn
});
$("selAll").onchange = e=>{ checked = new Set(e.target.checked ? visibleSubs().map(s=>s.id) : []); renderSubs(); };
$("bulkDl").onclick = async ()=>{ for(const s of allSubmissions.filter(s=>checked.has(s.id))) await downloadSubmission(s); };

// ---- matching pairs (shown with the flagged work) ----
function renderSim(){
  const byId = Object.fromEntries(allSubmissions.map(s=>[s.id, s]));
  const pairs = new Map();
  scopedSubs().forEach(s=>((s.ai_review && s.ai_review.similarity) || []).forEach(m=>{
    const o = byId[m.submission_id], pct = Math.round(+m.pct || 0);
    if(!o || pct < FLAGS.similarity) return;
    const key = [s.id, o.id].sort().join("|");
    if(!pairs.has(key) || pairs.get(key).pct < pct) pairs.set(key, { a:s, b:o, pct });
  }));
  const list = [...pairs.values()].sort((x, y)=>y.pct - x.pct);
  const who = s => `<a class="link" href="${reviewLink(s)}">${esc(s.student_name)}</a>`;
  $("simPairs").innerHTML = list.length ? `<h2>Similar work</h2>` + list.map(p=>
    `<div class="line"><span>${who(p.a)} and ${who(p.b)} <span class="item-meta">${esc(p.a.topic_title||"")}</span></span><b>${p.pct}% the same</b></div>`).join("") : "";
}

// ---- flag thresholds (per teacher) ----
// Moving a slider previews the result live. Nothing is saved until "Save".
const TH = [["ai_text", "thAi", "thAiN", "thAiCount", "AI-like"], ["similarity", "thSim", "thSimN", "thSimCount", "similar"]];
function renderThresholds(){
  TH.forEach(([k, range, num]) => { $(range).value = FLAGS[k]; $(num).value = FLAGS[k]; });
  updateThresholdCounts();
}
function updateThresholdCounts(){
  const scored = { ai_text: 0, similarity: 0 }, flagged = { ai_text: 0, similarity: 0 };
  allSubmissions.forEach(s=>{
    const f = reviewFlags(s);
    if(f.ai != null){ scored.ai_text++; if(f.aiFlag) flagged.ai_text++; }
    if(f.sim != null){ scored.similarity++; if(f.simFlag) flagged.similarity++; }
  });
  TH.forEach(([k, , , count, word])=>{
    $(count).textContent = scored[k]
      ? `${flagged[k]} of ${scored[k]} checked ${scored[k]===1?"submission is":"submissions are"} flagged as ${word} at this level.`
      : "No AI-checked submissions yet.";
  });
}
function previewThreshold(k, v){
  const n = Math.round(Number(v));
  if(!Number.isInteger(n) || n < 1 || n > 100) return;
  FLAGS[k] = n;
  TH.filter(t=>t[0]===k).forEach(([, range, num])=>{ $(range).value = n; $(num).value = n; });
  updateThresholdCounts(); renderSubs();
}
TH.forEach(([k, range, num])=>{
  $(range).addEventListener("input", e=>previewThreshold(k, e.target.value));
  $(num).addEventListener("change", e=>previewThreshold(k, e.target.value));
});
$("thReset").onclick = ()=>{ previewThreshold("ai_text", FLAG_DEFAULTS.ai_text); previewThreshold("similarity", FLAG_DEFAULTS.similarity); $("thMsg").innerHTML = `<div class="alert">Back to the defaults. Save to keep them.</div>`; };
$("thSave").onclick = async ()=>{
  const r = await api("/settings", { method:"POST", body: JSON.stringify({ ai_text: FLAGS.ai_text, similarity: FLAGS.similarity }) });
  if(!r) return;
  $("thMsg").innerHTML = r.ok
    ? `<div class="alert ok">Saved. Work is flagged at ${FLAGS.ai_text}% AI-like and ${FLAGS.similarity}% similar, on any device you use.</div>`
    : `<div class="alert bad">${esc(r.error || "Couldn't save. Try again.")}</div>`;
};

// ---- bulk AI check: two at a time, each its own request so none hits the time limit ----
$("bulkAi").onclick = async ()=>{
  const chosen = allSubmissions.filter(s=>checked.has(s.id));
  const runnable = chosen.filter(canRunAi);
  const skipped = chosen.length - runnable.length;
  if(!chosen.length){ alert("Select the submissions to check first."); return; }
  if(!runnable.length){ alert("None of the selected submissions can be checked: they're published, already being checked, or not PDFs."); return; }
  const redo = runnable.filter(s=>s.ai_review && s.ai_review.status === "done").length;
  if(!confirm(`Run the AI check on ${runnable.length} ${runnable.length===1?"submission":"submissions"}?${redo?` ${redo} already checked will be checked again (their AI issues are replaced; issues you added stay).`:""}${skipped?` ${skipped} can't be checked and will be skipped.`:""}`)) return;
  const btn = $("bulkAi"), msg = $("bulkMsg");
  btn.disabled = true;
  let done = 0, failed = 0; const errors = [];
  const show = ()=>{ msg.innerHTML = `<div class="alert">Checking ${done + failed} of ${runnable.length}… Keep this page open.</div>`; };
  show();
  const queue = [...runnable];
  let stopped = "";
  async function worker(){
    while(queue.length){
      const s = queue.shift();
      let text = "";
      try{
        const res = await fetch(`${API_BASE}/download?id=${encodeURIComponent(s.id)}`, { headers: authHeaders() });
        if(res.ok) text = await extractPdfText(await res.arrayBuffer());
      }catch(e){ text = ""; }
      let r = await api("/ai_check", { method:"POST", body: JSON.stringify({ id: s.id, text }) });
      for(let tries = 0; r && r.limit === "busy" && tries < 3 && !stopped; tries++){
        msg.innerHTML = `<div class="alert">Many checks are running at once; waiting a moment before continuing…</div>`;
        await new Promise(ok=>setTimeout(ok, 20000));
        r = await api("/ai_check", { method:"POST", body: JSON.stringify({ id: s.id, text }) });
      }
      if(r && r.ok) done++;
      else {
        failed++; errors.push(`${s.student_name}: ${(r && r.error) || "failed"}`);
        // Out of budget or over the personal limit: the rest would fail too, so stop here.
        if(r && (r.limit === "budget" || r.limit === "teacher")){ stopped = r.error; queue.length = 0; }
      }
      show();
    }
  }
  await Promise.all([worker(), worker()]);
  btn.disabled = false;
  if(stopped){ msg.innerHTML = `<div class="alert bad">Stopped after ${done} of ${runnable.length}: ${esc(stopped)}</div>`; btn.disabled = false; await loadData(); return; }
  msg.innerHTML = `<div class="alert ${failed ? "bad" : "ok"}">Checked ${done} of ${runnable.length}.${failed ? ` ${failed} failed: ${esc(errors.slice(0, 3).join("; "))}${errors.length > 3 ? "…" : ""}` : " Open each one to review the issues."}</div>`;
  await loadData();
};

// ---- publish + csv ----
const AFTER_PUBLISH = "After that, any change has to be a correction with a reason.";
async function publishOne(id){
  const s = allSubmissions.find(x=>x.id===id);
  if(!confirm(`Publish ${s.teacher_marks} to ${s.student_name}? They'll get a notice. ${AFTER_PUBLISH}`)) return;
  const r = await api("/submissions_admin", { method:"POST", body: JSON.stringify({ id, published: true }) });
  if(problemIn(r)) alert(problemIn(r));
  await loadData();
  if(r && r.ok) $("bulkMsg").innerHTML = `<div class="alert ok">Published ${esc(s.teacher_marks)} to ${esc(s.student_name)}.</div>`;
}
$("pubAll").onclick = async ()=>{
  const ids = visibleSubs().map(s=>s.id);   // the "To publish" list as shown: verified and not published
  if(!confirm(`Publish ${ids.length} ${ids.length===1?"mark":"marks"}? Students will see their marks, comments and marked PDFs. ${AFTER_PUBLISH}`)) return;
  const r = await api("/submissions_admin", { method:"POST", body: JSON.stringify({ ids, published: true }) });
  await loadData();
  if(!r) return;
  $("bulkMsg").innerHTML = r.ok
    ? `<div class="alert ok">Published ${r.updated} ${r.updated===1?"mark":"marks"}.${r.skipped?` ${r.skipped} not verified, so not published.`:""}</div>`
    : `<div class="alert bad">${esc(r.error)}</div>`;
};
$("csvBtn").onclick = ()=>{
  const sid = $("fSub").value;
  if(!sid){ $("bulkMsg").innerHTML = `<div class="alert">Choose one subject above, then download its marks.</div>`; $("fSub").focus(); return; }
  downloadAuthed(`/csv?subject_id=${encodeURIComponent(sid)}`, `subject_${sid}_marks.csv`);
};

// ---- subjects, with their topics inside ----
const MODE_TEXT = { single:"Everyone does every topic", multiple:"Students pick a topic", custom:"Students can propose a topic" };
const isPicked = sub => !!sub && sub.assignment_mode === "multiple";
const classOrder = s => semesterOf((classOf(s)||{}).batch_year) ?? 99;

function renderSubjects(){
  const box = $("subjectList"); box.innerHTML = "";
  $("newSubject").disabled = !mySections.length;
  const list = allSubjects.filter(subjectInScope).sort((a, b)=>classOrder(a) - classOrder(b)
    || sectionLabel(classOf(a)).localeCompare(sectionLabel(classOf(b))) || a.name.localeCompare(b.name));
  if(!list.length){
    box.innerHTML = `<p class="muted">${mySections.length ? "No subjects yet. Add one, then add its topics." : "No classes are assigned to you yet. Ask an admin to assign them."}</p>`;
    return;
  }
  list.forEach(sub=>{
    const head = document.createElement("div"); head.className = "group-head";
    head.innerHTML = `<h2>${esc(sub.name)} <span class="item-meta under">${esc([sectionLabel(classOf(sub)), MODE_TEXT[sub.assignment_mode || "single"]].filter(Boolean).join(". "))}</span></h2>
      <span class="line-actions"><button class="btn small" type="button" data-add aria-label="Add topic to ${esc(sub.name)}">Add topic</button><button class="quiet" type="button" data-edit aria-label="Edit ${esc(sub.name)}">Edit</button></span>`;
    head.querySelector("[data-add]").onclick = ()=>editTopic(sub, null);
    head.querySelector("[data-edit]").onclick = ()=>editSubject(sub);
    box.appendChild(head);
    const topics = allTopics.filter(t=>t.subject_id===sub.id);
    topics.forEach(t=>box.appendChild(topicItem(t, sub)));
    if(!topics.length) box.insertAdjacentHTML("beforeend", `<p class="muted">No topics yet.</p>`);
  });
}

function topicItem(t, sub){
  const picked = isPicked(sub), claims = Array.isArray(t.claims) ? t.claims : [], cap = t.capacity ?? 1;
  const d = listItem("p:" + t.id, {
    title: esc(t.title),
    meta: esc([`${t.total_marks} marks`, t.deadline ? `due ${niceDate(t.deadline)}` : "", t.requirements ? "" : "no requirements yet"].filter(Boolean).join(", ")),
    side: picked ? `${claims.length} of ${cap} taken` : "",
    body: `${t.overview ? `<p>${esc(t.overview)}</p>` : ""}
      <p>${t.requirements ? `<b>Requirements:</b> ${esc(t.requirements)}` : `<span class="muted">Add requirements so the AI has something to mark against.</span>`}</p>
      ${claims.map((c, i)=>`<div class="line"><span>${esc(c.name)} <span class="item-meta">${esc(c.roll_no)}</span></span><button class="quiet" type="button" data-free="${i}" aria-label="Free this topic from ${esc(c.name)}">Free</button></div>`).join("")}
      <div class="bar"><button class="btn small" type="button" data-e>Edit topic</button><button class="quiet" type="button" data-d>Delete</button></div>`,
  });
  d.querySelector("[data-e]").onclick = ()=>editTopic(sub, t);
  d.querySelector("[data-d]").onclick = async ()=>{
    if(!confirm(`Delete topic "${t.title}"?`)) return;
    const r = await api("/topics", { method:"POST", body: JSON.stringify({ id: t.id, action:"delete" }) });
    if(problemIn(r)) alert(problemIn(r));
    await loadData();
  };
  d.querySelectorAll("[data-free]").forEach(btn=>{ btn.onclick = async ()=>{
    const c = claims[+btn.dataset.free];
    if(!confirm(`Free "${t.title}" from ${c.name}? Another student can then pick it, and ${c.name} has to pick again. Work they already uploaded stays.`)) return;
    const r = await api("/topic_claims", { method:"POST", body: JSON.stringify({ action:"release", topic_id: t.id, reg_no: c.reg_no }) });
    if(problemIn(r)) alert(problemIn(r));
    await loadData();
  }; });
  return d;
}

// ---- add or edit a subject ----
let editingSubject = null;   // null while adding
function editSubject(sub){
  editingSubject = sub;
  $("subjectDialogTitle").textContent = sub ? "Edit subject" : "Add a subject";
  $("subName").value = sub ? sub.name : ""; $("subCode").value = sub ? sub.code || "" : "";
  $("subNewOnly").hidden = !!sub; $("subDelete").hidden = !sub;
  if(!sub){ fillClassSelect($("subSec")); if($("fSec").value) $("subSec").value = $("fSec").value; $("subMode").value = "single"; }
  openDialog("subjectDialog");
}
$("newSubject").onclick = ()=>editSubject(null);
dialogForm("subjectDialog", async ()=>{
  const body = { name:$("subName").value.trim(), code:$("subCode").value.trim() };
  const r = await api("/subjects", { method:"POST", body: JSON.stringify(editingSubject
    ? { id: editingSubject.id, ...body } : { ...body, section_id:$("subSec").value, assignment_mode:$("subMode").value }) });
  if(r && r.ok) await loadData();
  return problemIn(r);
});
$("subDelete").onclick = ()=>{
  $("subjectDialog").close();
  $("delName").textContent = editingSubject.name; $("delInput").value = "";
  openDialog("deleteDialog");
};
dialogForm("deleteDialog", async ()=>{
  const r = await api("/subjects", { method:"POST", body: JSON.stringify({ id: editingSubject.id, action:"delete" }) });
  if(r && r.ok) await loadData();
  return problemIn(r);
});

// ---- add or edit a topic ----
let topicSubject = null, editingTopic = null;
function editTopic(sub, t){
  topicSubject = sub; editingTopic = t;
  $("topicDialogTitle").textContent = t ? "Edit topic" : `Add a topic to ${sub.name}`;
  $("topicTitle").value = t ? t.title : ""; $("topicOverview").value = t ? t.overview || "" : ""; $("topicReq").value = t ? t.requirements || "" : "";
  $("topicMarks").value = t ? t.total_marks : 20; $("topicDeadline").value = t ? fmtDate(t.deadline) : ""; $("topicCap").value = t ? t.capacity ?? 1 : 1;
  $("topicCapRow").hidden = !isPicked(sub); $("openBulk").hidden = !!t;
  openDialog("topicDialog");
}
dialogForm("topicDialog", async ()=>{
  const body = { title:$("topicTitle").value.trim(), overview:$("topicOverview").value.trim(), requirements:$("topicReq").value.trim(),
    total_marks:+$("topicMarks").value, deadline:$("topicDeadline").value || null };
  if(isPicked(topicSubject)) body.capacity = +$("topicCap").value || 1;
  const r = await api("/topics", { method:"POST", body: JSON.stringify(editingTopic ? { id: editingTopic.id, ...body } : { ...body, subject_id: topicSubject.id }) });
  if(r && r.ok) await loadData();
  return problemIn(r);
});

// ---- many topics at once (pasted rows or a CSV file) ----
const BULK_COLS = { title:/^(title|topic|name)$/i, overview:/^(overview|description|about)$/i, requirements:/^req/i,
  total_marks:/marks?$/i, deadline:/^(deadline|due( date)?)$/i, capacity:/^(places?|capacity|seats?|students?)$/i };
const BULK_ORDER = ["title","overview","requirements","total_marks","deadline","capacity"];
let bulkRows = [];

// 31/03/2027 or 31-03-2027 (day first) -> 2027-03-31; anything else is passed on for the server to check.
function isoDate(v){
  const m = String(v||"").trim().match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2,"0")}-${m[1].padStart(2,"0")}` : String(v||"").trim();
}
function bulkParse(text){
  const table = parseCSV(text);
  if(!table.length) return [];
  // A header row names a title column and nothing but known columns.
  const head = table[0], known = h => !h || Object.values(BULK_COLS).some(re=>re.test(h));
  const hasHeader = head.some(h=>BULK_COLS.title.test(h)) && head.every(known);
  const idx = {};
  BULK_ORDER.forEach((k, i)=>{ idx[k] = hasHeader ? head.findIndex(h=>BULK_COLS[k].test(h)) : i; });
  return (hasHeader ? table.slice(1) : table).map(cols=>{
    const r = {}; BULK_ORDER.forEach(k=>{ r[k] = idx[k] >= 0 ? (cols[idx[k]] || "") : ""; });
    r.deadline = isoDate(r.deadline);
    return r;
  });
}
function bulkPreview(){
  bulkRows = bulkParse($("bulkText").value);
  const n = bulkRows.length, picked = isPicked(topicSubject);
  $("bulkAddBtn").disabled = !n;
  $("bulkAddBtn").textContent = n ? `Add ${n} ${n===1?"topic":"topics"}` : "Add topics";
  $("bulkReport").innerHTML = n ? `<div class="table-wrap preview-table"><table><tr><th>Title</th><th>Marks</th><th>Deadline</th>${picked?"<th>Places</th>":""}</tr>${bulkRows.map(r=>
    `<tr><td>${esc(r.title) || '<span class="problem">No title</span>'}</td><td>${esc(r.total_marks||"20")}</td><td>${r.deadline ? (/^\d{4}-\d\d-\d\d$/.test(r.deadline) ? niceDate(r.deadline) : `<span class="problem">${esc(r.deadline)}: not a date</span>`) : "None"}</td>${picked?`<td>${esc(r.capacity||"1")}</td>`:""}</tr>`).join("")}</table></div>` : "";
}
$("openBulk").onclick = ()=>{
  $("topicDialog").close();
  $("bulkDialogTitle").textContent = `Add many topics to ${topicSubject.name}`;
  $("bulkText").value = ""; $("bulkFile").value = ""; bulkPreview();
  openDialog("bulkDialog");
};
$("bulkText").addEventListener("input", bulkPreview);
$("bulkFile").addEventListener("change", async ()=>{ const f = $("bulkFile").files[0]; if(f){ $("bulkText").value = await f.text(); bulkPreview(); } });
$("bulkDialog").querySelector("[data-close]").onclick = ()=>$("bulkDialog").close();
$("bulkDialog").querySelector("form").onsubmit = async e=>{
  e.preventDefault();
  const btn = $("bulkAddBtn"), msg = $("bulkDialog").querySelector(".form-msg");
  btn.disabled = true; msg.textContent = "";
  const r = await api("/topics", { method:"POST", body: JSON.stringify({ action:"bulk", subject_id: topicSubject.id, topics: bulkRows }) });
  if(problemIn(r)){ msg.textContent = problemIn(r); btn.disabled = false; return; }
  if(!r) return;
  await loadData();
  const skipped = r.skipped || [];
  if(!skipped.length){ $("bulkDialog").close(); return; }
  // Stay open to say what was left out and why.
  $("bulkText").value = ""; $("bulkFile").value = ""; bulkPreview();
  $("bulkReport").innerHTML = `<div class="alert">Added ${r.added}. Not added: ${skipped.length}<ul class="small">${skipped.map(s=>`<li>Row ${esc(s.row)}${s.title ? `, ${esc(s.title)}` : ""}: ${esc(s.reason)}</li>`).join("")}</ul></div>`;
};

init();
