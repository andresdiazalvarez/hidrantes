const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const empty = v => v == null || v === "" || (Array.isArray(v) && !v.length);
const labels = {cantidad:"Número", modelo:"Tipo", numeroSerie:"Otro 1",fechaFabricacion:"Otro 2",
 fechaProximoRetimbrado:"Otro 3",ubicacion:"Ubicación",defectos:"Defectos",visto:"Visto"};
function pictures(r) {
 return [...new Set([...(r.photos || []), ...(r.extra || [])].filter(Boolean))];
}
function combine(source, destination, history, fill, choose) {
 const next=structuredClone(destination);
 const byId=new Map(next.map(r=>[r.id,r]));
 const counts={added:0,updated:0,same:0};
 for(const src of source){
   const dst=byId.get(src.id);
   if(!dst){next.push(structuredClone(src)); counts.added++; continue;}
   const old=JSON.stringify(dst);
   const base=history.get(src.id);
   function part(a,b,prev,keys,title){
     for(const key of keys){
       const x=a[key], y=b[key];
       if(equal(x,y) || x===undefined) continue;
       if(fill){ if(empty(y) && !empty(x)) b[key]=x; continue; }
       const known=prev && Object.hasOwn(prev,key);
       if(known && equal(x,prev[key])) continue;
       const conflict=known ? !equal(y,prev[key]) : !empty(y);
       if(!conflict || choose(src,title+(labels[key]||key),x,y)) b[key]=x;
     }
     const photos=pictures(b);
     for(const photo of pictures(a)) if(!photos.includes(photo)) photos.push(photo);
     if(photos.length!==pictures(b).length){
       b.photos=[photos[0]||"",photos[1]||""];
       b.extra=photos.slice(2);
     }
   }
   part(src,dst,base,[...fields,"defectos","visto"],"");
   if(src.cabinet && !dst.cabinet) dst.cabinet=structuredClone(src.cabinet);
   else if(src.cabinet) part(src.cabinet,dst.cabinet,base?.cabinet,["cantidad","observaciones","defectos"],"Armario · ");
   counts[old===JSON.stringify(dst)?"same":"updated"]++;
 }
 return {next,counts};
}
// Solo los campos coincidentes pasan a ser la nueva referencia común.
function checkpoint(source,next,history){
 const map=new Map(next.map(r=>[r.id,r]));
 for(const a of source){
   const b=map.get(a.id), ref=history.get(a.id)||{};
   function mark(x,y,o){
     for(const key of [...fields,"defectos","visto"]) if(equal(x[key],y[key])) o[key]=x[key];
   }
   mark(a,b,ref);
   if(a.cabinet && b.cabinet) mark(a.cabinet,b.cabinet,ref.cabinet ||= {});
   history.set(a.id,ref);
 }
 return [...history];
}

