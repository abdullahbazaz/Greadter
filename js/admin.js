// Admin panel — live API backend (Neon via Vercel). Requires js/auth.js.
let session = null;
let teachers = [], sections = [], subjects = [], departments = [];

function init(){
  const s = getSession();
  if(!s || s.userType !== "admin" || !s.token){
    $("adminLoginView").hidden = false;
    $("goAdminLogin").onclick = ()=>{ location.href = LOGIN_PAGE.admin; };
    return;
  }
  session = s;
  $("adminDashboardView").hidden = false;
  $("adminLogoutBtn").onclick = logout;
  loadAll();
}

// One parallel fetch per resource (previously /teachers was fetched four times per render).
async function loadAll(){
  const [t, sec, sub, dep] = await Promise.all([api("/teachers"), api("/sections"), api("/subjects"), api("/departments")]);
  departments = (dep && dep.departments) || [];
  teachers = (t && t.teachers) || [];
  sections = (sec && sec.sections) || [];
  subjects = (sub && sub.subjects) || [];
  renderAiUsage();
  renderDepartments(); renderSections(); renderPending(); renderTeachers(); renderSubjects(); renderRoster(); renderAccounts();
}

async function post(path, body){
  const r = await api(path, { method:"POST", body: JSON.stringify(body) });
  if(r && !r.ok) alert(r.error || "Request failed");
  return r;
}

function row(html){ const d = document.createElement("div"); d.className = "rowline"; d.innerHTML = html; return d; }

// ---- AI usage and spending limits ----
async function renderAiUsage(){
  const box = $("aiUsage");
  const r = await api("/ai_usage");
  if(!r || !r.ok){ box.innerHTML = `<p class="small muted">${esc((r && r.error) || "Usage couldn't be loaded.")}</p>`; return; }
  const usd = n => `US$${(Number(n) || 0).toFixed(2)}`;
  const L = r.limits, pct = Math.min(100, Math.round(100 * (r.today.cost / L.dailyBudgetUsd)));
  box.innerHTML = `
    <div class="meter" role="img" aria-label="${pct}% of today's budget used"><span style="width:${pct}%"></span></div>
    <p><b>${usd(r.today.cost)}</b> of today's ${usd(L.dailyBudgetUsd)} budget used, by ${r.today.checks} ${r.today.checks === 1 ? "check" : "checks"}${r.running ? `; ${r.running} running now` : ""}.</p>
    <p class="small">This month: ${usd(r.month.cost)} across ${r.month.checks} checks${r.month.checks ? `, about ${usd(r.month.cost / r.month.checks)} each` : ""}. Model: ${esc(r.model)}.</p>
    <p class="small muted">Limits: ${usd(L.dailyBudgetUsd)} a day for the whole site, ${L.perTeacherPerDay} checks per person per day, ${L.maxConcurrent} at once. Budgets reset at 00:00 UTC.</p>
    ${r.top.length ? `<div class="table-wrap"><table><tr><th>Most checks this month</th><th>Checks</th><th>Cost</th></tr>${r.top.map(t=>
      `<tr><td>${esc(t.name || t.staff_id)}</td><td>${esc(t.checks)}</td><td>${usd(t.cost)}</td></tr>`).join("")}</table></div>` : ""}`;
}

// ---- departments ----
function renderDepartments(){
  const box = $("departmentList"); box.innerHTML = "";
  const sel = $("secDep"); const cur = sel.value;
  sel.innerHTML = departments.length ? '<option value="">Pick department</option>' : '<option value="">Add a department first</option>';
  departments.forEach(dp=>{
    const d = row(`<span class="t">${esc(dp.name)} <span class="s">${esc(dp.code)}</span></span><span><button class="linklike">Delete</button></span>`);
    d.querySelector("button").onclick = async ()=>{
      if(!confirm(`Delete department "${dp.name}"? This also deletes its sections, their subjects and all submissions.`)) return;
      await post("/departments", { id: dp.id, action:"delete" });
      await loadAll();
    };
    box.appendChild(d);
    const o = document.createElement("option"); o.value=dp.id; o.textContent=`${dp.code} — ${dp.name}`; sel.appendChild(o);
  });
  if([...sel.options].some(o=>o.value===cur)) sel.value = cur;
  if(!departments.length) box.innerHTML = `<div class="muted small">None.</div>`;
}
$("addDepBtn").onclick = async ()=>{
  const nm = $("depName").value.trim(); const cd = $("depCode").value.trim();
  if(!nm || !cd){ alert("Enter name and code"); return; }
  const r = await post("/departments", { name:nm, code:cd });
  if(r && r.ok){ $("depName").value=""; $("depCode").value=""; await loadAll(); }
};

