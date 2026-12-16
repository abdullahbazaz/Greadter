// Page script for student-signup.html (kept out of the HTML so the Content-Security-Policy can forbid inline scripts).
let found = null;   // the roster record for the number entered

function say(box, text, kind){ $(box).innerHTML = text ? `<div class="alert ${kind || ""}">${esc(text)}</div>` : ""; }

function classLabel(r){
  const parts = [];
  if(r.section) parts.push(`Section ${r.section}`);
  if(r.batch_year) parts.push(`admitted ${r.batch_year}`);
  const sem = r.batch_year ? semesterText(r.batch_year) : "";
  return parts.join(", ") + (sem ? ` (${sem.replace("Sem", "semester")})` : "") || "Not assigned to a section yet";
}

$("findForm").addEventListener("submit", async e=>{
  e.preventDefault();
  const reg = $("sReg").value.trim();
  if(!reg){ say("findMsg", "Enter your registration number.", "bad"); $("sReg").focus(); return; }
  $("findBtn").disabled = true; say("findMsg", "Checking the roster…");
  const r = await postJSON("/roster", { reg_no: reg });
  $("findBtn").disabled = false;
  if(!r.ok){ say("findMsg", r.error || "Couldn't check the roster. Try again.", "bad"); return; }
  if(r.claimed){
    $("findMsg").innerHTML = `<div class="alert">This registration number already has an account. <a class="link" href="student-login.html">Log in</a> instead.</div>`;
    return;
  }
  found = r;
  say("findMsg", "");
  $("rName").textContent = r.masked_name || "—";
  $("rReg").textContent = r.reg_no;
  $("rDept").textContent = r.dept || "—";
  $("rClass").textContent = classLabel(r);
  $("findForm").hidden = true; $("createForm").hidden = false;
  $("sRoll").focus();
});

$("notMe").onclick = ()=>{
  found = null; say("createMsg", "");
  $("createForm").hidden = true; $("findForm").hidden = false;
  $("sReg").select(); $("sReg").focus();
};

$("createForm").addEventListener("submit", async e=>{
  e.preventDefault();
  const roll = $("sRoll").value.trim(), email = $("sEmail").value.trim(), pass = $("sPass").value;
  if(!roll){ say("createMsg", "Enter your roll number.", "bad"); $("sRoll").focus(); return; }
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){ say("createMsg", "Enter a valid email address.", "bad"); $("sEmail").focus(); return; }
  if(pass.length < 8){ say("createMsg", "Use at least 8 characters for your password.", "bad"); $("sPass").focus(); return; }
  $("createBtn").disabled = true; say("createMsg", "Creating your account…");
  const r = await signupStudent({ reg: found.reg_no, roll, email, pass });
  if(!r.ok){ $("createBtn").disabled = false; say("createMsg", r.msg, "bad"); return; }
  say("createMsg", "Account created. Taking you to log in…", "ok");
  setTimeout(()=>location.href = "student-login.html", 1200);
});
