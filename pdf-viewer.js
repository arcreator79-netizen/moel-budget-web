/* 2027 예산 사업 관리 — PDF.js 세로 통 스크롤 뷰어
 * - 암호화된 .pdf.enc 를 복호화한 바이트(BudgetApi.getPdfBytes)를 PDF.js로 렌더
 * - 전체 페이지를 세로로 이어 붙인 캔버스 스크롤 + 확대/축소(+ / − / 핀치 / 더블탭)
 * - 쪽을 눌러 따로 확대 뷰어를 여는 기능은 없다(봉중 님 요청으로 제거)
 * - iOS Safari: iframe/1페이지 문제 없이 전체 페이지 스크롤
 */
(function () {
  'use strict';
  var ZOOM_STEPS = [1, 1.25, 1.5, 2, 2.5, 3, 4];
  var MAX_CANVAS_PIXELS = 11000000;
  var summaryDocPromise = null;
  var summaryBytesPromise = null;
  var vs = null; // 현재 상세 PDF 뷰어 상태

  function pdfjs() {
    var lib = window.pdfjsLib;
    if (!lib) throw new Error('pdfjs_not_loaded');
    try {
      lib.GlobalWorkerOptions.workerSrc = new URL('pdfjs/pdf.worker.min.js', document.baseURI).href;
    } catch (e) {}
    return lib;
  }

  function dprCap() { return Math.min(window.devicePixelRatio || 1, 2); }

  async function loadDoc(bytes) {
    var copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    return await pdfjs().getDocument({ data: copy, isEvalSupported: false }).promise;
  }

  function contentWidth(container) {
    var cs = getComputedStyle(container);
    var pl = parseFloat(cs.paddingLeft || '0') || 0;
    var pr = parseFloat(cs.paddingRight || '0') || 0;
    return Math.max(140, Math.floor(container.clientWidth - pl - pr));
  }

  function cloneBytes(u8) {
    var copy = new Uint8Array(u8.length);
    copy.set(u8);
    return copy;
  }

  async function getSummaryDoc() {
    if (!summaryDocPromise) {
      summaryDocPromise = (async function () {
        if (!summaryBytesPromise) summaryBytesPromise = window.BudgetApi.getSummaryBytes();
        var bytes = await summaryBytesPromise;
        return await loadDoc(cloneBytes(bytes));
      })();
      summaryDocPromise.catch(function () { summaryDocPromise = null; summaryBytesPromise = null; });
    }
    return summaryDocPromise;
  }

  /* ---------- 공통: 캔버스로 페이지 한 장 그리기 ---------- */
  async function renderPageToCanvas(page, cssWidth, maxPixels) {
    var vp1 = page.getViewport({ scale: 1 });
    var dpr = dprCap();
    var scaleFactor = cssWidth / vp1.width;
    var pxScale = scaleFactor * dpr;
    var w = Math.max(1, Math.floor(vp1.width * pxScale));
    var h = Math.max(1, Math.floor(vp1.height * pxScale));
    var cap = maxPixels || MAX_CANVAS_PIXELS;
    if (w * h > cap) {
      var f = Math.sqrt(cap / (w * h));
      pxScale *= f;
      w = Math.max(1, Math.floor(vp1.width * pxScale));
      h = Math.max(1, Math.floor(vp1.height * pxScale));
    }
    var vp = page.getViewport({ scale: pxScale });
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    var ctx = canvas.getContext('2d', { alpha: false });
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return canvas;
  }

  /* ---------- 상세 PDF: 통 스크롤 뷰어 ---------- */
  function closeViewer() {
    if (!vs) return;
    var st = vs;
    vs = null;
    st.destroyed = true;
    if (st.observer) { try { st.observer.disconnect(); } catch (e) {} }
    if (st.zoomTimer) clearTimeout(st.zoomTimer);
    if (st.detachFns) st.detachFns.forEach(function (fn) { try { fn(); } catch (e) {} });
    st.items.forEach(function (it) {
      if (it.task) { try { it.task.cancel(); } catch (e) {} }
    });
    if (st.doc) { try { st.doc.destroy(); } catch (e) {} }
    var tb = st.toolbar;
    if (tb) tb.hidden = true;
  }

  function updateToolbar(st) {
    if (!st.toolbar) return;
    var label = st.toolbar.querySelector('#pdfZoomLabel');
    if (label) label.textContent = Math.round(st.scale * 100) + '%';
  }

  function layoutWidths(st) {
    var w = Math.round(st.baseW * st.scale);
    st.items.forEach(function (it) { it.frame.style.width = w + 'px'; });
  }

  function setScale(st, z) {
    if (!st || st.destroyed) return;
    z = Math.max(1, Math.min(4, Math.round(z * 100) / 100));
    if (Math.abs(z - st.scale) < 0.005) return;
    st.scale = z;
    layoutWidths(st);
    updateToolbar(st);
    if (st.zoomTimer) clearTimeout(st.zoomTimer);
    st.zoomTimer = setTimeout(function () {
      if (!st || st.destroyed) return;
      st.items.forEach(function (it) {
        if (it.visible && (!it.rendered || it.renderedScale !== st.scale)) renderItem(st, it);
      });
    }, 180);
  }

  async function renderItem(st, item) {
    if (!st || st.destroyed || item.rendering) return;
    item.rendering = true;
    var scaleAtStart = st.scale;
    try {
      var cssW = Math.round(st.baseW * scaleAtStart);
      var canvas = await renderPageToCanvas(item.page, cssW, MAX_CANVAS_PIXELS);
      if (!st || st.destroyed) return;
      item.holder.innerHTML = '';
      item.holder.appendChild(canvas);
      item.canvas = canvas;
      item.rendered = true;
      item.renderedScale = scaleAtStart;
    } catch (e) {
      console.warn('[PdfViewer] page render failed', item.num, e);
    } finally {
      item.rendering = false;
    }
    // 렌더 중 확대/축소가 바뀌었으면 최신 배율로 다시
    if (st && !st.destroyed && item.visible && item.renderedScale !== st.scale) renderItem(st, item);
  }

  function setupObserver(st) {
    var root = null;
    try { root = st.container.closest('.sheet-body'); } catch (e) {}
    if (!('IntersectionObserver' in window)) {
      st.items.forEach(function (it, i) { if (i < 2) { it.visible = true; renderItem(st, it); } });
      return;
    }
    st.observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        var item = st.items[Number(en.target.dataset.idx)];
        if (!item) return;
        item.visible = en.isIntersecting;
        if (en.isIntersecting && (!item.rendered || item.renderedScale !== st.scale)) renderItem(st, item);
      });
    }, { root: root, rootMargin: '320px 0px' });
    st.items.forEach(function (it, i) { it.frame.dataset.idx = String(i); st.observer.observe(it.frame); });
  }

  function setupPinch(st, scrollEl) {
    if (!scrollEl) return;
    var d0 = 0, s0 = 1;
    var tapAt = 0, tapX = 0, tapY = 0, multiTouch = false;
    var lastTapAt = 0, lastTapX = 0, lastTapY = 0, lastToggleAt = 0;
    function toggleZoom() {
      lastToggleAt = Date.now();
      setScale(st, st.scale > 1.05 ? 1 : 2);
    }
    function onTouchStart(e) {
      if (e.touches && e.touches.length === 2) {
        d0 = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        s0 = st.scale;
        multiTouch = true;
      } else if (e.touches && e.touches.length === 1) {
        multiTouch = false;
        tapAt = Date.now();
        tapX = e.touches[0].clientX;
        tapY = e.touches[0].clientY;
      }
    }
    function onTouchMove(e) {
      if (e.touches && e.touches.length === 2 && d0 > 0) {
        if (e.cancelable) e.preventDefault();
        var d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        setScale(st, s0 * (d / d0));
      }
    }
    function onTouchEnd(e) {
      if (e.touches && e.touches.length < 2) d0 = 0;
      if (multiTouch) return;
      if (e.changedTouches && e.changedTouches.length === 1 && (!e.touches || e.touches.length === 0)) {
        var t = e.changedTouches[0];
        var moved = Math.hypot(t.clientX - tapX, t.clientY - tapY);
        if (Date.now() - tapAt < 280 && moved < 24) {
          var now = Date.now();
          if (now - lastTapAt < 360 && Math.hypot(t.clientX - lastTapX, t.clientY - lastTapY) < 44) {
            lastTapAt = 0;
            toggleZoom();
          } else {
            lastTapAt = now; lastTapX = t.clientX; lastTapY = t.clientY;
          }
        }
      }
    }
    function onDblClick(e) {
      if (Date.now() - lastToggleAt < 700) return;
      if (e.target && e.target.closest && e.target.closest('button')) return;
      toggleZoom();
    }
    function onWheel(e) {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setScale(st, st.scale + (e.deltaY < 0 ? 0.25 : -0.25));
      }
    }
    scrollEl.addEventListener('touchstart', onTouchStart, { passive: true });
    scrollEl.addEventListener('touchmove', onTouchMove, { passive: false });
    scrollEl.addEventListener('touchend', onTouchEnd, { passive: true });
    scrollEl.addEventListener('touchcancel', onTouchEnd, { passive: true });
    scrollEl.addEventListener('dblclick', onDblClick);
    scrollEl.addEventListener('wheel', onWheel, { passive: false });
    st.detachFns.push(function () {
      scrollEl.removeEventListener('touchstart', onTouchStart);
      scrollEl.removeEventListener('touchmove', onTouchMove);
      scrollEl.removeEventListener('touchend', onTouchEnd);
      scrollEl.removeEventListener('touchcancel', onTouchEnd);
      scrollEl.removeEventListener('dblclick', onDblClick);
      scrollEl.removeEventListener('wheel', onWheel);
    });
  }

  async function openViewer(opts) {
    closeViewer();
    var container = opts.container;
    var toolbar = opts.toolbar || null;
    var title = opts.title || 'PDF';
    var doc = null;
    try {
      var bytes = await opts.getBytes();
      doc = await loadDoc(cloneBytes(bytes));
    } catch (e) {
      console.warn('[PdfViewer] open failed', e);
      if (opts.onError) opts.onError(e);
      return;
    }
    if (!document.body.contains(container)) { try { doc.destroy(); } catch (e) {} return; }
    container.innerHTML = '';
    var st = {
      doc: doc,
      container: container,
      toolbar: toolbar,
      title: title,
      baseW: contentWidth(container),
      scale: 1,
      items: [],
      observer: null,
      destroyed: false,
      zoomTimer: null,
      detachFns: []
    };
    vs = st;
    for (var i = 1; i <= doc.numPages; i++) {
      var page = await doc.getPage(i);
      var vp1 = page.getViewport({ scale: 1 });
      var frame = document.createElement('div');
      frame.className = 'page-frame pdf-frame';
      frame.dataset.page = String(i);
      frame.dataset.label = title + ' ' + i + '/' + doc.numPages + '쪽';
      var num = document.createElement('div');
      num.className = 'page-frame-num';
      num.textContent = i + ' / ' + doc.numPages + '쪽';
      var holder = document.createElement('div');
      holder.className = 'pdf-canvas-holder';
      holder.style.aspectRatio = vp1.width + ' / ' + vp1.height;
      frame.appendChild(num);
      frame.appendChild(holder);
      container.appendChild(frame);
      st.items.push({
        num: i, page: page, frame: frame, holder: holder, canvas: null,
        rendered: false, rendering: false, visible: false, renderedScale: 0
      });
    }
    layoutWidths(st);
    if (toolbar) {
      toolbar.hidden = false;
      var inBtn = toolbar.querySelector('#pdfZoomInBtn');
      var outBtn = toolbar.querySelector('#pdfZoomOutBtn');
      if (inBtn) inBtn.onclick = function () {
        var next = ZOOM_STEPS.find(function (z) { return z > st.scale + 0.01; });
        if (next) setScale(st, next);
      };
      if (outBtn) outBtn.onclick = function () {
        var prev = ZOOM_STEPS.slice().reverse().find(function (z) { return z < st.scale - 0.01; });
        if (prev) setScale(st, prev);
      };
    }
    updateToolbar(st);
    setupObserver(st);
    setupPinch(st, container.closest('.sheet-body'));
    // 첫 페이지는 즉시 렌더해서 화면에 바로 보이게
    st.items[0].visible = true;
    await renderItem(st, st.items[0]);
    if (st.items[1] && !st.destroyed) renderItem(st, st.items[1]);
    if (opts.onReady) opts.onReady({ numPages: doc.numPages });
  }

  /* ---------- 주요내용(8쪽) 요약 PDF: 정적 통 스크롤 ---------- */
  async function renderSummaryInto(container, opts) {
    opts = opts || {};
    var labelPrefix = opts.labelPrefix || '주요내용';
    var doc = await getSummaryDoc();
    container.innerHTML = '';
    var baseW = contentWidth(container);
    for (var i = 1; i <= doc.numPages; i++) {
      var page = await doc.getPage(i);
      var vp1 = page.getViewport({ scale: 1 });
      var frame = document.createElement('div');
      frame.className = 'page-frame pdf-frame';
      frame.dataset.page = String(i);
      frame.dataset.label = labelPrefix + ' ' + i + '/' + doc.numPages + '쪽';
      var num = document.createElement('div');
      num.className = 'page-frame-num';
      num.textContent = labelPrefix + ' ' + i + ' / ' + doc.numPages + '쪽';
      var holder = document.createElement('div');
      holder.className = 'pdf-canvas-holder';
      holder.style.aspectRatio = vp1.width + ' / ' + vp1.height;
      frame.appendChild(num);
      frame.appendChild(holder);
      container.appendChild(frame);
      var canvas = await renderPageToCanvas(page, baseW, MAX_CANVAS_PIXELS);
      holder.appendChild(canvas);
    }
    return doc.numPages;
  }

  async function summaryPageObjectUrl(pageNo) {
    var doc = await getSummaryDoc();
    var page = await doc.getPage(pageNo);
    var vp1 = page.getViewport({ scale: 1 });
    var targetW = Math.min(1400, Math.max(1000, Math.floor(vp1.width * 2)));
    var vp = page.getViewport({ scale: targetW / vp1.width });
    var canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    var ctx = canvas.getContext('2d', { alpha: false });
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    var blob = await new Promise(function (resolve) {
      canvas.toBlob(function (b) { resolve(b); }, 'image/jpeg', 0.9);
    });
    return blob ? URL.createObjectURL(blob) : '';
  }

  window.BudgetPdfViewer = {
    openViewer: openViewer,
    closeViewer: closeViewer,
    renderSummaryInto: renderSummaryInto,
    summaryPageObjectUrl: summaryPageObjectUrl,
    setZoom: function (z) { if (vs) setScale(vs, z); },
    getViewerState: function () {
      if (!vs) return null;
      return { scale: vs.scale, pages: vs.items.length, rendered: vs.items.filter(function (i) { return i.rendered; }).length };
    }
  };
})();
