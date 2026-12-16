// Page script for admin-login.html (kept out of the HTML so the Content-Security-Policy can forbid inline scripts).
const admEmail = $("admEmail"), admPass = $("admPass"), loginAdminBtn = $("loginAdmin");
function checkLogin(){ loginAdminBtn.disabled = !(admEmail.value.trim() && admPass.value.trim()); }
admEmail.addEventListener("input", checkLogin);
admPass.addEventListener("input", checkLogin);
checkLogin();
$("loginAdmin").onclick = async ()=>{
  const r = await loginAdmin(admEmail.value, admPass.value);
  if(r.ok){ location.href = r.redirect; } else { alert(r.msg); }
};
