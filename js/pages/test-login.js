// TEMPORARY: the "Test login" buttons on the home page (server side: backend/test_login.js).
const testBtns = [...document.querySelectorAll("[data-test-role]")];
const enableTestBtns = on => testBtns.forEach(b=>{ b.disabled = !on; });
testBtns.forEach(b=>{ b.onclick = async ()=>{
  enableTestBtns(false); $("testMsg").textContent = "";
  const r = await postJSON("/test_login", { role: b.dataset.testRole });
  if(r.ok){
    setSession({ token: r.token, userId: r.user.id, userType: r.user.role, name: r.user.name });
    location.href = HOME_PAGE[r.user.role];
    return;
  }
  enableTestBtns(true);
  $("testMsg").textContent = r.error || "That didn't work. Try again.";
}; });
// The back button can restore the page with its buttons still disabled.
addEventListener("pageshow", ()=>enableTestBtns(true));
