/* 2027 예산 사업 관리 — PDF.js 세로 통 스크롤 뷰어
 * - 암호화된 .pdf.enc 를 복호화한 바이트(BudgetApi.getPdfBytes)를 PDF.js로 렌더
 * - 전체 페이지를 세로로 이어 붙인 캔버스 스크롤 + 확대/축소(핀치 / 더블탭 / 더블클릭 / Ctrl+휠)
 * - 쪽을 눌러 따로 확대 뷰어를 여는 기능은 없다(봉중 님 요청으로 제거)
 * - 상단 줌 툴바(− 100% + 두 손가락으로 확대)와 쪽 헤더(N / M쪽)는 두지 않는다(봉중 님 요청으로 제거)
 * - iOS Safari: iframe/1페이지 문제 없이 전체 페이지 스크롤
 */
(function () {
  'use strict';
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

  var summaryCrop = undefined;
  async function getSummaryCrop(doc) {
    if (summaryCrop === undefined) summaryCrop = await computeCrop(doc);
    return summaryCrop;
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

  /* ---------- 인쇄 여백(좌우 흰 여백) 크롭 경계 ----------
   * A4 쪽의 좌우 인쇄 여백을 잘라 본문이 화면 가로폭을 꽉 채우게 한다.
   * - 모든 쪽을 아주 작게(폭 160px) 한 번씩 그려 흰색이 아닌 픽셀의 좌우 끝을 모은다.
   * - 문서 전체 합집합 기준이라 어느 쪽의 글씨·표 테두리도 잘리지 않고, 쪽마다 배율이 달라지지 않는다.
   * - 양옆에 안전 여백(PAD)을 두고, 여백이 뚜렷하지 않으면(합쳐 5% 미만) 자르지 않는다.
   * - 내용이 쪽 절반에만 있는 문서처럼 과하게 커지는 경우를 막기 위해 최대 1.45배까지만 확대한다. */
  var CROP_SCAN_W = 160;
  var CROP_PAD = 0.008;
  var CROP_MIN_TRIM = 0.05;
  var CROP_MAX_ZOOM = 1.45;
  var CROP_NONWHITE = 240;

  async function computeCrop(doc) {
    var unionL = 1, unionR = 0, any = false;
    var canvas = document.createElement('canvas');
    var ctx = canvas.getContext('2d', { alpha: false });
    for (var i = 1; i <= doc.numPages; i++) {
      var page = await doc.getPage(i);
      var vp1 = page.getViewport({ scale: 1 });
      var s = CROP_SCAN_W / vp1.width;
      var w = Math.max(1, Math.round(vp1.width * s));
      var h = Math.max(1, Math.round(vp1.height * s));
      canvas.width = w;
      canvas.height = h;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      try {
        await page.render({ canvasContext: ctx, viewport: page.getViewport({ scale: s }) }).promise;
      } catch (e) {
        return null;
      }
      var data;
      try {
        data = ctx.getImageData(0, 0, w, h).data;
      } catch (e) {
        return null;
      }
      var left = -1, right = -1;
      for (var y = 0; y < h; y++) {
        var row = y * w * 4;
        for (var x = 0; x < w; x++) {
          var o = row + x * 4;
          if (data[o] < CROP_NONWHITE || data[o + 1] < CROP_NONWHITE || data[o + 2] < CROP_NONWHITE) {
            if (left < 0 || x < left) left = x;
            if (x > right) right = x;
          }
        }
      }
      if (left < 0 || right < 0) continue; // 빈 쪽
      any = true;
      if (left / w < unionL) unionL = left / w;
      if ((right + 1) / w > unionR) unionR = (right + 1) / w;
    }
    if (!any) return null;
    var l = Math.max(0, unionL - CROP_PAD);
    var r = Math.min(1, unionR + CROP_PAD);
    if (l + (1 - r) < CROP_MIN_TRIM) return null;
    var minW = 1 / CROP_MAX_ZOOM;
    if (r - l < minW) {
      var mid = (l + r) / 2;
      l = Math.max(0, mid - minW / 2);
      r = Math.min(1, l + minW);
      l = Math.max(0, r - minW);
    }
    return { l: l, r: r, w: r - l };
  }

  /* ---------- 공통: 캔버스로 페이지 한 장 그리기 ---------- */
  async function renderPageToCanvas(page, cssWidth, maxPixels, crop) {
    var vp1 = page.getViewport({ scale: 1 });
    var dpr = dprCap();
    var cropW = crop ? crop.w : 1;
    var scaleFactor = cssWidth / (vp1.width * cropW);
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
    var canvas;
    var ctx;
    if (crop) {
      // 쪽 전체를 임시 캔버스에 그린 뒤, 좌우 여백을 뺀 부분만 잘라 넣는다
      var src = document.createElement('canvas');
      src.width = w;
      src.height = h;
      var sctx = src.getContext('2d', { alpha: false });
      sctx.fillStyle = '#FFFFFF';
      sctx.fillRect(0, 0, w, h);
      await page.render({ canvasContext: sctx, viewport: vp }).promise;
      var sx = Math.max(0, Math.round(crop.l * w));
      var sw = Math.max(1, Math.min(w - sx, Math.round(crop.w * w)));
      canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = h;
      ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, sw, h);
      ctx.drawImage(src, sx, 0, sw, h, 0, 0, sw, h);
    } else {
      canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      ctx = canvas.getContext('2d', { alpha: false });
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
    }
    canvas.style.width = '100%';
    canvas.style.height = '100%';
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
      var canvas = await renderPageToCanvas(item.page, cssW, MAX_CANVAS_PIXELS, st.crop);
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
    var crop = await computeCrop(doc);
    if (!document.body.contains(container)) { try { doc.destroy(); } catch (e) {} return; }
    var cropW = crop ? crop.w : 1;
    var st = {
      doc: doc,
      container: container,
      title: title,
      baseW: contentWidth(container),
      scale: 1,
      crop: crop,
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
      var holder = document.createElement('div');
      holder.className = 'pdf-canvas-holder';
      holder.style.aspectRatio = (vp1.width * cropW) + ' / ' + vp1.height;
      frame.appendChild(holder);
      container.appendChild(frame);
      st.items.push({
        num: i, page: page, frame: frame, holder: holder, canvas: null,
        rendered: false, rendering: false, visible: false, renderedScale: 0
      });
    }
    layoutWidths(st);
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
    var crop = await getSummaryCrop(doc);
    var cropW = crop ? crop.w : 1;
    for (var i = 1; i <= doc.numPages; i++) {
      var page = await doc.getPage(i);
      var vp1 = page.getViewport({ scale: 1 });
      var frame = document.createElement('div');
      frame.className = 'page-frame pdf-frame';
      frame.dataset.page = String(i);
      frame.dataset.label = labelPrefix + ' ' + i + '/' + doc.numPages + '쪽';
      var holder = document.createElement('div');
      holder.className = 'pdf-canvas-holder';
      holder.style.aspectRatio = (vp1.width * cropW) + ' / ' + vp1.height;
      frame.appendChild(holder);
      container.appendChild(frame);
      var canvas = await renderPageToCanvas(page, baseW, MAX_CANVAS_PIXELS, crop);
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
      return { scale: vs.scale, pages: vs.items.length, rendered: vs.items.filter(function (i) { return i.rendered; }).length, crop: vs.crop };
    }
  };
})();
