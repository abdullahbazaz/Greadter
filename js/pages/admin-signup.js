// Page script for admin-signup.html (kept out of the HTML so the Content-Security-Policy can forbid inline scripts).
const aName = $("aName"), aEmail = $("aEmail"), aPass = $("aPass"), signupAdminBtn = $("signupAdmin");
function checkSignup(){ signupAdminBtn.disabled = !(aName.value.trim() && aEmail.value.trim() && aPass.value.trim()); }
[aName,aEmail,aPass].forEach(el=>el.addEventListener("input", checkSignup));
checkSignup();
$("signupAdmin").onclick = async ()=>{
  const r = await signupAdmin({
    name: aName.value.trim(),
    email: aEmail.value.trim(), pass: aPass.value
  });
  if(r.ok){ alert(r.msg); location.href="admin-login.html"; } else { alert(r.msg); }
};
