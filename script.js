/* =========================
   0) Firebase config
   ========================= */
const firebaseConfig = {
   apiKey: "AIzaSyAFTjVu8JOoLITiHvDfC4haY50tma73dNY",
    authDomain: "smart-kalendar-b1470.firebaseapp.com",
    projectId: "smart-kalendar-b1470",
    storageBucket: "smart-kalendar-b1470.firebasestorage.app",
    messagingSenderId: "136722328431",
    appId: "1:136722328431:web:ed79ec879f46f05594569a"
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();

/* =========================
   1) DOM helperi
   ========================= */
const $ = (id) => document.getElementById(id);

const el = {
  authCard: $("authCard"),
  appCard: $("appCard"),
  email: $("email"),
  password: $("password"),
  btnRegister: $("btnRegister"),
  btnLogin: $("btnLogin"),
  btnLogout: $("btnLogout"),
  authMsg: $("authMsg"),

  userEmail: $("userEmail"),

  formTitle: $("formTitle"),
  title: $("title"),
  date: $("date"),
  startTime: $("startTime"),
  endTime: $("endTime"),
  durationMin: $("durationMin"),
  btnSave: $("btnSave"),
  btnCancelEdit: $("btnCancelEdit"),
  formMsg: $("formMsg"),

  filterDate: $("filterDate"),
  btnShowDay: $("btnShowDay"),
  btnShowAll: $("btnShowAll"),
  tasks: $("tasks"),

  searchDate: $("searchDate"),
  freeDuration: $("freeDuration"),
  btnFindFree: $("btnFindFree"),
  result: $("result"),

  timelineDate: $("timelineDate"),
  btnTimeline: $("btnTimeline"),
  timeline: $("timeline"),
};

/* =========================
   2) Utility funkcije
   ========================= */
function escapeHtml(str){
  return String(str ?? "")
    .replaceAll("&","&amp;")
    .replaceAll("<","&lt;")
    .replaceAll(">","&gt;")
    .replaceAll('"',"&quot;")
    .replaceAll("'","&#039;");
}
function toMin(t){
  if(!t) return null;
  const [h,m] = String(t).split(":").map(Number);
  if(Number.isNaN(h) || Number.isNaN(m)) return null;
  return h*60 + m;
}
function toTime(min){
  const h = Math.floor(min/60);
  const m = min % 60;
  return String(h).padStart(2,"0") + ":" + String(m).padStart(2,"0");
}
function overlaps(aStart, aEnd, bStart, bEnd){
  return aStart < bEnd && bStart < aEnd;
}
function todayISO(){
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth()+1).padStart(2,"0");
  const dd = String(d.getDate()).padStart(2,"0");
  return `${yyyy}-${mm}-${dd}`;
}
function setTodayDefaults(){
  const today = todayISO();
  ["date","filterDate","searchDate","timelineDate"].forEach(id=>{
    const node = $(id);
    if(node && !node.value) node.value = today;
  });
}
function setLoading(isLoading, text = "Učitavanje..."){
  const l = document.getElementById("loading");
  if(!l) return;
  l.textContent = text;
  l.style.display = isLoading ? "block" : "none";
}

let busy = false;

function setBusy(isBusy){
  busy = isBusy;

  // dugmad koja želimo da “zaključamo”
  const ids = [
    "btnRegister","btnLogin","btnLogout",
    "btnSave","btnCancelEdit",
    "btnShowDay","btnShowAll",
    "btnFindFree","btnTimeline"
  ];

  ids.forEach(id=>{
    const b = document.getElementById(id);
    if(b) b.disabled = isBusy;
  });
}

async function runBusy(label, fn){
  if(busy) return;
  try{
    setBusy(true);
    setLoading(true, label);
    await fn();
  } finally {
    setLoading(false);
    setBusy(false);
  }
}

/* =========================
   3) Authentication
   ========================= */
function setAuthMsg(text, kind="muted"){
  el.authMsg.className = kind;
  el.authMsg.textContent = text || "";
}

function setFormMsg(text, kind="muted"){
  el.formMsg.className = kind;
  el.formMsg.textContent = text || "";
}

async function register(){
  setAuthMsg("");
  const email = el.email.value.trim();
  const pass = el.password.value;

  if(!email || !pass){
    setAuthMsg("Unesi email i lozinku.", "error");
    return;
  }
  try{
    await auth.createUserWithEmailAndPassword(email, pass);
    setAuthMsg("Registracija uspešna.", "success");
  }catch(e){
    setAuthMsg(e.message, "error");
  }
}

