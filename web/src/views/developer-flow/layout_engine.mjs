import ELK from 'elkjs/lib/elk-api.js';
import workerSource from 'virtual:elk-worker';

const OPTIONS={algorithms:['layered']};

function blobWorker(){
  // The page is one file, so there is no worker file to point at.
  const url=URL.createObjectURL(new Blob([workerSource],{type:'text/javascript'}));
  try{return new Worker(url);}finally{URL.revokeObjectURL(url);}
}

/** ELK's own stand-in for a worker, run on the page itself: slower, same result. */
function pageWorker(){
  // An inline script, not eval: it works wherever this page's own script did.
  const script=document.createElement('script');
  script.textContent=`(function(){var module={exports:{}},exports=module.exports;${workerSource}
;document.currentScript.elkWorker=module.exports;})()`;
  document.head.append(script);script.remove();
  return new script.elkWorker.Worker();
}

/** Lays out in a worker, or on the page when the browser refuses the worker. */
export function createLayoutEngine({background=blobWorker,onPage=pageWorker}={}){
  let current=null,local=false;
  const start=()=>{
    if(!local){
      try{
        const worker=background();
        const refused=new Promise(resolve=>worker.addEventListener('error',()=>resolve(true)));
        return {elk:new ELK({...OPTIONS,workerFactory:()=>worker}),refused};
      }catch{local=true;}
    }
    return {elk:new ELK({...OPTIONS,workerFactory:onPage}),refused:new Promise(()=>{})};
  };
  return {
    async layout(graph){
      const engine=current||(current=start());
      const outcome=await Promise.race([
        engine.elk.layout(graph).then(result=>({result})),
        engine.refused.then(()=>({refused:true})),
      ]);
      if(!outcome.refused)return outcome.result;
      // A policy can also refuse a worker after it was made; ELK never hears.
      if(current===engine){local=true;current=start();}
      return this.layout(graph);
    },
  };
}
