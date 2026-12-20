(function () {
  "use strict";

  const config = window.freaSupabaseConfig;
  const sdk = window.supabase;
  if (!config || !sdk) {
    console.error("Supabase client failed to load.");
    return;
  }

  const recoveryHash = new URLSearchParams(window.location.hash.slice(1));
  let recoveryMode = recoveryHash.get("type") === "recovery" || new URLSearchParams(window.location.search).get("view") === "reset";
  let recoveryReady = false;
  const client = sdk.createClient(config.url, config.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  const byId = (id) => document.getElementById(id);
  const registerView = byId("registerView");
  const loginView = byId("loginView");
  const memberView = byId("memberView");
  const registerForm = byId("registerForm");
  const loginForm = byId("loginForm");
  const profileForm = byId("profileForm");
  const deliveryForm = byId("deliveryForm");
  const ezwayForm = byId("ezwayForm") || deliveryForm;
  const storeDeliveryForm = byId("storeDeliveryForm");
  const membershipForm = byId("membershipForm");
  const query = new URLSearchParams(window.location.search);
  const returnTo = ["personal-shopping.html","checkout.html"].includes(query.get("return")) ? query.get("return") : "";
  const emailRedirectUrl = returnTo
    ? new URL("register.html?view=login&return=" + encodeURIComponent(returnTo), window.location.href).href
    : "https://fullray2026-bit.github.io/frea/register.html";
  let currentUser = null;
  let currentAddressId = null;
  let currentMemberAccount = null;
  let currentApplication = null;
  const memberTypeLabels = { A01: "A01 fréa 內部專用", B01: "B01 企業會員", C01: "C01 團購主／部落客", D01: "D01 一般會員", FB01: "FB01 社團會員" };
  const reviewLabels = { not_required: "一般會員", draft: "資料尚未送出", submitted: "待審核", under_review: "審核中", approved: "審核通過", changes_requested: "請補充資料", rejected: "審核未通過" };
  const formatMoney = (amount, currency) => (currency === "JPY" ? "¥" : "NT$") + Number(amount || 0).toLocaleString(currency === "JPY" ? "ja-JP" : "zh-TW");

  function message(id, text, type) {
    const element = byId(id);
    if (!element) return;
    element.textContent = text;
    element.className = "auth-message is-" + type;
  }

  function clearMessages() {
    document.querySelectorAll(".auth-message").forEach((element) => {
      element.textContent = "";
      element.className = "auth-message";
    });
  }

  function redirectAfterAuth() {
    if (recoveryMode || !returnTo) return false;
    window.location.replace(returnTo);
    return true;
  }

  function show(view, scroll) {
    clearMessages();
    registerView.hidden = view !== "register";
    loginView.hidden = view !== "login";
    memberView.hidden = view !== "member";
    byId("forgotView").hidden = view !== "forgot";
    byId("resetView").hidden = view !== "reset";
    if (returnTo === "personal-shopping.html" && ["register", "login"].includes(view)) {
      message(view === "register" ? "registerReturnMessage" : "loginReturnMessage", "請先加入或登入會員，再填寫自選代購需求。", "success");
    }
    if (scroll !== false) window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function setField(form, name, value) {
    const field = form.elements.namedItem(name);
    if (field) field.value = value || "";
  }

  function activateTab(name) {
    document.querySelectorAll("[data-member-tab]").forEach((button) => {
      button.classList.toggle("is-active", button.dataset.memberTab === name);
    });
    document.querySelectorAll("[data-member-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.memberPanel !== name;
    });
    clearMessages();
    if(name==="orders")refreshPendingOrders();
  }

  function toggleRegistrationFields() {
    const type = registerForm.elements.member_type.value;
    byId("businessFields").hidden = type !== "B01";
    byId("creatorFields").hidden = type !== "C01";
    registerForm.querySelectorAll("#businessFields input,#businessFields select").forEach(el => el.required = type === "B01" && el.name !== "proof_file");
    registerForm.querySelectorAll("#creatorFields textarea,#creatorFields input").forEach(el => el.required = type === "C01");
  }

  function fillApplication(account, application) {
    currentMemberAccount = account || {};
    currentApplication = application || null;
    byId("memberNumber").textContent = account?.member_number || "—";
    byId("memberTypeLabel").textContent = memberTypeLabels[account?.member_type] || "—";
    byId("wholesaleStatus").textContent = account?.wholesale_approved ? "批發採購會員" : (account?.member_type === "B01" || account?.member_type === "C01" ? "審核中／未通過" : "一般採購");
    const status = byId("membershipStatus");
    const needsReview = ["B01","C01"].includes(account?.member_type);
    membershipForm.hidden = !needsReview || application?.status === "approved" || application?.status === "under_review" || application?.status === "submitted";
    status.textContent = needsReview ? (reviewLabels[application?.status || account?.review_status || "draft"] || "待處理") : "目前會員類別不需要額外審核。";
    status.className = "application-status" + (["draft","submitted","under_review","changes_requested"].includes(application?.status) ? " is-pending" : application?.status === "rejected" ? " is-rejected" : "");
    if (!needsReview) return;
    byId("applicationType").value = memberTypeLabels[account.member_type];
    document.querySelectorAll(".business-application").forEach(el => el.hidden = account.member_type !== "B01");
    document.querySelectorAll(".creator-application").forEach(el => el.hidden = account.member_type !== "C01");
    ["company_name","tax_id","company_address","company_phone","representative_name","proof_type","community_links","applicant_note"].forEach(name => setField(membershipForm,name,application?.[name]));
    membershipForm.elements.join_permission.checked = Boolean(application?.join_permission);
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>'"]/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
    })[character]);
  }

  function readableError(error) {
    const text = String(error && error.message || "").toLowerCase();
    if (text.includes("invalid login credentials")) return "Email 或密碼不正確。";
    if (text.includes("email not confirmed")) return "請先到信箱完成 Email 驗證，再回來登入。";
    if (text.includes("user already registered")) return "此 Email 已經註冊，請直接登入。";
    if (text.includes("password")) return "密碼格式不符合要求，請使用至少 8 碼。";
    if (text.includes("rate limit")) return "操作次數過多，請稍後再試。";
    return "目前無法完成操作，請稍後再試。";
  }

  let paying=false;
  const choices=()=>Array.from(byId("orderList").querySelectorAll("[data-combine]"));
  function updateCombined(){
    const inputs=choices();
    byId("combineBar").hidden=inputs.length<2;
    for(const b of inputs){b.parentElement.hidden=inputs.length<2;if(inputs.length<2)b.checked=false;}
    const selected=inputs.filter(b=>b.checked);
    const all=byId("combineAll");
    all.checked=inputs.length>0&&selected.length===inputs.length;
    all.indeterminate=selected.length>0&&!all.checked;
    byId("combineAmount").textContent=selected.length+" 筆 · "+formatMoney(selected.reduce((a,b)=>a+Number(b.dataset.amount),0),"TWD");
    for(const b of inputs){
      const pay=b.closest("article").querySelector("[data-pay-order]");
      if(!pay||paying)continue;
      pay.hidden=selected.length>=2;
    }
    byId("combineReview").disabled=byId("combinePay").disabled=paying||selected.length<2;
  }
  byId("combineAll").onchange=e=>{for(const b of choices())b.checked=e.target.checked;updateCombined()};
  byId("orderList").addEventListener("change",updateCombined);
  function reviewCombined(event){
    if(paying||!currentUser)return;
    const uid=currentUser.id, selected=choices().filter(b=>b.checked);
    if(selected.length<2)return;
    const entries=selected.map(b=>({
      id:b.closest("article").dataset.memberOrderId, number:b.dataset.combine,
      version:b.dataset.psVersion, amount:Number(b.dataset.amount)
    }));
    const unchanged=()=>currentUser?.id===uid&&!paying&&
      choices().filter(b=>b.checked).length===entries.length&&
      selected.every((b,i)=>b.isConnected&&b.checked&&b.dataset.combine===entries[i].number&&
        Number(b.dataset.amount)===entries[i].amount&&b.dataset.psVersion===entries[i].version);
    window.freaOrderDetails.review(client,uid,entries,event.currentTarget,unchanged,()=>{
      if(unchanged())payExisting(byId("combinePay"));
    });
  }
  byId("combineReview").onclick=byId("combinePay").onclick=reviewCombined;
  window.addEventListener("pageshow",event=>{if(event.persisted&&currentUser)renderOrders()});
  async function payExisting(button){
    if(paying||!currentUser)return;
    const uid=currentUser.id,group=button.dataset.group;
    const combined=button.id==="combinePay"||!!group;
    const selected=group?Array.from(byId("orderList").querySelectorAll("[data-group]")).filter(b=>b.dataset.group===group):
      combined?choices().filter(b=>b.checked):[button];
    const numbers=selected.map(b=>b.dataset.combine||b.dataset.payOrder);
    const amount=selected.reduce((sum,b)=>sum+Number(b.dataset.amount),0),orderNumber=numbers[0];
    const selection=selected.map((b,i)=>({num:numbers[i],amt:Number(b.dataset.amount),kind:b.hasAttribute("data-ps-version")?"personal":"order",version:b.dataset.psVersion}));
    const includesPersonal=selection.some(x=>x.kind==="personal");
    if(includesPersonal){
      if((group&&button.dataset.size&&selected.length!==Number(button.dataset.size))||(!group&&combined&&numbers.length<2)){await renderOrders();return;}
      const detail=selection.map(x=>x.num+"　"+formatMoney(x.amt,"TWD")).join("\n");
      const notice=group?"如已取號，請使用原帳號，請勿重複付款。":combined?"各筆運費不變。開始付款後無法拆分。":"開始付款後無法再加入合併付款。";
      if(!window.confirm("確認代購報價與付款金額\n\n"+detail+"\n合計 "+formatMoney(amount,"TWD")+"\n\n"+notice+"\n請先查看明細。確認接受報價並前往 PAYUNi？"))return;
    }else if(combined){
      if(numbers.length<2){await renderOrders();return;}
      const notice=group?"已有合併付款紀錄。若已取號，請使用原帳號，請勿重複付款。":"各筆運費維持不變。開始後將固定為同一組付款，無法再分開取號。";
      if(!window.confirm("合併付款 · "+numbers.length+" 筆 ｜ "+formatMoney(amount,"TWD")+"\n\n"+numbers.join("\n")+"\n\n"+notice+"\n前往 PAYUNi？"))return;
    }else if(button.dataset.started&&!window.confirm("這筆訂單已進入過付款流程。如已取號，請使用原虛擬帳號，已付款請勿重複轉帳。仍要繼續嗎？"))return;
    const original=button.textContent;
    paying=true;button.disabled=true;button.textContent="連線中…";
    try{
      const {data,error}=await client.functions.invoke(includesPersonal?"payuni/personal":combined?"payuni/combined":"payuni/existing",{body:includesPersonal?{selection,amount,acceptQuote:true}:combined?{orderNumbers:numbers,amount}:{orderNumber,amount}});
      if(error||!data?.fields||uid!==currentUser?.id||((combined||includesPersonal)?(!data.groupRef||data.amount!==amount):data.orderNumber!==orderNumber)){
        const info=await error?.context?.json?.().catch(()=>null);
        throw Error(info?.error||"無法開啟付款頁，請重新確認訂單狀態。");
      }
      button.dataset.started="1";
      sessionStorage.setItem("frea-payuni-order",JSON.stringify({uid,includesPersonal,personalFirst:selection[0].kind==="personal",number:orderNumber,groupRef:data.groupRef,count:numbers.length,amount}));
      const form=document.createElement("form");
      form.method="POST";form.action="https://api.payuni.com.tw/api/upp";
      for(const name of ["MerID","Version","EncryptInfo","HashInfo"]){
        const input=document.createElement("input");
        input.type="hidden";input.name=name;input.value=data.fields[name];form.append(input);
      }
      document.body.append(form);form.submit();form.remove();
    }catch(e){window.alert(e.message||"暫時無法付款，請稍後重試。");if(currentUser?.id===uid)await renderOrders();}
    finally{button.disabled=false;button.textContent=original;paying=false;updateCombined();}
  }

  function showOrderDetails(event){
    if(event.target.closest(".combine-check"))return;
    const pay=event.target.closest("[data-pay-order]");
    if(pay){if(event.type==="click")payExisting(pay);return;}
    if(event.type==="keydown"&&event.target.closest("button"))return;
    const row=event.target.closest("[data-member-order-id]");
    if(!row||!currentUser)return;
    if(event.type==="keydown"&&!["Enter"," "].includes(event.key))return;
    event.preventDefault();
    window.freaOrderDetails?.open(client,row.dataset.memberOrderId,currentUser.id,row.querySelector("button")||row,row.dataset.memberOrderKind);
  }
  byId("orderList").addEventListener("click",showOrderDetails);
  byId("orderList").addEventListener("keydown",showOrderDetails);

  const statuses = { pending_payment: "待付款", payment_review: "對帳中", paid: "已收款", processing: "備貨中", shipped: "已出貨", completed: "已完成", cancelled: "已取消" };
  let checkingOrders=false;
  async function refreshPendingOrders(){
    const visible=()=>currentUser && !document.hidden && !memberView.hidden &&
      !document.querySelector('[data-member-panel="orders"]').hidden && !paying;
    if(checkingOrders||!visible())return;
    const rows=Array.from(byId("orderList").querySelectorAll("[data-awaiting-payment]"));
    const ps=Array.from(byId("orderList").querySelectorAll("[data-ps-revision]"));
    if(!rows.length&&!ps.length)return;
    const uid=currentUser.id;
    checkingOrders=true;
    try{
      for(let i=0;i<ps.length;i+=60){
        const batch=ps.slice(i,i+60);
        const result=await client.from("personal_shopping_requests").select("id,updated_at").eq("user_id",uid).in("id",batch.map(r=>r.dataset.memberOrderId)).abortSignal(AbortSignal.timeout?.(12000));
        if(!visible()||currentUser.id!==uid)return;
        if(!result.error&&batch.some(r=>r.isConnected&&!result.data?.some(x=>String(x.id)===r.dataset.memberOrderId&&x.updated_at===r.dataset.psRevision))){await renderOrders();return;}
      }
      for(let i=0;i<rows.length;i+=60){
        const batch=rows.slice(i,i+60);
        const {data,error}=await client.from("orders").select("id,status,payuni_ref,payuni_group_ref,payment_proof_path,total_amount")
          .eq("user_id",uid).in("id",batch.map(row=>row.dataset.memberOrderId))
          .abortSignal(AbortSignal.timeout?.(12000));
        if(error||!visible()||currentUser.id!==uid)return;
        for(const order of data||[]){
          const row=batch.find(r=>r.dataset.memberOrderId===String(order.id));
          if(row?.isConnected&&order.status==="pending_payment"&&row.dataset.paymentKey!==paymentKey(order)){await renderOrders();return;}
          if(!row?.isConnected||order.status==="pending_payment"||!statuses[order.status])continue;
          const label=statuses[order.status];
          row.querySelector("[data-order-status]").textContent=label;
          row.querySelector("[data-pay-order]")?.remove();
          row.querySelector(".combine-check")?.remove();updateCombined();
          row.removeAttribute("data-awaiting-payment");
          window.freaOrderDetails?.updateStatus?.(order.id,label);
        }
      }
    }catch{ /* Keep the existing list and retry on the next tick. */ }
    finally{checkingOrders=false;}
  }
  window.setInterval(refreshPendingOrders,15000);
  document.addEventListener("visibilitychange",refreshPendingOrders);
  window.addEventListener("pageshow",refreshPendingOrders);

  const paymentKey=o=>[o.payuni_group_ref||o.payuni_ref||"",o.total_amount,!!o.payment_proof_path].join("|");
  async function renderOrders() {
    window.freaOrderDetails?.closeReview();
    byId("combineBar").hidden=true;
    const target = byId("orderList");
    const owner=currentUser.id;
    const [orderResult, personalResult] = await Promise.all([
      client.from("orders")
        .select("id,order_number,status,total_amount,currency,created_at,tracking_number,payment_proof_path,payuni_paid_at,payuni_trade_no,payuni_ref,payuni_group_ref")
        .eq("user_id", currentUser.id)
        .order("created_at", { ascending: false }),
      client.from("personal_shopping_requests")
        .select("id,request_number,status,quote_amount,quote_currency,service_direction,created_at,updated_at,payuni_group_ref,payuni_paid_at,payuni_group_trade_no")
        .eq("user_id", currentUser.id)
        .order("created_at", { ascending: false })
    ]);
    if(currentUser?.id!==owner)return;
    if (orderResult.error || personalResult.error) {
      target.innerHTML = '<div class="member-empty"><strong>暫時無法讀取訂單</strong><p>請稍後重新整理頁面。</p></div>';
      return;
    }
    const data = [
      ...(orderResult.data || []).map(order => ({ ...order, kind: "order" })),
      ...(personalResult.data || []).map(order => ({ ...order, kind: "personal" }))
    ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    if (!data.length) {
      target.innerHTML = '<div class="member-empty"><strong>目前尚無訂單</strong><p>完成購物後，訂單編號、日期、金額與處理狀態會顯示在這裡。</p></div>';
      return;
    }

    const personalStatuses = { new: "新需求", reviewing: "確認中", quoted: "已報價", confirmed: "客人已確認", purchased: "日本已下單", shipped: "已寄出", shipped_unpaid: "出貨待匯款", payment_received: "已收款", completed: "已完成", cancelled: "已取消" };
    target.innerHTML = data.map((order) => {
      const date = new Intl.DateTimeFormat("zh-TW", { dateStyle: "medium" }).format(new Date(order.created_at));
      if (order.kind === "personal") {
        const total = order.quote_amount == null
          ? "尚未報價"
          : formatMoney(order.quote_amount, order.quote_currency || "TWD");
        const number=escapeHtml(order.request_number),amount=Number(order.quote_amount);
        const group=escapeHtml(order.payuni_group_ref||"");
        const eligible=["quoted","confirmed","shipped_unpaid","purchased"].includes(order.status);
        const canPay=eligible&&order.service_direction==="jp_to_tw"&&order.quote_currency==="TWD"&&Number.isSafeInteger(amount)&&amount>0&&!order.payuni_paid_at&&!order.payuni_group_trade_no;
        const attr=' data-amount="'+amount+'" data-ps-version="'+escapeHtml(order.updated_at)+'"';
        const pick=canPay&&!group?'<label class="combine-check" hidden><input type="checkbox" data-combine="'+number+'"'+attr+' aria-label="選取代購單 '+number+'">加入合併付款</label>':'';
        const size=group?data.filter(x=>x.payuni_group_ref===order.payuni_group_ref).length:0;
        const pay=canPay?'<button type="button" class="order-pay" data-pay-order="'+number+'"'+attr+(group?' data-size="'+size+'" data-group="'+group+'"':'')+'>'+(group?(size>1?"繼續合併付款":"繼續付款"):"立即付款")+'</button>':'';
        const state=order.service_direction==='tw_to_jp'&&order.status==='purchased'?'台灣已下單':personalStatuses[order.status]||order.status;
        return '<article class="member-order shop-order" data-member-order-kind="personal" data-member-order-id="'+escapeHtml(order.id)+'" data-ps-revision="'+escapeHtml(order.updated_at)+'"><div><strong>'+number+'</strong><small>'+escapeHtml(date)+' · <span data-order-status>'+escapeHtml(state)+(order.payuni_paid_at&&order.status!=="payment_received"?" · 已收款":"")+'</span></small>'+pick+'</div><div class="order-total">'+escapeHtml(total)+'</div><div class="order-actions"><button type="button" aria-haspopup="dialog" aria-label="查看代購明細 '+number+'">查看明細</button>'+pay+'</div></article>';
      }
      const total = formatMoney(order.total_amount, order.currency || "TWD");
      const tracking = order.status === "shipped" && order.tracking_number
        ? '<small>出貨單號：' + escapeHtml(order.tracking_number) + '</small>'
        : "";
      const canPay=order.status==="pending_payment" && order.currency==="TWD" && Number.isSafeInteger(Number(order.total_amount)) && Number(order.total_amount)>0 && !order.payment_proof_path && !order.payuni_trade_no && !order.payuni_paid_at;
      const number=escapeHtml(order.order_number);
      const group=escapeHtml(order.payuni_group_ref||"");
      const pick=canPay&&!group&&!order.payuni_ref?'<label class="combine-check" hidden><input type="checkbox" data-combine="'+number+'" data-amount="'+Number(order.total_amount)+'" aria-label="選取訂單 '+number+'">加入合併付款</label>':'';
      const pay=canPay?'<button type="button" class="order-pay" data-pay-order="'+number+'" data-amount="'+Number(order.total_amount)+'"'+(order.payuni_ref?' data-started="1"':'')+(group?' data-group="'+group+'">繼續合併付款':'>立即付款')+'</button>':'';
      return '<article class="member-order shop-order" data-payment-key="'+escapeHtml(paymentKey(order))+'" '+(order.status==="pending_payment"?'data-awaiting-payment ':'')+'data-member-order-id="'+escapeHtml(order.id)+'"><div><strong>'+number+'</strong><small>'+escapeHtml(date)+' · <span data-order-status aria-live="polite">'+escapeHtml(statuses[order.status]||order.status)+'</span></small>'+tracking+pick+'</div><div class="order-total">'+escapeHtml(total)+'</div><div class="order-actions"><button type="button" aria-haspopup="dialog" aria-label="查看明細 '+number+'">查看明細</button>'+pay+'</div></article>';
    }).join("");
    updateCombined();
  }

  async function loadMember(user) {
    currentUser = user;
    const [profileResult, addressResult, ezwayResult, accountResult, applicationResult] = await Promise.all([
      client.from("profiles").select("full_name,phone,newsletter").eq("id", user.id).single(),
      client.from("member_addresses").select("id,recipient_name,recipient_phone,postal_code,address").eq("user_id", user.id).eq("is_default", true).maybeSingle(),
      client.from("ezway_profiles").select("real_name,mobile").eq("user_id", user.id).maybeSingle(),
      client.from("member_accounts").select("member_number,member_type,review_status,wholesale_approved").eq("user_id", user.id).maybeSingle(),
      client.from("membership_applications").select("*").eq("user_id", user.id).maybeSingle()
    ]);
    if (profileResult.error) throw profileResult.error;
    const profile = profileResult.data;
    const address = addressResult.data || {};
    const ezway = ezwayResult.data || {};
    fillApplication(accountResult.data, applicationResult.data);
    currentAddressId = address.id || null;
    byId("memberGreeting").textContent = (profile.full_name || "會員") + "，歡迎回到 fréa。";
    byId("profileEmail").value = user.email || "";
    setField(profileForm, "name", profile.full_name);
    setField(profileForm, "phone", profile.phone);
    profileForm.elements.newsletter.checked = Boolean(profile.newsletter);
    setField(deliveryForm, "recipientName", address.recipient_name);
    setField(deliveryForm, "recipientPhone", address.recipient_phone);
    setField(deliveryForm, "postalCode", address.postal_code);
    setField(deliveryForm, "address", address.address);
    setField(ezwayForm, "ezwayName", ezway.real_name);
    setField(ezwayForm, "ezwayPhone", ezway.mobile);
    try { await window.FreaAddressBook.member(client,user,deliveryForm); } catch { message("deliveryMessage","常用地址暫時無法載入，請重新整理。","error"); }
    await loadStoreDelivery(user,profile);
    await renderOrders();
    activateTab(query.get("tab")==="orders"?"orders":"profile");
    show("member", false);
  }

  byId("showLoginTop").addEventListener("click", (event) => { event.preventDefault(); show("login"); });
  byId("showLogin").addEventListener("click", (event) => { event.preventDefault(); show("login"); });
  byId("showRegister").addEventListener("click", (event) => { event.preventDefault(); show("register"); });
  document.querySelectorAll("[data-member-tab]").forEach((button) => button.addEventListener("click", () => activateTab(button.dataset.memberTab)));
  byId("memberType").addEventListener("change", toggleRegistrationFields);
  toggleRegistrationFields();


  const forgotForm = byId("forgotForm");
  const resetForm = byId("resetForm");
  let sendingReset = false;
  let savingPassword = false;
  byId("showForgotPassword").addEventListener("click", (event) => {
    event.preventDefault();
    forgotForm.elements.email.value = loginForm.elements.email.value;
    show("forgot");
  });
  byId("forgotBackLogin").addEventListener("click", (event) => {
    event.preventDefault(); recoveryMode = false; show("login");
  });
  forgotForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (sendingReset) return;
    sendingReset = true;
    const button = forgotForm.querySelector('[type="submit"]');
    button.disabled = true;
    button.textContent = "寄送中…";
    try {
      const redirect = new URL("register.html", window.location.href);
      redirect.searchParams.set("view", "reset");
      if (returnTo) redirect.searchParams.set("return", returnTo);
      const { error } = await client.auth.resetPasswordForEmail(
        forgotForm.elements.email.value.trim().toLowerCase(),
        { redirectTo: redirect.href }
      );
      if (error) throw error;
      message("forgotMessage", "若此 Email 已註冊，您將收到密碼重設信。請檢查收件匣及垃圾郵件；連結失效時請重新申請。", "success");
    } catch (error) {
      message("forgotMessage", readableError(error), "error");
    } finally {
      sendingReset = false; button.disabled = false; button.textContent = "寄送重設連結";
    }
  });
  resetForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (savingPassword) return;
    if (!recoveryReady) return message("resetMessage", "重設連結已失效，請重新申請。", "error");
    const password = resetForm.elements.password.value;
    if (password.length < 8) return message("resetMessage", "密碼至少需要 8 碼。", "error");
    if (password !== resetForm.elements.confirm_password.value) return message("resetMessage", "兩次輸入的密碼不一致。", "error");
    savingPassword = true;
    const button = resetForm.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const { error } = await client.auth.updateUser({ password });
      if (error) throw error;
      resetForm.reset();
      recoveryReady = false;
      await client.auth.signOut({ scope: "local" });
      recoveryMode = false;
      currentUser = null;
      const cleanUrl = new URL(window.location.href);
      cleanUrl.hash = ""; cleanUrl.searchParams.set("view", "login");
      window.history.replaceState(null, "", cleanUrl.href);
      show("login");
      message("loginMessage", "密碼已更新，請使用新密碼登入。", "success");
    } catch (error) {
      message("resetMessage", readableError(error), "error");
    } finally { savingPassword = false; button.disabled = false; }
  });

  registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = registerForm.querySelector('[type="submit"]');
    const data = new FormData(registerForm);
    const email = String(data.get("email") || "").trim().toLowerCase();
    const password = String(data.get("password") || "");
    const memberType = String(data.get("member_type") || "D01");
    if (password.length < 8) return message("registerMessage", "密碼至少需要 8 碼。", "error");
    if (password !== String(data.get("confirm_password") || "")) return message("registerMessage", "兩次輸入的密碼不一致。", "error");
    submit.disabled = true;
    submit.textContent = "建立中…";
    const { data: authData, error } = await client.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: emailRedirectUrl,
        data: {
          full_name: String(data.get("name") || "").trim(),
          phone: String(data.get("phone") || "").trim(),
          referrer: String(data.get("referrer") || "").trim(),
          newsletter: data.get("newsletter") === "on",
          terms_accepted: true,
          privacy_accepted: true
          ,member_type: memberType
          ,company_name: String(data.get("company_name") || "").trim()
          ,company_address: String(data.get("company_address") || "").trim()
          ,company_phone: String(data.get("company_phone") || "").trim()
          ,tax_id: String(data.get("tax_id") || "").trim()
          ,representative_name: String(data.get("representative_name") || "").trim()
          ,proof_type: String(data.get("proof_type") || "").trim()
          ,community_links: String(data.get("community_links") || "").trim()
          ,join_permission: data.get("join_permission") === "on"
        }
      }
    });
    submit.disabled = false;
    submit.textContent = "建立帳戶";
    if (error) return message("registerMessage", readableError(error), "error");
    registerForm.reset();
    if (authData.session) {
      if (redirectAfterAuth()) return;
      await loadMember(authData.user);
    } else {
      message("registerMessage", "帳戶已建立。請到信箱點擊驗證連結，完成後即可登入。", "success");
    }
  });

  membershipForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(membershipForm);
    const type = currentMemberAccount?.member_type;
    const file = data.get("proof_file");
    if (type === "B01" && !currentApplication?.proof_path && !(file instanceof File && file.size)) return message("membershipMessage", "請選擇公司證明文件。", "error");
    if (file instanceof File && file.size > 5 * 1024 * 1024) return message("membershipMessage", "證明文件不可超過 5MB。", "error");
    let proofPath = currentApplication?.proof_path || null;
    if (file instanceof File && file.size) {
      const ext = (file.name.split(".").pop() || "file").toLowerCase().replace(/[^a-z0-9]/g, "");
      proofPath = currentUser.id + "/qualification-" + Date.now() + "." + ext;
      const upload = await client.storage.from("membership-documents").upload(proofPath, file, { upsert: false, contentType: file.type });
      if (upload.error) return message("membershipMessage", readableError(upload.error), "error");
    }
    const payload = { requested_type: type, status: "submitted", company_name: String(data.get("company_name")||"").trim(), company_address: String(data.get("company_address")||"").trim(), company_phone: String(data.get("company_phone")||"").trim(), tax_id: String(data.get("tax_id")||"").trim(), representative_name: String(data.get("representative_name")||"").trim(), proof_type: String(data.get("proof_type")||"").trim(), proof_path: proofPath, community_links: String(data.get("community_links")||"").trim(), join_permission: data.get("join_permission") === "on", applicant_note: String(data.get("applicant_note")||"").trim(), submitted_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    const result = currentApplication ? await client.from("membership_applications").update(payload).eq("id", currentApplication.id).select().single() : await client.from("membership_applications").insert({ ...payload, user_id: currentUser.id }).select().single();
    if (result.error) return message("membershipMessage", readableError(result.error), "error");
    fillApplication(currentMemberAccount, result.data);
    message("membershipMessage", "審核資料已送出。", "success");
  });

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = loginForm.querySelector('[type="submit"]');
    const data = new FormData(loginForm);
    submit.disabled = true;
    submit.textContent = "登入中…";
    const { data: authData, error } = await client.auth.signInWithPassword({
      email: String(data.get("email") || "").trim().toLowerCase(),
      password: String(data.get("password") || "")
    });
    submit.disabled = false;
    submit.textContent = "登入";
    if (error) return message("loginMessage", readableError(error), "error");
    loginForm.reset();
    if (redirectAfterAuth()) return;
    try { await loadMember(authData.user); } catch (loadError) { message("loginMessage", readableError(loadError), "error"); }
  });

  profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(profileForm);
    const values = {
      full_name: String(data.get("name") || "").trim(),
      phone: String(data.get("phone") || "").trim(),
      newsletter: data.get("newsletter") === "on"
    };
    const { error } = await client.from("profiles").update(values).eq("id", currentUser.id);
    if (error) return message("profileMessage", readableError(error), "error");
    byId("memberGreeting").textContent = values.full_name + "，歡迎回到 fréa。";
    message("profileMessage", "基本資料已儲存。", "success");
  });

  let storeLoadToken=0;
  async function loadStoreDelivery(user,profile){
    if(!storeDeliveryForm)return;
    const token=++storeLoadToken,button=storeDeliveryForm.querySelector('button[type="submit"]');
    button.disabled=true;storeDeliveryForm.reset();
    message("storeDeliveryMessage","讀取取貨資料…","");
    try{
      const r=await client.from("fb_member_delivery").select("pickup_name,pickup_phone,store_name,store_code").eq("user_id",user.id).maybeSingle();
      if(token!==storeLoadToken||currentUser?.id!==user.id)return;
      if(r.error)throw r.error;
      const d=r.data||{};
      for(const k of ["pickup_name","pickup_phone","store_name","store_code"])setField(storeDeliveryForm,k,d[k]??(k==="pickup_name"?profile.full_name:k==="pickup_phone"?profile.phone:""));
      button.disabled=false;message("storeDeliveryMessage","","");
    }catch(e){if(token===storeLoadToken&&currentUser?.id===user.id)message("storeDeliveryMessage","無法讀取7-11資料，請重新整理後再試。","error")}
  }
  if(storeDeliveryForm)storeDeliveryForm.addEventListener("submit",async event=>{
    event.preventDefault();
    const user=currentUser,button=storeDeliveryForm.querySelector('button[type="submit"]');
    if(!user||button.disabled)return;
    const data=new FormData(storeDeliveryForm);
    const get=k=>String(data.get(k)||"").trim();
    const p={p_name:get("pickup_name"),p_phone:get("pickup_phone"),p_store_name:get("store_name"),p_store_code:get("store_code")};
    if(!p.p_name||!p.p_store_name||!/^09[0-9]{8}$/.test(p.p_phone)||!/^\d{6}$/.test(p.p_store_code))return message("storeDeliveryMessage","請填妥姓名、手機及門市資料。","error");
    button.disabled=true;
    try{
      const r=await client.rpc("save_member_store_delivery",p);if(r.error)throw r.error;
      if(currentUser?.id===user.id)message("storeDeliveryMessage","7-11店到店資料已儲存，既有訂單不受影響。","success");
    }catch(e){if(currentUser?.id===user.id)message("storeDeliveryMessage",readableError(e),"error")}
    finally{if(currentUser?.id===user.id)button.disabled=false}
  });
  ezwayForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(ezwayForm);
    const ezwayQuery = client.from("ezway_profiles").upsert({
      user_id: currentUser.id,
      real_name: String(data.get("ezwayName") || "").trim(),
      mobile: String(data.get("ezwayPhone") || "").trim()
    }, { onConflict: "user_id" });
    const ezwayResult = await ezwayQuery;
    if (ezwayResult.error) return message("deliveryMessage", readableError(ezwayResult.error), "error");
    message("deliveryMessage", "EZ WAY 資訊已儲存。", "success");
  });

  byId("logoutButton").addEventListener("click", async () => {
    await client.auth.signOut();
    currentUser = null;
    currentAddressId = null;
    loginForm.reset();
    show("login");
    message("loginMessage", "您已登出。", "success");
  });

  client.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY" && session) {
      recoveryMode = true; recoveryReady = true; show("reset", false); return;
    }
    if (recoveryMode) return;
    if (event === "SIGNED_OUT") { window.freaOrderDetails?.close(); currentUser=null; storeLoadToken++;if(storeDeliveryForm){storeDeliveryForm.reset();storeDeliveryForm.querySelector("button").disabled=true;} show("login", false); }
    if (event === "SIGNED_IN" && session && (!currentUser || currentUser.id !== session.user.id)) {
      if (redirectAfterAuth()) return;
      setTimeout(() => loadMember(session.user).catch(async () => { await client.auth.signOut(); show("login", false); }), 0);
    }
  });

  client.auth.getSession().then(({ data }) => {
    if (recoveryMode) {
      if (data.session && !recoveryHash.get("error")) {
        recoveryReady = true; show("reset", false);
      } else {
        show("forgot", false);
        message("forgotMessage", "重設連結已失效或不完整，請重新申請密碼重設信。", "error");
      }
      return;
    }
    if (data.session) {
      if (redirectAfterAuth()) return;
      loadMember(data.session.user).catch(async () => { await client.auth.signOut(); show("login", false); });
    } else if (returnTo === "personal-shopping.html") {
      show(query.get("view") === "login" ? "login" : "register", false);
    } else if (returnTo === "checkout.html" && query.get("view") !== "login") {
      show("register", false);
      message("registerMessage", "請先加入會員，或使用下方「登入」連結登入既有帳戶，即可繼續結帳。登入後會顯示該會員的購物車，訪客商品另行保留。", "success");
    } else if (returnTo || query.get("view") === "login") {
      show("login", false);
      if (returnTo) message("loginReturnMessage", returnTo === "checkout.html" ? "請先登入會員，即可繼續結帳。登入後會顯示該會員的購物車，訪客商品另行保留。" : "請先登入會員，再填寫自選代購需求。", "success");
    } else show("register", false);
  });
})();
