
(function () {
  const NOTE_PREFIX = 'note_';
  let stateData = window.initialData || { congress_summary: {}, projects: [] };
  // 편성 필터 칩은 전체·국회증감·메모 3개만 둔다(증액·감액 칩은 제거).
  // 이전 값·저장값에 inc/dec/gov_up/gov_down 등 알 수 없는 값이 남아 있어도 'all'로 폴백한다.
  const FILTER_VALUES = ['all', 'congress', 'noted'];
  function normalizeFilter(v) { return FILTER_VALUES.indexOf(v) >= 0 ? v : 'all'; }
  let activeFilter = normalizeFilter('all');
  let activeAccount = 'all';
  let activeDept = 'all';
  let currentProject = null;   // lite row
  let currentProjFull = null;  // /api/project project
  let currentDetails = null;   // /api/project details

  // ---- 뒤로가기 스택: 창이 열려 있으면 앱이 닫히기 전에 열린 창부터 닫는다 ----
  const overlayStack = [];
  let historyOk = true;
  // 히스토리 초기 상태(replaceState)와 메인 가드 설치는 initHistoryGuard()에서 한다.

  let toastTimer = null;
  function showToast(msg, durationMs) {
    if (!els.toast) return;
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), durationMs || 1900);
  }

  function copyText(text) {
    const fallback = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { ta.setSelectionRange(0, text.length); } catch (e) {}
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
      } catch (e) { return false; }
    };
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(() => true).catch(() => fallback());
    }
    return Promise.resolve(fallback());
  }

  const els = {
    heroTotal: document.getElementById('heroTotal'),
    heroSub: document.getElementById('heroSub'),
    heroSubText: document.getElementById('heroSubText'),
    statCountSub: document.getElementById('statCountSub'),
    pdfActionRow: document.getElementById('pdfActionRow'),
    statCount: document.getElementById('statCount'),
    statSubCount: document.getElementById('statSubCount'),
    searchInput: document.getElementById('searchInput'),
    searchLine: document.getElementById('searchLine'),
    overlaySearchInput: document.getElementById('overlaySearchInput'),
    resetFiltersBtn: document.getElementById('resetFiltersBtn'),
    sortSelect: document.getElementById('sortSelect'),
    accountSelect: document.getElementById('accountSelect'),
    deptSelect: document.getElementById('deptSelect'),
    filterChips: document.getElementById('filterChips'),
    sumB26: document.getElementById('sumB26'),
    sumB27: document.getElementById('sumB27'),
    sumDiff: document.getElementById('sumDiff'),
    projectList: document.getElementById('projectList'),
    modalBackdrop: document.getElementById('modalBackdrop'),
    detailSheet: document.getElementById('detailSheet'),
    detailBody: document.getElementById('detailBody'),
    closeModalBtn: document.getElementById('closeModalBtn'),
    sheetTitle: document.getElementById('sheetTitle'),
    sheetSub: document.getElementById('sheetSub'),
    sheetStats: document.getElementById('sheetStats'),
    sheetExecPill: document.getElementById('sheetExecPill'),
    sheetCongressConfirm: document.getElementById('sheetCongressConfirm'),
    sheetOverview: document.getElementById('sheetOverview'),
    sheetGov: document.getElementById('sheetGov'),
    calcDetail: document.getElementById('calcDetail'),
    calcBlocks: document.getElementById('calcBlocks'),
    sheetExec: document.getElementById('sheetExec'),
    sheetCongressWrap: document.getElementById('sheetCongressWrap'),
    sheetContactsWrap: document.getElementById('sheetContactsWrap'),
    sheetSource: document.getElementById('sheetSource'),
    sheetNote: document.getElementById('sheetNote'),
    sheetMemoSource: document.getElementById('sheetMemoSource'),
    tabbar: document.querySelector('.tabbar'),
    openExtraRefBtn: document.getElementById('openExtraRefBtn'),
    extraRefBackdrop: document.getElementById('extraRefOverlay'),
    closeExtraRefBtn: document.getElementById('closeExtraRefBtn'),
    extraRefSub: document.getElementById('extraRefSub'),
    extraRefList: document.getElementById('extraRefList'),
    copySummaryBtn: document.getElementById('copySummaryBtn'),
    overlayFilterToggle: document.getElementById('overlayFilterToggle'),
    overlayFilterDesc: document.getElementById('overlayFilterDesc'),
    congressBackdrop: document.getElementById('congressModalBackdrop'),
    closeCongressBtn: document.getElementById('closeCongressBtn'),
    congressModalSub: document.getElementById('congressModalSub'),
    congressList: document.getElementById('congressList'),
    transferBackdrop: document.getElementById('transferModalBackdrop'),
    closeTransferBtn: document.getElementById('closeTransferBtn'),
    transferModalSub: document.getElementById('transferModalSub'),
    transferBody: document.getElementById('transferBody'),
    nationalJobsBackdrop: document.getElementById('nationalJobsOverlay'),
    closeNationalJobsBtn: document.getElementById('closeNationalJobsBtn'),
    nationalJobsSub: document.getElementById('nationalJobsSub'),
    nationalJobsBody: document.getElementById('nationalJobsBody'),
    futureFundBackdrop: document.getElementById('futureFundOverlay'),
    closeFutureFundBtn: document.getElementById('closeFutureFundBtn'),
    futureFundTitle: document.getElementById('futureFundTitle'),
    futureFundSub: document.getElementById('futureFundSub'),
    futureFundBody: document.getElementById('futureFundBody'),
    supp26Backdrop: document.getElementById('supp26Overlay'),
    closeSupp26Btn: document.getElementById('closeSupp26Btn'),
    supp26Title: document.getElementById('supp26Title'),
    supp26Sub: document.getElementById('supp26Sub'),
    supp26Body: document.getElementById('supp26Body'),
    kukchwiBackdrop: document.getElementById('kukchwiOverlay'),
    closeKukchwiBtn: document.getElementById('closeKukchwiBtn'),
    fundBalanceBackdrop: document.getElementById('fundBalanceOverlay'),
    closeFundBalanceBtn: document.getElementById('closeFundBalanceBtn'),
    fundBalanceSub: document.getElementById('fundBalanceSub'),
    fbTab1: document.getElementById('fbTab1'),
    fbTab2: document.getElementById('fbTab2'),
    fbPanel1: document.getElementById('fbPanel1'),
    fbPanel2: document.getElementById('fbPanel2'),
    fbSummary: document.getElementById('fbSummary'),
    fbChips: document.getElementById('fbChips'),
    fbTrend: document.getElementById('fbTrend'),
    fbTransfer: document.getElementById('fbTransfer'),
    fbLoans: document.getElementById('fbLoans'),
    copyFallbackBackdrop: document.getElementById('copyFallbackBackdrop'),
    closeCopyFallbackBtn: document.getElementById('closeCopyFallbackBtn'),
    copyFallbackText: document.getElementById('copyFallbackText'),
    copyFallbackRetryBtn: document.getElementById('copyFallbackRetryBtn'),
    copyFallbackLead: document.getElementById('copyFallbackLead'),
    openPdfBtn: document.getElementById('openPdfBtn'),
    pdfPromptBtn: document.getElementById('pdfPromptBtn'),
    openPdfBtnLabel: document.getElementById('openPdfBtnLabel'),
    sharePdfBtn: document.getElementById('sharePdfBtn'),
    sharePdfViewerBtn: document.getElementById('sharePdfViewerBtn'),
    pdfViewerBackdrop: document.getElementById('pdfViewerBackdrop'),
    pdfViewerTitle: document.getElementById('pdfViewerTitle'),
    pdfViewerSub: document.getElementById('pdfViewerSub'),
    pdfViewerPages: document.getElementById('pdfViewerPages'),
    closePdfViewerBtn: document.getElementById('closePdfViewerBtn'),
    toast: document.getElementById('toast'),
  };

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtAbsM(absM) {
    if (absM >= 1000000) {
      const eok = absM / 100;
      const jo = Math.floor(eok / 10000);
      const rem = Math.round((eok - jo * 10000) * 10) / 10;
      return rem > 0
        ? `${jo.toLocaleString('ko-KR')}조 ${rem.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}억원`
        : `${jo.toLocaleString('ko-KR')}조원`;
    }
    if (absM >= 100) {
      return (absM / 100).toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '억원';
    }
    return absM.toLocaleString('ko-KR', { maximumFractionDigits: 0 }) + '백만원';
  }

  function fmtM(val) {
    if (val === null || val === undefined || isNaN(val)) return '-';
    const n = Number(val);
    const sign = n < 0 ? '-' : '';
    return sign + fmtAbsM(Math.abs(n));
  }

  function fmtDiff(diff, pct) {
    if (diff === null || diff === undefined || isNaN(diff)) return { text: '-', cls: 'diff-flat' };
    const n = Number(diff);
    if (n === 0) return { text: '변동 없음', cls: 'diff-flat' };
    const sign = n > 0 ? '+' : '△';
    const valStr = fmtAbsM(Math.abs(n));
    const pctStr = (pct !== null && pct !== undefined && !isNaN(pct))
      ? ` (${n > 0 ? '+' : ''}${Number(pct).toFixed(1)}%)`
      : '';
    return { text: `${sign}${valStr}${pctStr}`, cls: n > 0 ? 'diff-up' : 'diff-down' };
  }

  // 표 셀 안의 금액 문자열을 숫자로: "△13,765", "51,341(+11,871)", "(신설)", "-"
  function parseAmt(s) {
    if (s === null || s === undefined) return null;
    let t = String(s).replace(/\s+/g, '');
    if (!t) return null;
    if (t === '-' || t === '–' || t === '—') return 0;
    if (/^\(신설\)$/.test(t) || t === '신설') return null;
    if (/^\(.*\)$/.test(t)) return null;
    const neg = /^[△▲]/.test(t);
    const m = t.replace(/^[△▲]/, '').match(/^[\d,]+(?:\.\d+)?/);
    if (!m) return null;
    const v = parseFloat(m[0].replace(/,/g, ''));
    if (isNaN(v)) return null;
    return neg ? -v : v;
  }

  function cleanName(s) {
    return String(s || '').replace(/\s+/g, '').replace(/[()\[\]<>·]/g, '');
  }

  function noteKey(p) {
    return NOTE_PREFIX + p.code + '_' + p.name;
  }

  // 메모 여부는 noteSet 캐시로 판단한다 (목록 렌더에서 localStorage를 매번 읽지 않는다)
  // IndexedDB 에 첨부파일만 있는 사업도 메모 보유로 인식한다(attachedKeys).
  const noteSet = new Set();
  const attachedKeys = new Set();
  function initNoteSet() {
    noteSet.clear();
    allItems().forEach(p => {
      if ((localStorage.getItem(noteKey(p)) || '').trim()) noteSet.add(noteKey(p));
    });
    attachedKeys.forEach(k => noteSet.add(k));
  }

  function hasNote(p) {
    return noteSet.has(noteKey(p));
  }

  // 사업 고유 키: 코드가 두 번 쓰인 사업(1056-315 제주/세종)은 code::pdf_file
  const codeCounts = {};
  function initCodeCounts() {
    Object.keys(codeCounts).forEach(k => delete codeCounts[k]);
    allItems().forEach(p => { codeCounts[p.code] = (codeCounts[p.code] || 0) + 1; });
  }
  function pkey(p) {
    if ((codeCounts[p.code] || 0) > 1) return p.code + '::' + (p.pdf_file || ('acct:' + (p.account || '')));
    return p.code;
  }

  // 사업비 + 비사업비 + 내부거래 + '26년 종료사업 전체
  function allItems() {
    return (stateData.projects || []).concat(stateData.non_projects || [], stateData.internals || [], stateData.ended_26 || []);
  }
  function isExtraItem(p) {
    return !!(p && (p.is_non_project || p.is_internal || p.is_excel_added || p.is_ended_26));
  }
  function cxSumOf(p) {
    return (p.cx || []).reduce((s, v) => s + (Number(v) || 0), 0);
  }
  // 목록 알약용 국회 증감 순합계(억원): 증액·감액·전남광주 이관을 모두 합친 값. b27 + 이 값×100 = fin.
  function congNetEokOf(p) {
    return Math.round(cxSumOf(p) * 100) / 100;
  }
  function congNetText(n) {
    const v = Math.abs(Math.round(n * 100) / 100);
    return v.toLocaleString('ko-KR', { maximumFractionDigits: 1 });
  }
  function finalMOf(p) {
    return (Number(p.b27) || 0) + cxSumOf(p) * 100;
  }

  // /api/extras 의 축약 키(c,n,d,a,b2,b7,df,dp,er,x,sd,sp,sr,ex,f,num)를 화면용 행으로 펼친다.
  function loadExtrasPayload(payload) {
    if (!payload || typeof payload !== 'object') return false;
    const expand = (arr, kind) => (arr || []).map(r => ({
      code: r.c, name: r.n, dept: r.d, account: r.a,
      b26: r.b2 === undefined ? null : r.b2,
      b27: r.b7 === undefined ? null : r.b7,
      diff: r.df === undefined ? null : r.df,
      diff_pct: r.dp === undefined ? null : r.dp,
      exec_rate: r.er === undefined ? null : r.er,
      exec_real_rate: r.e2 === undefined ? null : r.e2,
      exec_label: r.el || null,
      pdf_start: null, pdf_end: null, printed_page: null, pdf_file: '', pdf_pages: 0,
      cx: r.x || [],
      num: r.num === undefined ? null : r.num,
      is_non_project: kind === 'non',
      is_internal: kind === 'int',
      is_ended_26: kind === 'ended',
      is_excel_added: !!r.ex,
      source: (r.ex || kind === 'ended') ? '엑셀 돈표 보완' : 'HWPX 원문',
      src_doc: r.sd || '',
      src_pages: r.sp || '',
      src_row: r.sr === undefined ? null : r.sr,
      fin: r.f === undefined ? null : r.f,
    }));
    stateData.non_projects = expand(payload.n, 'non');
    stateData.internals = expand(payload.i, 'int');
    stateData.ended_26 = expand(payload.e, 'ended');
    stateData.extra_summary = payload.s || null;
    if (payload.s26 && typeof payload.s26 === 'object') stateData.supp26 = payload.s26;
    return true;
  }

  function loadExtrasAndRender() {
    if (stateData.non_projects && stateData.extra_summary) return; // 이미 initialData에 있으면 그대로
    fetch('api/extras').then(r => (r && r.ok ? r.json() : null)).then(payload => {
      if (!loadExtrasPayload(payload)) return;
      initCodeCounts();
      initNoteSet();
      renderHero();
      renderDeptChips();
      renderList();
      try {
        if (searchOverlay && searchOverlay.wrap && searchOverlay.wrap.classList.contains('open')) renderOverlayList();
      } catch (e) {}
      try {
        if (els.supp26Backdrop && els.supp26Backdrop.classList.contains('open')) renderSupp26();
      } catch (e) {}
    }).catch(() => {});
  }

  function fmtEokNum(absM) {
    // 백만원 → 억원 표기. 10억 이상은 정수 반올림, 10억 미만은 소수 1자리.
    if (absM === null || absM === undefined || isNaN(absM)) return '-';
    const eok = Number(absM) / 100;
    const a = Math.abs(eok);
    const r = a >= 10 ? Math.round(a) : Math.round(a * 10) / 10;
    return r.toLocaleString('ko-KR', { maximumFractionDigits: 1 });
  }

  function fmtEokPlain(eok) {
    // 억원 값을 원문 표기 그대로(소수 2자리까지) 살린다 — 이관 총괄표 등
    if (eok === null || eok === undefined || isNaN(eok)) return '-';
    const n = Math.round(Number(eok) * 100) / 100;
    return Math.abs(n).toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  }

  function fmtSignedM(m) {
    if (m === null || m === undefined || isNaN(m)) return '-';
    const n = Number(m);
    return (n > 0 ? '+' : (n < 0 ? '△' : '')) + fmtAbsM(Math.abs(n));
  }

  function renderHeroBreakdown() {
    if (!els.statCountSub) return;
    const es = stateData.extra_summary || {};
    const projects = stateData.projects || [];
    const nonProjects = stateData.non_projects || [];
    const hasNum = v => v !== null && v !== undefined && v !== '' && isFinite(Number(v));

    // 최종 확정액(백만원): extra_summary 의 최종값 우선, 없으면 각 목록의 fin 합계로 계산
    let bizM = null;
    if (es.business && hasNum(es.business.final)) bizM = Number(es.business.final);
    else if (projects.length) bizM = projects.reduce((s, p) => { const v = finMOf(p); return v > 0 ? s + v : s; }, 0);

    let nonM = null;
    if (es.non_project && hasNum(es.non_project.final)) nonM = Number(es.non_project.final);
    else if (nonProjects.length) nonM = nonProjects.reduce((s, p) => { const v = finMOf(p); return v > 0 ? s + v : s; }, 0);

    // 최종 편성값(fin > 0) 건수
    const bizCount = projects.length
      ? projects.filter(p => finMOf(p) > 0).length
      : (es.business && hasNum(es.business.count) ? Number(es.business.count) : null);
    const nonCount = nonProjects.length
      ? nonProjects.filter(p => finMOf(p) > 0).length
      : (es.non_project && hasNum(es.non_project.count) ? Number(es.non_project.count) : null);

    const rows = [];
    if (bizM !== null) {
      rows.push(`<span class="hss-line">사업비(${bizCount === null ? '-' : bizCount}개) <b>${(bizM / 1e6).toFixed(2)}조</b></span>`);
    }
    if (nonM !== null) {
      rows.push(`<span class="hss-line">비사업비(${nonCount === null ? '-' : nonCount}개) <b>${(nonM / 1e6).toFixed(2)}조</b></span>`);
    }
    if (!rows.length) { els.statCountSub.innerHTML = ''; els.statCountSub.hidden = true; return; }
    els.statCountSub.hidden = false;
    els.statCountSub.innerHTML = rows.join('');
  }

  // 최종 편성값(백만원). fin/f이 있으면 그 값, 없으면 정부안(b27) + 국회 증감(cx, 억원×100).
  function finMOf(p) {
    if (!p) return 0;
    const rawFin = (p.fin !== null && p.fin !== undefined && p.fin !== '') ? p.fin : p.f;
    if (rawFin !== null && rawFin !== undefined && rawFin !== '' && !isNaN(Number(rawFin))) return Number(rawFin);
    const cx = Array.isArray(p.cx) ? p.cx : (Array.isArray(p.x) ? p.x : []);
    return (Number(p.b27) || 0) + cx.reduce((s, v) => s + (Number(v) || 0) * 100, 0);
  }

  // '26 본예산(b26)과 증감('26比) = '27 최종(fin) − '26 본예산. 목록 행·정렬·요약 합계가 함께 쓴다.
  function b26Of(p) {
    const raw = p ? p.b26 : null;
    return (raw === null || raw === undefined || raw === '' || isNaN(raw)) ? 0 : Number(raw);
  }
  // 합계 전용: 과목 분리 사업의 중복 계상분(dup)은 '26 금액 합산에서 뺀다 (개별 행 표시는 b26Of 그대로)
  function b26SumOf(p) {
    return (p && p.dup) ? 0 : b26Of(p);
  }
  function diffMOf(p) {
    return Math.round((finMOf(p) - b26Of(p)) * 100) / 100;
  }
  function rowDiffInfo(p, finM) {
    const b26 = b26Of(p);
    const fin = Number(finM) || 0;
    if (b26 === 0 && fin > 0) return { text: `+${fmtAbsM(fin)} (신설)`, cls: 'diff-up' };
    const d = Math.round((fin - b26) * 100) / 100;
    if (d === 0) return { text: '변동 없음', cls: 'diff-flat' };
    const pct = b26 > 0 ? (d / b26 * 100) : null;
    return fmtDiff(d, pct);
  }

  function renderHero() {
    const cs = stateData.congress_summary || {};
    const projects = stateData.projects || [];
    if (cs.total_label) els.heroTotal.textContent = cs.total_label;
    if (cs.vs_gov_eok) {
      (els.heroSubText || els.heroSub).textContent = `정부안 대비 +${Number(cs.vs_gov_eok).toLocaleString('ko-KR')}억원 · 전년 대비 +${Number(cs.vs_prev_eok || 0).toLocaleString('ko-KR')}억원`;
    }
    // 세부사업 수: 최종 편성값(fin)이 0보다 큰 사업비 + 비사업비 세부사업 합계
    const nonProjects = stateData.non_projects || [];
    const es = stateData.extra_summary || {};
    const bizCount = projects.length
      ? projects.filter(p => finMOf(p) > 0).length
      : (es.business && es.business.count != null ? Number(es.business.count) : 0);
    const nonCount = nonProjects.length
      ? nonProjects.filter(p => finMOf(p) > 0).length
      : (es.non_project && es.non_project.count != null ? Number(es.non_project.count) : 0);
    els.statCount.textContent = `${bizCount + nonCount}개`;
    if (els.statSubCount && cs.sub_item_count !== undefined && cs.sub_item_count !== null && cs.sub_item_count !== '') {
      els.statSubCount.textContent = `${Number(cs.sub_item_count).toLocaleString('ko-KR')}개`;
    }
    renderHeroBreakdown();
  }

  function renderDeptChips() {
    const projects = stateData.projects || [];
    const accCounts = {};
    const accounts = [];
    projects.forEach(p => {
      const a = (p.account || '').trim();
      if (a) {
        if (!accCounts[a]) { accCounts[a] = 0; accounts.push(a); }
        accCounts[a]++;
      }
    });
    accounts.sort((a, b) => accCounts[b] - accCounts[a]);
    const accOpts = ['all', ...accounts];
    if (!accOpts.includes(activeAccount)) activeAccount = 'all';
    els.accountSelect.innerHTML = accOpts.map(a => {
      const label = a === 'all' ? '회계·기금' : `${escapeHtml(a)} (${accCounts[a]})`;
      return `<option value="${escapeHtml(a)}">${label}</option>`;
    }).join('');
    els.accountSelect.value = activeAccount;

    renderDeptOptions();
    updateResetButton();
  }

  function renderDeptOptions() {
    const projects = stateData.projects || [];
    const scoped = activeAccount === 'all'
      ? projects
      : projects.filter(p => (p.account || '').trim() === activeAccount);
    const counts = {};
    const depts = ['all'];
    scoped.forEach(p => {
      const d = (p.dept || '').trim();
      if (d) {
        if (!counts[d]) { counts[d] = 0; depts.push(d); }
        counts[d]++;
      }
    });
    if (!depts.includes(activeDept)) activeDept = 'all';
    els.deptSelect.innerHTML = depts.map(d => {
      const label = d === 'all' ? '실·국' : `${escapeHtml(d)} (${counts[d]})`;
      return `<option value="${escapeHtml(d)}">${label}</option>`;
    }).join('');
    els.deptSelect.value = activeDept;
  }

  // 검색어·회계·실국·편성칩·정렬 중 하나라도 기본값에서 바뀌었는지
  function isFilterDirty() {
    return (els.searchInput.value.trim() !== '')
      || (els.overlaySearchInput && els.overlaySearchInput.value.trim() !== '')
      || activeAccount !== 'all'
      || (els.accountSelect.value && els.accountSelect.value !== 'all')
      || activeDept !== 'all'
      || (els.deptSelect.value && els.deptSelect.value !== 'all')
      || els.sortSelect.value !== 'budget_desc'
      || normalizeFilter(activeFilter) !== 'all';
  }

  function updateResetButton() {
    if (!els.resetFiltersBtn) return;
    const dirty = isFilterDirty();
    els.resetFiltersBtn.disabled = !dirty;
    els.resetFiltersBtn.dataset.active = dirty ? 'true' : 'false';
  }

  // 검색어·회계·실국·정렬·편성칩을 모두 기본값으로 되돌린다
  function resetFilters() {
    if (els.searchInput) els.searchInput.value = '';
    if (els.overlaySearchInput) els.overlaySearchInput.value = '';

    activeAccount = 'all';
    els.accountSelect.value = 'all';

    activeDept = 'all';
    renderDeptOptions();
    els.deptSelect.value = 'all';

    els.sortSelect.value = 'budget_desc';

    activeFilter = 'all';
    els.filterChips.querySelectorAll('.chip').forEach(c => {
      c.setAttribute('aria-pressed', c.dataset.filter === 'all' ? 'true' : 'false');
    });

    if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
    remoteHits = {};
    lastSearchQ = '';

    renderList();
    syncOverlayFilterUi();
    try {
      if (searchOverlay && searchOverlay.wrap && searchOverlay.wrap.classList.contains('open')) renderOverlayList();
    } catch (e) {}
    updateResetButton();
    showToast('검색·필터·정렬을 초기화했어요');
  }

  let remoteHits = {};
  let searchTimer = null;
  let lastSearchQ = '';

  function findSubHit(p, qNoSpace) {
    if (!qNoSpace) return '';
    return remoteHits[pkey(p)] || '';
  }

  function triggerRemoteSearch(qNoSpace) {
    if (searchTimer) clearTimeout(searchTimer);
    if (!qNoSpace || qNoSpace.length < 2) {
      remoteHits = {};
      lastSearchQ = '';
      renderList();
      return;
    }
    searchTimer = setTimeout(async () => {
      try {
        lastSearchQ = qNoSpace;
        const res = await fetch(`api/search?q=${encodeURIComponent(qNoSpace)}`);
        if (!res.ok) return;
        const json = await res.json();
        if (lastSearchQ === qNoSpace) {
          remoteHits = json.hits || {};
          renderList();
        }
      } catch (e) {}
    }, 150);
  }

  // 요약 합계 3칸: 좁은 화면에서도 '36조' / '2,582.8억원' 단위로만 줄이 바뀌도록 나눠 넣는다.
  function setSumAmount(el, text) {
    const t = String(text ?? '').trim();
    const m = t.match(/^([+-]?[\d,]+조)\s+(.+)$/);
    el.innerHTML = m
      ? `<span>${escapeHtml(m[1])}</span><span>${escapeHtml(m[2])}</span>`
      : `<span>${escapeHtml(t)}</span>`;
  }

  function setSumDiff(el, d) {
    el.className = `fs-val ${d.cls}`;
    const t = String(d.text ?? '').trim();
    const m = t.match(/^(.*\S)\s+(\([^()]+\))$/);
    el.innerHTML = m
      ? `<span>${escapeHtml(m[1])}</span><span class="fs-pct">${escapeHtml(m[2])}</span>`
      : `<span>${escapeHtml(t)}</span>`;
  }

  // 현재 선택한 회계·실국·편성 필터를 통과하는지 (목록과 검색 오버레이가 같이 쓴다)
  function passesFilters(p) {
    const f = normalizeFilter(activeFilter);
    if (f === 'congress' && !((p.cx || []).length)) return false;
    if (f === 'noted' && !hasNote(p)) return false;
    if (activeAccount !== 'all' && p.account !== activeAccount) return false;
    if (activeDept !== 'all' && p.dept !== activeDept) return false;
    return true;
  }

  function sortListItems(list, sortBy) {
    list.sort((a, b) => {
      if (sortBy === 'budget_desc') return finMOf(b) - finMOf(a);
      if (sortBy === 'diff_desc') return diffMOf(b) - diffMOf(a);
      if (sortBy === 'diff_asc') return diffMOf(a) - diffMOf(b);
      if (sortBy === 'cong_desc') {
        const aHas = (a.cx || []).length ? 1 : 0;
        const bHas = (b.cx || []).length ? 1 : 0;
        if (aHas !== bHas) return bHas - aHas;
        const av = Math.abs((a.cx || []).reduce((s, v) => s + Number(v || 0), 0));
        const bv = Math.abs((b.cx || []).reduce((s, v) => s + Number(v || 0), 0));
        if (bv !== av) return bv - av;
        return finMOf(b) - finMOf(a);
      }
      if (sortBy === 'exec_desc') {
        const aNull = (a.exec_rate === null || a.exec_rate === undefined) ? 1 : 0;
        const bNull = (b.exec_rate === null || b.exec_rate === undefined) ? 1 : 0;
        if (aNull !== bNull) return aNull - bNull;
        const av = Number(a.exec_rate) || 0;
        const bv = Number(b.exec_rate) || 0;
        if (bv !== av) return bv - av;
        return finMOf(b) - finMOf(a);
      }
      if (sortBy === 'page_asc') {
        const ap = Number(a.num) || Number(a.pdf_start) || 99999;
        const bp = Number(b.num) || Number(b.pdf_start) || 99999;
        return ap - bp;
      }
      return 0;
    });
    return list;
  }

  function projectRowHtml(p, opts) {
    opts = opts || {};
    const qNoSpace = opts.qNoSpace || '';
    const cx = p.cx || [];
    const finM = finMOf(p);
    const amtM = finM;
    const d = rowDiffInfo(p, finM);
    // 국회 증감은 사업당 순합계 알약 1개로만 표시한다(건별 내역은 상세 팝업·국회증감 모달에서).
    const cxNet = congNetEokOf(p);
    const congPill = cx.length
      ? (cxNet === 0
        ? `<span class="pill pill-cong-zero">국회 변동 없음</span>`
        : `<span class="pill ${cxNet > 0 ? 'pill-cong-up' : 'pill-cong-down'}">국회 ${cxNet > 0 ? '+' : '△'}${congNetText(cxNet)}억</span>`)
      : '';
    const notePill = hasNote(p) ? `<span class="pill pill-note">메모</span>` : '';
    const excelPill = p.is_excel_added ? `<span class="pill pill-excel">엑셀 보완</span>` : '';
    const exclPill = p.is_internal ? `<span class="pill pill-excl">총지출 제외</span>` : '';
    const dupPill = p.dup ? `<span class="pill pill-dup">'26 총계 제외</span>` : '';
    const endedPill = p.is_ended_26 ? `<span class="pill pill-ended">'26년 종료</span>` : '';
    const execLabel = p.exec_label ? ("'" + p.exec_label) : "'26.7월";
    const execRef = (p.exec_rate !== null && p.exec_rate !== undefined)
      ? `<span class="row-exec"><span class="pill pill-exec">집행</span><span>${Number(p.exec_rate).toFixed(1)}%(${escapeHtml(execLabel)})</span></span>`
      : '';
    const subHit = qNoSpace ? findSubHit(p, qNoSpace) : '';
    const subHitHtml = subHit ? `<div class="row-subhit">↳ ${escapeHtml(subHit.replace(/^▪\s*/, ''))}</div>` : '';
    const acctHtml = (opts.showAccount !== false && p.account) ? `<span>· ${escapeHtml(p.account)}</span>` : '';
    return `
      <button type="button" class="project-row${opts.extra ? ' extra-row' : ''}" data-code="${escapeHtml(p.code)}" data-name="${escapeHtml(p.name)}" data-pdf="${escapeHtml(p.pdf_file || '')}">
        <div class="row-main">
          <div class="row-title">${escapeHtml(p.name)}</div>
          <div class="row-meta">
            <span>[${escapeHtml(p.code)}]</span>
            <span>${escapeHtml(p.dept)}</span>
            ${acctHtml}
            ${execRef}
            ${congPill}
            ${notePill}
            ${excelPill}
            ${exclPill}
            ${endedPill}
            ${dupPill}
            ${subHitHtml}
          </div>
        </div>
        <div class="row-right">
          <div class="row-amount">${p.is_ended_26 && amtM === 0 ? '-' : fmtM(amtM)}</div>
          <div class="row-diff ${d.cls}">${d.text}</div>
        </div>
      </button>
    `;
  }

  function extraPasses(p, qNoSpace) {
    if (!passesFilters(p)) return false;
    if (qNoSpace) {
      const hay = `${p.name} ${p.code} ${p.dept} ${p.account}`.replace(/\s+/g, '').toLowerCase();
      const subHit = findSubHit(p, qNoSpace);
      if (!hay.includes(qNoSpace) && !subHit) return false;
    }
    return true;
  }

  // 펼친 접힘 그룹 상태 기억 (목록이 다시 그려져도 유지)
  const extraOpen = new Set();
  if (els.projectList) {
    els.projectList.addEventListener('toggle', e => {
      const d = e.target;
      if (d && d.classList && d.classList.contains('extra-acc')) {
        const k = d.dataset.accKey || '';
        if (d.open) extraOpen.add(k); else extraOpen.delete(k);
      }
    }, true);
  }

  function renderList() {
    const projects = stateData.projects || [];
    const q = els.searchInput.value.trim().toLowerCase();
    const qNoSpace = q.replace(/\s+/g, '');

    let list = projects.filter(p => {
      if (!passesFilters(p)) return false;
      if (qNoSpace) {
        const hay = `${p.name} ${p.code} ${p.dept} ${p.account}`.replace(/\s+/g, '').toLowerCase();
        const subHit = findSubHit(p, qNoSpace);
        if (!hay.includes(qNoSpace) && !subHit) return false;
      }
      return true;
    });

    const sortBy = els.sortSelect.value;
    sortListItems(list, sortBy);

    // 비사업비·내부거래(접힘 그룹) — 그룹 금액은 모두 '27 최종(fin) 기준
    const nonAll = stateData.non_projects || [];
    const intAll = stateData.internals || [];
    const nonMatched = sortListItems(nonAll.filter(p => extraPasses(p, qNoSpace)), sortBy);
    const intMatched = sortListItems(intAll.filter(p => extraPasses(p, qNoSpace)), sortBy);
    // '26년 종료사업(1046-351·1056-353) — '27 편성 0, '26 본예산만 총지출 합계에 포함
    const endedAll = stateData.ended_26 || [];
    const endedMatched = sortListItems(endedAll.filter(p => extraPasses(p, qNoSpace)), sortBy);

    // 요약 합계 3칸은 총지출(일반지출) 기준: 사업비 + 비사업비 + '26년 종료사업, 내부거래·예치(intMatched)는 총지출 제외라 합산하지 않는다.
    // '26 본예산 / '27 최종(확정예산 fin) / 증감('26比) = 최종 − '26 본예산. 필터·검색에 매칭된 항목만 더한다.
    // 과목 분리로 '26 금액이 겹치는 두 사업(dup)은 개별 행 표시는 원문 그대로 두고 합계에서만 뺀다(b26SumOf).
    let tot26 = 0, totFin = 0;
    list.forEach(p => {
      tot26 += b26SumOf(p);
      totFin += finMOf(p);
    });
    nonMatched.forEach(p => {
      tot26 += b26SumOf(p);
      totFin += finMOf(p);
    });
    endedMatched.forEach(p => {
      tot26 += b26SumOf(p);
      totFin += finMOf(p);
    });
    tot26 = Math.round(tot26 * 100) / 100;
    totFin = Math.round(totFin * 100) / 100;
    const totDiff = Math.round((totFin - tot26) * 100) / 100;
    setSumAmount(els.sumB26, fmtM(tot26));
    setSumAmount(els.sumB27, fmtM(totFin));
    let sumD;
    if (tot26 === 0 && totFin > 0) sumD = { text: `+${fmtAbsM(totFin)} (신설)`, cls: 'diff-up' };
    else {
      const totPct = tot26 > 0 ? (totDiff / tot26) * 100 : null;
      sumD = fmtDiff(totDiff, totPct);
    }
    setSumDiff(els.sumDiff, sumD);

    let extraHtml = '';
    if (nonMatched.length || intMatched.length || endedMatched.length) {
      const groups = {};
      nonMatched.forEach(p => {
        const a = (p.account || '기타').trim() || '기타';
        (groups[a] = groups[a] || []).push(p);
      });
      const accOrder = Object.keys(groups).sort((a, b) => {
        const sa = groups[a].reduce((s, p) => s + finMOf(p), 0);
        const sb = groups[b].reduce((s, p) => s + finMOf(p), 0);
        return sb - sa;
      });
      extraHtml += `<div class="extra-section">`;
      if (nonMatched.length) {
        extraHtml += `<div class="extra-section-head">비사업비 <span class="extra-section-sub">인건비·기본경비 등 · 회계·기금별 맨 아래 배치 · 눌러서 펼침</span></div>`;
        accOrder.forEach(acc => {
          const items = groups[acc];
          const sum27 = items.reduce((s, p) => s + finMOf(p), 0);
          const key = 'acc:' + acc;
          const open = (qNoSpace || extraOpen.has(key)) ? ' open' : '';
          extraHtml += `<details class="extra-acc" data-acc-key="${escapeHtml(key)}"${open}>
            <summary class="extra-bar">
              <span class="extra-chev" aria-hidden="true">▸</span>
              <span class="extra-badge">비사업비</span>
              <span class="extra-acc-name">${escapeHtml(acc)}</span>
              <span class="extra-count">${items.length}건</span>
              <span class="extra-amt">${fmtM(sum27)}</span>
              <span class="extra-hint">인건비·기본경비 등 · 눌러서 펼치기</span>
            </summary>
            <div class="extra-list">${items.map(p => projectRowHtml(p, { qNoSpace, extra: true, showAccount: false })).join('')}</div>
          </details>`;
        });
      }
      if (intMatched.length) {
        const sumInt = intMatched.reduce((s, p) => s + finMOf(p), 0);
        const key = 'internal';
        const open = (qNoSpace || extraOpen.has(key)) ? ' open' : '';
        extraHtml += `<details class="extra-acc internal-acc" data-acc-key="${key}"${open}>
          <summary class="extra-bar">
            <span class="extra-chev" aria-hidden="true">▸</span>
            <span class="extra-badge extra-internal-badge">총지출 제외</span>
            <span class="extra-acc-name">내부거래·예치</span>
            <span class="extra-count">${intMatched.length}건</span>
            <span class="extra-amt">${fmtM(sumInt)}</span>
            <span class="extra-hint">전출·예탁·예치 · 총지출에서 제외</span>
          </summary>
          <div class="extra-list">${intMatched.map(p => projectRowHtml(p, { qNoSpace, extra: true, showAccount: true })).join('')}</div>
        </details>`;
      }
      if (endedMatched.length) {
        const sumEnded26 = endedMatched.reduce((s, p) => s + b26SumOf(p), 0);
        const key = 'ended';
        const open = (qNoSpace || extraOpen.has(key)) ? ' open' : '';
        extraHtml += `<details class="extra-acc ended-acc" data-acc-key="${key}"${open}>
          <summary class="extra-bar">
            <span class="extra-chev" aria-hidden="true">▸</span>
            <span class="extra-badge extra-ended-badge">'26년 종료</span>
            <span class="extra-acc-name">'26년 종료사업</span>
            <span class="extra-count">${endedMatched.length}건</span>
            <span class="extra-amt">'26 ${fmtM(sumEnded26)}</span>
            <span class="extra-hint">'27년 편성 0 · '26 본예산만 총지출 합계에 반영</span>
          </summary>
          <div class="extra-list">${endedMatched.map(p => projectRowHtml(p, { qNoSpace, extra: true, showAccount: true })).join('')}</div>
        </details>`;
      }
      extraHtml += `</div>`;
    }

    if (list.length === 0 && nonMatched.length === 0 && intMatched.length === 0 && endedMatched.length === 0) {
      els.projectList.innerHTML = `<div class="empty">조건에 맞는 예산 사업이 없어요.</div>`;
      return;
    }

    const mainPart = list.length
      ? list.map(p => projectRowHtml(p, { qNoSpace, showAccount: true })).join('')
      : `<div class="empty">조건에 맞는 사업비 사업이 없어요.</div>`;
    els.projectList.innerHTML = mainPart + extraHtml;
    syncSearchLineStuck();
  }

  // ---------------------------------------------------------------- detail tabs
  function activateTab(name) {
    document.querySelectorAll('.tab-btn').forEach(b => {
      b.setAttribute('aria-selected', b.dataset.tab === name ? 'true' : 'false');
    });
    ['summary', 'calc', 'exec', 'memo'].forEach(t => {
      const pane = document.getElementById('tab-' + t);
      if (pane) pane.hidden = (t !== name);
    });
    if (els.detailBody) els.detailBody.scrollTop = 0;
    if (els.detailSheet) els.detailSheet.scrollTop = 0;
    if (name === 'memo') {
      // 📤 PDF 공유를 누르는 순간 바로 공유되도록 메모·PDF 탭을 여는 동안 원문 PDF를 미리 받아 둔다
      const lite = currentProject || {};
      const proj = currentProjFull || {};
      prefetchProjectPdf(String(lite.code || proj.code || ''), pdfBaseName(proj) || pdfBaseName(lite));
    }
  }

  document.querySelectorAll('.tab-btn').forEach(b => {
    b.addEventListener('click', () => activateTab(b.dataset.tab));
  });

  function findLiteProject(code, name, pdfFile) {
    const ps = allItems();
    let hit = null;
    if (pdfFile) {
      // 같은 코드가 두 번 쓰인 사업(1056-315 제주/세종)은 pdf_file까지 같아야 같은 사업이다
      hit = ps.find(p => p.code === code && p.pdf_file === pdfFile && (!name || p.name === name))
        || ps.find(p => p.code === code && p.pdf_file === pdfFile);
    }
    if (!hit) hit = ps.find(p => p.code === code && p.name === name && (!pdfFile || p.pdf_file === pdfFile)) || null;
    if (!hit) hit = ps.find(p => p.code === code && p.name === name) || null;
    if (!hit) hit = ps.find(p => p.code === code) || null;
    return hit;
  }

  async function openProject(code, name, pdfFile, opts) {
    opts = opts || {};
    const lite = findLiteProject(code, name, pdfFile);
    if (!lite) return;
    currentProject = lite;
    currentProjFull = null;
    currentDetails = null;

    // Assistant reads selected project via mini-app state get
    localStorage.setItem('selected_project', JSON.stringify({
      code: lite.code,
      name: lite.name,
      pdf_file: lite.pdf_file || '',
      pdf_start: lite.pdf_start,
      pdf_end: lite.pdf_end
    }));

    els.sheetTitle.textContent = lite.name;
    const isEx = isExtraItem(lite);
    let srcTxt = '';
    if (isEx) {
      if (lite.source === '엑셀 돈표 보완' && lite.src_row) srcTxt = `엑셀 돈표 ${lite.src_row}행`;
      else if (lite.src_doc) srcTxt = `원문 ${lite.src_pages ? 'p.' + lite.src_pages + ' · ' : ''}${lite.src_doc}`;
      else srcTxt = '엑셀 돈표 보완';
    } else {
      srcTxt = '원문 ' + (lite.printed_page ? lite.printed_page + '쪽' : (lite.pdf_start + '~' + lite.pdf_end + '쪽'));
    }
    els.sheetSub.textContent = `[${lite.code}] · ${lite.dept}${lite.account ? ' · ' + lite.account : ''} · ${srcTxt}`;
    els.detailSheet.classList.toggle('is-extra', isEx);

    renderSheetStats(lite);

    els.sheetCongressConfirm.innerHTML = '';
    els.sheetCongressConfirm.hidden = true;
    els.sheetOverview.innerHTML = '<div class="ov-note">불러오는 중...</div>';
    els.sheetGov.innerHTML = '<div class="loading-note">불러오는 중...</div>';
    els.calcDetail.innerHTML = '<div class="loading-note">불러오는 중...</div>';
    els.calcBlocks.innerHTML = '';
    els.sheetExec.innerHTML = '<div class="loading-note">불러오는 중...</div>';
    els.sheetCongressWrap.innerHTML = '';
    els.sheetContactsWrap.innerHTML = '';
    els.sheetSource.innerHTML = '';
    els.sheetMemoSource.innerHTML = '';
    if (els.openPdfBtn) { els.openPdfBtn.disabled = true; if (els.openPdfBtnLabel) els.openPdfBtnLabel.textContent = '세부사업 설명자료 PDF'; }
    sharePdfAllowed = false;
    syncShareButtons();
    els.sheetNote.value = localStorage.getItem(noteKey(lite)) || '';
    renderMemoAttachments();

    activateTab('summary');
    els.modalBackdrop.classList.add('open');
    if (!opts.noHistory) pushOverlay('detail');

    const params = new URLSearchParams({ code: lite.code, name: lite.name });
    if (lite.pdf_file) params.set('pdf_file', lite.pdf_file);
    if (lite.account) params.set('account', lite.account);

    try {
      const res = await fetch(`api/project?${params.toString()}`);
      if (!res.ok) throw new Error('load_failed');
      const json = await res.json();
      if (!currentProject || currentProject.code !== lite.code || currentProject.name !== lite.name
        || (currentProject.pdf_file || '') !== (lite.pdf_file || '')) return;
      currentProjFull = json.project || {};
      currentDetails = json.details || {};
      renderDetails();
    } catch (_) {
      els.sheetOverview.innerHTML = '<div class="ov-note">핵심사항을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</div>';
      els.sheetGov.innerHTML = '';
      els.calcDetail.innerHTML = '<div class="none-box">불러오지 못했습니다.</div>';
      els.sheetExec.innerHTML = '<div class="none-box">불러오지 못했습니다.</div>';
    }
  }

  function renderDetails() {
    const proj = currentProjFull || {};
    const det = currentDetails || {};
    renderCongressConfirm(proj);
    renderOverview(det.overview_items);
    renderGov(det.gov_plan, proj);
    renderCalc(det.calc_basis);
    renderExec(proj, det.exec_detail, det.exec_nov26);
    renderCongress(proj);
    renderContacts(proj);
    renderSource(proj);
  }

  // -------- 상세 상단 KPI (4칸 한 줄 + 집행률 알약) --------
  function fmtStatEok(eok, digits) {
    // 억원 값을 지정 자리에서 반올림해 천단위 콤마로. 뒤쪽 0은 뗀다.
    const p = Math.pow(10, digits);
    const n = Math.abs(Number(eok) || 0);
    const r = Math.round(n * p) / p;
    const whole = Math.floor(r + 1e-9);
    const frac = Math.round((r - whole) * p);
    const wholeStr = whole.toLocaleString('ko-KR');
    if (!frac) return wholeStr;
    let fracStr = String(frac);
    while (fracStr.length < digits) fracStr = '0' + fracStr;
    fracStr = fracStr.replace(/0+$/, '');
    return `${wholeStr}.${fracStr}`;
  }

  // 값(백만원)을 ['11조', '6,799.5억'] 같은 조각으로 나눈다. 조·억 경계(공백)에서만 줄바꿈되게 하려는 것.
  function statAmtParts(m) {
    if (m === null || m === undefined || m === '' || isNaN(m)) return ['-'];
    const n = Number(m);
    if (Math.abs(n) < 1e-9) return ['0억'];
    const neg = n < 0;
    const a = Math.abs(n);
    let parts;
    if (a >= 1000000) {
      const eok = a / 100;
      let jo = Math.floor(eok / 10000);
      let rem = Math.round((eok - jo * 10000) * 10) / 10;
      if (rem >= 10000) { jo += 1; rem = 0; }
      parts = [jo.toLocaleString('ko-KR') + '조'];
      if (rem > 0) parts.push(fmtStatEok(rem, 1) + '억');
    } else if (a >= 100) {
      parts = [fmtStatEok(a / 100, 1) + '억'];
    } else {
      parts = [fmtStatEok(a / 100, 2) + '억'];
    }
    if (neg) parts[0] = '△' + parts[0];
    return parts;
  }

  function statAmtHtml(m, sign) {
    const parts = statAmtParts(m);
    const pre = sign || '';
    if (parts.length === 1) return `<span class="sv">${pre}${parts[0]}</span>`;
    return `<span class="sv">${pre}${parts[0]}</span> <span class="sv">${parts[1]}</span>`;
  }

  // 증감('26比): 최종 - '26본예산. '26이 0이고 최종이 양수면 국회·엑셀 신설 사업이다.
  function statDiffInfo(b26Raw, finM) {
    const b26 = (b26Raw === null || b26Raw === undefined || b26Raw === '' || isNaN(b26Raw)) ? 0 : Number(b26Raw);
    const fin = Number(finM) || 0;
    if (b26 === 0 && fin > 0) {
      return { cls: 'diff-up', amtHtml: statAmtHtml(fin, '+'), sub: '(신설)', subCls: 'diff-up' };
    }
    const d = Math.round((fin - b26) * 100) / 100;
    if (d === 0) return { cls: 'diff-flat', amtHtml: '<span class="sv">변동 없음</span>', sub: '' };
    const up = d > 0;
    const pct = b26 > 0 ? (d / b26 * 100) : null;
    const sub = (pct !== null && isFinite(pct)) ? `(${up ? '+' : ''}${pct.toFixed(1)}%)` : '';
    return {
      cls: up ? 'diff-up' : 'diff-down',
      amtHtml: statAmtHtml(Math.abs(d), up ? '+' : '△'),
      sub,
      subCls: up ? 'diff-up' : 'diff-down'
    };
  }

  function renderSheetStats(lite) {
    const finM = finMOf(lite);
    const d = statDiffInfo(lite.b26, finM);
    els.sheetStats.innerHTML = `
      <div class="stat-box"><div class="stat-box-label">'26본예산</div><div class="stat-box-val">${statAmtHtml(lite.b26)}</div></div>
      <div class="stat-box"><div class="stat-box-label">'27정부안</div><div class="stat-box-val">${statAmtHtml(lite.b27)}</div></div>
      <div class="stat-box kpi-final"><div class="stat-box-label">'27최종</div><div class="stat-box-val">${statAmtHtml(finM)}</div></div>
      <div class="stat-box"><div class="stat-box-label">증감('26比)</div><div class="stat-box-val ${d.cls}">${d.amtHtml}</div>${d.sub ? `<div class="stat-box-sub ${d.subCls}">${d.sub}</div>` : ''}</div>
    `;
    const hasExec = lite.exec_rate !== null && lite.exec_rate !== undefined && !isNaN(lite.exec_rate);
    let pillHtml = '';
    if (hasExec) {
      const rStr = Number(lite.exec_rate).toFixed(1);
      const lbl = lite.exec_label ? ("'" + lite.exec_label) : "'26.7월";
      pillHtml = `${escapeHtml(lbl)} 집행 <b>${rStr}%</b>`;
      const rr = lite.exec_real_rate;
      if (rr !== null && rr !== undefined && !isNaN(Number(rr)) && Number(rr).toFixed(1) !== rStr) {
        pillHtml += ` (실집행 <b>${Number(rr).toFixed(1)}%</b>)`;
      }
    }
    els.sheetExecPill.innerHTML = pillHtml;
    els.sheetExecPill.hidden = !hasExec;
  }

  // -------- Tab 1: 사업개요 --------
  function renderOvTable(tb) {
    if (!tb || !Array.isArray(tb.rows) || tb.rows.length === 0) return '';
    const headers = Array.isArray(tb.headers) ? tb.headers : [];
    const unit = tb.unit ? `<div class="ov-table-unit">단위: ${escapeHtml(tb.unit)}</div>` : '';
    const rowsHtml = tb.rows.map(r => {
      if (!r) return '';
      if (r.section) return `<div class="ov-tsec">${escapeHtml(r.section)}</div>`;
      const nameHtml = r.name ? `<div class="ov-tname">${escapeHtml(r.name)}</div>` : '';
      const cells = Array.isArray(r.cells) ? r.cells : [];
      const fieldsHtml = cells.map((c, i) => {
        const val = String(c == null ? '' : c);
        if (!val.trim()) return '';
        const lines = val.split('\n').filter(x => x.trim() !== '');
        if (headers.length <= 1 || !headers[i]) {
          const lineHtml = lines.map(x => {
            const m = x.match(/^[-–]\s+([\s\S]*)$/);
            const show = m ? `· ${m[1]}` : x;
            return `<span class="ov-tline">${escapeHtml(show)}</span>`;
          }).join('');
          return `<div class="ov-tfield ov-tfield-wide">${lineHtml}</div>`;
        }
        const lineHtml = lines.map(x => `<span class="ov-tline">${escapeHtml(x)}</span>`).join('');
        return `<div class="ov-tfield"><span class="ov-tk">${escapeHtml(headers[i])}</span><span class="ov-tv">${lineHtml}</span></div>`;
      }).join('');
      return `<div class="ov-trow">${nameHtml}<div class="ov-tfields">${fieldsHtml}</div></div>`;
    }).join('');
    return `<div class="ov-table">${unit}${rowsHtml}</div>`;
  }

  function renderOvNote(n, deep) {
    const s = String(n == null ? '' : n);
    if (/^지원한도\s*—\s*/.test(s)) {
      const rest = s.replace(/^지원한도\s*—\s*/, '');
      return `<div class="ov-gnote ov-gnote-limit"><span class="ov-glimit">지원한도</span>${escapeHtml(rest)}</div>`;
    }
    const m = s.match(/^([*※·▴→])\s*([\s\S]*)$/);
    const mk = m ? m[1] : '·';
    const txt = m ? m[2] : s;
    const subMark = (mk === '▴' || mk === '·' || mk === '→');
    const cls = 'ov-gnote' + ((deep || subMark) ? ' ov-deep' : '');
    return `<div class="${cls}"><span class="ov-gmk">${escapeHtml(mk)}</span>${escapeHtml(txt)}</div>`;
  }

  function renderOvGroup(g, gi) {
    const title = String((g && g.title) || '');
    const tm = title.match(/^([\s\S]*?)\s*(\([^()]*\))$/);
    const nameHtml = escapeHtml(tm ? tm[1] : title);
    const perHtml = tm ? ` <span class="ov-gper">${escapeHtml(tm[2])}</span>` : '';
    const items = Array.isArray(g && g.items) ? g.items : [];
    const itemsHtml = items.map(it => {
      const t = (typeof it === 'string') ? it : ((it && it.t) || '');
      const notes = (it && Array.isArray(it.notes)) ? it.notes : [];
      const notesHtml = notes.map(n => renderOvNote(n)).join('');
      const tm2 = t.match(/^(\([^()]{1,30}\))\s*([\s\S]*)$/);
      const tHtml = tm2 ? `<span class="ov-glead">${escapeHtml(tm2[1])}</span> ${escapeHtml(tm2[2])}` : escapeHtml(t);
      return `<div class="ov-gitem"><div class="ov-gt">${tHtml}</div>${notesHtml}</div>`;
    }).join('');
    const gnotes = Array.isArray(g && g.notes) ? g.notes : [];
    const gnotesHtml = gnotes.length ? `<div class="ov-gnotes">${gnotes.map(n => renderOvNote(n)).join('')}</div>` : '';
    return `<div class="ov-group t${gi % 4}"><div class="ov-ghead"><span class="ov-gpill">${nameHtml}${perHtml}</span></div><div class="ov-gitems">${itemsHtml}</div>${gnotesHtml}</div>`;
  }

  function renderOverview(items) {
    if (!Array.isArray(items) || items.length === 0) {
      els.sheetOverview.innerHTML = '<div class="ov-note">사업개요 내용이 없습니다.</div>';
      return;
    }
    els.sheetOverview.innerHTML = items.map(it => {
      const label = String(it.label || '');
      const labelHtml = label ? `<span class="ov-label">${escapeHtml(label)}</span>` : '';
      const bodyHtml = it.body ? `<div class="ov-body">${escapeHtml(it.body)}</div>` : '';
      const groups = Array.isArray(it.groups) ? it.groups : [];
      const groupsHtml = groups.length ? `<div class="ov-groups">${groups.map((g, gi) => renderOvGroup(g, gi)).join('')}</div>` : '';
      const tableHtml = it.table ? renderOvTable(it.table) : '';
      const subs = Array.isArray(it.subs) ? it.subs : [];
      const subsHtml = subs.map(s => {
        const txt = (typeof s === 'string') ? s : (s.t || '');
        const deep = (typeof s === 'object' && s.m && s.m !== 'ㅇ' && s.m !== '○' && s.m !== '◦');
        const nested = (typeof s === 'object' && s.table) ? renderOvTable(s.table).replace('class="ov-table"', 'class="ov-table ov-nested"') : '';
        return `<div class="ov-sub" style="${deep ? 'margin-left:10px' : ''}">${escapeHtml(txt)}</div>${nested}`;
      }).join('');
      // 모든 항목을 라벨 위·본문 아래 전체 폭 배치로 통일한다(외부평가 제목줄 배지와 같은 흐름).
      return `<div class="ov-item">${labelHtml}<div class="ov-main">${bodyHtml}${groupsHtml}${tableHtml}${subsHtml}</div></div>`;
    }).join('');
  }

  // -------- Tab 1: 3. '27년 주요내용 --------
  function novHasAdj(en) {
    if (!en) return false;
    const t = Number(en.total), b = Number(en.b26);
    if (!isFinite(t) || !isFinite(b)) return false;
    return Math.abs(t - b) >= 1;
  }
  function novAdjMeta(en) {
    if (!novHasAdj(en)) return '';
    const t = Number(en.total), b = Number(en.b26);
    const aRaw = (en.add !== null && en.add !== undefined && !isNaN(Number(en.add))) ? Number(en.add) : (t - b);
    const aStr = (aRaw >= 0 ? '+' : '−') + fmtNovNum(Math.abs(aRaw));
    return `<div class="gc-nov-meta">예산현액 ${fmtNovNum(t)}백만 = 본예산 ${fmtNovNum(b)} + 추경·변경 ${aStr}</div>`;
  }
  function gcExecPillHtml(en) {
    if (!en) return '';
    if (en.rate === null || en.rate === undefined || isNaN(Number(en.rate))) return '';
    const rStr = Number(en.rate).toFixed(1);
    let txt = `'26.11 집행 ${rStr}%`;
    const rr = en.real_rate;
    if (rr !== null && rr !== undefined && !isNaN(Number(rr)) && Number(rr).toFixed(1) !== rStr) {
      txt += ` · 실 ${Number(rr).toFixed(1)}%`;
    }
    const adj = novHasAdj(en);
    if (adj) txt += ` (현액 ${fmtNovNum(en.total)}백만)`;
    return `<span class="gc-exec-pill${adj ? ' gc-exec-adj' : ''}">${escapeHtml(txt)}</span>`;
  }

  function renderGov(gp, proj) {
    if (!gp) { els.sheetGov.innerHTML = "<div class=\"none-box\">'27년 주요내용이 없습니다.</div>"; return; }
    const rows = Array.isArray(gp.rows) ? gp.rows : [];
    if (rows.length === 0) {
      const lines = Array.isArray(gp.lines) ? gp.lines : [];
      if (lines.length) {
        els.sheetGov.innerHTML = `<div class="overview-box">${lines.map(l => `<div class="ov-body">${escapeHtml(l)}</div>`).join('')}</div>`;
      } else {
        els.sheetGov.innerHTML = "<div class=\"none-box\">'27년 주요내용이 없습니다.</div>";
      }
      return;
    }

    const isBimok = r => /비목/.test(r.t || '');
    const pname = cleanName(proj.name);
    let rootIdx = rows.findIndex(r => r.lv === 0 && !isBimok(r) && (cleanName(r.t) === pname || pname.includes(cleanName(r.t)) || cleanName(r.t).includes(pname)));
    if (rootIdx < 0) rootIdx = rows.findIndex(r => r.lv === 0 && !isBimok(r));
    if (rootIdx < 0) rootIdx = 0;
    const root = rows[rootIdx];

    // root 다음의 다른 최상위(비목 제외) 사업이 나오면 그 앞까지를 이 사업의 표로 본다
    let cutIdx = rows.length;
    for (let i = rootIdx + 1; i < rows.length; i++) {
      if (rows[i].lv === 0 && !isBimok(rows[i])) { cutIdx = i; break; }
    }
    const mainRows = rows.slice(rootIdx, cutIdx);
    const children = mainRows.slice(1);
    const positiveLv = children.map(r => r.lv).filter(v => typeof v === 'number' && v > 0);
    const baseLv = positiveLv.length ? Math.min.apply(null, positiveLv) : 1;

    // 산출설명 줄 정돈: 추출 과정에서 앞줄 끝에 붙어 버린 항목 마커(①, ○, ㅇ, - ( 등)가
    // 남아 있으면 여기서 한 번 더 줄을 나눈다. (1)/(2), Ⅰ/Ⅱ, '1인당 연 1백만원' 같은
    // 괄호 참조·문장 어구는 건드리지 않는다.
    const splitDetMarks = (raw) => {
      const s = String(raw == null ? '' : raw).replace(/\u0002/g, '· ').trim();
      if (!s) return [];
      const cuts = [];
      const scan = (re, prevOk) => {
        let m; re.lastIndex = 0;
        while ((m = re.exec(s)) !== null) {
          if (m.index > 0 && (!prevOk || prevOk(s[m.index - 1]))) cuts.push(m.index);
        }
      };
      scan(/[①-⑳㉠-㉭↳◾⚬∙]/g);
      scan(/[○ㅇ◦]/g, ch => /[\s0-9)\]}%원월명건개회천]/.test(ch));
      scan(/[가나다라마바사아자차카타파하]\.\s/g, ch => /[\s0-9)\]%원만천억명건개회월]/.test(ch));
      scan(/[–—](?=\s)/g, ch => /[\d)\]%원명건개월]/.test(ch));
      let m;
      const reSpaceDot = /\s[ㆍ･]\s/g;
      while ((m = reSpaceDot.exec(s)) !== null) cuts.push(m.index + 1);
      const reDashParen = /\s[-–]\s*(?=\()/g;
      while ((m = reDashParen.exec(s)) !== null) cuts.push(m.index + 1);
      if (!cuts.length) return [s];
      cuts.sort((a, b) => a - b);
      const out = [];
      let prev = 0;
      for (const i of cuts) {
        if (i <= prev) continue;
        const seg = s.slice(prev, i).trim();
        if (seg) out.push(seg);
        prev = i;
      }
      const tail = s.slice(prev).trim();
      if (tail) out.push(tail);
      // 마커만 떨어진 조각(예: '↳', '③')은 뒤 조각(없으면 앞 조각)에 붙인다
      const bare = /^[↳①-⑳㉠-㉭○ㅇ◦·•∙*※\-–]+$/;
      const merged = [];
      for (let i = 0; i < out.length; i++) {
        const seg = out[i];
        if (bare.test(seg) && i + 1 < out.length) { out[i + 1] = seg + ' ' + out[i + 1]; continue; }
        if (bare.test(seg) && merged.length) { merged[merged.length - 1] += ' ' + seg; continue; }
        merged.push(seg);
      }
      return merged;
    };

    // 산출설명 줄: 인위적인 점(·)을 붙이지 않고 원문 기호(-, ○, ① 등)는 그대로 두어
    // 계층별 왼쪽 여백만으로 구분한다.
    // '- (사업명)' 0px · ①/②/③ 8px · ○/ㅇ 14px · ·/* 22px (계산용 '- '은 앞 항목 아래로,
    // 기호 없는 이어짐 줄은 앞 줄 여백을 따른다)
    const makeDetHtml = () => {
      const pad = { 27: 0, 26: 0 };
      const pxFor = (t, prev) => {
        if (/^[-–—]\s*\(/.test(t)) return 0;
        if (/^[-–—]/.test(t)) return prev > 0 ? (prev >= 22 ? 22 : 16) : 0;
        if (/^[①-⑳㉠-㉭]/.test(t)) return 8;
        if (/^[○ㅇ⚬◦▪◾]/.test(t)) return 14;
        if (/^[·•∙*※ㆍ･]/.test(t)) return 22;
        return prev;
      };
      return (arr, yr) => {
        const lines = [];
        (Array.isArray(arr) ? arr : []).forEach(x => { splitDetMarks(x).forEach(s => lines.push(s)); });
        return lines.map(t => {
          const px = pxFor(t, pad[yr]);
          pad[yr] = px;
          return `<div class="gc-det" style="padding-left:${px}px">${escapeHtml(t)}</div>`;
        }).join('');
      };
    };

    // '26년 금액이 '-' 또는 '(신설)'인 신설 사업은 0으로 바꾸지 않고 없는 금액(null)으로 둔다
    // (0으로 파싱하면 '26년 대비 증감이 +금액으로 잘못 표시된다 — 4152-356·4155-362 등)
    const parseAmtOrNew = (s) => {
      const t = String(s == null ? '' : s).trim();
      if (!t || /^[-–—]+$/.test(t)) return null;
      return parseAmt(s);
    };
    const isDash = (s) => /^[-–—]+$/.test(String(s == null ? '' : s).trim());
    const total27 = parseAmtOrNew(root.v27);
    const total26 = parseAmtOrNew(root.v26);
    const rootNew = /신설/.test(String(root.v26 || '')) || (isDash(root.v26) && total27 !== null && total27 > 0);
    const td = fmtDiff((total27 !== null && total26 !== null) ? total27 - total26 : null,
      (total27 !== null && total26) ? ((total27 - total26) / total26) * 100 : null);
    const tdText = (rootNew && td.text === '-') ? '신설' : td.text;
    const tdCls = (rootNew && td.text === '-') ? 'diff-new' : td.cls;

    // 최상위 □ 총괄
    let rootName = (root.m || '') + ' ' + (root.t || '');
    const rootClean = cleanName(root.t);
    if (pname && rootClean && !rootClean.includes(pname) && !pname.includes(rootClean)) {
      rootName = '□ ' + proj.name;
    }
    let html = `
      <div class="gov-total">
        <div class="gov-total-name">${escapeHtml(rootName)}</div>
        <div class="gov-total-row">
          <div class="gov-total-amt">${escapeHtml(root.v27 || '-')}<span class="gov-total-sub"> 백만원</span></div>
          <div class="gov-total-sub">'26년 ${escapeHtml(root.v26 || '-')} · <span class="${tdCls}">${tdText}</span></div>
        </div>
      </div>`;

    // 내역사업(하위 1단계) 그룹 구성 (비목 표는 금액 테이블에만 둔다)
    const items = [];
    let cur = null;
    for (const r of children) {
      if (isBimok(r)) break;
      if (r.lv === baseLv || !cur) {
        cur = { row: r, subs: [] };
        items.push(cur);
      } else {
        cur.subs.push(r);
      }
    }

    if (items.length) {
      // 내역사업 카드 — 기본은 접힘(사업명·금액·증감 배지·비중 막대 바만 표시).
      // 누르면 그 내역사업의 세부 내내역·산출설명·하위 계층 행이 펼쳐진다.
      const subHasContent = sr => Boolean(
        String(sr.t || '').trim() || String(sr.v27 || '').trim() || String(sr.v26 || '').trim()
        || (Array.isArray(sr.d26) && sr.d26.length) || (Array.isArray(sr.d27) && sr.d27.length)
      );
      const cardsHtml = items.map(it => {
        const r = it.row;
        const v27 = parseAmtOrNew(r.v27);
        const v26 = parseAmtOrNew(r.v26);
        let pct = null;
        if (v27 !== null && total27) pct = Math.max(0, Math.min(100, (v27 / total27) * 100));
        let barCls = 'bar-flat';
        if (v27 !== null && v26 !== null) barCls = v27 > v26 ? 'bar-up' : (v27 < v26 ? 'bar-down' : 'bar-flat');
        else if (v27 !== null && v27 < 0) barCls = 'bar-down';
        const dd = (v27 !== null && v26 !== null)
          ? fmtDiff(v27 - v26, v26 > 0 ? ((v27 - v26) / v26) * 100 : null)
          : fmtDiff(null, null);
        const isNew = /신설/.test(String(r.v26 || '')) || /신설/.test(String(r.v27 || ''))
          || (isDash(r.v26) && v27 !== null && v27 > 0);
        let badgeHtml = '';
        if (dd.text !== '-') badgeHtml = `<span class="gc-badge ${dd.cls}">${escapeHtml(dd.text)}</span>`;
        else if (isNew) badgeHtml = `<span class="gc-badge diff-new">신설</span>`;

        const d27 = Array.isArray(r.d27) ? r.d27 : [];
        const d26 = Array.isArray(r.d26) ? r.d26 : [];
        const subs = (it.subs || []).filter(subHasContent);
        const hasDetail = d27.length > 0 || d26.length > 0 || subs.length > 0 || Boolean(r.desc);

        const nameHtml = escapeHtml(((r.m || '') + ' ' + (r.t || '')).trim());
        const amtHtml = `<span class="gc-amt">${escapeHtml(r.v27 || '-')}</span><span class="gc-unit">백만원</span>`;
        const pctHtml = pct !== null ? `<span class="gc-pct">비중 ${pct.toFixed(1)}%</span>` : '';
        const execPill = gcExecPillHtml(r.exec_nov);
        const novMeta = novAdjMeta(r.exec_nov);
        const descHtml = r.desc ? `<div class="gc-desc">${escapeHtml(r.desc)}</div>` : '';

        // 펼칠 세부 항목이 없으면 화살표 없는 한 줄 카드
        if (!hasDetail) {
          return `<div class="gov-card gc-plain">
            <div class="gc-plain-row">
              <span class="gc-titlewrap"><span class="gc-name">${nameHtml}</span>${execPill}</span>
              <span class="gc-plain-right"><span class="gc-amt-wrap">${amtHtml}</span>${badgeHtml}${pctHtml}</span>
            </div>
            ${novMeta}
          </div>`;
        }

        const detHtml = makeDetHtml();
        const amtOf = v => { const s = String(v == null ? '' : v).trim(); return (s && !/^[-–—]+$/.test(s)) ? s : ''; };
        const subs27 = [];
        const subs26 = [];
        subs.forEach(sr => {
          const sd27 = Array.isArray(sr.d27) ? sr.d27 : [];
          const sd26 = Array.isArray(sr.d26) ? sr.d26 : [];
          const sv26Txt = amtOf(sr.v26);
          const sv27Txt = amtOf(sr.v27);
          const sname = ((sr.m || '') + ' ' + (sr.t || '')).trim();
          const sd27Html = sd27.length ? detHtml(sd27, 27) : '';
          const sd26Html = sd26.length ? detHtml(sd26, 26) : '';
          // '27년 금액도 '27년 내역도 없는 '26년 전용 행은 '27년 목록에서 빼고 '26년 내역 쪽에만 둔다.
          // ('27년 자리에 '26년 금액이 대신 찍히던 문제)
          if (!sv27Txt && !sd27.length) {
            if (sname || sd26.length) {
              const h26 = sname
                ? (sv26Txt
                  ? `<div class="gc-sub-h26 gcs-top"><span>${escapeHtml(sname)}</span><span class="gcs-amt">${escapeHtml(sv26Txt)}</span></div>`
                  : `<div class="gc-sub-h26">${escapeHtml(sname)}</div>`)
                : '';
              subs26.push(`${h26}${sd26Html}`);
            }
            return;
          }
          const sv27 = parseAmtOrNew(sr.v27);
          const sv26 = parseAmtOrNew(sr.v26);
          const sd = (sv27 !== null && sv26 !== null) ? fmtDiff(sv27 - sv26, sv26 > 0 ? ((sv27 - sv26) / sv26) * 100 : null) : null;
          const samt = sv27Txt;
          const hasMeta = Boolean(sv26Txt && sv27Txt);
          const hasHead = Boolean(sname || samt || hasMeta);
          const sPill = gcExecPillHtml(sr.exec_nov);
          const sNovMeta = novAdjMeta(sr.exec_nov);
          subs27.push(`<div class="gc-sub${hasHead ? '' : ' gc-sub-cont'}" style="margin-left:${Math.max(0, (sr.lv - baseLv - 1)) * 10}px">
            ${hasHead ? `<div class="gcs-top"><span class="gcs-namewrap"><span>${escapeHtml(sname)}</span>${sPill}</span>${samt ? `<span class="gcs-amt">${escapeHtml(samt)}</span>` : ''}</div>` : ''}
            ${sNovMeta}
            ${hasMeta ? `<div class="gc-meta">'26년 ${escapeHtml(sv26Txt)}${sd ? ` · <span class="${sd.cls}">${sd.text}</span>` : ''}</div>` : ''}
            ${sd27Html}
          </div>`);
          if (sd26.length) {
            subs26.push(`${sname ? `<div class="gc-sub-h26">${escapeHtml(sname)}</div>` : ''}${sd26Html}`);
          }
        });
        // 카드 안의 모든 '27년 설명(카드 → 하위 행 순)이 끝난 뒤에 '26년 내역을 카드당 한 번만 연다.
        const has27Det = d27.length > 0 || subs.some(sr => Array.isArray(sr.d27) && sr.d27.length);
        const d26Parts = [];
        if (d26.length) d26Parts.push(detHtml(d26, 26));
        d26Parts.push(...subs26);
        const has26Det = d26Parts.length > 0;
        const det27Block = has27Det
          ? `<div class="gc-dets"><div class="gc-sec-label">'27년 내역</div>${detHtml(d27, 27)}${subs27.join('')}</div>`
          : subs27.join('');
        const det26Block = !has26Det ? ''
          : (has27Det
            ? `<details class="gc-more"><summary>'26년 내역 보기</summary><div class="gc-dets">${d26Parts.join('')}</div></details>`
            : `<div class="gc-dets"><div class="gc-sec-label">'26년 내역</div>${d26Parts.join('')}</div>`);
        return `<details class="gov-card gc-card">
          <summary class="gc-head">
            <span class="gc-top">
              <span class="gc-titlewrap"><span class="gc-name">${nameHtml}</span>${execPill}</span>
              <span class="gc-chev" aria-hidden="true">▸</span>
            </span>
            <span class="gc-amtrow">
              <span class="gc-amt-wrap">${amtHtml}</span>
              ${badgeHtml}
            </span>
            <span class="gc-meta">'26년 ${escapeHtml(r.v26 || '-')} → '27년 ${escapeHtml(r.v27 || '-')}</span>
            <span class="gc-barline">
              <span class="bar-track"><span class="bar-fill ${barCls}" style="width:${pct !== null ? pct.toFixed(1) : '0'}%"></span></span>
              ${pctHtml}
            </span>
          </summary>
          <div class="gc-body">${descHtml}${novMeta}${det27Block}${det26Block}</div>
        </details>`;
      }).join('');
      html += `<div class="gov-cards">${cardsHtml}</div>`;
    } else {
      // 하위 행 없이 합계 행에 세부설명만 있는 경우(예: 지역산업맞춤형일자리지원)
      const rd27 = Array.isArray(root.d27) ? root.d27 : [];
      const rd26 = Array.isArray(root.d26) ? root.d26 : [];
      if (rd27.length || rd26.length) {
        const detHtml = makeDetHtml();
        const b27 = rd27.length ? `<div class="gc-dets"><div class="gc-sec-label">'27년 내역</div>${detHtml(rd27, 27)}</div>` : '';
        const b26 = rd26.length
          ? (rd27.length
            ? `<details class="gc-more"><summary>'26년 내역 보기</summary><div class="gc-dets">${detHtml(rd26, 26)}</div></details>`
            : `<div class="gc-dets"><div class="gc-sec-label">'26년 내역</div>${detHtml(rd26, 26)}</div>`)
          : '';
        html += `<div class="gov-cards"><div class="gov-card">${b27}${b26}</div></div>`;
      }
    }

    // 금액 테이블 (접기)
    const tableRows = mainRows.map(r => {
      const lv = Math.min(r.lv || 0, 3);
      const bimokCls = isBimok(r) ? ' bimok' : '';
      return `<tr class="lv${lv}${bimokCls}">
        <td class="g-label" style="padding-left:${6 + lv * 12}px"><span class="mk">${escapeHtml(r.m || '')}</span>${escapeHtml(r.t || '')}</td>
        <td class="num">${escapeHtml(r.v26 || '')}</td>
        <td class="num">${escapeHtml(r.v27 || '')}</td>
      </tr>`;
    }).join('');
    html += `<details class="fold"><summary>금액 테이블로 보기 (${mainRows.length}행 · 백만원)</summary>
      <div class="tbl-scroll"><table class="gt gov-table"><thead><tr><th>구분</th><th style="text-align:right">’26년</th><th style="text-align:right">’27년 정부안</th></tr></thead><tbody>${tableRows}</tbody></table></div>
    </details>`;

    els.sheetGov.innerHTML = html;
  }

  // -------- Tab 2: 산출·이력 --------
  function calcColLabels(n) {
    // detail.headers가 없는 표(6·5열)의 기본 열 제목. 7~8열 표는 detail.headers(원문 열 제목)를 쓴다.
    if (n === 8) return ['’25년 결산', '’26년 본예산(A)', '’26년 추경(순증액,+a)', '’27년 정부안', '국회증감', '’27년 본예산(B)', '증감(B-A)', '%'];
    if (n === 6) return ['’25년 결산', '’26년 본예산(A)', '’26년 추경(순증,+a)', '’27년 본예산(B)', '증감(B-A)', '%'];
    if (n === 5) return ['’25년 결산', '’26년 예산', '’27년 본예산(B)', '증감(B-A)', '%'];
    const out = [];
    for (let i = 0; i < n; i++) out.push(i === n - 1 ? '%' : `금액${i + 1}`);
    return out;
  }

  function cellLinesHtml(s, clsVal, clsDet) {
    if (s === null || s === undefined) return '';
    const lines = String(s).split('\n').map(x => x.trim()).filter(x => x.length);
    if (!lines.length) return '';
    let first = lines[0];
    let rest = lines.slice(1);
    // 값 칸이 '-'만 여러 번 나온 경우 정리
    if (/^-+$/.test(first.replace(/\s/g, '')) && rest.every(x => /^-+$/.test(x.replace(/\s/g, '')))) rest = [];
    let out = `<div class="${clsVal}">${escapeHtml(first)}</div>`;
    rest.forEach(x => { out += `<div class="${clsDet}">${escapeHtml(x)}</div>`; });
    return out;
  }

  // 셀 안의 "268 (268백만원)"처럼 앞 숫자와 같은 괄호 백만원 표기 제거 (다른 숫자·단위는 그대로)
  function stripDupMillion(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/([\d,]+(?:\.\d+)?)\s*\(\s*([\d,]+(?:\.\d+)?)\s*백만원\s*\)/g, (m, a, b) => {
      return a.replace(/,/g, '') === b.replace(/,/g, '') ? a : m;
    });
  }

  function renderRowsTable(rows, opts) {
    opts = opts || {};
    if (!rows || !rows.length) return '';
    const maxCols = Math.max.apply(null, rows.map(r => (r || []).length));
    const cls = 'gt rows-table' + (opts.carry ? ' carry-table' : '');
    let prevSec = false;
    const body = rows.map((r, ri) => {
      r = r || [];
      // 한 칸짜리 행은 표를 가로지르는 세부사업 구분 소제목
      if (r.length === 1 && maxCols > 1) {
        prevSec = true;
        return `<tr class="sec"><td colspan="${maxCols}">${escapeHtml(String(r[0] || '').replace(/^<|>$/g, '').trim())}</td></tr>`;
      }
      const isHdr = ri === 0 || prevSec;
      prevSec = false;
      const tds = [];
      for (let ci = 0; ci < r.length; ci++) {
        const tdCls = (opts.carry && !isHdr && ci > 0) ? ' class="num"' : '';
        tds.push(`<td${tdCls}>${cellLinesHtml(r[ci], '', 'gt-det')}</td>`);
      }
      return `<tr class="${isHdr ? 'hdr' : ''}">${tds.join('')}</tr>`;
    }).join('');
    return `<div class="tbl-scroll"><table class="${cls}"><tbody>${body}</tbody></table></div>`;
  }

  // 2. 예산반영 추이: 데이터가 모두 비어 있는 '추경' 열은 화면에서 숨긴다 (원본 데이터는 보존)
  function normalizeTrendRows(rows) {
    if (!Array.isArray(rows) || rows.length < 4) return rows;
    const r0 = rows[0] || [], r1 = rows[1] || [], r2 = rows[2] || [];
    // 머리글 3줄 분리형: [구분] / [’22예산 …] / [본예산, 추경 …] → 한 줄 머리글로 합친다
    if (r0.length === 1 && String(r0[0] || '').trim() === '구분'
        && r1.length >= 2 && r2.length === r1.length * 2
        && r2.every(x => /^(본예산|추경)$/.test(String(x || '').trim()))) {
      const hdr = ['구분'];
      r1.forEach((y, i) => {
        const yy = String(y || '').trim().replace(/\s*예산$/, '');
        hdr.push(`${yy} ${String(r2[2 * i]).trim()}`);
        hdr.push(`${yy} ${String(r2[2 * i + 1]).trim()}`);
      });
      return [hdr].concat(rows.slice(3));
    }
    // 첫 줄이 연도, 둘째 줄이 '구분'부터 시작하는 완성 머리글
    if (r1.length > r0.length && String(r1[0] || '').trim() === '구분') {
      return [r1].concat(rows.slice(2));
    }
    return rows;
  }

  function filterTrendRows(rows) {
    rows = normalizeTrendRows(rows);
    if (!Array.isArray(rows) || rows.length < 2) return rows;
    const hdr = rows[0] || [];
    if (!hdr.some(h => /추경/.test(String(h || '')))) return rows;
    const maxCols = Math.max.apply(null, rows.map(r => (r || []).length));
    const keep = [];
    for (let ci = 0; ci < maxCols; ci++) {
      if (/추경/.test(String(hdr[ci] || ''))) {
        let hasData = false;
        for (let ri = 1; ri < rows.length; ri++) {
          const cell = (rows[ri] && ci < rows[ri].length) ? String(rows[ri][ci] == null ? '' : rows[ri][ci]) : '';
          const v = cell.replace(/\s+/g, '');
          if (v && !/^(-+|0(?:\.0+)?|△0(?:\.0+)?|해당없음|해당사항없음|없음)$/.test(v)) { hasData = true; break; }
        }
        if (!hasData) continue;
      }
      keep.push(ci);
    }
    if (keep.length === maxCols) return rows;
    return rows.map(r => keep.map(ci => (r && ci < r.length) ? r[ci] : ''));
  }

  // ---- 4. 외부 지적사항·평가결과: 제목줄 배지 + 본문 ----
  const EXT_GRADE_RE = /(사업개선|사업방식\s*개선|사업방식\s*변경|사업운영\s*개선|정상추진|감액|증액|양호|보통|우수|미흡|개선\s*필요|비대상|해당\s*없음|해당없음|최우수)/;

  function extBracketHead(s) {
    if (!s || (s[0] !== '(' && s[0] !== '<')) return null;
    const open = s[0], close = open === '(' ? ')' : '>';
    let depth = 0, end = -1;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === open) depth++;
      else if (s[i] === close) { depth--; if (depth === 0) { end = i; break; } }
    }
    if (end < 0) {
      const alt = close === ')' ? '>' : ')';
      const j = s.indexOf(alt, 1);
      if (j < 0) return null;
      return { head: s.slice(1, j).trim(), rem: s.slice(j + 1).trim() };
    }
    return { head: s.slice(1, end).trim(), rem: s.slice(end + 1).trim() };
  }

  function extIsGrade(txt) {
    const t = String(txt || '').replace(/^[:：]\s*/, '').trim();
    if (!t || t.length > 24) return false;
    if (/[,，]\s*$/.test(t)) return false;
    if (!EXT_GRADE_RE.test(t)) return false;
    if (/^사업방식\s*변경\s*필요$/.test(t)) return true;
    if (/(해당\s*없음|해당없음)/.test(t)) return true;
    if (/[가-하]할\s*것$|필요$|등$|위해$|따라$|경우$|때문$|있음$|없음$|이다$/.test(t)) return false;
    return true;
  }

  function extGradeMeta(pre) {
    let core = String(pre || '').replace(/^[:：]\s*/, '').trim();
    let meta = '';
    const mm = core.match(/^(.*?)\s*(\([^()]*\)|<[^<>]*>)\s*$/);
    if (mm) { core = mm[1].trim(); meta = mm[2].trim().replace(/^[<(]|[>)]$/g, ''); }
    if (!extIsGrade(core)) return null;
    return { grade: core, meta: meta };
  }

  function extParseRem(rem) {
    let s = String(rem || '').trim();
    if (!s) return { grade: '', meta: '', paras: [] };
    s = s.replace(/^[:：]\s*/, '').trim();
    // 중간점(･ •)으로 결과표시와 본문이 붙어 나온 경우 (예: 사업개선 (통합재정성과평가, ’26.5.) ･ 중앙정부의…)
    const sepIdx = s.search(/[･•]/);
    if (sepIdx >= 0) {
      const pre = s.slice(0, sepIdx).trim();
      const post = s.slice(sepIdx + 1).trim();
      const gm = extGradeMeta(pre);
      if (gm) return { grade: gm.grade, meta: gm.meta, paras: post ? [post.replace(/^[:：]\s*/, '').trim()] : [] };
      return { grade: '', meta: '', paras: [s] };
    }
    if (s.length <= 24) {
      const gm = extGradeMeta(s);
      if (gm) return { grade: gm.grade, meta: gm.meta, paras: [] };
    }
    // "사업개선: 국정과제…" 처럼 결과 + 본문
    const cm = s.match(/^([^:：]{1,24})[:：]\s*(.+)$/);
    if (cm && extIsGrade(cm[1])) return { grade: cm[1].trim(), meta: '', paras: [cm[2].trim()] };
    // "감액 정책성과보다…" 처럼 결과 단어 뒤에 공백으로 본문
    const pm = s.match(/^(사업개선|사업방식\s*개선|사업방식\s*변경(?:\s*필요)?|정상추진|감액|증액|양호|보통|우수|미흡|개선\s*필요|비대상|해당\s*없음|해당없음)[’'"`]?\s+([\s\S]+)$/);
    if (pm && extIsGrade(pm[1])) return { grade: pm[1].trim(), meta: '', paras: [pm[2].trim()] };
    return { grade: '', meta: '', paras: [s] };
  }

  // external 블록의 rows는 대부분 한 칸짜리 줄(문장이 행마다 잘린 것) → lines와 같은 규칙으로 배지/본문 처리
  function flattenExternalRows(rows) {
    const out = [];
    let pending = [];
    const flush = () => { if (pending.length) { out.push('〈' + pending.join(' ') + '〉'); pending = []; } };
    (rows || []).forEach(r => {
      const cells = (Array.isArray(r) ? r : [r]).map(x => String(x == null ? '' : x).trim()).filter(x => x !== '');
      if (!cells.length) return;
      if (cells.length === 1) {
        const t = cells[0];
        if (/^(?:[ㅇ○◦●]|o(?=\s|\(|<))/.test(t) || /^[①-⑳]|^\d+\)/.test(t)) flush();
        // 앞에 라벨이 모여 있는 중의 짧은 한 단어(부대의견·상임위 등)도 라벨로
        if (pending.length && t.length <= 8 && !/[.!?]$/.test(t)) { pending.push(t); return; }
        out.push(t);
        return;
      }
      // 2칸 행: 첫 칸이 짧은 여백 표제(부대의견·출처 등)면 라벨로 모아 두고 둘째 칸을 본문으로
      if (cells.length === 2 && cells[0].length <= 16 && !/^[-–]?[\d,.]+$/.test(cells[0])) {
        pending.push(cells[0]);
        out.push(cells[1]);
        return;
      }
      out.push(cells.join(' '));
    });
    flush();
    return out;
  }

  // 진짜 표 형태(3칸 이상 행이 있는 external rows)는 표로 렌더 — 1칸 행은 바로 위 연도 행의 세부내용으로 합친다
  function renderExternalRowsTable(rows) {
    let hdr = ['연도', '등급', '주요내용'];
    const bodyRows = (rows || []).slice();
    if (bodyRows[0] && bodyRows[0].length >= 3) {
      hdr = bodyRows[0].map(x => String(x == null ? '' : x));
      bodyRows.shift();
    }
    const groups = [];
    let pre = [], curG = null;
    bodyRows.forEach(r => {
      const cells = (r || []).map(x => String(x == null ? '' : x).trim()).filter(x => x !== '');
      if (!cells.length) return;
      if (cells.length >= 3) {
        curG = { y: cells[0], g: cells[1], d: pre.concat([cells.slice(2).join(' ')]) };
        pre = [];
        groups.push(curG);
      } else {
        const t = cells.join(' ');
        if (curG && curG.d.indexOf(t) >= 0) { curG = null; pre = [t]; }
        else if (curG) curG.d.push(t);
        else pre.push(t);
      }
    });
    if (pre.length) {
      if (groups.length) groups[groups.length - 1].d.push.apply(groups[groups.length - 1].d, pre);
      else groups.push({ y: '', g: '', d: pre });
    }
    const head = `<tr class="hdr">${hdr.map(h => `<td>${escapeHtml(h)}</td>`).join('')}</tr>`;
    const body = groups.map(g => `<tr><td style="white-space:nowrap;font-weight:600">${escapeHtml(g.y || '')}</td><td style="white-space:nowrap;text-align:center">${escapeHtml(g.g || '')}</td><td>${cellLinesHtml(g.d.join('\n'), '', 'gt-det')}</td></tr>`).join('');
    return `<div class="tbl-scroll"><table class="gt rows-table ext-table"><tbody>${head}${body}</tbody></table></div>`;
  }

  const EXT_CLOSED_RE = /(?:[.!?]|다|요|함|음|임|됨|것|없음|있음|필요|예정|완료|없다|있다|한다|된다|이다|아님|해당없음|제출|마련|추진|개선|적용|부합|지원|확대|강화)\)?\s*$/;

  function extIsOpenPara(s) {
    const t = String(s || '').trim();
    if (!t) return false;
    if (/[,，·→\-~]\s*$/.test(t)) return true;
    return !EXT_CLOSED_RE.test(t);
  }

  function extHeadParts(head) {
    const s = String(head || '').trim();
    const m = s.match(/^([^<>]{1,40})\s*<([^<>]{1,60})>\s*$/);
    if (m) return { badge: m[1].trim(), meta: m[2].trim() };
    return { badge: s, meta: '' };
  }

  // 동그라미 기호 없이 '제목(연도): 내용' 형태인 줄 (예: ○ 보조사업 연장평가(‘23): 감축, 사업방식 변경)
  function extSplitColonTitle(rest) {
    const m = String(rest || '').match(/^([^:：]{2,40}?)\s*[:：]\s*([\s\S]*)$/);
    if (!m) return null;
    const title = m[1].trim();
    const body = m[2].trim();
    if (!title || !body) return null;
    if (/(?:다|요|함|음|임|됨)$/.test(title)) return null;
    if (/[→]/.test(title)) return null;
    if (/\d{4}[.\-]\d|https?:/.test(title)) return null;
    return { title: title, body: body };
  }

  function extIsHeading(rest) {
    const t = String(rest || '').trim();
    if (!t || t.length > 34) return false;
    if (/[.!?]$/.test(t)) return false;
    if (t.length > 20 && /(?:한다|된다|이다|필요|할 것|것|예정|완료|마련|추진)$/.test(t)) return false;
    return true;
  }

  function renderExternalLines(lines) {
    const items = [];
    let cur = null;
    const ensure = () => {
      if (!cur) { cur = { badge: '내용', grade: '', meta: '', paras: [] }; items.push(cur); }
      return cur;
    };
    const newItem = (head, rem, extraMeta) => {
      const hp = extHeadParts(head);
      const p = extParseRem(rem);
      cur = {
        badge: hp.badge, grade: p.grade,
        meta: [hp.meta, p.meta, extraMeta || ''].filter(Boolean).join(' · '),
        paras: p.paras.map(t => ({ li: false, text: t })),
      };
      items.push(cur);
      return cur;
    };
    const joinOpen = (it, text) => {
      if (!it || !it.paras.length) return false;
      const last = it.paras[it.paras.length - 1];
      if (!extIsOpenPara(last.text)) return false;
      last.text = last.text.replace(/\s+$/, '') + ' ' + String(text || '').replace(/^\s+/, '');
      return true;
    };
    (lines || []).forEach(raw => {
      const s = String(raw || '').trim();
      if (!s) return;
      // ①~⑳, 1) 등 번호 매김 줄: 제목:내용 또는 짧은 소제목이면 배지로
      const cm = s.match(/^(?:([ㅇ○◦●])\s*|(o)(?=\s|\(|<)\s*)([\s\S]*)$/);
      if (cm) {
        const rest = (cm[3] || '').trim();
        if (!rest) return;
        const bh = extBracketHead(rest);
        if (bh && bh.head) { newItem(bh.head, bh.rem, ''); return; }
        const ct = extSplitColonTitle(rest);
        if (ct) { newItem(ct.title, ct.body, ''); return; }
        const am = rest.match(/^([^<>]{2,40})\s*<([^<>]{1,40})>\s*$/);
        if (am) { cur = { badge: am[1].trim(), grade: '', meta: am[2].trim(), paras: [] }; items.push(cur); return; }
        if (extIsHeading(rest)) { cur = { badge: rest, grade: '', meta: '', paras: [] }; items.push(cur); return; }
        newItem('내용', rest, '');
        return;
      }
      // 괄호만으로 된 줄: 소제목 배지
      const bhOnly = extBracketHead(s);
      if (bhOnly && !bhOnly.rem && bhOnly.head && bhOnly.head.length <= 60) {
        const hp = extHeadParts(bhOnly.head);
        cur = { badge: hp.badge, grade: '', meta: hp.meta, paras: [] };
        items.push(cur);
        return;
      }
      // 번호 줄(① 정부 사업평가 : … / ② 국회 지적사항 / 1) 국회…)
      const nm = s.match(/^(?:[①-⑳]|\d+\))\s*([\s\S]+)$/);
      if (nm) {
        const rest = nm[1].trim();
        const ct = extSplitColonTitle(rest);
        if (ct) { newItem(ct.title, ct.body, ''); return; }
        if (extIsHeading(rest)) { cur = { badge: rest, grade: '', meta: '', paras: [] }; items.push(cur); return; }
      }
      // 불릿(-, *, ※ …)
      const m2 = s.match(/^([-–·•*※▪])\s*([\s\S]*)$/);
      if (m2) {
        const it = ensure();
        it.paras.push({ li: true, mk: m2[1], text: m2[2].trim(), lv2: false });
        return;
      }
      // (지적)/(조치)처럼 짧은 괄호 머리가 줄 앞에 오면 배지로 (앞 문장이 이어지는 중이면 본문에 이어 붙임)
      if (bhOnly && bhOnly.head && bhOnly.head.length <= 14) {
        if (joinOpen(cur, s)) return;
        newItem(bhOnly.head, bhOnly.rem, '');
        return;
      }
      // 줄바꿈으로 끊긴 문장은 앞 문단에 이어 붙인다
      if (joinOpen(cur, s)) return;
      ensure().paras.push({ li: false, text: s });
    });
    const bodyHtml = paras => paras.map(p => {
      if (typeof p === 'string') return `<div class="ext-p">${escapeHtml(p)}</div>`;
      if (p.li) {
        return `<div class="ext-li${p.lv2 ? ' ext-li-lv2' : ''}"><span class="ext-li-mk">${escapeHtml(p.mk)}</span><span>${escapeHtml(p.text)}</span></div>`;
      }
      return `<div class="ext-p">${escapeHtml(p.text)}</div>`;
    }).join('');
    const html = items.map(it => {
      const head = `<div class="ext-head"><span class="ext-badge">${escapeHtml(it.badge)}</span>${it.grade ? `<span class="ext-grade">${escapeHtml(it.grade)}</span>` : ''}${it.meta ? `<span class="ext-meta">${escapeHtml(it.meta)}</span>` : ''}</div>`;
      const body = it.paras.length ? `<div class="ext-body">${bodyHtml(it.paras)}</div>` : '';
      return `<div class="ext-item">${head}${body}</div>`;
    }).join('');
    return `<div class="ext-list">${html}</div>`;
  }

  // 참고 1. 세부 내역 표 셀: 숫자·금액은 한 줄(.gt-val)로 숫자 칸에, 괄호 순증액 같은 보조 값은 .gt-subval로 같은 칸 아래에,
  // 산출근거 서술은 전체폭 서브행(.calc-note-row)으로 분리
  function isCalcValueText(s) {
    const t = String(s == null ? '' : s).trim();
    if (!t) return true;
    if (/^[△∆+\-±]?\s*[\d,]+(?:\.\d+)?\s*%?$/.test(t)) return true;
    // "76,660 (76,946)" 같은 괄호 병기 금액·"- (-)" 자리표시
    if (/^[△∆+\-±]?[\d,]+(?:\.\d+)?\s*\(\s*[△∆+\-±]?[\d,.\s]*\)\s*%?$/.test(t)) return true;
    if (/^-\s*\(\s*-\s*\)$/.test(t)) return true;
    // 증감 칸에 숫자 대신 오는 짧은 상태 표기
    if (/^(?:-|순증|순감|전년동|신규|신설|이관|사업이관)$/.test(t)) return true;
    return false;
  }
  // 값 칸에 붙는 보조 값: 괄호 안 숫자·부호만 있는 순증·증감 표기 "(+15,667)", "(-1,500)", "(△1,500)", "(+0)" 또는
  // "순증 15,667", "순감 1,500" 같은 짧은 순증·값 표기 — 산출근거 서술로 빼지 않고 원래 셀 안에 남긴다
  function isCalcSubvalText(s) {
    const t = String(s == null ? '' : s).trim();
    if (!t) return false;
    if (/^\(\s*[+\-±△▲]?\s*[\d,]+(?:\.\d+)?\s*%?\s*\)$/.test(t)) return true;
    if (/^(?:(?:순증|순감|증|감)\s*[+\-±△▲]?\s*[\d,]+(?:\.\d+)?)\s*%?$/.test(t)) return true;
    return false;
  }
  // 셀 하나를 숫자값·보조 값·산출근거 서술로 나눈다(줄바꿈 \n으로 금액 아래 붙은 표기·서술 포함)
  function calcSplitCell(s) {
    if (s === null || s === undefined) return { vals: [], subvals: [], noteLines: [] };
    const lines = String(s).split('\n').map(x => x.trim()).filter(x => x.length);
    const vals = [], subvals = [], noteLines = [];
    lines.forEach(x => {
      if (isCalcSubvalText(x)) subvals.push(x);
      else if (isCalcValueText(x)) vals.push(x);
      else noteLines.push(x);
    });
    if (vals.length > 1 && vals.every(v => /^-+$/.test(v))) vals.length = 1;
    return { vals, subvals, noteLines };
  }
  // 뱃지용 짧은 연도 라벨: '’26년 본예산(A)' → '’26 본예산'
  function calcShortColLabel(l) {
    const t = String(l || '').replace(/\([^)]*\)/g, '').replace(/년\s*/, ' ').replace(/\s+/g, ' ').trim();
    return t || String(l || '');
  }
  function calcNoteRowHtml(items, shortLabels, n, lead) {
    const multi = items.length >= 2; // 서로 다른 열에 산출근거가 2개 이상일 때만 연도 뱃지
    const parts = [];
    items.forEach(it => {
      // '%' 열에는 어떤 경우에도 산출근거 뱃지를 붙이지 않는다
      const isPctCol = String(shortLabels[it.i] || '').trim() === '%';
      it.lines.forEach((ln, li) => {
        const badge = (multi && li === 0 && !isPctCol) ? `<span class="calc-note-badge">${escapeHtml(shortLabels[it.i] || '')}</span>` : '';
        parts.push(`<div class="calc-note-item">${badge}${escapeHtml(ln)}</div>`);
      });
    });
    const leadHtml = lead ? `<div class="calc-note-lead">${escapeHtml(lead)}</div>` : '';
    return `<tr class="calc-note-row"><td colspan="${n + 1}"><div class="calc-note-wrap">${leadHtml}${parts.join('')}</div></td></tr>`;
  }
  // 산출근거 글은 현재 보이는 화면 폭 안에서 줄바꿈되도록 폭을 연동(가로 스크롤 중에도 표 전체폭으로 늘어나지 않음)
  let calcNoteRO = null;
  function syncCalcNoteWidth() {
    const wrap = els.calcDetail.querySelector('.calc-scroll');
    if (!wrap) return;
    wrap.style.setProperty('--calc-wrap-w', Math.max(160, wrap.clientWidth - 2) + 'px');
  }
  function watchCalcNoteWidth() {
    const wrap = els.calcDetail.querySelector('.calc-scroll');
    if (!wrap) return;
    syncCalcNoteWidth();
    if (window.ResizeObserver) {
      if (calcNoteRO) calcNoteRO.disconnect();
      calcNoteRO = new ResizeObserver(syncCalcNoteWidth);
      calcNoteRO.observe(wrap);
    }
  }

  function renderCalc(cb) {
    if (!cb) {
      els.calcDetail.innerHTML = '<div class="none-box">이 사업에는 과거 편성 이력·산출근거(참고 1)가 없습니다.</div>';
      els.calcBlocks.innerHTML = '';
      return;
    }
    const detail = cb.detail;
    if (!detail || !Array.isArray(detail.rows) || detail.rows.length === 0) {
      els.calcDetail.innerHTML = '<div class="none-box">세부 내역 표가 없습니다.</div>';
    } else {
      const rows = detail.rows;
      const n = Math.max.apply(null, rows.map(r => (r.c || []).length));
      // 원문 열 구조가 다른 표(7~8열: ’27년 정부안·국회증감 포함)는 detail.headers를 그대로 쓴다
      const detailHeaders = Array.isArray(detail.headers) ? detail.headers.map(h => String(h == null ? '' : h)) : null;
      const labels = (detailHeaders && detailHeaders.length === n) ? detailHeaders : calcColLabels(n);
      const shortLabels = labels.map(calcShortColLabel);
      const pctCol = labels.findIndex(l => String(l).trim() === '%');
      const head = `<tr><th>구분</th>${labels.map(l => `<th style="text-align:right">${escapeHtml(l)}</th>`).join('')}</tr>`;
      const bodyParts = [];
      let prevTitle = '';
      rows.forEach(r => {
        const infos = [];
        for (let i = 0; i < n; i++) {
          infos.push(calcSplitCell(stripDupMillion((r.c || [])[i] || '')));
        }
        const notes = [];
        infos.forEach((inf, i) => {
          if (!inf.noteLines.length) return;
          if (i === pctCol) {
            // % 열에 온 문구('순증 (내역사업 통합)', '내역사업구조개편', '(순감)' 등)는 산출근거가 아니므로
            // 산출근거 서브행·% 뱃지로 빼지 않고 그 칸의 보조값으로만 표시한다
            inf.subvals.push(...inf.noteLines);
            inf.noteLines = [];
            return;
          }
          notes.push({ i, lines: inf.noteLines });
        });
        const hasVal = infos.some(inf => inf.vals.length > 0 || inf.subvals.length > 0);
        const title = String(r.t || r.lk || '').trim();
        const mk = r.m || '';
        if (hasVal) {
          const lv = Math.min(r.lv || 0, 4);
          const isOh = mk === 'ㅇ';
          const isDash = mk === '-';
          const cells = infos.map(inf => `<td class="num">${inf.vals.map(v => `<div class="gt-val">${escapeHtml(v)}</div>`).join('')}${inf.subvals.map(v => `<div class="gt-subval">${escapeHtml(v)}</div>`).join('')}</td>`);
          const rowCls = `lv${lv}${isOh ? ' row-oh' : ''}${isDash ? ' row-dash' : ''}`;
          const indent = 6 + lv * 10 + (isDash ? 12 : 0);
          bodyParts.push(`<tr class="${rowCls}">
          <td class="c-label" style="padding-left:${indent}px"><span class="mk">${escapeHtml(mk)}</span>${escapeHtml(title)}</td>
          ${cells.join('')}
        </tr>`);
          if (notes.length) bodyParts.push(calcNoteRowHtml(notes, shortLabels, n, ''));
          prevTitle = title;
        } else if (notes.length) {
          // 산출근거 서술만 있는 행: 숫자 행 바로 아래 전체폭 서브행으로
          const same = title && title === prevTitle;
          const lead = same ? '' : `${mk ? mk + ' ' : ''}${title}`.trim();
          bodyParts.push(calcNoteRowHtml(notes, shortLabels, n, lead));
        }
      });
      els.calcDetail.innerHTML = `<div class="calc-unit">단위: 백만원</div><div class="tbl-scroll calc-scroll"><table class="gt calc-table"><thead>${head}</thead><tbody>${bodyParts.join('')}</tbody></table></div>`;
      watchCalcNoteWidth();
    }

    const blocks = Array.isArray(cb.blocks) ? cb.blocks : [];
    if (!blocks.length) { els.calcBlocks.innerHTML = ''; return; }
    els.calcBlocks.innerHTML = blocks.map(b => {
      const title = escapeHtml(b.title || b.id || '');
      if (b.kind === 'none') {
        return `<details class="blk"><summary>${title}<span class="blk-badge">해당없음</span></summary></details>`;
      }
      let inner = '';
      if (b.id === 'external') {
        const extLines = Array.isArray(b.lines) ? b.lines.slice() : [];
        const extRows = Array.isArray(b.rows) ? b.rows : [];
        const isTableRows = extRows.some(r => Array.isArray(r) && r.length >= 3);
        if (extRows.length && !isTableRows) flattenExternalRows(extRows).forEach(t => extLines.push(t));
        if (extLines.length) inner += renderExternalLines(extLines);
        if (extRows.length && isTableRows) inner += renderExternalRowsTable(extRows);
      } else {
        if (Array.isArray(b.lines) && b.lines.length) {
          inner += `<div class="blk-lines">${b.lines.map(l => `<div class="blk-p">${escapeHtml(l)}</div>`).join('')}</div>`;
        }
        if (Array.isArray(b.rows) && b.rows.length) {
          const rowsToRender = b.id === 'trend' ? filterTrendRows(b.rows) : b.rows;
          // 5. 이·전용·이월·불용 표: 서술(lines) 아래 · 표 바로 위 오른쪽에 단위 표시(금액 백만원, 집행률 %)
          if (b.id === 'carry') inner += `<div class="calc-unit">단위: 백만원, %</div>`;
          inner += renderRowsTable(rowsToRender, { carry: b.id === 'carry' });
        }
      }
      if (!inner) inner = '<div class="blk-none">내용 없음</div>';
      const badge = b.kind === 'text' ? '서술' : '표';
      return `<details class="blk" open><summary>${title}<span class="blk-badge">${badge}</span></summary>${inner}</details>`;
    }).join('');
  }

  // -------- Tab 3: 집행·담당 --------
  function fmtNovNum(v) {
    if (v === null || v === undefined || v === '' || isNaN(Number(v))) return '-';
    return Number(v).toLocaleString('ko-KR', { maximumFractionDigits: 1 });
  }

  function renderExec(proj, ed, nov) {
    const s = (nov && nov.summary) ? nov.summary : null;
    if (!ed && !s) {
      els.sheetExec.innerHTML = '<div class="none-box">집행현황 정보가 없습니다.</div>';
      return;
    }
    if (!s && (ed.none || !Array.isArray(ed.rows) || !ed.rows.length)) {
      els.sheetExec.innerHTML = '<div class="none-box">2. 집행현황: 해당없음</div>';
      return;
    }
    const rows = (ed && Array.isArray(ed.rows)) ? ed.rows.slice() : [];
    const head = `<tr>
      <th>연도</th>
      <th style="text-align:right">본예산(A)</th>
      <th style="text-align:right">추경 등(B)</th>
      <th style="text-align:right">합계(A+B)</th>
      <th style="text-align:right">집행액(C)<br>실집행액</th>
      <th style="text-align:right">집행률<br>(C/A+B)</th>
    </tr>`;
    const bodyOf = r => {
      const ex = r.exec ? `<div class="gt-val">${escapeHtml(r.exec)}</div>` + (r.exec_real ? `<div class="gt-det">${escapeHtml(r.exec_real)}</div>` : '') : '';
      const rt = r.rate ? `<div class="gt-val">${escapeHtml(r.rate)}</div>` + (r.rate_real ? `<div class="gt-det">${escapeHtml(r.rate_real)}</div>` : '') : '';
      return `<tr>
        <td style="white-space:nowrap;font-weight:600">${escapeHtml(r.y || '')}</td>
        <td class="num">${escapeHtml(r.main || '-')}</td>
        <td class="num">${escapeHtml(r.extra || '-')}</td>
        <td class="num">${escapeHtml(r.total || '-')}</td>
        <td class="num">${ex || '-'}</td>
        <td class="num">${rt || '-'}</td>
      </tr>`;
    };
    const bodyRows = rows.map(r => ({ html: bodyOf(r), isJul: /26\.?7월/.test(r.y || '') }));
    if (s) {
      const ex = `<div class="gt-val">${fmtNovNum(s.exec)}</div>` + (s.real !== null && s.real !== undefined ? `<div class="gt-det">(${fmtNovNum(s.real)})</div>` : '');
      const rt = `<div class="gt-val">${s.rate !== null && s.rate !== undefined ? Number(s.rate).toFixed(1) : '-'}</div>` + (s.real_rate !== null && s.real_rate !== undefined ? `<div class="gt-det">(${Number(s.real_rate).toFixed(1)})</div>` : '');
      const novRow = `<tr class="row-nov">
        <td style="white-space:nowrap">${escapeHtml("'" + (nov.label || '26.11월'))}</td>
        <td class="num">${fmtNovNum(s.b26)}</td>
        <td class="num">${fmtNovNum(s.add)}</td>
        <td class="num">${fmtNovNum(s.total)}</td>
        <td class="num">${ex}</td>
        <td class="num">${rt}</td>
      </tr>`;
      const jIdx = bodyRows.findIndex(x => x.isJul);
      const at = jIdx >= 0 ? jIdx + 1 : bodyRows.length;
      bodyRows.splice(at, 0, { html: novRow, isJul: false });
    }
    const body = bodyRows.map(x => x.html).join('');
    let html = `<div class="tbl-scroll"><table class="gt exec-table"><thead>${head}</thead><tbody>${body}</tbody></table></div>`;
    if (s) {
      html += `<div class="ov-note exec-src-note" style="margin-top:6px">› ‘26.11월 행: 「26년 11월 기준 내(내)역사업별 집행실적」 반영 · 단위 백만원, % · 괄호는 실집행액(률) · ‘26.7월 이하는 참고(세부설명자료 원문 기준)</div>`;
    }
    if (ed && Array.isArray(ed.notes) && ed.notes.length) {
      html += `<div class="ov-note" style="margin-top:8px">${ed.notes.map(n => `<div>${escapeHtml(n)}</div>`).join('')}</div>`;
    }
    els.sheetExec.innerHTML = html;
  }

  function fmtEokShort(eok) {
    const n = Number(eok);
    if (!isFinite(n) || n === 0) return '0억';
    // 0.1억 미만(예: -0.02억)이 0억으로 반올림되지 않도록 소수 둘째 자리까지 살린다
    const digits = Math.abs(n) < 0.1 ? 2 : 1;
    const abs = Math.abs(n).toLocaleString('ko-KR', { maximumFractionDigits: digits });
    return (n > 0 ? '+' : '△') + abs + '억';
  }

  // -------- Tab 1: 국회 심의 확정 내역 박스 (KPI 아래 · 1. 사업개요 위) --------
  function renderCongressConfirm(proj) {
    const box = els.sheetCongressConfirm;
    const cong = Array.isArray(proj.congress) ? proj.congress.filter(c => c && typeof c === 'object') : [];
    if (!cong.length) {
      box.innerHTML = '';
      box.hidden = true;
      return;
    }
    const netEok = cong.reduce((s, c) => s + (Number(c.diff_eok) || 0), 0);
    const types = [...new Set(cong.map(c => String(c.type || '').trim()).filter(Boolean))];
    const hasPos = cong.some(c => Number(c.diff_eok) > 0);
    const hasNeg = cong.some(c => Number(c.diff_eok) < 0);
    const isMixed = types.some(t => t.includes('혼합')) || (hasPos && hasNeg) || types.length > 1;
    let typeLabel = types.length === 1 ? types[0] : (isMixed ? '증감혼합' : '');
    if (!typeLabel) typeLabel = netEok > 0 ? '증액' : (netEok < 0 ? '감액' : '변동없음');
    const tone = isMixed ? 'tone-mixed' : (netEok > 0 ? 'tone-up' : (netEok < 0 ? 'tone-down' : 'tone-flat'));
    const tags = [...new Set(cong.map(c => String(c.tag || '').trim()).filter(Boolean))];

    const govM = Number(proj.budget_27);
    const hasGov = proj.budget_27 !== null && proj.budget_27 !== undefined && proj.budget_27 !== '' && isFinite(govM);
    const finalM = hasGov ? govM + netEok * 100 : null;
    const compareHtml = hasGov
      ? `<div class="cc-compare">
          <span class="cc-part"><span class="cc-amt-label">정부안</span><span class="cc-amt">${escapeHtml(fmtM(govM))}</span></span>
          <span class="cc-arrow" aria-hidden="true">→</span>
          <span class="cc-part"><span class="cc-amt-label">국회 확정</span><span class="cc-amt cc-after ${netEok > 0 ? 'pos' : (netEok < 0 ? 'neg' : 'zero')}">${escapeHtml(fmtM(finalM))}</span></span>
        </div>`
      : '';

    const notes = [];
    const AMT_IN_LINE = /[△+\-]?\s*\d[\d,]*(?:\.\d+)?\s*억/;
    cong.forEach(c => {
      const raw = String(c.note || c.name || '').trim();
      if (!raw) return;
      const v = Number(c.diff_eok) || 0;
      const t = String(c.type || '').trim() || (v > 0 ? '증액' : (v < 0 ? '감액' : '변동없음'));
      raw.split(/\n+|\s+\/\s+/).map(s => s.trim()).filter(Boolean).forEach(line => {
        // 여러 건이면 각 줄에 유형·금액을 붙이고, 단건이어도 설명에 금액이 없으면 붙인다
        const needAmt = cong.length > 1 || !AMT_IN_LINE.test(line);
        notes.push(needAmt ? `${t} ${fmtEokShort(v)} · ${line}` : line);
      });
    });
    const notesHtml = notes.length
      ? `<div class="cc-notes">${notes.map(n => `<div class="cc-note">${escapeHtml(n)}</div>`).join('')}</div>`
      : '';

    box.className = `cong-confirm ${tone}`;
    const badgesHtml = cong.length > 1
      ? cong.map(c => {
          const v = Number(c.diff_eok) || 0;
          const t = String(c.type || '').trim() || (v > 0 ? '증액' : '감액');
          return `<span class="cc-badge cc-type ${v > 0 ? 'cc-up' : 'cc-down'}">${escapeHtml(t)} ${fmtEokShort(v)}</span>`;
        }).join('')
        + `<span class="cc-badge cc-tag">총 ${fmtEokShort(netEok)}</span>`
      : `<span class="cc-badge cc-type">${escapeHtml(`${typeLabel} ${fmtEokShort(netEok)}`)}</span>`;
    box.innerHTML = `
      <div class="cc-head">
        <span class="cc-title">🏛️ 국회 심의 확정 내역</span>
        ${badgesHtml}
        ${tags.map(t => `<span class="cc-badge cc-tag">${escapeHtml(t)}</span>`).join('')}
      </div>
      ${compareHtml}
      ${notesHtml}
    `;
    box.hidden = false;
  }

  function renderCongress(proj) {
    const cong = proj.congress || [];
    if (!cong.length) {
      els.sheetCongressWrap.innerHTML = '<div class="none-box">국회 심의 증감 내역이 없습니다.</div>';
      return;
    }
    els.sheetCongressWrap.innerHTML = `<div style="display:flex;flex-direction:column;gap:8px">` + cong.map(c => {
      const diffLabel = c.diff_eok > 0 ? `+${Math.abs(c.diff_eok)}억원` : (c.diff_eok < 0 ? `△${Math.abs(c.diff_eok)}억원` : '변동 없음');
      return `<div class="cong-box">
        <div class="cong-box-title">국회 심의 ${escapeHtml(c.type || '')} (${diffLabel})${c.tag ? ' · ' + escapeHtml(c.tag) : ''}</div>
        <div>${escapeHtml(c.note || c.name || '')}</div>
      </div>`;
    }).join('') + `</div>`;
  }

  function renderContacts(proj) {
    const parsed = Array.isArray(proj.contacts_parsed) ? proj.contacts_parsed : [];
    const raw = (proj.contacts || '').trim();
    if (parsed.length) {
      els.sheetContactsWrap.innerHTML = `<div class="contact-list">` + parsed.map(c => {
        const digits = String(c.phone || '').replace(/[^\d+]/g, '');
        return `<div class="contact-card">
          <div class="contact-main">
            ${c.role ? `<div class="contact-role">${escapeHtml(c.role)}</div>` : ''}
            <div class="contact-name">${escapeHtml(c.name || '')}</div>
          </div>
          ${c.phone ? `<a class="contact-tel" href="tel:${escapeHtml(digits)}">${escapeHtml(c.phone)}</a>` : ''}
        </div>`;
      }).join('') + `</div>`;
    } else if (raw) {
      els.sheetContactsWrap.innerHTML = `<div class="contacts-line">${escapeHtml(raw)}</div>`;
    } else {
      els.sheetContactsWrap.innerHTML = '<div class="none-box">등록된 담당자 정보가 없습니다.</div>';
    }
  }

  function pdfBaseName(p) {
    const f = (p && p.pdf_file) ? String(p.pdf_file) : '';
    return f.split('/').pop();
  }

  function renderSource(proj) {
    const lite = currentProject || {};
    const isEx = isExtraItem(lite) || isExtraItem(proj);
    const lines = [];
    if (isEx) {
      if (lite.src_doc) lines.push(`<div>원문: <b>${escapeHtml(lite.src_doc)}</b>${lite.src_pages ? ` (p.${escapeHtml(lite.src_pages)})` : ''}</div>`);
      if (lite.source === '엑셀 돈표 보완') lines.push(`<div>출처: <b>엑셀 돈표(붙임2 27년 국회확정 돈표 · 세출&지출)</b>${lite.src_row ? ` ${escapeHtml(lite.src_row)}행` : ''}</div>`);
      if (lite.is_internal) lines.push('<div>내부거래·예치 항목으로 <b>총지출에서 제외</b>됩니다.</div>');
      if (proj.budget_26_note) lines.push(`<div>${escapeHtml(proj.budget_26_note)}</div>`);
      if (proj.excel_code) lines.push(`<div>엑셀 돈표 코드: ${escapeHtml(proj.excel_code)}</div>`);
    } else {
      const pages = (proj.pdf_end && proj.pdf_start) ? (proj.pdf_end - proj.pdf_start + 1) : (proj.pdf_pages || null);
      if (proj.printed_page) lines.push(`<div>세부설명자료 원문: <b>${escapeHtml(proj.printed_page)}쪽</b>${proj.pdf_start ? ` (PDF ${escapeHtml(proj.pdf_start)}~${escapeHtml(proj.pdf_end)}쪽${pages ? ', ' + escapeHtml(pages) + '쪽' : ''})` : ''}</div>`);
      if (proj.gov_page) lines.push(`<div>3. '27년 주요내용: <b>${escapeHtml(proj.gov_page)}쪽</b></div>`);
      const bn = pdfBaseName(proj);
      if (bn) lines.push(`<div>원본 PDF 백업: downloads/budget-reports/projects_pdf/${escapeHtml(bn)}</div>`);
    }
    if (!isEx && lite.dup && proj.budget_26_note) lines.push(`<div>${escapeHtml(proj.budget_26_note)}</div>`);
    els.sheetSource.innerHTML = `<div class="src-box">${lines.length ? lines.join('') : '쪽번호 정보 없음'}</div>`;
    if (els.pdfActionRow) els.pdfActionRow.style.display = '';
    els.sheetMemoSource.innerHTML = isEx
      ? `<div>${lines.join('')}</div><div style="margin-top:6px">비사업비·내부거래 항목은 개별 사업 PDF가 없어요. 원문 파일·엑셀 돈표 행 정보는 위와 같습니다.</div>`
      : (lines.length ? `<div>${lines.join('')}</div>` : '');
    // 세부사업 설명자료 PDF 버튼: PDF가 있으면 바로 열기, 비사업비 등은 비활성
    if (els.pdfPromptBtn) els.pdfPromptBtn.style.display = isEx ? 'none' : '';
    if (els.openPdfBtn) {
      const pdfName = pdfBaseName(proj) || pdfBaseName(lite);
      const hasPdf = !isEx && !!pdfName;
      els.openPdfBtn.disabled = !hasPdf;
      els.openPdfBtn.classList.toggle('is-disabled', !hasPdf);
      if (els.openPdfBtnLabel) els.openPdfBtnLabel.textContent = hasPdf ? '세부사업 설명자료 PDF' : '원본 PDF 없음(비사업비 HWPX)';
      sharePdfAllowed = hasPdf;
      syncShareButtons();
    }
  }

  // ---- 메모·PDF 탭: 세부사업 설명자료 PDF (PDF.js 세로 통 스크롤 뷰어) ----
  function rawClosePdfViewer() {
    if (els.pdfViewerBackdrop) els.pdfViewerBackdrop.classList.remove('open');
    try { if (window.BudgetPdfViewer) window.BudgetPdfViewer.closeViewer(); } catch (e) {}
  }
  function closePdfViewer() { requestCloseOverlay('pdfviewer', rawClosePdfViewer); }
  function openPdfViewer() {
    const lite = currentProject || {};
    const proj = currentProjFull || {};
    const pdfName = pdfBaseName(proj) || pdfBaseName(lite);
    if (!pdfName) { showToast('원본 PDF가 없어요(비사업비 HWPX).'); return; }
    const pages = Number(proj.pdf_pages || lite.pdf_pages || 1) || 1;
    const title = lite.name || proj.name || '세부사업 설명자료';
    if (els.pdfViewerTitle) els.pdfViewerTitle.textContent = title;
    if (els.pdfViewerSub) els.pdfViewerSub.textContent = `세부사업 설명자료 PDF · ${pages}쪽`;
    els.pdfViewerPages.innerHTML = '<div class="loading-note" style="padding:16px 6px;">PDF 불러오는 중...</div>';
    els.pdfViewerBackdrop.classList.add('open');
    const scrollBody = els.pdfViewerPages.closest('.sheet-body');
    if (scrollBody) scrollBody.scrollTop = 0;
    syncShareButtons();
    prefetchProjectPdf(String(lite.code || proj.code || ''), pdfName);
    try {
      window.BudgetPdfViewer.openViewer({
        container: els.pdfViewerPages,
        title: title,
        pagesHint: pages,
        getBytes: () => window.BudgetApi.getPdfBytes(pdfName),
        onError: () => {
          if (els.pdfViewerPages) els.pdfViewerPages.innerHTML = '<div class="none-box" style="margin:12px 4px;">PDF를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</div>';
        },
      });
    } catch (e) {
      els.pdfViewerPages.innerHTML = '<div class="none-box" style="margin:12px 4px;">PDF 뷰어를 열지 못했습니다.</div>';
    }
    pushOverlay('pdfviewer');
  }
  if (els.closePdfViewerBtn) els.closePdfViewerBtn.addEventListener('click', closePdfViewer);
  if (els.pdfViewerBackdrop) els.pdfViewerBackdrop.addEventListener('click', e => { if (e.target === els.pdfViewerBackdrop) closePdfViewer(); });
  if (els.openPdfBtn) els.openPdfBtn.addEventListener('click', () => { if (!els.openPdfBtn.disabled) openPdfViewer(); });

  // ---- 📤 PDF 공유: Web Share API로 파일 공유, 지원/허용이 안 되면 blob 저장 폴백 ----
  // 세부사업 설명자료 PDF는 모두 백엔드 응답 한도(192KB)보다 커서 /api/pdf로는 원문을 한 번에 받을 수 없다.
  // /api/pdf_file(크기·조각 수) + /api/pdf_chunk(172KB씩)로 원문 바이트를 받아 Blob으로 합친 뒤 공유한다.
  const SHARE_PDF_LABEL = '📤 PDF 공유';
  const SHARE_PDF_BUSY_LABEL = '📤 준비 중…';
  const SHARE_PDF_FALLBACK_MSG = '이 앱 화면에서는 바로 공유가 제한되어 PDF 저장을 실행했습니다. 저장된 파일을 카톡/텔레그램에서 공유해 주세요.';
  const PDF_CHUNK_DEFAULT = 172000;
  const pdfBlobCache = new Map();
  const pdfPrefetchPending = {};
  let sharePdfBusy = false;
  let sharePdfAllowed = false;

  function syncShareButtons() {
    if (els.sharePdfBtn) {
      const dis = sharePdfBusy || !sharePdfAllowed;
      els.sharePdfBtn.disabled = dis;
      els.sharePdfBtn.classList.toggle('is-disabled', dis);
      els.sharePdfBtn.textContent = sharePdfBusy ? SHARE_PDF_BUSY_LABEL : SHARE_PDF_LABEL;
    }
    if (els.sharePdfViewerBtn) {
      els.sharePdfViewerBtn.disabled = sharePdfBusy;
      els.sharePdfViewerBtn.classList.toggle('is-disabled', sharePdfBusy);
      els.sharePdfViewerBtn.textContent = sharePdfBusy ? SHARE_PDF_BUSY_LABEL : SHARE_PDF_LABEL;
    }
  }

  function sanitizeFilePart(s) {
    return String(s == null ? '' : s)
      .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function pdfShareFilename(code, name) {
    let base = sanitizeFilePart(code) + '_' + sanitizeFilePart(name);
    base = base.replace(/^[\s_]+|[\s_]+$/g, '');
    if (!base) base = '세부사업_설명자료';
    if (base.length > 80) base = base.slice(0, 80).trim();
    return base + '.pdf';
  }

  function pdfCacheKey(code, pdfFile) { return code + '|' + pdfFile; }

  async function fetchPdfChunk(url, length) {
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(url);
        if (!res || !res.ok) throw new Error('pdf_chunk_' + (res ? res.status : 'net'));
        const buf = await res.arrayBuffer();
        if (!buf || buf.byteLength !== length) throw new Error('pdf_chunk_size');
        return new Uint8Array(buf);
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('pdf_chunk_failed');
  }

  async function fetchProjectPdfBlob(code, pdfFile) {
    const key = pdfCacheKey(code, pdfFile);
    if (pdfBlobCache.has(key)) return pdfBlobCache.get(key);
    const q = `code=${encodeURIComponent(code)}&file=${encodeURIComponent(pdfFile)}`;
    const metaRes = await fetch(`api/pdf_file?${q}`);
    if (!metaRes || !metaRes.ok) throw new Error('pdf_meta_failed');
    const meta = await metaRes.json();
    if (!meta || !meta.exists || !(meta.size > 0)) throw new Error('pdf_not_found');
    const chunk = Number(meta.chunk) || PDF_CHUNK_DEFAULT;
    const total = Number(meta.size);
    const count = Math.ceil(total / chunk);
    const parts = new Array(count);
    let next = 0;
    let failed = null;
    async function worker() {
      while (!failed) {
        const i = next++;
        if (i >= count) return;
        const offset = i * chunk;
        const length = Math.min(chunk, total - offset);
        try {
          parts[i] = await fetchPdfChunk(`api/pdf_chunk?${q}&offset=${offset}&length=${length}`, length);
        } catch (e) { failed = e; return; }
      }
    }
    const jobs = [];
    const workerCount = Math.min(4, count);
    for (let w = 0; w < workerCount; w++) jobs.push(worker());
    await Promise.all(jobs);
    if (failed) throw failed;
    // PDF 시그니처 확인: 조각이 잘못 합쳐진 파일을 조용히 공유하지 않도록
    const head = parts[0] ? String.fromCharCode.apply(null, parts[0].subarray(0, 5)) : '';
    if (head !== '%PDF-') throw new Error('pdf_invalid');
    const blob = new Blob(parts, { type: 'application/pdf' });
    pdfBlobCache.set(key, blob);
    while (pdfBlobCache.size > 3) {
      const oldest = pdfBlobCache.keys().next().value;
      pdfBlobCache.delete(oldest);
    }
    return blob;
  }

  function prefetchProjectPdf(code, pdfFile) {
    if (!code || !pdfFile) return;
    const key = pdfCacheKey(code, pdfFile);
    if (pdfBlobCache.has(key) || pdfPrefetchPending[key]) return;
    pdfPrefetchPending[key] = true;
    fetchProjectPdfBlob(code, pdfFile)
      .catch(() => {})
      .then(() => { delete pdfPrefetchPending[key]; });
  }

  function triggerPdfDownload(blob, filename) {
    let url = '';
    try { url = URL.createObjectURL(blob); } catch (e) { url = ''; }
    if (!url) return false;
    try {
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        try { if (a.parentNode) a.parentNode.removeChild(a); } catch (e) {}
        try { URL.revokeObjectURL(url); } catch (e) {}
      }, 60000);
      return true;
    } catch (e) {
      try { URL.revokeObjectURL(url); } catch (e2) {}
      return false;
    }
  }

  async function shareProjectPdf() {
    if (sharePdfBusy) return;
    const lite = currentProject || {};
    const proj = currentProjFull || {};
    const code = String(lite.code || proj.code || '');
    const name = String(lite.name || proj.name || '세부사업');
    const pdfFile = pdfBaseName(proj) || pdfBaseName(lite);
    if (!code || !pdfFile) { showToast('공유할 세부사업 설명자료 PDF가 없어요.'); return; }
    const filename = pdfShareFilename(code, name);
    sharePdfBusy = true;
    syncShareButtons();
    try {
      const blob = await fetchProjectPdfBlob(code, pdfFile);
      let shareFile = null;
      try { shareFile = new File([blob], filename, { type: 'application/pdf' }); } catch (e) { shareFile = null; }
      let canNativeShare = false;
      try {
        canNativeShare = !!(shareFile && navigator.share && navigator.canShare && navigator.canShare({ files: [shareFile] }));
      } catch (e) { canNativeShare = false; }
      if (canNativeShare) {
        try {
          await navigator.share({ files: [shareFile], title: `${code} ${name} 세부설명자료` });
          showToast('PDF 공유 창을 열었어요.');
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;   // 사용자가 공유 시트를 취소
          // NotAllowedError(사용자 제스처 만료·차단) 등은 아래 저장 폴백으로 넘어간다
        }
      }
      if (triggerPdfDownload(blob, filename)) showToast(SHARE_PDF_FALLBACK_MSG, 6000);
      else showToast('PDF를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
    } catch (err) {
      showToast('PDF를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      sharePdfBusy = false;
      syncShareButtons();
    }
  }

  if (els.sharePdfBtn) els.sharePdfBtn.addEventListener('click', () => { if (!els.sharePdfBtn.disabled) shareProjectPdf(); });
  if (els.sharePdfViewerBtn) els.sharePdfViewerBtn.addEventListener('click', () => { if (!els.sharePdfViewerBtn.disabled) shareProjectPdf(); });

  // ---- 뒤로가기(history) 스택으로 창 닫기 + 메인 종료 확인 관리 ----
  // 히스토리 항목 상태: { ov: <열린 팝업 이름|null>, guard: <메인 가드 항목이면 true>, d: <쌓인 팝업 수> }
  // · 팝업은 열릴 때마다 pushState로 하나씩 쌓고, 부모 팝업은 아래에 그대로 둔다(뒤로가기 → 자식 → 부모 → 메인).
  // · 스택 맨 아래에는 항상 '가드' 항목을 두어, 메인에서 뒤로가기를 누르면 앱이 바로 닫히지 않고
  //   가드 아래의 앱 진입 항목으로 가면서 popstate → 종료 확인 모달이 뜨게 한다.
  function overlayRoot(name) {
    switch (name) {
      case 'detail': return els.modalBackdrop;
      case 'summary': return summaryModal.backdrop;
      case 'search': return searchOverlay.wrap;
      case 'zoom': return zv.wrap;
      case 'extraref': return els.extraRefBackdrop;
      case 'congress': return els.congressBackdrop;
      case 'transfer': return els.transferBackdrop;
      case 'nationaljobs': return els.nationalJobsBackdrop;
      case 'futurefund': return els.futureFundBackdrop;
      case 'supp26': return els.supp26Backdrop;
      case 'kukchwi': return els.kukchwiBackdrop;
      case 'fundbalance': return els.fundBalanceBackdrop;
      case 'copyfallback': return els.copyFallbackBackdrop;
      case 'pdfviewer': return els.pdfViewerBackdrop;
      case 'memorestore': return memoUi.restoreBackdrop;
      case 'memopdf': return memoUi.pdfBackdrop;
      default: return null;
    }
  }
  function rawCloseByName(name) {
    if (name === 'zoom') rawCloseZoom();
    else if (name === 'summary') rawCloseSummary();
    else if (name === 'detail') rawCloseDetail();
    else if (name === 'search') finishCloseSearch();
    else if (name === 'extraref') rawCloseExtraRef();
    else if (name === 'congress') rawCloseCongress();
    else if (name === 'transfer') rawCloseTransfer();
    else if (name === 'nationaljobs') rawCloseNationalJobs();
    else if (name === 'futurefund') rawCloseFutureFund();
    else if (name === 'supp26') rawCloseSupp26();
    else if (name === 'kukchwi') rawCloseKukchwi();
    else if (name === 'fundbalance') rawCloseFundBalance();
    else if (name === 'copyfallback') rawCloseCopyFallback();
    else if (name === 'pdfviewer') rawClosePdfViewer();
    else if (name === 'memorestore') rawCloseMemoRestore();
    else if (name === 'memopdf') rawCloseMemoPdf();
  }
  function closeTopOverlay() {
    const top = overlayStack.pop();
    if (!top) return;
    const root = overlayRoot(top);
    if (root) root.style.zIndex = '';
    rawCloseByName(top);
  }
  function closeAllOverlays() {
    while (overlayStack.length) closeTopOverlay();
  }

  function histState() { try { return history.state || {}; } catch (e) { return {}; } }
  function isGuardState(st) { return !!(st && st.guard && !st.ov); }

  // 메인 상태의 '가드' 히스토리 항목을 잡는다. Chrome History Manipulation Intervention은
  // 사용자 상호작용 없이 만든 항목을 뒤로가기에서 건너뛰므로, 초기 로드(자동 로그인) 직후 한 번 잡고
  // 첫 터치·키 입력 때도 다시 확인해 잡는다(사용자 상호작용이 생기면 건너뜀 표시도 풀린다).
  function armMainGuard() {
    if (!historyOk || overlayStack.length || exitConfirmOpen) return false;
    if (isGuardState(histState())) return true;
    try { history.pushState({ ov: null, guard: true, d: 0 }, ''); } catch (e) { historyOk = false; return false; }
    return isGuardState(histState());
  }

  function ensureGuardBase() {
    if (overlayStack.length || !historyOk) return;
    if (isGuardState(histState())) return;
    try { history.pushState({ ov: null, guard: true, d: 0 }, ''); } catch (e) { historyOk = false; return; }
    if (!isGuardState(histState())) {
      // pushState가 건너뛰어진 환경이면 현재 항목을 가드로 바꿔 둔다.
      try { history.replaceState({ ov: null, guard: true, d: 0 }, ''); } catch (e) { historyOk = false; }
    }
  }

  function pushOverlay(name) {
    ensureGuardBase();
    overlayStack.push(name);
    const root = overlayRoot(name);
    if (root) {
      // 백드롭은 모두 z-index 80이라, 나중에 연 팝업이 항상 위에 오도록 쌓인 순서만큼 올린다.
      root.style.zIndex = String((name === 'zoom' ? 100 : 80) + overlayStack.length * 2);
    }
    if (historyOk) {
      try { history.pushState({ ov: name, guard: false, d: overlayStack.length }, ''); } catch (e) { historyOk = false; }
    }
  }

  let pendingBackDepth = 0;
  function requestCloseOverlay(name, rawClose) {
    const i = overlayStack.lastIndexOf(name);
    if (i < 0) { rawClose(); return; }
    if (i !== overlayStack.length - 1) {
      // 맨 위가 아닌 팝업을 직접 닫는 경우: 화면만 닫고 스택에서 뺀다.
      overlayStack.splice(i, 1);
      rawClose();
      return;
    }
    const depth = overlayStack.length;
    if (!historyOk) { closeTopOverlay(); return; }
    pendingBackDepth = depth;
    try {
      history.back();
    } catch (e) {
      historyOk = false;
      pendingBackDepth = 0;
      closeTopOverlay();
      return;
    }
    // popstate가 끝내 오지 않으면(히스토리 항목이 어긋난 경우) 직접 닫는 폴백
    setTimeout(() => {
      if (pendingBackDepth === depth && overlayStack.length === depth) {
        pendingBackDepth = 0;
        closeTopOverlay();
      }
    }, 800);
  }

  let exiting = false;
  let exitBackCount = 0;
  window.addEventListener('popstate', () => {
    pendingBackDepth = 0;
    if (exiting) {
      // 종료 처리 중: 아직 같은 문서의 이전 항목이 남아 있으면 계속 나간다.
      exitBackCount += 1;
      if (exitBackCount <= 12) {
        try { history.back(); } catch (e) {}
        return;
      }
      exiting = false;
      return;
    }
    const st = histState();
    const target = st.ov || null;
    if (!target) {
      closeAllOverlays();
      if (st.guard) {
        // 가드 항목으로 돌아왔다(앞으로가기 등) → 메인 상태
        if (exitConfirmOpen) hideExitConfirm();
      } else {
        // 가드를 지나 앱 진입 항목으로 돌아왔다 → 바로 나가지 않고 종료 여부를 묻는다
        showExitConfirm();
      }
      return;
    }
    const idx = overlayStack.lastIndexOf(target);
    if (idx >= 0) {
      while (overlayStack.length > idx + 1) closeTopOverlay();
    } else {
      // 새로고침 전에 쌓인 항목 등 이 스택에 없는 상태로 돌아온 경우
      closeAllOverlays();
    }
  });

  // ---- 메인 화면 뒤로가기 → 종료 확인 모달 ----
  const exitConfirm = {
    backdrop: document.getElementById('exitConfirmBackdrop'),
    cancelBtn: document.getElementById('exitConfirmCancelBtn'),
    exitBtn: document.getElementById('exitConfirmExitBtn'),
    desc: document.getElementById('exitConfirmDesc'),
  };
  let exitConfirmOpen = false;
  let exitAttempt = 0;
  const EXIT_DESC_DEFAULT = '앱을 나가시겠어요? 계속 보려면 [계속 보기]를 눌러 주세요.';

  function showExitConfirm() {
    if (!exitConfirm.backdrop || exitConfirmOpen) return;
    exitConfirmOpen = true;
    if (exitConfirm.desc) exitConfirm.desc.textContent = EXIT_DESC_DEFAULT;
    exitConfirm.backdrop.classList.add('open');
  }
  function hideExitConfirm() {
    exitConfirmOpen = false;
    if (exitConfirm.backdrop) exitConfirm.backdrop.classList.remove('open');
  }
  function cancelExit() {
    hideExitConfirm();
    armMainGuard();
  }
  function isStandaloneMode() {
    try {
      if (window.matchMedia && (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: minimal-ui)').matches)) return true;
    } catch (e) {}
    return window.navigator.standalone === true;
  }
  function performExit() {
    hideExitConfirm();
    const attempt = ++exitAttempt;
    exiting = true;
    exitBackCount = 0;
    let left = false;
    const markLeft = () => { left = true; exiting = false; };
    window.addEventListener('pagehide', markLeft, { once: true });
    window.addEventListener('beforeunload', markLeft, { once: true });
    // 1) 홈 화면에 추가한 PWA(단독 창)에서는 window.close()로 닫는다.
    let triedClose = false;
    if (isStandaloneMode()) {
      try { window.close(); triedClose = true; } catch (e) {}
    }
    // 2) 일반 브라우저 탭: 가드가 소진된 지금 항목에서 history.back() → 이전 페이지(앱 밖)로 나간다.
    setTimeout(() => {
      if (left || attempt !== exitAttempt) return;
      if (triedClose && (document.hidden || window.closed)) return;
      try { history.back(); } catch (e) {}
      // 3) 돌아갈 항목이 없는 첫 항목이면 브라우저가 창을 닫아 주지 않는다 → 안내
      setTimeout(() => {
        if (left || attempt !== exitAttempt || document.hidden || window.closed) return;
        exiting = false;
        showToast('탭을 바로 닫을 수 없어요. 기기의 뒤로가기를 한 번 더 누르거나 탭을 닫아 주세요.', 4200);
      }, 700);
    }, triedClose ? 220 : 0);
  }
  if (exitConfirm.cancelBtn) exitConfirm.cancelBtn.addEventListener('click', cancelExit);
  if (exitConfirm.exitBtn) exitConfirm.exitBtn.addEventListener('click', performExit);
  if (exitConfirm.backdrop) exitConfirm.backdrop.addEventListener('click', e => {
    if (e.target === exitConfirm.backdrop) cancelExit();
  });
  document.addEventListener('keydown', e => {
    if ((e.key === 'Escape' || e.key === 'Esc') && exitConfirmOpen) cancelExit();
  });

  function onUserGesture() {
    if (exitConfirmOpen) return;
    if (!overlayStack.length) armMainGuard();
  }
  function initHistoryGuard() {
    if (!historyOk) return;
    try { history.replaceState({ ov: null, guard: false, d: 0 }, ''); } catch (e) { historyOk = false; return; }
    armMainGuard();
    window.addEventListener('pointerdown', onUserGesture, true);
    window.addEventListener('keydown', onUserGesture, true);
  }

  function rawCloseDetail() {
    els.modalBackdrop.classList.remove('open');
    currentProject = null;
    currentProjFull = null;
    currentDetails = null;
    flushNotesList();
    // 검색어는 초기화하되 회계·실국·정렬·편성칩 등 필터는 그대로 둔다
    if (els.searchInput && els.searchInput.value) {
      els.searchInput.value = '';
      renderList();
      updateResetButton();
    }
  }
  function closeDetail() { requestCloseOverlay('detail', rawCloseDetail); }

  els.closeModalBtn.addEventListener('click', closeDetail);
  els.modalBackdrop.addEventListener('click', e => {
    if (e.target === els.modalBackdrop) closeDetail();
  });

  // 팀장 메모: 타자마다 목록을 다시 그리지 않는다 (noteSet 즉시 갱신 + 400ms 디바운스 + 모달 닫을 때 1회)
  let noteTimer = null;
  let notesDirty = false;
  els.sheetNote.addEventListener('input', () => {
    if (!currentProject) return;
    const key = noteKey(currentProject);
    const val = els.sheetNote.value;
    if (val.trim()) {
      localStorage.setItem(key, val);
      noteSet.add(key);
    } else {
      localStorage.removeItem(key);
      if (!attachedKeys.has(key)) noteSet.delete(key);
    }
    notesDirty = true;
    if (noteTimer) clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { noteTimer = null; notesDirty = false; renderList(); }, 400);
  });
  function flushNotesList() {
    if (noteTimer) { clearTimeout(noteTimer); noteTimer = null; }
    if (notesDirty) { notesDirty = false; renderList(); }
  }

  els.filterChips.addEventListener('click', e => {
    const btn = e.target.closest('[data-filter]');
    if (!btn) return;
    activeFilter = normalizeFilter(btn.dataset.filter);
    els.filterChips.querySelectorAll('.chip').forEach(c => {
      c.setAttribute('aria-pressed', c === btn ? 'true' : 'false');
    });
    renderList();
    updateResetButton();
  });

  els.accountSelect.addEventListener('change', () => {
    activeAccount = els.accountSelect.value;
    renderDeptOptions();
    renderList();
    updateResetButton();
  });
  els.deptSelect.addEventListener('change', () => {
    activeDept = els.deptSelect.value;
    renderList();
    updateResetButton();
  });

  els.searchInput.addEventListener('input', () => {
    const qNoSpace = els.searchInput.value.trim().toLowerCase().replace(/\s+/g, '');
    renderList();
    triggerRemoteSearch(qNoSpace);
    updateResetButton();
  });
  els.sortSelect.addEventListener('change', () => {
    renderList();
    updateResetButton();
  });
  if (els.resetFiltersBtn) els.resetFiltersBtn.addEventListener('click', resetFilters);

  els.projectList.addEventListener('click', e => {
    const row = e.target.closest('.project-row');
    if (!row) return;
    openProject(row.dataset.code, row.dataset.name, row.dataset.pdf || '');
  });

  const summaryModal = {
    openBtn: document.getElementById('openSummaryBtn'),
    backdrop: document.getElementById('summaryModalBackdrop'),
    closeBtn: document.getElementById('closeSummaryBtn'),
    pages: document.getElementById('summaryPages'),
  };
  let summaryLoaded = false;

  function rawCloseSummary() {
    summaryModal.backdrop.classList.remove('open');
  }
  function closeSummary() { requestCloseOverlay('summary', rawCloseSummary); }

  function openSummaryModal() {
    if (!summaryLoaded) {
      summaryLoaded = true;
      summaryModal.pages.innerHTML = '<div class="loading-note" style="padding:16px 6px;">주요내용 불러오는 중...</div>';
      if (window.BudgetPdfViewer) {
        window.BudgetPdfViewer.renderSummaryInto(summaryModal.pages).catch(() => {
          summaryModal.pages.innerHTML = '<div class="none-box">주요내용을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</div>';
          summaryLoaded = false;
        });
      }
    }
    summaryModal.backdrop.classList.add('open');
    pushOverlay('summary');
  }

  // 이관 모달의 '주요내용 8쪽 원문' 등: 요약 PDF 한 쪽을 이미지로 그려 확대 뷰어로 연다
  function openSummaryPageZoom(pageNo, label) {
    if (!window.BudgetPdfViewer) { showToast('주요내용 원문을 불러오지 못했어요.'); return; }
    window.BudgetPdfViewer.summaryPageObjectUrl(pageNo).then(url => {
      if (url) openZoom(url, label);
      else showToast('주요내용 원문을 불러오지 못했어요.');
    }).catch(() => showToast('주요내용 원문을 불러오지 못했어요.'));
  }

  summaryModal.openBtn.addEventListener('click', openSummaryModal);
  summaryModal.closeBtn.addEventListener('click', closeSummary);
  summaryModal.backdrop.addEventListener('click', e => {
    if (e.target === summaryModal.backdrop) closeSummary();
  });

  const searchOverlay = {
    wrap: document.getElementById('searchOverlay'),
    closeBtn: document.getElementById('closeSearchBtn'),
    input: document.getElementById('overlaySearchInput'),
    countText: document.getElementById('overlayCountText'),
    list: document.getElementById('overlayProjectList'),
    filterToggle: els.overlayFilterToggle,
    filterDesc: els.overlayFilterDesc,
  };
  // 검색 오버레이: 현재 목록의 회계·실국·편성 필터를 그대로 반영할지 선택한다 (기본: 반영)
  let overlayFilterOn = true;
  function overlayScopeDesc() {
    if (!overlayFilterOn) return '전체 사업에서 검색';
    const parts = [];
    if (activeAccount !== 'all') parts.push(activeAccount);
    if (activeDept !== 'all') parts.push(activeDept);
    const f = normalizeFilter(activeFilter);
    if (f === 'congress') parts.push('국회증감');
    else if (f === 'noted') parts.push('메모');
    return parts.length ? parts.join(' · ') + ' 범위' : '전체 범위';
  }
  function syncOverlayFilterUi() {
    if (searchOverlay.filterToggle) searchOverlay.filterToggle.setAttribute('aria-pressed', overlayFilterOn ? 'true' : 'false');
    if (searchOverlay.filterDesc) searchOverlay.filterDesc.textContent = overlayScopeDesc();
  }

  function renderOverlayList() {
    const projects = stateData.projects || [];
    const extrasAll = (stateData.non_projects || []).concat(stateData.internals || [], stateData.ended_26 || []);
    const q = searchOverlay.input.value.trim().toLowerCase();
    const qNoSpace = q.replace(/\s+/g, '');
    const scope = overlayFilterOn ? projects.filter(p => passesFilters(p)) : projects;
    const scopeEx = overlayFilterOn ? extrasAll.filter(p => passesFilters(p)) : extrasAll;
    if (!qNoSpace) {
      searchOverlay.countText.textContent = `대상 ${scope.length + scopeEx.length}건 중 검색어를 입력해 주세요.`;
      searchOverlay.list.innerHTML = '';
      return;
    }
    const hit = p => {
      const hay = `${p.name} ${p.code} ${p.dept} ${p.account}`.replace(/\s+/g, '').toLowerCase();
      return hay.includes(qNoSpace) || !!findSubHit(p, qNoSpace);
    };
    const matched = scope.filter(hit);
    const matchedEx = scopeEx.filter(hit);
    sortListItems(matched, 'budget_desc');
    sortListItems(matchedEx, 'budget_desc');
    const total = matched.length + matchedEx.length;
    searchOverlay.countText.textContent = `검색 결과 ${total}건` + (matchedEx.length ? ` (사업 ${matched.length} · 비사업비·내부거래 ${matchedEx.length})` : '');
    if (total === 0) {
      searchOverlay.list.innerHTML = `<div class="empty">일치하는 예산 사업이 없어요.</div>`;
      return;
    }
    searchOverlay.list.innerHTML = matched.map(p => projectRowHtml(p, { qNoSpace, showAccount: true })).join('')
      + matchedEx.map(p => projectRowHtml(p, { qNoSpace, extra: true, showAccount: true })).join('');
  }

  function openSearchOverlay() {
    searchOverlay.input.value = els.searchInput.value;
    searchOverlay.wrap.classList.add('open');
    syncOverlayFilterUi();
    renderOverlayList();
    setTimeout(() => searchOverlay.input.focus(), 50);
    pushOverlay('search');
  }

  function finishCloseSearch() {
    els.searchInput.value = searchOverlay.input.value;
    searchOverlay.wrap.classList.remove('open');
    renderList();
    updateResetButton();
  }
  function closeSearchOverlay() { requestCloseOverlay('search', finishCloseSearch); }

  els.searchInput.addEventListener('focus', () => {
    els.searchInput.blur();
    openSearchOverlay();
  });

  // 검색창 줄 고정(sticky)은 CSS가 맡고, 화면 맨 위에 붙었을 때만 하단 경계선·그림자를 켠다.
  let searchLineStuck = false;
  function syncSearchLineStuck() {
    const line = els.searchLine;
    if (!line || typeof line.getBoundingClientRect !== 'function') return;
    const r = line.getBoundingClientRect();
    const stuck = r.top <= 0.5 && r.bottom > 0;
    if (stuck === searchLineStuck) return;
    searchLineStuck = stuck;
    line.classList.toggle('is-stuck', stuck);
  }
  let searchStuckTick = 0;
  window.addEventListener('scroll', () => {
    if (searchStuckTick) return;
    const raf = window.requestAnimationFrame ? window.requestAnimationFrame.bind(window) : (fn => setTimeout(fn, 16));
    searchStuckTick = raf(() => {
      searchStuckTick = 0;
      syncSearchLineStuck();
    });
  }, { passive: true });
  window.addEventListener('resize', syncSearchLineStuck);
  searchOverlay.closeBtn.addEventListener('click', closeSearchOverlay);
  searchOverlay.wrap.addEventListener('click', e => {
    if (e.target === searchOverlay.wrap) closeSearchOverlay();
  });
  if (searchOverlay.filterToggle) {
    searchOverlay.filterToggle.addEventListener('click', () => {
      overlayFilterOn = !overlayFilterOn;
      syncOverlayFilterUi();
      renderOverlayList();
    });
  }
  searchOverlay.input.addEventListener('input', () => {
    const qNoSpace = searchOverlay.input.value.trim().toLowerCase().replace(/\s+/g, '');
    els.searchInput.value = searchOverlay.input.value;
    renderOverlayList();
    updateResetButton();
    if (searchTimer) clearTimeout(searchTimer);
    if (!qNoSpace || qNoSpace.length < 2) {
      remoteHits = {};
      lastSearchQ = '';
      renderOverlayList();
      return;
    }
    searchTimer = setTimeout(async () => {
      try {
        lastSearchQ = qNoSpace;
        const res = await fetch(`api/search?q=${encodeURIComponent(qNoSpace)}`);
        if (!res.ok) return;
        const json = await res.json();
        if (lastSearchQ === qNoSpace) {
          remoteHits = json.hits || {};
          renderOverlayList();
          renderList();
        }
      } catch (e) {}
    }, 150);
  });
  searchOverlay.list.addEventListener('click', e => {
    const row = e.target.closest('.project-row');
    if (!row) return;
    searchOverlay.input.blur();
    const code = row.dataset.code, name = row.dataset.name, pdf = row.dataset.pdf || '';
    // 검색 오버레이는 아래에 그대로 두고 사업 상세를 위에 쌓는다 → 뒤로가기 한 번에 검색 결과로 돌아온다.
    openProject(code, name, pdf);
  });

  // Fullscreen zoom viewer logic (native scroll container so Android drawer doesn't intercept horizontal drag)
  const zv = {
    wrap: document.getElementById('zoomViewer'),
    stage: document.getElementById('zoomStage'),
    img: document.getElementById('zoomImg'),
    label: document.getElementById('zoomLabel'),
    rotateBtn: document.getElementById('zoomRotateBtn'),
    inBtn: document.getElementById('zoomInBtn'),
    outBtn: document.getElementById('zoomOutBtn'),
    resetBtn: document.getElementById('zoomResetBtn'),
    closeBtn: document.getElementById('zoomCloseBtn'),
    leftBtn: document.getElementById('zoomLeftBtn'),
    centerBtn: document.getElementById('zoomCenterBtn'),
    rightBtn: document.getElementById('zoomRightBtn'),
  };
  const ZOOM_STEPS = [1, 1.3, 1.6, 2.0, 2.5, 3.0, 4.0];
  let scale = 1, rot = 0;
  let lastTap = 0;

  function applyZoom() {
    zv.img.style.width = `${Math.round(scale * 100)}%`;
    zv.img.style.transform = rot ? `rotate(${rot}deg)` : '';
    zv.resetBtn.textContent = `${Math.round(scale * 100)}%`;
    if (zv.stage.scrollLeft < 10) zv.stage.scrollLeft = 20;
  }

  function openZoom(src, label) {
    scale = 1; rot = 0;
    zv.img.src = src;
    zv.label.textContent = label || '원문 보기';
    zv.wrap.classList.add('open');
    applyZoom();
    zv.stage.scrollTop = 0;
    zv.stage.scrollLeft = 20;
    pushOverlay('zoom');
  }

  function rawCloseZoom() {
    zv.wrap.classList.remove('open');
    zv.img.src = '';
    releaseMemoZoomUrl();
  }
  function closeZoom() { requestCloseOverlay('zoom', rawCloseZoom); }

  // PDF 쪽은 눌러도 따로 열지 않고, 통 스크롤 뷰어 안에서 핀치·더블탭·+·− 로만 확대한다.

  zv.closeBtn.addEventListener('click', closeZoom);
  zv.rotateBtn.addEventListener('click', () => {
    rot = (rot + 90) % 360;
    applyZoom();
  });
  zv.inBtn.addEventListener('click', () => {
    const next = ZOOM_STEPS.find(z => z > scale + 0.01);
    if (next) scale = next;
    applyZoom();
  });
  zv.outBtn.addEventListener('click', () => {
    const prev = [...ZOOM_STEPS].reverse().find(z => z < scale - 0.01);
    if (prev) scale = prev;
    applyZoom();
  });
  zv.resetBtn.addEventListener('click', () => {
    scale = 1; rot = 0;
    applyZoom();
    zv.stage.scrollTop = 0;
    zv.stage.scrollLeft = 20;
  });
  zv.leftBtn.addEventListener('click', () => {
    zv.stage.scrollBy({ left: -160, behavior: 'smooth' });
  });
  zv.centerBtn.addEventListener('click', () => {
    zv.stage.scrollTo({ left: Math.max(0, (zv.stage.scrollWidth - zv.stage.clientWidth) / 2), behavior: 'smooth' });
  });
  zv.rightBtn.addEventListener('click', () => {
    zv.stage.scrollBy({ left: 160, behavior: 'smooth' });
  });

  zv.stage.addEventListener('click', () => {
    const now = Date.now();
    if (now - lastTap < 280) {
      scale = scale > 1.1 ? 1 : 2.0;
      applyZoom();
    }
    lastTap = now;
  });

  // Two-finger pinch-to-zoom while keeping 1-finger native scroll
  let pinchStartDist = 0;
  let pinchStartScale = 1;
  zv.stage.addEventListener('touchstart', e => {
    if (e.touches.length === 2) {
      const t0 = e.touches[0], t1 = e.touches[1];
      pinchStartDist = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
      pinchStartScale = scale;
    }
  }, { passive: true });
  zv.stage.addEventListener('touchmove', e => {
    if (e.touches.length === 2 && pinchStartDist > 0) {
      e.preventDefault();
      const t0 = e.touches[0], t1 = e.touches[1];
      const d = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
      scale = Math.min(4, Math.max(1, pinchStartScale * (d / pinchStartDist)));
      applyZoom();
    }
  }, { passive: false });
  zv.stage.addEventListener('touchend', e => {
    if (e.touches.length < 2) pinchStartDist = 0;
  }, { passive: true });

  // ---------------------------------------------------------------- 카톡 보고용 요약 복사
  function trimLine(s, max) {
    const t = String(s || '').replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    return t.slice(0, max - 1).trimEnd() + '…';
  }

  // 정부안 표(gov_plan)에서 내역사업(하위 1단계) 상위 3개와 '27년 금액을 고른다
  function topSubItems(details, proj) {
    const gp = details && details.gov_plan;
    if (!gp || !Array.isArray(gp.rows) || !gp.rows.length) return [];
    const rows = gp.rows;
    const isBimok = r => /비목/.test(r.t || '');
    const pname = cleanName(proj.name);
    let rootIdx = rows.findIndex(r => r.lv === 0 && !isBimok(r) && (cleanName(r.t) === pname || pname.includes(cleanName(r.t)) || cleanName(r.t).includes(pname)));
    if (rootIdx < 0) rootIdx = rows.findIndex(r => r.lv === 0 && !isBimok(r));
    if (rootIdx < 0) rootIdx = 0;
    let cutIdx = rows.length;
    for (let i = rootIdx + 1; i < rows.length; i++) {
      if (rows[i].lv === 0 && !isBimok(rows[i])) { cutIdx = i; break; }
    }
    const children = rows.slice(rootIdx + 1, cutIdx);
    const lvs = children.map(r => r.lv).filter(v => typeof v === 'number' && v > 0);
    if (!lvs.length) return [];
    const baseLv = Math.min.apply(null, lvs);
    const items = [];
    for (const r of children) {
      if (isBimok(r)) break;
      if (r.lv === baseLv) {
        const v = parseAmt(r.v27);
        const nm = String(r.t || '').trim();
        // <…> 로 감싼 행은 중간 구분 소제목이라 주요 내역사업으로 세지 않는다
        if (/^<.*>$/.test(nm)) continue;
        if (v !== null && nm) items.push({ name: nm, v });
      }
    }
    items.sort((a, b) => b.v - a.v);
    return items.slice(0, 3);
  }

  // 회계·기금 → 2글자 약어 (복사 요약 첫 줄 "사업명(약어)")
  const ACCOUNT_ABBR = {
    '일반회계': '일반',
    '고용보험기금': '고보',
    '산재보험기금': '산재',
    '임금채권보장기금': '임채',
    '장애인고용기금': '장애',
    '장애인고용촉진및직업재활기금': '장애',
    '미래대응기금': '미래',
    '자원안보기금': '자원',
    '근로복지진흥기금': '근복',
    '지역균형발전특별회계': '지특',
    '지역균형발전특별회계(지원계정)': '지특',
    '고등·평생교육지원특별회계': '고평',
    '석면피해구제기금': '석면',
    '기타': '기타',
  };
  function accountAbbr(acct) {
    const a = String(acct || '').trim();
    if (!a) return '';
    if (ACCOUNT_ABBR[a]) return ACCOUNT_ABBR[a];
    if (a.indexOf('지역균형발전') === 0) return '지특';
    if (a.indexOf('산재') === 0 || a.indexOf('산업재해') === 0) return '산재';
    if (a.indexOf('고용보험') === 0) return '고보';
    if (a.indexOf('임금채권') === 0) return '임채';
    if (a.indexOf('장애인고용') === 0) return '장애';
    if (a.indexOf('미래') === 0) return '미래';
    if (a.indexOf('자원') === 0) return '자원';
    if (a.indexOf('근로복지') === 0) return '근복';
    if (a.indexOf('석면') === 0) return '석면';
    if (a.indexOf('일반회계') === 0) return '일반';
    if (a.indexOf('고등') === 0 || a.indexOf('평생교육') === 0) return '고평';
    return a.slice(0, 2);
  }

  function buildSummaryText() {
    const lite = currentProject;
    if (!lite) return '';
    const proj = currentProjFull || {};
    const det = currentDetails || {};
    const lines = [];
    const acct = (lite.account || proj.account || '').trim();
    const abbr = accountAbbr(acct);
    lines.push(`${lite.name}${abbr ? '(' + abbr + ')' : ''}`);
    lines.push('');

    const b26 = (lite.b26 === null || lite.b26 === undefined || isNaN(Number(lite.b26))) ? null : Number(lite.b26);
    const finRaw = finMOf(lite);
    const finalM = (finRaw === null || finRaw === undefined || isNaN(Number(finRaw))) ? null : Number(finRaw);
    if (b26 !== null && finalM !== null) {
      const dM = Math.round((finalM - b26) * 100) / 100;
      let tail;
      if (dM === 0) tail = '변동 없음';
      else {
        const sign = dM > 0 ? '+' : '△';
        const pctRaw = b26 > 0 ? (dM / b26 * 100) : null;
        const pctStr = pctRaw === null ? '' : `, ${pctRaw > 0 ? '+' : ''}${pctRaw.toFixed(1)}%`;
        tail = `${sign}${fmtEokNum(Math.abs(dM))}억${pctStr}`;
      }
      lines.push(`ㅇ '26년 ${fmtEokNum(b26)}억 → '27년 ${fmtEokNum(finalM)}억 (${tail})`);
    } else if (finalM !== null) {
      lines.push(`ㅇ '27년 ${fmtEokNum(finalM)}억`);
    } else if (b26 !== null) {
      lines.push(`ㅇ '26년 ${fmtEokNum(b26)}억`);
    }

    const subs = topSubItems(det, lite);
    let subLines = [];
    if (subs.length) {
      subs.forEach(it => subLines.push(`  - ${it.name} ${fmtEokNum(it.v)}억`));
    } else if (Array.isArray(proj.sub_items) && proj.sub_items.length) {
      proj.sub_items.slice(0, 3).forEach(s => subLines.push(`  - ${String(s).replace(/^[▪·\-\s]+/, '').trim()}`));
    }
    if (subLines.length) {
      lines.push('');
      lines.push(' <주요내역>');
      subLines.forEach(s => lines.push(s));
    }

    const rateRaw = (lite.exec_rate !== undefined && lite.exec_rate !== null) ? lite.exec_rate : proj.exec_rate_26;
    if (rateRaw !== undefined && rateRaw !== null && !isNaN(Number(rateRaw))) {
      const lbl = lite.exec_label ? ("'" + lite.exec_label) : "'26.11월";
      let rateLine = ` * (참고) ${lbl} 집행률 ${Number(rateRaw).toFixed(1)}%`;
      const rr = lite.exec_real_rate;
      if (rr !== null && rr !== undefined && !isNaN(Number(rr))) {
        rateLine += ` (실집행 ${Number(rr).toFixed(1)}%)`;
      }
      lines.push('');
      lines.push(rateLine);
    }

    return lines.join('\n');
  }

  // 클립보드 복사가 막힌 환경(Android WebView 등)에서는 선택할 수 있는 텍스트 창을 띄운다
  function rawCloseCopyFallback() { els.copyFallbackBackdrop.classList.remove('open'); }
  function closeCopyFallback() { requestCloseOverlay('copyfallback', rawCloseCopyFallback); }
  function showCopyFallback(text) {
    els.copyFallbackText.value = text;
    if (els.copyFallbackLead) {
      const first = String(text || '').split('\n')[0].trim();
      els.copyFallbackLead.textContent = first;
      els.copyFallbackLead.hidden = !first;
    }
    els.copyFallbackBackdrop.classList.add('open');
    pushOverlay('copyfallback');
    setTimeout(() => {
      try { els.copyFallbackText.focus(); els.copyFallbackText.select(); } catch (e) {}
    }, 60);
  }
  els.closeCopyFallbackBtn.addEventListener('click', closeCopyFallback);
  els.copyFallbackBackdrop.addEventListener('click', e => {
    if (e.target === els.copyFallbackBackdrop) closeCopyFallback();
  });
  els.copyFallbackRetryBtn.addEventListener('click', () => {
    Promise.resolve(copyText(els.copyFallbackText.value)).then(ok => {
      if (ok) { showToast('복사했습니다.'); closeCopyFallback(); }
      else showToast('복사가 막혀 있어요. 길게 눌러 직접 복사해 주세요.');
    });
  });

  if (els.copySummaryBtn) {
    els.copySummaryBtn.addEventListener('click', () => {
      const text = buildSummaryText();
      if (!text) return;
      Promise.resolve(copyText(text)).then(ok => {
        if (ok) showToast('요약을 복사했습니다. 카톡에 붙여넣으세요.');
        else showCopyFallback(text);
      });
    });
  }

  // ---------------------------------------------------------------- 추가참고 통합 메뉴
  // 앞으로 참고 자료가 늘면 EXTRA_REFS 에 항목 하나만 추가하면 된다(제목·요약·열 모달·스택 이름).
  const EXTRA_REF_OPENERS = {
    supp26: () => openSupp26Modal(),
    congress: () => openCongressModal(),
    futurefund: () => openFutureFundModal(),
    nationaljobs: () => openNationalJobsModal(),
    transfer: () => openTransferModal(),
    kukchwi: () => openKukchwiModal(),
    fundbalance: () => openFundBalanceModal(),
  };
  const EXTRA_REFS = ((window.BudgetFunds && window.BudgetFunds.EXTRA_REFS) || []).map(r => Object.assign({}, r, { open: EXTRA_REF_OPENERS[r.id] || (() => {}) }));

  function renderExtraRefMenu() {
    if (els.openExtraRefBtn) {
      els.openExtraRefBtn.textContent = `👀 추가참고 ${EXTRA_REFS.length} ›`;
      els.openExtraRefBtn.setAttribute('aria-label', `추가참고 자료 ${EXTRA_REFS.length}개 보기`);
    }
    if (els.extraRefSub) els.extraRefSub.textContent = `참고 자료 ${EXTRA_REFS.length}개 · 골라서 보기`;
    if (els.extraRefList) {
      els.extraRefList.innerHTML = EXTRA_REFS.map(r => `
        <button type="button" class="xr-row" data-ref="${escapeHtml(r.id)}">
          <span class="xr-row-main">
            <span class="xr-row-title">${escapeHtml(r.title)}</span>
            <span class="xr-row-sub">${escapeHtml(r.sub)}</span>
          </span>
          <span class="xr-row-go" aria-hidden="true">›</span>
        </button>`).join('');
    }
  }

  function rawCloseExtraRef() { if (els.extraRefBackdrop) els.extraRefBackdrop.classList.remove('open'); }
  function closeExtraRef() { requestCloseOverlay('extraref', rawCloseExtraRef); }
  function openExtraRefModal() {
    renderExtraRefMenu();
    if (els.extraRefBackdrop) els.extraRefBackdrop.classList.add('open');
    pushOverlay('extraref');
  }
  if (els.openExtraRefBtn) els.openExtraRefBtn.addEventListener('click', openExtraRefModal);
  if (els.closeExtraRefBtn) els.closeExtraRefBtn.addEventListener('click', closeExtraRef);
  if (els.extraRefBackdrop) els.extraRefBackdrop.addEventListener('click', e => {
    if (e.target === els.extraRefBackdrop) closeExtraRef();
  });
  if (els.extraRefList) els.extraRefList.addEventListener('click', e => {
    const row = e.target.closest('.xr-row[data-ref]');
    if (!row) return;
    const item = EXTRA_REFS.find(r => r.id === row.dataset.ref);
    if (!item) return;
    // 부모(추가참고 메뉴)는 아래에 그대로 두고 고른 참고자료 팝업을 위에 쌓는다.
    // → 뒤로가기 한 번에 참고자료가 닫히고 추가참고 메뉴로 돌아온다.
    item.open();
  });

  // ---------------------------------------------------------------- 국회 심의 증감 내역 (증액·감액 별도 건)
  const congressModal = {
    backdrop: els.congressBackdrop,
    closeBtn: els.closeCongressBtn,
    sub: els.congressModalSub,
    list: els.congressList,
  };
  let congressLoaded = false;
  function rawCloseCongress() { congressModal.backdrop.classList.remove('open'); }
  function closeCongress() { requestCloseOverlay('congress', rawCloseCongress); }
  congressModal.closeBtn.addEventListener('click', closeCongress);
  congressModal.backdrop.addEventListener('click', e => {
    if (e.target === congressModal.backdrop) closeCongress();
  });

  function congressRowHtml(it) {
    const v = Number(it.diff_eok) || 0;
    const cls = v > 0 ? 'up' : 'down';
    const amt = `${v > 0 ? '+' : '△'}${fmtEokNum(Math.abs(v) * 100)}억`;
    const isMatched = !!it.pname;
    const pname = isMatched ? it.pname : it.name;
    const tags = [];
    if (isMatched) {
      tags.push(`<span class="cg-tag">${escapeHtml(it.dept || '')}${it.account ? ' · ' + escapeHtml(it.account) : ''}</span>`);
      if (it.name && cleanName(it.name) !== cleanName(it.pname)) tags.push(`<span class="cg-tag">${escapeHtml(it.name)}</span>`);
    } else {
      tags.push(`<span class="cg-tag ext">세부설명자료 목차 외 신설</span>`);
    }
    if (it.tag) tags.push(`<span class="cg-tag">${escapeHtml(it.tag)}</span>`);
    const codeHtml = isMatched ? `<span class="cg-code">[${escapeHtml(it.code)}]</span>` : '';
    const note = it.note ? `<div class="cg-row-note">${escapeHtml(it.note)}${it.source ? ` <span style="white-space:nowrap">(${escapeHtml(it.source)})</span>` : ''}</div>` : '';
    const attr = isMatched
      ? `data-code="${escapeHtml(it.code)}" data-name="${escapeHtml(it.pname)}" data-pdf="${escapeHtml(it.pdf_file || '')}"`
      : '';
    return `<button type="button" class="cg-row${isMatched ? '' : ' static'}" ${attr}>
      <div class="cg-row-main">
        <div class="cg-row-name">${codeHtml}${escapeHtml(pname)}</div>
        ${note}
        <div class="cg-row-tags">${tags.join('')}</div>
      </div>
      <div class="cg-amt ${cls}">${amt}</div>
    </button>`;
  }

  function renderCongressModal(json) {
    const entries = (json.entries || []).map(e => Object.assign({}, e));
    const unmatched = (json.unmatched || []).map(e => Object.assign({}, e));
    const all = entries.concat(unmatched);
    const isTr = e => String(e.tag || '').includes('전남광주');
    const inc = all.filter(e => Number(e.diff_eok) > 0 && !isTr(e));
    const dec = all.filter(e => Number(e.diff_eok) < 0 && !isTr(e));
    const trInc = all.filter(e => Number(e.diff_eok) > 0 && isTr(e));
    const trDec = all.filter(e => Number(e.diff_eok) < 0 && isTr(e));
    inc.sort((a, b) => Number(b.diff_eok) - Number(a.diff_eok));
    dec.sort((a, b) => Number(a.diff_eok) - Number(b.diff_eok));
    trInc.sort((a, b) => Number(b.diff_eok) - Number(a.diff_eok));
    trDec.sort((a, b) => Number(a.diff_eok) - Number(b.diff_eok));
    const sumOf = list => list.reduce((s, e) => s + Number(e.diff_eok || 0), 0);
    const incSum = sumOf(inc), decSum = sumOf(dec), trIncSum = sumOf(trInc), trDecSum = sumOf(trDec);
    const trCodes = new Set(trDec.map(e => e.code || e.name || ''));
    if (congressModal.sub) {
      congressModal.sub.textContent = `증액 ${inc.length}건 +${fmtEokNum(incSum * 100)}억 · 감액 ${dec.length}건 △${fmtEokNum(Math.abs(decSum) * 100)}억 · 전남광주 이관 ${trCodes.size}개 사업 별도 (국회 심의결과 원본)`;
    }
    let html = `
      <div class="cg-group">
        <div class="cg-group-title"><span>증액 ${inc.length}건</span><span class="cg-sum up">+${fmtEokNum(incSum * 100)}억</span></div>
        ${inc.map(congressRowHtml).join('')}
      </div>
      <div class="cg-group">
        <div class="cg-group-title"><span>감액 ${dec.length}건</span><span class="cg-sum down">△${fmtEokNum(Math.abs(decSum) * 100)}억</span></div>
        ${dec.map(congressRowHtml).join('')}
      </div>`;
    if (trDec.length || trInc.length) {
      html += `
      <div class="cg-group">
        <div class="cg-group-title"><span>전남광주통합특별시 이관 ${trCodes.size}개 사업 · 별도</span><span class="cg-sum down">△${fmtEokNum(Math.abs(trDecSum) * 100)}억</span></div>
        ${trInc.map(congressRowHtml).join('')}
        ${trDec.map(congressRowHtml).join('')}
      </div>`;
    }
    html += `
      <div class="cg-foot">
        ※ 증액·감액은 전남광주통합특별시 이관을 제외한 일반 국회 심의 증감입니다(국회확정 예산 세부사업별 '27년 국회증감 기준). 합계 증액 +${fmtEokNum(incSum * 100)}억 · 감액 △${fmtEokNum(Math.abs(decSum) * 100)}억.<br>
        ※ 전남광주통합특별시 이관 감액 ${trCodes.size}개 사업 △${fmtEokNum(Math.abs(trDecSum) * 100)}억(원문 표 0.1억 단위 반올림)과 이관 사무 신설 +${fmtEokPlain(trIncSum)}억(4433-340)은 일반 국회 증감과 별도 항목입니다.<br>
        ※ 국민일자리역량강화 플랫폼(+98억, 1075-304)과 경제사회노동위원회 세종시 이전 지원(+12.35억, 7040-308)은 국회 신설 세부사업입니다.
      </div>`;
    congressModal.list.innerHTML = html;
  }

  async function openCongressModal(opts) {
    congressModal.backdrop.classList.add('open');
    if (!(opts && opts.noHistory)) pushOverlay('congress');
    if (!congressLoaded) congressModal.list.innerHTML = '<div class="ov-note">불러오는 중...</div>';
    try {
      const res = await fetch('api/congress');
      if (!res.ok) throw new Error('load_failed');
      const json = await res.json();
      renderCongressModal(json);
      congressLoaded = true;
    } catch (e) {
      if (!congressLoaded) congressModal.list.innerHTML = '<div class="none-box">국회 증감 내역을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</div>';
    }
  }

  congressModal.list.addEventListener('click', e => {
    const row = e.target.closest('.cg-row[data-code]');
    if (!row) return;
    const code = row.dataset.code, name = row.dataset.name, pdf = row.dataset.pdf || '';
    // 국회 증감 목록은 아래에 그대로 두고 사업 상세를 위에 쌓는다.
    openProject(code, name, pdf);
  });

  // ---------------------------------------------------------------- 전남광주통합특별시 이관 사업 총괄표
  function rawCloseTransfer() { els.transferBackdrop.classList.remove('open'); }
  function closeTransfer() { requestCloseOverlay('transfer', rawCloseTransfer); }
  els.closeTransferBtn.addEventListener('click', closeTransfer);
  els.transferBackdrop.addEventListener('click', e => {
    if (e.target === els.transferBackdrop) closeTransfer();
  });

  function renderTransferModal() {
    const tr = stateData.transfers;
    if (!tr || !Array.isArray(tr.items)) {
      els.transferBody.innerHTML = '<div class="none-box">전남광주 이관 사업 자료가 없습니다.</div>';
      return;
    }
    if (tr.title) document.getElementById('transferModalTitle').textContent = tr.title;
    if (tr.subtitle && els.transferModalSub) els.transferModalSub.textContent = tr.subtitle;
    const items = tr.items || [];
    const outSum = items.reduce((s, it) => s + (Number(it.eok) || 0), 0);
    const nos = [];
    items.forEach(it => { if (nos.indexOf(it.no) < 0) nos.push(it.no); });
    const np = tr.new_project || null;
    let html = `
      <div class="tr-summary">
        <div class="tr-sum-box"><div class="tr-sum-label">이관 사업</div><div class="tr-sum-val">${nos.length}개</div></div>
        <div class="tr-sum-box"><div class="tr-sum-label">'27년 이관액</div><div class="tr-sum-val">△${fmtEokNum(Math.abs(outSum) * 100)}억원</div></div>
      </div>
      <div class="tr-list">` + (function () {
      let lastNo = null;
      return items.map(it => {
        const eok = Number(it.eok) || 0;
        const amtCls = eok < 0 ? 'out' : 'in';
        const amt = `${eok < 0 ? '△' : '+'}${fmtEokPlain(eok)}억`;
        const codeBtn = it.code
          ? `<button type="button" class="tr-code" data-code="${escapeHtml(it.code)}" data-pdf="${escapeHtml(it.pdf_file || '')}">[${escapeHtml(it.code)}]</button>`
          : `<span class="tr-code" style="cursor:default;color:var(--quiet)">목차 외</span>`;
        const showNo = it.no !== lastNo ? it.no : '';
        lastNo = it.no;
        return `<div class="tr-row">
          <div class="tr-row-main">
            <div class="tr-name"><span class="tr-no">${escapeHtml(showNo || '')}</span>${escapeHtml(it.name || '')}</div>
            ${it.sub ? `<div class="tr-sub">${escapeHtml(it.sub)}</div>` : ''}
          </div>
          <div class="tr-right">
            <div class="tr-amt ${amtCls}">${amt}</div>
            ${codeBtn}
          </div>
        </div>`;
      }).join('');
    })() + `</div>`;
    if (np) {
      html += `
      <div class="tr-list"><div class="tr-row main">
        <div class="tr-row-main">
          <div class="tr-name"><span class="tr-no">신설</span>${escapeHtml(np.name)}</div>
          <div class="tr-sub">${escapeHtml(np.note || '')}</div>
        </div>
        <div class="tr-right">
          <div class="tr-amt in">+${fmtEokPlain(Number(np.diff_eok))}억</div>
          ${np.code ? `<button type="button" class="tr-code" data-code="${escapeHtml(np.code)}" data-pdf="">[${escapeHtml(np.code)}] 상세</button>` : ''}
          <button type="button" class="tr-code" id="transferOpenSummaryBtn">주요내용 8쪽 원문</button>
        </div>
      </div></div>`;
    }
    html += `<div class="tr-foot">${escapeHtml(tr.note || '')}` +
      (np ? `<br>이관 ${nos.length}개 사업 합계 △${fmtEokPlain(Math.abs(outSum))}억 + 신설 이관 사무지원 +${fmtEokPlain(Number(np.diff_eok))}억 → 차이 ${fmtEokPlain(Math.round((outSum + Number(np.diff_eok)) * 100) / 100)}억은 원문 표 0.1억 단위 반올림(신설 4433-340 국회확정액 기준).` : '') +
      `<br>출처: ${escapeHtml(tr.source || '')}</div>`;
    els.transferBody.innerHTML = html;
  }

  function openTransferModal(opts) {
    renderTransferModal();
    els.transferBackdrop.classList.add('open');
    if (!(opts && opts.noHistory)) pushOverlay('transfer');
  }
  els.transferBody.addEventListener('click', e => {
    if (e.target.closest('#transferOpenSummaryBtn')) {
      openSummaryPageZoom(8, '주요내용 8/8쪽 · 전남광주 이관');
      return;
    }
    const btn = e.target.closest('.tr-code[data-code]');
    if (!btn) return;
    const code = btn.dataset.code, pdf = btn.dataset.pdf || '';
    const lite = findLiteProject(code, '', pdf);
    if (!lite) return;
    // 이관 총괄표는 아래에 그대로 두고 사업 상세를 위에 쌓는다.
    openProject(lite.code, lite.name, lite.pdf_file || '');
  });

  // ---------------------------------------------------------------- 국민일자리 프로젝트 총괄표
  function rawCloseNationalJobs() { els.nationalJobsBackdrop.classList.remove('open'); }
  function closeNationalJobs() { requestCloseOverlay('nationaljobs', rawCloseNationalJobs); }
  els.closeNationalJobsBtn.addEventListener('click', closeNationalJobs);
  els.nationalJobsBackdrop.addEventListener('click', e => {
    if (e.target === els.nationalJobsBackdrop) closeNationalJobs();
  });

  let nationalJobsData = null;
  let nationalJobsLoaded = false;

  function njSigned(v, unit) {
    if (v === null || v === undefined || isNaN(v)) return '-';
    const n = Number(v);
    if (n === 0) return `0${unit}`;
    return (n > 0 ? '+' : '△') + Math.abs(n).toLocaleString('ko-KR') + unit;
  }
  function njAmt(v, unit) {
    if (v === null || v === undefined || isNaN(v)) return '-';
    return Number(v).toLocaleString('ko-KR') + unit;
  }
  function njCls(v) {
    if (v === null || v === undefined || isNaN(v) || Number(v) === 0) return 'flat';
    return Number(v) > 0 ? 'up' : 'down';
  }

  function njRowHtml(it) {
    const chip = it.code
      ? `<button type="button" class="nj-code" data-code="${escapeHtml(it.code)}" data-name="${escapeHtml(it.project || '')}" data-pdf="${escapeHtml(it.pdf_file || '')}" title="${escapeHtml(it.match_note || '')}"><span class="nj-code-code">[${escapeHtml(it.code)}]</span> ${escapeHtml(it.project || '')} ›</button>`
      : `<span class="nj-code static">목차 외 신설</span>`;
    const cong = it.congress
      ? `<div class="nj-tags"><span class="nj-tag">국회 증액 · ${escapeHtml(it.congress)}</span></div>`
      : '';
    const bVal = (it.b26 == null && it.b27 == null)
      ? '-'
      : `${njAmt(it.b26, '억')} → <b>${njAmt(it.b27, '억')}</b>`;
    const pVal = (it.p26 == null && it.p27 == null)
      ? '-'
      : `${njAmt(it.p26, '명')} → <b>${njAmt(it.p27, '명')}</b>`;
    const bDiff = it.diff_b == null ? '' : `<div class="nj-metric-diff"><span class="nj-diff ${njCls(it.diff_b)}">${njSigned(it.diff_b, '억')}</span></div>`;
    const pDiff = it.diff_p == null ? '' : `<div class="nj-metric-diff"><span class="nj-diff ${njCls(it.diff_p)}">${njSigned(it.diff_p, '명')}</span></div>`;
    return `<div class="nj-row">
      <div class="nj-row-head"><span class="nj-no">${escapeHtml(it.no)}</span><span class="nj-name">${escapeHtml(it.name || '')}</span></div>
      ${cong}
      <div class="nj-metrics">
        <div class="nj-metric">
          <div class="nj-metric-label">예산 ('26 → '27)</div>
          <div class="nj-metric-val">${bVal}</div>
          ${bDiff}
        </div>
        <div class="nj-metric">
          <div class="nj-metric-label">인원 ('26 → '27)</div>
          <div class="nj-metric-val">${pVal}</div>
          ${pDiff}
        </div>
      </div>
      <div class="nj-row-foot">${chip}</div>
    </div>`;
  }

  function renderNationalJobs(nj) {
    if (!nj || !Array.isArray(nj.items)) {
      els.nationalJobsBody.innerHTML = '<div class="none-box">국민일자리 프로젝트 자료가 없습니다.</div>';
      return;
    }
    const titleEl = document.getElementById('nationalJobsTitle');
    if (titleEl) titleEl.textContent = nj.short_title || nj.title || '국민일자리 프로젝트 총괄표';
    if (nj.subtitle && els.nationalJobsSub) els.nationalJobsSub.textContent = nj.subtitle;
    const s = nj.summary || {};
    const items = nj.items || [];
    const cnt = s.count != null ? Number(s.count) : items.length;
    const b27Label = s.b27_label || njAmt(s.b27, '억원');
    let html = `
      <div class="nj-summary">
        <div class="nj-sum-lead">'27년 본예산 ${cnt}개 사업</div>
        <div class="nj-sum-big">${escapeHtml(b27Label)}</div>
        <div class="nj-sum-rows">
          <div class="nj-sum-row"><span class="nj-sum-k">예산</span><span class="nj-sum-v">'26년 ${escapeHtml(s.b26_label || njAmt(s.b26, '억원'))} → <span class="up">${escapeHtml(s.diff_b_label || njSigned(s.diff_b, '억원'))}</span></span></div>
          <div class="nj-sum-row"><span class="nj-sum-k">인원</span><span class="nj-sum-v">${njAmt(s.p26, '명')} → ${njAmt(s.p27, '명')} <span class="up">(${njSigned(s.diff_p, '명')})</span></span></div>
        </div>
      </div>
      <div class="nj-list">${items.map(njRowHtml).join('')}</div>`;
    html += `<div class="nj-foot">` +
      (nj.note ? `※ ${escapeHtml(nj.note)}<br>` : '') +
      (nj.source ? `출처: ${escapeHtml(nj.source)}` : '') + `</div>`;
    els.nationalJobsBody.innerHTML = html;
  }

  function openNationalJobsModal(opts) {
    els.nationalJobsBackdrop.classList.add('open');
    if (!(opts && opts.noHistory)) pushOverlay('nationaljobs');
    if (nationalJobsLoaded) {
      renderNationalJobs(nationalJobsData);
      return;
    }
    els.nationalJobsBody.innerHTML = '<div class="ov-note">불러오는 중...</div>';
    fetch('api/national-jobs')
      .then(res => { if (!res.ok) throw new Error('load_failed'); return res.json(); })
      .then(json => {
        nationalJobsData = json;
        nationalJobsLoaded = true;
        renderNationalJobs(json);
      })
      .catch(() => {
        if (!nationalJobsLoaded) els.nationalJobsBody.innerHTML = '<div class="none-box">국민일자리 프로젝트 자료를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</div>';
      });
  }

  els.nationalJobsBody.addEventListener('click', e => {
    const btn = e.target.closest('.nj-code[data-code]');
    if (!btn) return;
    const code = btn.dataset.code, name = btn.dataset.name || '', pdf = btn.dataset.pdf || '';
    // 국민일자리 총괄표는 아래에 그대로 두고 사업 상세를 위에 쌓는다.
    openProject(code, name, pdf);
  });

  // ---------------------------------------------------------------- 미래대응기금 총괄표
  function futureFundItems() {
    return (stateData.projects || []).filter(p => String(p.account || '').includes('미래대응기금'));
  }
  function ffEokNum(eok) {
    // 억원 값 → 천단위 · 소수 1자리까지
    const n = Math.abs(Math.round((Number(eok) || 0) * 100) / 100);
    return n.toLocaleString('ko-KR', { maximumFractionDigits: 1 });
  }
  function ffJoEokWon(m) {
    // 백만원 → '1조 1,409.0억원' (조 단위는 억 이하 한 자리를 고정 표시)
    const n = Math.abs(Number(m) || 0);
    if (n >= 1000000) {
      const eok = n / 100;
      let jo = Math.floor(eok / 10000 + 1e-9);
      let rem = Math.round((eok - jo * 10000) * 10) / 10;
      if (rem >= 10000) { jo += 1; rem = 0; }
      return `${jo.toLocaleString('ko-KR')}조 ${rem.toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}억원`;
    }
    return fmtM(n);
  }
  function rawCloseFutureFund() { els.futureFundBackdrop.classList.remove('open'); }
  function closeFutureFund() { requestCloseOverlay('futurefund', rawCloseFutureFund); }
  els.closeFutureFundBtn.addEventListener('click', closeFutureFund);
  els.futureFundBackdrop.addEventListener('click', e => {
    if (e.target === els.futureFundBackdrop) closeFutureFund();
  });

  function ffRowHtml(p) {
    const fin = finMOf(p);
    const dd = rowDiffInfo(p, fin);
    const diffText = String(dd.text).replace(/억원/g, '억');
    const pills = [];
    if (b26Of(p) === 0 && fin > 0) pills.push('<span class="ff-pill is-new">신설</span>');
    if ((p.cx || []).length) {
      const cxNet = congNetEokOf(p);
      if (cxNet === 0) pills.push('<span class="ff-pill">국회 변동 없음</span>');
      else pills.push(`<span class="ff-pill ${cxNet > 0 ? 'up' : 'down'}">국회 ${cxNet > 0 ? '+' : '△'}${congNetText(cxNet)}억</span>`);
    }
    if (p.is_excel_added) pills.push('<span class="ff-pill">엑셀 돈표 보완</span>');
    return `<button type="button" class="ff-row" data-code="${escapeHtml(p.code)}" data-name="${escapeHtml(p.name)}" data-pdf="${escapeHtml(p.pdf_file || '')}" aria-label="${escapeHtml(p.name)} 상세 보기">
      <div class="ff-row-top">
        <div class="ff-row-main">
          <div class="ff-name"><span class="ff-code">[${escapeHtml(p.code)}]</span> ${escapeHtml(p.name)}</div>
          <div class="ff-dept">${escapeHtml(p.dept || '')}${p.account ? ' · ' + escapeHtml(p.account) : ''}</div>
        </div>
        <div class="ff-right">
          <div class="ff-amt">${fmtM(fin)}</div>
          <div class="ff-diff ${dd.cls}">${escapeHtml(diffText)}</div>
        </div>
      </div>
      ${pills.length ? `<div class="ff-tags">${pills.join('')}</div>` : ''}
    </button>`;
  }

  function renderFutureFund() {
    const items = futureFundItems();
    if (els.futureFundTitle) els.futureFundTitle.textContent = `미래대응기금 ${items.length}개 사업`;
    if (!items.length) {
      if (els.futureFundSub) els.futureFundSub.textContent = '';
      els.futureFundBody.innerHTML = '<div class="none-box">미래대응기금 사업 자료가 없습니다.</div>';
      return;
    }
    const sorted = items.slice().sort((a, b) => finMOf(b) - finMOf(a));
    const tot26 = Math.round(items.reduce((s, p) => s + b26Of(p), 0) * 100) / 100;
    const totGov = Math.round(items.reduce((s, p) => s + (Number(p.b27) || 0), 0) * 100) / 100;
    const totFin = Math.round(items.reduce((s, p) => s + finMOf(p), 0) * 100) / 100;
    const totDiff = Math.round((totFin - tot26) * 100) / 100;
    const totPct = tot26 > 0 ? (totDiff / tot26 * 100) : null;
    const congEok = Math.round(items.reduce((s, p) => s + cxSumOf(p), 0) * 100) / 100;
    const trimWon = s => String(s).replace(/원$/, '');
    const signStr = (v, absStr) => (v > 0 ? '+' : (v < 0 ? '△' : '')) + absStr;
    const diffAmtWon = signStr(totDiff, ffJoEokWon(totDiff));
    const diffAmt = trimWon(diffAmtWon);
    const pctBody = totPct === null ? '' : `${totPct > 0 ? '+' : (totPct < 0 ? '△' : '')}${Math.abs(totPct).toFixed(1)}%`;
    const congAmt = signStr(congEok, ffEokNum(congEok) + '억');
    const diffCls = totDiff > 0 ? 'up' : (totDiff < 0 ? 'down' : '');
    const congCls = congEok > 0 ? 'diff-up' : (congEok < 0 ? 'diff-down' : '');
    if (els.futureFundSub) {
      els.futureFundSub.innerHTML = `'27 최종 ${ffJoEokWon(totFin)} ('26比 ${diffAmt}${pctBody ? ', ' + pctBody : ''} · 정부안 ${trimWon(ffJoEokWon(totGov))} → 국회 ${congAmt})`;
    }
    let html = `
      <div class="ff-summary">
        <div class="ff-sum"><div class="ff-sum-label">'26 본예산</div><div class="ff-sum-val">${ffJoEokWon(tot26)}</div></div>
        <div class="ff-sum"><div class="ff-sum-label">'27 정부안</div><div class="ff-sum-val">${ffJoEokWon(totGov)}</div></div>
        <div class="ff-sum is-final"><div class="ff-sum-label">'27 최종</div><div class="ff-sum-val">${ffJoEokWon(totFin)}</div></div>
        <div class="ff-sum"><div class="ff-sum-label">'26比 증감</div><div class="ff-sum-val ${diffCls}">${diffAmtWon}</div>${pctBody ? `<div class="ff-sum-sub ${diffCls}">(${pctBody})</div>` : ''}</div>
      </div>
      <div class="ff-cong-line">국회 심의 증감(정부안 → '27 최종) <b class="${congCls}">${congAmt}</b></div>
      <div class="ff-list">${sorted.map(ffRowHtml).join('')}</div>
      <div class="ff-foot">
        <button type="button" class="ff-filter-btn" id="ffFilterBtn">'미래대응기금' 회계 필터로 목록 보기 ›</button>
        <div class="ff-note">※ '27 최종은 국회 확정액, '26比 증감은 '27 최종 − '26 본예산 기준입니다. 국회 증감은 정부안 → 국회 확정 차이입니다.</div>
      </div>`;
    els.futureFundBody.innerHTML = html;
  }

  function openFutureFundModal(opts) {
    renderFutureFund();
    els.futureFundBackdrop.classList.add('open');
    if (!(opts && opts.noHistory)) pushOverlay('futurefund');
  }
  els.futureFundBody.addEventListener('click', e => {
    if (e.target.closest('#ffFilterBtn')) {
      const items = futureFundItems();
      const acc = items.length ? String(items[0].account || '').trim() : '';
      closeFutureFund();
      if (acc && els.accountSelect) {
        activeAccount = acc;
        els.accountSelect.value = acc;
        renderDeptOptions();
        renderList();
        updateResetButton();
        if (window.scrollTo) { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_) {} }
        showToast(`'${acc}' 회계로 목록을 걸렀습니다.`);
      }
      return;
    }
    const row = e.target.closest('.ff-row[data-code]');
    if (!row) return;
    const code = row.dataset.code, name = row.dataset.name || '', pdf = row.dataset.pdf || '';
    // 미래대응기금 총괄표는 아래에 그대로 두고 사업 상세를 위에 쌓는다.
    openProject(code, name, pdf);
  });

  // ---------------------------------------------------------------- '26년 1회 추경 총괄표
  function supp26Data() {
    const d = stateData.supp26;
    return (d && Array.isArray(d.groups)) ? d : null;
  }
  function s26Items(d) {
    const out = [];
    ((d && d.groups) || []).forEach(g => (g.items || []).forEach(it => out.push(it)));
    return out;
  }
  function s26Num(n) {
    return (Number(n) || 0).toLocaleString('ko-KR');
  }
  function s26After(it) {
    return (Number(it.b26) || 0) + (Number(it.inc) || 0);
  }
  function rawCloseSupp26() { els.supp26Backdrop.classList.remove('open'); }
  function closeSupp26() { requestCloseOverlay('supp26', rawCloseSupp26); }
  if (els.closeSupp26Btn) els.closeSupp26Btn.addEventListener('click', closeSupp26);
  if (els.supp26Backdrop) els.supp26Backdrop.addEventListener('click', e => {
    if (e.target === els.supp26Backdrop) closeSupp26();
  });

  const s26OpenSet = new Set();

  function s26ContactLine(c) {
    const role = c.role ? `${escapeHtml(c.role)} · ` : '';
    return `<div class="s26-contact">${role}${escapeHtml(c.dept || '')}${c.phone ? ` (${escapeHtml(c.phone)})` : ''}</div>`;
  }

  function s26CardHtml(it) {
    const after = s26After(it);
    const open = s26OpenSet.has(it.no);
    const contacts = (it.contacts || []).map(s26ContactLine).join('');
    const support = (it.support || []).map(x => `<li>${escapeHtml(x)}</li>`).join('');
    const basis = (it.basis || []).map(x => `<li>${escapeHtml(x)}</li>`).join('');
    const warn = it.note ? `<div class="s26-warn">※ ${escapeHtml(it.note)}</div>` : '';
    const link = it.code
      ? `<button type="button" class="s26-link" data-code="${escapeHtml(it.code)}">우리 앱 2027년 사업 상세 보기 · [${escapeHtml(it.code)}] ›</button>`
      : '';
    return `<div class="s26-card${open ? ' open' : ''}" data-idx="${it.no}">
      <button type="button" class="s26-head" data-idx="${it.no}" aria-expanded="${open ? 'true' : 'false'}" aria-controls="s26-d-${it.no}">
        <div class="s26-head-top">
          <span class="s26-no">${it.no}</span>
          <span class="s26-name">${escapeHtml(it.name)}</span>
          <svg class="glyph s26-chev" aria-hidden="true"><use href="#glyph-chevron-down"></use></svg>
        </div>
        <div class="s26-meta">
          ${it.account ? `<div class="s26-tag-row"><span class="s26-tag">${escapeHtml(it.account)}</span></div>` : ''}
          ${contacts}
        </div>
        <div class="s26-flow">
          <div class="s26-cell"><div class="s26-cell-label">'26 본예산</div><div class="s26-cell-val">${s26Num(it.b26)}억원</div></div>
          <div class="s26-cell is-inc"><div class="s26-cell-label">추경 순증</div><div class="s26-cell-val">+${s26Num(it.inc)}억원</div></div>
          <div class="s26-cell is-after"><div class="s26-cell-label">추경 후 총액</div><div class="s26-cell-val">${s26Num(after)}억원</div></div>
        </div>
        ${it.summary ? `<div class="s26-sumline">${escapeHtml(it.summary)}</div>` : ''}
      </button>
      <div class="s26-detail" id="s26-d-${it.no}"${open ? '' : ' hidden'}>
        <div class="s26-blk"><div class="s26-blk-title">지원 내용</div><ul class="s26-ul">${support}</ul></div>
        <div class="s26-blk"><div class="s26-blk-title">산출근거 · 인원·단가 변화</div><ul class="s26-ul">${basis}</ul></div>
        ${it.exec ? `<div class="s26-exec">▸ ${escapeHtml(it.exec)}</div>` : ''}
        ${warn}
        ${link}
      </div>
    </div>`;
  }

  function renderSupp26() {
    const d = supp26Data();
    if (!d) {
      els.supp26Body.innerHTML = '<div class="none-box">26년 추경 자료가 없습니다.</div>';
      return;
    }
    const groups = d.groups || [];
    const items = s26Items(d);
    const gsums = groups.map(g => (g.items || []).reduce((s, it) => s + (Number(it.inc) || 0), 0));
    const total = gsums.reduce((s, v) => s + v, 0);
    const b26Tot = items.reduce((s, it) => s + (Number(it.b26) || 0), 0);
    const afterTot = items.reduce((s, it) => s + s26After(it), 0);
    if (d.title && els.supp26Title) els.supp26Title.textContent = d.title;
    if (els.supp26Sub) {
      els.supp26Sub.textContent = `${d.date || ''} 기준 · 총 순증 +${s26Num(total)}억원 · ${groups.length}대 분야 ${items.length}개 사업`;
    }
    const sumExpr = gsums.map(v => s26Num(v)).join(' + ');
    let html = `
      <div class="s26-summary">
        <div class="s26-sum-lead">${escapeHtml(d.date || '')} 기준 · ${groups.length}대 분야 ${items.length}개 사업</div>
        <div class="s26-sum-big">총 순증 +${s26Num(total)}억원</div>
        <div class="s26-sum-rows">
          <div>'26 본예산 <b>${s26Num(b26Tot)}억원</b> → 추경 후 <b>${s26Num(afterTot)}억원</b></div>
          <div>분야별 ${sumExpr} = <b>${s26Num(total)}억원</b></div>
        </div>
      </div>
      <div class="s26-chips">${groups.map(g => {
        const gs = (g.items || []).reduce((s, it) => s + (Number(it.inc) || 0), 0);
        return `<button type="button" class="s26-chip" data-jump="s26-${escapeHtml(g.key || ('g' + g.no))}">
          <span class="s26-chip-no">${g.no}</span>
          <span class="s26-chip-name">${escapeHtml(g.name)}</span>
          <span class="s26-chip-amt">+${s26Num(gs)}억원</span>
          <span class="s26-chip-cnt">${(g.items || []).length}개 사업</span>
        </button>`;
      }).join('')}</div>`;
    html += groups.map(g => {
      const gs = (g.items || []).reduce((s, it) => s + (Number(it.inc) || 0), 0);
      return `<div class="s26-group" id="s26-${escapeHtml(g.key || ('g' + g.no))}">
        <div class="s26-group-head">
          <div class="s26-group-name">${g.no}. ${escapeHtml(g.name)}</div>
          <div class="s26-group-sum">+${s26Num(gs)}억원 <span>· ${(g.items || []).length}개 사업</span></div>
        </div>
        ${(g.items || []).map(s26CardHtml).join('')}
      </div>`;
    }).join('');
    html += `<div class="s26-foot">※ 카드를 누르면 사업별 지원 내용·산출근거가 펼쳐집니다. 금액은 26년 추경 총괄표(4.10.) 기준이며, 펼침 상세는 사업별 설명자료를 요약·보강한 것입니다.<br>출처: 26년 추경 총괄표 · 사업별 설명자료(총괄표 확정치와 다른 초안 수치는 카드에 표시)</div>`;
    els.supp26Body.innerHTML = html;
  }

  function openSupp26Modal(opts) {
    if (supp26Data()) renderSupp26();
    else els.supp26Body.innerHTML = '<div class="ov-note">불러오는 중...</div>';
    els.supp26Backdrop.classList.add('open');
    if (!(opts && opts.noHistory)) pushOverlay('supp26');
    if (!supp26Data()) loadExtrasAndRender();
  }
  els.supp26Body.addEventListener('click', e => {
    const link = e.target.closest('.s26-link[data-code]');
    if (link) {
      const code = link.dataset.code;
      const lp = allItems().find(p => p.code === code);
      if (lp) {
        // 26년 추경 총괄표는 아래에 그대로 두고 사업 상세를 위에 쌓는다.
        openProject(lp.code, lp.name, lp.pdf_file || '');
      }
      return;
    }
    const chip = e.target.closest('.s26-chip[data-jump]');
    if (chip) {
      const target = document.getElementById(chip.dataset.jump);
      if (target && target.scrollIntoView) { try { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {} }
      return;
    }
    const head = e.target.closest('.s26-head[data-idx]');
    if (!head) return;
    const card = head.closest('.s26-card');
    if (!card) return;
    const idx = Number(head.dataset.idx);
    const detail = card.querySelector('.s26-detail');
    const willOpen = !(detail && !detail.hidden);
    if (detail) detail.hidden = !willOpen;
    if (willOpen) s26OpenSet.add(idx); else s26OpenSet.delete(idx);
    head.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    card.classList.toggle('open', willOpen);
  });

  // ---------------------------------------------------------------- 국취·청년 첫취업 지원인원 비교표
  function rawCloseKukchwi() { if (els.kukchwiBackdrop) els.kukchwiBackdrop.classList.remove('open'); }
  function closeKukchwi() { requestCloseOverlay('kukchwi', rawCloseKukchwi); }
  if (els.closeKukchwiBtn) els.closeKukchwiBtn.addEventListener('click', closeKukchwi);
  if (els.kukchwiBackdrop) els.kukchwiBackdrop.addEventListener('click', e => {
    if (e.target === els.kukchwiBackdrop) closeKukchwi();
  });
  function openKukchwiModal(opts) {
    if (!els.kukchwiBackdrop) return;
    els.kukchwiBackdrop.classList.add('open');
    if (!(opts && opts.noHistory)) pushOverlay('kukchwi');
  }

  // ---------------------------------------------------------------- 기금별 재정수지 · 예수예탁 현황
  // 원문: attachments/2026-12-24/기금별재정수지+예수예탁현황★.hwpx (참고 / 참고 7)
  // - '27년은 국회확정 기준이므로 표 헤더는 '27년으로 통일 ('27안·'27계획 사용 안 함)
  // - 일반회계 → 산재 전입금 '27년 합계는 원문 786 오기를 363(산재보험 63 + 산재예방 300)으로 조용히 반영 (화면에 '보정' 표기·각주 없음 — 2026-12-25 최종 확인)
  const FUND_BALANCE = window.BudgetFunds.FUND_BALANCE;
  const FB_TRANSFER = window.BudgetFunds.FB_TRANSFER;
  const FB_LOANS = window.BudgetFunds.FB_LOANS;

  let fbTab = '1';
  let fbFundId = 'emp';
  let fbRendered = false;

  function fbTableHeadHtml(years, firstLabel, firstColspan, markCur) {
    const n = years.length;
    const colAttr = firstColspan > 1 ? ` colspan="${firstColspan}" class="fb-h-grp"` : '';
    const head = years.map((y, i) => `<th scope="col"${markCur !== false && i === n - 1 ? ' class="fb-cur"' : ''}>${escapeHtml(y)}</th>`).join('');
    return `<tr><th scope="col"${colAttr}>${escapeHtml(firstLabel)}</th>${head}</tr>`;
  }

  function renderFbSummary() {
    if (!els.fbSummary) return;
    const rows = FUND_BALANCE.summary.map(r => {
      const neg = r.balance.charAt(0) === '△';
      const bal = neg ? r.balance : '+' + r.balance;
      return `<tr><th scope="row">${escapeHtml(r.name)}</th><td>${escapeHtml(r.income)}</td><td>${escapeHtml(r.expense)}</td><td class="${neg ? 'fb-neg' : 'fb-pos'}">${escapeHtml(bal)}</td><td>${escapeHtml(r.reserve)}</td></tr>`;
    }).join('');
    els.fbSummary.innerHTML =
      `<div class="fb-tablewrap"><table class="fb-table fb-summary" aria-label="'27년 5대 기금 재정 현황 요약">` +
      `<thead>${fbTableHeadHtml(['수입', '지출', '재정수지', '적립금'], '기금', 1, false)}</thead>` +
      `<tbody>${rows}</tbody></table></div>` +
      `<p class="fb-foot" style="margin-top:6px;">* 산재·근로복지 수치는 내부수입·지출을 제외한 순수입/순지출 기준 · 단위: 억원</p>`;
  }

  function renderFbChips() {
    if (!els.fbChips) return;
    els.fbChips.innerHTML = FUND_BALANCE.funds.map(f =>
      `<button type="button" class="fb-chip" data-fund="${escapeHtml(f.id)}" aria-pressed="${f.id === fbFundId ? 'true' : 'false'}">${escapeHtml(f.chip)}</button>`
    ).join('');
  }

  function renderFbTrend() {
    if (!els.fbTrend) return;
    const fund = FUND_BALANCE.funds.find(f => f.id === fbFundId) || FUND_BALANCE.funds[0];
    const n = fund.years.length;
    const body = fund.rows.map(r => {
      const tds = r.vals.map((v, i) => {
        const cls = [];
        const isDash = v === '-';
        const isNeg = v.charAt(0) === '△';
        if (i === n - 1 && !isDash && !isNeg) cls.push('fb-cur');
        if (isDash) cls.push('fb-dash');
        if (isNeg) cls.push('fb-neg');
        else if (r.sign && !isDash) cls.push('fb-pos');
        return `<td${cls.length ? ` class="${cls.join(' ')}"` : ''}>${escapeHtml(v)}</td>`;
      }).join('');
      return `<tr><th scope="row">${escapeHtml(r.label)}</th>${tds}</tr>`;
    }).join('');
    const notes = fund.notes.map(line => `<p>${line}</p>`).join('');
    els.fbTrend.innerHTML =
      `<div class="fb-trendwrap">` +
      `<div class="fb-tablewrap"><table class="fb-table fb-trend${n > 5 ? ' fb-trend6' : ''}" aria-label="${escapeHtml(fund.name)} 연도별 추이">` +
      `<thead>${fbTableHeadHtml(fund.years, '구분', 1)}</thead><tbody>${body}</tbody></table></div>` +
      `<div class="fb-notes">${notes}</div></div>`;
  }

  function fbGroupedTableHtml(cfg, ariaLabel) {
    const years = cfg.years;
    const n = years.length;
    let body = '';
    cfg.groups.forEach(g => {
      g.items.forEach((it, idx) => {
        const rowCls = [];
        if (g.exc) rowCls.push('fb-exc');
        if (it.cls) rowCls.push(it.cls);
        if (idx === 0) rowCls.push('fb-newgrp');
        let cells = '';
        if (idx === 0) {
          cells += `<th scope="rowgroup" class="fb-grp${g.exc ? ' fb-grp-exc' : ''}" rowspan="${g.items.length}">${escapeHtml(g.name)}</th>`;
        }
        const sub = it.label.indexOf('└') === 0;
        cells += `<th scope="row" class="fb-item${sub ? ' fb-subitem' : ''}">${escapeHtml(it.label)}</th>`;
        it.vals.forEach((v, i) => {
          const cls = [];
          const isDash = v === '-';
          const isNeg = v.charAt(0) === '△';
          if (i === n - 1 && !isDash && !isNeg) cls.push('fb-cur');
          if (isDash) cls.push('fb-dash');
          if (isNeg) cls.push('fb-neg');
          if (it.lastCls && i === n - 1) cls.push(it.lastCls);
          cells += `<td${cls.length ? ` class="${cls.join(' ')}"` : ''}>${escapeHtml(v)}</td>`;
        });
        body += `<tr${rowCls.length ? ` class="${rowCls.join(' ')}"` : ''}>${cells}</tr>`;
      });
    });
    return `<div class="fb-tablewrap"><table class="fb-table fb-grouped" aria-label="${escapeHtml(ariaLabel)}">` +
      `<thead>${fbTableHeadHtml(years, '구분', 2)}</thead><tbody>${body}</tbody></table></div>`;
  }

  function syncFbStickyOffsets() {
    document.querySelectorAll('#fundBalanceOverlay .fb-grouped').forEach(tbl => {
      const c1 = tbl.querySelector('tbody th.fb-grp');
      if (!c1) return;
      const w = c1.getBoundingClientRect().width;
      if (w > 0) tbl.style.setProperty('--fb-c1', w.toFixed(2) + 'px');
    });
  }
  window.addEventListener('resize', syncFbStickyOffsets);

  function setFbTab(t) {
    fbTab = t === '2' ? '2' : '1';
    if (els.fbTab1) els.fbTab1.setAttribute('aria-selected', fbTab === '1' ? 'true' : 'false');
    if (els.fbTab2) els.fbTab2.setAttribute('aria-selected', fbTab === '2' ? 'true' : 'false');
    if (els.fbPanel1) els.fbPanel1.hidden = fbTab !== '1';
    if (els.fbPanel2) els.fbPanel2.hidden = fbTab !== '2';
    if (els.fundBalanceSub) els.fundBalanceSub.textContent = fbTab === '1' ? "'27 국회확정 기준 · 단위: 억원" : "'21~'27년 추이 · 단위: 억원";
    if (fbTab === '2') syncFbStickyOffsets();
  }

  function renderFundBalance() {
    renderFbSummary();
    renderFbChips();
    renderFbTrend();
    if (els.fbTransfer) els.fbTransfer.innerHTML = fbGroupedTableHtml(FB_TRANSFER, '일반회계 → 기금 전입금 현황');
    if (els.fbLoans) els.fbLoans.innerHTML = fbGroupedTableHtml(FB_LOANS, '기금 예수·예탁 현황');
    setFbTab(fbTab);
    syncFbStickyOffsets();
    fbRendered = true;
  }

  function rawCloseFundBalance() { if (els.fundBalanceBackdrop) els.fundBalanceBackdrop.classList.remove('open'); }
  function closeFundBalance() { requestCloseOverlay('fundbalance', rawCloseFundBalance); }
  if (els.closeFundBalanceBtn) els.closeFundBalanceBtn.addEventListener('click', closeFundBalance);
  if (els.fundBalanceBackdrop) els.fundBalanceBackdrop.addEventListener('click', e => {
    if (e.target === els.fundBalanceBackdrop) closeFundBalance();
  });
  document.addEventListener('keydown', e => {
    if ((e.key === 'Escape' || e.key === 'Esc') && els.fundBalanceBackdrop && els.fundBalanceBackdrop.classList.contains('open')) {
      closeFundBalance();
    }
  });
  if (els.fbTab1) els.fbTab1.addEventListener('click', () => setFbTab('1'));
  if (els.fbTab2) els.fbTab2.addEventListener('click', () => setFbTab('2'));
  if (els.fbChips) els.fbChips.addEventListener('click', e => {
    const chip = e.target.closest('.fb-chip[data-fund]');
    if (!chip) return;
    fbFundId = chip.dataset.fund;
    renderFbChips();
    renderFbTrend();
  });
  function openFundBalanceModal(opts) {
    if (!els.fundBalanceBackdrop) return;
    if (!fbRendered) renderFundBalance();
    els.fundBalanceBackdrop.classList.add('open');
    syncFbStickyOffsets();
    if (!(opts && opts.noHistory)) pushOverlay('fundbalance');
  }

  // ===================== 메모 첨부파일(IndexedDB) · 메모 백업/복원 =====================
  // - 각 사업의 개인 메모 영역에서 파일(형식 무제한·여러 개)을 붙이고 IndexedDB(memo-store.js)에 저장
  // - 파일을 첨부해 저장이 끝날 때마다 전체 메모+첨부파일 백업 ZIP 을 자동으로 내려받는다
  // - 메인/메모 탭의 [메모 백업]·[메모 복원] 버튼으로 언제든 수동 백업·복원(덮어쓰기/병합)
  const MEMO_BACKUP_STATUS_KEY = 'memo_backup_last';
  const memoUi = {
    attachBox: null, attachBtn: null, fileInput: null, attachList: null, attachCount: null,
    backupStatus: null, restoreInput: null,
    restoreBackdrop: null, restoreFile: null, restoreSummary: null, restoreDesc: null,
    restoreCancelBtn: null, restoreMergeBtn: null, restoreOverwriteBtn: null, restoreEmpty: false,
    pdfBackdrop: null, pdfTitle: null, pdfSub: null, pdfPages: null, pdfCloseBtn: null,
  };
  let memoAttachBusy = false;
  let memoBackupBusy = false;
  let memoRestoreBusy = false;
  let pendingMemoRestore = null;
  let memoAttachSeq = 0;
  let attZoomUrl = '';

  function releaseMemoZoomUrl() {
    if (attZoomUrl) {
      try { URL.revokeObjectURL(attZoomUrl); } catch (e) {}
      attZoomUrl = '';
    }
  }
  function memoFmtBytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + 'B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + 'KB';
    return (n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0) + 'MB';
  }
  function memoFmtDateTime(ts) {
    const d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    const p = v => (v < 10 ? '0' : '') + v;
    return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function memoFileIcon(att) {
    const t = String(att.type || '').toLowerCase();
    const n = String(att.name || '').toLowerCase();
    if (t.indexOf('image/') === 0 && !/heic|heif|tiff/.test(t)) return '🖼️';
    if (t === 'application/pdf' || n.endsWith('.pdf')) return '📕';
    if (/excel|spreadsheet/.test(t) || /\.(xlsx?|csv)$/.test(n)) return '📊';
    if (/\.(hwpx?|docx?|pptx?|txt)$/.test(n) || t.indexOf('text/') === 0) return '📝';
    return '📎';
  }
  function memoIsImage(att) {
    const t = String(att.type || '').toLowerCase();
    const n = String(att.name || '').toLowerCase();
    if (/heic|heif|tiff/.test(t) || /\.(heic|heif|tiff?)$/.test(n)) return false;
    if (t.indexOf('image/') === 0) return true;
    return /\.(png|jpe?g|gif|webp|bmp|svg)$/.test(n);
  }
  function memoIsPdf(att) {
    const t = String(att.type || '').toLowerCase();
    const n = String(att.name || '').toLowerCase();
    return t === 'application/pdf' || n.endsWith('.pdf');
  }
  function memoShareSupported(file) {
    try { return !!(navigator.share && navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) { return false; }
  }

  function buildMemoUi() {
    // 1) 메인 카드 유틸 바: 필터 칩 바로 아래
    if (els.filterChips && !document.getElementById('memoBackupBar')) {
      const bar = document.createElement('div');
      bar.className = 'memo-backup-bar';
      bar.id = 'memoBackupBar';
      bar.innerHTML =
        '<div class="memo-backup-row">' +
          '<button type="button" class="memo-util-btn" id="memoBackupBtn" data-memo-action="backup">💾 메모 백업</button>' +
          '<button type="button" class="memo-util-btn" id="memoRestoreBtn" data-memo-action="restore">📂 메모 복원</button>' +
        '</div>' +
        '<div class="memo-backup-hint">브라우저 사이트 데이터를 삭제하면 지워지므로, 가끔 백업 파일로 저장해 두세요.</div>' +
        '<div class="memo-backup-status" id="memoBackupStatus" aria-live="polite"></div>';
      els.filterChips.insertAdjacentElement('afterend', bar);
    }
    // 2) 메모 탭: 첨부파일 상자 + 미니 백업/복원 줄
    if (els.pdfActionRow && els.pdfActionRow.parentNode && !document.getElementById('memoAttachBox')) {
      const box = document.createElement('div');
      box.className = 'memo-attach-box';
      box.id = 'memoAttachBox';
      box.innerHTML =
        '<div class="memo-attach-head">' +
          '<div class="section-label memo-attach-label">📎 메모 첨부파일 <span class="memo-attach-count" id="memoAttachCount"></span></div>' +
          '<button type="button" class="memo-attach-add" id="memoAttachBtn">+ 파일 첨부</button>' +
          '<input type="file" id="memoFileInput" multiple hidden>' +
        '</div>' +
        '<div class="memo-attach-list" id="memoAttachList"></div>' +
        '<div class="memo-attach-hint">파일은 이 브라우저에 저장되고, 첨부할 때마다 자동으로 백업 파일을 내려받아요.</div>';
      els.pdfActionRow.parentNode.insertBefore(box, els.pdfActionRow);
      const mini = document.createElement('div');
      mini.className = 'memo-mini-row';
      mini.innerHTML =
        '<button type="button" class="memo-util-btn" data-memo-action="backup">💾 메모 백업</button>' +
        '<button type="button" class="memo-util-btn" data-memo-action="restore">📂 메모 복원</button>';
      if (els.sheetMemoSource && els.sheetMemoSource.parentNode) els.sheetMemoSource.parentNode.insertBefore(mini, els.sheetMemoSource);
      else box.parentNode.appendChild(mini);
    }
    // 3) 복원 파일 선택 input (숨김)
    if (!document.getElementById('memoRestoreInput')) {
      const ri = document.createElement('input');
      ri.type = 'file';
      ri.id = 'memoRestoreInput';
      ri.accept = '.zip,application/zip';
      ri.hidden = true;
      document.body.appendChild(ri);
    }
    // 4) 복원 확인 모달
    if (!document.getElementById('memoRestoreBackdrop')) {
      const rb = document.createElement('div');
      rb.className = 'backdrop memo-restore-backdrop';
      rb.id = 'memoRestoreBackdrop';
      rb.setAttribute('role', 'dialog');
      rb.setAttribute('aria-modal', 'true');
      rb.setAttribute('aria-labelledby', 'memoRestoreTitle');
      rb.innerHTML =
        '<div class="memo-restore-card">' +
          '<div class="memo-restore-ico" aria-hidden="true">📂</div>' +
          '<h2 class="memo-restore-title" id="memoRestoreTitle">백업 파일에서 복원</h2>' +
          '<div class="memo-restore-file" id="memoRestoreFile"></div>' +
          '<div class="memo-restore-summary" id="memoRestoreSummary"></div>' +
          '<p class="memo-restore-desc" id="memoRestoreDesc"></p>' +
          '<div class="memo-restore-actions">' +
            '<button type="button" class="btn-ghost" id="memoRestoreCancelBtn">취소</button>' +
            '<button type="button" class="btn-ghost" id="memoRestoreMergeBtn">병합</button>' +
            '<button type="button" class="btn-primary" id="memoRestoreOverwriteBtn">덮어쓰기</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(rb);
    }
    // 5) 첨부 PDF 전용 뷰어 모달 (상세 PDF 뷰어와 분리)
    if (!document.getElementById('memoPdfBackdrop')) {
      const pb = document.createElement('div');
      pb.className = 'backdrop';
      pb.id = 'memoPdfBackdrop';
      pb.setAttribute('role', 'dialog');
      pb.setAttribute('aria-modal', 'true');
      pb.setAttribute('aria-labelledby', 'memoPdfTitle');
      pb.innerHTML =
        '<div class="sheet">' +
          '<div class="sheet-head">' +
            '<div>' +
              '<h2 class="sheet-title" id="memoPdfTitle">PDF</h2>' +
              '<div class="sheet-sub" id="memoPdfSub">메모 첨부파일</div>' +
            '</div>' +
            '<button type="button" class="icon-btn" id="closeMemoPdfBtn" aria-label="닫기">' +
              '<svg class="glyph" aria-hidden="true"><use href="#glyph-x"></use></svg>' +
            '</button>' +
          '</div>' +
          '<div class="sheet-body pdf-sheet-body" style="padding: 0 0 calc(24px + env(safe-area-inset-bottom));">' +
            '<div class="detail-pages pdf-pages" id="memoPdfPages"></div>' +
          '</div>' +
        '</div>';
      document.body.appendChild(pb);
    }

    memoUi.attachBtn = document.getElementById('memoAttachBtn');
    memoUi.fileInput = document.getElementById('memoFileInput');
    memoUi.attachList = document.getElementById('memoAttachList');
    memoUi.attachCount = document.getElementById('memoAttachCount');
    memoUi.backupStatus = document.getElementById('memoBackupStatus');
    memoUi.restoreInput = document.getElementById('memoRestoreInput');
    memoUi.restoreBackdrop = document.getElementById('memoRestoreBackdrop');
    memoUi.restoreFile = document.getElementById('memoRestoreFile');
    memoUi.restoreSummary = document.getElementById('memoRestoreSummary');
    memoUi.restoreDesc = document.getElementById('memoRestoreDesc');
    memoUi.restoreCancelBtn = document.getElementById('memoRestoreCancelBtn');
    memoUi.restoreMergeBtn = document.getElementById('memoRestoreMergeBtn');
    memoUi.restoreOverwriteBtn = document.getElementById('memoRestoreOverwriteBtn');
    memoUi.pdfBackdrop = document.getElementById('memoPdfBackdrop');
    memoUi.pdfTitle = document.getElementById('memoPdfTitle');
    memoUi.pdfSub = document.getElementById('memoPdfSub');
    memoUi.pdfPages = document.getElementById('memoPdfPages');
    memoUi.pdfCloseBtn = document.getElementById('closeMemoPdfBtn');

    if (memoUi.attachBtn && memoUi.fileInput) {
      memoUi.attachBtn.addEventListener('click', () => { if (!memoAttachBusy) memoUi.fileInput.click(); });
      memoUi.fileInput.addEventListener('change', e => handleMemoFiles(e.target.files));
    }
    document.addEventListener('click', e => {
      const btn = e.target.closest && e.target.closest('[data-memo-action]');
      if (!btn) return;
      const act = btn.dataset.memoAction;
      if (act === 'backup') onMemoBackupClick();
      else if (act === 'restore') {
        if (!memoUi.restoreInput) return;
        memoUi.restoreInput.value = '';
        memoUi.restoreInput.click();
      }
    });
    if (memoUi.restoreInput) memoUi.restoreInput.addEventListener('change', onMemoRestoreFilePicked);
    if (memoUi.restoreCancelBtn) memoUi.restoreCancelBtn.addEventListener('click', cancelMemoRestore);
    if (memoUi.restoreMergeBtn) memoUi.restoreMergeBtn.addEventListener('click', () => confirmMemoRestore('merge'));
    if (memoUi.restoreOverwriteBtn) memoUi.restoreOverwriteBtn.addEventListener('click', () => confirmMemoRestore('overwrite'));
    if (memoUi.restoreBackdrop) memoUi.restoreBackdrop.addEventListener('click', e => {
      if (e.target === memoUi.restoreBackdrop) cancelMemoRestore();
    });
    document.addEventListener('keydown', e => {
      if ((e.key === 'Escape' || e.key === 'Esc') && memoUi.restoreBackdrop && memoUi.restoreBackdrop.classList.contains('open')) {
        cancelMemoRestore();
      }
    });
    if (memoUi.pdfCloseBtn) memoUi.pdfCloseBtn.addEventListener('click', closeMemoPdf);
    if (memoUi.pdfBackdrop) memoUi.pdfBackdrop.addEventListener('click', e => {
      if (e.target === memoUi.pdfBackdrop) closeMemoPdf();
    });
    if (memoUi.attachList) {
      memoUi.attachList.addEventListener('click', async e => {
        const btn = e.target.closest && e.target.closest('[data-att-action]');
        if (!btn) return;
        const item = btn.closest('.memo-attach-item');
        if (!item || !item.dataset.attId) return;
        const id = item.dataset.attId;
        const action = btn.dataset.attAction;
        if (action === 'delete') {
          if (btn.dataset.attConfirm !== '1') {
            btn.dataset.attConfirm = '1';
            btn.textContent = '삭제 확인';
            clearTimeout(btn._memoConfirmTimer);
            btn._memoConfirmTimer = setTimeout(() => {
              if (!document.body.contains(btn)) return;
              btn.dataset.attConfirm = '';
              btn.textContent = '삭제';
            }, 3000);
            return;
          }
          clearTimeout(btn._memoConfirmTimer);
          btn.disabled = true;
          let att = null;
          try { att = await window.BudgetMemo.getAttachment(id); } catch (er) {}
          await deleteMemoAttachment(att || { id });
          return;
        }
        let att = null;
        try { att = await window.BudgetMemo.getAttachment(id); } catch (er) {}
        if (!att) { showToast('파일을 불러오지 못했어요.', 2600); return; }
        if (action === 'open') openMemoAttachment(att);
        else if (action === 'share') shareMemoAttachment(att);
      });
    }
    syncMemoBusyButtons();
  }

  function syncMemoBusyButtons() {
    document.querySelectorAll('[data-memo-action="backup"]').forEach(b => { b.disabled = memoBackupBusy || memoAttachBusy; });
    document.querySelectorAll('[data-memo-action="restore"]').forEach(b => { b.disabled = memoRestoreBusy || memoAttachBusy; });
    if (memoUi.attachBtn) memoUi.attachBtn.disabled = memoAttachBusy;
    if (memoUi.restoreMergeBtn) memoUi.restoreMergeBtn.disabled = memoRestoreBusy || !!memoUi.restoreEmpty;
    if (memoUi.restoreOverwriteBtn) memoUi.restoreOverwriteBtn.disabled = memoRestoreBusy || !!memoUi.restoreEmpty;
  }

  async function renderMemoAttachments() {
    const list = memoUi.attachList;
    if (!list) return;
    const seq = ++memoAttachSeq;
    const p = currentProject;
    if (!p) { list.innerHTML = ''; if (memoUi.attachCount) memoUi.attachCount.textContent = ''; return; }
    const key = noteKey(p);
    if (!window.BudgetMemo) {
      list.innerHTML = '<div class="memo-attach-empty">첨부 저장 기능을 불러오지 못했어요.</div>';
      if (memoUi.attachCount) memoUi.attachCount.textContent = '';
      return;
    }
    let rows = [];
    let err = null;
    try { rows = await window.BudgetMemo.listForProject(key); } catch (e) { err = e; }
    if (seq !== memoAttachSeq) return;
    if (!currentProject || noteKey(currentProject) !== key) return;
    if (err) {
      list.innerHTML = '<div class="memo-attach-empty">첨부파일 저장소를 열지 못했어요. 브라우저 저장 공간이 허용되어 있는지 확인해 주세요.</div>';
      if (memoUi.attachCount) memoUi.attachCount.textContent = '';
      return;
    }
    if (memoUi.attachCount) memoUi.attachCount.textContent = rows.length ? `(${rows.length})` : '';
    if (!rows.length) {
      list.innerHTML = '<div class="memo-attach-empty">아직 첨부한 파일이 없어요. PDF·이미지·HWPX·엑셀 등 어떤 파일이든 붙일 수 있어요.</div>';
      return;
    }
    list.innerHTML = rows.map(att => {
      let shareBtn = '';
      try {
        const f = new File([att.blob], att.name, { type: att.type || 'application/octet-stream' });
        if (memoShareSupported(f)) shareBtn = `<button type="button" class="memo-att-btn" data-att-action="share">공유</button>`;
      } catch (e) {}
      return `<div class="memo-attach-item" data-att-id="${escapeHtml(att.id)}">` +
        `<div class="memo-attach-ico" aria-hidden="true">${memoFileIcon(att)}</div>` +
        `<div class="memo-attach-info">` +
          `<div class="memo-attach-name" title="${escapeHtml(att.name)}">${escapeHtml(att.name)}</div>` +
          `<div class="memo-attach-meta">${memoFmtBytes(att.size)} · ${memoFmtDateTime(att.addedAt)}</div>` +
        `</div>` +
        `<div class="memo-attach-ops">` +
          `<button type="button" class="memo-att-btn" data-att-action="open">열기</button>` +
          shareBtn +
          `<button type="button" class="memo-att-btn" data-att-action="delete">삭제</button>` +
        `</div>` +
      `</div>`;
    }).join('');
  }

  async function reloadAttachedKeys() {
    try {
      if (window.BudgetMemo) {
        const keys = await window.BudgetMemo.allNoteKeys();
        attachedKeys.clear();
        keys.forEach(k => attachedKeys.add(k));
      }
    } catch (e) {}
    initNoteSet();
    renderList();
    try { if (searchOverlay.wrap && searchOverlay.wrap.classList.contains('open')) renderOverlayList(); } catch (e) {}
  }

  async function handleMemoFiles(fileList) {
    const files = Array.from(fileList || []);
    if (memoUi.fileInput) memoUi.fileInput.value = '';
    if (!files.length || !currentProject) return;
    if (memoAttachBusy) { showToast('첨부파일을 저장하는 중이에요. 잠시만 기다려 주세요.', 2400); return; }
    if (!window.BudgetMemo) { showToast('첨부 저장 기능을 불러오지 못했어요.', 3000); return; }
    const p = currentProject;
    const key = noteKey(p);
    memoAttachBusy = true;
    syncMemoBusyButtons();
    let saved = 0;
    const failed = [];
    for (const f of files) {
      try {
        await window.BudgetMemo.addAttachment({
          noteKey: key,
          projectCode: String(p.code || ''),
          projectName: String(p.name || ''),
          name: f.name,
          size: f.size,
          type: f.type || '',
          addedAt: Date.now(),
          blob: f,
        });
        saved += 1;
      } catch (e) { failed.push(f.name); }
    }
    memoAttachBusy = false;
    syncMemoBusyButtons();
    await renderMemoAttachments();
    await reloadAttachedKeys();
    if (saved > 0) {
      // 파일 첨부(IndexedDB 저장 완료) 직후 자동으로 전체 메모+첨부파일 백업 다운로드
      let backupOk = false;
      try {
        const res = await performMemoBackup({ auto: true });
        backupOk = !!(res && res.downloaded);
      } catch (e) { backupOk = false; }
      if (backupOk) {
        showToast(failed.length
          ? `첨부파일 ${saved}개 저장 · ${failed.length}개 실패 · 자동 백업 파일을 내려받았어요.`
          : `첨부파일 ${saved}개 저장 · 자동 백업 파일을 내려받았어요.`, 3600);
      } else {
        showToast(`첨부파일 ${saved}개를 저장했어요. 자동 백업은 실패했으니 [메모 백업]을 눌러 주세요.`, 4200);
      }
    } else {
      showToast('첨부파일을 저장하지 못했어요. 파일 크기나 브라우저 저장 공간을 확인해 주세요.', 3800);
    }
  }

  function readMemoBackupStatus() {
    try {
      const raw = localStorage.getItem(MEMO_BACKUP_STATUS_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function writeMemoBackupStatus(st) {
    try { localStorage.setItem(MEMO_BACKUP_STATUS_KEY, JSON.stringify(st)); } catch (e) {}
    renderMemoBackupStatus();
  }
  function renderMemoBackupStatus() {
    const el = memoUi.backupStatus;
    if (!el) return;
    const st = readMemoBackupStatus();
    if (!st || !st.at) { el.textContent = ''; return; }
    const kind = st.auto ? '자동' : '수동';
    el.textContent = `최근 백업(${kind}): ${memoFmtDateTime(st.at)} · 메모 ${st.memos || 0}건 · 파일 ${st.files || 0}개`;
  }

  async function performMemoBackup(opts) {
    opts = opts || {};
    if (!window.BudgetMemo) throw new Error('memo_module_missing');
    const res = await window.BudgetMemo.exportBackup();
    const ok = triggerPdfDownload(res.blob, res.filename);
    if (!ok) throw new Error('download_failed');
    writeMemoBackupStatus({ at: Date.now(), memos: res.memoCount, files: res.fileCount, auto: !!opts.auto });
    if (!opts.silent) {
      showToast(`백업 파일을 내려받았어요 · 메모 ${res.memoCount}건 · 파일 ${res.fileCount}개`, 3200);
    }
    return Object.assign({ downloaded: true }, res);
  }

  async function onMemoBackupClick() {
    if (memoBackupBusy) return;
    if (memoAttachBusy) { showToast('첨부파일을 저장하는 중이에요. 잠시만 기다려 주세요.', 2400); return; }
    memoBackupBusy = true;
    syncMemoBusyButtons();
    try { await performMemoBackup({ auto: false }); }
    catch (e) { showToast('백업 파일을 만들지 못했어요. 잠시 후 다시 시도해 주세요.', 3400); }
    finally { memoBackupBusy = false; syncMemoBusyButtons(); }
  }

  async function onMemoRestoreFilePicked(e) {
    const f = e.target.files && e.target.files[0];
    if (memoUi.restoreInput) memoUi.restoreInput.value = '';
    if (!f) return;
    if (!window.BudgetMemo) { showToast('복원 기능을 불러오지 못했어요.', 3000); return; }
    try {
      const parsed = await window.BudgetMemo.parseBackupFile(f);
      pendingMemoRestore = { parsed, fileName: f.name };
      openMemoRestoreModal(f.name, parsed);
    } catch (err) {
      showToast((err && err.message) || '백업 파일을 읽지 못했어요.', 3800);
    }
  }

  function openMemoRestoreModal(fileName, parsed) {
    const memos = (parsed.memos || []).length;
    const files = (parsed.attachments || []).length;
    memoUi.restoreFile.textContent = fileName || '';
    const when = parsed.exportedAt ? memoFmtDateTime(Date.parse(parsed.exportedAt)) : '';
    let sum = `메모 ${memos}건 · 첨부파일 ${files}개`;
    if (when) sum += `<small>백업 시각 ${escapeHtml(when)}</small>`;
    if (parsed.missing) sum += `<small>백업 안에 빠진 첨부파일 ${parsed.missing}개는 건너뛰어요</small>`;
    memoUi.restoreSummary.innerHTML = sum;
    memoUi.restoreDesc.textContent = '덮어쓰기는 지금 보관함의 메모·첨부파일을 모두 지우고 백업 내용으로 바꿔요. 병합은 지금 내용을 그대로 두고 백업의 메모·파일을 더해요(같은 메모는 백업 내용으로 바뀜).';
    const empty = memos === 0 && files === 0;
    memoUi.restoreEmpty = empty;
    if (empty) memoUi.restoreDesc.textContent = '이 백업 파일에는 복원할 메모나 첨부파일이 없어요.';
    syncMemoBusyButtons();
    memoUi.restoreBackdrop.classList.add('open');
    pushOverlay('memorestore');
  }
  function rawCloseMemoRestore() {
    if (memoUi.restoreBackdrop) memoUi.restoreBackdrop.classList.remove('open');
    pendingMemoRestore = null;
  }
  function closeMemoRestore() { requestCloseOverlay('memorestore', rawCloseMemoRestore); }
  function cancelMemoRestore() { pendingMemoRestore = null; closeMemoRestore(); }

  async function confirmMemoRestore(mode) {
    if (memoRestoreBusy) return;
    const job = pendingMemoRestore;
    if (!job) return;
    memoRestoreBusy = true;
    syncMemoBusyButtons();
    try {
      const res = await window.BudgetMemo.restoreBackup(job.parsed, mode);
      pendingMemoRestore = null;
      await reloadAttachedKeys();
      if (currentProject) {
        els.sheetNote.value = localStorage.getItem(noteKey(currentProject)) || '';
        await renderMemoAttachments();
      }
      try { if (searchOverlay.wrap && searchOverlay.wrap.classList.contains('open')) renderOverlayList(); } catch (e) {}
      closeMemoRestore();
      if (mode === 'overwrite') {
        showToast(`백업으로 복원했어요 · 메모 ${res.memosWritten}건 · 파일 ${res.filesWritten}개`, 3600);
      } else {
        showToast(`백업을 병합했어요 · 메모 ${res.memosWritten}건 · 파일 ${res.filesWritten}개` + (res.filesSkipped ? ` (중복 ${res.filesSkipped}개 제외)` : ''), 3600);
      }
    } catch (e) {
      showToast('복원하지 못했어요. 백업 파일과 브라우저 저장 공간을 확인해 주세요.', 4000);
    } finally {
      memoRestoreBusy = false;
      syncMemoBusyButtons();
    }
  }

  function rawCloseMemoPdf() {
    if (memoUi.pdfBackdrop) memoUi.pdfBackdrop.classList.remove('open');
    try { if (window.BudgetPdfViewer) window.BudgetPdfViewer.closeViewer(); } catch (e) {}
    if (memoUi.pdfPages) memoUi.pdfPages.innerHTML = '';
  }
  function closeMemoPdf() { requestCloseOverlay('memopdf', rawCloseMemoPdf); }

  async function openMemoPdfAttachment(att) {
    if (!window.BudgetPdfViewer || !memoUi.pdfBackdrop) {
      if (triggerPdfDownload(att.blob, att.name)) showToast(`[${att.name}] 파일을 내려받았어요.`, 3000);
      else showToast('PDF를 열지 못했어요.', 3000);
      return;
    }
    try {
      const buf = new Uint8Array(await att.blob.arrayBuffer());
      memoUi.pdfTitle.textContent = att.name;
      memoUi.pdfSub.textContent = `메모 첨부파일 · ${memoFmtBytes(att.size)}`;
      memoUi.pdfPages.innerHTML = '<div class="loading-note" style="padding:16px 6px;">PDF 불러오는 중...</div>';
      memoUi.pdfBackdrop.classList.add('open');
      const scrollBody = memoUi.pdfPages.closest('.sheet-body');
      if (scrollBody) scrollBody.scrollTop = 0;
      window.BudgetPdfViewer.openViewer({
        container: memoUi.pdfPages,
        title: att.name,
        pagesHint: 1,
        getBytes: () => buf,
        onError: () => {
          if (memoUi.pdfPages) memoUi.pdfPages.innerHTML = '<div class="none-box" style="margin:12px 4px;">PDF를 불러오지 못했습니다. 파일이 손상되었을 수 있어요.</div>';
        },
      });
      pushOverlay('memopdf');
    } catch (e) {
      showToast('PDF를 열지 못했어요.', 3000);
    }
  }

  async function openMemoAttachment(att) {
    if (!att || !att.blob) { showToast('파일을 불러오지 못했어요.', 2600); return; }
    if (memoIsImage(att)) {
      releaseMemoZoomUrl();
      try {
        attZoomUrl = URL.createObjectURL(att.blob);
        openZoom(attZoomUrl, att.name);
      } catch (e) { showToast('이미지를 열지 못했어요.', 2600); }
      return;
    }
    if (memoIsPdf(att)) { await openMemoPdfAttachment(att); return; }
    if (triggerPdfDownload(att.blob, att.name)) showToast(`[${att.name}] 파일을 내려받았어요.`, 3000);
    else showToast('파일을 내려받지 못했어요.', 3000);
  }

  async function shareMemoAttachment(att) {
    try {
      const file = new File([att.blob], att.name, { type: att.type || 'application/octet-stream' });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: att.name });
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
    if (triggerPdfDownload(att.blob, att.name)) showToast(`[${att.name}] 파일을 내려받았어요.`, 3000);
    else showToast('공유하지 못했어요.', 3000);
  }

  async function deleteMemoAttachment(att) {
    try { await window.BudgetMemo.deleteAttachment(att.id); }
    catch (e) { showToast('첨부파일을 삭제하지 못했어요.', 3000); return; }
    await renderMemoAttachments();
    await reloadAttachedKeys();
    showToast('첨부파일을 삭제했어요.', 2400);
  }

  function initMemoModule() {
    buildMemoUi();
    reloadAttachedKeys();
    renderMemoBackupStatus();
  }

  initHistoryGuard();
  initCodeCounts();
  initNoteSet();
  initMemoModule();
  renderHero();
  renderExtraRefMenu();
  renderDeptChips();
  renderList();
  loadExtrasAndRender();
})();
