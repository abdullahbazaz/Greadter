// Page script for login.html (kept out of the HTML so the Content-Security-Policy can forbid inline scripts).
// Validation: student login
const sReg = $("stuReg"), sPass = $("stuPass"), sBtn = $("loginStudent");
function chkStudent(){ sBtn.disabled = !(sReg.value.trim() && sPass.value.trim()); }
[sReg,sPass].forEach(el=>el.addEventListener("input", chkStudent));
chkStudent();

// Validation: teacher login
const tEmail = $("tchEmail"), tPass = $("tchPass"), tBtn = $("loginTeacher");
function chkTeacher(){ tBtn.disabled = !(tEmail.value.trim() && tPass.value.trim()); }
[tEmail,tPass].forEach(el=>el.addEventListener("input", chkTeacher));
chkTeacher();

// Validation: admin login
const aEmail = $("admEmail"), aPass = $("admPass"), aBtn = $("loginAdmin");
function chkAdmin(){ aBtn.disabled = !(aEmail.value.trim() && aPass.value.trim()); }
[aEmail,aPass].forEach(el=>el.addEventListener("input", chkAdmin));
chkAdmin();

$("loginStudent").onclick = async ()=>{
  const r = await attemptLogin(sReg.value, sPass.value, "student");
  if(r.ok){ location.href = r.redirect; } else { alert(r.msg); }
};
$("loginTeacher").onclick = async ()=>{
  const r = await attemptLogin(tEmail.value, tPass.value, "teacher");
  if(r.ok){ location.href = r.redirect; } else { alert(r.msg); }
};
$("loginAdmin").onclick = async ()=>{
  const r = await loginAdmin(aEmail.value, aPass.value);
  if(r.ok){ location.href = r.redirect; } else { alert(r.msg); }
};

// Auto-open selected role section and hide others
const params = new URLSearchParams(location.search);
const role = params.get('role');

const secStudent = document.getElementById('sec-student');
const secTeacher = document.getElementById('sec-teacher');
const secAdmin = document.getElementById('sec-admin');

function showOnly(id){
  secStudent.style.display = id === 'sec-student' ? '' : 'none';
  secTeacher.style.display = id === 'sec-teacher' ? '' : 'none';
  secAdmin.style.display   = id === 'sec-admin'   ? '' : 'none';
}

if(role === 'student'){
  showOnly('sec-student');
  secStudent.open = true;
  secTeacher.open = false;
  secAdmin.open = false;
} else if(role === 'teacher'){
  showOnly('sec-teacher');
  secTeacher.open = true;
  secStudent.open = false;
  secAdmin.open = false;
} else if(role === 'admin'){
  showOnly('sec-admin');
  secAdmin.open = true;
  secStudent.open = false;
  secTeacher.open = false;
}
