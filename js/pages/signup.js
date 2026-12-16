// Page script for signup.html (kept out of the HTML so the Content-Security-Policy can forbid inline scripts).
const params = new URLSearchParams(location.search);
const role = params.get('role');
if(role === 'student'){
  document.getElementById('sec-student').open = true;
  document.getElementById('sec-teacher').open = false;
  document.getElementById('sec-admin').open = false;
  document.getElementById('roleSub').textContent = 'Student account';
} else if(role === 'teacher'){
  document.getElementById('sec-teacher').open = true;
  document.getElementById('sec-student').open = false;
  document.getElementById('sec-admin').open = false;
  document.getElementById('roleSub').textContent = 'Teacher account';
} else if(role === 'admin'){
  document.getElementById('sec-admin').open = true;
  document.getElementById('sec-student').open = false;
  document.getElementById('sec-teacher').open = false;
  document.getElementById('roleSub').textContent = 'Admin account';
}

// ---- Validation: teacher signup ----
const tName = $("tName"), tDept = $("tDept"), tEmail = $("tEmail"), tPass = $("tPass"), tBtn = $("signupTeacher");
function chkTSignup(){ tBtn.disabled = !(tName.value.trim() && tDept.value.trim() && tEmail.value.trim() && tPass.value.trim()); }
[tName,tDept,tEmail,tPass].forEach(el=>el.addEventListener("input", chkTSignup));
chkTSignup();

$("signupTeacher").onclick = async ()=>{
  const r = await signupTeacher({
    name: tName.value.trim(),
    dept: tDept.value.trim(),
    email: tEmail.value.trim(),
    pass: tPass.value
  });
  if(r.ok){ alert(r.msg); location.href="login.html?role=teacher"; } else { alert(r.msg); }
};

// ---- Validation: admin signup ----
const aName = $("aName"), aDept = $("aDept"), aEmail = $("aEmail"), aPass = $("aPass"), aBtn = $("signupAdmin");
function chkASignup(){ aBtn.disabled = !(aName.value.trim() && aDept.value.trim() && aEmail.value.trim() && aPass.value.trim()); }
[aName,aDept,aEmail,aPass].forEach(el=>el.addEventListener("input", chkASignup));
chkASignup();

$("signupAdmin").onclick = async ()=>{
  const r = await signupAdmin({
    name: aName.value.trim(),
    dept: aDept.value.trim(),
    email: aEmail.value.trim(),
    pass: aPass.value
  });
  if(r.ok){ alert(r.msg); location.href="login.html?role=admin"; } else { alert(r.msg); }
};
