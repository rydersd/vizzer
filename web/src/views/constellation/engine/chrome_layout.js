import "./state.js"; // runs first

// Keep fixed search and rail chrome below the title bar even when controls wrap.
const CHROME_SEARCH_GAP=12;
const CHROME_RAIL_GAP=10;
function chromeMetrics(topBottom,searchHeight){
  const chromeBottom=Math.max(0,topBottom),searchTop=chromeBottom+CHROME_SEARCH_GAP;
  return{chromeBottom,searchTop,railTop:searchTop+Math.max(0,searchHeight)+CHROME_RAIL_GAP};
}
function syncChromeMetrics(){
  const top=document.getElementById('top'),search=document.getElementById('search');
  if(!top||typeof top.getBoundingClientRect!=='function')return null;
  // The runner strip sits under the header; everything else starts below both.
  const runners=document.getElementById('runners')?.getBoundingClientRect?.();
  const topBottom=Math.max(top.getBoundingClientRect().bottom||0,runners?.height?runners.bottom:0);
  const searchHeight=search&&typeof search.getBoundingClientRect==='function'
    ?search.getBoundingClientRect().height||0:0;
  const metrics=chromeMetrics(topBottom,searchHeight),root=document.documentElement;
  const notice=document.getElementById('questionattention')?.getBoundingClientRect?.();
  const noticeSpace=notice?.height?innerHeight-notice.top+CHROME_RAIL_GAP:0;
  root?.style?.setProperty('--attention-space',`${noticeSpace}px`);
  root?.style?.setProperty('--chrome-bottom',`${metrics.chromeBottom}px`);
  root?.style?.setProperty('--search-top',`${metrics.searchTop}px`);
  root?.style?.setProperty('--rail-top',`${metrics.railTop}px`);
  return metrics;
}

export { syncChromeMetrics };
