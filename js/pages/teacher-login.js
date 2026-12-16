// Page script for teacher-login.html (kept out of the HTML so the Content-Security-Policy can forbid inline scripts).
const tchEmail = $("tchEmail"), tchPass = $("tchPass"), loginTeacher = $("loginTeacher");
function checkLogin(){ loginTeacher.disabled = !(tchEmail.value.trim() && tchPass.value.trim()); }
tchEmail.addEventListener("input", checkLogin);
tchPass.addEventListener("input", checkLogin);
checkLogin();
$("loginTeacher").onclick = async ()=>{
  const r = await attemptLogin(tchEmail.value, tchPass.value, "teacher");
  if(r.ok){ location.href = r.redirect; } else { alert(r.msg); }
};