// ---- sections ----
const secLabel = id => sectionLabel(sections.find(s=>s.id===id)) || id;
function renderSections(){
  const box = $("sectionList"); box.innerHTML = "";
  const sel = $("subjSec"); const curSub = sel.value;
  sel.innerHTML = '<option value="">Pick section</option>';
  // Batch picker: the 4 batches currently in semesters 1–8.
  const bsel = $("secBatch"); const curB = bsel.value;
  bsel.innerHTML = activeBatches().map(y=>`<option value="${y}">Admitted ${y}, ${esc(semesterText(y))}</option>`).join("");
  if(curB) bsel.value = curB;
  sections.forEach(s=>{
    const sem = semesterText(s.batch_year);
    const d = row(`<span class="t">${esc(sectionLabel(s))} <span class="s">join code ${esc(s.join_code)}${s.batch_year?"":", no admission year set"}</span></span>
      <span><button class="linklike">Delete</button></span>`);
    if(sem === "graduated") d.style.opacity = ".55";
    d.querySelector("button").onclick = async ()=>{
      if(!confirm(`Delete section "${sectionLabel(s)}"? This also deletes its subjects and their submissions.`)) return;
      await post("/sections", { id: s.id, action:"delete" });
      await loadAll();
    };
    box.appendChild(d);
    const o = document.createElement("option"); o.value=s.id; o.textContent=sectionLabel(s); sel.appendChild(o);
  });
  if([...sel.options].some(o=>o.value===curSub)) sel.value = curSub;
  if(!sections.length){ box.innerHTML = `<div class="muted small">None.</div>`; sel.innerHTML = `<option value="">No sections</option>`; }
}
$("addSecBtn").onclick = async ()=>{
  if(!$("secDep").value){ alert("Pick a department"); return; }
  const nm = $("secName").value.trim().toUpperCase(); if(!nm){ alert("Enter section name, e.g. A"); return; }
  // Join code is generated server-side with a secure random value.
  const r = await post("/sections", { name:nm, department_id:$("secDep").value, batch_year:+$("secBatch").value });
  if(r && r.ok){ $("secName").value=""; await loadAll(); }
};
$("bulkSecBtn").onclick = async ()=>{
  const dep = departments.find(d=>d.id===$("secDep").value);
  if(!dep){ alert("Pick a department"); return; }
  const years = activeBatches();
  if(!confirm(`Create sections A and B for ${dep.code} batches ${years.join(", ")}? Existing ones are kept.`)) return;
  const r = await post("/sections", { action:"bulk", department_id:dep.id, batch_years:years, names:["A","B"] });
  if(r && r.ok){ alert(`Created ${r.created} section(s), ${r.skipped} already existed.`); await loadAll(); }
};

// ---- pending teachers ----
function renderPending(){
  const box = $("pendingTeachers"); box.innerHTML = "";
  const pending = teachers.filter(t=>t.status==="pending");
  if(!pending.length){ box.innerHTML = `<div class="muted small">None.</div>`; return; }
  pending.forEach(t=>{
    const d = row(`<span class="t">${esc(t.name)}</span><span class="s">${esc(t.email)}, ${esc(t.dept)}</span>
      <span><button class="btn ok small" data-act="apr">Approve</button> <button class="btn danger small" data-act="rej">Reject</button></span>`);
    d.querySelector('[data-act="apr"]').onclick = async ()=>{ await post("/teacher_approve", { id:t.id, status:"active" }); await loadAll(); };
    d.querySelector('[data-act="rej"]').onclick = async ()=>{ await post("/teacher_approve", { id:t.id, status:"inactive" }); await loadAll(); };
    box.appendChild(d);
  });
}

