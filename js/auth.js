// Shared front-end helpers: session, API calls, login/signup, logout, downloads.
// Loaded by every page; page scripts must not redeclare these names.
const API_BASE = "/api";
const SESSION_KEY = "greadter_session_v1";
const LOGIN_PAGE = { student: "student-login.html", teacher: "teacher-login.html", admin: "admin-login.html" };
const HOME_PAGE = { student: "student.html", teacher: "teacher.html", admin: "admin.html" };

const $ = id => document.getElementById(id);
function esc(s){ return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }

function setSession(s){ try{ localStorage.setItem(SESSION_KEY, JSON.stringify(s)); }catch(e){} }
function getSession(){ try{ return JSON.parse(localStorage.getItem(SESSION_KEY)||"null"); }catch(e){ return null; } }
function clearSession(){ try{ localStorage.removeItem(SESSION_KEY); }catch(e){} }

function authHeaders(extra){
  const s = getSession();
  const h = { "Content-Type": "application/json", ...(extra||{}) };
  if(s && s.token) h.Authorization = "Bearer " + s.token;
  return h;
}

async function readJSON(res){
  try{ return await res.json(); }catch(e){ return { ok:false, error: `Server error (${res.status})` }; }
}

// Authenticated API call. On 401 the session is dropped and the user is sent to their login page.
async function api(path, opts = {}){
  let res;
  try{ res = await fetch(API_BASE + path, { ...opts, headers: authHeaders(opts.headers) }); }
  catch(e){ return { ok:false, error:"Network error" }; }
  if(res.status === 401){
    const s = getSession(); clearSession();
    location.href = LOGIN_PAGE[s && s.userType] || "index.html";
    return null;
  }
  return readJSON(res);
}

// Call at the top of a dashboard page. Redirects away if not logged in with the right role.
function requirePageRole(role){
  const s = getSession();
  if(!s || !s.token){ location.replace(LOGIN_PAGE[role]); return null; }
  if(s.userType !== role){ location.replace(HOME_PAGE[s.userType] || LOGIN_PAGE[role]); return null; }
  return s;
}

async function logout(){
  const s = getSession();
  try{ await fetch(API_BASE + "/logout", { method:"POST", headers: authHeaders() }); }catch(e){}
  clearSession();
  location.href = LOGIN_PAGE[s && s.userType] || "index.html";
}

// Download an authenticated endpoint as a file (a plain link cannot send the token).
async function downloadAuthed(path, filename){
  const res = await fetch(API_BASE + path, { headers: authHeaders() });
  if(!res.ok){ const d = await readJSON(res); alert(d.error || "Download failed"); return false; }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 2000);
  return true;
}

// Neon returns TIMESTAMP/DATE columns as ISO strings ("2026-11-11T09:30:00.000Z").
const fmtDate = d => d ? String(d).slice(0, 10) : "";
const fmtTime = d => d ? String(d).slice(0, 16).replace("T", " ") : "";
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
// ---- academic calendar ----
// Autumn = odd semesters (1,3,5,7), classes Aug–Dec; spring = even (2,4,6,8), classes Mar–Jun/Jul.
// Breaks count toward the semester that just ended: Jan–Feb is still autumn, July is still spring.
// Confirmed from the 2025–2026 class calendar. Change these two months if it changes.
const ODD_TERM_START_MONTH = 8, EVEN_TERM_START_MONTH = 3, SEMESTERS = 8;
function academicTerm(date = new Date()){
  const m = date.getMonth() + 1, y = date.getFullYear();
  return { startYear: m >= ODD_TERM_START_MONTH ? y : y - 1, odd: m >= ODD_TERM_START_MONTH || m < EVEN_TERM_START_MONTH };
}
// Semester a batch is in right now, e.g. Nov 2026: 2026→1, 2025→3, 2024→5, 2023→7.
function semesterOf(batchYear, date){
  if(!batchYear) return null;
  const t = academicTerm(date);
  return (t.startYear - batchYear) * 2 + (t.odd ? 1 : 2);
}
// Admission years currently studying (semesters 1–8), newest first.
function activeBatches(date){
  const { startYear } = academicTerm(date);
  return Array.from({ length: SEMESTERS / 2 }, (_, i) => startYear - i);
}
function semesterText(batchYear){
  const sem = semesterOf(batchYear);
  return sem == null ? "" : sem > SEMESTERS ? "graduated" : sem < 1 ? "not started" : `Sem ${sem}`;
}
// "CSE 2025 A, Sem 3"
function sectionLabel(s){
  if(!s) return "";
  const sem = semesterText(s.batch_year);
  return [s.dept_code, s.batch_year, s.name].filter(Boolean).join(" ") + (sem ? `, ${sem}` : "");
}
const downloadSubmission = s => downloadAuthed(`/download?id=${encodeURIComponent(s.id)}`, s.file_name || "submission");

async function postJSON(path, body){
  try{
    const res = await fetch(API_BASE + path, { method:"POST", headers: authHeaders(), body: JSON.stringify(body) });
    return readJSON(res);
  }catch(e){ return { ok:false, error:"Network error — is the backend deployed?" }; }
}

// ---- login ----
async function attemptLogin(regOrEmail, password, role){
  const data = await postJSON("/login", { email: regOrEmail.trim(), password, role });
  if(!data.ok) return { ok:false, msg: data.error || "Login failed" };
  setSession({ token: data.token, userId: data.user.id, userType: data.user.role, name: data.user.name });
  return { ok:true, redirect: HOME_PAGE[data.user.role] || "index.html" };
}
const loginAdmin = (email, password) => attemptLogin(email, password, "admin");

// ---- signup ----
async function doSignup(body, fallbackMsg){
  const data = await postJSON("/signup", body);
  return data.ok ? { ok:true, msg: data.msg || fallbackMsg } : { ok:false, msg: data.error || "Signup failed" };
}
const signupStudent = ({name, roll, reg, dept, email, pass, section, year}) =>
  doSignup({ name, roll, reg, dept, email, pass, role:"student", section, year }, "Account created.");
const signupTeacher = ({name, dept, email, pass}) =>
  doSignup({ name, dept, email, pass, role:"teacher" }, "Account created as pending.");
// After the first admin exists, the server only accepts this from a logged-in admin (token sent automatically).
const signupAdmin = ({name, email, pass}) =>
  doSignup({ name, email, pass, role:"admin" }, "Admin account created.");
