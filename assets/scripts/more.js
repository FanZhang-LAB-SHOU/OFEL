(() => {
  'use strict';
  const root=document.querySelector('[data-more-stats]');if(!root)return;
  const M=MoreData,fmt=value=>value===null||value===undefined?'—':value.toLocaleString('en-US');
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const counter=root.querySelector('[data-visit-reels]'),counterText=root.querySelector('[data-visit-accessible]');
  let lastTotal;
  function animateTotal(total) {
    root.querySelector('[data-stat="total"]').textContent=fmt(total);
    if(total===lastTotal)return;lastTotal=total;
    counter.replaceChildren();counterText.textContent=total===null?'Visit count unavailable':`${fmt(total)} recorded visits to OFEL`;
    const digits=M.reelDigits(total);
    if(!digits){counter.textContent='—';return;}
    counter.style.setProperty('--digit-count',digits.length);
    digits.forEach((value,index)=>{
      const reel=document.createElement('span');reel.className='visit-reel';
      const strip=document.createElement('span');strip.className='visit-strip';
      for(let n=0;n<20;n++){const digit=document.createElement('span');digit.textContent=String(n%10);strip.append(digit);}
      reel.append(strip);counter.append(reel);
      if(motion.matches)strip.style.transform=`translateY(-${value*1.15}em)`;
      else requestAnimationFrame(()=>requestAnimationFrame(()=>{strip.style.transition=`transform ${1250+index*85}ms cubic-bezier(.18,.76,.23,1)`;strip.style.transform=`translateY(-${(10+value)*1.15}em)`;}));
    });
  }
  const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  let shownDay=M.beijingDate(Date.now());
  function updateClock(){
    const now=Date.now(),day=M.beijingDate(now);
    root.querySelector('[data-observatory-clock]').textContent=clock.format(now);
    if(day===shownDay)return;
    shownDay=day;
    liveTimedOut=true;
    render();
    if(!refresh.disabled)loadStore(true);
  }
  const frame=root.querySelector('[data-world-frame]');
  window.addEventListener('message',event=>{const height=M.frameHeight(event,location.origin,frame.contentWindow);if(height!==null)frame.style.height=`${height}px`;});
  const requestHeight=()=>frame.contentWindow.postMessage({type:'ofel-world-request-height'},location.origin);
  frame.addEventListener('load',requestHeight);requestHeight();
  const tooltip=root.querySelector('.pulse-tooltip');
  function showTip(element,value,date) {
    tooltip.querySelector('strong').textContent=value;tooltip.querySelector('span').textContent=date;tooltip.hidden=false;
    const a=element.getBoundingClientRect(),b=root.getBoundingClientRect();
    tooltip.style.left=`${Math.max(8,Math.min(a.left-b.left+a.width/2-tooltip.offsetWidth/2,b.width-tooltip.offsetWidth-8))}px`;
    tooltip.style.top=`${a.top-b.top-tooltip.offsetHeight-8}px`;
  }
  const hideTip=()=>{tooltip.hidden=true;};
  const label=day=>new Date(day+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
  function renderDaily(stats) {
    hideTip();
    const chart=root.querySelector('[data-stats-daily]'),table=root.querySelector('[data-stats-daily-table]');chart.replaceChildren();table.replaceChildren();
    const max=Math.max(1,...stats.values.filter(value=>value!==null)),step=10**Math.floor(Math.log10(max)),top=Math.ceil(max/step)*step;
    const cols=document.createElement('div');cols.className='pulse-cols';
    for(const value of [top/2,top].filter(Number.isInteger)){
      const line=document.createElement('span');line.className='pulse-gridline';line.style.bottom=`${value/top*100}%`;const text=document.createElement('small');text.textContent=fmt(value);line.append(text);cols.append(line);
    }
    stats.values.forEach((value,index)=>{
      const day=stats.days[index],col=document.createElement('button');col.type='button';col.className='pulse-col'+(value===null?' is-missing':'');
      const description=value===null?(stats.tracking&&day<stats.tracking?'Before tracking began':'No reading available'):`${fmt(value)} visit${value===1?'':'s'}${index===13?' so far today':''}`;
      col.setAttribute('aria-label',`${label(day)}: ${description}`);
      const bar=document.createElement('span');bar.className='pulse-bar';bar.style.height=value===null?'3px':`${value/top*100}%`;col.append(bar);
      const show=()=>showTip(col,description,label(day));
      col.addEventListener('pointerenter',show);col.addEventListener('focus',show);col.addEventListener('click',show);col.addEventListener('pointerleave',hideTip);col.addEventListener('blur',hideTip);cols.append(col);
      const tr=document.createElement('tr');for(const text of [day,fmt(value)]){const cell=document.createElement('td');cell.textContent=text;tr.append(cell);}table.append(tr);
    });
    const axis=document.createElement('div');axis.className='pulse-axis';for(const index of [0,7,13]){const text=document.createElement('span');text.textContent=label(stats.days[index]);axis.append(text);}chart.append(cols,axis);
  }
  // Worldwide totals arrive from the Busuanzi script into hidden spans; nightly snapshots give the daily figures.
  const worldPV=root.querySelector('[data-worldwide-total]'),worldUV=root.querySelector('[data-worldwide-visitors]');
  const source=root.querySelector('[data-stats-source]').href;
  const status=root.querySelector('[data-stats-status]'),refresh=root.querySelector('[data-refresh-stats]');
  const stamp=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  function recordedAt(snapshot) {
    const ms=Date.parse(snapshot.at);
    return (Number.isFinite(ms)?stamp.format(ms):snapshot.date)+' Beijing time';
  }
  let store=null,storeFailed=false,liveTimedOut=false;
  function render() {
    if(!store&&!storeFailed)return; // Wait for the number of snapshot reads before showing totals.
    const now=Date.now(),day=M.beijingDate(now);
    const live=readPV(day),visitors=readUV(day);
    const stats=M.series(store,live,now,visitors);
    const {pv,uv,latest}=stats,when=latest?recordedAt(latest):null;
    animateTotal(pv.value);
    root.querySelector('[data-stat="visitors"]').textContent=fmt(uv.value);
    root.querySelector('[data-stat="week"]').textContent=fmt(stats.week);
    root.querySelector('[data-stat="today"]').textContent=fmt(stats.todayVisits);
    root.querySelector('[data-visit-source]').textContent=pv.current?'Live · worldwide':when?'As of '+when:'No reading';
    root.querySelector('[data-visitor-source]').textContent=uv.current?'Live · worldwide':when?'As of '+when:'No reading';
    renderDaily(stats);

    const summary=pv.current?'Live visits from around the world.'
      :when?'Recorded visits as of '+when+'.'
      :liveTimedOut?'Visit count unavailable.':'Waiting for the live count…';
    root.querySelector('[data-counter-state]').textContent=summary;
    const notes=[];
    if(storeFailed)notes.push(latest?'Refresh failed. Showing the last loaded snapshot.':'Daily snapshots are temporarily unavailable.');
    if(latest){
      notes.push('Latest snapshot taken '+when+'.');
      if(latest.date!==stats.today)notes.push('Today’s snapshot has not arrived yet.');
      if(stats.days.some((day,i)=>day>=stats.tracking&&day<latest.date&&stats.values[i]===null)){
        notes.push('Gaps mark missing or inconsistent readings.');
      }
    }else if(!storeFailed)notes.push('Daily figures begin with the first snapshot.');
    if((live!==null&&!pv.current)||(visitors!==null&&!uv.current))notes.push('Older live counts were ignored.');
    if(live===null||visitors===null){
      notes.push(liveTimedOut?'Some live counts are unavailable.':'Waiting for live counts…');
    }
    if(storeFailed&&!latest&&(pv.current||uv.current))notes.push('Live counts include automated snapshot requests.');
    status.textContent=notes.join(' ');
  }
  async function loadStore(force=false) {
    refresh.disabled=true;root.querySelector('[data-pulse-panels]').setAttribute('aria-busy','true');
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000);
    try{
      const response=await fetch(force?`${source}?t=${Date.now()}`:source,{cache:force?'no-store':'no-cache',signal:controller.signal});
      if(!response.ok)throw Error('Snapshots unavailable');
      const data=await response.json();
      if(!Array.isArray(data?.snapshots)||(data.snapshots.length&&!M.snapshots(data).length))throw Error('Invalid snapshots');
      store=data;storeFailed=false;
    }catch{storeFailed=true;}
    finally{
      clearTimeout(timeout);
      refresh.disabled=false;root.querySelector('[data-pulse-panels]').setAttribute('aria-busy','false');
    }
    render();
  }
  // The single site-wide script may fill the two counters separately, even after timeout.
  // Re-read its output without issuing another request that would count as a visit.
  function observeCount(node){
    let received=shownDay;
    const observer=new MutationObserver(()=>{received=M.beijingDate(Date.now());render();});
    observer.observe(node,{childList:true,characterData:true,subtree:true});
    return day=>day===received?M.parseLive(node.textContent):null;
  }
  const readPV=observeCount(worldPV),readUV=observeCount(worldUV);
  setTimeout(()=>{
    liveTimedOut=true;
    if(M.parseLive(worldPV.textContent)===null||M.parseLive(worldUV.textContent)===null)render();
  },10000);
  refresh.addEventListener('click',()=>loadStore(true));loadStore();
  updateClock();setInterval(updateClock,1000);
})();
