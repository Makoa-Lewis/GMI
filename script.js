(function(){
  /* A short copy of each form also goes to Contact Requests in the admin portal. Only the answers listed
     here are copied: financial need, phone numbers and schools of younger students stay in the email.
     The name and email of a child who may be under 13 stay out of the portal too.
     The email is what counts, so if this copy fails nobody is stopped. */
  var COPIED={
    "contact":["contact",["topic","message"]],
    "cohort-application":["cohort",["school","year","major","roles","skills","why","availability"]],
    "student-application":["student",["grade","instrument","experience","support","goals"]],
    "member-interest":["member",["class_year","major","music_background","areas","hours_per_month","start","why"]],
    "network-interest":["partner",["interest_type","organization","website","location","students_served","interests","student_needs"]]
  };
  function copyToPortal(form,fd){
    var c=COPIED[form.getAttribute("name")];
    if(!c||fd.get("_honey"))return;
    var get=function(k){return String(fd.get(k)||"").trim()};
    var lines=c[1].filter(get).map(function(k){var l=k.replace(/_/g," ");return l.charAt(0).toUpperCase()+l.slice(1)+": "+get(k)});
    fetch("https://dmxeapehjtkcwfvnqyle.supabase.co/functions/v1/contact-form",{method:"POST",keepalive:true,headers:{"Content-Type":"application/json"},body:JSON.stringify({
      form:c[0],name:get("name")||get("guardian_name"),email:get("email"),message:lines.join("\n").slice(0,6000),
      details:c[0]==="student"&&!/^(5|6|7)th/.test(get("grade"))?{first_name:get("student_name").split(" ")[0],student_email:get("student_email"),instrument:get("instrument"),guardian_name:get("guardian_name")}:{}
    })}).catch(function(){});
  }

  var header=document.querySelector(".site-header");
  if(header){function onScroll(){header.classList.toggle("scrolled",window.scrollY>8)}
  window.addEventListener("scroll",onScroll,{passive:true});onScroll();}

  var btn=document.getElementById("menu-btn"),links=document.getElementById("nav-links");
  if(btn&&links){function setMenu(open){links.classList.toggle("open",open);btn.setAttribute("aria-expanded",open);btn.setAttribute("aria-label",open?"Close menu":"Open menu")}
  btn.addEventListener("click",function(){setMenu(!links.classList.contains("open"))});
  links.addEventListener("click",function(e){if(e.target.closest("a"))setMenu(false)});}

  if(document.getElementById("contact-form")){
  document.querySelectorAll("[data-topic]").forEach(function(a){
    a.addEventListener("click",function(){var s=document.getElementById("f-topic");for(var i=0;i<s.options.length;i++){if(s.options[i].text===a.dataset.topic){s.selectedIndex=i}}});
  });

  var copyBtn=document.getElementById("copy-email"),email=document.getElementById("email");
  copyBtn.addEventListener("click",function(){
    var done=function(t){copyBtn.textContent=t;setTimeout(function(){copyBtn.textContent="Copy"},1600)};
    if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(email.textContent).then(function(){done("Copied")},sel)}else{sel()}
    function sel(){var r=document.createRange();r.selectNodeContents(email);var s=getSelection();s.removeAllRanges();s.addRange(r);done("Selected")}
  });

  var form=document.getElementById("contact-form"),status=document.getElementById("form-status"),send=document.getElementById("f-send");
  form.addEventListener("input",function(){status.textContent="";status.className="form-status"});
  form.addEventListener("submit",function(e){
    e.preventDefault();
    var name=form.elements["name"].value.trim(),mail=form.elements["email"].value.trim(),msg=form.elements["message"].value.trim();
    status.className="form-status err";
    if(!name){status.textContent="Add your name.";form.elements["name"].focus();return}
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)){status.textContent="Enter a valid email address.";form.elements["email"].focus();return}
    if(!msg){status.textContent="Write a message.";form.elements["message"].focus();return}
    send.disabled=true;status.className="form-status";status.textContent="Sending…";
    var cfd=new FormData(form);cfd.set("_replyto",mail);
    fetch("https://formsubmit.co/ajax/info@globalmusicinitiative.org",{method:"POST",headers:{"Accept":"application/json"},body:cfd})
      .then(function(r){if(!r.ok)throw new Error(r.status);return r.json()}).then(function(j){if(j&&String(j.success)==="false")throw new Error(j.message);copyToPortal(form,cfd);status.className="form-status ok";status.textContent="Thanks, "+name.split(" ")[0]+". Your message was sent.";form.reset()})
      .catch(function(){status.className="form-status err";status.textContent="The message couldn't be sent from here. Email us at info@globalmusicinitiative.org instead."})
      .then(function(){send.disabled=false});
  });
  }

  var af=document.getElementById("apply-form");
  if(af){
    var ast=document.getElementById("apply-status"),asend=document.getElementById("a-send");
    af.addEventListener("input",function(e){var f=e.target.closest(".field");if(f)f.classList.remove("invalid");ast.textContent="";ast.className="form-status"});
    af.addEventListener("submit",function(e){
      e.preventDefault();
      var bad=null;
      af.querySelectorAll("[required]").forEach(function(el){
        var ok=el.type==="checkbox"?el.checked:el.value.trim()!=="";
        if(ok&&el.type==="email")ok=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(el.value.trim());
        var f=el.closest(".field");if(f)f.classList.toggle("invalid",!ok);
        if(!ok&&!bad)bad=el;
      });
      if(bad){ast.className="form-status err";ast.textContent=bad.id==="a-consent"?"Please check the box at the end to confirm.":"Please fill in the highlighted fields.";bad.focus();return}
      asend.disabled=true;ast.className="form-status";ast.textContent="Submitting…";
      var fd=new FormData(af),roles=fd.getAll("roles");fd.delete("roles");fd.append("roles",roles.join(", "));
      fd.set("_replyto",af.elements["email"].value.trim());
      fetch("https://formsubmit.co/ajax/info@globalmusicinitiative.org",{method:"POST",headers:{"Accept":"application/json"},body:fd})
        .then(function(r){if(!r.ok)throw new Error(r.status);return r.json()}).then(function(j){if(j&&String(j.success)==="false")throw new Error(j.message);copyToPortal(af,fd);var n=af.elements["name"].value.trim().split(" ")[0];af.reset();ast.className="form-status ok";ast.textContent="Thank you, "+n+". Your application was received. We'll be in touch soon."})
        .catch(function(){ast.className="form-status err";ast.textContent="Your application couldn't be sent. Please try again, or email info@globalmusicinitiative.org."})
        .then(function(){asend.disabled=false});
    });
  }

  var mf=document.getElementById("member-interest-form");
  if(mf){
    var mst=document.getElementById("member-status"),msend=document.getElementById("mt-send");
    mf.addEventListener("input",function(e){var f=e.target.closest(".field");if(f)f.classList.remove("invalid");mst.textContent="";mst.className="form-status"});
    mf.addEventListener("submit",function(e){
      e.preventDefault();
      var bad=null;
      mf.querySelectorAll("[required]").forEach(function(el){
        var ok=el.value.trim()!=="";
        if(ok&&el.type==="email")ok=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(el.value.trim());
        var f=el.closest(".field");if(f)f.classList.toggle("invalid",!ok);
        if(!ok&&!bad)bad=el;
      });
      if(bad){mst.className="form-status err";mst.textContent="Please fill in the highlighted fields.";bad.focus();return}
      msend.disabled=true;mst.className="form-status";mst.textContent="Sending…";
      var fd=new FormData(mf),areas=fd.getAll("areas");fd.delete("areas");fd.append("areas",areas.join(", "));
      fd.set("_replyto",mf.elements["email"].value.trim());
      fetch("https://formsubmit.co/ajax/info@globalmusicinitiative.org",{method:"POST",headers:{"Accept":"application/json"},body:fd})
        .then(function(r){if(!r.ok)throw new Error(r.status);return r.json()}).then(function(j){if(j&&String(j.success)==="false")throw new Error(j.message);copyToPortal(mf,fd);var n=mf.elements["name"].value.trim().split(" ")[0];mf.reset();mst.className="form-status ok";mst.textContent="Thank you, "+n+". You're on the list, and we'll reach out before the program begins."})
        .catch(function(){mst.className="form-status err";mst.textContent="Your form couldn't be sent. Please try again, or email info@globalmusicinitiative.org."})
        .then(function(){msend.disabled=false});
    });
  }

  /* generic forms (data-gmi-form): validate, join checkbox groups, send */
  document.querySelectorAll("form[data-gmi-form]").forEach(function(gf){
    var st=gf.querySelector(".form-status"),sb=gf.querySelector("[type=submit]");
    gf.addEventListener("input",function(e){var f=e.target.closest(".field");if(f)f.classList.remove("invalid");st.textContent="";st.className="form-status"});
    gf.addEventListener("submit",function(e){
      e.preventDefault();
      var bad=null;
      gf.querySelectorAll("[required]").forEach(function(el){
        var ok=el.type==="checkbox"?el.checked:el.value.trim()!=="";
        if(ok&&el.type==="email")ok=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(el.value.trim());
        var f=el.closest(".field");if(f)f.classList.toggle("invalid",!ok);
        if(!ok&&!bad)bad=el;
      });
      if(bad){st.className="form-status err";st.textContent=bad.type==="checkbox"?"Please check the box at the end to confirm.":"Please fill in the highlighted fields.";bad.focus();return}
      sb.disabled=true;st.className="form-status";st.textContent="Submitting…";
      var fd=new FormData(gf),seen={};
      gf.querySelectorAll("input[type=checkbox]").forEach(function(c){
        if(c.name==="consent"||seen[c.name])return;seen[c.name]=1;
        var v=fd.getAll(c.name);fd.delete(c.name);fd.append(c.name,v.join(", ")||"None selected");
      });
      var em=gf.elements["email"];if(em)fd.set("_replyto",em.value.trim());
      fetch("https://formsubmit.co/ajax/info@globalmusicinitiative.org",{method:"POST",headers:{"Accept":"application/json"},body:fd})
        .then(function(r){if(!r.ok)throw new Error(r.status);return r.json()}).then(function(j){if(j&&String(j.success)==="false")throw new Error(j.message);copyToPortal(gf,fd);gf.reset();st.className="form-status ok";st.textContent=gf.dataset.success||"Thank you. Your form was sent."})
        .catch(function(){st.className="form-status err";st.textContent="Your form couldn't be sent. Please try again, or email info@globalmusicinitiative.org."})
        .then(function(){sb.disabled=false});
    });
  });

  /* pre-select the contact topic from links like index.html?topic=Partnering#contact */
  var topicSel=document.getElementById("f-topic"),qt=new URLSearchParams(location.search).get("topic");
  if(topicSel&&qt){for(var ti=0;ti<topicSel.options.length;ti++){if(topicSel.options[ti].text===qt)topicSel.selectedIndex=ti}}

  document.querySelectorAll(".yt").forEach(function(b){
    b.addEventListener("click",function(){
      var f=document.createElement("iframe");
      f.className="yt-frame";
      f.src="https://www.youtube-nocookie.com/embed/"+b.dataset.id+"?autoplay=1&rel=0";
      f.title=b.getAttribute("aria-label").replace("Play video: ","");
      f.allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
      f.allowFullscreen=true;
      b.replaceWith(f);
    });
  });
})();

