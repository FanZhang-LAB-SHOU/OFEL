/* Busuanzi counts the snapshot requests too. Subtract the recorded reads from both
   sets of running totals before calculating differences between observations. */
const MoreData = (() => {
  'use strict';
  const DAY=86400000,BEIJING=8*3600000;
  const beijingDate=ms=>new Date(ms+BEIJING).toISOString().slice(0,10);
  const shift=(date,days)=>new Date(Date.parse(date+'T00:00:00Z')+days*DAY).toISOString().slice(0,10);
  const isCount=value=>Number.isSafeInteger(value)&&value>=0;
  function snapshots(store) {
    const list=Array.isArray(store?.snapshots)?store.snapshots:[];
    return list.filter(s=>{
      if(!/^\d{4}-\d{2}-\d{2}$/.test(s?.date))return false;
      const date=Date.parse(s.date+'T00:00:00Z');
      return Number.isFinite(date)&&shift(s.date,0)===s.date&&isCount(s.reads)
        &&isCount(s.site_pv)&&isCount(s.site_uv)&&s.site_pv>=s.site_uv&&s.site_uv>=s.reads;
    }).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0);
  }
  function parseLive(text) {
    const textValue=String(text??'').trim();
    if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(textValue))return null;
    const count=Number(textValue.replace(/,/g,''));
    return isCount(count)?count:null;
  }
  function counter(value,recorded,reads) {
    const current=isCount(value)&&(recorded===undefined||value>=recorded);
    const total=current?value:recorded;
    return {value:isCount(total)?total-reads:null,current};
  }
  function difference(start,end) {
    if(!start||!end||end.reads<start.reads)return null;
    const delta=(end.site_pv-end.reads)-(start.site_pv-start.reads);
    return isCount(delta)?delta:null;
  }
  // Fourteen Beijing dates ending today; past days come from consecutive snapshots, today from the live total.
  function series(store,live,now=Date.now(),visitors=null) {
    const today=beijingDate(now),list=snapshots(store).filter(s=>s.date<=today);
    const byDate=new Map(list.map(s=>[s.date,s])),latest=list.at(-1);
    const days=Array.from({length:14},(_,i)=>shift(today,i-13));
    const reads=latest?.reads??0;
    const pv=counter(live,latest?.site_pv,reads),uv=counter(visitors,latest?.site_uv,reads);
    const current=pv.current?{site_pv:live,reads}:null;
    const values=days.map((day,i)=>difference(byDate.get(day),day===today?current:byDate.get(days[i+1])));
    // Only shorten the window when tracking itself began within the past week.
    // Intermediate gaps are OK for the aggregate if its endpoints and counters are sound.
    const tracking=list[0]?.date??null,start=tracking>days[7]?tracking:days[7];
    const window=list.filter(s=>s.date>=start);
    const reset=window.some((s,i)=>i>0&&difference(window[i-1],s)===null);
    const week=reset?null:difference(byDate.get(start),current);
    return {today,days,values,todayVisits:values[13],week,tracking,latest,pv,uv};
  }
  function frameHeight(event,origin,source) {
    const height=event.data?.height;
    return event.origin===origin&&event.source===source&&event.data?.type==='ofel-world-height'&&Number.isFinite(height)&&height>=320&&height<=20000?Math.ceil(height):null;
  }
  function reelDigits(number) {
    if(!Number.isSafeInteger(number)||number<0)return null;
    return String(number).padStart(6,'0').split('').map(Number);
  }
  return {beijingDate,shift,snapshots,parseLive,series,frameHeight,reelDigits};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=MoreData;
