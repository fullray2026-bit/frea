(function(root){
"use strict";
function kind(item,masters=[]){if(item.personal_request_id!=null)return "personal";const m=masters.find(m=>m.id===item.product_master_id);return m?.catalog_type==="personal"?"personal":"regular";}
const labels={sale:"銷售商品",personal:"指定代購",wholesale:"批發／團購",selection_sample:"選品樣品",marketing_sample:"行銷樣品",supplies:"營運耗材"};
const excluded=u=>["selection_sample","marketing_sample","supplies"].includes(u);
const isSample=u=>["selection_sample","marketing_sample"].includes(u);
function purpose(item,masters=[],bindings=[]){if(labels[item.procurement_use])return item.procurement_use;const b=bindings.find(b=>b.source_type==="purchase"&&b.source_key===item.id);return b?.purpose==="sample"?"selection_sample":b?.purpose==="expense"?"supplies":kind(item,masters)==="personal"?"personal":"sale";}
function sampleStats(orders,masters=[],bindings=[],month=""){
 const result={selection_sample:{JPY:0,TWD:0,qty:0,lines:0},marketing_sample:{JPY:0,TWD:0,qty:0,lines:0}};
 for(const o of orders){if(!["received","ordered"].includes(o.status)||month&&!o.ordered_at?.startsWith(month+"-"))continue;
  for(const i of o.purchase_order_items||[]){const u=purpose(i,masters,bindings);if(!isSample(u))continue;const r=result[u];r.qty+=Number(i.quantity);r.lines++;if(o.currency in r)r[o.currency]+=Number(i.quantity)*Number(i.unit_cost);}
 }
 return result;
}
function filter(orders,masters,{from="",to="",type="",search="",getOrderText=()=>"",bindings=[]}={}){
 if(from&&to&&from>to)return null;
 const term=search.trim().toLowerCase();
 return orders.filter(o=>(!from&&!to)||o.ordered_at&&(!from||o.ordered_at>=from)&&(!to||o.ordered_at<=to))
 .map(o=>({...o,purchase_order_items:(o.purchase_order_items||[]).filter(i=>(!type||purpose(i,masters,bindings)===(type==="regular"?"sale":type))&&(!term||[o.order_number,o.suppliers?.name,i.purchase_name,i.personal_snapshot?.name,i.product_master?.name,masters.find(m=>m.id===i.product_master_id)?.name,i.receipt_specification,i.personal_snapshot?.specification,getOrderText(i,o)].join(" ").toLowerCase().includes(term)))}))
 .filter(o=>o.purchase_order_items.length).sort((a,b)=>String(b.order_number||"").localeCompare(String(a.order_number||""),"en",{numeric:true})||String(b.ordered_at||"").localeCompare(String(a.ordered_at||"")));
}
const amount=items=>items.reduce((n,i)=>n+Number(i.quantity)*Number(i.unit_cost),0);
const api={kind,purpose,labels,excluded,isSample,sampleStats,filter,amount};root.FreaPurchaseView=api;if(typeof module!=="undefined")module.exports=api;
})(typeof window!=="undefined"?window:globalThis);