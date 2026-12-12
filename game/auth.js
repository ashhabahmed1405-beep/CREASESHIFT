const authProject = { url: 'https://hhutjoyfarulgqyisset.supabase.co', key: 'sb_publishable__fMmUN2rFzPdULVgbgOU6w_EZzA6h6K' };
const guestSessionKey = "crease-shift-guest";
let activeAccount = null;
let gameStarted = false;
let registering = false;
let codeRequested = false;
let resendAfter = 0;
const codeField = document.querySelector("#login-code");
const resendButton = document.querySelector("#login-resend");
let authClient;
const statusLine = document.querySelector("#login-status");
const emailField = document.querySelector("#login-email");
const passwordField = document.querySelector("#login-password");

async function enterGame(user) {
  if (gameStarted) return;
  if (user?.is_anonymous && !isKeyClub(user)) {
    prepareClubKey(user);
    return;
  }
  let cloud;
  if (user) {
    const {data,error} = await authClient.from("player_saves").select("progress,revision").eq("user_id",user.id).maybeSingle();
    if (error) throw new Error("Could not load your club. Check your connection and sign in again.");
    if (gameStarted) return;
    PROFILE_KEY += ":" + user.id;
    cloud = data;
  }
  gameStarted = true;
  activeAccount = user;
  if (user) restoreCloud(cloud);
  passwordField.value = "";
  document.body.classList.remove("login-required");
  startApp();
}

function keyEmail(id) { return "club-" + id + "@clubs.crease-shift.invalid"; }
function isKeyClub(user) { return user && user.email === keyEmail(user.id); }