// ---- teachers ----
function renderTeachers(){
  const box = $("teacherList"); box.innerHTML = "";
  teachers.forEach(t=>{
    const assigned = (t.section_ids||[]).map(secLabel).join(", ") || "no sections";
    const d = row(`<span class="t">${esc(t.name)} <span class="s">${esc(t.email)}, ${esc(t.status)}. Teaches: ${esc(assigned)}</span></span>
      <span><button class="linklike">Assign sections</button></span>`);
    const picker = document.createElement("div");
    picker.className = "topic"; picker.hidden = true;
    d.querySelector("button").onclick = ()=>{
      if(!sections.length){ alert("Create a section first."); return; }
      if(!picker.hidden){ picker.hidden = true; return; }
      const mine = new Set(t.section_ids||[]);
      picker.innerHTML = sections.filter(s=>semesterText(s.batch_year)!=="graduated" || mine.has(s.id)).map(s=>
        `<label class="small" style="display:block"><input type="checkbox" style="width:auto" value="${esc(s.id)}" ${mine.has(s.id)?"checked":""}> ${esc(sectionLabel(s))}</label>`).join("") +
        `<div class="toolbar"><button class="btn primary small" data-save>Save</button><button class="btn small" data-cancel>Cancel</button></div>`;
      picker.querySelector("[data-cancel]").onclick = ()=>{ picker.hidden = true; };
      picker.querySelector("[data-save]").onclick = async ()=>{
        const ids = [...picker.querySelectorAll("input:checked")].map(c=>c.value);
        const r = await post("/teacher_sections", { teacher_id:t.id, section_ids:ids });
        if(r && r.ok) await loadAll();
      };
      picker.hidden = false;
    };
    box.appendChild(d); box.appendChild(picker);
  });
  if(!teachers.length) box.innerHTML = `<div class="muted small">No teachers.</div>`;
}

// ---- subjects ----
function renderSubjects(){
  const box = $("subjectList"); box.innerHTML = "";
  subjects.forEach(s=>{
    const d = row(`<span class="t">${esc(s.name)} <span class="s">${esc([s.code, s.section_id?secLabel(s.section_id):"no section", (s.assignment_mode||"single")+" topic mode"].filter(Boolean).join(", "))}</span></span>
      <span><button class="linklike">Delete</button></span>`);
    d.querySelector("button").onclick = async ()=>{
      if(!confirm(`Delete subject "${s.name}"? This also deletes its topics and submissions.`)) return;
      await post("/subjects", { id:s.id, action:"delete" });
      await loadAll();
    };
    box.appendChild(d);
  });
  if(!subjects.length) box.innerHTML = `<div class="muted small">None.</div>`;
}
$("addSubjBtn").onclick = async ()=>{
  const sid = $("subjSec").value; if(!sid){ alert("Pick a section"); return; }
  const nm = $("subjName").value.trim(); if(!nm){ alert("Enter subject name"); return; }
  const r = await post("/subjects", { name:nm, code:$("subjCode").value.trim(), section_id:sid, assignment_mode:"single" });
  if(r && r.ok){ $("subjName").value=""; $("subjCode").value=""; await loadAll(); }
};

