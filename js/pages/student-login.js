// Page script for student-login.html (kept out of the HTML so the Content-Security-Policy can forbid inline scripts).
const stuReg = $("stuReg"), stuPass = $("stuPass"), loginStudent = $("loginStudent");
function checkLogin(){ loginStudent.disabled = !(stuReg.value.trim() && stuPass.value.trim()); }
stuReg.addEventListener("input", checkLogin);
stuPass.addEventListener("input", checkLogin);
checkLogin();
$("loginStudent").onclick = async ()=>{
  const r = await attemptLogin(stuReg.value, stuPass.value, "student");
  if(r.ok){ location.href = r.redirect; } else { alert(r.msg); }
};
