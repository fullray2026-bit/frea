(function(root){
"use strict";
const drafts=new Map();
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let client,getOrders;
function render(o){
 const d=drafts.get(o.id);
 return '<details class="receipt-notes"'+(d?' open':'')+'><summary>收據備註</summary>'+ (d?
 '<form data-receipt-notes="'+o.id+'"><label>收據備註<textarea rows="4" style="width:100%;box-sizing:border-box" '+(d.saving?'disabled':'')+'>'+esc(d.value)+'</textarea></label><div class="receipt-row-actions"><button type="submit" '+(d.saving?'disabled':'')+'>'+(d.saving?'儲存中…':'儲存備註')+'</button><button type="button" data-notes-cancel '+(d.saving?'disabled':'')+'>取消</button></div><p role="status" data-notes-message>'+esc(d.message||'')+'</p></form>':
 '<p style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(o.notes||"無")+'</p><button type="button" data-notes-edit="'+o.id+'">編輯備註</button>')+'</details>';
}
function paint(container,o){container.outerHTML=render(o);}
function init(c,orders){
 client=c;getOrders=orders;const host=document.getElementById("purchaseRows");
 host.addEventListener("input",e=>{const f=e.target.closest("[data-receipt-notes]");if(f)drafts.get(f.dataset.receiptNotes).value=f.querySelector("textarea").value;});
 host.addEventListener("click",e=>{
 const edit=e.target.closest("[data-notes-edit]"),cancel=e.target.closest("[data-notes-cancel]");
 if(edit){const o=getOrders().find(x=>x.id===edit.dataset.notesEdit);if(!o)return;
 drafts.set(o.id,{value:o.notes||"",expected:o.updated_at,original:o.notes||"",saving:false});
 const box=edit.closest("details");paint(box,o);const f=host.querySelector('[data-receipt-notes="'+o.id+'"]');root.FreaUnsaved?.mark(f);f.querySelector("textarea").focus();
 }
 if(cancel){const f=cancel.closest("form"),id=f.dataset.receiptNotes,d=drafts.get(id);if(d?.saving)return;
 const o=getOrders().find(x=>x.id===id);drafts.delete(id);paint(f.closest("details"),o);
 }
 });
 host.addEventListener("submit",async e=>{
 const f=e.target.closest("[data-receipt-notes]");if(!f)return;e.preventDefault();
 const id=f.dataset.receiptNotes,d=drafts.get(id);if(!d||d.saving)return;
 const value=f.querySelector("textarea").value;d.value=value;d.saving=true;
 f.querySelectorAll("button,textarea").forEach(x=>x.disabled=true);
 const msg=f.querySelector("[data-notes-message]");msg.textContent="儲存中…";
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
 try{
 const r=await client.from("purchase_orders").update({notes:value,updated_at:new Date().toISOString()}).eq("id",id).eq("updated_at",d.expected).eq("notes",d.original).select("id,notes,updated_at").abortSignal(controller.signal);
 if(r.error)throw r.error;if(r.data?.length!==1)throw Error("這張進貨單已由其他操作更新。請先複製目前備註，重新整理後再修改。");
 const o=getOrders().find(x=>x.id===id);Object.assign(o,r.data[0]);drafts.delete(id);
 if(f.isConnected){root.FreaUnsaved?.mark(f);paint(f.closest("details"),o);
 const box=host.querySelector('[data-notes-edit="'+id+'"]')?.closest("details");if(box){box.open=true;const p=document.createElement("p");p.setAttribute("role","status");p.textContent="備註已儲存";box.appendChild(p);}}
 }catch(err){d.message=controller.signal.aborted?"儲存確認逾時，輸入內容已保留；請複製備註並重新整理確認結果。":(err.message||"儲存失敗，請重試");if(f.isConnected){msg.textContent=d.message;f.querySelectorAll("button,textarea").forEach(x=>x.disabled=false);}}
 finally{clearTimeout(timer);d.saving=false;}
 });
}
root.FreaReceiptNotes={render,init};
})(window);
