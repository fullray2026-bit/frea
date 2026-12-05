import {captureSchema,validatedLiveURL} from './browserbase.mjs';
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

  db=clientFactory(url,env("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false}});
  let account=check(await db.from("fb_group_browserbase_accounts").select("context_id,agent_id").eq("user_id",user).maybeSingle());
  if(body.action==="status")return out({ready:!!account,provider:"browserbase",message:account?"Browserbase 已連接；驗證時可在同一個瀏覽器接手。":"請先安全連接 Browserbase；不用重新登入 Facebook。"});
  let secret=body.action==="connect"?body.api_key:check(await db.rpc("read_fb_browserbase_key",{p_user_id:user}));
  async function api(path,method="GET",payload){
   if(typeof secret!=="string"||!/^bb_live_[a-zA-Z0-9_-]{16,250}$/.test(secret))throw Error("請先連接 Browserbase。");
   let res;try{res=await fetcher("https://api.browserbase.com/v1/"+path,{method,headers:{"X-BB-API-Key":secret,"Content-Type":"application/json"},...(payload?{body:JSON.stringify(payload)}:{}),signal:AbortSignal.timeout(25000)});}catch{throw Error("Browserbase 回應逾時；請更新同一工作，不要重複啟動。");}
   let data;try{data=await res.json();}catch{data={};}
   if(!res.ok){const e=Error("Browserbase 未接受此操作（HTTP "+res.status+"）；未建立訂單或發送通知。");e.upstreamStatus=res.status;throw e;}return data;
  }
  if(body.action==="connect"){
   await api("projects");
   check(await db.rpc("save_fb_browserbase_key",{p_user_id:user,p_key:secret}));
   return out({ready:true,message:"Browserbase 已安全連接。"});
  }
  const patch=async change=>{job=check(await db.from("fb_group_collection_jobs").update({...change,updated_at:new Date().toISOString()}).eq("id",job.id).eq("created_by",user).select("*").single());};
  async function retrieveJob(){
   if(body.job_id&&!UUID.test(body.job_id))throw Error("工作識別不正確。");
   let q=db.from("fb_group_collection_jobs").select("*").eq("created_by",user);
   q=body.job_id?q.eq("id",body.job_id):q.eq("provider","browserbase").order("created_at",{ascending:false}).limit(1);
   job=check(await q.maybeSingle());
  }
  if(body.action==="start"){
   if(!UUID.test(body.request_id||"")||!UUID.test(body.campaign_id||""))return out({error:"請選擇有效活動。"},400);
   job=check(await db.from("fb_group_collection_jobs").select("*").eq("id",body.request_id).eq("created_by",user).maybeSingle());
   if(job)return out({job:publicJob(job)});
   const active=check(await db.from("fb_group_collection_jobs").select("*").eq("created_by",user).in("status",["starting","running","waiting","unknown"]).limit(1));
   if(active.length)return out({job:publicJob(active[0]),message:"已有工作，請恢復同一工作。"});
   if(!account)throw Error("請先連接 Browserbase。");
   const campaign=check(await db.from("fb_group_campaigns").select("id,campaign_code,title,status,fb_group_id,fb_post_id,fb_post_url").eq("id",body.campaign_id).maybeSingle());
   if(!campaign||!["draft","open"].includes(campaign.status))return out({error:"活動不存在或已關閉。"},400);
   const prior=check(await db.from("fb_group_comment_snapshots").select("raw_payload").eq("campaign_id",campaign.id).order("created_at",{ascending:false}).limit(1));
   const expected=expectedSource(campaign,prior[0]?.raw_payload);
   job=check(await db.from("fb_group_collection_jobs").insert({id:body.request_id,campaign_id:campaign.id,created_by:user,expected_source:expected,provider:"browserbase",status:"starting",message:"正在啟動可人工接手的 Browserbase 瀏覽器…"}).select("*").single());
   try{
    if(!account.context_id){
     const context=await api("contexts","POST",{name:"frea-facebook-"+user});
     if(typeof context.id!=="string")throw Error("未取得瀏覽器登入保存區。");
     check(await db.from("fb_group_browserbase_accounts").update({context_id:context.id}).eq("user_id",user));account.context_id=context.id;
    }
    const run=await api("agents/runs","POST",{
     task:"Collection job "+job.id+". "+buildTask(expected).replace("Use the browser authentication request mechanism if sign-in is needed; never ask for credentials in ordinary messages. Stop for CAPTCHA/security barriers.","If login, MFA, CAPTCHA or a security check is present, PAUSE immediately for the human to use Live View. Never solve a CAPTCHA or enter login credentials yourself. After resuming re-observe the SAME browser and verify access. A human reply is not proof of login. If the login or security form remains, PAUSE again in the same browser and state what is still pending; do not submit credentials or retry login yourself. Return blocked only for explicit access denial after authenticated access or a terminal error."),
     pauseWhen:"Pause immediately for human takeover when Facebook requires login, MFA, CAPTCHA, or any security verification. Do not solve or bypass these challenges.",
     resultSchema:captureSchema,
     browserSettings:{recordSession:false,logSession:false,context:{id:account.context_id,persist:true}},
     ...(account.agent_id?{agentId:account.agent_id}:{})
    });
    if(typeof run.runId!=="string")throw Error("啟動結果未明。");
    await patch({provider_run_id:run.runId,session_id:run.sessionId||null,status:"running",message:"正在核對指定貼文並讀取留言；若需驗證，會暫停讓你接手。"});
    if(run.agentId)check(await db.from("fb_group_browserbase_accounts").update({agent_id:run.agentId}).eq("user_id",user));
   }catch(e){await patch({status:e.upstreamStatus?"failed":"unknown",message:e.upstreamStatus?e.message:"啟動結果待確認；不會重複啟動。請更新同一工作。"});}
   return out({job:publicJob(job)});
  }
  await retrieveJob();if(!job)return out({job:null});
  if(body.action==="latest")return out({job:publicJob(job)});
  if(!["poll","resume","cancel"].includes(body.action))return out({error:"不支援此操作。"},400);
  if(["completed","blocked","failed","cancelled"].includes(job.status))return out({job:publicJob(job)});
  if(job.provider!=="browserbase")return out({error:"這是舊代理工作；請停止後另開 Browserbase 工作。"},409);
  if(!job.provider_run_id){
   const list=await api("agents/runs?limit=100");
   const found=(list.data||[]).filter(r=>typeof r.task==="string"&&r.task.startsWith("Collection job "+job.id+". "));
   if(found.length!==1)return out({job:publicJob(job),message:"啟動結果仍待確認；不會重複建立工作。"});
   await patch({provider_run_id:found[0].runId,session_id:found[0].sessionId||null,status:"running"});
  }
  const path="agents/runs/"+encodeURIComponent(job.provider_run_id);
  const run=await api(path);
  if(run.sessionId&&run.sessionId!==job.session_id)await patch({session_id:run.sessionId});
  if(body.action==="cancel"){
   if(run.status==="PAUSED"&&job.session_id)await api("sessions/"+encodeURIComponent(job.session_id),"POST",{status:"REQUEST_RELEASE"});
   else if(["RUNNING","PENDING"].includes(run.status))await api(path+"/stop","POST",{});
   await patch({status:"cancelled",message:"已停止；不保存未完成快照。"});return out({job:publicJob(job)});
  }
  if(body.action==="resume"&&run.status==="PAUSED"){
   if(body.login_confirmed!==true)return out({error:"請先在遠端畫面完成驗證，確認已看到指定貼文，再勾選確認。工作仍會暫停，不會自動登入。"},409);
   await api(path+"/resume","POST",{task:"The human requests a login readiness CHECK in this SAME browser via Live View. Do NOT assume authentication succeeded. First re-observe the current browser. If a login, MFA or security form is still visible, PAUSE again with the exact pending step, keep this browser open, and do not collect or terminate as a completed login. Only continue the original read-only collection when authenticated access to the exact target post is visibly verified. Never submit credentials, solve challenges or retry login yourself. If the authenticated account is denied access to the group, return blocked with that specific reason."});
   await patch({status:"running",message:"已要求同一代理恢復；正在重新確認 Facebook 存取及留言。"});return out({job:publicJob(job)});
  }
  if(run.status==="PAUSED"){
   await patch({status:"waiting",message:"請開啟驗證畫面，在同一個遠端瀏覽器完成驗證後按繼續；免費方案工作總時限為 15 分鐘。未保存新快照。"});
   if(!job.session_id)throw Error("代理暫停，但未提供可接手的瀏覽器。");
   const live=await api("sessions/"+encodeURIComponent(job.session_id)+"/debug?expiresIn=600");
   const liveUrl=validatedLiveURL(live.debuggerFullscreenUrl||live.debuggerUrl);
   return out({job:publicJob(job),actions:[{type:"browserbase_handoff",url:liveUrl}]});
  }
  if(["PENDING","RUNNING"].includes(run.status)){await patch({status:"running",message:"同一代理正在核對來源並讀取留言…"});return out({job:publicJob(job)});}
  if(run.status!=="COMPLETED"){await patch({status:"blocked",message:"Browserbase 工作未完成（"+String(run.status).slice(0,30)+"）。未保存快照；不會自動重新登入。"});return out({job:publicJob(job)});}
  let payload;try{payload=normalizeCapture(run.result,job.expected_source);payload.import_method="browserbase_live_view";}
  catch(e){await patch({status:"blocked",message:String(e.message).slice(0,1000)});return out({job:publicJob(job)});}
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonical(payload))))).map(v=>v.toString(16).padStart(2,"0")).join("");
  const sid=check(await db.rpc("finish_fb_group_collection",{p_job_id:job.id,p_payload:payload,p_hash:hash}));
  await retrieveJob();return out({job:publicJob(job),snapshot_id:sid});
 }catch(e){return out({error:String(e.message||"操作未完成，請更新同一工作。").slice(0,1000),...(job?{job:publicJob(job)}:{})},503);}
 };
}