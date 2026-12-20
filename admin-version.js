(() => {
  'use strict';
  const shell=document.getElementById('adminShell');
  const footer=document.getElementById('adminVersion');
  const panel=footer.querySelector('section'), toggle=footer.querySelector('button');
  const api='https://api.github.com/repos/fullray2026-bit/frea/commits';
  const first=581;
  const initial=[
    [581,'2026/12/20','新增平台版本、更新日期與功能異動紀錄。'],
    [580,'2026/12/20','代購報價單改用精簡頁尾，合併報價與國際運費說明。'],
    [579,'2026/12/20','代購國際運費可選九折或八折，保留原價。'],
    [578,'2026/12/20','調整桌機與手機的運費欄位，收合進階設定。'],
    [577,'2026/12/20','加入商品重量、包裹實重與材積計費，保留手動運費。'],
    [576,'2026/12/19','開放「日本已下單」的未付款代購單線上付款。'],
    [571,'2026/12/19','支援一般訂單與代購訂單合併付款。'],
    [564,'2026/12/19','代購匯率自動帶入台銀日圓即期賣出價加 0.03。'],
    [562,'2026/12/19','更新管理總覽與訂單狀態配色。']
  ];
  const day=iso=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(iso)).split('/').reverse().join('/');
  const shaPattern=/^[0-9a-f]{40}$/;
  const key='frea:admin:release:1';
  let current,loading=false;
  function show(meta){
    current=meta;
    const [build,date]=meta.rows[0];
    footer.querySelector('#releaseNumber').textContent='Version 6.5.'+(build-first)+' · Build '+build;
    footer.querySelector('#releaseDay').textContent='更新於 '+date;
    panel.querySelector('ol').replaceChildren(...meta.rows.map(([n,d,message])=>{
      const row=document.createElement('li');
      for(const [tag,value] of [['time',d],['b','Build '+n],['span',message]]){
        const cell=document.createElement(tag);
        cell.textContent=value;
        row.append(cell);
      }
      return row;
    }));
  }
  function remember(meta){
    show(meta);
    try{localStorage.setItem(key,JSON.stringify(meta));}catch{}
  }
  async function get(url){
    const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-cache',signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Error('release metadata unavailable');
    return response;
  }
  async function refresh(){
    if(loading||shell.hidden)return;
    loading=true;
    try{
      // Pin history to the published Pages revision, even during a deployment.
      let sha='';
      try{sha=(await (await get('admin-revision.json')).json()).revision;}catch{}
      if(!shaPattern.test(sha))sha='main';
      if(current.sha===sha && sha!=='main'){show(current);return;}
      const response=await get(api+'?sha='+sha+'&per_page=1');
      const build=Number(response.headers.get('link')?.match(/[?&]page=(\d+)>; rel="last"/)?.[1]);
      const [head]=await response.json();
      if(!Number.isSafeInteger(build)||build<first||!shaPattern.test(head.sha))throw Error('invalid release');
      const date=day(head.commit.committer.date);
      const summary=c=>c.commit.message.split(/\r?\n/)[0];
      const rows=initial.map(r=>r.slice());
      if(build===first)rows[0][1]=date;
      else{
        rows.unshift([build,date,summary(head)]);
        if(build>first+1){
          show({rows});
          const commits=await (await get(api+'?sha='+head.sha+'&per_page=12')).json();
          commits.slice(1).forEach((c,i)=>{
            const n=build-i-1;
            if(n>first)rows.splice(i+1,0,[n,day(c.commit.committer.date),summary(c)]);
          });
        }
      }
      remember({sha:head.sha,rows:rows.slice(0,12)});
    }catch{
      footer.querySelector('#releaseDay').textContent='上次紀錄 '+current.rows[0][1];
    }finally{loading=false;}
  }
  show({rows:initial});
  try{
    const stored=JSON.parse(localStorage.getItem(key));
    if(stored&&shaPattern.test(stored.sha)&&stored.rows[0][0]>=first)show(stored);
  }catch{}
  toggle.addEventListener('click',()=>{
    panel.hidden=!panel.hidden;
    toggle.setAttribute('aria-expanded',String(!panel.hidden));
    if(!panel.hidden){
      panel.scrollIntoView({block:'nearest'});
      refresh();
    }
  });
  window.addEventListener('pageshow',e=>{if(e.persisted)refresh();});
  new MutationObserver(()=>{if(shell.hidden){panel.hidden=true;toggle.setAttribute('aria-expanded','false');}else refresh();})
    .observe(shell,{attributes:true,attributeFilter:['hidden']});
  refresh();
})();
