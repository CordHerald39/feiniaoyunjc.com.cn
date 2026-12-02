/*!
 * ad.js — 飞鸟云机场 · 全站广告位控制
 *
 * 需求对应的实现要点：
 *   1. 每次打开页面都弹窗：首访、搜索落地、直接输入网址一律弹。
 *   2. 每次刷新（F5 / Ctrl+R / Shift+刷新 / 地址栏回车）都重新弹。
 *   3. 从 bfcache 返回（前进后退、手机端返回手势）也重新弹。
 *   4. 符合 SEO：
 *      - 全程不写 localStorage / sessionStorage / document.cookie / IndexedDB，
 *        没有跨文档记忆 → 刷新即产生新文档实例，自然重弹；
 *      - 正文、内链、结构化数据在 HTML 里首屏就完整输出，弹窗在首屏渲染后延迟挂载，
 *        不抢占 LCP / FCP，不阻塞爬虫抓取；
 *      - 弹窗节点在 HTML 中默认为 [hidden]，不给爬虫制造遮挡式布局；
 *      - 广告链接带 rel="sponsored"，广告位带可见的「广告」标签。
 *   5. 无障碍：Esc 关闭、Tab 焦点锁在弹窗内、关闭后焦点还原、点击遮罩关闭。
 *   6. 无 JS 时 <noscript> 内联样式兜底显示，同样满足「每次打开都弹」。
 */
