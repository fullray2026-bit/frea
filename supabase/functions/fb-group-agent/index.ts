import { createClient } from 'npm:@supabase/supabase-js@2.112.3';
import {UUID,expectedSource,normalizeCapture,canonical,buildTask,sessionRequest,publicJob} from './core.mjs';
export function createHandler({env,clientFactory,fetcher}){
 return async req=>{
 const origin=req.headers.get("origin"),origins=new Set(["https://www.thefrea.com","https://thefrea.com","https://fullray2026-bit.github.io"]);
 const headers={"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS",...(origins.has(origin)?{"Access-Control-Allow-Origin":origin}:{})};
 const out=(v,status=200)=>new Response(JSON.stringify(v),{status,headers});
 if(origin&&!origins.has(origin))return out({error:"不允許此來源。"},403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return out({error:"不支援此操作。"},405);
 const check=r=>{if(r.error)throw Error("資料保存或讀取失敗，請重新整理核對後再試。");return r.data;};
 let job=null,db=null;
 try{
  const authorization=req.headers.get("authorization")||"";
  if(!authorization.startsWith("Bearer "))return out({error:"請先登入管理後台。"},401);
  const url=env("SUPABASE_URL"),key=JSON.parse(env("SUPABASE_PUBLISHABLE_KEYS")||"{}").default||env("SUPABASE_ANON_KEY");
  const caller=clientFactory(url,key,{global:{headers:{Authorization:authorization}},auth:{persistSession:false}});
  const auth=await caller.auth.getUser();
  if(auth.error||!auth.data?.user)return out({error:"登入已失效。"},401);
  if(auth.data.user.app_metadata?.role!=="admin")return out({error:"僅限管理員。"},403);
  const user=auth.data.user.id;
  const input=await req.text();if(input.length>15000)return out({error:"請求過大。"},400);
  let body;try{body=JSON.parse(input);}catch{return out({error:"請求格式不正確。"},400);}
  const ai=env("OPENAI_API_KEY");
  if(!ai)return out({ready:false,error:"尚未設定代理 API 金鑰。"},503);
  db=clientFactory(url,env("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false}});
  async function api(path,method="GET",payload){
   let res;try{res=await fetcher("https://api.openai.com/v1/agents/"+path,{method,headers:{Authorization:"Bearer "+ai,"OpenAI-Beta":"agents=v1","Content-Type":"application/json",...(job&&payload?.events?.[0]?.type==="agent.session.input.message"?{"Idempotency-Key":job.id}:{})},...(payload?{body:JSON.stringify(payload)}:{}),signal:AbortSignal.timeout(30000)});}catch{throw Error("代理服務回應逾時，結果可能尚在處理；請重新整理同一工作，不要重複啟動。");}
   const raw=await res.text();let data;try{data=raw?JSON.parse(raw):{};}catch{data={};}
   if(!res.ok){const code=typeof data.error?.code==="string"?data.error.code.replace(/[^a-zA-Z0-9_.-]/g,"").slice(0,80):"";const param=typeof data.error?.param==="string"?data.error.param.replace(/[^a-zA-Z0-9_.-]/g,"").slice(0,80):"";const error=Error("代理服務未接受此操作（HTTP "+res.status+(code?"／"+code:"")+(param?"／"+param:"")+"）。");error.upstreamStatus=res.status;throw error;}return data;
  }
  const patch=async change=>{job=check(await db.from("fb_group_collection_jobs").update({...change,updated_at:new Date().toISOString()}).eq("id",job.id).eq("created_by",user).select("*").single());return job;};
  async function pending(session){
   const actions=Array.isArray(session.required_actions)?session.required_actions:[];
   return actions.filter(a=>a.type==="computer_use_approval_request").map(a=>{
    const r=a.request||{};
    if(r.type==="browser_origin_access")return {request_id:a.request_id,type:r.type,origin:r.origin,reason:String(r.reason||"")};
    if(r.type==="browser_authentication")return {request_id:a.request_id,type:r.type,credential_origin:r.credential_origin,reason:String(r.reason||""),fields:(r.fields||[]).map(f=>({id:f.id,label:f.label,required:f.required!==false})),options:(r.options||[]).map(o=>({id:o.id,label:o.label,field_ids:o.field_ids||[]}))};
    return {request_id:a.request_id,type:"unsupported",reason:"代理要求了未支援的操作，已停止等待。"};
   });
  }
  async function retrieveJob(){
   if(body.job_id&&!UUID.test(body.job_id))throw Error("工作識別不正確。");
   let q=db.from("fb_group_collection_jobs").select("*").eq("created_by",user);
   if(body.job_id)q=q.eq("id",body.job_id);else q=q.order("created_at",{ascending:false}).limit(1);
   job=check(await q.maybeSingle());return job;
  }
  if(body.action==="status"){
   await api("sessions?limit=1");
   return out({ready:true,api_access:true,message:"代理 API 已連線；首次使用可能需要 Facebook 網站授權及登入。"});
  }
  if(body.action==="start"){
   if(!UUID.test(body.request_id||"")||!UUID.test(body.campaign_id||""))return out({error:"請選擇有效活動。"},400);
   job=check(await db.from("fb_group_collection_jobs").select("*").eq("id",body.request_id).eq("created_by",user).maybeSingle());
   if(job)return out({job:publicJob(job)});
   const active=check(await db.from("fb_group_collection_jobs").select("*").eq("created_by",user).in("status",["starting","running","waiting","unknown"]).limit(1));
   if(active.length)return out({job:publicJob(active[0]),message:"已有收單工作，請先查看該工作。"});
   const campaign=check(await db.from("fb_group_campaigns").select("id,campaign_code,title,status,fb_group_id,fb_post_id,fb_post_url").eq("id",body.campaign_id).maybeSingle());
   if(!campaign||!["draft","open"].includes(campaign.status))return out({error:"活動不存在或已關閉。"},400);
   const prior=check(await db.from("fb_group_comment_snapshots").select("raw_payload").eq("campaign_id",campaign.id).order("created_at",{ascending:false}).limit(1));
   let expected;try{expected=expectedSource(campaign,prior[0]?.raw_payload);}catch(e){return out({error:e.message},400);}
   job=check(await db.from("fb_group_collection_jobs").insert({id:body.request_id,campaign_id:campaign.id,created_by:user,expected_source:expected,status:"starting",message:"正在啟動獨立瀏覽器代理…"}).select("*").single());
   let connection=check(await db.from("fb_group_agent_connections").select("session_id").eq("user_id",user).maybeSingle());
   if(connection){
    let session;try{session=await api("sessions/"+encodeURIComponent(connection.session_id));}catch(e){if(e.upstreamStatus!==404)throw e;connection=null;}
    if(session){
     if(session.status!=="idle"){await patch({status:"blocked",message:"先前的瀏覽器尚未閒置；請返回先前工作處理登入或停止。"});return out({job:publicJob(job)});}
     const turns=await api("sessions/"+encodeURIComponent(session.id)+"/turns?limit=1&order=desc");
     expected={...expected,baseline_turn_id:turns.data?.[0]?.id||null};await patch({session_id:session.id,expected_source:expected});
     const consumed=Number(session.spend_control?.consumed)||0;await api("sessions/"+encodeURIComponent(session.id),"POST",{spend_control:{limit:consumed+200}});
     await api("sessions/"+encodeURIComponent(session.id)+"/events","POST",{events:[{type:"agent.session.input.message",input:[{role:"user",content:[{type:"input_text",text:buildTask(expected)}]}]}]});
     await patch({status:"running",message:"代理正在核對來源並讀取留言…"});return out({job:publicJob(job)});
    }
   }
   const request=sessionRequest(expected,env("FB_GROUP_AGENT_MODEL")||"gpt-6.1-terra");request.metadata={...request.metadata,request_id:job.id};
   let session;
   try{session=await api("sessions","POST",request);}catch(e){
    await patch({status:e.upstreamStatus?"failed":"unknown",message:e.upstreamStatus?e.message:"啟動結果未明；請恢復同一工作，不要重複啟動。"});return out({job:publicJob(job)});
   }
   if(typeof session.id!=="string")throw Error("代理未提供工作識別；請勿重複啟動。");
   await patch({session_id:session.id,status:"running",message:"代理正在核對來源並讀取留言…"});
   check(await db.from("fb_group_agent_connections").upsert({user_id:user,session_id:session.id,updated_at:new Date().toISOString()}));
   return out({job:publicJob(job)});
  }
  await retrieveJob();if(!job)return out({job:null});
  if(body.action==="latest")return out({job:publicJob(job)});
  if(!["poll","approval","cancel"].includes(body.action))return out({error:"不支援此操作。"},400);
  if(["completed","blocked","failed","cancelled"].includes(job.status))return out({job:publicJob(job)});
  if(!job.session_id){
   const found=await api("sessions?limit=100&metadata[request_id]="+encodeURIComponent(job.id));
   if(found.has_more||found.data?.length!==1)return out({job:publicJob(job),message:"啟動結果仍待確認；不會自動重複啟動。"});
   await patch({session_id:found.data[0].id,status:"running"});
   check(await db.from("fb_group_agent_connections").upsert({user_id:user,session_id:job.session_id,updated_at:new Date().toISOString()}));
  }
  const session=await api("sessions/"+encodeURIComponent(job.session_id));
  if(body.action==="approval"){
   const a=(session.required_actions||[]).find(a=>a.type==="computer_use_approval_request"&&a.request_id===body.request_id);
   if(!a)return out({error:"此授權或登入要求已失效，請重新整理工作。"},409);
   const r=a.request;let response;
   if(r.type==="browser_origin_access"){
    if(!["approve","deny","cancel"].includes(body.decision))return out({error:"授權決定不正確。"},400);
    let host;try{const u=new URL(r.origin);host=u.protocol==="https:"?u.hostname:"";}catch{host="";}
    if(body.decision==="approve"&&!["facebook.com","www.facebook.com","m.facebook.com"].includes(host))return out({error:"收單代理僅能授權指定的 Facebook 網站。"},403);
    response={type:r.type,decision:body.decision};
   }else if(r.type==="browser_authentication"){
    let host;try{const u=new URL(r.credential_origin);host=u.protocol==="https:"?u.hostname:"";}catch{host="";}
    if(!["facebook.com","www.facebook.com","m.facebook.com"].includes(host))return out({error:"登入目的地不屬於允許的 Facebook 網站。"},403);
    if(body.cancel===true)response={type:r.type,action:"cancel"};
    else{
     const option=(r.options||[]).find(o=>o.id===body.selected_option);
     if((r.options||[]).length&&!option)return out({error:"請選擇目前要求的登入方式。"},400);
     const allowedFields=(r.fields||[]).filter(f=>!option||option.field_ids.includes(f.id));
     const fields=Array.isArray(body.fields)?body.fields:[];
     if(fields.some(f=>!allowedFields.some(a=>a.id===f.field_id)||typeof f.value!=="string"||f.value.length>3000)||allowedFields.some(f=>f.required!==false&&!fields.some(v=>v.field_id===f.id&&v.value)))return out({error:"請完成目前登入步驟。"},400);
     response={type:r.type,action:"submit",fields,...(option?{selected_option:option.id}:{})};
    }
   }else return out({error:"不支援此項代理要求。"},400);
   await api("sessions/"+encodeURIComponent(job.session_id)+"/events","POST",{events:[{type:"agent.session.input.computer_use_approval_request_result",request_id:a.request_id,response}]});
   await patch({status:"running",message:"已送出此步驟；正在等待代理繼續。"});
   return out({job:publicJob(job)});
  }
  if(body.action==="cancel"){
   await api("sessions/"+encodeURIComponent(job.session_id)+"/events","POST",{events:[{type:"agent.session.input.cancel"}]});
   await patch({status:"cancelled",message:"已要求停止此工作；不保存未完成快照。"});return out({job:publicJob(job)});
  }
  if(session.status==="requires_action"){
   await patch({status:"waiting",message:"需要網站授權或登入；尚未保存快照。"});
   return out({job:publicJob(job),actions:await pending(session)});
  }
  if(["failed","budget_reached"].includes(session.status)){await patch({status:"blocked",message:session.status==="budget_reached"?"已達本次代理費用上限；未保存未完成資料。":"代理無法繼續執行；未保存未完成資料。"});return out({job:publicJob(job)});}
  if(session.status!=="idle")return out({job:publicJob(job)});
  const turns=await api("sessions/"+encodeURIComponent(job.session_id)+"/turns?limit=1&order=desc"),turn=turns.data?.[0];
  if(!turn||turn.id===job.expected_source.baseline_turn_id||["in_progress","queued","waiting"].includes(turn.status))return out({job:publicJob(job)});
  if(turn.status!=="completed"){await patch({status:"blocked",message:"本次代理回合未完成；未保存資料。"});return out({job:publicJob(job)});}
  let items=[],after="";
  for(let page=0;page<100;page++){
   const batch=await api("sessions/"+encodeURIComponent(job.session_id)+"/items?limit=100&order=desc"+(after?"&after="+encodeURIComponent(after):""));
   items.push(...(batch.data||[]));if(!batch.has_more)break;after=batch.last_id;if(!after||page===99)throw Error("代理回傳紀錄過長，請人工檢查工作。");
  }
  const final=items.find(i=>i.turn_id===turn.id&&i.type==="message"&&i.role==="assistant"&&i.status==="completed"&&(i.phase==="final_answer"||i.phase==null));
  if(!final)return out({job:publicJob(job)});
  let payload;
  try{
   const output=(final.content||[]).filter(c=>c.type==="output_text").map(c=>c.text).join("");
   const capture=JSON.parse(output.replace(/^\s*```(?:json)?\s*/,"").replace(/\s*```\s*$/,""));
   payload=normalizeCapture(capture,job.expected_source);
  }catch(e){await patch({status:"blocked",message:String(e.message||"代理結果無法驗證，未保存。").slice(0,1000)});return out({job:publicJob(job)});}
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonical(payload))))).map(v=>v.toString(16).padStart(2,"0")).join("");
  const sid=check(await db.rpc("finish_fb_group_collection",{p_job_id:job.id,p_payload:payload,p_hash:hash}));
  await retrieveJob();return out({job:publicJob(job),snapshot_id:sid});
 }catch(e){return out({error:String(e.message||"本次操作未完成，請恢復同一工作。").slice(0,1000),...(job?{job:publicJob(job)}:{})},503);}
 };
}
Deno.serve(createHandler({env:key=>Deno.env.get(key),clientFactory:createClient,fetcher:fetch}));
