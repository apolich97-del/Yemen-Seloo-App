/**
 * Yemen Seloo V3.1 — SHEIN Live Cart Bridge
 * - Intercepts/hides native checkout buttons via injected <style> + MutationObserver
 * - Reads selectors from window.__YS_BRIDGE_CONFIG__ (synced max 1x/24h from app_config/shein_bridge)
 * - Exposes window.ysExtractLiveCart() -> LIVE_CART_EXTRACTED via YemenSelooBridge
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

  function extractSkuFromEl(el) {
    if (!el) return '';
    var attrs = ['data-sku', 'data-goods-id', 'data-goodsid', 'data-id'];
    for (var i = 0; i < attrs.length; i++) {
      var v = el.getAttribute(attrs[i]);
      if (v && v.trim()) return v.trim();
    }
    var link = el.querySelector('a[href*="-p-"]');
    if (link && link.href) {
      var m = link.href.match(/-p-(\d+)/);
      if (m) return m[1];
    }
    return '';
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
        var priceEl = node.querySelector('[class*="price"], [data-testid*="price"]');
        var qtyEl = node.querySelector('input[type="number"], [class*="qty-num"], [class*="quantity"]');
        var sizeEl = node.querySelector('[class*="size"], [class*="attr"]');

        var title = ((titleEl && (titleEl.getAttribute('title') || titleEl.innerText)) || '').trim();
        var priceSar = parseSarPrice(priceEl ? priceEl.innerText : node.innerText);
        if (!title || priceSar <= 0) continue;

        var sku = extractSkuFromEl(node) || ('YS-' + (items.length + 1));
        if (seen[sku + '|' + title]) continue;
        seen[sku + '|' + title] = true;

        var qty = 1;
        if (qtyEl) {
          var qv = parseInt(qtyEl.value || qtyEl.innerText || '1', 10);
          if (!isNaN(qv) && qv > 0 && qv < 100) qty = qv;
        }

        var eligible = !isExcludedSection(node, cfg.otherItemsKeywords);
        var lineTotal = Math.round(priceSar * qty * 100) / 100;
        if (eligible) totalEligibleSar += lineTotal;
        else totalExcludedSar += lineTotal;

        items.push({
          sku: sku,
          skuLast4: sku.length > 4 ? sku.slice(-4) : sku,
          title: title.slice(0, 180),
          size: sizeEl ? (sizeEl.innerText || '').trim().slice(0, 40) : '',
          qty: qty,
          cartPriceSar: priceSar,
          isCouponEligible: eligible
        });
      }
    }

    var result = {
      url: window.location.href,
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
