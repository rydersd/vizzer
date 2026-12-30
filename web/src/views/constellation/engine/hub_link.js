import "./panel.js"; // runs first

// The hub is optional: the title links to it only while the service knows a running one.
const HUB_LINK_POLL_MS=10000;
let hubLinkAsking=false; // one question at a time, so an old answer never replaces a newer one
async function refreshHubLink(){
  const title=document.getElementById('title');
  if(!title||document.hidden||hubLinkAsking)return;
  let url='';
  hubLinkAsking=true;
  try{const response=await fetch('/api/project-hub',{headers:{accept:'application/json'},signal:AbortSignal.timeout(5000)});if(response.ok)url=(await response.json()).url;}catch(_error){/* no service, no link */}
  hubLinkAsking=false;
  let link=document.getElementById('hublink');
  if(!url){link?.remove();return;}
  if(!link){link=document.createElement('a');link.id='hublink';link.textContent='Projects';title.prepend(link);}
  link.href=url;
}
function startHubLink(){if(typeof SERVED!=='undefined'&&!SERVED)return;refreshHubLink();setInterval(refreshHubLink,HUB_LINK_POLL_MS);addEventListener('visibilitychange',refreshHubLink);}

export { startHubLink };
