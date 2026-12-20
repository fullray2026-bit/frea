(function(){
"use strict";
let activeId,latestStatus,dialog,body,controller,sequence=0,opener,previousOverflow;
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=(v,c="TWD")=>["TWD","JPY"].includes(c)?
 (c==="JPY"?"¥":"NT$")+(Number(v)||0).toLocaleString("zh-TW",{maximumFractionDigits:2}):
 new Intl.NumberFormat("zh-TW",{style:"currency",currency:c||"TWD",maximumFractionDigits:2}).format(Number(v)||0);
const statuses={pending_payment:"待付款",payment_review:"對帳中",paid:"已收款",processing:"備貨中",shipped:"已出貨",completed:"已完成",cancelled:"已取消"};
function setup(){
 if(dialog)return;
 dialog=document.createElement("dialog");dialog.className="frea-order-dialog";dialog.setAttribute("aria-labelledby","frea-order-title");
 dialog.innerHTML='<header class="frea-order-dialog-head"><div><small>ORDER DETAILS</small><h2 id="frea-order-title">訂單明細</h2></div><button type="button" aria-label="關閉訂單明細" autofocus>×</button></header><div class="frea-order-dialog-body" aria-live="polite"></div>';
 document.body.appendChild(dialog);body=dialog.querySelector(".frea-order-dialog-body");
 dialog.querySelector("button").onclick=()=>dialog.close();
 dialog.addEventListener("click",e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
 dialog.addEventListener("close",()=>{sequence++;controller?.abort();body.replaceChildren();document.body.style.overflow=previousOverflow;opener?.focus();});
}
async function open(client,id,userId,trigger,kind){
 setup();activeId=kind==='personal'?null:String(id);latestStatus=null;const token=++sequence;controller?.abort();controller=new AbortController();opener=trigger;
 if(!dialog.open){previousOverflow=document.body.style.overflow;document.body.style.overflow="hidden";dialog.showModal();}
 body.innerHTML="<p>正在讀取訂單明細…</p>";
 let timer;
 try{
 const result=await Promise.race([
 (kind==="personal" ? client.from("personal_shopping_requests").select("id,request_number,status,quote_amount,quote_currency,service_direction,payuni_paid_at,created_at,items,quote_details,delivery_address,customer_name,phone,note") : client.from("orders").select("id,order_number,status,total_amount,currency,created_at,recipient_name,recipient_phone,postal_code,shipping_address,tracking_number,order_items(product_name,specification,quantity,unit_price,line_total)")).eq("id",id).eq("user_id",userId).abortSignal(controller.signal).maybeSingle(),
 new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error("timeout"));},15000);})
 ]);
 if(token!==sequence||!dialog.open)return;
 if(result.error||!result.data)throw new Error("unavailable");
 if(kind==="personal"){body.innerHTML=renderPersonal(result.data);return;}
 const o=result.data,c=o.currency||"TWD",items=o.order_items||[],sum=items.reduce((v,i)=>v+Number(i.line_total||0),0);
 const rows=items.map(i=>'<tr><td><strong>'+esc(i.product_name)+'</strong><small>'+esc(i.specification||"")+'</small></td><td>'+esc(i.quantity)+'</td><td>'+esc(money(i.unit_price,c))+'</td><td>'+esc(money(i.line_total,c))+'</td></tr>').join("");
 const delta=Math.round((Number(o.total_amount)-sum)*100)/100;
 body.innerHTML='<div class="frea-order-dialog-meta"><strong>'+esc(o.order_number)+'</strong><p>'+esc(new Intl.DateTimeFormat("zh-TW",{dateStyle:"medium"}).format(new Date(o.created_at)))+' · <span data-live-status>'+esc(latestStatus||statuses[o.status]||o.status)+'</span></p></div>'+
 '<div class="frea-order-table-wrap"><table><caption>訂購商品與費用明細</caption><thead><tr><th>商品／費用項目</th><th>數量</th><th>單價</th><th>小計</th></tr></thead><tbody>'+ (rows||'<tr><td colspan="4">此訂單尚無可顯示的商品明細。</td></tr>')+'</tbody></table></div>'+
 '<div class="frea-order-totals">'+(items.length?'<p><span>明細合計（含已列費用）</span><span>'+esc(money(sum,c))+'</span></p>'+ (delta?'<p><span>訂單金額差額</span><span>'+esc(money(delta,c))+'</span></p>':''):'')+'<p><strong>訂單總額</strong><strong>'+esc(money(o.total_amount,c))+'</strong></p></div>'+
 '<section class="frea-order-recipient"><h3>收件資訊</h3><p>'+esc(o.recipient_name||"未提供")+'<br>'+esc(o.recipient_phone||"")+'<br>'+esc([o.postal_code,o.shipping_address].filter(Boolean).join(" "))+'</p>'+ (o.tracking_number?'<p>出貨單號：'+esc(o.tracking_number)+'</p>':'')+'</section>';
 }catch(e){if(token===sequence&&dialog.open)body.innerHTML='<p>暫時無法讀取這筆訂單，請關閉後再試。</p>';}
 finally{clearTimeout(timer);}
}

