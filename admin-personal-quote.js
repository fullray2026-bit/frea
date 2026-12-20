(function () {
  'use strict';
  const money=(n,c='TWD')=>(c==='JPY'?'¥':'NT$')+Number(n).toLocaleString('zh-TW',{maximumFractionDigits:2});
  function read(card){
    const num=(key,round=true)=>{const n=Number(card.querySelector('[data-quote-'+key+']')?.value);return Number.isFinite(n)?Math.max(0,round?Math.round(n):n):0;};
    const units=[...card.querySelectorAll('[data-quote-unit]')].map(i=>Math.max(0,Math.round(Number(i.value)||0)));
    const quantities=[...card.querySelectorAll('[data-quote-unit]')].map(i=>Math.max(1,Math.round(Number(i.closest(".personal-quote-row").querySelector("[data-item-quantity]")?.value ?? i.dataset.quantity)||1)));
    const lines=units.map((v,i)=>v*quantities[i]);const subtotal=lines.reduce((a,b)=>a+b,0);
    const rate=num('rate',false),domestic=num('domestic'),fees=num('fees'),shipping=window.FreaFreight.amount(card),international=shipping.net,taiwan=num('taiwan'),other=num('other');
    const japan=card.dataset.serviceDirection==='tw_to_jp';
    const sourceCurrency=japan?'TWD':'JPY', currency=japan?'JPY':'TWD';
    const unitCurrencies=[...card.querySelectorAll('[data-quote-unit]')].map(i=>{const c=i.closest('.personal-quote-row').querySelector('[data-quote-currency]')?.value;return ['TWD','JPY'].includes(c)?c:sourceCurrency;});
    const sourceSubtotal=lines.reduce((n,v,i)=>n+(unitCurrencies[i]===sourceCurrency?v:0),0);
    const directSubtotal=lines.reduce((n,v,i)=>n+(unitCurrencies[i]===currency?v:0),0);
    const deduction=num('deduction'),deductionLabel=card.querySelector('[data-quote-deduction-label]')?.value.trim()||'減項';
    const deductionCurrency=card.querySelector('[data-quote-deduction-currency]')?.value||currency;
    const sourceDeduction=deductionCurrency===sourceCurrency?deduction:0,directDeduction=deductionCurrency===currency?deduction:0;
    return {freight:card.querySelector('.freight')?.freightState,shipping,deduction,deductionLabel,deductionCurrency,sourceDeduction,directDeduction,japan,currency:japan?'JPY':'TWD',sourceCurrency:japan?'TWD':'JPY',units,quantities,lines,unitCurrencies,subtotal:sourceSubtotal,directSubtotal,rate,domestic,fees,international,taiwan,other,total:Math.round((sourceSubtotal+domestic-sourceDeduction)*rate+directSubtotal+fees+international+taiwan+other-directDeduction)};
  }
  function validate(card,allowIncomplete=false){
    for(const input of card.querySelectorAll('[data-item-name],[data-item-spec],[data-item-quantity]')){
      if(!input.checkValidity() || (input.matches('[data-item-name]') && !input.value.trim())){input.reportValidity();input.focus();return false;}
    }
    for(const input of card.querySelectorAll('.personal-quote-sheet input[type="number"]')){
      if(!input.checkValidity()){input.reportValidity();return false;}
      if(!Number.isFinite(Number(input.value))){input.focus();return false;}
    }
    if(!allowIncomplete && (!card.querySelector('[data-quote-unit]') || [...card.querySelectorAll('[data-quote-unit]')].some(i=>i.value==='') || ((read(card).subtotal+read(card).domestic+read(card).sourceDeduction)>0 && read(card).rate<=0))){
      window.alert('請先填寫所有商品單價及大於 0 的匯率，再產生報價單。');return false;
    }
    if(read(card).deduction>0 && !card.querySelector('[data-quote-deduction-label]')?.value.trim()){window.alert('請填寫減項說明。');return false;}
    if(read(card).total<0){window.alert('減項超過報價總額，請調整金額。');return false;}
    if(read(card).total>2147483647){window.alert('報價金額超出可儲存範圍，請確認輸入數值。');return false;}
    return true;
  }

  function footerNotes(q,ja) {
    const {sourceCurrency:src,currency:cur,japan,freight:f}=q;
    const from=japan?'台灣':'日本',to=japan?'日本':'台灣';
    const formula=ja?[
      '（'+src+' 商品小計＋'+(japan?'台湾':'日本')+'国内送料－同通貨の値引き）× 換算レート＋'+cur+' 商品小計＋関税・手数料＋国際送料',
      '＋'+(japan?'日本':'台湾')+'国内送料＋その他－決済通貨の値引き。合計は'+(japan?'日本円':'台湾ドル')+'で、小数点以下を四捨五入します。'
    ]:[
      '（'+src+' 商品小計＋'+from+'國內運費－同幣別減項）× 匯率＋'+cur+' 商品小計＋關稅及手續費＋國際運費',
      '＋'+to+'國內運費＋其他－結算幣別減項。總金額以'+(japan?'日圓':'新台幣')+'計算，四捨五入至整元。'
    ];
    const rules=[];
    if(japan||!f||f.manual||!f.base||!f.step||!f.rate){
      rules.push(ja?'国際送料は費用明細に記載の金額をご確認ください。':'國際運費以費用明細所列的'+(japan?'日圓':'新台幣')+'金額為準。');
    }else{
      const base=f.base/1000,step=f.step/1000;
      const price=kg=>'NT$'+(kg*f.rate).toLocaleString('zh-TW',{maximumFractionDigits:3});
      if(ja){
        rules.push('最初の '+base+' kg までは '+price(base)+'、以降 '+step+' kg ごとに '+price(step)+' を加算します。',
          '超過分は '+step+' kg 単位で切り上げます。実重量には外箱と梱包材を含みます。');
      }else{
        rules.push('首重 '+base+' 公斤 '+price(base)+'，未滿 '+base+' 公斤以 '+base+' 公斤計費。續重每 '+step+' 公斤加收 '+price(step)+'，',
          '不足 '+step+' 公斤以 '+step+' 公斤計費。包裹實重包含外箱及必要保護包材。');
      }
      if(f.volume&&f.factor){
        const divisor=f.factor.toLocaleString('zh-TW');
        rules.push(ja?'容積重量（kg）＝縦 × 横 × 高さ（cm）÷ '+divisor+'。実重量と容積重量の大きい方を適用します。':
          '材積重量（kg）＝長 × 寬 × 高（cm）÷ '+divisor+'，包裹實重與材積重量取較大者計費。');
      }
    }
    return [[ja?'計算方法':'報價方式',formula],[ja?'国際送料':'國際運費',rules]];
  }

  async function render(request,q){
    await document.fonts.ready;
    const japan=request.service_direction==='tw_to_jp', ja=request.contact_language==='ja';
    const source=japan?'TWD':'JPY', currency=japan?'JPY':'TWD';
    const translations={'代購報價單':'購入代行お見積書','報價編號：':'見積番号：','報價日期：':'見積日：','報價方：':'発行元：','客戶姓名：':'お客様名：','電話：':'電話：','收件地址：':'お届け先：','商品名稱／規格':'商品名／仕様','數量':'数量','單價 ':'単価 ','小計 ':'小計 ','規格：':'仕様：','費用明細':'費用明細','商品小計':'商品小計','日本國內運費':'日本国内送料','台灣國內運費':'台湾国内送料','匯率':'換算レート','商品與運費換算':'商品・送料の換算額','商品與日本運費換算':'商品・日本送料の換算額','關稅及手續費':'関税および手数料','國際運費':'国際送料','其他':'その他','報價總金額':'お見積もり合計','計算方式：':'計算方法：','商品與台灣運費換算':'商品・台湾送料の換算額','總金額以新台幣計算，四捨五入至整元。':'合計は台湾ドルで、小数点以下を四捨五入します。','總金額以日圓計算，四捨五入至整元。':'合計は日本円で、小数点以下を四捨五入します。','付款方式：福岡銀行 ATM 日圓匯款。報價確認後提供帳戶資訊，確認入帳後安排採購。':'お支払い：福岡銀行への日本円ATM振込。口座情報はお見積もり確認後にご案内し、入金確認後に購入を手配します。','請確認報價內容並同意購買後再匯款。':'見積内容をご確認・ご承諾のうえ、お振り込みください。'};
    const tr=value=>{let valueText=String(value??'');if(!ja)return valueText;for(const [a,b] of Object.entries(translations).sort((a,b)=>b[0].length-a[0].length))valueText=valueText.replaceAll(a,b);return valueText;};
    const pages=[];let canvas,ctx,y;
    const W=1240,H=1754,L=64,R=1176,bottom=1630;
    const ink='#4b3d32',muted='#958475',line='#dfd4c8';
    const font=(size=23,bold=false)=>{ctx.font=(bold?'600 ':'400 ')+size+'px "Microsoft JhengHei", "Noto Sans TC", sans-serif';};
    const text=(str,x,yy,size=23,color=ink,align='left')=>{font(size);ctx.fillStyle=color;ctx.textAlign=align;ctx.fillText(tr(str),x,yy);ctx.textAlign='left';};
    const wrap=(str,width,size=23)=>{font(size);const lines=[];let current='';for(const ch of tr(str??'—')){if(ch==='\n'){lines.push(current);current='';continue;}if(ctx.measureText(current+ch).width>width&&current){lines.push(current);current='';}current+=ch;}lines.push(current);return lines;};
    const rule=()=>{ctx.strokeStyle=line;ctx.beginPath();ctx.moveTo(L,y);ctx.lineTo(R,y);ctx.stroke();};
    const newPage=()=>{canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;ctx=canvas.getContext('2d');ctx.fillStyle='#fffdf9';ctx.fillRect(0,0,W,H);ctx.font='64px Georgia, serif';ctx.fillStyle=ink;ctx.fillText('fréa',L,102);text('代購報價單',R,78,32,ink,'right');text('PERSONAL SHOPPING QUOTATION',R,110,16,muted,'right');y=140;rule();y=174;if(pages.length){text('報價編號：'+request.request_number,L,y,20);y+=30;}pages.push(canvas);};
    const ensure=h=>{if(y+h>bottom)newPage();};
    const paragraph=(str,size=22,color=ink)=>{for(const ln of wrap(str,R-L,size)){ensure(26);text(ln,L,y,size,color);y+=26;}};
    const tableHead=()=>{ensure(60);ctx.fillStyle=ink;ctx.fillRect(L,y-24,R-L,46);text('商品名稱／規格',L+14,y+7,21,'#fff');text('數量',735,y+7,21,'#fff','right');text('單價 ',940,y+7,21,'#fff','right');text('小計 ',R-14,y+7,21,'#fff','right');y+=54;};
    newPage();
    function infoRow(cells){const lines=cells.map(c=>wrap(c[0],c[2],20));const height=Math.max(...lines.map(x=>x.length))*27;ensure(height);cells.forEach((c,i)=>lines[i].forEach((ln,j)=>text(ln,c[1],y+j*27,20)));y+=height+10;}
    infoRow([['報價日期：'+new Date().toLocaleDateString(ja?'ja-JP':'zh-TW',{timeZone:'Asia/Taipei'}),L,460],['報價編號：'+request.request_number,L+500,612]]);
    infoRow([['客戶姓名：'+(request.customer_name||'—'),L,270],['電話：'+(request.phone||'—'),L+290,310],['Email：'+(request.email||'—'),L+620,492]]);
    if(request.delivery_address?.address_line)paragraph('收件地址：'+[request.delivery_address.recipient,request.delivery_address.recipient_phone,request.delivery_address.postal_code,request.delivery_address.region,request.delivery_address.city,request.delivery_address.address_line].filter(Boolean).join(' '),20);y+=18;
    tableHead();
    (request.items||[]).forEach((item,index)=>{
      const names=wrap((index+1)+'. '+(item.name||'未填商品名稱')+(item.specification?'｜'+item.specification:''),610,22);
      let first=true;
      while(names.length){if(y+70>bottom){newPage();tableHead();}const count=Math.max(1,Math.min(names.length,Math.floor((bottom-y-20)/28)));const chunk=names.splice(0,count);
        chunk.forEach((ln,j)=>text(ln,L+14,y+j*28,22));
        if(first){text(q.quantities[index],735,y,22,ink,'right');text(money(q.units[index],q.unitCurrencies[index]),940,y,22,ink,'right');text(money(q.lines[index],q.unitCurrencies[index]),R-14,y,22,ink,'right');first=false;}
        y+=chunk.length*28+8;rule();y+=26;
      }
    });
    // Reserve the notes only on the final sheet, keeping the total with its cost rows.
    const notes=footerNotes(q,ja).map(([title,lines])=>[title,lines.flatMap(line=>wrap(line,R-L-108,18))]);
    const footerY=1604-26*notes.reduce((n,[,lines])=>n+lines.length,0);
    const origin=japan?'台灣':'日本',destination=japan?'日本':'台灣';
    const costs=[['商品小計（'+currency+'）',money(q.directSubtotal,currency)],['商品小計（'+source+'）',money(q.subtotal,source)],[origin+'國內運費（'+source+'）',money(q.domestic,source)],['匯率（'+source+' → '+currency+'）',String(q.rate)],['商品與運費換算（'+currency+'）',money((q.subtotal+q.domestic-q.sourceDeduction)*q.rate,currency)],['關稅及手續費（'+currency+'）',money(q.fees,currency)],['國際運費'+(q.shipping.percent===100?'':ja?' '+(100-q.shipping.percent)+'%引':q.shipping.percent===90?' 九折':' 八折')+'（'+currency+'）',money(q.international,currency)],[destination+'國內運費（'+currency+'）',money(q.taiwan,currency)],['其他（'+currency+'）',money(q.other,currency)]];
    const orderedCosts=[costs[0],costs[1],costs[5],costs[2],costs[6],costs[3],costs[7],costs[4],costs[8]];
    if(q.deduction>0)orderedCosts.push(['減項：'+q.deductionLabel+'（'+q.deductionCurrency+'）','−'+money(q.deduction,q.deductionCurrency)]);
    let costHeight=44+90+(japan?104:0);
    for(let i=0;i<orderedCosts.length;i+=2){
      costHeight+=Math.max(...orderedCosts.slice(i,i+2).map(c=>wrap(c[0],365,20).length))*26+12;
    }
    if(y+costHeight>footerY-12)newPage();
    y+=8;text('費用明細',L,y,25);y+=36;
    for(let i=0;i<orderedCosts.length;i+=2){const pair=orderedCosts.slice(i,i+2),labels=pair.map(c=>wrap(c[0],365,20));const h=Math.max(...labels.map(x=>x.length))*26+12;ensure(h);pair.forEach((c,j)=>{const x=L+j*570;labels[j].forEach((ln,k)=>text(ln,x+10,y+k*26,20));text(c[1],x+530,y,20,ink,'right');});y+=h;}
    ensure(90);y+=10;ctx.fillStyle=ink;ctx.fillRect(L,y-24,R-L,64);text('報價總金額（'+currency+'）',L+18,y+17,26,'#fff');text(money(q.total,q.currency),R-18,y+17,32,'#fff','right');y+=80;
    if(japan){paragraph('付款方式：福岡銀行 ATM 日圓匯款。報價確認後提供帳戶資訊，確認入帳後安排採購。',19,muted);paragraph('請確認報價內容並同意購買後再匯款。',19,muted);}
    y=footerY;rule();y+=40;
    for(const [label,lines] of notes){
      font(18,true);ctx.fillStyle='#675446';ctx.fillText(label,L,y);
      for(const ln of lines){text(ln,L+108,y,18,'#796858');y+=26;}
      y+=12;
    }
    pages.forEach((p,i)=>{ctx=p.getContext('2d');if(i<pages.length-1){y=1672;rule();}text('fréa  |  www.thefrea.com',L,1704,18,muted);text((i+1)+' / '+pages.length,R,1704,18,muted,'right');});
    return pages;
  }

  // Embed the exact preview pages in an A4 PDF; Chinese glyphs remain identical on every device.
  function pdf(pages){
    const enc=new TextEncoder(),objects=[];const str=s=>enc.encode(s);
    const join=parts=>{const result=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let offset=0;for(const p of parts){result.set(p,offset);offset+=p.length;}return result;};
    const kids=pages.map((_,i)=>(3+i*3)+' 0 R').join(' ');
    objects.push(str('<< /Type /Catalog /Pages 2 0 R >>'),str('<< /Type /Pages /Kids ['+kids+'] /Count '+pages.length+' >>'));
    pages.forEach((canvas,i)=>{const id=3+i*3;const jpeg=Uint8Array.from(atob(canvas.toDataURL('image/jpeg',0.95).split(',')[1]),c=>c.charCodeAt(0));const commands='q 595.28 0 0 841.89 0 0 cm /Im0 Do Q';
      objects.push(str('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 '+(id+1)+' 0 R >> >> /Contents '+(id+2)+' 0 R >>'));
      objects.push(join([str('<< /Type /XObject /Subtype /Image /Width '+canvas.width+' /Height '+canvas.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>\nstream\n'),jpeg,str('\nendstream')]));
      objects.push(str('<< /Length '+commands.length+' >>\nstream\n'+commands+'\nendstream'));
    });
    const parts=[str('%PDF-1.4\n')],offsets=[0];let offset=parts[0].length;
    objects.forEach((o,i)=>{offsets.push(offset);const part=join([str((i+1)+' 0 obj\n'),o,str('\nendobj\n')]);parts.push(part);offset+=part.length;});
    parts.push(str('xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+offset+'\n%%EOF'));
    return new Blob(parts,{type:'application/pdf'});
  }
  function download(pages,number){const url=URL.createObjectURL(pdf(pages));const a=document.createElement('a');a.href=url;a.download='frea-報價單-'+String(number).replace(/[^a-zA-Z0-9_-]/g,'_')+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
  async function open(request,q,direct){
    const pages=await render(request,q);if(direct){download(pages,request.request_number);return;}
    document.getElementById('personalQuotePreview')?.close();document.getElementById('personalQuotePreview')?.remove();
    const dialog=document.createElement('dialog');dialog.id='personalQuotePreview';dialog.className='personal-quote-preview';dialog.setAttribute('aria-label','代購報價單預覽');
    const toolbar=document.createElement('div');toolbar.className='personal-preview-toolbar';
    const title=document.createElement('span');title.textContent='報價單預覽｜依目前輸入內容產生，請另按「儲存變更」保存訂單。';toolbar.append(title);
    const dl=document.createElement('button');dl.type='button';dl.textContent='下載 PDF';dl.onclick=()=>download(pages,request.request_number);toolbar.append(dl);
    const close=document.createElement('button');close.type='button';close.textContent='關閉';close.onclick=()=>dialog.close();toolbar.append(close);dialog.append(toolbar);
    for(const [i,canvas] of pages.entries()){canvas.setAttribute('role','img');canvas.setAttribute('aria-label','報價單 '+request.request_number+' 第 '+(i+1)+' 頁，總金額 '+money(q.total,q.currency));dialog.append(canvas);}
    const active=document.activeElement;dialog.addEventListener('close',()=>{dialog.remove();active?.focus();},{once:true});document.body.append(dialog);dialog.showModal();close.focus();
  }
  window.FreaPersonalQuote={read,validate,open};
})();


// Shipping inputs are stored with the quote. Never recalculate an existing fee on load.
window.FreaFreight = (() => {
  const field = (key, title, value, max=1000000, step=1) =>
    '<label>'+title+'<input data-freight="'+key+'" type="number" inputmode="'+(step===1?'numeric':'decimal')+'" min="'+step+'" max="'+max+'" step="'+step+'" value="'+(Number.isFinite(value)?value:'')+'"></label>';
  function item(value) {
    return '<div class="freight-item">'+field('grams','單件重 (g)',value)+'<small data-line-weight></small></div>';
  }
  function amount(card) {
    const original=Math.max(0,Math.round(Number(card.querySelector('[data-quote-international]')?.value)||0));
    const value=Number(card.querySelector('[data-freight-discount]')?.value);
    const percent=[80,90].includes(value)?value:100;
    return {original,percent,net:Math.round(original*percent/100)};
  }
  function panel(quote, japan) {
    const s=quote.freight_v1||{};
    const manual=japan || (quote.freight_v1?s.manual!==false:quote.international_shipping_twd!=null && quote.international_shipping_twd!=='');
    return '<section aria-label="國際運費" class="freight '+(japan?'freight-jpy':'')+'" data-manual="'+manual+'" data-saved="'+!!quote.freight_v1+'">'+
      '<div class="freight-grid freight-main"><label>商品合計 (g)<output data-weight-sum></output></label>'+
      field('parcel','包裹實重 (g)',s.parcel_g)+
      (japan?'':'<label>計費重量<output data-billed></output></label>')+
      '<label class="freight-discount">運費優惠<select data-freight-discount>'+
      [[100,'不折扣'],[90,'九折'],[80,'八折']].map(([value,label])=>'<option value="'+value+'"'+(s.fee_percent===value?' selected':'')+'>'+label+'</option>').join('')+
      '</select></label><label>折後運費<output data-net-fee></output></label>'+
      (japan?'':'<button type="button" data-auto-freight></button>')+'</div>'+
      (japan?'<span data-freight-info>手動計費</span>':
      '<label class="freight-toggle"><input type="checkbox" data-volume '+(s.volume?'checked':'')+'>材積計算</label>'+
      '<div class="freight-grid" data-dimensions hidden>'+field('length','外箱長 (cm)',s.length,10000,0.1)+field('width','外箱寬 (cm)',s.width,10000,0.1)+field('height','外箱高 (cm)',s.height,10000,0.1)+field('factor','材積係數',s.factor??6000)+
      '<label>材積重量<output data-cubic></output></label><label>採用重量<output data-source></output></label></div>'+
      '<details><summary aria-label="本單運費設定">⚙ 設定</summary><div class="freight-grid freight-rates">'+field('rate','每公斤 (NT$)',s.rate??250)+field('base','首重 (g)',s.base??1000)+field('step','續重單位 (g)',s.step??500)+'<span data-freight-info></span></div></details>')+
      '<div class="freight-summary" role="alert"></div></section>';
  }
  function refresh(card, target) {
    const box=card.querySelector('.freight');
    if(!box)return;
    const japan=card.dataset.serviceDirection==='tw_to_jp';
    const fee=card.querySelector('[data-quote-international]');
    const button=box.querySelector('[data-auto-freight]');
    const volume=!!box.querySelector('[data-volume]')?.checked;
    const get=k=>box.querySelector('[data-freight="'+k+'"]');
    const num=i=>i&&i.value!==''&&i.validity.valid?i.valueAsNumber:null;
    if(!japan){
      if(target===fee)box.dataset.manual='true';
      if(target===button){
        if(!num(get('parcel')) && !Array.from(card.querySelectorAll('[data-freight="grams"]')).some(num)){
          get('parcel').focus();
          box.querySelector('.freight-summary').textContent='請先輸入包裹或商品重量，原運費已保留。';
          return;
        }
        box.dataset.manual='false';
      }
      const dims=box.querySelector('[data-dimensions]');
      dims.hidden=!volume;
      dims.querySelectorAll('input').forEach(i=>i.disabled=!volume);
    }
    const manual=box.dataset.manual==='true';
    let sum=0,complete=true;
    const weights=Array.from(card.querySelectorAll('[data-item-index]'),row=>{
      const g=num(row.querySelector('[data-freight="grams"]'));
      const line=g*num(row.querySelector('[data-item-quantity]'));
      row.querySelector('[data-line-weight]').textContent=line?line+' g':'';
      sum+=line;
      if(!line)complete=false;
      return g;
    });
    box.querySelector('[data-weight-sum]').textContent=complete&&sum?sum:weights.some(Boolean)?'未填齊':'—';
    const parcel=num(get('parcel')), actual=parcel||(complete?sum:0);
    const state={weights,parcel_g:parcel,manual,volume};
    let message='台灣寄日本 · 運費手動輸入日圓';
    let invalid='';
    if(!japan){
      for(const k of ['rate','base','step','length','width','height','factor'])state[k]=num(get(k));
      const {rate,base,step,length,width,height,factor}=state;
      const kg=g=>(g/1000).toLocaleString('zh-TW',{maximumFractionDigits:6})+' kg';
      const hasWeight=!!(parcel||weights.some(Boolean)||volume||box.dataset.requireWeight);
      if(!manual&&(parcel||weights.some(Boolean)))box.dataset.requireWeight='true';
      if(manual&&fee.value===''&&(hasWeight||target===fee||target===button))invalid='請輸入手動運費，免運請填 0';
      else if(!rate||!base||!step)invalid='請填寫有效的公斤單價、首重及續重單位';
      else if(volume&&!(length&&width&&height&&factor))invalid='請填齊外箱長寬高及材積係數';
      else if(!actual&&hasWeight&&!manual)invalid='請填齊單件重量，或輸入包裹實重或手動運費';
      const cubic=volume&&!invalid?Math.round(length*10)*Math.round(width*10)*Math.round(height*10)/factor:0;
      const chargeable=Math.max(actual,cubic);
      const billed=actual&&!invalid?base+Math.ceil(Math.max(0,chargeable-base)/step)*step:0;
      const total=Math.round(billed*rate/1000);
      if(!manual && total>2147483647)invalid='運費過高，請核對尺寸及係數';
      if(!manual && target && !target.matches('[data-freight-discount]'))fee.value=billed&&!invalid?total:'';
      button.disabled=!manual;
      button.textContent=manual?'手動 · 恢復自動':'自動';
      button.title=manual?'按此恢復自動計費':'直接修改國際運費即可切換為手動計費';
      message=rate&&base&&step?'每公斤 NT$'+rate+' · 首重 '+kg(base)+' · 續重每 '+kg(step)+' 進位':'';
      state.billed_g=manual?null:billed||null;
      state.volume_g=volume&&cubic?cubic:null;
      box.querySelector('[data-billed]').textContent=billed&&!invalid?(manual?'試算 ':'')+kg(billed):'—';
      box.querySelector('[data-cubic]').textContent=cubic?kg(cubic):'—';
      box.querySelector('[data-source]').textContent=!billed||invalid?'—':cubic>actual?'材積重':parcel?'包裹實重':'商品合計';
      box.querySelector('.freight-summary').textContent=invalid;
      fee.setCustomValidity(invalid);
    }
    box.querySelector('[data-freight-info]').textContent=message;
    if(target && (box.dataset.saved==='true'||target.closest('.freight,.freight-item')||target===fee))box.dataset.saved='true';
    const shipping=amount(card);
    state.original_fee=fee.value===''?null:shipping.original;
    state.fee_percent=shipping.percent;
    box.querySelector('[data-net-fee]').textContent=fee.value===''||!fee.validity.valid?'—':(japan?'¥':'NT$')+shipping.net.toLocaleString('zh-TW');
    box.freightState=state;
  }
  function details(card) {
    const box=card.querySelector('.freight');
    return box?.dataset.saved==='true'?{freight_v1:box.freightState}:{};
  }
  return {item,panel,refresh,details,amount};
})();
