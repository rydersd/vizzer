// The view last used for a project in this browser. The first view of the page comes from here.
const lastViewKey=scope=>`vizzer:last-view:${scope}`;

function storedView(scope){
  try{return localStorage.getItem(lastViewKey(scope));}catch(_){return null;}
}

/** The view to open, and the address to put in place of an absent one. An address always wins over what is stored. */
function firstView(hash,stored,routes){
  const address=hash.replace(/^#/,'');
  if(!address&&stored!=='constellation'&&routes.has(stored))return{view:stored,address:`#${stored}`};
  const named=address.split('?')[0];
  return{view:routes.has(named)?named:'constellation',address:null};
}

/** An address that points at something, such as a story or a journey's step, is a link and changes nothing. */
function rememberView(scope,view,hash){
  if(hash.includes('?'))return;
  try{localStorage.setItem(lastViewKey(scope),view);}catch(_){/* It opens on the map next time. */}
}

export { firstView, rememberView, storedView };
