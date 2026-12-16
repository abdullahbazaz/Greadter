// Page script for password.html: any logged-in user changes their own password.
(function(){
  const s = getSession();
  if(!s || !s.token){ location.replace("index.html"); return; }
  const home = HOME_PAGE[s.userType] || "index.html";
  $("homeLink").href = home; $("backLink").href = home;

  const say = (text, kind) => { $("pwMsg").innerHTML = text ? `<div class="alert ${kind || ""}">${esc(text)}</div>` : ""; };

  $("pwForm").addEventListener("submit", async e=>{
    e.preventDefault();
    const current = $("pwCurrent").value, next = $("pwNew").value, again = $("pwConfirm").value;
    if(!current){ say("Enter your current password.", "bad"); $("pwCurrent").focus(); return; }
    if(next.length < 8){ say("Use at least 8 characters for the new password.", "bad"); $("pwNew").focus(); return; }
    if(next !== again){ say("The two new passwords don't match.", "bad"); $("pwConfirm").focus(); return; }
    $("pwBtn").disabled = true; say("Changing your password…");
    const r = await api("/password", { method:"POST", body: JSON.stringify({ current_password: current, new_password: next }) });
    $("pwBtn").disabled = false;
    if(!r) return;   // session expired: api() has already sent them to log in
    if(!r.ok){ say(r.error || "Couldn't change your password.", "bad"); return; }
    $("pwForm").reset();
    say(r.msg || "Password changed.", "ok");
  });
})();
