(function(){
var p=document.getElementById("iap"),bk=document.getElementById("iabk"),ch=document.getElementById("iach"),inp=document.getElementById("iain");
var started=false, sessionId=null, slots={};
function base(){return String(window.ALE_BASE||"").replace(/\/$/,"");}
function add(t,c){var d=document.createElement("div");d.className="m "+c;d.textContent=t;ch.appendChild(d);ch.scrollTop=ch.scrollHeight}
function fail(msg){add(msg||"La guía no responde ahora. El mapa y las fichas siguen funcionando.","g")}
function openFichaId(id){
  try{
    var rows=window.DD||[];
    var d=null;
    for(var i=0;i<rows.length;i++){if(rows[i].id===id){d=rows[i];break}}
    close_();
    if(d&&window.openFicha){window.openFicha(d);return}
    if(window.openMap) window.openMap({focusId:id});
  }catch(_){}
}
function card(t){
  var c=document.createElement("div");c.className="rc";
  var b=document.createElement("b");b.textContent=t.nombre||"";c.appendChild(b);
  var sp=document.createElement("span");
  sp.textContent=[t.texto_sitio||"", t.barrio||""].filter(Boolean).join(" · ");
  c.appendChild(sp);
  var row=document.createElement("div");row.style.display="flex";row.style.gap="8px";row.style.marginTop="8px";row.style.flexWrap="wrap";
  var v=document.createElement("button");v.type="button";v.textContent="Ver ficha";
  v.onclick=function(){openFichaId(t.id)};
  row.appendChild(v);
  if(t.lat&&t.lng){
    var g=document.createElement("a");g.textContent="Cómo llegar";g.href="https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(t.lat+","+t.lng);g.target="_blank";g.rel="noopener";g.style.fontWeight="700";g.style.color="var(--brand)";
    row.appendChild(g);
  }
  c.appendChild(row);
  ch.appendChild(c);ch.scrollTop=ch.scrollHeight;
}
function chipsFrom(opciones, una){
  if(!opciones||!opciones.length)return;
  var d=document.createElement("div");d.className="chips";
  opciones.forEach(function(o){
    var b=document.createElement("button");b.type="button";
    b.textContent=o.texto||o.valor||"";
    b.onclick=function(){say(o.valor||o.texto||"")};
    d.appendChild(b);
  });
  ch.appendChild(d);ch.scrollTop=ch.scrollHeight;
}
function say(t){
  if(!t)return;
  add(t,"u");
  var u=base();
  if(!u){fail();return}
  var ctrl=typeof AbortController!=="undefined"?new AbortController():null;
  var to=setTimeout(function(){try{ctrl&&ctrl.abort()}catch(e){}},4000);
  fetch(u+"/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mensaje:t,session_id:sessionId,slots:slots}),signal:ctrl?ctrl.signal:undefined})
  .then(function(r){
    clearTimeout(to);
    if(r.status===402) throw new Error("tope");
    if(!r.ok) throw new Error("http");
    return r.json();
  })
  .then(function(j){
    sessionId=j.session_id||sessionId;
    slots=j.slots||slots;
    var R=j.respuesta||{};
    if(R.mensaje) add(R.mensaje,"g");
    (R.tarjetas||[]).forEach(card);
    chipsFrom(R.opciones, R.opciones_una);
  })
  .catch(function(e){
    clearTimeout(to);
    if(String(e.message)==="tope") fail("Hoy hemos llegado al tope de la guía. Vuelve mañana.");
    else fail("No he podido hablar con la guía. Prueba más tarde; la web no se ha caído.");
  });
}
function open_(){
  p.classList.add("on");bk.classList.add("on");p.setAttribute("aria-hidden","false");
  if(!started){
    started=true;
    add("Hola. Dime barrio, plan u hora y te miro sitios.","g");
    fetch(base()+"/aviso").then(function(r){return r.ok?r.json():null}).then(function(a){
      if(!a)return;
      var line=a.etiqueta_beta||a.texto_linea||"";
      if(line){var n=document.createElement("div");n.className="m g";n.style.fontSize="12px";n.style.opacity=".8";n.textContent=line;ch.appendChild(n)}
    }).catch(function(){});
  }
}
function close_(){p.classList.remove("on");bk.classList.remove("on");p.setAttribute("aria-hidden","true")}
document.getElementById("nia").addEventListener("click",open_);
document.getElementById("iax").onclick=close_;bk.onclick=close_;
document.getElementById("iaf").onsubmit=function(e){e.preventDefault();var v=inp.value.trim();if(v){inp.value="";say(v)}};
var dk=document.getElementById("iadk"),tg=document.getElementById("iatg");
tg.onclick=function(){var o=dk.classList.toggle("on");tg.textContent=o?"Cerrar ajustes ▾":"Ajustar hora, personas y precio ▴"};
})();