// ---- roster ----
function renderRoster(){
  $("rosterList").innerHTML = `<div class="muted small">Imported students have no password until they complete student signup with the same reg. no. and roll no.</div>`;
}
// RFC 4180 CSV: quoted fields may hold commas, doubled quotes ("") and line breaks.
function parseCSV(text){
  const rows = []; let row = [], field = "", quoted = false;
  text = String(text).replace(/^﻿/, "");
  for(let i = 0; i < text.length; i++){
    const c = text[i];
    if(quoted){
      if(c === '"'){ if(text[i+1] === '"'){ field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if(c === '"') quoted = true;
    else if(c === ","){ row.push(field); field = ""; }
    else if(c === "\n" || c === "\r"){ if(c === "\r" && text[i+1] === "\n") i++; row.push(field); rows.push(row); row = []; field = ""; }
    else field += c;
  }
  if(field || row.length){ row.push(field); rows.push(row); }
  return rows.map(r=>r.map(x=>x.trim())).filter(r=>r.some(Boolean));
}

// Columns by header name when there is a header row, otherwise in the documented order.
const ROSTER_COLS = { reg:/^reg/i, name:/^(full_?)?name$/i, roll:/^roll/i, dept:/^dep/i, email:/mail/i, section:/^sec/i, year:/year|batch/i };
function rosterRows(table){
  if(!table.length) return [];
  // A header row is made of column names (a data row like "REG26001, Aarav Sharma, …" is not).
  const HEADER = /^(reg(istration)?[_ ]?(no|number)?|name|full[_ ]?name|roll[_ ]?(no|number)?|dept|department|e-?mail|section|year|batch[_ ]?year|admission[_ ]?year)$/i;
  const head = table[0], hasHeader = head.filter(h=>HEADER.test(h)).length >= 2;
  const order = ["reg","name","roll","dept","email","section","year"];
  const idx = {};
  order.forEach((k, i)=>{ idx[k] = hasHeader ? head.findIndex(h=>ROSTER_COLS[k].test(h)) : i; });
  return (hasHeader ? table.slice(1) : table).map(cols=>{
    const r = {}; order.forEach(k=>{ r[k] = idx[k] >= 0 ? (cols[idx[k]] || "") : ""; }); return r;
  });
}

$("importRoster").onclick = ()=>{
  const f = $("rosterFile").files[0]; if(!f){ alert("Select a CSV"); return; }
  const reader = new FileReader();
  reader.onload = async e=>{
    const rows = rosterRows(parseCSV(e.target.result));
    if(!rows.length){ $("rosterList").innerHTML = `<div class="alert bad">That file has no student rows.</div>`; return; }
    const sum = { added:0, updated:0, unchanged:0, failed:[], no_section:[] };
    $("importRoster").disabled = true;
    try{
      for(let i = 0; i < rows.length; i += 50){
        $("rosterList").innerHTML = `<div class="alert">Importing rows ${i + 1}–${Math.min(i + 50, rows.length)} of ${rows.length}…</div>`;
        const r = await api("/roster", { method:"POST", body: JSON.stringify({ action:"import", rows: rows.slice(i, i + 50) }) });
        if(!r) return;
        if(!r.ok){ sum.failed.push(...rows.slice(i, i + 50).map(x=>({ reg:x.reg, error:r.error || "Import failed" }))); continue; }
        sum.added += r.added; sum.updated += r.updated; sum.unchanged += r.unchanged;
        sum.failed.push(...r.failed); sum.no_section.push(...r.no_section);
      }
    } finally { $("importRoster").disabled = false; }
    const list = items => `<ul class="small">${items.join("")}</ul>`;
    $("rosterList").innerHTML = `
      <div class="alert ${sum.failed.length ? "bad" : "ok"}">Imported ${rows.length} row(s): ${sum.added} added, ${sum.updated} updated, ${sum.unchanged} already up to date${sum.failed.length ? `, ${sum.failed.length} not imported` : ""}.</div>
      ${sum.no_section.length ? `<div class="alert"><b>${sum.no_section.length} student(s) have no section yet</b>, because these sections don't exist. Create them under Sections, then import the same file again.
        ${list(sum.no_section.map(n=>`<li>${esc(n.reg)}: ${esc([n.dept, n.year, n.section].filter(Boolean).join(" "))}</li>`))}</div>` : ""}
      ${sum.failed.length ? `<div class="alert bad"><b>Not imported</b>${list(sum.failed.map(x=>`<li>${esc(x.reg || "(no reg. no.)")}: ${esc(x.error)}</li>`))}</div>` : ""}`;
  };
  reader.readAsText(f);
};

// ---- accounts ----
function renderAccounts(){
  const box = $("accountList"); box.innerHTML = "";
  if(!teachers.length){ box.innerHTML = `<div class="muted small">None.</div>`; return; }
  teachers.forEach(a=>{
    const active = a.status==="active";
    const d = row(`<span class="t">${esc(a.name||"")} <span class="s">${esc(a.email||"")}, ${esc(a.status)}</span></span>
      <span><button class="btn ${active?"danger":"ok"} small">${active?"Deactivate":"Activate"}</button></span>`);
    d.querySelector("button").onclick = async ()=>{
      await post("/teacher_approve", { id:a.id, status: active?"inactive":"active" });
      await loadAll();
    };
    box.appendChild(d);
  });
}

init();