const cloud = (() => {
 const path="/rest/v1/hidrantes_projects";
 let session, project, busy=false, mode="", projects=[];
 const dialog=$("cloud"), status=$("status"), list=$("projects");
 const message=t=>status.textContent=t;
 async function api(endpoint,method="GET",data){
   if(session && Date.now()>session.until && !endpoint.startsWith("/auth/")){
     await authenticate("refresh_token",{refresh_token:session.refresh_token});
   }
   const auth=endpoint.startsWith("/auth/");
   const headers={apikey:onlineConfig.publishableKey,"Content-Type":"application/json"};
   if(!auth){
     if(!session) throw Error("Inicia sesión.");
     headers.Authorization="Bearer "+session.access_token;
     headers.Prefer="return=representation";
   }
   let res;
   try {res=await fetch(onlineConfig.url+endpoint,{method,headers,body:JSON.stringify(data),signal:AbortSignal.timeout(120000)});}
   catch {throw Error("Sin respuesta del servidor. Comprueba internet y vuelve a intentarlo.");}
   if(!res.ok){
     if(res.status===401 || auth){session=null; throw Error("Revisa tu correo y contraseña o vuelve a iniciar sesión.");}
     throw Error(({409:"Ya existe ese nombre de proyecto.",404:"Comprueba el SQL de Hidrantes.",413:"Proyecto demasiado grande. Divide las fichas en proyectos más pequeños."})[res.status]||"Error de Supabase "+res.status);
   }
   return res.json();
 }
 async function authenticate(grant,data){
   const result=await api("/auth/v1/token?grant_type="+grant,"POST",data);
   session={...result,until:Date.now()+1000*(result.expires_in-60)};
 }
 async function run(fn){
   if(busy)return;
   busy=true; dialog.querySelector("section").inert=true; message("Procesando…");
   try{await fn();}catch(e){message(e.message);}
   finally{
     busy=false; dialog.querySelector("section").inert=false;
     $("login").hidden=!!session; $("manager").hidden=!session;
     $("quit").hidden=ONLINE && !project;
   }
 }
 const meta="?select=id,name,revision";
 async function refresh(id){
   projects=await api(path+meta+"&order=name");
   list.replaceChildren();
   if(mode!=="pull") list.add(new Option("Nuevo proyecto",""));
   projects.forEach(p=>list.add(new Option(p.name,p.id)));
   if(id)list.value=id;
   controls();
   message(!list.length?"No hay proyectos disponibles.":"");
 }
 function controls(){
   $("newName").hidden=!!list.value || mode==="pull";
   $("manage").hidden=!ONLINE || !list.value;
   $("strategy").hidden=mode!=="pull";
   $("go").disabled=!list.length;
   $("go").textContent=ONLINE?(list.value?"Abrir proyecto":"Crear y abrir"):mode==="push"?"Enviar":"Traer";
 }
 function open(action){
   mode=action;
   $("heading").textContent=ONLINE?"Mis proyectos":action==="pull"?"Traer de Hidrantes Online":"Enviar a Hidrantes Online";
   $("projectName").value="";
   $("policy").value="fill";
   dialog.showModal();
   run(async()=>session?refresh(project?.id):message(""));
 }
 async function change(p,data){
   const [saved]=await api(path+meta+"&id=eq."+p.id+"&revision=eq."+p.revision,data?"PATCH":"DELETE",
     data?{...data,revision:p.revision+1}:undefined);
   if(!saved)throw Error("El proyecto cambió en otro dispositivo. Vuelve a abrirlo antes de guardar.");
   return saved;
 }
 async function save(rows){
   if(!project || !session) throw Error("Vuelve a iniciar sesión en Proyectos.");
   document.querySelector("main").inert=true;
   try{project=await change(project,{records:rows});}
   finally{document.querySelector("main").inert=false;}
 }
 function activate(p,rows){
   project=p; records=rows.map(cleanRecord);
   $("projectBar").hidden=!p; $("projectTitle").textContent=p?.name||"";
   currentEquipmentType=""; showView("type"); updateStats();
   if(p)dialog.close();
 }
 const selected=()=>projects.find(p=>p.id===list.value);
 async function get(p){
   const [result]=await api(path+"?id=eq."+p.id+"&revision=eq."+p.revision);
   if(!result)throw Error("El proyecto ha cambiado. Actualiza la lista.");
   return result.records.map(cleanRecord);
 }
 async function execute(){
   let p=selected();
   const name=p?.name || $("projectName").value.trim();
   if(!name)throw Error("Escribe un nombre de proyecto.");
   if(ONLINE){
     const rows=p?await get(p):[];
     if(!p)[p]=await api(path+meta,"POST",{name,records:[]});
     activate(p,rows);return;
   }
   const pull=mode==="pull", fill=pull && $("policy").value==="fill";
   if(!confirm((pull?"Traer de ":"Enviar todas las fichas y fotos a ")+(p?"":"nuevo proyecto ")+ "«"+name+"»"+(pull?(fill?" (solo vacíos)":" (aplicar correcciones)"):"")+"?"))return message("Cancelado.");
   const remote=p?await get(p):[];
   const source=pull?remote:records, dest=pull?records:remote;
   if(!source.length)throw Error("No hay fichas para transferir.");
   const key=id=>"hidrantes-sync:"+session.user.id+":"+id;
   const history=new Map(p?JSON.parse(localStorage.getItem(key(p.id))||"[]"):[]);
   function choose(r,field,x,y){
     const show=v=>Array.isArray(v)?v.join(", ")||"(vacío)":typeof v==="boolean"?(v?"Sí":"No"):v||"(vacío)";
     const answer=prompt(["Conflicto en "+name,[r.cliente,r.edificio,r.modelo,r.cantidad].join(" · "),field,
       "1. Móvil: "+show(pull?y:x),"2. Online: "+show(pull?x:y),"Escribe 1 o 2. Cancelar detiene la transferencia."].join("\n"));
     if(!["1","2"].includes(answer))throw Error("Transferencia cancelada sin guardar cambios.");
     return answer===(pull?"2":"1");
   }
   const {next,counts:c}=combine(source,dest,history,fill,choose);
   if(!p)[p]=await api(path+meta,"POST",{name,records:next});
   else if(c.added+c.updated){
     if(pull){await writeState(next); records=next; updateStats();}
     else p=await change(p,{records:next});
   }
   let report=name+" · Añadidas: "+c.added+" · Actualizadas: "+c.updated+" · Sin cambios: "+c.same;
   try{localStorage.setItem(key(p.id),JSON.stringify(checkpoint(source,next,history)));}
   catch{report+=". Sin espacio para guardar la referencia de conflictos.";}
   try{await refresh(p.id);}catch{report+=". Actualiza la lista.";}
   message(report);
 }
 $("login").onsubmit=e=>{e.preventDefault();run(async()=>{
   const password=$("password").value; $("password").value="";
   await authenticate("password",{email:$("email").value.trim(),password});
   await refresh();
 });};
 list.onchange=controls;
 $("reloadProjects").onclick=()=>run(()=>refresh(list.value));
 $("go").onclick=()=>run(execute);
 $("quit").onclick=()=>dialog.close();
 dialog.oncancel=e=>{if(busy || ONLINE&&!project)e.preventDefault();};
 $("logout").onclick=()=>{session=null; projects=[]; list.replaceChildren(); $("login").reset();
   if(ONLINE){activate(null,[]);$("recordForm").reset();$("recordsBody").replaceChildren();$("correctivosPreview").replaceChildren();}
   run(()=>message("Sesión cerrada."));};
 $("rename").onclick=()=>run(async()=>{
   const p=selected(), name=prompt("Nuevo nombre",p.name)?.trim();
   if(!name)return message("Cancelado.");
   const saved=await change(p,{name});
   if(project?.id===p.id){project.name=name;if(project.revision===p.revision)project=saved;$("projectTitle").textContent=name;}
   await refresh(p.id);
 });
 $("removeProject").onclick=()=>run(async()=>{
   const p=selected();
   if(!confirm("¿Eliminar definitivamente «"+p.name+"» con todas sus fichas y fotos online?"))return message("Cancelado.");
   await change(p); if(project?.id===p.id)activate(null,[]);
   await refresh();
 });
 $("projectExcel").onclick=()=>run(async()=>{
   const p=selected();await downloadExcel(null,await get(p),p.name); message("Excel generado.");
 });
 $("push").onclick=()=>open("push"); $("pull").onclick=()=>open("pull");
 $("myProjects").onclick=()=>open("projects");
 return {open,save};
})();
