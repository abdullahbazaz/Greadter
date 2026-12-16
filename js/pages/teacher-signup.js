// Page script for teacher-signup.html (kept out of the HTML so the Content-Security-Policy can forbid inline scripts).
const tName = $("tName"), tDept = $("tDept"), tEmail = $("tEmail"), tPass = $("tPass"), signupTeacherBtn = $("signupTeacher");
function checkSignup(){ signupTeacherBtn.disabled = !(tName.value.trim() && tDept.value.trim() && tEmail.value.trim() && tPass.value.trim()); }
[tName,tDept,tEmail,tPass].forEach(el=>el.addEventListener("input", checkSignup));
checkSignup();
$("signupTeacher").onclick = async ()=>{
  const r = await signupTeacher({
    name: tName.value.trim(), dept: tDept.value.trim(),
    email: tEmail.value.trim(), pass: tPass.value
  });
  if(r.ok){ alert(r.msg); location.href="teacher-login.html"; } else { alert(r.msg); }
};
