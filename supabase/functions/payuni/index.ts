import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";

const allowedOrigins = new Set(["https://fullray2026-bit.github.io", "https://www.thefrea.com", "https://thefrea.com"]);
const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

import {createCipheriv,createDecipheriv,createHash,timingSafeEqual} from "node:crypto";
import {Buffer} from "node:buffer";
const mer="U033895320", key=Deno.env.get("PAYUNI_HASH_KEY")||"", iv=Deno.env.get("PAYUNI_HASH_IV")||"";
const configured=Buffer.byteLength(key)===32&&Buffer.byteLength(iv)===16;
const base=Deno.env.get("SUPABASE_URL")+"/functions/v1/payuni";
function hash(data:string){return createHash("sha256").update(key+data+iv).digest("hex").toUpperCase()}
function seal(fields:Record<string,string>){
 const c=createCipheriv("aes-256-gcm",Buffer.from(key),Buffer.from(iv));
 const encrypted=Buffer.concat([c.update(new URLSearchParams(fields).toString()),c.final()]);
 const EncryptInfo=Buffer.from(encrypted.toString("base64")+":::"+c.getAuthTag().toString("base64")).toString("hex");
 return {MerID:mer,Version:"2.0",EncryptInfo,HashInfo:hash(EncryptInfo)};
}
function verify(data:string,signature:string){
 if(!/^[0-9a-f]{2,32000}$/i.test(data)||!/^\w{64}$/.test(signature)||!timingSafeEqual(Buffer.from(hash(data)),Buffer.from(signature.toUpperCase())))throw Error();
 const [cipher,tag]=Buffer.from(data,"hex").toString().split(":::");
 const dec=createDecipheriv("aes-256-gcm",Buffer.from(key),Buffer.from(iv),{authTagLength:16});
 dec.setAuthTag(Buffer.from(tag,"base64"));
 const plain=Buffer.concat([dec.update(Buffer.from(cipher,"base64")),dec.final()]).toString();
 return plain.trim().startsWith("{")?JSON.parse(plain):Object.fromEntries(new URLSearchParams(plain));
}
function atmFields(orderNumber:string,ref:string,totalAmount:number){
    const fields=seal({MerID:mer,ATM:"1",MerTradeNo:ref,TradeAmt:String(totalAmount),Timestamp:String(Math.floor(Date.now()/1000)),ProdDesc:"frea "+orderNumber,NotifyURL:base+"/notify",BackURL:base+"/return"});
    return fields;
}
async function reconcile(ref:string){
 if(!/^F[RG][A-F0-9]{22}$/.test(ref))return new Response("Invalid",{status:400});
 try{
 const fields=seal({MerID:mer,MerTradeNo:ref,Timestamp:String(Math.floor(Date.now()/1000))});
 const response=await fetch("https://api.payuni.com.tw/api/trade/query",{signal:AbortSignal.timeout(7500),method:"POST",body:new URLSearchParams({...fields,Version:"2.0"})});
 const result=await response.json();
 const decoded=result.EncryptInfo&&result.HashInfo?verify(result.EncryptInfo,result.HashInfo):null;

const p=Object.fromEntries(Object.entries(decoded||{}).map(([k,v])=>[k.replace(/^Result\[0\]\[(.+)\]$/,"$1"),v]));

 if(result.MerID!==mer||result.Status!=="SUCCESS"||decoded?.Status!=="SUCCESS"||p.MerTradeNo!==ref||
    !/^\d+$/.test(String(p.TradeAmt))||!p.TradeNo||String(p.Gateway)!=="2"||String(p.PaymentType)!=="2")
   return new Response("Check transaction",{status:502});
 if(String(p.TradeStatus)!=="1")return new Response("Pending",{status:202});
 const admin=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
 const trade=String(p.TradeNo);
 if(ref.startsWith("FG")){
   const {data:paid,error}=await admin.rpc("frea_atm_group_paid",{p_ref:ref,p_amount:Number(p.TradeAmt),p_trade:trade});
   if(error)return new Response("Retry",{status:500});
   return paid?new Response("SUCCESS"):new Response("Check group",{status:409});
 }
 const {data,error}=await admin.from("orders").update({status:"paid",payuni_trade_no:trade,payuni_paid_at:new Date().toISOString(),payuni_method:"ATM 轉帳",updated_at:new Date().toISOString()}).eq("payuni_ref",p.MerTradeNo).eq("currency","TWD").eq("total_amount",Number(p.TradeAmt)).eq("status","pending_payment").is("payuni_trade_no",null).select("id");
 if(error)return new Response("Retry",{status:500});
 if(!data?.length){
 const {data:old}=await admin.from("orders").select("id").eq("payuni_ref",p.MerTradeNo).eq("payuni_trade_no",trade).eq("total_amount",Number(p.TradeAmt)).maybeSingle();
 if(!old)return new Response("Check order",{status:409});
 }
 return new Response("SUCCESS");

 }catch{return new Response("Retry",{status:503})}
}
async function notify(req:Request){
 if(!configured||req.method!=="POST")return new Response("Unavailable",{status:503});
 try{
   const data=await req.formData();
   const p=verify(String(data.get("EncryptInfo")),String(data.get("HashInfo")));
   if((p.MerID??data.get("MerID"))!==mer||p.NewMerTradeNo||!p.MerTradeNo)throw Error();
   if(String(p.TradeStatus)==="0")return new Response("SUCCESS");
   const result=await reconcile(p.MerTradeNo);
   if(result.status===202)return new Response("Retry",{status:503});
   return result;
 }catch{return new Response("Invalid",{status:400})}
}
async function reconcileBatch(req:Request){
 const ticket=req.headers.get("X-ATM-Ticket")||"";
 if(req.method!=="POST"||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(ticket))return new Response("Forbidden",{status:403});
 if(!configured)return new Response("Unavailable",{status:503});
 const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
 const {data:refs,error}=await db.rpc("frea_claim_atm_batch",{p_ticket:ticket});
 if(error)return new Response("Unavailable",{status:503});
 if(!Array.isArray(refs))return new Response("Forbidden",{status:403});
 const counts={checked:refs.length,paid:0,pending:0,failed:0};
 for(let i=0;i<refs.length;i+=4){
   const results=await Promise.allSettled(refs.slice(i,i+4).map(ref=>reconcile(ref)));
   for(const r of results){
     if(r.status==="fulfilled"&&r.value.status===200)counts.paid++;
     else if(r.status==="fulfilled"&&r.value.status===202)counts.pending++;
     else counts.failed++;
   }
 }
 if(counts.failed)console.warn("ATM reconciliation",counts);
 return Response.json(counts,{status:counts.failed?207:200});
}
function responseJson(body: unknown, status = 200, headers: Record<string, string> = corsHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  const route=new URL(req.url).pathname.split("/").pop();
  if(route==="reconcile")return reconcileBatch(req);
  if(route==="notify")return notify(req);
  if(route==="return")return Response.redirect("https://www.thefrea.com/checkout.html?payuni=return",303);
  const origin = req.headers.get("Origin");
  const headers: Record<string, string> = { ...corsHeaders, Vary: "Origin" };
  if (origin && allowedOrigins.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  const json = (body: unknown, status = 200) => responseJson(body, status, headers);
  if (origin && !allowedOrigins.has(origin)) return json({ error: "Origin not allowed" }, 403);
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if(route==="ready")return json({ready:configured});
  if(!configured)return json({error:"線上付款尚未開放，購物車內容會保留。"},503);
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "請先登入會員。" }, 401);

    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const publishableKeys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const publishableKey = publishableKeys.default ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const secretKey = secretKeys.default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    const userClient = createClient(url, publishableKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const token = authHeader.slice(7);
    const { data: { user }, error: userError } = await userClient.auth.getUser(token);
    if (userError || !user || user.is_anonymous) return json({ error: "會員登入已失效，請重新登入。" }, 401);

    const body = await req.json();
    if(route==="combined"){
      const numbers=body.orderNumbers;
      if(!Array.isArray(numbers)||numbers.length<2||numbers.some(n=>typeof n!=="string"||!n||n.length>64)||
        new Set(numbers).size!==numbers.length||!Number.isSafeInteger(body.amount)||body.amount<=0)
        return json({error:"請選擇至少兩筆不同的待付款訂單。"},400);
      const db=createClient(url,secretKey,{auth:{persistSession:false}});
      const {data:group,error}=await db.rpc("frea_atm_group_begin",{p_owner:user.id,p_numbers:numbers,p_amount:body.amount,
        p_ref:"FG"+crypto.randomUUID().replaceAll("-","").slice(0,22).toUpperCase()});
      if(error||!group)return json({error:"訂單金額或付款狀態已變更，請重新確認訂單。"},409);
      return json({groupRef:group.ref,amount:group.amount,fields:atmFields(group.ref,group.ref,group.amount)});
    }
    if(route==="sync"){
      const db=createClient(url,secretKey,{auth:{persistSession:false}});
      const {data:o}=await db.from("orders").select("payuni_ref,payuni_group_ref").eq("user_id",user.id)
        .eq("order_number",String(body.orderNumber||"")).eq("status","pending_payment").eq("currency","TWD").maybeSingle();
      if(!o?.payuni_ref&&!o?.payuni_group_ref)return json({error:"請重新確認訂單"},409);
      const response=await reconcile(o.payuni_group_ref||o.payuni_ref);
      return json({checked:response.ok},response.status);
    }
    if(route==="existing"){
      const number=String(body.orderNumber??"");
      if(!number||number.length>64||!Number.isSafeInteger(body.amount)||body.amount<=0)return json({error:"請核對訂單資料。"},400);
      const db=createClient(url,secretKey,{auth:{persistSession:false}});
      const eligible=()=>db.from("orders");
      const filter=(q:any)=>q.is("payuni_group_ref",null).eq("user_id",user.id).eq("order_number",number).eq("status","pending_payment")
        .eq("currency","TWD").eq("total_amount",body.amount).is("payment_proof_path",null)
        .is("payuni_trade_no",null).is("payuni_paid_at",null);
      const cols="order_number,total_amount,payuni_ref";
      const previous=await filter(eligible().select(cols)).maybeSingle();
      let order=previous.data;
      if(previous.error||!order)return json({error:"訂單狀態或金額已變更，請重新整理訂單紀錄。"},409);
      if(!order.payuni_ref){
        const ref="FR"+crypto.randomUUID().replaceAll("-","").slice(0,22).toUpperCase();
        const result=await filter(eligible().update({payuni_ref:ref})).is("payuni_ref",null).select(cols).maybeSingle();
        if(result.error||!result.data)return json({error:"訂單已變更，請重新整理後再試。"},409);
        order=result.data;
      }
      return json({orderNumber:order.order_number,fields:atmFields(order.order_number,order.payuni_ref,Number(order.total_amount))});
    }
    const inputItems = Array.isArray(body.items) ? body.items : [];
    if (!inputItems.length) return json({ error: "購物車沒有商品。" }, 400);

    const admin = createClient(url, secretKey, { auth: { persistSession: false } });
    const productSlugs = [...new Set(inputItems.map((item: { id?: string }) => String(item.id ?? "")))];
    const { data: dbProducts, error: productError } = await admin
      .from("products")
      .select("id,slug,name,specification,price,currency,stock_quantity,is_active")
      .in("slug", productSlugs)
      .eq("is_active", true);
    if (productError) throw productError;
    if (!dbProducts || dbProducts.length !== productSlugs.length) {
      throw new Error("部分商品已下架或資料不正確，請重新整理購物車。");
    }

    const productIds = dbProducts.map((product) => product.id);
    const { data: dbVariants, error: variantError } = await admin
      .from("product_variants")
      .select("id,product_id,option_value,stock_quantity,is_active")
      .in("product_id", productIds)
      .eq("is_active", true);
    if (variantError) throw variantError;

    const productsBySlug = new Map(dbProducts.map((product) => [product.slug, product]));
    const variants = dbVariants ?? [];
    const counts=new Map<string,number>();
    const items = inputItems.map((item: { id?: string; variantId?: string; quantity?: number }) => {
      const productId = String(item.id ?? "");
      const product = productsBySlug.get(productId);
      const quantity = Number(item.quantity);
      if (!product || !Number.isInteger(quantity) || quantity < 1 || quantity > 99 || quantity > Number(product.stock_quantity)) {
        throw new Error("商品數量或庫存資料不正確，請重新整理購物車。");
      }

      const count=(counts.get(productId)||0)+quantity;counts.set(productId,count);
      if(count>Number(product.stock_quantity))throw Error("庫存不足");
      const productVariants = variants.filter((variant) => variant.product_id === product.id);
      let specification = String(product.specification ?? "");
      if (productVariants.length) {
        const variant = productVariants.find((entry) => entry.id === String(item.variantId ?? ""));
        if (!variant) throw new Error("請重新選擇商品顏色。");
        const vk="variant:"+variant.id;counts.set(vk,(counts.get(vk)||0)+quantity);if (counts.get(vk)! > Number(variant.stock_quantity)) throw new Error("選擇的商品顏色庫存不足。");
        specification += "｜顏色：" + variant.option_value;
      }

      const currency = String(product.currency ?? "");
      if (!["JPY", "TWD"].includes(currency)) throw new Error("商品幣別設定不正確。");
      return {
        name: String(product.name),
        specification,
        price: Number(product.price),
        currency,
        quantity,
      };
    });

    const currencies = [...new Set(items.map((item) => item.currency))];
    if (currencies.length !== 1) throw new Error("新台幣與日圓商品無法合併結帳，請分開處理。");
    const currency = currencies[0];
    const subtotalAmount = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const serviceFee = currency === "TWD" && subtotalAmount < 2500 ? 80 : 0;
    const totalAmount = subtotalAmount + serviceFee;

    const shipping = body.shipping ?? {};
    for (const field of ["postalCode", "address", "recipientPhone", "recipientName"]) {
      if (!String(shipping[field] ?? "").trim()) return json({ error: "請完整填寫收件資料。" }, 400);
    }

    if(currency!=="TWD"||!Number.isSafeInteger(totalAmount)||totalAmount<=0||body.amount!==totalAmount)return json({error:"商品價格或幣別已變更，請返回購物車確認。"},400);
    const ref="FR"+crypto.randomUUID().replaceAll("-","").slice(0,22).toUpperCase();
    const orderNumber="FR"+new Date(Date.now()+28800000).toISOString().slice(0,10).replaceAll("-","")+"-"+ref.slice(2,10);
    const fields=atmFields(orderNumber,ref,totalAmount);
    const lines=[...items];if(serviceFee)lines.push({name:"台灣國內運費及作業費",specification:"商品小計未達新台幣 2,500 元",price:serviceFee,quantity:1,kind:"expense"});
    const {error}=await admin.rpc("frea_payuni_begin",{p_user:user.id,p_number:orderNumber,p_request:body.requestId,p_ref:ref,p_shipping:shipping,p_items:lines,p_amount:totalAmount});
    if(error)return json({error:error.code==="23505"?"此筆結帳已送出，請至會員訂單確認。":"無法建立訂單，請稍後再試。"},409);
    return json({orderNumber,fields});
  }catch{return json({error:"請確認商品、庫存及收件資料。"},400)}
});