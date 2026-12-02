const SERVICES=[
 {name:"AC Repair",fee:199,icon:"❄️",desc:"Service & repair"},
 {name:"Fridge Repair",fee:149,icon:"🧊",desc:"Cooling problems"},
 {name:"RO Service",fee:99,icon:"💧",desc:"Filter & water purifier"},
 {name:"Geyser Repair",fee:149,icon:"🚿",desc:"Heating & installation"},
 {name:"Induction Repair",fee:149,icon:"🍳",desc:"Cooktop repair"},
 {name:"Washing Machine",fee:199,icon:"🧺",desc:"Wash & spin issues"}
];
const TECHS=[
 {name:"Amit Kumar",skill:"AC, Fridge",city:"Begusarai",phone:"Demo contact",available:true},
 {name:"Ravi Kumar",skill:"RO, Geyser",city:"Patna",phone:"Demo contact",available:true},
 {name:"Suresh Kumar",skill:"AC, Fridge, Induction",city:"Begusarai",phone:"Demo contact",available:false}
];
const $=s=>document.querySelector(s);
let selected=SERVICES[0];
let bookings=JSON.parse(localStorage.getItem("gharcare_bookings")||"[]");
let technicians=JSON.parse(localStorage.getItem("gharcare_techs")||"null")||TECHS;
let deferredInstall=null;
function save(){localStorage.setItem("gharcare_bookings",JSON.stringify(bookings));localStorage.setItem("gharcare_techs",JSON.stringify(technicians))}
function toast(msg){const el=$("#toast");el.textContent=msg;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),2400)}
function renderServices(){
 $("#serviceGrid").innerHTML=SERVICES.map((s,i)=>`<button class="service-card ${s.name===selected.name?"selected":""}" data-service="${i}"><span class="service-icon">${s.icon}</span><b>${s.name}</b><small>From ₹${s.fee}</small><small>${s.desc}</small></button>`).join("");
 document.querySelectorAll("[data-service]").forEach(b=>b.addEventListener("click",()=>{selected=SERVICES[+b.dataset.service];renderServices();$("#selectedServiceLabel").textContent=selected.name;$("#selectedFee").textContent="₹"+selected.fee}));
}
function renderCustomer(){
 const el=$("#customerBookings");
 if(!bookings.length){el.innerHTML='<p class="muted">No bookings on this device yet. Your booking requests will appear here.</p>';return}
 el.innerHTML=bookings.slice().reverse().map(b=>`<div class="booking-item"><div><b>${escapeHtml(b.id)} · ${escapeHtml(b.service)}</b><p>${escapeHtml(b.customer)} · ${escapeHtml(b.city)} · ${escapeHtml(b.date)}</p><p>Technician: ${escapeHtml(b.technician||"To be assigned")}</p></div><span class="status ${b.status.replace(" ","")}">${escapeHtml(b.status)}</span></div>`).join("");
}
function renderAdmin(){
 $("#adminView").innerHTML=`<div class="admin-list">${bookings.length?bookings.slice().reverse().map(b=>`<div class="admin-row"><div><b>${escapeHtml(b.id)} · ${escapeHtml(b.service)}</b><p>${escapeHtml(b.customer)} · ${escapeHtml(b.city)} · Fee ₹${b.fee}</p><p>Technician: ${escapeHtml(b.technician||"Not assigned")}</p><div class="admin-controls"><select data-assign="${b.id}"><option value="">Assign technician</option>${technicians.map(t=>`<option ${b.technician===t.name?"selected":""}>${escapeHtml(t.name)}</option>`).join("")}</select><select data-status="${b.id}">${["Pending","Assigned","In Progress","Completed","Cancelled"].map(s=>`<option ${b.status===s?"selected":""}>${s}</option>`).join("")}</select></div></div><span class="status ${b.status.replace(" ","")}">${b.status}</span></div>`).join(""):'<p class="muted">No booking requests yet. Create a test booking above.</p>'}</div>`;
 document.querySelectorAll("[data-assign]").forEach(x=>x.addEventListener("change",()=>{const b=bookings.find(b=>b.id===x.dataset.assign);if(b){b.technician=x.value;b.status=x.value?"Assigned":"Pending";save();renderAll();toast("Technician assignment updated")}}));
 document.querySelectorAll("[data-status]").forEach(x=>x.addEventListener("change",()=>{const b=bookings.find(b=>b.id===x.dataset.status);if(b){b.status=x.value;save();renderAll();toast("Booking status updated")}}));
}
function renderTechs(){
 $("#techView").innerHTML=`<div class="admin-list">${technicians.map((t,i)=>`<div class="tech-card"><strong>${escapeHtml(t.name)}</strong><small>${escapeHtml(t.skill)} · ${escapeHtml(t.city)}</small><p><span class="status ${t.available?"Completed":"Pending"}">${t.available?"Available":"Busy / Unavailable"}</span></p><button class="btn btn-light" data-toggle-tech="${i}">Toggle availability</button></div>`).join("")}</div>`;
 document.querySelectorAll("[data-toggle-tech]").forEach(b=>b.addEventListener("click",()=>{technicians[+b.dataset.toggleTech].available=!technicians[+b.dataset.toggleTech].available;save();renderTechs();renderAdmin();toast("Technician availability updated")}));
}
function renderAll(){renderCustomer();renderAdmin();renderTechs()}
function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
$("#bookingForm").addEventListener("submit",e=>{
 e.preventDefault();const f=new FormData(e.currentTarget);const id="GH"+Date.now().toString().slice(-6);
 const b={id,customer:f.get("name"),phone:f.get("phone"),city:f.get("city"),address:f.get("address"),date:f.get("date"),time:f.get("time"),issue:f.get("issue"),service:selected.name,fee:selected.fee,status:"Pending",technician:""};
 bookings.push(b);save();renderAll();
 $("#bookingResult").classList.remove("hidden");$("#bookingResult").innerHTML=`<b>Booking request saved on this device.</b><br>Reference: <strong>${id}</strong><br>Service: ${escapeHtml(selected.name)} · Indicative inspection fee ₹${selected.fee}<br><small>This is a demo request only. No technician has been notified and no payment was taken.</small>`;
 e.currentTarget.reset();$("#bookingResult").scrollIntoView({behavior:"smooth",block:"center"});
});
$("#refreshBookings").addEventListener("click",()=>{renderCustomer();toast("Bookings refreshed")});
document.querySelectorAll(".tab").forEach(btn=>btn.addEventListener("click",()=>{document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x===btn));$("#adminView").classList.toggle("hidden",btn.dataset.tab!=="admin");$("#techView").classList.toggle("hidden",btn.dataset.tab!=="technicians")}));
$("#dateInput").min=new Date().toISOString().slice(0,10);
window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();deferredInstall=e;$("#installBtn").classList.remove("hidden")});
$("#installBtn").addEventListener("click",async()=>{if(!deferredInstall)return;deferredInstall.prompt();await deferredInstall.userChoice;deferredInstall=null;$("#installBtn").classList.add("hidden")});
if("serviceWorker" in navigator && location.protocol!=="file:"){window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}))}
renderServices();renderAll();
