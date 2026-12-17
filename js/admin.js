// Admin panel: live API backend (Neon via Vercel). Requires js/auth.js.
let teachers = [], sections = [], subjects = [], departments = [];
let subjectSection = null;   // the section the "Add a subject" dialog adds to

function init(){
  const s = getSession();
  if(!s || s.userType !== "admin" || !s.token){ $("adminLoginView").hidden = false; return; }
  $("guestNav").hidden = true; $("accountMenu").hidden = false;
  $("adminDashboardView").hidden = false;
  setupMenu();
  setupViews(["teachers", "sections", "students", "ai"]);
  loadAll();
}

async function loadAll(){
  const [t, sec, sub, dep] = await Promise.all([api("/teachers"), api("/sections"), api("/subjects"), api("/departments")]);
  if(showLoadError([t, sec, sub, dep], loadAll)) return;
  teachers = t.teachers || []; sections = sec.sections || []; subjects = sub.subjects || []; departments = dep.departments || [];
  renderPending(); renderTeachers(); renderSections(); renderAiUsage();
}

// For one-click actions outside a dialog: reports a failure, then refreshes the lists.
async function act(path, body){
  const r = await api(path, { method:"POST", body: JSON.stringify(body) });
  if(problemIn(r)) alert(problemIn(r));
  await loadAll();
}
const send = (path, body) => api(path, { method:"POST", body: JSON.stringify(body) });

const isGraduated = s => semesterText(s.batch_year) === "graduated";
const sectionName = s => [s.batch_year, s.name].filter(Boolean).join(" ");
const fold = (label, items) => {
  const d = document.createElement("details"); d.className = "fold";
  d.innerHTML = `<summary>${esc(label)}</summary>`; d.append(...items); return d;
};

// ---- teachers ----
function renderPending(){
  const box = $("pendingTeachers"), pending = teachers.filter(t=>t.status === "pending");
  $("cntPending").textContent = pending.length || "";
  box.innerHTML = pending.length ? `<h2>Waiting for approval</h2>` : "";
  pending.forEach(t=>{
    const d = document.createElement("div"); d.className = "line";
    d.innerHTML = `<span class="item-main"><span class="item-title">${esc(t.name)}</span><span class="item-meta">${esc([t.email, t.dept].filter(Boolean).join(", "))}</span></span>
      <span class="line-actions"><button class="btn ok small" type="button" data-yes>Approve</button><button class="quiet" type="button" data-no>Reject</button></span>`;
    d.querySelector("[data-yes]").onclick = ()=>act("/teacher_approve", { id:t.id, status:"active" });
    d.querySelector("[data-no]").onclick = ()=>act("/teacher_approve", { id:t.id, status:"inactive" });
    box.appendChild(d);
  });
  if(pending.length) box.insertAdjacentHTML("beforeend", `<h2>All teachers</h2>`);
}

function renderTeachers(){
  const box = $("teacherList"); box.innerHTML = "";
  const active = teachers.filter(t=>t.status === "active"), inactive = teachers.filter(t=>t.status === "inactive");
  active.forEach(t=>box.appendChild(teacherItem(t)));
  if(!active.length) box.innerHTML = `<p class="muted">No teachers yet. They sign up themselves, then you approve them here.</p>`;
  if(inactive.length) box.appendChild(fold(`Inactive (${inactive.length})`, inactive.map(t=>{
    const d = document.createElement("div"); d.className = "line";
    d.innerHTML = `<span class="item-main"><span class="item-title">${esc(t.name)}</span><span class="item-meta">${esc(t.email)}</span></span><button class="quiet" type="button">Activate</button>`;
    d.querySelector("button").onclick = ()=>act("/teacher_approve", { id:t.id, status:"active" });
    return d;
  })));
}

function teacherItem(t){
  const mine = new Set(t.section_ids || []);
  const taught = sections.filter(s=>mine.has(s.id));
  const choices = sections.filter(s=>!isGraduated(s) || mine.has(s.id));
  const d = listItem("t:" + t.id, {
    title: esc(t.name),
    meta: esc(t.email),
    side: taught.length ? esc(taught.map(s=>[s.dept_code, sectionName(s)].filter(Boolean).join(" ").replace(/ /g, "\u00a0")).join(", ")) : "No sections",
    body: `${choices.length
      ? `<fieldset class="ticks"><legend>Teaches</legend>${choices.map(s=>`<label class="tick"><input type="checkbox" value="${esc(s.id)}" ${mine.has(s.id) ? "checked" : ""}> ${esc(sectionLabel(s))}</label>`).join("")}</fieldset>`
      : `<p class="muted">Add a section first, then choose which ones this teacher has.</p>`}
      <div class="bar">${choices.length ? `<button class="btn primary small" type="button" data-save>Save sections</button>` : ""}<button class="quiet" type="button" data-off>Deactivate</button></div>`,
  });
  const save = d.querySelector("[data-save]");
  if(save) save.onclick = async ()=>{
    save.disabled = true;
    openItems.delete("t:" + t.id);
    await act("/teacher_sections", { teacher_id:t.id, section_ids:[...d.querySelectorAll("input:checked")].map(c=>c.value) });
  };
  d.querySelector("[data-off]").onclick = ()=>{
    if(confirm(`Deactivate ${t.name}? They're logged out now and can't log in until you activate them again.`)) act("/teacher_approve", { id:t.id, status:"inactive" });
  };
  return d;
}