function renderPersonal(o){
 const japan=o.service_direction==="tw_to_jp",c=japan?"JPY":"TWD",source=japan?"TWD":"JPY",q=o.quote_details||{},quoted=o.quote_amount!=null;
 const states={new:"新需求",reviewing:"確認中",quoted:"已報價",confirmed:"客人已確認",purchased:japan?"台灣已下單":"日本已下單",shipped:"已寄出",shipped_unpaid:"出貨待匯款",payment_received:"已收款",completed:"已完成",cancelled:"已取消"};
 const items=Array.isArray(o.items)?o.items:[],units=Array.isArray(q.unit_prices)?q.unit_prices:[];
 const valid=v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v));
 const rows=items.map((i,n)=>{const priced=quoted&&valid(units[n]);const itemCurrency=["TWD","JPY"].includes(q.unit_currencies?.[n])?q.unit_currencies[n]:source;return '<tr><td><strong>'+esc(i.name)+'</strong><small>'+esc(i.specification||i.spec||"")+'</small></td><td>'+esc(i.quantity)+'</td><td>'+esc(priced?money(units[n],itemCurrency):"待報價")+'</td><td>'+esc(priced?money(Number(units[n])*Number(i.quantity||1),itemCurrency):"待報價")+'</td></tr>';}).join("");
 const fee=(label,key,currency)=>valid(q[key])?'<p><span>'+esc(label)+'</span><span>'+esc(money(q[key],currency))+'</span></p>':"";
 const addr=o.delivery_address||{};
 return '<div class="frea-order-dialog-meta"><strong>'+esc(o.request_number)+'</strong><p>'+esc(new Intl.DateTimeFormat("zh-TW",{dateStyle:"medium"}).format(new Date(o.created_at)))+' · '+esc(states[o.status]||o.status)+(o.payuni_paid_at&&o.status!=='payment_received'?' · 已收款':'')+'</p><p>自選代購 · '+(japan?"台灣商品 → 寄送日本":"日本商品 → 寄送台灣")+'</p></div>'+
 '<div class="frea-order-table-wrap"><table><caption>代購商品明細（依各項幣別）</caption><thead><tr><th>商品／規格</th><th>數量</th><th>單價</th><th>小計</th></tr></thead><tbody>'+(rows||'<tr><td colspan="4">尚無商品明細。</td></tr>')+'</tbody></table></div>'+
 '<div class="frea-order-totals">'+(quoted?fee(japan?"台灣國內運費":"日本國內運費",japan?"domestic_shipping_twd":"domestic_shipping_jpy",source)+(valid(q.exchange_rate)?'<p><span>匯率（'+source+' → '+c+'）</span><span>'+esc(q.exchange_rate)+'</span></p>':"")+fee("關稅及手續費",japan?"duties_and_fees_jpy":"duties_and_fees_twd",c)+fee("國際運費",japan?"international_shipping_jpy":"international_shipping_twd",c)+fee(japan?"日本國內運費":"台灣國內運費",japan?"japan_shipping_jpy":"taiwan_shipping_twd",c)+fee("其他",japan?"other_fees_jpy":"other_fees_twd",c):"")+
 (quoted&&Number(q.deduction_amount)>0?'<p><span>減項：'+esc(q.deduction_label||'減項')+'</span><span>−'+esc(money(q.deduction_amount,q.deduction_currency||c))+'</span></p>':'')+
 '<p><strong>報價總額</strong><strong>'+esc(quoted?money(o.quote_amount,o.quote_currency||c):"尚未報價")+'</strong></p></div>'+
 '<section class="frea-order-recipient"><h3>收件資訊</h3><p>'+esc(addr.recipient||o.customer_name||"未提供")+'<br>'+esc(o.phone||"")+'<br>'+esc([addr.postal_code,addr.region,addr.city,addr.address_line].filter(Boolean).join(" ")||"尚未提供收件地址")+'</p></section>'+
 (o.note?'<section class="frea-order-recipient"><h3>您的備註</h3><p>'+esc(o.note)+'</p></section>':"");
}

