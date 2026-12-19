(function () {
  "use strict";

  const sdk = window.supabase;
  const config = window.freaSupabaseConfig;
  if (!sdk || !config) return;

  const client = sdk.createClient(config.url, config.publishableKey);
  window.FreaCostList.init(client);
  window.FreaCostLayout.init();
  window.FreaMerchandising?.init(client);
  window.FreaInventory?.init(client);
  window.FreaPurchaseRelations.init(client);
  window.FreaProductExtract?.init(client);
  const login = document.getElementById("adminLogin");
  const shell = document.getElementById("adminShell");
  const loginForm = document.getElementById("adminLoginForm");
  const titles = { merchCategories:"分類管理",merchActivities:"活動管理", overview: "管理總覽", members: "會員管理", orders: "訂單管理", personal: "代購訂單管理", master: "商品主檔", costs: "商品成本試算", purchases: "進貨管理", inventory: "常態商品庫存", products: "商品管理", fbGroup: "社團喊單管理" };
  const brandLabels = { catalog: "依商品主檔分類", kayanoya: "茅乃舍", kinto: "KINTO", kajidonya: "家事問屋", akomeya: "AKOMEYA TOKYO", "fukuoka-coffee": "福岡咖啡精選", "lifestyle-picks": "生活雜貨精選" };
  const statusLabels = {
    pending_payment: "待付款",
    payment_review: "待核款",
    paid: "已收款",
    processing: "備貨中",
    shipped: "已出貨",
    completed: "已完成",
    cancelled: "已取消"
  };
  const personalStatusLabels = {
    new: "新需求", reviewing: "確認中", quoted: "已報價", confirmed: "客人已確認",
    purchased: "日本已下單", shipped: "已寄出", shipped_unpaid: "已出貨待付款", payment_received: "已收款", completed: "已完成", cancelled: "已取消"
  };
  let profiles = [];
  let memberAccounts = [];
  let membershipApplications = [];
  let fbMemberBindings = [];
  let addresses = [];
  let ezwayProfiles = [];
  let orders = [];
  let personalRequests = [];
  let products = [];
  let masterProducts = [];
  let costScenarios = [];
  let suppliers = [];
  let purchaseOrders = [];

  window.FreaReceiptNotes.init(client,()=>purchaseOrders);
  const byId = id => document.getElementById(id);
  const escapeHtml = value => String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
  const safeHttpUrl = value => {
    try {
      const url = new URL(String(value || ""));
      return ["http:", "https:"].includes(url.protocol) ? url.href : "";
    } catch (_) {
      return "";
    }
  };
  const formatDate = value => value ? new Intl.DateTimeFormat("zh-TW", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"
  }).format(new Date(value)) : "—";
  const formatMoney = (amount, currency) => {
    const code = currency === "JPY" ? "JPY" : "TWD";
    return (code === "TWD" ? "NT$" : "¥") + Number(amount || 0).toLocaleString(code === "TWD" ? "zh-TW" : "ja-JP");
  };
  const showMessage = (id, text, type) => {
    const el = byId(id);
    if (!el) return;
    el.textContent = text || "";
    el.className = "admin-message" + (type ? " " + type : "");
  };
  const isAdmin = user => user && user.app_metadata && user.app_metadata.role === "admin";

  async function verifyAdmin() {
    const { data, error } = await client.auth.getUser();
    if (error || !isAdmin(data.user)) {
      if (data && data.user) await client.auth.signOut();
      login.hidden = false;
      shell.hidden = true;
      return false;
    }
    login.hidden = true;
    shell.hidden = false;
    byId("adminIdentity").textContent = data.user.email || "管理員";
    return true;
  }

  let bankRateLoading = false;
  let bankRateText = "台銀日幣現金賣出：讀取中…";
  let bankRateTitle = "台銀最新牌告，僅供參考。點擊查看來源。";
  let reverseBankRateText = "台灣銀行即時匯率：讀取中…";
  let reverseBankRateTitle = "依日幣現金賣出牌告倒數換算，僅供參考。";
  let spotSuggestion = "";
  let spotCaption = "台銀日圓即期賣出讀取中，可手動輸入";
  function renderBankRate() {
    document.querySelectorAll("[data-bot-jpy-rate]").forEach(label => {
      const card=label.closest("[data-personal-id]");
      const input=card?.querySelector("[data-quote-rate]");
      if(!input)return;
      const eligible=input.hasAttribute("data-auto-spot");
      if(eligible && spotSuggestion && !input.value && !input.dataset.manual && !input.validity.badInput){
        input.value=spotSuggestion;
        recalculatePersonalQuote(card);
      }
      label.textContent=spotCaption;
      label.title="查看臺灣銀行牌告";
      const hint=card.querySelector("[data-spot-hint]");
      if(hint)hint.textContent=input.dataset.manual?"手動設定":!eligible?"原單匯率保留":input.value?"已自動帶入，可手動修改":"請確認匯率後再儲存";
    });
    document.querySelectorAll("#botJpyRate").forEach(label => {
      label.textContent = bankRateText;
      label.title = bankRateTitle;
    });
    document.querySelectorAll("[data-bot-twd-jpy-rate]").forEach(label => {
      label.textContent = reverseBankRateText;
      label.title = reverseBankRateTitle;
    });
  }
  async function refreshBankRate() {
    if (bankRateLoading) return;
    bankRateLoading = true;
    spotSuggestion="";
    spotCaption="台銀日圓即期賣出讀取中，可手動輸入";
    bankRateText = "台銀日幣現金賣出：讀取中…";
    reverseBankRateText = "台灣銀行即時匯率：讀取中…";
    renderBankRate();
    let timer;
    try {
      const {data, error} = await Promise.race([
        client.functions.invoke("bot-jpy-cash-rate"),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), 15000); })
      ]);
      if (error || !data || !Number.isFinite(data.rate) || data.rate <= 0) throw error || new Error("Invalid rate");
      if(Number.isFinite(data.spot_sell) && data.spot_sell>0 && data.spot_sell<1 && data.quoted_at){
        spotSuggestion=(data.spot_sell+0.03).toFixed(4);
        spotCaption="台銀日圓即期賣出 "+data.spot_sell.toFixed(4)+" ＋ 0.03 ＝ "+spotSuggestion+"（"+data.quoted_at+" 台灣時間）";
      }else spotCaption="無法取得台銀即期賣出，請查看牌告並手動輸入";
      bankRateText = "台銀日幣現金賣出 " + data.rate.toFixed(4) + "（" + data.quoted_at + " 台灣時間）";
      reverseBankRateText = "台灣銀行：1 TWD ≈ " + (1 / data.rate).toFixed(4) + " JPY（現金賣出換算；" + data.quoted_at + " 台灣時間）";
      reverseBankRateTitle = "台灣銀行日幣現金賣出 " + data.rate.toFixed(4) + " TWD／JPY；以 1 ÷ 牌告匯率換算。最新牌告僅供參考，報價匯率請自行設定。";
      bankRateTitle = "1 JPY = " + data.rate + " TWD；台銀最新牌告，僅供參考。點擊查看來源。";
    } catch (_) {
      spotCaption="無法取得台銀即期賣出，請查看牌告並手動輸入";
      bankRateText = "台銀匯率暫時無法取得｜查看來源";
      reverseBankRateText = "台灣銀行匯率暫時無法取得｜查看來源";
      reverseBankRateTitle = "請點擊查看台灣銀行最新牌告。";
    } finally { clearTimeout(timer); bankRateLoading = false; renderBankRate(); }
  }

  async function loadOverviewRows(table,columns){
    const rows=[];
    for(let start=0;;start+=1000){
      const r=await client.from(table).select(columns).order("created_at",{ascending:false}).order("id",{ascending:false}).range(start,start+999);
      if(r.error)return r;
      if(!Array.isArray(r.data))return {error:{message:"統計資料未完整載入，請重新整理。"}};
      rows.push(...r.data);
      if(r.data.length<1000)return {data:rows,error:null};
    }
  }

  async function loadData(options={}) {
    refreshBankRate();
    showMessage("adminGlobalMessage", "正在讀取最新資料…");
    let loadingTimeout;
    try {
    const [profileResult, accountResult, applicationResult, addressResult, ezwayResult, orderResult, personalResult, productResult, masterResult, costResult, supplierResult, purchaseResult, categoryResult, categoryLinkResult, fbBindingResult] = await Promise.race([Promise.all([
      loadOverviewRows("profiles","id,email,full_name,phone,referrer,newsletter,created_at"),
      client.from("member_accounts").select("*").order("created_at", { ascending: false }),
      client.from("membership_applications").select("*").order("created_at", { ascending: false }),
      client.from("member_addresses").select("user_id,recipient_name,recipient_phone,postal_code,address,is_default").eq("is_default", true),
      client.from("ezway_profiles").select("user_id,real_name,mobile"),
      loadOverviewRows("orders","id,user_id,order_number,status,currency,total_amount,created_at,updated_at,recipient_name,recipient_phone,postal_code,shipping_address,payment_proof_name,payment_proof_path,payuni_group_ref,payuni_group_trade_no,payuni_ref,payuni_trade_no,payuni_method,payuni_paid_at,admin_note,tracking_number,order_items(id,product_name,specification,quantity,unit_price,line_total,item_type)"),
      loadOverviewRows("personal_shopping_requests","id,request_number,user_id,customer_name,email,phone,line_id,note,items,status,quote_amount,quote_details,service_direction,contact_language,quote_currency,delivery_address,payment_method,admin_note,created_at,updated_at,payuni_group_ref,payuni_group_trade_no,payuni_method,payuni_paid_at,atm_unpaid_verified"),
      client.from("products").select("*,product_variants(id,option_value,sku,image_url,stock_quantity,sort_order,is_active)").order("brand_code").order("sort_order").order("created_at"),
      client.from("product_master").select("*").order("created_at", { ascending: false }),
      client.from("cost_scenarios").select("*").order("created_at", { ascending: false }),
      client.from("suppliers").select("*").order("name"),
      client.from("purchase_orders").select("*,suppliers(name),purchase_order_items(*,product_master(name,product_code,catalog_type,specification))").order("created_at", { ascending: false }),
      client.from("storefront_categories").select("*").order("sort_order"),
      client.from("storefront_product_categories").select("master_id,category_id,is_primary"),
      loadOverviewRows("fb_group_bindings","id,user_id,status,created_at")
    ]), new Promise((_, reject) => {
      loadingTimeout = setTimeout(() => reject(new Error("資料讀取逾時，請按重新整理再試一次。")), 20000);
    })]);
    const failed = [profileResult, accountResult, applicationResult, addressResult, ezwayResult, orderResult, personalResult, productResult, masterResult, costResult, supplierResult, purchaseResult, categoryResult, categoryLinkResult, fbBindingResult].find(result => result.error);
    if (failed) {
      showMessage("adminGlobalMessage", failed.error.message || "資料讀取失敗。", "error");
      return false;
    }
    profiles = profileResult.data || [];
    memberAccounts = accountResult.data || [];
    membershipApplications = applicationResult.data || [];
    fbMemberBindings = fbBindingResult.data || [];
    addresses = addressResult.data || [];
    ezwayProfiles = ezwayResult.data || [];
    orders = orderResult.data || [];
    personalRequests = personalResult.data || [];
    products = productResult.data || [];
    masterProducts = masterResult.data || [];
    costScenarios = costResult.data || [];
    suppliers = supplierResult.data || [];
    purchaseOrders = purchaseResult.data || [];
    productCategories=categoryResult.data||[];productCategoryLinks=categoryLinkResult.data||[];renderProductCategoryOptions();
    renderAll();
    if(!options.deferStatus)showMessage("adminGlobalMessage", "資料更新時間：" + new Date().toLocaleTimeString("zh-TW"), "success");
    return true;
    } catch (error) {
      console.error("Admin data loading failed", error);
      showMessage("adminGlobalMessage", error.message || "資料顯示失敗，請重新整理後再試。", "error");
      return false;
    } finally {
      clearTimeout(loadingTimeout);
    }
  }

  function renderAll() {
    renderOverviewStats();
    renderOverviewPreview();
    renderMembers();
    renderOrders();
    renderPersonalRequests();
    renderProducts();
    renderMasterProducts();
    renderCosts();
    window.FreaPurchaseRelations.setData({orders,personalRequests,purchaseOrders,masterProducts},{onChange(){renderPurchaseList();renderOrders();renderPersonalRequests();},refresh:loadData,openOrder(type,id){
      switchView(type==="order"?"orders":"personal");
      const o=(type==="order"?orders:personalRequests).find(o=>o.id===id);
      if(!o)return;byId(type==="order"?"orderSearch":"personalSearch").value=type==="order"?o.order_number:o.request_number;
      byId(type==="order"?"orderStatusFilter":"personalStatusFilter").value="";
      if(type==="order")renderOrders();else renderPersonalRequests();
      document.querySelector('[data-admin-panel="'+(type==="order"?"orders":"personal")+'"]').scrollIntoView({behavior:"smooth",block:"start"});
    }});
    renderPurchases();
    window.FreaInventory?.setData({orders,personalRequests,masterProducts,products,purchaseOrders},loadData)?.then(()=>{renderOrders();renderPersonalRequests();});
  }

  function productSlug(brand, name) {
    const latin = String(name || "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
    return brand + "-" + (latin || "product") + "-" + Date.now().toString(36);
  }

  const masterStatusLabels = { pending_review: "待確認", confirmed: "已確認", costed: "已試算", ready_to_publish: "待上架", published: "已上架", archived: "已封存" };

  function setMasterPreview(url) {
    const image = byId("masterImagePreview");
    image.hidden = !url; byId("masterPreviewEmpty").hidden = Boolean(url);
    if (url) image.src = url; else image.removeAttribute("src");
  }

  function openMasterForm(item) {
    window.FreaProductExtract?.reset();
    const form = byId("masterForm"); form.hidden = false; form.reset();
    byId("masterId").value = item?.id || ""; byId("masterCode").value = item?.product_code || "";
    byId("masterSourceUrl").value = item?.source_url || ""; byId("masterBrandName").value = item?.brand_name || "";
    byId("masterBrandCode").value = item?.storefront_brand_code || ""; byId("masterName").value = item?.name || "";
    byId("masterSpecification").value = item?.specification || ""; byId("masterUsage").value = item?.usage_flavor || "";
    byId("masterDescription").value = item?.description || ""; byId("masterModel").value = item?.model || "";
    byId("masterBarcode").value = item?.barcode || ""; byId("masterReferencePrice").value = item?.reference_price_jpy || 0;
    byId("masterWeight").value = item?.weight_g || 0; byId("masterNotes").value = item?.notes || "";
    byId("masterStatus").value = item?.status || "pending_review";
    byId("masterExistingImage").value = item?.image_url || ""; byId("masterStoragePath").value = item?.storage_path || "";
    byId("masterFormTitle").textContent = item ? "編輯商品主檔" : "新增候選商品"; setMasterPreview(item?.image_url || "");
    showMessage("masterFormMessage", "");
    window.FreaMerchandising.setMaster(item);
  }

  function renderMasterProducts() {
    byId("masterBrandSuggestions").innerHTML=[...new Set(masterProducts.map(p=>p.brand_name).filter(Boolean))].sort().map(n=>'<option value="'+escapeHtml(n)+'"></option>').join("");
    const term = byId("masterSearch").value.trim().toLowerCase();
    const rows = masterProducts.filter(item => (!byId("masterTypeFilter").value||(item.catalog_type||"regular")===byId("masterTypeFilter").value)&&[item.product_code,item.name,item.brand_name,item.source_url].join(" ").toLowerCase().includes(term));
    byId("masterCount").textContent = "共 " + rows.length + " 項";
    byId("masterRows").innerHTML = rows.length ? rows.map(item => {
      const related = Boolean(item.published_product_id || products.some(p => p.product_master_id === item.id) || costScenarios.some(s => s.product_master_id === item.id) || purchaseOrders.some(o => (o.purchase_order_items || []).some(i => i.product_master_id === item.id)));
      const action = related ? "封存" : "刪除";
      return '<article class="product-item" data-master-id="'+escapeHtml(item.id)+'"><img src="'+escapeHtml(item.image_url||"assets/logo_round.png")+'" alt=""><div><h3>'+escapeHtml(item.name)+'</h3><small>'+escapeHtml(item.product_code||"代購歷史")+' · '+escapeHtml(item.brand_name)+'</small><span class="product-status">'+escapeHtml(masterStatusLabels[item.status]||item.status)+'</span></div><div class="product-meta"><p>'+escapeHtml(item.specification||"—")+'</p><small class="master-source">'+escapeHtml(item.source_url||"無來源網址")+'</small></div><strong>'+escapeHtml(formatMoney(item.reference_price_jpy,"JPY"))+'</strong><div class="product-actions"><button type="button" data-edit-master>編輯</button><button class="danger" type="button" data-delete-master>'+action+'</button></div></article>';
    }).join("") : '<div class="admin-empty">目前尚無商品主檔。</div>';
    const ready=masterProducts.filter(item=>item.catalog_type!=="personal"&&item.status==="ready_to_publish"&&!item.published_product_id&&!linkedProduct(item.id)&&adoptedCost(item.id));
    byId("productCandidate").innerHTML='<option value="">從待上架主檔選擇（'+ready.length+'）</option>'+ready.map(item=>'<option value="'+item.id+'">'+escapeHtml(item.product_code+'｜'+item.name)+'</option>').join("");
  }

  async function saveMaster(event) {
    event.preventDefault(); const id=byId("masterId").value; const file=byId("masterImage").files[0];
    if(byId("masterSave").disabled)return; byId("masterSave").disabled=true;
    try {
      const classification=window.FreaMerchandising.masterSelection();
      const uploaded=await uploadProductImage(file,"master",byId("masterCode").value.toLowerCase().replace(/[^a-z0-9-]/g,"-")||"candidate");
      const payload={source_url:byId("masterSourceUrl").value.trim(),brand_name:byId("masterBrandName").value.trim(),storefront_brand_code:byId("masterBrandCode").value||null,name:byId("masterName").value.trim(),specification:byId("masterSpecification").value.trim(),usage_flavor:byId("masterUsage").value.trim(),description:byId("masterDescription").value.trim(),model:byId("masterModel").value.trim(),barcode:byId("masterBarcode").value.trim(),reference_price_jpy:Number(byId("masterReferencePrice").value)||0,weight_g:Number(byId("masterWeight").value)||0,notes:byId("masterNotes").value.trim(),status:byId("masterStatus").value,image_url:uploaded?.url||byId("masterExistingImage").value,storage_path:uploaded?.path||byId("masterStoragePath").value||null,updated_at:new Date().toISOString()};
      const {error}=await client.rpc("save_product_master_classification",{p_id:id||null,p_product:payload,...classification}); if(error) throw error;
      byId("masterForm").hidden=true; await loadData();
    } catch(error){showMessage("masterFormMessage",error.message||"商品主檔儲存失敗。","error");} finally{byId("masterSave").disabled=false;}
  }

  async function deleteMaster(id) {
    const item = masterProducts.find(product => product.id === id);
    if (!item) return;
    const related = Boolean(item.published_product_id || products.some(p => p.product_master_id === id) || costScenarios.some(s => s.product_master_id === id) || purchaseOrders.some(o => (o.purchase_order_items || []).some(i => i.product_master_id === id)));
    if (related) {
      if (item.status === "archived") return showMessage("adminGlobalMessage", "此商品主檔已有關聯資料，並已封存。", "success");
      if (!confirm("商品「" + item.name + "」已有上架、成本或進貨關聯，無法直接刪除。是否改為安全封存？")) return;
      const { error } = await client.from("product_master").update({ status: "archived", updated_at: new Date().toISOString() }).eq("id", id);
      if (error) return showMessage("adminGlobalMessage", error.message || "商品主檔封存失敗。", "error");
      showMessage("adminGlobalMessage", "商品主檔「" + item.name + "」已封存，既有商品與歷史資料不受影響。", "success");
    } else {
      if (!confirm("確定刪除尚未使用的商品主檔「" + item.name + "」嗎？此動作無法復原。")) return;
      const { error } = await client.from("product_master").delete().eq("id", id);
      if (error) return showMessage("adminGlobalMessage", error.message || "商品主檔刪除失敗。", "error");
      if (item.storage_path) await client.storage.from("product-images").remove([item.storage_path]);
      showMessage("adminGlobalMessage", "商品主檔「" + item.name + "」已刪除。", "success");
    }
    await loadData();
  }

  const costNumber = id => Math.max(0, Number(byId(id).value) || 0);
  const moneyText = value => formatMoney(Math.round(value || 0), "TWD");
  const yenText = value => "¥" + Math.round(value || 0).toLocaleString("zh-TW");
  const kgText = value => Number(value || 0).toLocaleString("zh-TW", { maximumFractionDigits: 2 }) + " kg";

  function calculateCostValues(source) {
    const v = source || {
      quantity: costNumber("costQuantity"), exchange_rate: costNumber("costRate"), purchase_price_jpy: costNumber("costPurchase"), actual_sale_price_twd: costNumber("costSalePrice"),
      japan_shipping_jpy: costNumber("costJapanShipping"), product_weight_g: costNumber("costWeight"), packing_weight_kg: costNumber("costPackingWeight"), box_count: costNumber("costBoxCount"),
      box_length_cm: costNumber("costBoxLength"), box_width_cm: costNumber("costBoxWidth"), box_height_cm: costNumber("costBoxHeight"), freight_rate_jpy_kg: costNumber("costFreightRate"),
      customs_twd: costNumber("costCustoms"), duty_rate: costNumber("costDutyRate") / 100, local_cost_twd: costNumber("costLocal"), platform_rate: costNumber("costPlatform") / 100,
      group_commission_amount_twd: costNumber("costGroupAmount"), target_margin_rate: costNumber("costMargin") / 100
    };
    const qty = Math.max(1, Number(v.quantity) || 1), fx = Math.max(0, Number(v.exchange_rate) || 0), purchase = Math.max(0, Number(v.purchase_price_jpy) || 0), sale = Math.max(0, Number(v.actual_sale_price_twd) || 0);
    const boxCount = Math.max(1, Number(v.box_count) || 1), length = Math.max(0, Number(v.box_length_cm) || 0), width = Math.max(0, Number(v.box_width_cm) || 0), height = Math.max(0, Number(v.box_height_cm) || 0);
    const actualWeight = Math.max(0, Number(v.product_weight_g) || 0) * qty / 1000 + Math.max(0, Number(v.packing_weight_kg) || 0);
    const hasDimensions = length > 0 && width > 0 && height > 0;
    const volumetricWeight = hasDimensions ? length * width * height / 6000 * boxCount : 0;
    const rawChargeable = Math.max(actualWeight, volumetricWeight);
    const billableWeight = rawChargeable <= 0 ? 0 : rawChargeable <= 1 ? 1 : rawChargeable <= 20 ? Math.ceil(rawChargeable * 2) / 2 : Math.ceil(rawChargeable);
    const intlJpy = billableWeight * Math.max(0, Number(v.freight_rate_jpy_kg) || 0);
    const productUnit = purchase * fx;
    const japanShippingUnit = Math.max(0, Number(v.japan_shipping_jpy) || 0) * fx / qty;
    const intlUnit = intlJpy * fx / qty;
    const customsUnit = Math.max(0, Number(v.customs_twd) || 0) / qty;
    const dutyRate = Math.max(0, Number(v.duty_rate) || 0);
    const dutyUnit = (productUnit + japanShippingUnit + intlUnit) * dutyRate;
    const landed = productUnit + japanShippingUnit + intlUnit + customsUnit + dutyUnit;
    const fixed = landed + Math.max(0, Number(v.local_cost_twd) || 0);
    const groupFee = Math.max(0, Number(v.group_commission_amount_twd) || 0);
    const platformRate = Math.max(0, Number(v.platform_rate) || 0);
    const targetRate = Math.max(0, Number(v.target_margin_rate) || 0);
    const platformFee = sale * platformRate;
    const netReceipt = sale - groupFee - platformFee;
    const full = fixed + groupFee + platformFee;
    const profit = sale - full;
    const margin = sale > 0 ? profit / sale * 100 : 0;
    const denominator = 1 - platformRate - targetRate;
    const suggested = denominator > 0 ? (fixed + groupFee) / denominator : 0;
    return { productUnit, landed, intlUnit, intlJpy, actualWeight, volumetricWeight, billableWeight, hasDimensions, full, groupFee, platformFee, netReceipt, profit, margin, suggested };
  }

  function calcCost() {
    const values = calculateCostValues();
    byId("costProductUnit").textContent = moneyText(values.productUnit); byId("costLanded").textContent = moneyText(values.landed); byId("costIntlUnit").textContent = moneyText(values.intlUnit); byId("costIntlJpy").textContent = yenText(values.intlJpy);
    byId("costTotalWeight").textContent = kgText(values.actualWeight); byId("costVolWeight").textContent = values.hasDimensions ? kgText(values.volumetricWeight) : "未輸入尺寸"; byId("costBillableWeight").textContent = kgText(values.billableWeight);
    byId("costFull").textContent = moneyText(values.full); byId("costGroupFee").textContent = moneyText(values.groupFee); byId("costPlatformFee").textContent = moneyText(values.platformFee); byId("costNetReceipt").textContent = moneyText(values.netReceipt);
    byId("costProfit").textContent = moneyText(values.profit); byId("costActualMargin").textContent = values.margin.toFixed(1) + "%"; byId("costSuggested").textContent = moneyText(values.suggested);
    const oversized = costNumber("costBoxLength") > 170 || costNumber("costBoxWidth") > 60 || costNumber("costBoxHeight") > 60;
    byId("costFreightHint").textContent = !values.hasDimensions ? "未輸入外箱尺寸，目前僅依實際重量估算；已套用最低 1kg 與重量進位規則。" : (oversized ? "外箱尺寸可能超出一般空運規格，實際運費請另行確認。" : "國際運費依實際重量與材積重量取較高者，並套用最低 1kg 與重量進位規則。");
    window.FreaCostLayout.summary(values,costNumber("costSalePrice"),moneyText);
    return values;
  }

  function scenarioValues(s) { return calculateCostValues({ ...s, freight_rate_jpy_kg: s.freight_rate_jpy_kg || 0, duty_rate: s.duty_rate || 0, group_commission_amount_twd: s.group_commission_amount_twd || 0 }); }

  let costReturnId=null,costReturnY=0;
  function returnCostList(){const row=[...byId('costRows').querySelectorAll('[data-cost-id]')].find(x=>x.dataset.costId===costReturnId);window.scrollTo({top:costReturnY,behavior:'instant'});if(row){const rect=row.getBoundingClientRect();if(rect.top<0||rect.bottom>innerHeight)row.scrollIntoView({block:'center',behavior:'smooth'});row.classList.add('cost-recent');setTimeout(()=>row.classList.remove('cost-recent'),2500)}else document.querySelector('.cost-saved').scrollIntoView({block:'start',behavior:'smooth'});}
  function renderCosts() {
    const selected = byId("costProduct").value;
    const options=masterProducts.filter(x=>x.status!=="archived"&&x.catalog_type!=="personal").map(x=>'<option value="'+x.id+'">'+escapeHtml(x.product_code+'｜'+x.name)+'</option>').join("");
    byId("costProduct").innerHTML='<option value="">請選擇商品</option>'+options; if (selected && masterProducts.some(x => x.id === selected)) byId("costProduct").value = selected;
    if (byId("purchaseProduct")) byId("purchaseProduct").innerHTML='<option value="">請選擇商品</option>'+options;
    window.FreaCostLayout.filters(costScenarios,masterProducts);
    renderCostRows();
    calcCost();
  }

  function renderCostRows() {
    const query=(byId('costSearch')?.value||'').normalize('NFKC').toLowerCase().trim();
    const shown=costScenarios.filter(s=>{const p=masterProducts.find(x=>x.id===s.product_master_id);return (!byId('costProductFilter').value||s.product_master_id===byId('costProductFilter').value)&&[p?.product_code,p?.name,p?.brand_name,s.scenario_name].join(' ').normalize('NFKC').toLowerCase().includes(query)});
    byId('costSearchCount').textContent='顯示 '+shown.length+' / '+costScenarios.length+' 筆';
    byId("costRows").innerHTML=window.FreaCostLayout.rows(shown,masterProducts,scenarioValues,moneyText,yenText);
  }

  function resetCostForm() { byId("costForm").reset(); byId("costId").value=""; byId("costFormTitle").textContent="商品成本試算"; byId("costCancelEdit").hidden=true; window.FreaCostLayout.hide(); calcCost(); }

  function editCost(id) { costReturnId=id;costReturnY=window.scrollY; const s=costScenarios.find(x=>x.id===id); if(!s)return; const set=(id,value)=>{byId(id).value=value??0;}; byId("costId").value=s.id; set("costProduct",s.product_master_id); set("costMsrp",s.msrp_jpy); set("costWholesaleRate",s.wholesale_rate); set("costPurchase",s.purchase_price_jpy); set("costQuantity",s.quantity); set("costRate",s.exchange_rate); set("costJapanShipping",s.japan_shipping_jpy); set("costWeight",s.product_weight_g); set("costPackingWeight",s.packing_weight_kg); set("costBoxCount",s.box_count||1); set("costBoxLength",s.box_length_cm); set("costBoxWidth",s.box_width_cm); set("costBoxHeight",s.box_height_cm); set("costFreightRate",s.freight_rate_jpy_kg); set("costCustoms",s.customs_twd); set("costDutyRate",(s.duty_rate||0)*100); set("costLocal",s.local_cost_twd); set("costPlatform",(s.platform_rate||0)*100); set("costGroupAmount",s.group_commission_amount_twd); set("costSalePrice",s.actual_sale_price_twd); set("costMargin",(s.target_margin_rate||0)*100); byId("costFormTitle").textContent="編輯成本方案｜"+(masterProducts.find(p=>p.id===s.product_master_id)?.name||""); byId("costCancelEdit").hidden=false; calcCost(); window.FreaCostLayout.show(); }

  async function saveCost(event){event.preventDefault();const values=calcCost(),id=byId("costId").value,productId=byId("costProduct").value;const payload={product_master_id:productId,scenario_name:"成本方案 "+new Date().toLocaleDateString("zh-TW"),msrp_jpy:costNumber("costMsrp"),wholesale_rate:costNumber("costWholesaleRate"),purchase_price_jpy:costNumber("costPurchase"),quantity:Math.max(1,costNumber("costQuantity")),exchange_rate:costNumber("costRate"),japan_shipping_jpy:costNumber("costJapanShipping"),product_weight_g:costNumber("costWeight"),packing_weight_kg:costNumber("costPackingWeight"),box_count:Math.max(1,costNumber("costBoxCount")),box_length_cm:costNumber("costBoxLength"),box_width_cm:costNumber("costBoxWidth"),box_height_cm:costNumber("costBoxHeight"),freight_rate_jpy_kg:costNumber("costFreightRate"),customs_twd:costNumber("costCustoms"),duty_rate:costNumber("costDutyRate")/100,local_cost_twd:costNumber("costLocal"),platform_rate:costNumber("costPlatform")/100,group_commission_amount_twd:costNumber("costGroupAmount"),target_margin_rate:costNumber("costMargin")/100,actual_sale_price_twd:costNumber("costSalePrice"),calculated_cost_twd:Math.round(values.full),suggested_price_twd:Math.round(values.suggested),actual_weight_kg:values.actualWeight,volumetric_weight_kg:values.volumetricWeight,billable_weight_kg:values.billableWeight,estimated_intl_freight_jpy:values.intlJpy,landed_unit_cost_twd:values.landed,full_unit_cost_twd:values.full,platform_fee_unit_twd:values.platformFee,net_receipt_unit_twd:values.netReceipt,updated_at:new Date().toISOString()};const result=id?await client.from("cost_scenarios").update(payload).eq("id",id):await client.from("cost_scenarios").insert(payload);if(result.error)return showMessage("costMessage",result.error.message,"error");resetCostForm();await loadData();if(id)returnCostList();else document.querySelector(".cost-saved").scrollIntoView({block:"start",behavior:"smooth"});if(linkedProduct(productId))showMessage("adminGlobalMessage","成本方案已儲存；既有商品售價與上架狀態維持不變，請至商品管理確認售價。","success");}

  async function selectCost(id){
    const scenario=costScenarios.find(x=>x.id===id);if(!scenario)return;
    if(Number(scenario.actual_sale_price_twd)<=0)return showMessage("adminGlobalMessage","請先填寫大於 0 的實際銷售價，再採用成本方案。","error");
    const {error}=await client.rpc("adopt_product_cost",{p_id:id});
    if(error)return showMessage("adminGlobalMessage",error.message,"error");
    await loadData();
    showMessage("adminGlobalMessage",linkedProduct(scenario.product_master_id)?"成本方案已採用；既有商品售價與上架狀態維持不變，請至商品管理確認售價。":"成本方案已採用；指定網站品牌後即可從待上架主檔選擇商品。","success");
  }
  async function deleteCost(id){if(!confirm("確定刪除此成本方案嗎？"))return;const {error}=await client.from("cost_scenarios").delete().eq("id",id);if(error)return showMessage("adminGlobalMessage",error.message,"error");await loadData();}
  function exportCosts(){const header=["商品","實際進貨單價 JPY","商品進貨成本／件","國際運費／件","單件進貨成本","完整成本／件","團購主抽成／件","實際銷售價 TWD","扣除抽成後實收","單件毛利"];const rows=costScenarios.map(s=>{const p=masterProducts.find(x=>x.id===s.product_master_id),v=scenarioValues(s);return [p?.name||"未知商品",s.purchase_price_jpy,Math.round(v.productUnit),Math.round(v.intlUnit),Math.round(v.landed),Math.round(v.full),Math.round(v.groupFee),s.actual_sale_price_twd,Math.round(v.netReceipt),Math.round(v.profit)];});const csv="\uFEFF"+[header,...rows].map(row=>row.map(value=>'"'+String(value??"").replaceAll('"','""')+'"').join(",")).join("\r\n");const link=document.createElement("a");link.href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));link.download="frea-cost-scenarios-"+new Date().toISOString().slice(0,10)+".csv";link.click();URL.revokeObjectURL(link.href);}

  let supplierRequestId = null, purchaseRequestId = null, purchaseEditing = null, purchaseOperationId = null;
  const purchaseCurrencyLabel=document.createElement("label");
  purchaseCurrencyLabel.innerHTML='進貨幣別<select id="purchaseCurrency"><option value="JPY">日幣（JPY）</option><option value="TWD">台幣（TWD）</option></select><small>整張進貨單使用同一幣別；切換不換算金額，請輸入該幣別的單價。</small>';
  byId("purchaseDate").closest("label").after(purchaseCurrencyLabel);
  byId("purchaseCurrency").addEventListener("change",()=>{
    document.querySelectorAll("[data-purchase-price-label]").forEach(el=>el.textContent="進貨單價（"+byId("purchaseCurrency").value+"／件）");
  });
  function renderPurchases() {
    const previous = byId("purchaseSupplier").value;
    byId("purchaseSupplier").innerHTML = '<option value="">請選擇供應商</option>' + suppliers.map(s => '<option value="'+escapeHtml(s.id)+'">'+escapeHtml(s.supplier_code+'｜'+s.name)+'</option>').join("");
    if (suppliers.some(s=>s.id===previous)) byId("purchaseSupplier").value=previous;
    const next=Math.max(0,...suppliers.map(s=>Number(/^SUP_(\d+)$/.exec(s.supplier_code)?.[1]||0)))+1;
    byId("supplierCode").value="SUP_"+String(next).padStart(3,"0");
    if (!byId("purchaseDate").value) {
      const today=new Date();
      byId("purchaseDate").value=[today.getFullYear(),String(today.getMonth()+1).padStart(2,"0"),String(today.getDate()).padStart(2,"0")].join("-");
    }
    if (!byId("purchaseItemRows").children.length) addPurchaseItem();
    renderSupplierList();
    renderPurchaseList();
  }
  function purchaseUse(i){return window.FreaPurchaseView.purpose(i,masterProducts,window.FreaInventory.editorData().bindings);}
  function purchaseUseLabel(i){return window.FreaPurchaseView.labels[purchaseUse(i)];}
  function purchaseIsExcluded(i){return window.FreaPurchaseView.excluded(purchaseUse(i));}
  const sampleMonth=byId("sampleCostMonth");
  sampleMonth.value=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit"}).format(new Date());
  sampleMonth.addEventListener("change",renderSampleCosts);
  byId("sampleCostAll").addEventListener("click",()=>{sampleMonth.value="";renderSampleCosts();});
  function renderSampleCosts(){
    const stats=window.FreaPurchaseView.sampleStats(purchaseOrders,masterProducts,window.FreaInventory.editorData().bindings,sampleMonth.value);
    const a=stats.selection_sample,b=stats.marketing_sample,total={JPY:a.JPY+b.JPY,TWD:a.TWD+b.TWD,qty:a.qty+b.qty,lines:a.lines+b.lines};
    byId("sampleCostRows").innerHTML=[["樣品合計",total],["選品樣品",a],["行銷樣品",b]].map(([label,v])=>'<article><span>'+label+'</span><strong>'+escapeHtml(formatMoney(v.JPY,"JPY"))+' ／ '+escapeHtml(formatMoney(v.TWD,"TWD"))+'</strong><small>'+v.qty+' 件／'+v.lines+' 筆明細</small></article>').join("");
  }
  function filteredPurchaseOrders() {
    return window.FreaPurchaseView.filter(purchaseOrders,masterProducts,{from:byId("purchaseFilterFrom").value,to:byId("purchaseFilterTo").value,type:byId("purchaseTypeFilter").value,search:byId("purchaseSearch").value,bindings:window.FreaInventory.editorData().bindings,getOrderText:(i,o)=>window.FreaPurchaseRelations.lineText(i,o)});
  }
  function renderSupplierList() {
    byId("supplierListRows").innerHTML=suppliers.map(s=>"<tr>"+[s.supplier_code,s.name,s.contact_name,s.email,s.phone,s.website,s.notes].map(v=>"<td>"+escapeHtml(v||"—")+"</td>").join("")+"</tr>").join("");
    byId("supplierListCount").textContent="共 "+suppliers.length+" 家供應商";
    byId("supplierListDownload").disabled=!suppliers.length;
  }
  function downloadProcurementCsv(filename,rows) {
    const cell=v=>{
      let value=String(v??"");
      if(typeof v!=="number" && /^[\s\uFEFF]*[=+@-]/.test(value)) value="'"+value;
      return '"'+value.replace(/"/g,'""')+'"';
    };
    const blob=new Blob(["\uFEFF"+rows.map(row=>row.map(cell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  byId("supplierListToggle").addEventListener("click",()=>{
    const panel=byId("supplierListPreview");panel.hidden=!panel.hidden;
    byId("supplierListToggle").setAttribute("aria-expanded",String(!panel.hidden));
    byId("supplierListToggle").textContent=panel.hidden?"供應商清單":"收起供應商清單";
  });
  byId("supplierListDownload").addEventListener("click",()=>downloadProcurementCsv("fréa-供應商清單.csv",[
    ["供應商編號","供應商名稱","聯絡人","Email","電話","網站","備註"],
    ...suppliers.map(s=>[s.supplier_code,s.name,s.contact_name,s.email,s.phone,s.website,s.notes])
  ]));
  ["purchaseFilterFrom","purchaseFilterTo","purchaseTypeFilter"].forEach(id=>byId(id).addEventListener("change",renderPurchaseList));
  byId("purchaseFilterReset").addEventListener("click",()=>{
    byId("purchaseFilterFrom").value="";byId("purchaseFilterTo").value="";byId("purchaseTypeFilter").value="";byId("purchaseSearch").value="";renderPurchaseList();
  });
  byId("purchaseListDownload").addEventListener("click",()=>{
    const rows=filteredPurchaseOrders();if(!rows?.length)return;
    downloadProcurementCsv("fréa-進貨單清單-"+(byId("purchaseFilterFrom").value||"全部")+"-"+(byId("purchaseFilterTo").value||"全部")+".csv",[
      ["進貨單編號","進貨日","供應商編號","供應商名稱","對應訂單號碼","狀態","幣別","採購用途","商品編號","商品名稱","數量","進貨單價","商品小計","成本方案","備註"],
      ...rows.flatMap(o=>(o.purchase_order_items?.length?o.purchase_order_items:[{}]).map(i=>[
        o.order_number,o.ordered_at,suppliers.find(s=>s.id===o.supplier_id)?.supplier_code,o.suppliers?.name,window.FreaPurchaseRelations.lineText(i,o),
        ({draft:"待確認購買",ordered:"已購買／尚未到貨",received:"已收貨",cancelled:"已取消"}[o.status]||o.status),o.currency,purchaseUseLabel(i),purchaseIsExcluded(i)?"":i.product_master?.product_code||"代購",i.purchase_name||i.personal_snapshot?.name||i.product_master?.name,
        i.quantity,i.unit_cost,i.quantity==null?"":Number(i.quantity)*Number(i.unit_cost),
        costScenarios.find(c=>c.id===i.cost_scenario_id)?.scenario_name||"",o.notes
      ]))
    ]);
  });
  function renderPurchaseList() {
    renderSampleCosts();
    const rows=filteredPurchaseOrders(),state=window.FreaInventory.editorData();
    byId("purchaseListDownload").disabled=!rows?.length||!window.FreaPurchaseRelations.ready();
    byId("purchaseFilterMessage").textContent=rows?"共 "+rows.length+" 張進貨單／"+rows.reduce((n,o)=>n+o.purchase_order_items.length,0)+" 筆明細"+(byId("purchaseTypeFilter").value?"（金額僅計篩選明細）":""):"起日不可晚於迄日";
    if(!rows?.length){byId("purchaseRows").innerHTML='<p class="admin-empty">'+(rows?"沒有符合的進貨單":"請調整日期")+'</p>';return;}
    const labels={draft:"待確認",ordered:"待到貨",received:"已到貨",cancelled:"已取消"};
    const lineName=i=>i.purchase_name||i.personal_snapshot?.name||i.product_master?.name||"未命名商品";
    const lineSpec=i=>{
      const b=state.bindings.find(b=>b.source_type==="purchase"&&b.source_key===i.id),s=state.skus.find(s=>s.id===(i.inventory_sku_id||b?.sku_id));
      return i.receipt_specification??i.personal_snapshot?.specification??s?.specification??i.product_master?.specification??"待確認";
    };
    byId("purchaseRows").innerHTML='<div class="receipt-table-wrap"><table class="receipt-table"><colgroup><col class="receipt-col-number"><col class="receipt-col-date"><col class="receipt-col-supplier"><col class="receipt-col-orders"><col class="receipt-col-type"><col class="receipt-col-status"><col class="receipt-col-amount"><col class="receipt-col-actions"></colgroup><thead><tr><th>進貨單號</th><th>日期</th><th>供應商</th><th>對應訂單號碼</th><th>採購用途</th><th>到貨</th><th>金額</th><th>操作</th></tr></thead><tbody>'+rows.map(o=>{
      const types=[...new Set(o.purchase_order_items.map(i=>purchaseUseLabel(i)))];
      const detail=o.purchase_order_items.map(i=>'<tr><td>'+escapeHtml(purchaseUseLabel(i)+(purchaseIsExcluded(i)||!i.product_master?.product_code?"":"／"+i.product_master.product_code))+'</td><td>'+escapeHtml(lineName(i))+'</td><td>'+escapeHtml(lineSpec(i))+'</td><td>'+escapeHtml(i.quantity)+'</td><td>'+escapeHtml(formatMoney(i.unit_cost,o.currency))+'</td><td>'+escapeHtml(formatMoney(Number(i.quantity)*Number(i.unit_cost),o.currency))+'</td><td><div class="receipt-line-order-actions"><span class="receipt-line-order-text">'+escapeHtml(window.FreaPurchaseRelations.lineText(i,o))+'</span>'+(purchaseIsExcluded(i)?'':'<button type="button" data-allocate-item="'+i.id+'">設定</button>')+'</div></td></tr>').join("");
      return '<tr><td><strong>'+escapeHtml(o.order_number)+'</strong></td><td>'+escapeHtml(o.ordered_at||"—")+'</td><td>'+escapeHtml(o.suppliers?.name||"—")+'</td><td class="receipt-corresponding-orders">'+window.FreaPurchaseRelations.cell(o)+'</td><td>'+(types.length>1?"混合":escapeHtml(types[0]))+'</td><td>'+escapeHtml(labels[o.status]||o.status)+'</td><td class="receipt-number">'+escapeHtml(formatMoney(window.FreaPurchaseView.amount(o.purchase_order_items),o.currency))+'</td><td><div class="receipt-row-actions"><button type="button" data-purchase-detail="'+o.id+'" aria-expanded="false">明細</button><button type="button" data-edit-purchase="'+o.id+'">編輯</button>'+(o.purchase_order_items.every(purchaseIsExcluded)?'':'<button type="button" data-allocate-purchase="'+o.id+'">對應</button>')+'</div></td></tr>'+
      '<tr data-purchase-detail-row="'+o.id+'" hidden><td colspan="8"><table class="receipt-detail-table"><colgroup><col class="receipt-detail-code"><col class="receipt-detail-product"><col class="receipt-detail-spec"><col class="receipt-detail-quantity"><col class="receipt-detail-price"><col class="receipt-detail-subtotal"><col class="receipt-detail-order"></colgroup><thead><tr><th>用途／編號</th><th>商品</th><th>規格</th><th>數量</th><th>單價</th><th>小計</th><th>對應訂單</th></tr></thead><tbody>'+detail+'</tbody></table>'+window.FreaReceiptNotes.render(o)+'</td></tr>';
    }).join("")+'</tbody></table></div>';
  }
  byId("purchaseSearch").addEventListener("input",renderPurchaseList);
  byId("masterTypeFilter").addEventListener("change",renderMasterProducts);
  byId("purchaseRows").addEventListener("click",event=>{
    const b=event.target.closest("[data-purchase-detail]");if(!b)return;
    const row=byId("purchaseRows").querySelector('[data-purchase-detail-row="'+b.dataset.purchaseDetail+'"]');
    row.hidden=!row.hidden;b.setAttribute("aria-expanded",String(!row.hidden));
  });
  byId("purchaseNew").addEventListener("click",()=>{
    if(purchaseEditing&&!confirm("放棄目前未儲存內容並建立新單？"))return;
    resetPurchaseEditor();renderPurchases();byId("purchaseEditorPanel").hidden=false;byId("purchaseCancelEdit").hidden=false;
    byId("purchaseForm").scrollIntoView({behavior:"smooth",block:"start"});
  });
  byId("supplierManage").addEventListener("click",()=>byId("supplierDialog").showModal());
  byId("supplierClose").addEventListener("click",()=>byId("supplierDialog").close());
  function renderReceiptFormTotal(){
    const total=[...byId("purchaseItemRows").querySelectorAll("[data-purchase-item]")].reduce((n,row)=>{const i=window.FreaReceiptEditor.serialize(row);return n+i.quantity*i.unit_cost;},0);
    byId("purchaseFormTotal").textContent="合計 "+formatMoney(total,byId("purchaseCurrency").value);
  }
  byId("purchaseItemRows").addEventListener("input",renderReceiptFormTotal);
  byId("purchaseItemRows").addEventListener("change",renderReceiptFormTotal);
  byId("purchaseCurrency").addEventListener("change",renderReceiptFormTotal);
  byId("purchaseRows").addEventListener("click",event=>{
    const button=event.target.closest("[data-inventory-purchase]");
    if(button){byId("inventorySearch").value=button.dataset.inventoryPurchase;byId("inventorySourceFilter").value="purchase";switchView("inventory");window.FreaInventory?.setData({orders,personalRequests,masterProducts,products,purchaseOrders},loadData);}
  });
  function purchaseSnapshot(o) {return window.FreaReceiptEditor.snapshotPurchase(o);}
  function resetPurchaseEditor() {
    purchaseEditing=null;purchaseRequestId=null;purchaseOperationId=null;byId("purchaseEditorPanel").hidden=true;
    const form=byId("purchaseForm");form.reset();byId("purchaseItemRows").replaceChildren();
    form.querySelector("h2").textContent="建立進貨單";
    form.querySelector('[type="submit"]').textContent="建立進貨單";
    byId("purchaseCancelEdit").hidden=true;
  }
  const purchaseCancel=document.createElement("button");
  purchaseCancel.id="purchaseCancelEdit";purchaseCancel.type="button";purchaseCancel.className="product-cancel";
  purchaseCancel.textContent="關閉表單";purchaseCancel.hidden=true;
  byId("purchaseForm").querySelector(".receipt-actions").appendChild(purchaseCancel);
  purchaseCancel.addEventListener("click",()=>{resetPurchaseEditor();renderPurchases();});
  byId("purchaseRows").addEventListener("click",event=>{
    const button=event.target.closest("[data-edit-purchase]");if(!button)return;
    const form=byId("purchaseForm");if(form.dataset.saving==="true")return;
    if(purchaseEditing&&!confirm("放棄目前尚未儲存的修改，改編輯另一張進貨單？"))return;
    const o=purchaseOrders.find(o=>o.id===button.dataset.editPurchase);if(!o)return;
    byId("purchaseEditorPanel").hidden=false;
    purchaseEditing={id:o.id,expected:purchaseSnapshot(o),currency:o.currency,pending:o.status!=="received"};
    purchaseRequestId=null;purchaseOperationId=null;form.reset();byId("purchasePending").checked=o.status!=="received";byId("purchaseItemRows").replaceChildren();
    form.querySelector("h2").textContent="編輯進貨單 "+o.order_number;
    form.querySelector('[type="submit"]').textContent="儲存修改";
    byId("purchaseCancelEdit").hidden=false;
    byId("purchaseSupplier").value=o.supplier_id||"";byId("purchaseDate").value=o.ordered_at||"";byId("purchaseNotes").value=o.notes||"";
    byId("purchaseCurrency").value=o.currency||"JPY";
    (o.purchase_order_items||[]).forEach(addPurchaseItem);renderReceiptFormTotal();
    form.scrollIntoView({behavior:"smooth",block:"start"});byId("purchaseSupplier").focus({preventScroll:true});
  });
  function addPurchaseItem(item) {
    if(!item?.id)item=null;
    const row=document.createElement("div");row.dataset.purchaseItem="";row.dataset.purchaseItemId=item?.id||crypto.randomUUID();
    row.className="receipt-line-row";
    window.FreaReceiptEditor.populate(row,item,{masterProducts,personalRequests,costScenarios,currency:byId("purchaseCurrency").value,inventory:window.FreaInventory.editorData()});
    byId("purchaseItemRows").appendChild(row);renderReceiptFormTotal();
  }
  byId("purchaseAddItem").addEventListener("click",()=>addPurchaseItem());
  byId("purchaseItemRows").addEventListener("click",event=>{
    if(event.target.closest("[data-remove-purchase-item]")){event.target.closest("[data-purchase-item]").remove();renderReceiptFormTotal();}
  });
  async function procurementRpc(name,payload) {
    const controller=new AbortController();let timer;
    try {
      const result=await Promise.race([
        Promise.resolve(client.rpc(name,payload).abortSignal(controller.signal)),
        new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error(name.startsWith("update_purchase_order")?"儲存確認逾時，請重新載入確認這張進貨單的最新內容。":"確認逾時，請保留原內容再次送出；系統會核對同一筆操作，避免重複建立。"));},20000);})
      ]);
      if(result.error)throw result.error;
      return result.data;
    } finally {clearTimeout(timer);}
  }
  async function saveSupplier(event) {
    event.preventDefault();const form=event.target;if(form.dataset.saving==="true"||!form.reportValidity())return;
    const controls=[...form.querySelectorAll("input,textarea,button")];
    supplierRequestId ||= crypto.randomUUID();
    const payload={p_id:supplierRequestId,p_name:byId("supplierName").value.trim(),p_website:byId("supplierWebsite").value.trim(),p_notes:byId("supplierNotes").value.trim()};
    form.dataset.saving="true";controls.forEach(el=>el.disabled=true);
    try{
      const data=await procurementRpc("create_supplier",payload);
      supplierRequestId=null;form.reset();byId("supplierDialog").close();await loadData();
      showMessage("adminGlobalMessage","供應商 "+data.supplier_code+" 已新增。","success");
    }catch(error){showMessage("adminGlobalMessage",error.message||"新增供應商失敗。","error");}
    finally{form.dataset.saving="false";controls.forEach(el=>el.disabled=false);}
  }
  async function savePurchase(event) {
    event.preventDefault();const form=event.target;if(form.dataset.saving==="true"||!form.reportValidity())return;
    const items=[...byId("purchaseItemRows").querySelectorAll("[data-purchase-item]")].map(window.FreaReceiptEditor.serialize);
    if(!items.length)return showMessage("adminGlobalMessage","請至少加入一筆商品明細。","error");
    if(!purchaseEditing)purchaseRequestId ||= crypto.randomUUID();
    purchaseOperationId ||= crypto.randomUUID();
    const pending=byId("purchasePending").checked;
    const payload={p_id:purchaseEditing?.id||purchaseRequestId,p_request_id:purchaseOperationId,p_expected:purchaseEditing?.expected||null,p_supplier_id:byId("purchaseSupplier").value,p_ordered_at:byId("purchaseDate").value,p_notes:byId("purchaseNotes").value.trim(),p_items:items,p_currency:byId("purchaseCurrency").value,
      p_arrival:purchaseEditing&&pending===purchaseEditing.pending?"keep":pending?"pending":"arrived"};
    const controls=[...form.querySelectorAll("input,select,textarea,button")];
    form.dataset.saving="true";controls.forEach(el=>el.disabled=true);
    try{
      const editing=Boolean(purchaseEditing);
      const data=await procurementRpc("save_purchase_receipt",payload);
      resetPurchaseEditor();await loadData();
      showMessage("adminGlobalMessage","進貨單 "+data.order_number+(editing?" 已儲存修改；若有更改規格，請檢查對應訂單是否顯示待核對。":" 已建立。"),"success");
    }catch(error){showMessage("adminGlobalMessage",error.message||"儲存進貨單失敗。","error");}
    finally{form.dataset.saving="false";controls.forEach(el=>el.disabled=false);}
  }

  let productCategories=[],productCategoryLinks=[];
  function renderProductCategoryOptions(){const select=byId("productCategoryFilter"),value=select.value;select.innerHTML='<option value="">全部分類</option>'+productCategories.map(c=>'<option value="'+escapeHtml(c.id)+'">'+escapeHtml(c.name)+(c.status==="soon"?"（即將公開）":c.status==="hidden"?"（隱藏）":"")+'</option>').join("")+'<option value="__unclassified">未分類</option>';if([...select.options].some(o=>o.value===value))select.value=value;}
  function renderProducts() {
    const term = byId("productSearch").value.trim().toLowerCase();
    const category = byId("productCategoryFilter").value;
    const status = byId("productStatusFilter").value;
    const filtered = products.filter(product => {
      const master=masterProducts.find(m=>m.id===product.product_master_id);
      const assigned=productCategoryLinks.filter(l=>l.master_id===product.product_master_id);
      const categoryMatch=!category||(category==="__unclassified"?!assigned.length:assigned.some(l=>l.category_id===category));
      const searchable = [product.name, product.specification, product.usage_flavor, product.description,master?.brand_name,master?.product_code].join(" ").toLowerCase();
      const statusMatch = !status || (status === "active" ? product.is_active : !product.is_active);
      return (!term || searchable.includes(term)) && categoryMatch && statusMatch;
    });
    const sort=byId("productListSort").value || "newest";
    if(sort==="priceAsc"||sort==="priceDesc")filtered.sort((a,b)=>(Number(a.price)-Number(b.price))*(sort==="priceAsc"?1:-1));
    if(sort==="newest"||sort==="oldest")filtered.sort((a,b)=>{const x=Date.parse(a.created_at),y=Date.parse(b.created_at);if(!Number.isFinite(x))return Number.isFinite(y)?1:0;if(!Number.isFinite(y))return -1;return (x-y)*(sort==="oldest"?1:-1)});
    byId("productCount").textContent = "共 " + filtered.length + " 項";
    const target = byId("productRows");
    if (!filtered.length) {
      target.innerHTML = '<div class="admin-empty">目前沒有符合的商品。</div>';
      return;
    }
    target.innerHTML = filtered.map(product => '<article class="product-item" data-product-id="' + escapeHtml(product.id) + '">' +
      '<img src="' + escapeHtml(product.image_url || "assets/logo_round.png") + '" alt="' + escapeHtml(product.name) + '">' +
      '<div><h3>' + escapeHtml(product.name) + '</h3><small>' + escapeHtml(masterProducts.find(m=>m.id===product.product_master_id)?.brand_name || brandLabels[product.brand_code] || product.brand_code) +
      ' · ' + escapeHtml(product.specification) + '</small><span class="product-status' + (product.is_active ? "" : " inactive") + '">' +
      (product.is_active ? "上架中" : "已下架") + '</span></div><div class="product-meta"><p>' + escapeHtml(product.usage_flavor || "—") +
      '</p></div><strong class="product-price">' + escapeHtml(formatMoney(product.price, product.currency)) +
      '</strong><strong class="product-stock' + (Number(product.stock_quantity) === 0 ? " product-stock-zero" : "") + '">庫存 ' +
      escapeHtml(product.stock_quantity) + '</strong><small class="product-sort">排序 ' + escapeHtml(product.sort_order) +
      '</small><div class="product-actions"><button type="button" data-edit-product>編輯</button><button type="button" data-toggle-product>' +
      (product.is_active ? "下架" : "上架") + '</button><button class="danger" type="button" data-delete-product>刪除</button></div></article>').join("");
  }

  function setProductPreview(url) {
    const image = byId("productImagePreview");
    const empty = byId("productPreviewEmpty");
    image.hidden = !url;
    empty.hidden = Boolean(url);
    if (url) image.src = url;
    else image.removeAttribute("src");
  }

  function appendProductVariant(item = {}) {
    const target=byId("productVariantRows");
    target.querySelector(".product-variant-empty")?.remove();
    const row=document.createElement("div");
    row.className="product-variant-row";
    row.dataset.variantId=item.id||crypto.randomUUID();
    row.dataset.active=String(item.is_active??true);
    row.innerHTML='<input data-variant-label aria-label="規格/款式名稱" placeholder="規格/款式名稱" value="'+escapeHtml(item.option_value||"")+'"><input data-variant-sku aria-label="款式編號" placeholder="款式編號（留空自動產生）" value="'+escapeHtml(item.sku||"")+'"><input data-variant-stock aria-label="款式庫存" type="number" min="0" step="1" value="'+escapeHtml(item.stock_quantity??0)+'"><div class="variant-photo"><input data-variant-image type="hidden" value="'+escapeHtml(item.image_url||"")+'"><input data-variant-file aria-label="上傳款式照片" type="file" accept="image/jpeg,image/png,image/webp"><small>JPG、PNG、WebP，3MB 以下</small><img data-variant-preview alt="款式照片預覽" '+(item.image_url?'src="'+escapeHtml(item.image_url)+'"':'hidden')+'></div><button class="product-variant-remove" type="button">移除</button>';
    row.querySelector('[data-variant-file]').addEventListener('change',event=>{
      if(row.previewUrl)URL.revokeObjectURL(row.previewUrl);
      const file=event.target.files[0],img=row.querySelector('[data-variant-preview]');
      row.previewUrl=file?URL.createObjectURL(file):null;
      const url=row.previewUrl||row.querySelector('[data-variant-image]').value;
      img.hidden=!url;if(url)img.src=url;else img.removeAttribute('src');
    });
    row.querySelector('.product-variant-remove').addEventListener('click',()=>{if(row.previewUrl)URL.revokeObjectURL(row.previewUrl);row.remove();if(!target.querySelector('.product-variant-row'))renderProductVariants([]);});
    target.appendChild(row);
  }
  function renderProductVariants(variants = []) {
    const target=byId("productVariantRows");
    target.querySelectorAll('.product-variant-row').forEach(row=>{if(row.previewUrl)URL.revokeObjectURL(row.previewUrl);});
    target.innerHTML='';
    if(variants.length)[...variants].sort((a,b)=>(a.sort_order||0)-(b.sort_order||0)).forEach(appendProductVariant);
    else target.innerHTML='<div class="product-variant-empty">尚未設定規格/款式。</div>';
  }
  function addProductVariant() { appendProductVariant(); }

  function openProductForm(product) {
    const form = byId("productForm");
    form.hidden = false;
    form.reset();
    byId("productId").value = product?.id || "";
    byId("productMasterId").value = product?.product_master_id || "";
    byId("productCostScenarioId").value = product?.cost_scenario_id || "";
    byId("productExistingImage").value = product?.image_url || "";
    byId("productStoragePath").value = product?.storage_path || "";
    byId("productBrand").value = product?.brand_code || "";
    byId("productBrand").closest("label").hidden=Boolean(product?.product_master_id);
    byId("productName").value = product?.name || "";
    byId("productSpecification").value = product?.specification || "";
    byId("productUsage").value = product?.usage_flavor || "";
    byId("productDescription").value = product?.description || "";
    byId("productPrice").value = product?.price ?? "";
    byId("productCurrency").value = product?.currency || "JPY";
    byId("productStock").value = product?.stock_quantity ?? 0;
    byId("productSort").value = product?.sort_order ?? 0;
    byId("productActive").value = String(product?.is_active ?? false);
    renderProductVariants(product?.product_variants || []);
    window.freaLifestyleGalleryEditor?.load(product);
    byId("productFormTitle").textContent = product ? "編輯商品" : "新增商品";
    setProductPreview(product?.image_url || "");
    showMessage("productFormMessage", "");
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function adoptedCost(masterId) { return costScenarios.find(s=>s.product_master_id===masterId&&s.is_selected&&Number(s.actual_sale_price_twd)>0); }
  function linkedProduct(masterId) { return products.find(p=>p.product_master_id===masterId); }
  function openProductFromMaster(masterId) {
    const item=masterProducts.find(x=>x.id===masterId);
    if(!item)return openProductForm();
    const existing=linkedProduct(masterId);
    if(existing)return openProductForm(existing);
    const scenario=adoptedCost(item.id);
    if(!scenario)return showMessage("adminGlobalMessage","請先採用實際銷售價大於 0 的成本方案。","error");
    openProductForm({product_master_id:item.id,cost_scenario_id:scenario.id,brand_code:item.storefront_brand_code||"catalog",name:item.name,specification:item.specification,usage_flavor:item.usage_flavor,description:item.description,price:scenario.actual_sale_price_twd,currency:"TWD",stock_quantity:0,sort_order:0,is_active:false,image_url:item.image_url,storage_path:item.storage_path});
    byId("productFormTitle").textContent="新增商品";
    showMessage("productFormMessage","已帶入採用的成本方案售價；目前預設未上架，請確認資料後再選擇上架。");
  }

  async function uploadProductImage(file, brand, slug) {
    if (!file) return null;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("商品照片僅接受 JPG、PNG 或 WebP。");
    if (file.size > 3 * 1024 * 1024) throw new Error("商品照片不可超過 3MB。");
    const extension = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
    const path = brand + "/" + slug + "-" + Date.now() + "." + extension;
    const { error } = await client.storage.from("product-images").upload(path, file, { cacheControl: "3600", upsert: false });
    if (error) throw error;
    return { path, url: client.storage.from("product-images").getPublicUrl(path).data.publicUrl };
  }

  async function saveProduct(event) {
    event.preventDefault();
    if(byId("productSave").disabled)return;
    const id = byId("productId").value;
    const brand = byId("productBrand").value;
    const name = byId("productName").value.trim();
    const file = byId("productImage").files[0];
    if (!id && !file && !byId("productExistingImage").value) {
      showMessage("productFormMessage", "新增商品時請上傳商品照片。", "error");
      return;
    }
    const existing = products.find(p=>p.id===id);
    const masterId=byId("productMasterId").value, active=byId("productActive").value==="true";
    if(!id && masterId && linkedProduct(masterId))return showMessage("productFormMessage","此主檔已建立商品，請從商品清單編輯。","error");
    if(masterId && (!id || (active&&!existing?.is_active)) && !adoptedCost(masterId))return showMessage("productFormMessage","請先採用實際銷售價大於 0 的成本方案。","error");
    if(active && Number(byId("productPrice").value)<=0)return showMessage("productFormMessage","上架售價必須大於 0。","error");
    if(active&&!existing?.is_active&&!confirm("確認商品「"+name+"」的售價、圖片、規格及庫存，並上架至網站？"))return;
    const button = byId("productSave");
    button.disabled = true;
    button.textContent = "儲存中…";
    try {
      const variantRows=[...byId("productVariantRows").querySelectorAll(".product-variant-row")];
      const labels=new Set(),skus=new Set();
      const variantDrafts=variantRows.map((row,index)=>{
        const label=row.querySelector('[data-variant-label]').value.trim();
        if(!label)throw new Error('請填寫第 '+(index+1)+' 筆規格/款式名稱，或移除空白列。');
        const skuInput=row.querySelector('[data-variant-sku]');
        const sku=skuInput.value.trim()||('VAR-'+row.dataset.variantId);
        if(labels.has(label)||skus.has(sku))throw new Error('規格/款式名稱或編號重複，請調整後再儲存。');
        labels.add(label);skus.add(sku);skuInput.value=sku;
        const file=row.querySelector('[data-variant-file]').files[0];
        if(file&&(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>3*1024*1024))throw new Error('款式照片僅接受 3MB 以下的 JPG、PNG 或 WebP。');
        return {id:row.dataset.variantId,option_name:'規格/款式',option_value:label,sku,image_url:row.querySelector('[data-variant-image]').value,stock_quantity:Number(row.querySelector('[data-variant-stock]').value)||0,sort_order:index,is_active:row.dataset.active==='true'};
      });
      const slug = id ? products.find(item => item.id === id)?.slug : productSlug(brand, name);
      const uploaded = await uploadProductImage(file, brand, slug);
      const payload = {
        brand_code: brand, name, description: byId("productDescription").value.trim(),
        specification: byId("productSpecification").value.trim(), usage_flavor: byId("productUsage").value.trim(),
        price: Number(byId("productPrice").value), currency: byId("productCurrency").value,
        stock_quantity: Math.max(0, Math.round(Number(byId("productStock").value) || 0)),
        sort_order: Math.round(Number(byId("productSort").value) || 0), is_active: byId("productActive").value === "true",
        image_url: uploaded?.url || byId("productExistingImage").value,
        storage_path: uploaded?.path || byId("productStoragePath").value || null,
        product_master_id: byId("productMasterId").value || null,
        cost_scenario_id: byId("productCostScenarioId").value || null,
        updated_at: new Date().toISOString()
      };
      const gallery = await window.freaLifestyleGalleryEditor?.upload(brand,slug,uploadProductImage);
      if(gallery !== undefined) payload.gallery_images=gallery;
      if (!id) payload.slug = slug;
      const query = id ? client.from("products").update(payload).eq("id", id).select("id").single() : client.from("products").insert(payload).select("id").single();
      const { data: savedProduct, error } = await query;
      if (error) throw error;
      const productId=savedProduct.id;
      byId("productId").value=productId;
      for(let index=0;index<variantDrafts.length;index++){
        const row=variantRows[index],file=row.querySelector('[data-variant-file]').files[0];
        if(file){const uploadedVariant=await uploadProductImage(file,brand,slug+'-'+variantDrafts[index].id);variantDrafts[index].image_url=uploadedVariant.url;row.querySelector('[data-variant-image]').value=uploadedVariant.url;row.querySelector('[data-variant-file]').value='';}
      }
      const variantResult=await client.rpc('save_product_variants',{p_product_id:productId,p_variants:variantDrafts});
      if(variantResult.error)throw variantResult.error;
      byId('productId').value=productId;


      showMessage("adminGlobalMessage", "商品「" + name + "」已儲存。", "success");
      byId("productForm").hidden = true;
      await loadData();
    } catch (error) {
      showMessage("productFormMessage", error.message || "商品儲存失敗。", "error");
    } finally {
      button.disabled = false;
      button.textContent = "儲存商品";
    }
  }

  async function toggleProduct(id) {
    const product = products.find(item => item.id === id);
    if (!product) return;
    if(!product.is_active){
      if(Number(product.price)<=0)return showMessage("adminGlobalMessage","請先編輯商品，設定大於 0 的售價。","error");
      if(product.product_master_id&&!adoptedCost(product.product_master_id))return showMessage("adminGlobalMessage","請先採用實際銷售價大於 0 的成本方案。","error");
      if(!confirm("確認商品「"+product.name+"」的售價、圖片、規格及庫存，並上架至網站？"))return;
    }
    const { error } = await client.from("products").update({ is_active: !product.is_active, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) return showMessage("adminGlobalMessage", error.message || "商品狀態更新失敗。", "error");
    await loadData();
  }

  async function deleteProduct(id) {
    const product = products.find(item => item.id === id);
    if (!product || !confirm("確定要刪除商品「" + product.name + "」嗎？此動作無法復原。")) return;
    const { error } = await client.from("products").delete().eq("id", id);
    if (error) return showMessage("adminGlobalMessage", error.message || "商品刪除失敗。", "error");
    if (product.storage_path) await client.storage.from("product-images").remove([product.storage_path]);
    await loadData();
  }

  function personalStatusOptions(selected) {
    return Object.entries(personalStatusLabels).map(([value, label]) =>
      '<option value="' + value + '"' + (value === selected ? " selected" : "") + ">" + label + "</option>"
    ).join("");
  }

  function personalItemRow(item,index,price,currency) {
    return '<div class="personal-quote-row" data-item-index="'+index+'"><div class="personal-item-content"><input data-item-name aria-label="商品名稱" required maxlength="500" placeholder="商品名稱" value="'+escapeHtml(item.name || '')+'"><input data-item-spec aria-label="顏色及規格" maxlength="500" placeholder="顏色及規格（選填）" value="'+escapeHtml(item.specification || '')+'"></div><input data-item-quantity aria-label="商品數量" type="number" required min="1" max="99999" step="1" value="'+escapeHtml(item.quantity ?? 1)+'"><div class="personal-unit-currency"><select data-quote-currency aria-label="商品報價幣別">'+['TWD','JPY'].map(c=>'<option value="'+c+'"'+(c===currency?' selected':'')+'>'+c+'</option>').join('')+'</select><input data-quote-unit aria-label="商品單價" type="number" min="0" step="1" placeholder="0" value="'+escapeHtml(price ?? '')+'"></div><div class="personal-line-actions"><strong data-quote-line>0</strong><button type="button" class="danger personal-remove-item" data-remove-personal-item aria-label="刪除此商品">刪除</button></div></div>';
  }
  function personalEditedItems(card) {
    const original=personalRequests.find(r=>String(r.id)===card.dataset.personalId)?.items || [];
    return [...card.querySelectorAll('[data-item-index]')].map(row=>({...original[Number(row.dataset.itemIndex)],name:row.querySelector('[data-item-name]').value.trim(),specification:row.querySelector('[data-item-spec]').value.trim(),quantity:Number(row.querySelector('[data-item-quantity]').value)}));
  }

  function renderPersonalRequests() {
    renderOverviewStats();
    const term = byId("personalSearch").value.trim().toLowerCase();
    const status = byId("personalStatusFilter").value;
    const filtered = personalRequests.filter(request => {
      const searchable = [request.request_number, request.customer_name, request.email, request.phone].join(" ").toLowerCase();
      return (!term || searchable.includes(term)) && (!status || request.status === status);
    });
    byId("personalCount").textContent = "共 " + filtered.length + " 筆";
    const target = byId("personalCards");
    if (!filtered.length) {
      target.innerHTML = '<div class="admin-empty">目前沒有符合的代購需求。</div>';
      return;
    }
    target.innerHTML = filtered.map(request => {
      const items = Array.isArray(request.items) ? request.items : [];
      const quote = request.quote_details && typeof request.quote_details === "object" ? request.quote_details : {};
      const japan = request.service_direction === 'tw_to_jp';
      const source = japan ? 'TWD' : 'JPY', currency = japan ? 'JPY' : 'TWD';
      const autoSpot = !japan && ["new","reviewing"].includes(request.status) && request.quote_amount==null && (quote.exchange_rate==null || quote.exchange_rate==="");
      const origin = japan ? '台灣' : '日本', destination = japan ? '日本' : '台灣';
      const address = request.delivery_address || {};
      const unitPrices = Array.isArray(quote.unit_prices) ? quote.unit_prices : [];
      const itemHtml = items.length ? '<ul class="admin-order-items">' + items.map(item => {
        const itemUrl = safeHttpUrl(item.url);
        return (
        "<li>" + escapeHtml(item.name || "未填商品名稱") + "｜顏色及規格：" + escapeHtml(item.specification || "—") + "｜數量 " + escapeHtml(item.quantity || 1) +
        (itemUrl ? '｜<a href="' + escapeHtml(itemUrl) + '" target="_blank" rel="noopener">商品連結</a>' : "") + "</li>"
        );
      }).join("") + "</ul>" : "<p>沒有商品明細</p>";
      return '<article class="admin-order" data-personal-id="' + escapeHtml(request.id) + '" data-service-direction="' + (japan ? 'tw_to_jp' : 'jp_to_tw') + '">' +
        '<div class="admin-order-head"><div><h3>' + escapeHtml(request.request_number) +
        '</h3><p class="admin-order-meta">' + escapeHtml(formatDate(request.created_at)) + " · " +
        escapeHtml(japan && request.status === 'purchased' ? '台灣已下單' : personalStatusLabels[request.status] || request.status) + ' · ' + origin + ' → ' + destination + ' · ' + currency + '</p></div><div><strong>' +
        escapeHtml(request.customer_name) + '</strong><p class="admin-order-meta">' +
        escapeHtml(request.email) + "／" + escapeHtml(request.phone) + '</p></div><strong class="admin-order-total" data-quote-display>' +
        (request.quote_amount == null ? "尚未報價" : escapeHtml(formatMoney(request.quote_amount, currency))) + '</strong></div>' +
        '<div class="admin-order-grid"><div><h4>代購品項</h4>' + itemHtml +
        '</div><div><h4>顧客資料與備註</h4><p>LINE ID：' + escapeHtml(request.line_id || "—") +
        '</p><p>' + escapeHtml(request.note || "無備註") + '</p><p>聯絡語言：' + (request.contact_language === 'ja' ? '日本語' : '繁體中文') + ' · 收件國家：' + destination + '</p><p>' + escapeHtml([address.recipient,address.recipient_phone,address.postal_code,address.region,address.city,address.address_line].filter(Boolean).join(' ')) + '</p>' + (japan ? '<p>付款：福岡銀行 ATM 日圓匯款（帳戶資訊於報價確認後提供）</p>' : '') + '</div></div>' +
        '<div class="personal-quote-sheet"><h4>報價試算表</h4><div class="personal-quote-table">' +
        '<div class="personal-quote-row personal-quote-head"><span>商品</span><span>數量</span><span>商品單價／幣別</span><span>小計／操作</span></div>' +
        items.map((item,index)=>personalItemRow(item,index,unitPrices[index],quote.unit_currencies?.[index] || source)).join('') +
        '</div><button type="button" class="product-cancel personal-add-item" data-add-personal-item>＋ 新增商品</button><div class="personal-quote-costs">' +
        '<label>匯率（' + source + ' → ' + currency + '）<input data-quote-rate ' + (autoSpot?'data-auto-spot ':'') + 'type="number" min="0" step="0.0001" value="' + escapeHtml(quote.exchange_rate ?? "") + '" placeholder="' + (japan ? '例如 4.5' : '例如 0.22') + '"></label>' +
        '<label>' + origin + '國內運費（' + source + '）<input data-quote-domestic type="number" min="0" step="1" value="' + escapeHtml(quote[japan ? 'domestic_shipping_twd' : 'domestic_shipping_jpy'] ?? "") + '" placeholder="0"></label>' +
        '<label>關稅及手續費（' + currency + '）<input data-quote-fees type="number" min="0" step="1" value="' + escapeHtml(quote[japan ? 'duties_and_fees_jpy' : 'duties_and_fees_twd'] ?? "") + '" placeholder="0"></label>' +
        '<label>國際運費（' + currency + '）<input data-quote-international type="number" min="0" step="1" value="' + escapeHtml(quote[japan ? 'international_shipping_jpy' : 'international_shipping_twd'] ?? "") + '" placeholder="0"></label>' +
        '<label>' + destination + '國內運費（' + currency + '）<input data-quote-taiwan type="number" min="0" step="1" value="' + escapeHtml(quote[japan ? 'japan_shipping_jpy' : 'taiwan_shipping_twd'] ?? '') + '" placeholder="0"></label>' +
        '<label>其他（' + currency + '）<input data-quote-other type="number" min="0" step="1" value="' + escapeHtml(quote[japan ? 'other_fees_jpy' : 'other_fees_twd'] ?? '') + '" placeholder="0"></label>' +
        '<label>減項說明<input data-quote-deduction-label type="text" maxlength="120" placeholder="例如：運費折抵、手續費優惠" value="' + escapeHtml(quote.deduction_label || '') + '"></label><label>減項金額<div class="personal-unit-currency"><select data-quote-deduction-currency aria-label="減項幣別">' + ['TWD','JPY'].map(c=>'<option value="'+c+'"'+((quote.deduction_currency || currency)===c?' selected':'')+'>'+c+'</option>').join('') + '</select><input data-quote-deduction type="number" min="0" step="1" placeholder="0" value="' + escapeHtml(quote.deduction_amount ?? '') + '"></div></label>' +
        '<label class="personal-quote-total">總金額（' + currency + '）<output data-quote-total>NT$0</output></label></div>' +
        (japan ? '<p class="admin-order-meta"><a data-bot-twd-jpy-rate href="https://rate.bot.com.tw/xrt?Lang=zh-TW" target="_blank" rel="noopener noreferrer" aria-live="polite" style="color:#8b7561">台灣銀行即時匯率：讀取中…</a></p>' : '<p class="admin-order-meta"><a data-bot-jpy-rate href="https://rate.bot.com.tw/xrt?Lang=zh-TW" target="_blank" rel="noopener noreferrer" aria-live="polite" style="color:#8b7561">台銀日圓即期賣出讀取中</a> <span data-spot-hint></span></p>') +
        '<p class="admin-order-meta">計算方式：（換匯商品小計＋' + origin + '國內運費－同幣別減項）× 匯率＋免換匯商品小計＋關稅及手續費＋國際運費＋' + destination + '國內運費＋其他－結算幣別減項</p></div>' +
        '<div class="admin-order-controls personal-order-controls"><label>處理狀態<select data-personal-status>' +
        personalStatusOptions(request.status).replace('日本已下單', japan ? '台灣已下單' : '日本已下單') + '</select></label><button type="button" data-preview-personal>報價單預覽</button><label>後台備註<textarea data-personal-note rows="1" placeholder="僅供管理使用">' +
        escapeHtml(request.admin_note || "") + '</textarea></label><button type="button" class="danger" data-delete-personal>刪除訂單</button><button class="admin-save" type="button" data-save-personal>儲存變更</button></div></article>';
    }).join("");
    window.FreaPersonalView.compact(target,filtered,{purchaseOrders,relations:window.FreaPurchaseRelations,inventory:window.FreaInventory?.editorData(),money:formatMoney,day:overviewDay,labels:personalStatusLabels,safeUrl:safeHttpUrl});
    target.querySelectorAll("[data-personal-id]").forEach(recalculatePersonalQuote);
    renderBankRate();
  }

  function quoteNumber(card, selector) {
    return Math.max(0, Number(card.querySelector(selector)?.value) || 0);
  }

  function recalculatePersonalQuote(card) {
    const quote = window.FreaPersonalQuote.read(card);
    card.querySelectorAll('[data-quote-unit]').forEach((input,index)=>{
      input.closest('.personal-quote-row').querySelector('[data-quote-line]').textContent = formatMoney(quote.lines[index],quote.unitCurrencies[index]);
    });
    card.dataset.quoteTotal=String(quote.total);
    card.querySelector('[data-quote-total]').textContent=formatMoney(quote.total,quote.currency);
    card.querySelector('[data-quote-display]').textContent=quote.total>0?formatMoney(quote.total,quote.currency):'尚未報價';
  }

  async function deletePersonalRequest(card) {
    const request=personalRequests.find(item=>String(item.id)===card.dataset.personalId);
    if(!request || !window.confirm('確定刪除代購訂單 '+request.request_number+'？訂單與報價資料將永久刪除，無法復原。')) return;
    const button=card.querySelector('[data-delete-personal]');button.disabled=true;
    try {
      const {data,error}=await client.from('personal_shopping_requests').delete().eq('id',request.id).select('id').single();
      if(error || !data) throw error || new Error('訂單未刪除，請重新整理後再試。');
      personalRequests=personalRequests.filter(item=>String(item.id)!==String(request.id));
      renderPersonalRequests();showMessage('adminGlobalMessage','代購訂單 '+request.request_number+' 已刪除。','success');
    } catch(error){button.disabled=false;showMessage('adminGlobalMessage',error.message || '刪除失敗，請稍後重試。','error');}
  }

  async function previewPersonalQuote(card,download) {
    const request=personalRequests.find(item=>String(item.id)===card.dataset.personalId);
    if(!request || !window.FreaPersonalQuote.validate(card)) return;
    try{await window.FreaPersonalQuote.open({...request,items:personalEditedItems(card)},window.FreaPersonalQuote.read(card),download);}
    catch(error){showMessage('adminGlobalMessage','報價單產生失敗，請稍後再試。','error');}
  }

  async function savePersonalRequest(card) {
    const id = card.dataset.personalId;
    const button = card.querySelector("[data-save-personal]");
    if(button.disabled)return;
    let saveMessage=card.querySelector(".personal-save-message");
    if(!saveMessage){saveMessage=document.createElement("p");saveMessage.className="personal-save-message";saveMessage.setAttribute("role","alert");saveMessage.tabIndex=-1;saveMessage.style.cssText="grid-column:1/-1;margin:5px 0 0;font-size:13px;color:#a33f35;white-space:normal";card.querySelector(".personal-order-controls").append(saveMessage);}
    saveMessage.textContent="";
    if(!window.FreaPersonalQuote.validate(card,true)) return;
    const calc=window.FreaPersonalQuote.read(card);
    if(!calc.japan && calc.subtotal+calc.domestic>calc.sourceDeduction && calc.rate<=0){
      saveMessage.textContent="請輸入大於 0 的日圓計價匯率，或等候台銀牌告載入。";
      card.querySelector("[data-quote-rate]").focus();
      return;
    }
    recalculatePersonalQuote(card);
    const unitPrices = [...card.querySelectorAll("[data-quote-unit]")].map(input => Math.max(0, Math.round(Number(input.value) || 0)));
    const japan = card.dataset.serviceDirection === 'tw_to_jp';
    const quoteDetails = {
      ...(personalRequests.find(item=>String(item.id)===String(id))?.quote_details || {}),
      unit_prices: unitPrices,
      deduction_label: card.querySelector('[data-quote-deduction-label]').value.trim(),
      deduction_currency: card.querySelector('[data-quote-deduction-currency]').value,
      deduction_amount: Math.round(quoteNumber(card,'[data-quote-deduction]')),
      unit_currencies: window.FreaPersonalQuote.read(card).unitCurrencies,
      exchange_rate: quoteNumber(card, "[data-quote-rate]"),
      [japan ? 'domestic_shipping_twd' : 'domestic_shipping_jpy']: Math.round(quoteNumber(card, "[data-quote-domestic]")),
      [japan ? 'duties_and_fees_jpy' : 'duties_and_fees_twd']: Math.round(quoteNumber(card, "[data-quote-fees]")),
      [japan ? 'international_shipping_jpy' : 'international_shipping_twd']: Math.round(quoteNumber(card, "[data-quote-international]")),
      [japan ? 'japan_shipping_jpy' : 'taiwan_shipping_twd']: Math.round(quoteNumber(card, "[data-quote-taiwan]")),
      [japan ? 'other_fees_jpy' : 'other_fees_twd']: Math.round(quoteNumber(card, "[data-quote-other]"))
    };
    const updates = {
      status: card.querySelector("[data-personal-status]").value,
      items: personalEditedItems(card),
      item_original_indices: [...card.querySelectorAll('[data-item-index]')].map(row=>Number.isInteger(Number(row.dataset.itemIndex))&&Number(row.dataset.itemIndex)>=0?Number(row.dataset.itemIndex):null),
      quote_amount: Number(card.dataset.quoteTotal),
      quote_details: quoteDetails,
      admin_note: card.querySelector("[data-personal-note]").value.trim(),
      updated_at: new Date().toISOString()
    };
    button.disabled = true;
    button.textContent = "儲存中…";
    const controller = new AbortController();
    let timer;
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("儲存逾時，請確認網路後重試；若仍失敗，請重新登入。"));
        }, 20000);
      });
      const { data, error } = await Promise.race([
        Promise.resolve(client.rpc("admin_save_personal_request",{
          p_id:id,p_expected_updated_at:card.dataset.expectedUpdatedAt||personalRequests.find(x=>String(x.id)===String(id))?.updated_at,
          p_changes:updates
        }).abortSignal(controller.signal)),
        timeout
      ]);
      if (error) {if(error.code==="40001"||error.code==="PT409"){card.querySelector("[data-personal-note]").focus();throw new Error("這筆代購單已被其他視窗更新，尚未覆蓋資料；目前輸入已保留，請先複製需要保留的內容，再重新整理核對。");}throw error;}
      if (!data) throw new Error("未收到儲存結果，請重新整理確認。");
      const request = personalRequests.find(item => String(item.id) === String(id));
      if (request) Object.assign(request, data);
      // Reload purchase snapshots, bindings and allocations synchronized by the save transaction.
      const refreshed = await loadData({deferStatus:true});
      showMessage("adminGlobalMessage", "代購需求 " + (request?.request_number || id) + (refreshed ? " 已更新，進貨對應資料已重新載入。" : " 已儲存；相關進貨資料讀取失敗，請按重新整理。"), refreshed ? "success" : "error");
      if (!refreshed) renderPersonalRequests();
    } catch (error) {
      button.textContent = "儲存失敗，重試";
      saveMessage.textContent=error.message||"儲存失敗，輸入內容已保留。";saveMessage.focus({preventScroll:true});saveMessage.scrollIntoView({block:"nearest"});
      showMessage("adminGlobalMessage", error.message || "代購需求更新失敗，請稍後重試。", "error");
    } finally {
      clearTimeout(timer);
      button.disabled = false;
      if (button.textContent === "儲存中…") button.textContent = "變更儲存";
    }
  }

  function overviewRecords() {
    return [...orders.map(o=>({...o,sourceType:"order",kind:"一般訂單",number:o.order_number,amount:o.total_amount,statusText:statusLabels[o.status]||o.status})),
      ...personalRequests.map(o=>({...o,sourceType:"personal",kind:"自選代購",number:o.request_number,amount:o.quote_amount,currency:o.quote_currency||(o.service_direction==="tw_to_jp"?"JPY":"TWD"),statusText:o.status==="purchased"&&o.service_direction==="tw_to_jp"?"台灣已下單":personalStatusLabels[o.status]||o.status}))]
      .map(o=>({...o,name:profiles.find(p=>p.id===o.user_id)?.full_name||o.customer_name||o.recipient_name||"未填姓名"}))
      .sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
  }
  function overviewDay(value) {
    const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(value));
    const get=t=>parts.find(p=>p.type===t).value;
    return get("year")+"-"+get("month")+"-"+get("day");
  }
  function overviewFiltered() {
    const start=byId("overviewStart").value,end=byId("overviewEnd").value;
    if(start&&end&&start>end)return null;
    return overviewRecords().filter(o=>{const day=overviewDay(o.created_at);return (!start||day>=start)&&(!end||day<=end);});
  }
  function renderOverviewPreview() {
    const rows=overviewFiltered(),target=byId("overviewPreview");
    byId("overviewDownload").disabled=!rows?.length;
    if(!rows){target.innerHTML='<p role="alert">起日不可晚於迄日。</p>';return;}
    const totals=window.FreaOverview.revenueTotals({orders:rows.filter(o=>o.sourceType==="order"),personalRequests:rows.filter(o=>o.sourceType==="personal")});
    const summary='<div class="overview-filter-summary"><span>共 '+rows.length+' 筆（依台灣時間，包含起訖日）</span><span class="overview-filter-revenue" title="依已成立訂單金額計算，非實際收款；待付款、詢問、僅報價及取消不列入業績。">期間業績總額：日幣 <strong>'+escapeHtml(formatMoney(totals.revenue.JPY,"JPY"))+'</strong>／台幣 <strong>'+escapeHtml(formatMoney(totals.revenue.TWD,"TWD"))+'</strong></span></div>'+(totals.revenueSkipped?'<p role="status">另有 '+totals.revenueSkipped+' 筆已成立訂單缺少有效金額或幣別，尚未計入業績。</p>':"");
    target.innerHTML=summary+'<div style="overflow-x:auto"><table style="width:100%;text-align:left"><thead><tr><th>日期</th><th>類型</th><th>訂單編號</th><th>姓名</th><th>狀態／付款方式</th><th>金額</th></tr></thead><tbody>'+
      rows.map(o=>'<tr><td>'+escapeHtml(overviewDay(o.created_at))+'</td><td>'+escapeHtml(o.kind)+'</td><td>'+escapeHtml(o.number)+'</td><td>'+escapeHtml(o.name)+'</td><td>'+window.FreaOrderView.payment(o,o.statusText).summary+'</td><td>'+escapeHtml(o.amount==null?"尚未報價":formatMoney(o.amount,o.currency))+'</td></tr>').join("")+'</tbody></table></div>';
  }
  function downloadOverview() {
    const rows=overviewFiltered();if(!rows?.length)return;
    const cell=v=>{let t=String(v??"");if(/^[=+@\-\t\r\n]/.test(t))t="'"+t;return '"'+t.replaceAll('"','""')+'"';};
    const data=[["日期（台灣時間）","類型","訂單編號","姓名","狀態","幣別","金額"],...rows.map(o=>[overviewDay(o.created_at),o.kind,o.number,o.name,o.statusText,o.currency,o.amount==null?"尚未報價":o.amount])];
    const blob=new Blob(["\uFEFF"+data.map(r=>r.map(cell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="訂單紀錄_"+(byId("overviewStart").value||"全部")+"_"+(byId("overviewEnd").value||"全部")+".csv";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function renderOverviewStats(){window.FreaOverview.render({orders,personalRequests,members:profiles.length});}
  byId("overviewStart").addEventListener("change",renderOverviewPreview);
  byId("overviewEnd").addEventListener("change",renderOverviewPreview);
  byId("overviewPreviewButton").addEventListener("click",renderOverviewPreview);
  byId("overviewDownload").addEventListener("click",downloadOverview);
  byId("overviewClear").addEventListener("click",()=>{byId("overviewStart").value="";byId("overviewEnd").value="";renderOverviewPreview();});

  function memberReview(account,application){
    if(account.member_type==="FB01"){
      const bindings=fbMemberBindings.filter(b=>b.user_id===account.user_id);
      const active=bindings.find(b=>b.status==="verified"||b.status==="pending");
      return active?.status==="verified"?"approved":active?.status==="pending"?"submitted":bindings.some(b=>b.status==="revoked")?"rejected":"draft";
    }
    return application.status||account.review_status;
  }
  function filteredMembers() {
    const term=byId("memberSearch").value.trim().toLowerCase(),status=byId("memberStatusFilter").value,type=byId("memberTypeFilter")?.value||"";
    return profiles.filter(p=>{
      const a=memberAccounts.find(x=>x.user_id===p.id)||{},app=membershipApplications.find(x=>x.user_id===p.id)||{};
      const review=memberReview(a,app);
      return [p.full_name,p.email,p.phone,p.referrer,a.member_number].some(v=>String(v||"").toLowerCase().includes(term))&&(!type||a.member_type===type)&&(!status||(status==="pending"?["draft","submitted","under_review","changes_requested"].includes(review):review===status));
    }).sort((p,q)=>{const a=memberAccounts.find(x=>x.user_id===p.id)||{},b=memberAccounts.find(x=>x.user_id===q.id)||{};return (a.member_type||"Z").localeCompare(b.member_type||"Z")||(a.member_number||"").localeCompare(b.member_number||"",undefined,{numeric:true});});
  }
  function downloadMembers(){
    const labels={not_required:"不需審核",draft:"資料未完成",submitted:"待審核",under_review:"審核中",approved:"已通過",changes_requested:"待補件",rejected:"未通過"};
    const rows=[["會員編號","會員類別","姓名","Email","手機","推薦人","審核狀態","收件人","收件人手機","郵遞區號","地址","EZ WAY 姓名","EZ WAY 手機","註冊時間"],...filteredMembers().map(p=>{
      const a=memberAccounts.find(x=>x.user_id===p.id)||{},app=membershipApplications.find(x=>x.user_id===p.id)||{},d=addresses.find(x=>x.user_id===p.id)||{},z=ezwayProfiles.find(x=>x.user_id===p.id)||{};
      return [a.member_number,a.member_type,p.full_name,p.email,p.phone,p.referrer,labels[memberReview(a,app)]||"",d.recipient_name,d.recipient_phone,d.postal_code,d.address,z.real_name,z.mobile,formatDate(p.created_at)];
    })];
    const cell=v=>{let t=String(v??"");if(/^[=+@\-\t\r\n]/.test(t))t="'"+t;return '"'+t.replaceAll('"','""')+'"';};
    const url=URL.createObjectURL(new Blob(["\uFEFF"+rows.map(r=>r.map(cell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download="會員資料.csv";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  byId("memberDownload").addEventListener("click",downloadMembers);
  byId("memberStatusFilter").addEventListener("change",renderMembers);
  byId("memberTypeFilter")?.addEventListener("change",renderMembers);
  function renderMembers() {
    const filtered=filteredMembers();
    byId("memberCount").textContent = "共 " + filtered.length + " 位";
    const target = byId("memberRows");
    if (!filtered.length) {
      target.innerHTML = '<tr><td colspan="6"><div class="admin-empty">目前沒有符合的會員資料。</div></td></tr>';
      return;
    }
    target.innerHTML = filtered.map(profile => {
      const account = memberAccounts.find(item => item.user_id === profile.id) || {};
      const address = addresses.find(item => item.user_id === profile.id) || {};
      const ezway = ezwayProfiles.find(item => item.user_id === profile.id) || {};
      const deliveryDetail = '<details class="member-delivery-detail"><summary>收件與 EZ WAY 資訊</summary><small>收件人：' +
        escapeHtml(address.recipient_name || "尚未填寫") + '</small><small>收件人手機：' +
        escapeHtml(address.recipient_phone || "尚未填寫") + '</small><small>郵遞區號：' +
        escapeHtml(address.postal_code || "尚未填寫") + '</small><small>收件地址：' +
        escapeHtml(address.address || "尚未填寫") + '</small><small>EZ WAY 實名認證姓名：' +
        escapeHtml(ezway.real_name || "尚未填寫") + '</small><small>EZ WAY 認證手機：' +
        escapeHtml(ezway.mobile || "尚未填寫") + '</small></details>';

      const application = membershipApplications.find(item => item.user_id === profile.id) || {};
      const typeLabels={A01:"fréa 內部專用",B01:"企業會員",C01:"團購主／部落客",D01:"一般會員",FB01:"FB社團+1會員"};
      const reviewLabels={not_required:"不需審核",draft:"資料未完成",submitted:"待審核",under_review:"審核中",approved:"已通過",changes_requested:"待補件",rejected:"未通過"};
      const applicationDetail=account.member_type==="B01"?[application.company_name,application.tax_id,application.representative_name].filter(Boolean).join("／"):account.member_type==="C01"?application.community_links:account.member_type==="FB01"?"Facebook 身分審核請至社團喊單管理 → 社團會員管理":"—";
      return "<tr><td><strong>" + escapeHtml(profile.full_name || "未填姓名") +
        "</strong><small>" + escapeHtml(profile.email || "—") + "</small>" + deliveryDetail + "</td><td><strong>"+escapeHtml(account.member_number||"—")+"</strong><small>"+escapeHtml(typeLabels[account.member_type]?account.member_type+"｜"+typeLabels[account.member_type]:"—")+"</small></td><td>" +
        escapeHtml(profile.phone || "—") + "<small>推薦人："+escapeHtml(profile.referrer || "—")+"</small></td><td><strong>"+escapeHtml(reviewLabels[memberReview(account,application)]||"—")+"</strong><small>"+escapeHtml(applicationDetail||"—")+"</small>"+(application.proof_path?'<button class="member-proof" type="button" data-proof-path="'+escapeHtml(application.proof_path)+'">查看證明</button>':"")+"</td><td><div class=\"member-admin-controls\"><select data-member-type=\""+escapeHtml(profile.id)+"\"><option value=\"A01\""+(account.member_type==="A01"?" selected":"")+">A01｜fréa 內部專用</option><option value=\"B01\""+(account.member_type==="B01"?" selected":"")+">B01｜企業會員</option><option value=\"C01\""+(account.member_type==="C01"?" selected":"")+">C01｜團購主／部落客</option><option value=\"D01\""+(account.member_type==="D01"?" selected":"")+">D01｜一般會員</option><option value=\"FB01\""+(account.member_type==="FB01"?" selected":"")+">FB01｜FB社團+1會員</option></select>"+(["B01","C01"].includes(account.member_type)?'<select data-review-status="'+escapeHtml(profile.id)+'"><option value="submitted">待審核</option><option value="under_review"'+(application.status==="under_review"?" selected":"")+'>審核中</option><option value="approved"'+(application.status==="approved"?" selected":"")+'>通過</option><option value="changes_requested"'+(application.status==="changes_requested"?" selected":"")+'>補件</option><option value="rejected"'+(application.status==="rejected"?" selected":"")+'>拒絕</option></select>':"")+'<button type="button" data-save-member="'+escapeHtml(profile.id)+'">儲存</button></div></td><td>' +
        escapeHtml(formatDate(profile.created_at)) + "</td></tr>";
    }).join("");
  }

  async function saveMemberClassification(userId){
    const account=memberAccounts.find(x=>x.user_id===userId); if(!account)return;
    const memberType=document.querySelector('[data-member-type="'+CSS.escape(userId)+'"]').value;
    if(memberType!==account.member_type&&(memberType==="FB01"||account.member_type==="FB01")){
      const select=document.querySelector('[data-member-type="'+CSS.escape(userId)+'"]');
      if(select)select.value=account.member_type;
      return showMessage("adminGlobalMessage","FB01 為社團註冊來源，請在社團會員管理核實 Facebook 身分；不可在此改變 FB01 類別或重新核發編號。","error");
    }
    if(memberType===account.member_type&&memberType==="FB01")return showMessage("adminGlobalMessage","FB01 會員類別已正確，請至社團會員管理審核 Facebook 身分。","success");
    const typeResult=await client.from("member_accounts").update({member_type:memberType,updated_at:new Date().toISOString()}).eq("user_id",userId);
    if(typeResult.error)return showMessage("adminGlobalMessage",typeResult.error.message,"error");
    let application=membershipApplications.find(x=>x.user_id===userId);
    if(["B01","C01"].includes(memberType)&&!application){
      const createResult=await client.from("membership_applications").insert({user_id:userId,requested_type:memberType,status:"draft"});
      if(createResult.error)return showMessage("adminGlobalMessage",createResult.error.message,"error");
      application={user_id:userId,requested_type:memberType,status:"draft"};
    }else if(["B01","C01"].includes(memberType)&&account.member_type!==memberType){
      const resetResult=await client.from("membership_applications").update({requested_type:memberType,status:"draft",reviewed_at:null,reviewed_by:null,updated_at:new Date().toISOString()}).eq("user_id",userId);
      if(resetResult.error)return showMessage("adminGlobalMessage",resetResult.error.message,"error");
    }
    const review=document.querySelector('[data-review-status="'+CSS.escape(userId)+'"]');
    if(review&&application){
      const status=review.value; const result=await client.from("membership_applications").update({status,reviewed_at:new Date().toISOString(),reviewed_by:(await client.auth.getUser()).data.user.id,updated_at:new Date().toISOString()}).eq("user_id",userId);
      if(result.error)return showMessage("adminGlobalMessage",result.error.message,"error");
    }
    await loadData();
  }

  function statusOptions(selected) {
    return Object.entries(statusLabels).map(([value, label]) =>
      '<option value="' + value + '"' + (value === selected ? " selected" : "") + ">" + label + "</option>"
    ).join("");
  }

  function renderOrders() {
    renderOverviewStats();
    const term = byId("orderSearch").value.trim().toLowerCase();
    const status = byId("orderStatusFilter").value;
    const filtered = orders.filter(order => {
      const member = profiles.find(profile => profile.id === order.user_id);
      const searchable = [order.order_number, order.payuni_group_ref, order.payuni_group_trade_no, order.payuni_trade_no, order.recipient_name, order.recipient_phone, member?.full_name, member?.email].join(" ").toLowerCase();
      return (!term || searchable.includes(term)) && (!status || order.status === status);
    });
    byId("orderCount").textContent = "共 " + filtered.length + " 筆";
    const target = byId("orderCards");
    if (!filtered.length) {
      target.innerHTML = '<div class="admin-empty">目前沒有符合的訂單。</div>';
      return;
    }
    target.innerHTML = window.FreaOrderView.render(filtered,{profiles,purchaseOrders,relations:window.FreaPurchaseRelations,inventory:window.FreaInventory?.editorData(),masters:masterProducts,money:formatMoney,day:overviewDay,labels:statusLabels,statusOptions});

  }

  async function deleteOrder(card) {
    const order = orders.find(item => String(item.id) === card.dataset.orderId);
    if (!order || !window.confirm("確定刪除訂單 " + order.order_number + "？訂單與商品明細將永久刪除，無法復原。")) return;
    const button = card.querySelector("[data-delete-order]");
    button.disabled = true;
    button.textContent = "刪除中…";
    const controller = new AbortController();
    let timer;
    try {
      const {data, error} = await Promise.race([
        Promise.resolve(client.from("orders").delete().eq("id", order.id).select("id").abortSignal(controller.signal).single()),
        new Promise((_, reject) => {timer = setTimeout(() => {controller.abort();reject(new Error("刪除確認逾時，請重新整理確認訂單是否仍存在。"));},20000);})
      ]);
      if (error || !data) throw error || new Error("未能確認訂單已刪除，請重新整理後再試。");
      orders = orders.filter(item => String(item.id) !== String(order.id));
      renderAll();
      showMessage("adminGlobalMessage", "訂單 " + order.order_number + " 已刪除。", "success");
    } catch (error) {
      showMessage("adminGlobalMessage", error.message || "刪除失敗，請稍後再試。", "error");
    } finally {clearTimeout(timer);button.disabled = false;button.textContent = "刪除訂單";}
  }

  async function viewPaymentProof(card, button) {
    const order = orders.find(item => String(item.id) === String(card.dataset.orderId));
    if (!order?.payment_proof_path) return;
    const viewer = window.open("", "_blank");
    if (!viewer) return showMessage("adminGlobalMessage", "請允許開啟新分頁後，再查看匯款證明。", "error");
    viewer.opener = null;
    button.disabled = true;
    try {
      const { data, error } = await client.storage.from("payment-proofs").createSignedUrl(order.payment_proof_path, 120);
      if (error || !data?.signedUrl) throw error || new Error("無法取得檔案連結。");
      viewer.location.replace(data.signedUrl);
    } catch (error) {
      viewer.close();
      showMessage("adminGlobalMessage", "無法開啟匯款證明，請重新登入或稍後再試。", "error");
    } finally { button.disabled = false; }
  }

  function orderDateChange(order, day) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < '2000-01-01' || day > '2099-12-31') throw new Error('請輸入有效的下單日期（2000 至 2099 年）。');
    const check = new Date(day + 'T00:00:00Z');
    if (!Number.isFinite(check.getTime()) || check.toISOString().slice(0,10) !== day) throw new Error('下單日期不存在，請重新選擇。');
    if (day === overviewDay(order.created_at)) return {};
    if (!/^FR\d{8}-[A-Za-z0-9]+$/.test(order.order_number)) throw new Error('此訂單編號格式無法自動修改，請先確認編號。');
    const taipei = new Date(new Date(order.created_at).getTime() + 8*60*60*1000);
    const created_at = new Date(day + 'T' + taipei.toISOString().slice(11,23) + '+08:00').toISOString();
    return {created_at, order_number: order.order_number.replace(/^FR\d{8}/, 'FR'+day.replaceAll('-',''))};
  }

  async function saveOrder(card) {
    const id = card.dataset.orderId;
    const button = card.querySelector("[data-save-order]");
    if (button.disabled) return;
    const currentOrder = orders.find(item => String(item.id) === String(id));
    let dateChange;
    try { if (!currentOrder) throw new Error("找不到此訂單，請重新整理。"); dateChange = orderDateChange(currentOrder, card.querySelector("[data-order-date]").value); }
    catch(error) { showMessage("adminGlobalMessage",error.message,"error");return; }
    const status = card.querySelector("[data-order-status]").value;
    const trackingNumber = card.querySelector("[data-tracking-number]").value.trim();
    const note = card.querySelector("[data-order-note]").value.trim();
    if (status === "shipped" && !trackingNumber) {
      showMessage("adminGlobalMessage", "訂單狀態為「已出貨」時，請輸入出貨單號。", "error");
      card.querySelector("[data-tracking-number]").focus();
      return;
    }
    const recipient = {
      recipient_name: card.querySelector("[data-recipient-name]").value.trim(),
      recipient_phone: card.querySelector("[data-recipient-phone]").value.trim(),
      postal_code: card.querySelector("[data-recipient-postal]").value.trim(),
      shipping_address: card.querySelector("[data-recipient-address]").value.trim()
    };
    for (const input of card.querySelectorAll(".order-recipient-editor input,.order-recipient-editor textarea")) {
      if (!input.value.trim() && input.required) { input.focus();showMessage("adminGlobalMessage","請填寫收件人姓名、電話及完整地址。","error");return; }
      if (!input.reportValidity()) return;
    }
    const quantityInputs=[...card.querySelectorAll('[data-order-quantity]')];
    for(const input of quantityInputs){if(!input.reportValidity())return;}
    for(const input of card.querySelectorAll('[data-order-item-name],[data-order-item-price]')){if(!input.reportValidity())return;}
    const quantities=quantityInputs.map(input=>{const row=input.closest('[data-order-edit-line]');return {id:input.dataset.itemId||null,quantity:Number(input.value),item_type:row.querySelector('[data-order-item-type]').value,product_name:row.querySelector('[data-order-item-name]').value.trim(),specification:row.querySelector('[data-order-item-spec]').value.trim(),unit_price:Number(row.querySelector('[data-order-item-price]').value)};});
    button.disabled = true;
    button.textContent = "儲存中…";
    try {
    const { data, error } = await client.rpc("admin_save_order", {
      p_id:id,p_expected_updated_at:currentOrder.updated_at,
      p_changes:{status,tracking_number:trackingNumber,admin_note:note,...recipient,...dateChange},
      p_items:quantities
    });
    button.disabled = false;
    button.textContent = error ? "儲存失敗" : "已儲存";
    if (error || !data) {
      showMessage("adminGlobalMessage", error?.code === "23505" ? "修改後的訂單編號已存在，請選擇其他日期。" : error?.code === "PGRST116" ? "訂單已被更新，請重新整理後再修改。" : error?.message || "訂單更新失敗。", "error");
      return;
    }
    const order = orders.find(item => String(item.id) === String(id));
    const previousNumber = order?.order_number;
    if (order) Object.assign(order, data);
    orders.sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)||Number(b.id)-Number(a.id));
    if (dateChange.order_number && byId("orderSearch").value.trim() === previousNumber) byId("orderSearch").value = dateChange.order_number;
    showMessage("adminGlobalMessage", "訂單 " + (order?.order_number || id) + " 已更新。", "success");
    renderAll();
    } catch (error) {showMessage("adminGlobalMessage",error.message || "訂單更新失敗，請稍後再試。","error");}
    finally {button.disabled=false;button.textContent="儲存變更";}
  }

  function switchView(view,guarded=false) {
    const current=document.querySelector("[data-admin-panel]:not([hidden])")?.dataset.adminPanel;
    if(current!==view&&!guarded&&window.FreaUnsaved&&!window.FreaUnsaved.confirm("切換頁面"))return false;
    if(view === "nora"){const frame=byId("adminNoraFrame");if(!frame.getAttribute("src"))frame.src="admin-nora.html?embedded=1&v=four-fixes-20261128-1";}
    if(view === "social"){const frame=byId("adminSocialFrame");if(!frame.getAttribute("src"))frame.src="admin-social.html?embedded=1&v=four-fixes-20261128-1";}
    if(view === "fbGroup"){const frame=byId("adminFbGroupFrame");if(!frame.getAttribute("src"))frame.src="admin-fb-group.html?embedded=1&v=layout-20261206";}
    if (view === "costs" || view === "personal") refreshBankRate();
    document.querySelectorAll("[data-admin-panel]").forEach(panel => {
      panel.hidden = panel.dataset.adminPanel !== view;
    });
    document.querySelectorAll("[data-admin-view]").forEach(button => {
      button.classList.toggle("is-active", button.dataset.adminView === view);
    });
    byId("adminPageTitle").textContent = (view === "nora" ? "fréa小芙 行銷工作室" : view === "social" ? "社群貼文管理" : titles[view]) || "後台管理";
  }

  loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = loginForm.querySelector("button");
    const data = new FormData(loginForm);
    button.disabled = true;
    showMessage("adminLoginMessage", "正在驗證管理員身分…");
    const result = await client.auth.signInWithPassword({
      email: String(data.get("email") || "").trim(),
      password: String(data.get("password") || "")
    });
    button.disabled = false;
    if (result.error) {
      showMessage("adminLoginMessage", "Email 或密碼不正確。", "error");
      return;
    }
    if (!isAdmin(result.data.user)) {
      await client.auth.signOut();
      showMessage("adminLoginMessage", "此帳戶沒有後台管理權限。", "error");
      return;
    }
    showMessage("adminLoginMessage", "");
    await verifyAdmin();
    await loadData();
  });

  document.querySelectorAll("[data-admin-view]").forEach(button => {
    button.addEventListener("click", () => switchView(button.dataset.adminView,true));
  });
  byId("adminRefresh").addEventListener("click", async()=>{
    const b=byId("adminRefresh");if(b.disabled)return;b.disabled=true;
    try{
      const active=document.querySelector("[data-admin-panel]:not([hidden])")?.dataset.adminPanel;
      if(!await loadData({deferStatus:true}))return;
      const merch=await window.FreaMerchandising?.refreshActive();if(merch===false)throw Error("分類／活動設定重讀失敗，請重試。");
      const id=active==="social"?"adminSocialFrame":active==="nora"?"adminNoraFrame":active==="fbGroup"?"adminFbGroupFrame":null;
      if(id){const frame=byId(id);if(!frame?.contentWindow?.FreaAdminFrame)throw Error("工作室尚未準備好，請稍後重新整理。");await frame.contentWindow.FreaAdminFrame.refresh();}
      showMessage("adminGlobalMessage","資料更新時間："+new Date().toLocaleTimeString("zh-TW",{timeZone:"Asia/Tokyo"}),"success");
    }catch(e){showMessage("adminGlobalMessage","重新整理未完成："+(e.message||"請稍後重試")+"；未更新成功時間。","error");}
    finally{b.disabled=false;}
  });
  byId("memberSearch").addEventListener("input", renderMembers);
  byId("memberRows").addEventListener("click", async event => {
    const save = event.target.closest("[data-save-member]");
    if (save) return saveMemberClassification(save.dataset.saveMember);
    const proof = event.target.closest("[data-proof-path]");
    if (proof) {
      const result = await client.storage.from("membership-documents").createSignedUrl(proof.dataset.proofPath, 120);
      if (result.error) return showMessage("adminGlobalMessage", result.error.message || "無法開啟證明文件。", "error");
      window.open(result.data.signedUrl, "_blank", "noopener");
    }
  });
  byId("orderSearch").addEventListener("input", renderOrders);
  byId("orderStatusFilter").addEventListener("change", renderOrders);
  byId("personalSearch").addEventListener("input", renderPersonalRequests);
  byId("personalStatusFilter").addEventListener("change", renderPersonalRequests);
  byId("productListSort").addEventListener("change",renderProducts);
  byId("productSearch").addEventListener("input", renderProducts);
  document.addEventListener("frea-merchandising-saved",loadData);
  byId("productCategoryFilter").addEventListener("change", renderProducts);
  byId("productStatusFilter").addEventListener("change", renderProducts);
  byId("productCreate").addEventListener("click", () => openProductFromMaster(byId("productCandidate").value));
  byId("productCancel").addEventListener("click", () => { byId("productForm").hidden = true; });
  byId("productVariantAdd").addEventListener("click", addProductVariant);
  byId("productForm").addEventListener("submit", saveProduct);
  byId("productImage").addEventListener("change", event => {
    const file = event.target.files[0];
    if (!file) return setProductPreview(byId("productExistingImage").value);
    setProductPreview(URL.createObjectURL(file));
  });
  byId("productRows").addEventListener("click", event => {
    const item = event.target.closest("[data-product-id]");
    if (!item) return;
    const id = item.dataset.productId;
    if (event.target.closest("[data-edit-product]")) openProductForm(products.find(product => product.id === id));
    if (event.target.closest("[data-toggle-product]")) toggleProduct(id);
    if (event.target.closest("[data-delete-product]")) deleteProduct(id);
  });
  byId("masterSearch").addEventListener("input",renderMasterProducts);
  byId("masterCreate").addEventListener("click",()=>openMasterForm());
  byId("masterCancel").addEventListener("click",()=>{byId("masterForm").hidden=true;});
  byId("masterForm").addEventListener("submit",saveMaster);
  byId("masterImage").addEventListener("change",event=>{const file=event.target.files[0];setMasterPreview(file?URL.createObjectURL(file):byId("masterExistingImage").value);});
  byId("masterRows").addEventListener("click",event=>{const row=event.target.closest("[data-master-id]");if(!row)return;if(event.target.closest("[data-edit-master]"))openMasterForm(masterProducts.find(x=>x.id===row.dataset.masterId));if(event.target.closest("[data-delete-master]"))deleteMaster(row.dataset.masterId);});
  byId("costForm").addEventListener("input",calcCost);
  byId("costForm").addEventListener("submit",saveCost);
  ["costMsrp","costWholesaleRate"].forEach(id=>byId(id).addEventListener("input",()=>{byId("costPurchase").value=Math.round(costNumber("costMsrp")*costNumber("costWholesaleRate")/100);calcCost();}));
  byId("costProduct").addEventListener("change",()=>{const item=masterProducts.find(x=>x.id===byId("costProduct").value);if(item){byId("costMsrp").value=item.reference_price_jpy||0;byId("costWeight").value=item.weight_g||0;byId("costPurchase").value=Math.round(costNumber("costMsrp")*costNumber("costWholesaleRate")/100);calcCost();}});
  byId("costCancelEdit").addEventListener("click",()=>{resetCostForm();returnCostList()});
  byId('costReturnList').addEventListener('click',()=>{resetCostForm();returnCostList();});
  byId('costNew').addEventListener('click',()=>{costReturnId=null;costReturnY=window.scrollY;resetCostForm();window.FreaCostLayout.show();});
  byId('costProductFilter').addEventListener('change',renderCostRows);
  byId('costSearch').addEventListener('input',renderCostRows);
  byId('costSearchClear').addEventListener('click',()=>{byId('costSearch').value='';byId('costProductFilter').value='';renderCostRows();byId('costSearch').focus()});
  byId("costRows").addEventListener("click",event=>{const row=event.target.closest("[data-cost-id]");if(!row)return;const detail=event.target.closest("[data-detail-cost]");if(detail)return window.FreaCostLayout.toggle(row,detail);if(event.target.closest("[data-edit-cost]"))editCost(row.dataset.costId);if(event.target.closest("[data-select-cost]"))selectCost(row.dataset.costId);if(event.target.closest("[data-delete-cost]"))deleteCost(row.dataset.costId);});
  byId("exportScenariosExcel").addEventListener("click",exportCosts);
  byId("supplierForm").addEventListener("submit",saveSupplier);
  byId("purchaseForm").addEventListener("submit",savePurchase);
  byId("orderCards").addEventListener("click", event => {
    const copyTrade=event.target.closest("[data-copy-trade]");
    if(copyTrade){
      navigator.clipboard?.writeText(copyTrade.dataset.copyTrade).then(()=>{
        copyTrade.textContent="已複製";
        setTimeout(()=>copyTrade.textContent="複製交易編號",1600);
      }).catch(()=>showMessage("adminGlobalMessage","請手動複製交易編號","error"));
      return;
    }
    const detail=event.target.closest("[data-order-detail]"),edit=event.target.closest("[data-order-edit]"),cancel=event.target.closest("[data-order-cancel]");
    if(detail||edit)return window.FreaOrderView.toggle((detail||edit).closest(".admin-order"),detail?"detail":"edit");
    if(cancel)return window.FreaOrderView.cancel(cancel.closest(".admin-order"));
    const add=event.target.closest("[data-add-order-line]"),remove=event.target.closest("[data-remove-order-line]");
    if(add){add.closest(".admin-order").querySelector(".order-edit-items tbody").insertAdjacentHTML("beforeend",window.FreaOrderView.editRow({},true));return;}
    if(remove){remove.closest("[data-new-order-line]").remove();return;}
    const deletion = event.target.closest("[data-delete-order]");
    if (deletion) return deleteOrder(deletion.closest(".admin-order"));
    const proof = event.target.closest("[data-view-payment-proof]");
    if (proof) return viewPaymentProof(proof.closest(".admin-order"), proof);
    const button = event.target.closest("[data-save-order]");
    if (button) saveOrder(button.closest(".admin-order"));
  });
  byId("orderCards").addEventListener("change", event => {
    if(event.target.matches("[data-order-item-type]")){window.FreaOrderView.syncLine(event.target.closest("[data-order-edit-line]"));return;}
    if (!event.target.matches("[data-order-status]")) return;
    const card = event.target.closest(".admin-order");
    const trackingWrap = card.querySelector("[data-tracking-wrap]");
    trackingWrap.hidden = event.target.value !== "shipped";
    card.querySelector("[data-tracking-number]").required = event.target.value === "shipped";
  });
  byId("personalCards").addEventListener("click", event => {
    const card=event.target.closest('[data-personal-id]');
    if(!card)return;
    const verifyATM=event.target.closest('[data-verify-unpaid]');
    if(verifyATM){
      const r=personalRequests.find(x=>String(x.id)===card.dataset.personalId);
      if(!r||r.status!=="purchased"||r.payuni_group_ref||r.payuni_paid_at)return;
      const enable=!r.atm_unpaid_verified;
      if(!window.confirm(r.request_number+" ｜ "+formatMoney(r.quote_amount,"TWD")+"\n"+(enable?"已核對銀行、匯款及其他收款紀錄，確認尚未收款並開放 PAYUNi 付款？":"停止開放這筆訂單付款？")))return;
      verifyATM.disabled=true;
      client.from("personal_shopping_requests").update({atm_unpaid_verified:enable}).eq("id",r.id).eq("status","purchased")
        .eq("updated_at",r.updated_at).is("payuni_group_ref",null).select("id").single()
        .then(async({data,error})=>{if(error||!data){verifyATM.disabled=false;window.alert("訂單已變動或更新失敗，請重新整理後核對。");return;}await loadData();});
      return;
    }
    const copyPS=event.target.closest("[data-copy-trade]");
    if(copyPS){navigator.clipboard.writeText(copyPS.dataset.copyTrade).then(()=>copyPS.textContent="已複製").catch(()=>window.alert("請手動複製交易編號"));return;}
    if(event.target.closest('[data-personal-detail]'))return window.FreaPersonalView.toggle(card,false);
    if(event.target.closest('[data-personal-edit]'))return window.FreaPersonalView.toggle(card,true);
    if(event.target.closest('[data-personal-cancel]')){window.FreaPersonalView.cancel(card);recalculatePersonalQuote(card);renderBankRate();return;}
    if(event.target.closest('[data-remove-personal-item]')) {
      const row=event.target.closest('[data-item-index]');
      const rows=[...card.querySelectorAll('[data-item-index]')];
      if(rows.length<=1){window.alert('代購單至少保留一項商品；如需刪除整張訂單，請使用「刪除訂單」。');return;}
      const index=Number(row.dataset.itemIndex),request=personalRequests.find(r=>String(r.id)===card.dataset.personalId);
      if(index>=0){
        const data=window.FreaInventory?.editorData(),relations=window.FreaPurchaseRelations;
        if(!data?.bindings||!relations?.ready()){window.alert('進貨及庫存對應尚未載入，請稍後再試。');return;}
        const affected=new Set(rows.slice(rows.indexOf(row)).map(r=>Number(r.dataset.itemIndex)).filter(n=>n>=0));
        const binding=data.bindings.some(b=>b.source_type==='personal'&&[...affected].some(n=>b.source_key===request.id+':'+n));
        const allocation=purchaseOrders.some(p=>relations.summary(p).lines.some(l=>l.links.some(a=>a.destination.type==='personal'&&String(a.destination.parentId)===String(request.id)&&affected.has(Number(a.destination.index)))));
        if(binding||allocation){window.alert('此商品或後續商品已有進貨／庫存對應，刪除會改變商品順序。請先解除受影響商品的對應，再刪除並重新對應。');return;}
      }
      if(!window.confirm('將「'+(row.querySelector('[data-item-name]').value.trim()||'此商品')+'」從代購單移除？按「儲存變更」後才會生效。'))return;
      const focusRow=rows[rows.indexOf(row)+1]||rows[rows.indexOf(row)-1];
      row.remove();recalculatePersonalQuote(card);focusRow?.querySelector('[data-item-name]')?.focus();return;
    }
    if(event.target.closest('[data-add-personal-item]')) {
      card.querySelector('.personal-quote-table').insertAdjacentHTML('beforeend',personalItemRow({},-1,'',card.dataset.serviceDirection==='tw_to_jp'?'TWD':'JPY'));
      card.querySelector('[data-item-index]:last-child [data-item-name]').focus();
      recalculatePersonalQuote(card);return;
    }
    if(event.target.closest('[data-delete-personal]'))return deletePersonalRequest(card);
    if(event.target.closest('[data-preview-personal]'))return previewPersonalQuote(card,false);
    if(event.target.closest('[data-download-personal]'))return previewPersonalQuote(card,true);
    const button = event.target.closest("[data-save-personal]");
    if (button) savePersonalRequest(button.closest(".admin-order"));
  });
  byId("personalCards").addEventListener("input", event => {
    if(event.target.matches("[data-quote-rate]")){
      event.target.dataset.manual="true";
      const hint=event.target.closest("[data-personal-id]")?.querySelector("[data-spot-hint]");
      if(hint)hint.textContent="手動設定";
    }
    if (!event.target.matches("[data-item-quantity],[data-quote-deduction],[data-quote-deduction-currency],[data-quote-currency],[data-quote-unit],[data-quote-rate],[data-quote-domestic],[data-quote-fees],[data-quote-international],[data-quote-taiwan],[data-quote-other]")) return;
    recalculatePersonalQuote(event.target.closest(".admin-order"));
  });
  byId("adminLogout").addEventListener("click", async () => {
    await client.auth.signOut();
    location.reload();
  });

  window.FreaProcurement?.init({client,getMasters:()=>masterProducts,getProducts:()=>products});
  verifyAdmin().then(ok => {
    if (ok) loadData();
  });
})();





