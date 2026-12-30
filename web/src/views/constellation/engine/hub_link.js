// The hub is optional: the title links to it only while the service knows a running one.
const HUB_LINK_POLL_MS=10000;
async function refreshHubLink(){
  const title=document.getElementById('title');
  if(!title||document.hidden)return;
  let url='';
  try{const response=await fetch('/api/project-hub',{headers:{accept:'application/json'}});if(response.ok)url=(await response.json()).url;}catch(_error){/* no service, no link */}
  let link=document.getElementById('hublink');
  if(!url){link?.remove();return;}
  if(!link){link=document.createElement('a');link.id='hublink';link.textContent='Projects';title.prepend(link);}
  link.href=url;
}
function startHubLink(){if(typeof SERVED!=='undefined'&&!SERVED)return;refreshHubLink();setInterval(refreshHubLink,HUB_LINK_POLL_MS);addEventListener('visibilitychange',refreshHubLink);}

export { startHubLink };
