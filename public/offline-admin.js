/* Offline admin (read-only): products with stock, customers and the offline sales queue,
   all from the same IndexedDB snapshot the POS page writes when it is online.
   Nothing here writes to the database; edits stay online-only until the sync phase lands. */
(function () {
  var DB_NAME = "bartika-offline-pos";
  var state = { catalog: null, sales: [], writes: [] };

  function openDb() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = function () {
        var d = req.result;
        if (!d.objectStoreNames.contains("catalog")) d.createObjectStore("catalog", { keyPath: "key" });
        if (!d.objectStoreNames.contains("sales")) d.createObjectStore("sales", { keyPath: "idempotency_key" });
        if (!d.objectStoreNames.contains("writes")) d.createObjectStore("writes", { keyPath: "id" });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function readAll() {
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction(["catalog", "sales", "writes"], "readonly");
        var c = tx.objectStore("catalog").get("latest");
        var s = tx.objectStore("sales").getAll();
        var w = tx.objectStore("writes").getAll();
        tx.oncomplete = function () {
          resolve({ catalog: c.result || null, sales: s.result || [], writes: w.result || [] });
        };
        tx.onerror = function () { resolve({ catalog: null, sales: [], writes: [] }); };
      });
    });
  }
  function esc(v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  var AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
  function arNumber(s) {
    return String(s).replace(/[0-9]/g, function (d) { return AR_DIGITS[Number(d)]; })
      .replace(/\./g, "\u066B").replace(/,/g, "\u066C");
  }
  function money(n) {
    // Latin digits, amount first, then EGP, matching src/lib/money.ts.
    return "\u2066" + (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " EGP\u2069";
  }
  function el(id) { return document.getElementById(id); }

  function renderProducts() {
    var q = (el("search").value || "").trim().toLowerCase();
    var items = (state.catalog && state.catalog.items) || [];
    var rows = items.filter(function (it) {
      if (!q) return true;
      return [it.product_name, it.sku, it.barcode, it.size, it.color].join(" ").toLowerCase().indexOf(q) >= 0;
    });
    el("productsCount").textContent = rows.length + " من " + items.length;
    var totalStock = items.reduce(function (s, it) { return s + (Number(it.stock) || 0); }, 0);
    el("totalStock").textContent = String(totalStock);
    el("lowStock").textContent = String(items.filter(function (it) { return (Number(it.stock) || 0) <= 2; }).length);
    var body = rows.slice(0, 400).map(function (it) {
      var variant = [it.size, it.color].filter(Boolean).join(" / ");
      var low = (Number(it.stock) || 0) <= 2;
      return "<tr><td>" + esc(it.product_name) + (variant ? " <span class=\"muted\">(" + esc(variant) + ")</span>" : "") +
        "</td><td dir=\"ltr\">" + esc(it.barcode) + "</td><td>" + money(it.price) +
        "</td><td class=\"" + (low ? "low" : "") + "\">" + (Number(it.stock) || 0) + "</td></tr>";
    }).join("");
    el("products").innerHTML = body || "<tr><td colspan=\"4\" class=\"muted\">لا توجد أصناف مطابقة.</td></tr>";
  }

  function renderCustomers() {
    var list = (state.catalog && state.catalog.customers) || [];
    var q = (el("searchCustomer").value || "").trim().toLowerCase();
    var rows = list.filter(function (c) {
      if (!q) return true;
      return ((c.name || "") + " " + (c.phone || "")).toLowerCase().indexOf(q) >= 0;
    });
    el("customersCount").textContent = rows.length + " من " + list.length;
    el("customers").innerHTML = rows.slice(0, 300).map(function (c) {
      return "<tr><td>" + esc(c.name || "بدون اسم") + "</td><td dir=\"ltr\">" + esc(c.phone || "") + "</td></tr>";
    }).join("") || "<tr><td colspan=\"2\" class=\"muted\">لا يوجد عملاء محفوظون بعد.</td></tr>";
  }

  function renderQueue() {
    var pending = state.sales.filter(function (s) { return s.status === "pending"; });
    var synced = state.sales.filter(function (s) { return s.status === "synced"; });
    var review = state.sales.filter(function (s) { return s.status === "needs_review"; });
    var total = pending.reduce(function (sum, s) {
      var r = s.receipt || {};
      return sum + (Number(r.total) || Number(s.payload && s.payload.total) || 0);
    }, 0);
    el("queuePending").textContent = String(pending.length);
    el("queueReview").textContent = String(review.length);
    el("queueSynced").textContent = String(synced.length);
    el("queueTotal").textContent = money(total);
    var rows = state.sales.slice().sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); }).slice(0, 50).map(function (s) {
      var label = s.status === "synced" ? "تم الاعتماد" : s.status === "needs_review" ? "يحتاج مراجعة" : "بانتظار المزامنة";
      var action = s.status === "needs_review"
        ? " <button class=\"btn\" type=\"button\" data-review=\"" + esc(s.idempotency_key) + "\">مراجعة</button>"
        : "";
      return "<tr><td>" + esc(s.local_number || "") + "</td><td>" + esc(label) + action + "</td><td>" + (s.invoice_number ? "#" + s.invoice_number : "-") + "</td><td>" + esc(new Date(s.created_at).toLocaleString("ar-EG")) + "</td></tr>";
    }).join("");
    el("queue").innerHTML = rows || "<tr><td colspan=\"4\" class=\"muted\">لا توجد فواتير محفوظة على هذا الجهاز.</td></tr>";
  }

  function renderMeta() {
    var cat = state.catalog;
    el("snapshotAt").textContent = cat && cat.updatedAt ? new Date(cat.updatedAt).toLocaleString("ar-EG") : "لا يوجد";
    var empty = !cat || !(cat.items || []).length;
    el("emptyNote").hidden = !empty;
    el("netBadge").textContent = navigator.onLine ? "متصل - البيانات محفوظة على الجهاز" : "دون اتصال - تعرض نسخة الجهاز";
    el("netBadge").className = "badge " + (navigator.onLine ? "ok" : "off");
    var stale = !!(cat && cat.resetAt);
    el("resetNote").hidden = !stale;
  }

  var writeLabels = { pending: "بانتظار الإرسال", synced: "تم", conflict: "تحتاج مراجعة", failed: "فشل" };

  function renderWrites() {
    var rows = (state.writes || []).slice().sort(function (a, b) {
      return String(b.created_at).localeCompare(String(a.created_at));
    }).slice(0, 50).map(function (w) {
      var p = w.payload || {};
      var what = w.kind === "stock"
        ? "مخزون: " + (p.label || "") + " (" + (p.delta > 0 ? "+" : "") + p.delta + ")"
        : w.kind === "product"
          ? "منتج جديد: " + (p.name || "") + " (" + (p.sale_price || 0) + ")"
          : w.kind === "product_update"
            ? "سعر: " + (p.label || p.name || "") + " ← " + (p.sale_price || 0)
            : "عميل: " + (p.name || "");
      var contact = w.kind === "stock" ? (p.reason || "") : (p.phone || "");
      return "<tr><td>" + esc(what) + "</td><td dir=\"ltr\">" + esc(contact) +
        "</td><td>" + esc(writeLabels[w.status] || w.status) + "</td><td>" + esc(w.error || "") + "</td></tr>";
    }).join("");
    el("writes").innerHTML = rows || "<tr><td colspan=\"4\" class=\"muted\">لا توجد تعديلات محفوظة على هذا الجهاز.</td></tr>";
  }

  function queueWrite() {
    var name = (el("writeName").value || "").trim();
    var phone = (el("writePhone").value || "").trim();
    if (name.length < 2) { el("writeMessage").textContent = "اكتب اسم العميل (حرفين على الأقل)."; return; }
    openDb().then(function (db) {
      var record = {
        id: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())),
        kind: "customer",
        payload: { name: name.slice(0, 160), phone: phone.slice(0, 30) },
        created_at: new Date().toISOString(),
        status: "pending"
      };
      var tx = db.transaction("writes", "readwrite");
      tx.objectStore("writes").put(record);
      tx.oncomplete = function () {
        el("writeName").value = "";
        el("writePhone").value = "";
        el("writeMessage").textContent = "تم حفظ العميل على الجهاز. هيتسجل على السيرفر أول ما يكون فيه اتصال.";
        void refresh();
      };
      tx.onerror = function () { el("writeMessage").textContent = "تعذر الحفظ على الجهاز."; };
    });
  }

  function syncWrites() {
    if (!navigator.onLine) { el("writeMessage").textContent = "لا يوجد اتصال بالإنترنت."; return; }
    // A shop data reset (the server catalog is empty while this device still holds products)
    // makes every queued write from before the reset obsolete: sending it would recreate data
    // the shop deliberately deleted. Those writes are retired here instead of pushed.
    var resetAt = state.catalog && state.catalog.resetAt;
    var pending = (state.writes || []).filter(function (w) { return w.status === "pending"; });
    if (resetAt) {
      var retired = pending.filter(function (w) { return String(w.created_at) < String(resetAt); });
      if (retired.length) {
        retired.forEach(function (w) { void saveWrite(Object.assign({}, w, { status: "failed", error: "ملغاة: بيانات المحل اتغيرت قبل الإرسال" })); });
        pending = pending.filter(function (w) { return String(w.created_at) >= String(resetAt); });
        el("writeMessage").textContent = "تم إلغاء " + retired.length + " تعديل قديم بعد تصفير بيانات المحل.";
      }
    }
    if (!pending.length) { el("writeMessage").textContent = "لا يوجد تعديلات بانتظار الإرسال."; return; }
    el("writeMessage").textContent = "جاري الإرسال...";
    var done = 0, failed = 0;
    var next = function (i) {
      if (i >= pending.length) {
        el("writeMessage").textContent = "انتهى الإرسال: " + done + " تم، " + failed + " تحتاج مراجعة.";
        void refresh();
        return;
      }
      var w = pending[i];
      fetch("/api/offline-writes/sync", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: w.id, kind: w.kind, payload: w.payload })
      }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { return { ok: r.ok, body: b }; }); })
        .then(function (res) {
          var status = res.ok && res.body.status === "synced" ? "synced" : (res.body.status === "conflict" ? "conflict" : "failed");
          if (status === "synced") done++; else failed++;
          return saveWrite(Object.assign({}, w, { status: status, error: status === "synced" ? undefined : (res.body.error || "تعذر الإرسال"), customer_id: res.body.customer_id, synced_at: new Date().toISOString() }));
        })
        .catch(function () { failed++; return saveWrite(Object.assign({}, w, { status: "pending", error: "تعذر الاتصال بالسيرفر" })); })
        .then(function () { next(i + 1); });
    };
    next(0);
  }

  function saveWrite(record) {
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction("writes", "readwrite");
        tx.objectStore("writes").put(record);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { resolve(); };
      });
    });
  }

  function stockLabel(it) {
    var variant = [it.size, it.color].filter(Boolean).join(" / ");
    return (it.product_name || "") + (variant ? " - " + variant : "") + " (" + (Number(it.stock) || 0) + ")";
  }

  function renderStockOptions() {
    var items = (state.catalog && state.catalog.items) || [];
    var select = el("stockVariant");
    var current = select.value;
    select.innerHTML = items.slice(0, 500).map(function (it) {
      return "<option value=\"" + esc(it.variant_id) + "\">" + esc(stockLabel(it)) + "</option>";
    }).join("") || "<option value=\"\">لا توجد أصناف في النسخة المحفوظة</option>";
    if (current) select.value = current;
  }

  function queueStock() {
    var variantId = el("stockVariant").value;
    var delta = Number(el("stockDelta").value || 0);
    if (!variantId) { el("stockMessage").textContent = "لا يوجد صنف محفوظ على الجهاز."; return; }
    if (!delta || Math.trunc(delta) !== delta) { el("stockMessage").textContent = "اكتب تعديل صحيح غير صفر (مثال: -2 أو 5)."; return; }
    var item = ((state.catalog && state.catalog.items) || []).filter(function (it) { return it.variant_id === variantId; })[0] || {};
    openDb().then(function (db) {
      var record = {
        id: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())),
        kind: "stock",
        payload: {
          variant_id: variantId,
          label: stockLabel(item),
          delta: Math.trunc(delta),
          reason: (el("stockReason").value || "").trim().slice(0, 200),
          expected_quantity: Number(item.stock) || 0
        },
        created_at: new Date().toISOString(),
        status: "pending"
      };
      var tx = db.transaction("writes", "readwrite");
      tx.objectStore("writes").put(record);
      tx.oncomplete = function () {
        el("stockDelta").value = "";
        el("stockReason").value = "";
        el("stockMessage").textContent = "تم حفظ التعديل على الجهاز. هيتطبق على السيرفر أول ما يكون فيه اتصال.";
        void refresh();
      };
      tx.onerror = function () { el("stockMessage").textContent = "تعذر الحفظ على الجهاز."; };
    });
  }

  function productLabel(it) {
    var variant = [it.size, it.color].filter(Boolean).join(" / ");
    return (it.product_name || "") + (variant ? " - " + variant : "");
  }

  function renderPriceOptions() {
    var items = (state.catalog && state.catalog.items) || [];
    var select = el("priceProduct");
    var current = select.value;
    select.innerHTML = items.slice(0, 500).map(function (it) {
      return "<option value=\"" + esc(it.variant_id) + "\">" + esc(productLabel(it)) + " - " + money(it.price) + "</option>";
    }).join("") || "<option value=\"\">لا توجد أصناف في النسخة المحفوظة</option>";
    if (current) select.value = current;
  }

  function putWrite(record, done, fail) {
    openDb().then(function (db) {
      var tx = db.transaction("writes", "readwrite");
      tx.objectStore("writes").put(record);
      tx.oncomplete = done;
      tx.onerror = fail;
    });
  }

  function newId() {
    return crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
  }

  function queueProduct() {
    var name = (el("pName").value || "").trim();
    var sku = (el("pSku").value || "").trim();
    var cost = Number(el("pCost").value || 0);
    var price = Number(el("pPrice").value || 0);
    var qty = Number(el("pQty").value || 0);
    if (name.length < 2 || sku.length < 2) { el("productMessage").textContent = "اكتب اسم المنتج وكوده (حرفين على الأقل)."; return; }
    if (!(price > 0)) { el("productMessage").textContent = "اكتب سعر بيع صحيح."; return; }
    if (!(cost >= 0) || Math.trunc(qty) !== qty || qty < 0) { el("productMessage").textContent = "راجع التكلفة والكمية الافتتاحية."; return; }
    var record = {
      id: newId(),
      kind: "product",
      payload: {
        name: name.slice(0, 160),
        sku: sku.slice(0, 60),
        category: "جينز",
        cost_price: cost,
        sale_price: price,
        size: (el("pSize").value || "").trim().slice(0, 40),
        color: (el("pColor").value || "").trim().slice(0, 60),
        barcode: (el("pBarcode").value || "").trim().slice(0, 64),
        quantity: Math.trunc(qty)
      },
      created_at: new Date().toISOString(),
      status: "pending"
    };
    putWrite(record, function () {
      ["pName", "pSku", "pCost", "pPrice", "pSize", "pColor", "pBarcode", "pQty"].forEach(function (id) { el(id).value = ""; });
      el("productMessage").textContent = "تم حفظ المنتج على الجهاز. هيتضاف على السيرفر أول ما يكون فيه اتصال.";
      void refresh();
    }, function () { el("productMessage").textContent = "تعذر الحفظ على الجهاز."; });
  }

  function queuePrice() {
    var variantId = el("priceProduct").value;
    var price = Number(el("newPrice").value || 0);
    if (!variantId) { el("priceMessage").textContent = "لا يوجد صنف محفوظ على الجهاز."; return; }
    if (!(price > 0)) { el("priceMessage").textContent = "اكتب سعرًا صحيحًا."; return; }
    var item = ((state.catalog && state.catalog.items) || []).filter(function (it) { return it.variant_id === variantId; })[0] || {};
    if (!item.product_id) { el("priceMessage").textContent = "النسخة المحفوظة قديمة ومفيش فيها رقم المنتج. افتح نقطة البيع متصلة مرة لتحديثها."; return; }
    var record = {
      id: newId(),
      kind: "product_update",
      payload: {
        product_id: item.product_id,
        label: productLabel(item),
        name: item.product_name || "",
        sale_price: price,
        expected_sale_price: Number(item.price) || 0
      },
      created_at: new Date().toISOString(),
      status: "pending"
    };
    putWrite(record, function () {
      el("newPrice").value = "";
      el("priceMessage").textContent = "تم حفظ السعر على الجهاز. هيتطبق على السيرفر أول ما يكون فيه اتصال.";
      void refresh();
    }, function () { el("priceMessage").textContent = "تعذر الحفظ على الجهاز."; });
  }

  var reviewKey = null;

  function openReview(key) {
    var sale = (state.sales || []).filter(function (x) { return x.idempotency_key === key; })[0];
    if (!sale) return;
    reviewKey = key;
    var lines = (sale.receipt && sale.receipt.lines) || [];
    var items = (state.catalog && state.catalog.items) || [];
    var options = items.slice(0, 500).map(function (it) {
      return "<option value=\"" + esc(it.variant_id) + "\" data-price=\"" + (Number(it.price) || 0) + "\">" +
        esc(productLabel(it)) + " - " + money(it.price) + "</option>";
    }).join("") || "<option value=\"\">لا توجد أصناف في النسخة المحفوظة</option>";
    el("reviewLines").innerHTML = lines.map(function (line, index) {
      return "<div style=\"display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px\">" +
        "<span style=\"min-width:180px\">" + esc((line.name || "صنف") + " " + (line.size || "") + " " + (line.color || "")) +
        " × " + (line.qty || 0) + "</span>" +
        "<select data-line=\"" + index + "\" data-qty=\"" + (line.qty || 0) + "\" style=\"flex:1;min-width:200px\">" + options + "</select>" +
        "</div>";
    }).join("");
    el("reviewMessage").textContent = sale.error ? "سبب التوقف: " + sale.error : "";
    el("reviewPanel").hidden = false;
    el("reviewPanel").scrollIntoView({ block: "start" });
  }

  function approveReview() {
    var sale = (state.sales || []).filter(function (x) { return x.idempotency_key === reviewKey; })[0];
    if (!sale) return;
    var selects = el("reviewLines").querySelectorAll("select");
    var items = [], subtotal = 0;
    for (var i = 0; i < selects.length; i++) {
      var variantId = selects[i].value;
      var qty = Number(selects[i].getAttribute("data-qty")) || 0;
      if (!variantId || qty <= 0) { el("reviewMessage").textContent = "اختار صنف لكل سطر."; return; }
      var price = Number(selects[i].selectedOptions[0] && selects[i].selectedOptions[0].getAttribute("data-price")) || 0;
      items.push({ variant_id: variantId, quantity: qty });
      subtotal += price * qty;
    }
    if (!items.length) { el("reviewMessage").textContent = "الفاتورة ليس فيها سطور."; return; }
    var discount = Number((sale.receipt && sale.receipt.discount_percent) || 0);
    var total = Math.round(subtotal * (1 - discount / 100) * 100) / 100;
    if (!(total > 0)) { el("reviewMessage").textContent = "الإجمالي غير صحيح. راجع الأصناف."; return; }
    el("reviewMessage").textContent = "جاري الاعتماد...";
    fetch("/api/offline-sales/review", {
      method: "POST", credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        idempotency_key: sale.idempotency_key,
        items: items,
        payments: [{ method: "cash", amount: total }],
        discount_percent: discount,
        customer_phone: (sale.payload && sale.payload.customer_phone) || undefined,
        customer_name: (sale.payload && sale.payload.customer_name) || undefined,
        offline_ref: sale.local_number
      })
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { return { ok: r.ok, body: b }; }); })
      .then(function (res) {
        if (!res.ok) {
          el("reviewMessage").textContent = res.body.error || "تعذر الاعتماد.";
          return;
        }
        var saved = res.body.sale || {};
        var updated = Object.assign({}, sale, {
          status: "synced",
          error: undefined,
          sale_id: saved.id,
          invoice_number: typeof saved.invoice_number === "number" ? saved.invoice_number : undefined
        });
        saveSaleRecord(updated).then(function () {
          el("reviewPanel").hidden = true;
          el("reviewMessage").textContent = "";
          void refresh();
        });
      })
      .catch(function () { el("reviewMessage").textContent = "تعذر الاتصال بالسيرفر."; });
  }

  function saveSaleRecord(record) {
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction("sales", "readwrite");
        tx.objectStore("sales").put(record);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { resolve(); };
      });
    });
  }

  function renderServerReport() {
    var reports = state.catalog && state.catalog.reports;
    if (!reports) {
      el("srvTodayCount").textContent = "-";
      el("srvTodayTotal").textContent = "-";
      el("srvWeekTotal").textContent = "-";
      el("srvDue").textContent = "-";
      el("srvLowStock").textContent = "-";
      el("srvAsOf").textContent = "لا توجد نسخة من السيرفر بعد";
      return;
    }
    el("srvTodayCount").textContent = String((reports.today && reports.today.sales_count) || 0);
    el("srvTodayTotal").textContent = money((reports.today && reports.today.sales_total) || 0);
    el("srvWeekTotal").textContent = money((reports.week && reports.week.sales_total) || 0);
    el("srvDue").textContent = money((reports.today && reports.today.due_total) || 0);
    el("srvLowStock").textContent = String(reports.low_stock_count || 0);
    el("srvAsOf").textContent = reports.generated_at ? new Date(reports.generated_at).toLocaleString("ar-EG") : "-";
  }

  function renderReport() {
    var today = new Date().toISOString().slice(0, 10);
    var sales = state.sales || [];
    var todaySales = sales.filter(function (s) {
      return String(s.created_at || "").slice(0, 10) === today;
    });
    var total = todaySales.reduce(function (sum, s) {
      var r = s.receipt || {};
      return sum + (Number(r.total) || 0);
    }, 0);
    el("reportCount").textContent = String(todaySales.length);
    el("reportTotal").textContent = money(total);
    el("reportPending").textContent = String(todaySales.filter(function (s) { return s.status !== "synced"; }).length);
    el("reportAsOf").textContent = state.catalog && state.catalog.updatedAt
      ? new Date(state.catalog.updatedAt).toLocaleString("ar-EG")
      : "-";
  }

  function renderSettings() {
    var store = (state.catalog && state.catalog.store) || {};
    var receipt = store.receipt_config || {};
    var rows = [
      ["اسم المتجر", store.store_name || store.name || "-"],
      ["لغة الإيصال", receipt.receipt_language === "ar" ? "عربي" : "إنجليزي"],
      ["عرض الورق", "80 مم (ثابت)"],
      ["حد الخصم المحفوظ", (Number(state.catalog && state.catalog.maxDiscount) || 0) + "%"]
    ];
    el("settingsRows").innerHTML = rows.map(function (r) {
      return "<tr><td>" + esc(r[0]) + "</td><td>" + esc(r[1]) + "</td></tr>";
    }).join("");
    el("settingsAsOf").textContent = state.catalog && state.catalog.updatedAt
      ? "آخر تحديث للنسخة: " + new Date(state.catalog.updatedAt).toLocaleString("ar-EG")
      : "لا توجد نسخة محفوظة بعد.";
  }

  // Keeps a copy of everything this device holds, including pending offline sales, as a file.
  // Read-only: nothing on the device is changed or cleared.
  function exportQueue() {
    var payload = {
      exported_at: new Date().toISOString(),
      device_snapshot_at: state.catalog && state.catalog.updatedAt ? state.catalog.updatedAt : null,
      sales: state.sales,
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "bartika-offline-sales-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function refresh() {
    return readAll().then(function (data) {
      state = data;
      renderMeta();
      renderProducts();
      renderCustomers();
      renderWrites();
      renderStockOptions();
      renderPriceOptions();
      renderServerReport();
      renderReport();
      renderSettings();
      renderQueue();
    });
  }

  el("search").addEventListener("input", renderProducts);
  el("searchCustomer").addEventListener("input", renderCustomers);
  el("refresh").addEventListener("click", function () { void refresh(); });
  el("exportQueue").addEventListener("click", exportQueue);
  el("saveWrite").addEventListener("click", queueWrite);
  el("syncWrites").addEventListener("click", syncWrites);
  el("saveStock").addEventListener("click", queueStock);
  el("saveProduct").addEventListener("click", queueProduct);
  el("savePrice").addEventListener("click", queuePrice);
  el("approveReview").addEventListener("click", approveReview);
  el("cancelReview").addEventListener("click", function () { el("reviewPanel").hidden = true; });
  document.addEventListener("click", function (event) {
    var target = event.target;
    if (target && target.getAttribute && target.getAttribute("data-review")) openReview(target.getAttribute("data-review"));
  });
  window.addEventListener("online", refresh);
  window.addEventListener("offline", refresh);
  void refresh();
})();
