/**
 * Yemen Seloo V3.1/V3.2 — SHEIN Live Cart Bridge
 * - Intercepts/hides native checkout buttons via injected <style> + MutationObserver
 * - Captures /bff-api/order/cart/share/landing and cart API payloads (fetch + XHR + window.__selooApiEntries)
 * - Extracts live Saudi SAR prices from BOTH /cart DOM and /cart/share (/bff-api/order/cart/share/landing)
 * - Exposes window.ysExtractLiveCart() -> LIVE_CART_EXTRACTED via YemenSelooBridge
 * - Exposes window.ysTransferSharedCartAndExtract() -> transfers shared cart or extracts live SAR prices
 * - Exposes window.ysInjectCouponCode(code) via native HTMLInputElement setter
 */
(function () {
  if (window.__ysLiveBridgeLoaded) return;
  window.__ysLiveBridgeLoaded = true;

  window.__ysApiEntries = window.__ysApiEntries || [];
  function currentShareGroupKey() {
    try {
      var sp = new URLSearchParams(window.location.search || '');
      return String(sp.get('group_id') || sp.get('groupId') || '').trim();
    } catch (_) { return ''; }
  }
  function resetStaleEntriesIfGroupChanged() {
    try {
      var g = currentShareGroupKey();
      if (g && window.__ysLastTrackedGroupId && window.__ysLastTrackedGroupId !== g) {
        window.__ysApiEntries = [];
        window.__selooApiEntries = [];
        window.__selooApi = [];
      }
      if (g) window.__ysLastTrackedGroupId = g;
    } catch (_) {}
  }
  resetStaleEntriesIfGroupChanged();

  function storeApiEntry(url, text) {
    resetStaleEntriesIfGroupChanged();
    try {
      if (!text || typeof text !== 'string' || text.length > 5000000) return;
      var uu = String(url || '');
      if (/recommend|guess|similar|related|also[_-]?like|history|recent|browse|discover|feed|hot[_-]?sale|banner|track|metrics|rec[_-]?list/i.test(uu)) {
        return;
      }
      var isRelevant =
        /cart\/share\/landing|order\/cart\/share|bff-api.*(?:cart|bag)|cart.*(?:info|list|detail|get)/i.test(uu);
      if (!isRelevant) return;
      if (!isRelevant) return;
      window.__ysApiEntries.push({ url: uu, text: text });
      if (window.__ysApiEntries.length > 28) window.__ysApiEntries.shift();
    } catch (_) {}
  }

  try {
    if (!window.__ysBridgeNetHooked) {
      window.__ysBridgeNetHooked = true;
      var origFetch = window.fetch;
      if (origFetch) {
        window.fetch = function () {
          var arg = arguments[0];
          var reqUrl = (arg && arg.url) ? arg.url : String(arg || '');
          return origFetch.apply(this, arguments).then(function (resp) {
            try {
              if (resp && resp.clone) {
                resp.clone().text().then(function (t) {
                  storeApiEntry(reqUrl, t);
                }).catch(function () {});
              }
            } catch (_) {}
            return resp;
          });
        };
      }
      var origOpen = XMLHttpRequest.prototype.open;
      var origSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (method, url) {
        this.__ysReqUrl = url;
        return origOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function () {
        var xhr = this;
        try {
          xhr.addEventListener('load', function () {
            storeApiEntry(xhr.__ysReqUrl || '', xhr.responseText);
          });
        } catch (_) {}
        return origSend.apply(this, arguments);
      };
    }
  } catch (_) {}

  var DEFAULT_CFG = {
    hideSelectors: [
      '[class*="checkout-btn"]',
      '[data-testid*="checkout"]',
      '.c-cart-checkout-btn',
      '.cart-checkout-btn',
      'button[class*="go-checkout"]'
    ],
    cartItemSelectors: [
      '[class*="cart-item"]',
      '[class*="goods-item"]',
      '[class*="share-cart"] [class*="item"]',
      '[class*="share-cart"] [class*="goods"]',
      '[class*="cart-share"] [class*="item"]',
      '[class*="cart-share"] [class*="goods"]',
      '[class*="share-goods"]',
      '[class*="bag-item"]',
      '[data-testid*="cart-item"]',
      '[data-goods-id]',
      '.bsc-cart-item'
    ],
    otherItemsKeywords: ['عناصر أخرى', 'other items', 'غير مؤهل', 'excluded'],
    couponInputSelectors: [
      'input[name*="coupon" i]',
      'input[id*="coupon" i]',
      'input[placeholder*="كوبون"]',
      'input[placeholder*="coupon" i]',
      'input[placeholder*="promo" i]',
      'input[placeholder*="قسيم"]'
    ],
    couponApplySelectors: [
      'button[class*="coupon" i]',
      'button[data-testid*="coupon" i]',
      '.coupon-apply-btn'
    ]
  };

  function getCfg() {
    var remote = window.__YS_BRIDGE_CONFIG__ || {};
    return {
      hideSelectors: Array.isArray(remote.hideSelectors) && remote.hideSelectors.length
        ? remote.hideSelectors : DEFAULT_CFG.hideSelectors,
      cartItemSelectors: Array.isArray(remote.cartItemSelectors) && remote.cartItemSelectors.length
        ? remote.cartItemSelectors : DEFAULT_CFG.cartItemSelectors,
      otherItemsKeywords: Array.isArray(remote.otherItemsKeywords) && remote.otherItemsKeywords.length
        ? remote.otherItemsKeywords : DEFAULT_CFG.otherItemsKeywords,
      couponInputSelectors: Array.isArray(remote.couponInputSelectors) && remote.couponInputSelectors.length
        ? remote.couponInputSelectors : DEFAULT_CFG.couponInputSelectors,
      couponApplySelectors: Array.isArray(remote.couponApplySelectors) && remote.couponApplySelectors.length
        ? remote.couponApplySelectors : DEFAULT_CFG.couponApplySelectors
    };
  }

  function injectHideCheckoutStyle() {
    try {
      if (document.getElementById('ys-hide-checkout-style')) return;
      var cfg = getCfg();
      var style = document.createElement('style');
      style.id = 'ys-hide-checkout-style';
      var selectors = cfg.hideSelectors.map(function (s) {
        return s + ':not([data-ys-allowed="1"])';
      }).join(', ');
      style.textContent = selectors + ' { display: none !important; visibility: hidden !important; pointer-events: none !important; }';
      (document.head || document.documentElement).appendChild(style);
    } catch (_) {}
  }

  function hideCheckoutButtonsDom() {
    try {
      var btns = document.querySelectorAll('button, a[role="button"], div[role="button"]');
      for (var i = 0; i < btns.length; i++) {
        var el = btns[i];
        if (!el || el.getAttribute('data-ys-allowed') === '1') continue;
        var txt = (el.innerText || el.textContent || '').trim().toLowerCase();
        if (!txt) continue;
        if (
          txt === 'checkout' ||
          txt === 'الدفع' ||
          txt === 'إتمام الطلب' ||
          txt === 'شراء الآن' ||
          txt.indexOf('checkout now') !== -1 ||
          txt.indexOf('proceed to checkout') !== -1
        ) {
          el.style.setProperty('display', 'none', 'important');
        }
      }
    } catch (_) {}
  }

  function parseSarPrice(rawText) {
    if (rawText === null || rawText === undefined) return 0;
    if (typeof rawText === 'number') {
      return isFinite(rawText) && rawText > 0 && rawText < 50000 ? Math.round(rawText * 100) / 100 : 0;
    }
    if (typeof rawText === 'object') {
      var nested = rawText.amount !== undefined ? rawText.amount
        : (rawText.price !== undefined ? rawText.price
        : (rawText.value !== undefined ? rawText.value
        : (rawText.amountWithSymbol !== undefined ? rawText.amountWithSymbol : '')));
      return parseSarPrice(nested);
    }
    var rawStr = String(rawText);
    if (/%|٪/.test(rawStr)) return 0;
    var cleaned = rawStr
      .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 1632); })
      .replace(/,/g, '');
    var m = cleaned.match(/(\d+(?:\.\d{1,2})?)/);
    var val = m ? parseFloat(m[1]) || 0 : 0;
    return val > 0 && val < 50000 ? Math.round(val * 100) / 100 : 0;
  }

  function extractGoodsIdAndSku(el) {
    var out = { goodsId: '', sku: '', productUrl: '' };
    if (!el) return out;
    var gAttrs = ['data-goods-id', 'data-goodsid', 'data-goods_id', 'data-id'];
    for (var i = 0; i < gAttrs.length; i++) {
      var gv = el.getAttribute(gAttrs[i]);
      if (gv && /^\d{5,}$/.test(gv.trim())) {
        out.goodsId = gv.trim();
        break;
      }
    }
    var sAttrs = ['data-sku', 'data-sku-code', 'data-goods-sn'];
    for (var j = 0; j < sAttrs.length; j++) {
      var sv = el.getAttribute(sAttrs[j]);
      if (sv && sv.trim()) {
        out.sku = sv.trim();
        break;
      }
    }
    var link = el.querySelector('a[href*="-p-"], a[href*="pdsearch/"]');
    if (link && link.href) {
      out.productUrl = link.href;
      var m = link.href.match(/(?:-p-|pdsearch\/)(\d{5,})/);
      if (m && !out.goodsId) out.goodsId = m[1];
    }
    if (!out.sku) out.sku = out.goodsId || '';
    return out;
  }

  function extractNodeImage(node) {
    if (!node) return '';
    var imgs = node.querySelectorAll('img');
    for (var i = 0; i < imgs.length; i++) {
      var im = imgs[i];
      var src = im.getAttribute('src') || im.getAttribute('data-src') || im.getAttribute('data-lazy-src') || '';
      src = src.trim();
      if (!src || src.indexOf('data:') === 0) continue;
      if (/logo|icon|placeholder|blank|transparent/i.test(src)) continue;
      if (src.indexOf('//') === 0) src = 'https:' + src;
      return src;
    }
    return '';
  }

  function pickLiveAndRetailPrice(node) {
    var liveSelectors = [
      '[class*="sale-price"]',
      '[class*="discount-price"]',
      '[class*="special-price"]',
      '[class*="promo-price"]',
      '[class*="actual-price"]',
      '[class*="unit-price"]',
      '[class*="current-price"]',
      '[data-testid*="price"]',
      '[class*="price"]:not([class*="origin"]):not([class*="retail"]):not([class*="del"])'
    ];
    var candidates = [];
    for (var i = 0; i < liveSelectors.length; i++) {
      var els = node.querySelectorAll(liveSelectors[i]);
      for (var j = 0; j < els.length; j++) {
        var el = els[j];
        var cls = (el.className || '').toString().toLowerCase();
        var tag = (el.tagName || '').toLowerCase();
        if (tag === 'del' || tag === 's' || cls.indexOf('origin') !== -1 || cls.indexOf('retail') !== -1 || cls.indexOf('line-through') !== -1 || cls.indexOf('save') !== -1) {
          continue;
        }
        var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
        if (cs && cs.textDecorationLine && cs.textDecorationLine.indexOf('line-through') !== -1) {
          continue;
        }
        var elTxt = String(el.innerText || el.textContent || '').trim();
        if (!elTxt || /%|٪|وفّر|وفر|توفير|خصم|كوبون|قسيم|save|saving|\boff\b|coupon/i.test(elTxt)) {
          continue;
        }
        var p = parseSarPrice(elTxt);
        if (p > 0 && p < 50000) candidates.push(p);
      }
    }
    var retail = 0;
    var delEls = node.querySelectorAll('del, s, [class*="origin-price"], [class*="retail-price"], [class*="old-price"]');
    for (var k = 0; k < delEls.length; k++) {
      var rp = parseSarPrice(delEls[k].innerText || delEls[k].textContent);
      if (rp > retail && rp < 50000) retail = rp;
    }
    var livePrice = candidates.length > 0 ? Math.min.apply(null, candidates) : 0;
    if (livePrice <= 0) {
      var fallbackEl = node.querySelector('[class*="price"], [data-testid*="price"]');
      livePrice = parseSarPrice(fallbackEl ? fallbackEl.innerText : node.innerText);
    }
    return {
      priceSar: livePrice,
      retailPriceSar: retail > livePrice ? retail : 0
    };
  }

  function isExcludedSection(el, keywords) {
    var cur = el;
    var depth = 0;
    while (cur && depth < 6) {
      var cls = (cur.className || '').toString().toLowerCase();
      var txt = (cur.getAttribute('data-section') || cur.getAttribute('aria-label') || '').toLowerCase();
      if (cls.indexOf('other') !== -1 || cls.indexOf('ineligible') !== -1) return true;
      for (var i = 0; i < keywords.length; i++) {
        var kw = String(keywords[i]).toLowerCase();
        if (txt.indexOf(kw) !== -1) return true;
      }
      var heading = cur.querySelector('h2, h3, .section-title, [class*="group-title"]');
      if (heading) {
        var ht = (heading.innerText || '').toLowerCase();
        for (var j = 0; j < keywords.length; j++) {
          if (ht.indexOf(String(keywords[j]).toLowerCase()) !== -1) return true;
        }
      }
      cur = cur.parentElement;
      depth++;
    }
    return false;
  }

  function normalizeImgUrl(src) {
    var s = String(src || '').trim();
    if (!s) return '';
    if (s.indexOf('//') === 0) return 'https:' + s;
    return s;
  }

  function pickJsonLiveAndRetailPrice(obj) {
    if (!obj || typeof obj !== 'object') return { priceSar: 0, retailPriceSar: 0 };
    var liveKeys = [
      'estimatedPrice', 'estimated_price', 'estimatePrice', 'finalPrice', 'final_price',
      'actualPrice', 'actual_price', 'cartPrice', 'cart_price',
      'salePrice', 'sale_price', 'showUnitPriceInfo', 'priceData',
      'promotionPrice', 'promotion_price', 'specialPrice', 'special_price',
      'unitPrice', 'unit_price',
      'sku_sale_price', 'skuSalePrice', 'goods_price', 'goodsPrice',
      'priceInfo', 'price', 'discountPrice', 'discount_price'
    ];
    var retailKeys = [
      'retailPrice', 'retail_price', 'originPrice', 'origin_price',
      'marketPrice', 'market_price', 'originalPrice', 'original_price'
    ];
    var live = 0;
    for (var i = 0; i < liveKeys.length; i++) {
      var val = obj[liveKeys[i]];
      if (!val) continue;
      if (typeof val === 'object') {
        var nestedLive = parseSarPrice(val.estimatedPrice || val.estimatePrice || val.finalPrice || val.actualPrice || val.unitPrice || val.salePrice || val.promotionPrice || val.specialPrice || val.amount || val.price || val.amountWithSymbol);
        if (nestedLive > 0) { live = nestedLive; break; }
      } else {
        var directLive = parseSarPrice(val);
        if (directLive > 0) { live = directLive; break; }
      }
    }
    var retail = 0;
    for (var j = 0; j < retailKeys.length; j++) {
      var rval = obj[retailKeys[j]];
      if (!rval) continue;
      var parsedRetail = parseSarPrice(rval);
      if (parsedRetail > retail) retail = parsedRetail;
    }
    if (live <= 0 && retail > 0) live = retail;
    return {
      priceSar: live,
      retailPriceSar: retail > live ? retail : 0
    };
  }

  function extractAttrColorSize(obj) {
    var color = String(obj.color || obj.colorName || '').trim();
    var size = String(obj.size || obj.sizeName || '').trim();
    var attrs = obj.sku_sale_attr || obj.saleAttr || obj.sale_attr || obj.attrList || obj.props || obj.goodsAttr || obj.goods_attr;
    if (Array.isArray(attrs)) {
      for (var i = 0; i < attrs.length; i++) {
        var a = attrs[i];
        if (!a || typeof a !== 'object') continue;
        var k = String(a.attr_name || a.attrName || a.name || '').toLowerCase();
        var v = String(a.attr_value_name || a.attrValueName || a.value || a.attr_value || '').trim();
        if (!v) continue;
        if (!color && (/color|لون/.test(k) || i === 0)) color = v;
        else if (!size && (/size|مقاس/.test(k) || i === 1)) size = v;
      }
    } else if (typeof attrs === 'string' && attrs.trim()) {
      var parts = attrs.trim().split(/\s*[\/|،]\s*/).filter(Boolean);
      if (!color && parts.length >= 2) color = parts[0];
      if (!size) size = parts.length >= 2 ? parts[1] : parts[0];
    }
    return { color: color.slice(0, 40), size: size.slice(0, 40) };
  }

  function extractItemsFromApiPayloads() {
    var rawSources = [];
    var curPath = String((window.location && window.location.pathname) || "").toLowerCase();
    var curHref = String((window.location && window.location.href) || "").toLowerCase();
    var onCartBagPage = curPath.indexOf("/cart/share") === -1 && /\/cart(?:$|[/?#])/.test(curHref);

    function pushEntry(url, text, fallbackScore) {
      if (!text) return;
      var uStr = String(url || "");
      if (/recommend|guess|similar|related|also[_-]?like|history|recent|browse|discover|feed|hot[_-]?sale|banner|track|rec[_-]?list/i.test(uStr)) {
        return;
      }
      var isShareCart = /cart\/share\/landing|order\/cart\/share/i.test(uStr);
      var isCartApi = /bff-api.*(?:cart|bag)|cart\/(?:info|list|detail|get|show)/i.test(uStr);
      // On /ar/cart, NEVER reuse cached /cart/share/landing payloads — read only fresh cart/bag API or live DOM
      if (onCartBagPage && isShareCart) return;
      // On shared landing, NEVER mix accumulated browser cart/info into shared cart extraction
      var isSharedLandingUrl = curPath.indexOf("/cart/share") !== -1 || curHref.indexOf("/cart/share") !== -1 || curHref.indexOf("group_id=") !== -1;
      if (isSharedLandingUrl && isCartApi && !isShareCart) return;
      var seq = rawSources.length;
      var score = onCartBagPage
        ? (isCartApi ? 5 : (fallbackScore || 1))
        : (isShareCart ? 10 : (isCartApi ? 3 : (fallbackScore || 1)));
      rawSources.push({ score: score, seq: seq, isShareCart: isShareCart, isAuthoritative: isShareCart || isCartApi, data: text });
    }

    var ysList = window.__ysApiEntries || [];
    for (var i = 0; i < ysList.length; i++) pushEntry(ysList[i].url, ysList[i].text, 1);
    var selooEntries = window.__selooApiEntries || [];
    for (var j = 0; j < selooEntries.length; j++) pushEntry(selooEntries[j].url, selooEntries[j].text, 1);
    var selooLegacy = window.__selooApi || [];
    for (var k = 0; k < selooLegacy.length; k++) pushEntry('', selooLegacy[k], 1);

    try {
      if (window.__INITIAL_STATE__) rawSources.push({ score: 2, seq: rawSources.length, isShareCart: false, isAuthoritative: false, data: window.__INITIAL_STATE__ });
      if (window.__NEXT_DATA__) rawSources.push({ score: 2, seq: rawSources.length, isShareCart: false, isAuthoritative: false, data: window.__NEXT_DATA__ });
      var nextScript = document.getElementById('__NEXT_DATA__');
      if (nextScript && nextScript.textContent) rawSources.push({ score: 2, seq: rawSources.length, isShareCart: false, isAuthoritative: false, data: nextScript.textContent });
    } catch (_) {}

    // Prioritize latest exclusive share/landing first (never accumulate stale or /cart responses)
    rawSources.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return b.seq - a.seq;
    });

    var extracted = [];
    var seenKeys = {};

    function isNonCartKeyName(keyName) {
      if (!keyName) return false;
      return /(?:recommend|guess[_-]?you|guess|also[_-]?like|you[_-]?may|similar|related|history|browse|recent|suggest|ranking|feed|discover|hot[_-]?(?:goods|products|sale)|flash|banner|rec[_-]?list|may[_-]?like|wishlist|favorite|collect|cross[_-]?sell|upsell|add[_-]?on|outofstock|soldout|invalid[_-]?(?:goods|list|products|items))/i.test(String(keyName));
    }

    function isCartBranchKeyName(keyName) {
      if (!keyName) return false;
      return /(?:normalProducts|normal_products|otherProducts|other_products|cartList|cart_list|validList|valid_list|goodsList|goods_list|productList|product_list|shareGoods|share_goods|groupGoods|group_goods|cartGoods|cart_goods|bagList|bag_list|skuList|sku_list|orderItems|order_items|shareInfo|cartInfo|cart_info|groupList|group_list|storeList|store_list|shopList|shop_list|packageList|package_list|cartItems|cart_items|selectedGoods|cartData)/i.test(String(keyName));
    }

    function isExcludedKeyName(keyName) {
      if (!keyName) return false;
      return /(?:^|_)(?:other_?(?:products|goods|items|list)|ineligible|invalid_?(?:products|goods|items)|un_?coupon|no_?coupon|cant_?coupon|excluded_?(?:products|goods|items)|coupon_?excluded)(?:$|_)/i.test(String(keyName));
    }

    function walk(node, depth, inExcludedBranch, inCartBranch) {
      if (!node || typeof node !== 'object' || depth > 11 || extracted.length > 200) return;
      if (Array.isArray(node)) {
        for (var idx = 0; idx < node.length; idx++) walk(node[idx], depth + 1, Boolean(inExcludedBranch), Boolean(inCartBranch));
        return;
      }

      var rawGid = node.goods_id || node.goodsId || node.goodsID;
      var gid = rawGid ? String(rawGid).replace(/\D/g, '') : '';
      var title = String(node.goods_name || node.goodsName || node.goodsTitle || node.goods_title || node.title || '').trim();
      var priceInfo = pickJsonLiveAndRetailPrice(node);

      if (inCartBranch && gid.length >= 5 && title && priceInfo.priceSar > 0) {
        var sku = String(node.sku_code || node.skuCode || node.goods_sn || node.goodsSn || node.sku || gid).trim();
        var qtyRaw = parseInt(node.quantity || node.buyCount || node.goods_num || node.qty || node.count || 1, 10);
        var qty = (!isNaN(qtyRaw) && qtyRaw > 0 && qtyRaw < 100) ? qtyRaw : 1;
        var cs = extractAttrColorSize(node);
        var variantSig = (sku && sku !== gid) ? sku : (cs.color.toLowerCase() + '|' + cs.size.toLowerCase());
        var dedupeKey = gid + '|' + variantSig;
        if (!seenKeys[dedupeKey]) {
          seenKeys[dedupeKey] = true;
          var img = normalizeImgUrl(node.goods_img || node.goodsImg || node.goodsThumb || node.goods_thumb || node.imageUrl || node.img || '');
          var pUrl = String(node.goods_url || node.goodsUrl || node.productUrl || '').trim();
          var baseOrigin = (window.location && window.location.origin && window.location.origin.indexOf('shein.com') !== -1)
            ? window.location.origin
            : 'https://m.shein.com';
          if (pUrl && pUrl.indexOf('/') === 0) pUrl = baseOrigin + pUrl;
          if (!pUrl) pUrl = 'https://m.shein.com/ar/pdsearch/' + gid + '/';
          var hasExplicitFalse =
            node.isCouponEligible === false ||
            node.canUseCoupon === false ||
            node.can_use_coupon === false ||
            node.can_use_coupon === 0 ||
            node.useCouponFlag === 0 ||
            node.use_coupon_flag === 0 ||
            node.isSupportCoupon === false ||
            node.is_support_coupon === false ||
            node.supportCoupon === false ||
            node.couponDisabled === true ||
            node.isOther === true ||
            node.is_other === true;
          var eligible = !inExcludedBranch && !hasExplicitFalse;
          var rawStock = Number(node.stock ?? node.leftStock ?? node.left_stock ?? node.stockNum ?? node.stock_num ?? node.goods_stock ?? NaN);
          var stockTagText = String(node.stockTips || node.stock_tips || node.stockText || node.stock_text || node.lowStockText || node.tagText || '').trim();
          var isLimitedStock =
            node.lowStock === true ||
            node.low_stock === true ||
            node.isLowStock === true ||
            node.is_low_stock === true ||
            node.almostGone === true ||
            (Number.isFinite(rawStock) && rawStock > 0 && rawStock <= 5) ||
            /محدود|أوشك|نفاد|باقي|only\s*\d+\s*left|almost\s*gone|low\s*stock|few\s*left/i.test(stockTagText);
          extracted.push({
            goodsId: gid,
            sku: sku,
            skuLast4: sku.length > 4 ? sku.slice(-4) : sku,
            title: title.slice(0, 180),
            imageUrl: img,
            productUrl: pUrl,
            color: cs.color,
            size: cs.size,
            qty: qty,
            cartPriceSar: priceInfo.priceSar,
            retailPriceSar: priceInfo.retailPriceSar,
            isCouponEligible: eligible,
            isLimitedStock: isLimitedStock,
            stockHint: stockTagText.slice(0, 80)
          });
        }
        // Do not recurse into child sub-objects of an extracted product item
        return;
      }

      var keys = Object.keys(node);
      for (var m = 0; m < keys.length; m++) {
        var kName = keys[m];
        if (isNonCartKeyName(kName)) continue;
        var val = node[kName];
        if (val && typeof val === 'object') {
          walk(
            val,
            depth + 1,
            Boolean(inExcludedBranch || isExcludedKeyName(kName)),
            Boolean(inCartBranch || isCartBranchKeyName(kName))
          );
        }
      }
    }

    var gotAuthoritative = false;
    var gotExclusiveShare = false;
    for (var s = 0; s < rawSources.length; s++) {
      if (gotExclusiveShare) break;
      if (gotAuthoritative && !rawSources[s].isAuthoritative) break;
      try {
        var raw = rawSources[s].data;
        var parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        var beforeLen = extracted.length;
        walk(parsed, 0, false, false);
        if (rawSources[s].isShareCart && extracted.length > beforeLen) {
          gotExclusiveShare = true;
          gotAuthoritative = true;
          break;
        }
        if (rawSources[s].isAuthoritative && extracted.length > beforeLen) {
          gotAuthoritative = true;
        }
      } catch (_) {}
    }

    return extracted;
  }

  function isRecommendationSection(el) {
    var cur = el;
    var depth = 0;
    var recAttrRe = /recommend|recommand|guess|similar|related|also[-_]?like|you[-_]?may|hot[-_]?sale|history|recent|browse|discover|feed|rec[-_]?list|rec[-_]?wrap|swiper|carousel|like[-_]?list/i;
    var recTextRe = /قد يعجبك|توصيات|مقترح|مقترحات|منتجات مشابهة|شاهدت مؤخراً|وصل حديثاً|الأكثر مبيعاً|you may also like|guess you like|recommend|similar|related|recently viewed|frequently bought/i;
    while (cur && depth < 8) {
      var cls = (cur.className || '').toString();
      var cid = (cur.id || '').toString();
      var sec = (cur.getAttribute && (cur.getAttribute('data-section') || cur.getAttribute('aria-label') || cur.getAttribute('data-testid'))) || '';
      if (recAttrRe.test(cls + ' ' + cid + ' ' + sec)) return true;
      var heading = cur.querySelector ? cur.querySelector('h1, h2, h3, h4, [class*="section-title" i], [class*="group-title" i], [class*="module-title" i]') : null;
      if (heading) {
        var ht = (heading.innerText || '').trim();
        if (ht && ht.length < 120 && recTextRe.test(ht)) return true;
      }
      cur = cur.parentElement;
      depth++;
    }
    return false;
  }

  function countDistinctGoodsIdsInside(node) {
    if (!node || !node.querySelectorAll) return 0;
    var ids = {};
    var count = 0;
    var els = node.querySelectorAll('[data-goods-id], [data-goodsid], a[href*="-p-"], a[href*="pdsearch/"]');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var g = el.getAttribute('data-goods-id') || el.getAttribute('data-goodsid') || '';
      if (!g && el.href) {
        var m = el.href.match(/(?:-p-|pdsearch\/)(\d{5,})/);
        if (m) g = m[1];
      }
      g = String(g || '').replace(/\D/g, '');
      if (g.length >= 5 && !ids[g]) {
        ids[g] = true;
        count++;
        if (count > 2) return count;
      }
    }
    return count;
  }

  function extractFromDom(cfg) {
    var seen = {};
    var seenTitlePrice = {};
    var capturedNodes = [];
    var items = [];

    function overlapsCaptured(node) {
      for (var i = 0; i < capturedNodes.length; i++) {
        var prev = capturedNodes[i];
        if (prev === node || prev.contains(node) || node.contains(prev)) return true;
      }
      return false;
    }

    function inspectNode(node) {
      if (!node || node.nodeType !== 1) return;
      if (overlapsCaptured(node)) return;
      if (isRecommendationSection(node)) return;
      if (countDistinctGoodsIdsInside(node) > 2) return;
      try {
        var rect = node.getBoundingClientRect ? node.getBoundingClientRect() : null;
        if (rect && (rect.width < 40 || rect.height < 40)) return;
      } catch (_) {}

      var titleEl = node.querySelector('[class*="title"], [class*="name"], a[title]');
      var qtyEl = node.querySelector('input[type="number"], [class*="qty-num"], [class*="quantity"], [class*="count"]');
      var sizeEl = node.querySelector('[class*="size"], [class*="attr"], [class*="spec"], [class*="sku"]');
      var title = ((titleEl && (titleEl.getAttribute('title') || titleEl.innerText)) || '').trim();
      if (!title) {
        var linkTextEl = node.querySelector('a[href*="-p-"], a[href*="pdsearch/"]');
        if (linkTextEl) title = (linkTextEl.innerText || linkTextEl.getAttribute('title') || '').trim();
      }
      var priceInfo = pickLiveAndRetailPrice(node);
      var priceSar = priceInfo.priceSar;
      if (!title || title.length < 4 || priceSar <= 0) return;

      var idInfo = extractGoodsIdAndSku(node);
      var sku = idInfo.sku || ('YS-' + (items.length + 1));
      var goodsId = idInfo.goodsId || '';
      var normTitle = title.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 60);

      var qty = 1;
      if (qtyEl) {
        var qv = parseInt(qtyEl.value || qtyEl.innerText || '1', 10);
        if (!isNaN(qv) && qv > 0 && qv < 100) qty = qv;
      }

      var attrText = sizeEl ? (sizeEl.innerText || '').trim().slice(0, 60) : '';
      var attrParts = attrText.split(/\s*[\/|،]\s*/).filter(Boolean);
      var color = attrParts.length >= 2 ? attrParts[0] : '';
      var size = attrParts.length >= 2 ? attrParts[1] : attrText;

      var variantSig = (sku && sku !== goodsId && sku.indexOf('YS-') !== 0)
        ? sku
        : (color.toLowerCase() + '|' + size.toLowerCase());
      var dedupeKey = (goodsId || normTitle) + '|' + variantSig;
      var tpKey = normTitle + '|' + priceSar;
      if (seen[dedupeKey] || seenTitlePrice[tpKey]) return;
      seen[dedupeKey] = true;
      seenTitlePrice[tpKey] = true;
      capturedNodes.push(node);

      var eligible = !isExcludedSection(node, cfg.otherItemsKeywords);
      var nodeFullText = String(node.innerText || '');
      var domLowStockMatch = nodeFullText.match(/(?:الكمية\s*محدودة|أوشكت\s*على\s*النفاد|متبقي\s*\d+\s*فقط|باقي\s*\d+|only\s*\d+\s*left|low\s*stock|almost\s*(?:gone|sold\s*out)|few\s*left)/i);
      items.push({
        goodsId: goodsId,
        sku: sku,
        skuLast4: sku.length > 4 ? sku.slice(-4) : sku,
        title: title.slice(0, 180),
        imageUrl: extractNodeImage(node),
        productUrl: idInfo.productUrl || '',
        color: color.slice(0, 40),
        size: size.slice(0, 40),
        qty: qty,
        cartPriceSar: priceSar,
        retailPriceSar: priceInfo.retailPriceSar || 0,
        isCouponEligible: eligible,
        isLimitedStock: Boolean(domLowStockMatch),
        stockHint: domLowStockMatch ? String(domLowStockMatch[0]).slice(0, 80) : ''
      });
    }

    for (var s = 0; s < cfg.cartItemSelectors.length; s++) {
      var nodes = document.querySelectorAll(cfg.cartItemSelectors[s]);
      for (var i = 0; i < nodes.length; i++) inspectNode(nodes[i]);
    }

    // Fallback for /cart/share/landing obfuscated React CSS modules
    if (items.length === 0) {
      var productLinks = document.querySelectorAll('a[href*="-p-"], a[href*="pdsearch/"]');
      for (var k = 0; k < productLinks.length; k++) {
        var card = productLinks[k].closest('li, article, [role="listitem"], div[class]');
        if (card) inspectNode(card);
      }
    }

    return items;
  }

  function postBridge(action, payload) {
    try {
      if (window.flutter_inappwebview && typeof window.flutter_inappwebview.callHandler === 'function') {
        window.flutter_inappwebview.callHandler('YemenSelooBridge', {
          action: action,
          payload: payload
        });
      }
    } catch (_) {}
  }

  function readCookieValue(name) {
    try {
      var m = String(document.cookie || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
      return m ? decodeURIComponent(m[1]).trim() : '';
    } catch (_) {
      return '';
    }
  }

  function isSaudiHostOrMobileAr(host, path) {
    var h = String(host || '').toLowerCase();
    var p = String(path || '').toLowerCase();
    if (h.indexOf('ar.shein.com') !== -1 || h.indexOf('sa.shein.com') !== -1) return true;
    if ((h === 'm.shein.com' || h.indexOf('m.shein.com') !== -1 || h === 'www.shein.com') &&
        (p === '/ar' || p.indexOf('/ar/') === 0)) {
      return true;
    }
    return false;
  }

  function detectCurrencyFromText(txt) {
    var raw = String(txt || "");
    if (!raw) return "";
    var s = raw.toUpperCase();
    if (/\bBHD\b|\bBD\s*\d|\d\s*BD\b|د\.ب/.test(s)) return "BHD";
    if (raw.indexOf("\uFDFC") !== -1 || /\bSAR\b|\bSR\b|ر\.س|ريال\s*سعودي/.test(s)) return "SAR";
    if (/\bAED\b|د\.إ/.test(s)) return "AED";
    if (/\bKWD\b|د\.ك/.test(s)) return "KWD";
    if (/\bOMR\b|ر\.ع/.test(s)) return "OMR";
    if (/\bQAR\b|ر\.ق/.test(s)) return "QAR";
    if (/\bYER\b|ر\.ي|ريال\s*يمني/.test(s)) return "YER";
    if (/\bUSD\b|\bUS\$/.test(s) || /(?:^|\s)\$\s*\d/.test(s)) return "USD";
    if (/\bEUR\b|€/.test(s)) return "EUR";
    if (/\bGBP\b|£/.test(s)) return "GBP";
    return "";
  }

  function detectCountryFromText(txt) {
    var s = String(txt || "").toLowerCase();
    if (!s) return "";
    if (/\bbahrain\b|البحرين|\bbh\b/.test(s)) return "Bahrain";
    if (/united\s*states|\busa\b|أمريكا|الولايات المتحدة/.test(s)) return "United States";
    if (/united\s*arab\s*emirates|\buae\b|الإمارات/.test(s)) return "UAE";
    if (/\bkuwait\b|الكويت/.test(s)) return "Kuwait";
    if (/\boman\b|سلطنة\s*عمان|عُمان/.test(s)) return "Oman";
    if (/\bqatar\b|قطر/.test(s)) return "Qatar";
    if (/\begypt\b|مصر/.test(s)) return "Egypt";
    if (/\bjordan\b|الأردن/.test(s)) return "Jordan";
    if (/saudi|السعودية|المملكة العربية السعودية|\bksa\b|\bsa\b/.test(s)) return "السعودية";
    return "";
  }

  function mapCountryIdToName(cid) {
    var id = String(cid || "").trim();
    if (!id) return "";
    if (id === "187") return "السعودية";
    if (id === "17") return "Bahrain";
    if (id === "228") return "UAE";
    if (id === "117") return "Kuwait";
    if (id === "165") return "Oman";
    if (id === "178") return "Qatar";
    if (id === "63") return "Egypt";
    if (id === "108") return "Jordan";
    return "";
  }

  window.ysForceSaudiCurrencyCookies = function () {
    try {
      var opts = "; path=/; max-age=2592000; SameSite=Lax";
      var pairs = [
        "currency=SAR",
        "cookie_currency=SAR",
        "app_currency=SAR",
        "country=SA",
        "cookie_country=SA",
        "localcountry=SA",
        "local_country=SA",
        "countryId=187",
        "language=ar",
        "LocalSite=ar"
      ];
      for (var i = 0; i < pairs.length; i++) {
        document.cookie = pairs[i] + opts + "; domain=.shein.com";
        document.cookie = pairs[i] + opts + "; domain=m.shein.com";
        document.cookie = pairs[i] + opts;
      }
      return JSON.stringify({ ok: true, href: String(window.location.href || "") });
    } catch (e) {
      return JSON.stringify({ ok: false, error: String(e) });
    }
  };

  window.ysDetectStoreRegion = function () {
    try {
      var host = String(window.location.hostname || "").toLowerCase();
      var href = String(window.location.href || "");
      var path = String(window.location.pathname || "").toLowerCase();
      var sp = new URLSearchParams(window.location.search || "");
      var isCartOrShare = path.indexOf("/cart") !== -1 || href.toLowerCase().indexOf("group_id=") !== -1;
      var gb = window.gbCommonInfo || window.gbRawData || {};
      var initState = window.__INITIAL_STATE__ || {};
      var stateAddr = initState.userAddressInfo ||
        (initState.commonInfo && initState.commonInfo.userAddressInfo) ||
        (initState.contextForSSR && initState.contextForSSR.userAddressInfo) ||
        initState.addressInfo ||
        {};
      var addrInfo = (gb.contextForSSR && gb.contextForSSR.userAddressInfo) ||
        gb.userAddressInfo ||
        (gb.commonInfo && gb.commonInfo.userAddressInfo) ||
        stateAddr ||
        {};

      var cookieCurrency = (readCookieValue("currency") || readCookieValue("cookie_currency") || readCookieValue("app_currency") || "").toUpperCase();
      var cookieCountry = readCookieValue("cookie_country") || readCookieValue("country") || readCookieValue("local_country") || readCookieValue("localcountry") || readCookieValue("geo_country") || "";
      var cookieCountryId = readCookieValue("countryId") || readCookieValue("country_id") || "";
      var siteUid = (readCookieValue("site_uid") || "").toLowerCase();
      var paramCurrency = String(sp.get("currency") || "").toUpperCase();
      var paramCountry = String(sp.get("country") || sp.get("local_country") || "").toUpperCase();

      var gbCurrency = String(gb.currency || gb.currencyCode || initState.currency || "").toUpperCase();
      var gbCountryId = String(addrInfo.countryId || gb.countryId || initState.countryId || cookieCountryId || "").trim();
      var gbCountry = String(
        addrInfo.countryName ||
        addrInfo.displayAddress ||
        addrInfo.value ||
        gb.countryName ||
        gb.countryCode ||
        gb.siteCode ||
        initState.countryName ||
        initState.countryCode ||
        mapCountryIdToName(gbCountryId)
      );

      var headerAddrTexts = [];
      var addrNodes = document.querySelectorAll(
        ".area-selector-entrance, .header-address, .header-address__text, .header-location, " +
        ".footer-country, [aria-label=\"موقعك\"], [class*=\"area-selector\" i], " +
        "[class*=\"country-switch\" i], [class*=\"site-switch\" i], [data-testid*=\"country\" i]"
      );
      for (var a = 0; a < addrNodes.length && a < 12; a++) {
        var at = (addrNodes[a].innerText || addrNodes[a].getAttribute("aria-label") || "").trim();
        if (at && at.length <= 120) headerAddrTexts.push(at);
      }
      var headerAddrBlob = headerAddrTexts.join(" | ");

      var switcherTexts = [];
      var switcherNodes = document.querySelectorAll(
        ".area-selector-entrance, .header-address, .header-address__text, .footer-country, " +
        "[class*=\"country\" i], [class*=\"currency\" i], " +
        "[class*=\"site-switch\" i], [data-testid*=\"country\" i], [data-testid*=\"currency\" i]"
      );
      for (var i = 0; i < switcherNodes.length && i < 16; i++) {
        var t = (switcherNodes[i].innerText || switcherNodes[i].getAttribute("aria-label") || "").trim();
        if (t && t.length <= 140) switcherTexts.push(t);
      }
      var switcherBlob = switcherTexts.join(" | ");

      var priceTexts = [];
      var priceNodes = document.querySelectorAll("[class*=\"price\" i], [data-testid*=\"price\" i]");
      for (var p = 0; p < priceNodes.length && p < 16; p++) {
        var pt = (priceNodes[p].innerText || priceNodes[p].textContent || "").trim();
        if (pt && pt.length <= 48) priceTexts.push(pt);
      }
      var bodyTextRaw = (document.body && document.body.innerText) ? document.body.innerText : "";
      var bodyHead = bodyTextRaw.slice(0, 4000);
      var priceCurrency = detectCurrencyFromText(priceTexts.join(" ")) ||
        detectCurrencyFromText(switcherBlob) ||
        (bodyHead.indexOf("\uFDFC") !== -1 ? "SAR" : "");

      var detectedCurrency = priceCurrency || gbCurrency || cookieCurrency || paramCurrency || "";
      var hostCountry = "";
      if (host.indexOf("bh.") === 0 || path.indexOf("/bh/") === 0) hostCountry = "Bahrain";
      else if (host.indexOf("us.") === 0 || path.indexOf("/en-us/") === 0) hostCountry = "United States";
      else if (host.indexOf("ae.") === 0 || path.indexOf("/ae/") === 0) hostCountry = "UAE";
      else if (host.indexOf("kw.") === 0 || path.indexOf("/kw/") === 0) hostCountry = "Kuwait";
      else if (host.indexOf("om.") === 0 || path.indexOf("/om/") === 0) hostCountry = "Oman";
      else if (host.indexOf("qa.") === 0 || path.indexOf("/qa/") === 0) hostCountry = "Qatar";
      else if (host.indexOf("uk.") === 0) hostCountry = "UK";
      else if (host.indexOf("eur.") === 0) hostCountry = "Europe";

      var headerCountry = detectCountryFromText(headerAddrBlob);
      // Scan top-of-page text ONLY on cart/share pages (never on search/product pages where product titles live)
      var topBarCountry = isCartOrShare ? detectCountryFromText(bodyTextRaw.slice(0, 420)) : "";
      var gbDetectedCountry = detectCountryFromText(gbCountry);
      var switcherCountry = detectCountryFromText(switcherBlob);
      var cookieDetectedCountry = detectCountryFromText(cookieCountry);

      function isForeignCountryName(c) {
        return Boolean(c && c !== "السعودية" && c !== "SA");
      }

      var detectedCountry = hostCountry ||
        (isForeignCountryName(headerCountry) ? headerCountry : "") ||
        (isForeignCountryName(topBarCountry) ? topBarCountry : "") ||
        (isForeignCountryName(gbDetectedCountry) ? gbDetectedCountry : "") ||
        (isForeignCountryName(switcherCountry) ? switcherCountry : "") ||
        headerCountry ||
        gbDetectedCountry ||
        topBarCountry ||
        switcherCountry ||
        cookieDetectedCountry ||
        (paramCountry === "SA" ? "السعودية" : (paramCountry || ""));

      var isOfficialSaudiHost = isSaudiHostOrMobileAr(host, path);
      var isForeignDetectedCountry = isForeignCountryName(detectedCountry);

      if (!detectedCurrency && (isOfficialSaudiHost || cookieCurrency === "SAR") && !isForeignDetectedCountry) {
        detectedCurrency = "SAR";
      }
      if (!detectedCountry && (isOfficialSaudiHost || detectedCurrency === "SAR" || cookieCurrency === "SAR") && !hostCountry) {
        detectedCountry = "السعودية";
      }

      // If on m.shein.com/ar/ and visible currency is SAR/﷼ with no explicit Bahrain/foreign signal in country selector, always confirm Saudi Arabia
      if (isOfficialSaudiHost && detectedCurrency === "SAR" && !isForeignDetectedCountry) {
        detectedCountry = "السعودية";
      }

      var foreignHost = host.indexOf("shein.com") !== -1 &&
        host.indexOf("ar.shein.com") === -1 &&
        host.indexOf("sa.shein.com") === -1 &&
        host.indexOf("m.shein.com") === -1 &&
        host.indexOf("www.shein.com") === -1;

      var hasForeignCurrency = Boolean(detectedCurrency && detectedCurrency !== "SAR");
      var hasForeignCountry = isForeignCountryName(detectedCountry);
      var isConfirmedSaudi = (detectedCurrency === "SAR" && (!detectedCountry || detectedCountry === "السعودية" || detectedCountry === "SA"));

      var isSaudi = !foreignHost && !hasForeignCurrency && !hasForeignCountry &&
        (isOfficialSaudiHost || isConfirmedSaudi || cookieCurrency === "SAR" || siteUid.indexOf("sa") !== -1);

      return JSON.stringify({
        host: host,
        url: href,
        isSaudi: Boolean(isSaudi),
        detectedCountry: detectedCountry,
        detectedCurrency: detectedCurrency
      });
    } catch (e) {
      var h = String(window.location.hostname || "").toLowerCase();
      var pth = String(window.location.pathname || "").toLowerCase();
      return JSON.stringify({
        host: h,
        url: String(window.location.href || ""),
        isSaudi: isSaudiHostOrMobileAr(h, pth),
        detectedCountry: "",
        detectedCurrency: ""
      });
    }
  };

  function tryAutoSelectSaudiInDrawer() {
    try {
      var saudiPattern = /^(?:السعودية|المملكة العربية السعودية|saudi arabia|ksa)(?:\s*\(sar\))?$/i;
      var modalRoots = document.querySelectorAll(
        "[role=\"dialog\"], [class*=\"drawer\" i], [class*=\"modal\" i], [class*=\"popup\" i], " +
        "[class*=\"sheet\" i], [class*=\"country\" i], [class*=\"area\" i], [class*=\"address\" i]"
      );
      var clicked = false;
      for (var m = 0; m < modalRoots.length && !clicked; m++) {
        var root = modalRoots[m];
        if (!root || !root.querySelectorAll) continue;
        var opts = root.querySelectorAll("li, [role=\"option\"], [role=\"button\"], button, a, div, span, p");
        for (var i = 0; i < opts.length; i++) {
          var el = opts[i];
          var txt = (el.innerText || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
          if (!txt || txt.length > 65) continue;
          if (/bahrain|البحرين/i.test(txt)) continue;
          if (saudiPattern.test(txt) || (txt.indexOf("المملكة العربية السعودية") !== -1 && txt.length <= 42)) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
            el.click();
            clicked = true;
            break;
          }
        }
      }
      if (clicked) {
        setTimeout(function () {
          try {
            var confirms = document.querySelectorAll("button, [role=\"button\"]");
            for (var j = 0; j < confirms.length; j++) {
              var bt = (confirms[j].innerText || "").replace(/\s+/g, " ").trim();
              if (/^(?:تأكيد|حفظ|موافق|تم|confirm|save|apply|done)$/i.test(bt)) {
                confirms[j].click();
                break;
              }
            }
          } catch (_) {}
        }, 380);
      }
      return clicked;
    } catch (_) {
      return false;
    }
  }

  window.ysOpenCountrySettings = function () {
    try {
      var selectors = [
        ".area-selector-entrance",
        ".header-address",
        ".header-location",
        "[aria-label=\"موقعك\"]",
        "[class*=\"area-selector\" i]",
        "[class*=\"country-switch\" i]",
        "[class*=\"site-switch\" i]",
        "[class*=\"region-switch\" i]",
        "[class*=\"currency-switch\" i]",
        "[class*=\"country-select\" i]",
        "[data-testid*=\"country\" i]",
        "[data-testid*=\"region\" i]",
        "[data-testid*=\"currency\" i]",
        ".j-header-country",
        ".header-country",
        ".footer-country",
        "a[href*=\"country\"]",
        "button[aria-label*=\"country\" i]",
        "button[aria-label*=\"region\" i]",
        "button[aria-label*=\"الدولة\"]",
        "button[aria-label*=\"العملة\"]"
      ];
      for (var i = 0; i < selectors.length; i++) {
        var el = document.querySelector(selectors[i]);
        if (el && (el.offsetParent !== null || el.getBoundingClientRect().height > 0)) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          el.click();
          setTimeout(tryAutoSelectSaudiInDrawer, 450);
          setTimeout(tryAutoSelectSaudiInDrawer, 1000);
          return "CLICKED_SWITCHER";
        }
      }

      var regionPattern = /(bahrain|البحرين|saudi|السعودية|united states|kuwait|الكويت|oman|qatar|قطر|uae|الإمارات|country|region|currency|ship to|الدولة|البلد|العملة|الشحن إلى|bhd|sar|usd)/i;
      var candidates = document.querySelectorAll("header a, header button, footer a, footer button, nav a, nav button, [role=\"button\"], [class*=\"address\" i], [class*=\"location\" i]");
      for (var j = 0; j < candidates.length; j++) {
        var c = candidates[j];
        var txt = (c.innerText || c.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
        if (!txt || txt.length > 60) continue;
        if (regionPattern.test(txt)) {
          c.scrollIntoView({ behavior: "smooth", block: "center" });
          c.click();
          setTimeout(tryAutoSelectSaudiInDrawer, 450);
          setTimeout(tryAutoSelectSaudiInDrawer, 1000);
          return "CLICKED_TEXT";
        }
      }

      var menuBtn = document.querySelector(
        "[aria-label*=\"menu\" i], [aria-label*=\"القائمة\"], [data-testid*=\"menu\" i], [class*=\"menu-icon\" i], [class*=\"hamburger\" i]"
      );
      if (menuBtn) {
        menuBtn.click();
        setTimeout(function () {
          try {
            var drawerBtns = document.querySelectorAll("a, button, div[role=\"button\"], li");
            for (var k = 0; k < drawerBtns.length; k++) {
              var dt = (drawerBtns[k].innerText || "").trim();
              if (dt && dt.length <= 50 && /(country|region|currency|الدولة|البلد|العملة|bahrain|البحرين|saudi|السعودية|usd|bhd|sar)/i.test(dt)) {
                drawerBtns[k].scrollIntoView({ behavior: "smooth", block: "center" });
                drawerBtns[k].click();
                setTimeout(tryAutoSelectSaudiInDrawer, 450);
                break;
              }
            }
          } catch (_) {}
        }, 450);
        return "OPENED_MENU";
      }

      var footer = document.querySelector("footer");
      if (footer) {
        footer.scrollIntoView({ behavior: "smooth", block: "end" });
        return "SCROLLED_FOOTER";
      }
      return "FALLBACK";
    } catch (e) {
      return "FALLBACK";
    }
  };

  function normTitleKey(t) {
    return String(t || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 40);
  }

  function saveExpectedSharedGoodsIds(items) {
    try {
      var list = Array.isArray(items) ? items : [];
      var gids = [];
      var seen = {};
      var qtyByGid = {};
      var compactItems = [];
      for (var i = 0; i < list.length; i++) {
        var it = list[i];
        var g = String((it && it.goodsId) || "").replace(/\D/g, "");
        var q = Math.max(1, Math.min(99, parseInt((it && it.qty) || 1, 10) || 1));
        if (g.length >= 5) {
          qtyByGid[g] = q;
          compactItems.push(Object.assign({}, it));
          if (!seen[g]) {
            seen[g] = true;
            gids.push(g);
          }
        }
      }
      if (gids.length > 0) {
        var snapshot = { ts: Date.now(), groupId: currentShareGroupKey(), ids: gids, qtyByGid: qtyByGid, items: compactItems };
        window.__ysExpectedSharedGoodsIds = gids;
        window.__ysExpectedSharedSnapshot = snapshot;
        if (window.sessionStorage) {
          window.sessionStorage.setItem("ys_expected_gids", JSON.stringify({ ts: snapshot.ts, ids: gids, qtyByGid: qtyByGid }));
          try {
            window.sessionStorage.setItem("ys_expected_shared_v2", JSON.stringify(snapshot));
          } catch (_) {}
        }
      }
      return gids;
    } catch (_) {
      return [];
    }
  }

  function loadExpectedSharedSnapshot() {
    try {
      var snap = window.__ysExpectedSharedSnapshot || null;
      if (!snap && window.sessionStorage) {
        var raw2 = window.sessionStorage.getItem("ys_expected_shared_v2") || window.sessionStorage.getItem("ys_expected_gids");
        if (raw2) {
          var parsed = JSON.parse(raw2);
          if (parsed && Array.isArray(parsed.ids) && (!parsed.ts || (Date.now() - parsed.ts) < 1800000)) {
            snap = parsed;
          }
        }
      }
      if (!snap || !Array.isArray(snap.ids) || snap.ids.length === 0) return null;
      var map = {};
      for (var i = 0; i < snap.ids.length; i++) {
        var g = String(snap.ids[i] || "").replace(/\D/g, "");
        if (g.length >= 5) map[g] = true;
      }
      if (Object.keys(map).length === 0) return null;
      return { map: map, qtyByGid: snap.qtyByGid || {}, items: Array.isArray(snap.items) ? snap.items : [] };
    } catch (_) {
      return null;
    }
  }

  window.ysClearExpectedSharedSeed = function () {
    try {
      window.__ysExpectedSharedGoodsIds = null;
      window.__ysExpectedSharedSnapshot = null;
      if (window.sessionStorage) {
        window.sessionStorage.removeItem("ys_expected_gids");
        window.sessionStorage.removeItem("ys_expected_shared_v2");
      }
    } catch (_) {}
  };

  function buildLiveCartResult() {
    var cfg = getCfg();
    var domItems = extractFromDom(cfg);
    var apiItems = extractItemsFromApiPayloads();
    var curHref = String(window.location.href || "").toLowerCase();
    var curPath = String(window.location.pathname || "").toLowerCase();
    var isSharedLanding = curPath.indexOf("/cart/share") !== -1 || curHref.indexOf("/cart/share") !== -1 || curHref.indexOf("group_id=") !== -1;
    var isCartBag = !isSharedLanding && /\/cart(?:$|[/?#])/.test(curHref);
    var pageKind = isSharedLanding ? "share_landing" : (isCartBag ? "cart_bag" : "other");
    var items = [];

    if (isSharedLanding && apiItems.length > 0) {
      var domByGid = {};
      var domByTitle = {};
      for (var d = 0; d < domItems.length; d++) {
        if (domItems[d].goodsId) domByGid[domItems[d].goodsId] = domItems[d];
        var dt = normTitleKey(domItems[d].title);
        if (dt) domByTitle[dt] = domItems[d];
      }
      for (var a = 0; a < apiItems.length; a++) {
        var ai = Object.assign({}, apiItems[a]);
        var dm = (ai.goodsId && domByGid[ai.goodsId]) || domByTitle[normTitleKey(ai.title)];
        if (dm) {
          if (!ai.imageUrl && dm.imageUrl) ai.imageUrl = dm.imageUrl;
          if (!ai.productUrl && dm.productUrl) ai.productUrl = dm.productUrl;
        }
        items.push(ai);
      }
    } else if (domItems.length > 0 && apiItems.length > 0) {
      var apiByGid = {};
      var apiByTitle = {};
      var matchedApiKeys = {};
      for (var a2 = 0; a2 < apiItems.length; a2++) {
        var apiItem = apiItems[a2];
        if (apiItem.goodsId && !apiByGid[apiItem.goodsId]) apiByGid[apiItem.goodsId] = apiItem;
        var at = normTitleKey(apiItem.title);
        if (at && !apiByTitle[at]) apiByTitle[at] = apiItem;
      }
      for (var d2 = 0; d2 < domItems.length; d2++) {
        var di = Object.assign({}, domItems[d2]);
        var match = (di.goodsId && apiByGid[di.goodsId]) || apiByTitle[normTitleKey(di.title)] || null;
        if (match) {
          matchedApiKeys[(match.goodsId || "") + "|" + normTitleKey(match.title)] = true;
          if (!di.goodsId && match.goodsId) di.goodsId = match.goodsId;
          if (!di.imageUrl && match.imageUrl) di.imageUrl = match.imageUrl;
          if (!di.productUrl && match.productUrl) di.productUrl = match.productUrl;
          if (!di.sku || di.sku.indexOf("YS-") === 0) di.sku = match.sku;
          if (!di.color && match.color) di.color = match.color;
          if (!di.size && match.size) di.size = match.size;
          if (match.cartPriceSar > 0 && match.cartPriceSar < di.cartPriceSar) {
            di.cartPriceSar = match.cartPriceSar;
          }
        }
        items.push(di);
      }
      for (var r = 0; r < apiItems.length; r++) {
        var rem = apiItems[r];
        var rk = (rem.goodsId || "") + "|" + normTitleKey(rem.title);
        if (!matchedApiKeys[rk]) {
          items.push(rem);
        }
      }
    } else if (domItems.length > 0) {
      items = domItems;
    } else {
      items = apiItems;
    }

    if (isSharedLanding && items.length > 0) {
      saveExpectedSharedGoodsIds(items);
    } else if (isCartBag && items.length > 0) {
      var expectedSnap = loadExpectedSharedSnapshot();
      if (expectedSnap) {
        var filtered = items.filter(function (it) {
          return it.goodsId && expectedSnap.map[String(it.goodsId)];
        }).map(function (it) {
          var gid = String(it.goodsId || "");
          var expectedQty = expectedSnap.qtyByGid[gid];
          if (expectedQty && expectedQty > 0 && it.qty !== expectedQty) {
            return Object.assign({}, it, { qty: expectedQty });
          }
          return it;
        });
        if (filtered.length > 0) {
          items = filtered;
        } else if (expectedSnap.items.length > 0) {
          items = expectedSnap.items;
        }
      }
    }

    var totalEligibleSar = 0;
    var totalExcludedSar = 0;
    for (var i = 0; i < items.length; i++) {
      var lt = Math.round(items[i].cartPriceSar * (items[i].qty || 1) * 100) / 100;
      if (items[i].isCouponEligible !== false) totalEligibleSar += lt;
      else totalExcludedSar += lt;
    }

    var curHost = String(window.location.hostname || "").toLowerCase();
    var regionInfo = {
      isSaudi: isSaudiHostOrMobileAr(curHost, curPath),
      detectedCountry: "",
      detectedCurrency: ""
    };
    try {
      regionInfo = JSON.parse(window.ysDetectStoreRegion());
    } catch (_) {}

    return {
      url: window.location.href,
      pageKind: pageKind,
      saudiStore: Boolean(regionInfo.isSaudi),
      detectedCountry: regionInfo.detectedCountry || "",
      detectedCurrency: regionInfo.detectedCurrency || "",
      extractedAt: new Date().toISOString(),
      items: items,
      eligibleCount: items.filter(function (x) { return x.isCouponEligible !== false; }).length,
      excludedCount: items.filter(function (x) { return x.isCouponEligible === false; }).length,
      totalEligibleSar: Math.round(totalEligibleSar * 100) / 100,
      totalExcludedSar: Math.round(totalExcludedSar * 100) / 100
    };
  }

  window.ysRecordSharedCartSeed = function () {
    try {
      var res = buildLiveCartResult();
      var saved = saveExpectedSharedGoodsIds(res.items || []);
      return saved.length;
    } catch (_) {
      return 0;
    }
  };

  window.ysExtractLiveCart = function () {
    var result = buildLiveCartResult();
    postBridge("LIVE_CART_EXTRACTED", result);
    return JSON.stringify(result);
  };

  window.ysFetchSharedCartLanding = async function (groupId, shc, allowDirectExtract) {
    try {
      var sp = new URLSearchParams(window.location.search || "");
      var gid = String(groupId || sp.get("group_id") || sp.get("groupId") || "").trim();
      var shcVal = String(shc || sp.get("shc") || "").trim();
      if (!gid) return "NO_GROUP_ID";
      var host = String(window.location.hostname || "").toLowerCase();
      var path = String(window.location.pathname || "").toLowerCase();
      if (host.indexOf("shein.com") === -1) {
        return "WRONG_HOST";
      }

      function hasShareProducts(obj) {
        if (!obj || String(obj.code) !== "0" || !obj.info) return false;
        var info = obj.info;
        var arr = info.normalProducts || info.goodsList || info.productList || info.shareGoods || info.items || info.otherProducts;
        return Array.isArray(arr) && arr.length > 0;
      }

      var endpoints = (host.indexOf("m.shein.com") !== -1 || path.indexOf("/ar") === 0)
        ? ["/ar/bff-api/order/cart/share/landing", "/bff-api/order/cart/share/landing"]
        : ["/bff-api/order/cart/share/landing", "/ar/bff-api/order/cart/share/landing"];

      var fetchedOk = false;
      for (var epIdx = 0; epIdx < endpoints.length && !fetchedOk; epIdx++) {
        var baseEp = endpoints[epIdx];
        try {
          var postResp = await fetch(baseEp + "?_ver=1.1.8&_lang=ar", {
            method: "POST",
            credentials: "include",
            headers: {
              "Content-Type": "application/json",
              "AppCurrency": "SAR",
              "AppLanguage": "ar"
            },
            body: JSON.stringify({ groupId: gid, shc: shcVal, localCountry: "SA" })
          });
          var postText = await postResp.text();
          storeApiEntry(baseEp, postText);
          var postParsed = null;
          try { postParsed = JSON.parse(postText); } catch (_) {}
          if (hasShareProducts(postParsed)) {
            fetchedOk = true;
            break;
          }
          var apiUrl = baseEp + "?group_id=" +
            encodeURIComponent(gid) +
            (shcVal ? "&shc=" + encodeURIComponent(shcVal) : "") +
            "&_ver=1.1.8&_lang=ar";
          var resp = await fetch(apiUrl, {
            credentials: "include",
            headers: {
              "AppCurrency": "SAR",
              "AppLanguage": "ar"
            }
          });
          var text = await resp.text();
          storeApiEntry(apiUrl, text);
          var parsed = null;
          try { parsed = JSON.parse(text); } catch (_) {}
          if (hasShareProducts(parsed)) {
            fetchedOk = true;
            break;
          }
        } catch (_) {}
      }

      var res = buildLiveCartResult();
      var itemCount = res.items ? res.items.length : 0;
      if (allowDirectExtract === true && itemCount > 0 && window.__ysAutoExtractedUrl !== window.location.href) {
        window.__ysAutoExtractedUrl = window.location.href;
        postBridge("LIVE_CART_EXTRACTED", res);
        return "FETCHED_AND_EXTRACTED:" + itemCount;
      }
      return "SEEDED:" + itemCount;
    } catch (e) {
      return "ERR:" + String(e);
    }
  };

  function parseRealtimeJsonPrice(rawText, targetSku) {
    try {
      var parsed = JSON.parse(rawText);
      var info = (parsed && parsed.info) || parsed;
      if (!info || typeof info !== "object") return null;
      var skus = info.skuList || info.sku_list || (info.detail && info.detail.skuList) || [];
      var chosen = null;
      if (Array.isArray(skus) && skus.length > 0) {
        if (targetSku) {
          for (var i = 0; i < skus.length; i++) {
            var code = String(skus[i].skuCode || skus[i].sku_code || skus[i].goodsSn || "").trim();
            if (code && code === targetSku) {
              chosen = skus[i];
              break;
            }
          }
        }
        chosen = chosen || skus[0];
      }
      var targetObj = chosen || info;
      var priceInfo = pickJsonLiveAndRetailPrice(targetObj);
      if (priceInfo.priceSar <= 0 && chosen) priceInfo = pickJsonLiveAndRetailPrice(info);
      if (priceInfo.priceSar <= 0) return null;
      var couponOk = !(
        targetObj.canUseCoupon === false ||
        targetObj.isCouponEligible === false ||
        targetObj.useCouponFlag === 0 ||
        info.canUseCoupon === false ||
        info.useCouponFlag === 0
      );
      return {
        priceSar: priceInfo.priceSar,
        retailPriceSar: priceInfo.retailPriceSar,
        title: String(info.goodsName || info.goods_name || "").trim(),
        imageUrl: normalizeImgUrl(info.goodsImg || info.goods_img || info.mainImage || ""),
        sku: String((chosen && (chosen.skuCode || chosen.sku_code)) || info.goodsSn || "").trim(),
        isCouponEligible: couponOk
      };
    } catch (_) {
      return null;
    }
  }

  function parseHtmlProductLivePrice(html, goodsId, targetSku) {
    var out = { priceSar: 0, retailPriceSar: 0, title: "", imageUrl: "", sku: "", isCouponEligible: true };
    if (!html || typeof html !== "string") return out;
    var trimmed = html.trim();
    if (trimmed.charAt(0) === "{") {
      var jsonHit = parseRealtimeJsonPrice(trimmed, targetSku);
      if (jsonHit && jsonHit.priceSar > 0) return jsonHit;
    }
    try {
      var mSale = html.match(/"(?:salePrice|promotionPrice|specialPrice|discountPrice)"\s*:\s*\{[^}]{0,180}"amount"\s*:\s*"?([0-9.,]+)"?/i) ||
        html.match(/"(?:sku_sale_price|skuSalePrice|actualPrice|unit_discount_price|srAmount)"\s*:\s*"?([0-9.,]+)"?/i);
      var mRetail = html.match(/"(?:retailPrice|originPrice|marketPrice)"\s*:\s*\{[^}]{0,180}"amount"\s*:\s*"?([0-9.,]+)"?/i);
      var mMetaPrice = html.match(/property=["']product:price:amount["'][^>]*content=["']([0-9.,]+)["']/i);
      var live = parseSarPrice((mSale && mSale[1]) || (mMetaPrice && mMetaPrice[1]) || 0);
      var retail = parseSarPrice((mRetail && mRetail[1]) || 0);
      if (live <= 0 && retail > 0) live = retail;
      out.priceSar = live;
      out.retailPriceSar = retail > live ? retail : 0;

      var mTitle = html.match(/property=["']og:title["'][^>]*content=["']([^"']+)["']/i) ||
        html.match(/"goods_name"\s*:\s*"([^"]{2,180})"/i);
      if (mTitle && mTitle[1]) out.title = mTitle[1].replace(/\s*[|\u2013-]\s*SHEIN.*$/i, "").trim();

      var mImg = html.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i) ||
        html.match(/"(?:goods_img|main_image|origin_image)"\s*:\s*"([^"]+)"/i);
      if (mImg && mImg[1]) out.imageUrl = normalizeImgUrl(mImg[1]);

      var mSku = html.match(/"(?:goods_sn|sku_code|skuCode|product_sn)"\s*:\s*"([A-Za-z0-9_-]{5,})"/i);
      if (mSku && mSku[1]) out.sku = mSku[1].trim();

      if (/"(?:canUseCoupon|isCouponEligible|isSupportCoupon|supportCoupon)"\s*:\s*(?:false|0)/i.test(html) ||
          /"useCouponFlag"\s*:\s*0\b/i.test(html) ||
          /"couponDisabled"\s*:\s*true\b/i.test(html)) {
        out.isCouponEligible = false;
      }
    } catch (_) {}
    return out;
  }

  window.ysSyncProxyItemsInBrowser = async function (rawItems) {
    try {
      var seedList = typeof rawItems === 'string' ? JSON.parse(rawItems) : rawItems;
      if (!Array.isArray(seedList) || seedList.length === 0) {
        return JSON.stringify({ status: 'empty', count: 0, items: [] });
      }
      if (typeof window.ysForceSaudiCurrencyCookies === 'function') {
        window.ysForceSaudiCurrencyCookies();
      }

      var host = String(window.location.hostname || '').toLowerCase();
      var path = String(window.location.pathname || '').toLowerCase();
      var arPrefix = (host.indexOf('m.shein.com') !== -1 || path.indexOf('/ar') === 0) ? '/ar' : '';

      // 1) Fetch cart/info FIRST to prevent duplicating items or doubling qty (1 -> 2) on reload!
      var addEndpoint = arPrefix + '/bff-api/cart/add?_ver=1.1.8&_lang=ar';
      var infoEndpoints = [
        arPrefix + '/bff-api/cart/info?_ver=1.1.8&_lang=ar',
        arPrefix + '/bff-api/order/cart/info?_ver=1.1.8&_lang=ar',
        '/ar/bff-api/cart/info?_ver=1.1.8&_lang=ar'
      ];
      for (var e0 = 0; e0 < infoEndpoints.length; e0++) {
        try {
          var cResp0 = await fetch(infoEndpoints[e0], {
            credentials: 'include',
            headers: { 'AppCurrency': 'SAR', 'AppLanguage': 'ar' }
          });
          var cText0 = await cResp0.text();
          storeApiEntry(infoEndpoints[e0], cText0);
        } catch (_) {}
      }
      var existingCartItems = extractItemsFromApiPayloads();
      var existingCartGids = {};
      for (var ex = 0; ex < existingCartItems.length; ex++) {
        if (existingCartItems[ex].goodsId) existingCartGids[existingCartItems[ex].goodsId] = true;
      }
      var seedSigParts = [];
      for (var sg = 0; sg < seedList.length && sg < 30; sg++) {
        var sgIt = seedList[sg] || {};
        seedSigParts.push(String(sgIt.goodsId || sgIt.goods_id || '') + ':' + String(sgIt.qty || sgIt.quantity || 1));
      }
      var seedSigKey = 'ys_cart_added_' + seedSigParts.sort().join(',').slice(0, 140);
      var alreadySyncedSession = Boolean(
        (window.__ysCartAddedSigs && window.__ysCartAddedSigs[seedSigKey]) ||
        (window.sessionStorage && window.sessionStorage.getItem(seedSigKey))
      );
      window.__ysCartAddedSigs = window.__ysCartAddedSigs || {};
      window.__ysCartAddedSigs[seedSigKey] = true;
      if (window.sessionStorage) {
        try { window.sessionStorage.setItem(seedSigKey, '1'); } catch (_) {}
      }
      var addedAnyNew = false;
      if (!alreadySyncedSession) {
        for (var i = 0; i < seedList.length && i < 30; i++) {
          var it = seedList[i] || {};
          var gid = String(it.goodsId || it.goods_id || '').replace(/\D/g, '');
          var sku = String(it.sku || it.skuCode || it.goods_sn || '').trim();
          var qty = Math.max(1, Math.min(99, parseInt(it.qty || it.quantity || 1, 10) || 1));
          if (!gid || existingCartGids[gid]) continue;
          if (sku && sku.indexOf('SH-') !== 0 && sku.indexOf('YS-') !== 0) {
            existingCartGids[gid] = true;
            addedAnyNew = true;
            try {
              await fetch(addEndpoint, {
                method: 'POST',
                credentials: 'include',
                headers: {
                  'Content-Type': 'application/json',
                  'AppCurrency': 'SAR',
                  'AppLanguage': 'ar'
                },
                body: JSON.stringify({
                  goods_id: gid,
                  sku_code: sku,
                  goods_num: qty,
                  localCountry: 'SA',
                  is_ajax: 1
                })
              });
            } catch (_) {}
          }
        }
      }
      if (addedAnyNew) {
        for (var e = 0; e < infoEndpoints.length; e++) {
          try {
            var cResp = await fetch(infoEndpoints[e], {
              credentials: 'include',
              headers: { 'AppCurrency': 'SAR', 'AppLanguage': 'ar' }
            });
            var cText = await cResp.text();
            storeApiEntry(infoEndpoints[e], cText);
          } catch (_) {}
        }
      }

      // 2) Index any live cart API items found so far
      var apiItems = extractItemsFromApiPayloads();
      var byGid = {};
      for (var a = 0; a < apiItems.length; a++) {
        if (apiItems[a].goodsId) byGid[apiItems[a].goodsId] = apiItems[a];
      }

      // 3) For items not yet matched in live cart API, query same-origin Saudi product detail directly inside WebView
      var syncedItems = [];
      for (var sIdx = 0; sIdx < seedList.length && sIdx < 60; sIdx++) {
        var seed = seedList[sIdx] || {};
        var sGid = String(seed.goodsId || seed.goods_id || '').replace(/\D/g, '');
        if (!sGid) continue;
        var sSku = String(seed.sku || seed.skuCode || seed.goods_sn || sGid).trim();
        var sQty = Math.max(1, Math.min(99, parseInt(seed.qty || seed.quantity || 1, 10) || 1));
        var sTitle = String(seed.title || '').trim();
        var sImg = normalizeImgUrl(seed.imageUrl || seed.goods_img || '');
        var sColor = String(seed.color || '').trim();
        var sSize = String(seed.size || '').trim();
        var liveMatch = byGid[sGid];

        if (!liveMatch) {
          var liveFromEndpoint = null;
          try {
            var rtUrl = arPrefix + '/bff-api/product/get_goods_detail_realtime_data?goods_id=' +
              encodeURIComponent(sGid) + '&currency=SAR&country=SA&_lang=ar';
            var rtResp = await fetch(rtUrl, {
              credentials: 'include',
              headers: { 'AppCurrency': 'SAR', 'AppLanguage': 'ar' }
            });
            var rtText = await rtResp.text();
            storeApiEntry(rtUrl, rtText);
            var parsedRt = parseHtmlProductLivePrice(rtText, sGid, sSku);
            if (parsedRt.priceSar > 0) liveFromEndpoint = parsedRt;
          } catch (_) {}

          if (!liveFromEndpoint || liveFromEndpoint.priceSar <= 0) {
            try {
              var pHtmlUrl = '/ar/product-itemv2-' + sGid + '.html?currency=SAR&country=SA&lang=ar';
              var pResp = await fetch(pHtmlUrl, {
                credentials: 'include',
                headers: { 'AppCurrency': 'SAR', 'AppLanguage': 'ar' }
              });
              var pHtml = await pResp.text();
              var parsedHtml = parseHtmlProductLivePrice(pHtml, sGid);
              if (parsedHtml.priceSar > 0) liveFromEndpoint = parsedHtml;
            } catch (_) {}
          }

          var fallbackPrice = parseSarPrice(seed.cartPriceSar || seed.sourcePrice || seed.priceSar || 0);
          var finalPrice = (liveFromEndpoint && liveFromEndpoint.priceSar > 0) ? liveFromEndpoint.priceSar : fallbackPrice;
          if (finalPrice > 0) {
            syncedItems.push({
              goodsId: sGid,
              sku: (liveFromEndpoint && liveFromEndpoint.sku) ? liveFromEndpoint.sku : sSku,
              skuLast4: sSku.length > 4 ? sSku.slice(-4) : sSku,
              title: sTitle || (liveFromEndpoint && liveFromEndpoint.title) || ('منتج SHEIN #' + sGid),
              imageUrl: sImg || (liveFromEndpoint ? liveFromEndpoint.imageUrl : ''),
              productUrl: 'https://m.shein.com/ar/pdsearch/' + sGid + '/',
              color: sColor,
              size: sSize,
              qty: sQty,
              cartPriceSar: finalPrice,
              retailPriceSar: (liveFromEndpoint && liveFromEndpoint.retailPriceSar > finalPrice)
                ? liveFromEndpoint.retailPriceSar
                : parseSarPrice(seed.retailPriceSar || 0),
              isCouponEligible: (seed.isCouponEligible === false)
                ? false
                : (liveFromEndpoint ? liveFromEndpoint.isCouponEligible !== false : true)
            });
          }
        } else {
          syncedItems.push({
            goodsId: sGid,
            sku: liveMatch.sku || sSku,
            skuLast4: (liveMatch.sku || sSku).slice(-4),
            title: sTitle || liveMatch.title,
            imageUrl: sImg || liveMatch.imageUrl,
            productUrl: liveMatch.productUrl || ('https://m.shein.com/ar/pdsearch/' + sGid + '/'),
            color: sColor || liveMatch.color,
            size: sSize || liveMatch.size,
            qty: sQty > 0 ? sQty : (liveMatch.qty || 1),
            cartPriceSar: liveMatch.cartPriceSar,
            retailPriceSar: liveMatch.retailPriceSar || 0,
            isCouponEligible: seed.isCouponEligible === false ? false : (liveMatch.isCouponEligible !== false)
          });
        }
      }

      if (syncedItems.length === 0) {
        var domRes = buildLiveCartResult();
        if (domRes.items && domRes.items.length > 0) {
          postBridge('LIVE_CART_EXTRACTED', domRes);
          return JSON.stringify({ status: 'ok', count: domRes.items.length, items: domRes.items });
        }
        return JSON.stringify({ status: 'empty', count: 0, items: [] });
      }

      var totalEligibleSar = 0;
      var totalExcludedSar = 0;
      for (var k = 0; k < syncedItems.length; k++) {
        var lt = Math.round(syncedItems[k].cartPriceSar * (syncedItems[k].qty || 1) * 100) / 100;
        if (syncedItems[k].isCouponEligible !== false) totalEligibleSar += lt;
        else totalExcludedSar += lt;
      }

      var regInfo = { isSaudi: isSaudiHostOrMobileAr(host, path), detectedCountry: 'السعودية', detectedCurrency: 'SAR' };
      try { regInfo = JSON.parse(window.ysDetectStoreRegion()); } catch (_) {}

      var finalPayload = {
        url: window.location.href,
        saudiStore: Boolean(regInfo.isSaudi),
        detectedCountry: regInfo.detectedCountry || 'السعودية',
        detectedCurrency: regInfo.detectedCurrency || 'SAR',
        extractedAt: new Date().toISOString(),
        items: syncedItems,
        eligibleCount: syncedItems.filter(function (x) { return x.isCouponEligible !== false; }).length,
        excludedCount: syncedItems.filter(function (x) { return x.isCouponEligible === false; }).length,
        totalEligibleSar: Math.round(totalEligibleSar * 100) / 100,
        totalExcludedSar: Math.round(totalExcludedSar * 100) / 100
      };

      postBridge('LIVE_CART_EXTRACTED', finalPayload);
      return JSON.stringify({ status: 'ok', count: syncedItems.length, payload: finalPayload });
    } catch (e) {
      return JSON.stringify({ status: 'error', count: 0, error: String(e) });
    }
  };

  window.ysTransferSharedCartAndExtract = function () {
    try {
      var href = String(window.location.href || "").toLowerCase();
      var path = String(window.location.pathname || "").toLowerCase();
      var isSharedLanding = path.indexOf("/cart/share") !== -1 || href.indexOf("/cart/share") !== -1 || href.indexOf("group_id=") !== -1;

      if (isSharedLanding) {
        // Extract exclusively from the shared link response first (never mix accumulated /cart items or double qty)
        try {
          var seedRes = buildLiveCartResult();
          if (seedRes && Array.isArray(seedRes.items) && seedRes.items.length > 0) {
            saveExpectedSharedGoodsIds(seedRes.items);
            postBridge("LIVE_CART_EXTRACTED", seedRes);
            return "EXTRACTED_DIRECT";
          }
        } catch (_) {}
        var shareTransferKey = "ys_transferred_" + (currentShareGroupKey() || path);
        try {
          if (window.sessionStorage && window.sessionStorage.getItem(shareTransferKey) === "1") {
            window.ysExtractLiveCart();
            return "EXTRACTED_DIRECT";
          }
        } catch (_) {}

        var selectAll = document.querySelector(
          "input[type=\"checkbox\"][class*=\"all\" i], [class*=\"select-all\" i] input[type=\"checkbox\"], [class*=\"check-all\" i] input[type=\"checkbox\"]"
        );
        if (selectAll && !selectAll.checked) {
          selectAll.click();
        }

        var btns = document.querySelectorAll("button, a[role=\"button\"], div[role=\"button\"], span[role=\"button\"]");
        var addAllBtn = null;
        for (var i = 0; i < btns.length; i++) {
          var b = btns[i];
          var rect = b.getBoundingClientRect ? b.getBoundingClientRect() : null;
          if (rect && (rect.width < 20 || rect.height < 16)) continue;
          var t = (b.innerText || b.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
          if (!t || t.length > 65) continue;
          if (
            t.indexOf("إضافة الكل") !== -1 ||
            t.indexOf("أضف الكل") !== -1 ||
            t.indexOf("إضافة إلى الحقيبة") !== -1 ||
            t.indexOf("أضف إلى الحقيبة") !== -1 ||
            t.indexOf("إضافة للسلة") !== -1 ||
            t.indexOf("أضف للسلة") !== -1 ||
            t.indexOf("add all to bag") !== -1 ||
            t.indexOf("add all to cart") !== -1 ||
            t === "add all" ||
            t === "add to bag" ||
            t === "add to cart"
          ) {
            addAllBtn = b;
            break;
          }
        }
        if (addAllBtn && !addAllBtn.disabled) {
          try {
            if (window.sessionStorage) window.sessionStorage.setItem(shareTransferKey, "1");
          } catch (_) {}
          addAllBtn.scrollIntoView({ behavior: "smooth", block: "center" });
          addAllBtn.click();
          postBridge("SHARED_CART_TRANSFER_TRIGGERED", { url: window.location.href });
          setTimeout(function () {
            try {
              var curLower = String(window.location.href || "").toLowerCase();
              if (curLower.indexOf("/cart/share") !== -1 || curLower.indexOf("group_id=") !== -1) {
                var goCart = document.querySelector("a[href*=\"/cart\"]:not([href*=\"/cart/share\"])");
                if (goCart) {
                  goCart.click();
                } else {
                  window.location.href = "https://m.shein.com/ar/cart?currency=SAR&lang=ar&country=SA";
                }
              }
            } catch (_) {
              window.location.href = "https://m.shein.com/ar/cart?currency=SAR&lang=ar&country=SA";
            }
          }, 1350);
          return "CLICKED_ADD_ALL";
        }

        // Fallback if add-all button is absent but a cart link already exists on the page
        var directCartLink = document.querySelector("a[href*=\"/cart\"]:not([href*=\"/cart/share\"])");
        if (directCartLink) {
          directCartLink.click();
          return "OPENED_CART_LINK";
        }
        return "NO_ADD_ALL_BUTTON";
      }

      window.ysExtractLiveCart();
      return "EXTRACTED_DIRECT";
    } catch (_) {
      window.ysExtractLiveCart();
      return "EXTRACTED_FALLBACK";
    }
  };

  window.ysInjectCouponCode = function (code) {
    if (!code) return 'EMPTY_CODE';
    var cfg = getCfg();
    var target = null;
    for (var i = 0; i < cfg.couponInputSelectors.length; i++) {
      target = document.querySelector(cfg.couponInputSelectors[i]);
      if (target) break;
    }
    if (!target) {
      var inputs = document.querySelectorAll('input[type="text"], input:not([type])');
      for (var j = 0; j < inputs.length; j++) {
        var el = inputs[j];
        var sig = ((el.placeholder || '') + ' ' + (el.name || '') + ' ' + (el.id || '') + ' ' + (el.className || '')).toLowerCase();
        if (/coupon|promo|voucher|كوبون|خصم|قسيم|رمز/.test(sig)) {
          target = el;
          break;
        }
      }
    }
    if (!target) return 'COPIED_ONLY';

    var desc = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
    if (desc && desc.set) desc.set.call(target, String(code).trim());
    else target.value = String(code).trim();
    target.dispatchEvent(new Event('input', { bubbles: true }));
    target.dispatchEvent(new Event('change', { bubbles: true }));
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.focus();

    for (var k = 0; k < cfg.couponApplySelectors.length; k++) {
      var applyBtn = document.querySelector(cfg.couponApplySelectors[k]);
      if (applyBtn && !applyBtn.disabled) {
        applyBtn.click();
        return 'APPLIED_AND_CLICKED';
      }
    }
    var container = target.parentElement;
    if (container) {
      var siblingBtn = container.querySelector('button');
      if (siblingBtn && !siblingBtn.disabled) {
        siblingBtn.click();
        return 'APPLIED_AND_CLICKED';
      }
    }
    return 'FILLED';
  };

  function bootObserver() {
    injectHideCheckoutStyle();
    hideCheckoutButtonsDom();
    if (typeof MutationObserver === 'function' && document.documentElement) {
      var obs = new MutationObserver(function () {
        injectHideCheckoutStyle();
        hideCheckoutButtonsDom();
      });
      obs.observe(document.documentElement, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootObserver);
  } else {
    bootObserver();
  }
})();
