(() => {
  const DB_NAME = "bartika-offline-pos";
  const DB_VERSION = 2;
  const $ = (id) => document.getElementById(id);
  const core = window.BartikaOffline;
  { const st=document.createElement("style"); st.textContent="@media print{"+core.RECEIPT_CSS+"}"; document.head.appendChild(st); }

  // Public configuration (site URL, Supabase URL and the public anon key). The copy of this page
  // that ships inside the Windows and Android apps carries its own offline-config.js, so it can
  // prime the catalog and send sales straight to the database while the website is down.
  const CFG = Object.assign({ supabaseUrl: "", supabaseAnonKey: "", siteBaseUrl: "" }, window.BARTIKA_OFFLINE_CONFIG || {});
  const isHostedPage = location.protocol === "http:" || location.protocol === "https:";
  if (isHostedPage) CFG.siteBaseUrl = location.origin;
  // The device app also serves its pages over http (127.0.0.1), so the protocol alone cannot
  // tell the two apart. A database address on this machine means this is the bundled device:
  // it writes through its own PostgREST instead of the website API, which has no session for it.
  const isLocalDatabase = /127\.0\.0\.1|localhost/.test(String(CFG.supabaseUrl || ""));
  const isBundled = !isHostedPage || isLocalDatabase;
  const hasSupabase = Boolean(CFG.supabaseUrl && CFG.supabaseAnonKey);
  const AUTH_KEY = "bartika-offline-auth";

  function readSession() {
    try { return JSON.parse(localStorage.getItem(AUTH_KEY) || "null"); } catch (e) { return null; }
  }
  function writeSession(value) {
    try { if (value) localStorage.setItem(AUTH_KEY, JSON.stringify(value)); else localStorage.removeItem(AUTH_KEY); } catch (e) { /* private mode */ }
  }
  function sessionFrom(body, email) {
    return {
      access_token: body.access_token,
      refresh_token: body.refresh_token,
      expires_at: Date.now() + (Number(body.expires_in || 3600) - 60) * 1000,
      user_id: (body.user && body.user.id) || null,
      email: (body.user && body.user.email) || email || ""
    };
  }
  async function authRequest(grant, payload) {
    const response = await fetch(CFG.supabaseUrl + "/auth/v1/token?grant_type=" + grant, {
      method: "POST",
      headers: { apikey: CFG.supabaseAnonKey, "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error_description || body.msg || body.error || "تعذر تسجيل الدخول");
    return sessionFrom(body, payload.email);
  }
  async function signIn(email, password) {
    const session = await authRequest("password", { email, password });
    writeSession(session);
    return session;
  }
  async function accessToken() {
    const session = readSession();
    if (!session || !session.refresh_token) return null;
    if (session.access_token && session.expires_at && Date.now() < session.expires_at) return session.access_token;
    try {
      const refreshed = await authRequest("refresh_token", { refresh_token: session.refresh_token });
      writeSession(Object.assign({}, session, refreshed));
      return refreshed.access_token;
    } catch (error) {
      writeSession(null);
      return null;
    }
  }
  async function sb(path, init) {
    const token = await accessToken();
    if (!token) throw new Error("سجل الدخول أولًا لتحديث الكتالوج");
    const options = init || {};
    const headers = Object.assign({ apikey: CFG.supabaseAnonKey, Authorization: "Bearer " + token }, options.headers || {});
    const response = await fetch(CFG.supabaseUrl + path, Object.assign({}, options, { headers }));
    if (response.status === 401 || response.status === 403) {
      writeSession(null);
      throw new Error("انتهت الجلسة أو لا تملك صلاحية. سجل الدخول من جديد.");
    }
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error("فشل الطلب (" + response.status + ")" + (text ? ": " + text.slice(0, 160) : ""));
    }
    if (response.status === 204) return null;
    return response.json().catch(() => null);
  }

  let catalog = [];
  let baseCatalog = null;
  let store = {};
  let maxDiscount = 0;
  let cart = [];
  let syncing = false;

  function openDb() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("catalog")) db.createObjectStore("catalog", { keyPath: "key" });
        if (!db.objectStoreNames.contains("sales")) db.createObjectStore("sales", { keyPath: "idempotency_key" });
        if (!db.objectStoreNames.contains("writes")) db.createObjectStore("writes", { keyPath: "id" });
      };
      request.onsuccess = () => {
        if (navigator.storage?.persist) void navigator.storage.persist().catch(() => false);
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    });
  }
  async function getStore(store, mode, action) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const result = action(tx.objectStore(store));
      tx.oncomplete = () => resolve(result?.result);
      tx.onerror = () => reject(tx.error);
    });
  }
  const getCatalog = () => getStore("catalog","readonly",s=>s.get("latest"));
  const getSales = () => getStore("sales","readonly",s=>s.getAll());
  const putSale = (sale) => getStore("sales","readwrite",s=>s.put(sale));
  // Atomic per-device counter: a number is never handed out twice, even after a crash.
  async function nextLocalNumber() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("catalog", "readwrite");
      const st = tx.objectStore("catalog");
      let seq = 1, device = "A";
      const getDevice = st.get("device");
      getDevice.onsuccess = () => { if (getDevice.result && getDevice.result.code) device = getDevice.result.code; else st.put({ key: "device", code: "A" });
        const getCounter = st.get("counter");
        getCounter.onsuccess = () => { seq = (getCounter.result && getCounter.result.seq ? getCounter.result.seq : 0) + 1; st.put({ key: "counter", seq }); };
      };
      tx.oncomplete = () => resolve(core.formatLocalNumber(device, seq));
      tx.onerror = () => reject(tx.error);
    });
  }

  // Real invoice numbers reserved for this device while it was online.
  // Two ways to spend them, decided by where this page is running. A page the device app serves
  // over http asks the app's own server, whose database hands out each number once. A page bundled
  // inside the Android app has no server to ask (it is loaded from file://), so it spends the block
  // it keeps in this page's own database. The website's own page always uses its server, so a stale
  // local block can never hand out a number twice.
  async function takeReservedNumber() {
    if (!isHostedPage && !isLocalDatabase) return takeNumberFromStoredBlock();
    try {
      const response = await fetch("/api/device/invoice-number", { method: "POST", credentials: "same-origin" });
      if (!response.ok) return null;
      const body = await response.json().catch(() => null);
      const number = body && Number(body.invoice_number);
      return number ? number : null;
    } catch {
      return null;
    }
  }

  // Bundled page with no server: the block reserved while online sits in the catalog store.
  // One transaction reads the next number and advances it, so a crash or a double tap cannot
  // print the same number twice. Nothing is reserved here; the cloud checks the number belongs
  // to a block when the sale is sent.
  async function takeNumberFromStoredBlock() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("catalog", "readwrite");
      const st = tx.objectStore("catalog");
      let number = null;
      const getBlock = st.get("block");
      getBlock.onsuccess = () => {
        const block = getBlock.result;
        if (!block || !Number(block.to_no)) return;
        const next = Number(block.next_no || block.from_no || 0);
        if (!next || next > Number(block.to_no)) return;
        number = next;
        st.put({ ...block, next_no: next + 1 });
      };
      tx.oncomplete = () => resolve(number);
      tx.onerror = () => reject(tx.error);
    });
  }

  const money = (n) => core.money(n, "ar");
  const total = () => Math.round(cart.reduce((s,x)=>s+x.price*x.qty,0)*(1-Number($("discount").value||0)/100)*100)/100;
  const firstPaid = () => $("paid").value === ""
    ? (Number($("secondPaid").value || 0) > 0 ? 0 : total())
    : Number($("paid").value || 0);
  const paid = () => firstPaid() + Number($("secondPaid").value || 0);

  function renderCatalog() {
    const query = $("search").value.trim().toLowerCase();
    const root = $("catalog");
    root.replaceChildren();
    const onlyStock = $("inStockOnly") && $("inStockOnly").checked;
    catalog.filter(x => (!onlyStock || Number(x.stock)>0) && (x.product_name+" "+x.sku+" "+x.barcode+" "+(x.size||"")+" "+(x.color||"")).toLowerCase().includes(query))
      .sort((a,b)=>(Number(b.stock>0)-Number(a.stock>0)))
      .slice(0,60).forEach(item => {
        const card = document.createElement("div");
        card.className = "product";
        const name = document.createElement("b"); name.textContent = item.product_name;
        const meta = document.createElement("p"); meta.className="muted";
        meta.textContent = [item.sku,item.barcode,item.size,item.color].filter(Boolean).join(" · ");
        const price = document.createElement("p"); price.textContent=money(item.price);
        const stock = document.createElement("p"); stock.className="muted";
        stock.textContent="آخر كمية متاحة محفوظة: "+Number(item.stock).toLocaleString("ar-EG");
        const btn = document.createElement("button"); btn.textContent="أضف";
        btn.disabled = Number(item.stock)<1;
        btn.addEventListener("click",()=>add(item));
        card.append(name,meta,price,stock,btn); root.append(card);
      });
    if (!root.children.length) root.textContent="لا توجد أصناف مطابقة في الكتالوج المحفوظ.";
  }

  function add(item) {
    const found=cart.find(x=>x.variant_id===item.variant_id);
    if(found) found.qty=Math.min(Number(item.stock),found.qty+1);
    else cart.push({variant_id:item.variant_id,name:item.product_name,price:Number(item.price),qty:1,stock:Number(item.stock)});
    renderCart();
  }

  let cartInView=false;
  function updateBar(){ $("cartBar").classList.toggle("hidden", !(cart.length>0 && !cartInView)); }
  if(typeof IntersectionObserver!=="undefined"){
    new IntersectionObserver(([e])=>{cartInView=e.intersectionRatio>0.25;updateBar();},{threshold:[0,0.25,0.5]}).observe($("cartPanel"));
  }

  function renderCart() {
    const root=$("cart"); root.replaceChildren();
    cart.forEach(item=>{
      const line=document.createElement("div"); line.className="line";
      const title=document.createElement("b"); title.textContent=item.name;
      const amount=document.createElement("p"); amount.className="muted"; amount.textContent=money(item.price)+" × "+Number(item.qty).toLocaleString("ar-EG");
      const actions=document.createElement("div"); actions.className="actions";
      const less=document.createElement("button"); less.className="secondary"; less.textContent="−"; less.addEventListener("click",()=>{item.qty=Math.max(1,item.qty-1);renderCart()});
      const more=document.createElement("button"); more.className="secondary"; more.textContent="+"; more.disabled=item.qty>=item.stock; more.addEventListener("click",()=>{item.qty=Math.min(item.stock,item.qty+1);renderCart()});
      const remove=document.createElement("button"); remove.className="danger"; remove.textContent="حذف"; remove.addEventListener("click",()=>{cart=cart.filter(x=>x.variant_id!==item.variant_id);renderCart()});
      actions.append(less,more,remove); line.append(title,amount,actions); root.append(line);
    });
    $("cartCount").textContent=cart.length.toLocaleString("ar-EG")+" أصناف";
    $("barCount").textContent=cart.reduce((n,x)=>n+x.qty,0).toLocaleString("ar-EG")+" قطعة في الفاتورة";
    $("barTotal").textContent=money(total());
    if(cart.length && Math.max(0,total()-paid())>0.004) $("extra").open=true;
    updateBar();
    $("total").textContent=money(total());
    $("due").textContent=money(Math.max(0,total()-paid()));
  }

  async function renderQueue() {
    const sales=(await getSales()).sort((a,b)=>a.created_at.localeCompare(b.created_at));
    refreshStock(sales);
    const pending=sales.filter(x=>x.status!=="synced");
    const recentSynced=sales.filter(x=>x.status==="synced").slice(-5);
    $("queueMeta").textContent=pending.length+" فواتير مؤقتة بانتظار الاعتماد";
    const root=$("queue"); root.replaceChildren();
    pending.concat(recentSynced).forEach(sale=>{
      const row=document.createElement("div"); row.className="line"; row.style.marginBottom="8px";
      const num=sale.local_number||sale.idempotency_key.slice(0,8);
      const title=document.createElement("b"); title.textContent=num+" · "+(sale.status==="synced"?"معتمدة، فاتورة رقم "+(sale.invoice_number||"؟"):sale.status==="needs_review"?"تحتاج مراجعة":"مؤقتة بانتظار المزامنة");
      const desc=document.createElement("p"); desc.className="muted"; desc.textContent=new Date(sale.created_at).toLocaleString("ar-EG")+" · "+sale.payload.items.length+" أصناف";
      const error=document.createElement("p"); error.className="muted"; error.textContent=sale.error||"";
      row.append(title,desc,error);
      if(sale.receipt){const b=document.createElement("button");b.className="secondary";b.textContent="إعادة طباعة الإيصال";b.addEventListener("click",()=>showReceipt(sale,true));row.append(b);}
      root.append(row);
    });
    if(!pending.length&&!recentSynced.length) root.textContent="لا توجد عمليات معلّقة.";
    $("sync").disabled=!navigator.onLine||!sales.some(x=>x.status==="pending");
  }

  function refreshStock(sales) {
    if(!baseCatalog) return;
    catalog=core.effectiveStock(baseCatalog.items,sales,baseCatalog.updatedAt);
    renderCatalog();
  }

  function validate(payload) {
    const discount=payload.discount_percent;
    if(discount<0||discount>maxDiscount) return "تجاوزت حد الخصم المحفوظ لهذا الحساب";
    return "";
  }

  // Creates the temporary invoice: local number, receipt snapshot, queued for sync.
  async function commitSale(payload) {
    const existing=(await getSales()).find(x=>x.idempotency_key===payload.idempotency_key);
    if(existing) return existing;
    const lines=payload.items.map(it=>{
      const c=(baseCatalog&&baseCatalog.items.find(x=>x.variant_id===it.variant_id))||{};
      return {variant_id:it.variant_id,name:c.product_name||"صنف",sku:c.sku||"",size:c.size||"",color:c.color||"",qty:it.quantity,price:Number(c.price||0)};
    });
    const totals=core.computeTotals(lines,payload.discount_percent);
    const paidSum=core.round2(payload.payments.reduce((a,x)=>a+x.amount,0));
    // The invoice number is the one this device reserved while online. It is taken before
    // anything is written, so a refused sale consumes no number and leaves no half receipt.
    const reserved=await takeReservedNumber();
    if(!reserved){ const e=new Error("NO_BLOCK"); e.code="NO_BLOCK"; throw e; }
    const local_number="OFF-"+reserved;
    const printed_number=String(reserved);
    const created_at=new Date().toISOString();
    const sendPayload={...payload,offline_ref:local_number,invoice_number:reserved};
    const record={
      idempotency_key:payload.idempotency_key,payload:sendPayload,created_at,status:"pending",local_number,printed_number,
      receipt:{local_number:printed_number,created_at,lines,payments:payload.payments,subtotal:totals.subtotal,discount_amount:totals.discount_amount,total:totals.total,paid:paidSum,due:Math.max(0,core.round2(totals.total-paidSum)),customer_phone:payload.customer_phone||"",customer_name:payload.customer_name||"",discount_percent:payload.discount_percent}
    };
    await putSale(record);
    return record;
  }

  // Prints through an image so Arabic names survive the printer driver (no Arabic code page);
  // falls back to plain HTML printing if rasterisation is unavailable.
  function showReceipt(record) {
    const root=$("receipt");
    const html=core.buildReceiptHtml(record.receipt,store,record.status==="synced"?record.invoice_number:"");
    // 80mm is the only receipt paper width.
    root.style.width="80mm";
    root.classList.remove("hidden");
    const doPrint=()=>{document.body.setAttribute("data-printing","receipt");setTimeout(()=>{try{window.print();}catch(e){}},150);};
    const fallback=()=>{root.innerHTML=html;doPrint();};
    if(!core.receiptToImage){fallback();return;}
    core.receiptToImage(html,4,core.RECEIPT_WIDTH_PX).then(dataUrl=>{
      if(!dataUrl){fallback();return;}
      root.innerHTML="";
      const im=new Image();
      im.src=dataUrl;im.alt="";im.style.width="100%";im.style.display="block";
      root.appendChild(im);
      // Print only after the raster has decoded: printing first painted a blank 80mm page.
      if(im.decode){im.decode().then(doPrint,doPrint);}else{doPrint();}
    }).catch(fallback);
  }
  window.addEventListener("afterprint",()=>document.body.removeAttribute("data-printing"));

  async function saveSale() {
    $("message").textContent="";
    // The shop data on the server was reset while this device still held old products:
    // selling them offline would print receipts for items that no longer exist.
    if(baseCatalog&&baseCatalog.resetAt){$("message").textContent="بيانات المتجر على السيرفر اتغيرت. اتصل بالإنترنت وافتح نقطة البيع مرة واحدة قبل البيع دون اتصال.";return}
    if(!cart.length){$("message").textContent="أضف صنفًا أولًا";return}
    const discount=Number($("discount").value||0);
    if(discount<0||discount>maxDiscount){$("message").textContent="تجاوزت حد الخصم المحفوظ لهذا الحساب";return}
    const firstAmount=firstPaid();
    const secondAmount=Number($("secondPaid").value||0);
    const due=total()-(firstAmount+secondAmount);
    if((firstAmount+secondAmount)<=0||due < -0.009){$("message").textContent="راجع إجمالي المدفوع";return}
    if(due>0.009&&!$("customer").value.trim()){$("message").textContent="رقم العميل مطلوب عند وجود باقي";return}
    const payload={
      idempotency_key:crypto.randomUUID(),
      items:cart.map(x=>({variant_id:x.variant_id,quantity:x.qty})),
      payments:[
        ...(firstAmount>0?[{method:$("method").value,amount:firstAmount,reference:$("reference").value.trim()}]:[]),
        ...(secondAmount>0?[{method:$("secondMethod").value,amount:secondAmount,reference:$("reference").value.trim()}]:[])
      ],
      discount_percent:discount,
      customer_phone:$("customer").value.trim()||undefined,
      customer_name:$("customerName").value.trim()||undefined
    };
    let record;
    try{ record=await commitSale(payload); }
    catch(error){
      if(error&&error.code==="NO_BLOCK"){ refuseNoNumbers(); return; }
      $("message").textContent="تعذر حفظ الفاتورة: "+(error&&error.message?error.message:"خطأ غير متوقع"); return;
    }
    cart=[];$("paid").value="";$("secondPaid").value="0";$("customer").value="";$("customerName").value="";$("reference").value="";$("discount").value="0";
    renderCart();await renderQueue();
    $("message").textContent="تم حفظ الفاتورة رقم "+record.printed_number+" وطباعة الإيصال.";
    showReceipt(record);
    if(navigator.onLine) void syncSales();
  }

  // The reserved numbers are finished. Nothing is committed, the cart stays on screen, and the
  // only action is to renew the reservation - a sale never completes with a temporary number.
  function refuseNoNumbers(){
    $("message").textContent="انتهت أرقام الفواتير المحجوزة على هذا الجهاز. سلتك كما هي. اتصل بالإنترنت واضغط تجديد الحجز، ثم أكمل البيع.";
    let btn=document.getElementById("renewBlock");
    if(!btn){
      btn=document.createElement("button");
      btn.id="renewBlock"; btn.type="button"; btn.textContent="تجديد الحجز";
      btn.style.marginTop="8px";
      btn.addEventListener("click",()=>void renewBlock());
      $("message").parentNode.appendChild(btn);
    }
    btn.style.display="";
  }

  async function renewBlock(){
    const btn=document.getElementById("renewBlock");
    if(btn) btn.style.display="none";
    try{
      if(!navigator.onLine){ $("message").textContent="لا يوجد اتصال بعد. سلتك محفوظة، جرّب تجديد الحجز عند عودة الإنترنت."; if(btn) btn.style.display=""; return; }
      if(!isBundled){ $("message").textContent="افتح شاشة البيع الرئيسية مرة واحدة لتجديد الحجز، ثم عد إلى هنا. سلتك محفوظة."; return; }
      const db=await openDb();
      const deviceCode=await new Promise((resolve)=>{
        const tx=db.transaction("catalog","readonly"); const g=tx.objectStore("catalog").get("device");
        g.onsuccess=()=>resolve((g.result&&g.result.code)||"A"); g.onerror=()=>resolve("A");
      });
      const block=await sb("/rest/v1/rpc/reserve_invoice_block",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({p_device_code:String(deviceCode).slice(0,20),p_size:500})});
      if(!block||!Number(block.to_no)) throw new Error("لم يعد الخادم أرقامًا");
      await new Promise((resolve,reject)=>{
        const tx=db.transaction("catalog","readwrite"); const st=tx.objectStore("catalog");
        st.put({key:"block",device_code:String(block.device_code||deviceCode),from_no:Number(block.from_no),to_no:Number(block.to_no),next_no:Number(block.next_no)});
        tx.oncomplete=()=>resolve(); tx.onerror=()=>reject(tx.error);
      });
      $("message").textContent="تم تجديد الحجز: أرقام من "+block.from_no+" إلى "+block.to_no+". أكمل البيع الآن.";
    }catch(error){
      $("message").textContent="تعذر تجديد الحجز: "+(error&&error.message?error.message:"جرّب مرة أخرى")+". سلتك محفوظة.";
      if(btn) btn.style.display="";
    }
  }

  async function syncSales() {
    if(syncing) return;
    if(!navigator.onLine){$("message").textContent="لا يوجد اتصال بالإنترنت";return}
    syncing=true;
    $("sync").disabled=true;
    try {
    const sales=(await getSales()).sort((a,b)=>a.created_at.localeCompare(b.created_at));
    for(const sale of sales){
      if(sale.status!=="pending")continue;
      try{
        const outcome=await sendSale(sale);
        if(outcome.kind==="pending"){
          if(outcome.message)$("message").textContent=outcome.message;
          await putSale({...sale,status:"pending",error:outcome.message});
          break;
        }
        if(outcome.kind==="needs_review"){
          await putSale({...sale,status:"needs_review",error:outcome.message});
          continue;
        }
        await putSale({...sale,status:"synced",error:"",sale_id:outcome.sale_id,invoice_number:outcome.invoice_number});
      }catch(error){
        await putSale({...sale,status:"pending",error:error instanceof Error?error.message:"تعذر الاتصال بالخادم"});
        break;
      }
    }
    await renderQueue();
    $("message").textContent="اكتملت محاولة المزامنة. العمليات المعتمدة فقط لها رقم فاتورة من الخادم.";
    } finally {
      syncing=false;
      await renderQueue();
    }
  }

  // One sale, one transport. The hosted page keeps using the site API (cookie session, origin
  // checked). The bundled copy has no website to call, so it sends the same payload to the same
  // database function with the signed-in user's token.
  async function sendSale(sale) {
    if (!isBundled) {
      const response=await fetch("/api/offline-sales/sync",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify(sale.payload)});
      const body=await response.json().catch(()=>({}));
      if(response.status===401) return {kind:"pending",message:body.error||"سجل الدخول من جديد ثم أعد المزامنة"};
      // Server/deploy hiccup, not a business rejection: keep it pending and retry later.
      if(response.status>=500||response.status===404) return {kind:"pending",message:"الخادم غير متاح مؤقتًا؛ ستتم إعادة المحاولة."};
      if(!response.ok) return {kind:"needs_review",message:body.error||"تعذر اعتماد العملية؛ راجع المخزون والوردية."};
      const result=body.sale&&typeof body.sale==="object"?body.sale:{};
      return {kind:"synced",sale_id:result.id,invoice_number:result.invoice_number};
    }
    const payload=sale.payload;
    const rpcBody={p_idempotency_key:payload.idempotency_key,p_items:payload.items,p_payments:payload.payments,p_discount_percent:payload.discount_percent};
    if(payload.customer_phone) rpcBody.p_customer_phone=payload.customer_phone;
    if(payload.invoice_number) rpcBody.p_invoice_number=payload.invoice_number;
    let data;
    try{
      data=await sb("/rest/v1/rpc/create_sale",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(rpcBody)});
    }catch(error){
      const message=error&&error.message?error.message:"";
      if(message.indexOf("سجل الدخول")!==-1||message.indexOf("انتهت الجلسة")!==-1) return {kind:"pending",message};
      if(/failed to fetch|networkerror|load failed/i.test(message)) return {kind:"pending",message:"لا يوجد اتصال بقاعدة البيانات؛ ستتم إعادة المحاولة."};
      return {kind:"needs_review",message:"تعذر اعتماد العملية: "+message};
    }
    const sale_id=data&&typeof data==="object"&&!Array.isArray(data)&&typeof data.id==="string"?data.id:"";
    if(payload.customer_name&&sale_id){
      try{await sb("/rest/v1/rpc/set_sale_customer_name",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({p_sale_id:sale_id,p_name:payload.customer_name})});}catch(e){}
    }
    if(payload.offline_ref&&sale_id){
      try{await sb("/rest/v1/rpc/set_sale_offline_ref",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({p_sale_id:sale_id,p_ref:payload.offline_ref})});}catch(e){}
    }
    return {kind:"synced",sale_id,invoice_number:data&&data.invoice_number};
  }

  // Catalog priming that does not go through the website: the shop can fill a fresh device from
  // the database itself while the site is down (the online /pos page primes the same record).
  function renderPrime() {
    const panel=$("primePanel"); if(!panel) return;
    const session=readSession();
    const signedIn=Boolean(session&&session.email);
    $("primeLogin").classList.toggle("hidden",signedIn);
    $("primeActions").classList.toggle("hidden",!signedIn);
    if(signedIn){$("primeWho").textContent="مسجل الدخول: "+session.email; $("primeEmail").value=session.email;}
    else {$("primeWho").textContent="";}
    if(!hasSupabase){$("primeMessage").textContent="هذه النسخة لا تحتوي إعدادات قاعدة البيانات، لذا لا يمكن تحديث الكتالوج من هنا.";}
  }

  async function primeCatalog() {
    if(!hasSupabase){$("primeMessage").textContent="لا توجد إعدادات قاعدة بيانات في هذه النسخة.";return}
    const button=$("primeBtn"); if(button)button.disabled=true;
    $("primeMessage").textContent="جارٍ تحديث الكتالوج من قاعدة البيانات...";
    try{
      if(!readSession()){
        const email=$("primeEmail").value.trim();
        const password=$("primePassword").value;
        if(!email||!password) throw new Error("أدخل البريد وكلمة المرور");
        await signIn(email,password);
        $("primePassword").value="";
      }
      const rows=await sb("/rest/v1/seller_catalog?select=variant_id,product_id,product_name,sku,barcode,size,color,sale_price,stock&order=product_name&limit=500");
      const items=(rows||[]).flatMap((item)=>{
        if(!item||!item.variant_id||!item.product_name||!item.sku||!item.barcode||item.sale_price===null||item.stock===null) return [];
        return [{
          variant_id:item.variant_id,
          product_id:item.product_id===undefined?null:item.product_id,
          product_name:item.product_name,
          sku:item.sku,
          barcode:item.barcode,
          size:item.size,
          color:item.color,
          price:Number(item.sale_price),
          stock:Number(item.stock)
        }];
      });
      if(!items.length) throw new Error("الكتالوج رجع فارغًا. تأكد أن الحساب بائع أو مدير وأن الأصناف موجودة.");
      const session=readSession();
      let maxDiscount=0;
      let storeRow=null;
      try{
        const profile=(await sb("/rest/v1/profiles?id=eq."+encodeURIComponent((session&&session.user_id)||"")+"&select=role,max_discount_percent,is_active"))||[];
        const me=profile[0]||{};
        if(me.is_active===false) throw new Error("هذا الحساب غير نشط");
        maxDiscount=me.role==="admin"?100:Number(me.max_discount_percent||0);
      }catch(error){
        if(String((error&&error.message)||"").indexOf("غير نشط")!==-1) throw error;
      }
      try{
        const settings=(await sb("/rest/v1/store_settings?id=eq.1&select=store_name,store_name_ar,phone,address,exchange_days,receipt_config"))||[];
        storeRow=settings[0]||null;
      }catch(error){ /* a plainer receipt is fine */ }
      const previous=await getCatalog();
      const mergedStore=Object.assign({},(previous&&previous.store)||{},storeRow?{
        store_name:storeRow.store_name||"BARTIKA JEANS",
        store_name_ar:storeRow.store_name_ar||"بارتيكا جينز",
        phone:storeRow.phone||"",
        address:storeRow.address||"",
        exchange_days:storeRow.exchange_days===null||storeRow.exchange_days===undefined?3:storeRow.exchange_days,
        receipt_config:storeRow.receipt_config||undefined
      }:{});
      const updatedAt=new Date().toISOString();
      await getStore("catalog","readwrite",(s)=>s.put({
        key:"latest",
        items,
        maxDiscount,
        store:mergedStore,
        customers:previous&&previous.customers,
        reports:previous&&previous.reports,
        updatedAt
      }));
      baseCatalog={items,maxDiscount,store:mergedStore,customers:previous&&previous.customers,reports:previous&&previous.reports,updatedAt};
      store=mergedStore;
      catalog=items;
      $("discount").max=String(maxDiscount);
      $("catalogMeta").textContent="آخر تحديث: "+new Date(updatedAt).toLocaleString("ar-EG")+" · حد الخصم المحفوظ: "+maxDiscount+"%";
      renderCatalog();
      await renderQueue();
      $("primeMessage").textContent="تم تحديث الكتالوج: "+items.length+" صنف.";
    }catch(error){
      $("primeMessage").textContent="تعذر تحديث الكتالوج: "+(error&&error.message?error.message:"خطأ غير معروف");
    }finally{
      if(button)button.disabled=false;
      renderPrime();
    }
  }

  async function init(){
    try{
      const saved=await getCatalog();
      if(!saved||!Array.isArray(saved.items)||!saved.items.length){
        $("catalogMeta").textContent="لا يوجد كتالوج محفوظ. سجّل الدخول في قسم تحديث الكتالوج أسفل الصفحة واضغط تحديث الكتالوج، أو افتح نقطة البيع العادية مرة واحدة وأنت متصل.";
      }else{
        baseCatalog=saved;store=saved.store||{};catalog=saved.items;maxDiscount=Number(saved.maxDiscount||0);
        $("discount").max=String(maxDiscount);
        $("catalogMeta").textContent="آخر تحديث: "+new Date(saved.updatedAt).toLocaleString("ar-EG")+" · حد الخصم المحفوظ: "+maxDiscount+"%";
        renderCatalog();
      }
    }catch(error){$("catalogMeta").textContent="تعذر قراءة الكتالوج المحلي: "+(error?.message||"");}
    await renderQueue();renderCart();
    await takeHandoff();
    updateConnection();
    renderPrime();
    // A device that already holds a sign-in fills itself from the database, with or without the site.
    if(!baseCatalog && hasSupabase && readSession() && navigator.onLine) void primeCatalog();
    if(navigator.onLine) void syncSales();
  }
  // The online /pos page hands the sale over when the connection drops while saving.
  async function takeHandoff(){
    let raw=null;
    try{raw=localStorage.getItem("bartika-offline-handoff");}catch(e){}
    if(!raw||!baseCatalog) return;
    try{
      const payload=JSON.parse(raw);
      if(!payload||!payload.idempotency_key||!Array.isArray(payload.items)) throw new Error("bad");
      const err=validate(payload); if(err){$("message").textContent=err;return}
      let record;
      try{ record=await commitSale(payload); }
      catch(error){
        if(error&&error.code==="NO_BLOCK"){ refuseNoNumbers(); return; }
        $("message").textContent="تعذر حفظ الفاتورة: "+(error&&error.message?error.message:"خطأ غير متوقع"); return;
      }
      try{localStorage.removeItem("bartika-offline-handoff");}catch(e){}
      await renderQueue();
      $("message").textContent="تم تحويل الفاتورة إلى رقم "+record.printed_number+" وطباعة الإيصال.";
      showReceipt(record);
    }catch(e){$("message").textContent="تعذر تحويل الفاتورة من نقطة البيع؛ أعد إدخالها هنا.";}
  }
  function updateConnection(){
    const online=navigator.onLine;
    $("connection").textContent=online?"متصل — يمكنك المزامنة":"دون اتصال — حفظ محلي";
    $("connection").style.background=online?"#dcfce7":"#fef3c7";
    $("connection").style.color=online?"#166534":"#92400e";
    $("sync").disabled=!online;
  }

  const primeBtn=$("primeBtn"); if(primeBtn) primeBtn.addEventListener("click",primeCatalog);
  const primeRefresh=$("primeRefresh"); if(primeRefresh) primeRefresh.addEventListener("click",primeCatalog);
  const primeSignOut=$("primeSignOut"); if(primeSignOut) primeSignOut.addEventListener("click",()=>{writeSession(null);$("primeMessage").textContent="تم تسجيل الخروج من هذا الجهاز.";renderPrime();});
  $("search").addEventListener("input",renderCatalog);
  $("inStockOnly").addEventListener("change",renderCatalog);
  ["discount","paid","secondPaid"].forEach(id=>$(id).addEventListener("input",renderCart));
  $("saveSale").addEventListener("click",saveSale);
  $("sync").addEventListener("click",syncSales);
  window.addEventListener("online",()=>{updateConnection();void syncSales()});
  window.addEventListener("focus",()=>{if(navigator.onLine)void syncSales()});
  window.addEventListener("offline",updateConnection);
  init();
})();