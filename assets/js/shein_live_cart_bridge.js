/**
 * Yemen Seloo V3.1/V3.2 — SHEIN Live Cart Bridge
 * - Intercepts/hides native checkout buttons via injected <style> + MutationObserver
 * - Reads selectors from window.__YS_BRIDGE_CONFIG__ (synced max 1x/24h from app_config/shein_bridge)
 * - Exposes window.ysExtractLiveCart() -> LIVE_CART_EXTRACTED via YemenSelooBridge
 * - Exposes window.ysTransferSharedCartAndExtract() -> moves shared cart items into Saudi cart & extracts live SAR prices
 * - Exposes window.ysInjectCouponCode(code) via native HTMLInputElement setter
 */
(function () {
  if (window.__ysLiveBridgeLoaded) return;
  window.__ysLiveBridgeLoaded = true;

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
      '[class*="cart-share"] [class*="goods"]',
      '[class*="bag-item"]',
      '[data-testid*="cart-item"]',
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
    if (!rawText) return 0;
    var cleaned = String(rawText)
      .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 1632); })
      .replace(/,/g, '');
    var m = cleaned.match(/(\d+(?:\.\d{1,2})?)/);
    return m ? parseFloat(m[1]) || 0 : 0;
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
        if (tag === 'del' || tag === 's' || cls.indexOf('origin') !== -1 || cls.indexOf('retail') !== -1 || cls.indexOf('line-through') !== -1) {
          continue;
        }
        var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
        if (cs && cs.textDecorationLine && cs.textDecorationLine.indexOf('line-through') !== -1) {
          continue;
        }
        var p = parseSarPrice(el.innerText || el.textContent);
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

  window.ysExtractLiveCart = function () {
    var cfg = getCfg();
    var seen = {};
    var items = [];
    var totalEligibleSar = 0;
    var totalExcludedSar = 0;

    for (var s = 0; s < cfg.cartItemSelectors.length; s++) {
      var nodes = document.querySelectorAll(cfg.cartItemSelectors[s]);
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        var titleEl = node.querySelector('[class*="title"], [class*="name"], a[title]');
        var qtyEl = node.querySelector('input[type="number"], [class*="qty-num"], [class*="quantity"]');
        var sizeEl = node.querySelector('[class*="size"], [class*="attr"], [class*="spec"]');
        var title = ((titleEl && (titleEl.getAttribute('title') || titleEl.innerText)) || '').trim();
        var priceInfo = pickLiveAndRetailPrice(node);
        var priceSar = priceInfo.priceSar;
        if (!title || priceSar <= 0) continue;

        var idInfo = extractGoodsIdAndSku(node);
        var sku = idInfo.sku || ('YS-' + (items.length + 1));
        var goodsId = idInfo.goodsId || '';
        var dedupeKey = (goodsId || sku) + '|' + title;
        if (seen[dedupeKey]) continue;
        seen[dedupeKey] = true;

        var qty = 1;
        if (qtyEl) {
          var qv = parseInt(qtyEl.value || qtyEl.innerText || '1', 10);
          if (!isNaN(qv) && qv > 0 && qv < 100) qty = qv;
        }

        var attrText = sizeEl ? (sizeEl.innerText || '').trim().slice(0, 60) : '';
        var attrParts = attrText.split(/\s*[\/|،]\s*/).filter(Boolean);
        var color = attrParts.length >= 2 ? attrParts[0] : '';
        var size = attrParts.length >= 2 ? attrParts[1] : attrText;

        var eligible = !isExcludedSection(node, cfg.otherItemsKeywords);
        var lineTotal = Math.round(priceSar * qty * 100) / 100;
        if (eligible) totalEligibleSar += lineTotal;
        else totalExcludedSar += lineTotal;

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
          isCouponEligible: eligible
        });
      }
    }

    var result = {
      url: window.location.href,
      saudiStore: window.location.hostname.indexOf('ar.shein.com') !== -1,
      extractedAt: new Date().toISOString(),
      items: items,
      eligibleCount: items.filter(function (x) { return x.isCouponEligible; }).length,
      excludedCount: items.filter(function (x) { return !x.isCouponEligible; }).length,
      totalEligibleSar: Math.round(totalEligibleSar * 100) / 100,
      totalExcludedSar: Math.round(totalExcludedSar * 100) / 100
    };

    postBridge('LIVE_CART_EXTRACTED', result);
    return JSON.stringify(result);
  };

  window.ysTransferSharedCartAndExtract = function () {
    try {
      var href = String(window.location.href || '').toLowerCase();
      var isSharedLanding = href.indexOf('/cart/share') !== -1 || href.indexOf('shc=') !== -1 || href.indexOf('group_id=') !== -1;

      if (isSharedLanding) {
        // ضمان تحديد جميع القطع في صفحة السلة المشتركة إن وجد مربع تحديد الكل غير محدد
        var selectAll = document.querySelector('input[type="checkbox"][class*="all" i], [class*="select-all"] input[type="checkbox"]');
        if (selectAll && !selectAll.checked) {
          selectAll.click();
        }
        var btns = document.querySelectorAll('button, a[role="button"], div[role="button"]');
        var addAllBtn = null;
        for (var i = 0; i < btns.length; i++) {
          var b = btns[i];
          var t = (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
          if (!t || t.length > 60) continue;
          if (
            t.indexOf('إضافة الكل') !== -1 ||
            t.indexOf('أضف الكل') !== -1 ||
            t.indexOf('إضافة إلى الحقيبة') !== -1 ||
            t.indexOf('أضف إلى الحقيبة') !== -1 ||
            t.indexOf('أضف للسلة') !== -1 ||
            t.indexOf('add all to bag') !== -1 ||
            t.indexOf('add all to cart') !== -1 ||
            t === 'add to bag' ||
            t === 'add to cart'
          ) {
            addAllBtn = b;
            break;
          }
        }
        if (addAllBtn && !addAllBtn.disabled) {
          addAllBtn.click();
          postBridge('SHARED_CART_TRANSFER_TRIGGERED', { url: window.location.href });
          setTimeout(function () {
            // بعد الإضافة للسلة السعودية، إن توفر رابط عرض الحقيبة ننتقل للسلة الحية وإلا نستخرج مباشرة
            var goCart = document.querySelector('a[href*="/cart"]:not([href*="/cart/share"])');
            if (goCart) {
              goCart.click();
            } else {
              window.ysExtractLiveCart();
            }
          }, 1600);
          return 'CLICKED_ADD_ALL';
        }
      }

      window.ysExtractLiveCart();
      return 'EXTRACTED_DIRECT';
    } catch (_) {
      window.ysExtractLiveCart();
      return 'EXTRACTED_FALLBACK';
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