// ---- sections, grouped by department, with their subjects inside ----
function renderSections(){
  const box = $("sectionList"); box.innerHTML = "";
  if(!departments.length){ box.innerHTML = `<p class="muted">Start by adding a department, such as Computer Science. Then add its sections.</p>`; $("newSection").disabled = true; return; }
  $("newSection").disabled = false;
  departments.forEach(dp=>{
    const mine = sections.filter(s=>s.department_id === dp.id || s.dept_code === dp.code);
    const now = mine.filter(s=>!isGraduated(s)), past = mine.filter(isGraduated);
    const head = document.createElement("div"); head.className = "group-head";
    head.innerHTML = `<h2>${esc(dp.name)} <span class="item-meta">${esc(dp.code)}</span></h2><button class="quiet" type="button" aria-label="Delete ${esc(dp.name)}">Delete</button>`;
    head.querySelector("button").onclick = ()=>{
      if(confirm(`Delete department "${dp.name}"? This also deletes its sections, their subjects and all submissions.`)) act("/departments", { id:dp.id, action:"delete" });
    };
    box.appendChild(head);
    now.forEach(s=>box.appendChild(sectionItem(s)));
    if(!now.length) box.insertAdjacentHTML("beforeend", `<p class="muted">No sections yet.</p>`);
    if(past.length) box.appendChild(fold(`Graduated (${past.length})`, past.map(sectionItem)));
  });
}

function sectionItem(s){
  const subs = subjects.filter(x=>x.section_id === s.id);
  const d = listItem("s:" + s.id, {
    title: esc(sectionName(s)),
    meta: esc(semesterText(s.batch_year) || "No admission year set"),
    side: subs.length ? `${subs.length} ${subs.length === 1 ? "subject" : "subjects"}` : "No subjects",
    body: `<p>Join code <b class="code">${esc(s.join_code)}</b></p>
      ${subs.map(x=>`<div class="line"><span>${esc(x.name)}${x.code ? ` <span class="item-meta">${esc(x.code)}</span>` : ""}</span><button class="quiet" type="button" data-sub="${esc(x.id)}" aria-label="Delete ${esc(x.name)}">Delete</button></div>`).join("")}
      <div class="bar"><button class="btn small" type="button" data-add>Add subject</button><button class="quiet" type="button" data-del>Delete section</button></div>`,
  });
  d.querySelectorAll("[data-sub]").forEach(b=>{ b.onclick = ()=>{
    const x = subs.find(y=>y.id === b.dataset.sub);
    if(confirm(`Delete subject "${x.name}"? This also deletes its topics and submissions.`)) act("/subjects", { id:x.id, action:"delete" });
  }; });
  d.querySelector("[data-add]").onclick = ()=>{
    subjectSection = s; $("subjectDialogTitle").textContent = `Add a subject to ${[s.dept_code, sectionName(s)].filter(Boolean).join(" ")}`;
    $("subjName").value = ""; $("subjCode").value = ""; openDialog("subjectDialog");
  };
  d.querySelector("[data-del]").onclick = ()=>{
    if(confirm(`Delete section "${sectionLabel(s)}"? This also deletes its subjects and their submissions.`)) act("/sections", { id:s.id, action:"delete" });
  };
  return d;
}

$("newSection").onclick = ()=>{
  const cur = $("secDep").value;
  $("secDep").innerHTML = departments.map(d=>`<option value="${esc(d.id)}">${esc(d.name)}</option>`).join("");
  if(departments.some(d=>d.id === cur)) $("secDep").value = cur;
  // The four batches currently in semesters 1 to 8.
  $("secBatch").innerHTML = activeBatches().map(y=>`<option value="${y}">${y} (${esc(semesterText(y))})</option>`).join("");
  $("secName").value = "";
  openDialog("sectionDialog");
};
dialogForm("sectionDialog", async ()=>{
  const r = await send("/sections", { name:$("secName").value.trim().toUpperCase(), department_id:$("secDep").value, batch_year:+$("secBatch").value });
  if(r && r.ok) await loadAll();
  return problemIn(r);
});
$("bulkSecBtn").onclick = async ()=>{
  const dep = departments.find(d=>d.id === $("secDep").value), years = activeBatches();
  if(!dep || !confirm(`Add sections A and B to ${dep.name} for ${years.join(", ")}? Ones that already exist are kept.`)) return;
  const r = await send("/sections", { action:"bulk", department_id:dep.id, batch_years:years, names:["A","B"] });
  if(problemIn(r)){ $("sectionDialog").querySelector(".form-msg").textContent = problemIn(r); return; }
  $("sectionDialog").close(); await loadAll();
};