async function login(){
  setAuthMsg("");
  const email = el.email.value.trim();
  const pass = el.password.value;

  if(!email || !pass){
    setAuthMsg("Unesi email i lozinku.", "error");
    return;
  }
  try{
    await auth.signInWithEmailAndPassword(email, pass);
    setAuthMsg("Login uspešan.", "success");
  }catch(e){
    setAuthMsg(e.message, "error");
  }
}

async function logout(){
  await auth.signOut();
}

/* =========================
   4) CRUD state (edit mode)
   ========================= */
let editId = null;

function enterEditMode(task){
  editId = task.id;
  el.formTitle.textContent = "Izmeni obavezu";
  el.btnCancelEdit.style.display = "inline-block";
  el.title.value = task.title ?? "";
  el.date.value = task.date ?? todayISO();
  el.startTime.value = task.start ?? "";
  el.endTime.value = task.end ?? "";
  setFormMsg("Menjaš postojeći događaj. Sačuvaj izmene ili otkaži.", "muted");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function exitEditMode(){
  editId = null;
  el.formTitle.textContent = "Dodaj obavezu";
  el.btnCancelEdit.style.display = "none";
  el.title.value = "";
  // date ostaje na današnjem ili već izabranom
  el.startTime.value = "";
  el.endTime.value = "";
  el.durationMin.value = "";
  setFormMsg("", "muted");
}

/* =========================
   5) Firestore helpers
   ========================= */
function tasksQueryForUser(){
  return db.collection("tasks").where("user","==",auth.currentUser.uid);
}

async function fetchTasks(filterDate=null){
  let q = tasksQueryForUser();
  if(filterDate) q = q.where("date","==",filterDate);

  const snap = await q.get();
  const arr = [];

  snap.forEach(doc=>{
    const d = doc.data();

    // Tolerantno: podrži starije nazive polja
    const start = d.start ?? d.startTime ?? null;
    const end = d.end ?? d.endTime ?? null;

    arr.push({
      id: doc.id,
      title: d.title ?? "",
      date: d.date ?? "",
      start,
      end,
      createdAt: d.createdAt ?? null
    });
  });

  // Sort u JS da izbegnemo Firestore index komplikacije
  arr.sort((a,b)=>{
    if(a.date !== b.date) return String(a.date).localeCompare(String(b.date));
    return String(a.start).localeCompare(String(b.start));
  });

  return arr;
}

/* =========================
   6) Validacija + konflikti
   ========================= */
async function hasConflict({date, start, end, ignoreId=null}){
  const sMin = toMin(start);
  const eMin = toMin(end);
  if(sMin === null || eMin === null) return false;

  const daySnap = await tasksQueryForUser().where("date","==",date).get();
  let conflict = false;

  daySnap.forEach(doc=>{
    if(ignoreId && doc.id === ignoreId) return;
    const d = doc.data();
    const evStart = d.start ?? d.startTime ?? null;
    const evEnd = d.end ?? d.endTime ?? null;

    const evS = toMin(evStart);
    const evE = toMin(evEnd);
    if(evS === null || evE === null) return;

    if(overlaps(sMin, eMin, evS, evE)) conflict = true;
  });

  return conflict;
}

/* =========================
   7) Save (add / update)
   ========================= */
async function saveTask(){
  setFormMsg("");

  const title = el.title.value.trim();
  const date = el.date.value;
  const start = el.startTime.value;
  const end = el.endTime.value;

  if(!title || !date || !start || !end){
    setFormMsg("Popuni sva polja (naziv, datum, početak, kraj).", "error");
    return;
  }
  if(end <= start){
    setFormMsg("Kraj mora biti posle početka.", "error");
    return;
  }

  const conflict = await hasConflict({date, start, end, ignoreId: editId});
  if(conflict){
    setFormMsg("Termin se preklapa sa postojećim događajem.", "error");
    return;
  }

  try{
    if(editId){
      await db.collection("tasks").doc(editId).update({ title, date, start, end });
      setFormMsg("Izmene sačuvane.", "success");
    }else{
      await db.collection("tasks").add({
        user: auth.currentUser.uid,
        title, date, start, end,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      setFormMsg("Događaj dodat.", "success");
    }

    await renderTasks();     // osveži listu
    await renderTimeline();  // osveži timeline ako datum odgovara
    if(!editId) {
      // ostavi datum, resetuj ostalo
      el.title.value = "";
      el.startTime.value = "";
      el.endTime.value = "";
      el.durationMin.value = "";
    } else {
      exitEditMode();
    }
  }catch(e){
    setFormMsg(e.message, "error");
  }
}

async function deleteTask(id){
  if(!confirm("Obrisati događaj?")) return;
  await runBusy("Brisanje događaja...", async ()=>{
    await db.collection("tasks").doc(id).delete();
    await renderTasks();
    await renderTimeline();
  });
}

/* =========================
   8) Render: list view
   ========================= */
let currentFilterDate = null;

async function renderTasks(){
  const list = el.tasks;
  list.innerHTML = "";

  const arr = await fetchTasks(currentFilterDate);

  if(arr.length === 0){
    list.innerHTML = `<li class="muted">Nema događaja${currentFilterDate ? " za izabrani dan." : "."}</li>`;
    return;
  }

  for(const t of arr){
    // ako naleti stari zapis bez end/start, prikaži ali označi
    const bad = (toMin(t.start) === null || toMin(t.end) === null);

    const li = document.createElement("li");
    li.innerHTML = `
      <span><b>${escapeHtml(t.title)}</b></span>
      <span class="pill">${escapeHtml(t.date)}</span>
      <span>${escapeHtml(t.start ?? "??:??")}-${escapeHtml(t.end ?? "??:??")}</span>
      ${bad ? `<span class="pill" style="background:#ffe9ea;color:#b00020;">stari zapis</span>` : ""}
      <div class="row" style="margin-top:6px;">
        <button class="secondary" data-action="edit" data-id="${t.id}">Izmeni</button>
        <button class="danger" data-action="delete" data-id="${t.id}">Obriši</button>
      </div>
    `;
    list.appendChild(li);
  }
}

// event delegation za dugmad u listi
el.tasks.addEventListener("click", async (e)=>{
  const btn = e.target.closest("button");
  if(!btn) return;

  const id = btn.dataset.id;
  const action = btn.dataset.action;
  if(!id || !action) return;

  if(action === "delete"){
    await deleteTask(id);
    return;
  }

  if(action === "edit"){
    const snap = await db.collection("tasks").doc(id).get();
    if(!snap.exists) return;
    const d = snap.data();
    enterEditMode({
      id,
      title: d.title ?? "",
      date: d.date ?? todayISO(),
      start: d.start ?? d.startTime ?? "",
      end: d.end ?? d.endTime ?? ""
    });
  }
});

/* =========================
   9) Free slot
   ========================= */
async function findFreeSlot(){
    const date = el.searchDate.value;
    const dur = Number(el.freeDuration.value || 60);

    if(!date){
        el.result.textContent = "Izaberi datum.";
        return;
    }

    // radni opseg (jednostavno hard-coded, ali lako objašnjivo u dokumentaciji)
    const dayStart = 8*60;
    const dayEnd = 20*60;

    const arr = await fetchTasks(date);

        const events = arr
            .map(ev => ({ s: toMin(ev.start), e: toMin(ev.end) }))
            .filter(ev => ev.s !== null && ev.e !== null);

    for(let t = dayStart; t + dur <= dayEnd; t += 15){
        const ok = !events.some(ev => overlaps(t, t+dur, ev.s, ev.e));
        if(ok){
        el.result.textContent = `Slobodno: ${toTime(t)}–${toTime(t+dur)} (${dur} min)`;
        return;
        }
    }

    el.result.textContent = `Nema slobodnog termina od ${dur} min tog dana.`;
}

    /* =========================
    10) Timeline
    ========================= */
    async function renderTimeline(){
    const d = el.timelineDate.value;
    const axis = document.getElementById("timelineAxis");
    const canvas = document.getElementById("timelineCanvas");

    if(!axis || !canvas) return;

    if(!d){
        axis.innerHTML = "";
        canvas.innerHTML = `<div class="tl-empty">Izaberi datum.</div>`;
        return;
    }

    // radni opseg (isto kao free-slot)
    const dayStart = 8 * 60;
    const dayEnd = 20 * 60;
    const total = dayEnd - dayStart; // 720

    // Osa vremena
    axis.style.height = total + "px";
    canvas.style.height = total + "px";
    axis.innerHTML = "";
    canvas.innerHTML = "";

    for(let h = 8; h <= 20; h++){
        const minsFromStart = (h*60) - dayStart;
        const div = document.createElement("div");
        div.className = "tick";
        div.style.top = minsFromStart + "px";
        div.textContent = String(h).padStart(2,"0") + ":00";
        axis.appendChild(div);
  } 

    const arr = await fetchTasks(d);

  // filtriraj validne termine i u opsegu
    const events = arr
    .map(ev => ({
        title: ev.title ?? "",
        start: ev.start,
        end: ev.end,
        sMin: toMin(ev.start),
        eMin: toMin(ev.end),
    }))
    .filter(ev => ev.sMin !== null && ev.eMin !== null)
    .filter(ev => ev.eMin > dayStart && ev.sMin < dayEnd); // presek sa radnim opsegom

    if(events.length === 0){
        canvas.innerHTML = `<div class="tl-empty">Nema događaja za ${escapeHtml(d)}.</div>`;
        return;
    }

  // Sort po početku
  events.sort((a,b)=>a.sMin - b.sMin);

  // Render blokova
    for(let i = 0; i < events.length; i++){
        const ev = events[i];

        const top = Math.max(ev.sMin, dayStart) - dayStart;
        const bottom = Math.min(ev.eMin, dayEnd) - dayStart;

        const realHeight = Math.max(0, bottom - top);

        // gde počinje sledeći event (da ne pređemo preko njega ako pokušamo min-height)
        const nextTop = (i < events.length - 1)
        ? (Math.max(events[i+1].sMin, dayStart) - dayStart)
        : total;

        // Minimalna visina za blok (da stane vreme)
        const minBlockH = 15; 
        const maxAllowed = Math.max(6, nextTop - top - 2);
        const blockHeight = Math.min(Math.max(realHeight, minBlockH), maxAllowed);

        const durationMin = ev.eMin - ev.sMin;
        const useMarker = durationMin < 15 || realHeight < 20 || blockHeight < 30;

        if(useMarker){
            const marker = document.createElement("div");
            marker.className = "tl-marker";
            marker.style.top = top + "px";
            marker.title = `${ev.start}–${ev.end} | ${ev.title}`;

            marker.innerHTML = `<div class="label">${escapeHtml(ev.start)} ${escapeHtml(ev.title)}</div>`;
            canvas.appendChild(marker);
            continue;
        }

        const block = document.createElement("div");
        block.className = "tl-block";
        block.style.top = top + "px";
        block.style.height = blockHeight + "px";
        block.title = `${ev.start}–${ev.end} | ${ev.title}`;

        block.innerHTML = `
        <div class="time">${escapeHtml(ev.start)}–${escapeHtml(ev.end)}</div>
        <div class="title">${escapeHtml(ev.title)}</div>
        `;
        canvas.appendChild(block);
    }
}

/* =========================
   11) UI glue / eventovi
   ========================= */
function applyDurationToEnd(){
    const dur = Number(el.durationMin.value);
    if(!dur || !el.startTime.value) return;
    const end = toMin(el.startTime.value) + dur;
    el.endTime.value = toTime(end);
}

el.btnRegister.addEventListener("click", ()=> runBusy("Registracija...", register));
el.btnLogin.addEventListener("click", ()=> runBusy("Login...", login));
el.btnLogout.addEventListener("click", ()=> runBusy("Odjava...", logout));

el.btnSave.addEventListener("click", ()=> runBusy(editId ? "Čuvanje izmena..." : "Dodavanje događaja...", saveTask));
el.btnCancelEdit.addEventListener("click", exitEditMode);

el.durationMin.addEventListener("change", applyDurationToEnd);
el.startTime.addEventListener("change", applyDurationToEnd);

el.btnShowAll.addEventListener("click", ()=> runBusy("Učitavanje događaja...", async ()=>{
    currentFilterDate = null;
    await renderTasks();
}));

el.btnShowDay.addEventListener("click", ()=> runBusy("Učitavanje dana...", async ()=>{
    const d = el.filterDate.value;
    if(!d){ alert("Izaberi datum."); return; }
    currentFilterDate = d;
    await renderTasks();
}));


el.btnFindFree.addEventListener("click", ()=> runBusy("Tražim slobodan termin...", findFreeSlot));
el.btnTimeline.addEventListener("click", ()=> runBusy("Učitavam timeline...", renderTimeline));

/* =========================
   12) Auth state + init
   ========================= */
auth.onAuthStateChanged(async (user)=>{
    if(user){
        el.authCard.style.display = "none";
        el.appCard.style.display = "block";
        el.userEmail.textContent = user.email || user.uid;
        setTodayDefaults();
        setAuthMsg("");
        currentFilterDate = null;
        exitEditMode();

        await renderTasks();
        await renderTimeline(); // timeline se renderuje za današnji datum (jer setTodayDefaults)
    } 
    else{
        el.authCard.style.display = "block";
        el.appCard.style.display = "none";
        el.userEmail.textContent = "";
        setFormMsg("");
    } 
});

// ako user nije ulogovan, svejedno popuni default datume u auth view (nije obavezno, ali je ok)
window.addEventListener("load", setTodayDefaults);
