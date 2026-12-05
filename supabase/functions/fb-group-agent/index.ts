import { createClient } from 'npm:@supabase/supabase-js@2.112.3';
export function createHandler({env,clientFactory,fetcher}){
 return async req=>{
  const origin=req.headers.get("origin"),allowed=new Set(["https://www.thefrea.com","https://thefrea.com","https://fullray2026-bit.github.io"]);
  const headers={"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS",...(allowed.has(origin)?{"Access-Control-Allow-Origin":origin}:{})};
  const out=(body,status=200)=>new Response(JSON.stringify(body),{status,headers});
  if(origin&&!allowed.has(origin))return out({error:"不允許此來源。"},403);
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(req.method!=="POST")return out({error:"不支援此操作。"},405);
  try{
   const authorization=req.headers.get("authorization")||"";
   if(!authorization.startsWith("Bearer "))return out({error:"請先登入管理後台。"},401);
   const url=env("SUPABASE_URL"),key=JSON.parse(env("SUPABASE_PUBLISHABLE_KEYS")||"{}").default||env("SUPABASE_ANON_KEY");
   const caller=clientFactory(url,key,{global:{headers:{Authorization:authorization}},auth:{persistSession:false}});
   const {data,error}=await caller.auth.getUser();
   if(error||!data?.user)return out({error:"登入已失效。"},401);
   if(data.user.app_metadata?.role!=="admin")return out({error:"僅限管理員。"},403);
   const text=await req.text();if(text.length>2000)return out({error:"請求過大。"},400);
   const body=JSON.parse(text);
   if(body.action!=="status")return out({error:"瀏覽器代理尚未完成連接，未開始抓取或保存資料。"},503);
   const ai=env("OPENAI_API_KEY");
   if(!ai)return out({ready:false,api_access:false,code:"api_key_missing",message:"尚未設定獨立代理所需的 API 金鑰。"});
   const res=await fetcher("https://api.openai.com/v1/agents/sessions?limit=1",{headers:{Authorization:"Bearer "+ai,"OpenAI-Beta":"agents=v1"},signal:AbortSignal.timeout(20000)});
   // Never return session contents, API keys, or upstream diagnostic bodies.
   await res.body?.cancel();
   return out({ready:false,api_access:res.ok,upstream_status:res.status,code:res.ok?"api_accessible":res.status===401?"api_key_rejected":res.status===403||res.status===404?"agent_api_unavailable":"agent_api_check_failed",message:res.ok?"代理 API 可存取；仍須完成瀏覽器登入與收單執行流程驗證。":"現有 API 帳戶尚無法存取瀏覽器代理服務（HTTP "+res.status+"）；未執行抓取。"});
  }catch{return out({error:"代理連線檢查未完成，未執行抓取。"},503)}
 };
}
Deno.serve(createHandler({env:key=>Deno.env.get(key),clientFactory:createClient,fetcher:fetch}));