(function () {
  'use strict';

  var CONFIG = {
    popupDelay: 900,     // 首屏渲染完成后再弹，避开 LCP 关键窗口
    cornerDelay: 2400,   // 侧边悬浮广告
    stickyDelay: 3200,   // 移动端底部贴片
    bfcacheDelay: 400,   // 从 bfcache 恢复时的重弹延迟
    topOffset: 620       // 回到顶部按钮的滚动阈值
  };

  function ready(fn) {
    if (document.readyState !== 'loading') { fn(); return; }
    document.addEventListener('DOMContentLoaded', fn, { once: true });
  }

  /* ------------------------------------------------------------- 弹窗广告 */
  function initPopup() {
    var mask = document.getElementById('ad-popup');
    if (!mask) { return; }

    var box = mask.querySelector('.popup-content');
    var closeBtn = mask.querySelector('.popup-close');
    var opened = false;
    var lastFocus = null;
    var timer = null;

    function onKeydown(e) {
      if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); close(); return; }
      if (e.key !== 'Tab' || !box) { return; }
      var focusables = box.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (!focusables.length) { return; }
      var first = focusables[0];
      var last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    }

    function onMaskClick(e) {
      if (e.target === mask) { close(); }
    }

    function open() {
      if (opened) { return; }
      opened = true;
      lastFocus = document.activeElement;
      mask.hidden = false;
      mask.removeAttribute('aria-hidden');
      void mask.offsetWidth;                 // 强制重排，让过渡动画生效
      mask.classList.add('is-open');
      document.body.classList.add('is-locked');
      if (closeBtn) { closeBtn.focus({ preventScroll: true }); }
      document.addEventListener('keydown', onKeydown);
      mask.addEventListener('click', onMaskClick);
      pushEvent('ad_view', 'popup');
    }

    function close() {
      if (!opened) { return; }
      opened = false;
      mask.classList.remove('is-open');
      mask.hidden = true;
      mask.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('is-locked');
      document.removeEventListener('keydown', onKeydown);
      mask.removeEventListener('click', onMaskClick);
      if (lastFocus && typeof lastFocus.focus === 'function') {
        try { lastFocus.focus({ preventScroll: true }); } catch (err) { /* noop */ }
      }
      pushEvent('ad_close', 'popup');
    }

    function reset() {
      opened = false;
      window.clearTimeout(timer);
      mask.classList.remove('is-open');
      mask.hidden = true;
      mask.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('is-locked');
      document.removeEventListener('keydown', onKeydown);
      mask.removeEventListener('click', onMaskClick);
    }

    if (closeBtn) {
      closeBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        close();
      });
    }

    timer = window.setTimeout(open, CONFIG.popupDelay);

    // 刷新 / 重新进入：pageshow 里按 persisted 判断是否为 bfcache 恢复
    window.addEventListener('pageshow', function (e) {
      if (e.persisted) {
        reset();
        timer = window.setTimeout(open, CONFIG.bfcacheDelay);
        return;
      }
      // 非 bfcache 的全新文档（含浏览器后退重载）：确保弹窗一定会再出现
      if (!opened) {
        window.clearTimeout(timer);
        timer = window.setTimeout(open, CONFIG.popupDelay);
      }
    });

    // 兜底：极个别浏览器缺 pageshow 时，用 load 事件再校验一次
    window.addEventListener('load', function () {
      if (!opened) {
        window.clearTimeout(timer);
        timer = window.setTimeout(open, CONFIG.popupDelay);
      }
    }, { once: true });

    // 页面进 bfcache 前收起，避免返回时看到残留的遮罩
    window.addEventListener('pagehide', function () {
      window.clearTimeout(timer);
      if (opened) { reset(); }
    });

    // 广告主图兜底：本地图 / WebP 均不可用时，回退到远端原图
    var img = mask.querySelector('.popup-image');
    if (img) {
      img.addEventListener('error', function () {
        var step = img.dataset.fallbackStep || '0';
        if (step === '0') {
          img.dataset.fallbackStep = '1';
          var fb = img.getAttribute('data-fallback');
          if (fb && img.getAttribute('src') !== fb) { img.src = fb; return; }
        }
        if (step === '1') {
          img.dataset.fallbackStep = '2';
          var remote = img.getAttribute('data-remote');
          if (remote) { img.src = remote; }
        }
      });
    }

    // 广告点击埋点（不拦截跳转）
    var links = mask.querySelectorAll('a[href]');
    Array.prototype.forEach.call(links, function (a) {
      a.addEventListener('click', function () {
        pushEvent('ad_click', 'popup', a.href);
      });
    });
  }

  /* ---------------------------------------------------------- 侧边悬浮广告 */
  function initCorner() {
    var corner = document.getElementById('corner-ad');
    if (!corner) { return; }

    var btn = corner.querySelector('.corner-close');
    var timer = window.setTimeout(function () {
      corner.hidden = false;
      pushEvent('ad_view', 'corner');
    }, CONFIG.cornerDelay);

    if (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        window.clearTimeout(timer);
        corner.hidden = true;
      });
    }

    // bfcache 返回时重新计时
    window.addEventListener('pageshow', function (e) {
      if (e.persisted) {
        window.clearTimeout(timer);
        corner.hidden = true;
        timer = window.setTimeout(function () { corner.hidden = false; }, CONFIG.cornerDelay);
      }
    });
  }

  /* ------------------------------------------------------------ 底部贴片 */
  function initSticky() {
    var bar = document.getElementById('sticky-ad');
    if (!bar) { return; }

    var btn = bar.querySelector('.sa-close');
    var timer = window.setTimeout(function () {
      bar.hidden = false;
      document.body.classList.add('has-sticky-ad');
      pushEvent('ad_view', 'sticky');
    }, CONFIG.stickyDelay);

    if (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        window.clearTimeout(timer);
        bar.hidden = true;
        document.body.classList.remove('has-sticky-ad');
      });
    }
  }

  /* ---------------------------------------------------------- 正文广告位埋点 */
  function initSlots() {
    var slots = document.querySelectorAll('.ad-slot a[href], .ad-rail a[href], .topstrip[href]');
    Array.prototype.forEach.call(slots, function (a) {
      a.addEventListener('click', function () {
        pushEvent('ad_click', 'inline', a.href);
      });
    });
  }

  /* -------------------------------------------------------------- 回到顶部 */
  function initToTop() {
    var btn = document.querySelector('.to-top');
    if (!btn) { return; }

    function onScroll() {
      btn.classList.toggle('is-visible', window.scrollY > CONFIG.topOffset);
    }

    btn.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    window.addEventListener('scroll', onScroll, { passive: true });
    window.setTimeout(onScroll, 300);
  }

  /* ---------------------------------------------------------------- 导航 */
  function initNav() {
    var toggle = document.querySelector('.nav-toggle');
    var links = document.getElementById('nav-links');
    if (!toggle || !links) { return; }

    toggle.addEventListener('click', function () {
      var open = links.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? '收起导航菜单' : '展开导航菜单');
    });
  }

  /* -------------------------------------------------------------- 埋点桥 */
  function pushEvent(name, slot, href) {
    if (typeof window.ga === 'function') {
      try { window.ga('send', 'event', 'ad', name, slot); } catch (err) { /* noop */ }
    }
    if (window.dataLayer && typeof window.dataLayer.push === 'function') {
      var payload = { event: name, ad_slot: slot };
      if (href) { payload.ad_href = href; }
      window.dataLayer.push(payload);
    }
  }

  ready(function () {
    initPopup();
    initCorner();
    initSticky();
    initSlots();
    initToTop();
    initNav();
  });
})();