let newKey;
function prepareClubKey(user) {
  if (!newKey || newKey.id !== user.id) {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const secret = Array.from(bytes,v => v.toString(16).padStart(2,"0")).join("");
    newKey = {id:user.id,secret};
  }
  document.querySelector("#key-setup").hidden = false;
  document.querySelector("#quick-play").hidden = true;
  document.querySelector("#quick-status").textContent = "Keep this file to recover the same club after signing out.";
}
function downloadClubKey() {
  if (!newKey) return;
  const url = URL.createObjectURL(new Blob(["CS1." + newKey.id + "." + newKey.secret + "\n"],{type:"text/plain"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "Crease-Shift-Club-Key-" + newKey.id.slice(0,8) + ".txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),10000);
  document.querySelector("#finish-key").disabled = false;
}
async function loginWithKey(id,secret) {
  const {data,error} = await authClient.auth.signInWithPassword({email:keyEmail(id),password:secret+"aA1!"});
  if (error) throw error;
  await enterGame(data.user);
}
let revision = null;
let lastProgress = "";
let pending = null;
let saving = false;
let conflicted = false;
let retryTimer;

function syncStatus(message) {
  document.querySelector("#sync-status").textContent = message;
}
function restoreCloud(row) {
  revision = row?.revision || null;
  lastProgress = JSON.stringify(row?.progress || null);
  const cached = JSON.parse(localStorage.getItem(PROFILE_KEY + ":pending") || "null");
  if (cached && cached.base === revision) pending = cached;
  if (pending || row) localStorage.setItem(PROFILE_KEY, JSON.stringify(pending?.progress || row.progress));
  if (!pending) localStorage.removeItem(PROFILE_KEY + ":pending");
  syncStatus("Cloud save connected");
}
function queueCloud(progress) {
  if (!activeAccount || conflicted) return;
  const snapshot = JSON.stringify(progress);
  if (!pending && snapshot === lastProgress) return;
  pending = {base:revision, progress:JSON.parse(snapshot)};
  localStorage.setItem(PROFILE_KEY + ":pending",JSON.stringify(pending));
  flushCloud();
}
async function flushCloud() {
  if (!pending || saving || conflicted) return;
  saving = true;
  clearTimeout(retryTimer);
  const job = pending;
  const next = job.next || crypto.randomUUID();
  job.next = next;
  syncStatus("Saving club…");
  try {
    localStorage.setItem(PROFILE_KEY + ":pending",JSON.stringify(job));
    const table = authClient.from("player_saves");
    const payload = {progress:job.progress, revision:next};
    const request = revision ? table.update(payload).eq("user_id",activeAccount.id).eq("revision",revision)
      : table.insert({...payload,user_id:activeAccount.id});
    const {data,error} = await request.select("revision").maybeSingle();
    if (error && error.code !== "23505") throw error;
    if (!data) {
      const check = await authClient.from("player_saves").select("revision").eq("user_id",activeAccount.id).single();
      if (check.error) throw check.error;
      if (check.data.revision !== next) {
        conflicted = true;
        syncStatus("Another session saved this club. Reload to use its progress.");
        return;
      }
    }
    revision = next;
    lastProgress = JSON.stringify(job.progress);
    if (pending === job) {
      pending = null;
      localStorage.removeItem(PROFILE_KEY + ":pending");
      syncStatus("Club saved to cloud");
    } else {
      pending.base = revision;
      localStorage.setItem(PROFILE_KEY + ":pending",JSON.stringify(pending));
    }
  } catch {
    syncStatus("Saved on this device · cloud sync will retry");
    retryTimer = setTimeout(flushCloud,10000);
    return;
  } finally { saving = false; }
  if (pending && !conflicted) flushCloud();
}

function showAuthMode(create) {
  registering = create;
  codeRequested = false;
  emailField.readOnly = false;
  passwordField.disabled = create;
  document.querySelector("#password-label").hidden = create;
  document.querySelector("#code-label").hidden = true;
  codeField.disabled = true;
  codeField.required = true;
  codeField.value = passwordField.value = "";
  resendButton.hidden = true;
  document.querySelector("#login-title").textContent = create ? "Register with email" : "Captain sign-in";
  document.querySelector("#login-submit").textContent = create ? "Send email code" : "Sign in";
  document.querySelector("#login-switch").textContent = create ? "Back to password sign-in" : "Register or sign in with an email code";
  statusLine.textContent = "";
}

async function initAccess() {
  const form = document.querySelector("#login-form");
  const guest = document.querySelector("#login-guest");
  const toggle = document.querySelector("#login-switch");
  const submit = document.querySelector("#login-submit");
  const quick = document.querySelector("#quick-play");
  const keyStatus = document.querySelector("#quick-status");
  document.querySelector("#download-club-key").onclick = downloadClubKey;
  document.querySelector("#finish-key").onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const {error} = await authClient.functions.invoke("secure-instant-club",{body:{password:newKey.secret+"aA1!"}});
      if (error) {
        // A prior request may have committed before its response was received.
        try { await loginWithKey(newKey.id,newKey.secret); return; }
        catch { throw new Error("Could not secure this club. Keep this page open and retry."); }
      }
      await loginWithKey(newKey.id,newKey.secret);
      newKey = null;
    } catch(error) { keyStatus.textContent = error.message; }
    finally { button.disabled = false; }
  };
  document.querySelector("#restore-form").onsubmit = async event => {
    event.preventDefault();
    const input = document.querySelector("#restore-key");
    const match = /^CS1\.([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\.([a-f0-9]{48})$/.exec(input.value.trim());
    if (!match) {keyStatus.textContent = "Paste the complete key from your club key file."; return;}
    const button = event.target.querySelector("button");
    button.disabled = true;
    try { await loginWithKey(match[1],match[2]); input.value = ""; }
    catch { keyStatus.textContent = "Could not restore the club. Check the key and your connection."; }
    finally { button.disabled = false; }
  };
  quick.onclick = async () => {
    if (!authClient || gameStarted) return;
    quick.disabled = submit.disabled = guest.disabled = true;
    const status = document.querySelector("#quick-status");
    status.textContent = "Opening your club…";
    try {
      const {data:existing,error:sessionError} = await authClient.auth.getSession();
      if (sessionError) throw sessionError;
      if (existing.session) {
        const {data,error} = await authClient.auth.getUser();
        if (error) throw error;
        await enterGame(data.user);
      } else {
        const {data,error} = await authClient.auth.signInAnonymously();
        if (error) throw error;
        await enterGame(data.user);
      }
    } catch (error) {
      status.textContent = error.message || "Could not open your club. Try again or play as guest.";
    } finally { quick.disabled = submit.disabled = guest.disabled = false; }
  };
  toggle.onclick = () => showAuthMode(!registering);
  guest.onclick = () => {
    sessionStorage.setItem(guestSessionKey, "1");
    enterGame(null);
  };
  document.addEventListener("click", async event => {
    if (!event.target.closest("[data-account-exit]")) return;
    if (activeAccount?.is_anonymous && !isKeyClub(activeAccount) && !window.confirm("Sign out of this instant club? You will lose access to its cloud save.")) return;
    if (activeAccount) {
      try {
        const {error} = await authClient.auth.signOut({scope:"local"});
        if (error) throw error;
      } catch { showToast("Could not sign out. Check your connection and retry."); return; }
    }
    sessionStorage.removeItem(guestSessionKey);
    location.reload();
  });
  async function requestCode() {
    const {error} = await authClient.auth.signInWithOtp({email:emailField.value.trim(),options:{shouldCreateUser:true}});
    if (error) throw error;
    codeRequested = true;
    emailField.readOnly = true;
    codeField.disabled = false;
    codeField.value = "";
    document.querySelector("#code-label").hidden = false;
    submit.textContent = "Verify code and play";
    resendButton.hidden = false;
    resendAfter = Date.now() + 60000;
    statusLine.textContent = "Check your inbox and spam folder for the code, then enter it here.";
    codeField.focus();
  }
  resendButton.onclick = async () => {
    if (submit.disabled) return;
    const wait = Math.ceil((resendAfter-Date.now())/1000);
    if (wait > 0) { statusLine.textContent = "You can request another code in " + wait + " seconds."; return; }
    submit.disabled = toggle.disabled = guest.disabled = resendButton.disabled = true;
    try { await requestCode(); }
    catch (error) { statusLine.textContent = error.message || "Could not request a code."; }
    finally { submit.disabled = toggle.disabled = guest.disabled = resendButton.disabled = false; }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (!authClient || submit.disabled) return;
    quick.disabled = submit.disabled = toggle.disabled = guest.disabled = true;
    statusLine.textContent = registering ? (codeRequested ? "Verifying code…" : "Requesting code…") : "Signing in…";
    try {
      if (registering && !codeRequested) { await requestCode(); return; }
      const email = emailField.value.trim();
      const {data,error} = registering
        ? await authClient.auth.verifyOtp({email, token:codeField.value.trim(), type:"email"})
        : await authClient.auth.signInWithPassword({email,password:passwordField.value});
      if (error) throw error;
      if (!data.session) throw new Error("Sign-in could not be completed. Try again.");
      codeField.value = "";
      await enterGame(data.user);
    } catch (error) {
      statusLine.textContent = error.message || "Could not connect. Try again.";
    } finally { quick.disabled = submit.disabled = toggle.disabled = guest.disabled = false; }
  };
  if (sessionStorage.getItem(guestSessionKey)) { enterGame(null); return; }
  try {
    authClient = window.supabase.createClient(authProject.url, authProject.key, {
      auth:{storageKey:"crease-shift-auth-hhutjoyfarulgqyisset", detectSessionInUrl:false}
    });
    authClient.auth.onAuthStateChange((event, session) => {
      if (activeAccount && (event === "SIGNED_OUT" || (session && activeAccount.id !== session.user.id))) location.reload();
    });
    const {data} = await authClient.auth.getSession();
    quick.disabled = false;
    if (data.session && !gameStarted) {
      const result = await authClient.auth.getUser();
      if (result.data.user && !gameStarted) await enterGame(result.data.user);
    }
  } catch {
    statusLine.textContent = "Email sign-in is unavailable. You can still play as a guest.";
  }
}
initAccess();