$("newDepartment").onclick = ()=>{ $("depName").value = ""; $("depCode").value = ""; openDialog("departmentDialog"); };
dialogForm("departmentDialog", async ()=>{
  const r = await send("/departments", { name:$("depName").value.trim(), code:$("depCode").value.trim() });
  if(r && r.ok) await loadAll();
  return problemIn(r);
});
dialogForm("subjectDialog", async ()=>{
  const r = await send("/subjects", { name:$("subjName").value.trim(), code:$("subjCode").value.trim(), section_id:subjectSection.id, assignment_mode:"single" });
  if(r && r.ok) await loadAll();
  return problemIn(r);
});

// ---- AI usage and spending limits ----
async function renderAiUsage(){
  const box = $("aiUsage");
  const r = await api("/ai_usage");
  if(!r || !r.ok){ box.innerHTML = `<p class="muted">${esc((r && r.error) || "Usage couldn't be loaded.")}</p>`; return; }
  const usd = n => `$${(Number(n) || 0).toFixed(2)}`;
  const L = r.limits, pct = Math.min(100, Math.round(100 * (r.today.cost / L.dailyBudgetUsd)));
  box.innerHTML = `
    <h2>${usd(r.today.cost)} of ${usd(L.dailyBudgetUsd)} used today</h2>
    <div class="meter" role="img" aria-label="${pct}% of today's budget used"><span style="width:${pct}%"></span></div>
    <p class="muted">${usd(r.month.cost)} this month, for ${r.month.checks} ${r.month.checks === 1 ? "check" : "checks"}${r.running ? `. ${r.running} running now` : ""}.</p>
    ${r.top.length ? `<table><tr><th>This month</th><th>Checks</th><th>Cost</th></tr>${r.top.map(t=>
      `<tr><td>${esc(t.name || t.staff_id)}</td><td>${esc(t.checks)}</td><td>${usd(t.cost)}</td></tr>`).join("")}</table>` : ""}
    <details class="fold"><summary>Limits</summary>
      <p>${usd(L.dailyBudgetUsd)} a day for the whole site, ${L.perTeacherPerDay} checks per person per day, ${L.maxConcurrent} at once. The day starts at 00:00 UTC.</p>
      <p>Model: ${esc(r.model)}. Costs are estimates in US dollars from list prices. Change these in the Vercel project settings.</p>
    </details>`;
}

// ---- student roster ----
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
  const f = $("rosterFile").files[0];
  if(!f){ $("rosterReport").innerHTML = `<div class="alert bad">Choose a CSV file first.</div>`; return; }
  const reader = new FileReader();
  reader.onload = async e=>{
    const rows = rosterRows(parseCSV(e.target.result));
    if(!rows.length){ $("rosterReport").innerHTML = `<div class="alert bad">That file has no student rows.</div>`; return; }
    const sum = { added:0, updated:0, unchanged:0, failed:[], no_section:[] };
    $("importRoster").disabled = true;
    try{
      for(let i = 0; i < rows.length; i += 50){
        $("rosterReport").innerHTML = `<div class="alert">Importing ${Math.min(i + 50, rows.length)} of ${rows.length}…</div>`;
        const r = await api("/roster", { method:"POST", body: JSON.stringify({ action:"import", rows: rows.slice(i, i + 50) }) });
        if(!r) return;
        if(!r.ok){ sum.failed.push(...rows.slice(i, i + 50).map(x=>({ reg:x.reg, error:r.error || "Import failed" }))); continue; }
        sum.added += r.added; sum.updated += r.updated; sum.unchanged += r.unchanged;
        sum.failed.push(...r.failed); sum.no_section.push(...r.no_section);
      }
    } finally { $("importRoster").disabled = false; }
    const list = items => `<ul class="small">${items.join("")}</ul>`;
    $("rosterReport").innerHTML = `
      <div class="alert ${sum.failed.length ? "bad" : "ok"}">${sum.added} added, ${sum.updated} updated, ${sum.unchanged} already up to date${sum.failed.length ? `, ${sum.failed.length} not imported` : ""}.</div>
      ${sum.no_section.length ? `<div class="alert"><b>${sum.no_section.length} ${sum.no_section.length === 1 ? "student has" : "students have"} no section yet</b> because these sections don't exist. Add them under Sections, then import the same file again.
        ${list(sum.no_section.map(n=>`<li>${esc(n.reg)}: ${esc([n.dept, n.year, n.section].filter(Boolean).join(" "))}</li>`))}</div>` : ""}
      ${sum.failed.length ? `<div class="alert bad"><b>Not imported</b>${list(sum.failed.map(x=>`<li>${esc(x.reg || "(no reg. no.)")}: ${esc(x.error)}</li>`))}</div>` : ""}`;
  };
  reader.readAsText(f);
};

init();
