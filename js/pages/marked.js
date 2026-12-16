// Page script for marked.html (kept out of the HTML so the Content-Security-Policy can forbid inline scripts).
const session = requirePageRole("student");
const id = new URLSearchParams(location.search).get("id");
const LABEL = { spelling:"Spelling", grammar:"Grammar", fact:"Fact", logic:"Reasoning", requirement:"Missed requirement", diagram:"Diagram", other:"Note" };

async function init(){
  if(!session) return;
  const r = await api("/submissions");
  if(!r) return;
  const s = (r.submissions || []).find(x=>x.id === id);
  if(!s || !s.published){
    $("title").textContent = "Not marked yet";
    $("meta").innerHTML = `Your teacher hasn't published this mark yet. <a class="link" href="student.html">Back to your assignments</a>`;
    return;
  }
  document.title = `${s.topic_title || "Marked work"} - Greadter`;
  $("title").textContent = s.topic_title || s.file_name;
  $("meta").textContent = `${s.subject_name || ""}. ${s.file_name}, submitted ${fmtTime(s.submitted_at)}.`;
  $("mark").innerHTML = `<span class="mark">${esc(s.teacher_marks)}</span>${s.total_marks != null ? `<span class="small muted"> out of ${esc(s.total_marks)}</span>` : ""}`;
  const cs = Array.isArray(s.corrections) ? s.corrections : [];
  $("mark").insertAdjacentHTML("afterend", cs.map(c=>`<p class="corrected small">${c.from_marks !== c.to_marks
    ? `Mark corrected ${esc(fmtDate(c.at))} from ${esc(c.from_marks)} to <b>${esc(c.to_marks)}</b>.`
    : `Feedback updated ${esc(fmtDate(c.at))}.`} Reason: ${esc(c.reason)}</p>`).join(""));
  // Opening the work counts as seeing its notices.
  api("/notifications").then(n=>{ const ids = ((n && n.notifications) || []).filter(x=>x.submission_id === s.id).map(x=>x.id);
    if(ids.length) api("/notifications", { method:"POST", body: JSON.stringify({ ids }) }); });
  const comment = ((s.feedback || []).find(f=>f.type === "low") || {}).text;
  $("comment").innerHTML = comment ? `<div class="feedback-low"><b>Your teacher's comment</b><div>${esc(comment)}</div></div>` : "";
  $("grid").hidden = false;

  const issues = s.annotations || [];
  $("issueCount").textContent = issues.length ? String(issues.length) : "";
  $("issueList").innerHTML = issues.length ? issues.map((a, i)=>`<li class="note-item">
      <span class="note-n" aria-hidden="true">${i + 1}</span>
      <div>
        <p class="note-kind">${esc(LABEL[a.category] || "Note")} <span class="small muted">page ${esc(a.page)}${a.location ? `, ${esc(a.location)}` : ""}</span></p>
        ${a.quote && a.kind === "text" ? `<p class="small muted"><q>${esc(a.quote)}</q></p>` : ""}
        <p>${esc(a.note || "")}</p>
        ${a.suggestion ? `<p class="small">Suggestion: ${esc(a.suggestion)}</p>` : ""}
        <button class="linklike" type="button" data-show="${esc(a.id)}">Show on page</button>
      </div></li>`).join("") : `<li class="small muted">No issues were marked on this work.</li>`;

  $("dlMarked").onclick = ()=>downloadAuthed(`/marked_pdf?id=${encodeURIComponent(s.id)}`, `${(s.file_name || "assignment.pdf").replace(/\.pdf$/i, "")} - marked.pdf`);

  if(String(s.file_type).toLowerCase() !== "pdf"){
    $("pdf").innerHTML = `<div class="alert">This file isn't a PDF, so it can't be shown marked. Your mark and comment are on this page.</div>`;
    $("dlMarked").hidden = true;
    return;
  }
  const marker = createPdfMarker($("pdf"), { editable: false });
  $("issueList").addEventListener("click", e=>{ const b = e.target.closest("[data-show]"); if(b) marker.openIssue(b.dataset.show); });
  try{
    const res = await fetch(`${API_BASE}/download?id=${encodeURIComponent(s.id)}`, { headers: authHeaders() });
    if(!res.ok) throw new Error();
    await marker.load(await res.arrayBuffer());
    marker.setIssues(issues);
  }catch(e){
    $("pdf").innerHTML = `<div class="alert bad">Your PDF couldn't be shown here. Use "Download marked PDF" instead.</div>`;
  }
}
init();
