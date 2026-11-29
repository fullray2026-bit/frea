export const fields=['title','facebook_text','instagram_text'];
export function validate(body){
 if(!body||!['text','image'].includes(body.scope)||!/^[0-9a-f-]{36}$/i.test(body.draft_id||'')||!Number.isSafeInteger(body.revision)||body.revision<1)throw Error('請先儲存草稿，再進行 AI 修改。');
 if(typeof body.instruction!=='string'||!body.instruction.trim()||body.instruction.length>2000)throw Error('請填寫 1～2000 字的修改要求。');
 if(body.scope==='text'){
 if(!Array.isArray(body.fields)||!body.fields.length||body.fields.some(k=>!fields.includes(k)))throw Error('請選擇要修改的文案。');
 for(const [k,max]of [['title',200],['facebook_text',5000],['instagram_text',2200]])if(typeof body.texts?.[k]!=='string'||body.texts[k].length>max)throw Error('文案內容過長或不完整。');
 }else if(!Number.isInteger(body.image_index)||body.image_index<0||body.image_index>2)throw Error('請選擇要修改的圖片。');
 return body;
}
export function extract(result){const text=(result.output||[]).filter(x=>x.type==='message').flatMap(x=>x.content||[]).filter(x=>x.type==='output_text').map(x=>x.text).join('');const copy=JSON.parse(text);for(const [k,max]of [['title',24],['facebook_text',5000],['instagram_text',2200]])if(typeof copy[k]!=='string'||!copy[k].trim()||[...copy[k]].length>max)throw Error('AI 修改結果格式不符，原稿已保留。');return copy;}
export const lockedStates=['approved','fb_upload','fb_publish','ig_create','ig_children_wait','ig_wait','ig_publish','done','needs_check'];
export function publicError(status,code,phase){const service=phase==='image'?'OpenAI 製圖':'OpenAI 擬文';return service+'失敗（HTTP '+status+(code?'／'+String(code).replace(/[^a-zA-Z0-9_-]/g,'').slice(0,60):'')+'），'+(status===401?'請確認後端 API 金鑰仍有效。':status===429?'請檢查 API 額度或稍後再試。':status===403?'請檢查專案與模型權限。':'請稍後重試；原稿不受影響。');}
