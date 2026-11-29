(function(root){
'use strict';
root.FreaDraftRevision={init(host){
 const $=id=>document.getElementById(id);let proposal=null,baseline='';
 const fingerprint=()=>JSON.stringify({draft:host.context(),instruction:$('reviseInstruction').value,scope:$('reviseScope').value,image:$('reviseImage').value,fields:[...document.querySelectorAll('[name="reviseField"]:checked')].map(e=>e.value)});
 function reset(){proposal=null;baseline='';$('revisePreview').hidden=true;$('reviseInstruction').value='';$('reviseMessage').textContent='';const c=host.context();$('reviseImage').replaceChildren(...Array.from({length:c.imageCount||1},(_,i)=>new Option('第 '+(i+1)+' 張',String(i))));}
 const showScope=()=>{$('reviseTextFields').hidden=$('reviseScope').value!=='text';$('reviseImageField').hidden=$('reviseScope').value!=='image';$('revisePreview').hidden=true;proposal=null;};
 $('reviseScope').onchange=showScope;
 $('reviseGenerate').onclick=()=>host.run(async()=>{
 const c=host.context();if(!c.draftId)throw Error('請先儲存一次草稿，再請 AI 修改。');if(c.imagePending&&$('reviseScope').value==='image')throw Error('請先儲存目前圖片修改，再請 AI 調整。');
 const instruction=$('reviseInstruction').value.trim();if(!instruction)throw Error('請填寫修改要求。');
 const selected=[...document.querySelectorAll('[name="reviseField"]:checked')].map(e=>e.value);if($('reviseScope').value==='text'&&!selected.length)throw Error('請選擇要修改的文案。');
 baseline=fingerprint();proposal=null;$('revisePreview').hidden=true;$('reviseMessage').textContent='正在依指示修改，原稿保留中…';
 const r=await host.client.functions.invoke('social-revise',{body:{draft_id:c.draftId,revision:c.revision,scope:$('reviseScope').value,fields:selected,texts:c.texts,image_index:Number($('reviseImage').value),instruction}});
 let error=r.data?.error;if(r.error&&!error){try{error=(await r.error.context?.json())?.error;}catch{}}if(r.error||error)throw Error(error||'AI 修改未完成，原稿已保留。');
 if(baseline!==fingerprint())throw Error('生成期間草稿已變更，請重新產生修改預覽。');
 proposal=r.data;const target=$('reviseComparison');target.replaceChildren();
 if(proposal.image){for(const [label,url]of [['原圖',proposal.image.before_url],['修改預覽',proposal.image.url]]){const box=document.createElement('div'),heading=document.createElement('strong'),img=new Image();heading.textContent=label;img.src=url;img.alt=label;box.append(heading,img);target.append(box);}}
 else for(const [key,value]of Object.entries(proposal.fields)){const box=document.createElement('div'),heading=document.createElement('strong'),before=document.createElement('p'),after=document.createElement('p');heading.textContent={title:'圖片短標題',facebook_text:'Facebook',instagram_text:'Instagram'}[key];before.textContent='原稿：\n'+c.texts[key];after.textContent='修改：\n'+value;box.append(heading,before,after);target.append(box);}
 $('revisePreview').hidden=false;$('reviseMessage').textContent='這是修改預覽，尚未套用或儲存。'; 
 },'editMessage');
 $('reviseApply').onclick=()=>host.run(async()=>{if(!proposal)return;if(baseline!==fingerprint())throw Error('草稿已變更，請重新產生修改預覽。');await host.apply(proposal);proposal=null;$('revisePreview').hidden=true;$('reviseMessage').textContent='已採用修改，請儲存草稿後重新傳 LINE 審核。';},'editMessage');
 $('reviseDiscard').onclick=()=>{proposal=null;$('revisePreview').hidden=true;$('reviseMessage').textContent='已保留原稿。';};
 showScope();return {reset};
}};
})(window);
