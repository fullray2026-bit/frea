import {createClient} from 'npm:@supabase/supabase-js@2.112.3';
const page='477844252406455';
const originSet=new Set(['https://www.thefrea.com','https://thefrea.com','https://fullray2026-bit.github.io']);
const wanted=['pages_show_list','pages_read_engagement','pages_read_user_content','pages_manage_engagement','pages_manage_metadata','pages_manage_posts'];
async function graph(path:string,token:string,params:Record<string,string>={}){
 try{const u=new URL('https://graph.facebook.com/v26.0/'+path);for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);
 const r=await fetch(u,{method:'GET',headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(12000),redirect:'error'});
 const d=await r.json();return {ok:r.ok&&!d.error,data:d,code:Number(d?.error?.code)||null,http:r.status};}
 catch{return {ok:false,data:null,code:null,http:0};}
}
const status=(r:any)=>({ok:r.ok,http:r.http,code:r.code});
Deno.serve(async(req)=>{
 const origin=req.headers.get('origin');const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS',...(origin&&originSet.has(origin)?{'Access-Control-Allow-Origin':origin}:{})};
 const out=(d:unknown,s=200)=>new Response(JSON.stringify(d),{status:s,headers});
 if(origin&&!originSet.has(origin))return out({error:'Origin not allowed'},403);
 if(req.method==='OPTIONS')return new Response(null,{headers});
 if(req.method!=='POST')return out({error:'Method not allowed'},405);
 try{
 const authorization=req.headers.get('authorization')||'';
 if(!authorization.startsWith('Bearer '))return out({error:'請先登入管理後台'},401);
 const key=JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')||'{}').default||Deno.env.get('SUPABASE_ANON_KEY')||'';
 const client=createClient(Deno.env.get('SUPABASE_URL')!,key,{auth:{persistSession:false},global:{headers:{Authorization:authorization}}});
 const {data,error}=await client.auth.getUser();
 if(error||!data.user)return out({error:'登入已失效'},401);
 if(data.user.app_metadata?.role!=='admin')return out({error:'僅限管理員'},403);
 const token=Deno.env.get('META_USER_ACCESS_TOKEN')?.trim();
 if(!token)return out({ok:false,reason:'META_USER_ACCESS_TOKEN 未設定'});
 const [me,per,pg]=await Promise.all([graph('me',token,{fields:'id'}),graph('me/permissions',token),graph(page,token,{fields:'id,access_token'})]);
 const granted=per.ok&&Array.isArray(per.data?.data)?Object.fromEntries(per.data.data.filter((v:any)=>wanted.includes(v.permission)).map((v:any)=>[v.permission,v.status==='granted'?'granted':v.status==='declined'?'declined':'other'])):{};
 const permissions=Object.fromEntries(wanted.map(v=>[v,per.ok?(granted[v]||'not_listed'):'unknown']));
 const pageToken=pg.ok&&pg.data?.id===page&&typeof pg.data?.access_token==='string'?pg.data.access_token:null;
 let subscriptions:any={ok:false,reason:'no_page_token'},feed:any={ok:false,reason:'no_page_token'},comments:any={ok:false,reason:'no_page_token'};
 const appId=Deno.env.get('META_APP_ID')?.trim(),appSecret=Deno.env.get('META_APP_SECRET')?.trim();
 let debug:any={ok:false,reason:'app_credentials_not_configured'};
 if(appId&&appSecret){const d=await graph('debug_token',appId+'|'+appSecret,{input_token:token});debug={...status(d),...(d.ok?{is_valid:d.data?.data?.is_valid===true,app_id:d.data?.data?.app_id??null,expires_at:d.data?.data?.expires_at??null,data_access_expires_at:d.data?.data?.data_access_expires_at??null}: {})};}
 if(pageToken){const [sub,posts]=await Promise.all([graph(page+'/subscribed_apps',pageToken,{limit:'50'}),graph(page+'/feed',pageToken,{fields:'id',limit:'1'})]);
 const apps=Array.isArray(sub.data?.data)?sub.data.data:[];
 const knownApp=debug.ok&&debug.app_id?String(debug.app_id):null;
 subscriptions={...status(sub),app_count:sub.ok?apps.length:null,any_feed:sub.ok?apps.some((x:any)=>Array.isArray(x.subscribed_fields)&&x.subscribed_fields.includes('feed')):null,own_app_feed:sub.ok&&knownApp?apps.some((x:any)=>String(x.id)===knownApp&&Array.isArray(x.subscribed_fields)&&x.subscribed_fields.includes('feed')):null,paginated:!!sub.data?.paging?.next};
 feed={...status(posts),sample_found:posts.ok&&!!posts.data?.data?.[0]?.id};
 const post=posts.data?.data?.[0]?.id;
 if(posts.ok&&typeof post==='string'&&/^\d+_\d+$/.test(post)){const c=await graph(post+'/comments',pageToken,{fields:'id,from{id}',limit:'3'});
 const sample=Array.isArray(c.data?.data)?c.data.data:[];
 comments={...status(c),sample_count:c.ok?sample.length:null,author_id_present:c.ok?sample.some((x:any)=>typeof x.from?.id==='string'):null};}
 else comments={ok:false,reason:'no_sample_post'};
 }
 return out({ok:me.ok&&!!pageToken,checked_at:new Date().toISOString(),api_version:'v26.0',page_id:page,user_token_read:status(me),page_access_token_available:!!pageToken,page_read:status(pg),permission_read:status(per),permissions,debug,subscriptions,feed,comments,facebook_login:'not_tested',public_reply:'not_tested_read_only',webhook_delivery:'not_tested_read_only'});
 }catch{return out({error:'診斷未完成；未回傳任何憑證或原始上游內容'},502);}
});