function updateStatus(id,label){
 if(!dialog?.open||String(id)!==activeId)return;
 latestStatus=label;
 const status=body.querySelector("[data-live-status]");
 if(status)status.textContent=label;
}
function comboCard(o,entry){
 const personal=entry.version!==undefined;
 const q=o.quote_details||{}, items=personal?o.items:o.order_items;
 const states={quoted:"已報價",confirmed:"客人已確認",purchased:"日本已下單",shipped_unpaid:"出貨待匯款"};
 if(!items?.length||o.payuni_paid_at||o.payuni_group_ref||
   (personal ? o.request_number!==entry.number||o.updated_at!==entry.version||!states[o.status]||
    o.quote_currency!=="TWD"||o.service_direction!=="jp_to_tw"||o.payuni_group_trade_no||Number(o.quote_amount)!==entry.amount
   : o.order_number!==entry.number||o.status!=="pending_payment"||o.currency!=="TWD"||
    o.payment_proof_path||o.payuni_trade_no||o.payuni_ref||Number(o.total_amount)!==entry.amount))throw Error("changed");
 const line=(k,v,c="")=>'<div class="row '+c+'"><span>'+esc(k)+'</span><b>'+esc(v)+'</b></div>';
 const nt=v=>money(v,"TWD"), yen=v=>money(v,"JPY");
 const sums={JPY:0,TWD:0};
 let priced=true;
 const products=items.map((x,i)=>{
   const c=personal&&q.unit_currencies?.[i]!=="TWD"?"JPY":"TWD";
   const price=personal?q.unit_prices?.[i]:x.unit_price;
   const amount=personal?Number(price)*Number(x.quantity):Number(x.line_total);
   const known=price!=null&&price!==""&&Number.isFinite(amount);
   if(known)sums[c]+=amount;else priced=false;
   return '<div class="item"><strong>'+esc(personal?x.name:x.product_name)+'</strong><div class="muted">'+
    esc(x.specification||x.spec||"")+'</div>'+line((known?money(price,c)+" × ":"數量 ")+x.quantity,known?money(amount,c):"未列單價")+'</div>';
 }).join("");
 let fees="";
 if(personal){
   const jp=Number(q.domestic_shipping_jpy||0), deduction=Number(q.deduction_amount||0);
   const inYen=q.deduction_currency==="JPY";
   const discount=line(q.deduction_label==="運費優惠"?"額外運費折抵":q.deduction_label||"減項","−"+(inYen?yen:nt)(deduction),"saving");
   if(priced&&sums.JPY)fees+=line("商品小計",yen(sums.JPY));
   if(priced&&sums.TWD)fees+=line("台幣商品小計",nt(sums.TWD));
   if(q.domestic_shipping_jpy!=null)fees+=line("日本國內運費",yen(jp));
   if(inYen&&deduction>0)fees+=discount;
   if(priced&&q.exchange_rate>0&&(sums.JPY||jp))fees+=line("商品與日本運費換算 × "+q.exchange_rate,nt((sums.JPY+jp-(inYen?deduction:0))*q.exchange_rate));
   if(q.duties_and_fees_twd!=null)fees+=line("關稅及手續費",nt(q.duties_and_fees_twd));
   const f=q.freight_v1, ship=Number(q.international_shipping_twd);
   const label=({80:"八折",90:"九折"})[f?.fee_percent];
   if(label&&Number(f.original_fee)>ship){
     fees+=line("國際運費",nt(f.original_fee))+line("國際運費"+label,"−"+nt(f.original_fee-ship),"saving");
   }else if(q.international_shipping_twd!=null)fees+=line("國際運費",nt(ship));
   if(!inYen&&deduction>0)fees+=discount;
   if(q.taiwan_shipping_twd!=null)fees+=line("台灣國內運費",nt(q.taiwan_shipping_twd));
   if(Number(q.other_fees_twd))fees+=line("其他",nt(q.other_fees_twd));
 }else if(priced){
   fees=line("明細合計（含已列費用）",nt(sums.TWD));
   const delta=Math.round((entry.amount-sums.TWD)*100)/100;
   if(delta)fees+=line("訂單金額差額",nt(delta));
 }
 return '<article><div class="cap"><h3>'+esc(entry.number)+'</h3><div class="muted">'+
   esc(new Date(o.created_at).toLocaleDateString("zh-TW",{timeZone:"Asia/Taipei"}))+"　·　"+
   esc(personal?states[o.status]:statuses[o.status])+'</div></div>'+products+'<div class="fees">'+fees+'</div>'+
   line("訂單小計",nt(entry.amount),"subtotal")+'</article>';
}
let reviewDialog;
function closeReview(){reviewDialog?.close();}
async function review(client,uid,entries,trigger,unchanged,proceed){
 if(reviewDialog?.open)return;
 const d=document.createElement("dialog"), abort=new AbortController();
 reviewDialog=d;
 d.id="comboDialog";d.setAttribute("aria-labelledby","comboTitle");
 d.innerHTML='<div class="row head"><div><small>ORDER DETAILS</small><h2 id="comboTitle">合併付款明細</h2></div><button type="button" autofocus aria-label="關閉明細">×</button></div>'+
 '<div class="body" aria-live="polite">正在讀取訂單明細…</div><div class="row bottom"><div></div><div class="combo-actions"><button type="button">返回訂單</button><button class="pay" type="button" disabled>合併付款</button></div></div>';
 document.body.appendChild(d);
 const content=d.querySelector(".body"),[close,back,pay]=d.querySelectorAll("button");
 close.onclick=back.onclick=()=>d.close();
 const timer=setTimeout(()=>abort.abort(),15000);
 d.onclose=()=>{clearTimeout(timer);abort.abort();d.remove();trigger.focus({preventScroll:true});};
 d.showModal();
 try{
   const records=new Map();
   await Promise.all([true,false].map(async personal=>{
     const ids=entries.filter(e=>(e.version!==undefined)===personal).map(e=>e.id);
     for(let i=0;i<ids.length;i+=50){
       const query=personal?client.from("personal_shopping_requests").select("id,request_number,status,quote_amount,quote_currency,service_direction,created_at,updated_at,payuni_group_ref,payuni_paid_at,payuni_group_trade_no,items,quote_details")
         :client.from("orders").select("id,order_number,status,total_amount,currency,created_at,payment_proof_path,payuni_paid_at,payuni_trade_no,payuni_ref,payuni_group_ref,order_items(product_name,specification,quantity,unit_price,line_total)");
       const {data,error}=await query.eq("user_id",uid).in("id",ids.slice(i,i+50)).abortSignal(abort.signal);
       if(error)throw error;
       for(const o of data)records.set(personal+":"+o.id,o);
     }
   }));
   if(!d.open)return;
   if(!unchanged())throw Error("changed");
   let count=0;
   const cards=entries.map(e=>{
     const personal=e.version!==undefined,o=records.get(personal+":"+e.id);
     if(!o)throw Error("missing");
     const card=comboCard(o,e);
     count+=(personal?o.items:o.order_items).length;
     return card;
   });
   d.querySelector("h2").textContent+="（"+count+" 項商品）";
   content.innerHTML='<div class="cards">'+cards.join("")+'</div><p>各筆運費照原單計算。請核對商品及金額，開始付款後無法拆分，請勿重複轉帳。</p>';
   d.querySelector(".bottom>div").innerHTML=entries.length+' 筆合計 <strong>'+esc(money(entries.reduce((s,e)=>s+e.amount,0),"TWD"))+'</strong>';
   pay.disabled=false;
   pay.onclick=()=>{
     d.close();
     if(unchanged())proceed();else window.alert("訂單已變更，請重新核對。");
   };
 }catch{
   if(d.open)content.textContent="訂單可能已變更，或部分明細暫時無法讀取。請返回訂單並重新整理後再試。";
 }finally{clearTimeout(timer);}
}
window.freaOrderDetails={open,updateStatus,review,closeReview,close:()=>{closeReview();if(dialog?.open)dialog.close();}};
})();