/* expandable sidebar: one list of pages, added to every page with the site header */
(function(){
  var nav=document.querySelector(".site-header .nav");
  if(!nav||!window.HTMLDialogElement)return;
  var groups=[
    ["About GMI",[["Home","index.html"],["How it works","how.html"],["Founder","makoa.html"],["Team","team.html"]]],
    ["Our work",[["Nepal Project","nepal.html"],["Chapters and cohorts","chapters.html"],["Hubs and partners","network.html"],["Try the Hulili preview","index.html#roadmap"]]],
    ["Get involved",[["Apply as a student","join.html"],["Become a member","member.html"],["2027 Nepal cohort","apply.html"],["Sponsors and investors","partners.html"],["Contact","index.html#contact"]]],
    ["Log in",[["Student log in","portal/"],["Chapter log in","portal/#chapter"],["Admin log in","portal/#admin"]]]
  ];
  var here=location.pathname.split("/").pop()||"index.html";
  if(!/\./.test(here))here+=".html";
  var bar=document.createElement("dialog");
  bar.className="side";bar.id="side";bar.setAttribute("aria-label","Explore the site");
  bar.innerHTML='<div class="side-top"><strong>Explore GMI</strong><button type="button" class="side-close" aria-label="Close menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><nav aria-label="All pages">'+
    groups.map(function(g){return "<h2>"+g[0]+"</h2><ul>"+g[1].map(function(l){return '<li><a href="'+l[1]+'"'+(l[1]===here?' aria-current="page"':"")+">"+l[0]+"</a></li>"}).join("")+"</ul>"}).join("")+
    '</nav><a class="side-small" href="privacy.html">Privacy</a>';
  document.body.appendChild(bar);
  var open=document.createElement("button");
  open.type="button";open.className="side-open";open.setAttribute("aria-haspopup","dialog");open.setAttribute("aria-label","Explore the site");
  open.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
  nav.insertBefore(open,nav.firstChild);
  nav.classList.add("has-side");
  open.addEventListener("click",function(){bar.showModal();document.documentElement.classList.add("side-lock")});
  bar.addEventListener("close",function(){document.documentElement.classList.remove("side-lock")});
  bar.addEventListener("click",function(e){if(e.target===bar||e.target.closest(".side-close")||e.target.closest("a"))bar.close()});
})();

/* social links: add ["Instagram","https://..."] here and it shows in every footer. Empty shows nothing. */
(function(){
  var social=[["Instagram","https://www.instagram.com/globalmusic.initiative/"]];
  var box=document.querySelector(".foot > div");
  if(!box||!social.length)return;
  var row=document.createElement("nav");
  row.className="social";row.setAttribute("aria-label","GMI on social media");
  social.forEach(function(s){var a=document.createElement("a");a.href=s[1];a.textContent=s[0];a.rel="me noopener";row.appendChild(a)});
  box.appendChild(row);
})();
