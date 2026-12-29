
(function () {
  const NOTE_PREFIX = 'note_';
  let stateData = window.initialData || { congress_summary: {}, projects: [] };
  // v1.4.34: 예산구조·프로그램별·대상·테마별 요약 수치와 각주 데이터는 data/visual_extras.json.enc 로 분리 —
  // 로그인 후 lock.js 가 복호화한 window.BudgetVisual 에서 읽는다(로그인 전 app.js 평문에 수치 없음).
  const VISUAL = window.BudgetVisual || {};
  // 편성 필터 칩은 전체·국회증감·신규·통합평가·메모 5개만 둔다(증액·감액 칩은 제거).
  // 이전 값·저장값에 inc/dec/gov_up/gov_down 등 알 수 없는 값이 남아 있어도 'all'로 폴백한다.
  const FILTER_VALUES = ['all', 'congress', 'new', 'eval', 'noted'];
  function normalizeFilter(v) { return FILTER_VALUES.indexOf(v) >= 0 ? v : 'all'; }
  let activeFilter = normalizeFilter('all');
  let evalResult = 'all';   // '통합평가' 칩 안 결과 필터: all | 사업개선 | 감액 | 정상추진
  let activeAccount = 'all';
  let activeDept = 'all';
  let currentProject = null;   // lite row
  let currentProjFull = null;  // /api/project project
  let currentDetails = null;   // /api/project details
  // ---- 신규사업 전용 카드('신규' 칩) 상태 ----
  let newProjectsCache = null;
  let newProjectsLoading = null;
  let mainSortValue = 'budget_desc';
  let defaultSummaryHtml = null;
  const SORT_OPTIONS_MAIN = [
    ['budget_desc', '규모순'], ['diff_desc', '증액순'], ['diff_asc', '감액순'],
    ['cong_desc', '국회증감순'], ['exec_desc', '집행률순'], ['page_asc', '페이지순'],
  ];
  const SORT_OPTIONS_NEW = [
    ['field_asc', '분야순'], ['amount_desc', '금액 큰순'], ['code_asc', '코드순'],
  ];

  // ---- '26년 통합 재정사업 성과평가 ('통합평가' 칩 · v1.4.45) ----
  // 엑셀 93건(사업개선 60 · 감액 31 · 정상추진 2) 중 92건은 메인 목록 사업과 연결되고,
  // 6332-304(타부처 이관) 1건은 목록에 없어 전용 행으로만 보여 준다.
  const EVAL26 = ((window.BudgetFunds && window.BudgetFunds.EVAL26) || { title: '', total: 0, results: [], counts: {}, items: [] });
  const EVAL26_BY_CODE = {};
  (EVAL26.items || []).forEach(it => { if (it && it.code) EVAL26_BY_CODE[it.code] = it; });
  function isEvalMode() { return normalizeFilter(activeFilter) === 'eval'; }
  function evalInfoOf(p) { return (p && p.code) ? (EVAL26_BY_CODE[p.code] || null) : null; }
  function evalToneCls(r) { return r === '감액' ? 'down' : (r === '사업개선' ? 'improve' : (r === '정상추진' ? 'ok' : 'flat')); }
  function evalResultList() {
    const cs = EVAL26.counts || {};
    const rs = (EVAL26.results || []).filter(r => cs[r] !== undefined);
    return rs.length ? rs : Object.keys(cs);
  }
  function evalScopeList() { return (stateData.projects || []).filter(p => evalInfoOf(p)); }
  function evalPillsHtml(ev) {
    if (!ev) return '';
    return `<span class="pill pill-ev-${evalToneCls(ev.result)}">${escapeHtml(ev.result)}</span>`
      + (ev.note ? `<span class="pill pill-evnote">${escapeHtml(ev.note)}</span>` : '');
  }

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
    filterSummary: document.getElementById('filterSummary'),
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
    loanBackdrop: document.getElementById('loanOverlay'),
    closeLoanBtn: document.getElementById('closeLoanBtn'),
    yetaBackdrop: document.getElementById('yetaOverlay'),
    closeYetaBtn: document.getElementById('closeYetaBtn'),
    agendaBackdrop: document.getElementById('agendaOverlay'),
    closeAgendaBtn: document.getElementById('closeAgendaBtn'),
    totalCostBackdrop: document.getElementById('totalCostOverlay'),
    closeTotalCostBtn: document.getElementById('closeTotalCostBtn'),
    programBackdrop: document.getElementById('programOverlay'),
    closeProgramBtn: document.getElementById('closeProgramBtn'),
    openProgramBtn: document.getElementById('openProgramBtn'),
    outsourceBackdrop: document.getElementById('outsourceOverlay'),
    closeOutsourceBtn: document.getElementById('closeOutsourceBtn'),
    youthJobsBackdrop: document.getElementById('youthJobsOverlay'),
    closeYouthJobsBtn: document.getElementById('closeYouthJobsBtn'),
    youthJobsBody: document.getElementById('youthJobsBody'),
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
    if (payload.tr26 && typeof payload.tr26 === 'object') stateData.tr26 = payload.tr26;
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
    // 백만원 → 억원 표기. 10억 이상은 정수 반올림, 10억 미만은 소수 1자리, 0.1억 미만은 소수 2자리(△0억 방지).
    if (absM === null || absM === undefined || isNaN(absM)) return '-';
    const eok = Number(absM) / 100;
    const a = Math.abs(eok);
    const r = a >= 10 ? Math.round(a) : (a >= 0.1 ? Math.round(a * 10) / 10 : Math.round(a * 100) / 100);
    return r.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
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
    // 신규 모드에서는 신규사업 카드의 회계·기금/실국 기준으로 선택지를 다시 센다.
    const nd = isNewMode() ? newProjectsData() : null;
    const projects = nd ? (nd.items || []) : (isEvalMode() ? evalScopeList() : (stateData.projects || []));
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
    const nd = isNewMode() ? newProjectsData() : null;
    const projects = nd ? (nd.items || []) : (isEvalMode() ? evalScopeList() : (stateData.projects || []));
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
      || els.sortSelect.value !== (isNewMode() ? 'field_asc' : 'budget_desc')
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

    activeFilter = 'all';
    evalResult = 'all';
    els.filterChips.querySelectorAll('.chip').forEach(c => {
      c.setAttribute('aria-pressed', c.dataset.filter === 'all' ? 'true' : 'false');
    });
    mainSortValue = 'budget_desc';
    syncFilterModeUi();
    els.sortSelect.value = 'budget_desc';

    activeAccount = 'all';
    activeDept = 'all';
    renderDeptChips();
    els.accountSelect.value = 'all';
    els.deptSelect.value = 'all';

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
    if (f === 'eval') {
      const ev = evalInfoOf(p);
      if (!ev) return false;
      if (evalResult !== 'all' && ev.result !== evalResult) return false;
    }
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
    // '통합평가' 칩에서만 행에 평가결과 배지(+비고)를 붙인다(v1.4.45).
    const evPills = isEvalMode() ? evalPillsHtml(evalInfoOf(p)) : '';
    const execLabel = p.exec_label ? ("'" + p.exec_label) : "'26.7월";
    const execRef = (p.exec_rate !== null && p.exec_rate !== undefined)
      ? `<span class="row-exec"><span class="pill pill-exec">집행</span><span>${Number(p.exec_rate).toFixed(1)}%(${escapeHtml(execLabel)})</span></span>`
      : '';
    const subHit = qNoSpace ? findSubHit(p, qNoSpace) : '';
    const subHitHtml = subHit ? `<div class="row-subhit">↳ ${escapeHtml(subHit.replace(/^▪\s*/, ''))}</div>` : '';
    // v1.4.31 메인 사업 카드 시안 2 — 1줄 사업명 / 2줄 [회계·기금 네모 회색 박스] + [국회 증감 배지] / 3줄 [집행] 집행률.
    // 사업코드·실·국명은 메인 카드에서만 빼고, 검색 오버레이(코드·실국·담당자 검색)는 기존 형식을 그대로 둔다.
    if (opts.main) {
      const acctLabel = p.account ? accountMainLabel(p.account) : '';
      const acctBox = acctLabel ? `<span class="acct-box" title="${escapeHtml(p.account)}">${escapeHtml(acctLabel)}</span>` : '';
      const extraPills = [congPill, notePill, excelPill, exclPill, endedPill, dupPill].filter(Boolean).join('');
      const topLine = (acctBox || evPills || extraPills) ? `<div class="row-meta-line row-meta-top">${acctBox}${evPills}${extraPills}</div>` : '';
      const execLine = execRef ? `<div class="row-meta-line row-meta-exec">${execRef}</div>` : '';
      return `
      <button type="button" class="project-row${opts.extra ? ' extra-row' : ''}" data-code="${escapeHtml(p.code)}" data-name="${escapeHtml(p.name)}" data-pdf="${escapeHtml(p.pdf_file || '')}" data-account="${escapeHtml(p.account || '')}">
        <div class="row-main">
          <div class="row-title">${escapeHtml(p.name)}</div>
          <div class="row-meta">
            ${topLine}
            ${execLine}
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
    const acctHtml = (opts.showAccount !== false && p.account) ? `<span>· ${escapeHtml(p.account)}</span>` : '';
    const badgeHtml = [evPills, execRef, congPill, notePill, excelPill, exclPill, endedPill, dupPill].filter(Boolean).join('');
    return `
      <button type="button" class="project-row${opts.extra ? ' extra-row' : ''}" data-code="${escapeHtml(p.code)}" data-name="${escapeHtml(p.name)}" data-pdf="${escapeHtml(p.pdf_file || '')}" data-account="${escapeHtml(p.account || '')}">
        <div class="row-main">
          <div class="row-title">${escapeHtml(p.name)}</div>
          <div class="row-meta">
            <div class="row-meta-line">
              <span>[${escapeHtml(p.code)}]</span>
              <span>${escapeHtml(p.dept)}</span>
              ${acctHtml}
            </div>
            ${badgeHtml ? `<div class="row-meta-line row-meta-badges">${badgeHtml}</div>` : ''}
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

  // ---------------------------------------------------------------- 신규사업 전용 카드('신규' 칩)
  const NEW_FIELD_ORDER = ['청년 일자리', '취약노동자', '산재 예방·보상·복귀', '일·가정양립', '고용노동 AI·AX', '공공부문 처우개선', '지역 일자리', '기타'];
  function isNewMode() { return normalizeFilter(activeFilter) === 'new'; }
  function newProjectsData() {
    if (stateData.new_projects && Array.isArray(stateData.new_projects.items)) return stateData.new_projects;
    return (newProjectsCache && Array.isArray(newProjectsCache.items)) ? newProjectsCache : null;
  }
  function loadNewProjectsAndRender() {
    if (newProjectsData() || newProjectsLoading) return;
    newProjectsLoading = fetch('api/new-projects').then(r => (r && r.ok ? r.json() : null)).then(payload => {
      newProjectsLoading = null;
      if (!payload || !Array.isArray(payload.items)) return;
      newProjectsCache = payload;
      if (isNewMode()) renderNewList();
    }).catch(() => { newProjectsLoading = null; });
  }
  function newFieldList() {
    const nd = newProjectsData();
    return (nd && Array.isArray(nd.fields) && nd.fields.length) ? nd.fields : NEW_FIELD_ORDER;
  }
  function sortNewItems(list, sortBy) {
    const fo = newFieldList();
    const cmpCode = (a, b) => String(a.code || '').localeCompare(String(b.code || ''));
    list.sort((a, b) => {
      if (sortBy === 'amount_desc') {
        const d = (Number(b.amount) || 0) - (Number(a.amount) || 0);
        return d || cmpCode(a, b);
      }
      if (sortBy === 'code_asc') {
        return cmpCode(a, b) || ((Number(b.amount) || 0) - (Number(a.amount) || 0));
      }
      const ai = fo.indexOf(a.field);
      const bi = fo.indexOf(b.field);
      return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
    });
    return list;
  }
  function newItemPassesFilters(it, qNoSpace) {
    if (activeAccount !== 'all' && (it.account || '').trim() !== activeAccount) return false;
    if (activeDept !== 'all' && (it.dept || '').trim() !== activeDept) return false;
    if (qNoSpace) {
      const hay = `${it.title || ''} ${it.code || ''} ${it.parent || ''} ${it.field || ''} ${it.summary || ''} ${it.note || ''} ${it.dept || ''} ${it.account || ''}`.replace(/\s+/g, '').toLowerCase();
      if (!hay.includes(qNoSpace)) return false;
    }
    return true;
  }
  function newCardHtml(it) {
    const projects = stateData.projects || [];
    const lp = projects.find(p => p.code === it.code);
    const parentName = it.parent || (lp ? lp.name : '');
    const pdfFile = it.pdf_file || (lp ? (lp.pdf_file || '') : '');
    const typeCls = it.type === '세부신규' ? 'nt-sec' : (it.type === '국회신설' ? 'nt-cong' : 'nt-sub');
    return `
      <button type="button" class="project-row new-card" data-code="${escapeHtml(it.code)}" data-name="${escapeHtml(parentName)}" data-pdf="${escapeHtml(pdfFile)}">
        <div class="row-main">
          <div class="new-badges">
            <span class="new-badge ${typeCls}">${escapeHtml(it.type || '')}</span>
            <span class="new-field">${escapeHtml(it.field || '기타')}</span>
          </div>
          <div class="row-title new-title">${escapeHtml(it.title || '')}</div>
          <div class="new-link">↳ [${escapeHtml(it.code)}] ${escapeHtml(parentName)} · ${escapeHtml(it.dept || '')}${it.account ? ' · ' + escapeHtml(it.account) : ''}</div>
          ${it.summary ? `<div class="new-summary">${escapeHtml(it.summary)}</div>` : ''}
          ${it.note ? `<div class="new-note">${escapeHtml(it.note)}</div>` : ''}
        </div>
        <div class="row-right">
          <div class="row-amount new-amount">${fmtM(Number(it.amount) || 0)}</div>
        </div>
      </button>`;
  }
  function renderNewSummary(count, total, matched) {
    if (!els.filterSummary) return;
    const countEl = els.filterSummary.querySelector('#newSumCount');
    const totalEl = els.filterSummary.querySelector('#newSumTotal');
    const breakEl = els.filterSummary.querySelector('#newSumBreak');
    if (countEl) countEl.textContent = `${count}건`;
    if (totalEl) setSumAmount(totalEl, fmtAbsM(total));
    if (breakEl) {
      const t = { '세부신규': 0, '내역신규': 0, '국회신설': 0 };
      (matched || []).forEach(it => { if (t[it.type] !== undefined) t[it.type]++; });
      breakEl.textContent = `세부신규 ${t['세부신규']}건 · 내역신규 ${t['내역신규']}건 · 국회신설 ${t['국회신설']}건`;
    }
  }
  function renderNewList() {
    const nd = newProjectsData();
    const qNoSpace = els.searchInput.value.trim().toLowerCase().replace(/\s+/g, '');
    if (!nd) {
      if (els.filterSummary) {
        const c = els.filterSummary.querySelector('#newSumCount');
        const t = els.filterSummary.querySelector('#newSumTotal');
        const b = els.filterSummary.querySelector('#newSumBreak');
        if (c) c.textContent = '…';
        if (t) t.textContent = '-';
        if (b) b.textContent = '';
      }
      els.projectList.innerHTML = `<div class="empty">신규사업 목록을 불러오는 중...</div>`;
      loadNewProjectsAndRender();
      return;
    }
    const all = nd.items || [];
    const matched = sortNewItems(all.filter(it => newItemPassesFilters(it, qNoSpace)), els.sortSelect.value);
    const total = Math.round(matched.reduce((s, it) => s + (Number(it.amount) || 0), 0) * 100) / 100;
    renderNewSummary(matched.length, total, matched);
    if (!matched.length) {
      els.projectList.innerHTML = `<div class="empty">조건에 맞는 신규사업이 없어요.</div>`;
      syncSearchLineStuck();
      return;
    }
    els.projectList.innerHTML = matched.map(newCardHtml).join('');
    syncSearchLineStuck();
  }
  // 상단 요약 바는 '신규' 모드일 때 신규사업 요약으로, '통합평가' 모드일 때 통합평가 현황 카드로 바꾼다.
  function syncFilterModeUi() {
    if (!els.sortSelect) return;
    const isNew = isNewMode();
    const newOn = els.sortSelect.dataset.newMode === '1';
    if (isNew && !newOn) {
      mainSortValue = els.sortSelect.value || 'budget_desc';
      els.sortSelect.innerHTML = SORT_OPTIONS_NEW.map(o => `<option value="${o[0]}">${o[1]}</option>`).join('');
      els.sortSelect.dataset.newMode = '1';
      els.sortSelect.value = 'field_asc';
    } else if (!isNew && newOn) {
      delete els.sortSelect.dataset.newMode;
      els.sortSelect.innerHTML = SORT_OPTIONS_MAIN.map(o => `<option value="${o[0]}">${o[1]}</option>`).join('');
      els.sortSelect.value = SORT_OPTIONS_MAIN.some(o => o[0] === mainSortValue) ? mainSortValue : 'budget_desc';
    }
    if (!els.filterSummary) return;
    if (defaultSummaryHtml === null) defaultSummaryHtml = els.filterSummary.innerHTML;
    const wantMode = isNew ? 'new' : (isEvalMode() ? 'eval' : '');
    const curMode = els.filterSummary.dataset.summaryMode || '';
    if (wantMode === curMode) {
      if (wantMode === 'eval') renderEvalSummary();
      return;
    }
    els.filterSummary.dataset.summaryMode = wantMode;
    els.filterSummary.classList.toggle('new-mode', wantMode === 'new');
    els.filterSummary.classList.toggle('eval-mode', wantMode === 'eval');
    if (wantMode === 'new') {
      els.filterSummary.innerHTML = `
      <div class="fs-item">
        <div class="fs-label">신규사업</div>
        <div class="fs-val" id="newSumCount">-</div>
      </div>
      <div class="fs-item">
        <div class="fs-label">합계('27 최종)</div>
        <div class="fs-val" id="newSumTotal">-</div>
      </div>
      <div class="fs-break" id="newSumBreak"></div>
      <div class="fs-break fs-note" id="newSumNote">${VISUAL.NEW_SUM_NOTE || ''}</div>`;
    } else if (wantMode === 'eval') {
      els.filterSummary.innerHTML = '<div class="ev-sum" id="evalSummary"></div>';
      renderEvalSummary();
    } else {
      els.filterSummary.innerHTML = defaultSummaryHtml || '';
      els.sumB26 = document.getElementById('sumB26');
      els.sumB27 = document.getElementById('sumB27');
      els.sumDiff = document.getElementById('sumDiff');
    }
  }

  // '통합평가' 모드 상단 현황 카드 — 전체 건수와 결과별 건수 버튼(누르면 아래 목록이 그 결과만 표시).
  function renderEvalSummary() {
    const box = document.getElementById('evalSummary');
    if (!box) return;
    const counts = EVAL26.counts || {};
    const total = Number(EVAL26.total) || (EVAL26.items || []).length;
    const chip = r => {
      const n = r === 'all' ? total : (Number(counts[r]) || 0);
      return `<button type="button" class="ev-chip" data-ev-result="${escapeHtml(r)}" aria-pressed="${evalResult === r ? 'true' : 'false'}">${escapeHtml(r === 'all' ? '전체' : r)} <i>${n}</i></button>`;
    };
    box.innerHTML = `
      <div class="ev-head">
        <div class="ev-title">${escapeHtml(EVAL26.title || "'26년 통합 재정사업 성과평가 결과")}</div>
        <div class="ev-total"><b>${total}</b>건</div>
      </div>
      <div class="ev-chips" role="group" aria-label="통합평가 결과 필터">${chip('all')}${evalResultList().map(chip).join('')}</div>`;
  }

  // 목록에 없는 타부처 이관 1건(6332-304) — 현황 건수(93건)와 행 수를 맞추기 위한 전용 행(상세 카드 없음).
  function evalOutRowHtml(it) {
    const acct = accountMainLabel(it.acct || '');
    const amt = Number(it.b27);
    const d = fmtDiff(Number(it.d27) || 0, it.pct);
    return `
      <div class="project-row ev-out" data-ev-out="${escapeHtml(it.code || '')}">
        <div class="row-main">
          <div class="row-title">${escapeHtml(it.name || '')}</div>
          <div class="row-meta">
            <div class="row-meta-line row-meta-top">
              ${acct ? `<span class="acct-box" title="${escapeHtml(it.acct || '')}">${escapeHtml(acct)}</span>` : ''}
              ${evalPillsHtml(it)}
              <span class="pill pill-ev-out">타부처 이관</span>
            </div>
          </div>
        </div>
        <div class="row-right">
          <div class="row-amount">${isNaN(amt) ? '-' : fmtM(amt)}</div>
          <div class="row-diff ${d.cls}">${d.text}</div>
        </div>
      </div>`;
  }

  function renderList() {
    syncMemoBackupBar();
    syncFilterModeUi();
    if (isNewMode()) { renderNewList(); return; }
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
              <span class="extra-hint"><span class="extra-hint-closed">인건비·기본경비 등 · 눌러서 펼치기</span><span class="extra-hint-open">인건비·기본경비 등 · 눌러서 접기</span></span>
            </summary>
            <div class="extra-list">${items.map(p => projectRowHtml(p, { qNoSpace, extra: true, showAccount: false, main: true })).join('')}</div>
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
          <div class="extra-list">${intMatched.map(p => projectRowHtml(p, { qNoSpace, extra: true, showAccount: true, main: true })).join('')}</div>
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
          <div class="extra-list">${endedMatched.map(p => projectRowHtml(p, { qNoSpace, extra: true, showAccount: true, main: true })).join('')}</div>
        </details>`;
      }
      extraHtml += `</div>`;
    }

    // '통합평가' 모드: 목록에 없는 타부처 이관 1건(6332-304)을 전용 행으로 붙여 현황 건수와 행 수를 맞춘다.
    const evalOutHtml = isEvalMode()
      ? (EVAL26.items || []).filter(it => it && it.out
          && (evalResult === 'all' || it.result === evalResult)
          && (!qNoSpace || (String(it.name || '') + ' ' + (it.code || '') + ' ' + (it.acct || '')).replace(/\s+/g, '').toLowerCase().includes(qNoSpace))
        ).map(evalOutRowHtml).join('')
      : '';

    if (list.length === 0 && nonMatched.length === 0 && intMatched.length === 0 && endedMatched.length === 0 && !evalOutHtml) {
      els.projectList.innerHTML = `<div class="empty">조건에 맞는 예산 사업이 없어요.</div>`;
      return;
    }

    const mainPart = list.length
      ? list.map(p => projectRowHtml(p, { qNoSpace, showAccount: true, main: true })).join('')
      : (evalOutHtml ? '' : `<div class="empty">조건에 맞는 사업비 사업이 없어요.</div>`);
    els.projectList.innerHTML = mainPart + evalOutHtml + extraHtml;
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

  function findLiteProject(code, name, pdfFile, account) {
    const ps = allItems();
    let hit = null;
    if (account) {
      // 같은 코드·이름이 계정만 다른 경우(9005-840 근복기금/산재기금)는 account까지 같아야 같은 사업이다
      hit = ps.find(p => p.code === code && (p.account || '') === account && (!pdfFile || (p.pdf_file || '') === pdfFile) && (!name || p.name === name))
        || ps.find(p => p.code === code && (p.account || '') === account && (!pdfFile || (p.pdf_file || '') === pdfFile))
        || ps.find(p => p.code === code && (p.account || '') === account) || null;
    }
    if (pdfFile) {
      // 같은 코드가 두 번 쓰인 사업(1056-315 제주/세종)은 pdf_file까지 같아야 같은 사업이다
      if (!hit || hit.pdf_file !== pdfFile) {
        hit = ps.find(p => p.code === code && p.pdf_file === pdfFile && (!name || p.name === name))
          || ps.find(p => p.code === code && p.pdf_file === pdfFile) || hit;
      }
    }
    if (!hit) hit = ps.find(p => p.code === code && p.name === name && (!pdfFile || p.pdf_file === pdfFile)) || null;
    if (!hit) hit = ps.find(p => p.code === code && p.name === name) || null;
    if (!hit) hit = ps.find(p => p.code === code) || null;
    return hit;
  }

  async function openProject(code, name, pdfFile, opts) {
    opts = opts || {};
    const lite = findLiteProject(code, name, pdfFile, (opts && opts.account) || '');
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
      else if (lite.src_doc) srcTxt = /\.hwpx?$/i.test(String(lite.src_doc).trim())
        ? `원문 ${lite.src_pages ? 'p.' + lite.src_pages : 'HWPX'}`
        : `원문 ${lite.src_pages ? 'p.' + lite.src_pages + ' · ' : ''}${lite.src_doc}`;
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
        || (currentProject.pdf_file || '') !== (lite.pdf_file || '')
        || (currentProject.account || '') !== (lite.account || '')) return;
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
    const sNorm = s.replace(/^\*\s+\*\s*/, '** ');
    const m = sNorm.match(/^(\*\*|\*|※|·|▴|→)\s*([\s\S]*)$/);
    const mk = m ? m[1] : '·';
    const txt = m ? m[2] : sNorm;
    const subMark = (mk === '▴' || mk === '·' || mk === '→' || mk === '**');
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

  // v1.4.33: '지원실적'·'시행주체' 본문의 괄호 소제목(' (예산) ', ' (지원대상) ', ' (주관) ' 등) 앞에 줄바꿈 —
  // 값 뒤에 붙는 괄호 주석(집행(50.1%)('26.11월말 기준))·날짜 표기는 그대로 둔다.
  const OV_BREAK_HEAD = /\s+(\((?:지원대상|대상|인원|지원인원|지원금액|예산|집행|실적|수급자수|지원물품수|누적방문객|징수율|지원규모|사업량|주관|위탁기관|주관기관|참여기관)\))(?=\s)/g;
  function ovBodyHtml(text, label) {
    const s = escapeHtml(text);
    if (label !== '지원실적' && label !== '시행주체') return s;
    return s.replace(OV_BREAK_HEAD, '<br>$1');
  }

  // v1.4.34: 내역사업 구분 헤더 — '요약·내역'(overview_items)에서 label === '' 이고 본문이 내역사업명인 항목.
  // 전 사업 전수 확인 결과 label === ''은 4건(1452-303 2건: 내역사업명 소제목 / 3036-301 1건: 사업목적 설명 문장 + subs /
  // 1231-300 1건: body 없이 subs에 각괄호 표지) — 내역사업명 소제목(짧은 단일 본문, subs/groups/table 없음)만
  // [내역 N] 헤더로 렌더하고 나머지는 기존 일반 줄로 둔다.
  function ovIsSectHead(it) {
    if (!it || String(it.label || '') !== '') return false;
    const body = String(it.body || '').trim();
    if (!body || body.length > 40) return false;
    if (it.table) return false;
    if (Array.isArray(it.groups) && it.groups.length) return false;
    if (Array.isArray(it.subs) && it.subs.length) return false;
    return !/[.。]$/.test(body);
  }

  function renderOverview(items) {
    if (!Array.isArray(items) || items.length === 0) {
      els.sheetOverview.innerHTML = '<div class="ov-note">사업개요 내용이 없습니다.</div>';
      return;
    }
    let ovSectNo = 0;
    els.sheetOverview.innerHTML = items.map(it => {
      if (ovIsSectHead(it)) {
        ovSectNo += 1;
        return `<div class="ov-sect${ovSectNo > 1 ? ' ov-sect-next' : ''}" role="heading" aria-level="3"><span class="ov-sect-badge">[내역 ${ovSectNo}]</span><span class="ov-sect-title">${escapeHtml(String(it.body).trim())}</span></div>`;
      }
      const label = String(it.label || '');
      const labelHtml = label ? `<span class="ov-label">${escapeHtml(label)}</span>` : '';
      const bodyHtml = it.body ? `<div class="ov-body">${ovBodyHtml(it.body, label)}</div>` : '';
      const groups = Array.isArray(it.groups) ? it.groups : [];
      const groupsHtml = groups.length ? `<div class="ov-groups">${groups.map((g, gi) => renderOvGroup(g, gi)).join('')}</div>` : '';
      const tableHtml = it.table ? renderOvTable(it.table) : '';
      const subs = Array.isArray(it.subs) ? it.subs : [];
      const subsHtml = subs.map(s => {
        const txt = (typeof s === 'string') ? s : (s.t || '');
        const deep = (typeof s === 'object' && s.m && s.m !== 'ㅇ' && s.m !== '○' && s.m !== '◦');
        const nested = (typeof s === 'object' && s.table) ? renderOvTable(s.table).replace('class="ov-table"', 'class="ov-table ov-nested"') : '';
        const normTxt = txt.replace(/^\*\s+\*\s*/, '** ');
        const sm = normTxt.match(/^(\*+)\s*([\s\S]*)$/);
        if (sm && sm[2].trim()) {
          const lv2 = sm[1].length >= 2;
          return `<div class="ov-sub ov-sub-mk ov-sub-fn${lv2 ? ' ov-fn2' : ''}" style="${deep ? 'margin-left:10px' : ''}"><span class="ov-fn-mk">${escapeHtml(sm[1])}</span><span class="ov-fn-tx">${escapeHtml(sm[2])}</span></div>${nested}`;
        }
        const hasMk = /^\s*[□■▢▪◦○ㅇ①-⑳㉠-㉭\-–•·*※]/.test(txt);
        return `<div class="ov-sub${hasMk ? ' ov-sub-mk' : ''}" style="${deep ? 'margin-left:10px' : ''}">${escapeHtml(txt)}</div>${nested}`;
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

  // v1.4.39: '27년 주요내용(gov_plan) 안의 표 — d26/d27 은 표 앞 설명 줄만 담고,
  // 표는 행의 t26/t27 배열({title, unit, headers, align, rows, merges:[{c,r0,r1}], notes})로 그린다.
  // (1056-314 지역별 예산편성 현황 · 3064-308 대위변제금/보증료환급 산출표)
  function renderGovTable(tb) {
    if (!tb || !Array.isArray(tb.rows) || !tb.rows.length) return '';
    const headers = Array.isArray(tb.headers) ? tb.headers : [];
    const align = Array.isArray(tb.align) ? tb.align : [];
    let ncol = headers.length;
    tb.rows.forEach(r => { if (Array.isArray(r) && r.length > ncol) ncol = r.length; });
    const skip = {}, rsAt = {};
    (Array.isArray(tb.merges) ? tb.merges : []).forEach(mg => {
      const c = Number(mg.c), r0 = Number(mg.r0), r1 = Number(mg.r1);
      if (!(c >= 0 && c < ncol && r0 >= 0 && r1 > r0 && r1 < tb.rows.length)) return;
      rsAt[r0 + ':' + c] = r1 - r0 + 1;
      for (let r = r0 + 1; r <= r1; r++) skip[r + ':' + c] = 1;
    });
    const clsOf = (ci, isHead) => {
      const out = [];
      if (isHead) out.push('gc-tbl-h');
      if (align[ci] === 'r') out.push('num');
      else if (align[ci] === 'c' || isHead) out.push('ctr');
      else out.push('gc-tbl-l');
      return out.join(' ');
    };
    const thead = headers.length
      ? `<thead><tr>${headers.map((h, ci) => `<th class="${clsOf(ci, true)}">${escapeHtml(h)}</th>`).join('')}</tr></thead>`
      : '';
    const tbody = tb.rows.map((row, ri) => {
      const cells = (Array.isArray(row) ? row : []).map((cell, ci) => {
        if (skip[ri + ':' + ci]) return '';
        const txt = String(cell == null ? '' : cell);
        const total = (ri === tb.rows.length - 1 && /^(계|합계|소계)$/.test(txt.trim())) ? ' gc-tbl-total' : '';
        const rs = rsAt[ri + ':' + ci] ? ` rowspan="${rsAt[ri + ':' + ci]}"` : '';
        return `<td class="${clsOf(ci, false)}${total}"${rs}>${escapeHtml(txt)}</td>`;
      }).join('');
      return `<tr>${cells}</tr>`;
    }).join('');
    const title = tb.title ? `<span class="gc-tbl-title">${escapeHtml(tb.title)}</span>` : '';
    const unit = tb.unit ? `<span class="gc-tbl-unit">(${escapeHtml(tb.unit)})</span>` : '';
    const head = (title || unit) ? `<div class="gc-tbl-head">${title}${unit}</div>` : '';
    const notes = (Array.isArray(tb.notes) ? tb.notes : []).map(n => `<div class="gc-tbl-note">${escapeHtml(String(n))}</div>`).join('');
    return `<div class="gc-tbl">${head}<div class="gc-tbl-wrap"><table class="gc-tbl-t">${thead}<tbody>${tbody}</tbody></table></div>${notes}</div>`;
  }
  function renderGovTables(arr) {
    return (Array.isArray(arr) ? arr : []).map(renderGovTable).join('');
  }

  function renderGov(gp, proj) {

    // ===== v1.4.49: 이관 사업 도우미 =====
    const trNorm = s => String(s == null ? '' : s).replace(/\s+/g, '');
    function trOf(projCode, rowT) {
      const t = (stateData.tr26 || {})[projCode]; if (!t) return null;
      const k = trNorm(rowT);
      if (t.items && t.items[k]) return t.items[k];
      if (t.groups && t.groups[k]) return t.groups[k];
      return null;
    }
    function trBoxHtml(tr) {
      if (!tr || !Array.isArray(tr.lines) || !tr.lines.length) return '';
      const lines = tr.lines.map(l => `<div class="gc-tr-line">${escapeHtml(String(l))}</div>`).join('');
      const code = `<span class="gc-tr-code">(${escapeHtml(tr.srcCode)})</span>`;
      return `<div class="gc-tr-box">
        <div class="gc-tr-box-h"><span>이관 전 '26년 내역 · ${escapeHtml(tr.srcName)}${code}</span><span class="gc-tr-box-amt">${escapeHtml(tr.preText)}백만원</span></div>
        ${lines}
        <button type="button" class="gc-tr-src" data-tr-open="${escapeHtml(tr.srcCode)}">${escapeHtml(tr.srcName)}${code} 상세 보기 →</button>
      </div>`;
    }
    function trChipHtml(tr) {
      return `<button type="button" class="gc-tr-chip" data-tr-chip="1"><span class="gc-tr-ico" aria-hidden="true">↪</span>이관 전 ${escapeHtml(tr.preText)}</button>`;
    }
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
        if (/^\*\s*\*/.test(t)) return 34;
        if (/^\*/.test(t)) return 22;
        if (/^[·•∙※ㆍ･]/.test(t)) return 22;
        return prev;
      };
      return (arr, yr) => {
        const lines = [];
        (Array.isArray(arr) ? arr : []).forEach(x => { splitDetMarks(x).forEach(s => lines.push(s)); });
        return lines.map(t0 => {
          // '* *'처럼 사이가 띄어진 이중 별표는 '**'로 붙인다.
          const t = String(t0 == null ? '' : t0).replace(/^\*\s+\*\s*/, '** ');
          const px = pxFor(t, pad[yr]);
          pad[yr] = px;
          const sm = t.match(/^(\*+)\s*([\s\S]*)$/);
          if (sm && sm[2].trim()) {
            // 별표 보충 설명 줄: 앞 항목보다 한 단계 안으로 + 여러 줄일 때 텍스트 시작선에 맞추는 hanging indent
            return `<div class="gc-det gc-fn" style="padding-left:${px}px"><span class="gc-fn-mk">${escapeHtml(sm[1])}</span><span class="gc-fn-tx">${escapeHtml(sm[2])}</span></div>`;
          }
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
        || (Array.isArray(sr.t26) && sr.t26.length) || (Array.isArray(sr.t27) && sr.t27.length)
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
        const tr = trOf(proj && proj.code, r.t);
        if (tr) badgeHtml = `<span class="gc-badge diff-tr">이관</span>`;

        const d27 = Array.isArray(r.d27) ? r.d27 : [];
        const d26 = Array.isArray(r.d26) ? r.d26 : [];
        const t27 = Array.isArray(r.t27) ? r.t27 : [];
        const t26 = Array.isArray(r.t26) ? r.t26 : [];
        const subs = (it.subs || []).filter(subHasContent);
        const hasDetail = d27.length > 0 || d26.length > 0 || t27.length > 0 || t26.length > 0 || subs.length > 0 || Boolean(r.desc);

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
          const str = trOf(proj && proj.code, sr.t);
          const sd27 = Array.isArray(sr.d27) ? sr.d27 : [];
          const sd26 = Array.isArray(sr.d26) ? sr.d26 : [];
          const st27 = Array.isArray(sr.t27) ? sr.t27 : [];
          const st26 = Array.isArray(sr.t26) ? sr.t26 : [];
          const sv26Txt = amtOf(sr.v26);
          const sv27Txt = amtOf(sr.v27);
          const sname = ((sr.m || '') + ' ' + (sr.t || '')).trim();
          const sd27Html = (sd27.length ? detHtml(sd27, 27) : '') + (st27.length ? renderGovTables(st27) : '');
          const sd26Html = (sd26.length ? detHtml(sd26, 26) : '') + (st26.length ? renderGovTables(st26) : '');
          // '27년 금액도 '27년 내역도 없는 '26년 전용 행은 '27년 목록에서 빼고 '26년 내역 쪽에만 둔다.
          // ('27년 자리에 '26년 금액이 대신 찍히던 문제)
          if (!sv27Txt && !sd27.length && !st27.length) {
            if (sname || sd26.length || st26.length) {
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
            ${hasHead ? `<div class="gcs-top"><span class="gcs-namewrap"><span>${escapeHtml(sname)}</span>${sPill}${str && str.lines ? ' ' + trChipHtml(str) : ''}</span>${samt ? `<span class="gcs-amt">${escapeHtml(samt)}</span>` : ''}</div>` : ''}
            ${sNovMeta}
            ${hasMeta ? `<div class="gc-meta">'26년 ${escapeHtml(sv26Txt)}${sd ? ` · <span class="${sd.cls}">${sd.text}</span>` : ''}</div>` : (str && str.lines && sv27Txt ? `<div class="gc-meta">'26년 ${escapeHtml(sv26Txt || '-')} → '27년 ${escapeHtml(sv27Txt)}</div>` : '')}
            ${sd27Html}
          </div>`);
          if (sd26.length || st26.length) {
            subs26.push(`${sname ? `<div class="gc-sub-h26">${escapeHtml(sname)}</div>` : ''}${sd26Html}${str && str.lines ? trBoxHtml(str) : ''}`);
          }
        });
        // 카드 안의 모든 '27년 설명(카드 → 하위 행 순)이 끝난 뒤에 '26년 내역을 카드당 한 번만 연다.
        const has27Det = d27.length > 0 || t27.length > 0 || subs.some(sr => (Array.isArray(sr.d27) && sr.d27.length) || (Array.isArray(sr.t27) && sr.t27.length));
        const d26Parts = [];
        if (d26.length) d26Parts.push(detHtml(d26, 26));
        if (t26.length) d26Parts.push(renderGovTables(t26));
        d26Parts.push(...subs26);
        const has26Det = d26Parts.length > 0;
        const det27Block = has27Det
          ? `<div class="gc-dets"><div class="gc-sec-label">'27년 내역</div>${detHtml(d27, 27)}${renderGovTables(t27)}${subs27.join('')}</div>`
          : subs27.join('');
        const trBox = (tr && tr.lines) ? trBoxHtml(tr) : '';
        const det26Block = !has26Det ? ''
          : (has27Det
            ? `<details class="gc-more"><summary>'26년 내역 보기</summary><div class="gc-dets">${d26Parts.join('')}${trBox}</div></details>`
            : `<div class="gc-dets"><div class="gc-sec-label">'26년 내역</div>${d26Parts.join('')}${trBox}</div>`);
        let meta26Html = `'26년 ${escapeHtml(r.v26 || '-')} → '27년 ${escapeHtml(r.v27 || '-')}`;
        if (tr && tr.lines) meta26Html = `'26년 ${escapeHtml(r.v26 || '-')} ${trChipHtml(tr)} → '27년 ${escapeHtml(r.v27 || '-')}`;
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
            <span class="gc-meta">${meta26Html}</span>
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
      const rt27 = Array.isArray(root.t27) ? root.t27 : [];
      const rt26 = Array.isArray(root.t26) ? root.t26 : [];
      if (rd27.length || rd26.length || rt27.length || rt26.length) {
        const detHtml = makeDetHtml();
        const has27R = rd27.length > 0 || rt27.length > 0;
        const b27 = has27R ? `<div class="gc-dets"><div class="gc-sec-label">'27년 내역</div>${detHtml(rd27, 27)}${renderGovTables(rt27)}</div>` : '';
        const b26Body = `${detHtml(rd26, 26)}${renderGovTables(rt26)}`;
        const b26 = (rd26.length || rt26.length)
          ? (has27R
            ? `<details class="gc-more"><summary>'26년 내역 보기</summary><div class="gc-dets">${b26Body}</div></details>`
            : `<div class="gc-dets"><div class="gc-sec-label">'26년 내역</div>${b26Body}</div>`)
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

  // 상세 본문 서술 줄 — 별표 보충 설명 줄(*, **)은 앞 항목보다 한 단계 안으로 들여쓰고,
  // 줄이 바뀌어도 글자가 텍스트 시작선에 맞도록 marker와 텍스트를 flex로 나눈다(hanging indent).
  function detailLinesHtml(lines) {
    return (lines || []).map(raw => {
      const s = String(raw == null ? '' : raw).replace(/^\*\s+\*\s*/, '** ');
      const m = s.match(/^(\*+)\s*([\s\S]*)$/);
      if (m && m[2].trim()) {
        const lv2 = m[1].length >= 2;
        return `<div class="blk-p blk-fn${lv2 ? ' blk-fn2' : ''}"><span class="blk-fn-mk">${escapeHtml(m[1])}</span><span class="blk-fn-tx">${escapeHtml(m[2])}</span></div>`;
      }
      return `<div class="blk-p">${escapeHtml(s)}</div>`;
    }).join('');
  }

  // ---- 4. 외부 지적사항·평가결과: 지적+조치 한 카드 묶음 · 출처 그룹 · 그룹 헤더 ----
  const EXT_ACT_BADGE_RE = /^(?:후속\s*)?조치\s*(?:사항|내용|결과)?\s*\d*$|^대응$/;
  const EXT_HEADING_KEEP_RE = /^(?:해당\s*(?:사항\s*)?없음|내용)$/;
  const EXT_SRC_HEAD_RE = /(검토\s*보고서|분석\s*보고서|결산|예산\s*\(?안\)?|국정감사|부대의견|회계연도|감사\s*결과)/;

  // "- (지적) ...", "-  (조치결과) ...", "- 지적사항 : ...", "- (대응) ..." 처럼 목록 기호 뒤에 붙은 지적/조치 배지
  function extBadgeLine(s) {
    const m = s.match(/^[-–·•※▪‧･*]?\s*\((지적사항|지적(?:\s*\d+)?|조치(?:사항|내용|결과)?(?:\s*\d+)?|후속\s*조치(?:\s*\d+)?|대응)\)\s*([\s\S]*)$/);
    if (m) return { badge: m[1].replace(/\s+/g, ' ').trim(), rem: String(m[2] || '').replace(/^[:：]\s*/, '') };
    const m2 = s.match(/^[-–·•※▪‧･*]?\s*(지적사항|지적|조치사항|조치내용|조치결과|후속조치|조치|대응)\s*[:：]\s*([\s\S]*)$/);
    if (m2) return { badge: m2[1].trim(), rem: String(m2[2] || '').trim() };
    return null;
  }

  function extIsHeadingItem(it) {
    return !it.paras.length && !it.grade && !it.meta && !EXT_HEADING_KEEP_RE.test(it.badge);
  }

  function extBuildItems(lines) {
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
      // 목록 기호 + (지적)/(조치)/(후속조치)/(조치내용)/(조치결과)/(대응) 배지 또는 "지적사항 :" 꼴 → 새 카드
      const bl = extBadgeLine(s);
      if (bl) { newItem(bl.badge, bl.rem, ''); return; }
      // ①~⑳, 1) 등 번호 매김 줄: 제목:내용 또는 짧은 소제목이면 배지로
      const cm = s.match(/^(?:([ㅇ○◦●ο])\s*|(o)(?=\s|\(|<)\s*)([\s\S]*)$/);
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
      // 괄호만으로 된 줄: 소제목 배지 (출처·평가 시기 머리글)
      const bhOnly = extBracketHead(s);
      if (bhOnly && !bhOnly.rem && bhOnly.head && bhOnly.head.length <= 60) {
        const hp = extHeadParts(bhOnly.head);
        cur = { badge: hp.badge, grade: '', meta: hp.meta, paras: [] };
        items.push(cur);
        return;
      }
      // 번호 줄(① 정부 사업평가 : … / ② 국회 지적사항 / 1) 국회…)
      const nm = s.match(/^(?:[①-⑳➀-➉]|\d+\))\s*([\s\S]+)$/);
      if (nm) {
        const rest = nm[1].trim();
        const ct = extSplitColonTitle(rest);
        if (ct) { newItem(ct.title, ct.body, ''); return; }
        if (extIsHeading(rest)) { cur = { badge: rest, grade: '', meta: '', paras: [] }; items.push(cur); return; }
      }
      // 별표 보충 설명 줄(*, ** …) — '* *'처럼 사이가 띄어진 이중 별표는 '**'로 붙여 한 줄로 본다.
      const sStar = s.replace(/^\*\s+\*\s*/, '** ');
      const mStar = sStar.match(/^(\*+)\s*([\s\S]*)$/);
      if (mStar) {
        const it = ensure();
        it.paras.push({ li: true, mk: mStar[1], text: mStar[2].trim(), lv2: false, fn: Math.min(mStar[1].length, 2) });
        return;
      }
      // 불릿(-, ·, ※, ‧ …)
      const m2 = s.match(/^([-–·•※▪‧･])\s*([\s\S]*)$/);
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

    // 지적 카드 바로 뒤의 조치 배지(들)는 카드 안 '↳ (조치)' 블록으로 묶고, 빈 제목 카드는 그룹 헤더로
    const out = [];
    let finder = null;
    items.forEach(it => {
      if (extIsHeadingItem(it)) { out.push({ kind: 'head', badge: it.badge }); finder = null; return; }
      if (EXT_ACT_BADGE_RE.test(it.badge) && finder) {
        (finder.acts = finder.acts || []).push({ badge: it.badge, grade: it.grade, meta: it.meta, paras: it.paras });
        return;
      }
      out.push(it);
      finder = EXT_ACT_BADGE_RE.test(it.badge) ? null : it;
    });
    return out;
  }

  function renderExternalLines(lines) {
    const segments = [];
    let seg = { src: '', lines: [] };
    (lines || []).forEach(l => {
      const m = String(l || '').match(/^〔출처〕\s*(.*)$/);
      if (m) {
        if (seg.lines.length || seg.src) segments.push(seg);
        seg = { src: m[1].trim(), lines: [] };
      } else seg.lines.push(l);
    });
    if (seg.lines.length || seg.src) segments.push(seg);

    const bodyHtml = paras => paras.map(p => {
      if (typeof p === 'string') return `<div class="ext-p">${escapeHtml(p)}</div>`;
      if (p.li) {
        return `<div class="ext-li${p.lv2 ? ' ext-li-lv2' : ''}${p.fn ? ' ext-li-fn' + (p.fn >= 2 ? '2' : '') : ''}"><span class="ext-li-mk">${escapeHtml(p.mk)}</span><span>${escapeHtml(p.text)}</span></div>`;
      }
      return `<div class="ext-p">${escapeHtml(p.text)}</div>`;
    }).join('');

    const itemsHtml = items => items.map(it => {
      if (it.kind === 'head') {
        if (EXT_SRC_HEAD_RE.test(it.badge)) {
          return `<div class="ext-src-head"><span class="ext-src-chip">출처</span><span class="ext-src-text">${escapeHtml(it.badge)}</span></div>`;
        }
        return `<div class="ext-group-head">${escapeHtml(it.badge)}</div>`;
      }
      /* v1.4.42: 통합 재정사업 성과평가 결과 등급 색 */
      const gradeTone = /^\s*(감액|폐지[·・\s]?통합)\s*$/.test(it.grade || '') ? ' tone-down'
        : /^\s*사업개선\s*$/.test(it.grade || '') ? ' tone-improve'
        : /^\s*정상추진\s*$/.test(it.grade || '') ? ' tone-ok' : '';
      const head = `<div class="ext-head"><span class="ext-badge">${escapeHtml(it.badge)}</span>${it.grade ? `<span class="ext-grade${gradeTone}">${escapeHtml(it.grade)}</span>` : ''}${it.meta ? `<span class="ext-meta">${escapeHtml(it.meta)}</span>` : ''}</div>`;
      const body = it.paras.length ? `<div class="ext-body">${bodyHtml(it.paras)}</div>` : '';
      const acts = (it.acts && it.acts.length) ? it.acts.map(a => {
        const ah = `<div class="ext-act-head"><span class="ext-act-arrow">↳</span><span class="ext-act-badge">(${escapeHtml(a.badge || '조치')})</span>${a.grade ? `<span class="ext-grade">${escapeHtml(a.grade)}</span>` : ''}${a.meta ? `<span class="ext-meta">${escapeHtml(a.meta)}</span>` : ''}</div>`;
        const ab = a.paras.length ? `<div class="ext-act-body">${bodyHtml(a.paras)}</div>` : '';
        return `<div class="ext-act">${ah}${ab}</div>`;
      }).join('') : '';
      return `<div class="ext-item">${head}${body}${acts}</div>`;
    }).join('');

    let html = '';
    segments.forEach(sg => {
      const inner = itemsHtml(extBuildItems(sg.lines));
      if (!inner && !sg.src) return;
      if (sg.src) {
        html += `<div class="ext-group"><div class="ext-src-head"><span class="ext-src-chip">출처</span><span class="ext-src-text">${escapeHtml(sg.src)}</span></div><div class="ext-list">${inner}</div></div>`;
      } else {
        html += `<div class="ext-list">${inner}</div>`;
      }
    });
    return `<div class="ext-wrap">${html}</div>`;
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
      let prevRealVals = [];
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
        const title = String(r.t || r.lk || '').trim();
        const mk = r.m || '';
        // 라벨이 비고 값 칸이 모두 빈칸·'-'뿐인 행은 값 행으로 그리지 않는다(산출근거 서브행은 그대로 유지).
        const hasAnyVal = infos.some(inf => inf.vals.length > 0 || inf.subvals.length > 0);
        const realVals = [];
        infos.forEach(inf => inf.vals.forEach(v => { const s = String(v).trim(); if (!/^-+$/.test(s)) realVals.push(s); }));
        const hasRealVal = realVals.length > 0 || infos.some(inf => inf.subvals.length > 0);
        const hasVal = hasAnyVal && (hasRealVal || title.length > 0);
        if (hasVal && title.length > 0) {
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
          prevRealVals = realVals;
        } else {
          // 라벨이 없는 행(값 칸이 빈칸·'-'뿐이거나, 라벨 없이 값만 있는 행)은 값 행으로 그리지 않고
          // 산출근거 서브행 하나로 합친다. 라벨 없는 값 행의 값(바로 위 값 행과 겹치지 않는 것)은 열 라벨 뱃지와 함께 붙인다.
          const items = notes.map(x => ({ i: x.i, lines: x.lines.slice() }));
          const allDup = realVals.length > 0 && realVals.every(v => prevRealVals.indexOf(v) >= 0);
          if (hasAnyVal && !title && !allDup) {
            infos.forEach((inf, i) => {
              inf.vals.forEach(v => { const s = String(v).trim(); if (!/^-+$/.test(s)) items.push({ i, lines: [s] }); });
              inf.subvals.forEach(v => { const s = String(v).trim(); if (s) items.push({ i, lines: [s] }); });
            });
          }
          if (items.length) {
            const same = title && title === prevTitle;
            const lead = same ? '' : `${mk ? mk + ' ' : ''}${title}`.trim();
            bodyParts.push(calcNoteRowHtml(items, shortLabels, n, lead));
          }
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
        const hasNoneWord = /해당\s*(?:사항\s*)?없음/.test(title);
        return `<details class="blk"><summary>${title}${hasNoneWord ? '' : '<span class="blk-badge">해당없음</span>'}</summary></details>`;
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
          inner += `<div class="blk-lines">${detailLinesHtml(b.lines)}</div>`;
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
      if (proj.budget_26_note) lines.push(`<div>${escapeHtml(proj.budget_26_note)}</div>`);
    } else {
      const pages = (proj.pdf_end && proj.pdf_start) ? (proj.pdf_end - proj.pdf_start + 1) : (proj.pdf_pages || null);
      if (proj.printed_page) lines.push(`<div>세부설명자료 원문: <b>${escapeHtml(proj.printed_page)}쪽</b>${proj.pdf_start ? ` (PDF ${escapeHtml(proj.pdf_start)}~${escapeHtml(proj.pdf_end)}쪽${pages ? ', ' + escapeHtml(pages) + '쪽' : ''})` : ''}</div>`);
      if (proj.gov_page) lines.push(`<div>3. '27년 주요내용: <b>${escapeHtml(proj.gov_page)}쪽</b></div>`);
    }
    if (!isEx && lite.dup && proj.budget_26_note) lines.push(`<div>${escapeHtml(proj.budget_26_note)}</div>`);
    els.sheetSource.innerHTML = `<div class="src-box">${lines.length ? lines.join('') : '쪽번호 정보 없음'}</div>`;
    if (els.pdfActionRow) els.pdfActionRow.style.display = '';
    els.sheetMemoSource.innerHTML = isEx
      ? `<div>${lines.join('')}</div><div style="margin-top:6px">개별 사업 원문 PDF 없음</div>`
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
      case 'loan': return els.loanBackdrop;
      case 'yeta': return els.yetaBackdrop;
      case 'agenda': return els.agendaBackdrop;
      case 'totalcost': return els.totalCostBackdrop;
      case 'program': return els.programBackdrop;
      case 'outsource': return els.outsourceBackdrop;
      case 'youthjobs': return els.youthJobsBackdrop;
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
    else if (name === 'loan') rawCloseLoan();
    else if (name === 'yeta') rawCloseYeta();
    else if (name === 'agenda') rawCloseAgenda();
    else if (name === 'totalcost') rawCloseTotalCost();
    else if (name === 'program') rawCloseProgram();
    else if (name === 'outsource') rawCloseOutsource();
    else if (name === 'youthjobs') rawCloseYouthJobs();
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
    const prevFilter = normalizeFilter(activeFilter);
    activeFilter = normalizeFilter(btn.dataset.filter);
    if (activeFilter !== 'eval' || prevFilter !== 'eval') evalResult = 'all';
    els.filterChips.querySelectorAll('.chip').forEach(c => {
      c.setAttribute('aria-pressed', c === btn ? 'true' : 'false');
    });
    syncFilterModeUi();
    renderDeptChips();
    renderList();
    updateResetButton();
  });
  // '통합평가' 현황 카드의 결과 버튼(전체·사업개선·감액·정상추진) → 아래 목록을 그 결과만 표시
  if (els.filterSummary) els.filterSummary.addEventListener('click', e => {
    const btn = e.target.closest('[data-ev-result]');
    if (!btn || !isEvalMode()) return;
    evalResult = btn.dataset.evResult || 'all';
    renderEvalSummary();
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
    openProject(row.dataset.code, row.dataset.name, row.dataset.pdf || '', { account: row.dataset.account || '' });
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
    else if (f === 'new') parts.push('신규');
    else if (f === 'eval') parts.push(evalResult === 'all' ? '통합평가' : '통합평가 ' + evalResult);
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
    if (isNewMode() && overlayFilterOn) {
      // 신규 모드 검색: 신규사업 카드 안에서만 검색한다.
      const nd = newProjectsData();
      if (!nd) {
        searchOverlay.countText.textContent = '신규사업 목록을 불러오는 중...';
        searchOverlay.list.innerHTML = '';
        loadNewProjectsAndRender();
        return;
      }
      const allNew = nd.items || [];
      if (!qNoSpace) {
        searchOverlay.countText.textContent = `신규사업 ${allNew.length}건 중 검색어를 입력해 주세요.`;
        searchOverlay.list.innerHTML = '';
        return;
      }
      const matchedNew = sortNewItems(allNew.filter(it => newItemPassesFilters(it, qNoSpace)), els.sortSelect.value);
      searchOverlay.countText.textContent = `신규사업 검색 결과 ${matchedNew.length}건`;
      searchOverlay.list.innerHTML = matchedNew.length
        ? matchedNew.map(newCardHtml).join('')
        : `<div class="empty">일치하는 신규사업이 없어요.</div>`;
      return;
    }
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
    openProject(code, name, pdf, { account: row.dataset.account || '' });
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

  // v1.4.31 메인 카드 시안 2 — 회계·기금 짧은 표기(4글자 톤: 미래기금·산재기금·고보기금)
  const ACCOUNT_MAIN_LABEL = {
    '일반회계': '일반회계',
    '고용보험기금': '고보기금',
    '산재보험기금': '산재기금',
    '임금채권보장기금': '임채기금',
    '장애인고용기금': '장애기금',
    '장애인고용촉진및직업재활기금': '장애기금',
    '미래대응기금': '미래기금',
    '자원안보기금': '자원기금',
    '근로복지진흥기금': '근복기금',
    '지역균형발전특별회계': '지특회계',
    '지역균형발전특별회계(지원계정)': '지특회계',
    '고등·평생교육지원특별회계': '고평회계',
    '석면피해구제기금': '석면기금',
    '기후대응기금': '기후기금',
    '기타': '기타',
  };
  function accountMainLabel(acct) {
    const a = String(acct || '').trim();
    if (!a) return '';
    if (ACCOUNT_MAIN_LABEL[a]) return ACCOUNT_MAIN_LABEL[a];
    if (a.indexOf('지역균형발전') === 0) return '지특회계';
    if (a.indexOf('산재') === 0 || a.indexOf('산업재해') === 0) return '산재기금';
    if (a.indexOf('고용보험') === 0) return '고보기금';
    if (a.indexOf('임금채권') === 0) return '임채기금';
    if (a.indexOf('장애인고용') === 0) return '장애기금';
    if (a.indexOf('미래') === 0) return '미래기금';
    if (a.indexOf('자원') === 0) return '자원기금';
    if (a.indexOf('근로복지') === 0) return '근복기금';
    if (a.indexOf('석면') === 0) return '석면기금';
    if (a.indexOf('기후') === 0) return '기후기금';
    if (a.indexOf('일반회계') === 0) return '일반회계';
    if (a.indexOf('고등') === 0 || a.indexOf('평생교육') === 0) return '고평회계';
    if (a.indexOf('특별회계') >= 0) return '특별회계';
    return a.length > 5 ? a.slice(0, 4) : a;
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
    loan: () => openLoanModal(),
    yeta: () => openYetaModal(),
    agenda: () => openAgendaModal(),
    totalcost: () => openTotalCostModal(),
    outsource: () => openOutsourceModal(),
    youthjobs: () => openYouthJobsModal(),
  };
  const EXTRA_REFS = ((window.BudgetFunds && window.BudgetFunds.EXTRA_REFS) || []).map(r => Object.assign({}, r, { open: EXTRA_REF_OPENERS[r.id] || (() => {}) }));

  // 추가참고 메뉴는 주제 3묶음 × 2열 컴팩트 그리드로 깐다(v1.4.20). 각 항목의 group 은 EXTRA_REFS 데이터에 있다.
  // v1.4.21(#16835): 주제 3묶음(📊 재정·예산 총괄 / 🔍 사업·제도 비교 / 📋 기타) × 각 4개, 2열 그리드.
  const EXTRA_GROUPS = [
    { id: 'finance', title: '📊 재정·예산 총괄' },
    { id: 'compare', title: '🔍 사업·제도 비교' },
    { id: 'etc', title: '📋 기타' },
  ];
  function renderExtraRefMenu() {
    if (els.openExtraRefBtn) {
      els.openExtraRefBtn.innerHTML = `<span class="hero-btn-emoji" aria-hidden="true">👀</span><span class="hero-btn-label">추가참고 ${EXTRA_REFS.length}</span><span class="hero-btn-arrow" aria-hidden="true">›</span>`;
      els.openExtraRefBtn.setAttribute('aria-label', `추가참고 자료 ${EXTRA_REFS.length}개 보기`);
    }
    if (els.extraRefSub) els.extraRefSub.textContent = `참고 자료 ${EXTRA_REFS.length}개 · 주제별 3묶음 · 2열 카드`;
    if (els.extraRefList) {
      const cardHtml = r => `
        <button type="button" class="xr-row" data-ref="${escapeHtml(r.id)}">
          <span class="xr-row-main">
            <span class="xr-row-title">${escapeHtml(r.title)}</span>
            <span class="xr-row-sub">${escapeHtml(r.sub)}</span>
          </span>
          <span class="xr-row-go" aria-hidden="true">›</span>
        </button>`;
      els.extraRefList.innerHTML = EXTRA_GROUPS.map(g => {
        const items = EXTRA_REFS.filter(r => r.group === g.id);
        if (!items.length) return '';
        return `<section class="xr-group" data-group="${g.id}">
          <div class="xr-group-head"><span class="xr-group-title">${g.title}</span><span class="xr-group-n">${items.length}</span></div>
          <div class="xr-grid">${items.map(cardHtml).join('')}</div>
        </section>`;
      }).join('');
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

  // v1.4.39: 국회 심의 증감 하위 설명 줄 구분 — 괄호 밖 콜론(:) 앞은 머리말, 뒤(또는 콜론 없는 설명)의
  // 괄호 밖 쉼표(,) 목록은 주요 내역 단위 • 줄로 나눈다. 금액 천 단위 쉼표('124,236')는 공백이 없어 자르지 않는다.
  function congressNoteParts(note) {
    const s = String(note == null ? '' : note).trim();
    if (!s) return { head: '', items: [] };
    const splitTop = (str, ch) => {
      const out = []; let depth = 0, cur = '';
      for (let i = 0; i < str.length; i++) {
        const c = str[i];
        if (c === '(' || c === '[') depth++;
        else if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
        if (depth === 0 && c === ch && (ch !== ',' || /\s/.test(str[i + 1] || ' '))) {
          out.push(cur.trim()); cur = '';
        } else cur += c;
      }
      out.push(cur.trim());
      return out.filter(x => x);
    };
    const colon = splitTop(s, ':');
    const head = colon.length > 1 ? colon.shift() : '';
    const rest = colon.join(' : ');
    const items = splitTop(rest, ',').map(x => x.trim()).filter(x => x);
    return { head, items };
  }
  function congressNoteHtml(it) {
    if (!it || !it.note) return '';
    const p = congressNoteParts(it.note);
    const src = it.source ? `<div class="cg-note-src">${escapeHtml(it.source)}</div>` : '';
    if (p.items.length <= 1 && !p.head) {
      return `<div class="cg-row-note">${escapeHtml(it.note)}${it.source ? ` <span style="white-space:nowrap">(${escapeHtml(it.source)})</span>` : ''}</div>`;
    }
    const head = p.head ? `<div class="cg-note-head">${escapeHtml(p.head)}</div>` : '';
    const items = p.items.map(x => `<div class="cg-note-item"><span class="cg-note-bul" aria-hidden="true">•</span><span class="cg-note-tx">${escapeHtml(x)}</span></div>`).join('');
    return `<div class="cg-row-note cg-note-split">${head}<div class="cg-note-list">${items}</div>${src}</div>`;
  }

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
    const note = congressNoteHtml(it);
    const attr = isMatched
      ? `data-code="${escapeHtml(it.code)}" data-name="${escapeHtml(it.pname)}" data-pdf="${escapeHtml(it.pdf_file || '')}"`
      : '';
    return `<button type="button" class="cg-row${isMatched ? '' : ' static'}" ${attr}>
      <div class="cg-row-main">
        <div class="cg-row-name">${escapeHtml(pname)}</div>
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
      congressModal.sub.textContent = `증액 ${inc.length}건 +${fmtEokNum(incSum * 100)}억 · 감액 ${dec.length}건 △${fmtEokNum(Math.abs(decSum) * 100)}억 · 전남광주 이관 ${trCodes.size}개 사업 별도`;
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
          : '';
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
      : '';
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
    if (els.futureFundTitle) els.futureFundTitle.textContent = `🚀 미래대응기금 ${items.length}개 사업`;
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
    html += `<div class="s26-foot">※ 카드를 누르면 사업별 지원 내용·산출근거가 펼쳐집니다.</div>`;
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

  // ---------------------------------------------------------------- 우리부 융자 사업 비교표 (v1.4.17)
  function rawCloseLoan() { if (els.loanBackdrop) els.loanBackdrop.classList.remove('open'); }
  function closeLoan() { requestCloseOverlay('loan', rawCloseLoan); }
  if (els.closeLoanBtn) els.closeLoanBtn.addEventListener('click', closeLoan);
  if (els.loanBackdrop) els.loanBackdrop.addEventListener('click', e => {
    if (e.target === els.loanBackdrop) closeLoan();
  });
  function openLoanModal(opts) {
    if (!els.loanBackdrop) return;
    els.loanBackdrop.classList.add('open');
    syncExtraXScroll();
    if (!(opts && opts.noHistory)) pushOverlay('loan');
  }

  // ---------------------------------------------------------------- 고용노동부 예타 조사(면제) 요구 현황 (v1.4.17)
  function rawCloseYeta() { if (els.yetaBackdrop) els.yetaBackdrop.classList.remove('open'); }
  function closeYeta() { requestCloseOverlay('yeta', rawCloseYeta); }
  if (els.closeYetaBtn) els.closeYetaBtn.addEventListener('click', closeYeta);
  if (els.yetaBackdrop) els.yetaBackdrop.addEventListener('click', e => {
    if (e.target === els.yetaBackdrop) closeYeta();
  });
  function openYetaModal(opts) {
    if (!els.yetaBackdrop) return;
    els.yetaBackdrop.classList.add('open');
    syncExtraXScroll();
    if (!(opts && opts.noHistory)) pushOverlay('yeta');
  }

  // ---------------------------------------------------------------- '27년 국정과제 관련 예산 (v1.4.19)
  function rawCloseAgenda() { if (els.agendaBackdrop) els.agendaBackdrop.classList.remove('open'); }
  function closeAgenda() { requestCloseOverlay('agenda', rawCloseAgenda); }
  if (els.closeAgendaBtn) els.closeAgendaBtn.addEventListener('click', closeAgenda);
  if (els.agendaBackdrop) els.agendaBackdrop.addEventListener('click', e => {
    if (e.target === els.agendaBackdrop) closeAgenda();
  });
  function openAgendaModal(opts) {
    if (!els.agendaBackdrop) return;
    els.agendaBackdrop.classList.add('open');
    applyAgendaFilter();
    syncExtraXScroll();
    if (!(opts && opts.noHistory)) pushOverlay('agenda');
  }
  // 국정과제 필터 칩 + 키워드 검색: 표 행(.ag-row)과 그룹 헤더 행(.ag-grow)을 같은 조건으로 숨긴다
  function applyAgendaFilter() {
    const ov = els.agendaBackdrop;
    if (!ov) return;
    const chip = ov.querySelector('.ag-chip[aria-pressed="true"]');
    const g = chip ? chip.dataset.g : 'all';
    const inp = document.getElementById('agSearch');
    const q = (inp && inp.value ? inp.value : '').trim().toLowerCase().replace(/\s+/g, '');
    const shownBy = {};
    ov.querySelectorAll('.ag-row[data-ag-row]').forEach(tr => {
      const gg = tr.dataset.g;
      const ok = (g === 'all' || gg === g) && (!q || (tr.dataset.s || '').indexOf(q) !== -1);
      tr.hidden = !ok;
      if (ok) shownBy[gg] = (shownBy[gg] || 0) + 1;
    });
    ov.querySelectorAll('[data-ag-grow]').forEach(tr => { tr.hidden = !(shownBy[tr.dataset.agGrow] > 0); });
    let shown = 0;
    Object.keys(shownBy).forEach(k => { shown += shownBy[k]; });
    const wrap = ov.querySelector('.ag-wrap');
    const total = wrap ? Number(wrap.dataset.agTotal) || 0 : 0;
    const cnt = document.getElementById('agCount');
    if (cnt) cnt.innerHTML = '표시 <b>' + shown + '</b> / ' + total + '건';
    const empty = document.getElementById('agEmpty');
    if (empty) empty.hidden = shown > 0;
    const clr = document.getElementById('agSearchClear');
    if (clr) clr.hidden = !(inp && inp.value);
    const sel = document.getElementById('agSel');
    if (sel) {
      const cur = ov.querySelector('.ag-chip[data-g="' + g + '"]');
      sel.textContent = cur ? (cur.dataset.sel || '') : '';
    }
    syncExtraXScroll();
  }
  (function initAgendaFilter() {
    const ov = els.agendaBackdrop;
    if (!ov) return;
    const inp = document.getElementById('agSearch');
    if (inp) inp.addEventListener('input', applyAgendaFilter);
    ov.addEventListener('click', e => {
      const chip = e.target.closest('.ag-chip[data-g]');
      if (chip) {
        ov.querySelectorAll('.ag-chip[data-g]').forEach(c => c.setAttribute('aria-pressed', c === chip ? 'true' : 'false'));
        applyAgendaFilter();
        return;
      }
      if (e.target.closest('#agSearchClear')) {
        const i2 = document.getElementById('agSearch');
        if (i2) { i2.value = ''; try { i2.focus(); } catch (_) {} }
        applyAgendaFilter();
      }
    });
  })();

  // ---------------------------------------------------------------- 총사업비 관리대상 사업 리스트 (v1.4.19)
  function rawCloseTotalCost() { if (els.totalCostBackdrop) els.totalCostBackdrop.classList.remove('open'); }
  function closeTotalCost() { requestCloseOverlay('totalcost', rawCloseTotalCost); }
  if (els.closeTotalCostBtn) els.closeTotalCostBtn.addEventListener('click', closeTotalCost);
  if (els.totalCostBackdrop) els.totalCostBackdrop.addEventListener('click', e => {
    if (e.target === els.totalCostBackdrop) closeTotalCost();
  });
  function openTotalCostModal(opts) {
    if (!els.totalCostBackdrop) return;
    els.totalCostBackdrop.classList.add('open');
    syncExtraXScroll();
    if (!(opts && opts.noHistory)) pushOverlay('totalcost');
  }

  // ---------------------------------------------------------------- '27년 예산 프로그램별 현황 — 인터랙티브 벤다이어그램 (v1.4.20)
  // 원문: attachments/2026-12-28/프로그램별 현황-557b3673….hwpx (참고 4 · ‘27년 예산 프로그램별 현황, 단위: 억원)
  // 8개 프로그램을 정책 영역 클러스터(겹치는 원)·미래기금 이관 흐름과 함께 보여 주고,
  // 원/카드/표를 누르면 아래 상세가 해당 프로그램 집중 카드로 바뀐다. 재클릭·전체 보기 칩 → 8개 전체 비교로 복귀.
  const PROGRAM_DATA = VISUAL.PROGRAM_DATA || { unit: '억원', src: '', total: { b26: 0, b27: 0, diff: 0, pct: 0 }, domains: [], nodes: [], transferTotal: 0 };
  // ---------------------------------------------------------------- '27년 고용노동부 예산구조 — 첫 번째 탭 (v1.4.23 · SVG 흐름도 개편)
  // 정본: documents/budget-structure-2027/고용노동부_예산구조_27년정본.hwpx (1쪽 구조도 · 2쪽 수정 내역 메모 표)
  //       tmp/final_brick_work/index_new.json 의 budget_27_final (2026.12.21 국회확정)
  // 총규모 → 1차 분기(성질별: 주요사업비 · 인건비 · 기본경비, 굵기 차등 연결선) → 총지출 기준 보조 스트립(의무/재량 · 일자리/비일자리)
  // → 2차 분기(재원: 예산 11.9% ↔ 기금 88.1%, 비중 그대로의 생키 밴드) → 3차 노드(9개 회계·기금).
  // SVG 노드와 바로 아래 컴팩트 카드를 누르면 계정 상세(주요사업 목록 + 여유자금운용 * 각주)가 열린다.
  const BUDGET_STRUCTURE_DATA = VISUAL.BUDGET_STRUCTURE_DATA || { unit: '억원', total: { eok: 0, label: '', sub: '' }, l1: [], l2: [], l3: [], groups: [], maxAcct: 0 };
  let bsSel = null;

  function bsAcct(id) {
    for (const g of BUDGET_STRUCTURE_DATA.groups) {
      const a = g.accounts.find(x => x.id === id);
      if (a) return a;
    }
    return null;
  }
  function bsPct(v) {
    const n = Number(v) || 0;
    return (Math.round(n * 10) / 10).toFixed(1) + '%';
  }
  function bsFlowDefs(pfx) {
    const D = BUDGET_STRUCTURE_DATA;
    const items = [];
    D.l1.forEach(it => items.push({ k: it.id, c1: it.c1, c2: it.c2 }));
    D.l3.forEach(it => items.push({ k: it.id, c1: it.c1, c2: it.c2 }));
    D.groups.forEach(g => g.accounts.forEach(a => items.push({ k: a.id, c1: a.c1, c2: a.c2 })));
    return '<defs>'
      + '<linearGradient id="bsg-' + pfx + '-total" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2563EB"/><stop offset="1" stop-color="#1E3A8A"/></linearGradient>'
      + items.map(it => '<linearGradient id="bsg-' + pfx + '-' + it.k + '" x1="0" y1="0" x2="1" y2="1">'
        + '<stop offset="0" stop-color="' + it.c2 + '" class="bsf-st0"/><stop offset="1" stop-color="' + it.c1 + '" class="bsf-st1"/></linearGradient>').join('')
      + '</defs>';
  }
  function bsFlTxt(x, y, s, cls, fs, anchor) {
    return '<text class="' + cls + '" x="' + x + '" y="' + y + '"'
      + (anchor ? ' text-anchor="' + anchor + '"' : '')
      + (fs ? ' style="font-size:' + fs + 'px"' : '') + '>' + escapeHtml(s) + '</text>';
  }
  function bsFlowNode(a, pfx, x, y, w, h, rx, inner) {
    return '<g class="bsf-node" data-bs-acct="' + a.id + '" role="button" tabindex="0" aria-pressed="false" aria-label="'
      + escapeHtml(a.name) + ' ' + escapeHtml(a.label) + ', 총지출의 ' + bsPct(a.pct) + ' — 주요사업 보기" style="--c1:' + a.c1 + ';--c2:' + a.c2 + ';--ct:' + (a.ct || a.c1) + '">'
      + '<rect class="bsf-rect" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + rx + '" fill="url(#bsg-' + pfx + '-' + a.id + ')"/>'
      + inner + '</g>';
  }

  // ---------- 모바일 흐름도 (viewBox 360 × 422) ----------
  function bsFlowSvgM() {
    const D = BUDGET_STRUCTURE_DATA;
    const L1 = {}; D.l1.forEach(x => { L1[x.id] = x; });
    const L2 = {}; D.l3.forEach(x => { L2[x.id] = x; });
    const gen = bsAcct('general'), spc = bsAcct('special'), emp = bsAcct('emp'), ind = bsAcct('industrial'), fut = bsAcct('future'), dis = bsAcct('disabled'), wag = bsAcct('wage'), wel = bsAcct('welfare'), res = bsAcct('resource');
    const M = L1.major, LB = L1.labor, BA = L1.basic, BUD = L2.budget, FUND = L2.fund;
    const pfx = 'm';
    let s = '<svg class="bsf-svg bsf-svg-m" viewBox="0 0 360 422" role="group" aria-label="\'27년 고용노동부 예산 흐름도 — 총규모에서 성질별, 재원(예산·기금), 회계·기금으로 이어지는 구조. 회계·기금 노드를 누르면 주요사업이 열립니다">';
    s += bsFlowDefs(pfx);
    // 최상위 — 총규모
    s += '<rect class="bsf-totalbox" x="6" y="4" width="348" height="50" rx="14" fill="url(#bsg-' + pfx + '-total)"/>'
      + bsFlTxt(180, 21, '총규모', 'bsf-cap', 10.5, 'middle')
      + bsFlTxt(180, 41.5, D.total.label, 'bsf-total', 20, 'middle');
    // 1차 분기 연결선 (굵기 = 비중: 주요사업비 16 · 인건비 4 · 기본경비 2.6)
    s += '<path class="bsf-link" style="--c1:' + M.c1 + ';--c2:' + M.c2 + '" stroke-width="16" d="M 180 54 C 180 74, 129 66, 129 86"/>'
      + '<line class="bsf-link" style="--c1:' + LB.c1 + ';--c2:' + LB.c2 + '" x1="308" y1="54" x2="308" y2="86" stroke-width="4"/>'
      + '<path class="bsf-link" style="--c1:' + BA.c1 + ';--c2:' + BA.c2 + '" stroke-width="2.6" d="M 340 54 C 345 64, 355 68, 355 100 L 355 130.5 L 348 130.5"/>';
    // 1차 분기 노드 — 성질별
    s += '<g class="bsf-l1" style="--c1:' + M.c1 + ';--c2:' + M.c2 + ';--ct:' + (M.ct || M.c1) + '">'
      + '<rect class="bsf-l1rect" x="6" y="86" width="246" height="58" rx="13" fill="url(#bsg-' + pfx + '-major)"/>'
      + bsFlTxt(18, 109, M.name, 'bsf-nm', 14.5)
      + '<rect class="bsf-pill" x="194" y="96" width="46" height="19" rx="9.5"/>'
      + bsFlTxt(217, 106.4, bsPct(M.pct), 'bsf-pillt', 10.5, 'middle')
      + bsFlTxt(18, 133, M.label, 'bsf-amt', 17)
      + '</g>';
    s += '<g class="bsf-l1" style="--c1:' + LB.c1 + ';--c2:' + LB.c2 + ';--ct:' + (LB.ct || LB.c1) + '">'
      + '<rect class="bsf-l1rect" x="268" y="86" width="80" height="27" rx="9" fill="url(#bsg-' + pfx + '-labor)"/>'
      + bsFlTxt(274, 97, LB.name, 'bsf-nm2', 10)
      + bsFlTxt(342, 97, bsPct(LB.pct), 'bsf-pct', 9.3, 'end')
      + bsFlTxt(274, 108, LB.label, 'bsf-amt', 9.3)
      + '</g>';
    s += '<g class="bsf-l1" style="--c1:' + BA.c1 + ';--c2:' + BA.c2 + ';--ct:' + (BA.ct || BA.c1) + '">'
      + '<rect class="bsf-l1rect" x="268" y="117" width="80" height="27" rx="9" fill="url(#bsg-' + pfx + '-basic)"/>'
      + bsFlTxt(274, 128, BA.name, 'bsf-nm2', 9.6)
      + bsFlTxt(342, 128, bsPct(BA.pct), 'bsf-pct', 9.2, 'end')
      + bsFlTxt(274, 139, BA.label, 'bsf-amt', 9.5)
      + '</g>';
    // 2차 분기 밴드 — 주요사업비 아래에서 예산 11.9% : 기금 88.1% (위쪽 변 폭이 정확히 그 비율: 29.3 : 216.7)
    s += '<path class="bsf-band" style="--c1:' + BUD.c1 + ';--c2:' + BUD.c2 + '" d="M 6 144 L 35.3 144 C 35.3 166, 100 162, 100 184 L 4 184 Z"/>'
      + '<path class="bsf-band" style="--c1:' + FUND.c1 + ';--c2:' + FUND.c2 + '" d="M 35.3 144 L 252 144 C 252 166, 350 160, 350 184 L 104 184 C 104 162, 35.3 168, 35.3 144 Z"/>';
    // 예산 그룹 카드 + 2개 계정
    s += '<g class="bsf-group" style="--c1:' + BUD.c1 + ';--c2:' + BUD.c2 + ';--ct:' + (BUD.ct || BUD.c1) + '">'
      + '<rect class="bsf-gcard" x="4" y="184" width="96" height="176" rx="13"/>'
      + bsFlTxt(12, 203, BUD.name, 'bsf-gnm', 12.5)
      + bsFlTxt(92, 203, bsPct(BUD.pct), 'bsf-gpct', 10.5, 'end')
      + bsFlTxt(12, 222, BUD.label, 'bsf-gamt', 10.8)
      + '</g>';
    s += bsFlowNode(gen, pfx, 8, 236, 88, 58, 10,
      bsFlTxt(14, 256, gen.short, 'bsf-nm', 11.2)
      + bsFlTxt(14, 273, gen.label, 'bsf-amt', 10.4)
      + bsFlTxt(14, 288, bsPct(gen.pct), 'bsf-pct', 9.4));
    s += bsFlowNode(spc, pfx, 8, 298, 88, 54, 10,
      bsFlTxt(14, 317, spc.short, 'bsf-nm', 11.2)
      + bsFlTxt(14, 334, spc.label, 'bsf-amt', 10.4)
      + bsFlTxt(14, 348, bsPct(spc.pct), 'bsf-pct', 9.4));
    // 기금 그룹 카드 + 7개 기금
    s += '<g class="bsf-group" style="--c1:' + FUND.c1 + ';--c2:' + FUND.c2 + ';--ct:' + (FUND.ct || FUND.c1) + '">'
      + '<rect class="bsf-gcard" x="104" y="184" width="246" height="232" rx="13"/>'
      + bsFlTxt(112, 203, FUND.name, 'bsf-gnm', 12.5)
      + bsFlTxt(342, 203, bsPct(FUND.pct), 'bsf-gpct', 10.5, 'end')
      + bsFlTxt(112, 224, FUND.label, 'bsf-gamt', 15)
      + '</g>';
    // v1.4.29: 노드 폭·높이 = 금액 규모 순 (1행 고용보험 > 산재보험, 2행 장애인 > 임금채권 > 근로복지, 3행 미래대응 >> 자원안보)
    s += bsFlowNode(emp, pfx, 109, 238, 142, 73, 10,
      bsFlTxt(115, 263, emp.short, 'bsf-nm', 13.5)
      + bsFlTxt(115, 284, emp.label, 'bsf-amt', 15)
      + bsFlTxt(115, 298, bsPct(emp.pct), 'bsf-pct', 10.2));
    s += bsFlowNode(ind, pfx, 255, 238, 91, 73, 10,
      bsFlTxt(261, 263, ind.short, 'bsf-nm', 12)
      + bsFlTxt(261, 283.5, ind.label, 'bsf-amt', 11.5)
      + bsFlTxt(261, 297.5, bsPct(ind.pct), 'bsf-pct', 9.8));
    // v1.4.29: 2행은 장애인고용 > 임금채권보장 > 근로복지진흥 순으로 폭을 줄이고 근로복지는 두 줄 표기
    s += bsFlowNode(dis, pfx, 109, 315, 97, 52, 10,
      bsFlTxt(113, 328, '장애인', 'bsf-nm', 10.4)
      + bsFlTxt(113, 340.4, '고용기금', 'bsf-nm', 10.4)
      + bsFlTxt(113, 352.6, dis.label, 'bsf-amt', 10)
      + bsFlTxt(113, 363.8, bsPct(dis.pct), 'bsf-pct', 8.8));
    s += bsFlowNode(wag, pfx, 210, 315, 72, 52, 10,
      bsFlTxt(214, 328, '임금채권', 'bsf-nm', 10)
      + bsFlTxt(214, 340.4, '보장기금', 'bsf-nm', 10)
      + bsFlTxt(214, 352.6, wag.label, 'bsf-amt', 9.6)
      + bsFlTxt(214, 363.8, bsPct(wag.pct), 'bsf-pct', 8.8));
    s += bsFlowNode(wel, pfx, 286, 315, 60, 52, 10,
      bsFlTxt(290, 328, '근로복지', 'bsf-nm', 10.2)
      + bsFlTxt(290, 340.4, '진흥기금', 'bsf-nm', 10.2)
      + bsFlTxt(290, 352.6, wel.label, 'bsf-amt', 9.8)
      + bsFlTxt(290, 363.8, bsPct(wel.pct), 'bsf-pct', 8.8));
    // v1.4.29: 3행은 미래대응기금을 크게(넓게·큰 글씨 2줄), 자원안보기금은 이름 두 줄 컴팩트
    s += bsFlowNode(fut, pfx, 109, 371, 175, 37, 10,
      bsFlTxt(115, 384.5, fut.short, 'bsf-nm', 12)
      + bsFlTxt(278, 384.5, bsPct(fut.pct), 'bsf-pct', 9.8, 'end')
      + bsFlTxt(115, 401.3, fut.label, 'bsf-amt', 14));
    s += bsFlowNode(res, pfx, 288, 371, 58, 37, 10,
      bsFlTxt(292, 381.8, '자원안보', 'bsf-nm', 9.4)
      + bsFlTxt(292, 393, '기금', 'bsf-nm', 9.4)
      + bsFlTxt(292, 404.2, res.label, 'bsf-amt', 9.2)
      + bsFlTxt(342, 404.2, bsPct(res.pct), 'bsf-pct', 8.4, 'end'));
    s += '</svg>';
    return s;
  }

  // ---------- 데스크톱 흐름도 (viewBox 740 × 424) ----------
  function bsFlowSvgD() {
    const D = BUDGET_STRUCTURE_DATA;
    const L1 = {}; D.l1.forEach(x => { L1[x.id] = x; });
    const L2 = {}; D.l3.forEach(x => { L2[x.id] = x; });
    const gen = bsAcct('general'), spc = bsAcct('special'), emp = bsAcct('emp'), ind = bsAcct('industrial'), fut = bsAcct('future'), dis = bsAcct('disabled'), wag = bsAcct('wage'), wel = bsAcct('welfare'), res = bsAcct('resource');
    const M = L1.major, LB = L1.labor, BA = L1.basic, BUD = L2.budget, FUND = L2.fund;
    const pfx = 'd';
    let s = '<svg class="bsf-svg bsf-svg-d" viewBox="0 0 740 424" role="group" aria-label="\'27년 고용노동부 예산 흐름도 — 총규모에서 성질별, 재원(예산·기금), 회계·기금으로 이어지는 구조. 회계·기금 노드를 누르면 주요사업이 열립니다">';
    s += bsFlowDefs(pfx);
    // 최상위 — 총규모
    s += '<rect class="bsf-totalbox" x="250" y="4" width="240" height="52" rx="15" fill="url(#bsg-' + pfx + '-total)"/>'
      + bsFlTxt(370, 22, '총규모', 'bsf-cap', 11, 'middle')
      + bsFlTxt(370, 45, D.total.label, 'bsf-total', 21, 'middle');
    // 1차 분기 연결선 (굵기 = 비중: 주요사업비 24 · 인건비 4 · 기본경비 2.6)
    s += '<path class="bsf-link" style="--c1:' + M.c1 + ';--c2:' + M.c2 + '" stroke-width="24" d="M 370 56 C 370 82, 227 68, 227 100"/>'
      + '<path class="bsf-link" style="--c1:' + LB.c1 + ';--c2:' + LB.c2 + '" stroke-width="4" d="M 490 26 C 560 26, 599 64, 599 100"/>'
      + '<path class="bsf-link" style="--c1:' + BA.c1 + ';--c2:' + BA.c2 + '" stroke-width="2.6" d="M 490 40 C 536 40, 452 52, 452 143 L 470 143"/>';
    // 1차 분기 노드 — 성질별
    s += '<g class="bsf-l1" style="--c1:' + M.c1 + ';--c2:' + M.c2 + ';--ct:' + (M.ct || M.c1) + '">'
      + '<rect class="bsf-l1rect" x="12" y="100" width="430" height="56" rx="13" fill="url(#bsg-' + pfx + '-major)"/>'
      + bsFlTxt(26, 124, M.name, 'bsf-nm', 14.5)
      + '<rect class="bsf-pill" x="382" y="110" width="46" height="19" rx="9.5"/>'
      + bsFlTxt(405, 120.4, bsPct(M.pct), 'bsf-pillt', 10.5, 'middle')
      + bsFlTxt(26, 147, M.label, 'bsf-amt', 18)
      + '</g>';
    s += '<g class="bsf-l1" style="--c1:' + LB.c1 + ';--c2:' + LB.c2 + ';--ct:' + (LB.ct || LB.c1) + '">'
      + '<rect class="bsf-l1rect" x="470" y="100" width="258" height="26" rx="10" fill="url(#bsg-' + pfx + '-labor)"/>'
      + bsFlTxt(482, 117, LB.name, 'bsf-nm2', 12)
      + bsFlTxt(538, 117, bsPct(LB.pct), 'bsf-pct', 11)
      + bsFlTxt(716, 117, LB.label, 'bsf-amt', 12.5, 'end')
      + '</g>';
    s += '<g class="bsf-l1" style="--c1:' + BA.c1 + ';--c2:' + BA.c2 + ';--ct:' + (BA.ct || BA.c1) + '">'
      + '<rect class="bsf-l1rect" x="470" y="130" width="258" height="26" rx="10" fill="url(#bsg-' + pfx + '-basic)"/>'
      + bsFlTxt(482, 147, BA.name, 'bsf-nm2', 12)
      + bsFlTxt(552, 147, bsPct(BA.pct), 'bsf-pct', 11)
      + bsFlTxt(716, 147, BA.label, 'bsf-amt', 12.5, 'end')
      + '</g>';
    // 2차 분기 밴드 — 예산 11.9% : 기금 88.1% (위쪽 변 폭이 정확히 그 비율: 51.2 : 378.8)
    s += '<path class="bsf-band" style="--c1:' + BUD.c1 + ';--c2:' + BUD.c2 + '" d="M 12 156 L 63.2 156 C 63.2 178, 122 174, 122 196 L 12 196 Z"/>'
      + '<path class="bsf-band" style="--c1:' + FUND.c1 + ';--c2:' + FUND.c2 + '" d="M 63.2 156 L 442 156 C 442 180, 728 172, 728 196 L 138 196 C 138 176, 63.2 180, 63.2 156 Z"/>';
    // 예산 그룹 카드 + 2개 계정
    s += '<g class="bsf-group" style="--c1:' + BUD.c1 + ';--c2:' + BUD.c2 + ';--ct:' + (BUD.ct || BUD.c1) + '">'
      + '<rect class="bsf-gcard" x="12" y="196" width="110" height="180" rx="14"/>'
      + bsFlTxt(20, 216, BUD.name, 'bsf-gnm', 13)
      + bsFlTxt(114, 216, bsPct(BUD.pct), 'bsf-gpct', 11, 'end')
      + bsFlTxt(20, 237, BUD.label, 'bsf-gamt', 12.5)
      + '</g>';
    s += bsFlowNode(gen, pfx, 18, 250, 98, 58, 11,
      bsFlTxt(26, 269, gen.short, 'bsf-nm', 12)
      + bsFlTxt(26, 287, gen.label, 'bsf-amt', 11.2)
      + bsFlTxt(26, 302, bsPct(gen.pct), 'bsf-pct', 10));
    s += bsFlowNode(spc, pfx, 18, 314, 98, 54, 11,
      bsFlTxt(26, 332, spc.short, 'bsf-nm', 12)
      + bsFlTxt(26, 348, spc.label, 'bsf-amt', 11.2)
      + bsFlTxt(26, 362, bsPct(spc.pct), 'bsf-pct', 10));
    // 기금 그룹 카드 + 7개 기금
    s += '<g class="bsf-group" style="--c1:' + FUND.c1 + ';--c2:' + FUND.c2 + ';--ct:' + (FUND.ct || FUND.c1) + '">'
      + '<rect class="bsf-gcard" x="138" y="196" width="590" height="222" rx="14"/>'
      + bsFlTxt(152, 216, FUND.name, 'bsf-gnm', 13)
      + bsFlTxt(714, 216, bsPct(FUND.pct), 'bsf-gpct', 11, 'end')
      + bsFlTxt(152, 239, FUND.label, 'bsf-gamt', 16)
      + '</g>';
    // v1.4.29: 노드 폭·높이 = 금액 규모 순 (1행 고용보험 > 산재보험, 2행 장애인 > 임금채권 > 근로복지, 3행 미래대응 >> 자원안보)
    s += bsFlowNode(emp, pfx, 144, 250, 362, 60, 11,
      bsFlTxt(158, 273, emp.short, 'bsf-nm', 13.5)
      + bsFlTxt(496, 273, bsPct(emp.pct), 'bsf-pct', 10.5, 'end')
      + bsFlTxt(158, 296, emp.label, 'bsf-amt', 15.5));
    s += bsFlowNode(ind, pfx, 512, 250, 210, 60, 11,
      bsFlTxt(526, 273, ind.short, 'bsf-nm', 13.5)
      + bsFlTxt(712, 273, bsPct(ind.pct), 'bsf-pct', 10.5, 'end')
      + bsFlTxt(526, 296, ind.label, 'bsf-amt', 14.5));
    // v1.4.29: 2행은 장애인고용 > 임금채권보장 > 근로복지진흥 순으로 폭을 줄이고 근로복지는 두 줄 표기
    s += bsFlowNode(dis, pfx, 144, 314, 228, 48, 11,
      bsFlTxt(156, 334, dis.short, 'bsf-nm', 12.5)
      + bsFlTxt(360, 334, bsPct(dis.pct), 'bsf-pct', 10.5, 'end')
      + bsFlTxt(156, 352, dis.label, 'bsf-amt', 12.5));
    s += bsFlowNode(wag, pfx, 378, 314, 196, 48, 11,
      bsFlTxt(390, 334, wag.short, 'bsf-nm', 11.5)
      + bsFlTxt(562, 334, bsPct(wag.pct), 'bsf-pct', 10, 'end')
      + bsFlTxt(390, 352, wag.label, 'bsf-amt', 12));
    s += bsFlowNode(wel, pfx, 580, 314, 142, 48, 11,
      bsFlTxt(592, 328, '근로복지', 'bsf-nm', 12)
      + bsFlTxt(592, 342, '진흥기금', 'bsf-nm', 12)
      + bsFlTxt(592, 356, wel.label, 'bsf-amt', 11.5)
      + bsFlTxt(710, 356, bsPct(wel.pct), 'bsf-pct', 10, 'end'));
    // v1.4.29: 3행은 미래대응기금을 크게(넓게·큰 글씨), 자원안보기금은 컴팩트하게
    s += bsFlowNode(fut, pfx, 144, 366, 276, 42, 11,
      bsFlTxt(156, 382, fut.short, 'bsf-nm', 13)
      + bsFlTxt(408, 382, bsPct(fut.pct), 'bsf-pct', 10.5, 'end')
      + bsFlTxt(156, 400.5, fut.label, 'bsf-amt', 14.5));
    s += bsFlowNode(res, pfx, 426, 366, 72, 42, 11,
      bsFlTxt(432, 382, res.short, 'bsf-nm', 10.2)
      + bsFlTxt(432, 400.5, res.label, 'bsf-amt', 10.2)
      + bsFlTxt(492, 400.5, bsPct(res.pct), 'bsf-pct', 9.2, 'end'));
    // 빈 자리 안내
    s += bsFlTxt(712, 391, '여유자금운용이 있는 계정은 상세에 * 각주로 표시', 'bsf-hint', 10, 'end');
    s += '</svg>';
    return s;
  }

  // ---------- 총지출 기준 보조 스트립 (의무/재량 · 일자리/비일자리) ----------
  function bsStripHtml() {
    const D = BUDGET_STRUCTURE_DATA;
    function row(grp) {
      const a = grp.items[0], b = grp.items[1];
      const tot = a.pct + b.pct;
      const wa = Math.round(a.pct / tot * 1000) / 10, wb = Math.round((100 - wa) * 10) / 10;
      return '<div class="bs-strip-row" data-bs-strip="' + grp.id + '">'
        + '<span class="bs-strip-k">' + escapeHtml(grp.title) + '</span>'
        + '<span class="bs-strip-vs">'
        + '<span class="bs-strip-v"><i class="bs-strip-dot" style="--c:' + a.c1 + '" aria-hidden="true"></i>' + escapeHtml(a.name) + ' <b>' + bsPct(a.pct) + '</b></span>'
        + '<span class="bs-strip-v"><i class="bs-strip-dot" style="--c:' + b.c1 + '" aria-hidden="true"></i>' + escapeHtml(b.name) + ' <b>' + bsPct(b.pct) + '</b></span>'
        + '</span>'
        + '<span class="bs-strip-bar" aria-hidden="true"><i style="width:' + wa + '%;background:' + a.c1 + '"></i><i style="width:' + wb + '%;background:' + b.c1 + '"></i></span>'
        + '</div>';
    }
    const spend = D.l2.find(g => g.id === 'spend'), func = D.l2.find(g => g.id === 'function');
    return '<section class="bs-strip" aria-label="총지출 기준 보조 분류 — 지출성격별, 기능별">'
      + '<div class="bs-strip-cap">총지출 기준</div>'
      + row(spend) + row(func) + '</section>';
  }

  // ---------- 바로 아래 컴팩트 연결 카드 (9개 계정) ----------
  function bsCardHtml(a) {
    const D = BUDGET_STRUCTURE_DATA;
    const w = Math.max(2, Math.round(a.eok / D.maxAcct * 1000) / 10);
    return '<button type="button" class="bs-cc" data-bs-acct="' + a.id + '" aria-expanded="false" aria-controls="bsDetail" style="--c1:' + a.c1 + ';--c2:' + a.c2 + ';--ct:' + (a.ct || a.c1) + '" aria-label="' + escapeHtml(a.name) + ' ' + escapeHtml(a.label) + ', 총지출의 ' + bsPct(a.pct) + ' — 주요사업 보기">'
      + '<span class="bs-cc-top"><span class="bs-cc-dot" aria-hidden="true"></span><span class="bs-cc-name">' + escapeHtml(a.short || a.name) + '</span><span class="bs-cc-pct">' + bsPct(a.pct) + '</span></span>'
      + '<span class="bs-cc-amt">' + escapeHtml(a.label) + '</span>'
      + '<span class="bs-cc-bar" aria-hidden="true"><i style="width:' + w + '%"></i></span>'
      + '</button>';
  }
  function bsCardsHtml() {
    const D = BUDGET_STRUCTURE_DATA;
    return D.groups.map(g => '<div class="bs-cgroup" data-bs-cgroup="' + g.id + '">'
      + '<div class="bs-cgroup-h"><span class="bs-cgroup-t">' + escapeHtml(g.name) + '</span><span class="bs-cgroup-n">' + g.accounts.length + '개 계정</span><span class="bs-cgroup-sum">' + escapeHtml(g.label) + ' · ' + bsPct(g.pct) + '</span></div>'
      + '<div class="bs-cc-grid">' + g.accounts.map(bsCardHtml).join('') + '</div>'
      + '</div>').join('');
  }

  function bsInnerHtml() {
    return '<section class="bs-flowcard" data-bs-sec="flow" aria-label="\'27년 고용노동부 예산 흐름도">'
      + '<div class="bs-flowhead"><h3 class="bs-flowtitle">\'27년 예산 흐름도</h3><span class="bs-flownote">회계·기금 노드를 누르면 주요사업이 열립니다</span></div>'
      + bsFlowSvgM() + bsFlowSvgD()
      + '</section>'
      + bsStripHtml()
      + '<div class="bs-cards" aria-label="회계·기금 바로가기">' + bsCardsHtml() + '</div>'
      + '<div class="bs-detail" id="bsDetail" hidden></div>';
  }

  // ---------- 계정 상세 — 주요사업 목록만 + 여유자금운용은 * 각주 1줄 ----------
  function bsDetailHtml(a) {
    const res = a.items.find(it => it.k === 'reserve');
    const items = a.items.filter(it => it.k !== 'reserve');
    const maxV = Math.max.apply(null, items.map(it => it.v || 0).concat([1]));
    // v1.4.34: 슬림 2열 카드 — 사업코드 배지·보조 줄(중복 금액) 제거, 사업명 + 금액 + 비례 막대만
    const listHtml = items.map(it => {
      const w = it.v > 0 ? Math.max(2, Math.round(it.v / maxV * 1000) / 10) : 0;
      return '<li class="bs-it bs-k-' + it.k + '" data-bs-item="' + escapeHtml(it.n) + '">'
        + '<div class="bs-it-top"><span class="bs-it-name">' + escapeHtml(it.n) + '</span><b class="bs-it-amt">' + escapeHtml(it.a) + '</b></div>'
        + (w ? '<div class="bs-it-bar" aria-hidden="true"><i style="width:' + w + '%"></i></div>' : '')
        + '</li>';
    }).join('');
    return '<div class="bs-d-card" style="--c1:' + a.c1 + ';--c2:' + a.c2 + ';--ct:' + (a.ct || a.c1) + '">'
      + '<div class="bs-d-head">'
      + '<div class="bs-d-heading"><span class="bs-d-tag">' + escapeHtml(a.tag) + '</span><h4 class="bs-d-title">' + escapeHtml(a.name) + '</h4></div>'
      + '<button type="button" class="bs-d-close" id="bsDetailClose" aria-label="상세 닫기">✕</button>'
      + '</div>'
      + '<div class="bs-d-total"><b>' + escapeHtml(a.label) + '</b><span>총지출의 ' + bsPct(a.pct) + '</span></div>'
      + (a.note ? '<p class="bs-d-note">' + escapeHtml(a.note) + '</p>' : '')
      + '<div class="bs-d-listhead">' + escapeHtml(a.listTitle || '주요사업') + '</div>'
      + '<ul class="bs-it-list">' + listHtml + '</ul>'
      + (res ? '<p class="bs-d-resnote">* 여유자금운용 <b>' + escapeHtml(res.a) + '</b> 포함</p>' : '')
      + '</div>';
  }

  function bsApplySelection(id, opts) {
    const body = document.getElementById('programBody');
    if (!body) return;
    if (id && !bsAcct(id)) id = null;
    bsSel = id;
    Array.from(body.querySelectorAll('.bsf-svg')).forEach(svg => {
      svg.classList.toggle('has-sel', !!id);
      Array.from(svg.querySelectorAll('.bsf-node')).forEach(g => {
        const on = !!id && g.dataset.bsAcct === id;
        g.classList.toggle('is-sel', on);
        g.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    });
    Array.from(body.querySelectorAll('.bs-cc')).forEach(c => {
      const on = !!id && c.dataset.bsAcct === id;
      c.classList.toggle('is-sel', on);
      c.setAttribute('aria-expanded', on ? 'true' : 'false');
    });
    const det = body.querySelector('#bsDetail');
    if (det) {
      if (id) { det.hidden = false; det.innerHTML = bsDetailHtml(bsAcct(id)); }
      else { det.hidden = true; det.innerHTML = ''; }
    }
    if (id && opts && opts.scroll && det) {
      const sb = body.closest ? body.closest('.sheet-body') : null;
      if (sb && det.getBoundingClientRect) {
        const fr = det.getBoundingClientRect(), sr = sb.getBoundingClientRect();
        if (fr.top > sr.bottom - 120 || fr.bottom < sr.top + 40) {
          try { sb.scrollTo({ top: sb.scrollTop + (fr.top - sr.top) - 8, behavior: 'smooth' }); }
          catch (e) { try { det.scrollIntoView({ block: 'nearest' }); } catch (e2) {} }
        }
      }
    }
  }
  let prBuilt = false;
  let prSel = null;

  function prNum(v) { return Number(v).toLocaleString('ko-KR'); }
  function prJo(v) {
    if (v === null || v === undefined) return '';
    const n = Math.round(Number(v));
    if (n < 10000) return prNum(n) + '억';
    const jo = Math.floor(n / 10000), rest = n % 10000;
    return jo + '조' + (rest ? ' ' + prNum(rest) + '억' : '');
  }
  // v1.4.44: 조·억원 표기 통일 — 1조 이상 '37조 6,761억원' / 미만 '8,659억원'
  function prJoWon(v, sign) {
    if (v === null || v === undefined) return '';
    const n = Math.round(Number(v));
    const a = Math.abs(n), s = sign !== undefined ? sign : (n < 0 ? '△' : '');
    const jo = Math.floor(a / 10000), rest = a % 10000;
    if (jo > 0) return s + prNum(jo) + '조' + (rest ? ' ' + prNum(rest) + '억원' : '원');
    return s + prNum(a) + '억원';
  }
  function prJoWonHtml(v, sign) {
    if (v === null || v === undefined) return '—';
    const n = Math.round(Number(v));
    const a = Math.abs(n), s = sign !== undefined ? sign : (n < 0 ? '△' : '');
    const jo = Math.floor(a / 10000), rest = a % 10000;
    if (jo > 0) return s + prNum(jo) + '<i class="ju">조</i>' + (rest ? ' ' + prNum(rest) + '<i class="ju">억원</i>' : '<i class="ju">원</i>');
    return s + prNum(a) + '<i class="ju">억원</i>';
  }
  function prSignCh(v) { const n = Number(v) || 0; return n > 0 ? '+' : (n < 0 ? '△' : ''); }
  function prSigned(v) {
    const n = Number(v) || 0;
    return n > 0 ? '+' + prNum(n) : (n < 0 ? '△' + prNum(Math.abs(n)) : '0');
  }
  function prPct(p, n) {
    if (p === null || p === undefined) return (Number(n) > 0 ? '순증' : '—');
    const v = Number(p);
    return (v > 0 ? '+' : (v < 0 ? '△' : '')) + Math.abs(v).toFixed(1) + '%';
  }
  function prDir(p, n) {
    if (p === null || p === undefined) return Number(n) > 0 ? 'up' : 'flat';
    const v = Number(p);
    return v > 0 ? 'up' : (v < 0 ? 'down' : 'flat');
  }
  function prNode(id) { return PROGRAM_DATA.nodes.find(x => x.id === id); }

  // v1.4.21(#16941 전면 재설계): 좌상 고용·훈련 → 좌중 안전망·복지(고용 축으로 맞닿음) → 하단 노동·안전 → 우측 행정·미래(위 행정지원, 아래 미래기금·자원안보).
  // 파란 화살표 2개(고용창출·직업능력개발 → 미래기금·자원안보)와 주황 화살표 1개(산재보험·산재예방 → 자원안보기금, 구 에특 진폐)가
  // 어떤 원도 가로지르지 않고 미래기금·자원안보 원으로 모인다. viewBox 480×504.
  const PR_HULLS = [
    { id: 'jobs', cx: 105, cy: 106, rx: 100, ry: 86, label: '고용·훈련', lx: 18, ly: 26, anchor: 'start' },
    { id: 'welfare', cx: 162, cy: 222, rx: 126, ry: 84, label: '안전망·복지', lx: 286, ly: 163, anchor: 'end' },
    { id: 'labor', cx: 134, cy: 364, rx: 120, ry: 81, label: '노동·안전', lx: 262, ly: 350, anchor: 'start' },
    { id: 'future', cx: 410, cy: 134, rx: 68, ry: 118, label: '행정·미래', lx: 476, ly: 22, anchor: 'end' },
  ];
  const PR_FLOWS = VISUAL.PR_FLOWS || [];
  // v1.4.21(#16930): 자원안보기금 이관(구 에특회계 진폐 3개 사업) — 미래기금 이관과 구분 · 금액·사업명은 visual_extras.json.enc
  const RES_TRANSFER = VISUAL.RES_TRANSFER || { total: 0, from: 'industrial', to: 'future', note: '', items: [] };

  function vennNodeSvg(n, ord) {
    const cy = n.cy, r = n.r, cx = n.cx;
    const fsN = n.fsName, fsA = n.fsAmt;
    // 글자 크기 기준으로 세로 배치(이름 줄 → 금액 → 증감률 알약) — 원 안에 겹치지 않고 들어가도록
    const a = fsN * 1.04, b = fsA * 1.06, lg = n.two ? 1.5 : 0, nLines = n.two ? 2 : 1, gap = 3;
    const H = nLines * a + lg + b + 17 + gap;
    const top = cy - H / 2;
    const y1 = top + a / 2;
    const yAmt = top + nLines * a + lg + b / 2 + 0.5;
    const pctY = top + nLines * a + lg + b + gap + 8.5;
    let texts = '<text class="vn-name" x="' + cx + '" y="' + y1.toFixed(1) + '" text-anchor="middle" dominant-baseline="central" style="font-size:' + fsN + 'px">' + escapeHtml(n.short[0]) + '</text>';
    if (n.two) {
      texts += '<text class="vn-name" x="' + cx + '" y="' + (y1 + a + lg).toFixed(1) + '" text-anchor="middle" dominant-baseline="central" style="font-size:' + fsN + 'px">' + escapeHtml(n.short[1]) + '</text>';
    }
    texts += '<text class="vn-amt" x="' + cx + '" y="' + yAmt.toFixed(1) + '" text-anchor="middle" dominant-baseline="central" style="font-size:' + fsA + 'px">' + escapeHtml(prJo(n.b27)) + '</text>';
    const pctTxt = prPct(n.pct, n.diff);
    const pctCls = prDir(n.pct, n.diff);
    return '<g class="venn-node vn-d-' + n.domain + '" data-prog="' + n.id + '" data-ord="' + ord + '" role="button" tabindex="0" aria-pressed="false" aria-label="' + escapeHtml(n.name) + " · '27년 " + escapeHtml(prJoWon(n.b27)) + ' · ' + pctTxt + '" style="--c1:' + n.c1 + ';--c2:' + n.c2 + ';--vn-glow:' + n.c2 + '">'
      + '<circle class="vn-halo" cx="' + cx + '" cy="' + cy + '" r="' + (r + 7) + '"/>'
      + '<circle class="vn-bubble" cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="url(#vng-' + n.id + ')"/>'
      + '<circle class="vn-hit" cx="' + cx + '" cy="' + cy + '" r="' + (r + 4) + '"/>'
      + texts
      + '<g class="vn-pct-group"><rect class="vn-pct-bg" x="' + (cx - 25) + '" y="' + (pctY - 8.5).toFixed(1) + '" width="50" height="17" rx="8.5"/>'
      + '<text class="vn-pct vn-pct-' + pctCls + '" x="' + cx + '" y="' + pctY.toFixed(1) + '" text-anchor="middle" dominant-baseline="central" style="font-size:11.5px">' + pctTxt + '</text></g>'
      + '</g>';
  }

  function vennSvgHtml() {
    const D = PROGRAM_DATA;
    const defs = D.nodes.map(n =>
      '<radialGradient id="vng-' + n.id + '" cx="32%" cy="26%" r="85%">'
      + '<stop offset="0%" stop-color="' + n.c2 + '" class="vn-st0"/>'
      + '<stop offset="100%" stop-color="' + n.c1 + '" class="vn-st1"/></radialGradient>'
    ).join('')
      + '<marker id="vnArrow" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto">'
      + '<path d="M 0 1 L 9 5 L 0 9 z" class="vn-arrow-head"/></marker>'
      + '<marker id="vnArrowRes" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto">'
      + '<path d="M 0 1 L 9 5 L 0 9 z" class="vn-arrow-head-res"/></marker>';
    const hulls = PR_HULLS.map(h =>
      '<g class="vn-set vn-d-' + h.id + '">'
      + '<ellipse class="vn-hull" cx="' + h.cx + '" cy="' + h.cy + '" rx="' + h.rx + '" ry="' + h.ry + '"/>'
      + '<text class="vn-domain" x="' + h.lx + '" y="' + h.ly + '" text-anchor="' + h.anchor + '">' + escapeHtml(h.label) + '</text>'
      + '</g>'
    ).join('');
    const flows = '<g class="vn-flows" aria-hidden="true">'
      + PR_FLOWS.map(f => {
        const res = f.kind === 'res';
        const cls = res ? ' vn-flow-res' : '';
        const marker = res ? 'vnArrowRes' : 'vnArrow';
        const pillCls = 'vn-flow-pill' + (res ? ' vn-flow-pill-res' : '') + (f.sum ? ' vn-flow-pill-sum' : '');
        if (f.lines) {
          const pH = f.ph || 22, yc = f.py + pH / 2, lh = 13;
          const ys = f.lines.map((ln, i) => '<text class="vn-flow-txt2' + (res ? ' vn-flow-txt-res' : '') + '" x="' + f.cx + '" y="' + (yc + (i - (f.lines.length - 1) / 2) * lh).toFixed(2) + '" text-anchor="middle" dominant-baseline="central">' + escapeHtml(ln) + '</text>').join('');
          return '<g><path class="vn-flow' + cls + '" d="' + f.d + '" marker-end="url(#' + marker + ')"/><rect class="' + pillCls + '" x="' + f.px + '" y="' + f.py + '" width="' + f.pw + '" height="' + (f.ph || 22) + '" rx="' + (f.ph && f.ph > 24 ? 10 : 11) + '"/>' + ys + '</g>';
        }
        const parts = f.txt.split('|');
        const txt = '<text class="vn-flow-txt' + (res ? ' vn-flow-txt-res' : '') + '" x="' + (f.cx) + '" y="' + (f.py + 11) + '" text-anchor="middle" dominant-baseline="central">' + escapeHtml(parts[0]) + ' <tspan class="vn-flow-amt' + (res ? ' vn-flow-amt-res' : '') + '">' + escapeHtml(parts[1]) + '</tspan>' + (parts[2] ? ' ' + escapeHtml(parts[2]) : '') + '</text>';
        return '<g><path class="vn-flow' + cls + '" d="' + f.d + '" marker-end="url(#' + marker + ')"/><rect class="' + pillCls + '" x="' + f.px + '" y="' + f.py + '" width="' + f.pw + '" height="22" rx="11"/>' + txt + '</g>';
      }).join('') + '</g>';
    // 큰 원부터 먼저 그려 작은 원의 라벨이 위에 오게 한다
    const ordered = D.nodes.slice().sort((a, b) => b.r - a.r);
    const nodes = ordered.map((n, i) => vennNodeSvg(n, i)).join('');
    return '<svg id="vennSvg" class="venn-svg" viewBox="0 0 480 452" role="group" aria-label="\'27년 예산 8개 프로그램 정책 영역 벤다이어그램 — 원을 누르면 프로그램별 상세가 열립니다">'
      + '<defs>' + defs + '</defs>' + hulls + flows + '<g class="vn-nodes">' + nodes + '</g></svg>';
  }

  function prKpisHtml() {
    const T = PROGRAM_DATA.total;
    const nodes = PROGRAM_DATA.nodes;
    const dec = nodes.filter(n => n.diff < 0).length;
    const inc = nodes.filter(n => n.diff > 0 && n.pct !== null).length;
    const sur = nodes.filter(n => n.pct === null && n.diff > 0).length;
    const trTxt = nodes.filter(n => n.transfer).map(n => n.tname + ' ' + prJo(n.transfer)).join(' + ');
    return '<div class="ag-kpis pr-kpis">'
      + '<div class="ag-kpi ag-kpi-cur">'
      + '<div class="ag-kpi-label">\'27년 예산 프로그램별 합계 (8개 프로그램)</div>'
      + '<div class="ag-kpi-nums"><span class="ag-kpi-item"><span class="ag-kpi-word">\'26</span><b class="ag-num">' + prJoWonHtml(T.b26) + '</b></span>'
      + '<span class="ag-arrow" aria-hidden="true">→</span>'
      + '<span class="ag-kpi-item"><span class="ag-kpi-word">\'27</span><b class="ag-num">' + prJoWonHtml(T.b27) + '</b></span>'
      + '<span class="ag-kpi-diff ' + prDir(T.pct, T.diff) + '">' + prJoWonHtml(T.diff, prSignCh(T.diff)) + ' (' + prPct(T.pct, T.diff) + ')</span></div>'
      + '<div class="ag-kpi-sub">8개 프로그램 합계</div>'
      + '</div>'
      + '<div class="ag-kpi">'
      + '<div class="ag-kpi-label">프로그램 구성 · 미래기금 이관</div>'
      + '<div class="ag-kpi-nums"><span class="ag-kpi-item">8개 프로그램</span><span class="ag-kpi-item">감소 <em class="ag-kpi-em">' + dec + '</em>개</span><span class="ag-kpi-item">증가 <em class="ag-kpi-em">' + inc + '</em>개</span><span class="ag-kpi-item">순증 <em class="ag-kpi-em">' + sur + '</em>개</span></div>'
      + '<div class="ag-kpi-sub">미래기금 이관 <b>' + prJo(PROGRAM_DATA.transferTotal) + '</b> (' + escapeHtml(trTxt) + ')</div>'
      + '</div></div>';
  }

  function prCardsHtml() {
    return '<div class="pr-grid">' + PROGRAM_DATA.nodes.map(n => {
      const dir = prDir(n.pct, n.diff);
      return '<button type="button" class="pr-card" data-pr-pick="' + n.id + '" style="--c1:' + n.c1 + ';--c2:' + n.c2 + '" aria-label="' + escapeHtml(n.name) + ' 상세 보기">'
        + '<span class="pr-card-top"><span class="pr-dot"></span><span class="pr-card-name">' + escapeHtml(n.tname) + '</span></span>'
        + '<span class="pr-card-nums"><b class="pr-card-amt">' + prNum(n.b27) + '<i>억</i></b><span class="pr-card-pct pr-dir-' + dir + '">' + prPct(n.pct, n.diff) + '</span></span>'
        + '<span class="pr-card-sub">' + escapeHtml(prJo(n.b27)) + ' · 비중 ' + n.share.toFixed(1) + '% · ' + n.rank + '위</span>'
        + '</button>';
    }).join('') + '</div>';
  }

  function prTableHtml() {
    const T = PROGRAM_DATA.total;
    const rows = PROGRAM_DATA.nodes.map(n => {
      const dir = prDir(n.pct, n.diff);
      return '<tr data-pr-row="' + n.id + '">'
        + '<td class="pr-t-name"><span class="pr-dot" style="--c1:' + n.c1 + ';--c2:' + n.c2 + '"></span>' + escapeHtml(n.tname) + '</td>'
        + '<td class="pr-t-amt">' + (n.b26 === null ? '<span class="pr-dash">—</span>' : prNum(n.b26)) + '</td>'
        + '<td class="pr-t-amt pr-t-cur">' + prNum(n.b27) + '</td>'
        + '<td class="pr-t-diff pr-dir-' + dir + '">' + prSigned(n.diff) + '</td>'
        + '<td class="pr-t-pct pr-dir-' + dir + '">' + prPct(n.pct, n.diff) + '</td>'
        + '</tr>';
    }).join('');
    return '<div class="pr-tablebox"><table class="pr-table" aria-label="8개 프로그램 예산 비교표 (단위: 억원)">'
      + '<colgroup><col class="pr-c-name"><col class="pr-c-amt"><col class="pr-c-amt"><col class="pr-c-diff"><col class="pr-c-pct"></colgroup>'
      + '<thead><tr><th class="pr-h-name" scope="col">프로그램</th><th scope="col">\'26</th><th scope="col">\'27</th><th scope="col">증감</th><th scope="col">증감률</th></tr></thead>'
      + '<tbody>' + rows
      + '<tr class="pr-total"><th scope="row">합계</th><td class="pr-t-amt">' + prNum(T.b26) + '</td><td class="pr-t-amt pr-t-cur">' + prNum(T.b27) + '</td><td class="pr-t-diff pr-dir-up">+' + prNum(T.diff) + '</td><td class="pr-t-pct pr-dir-up">+' + T.pct + '%</td></tr>'
      + '</tbody></table></div>';
  }

  function prAllHtml() {
    return prKpisHtml();
  }

  function prFocusHtml(id) {
    const nodes = PROGRAM_DATA.nodes;
    const T = PROGRAM_DATA.total;
    const n = prNode(id);
    if (!n) return '';
    const idx = nodes.findIndex(x => x.id === id);
    const prev = nodes[(idx + nodes.length - 1) % nodes.length];
    const next = nodes[(idx + 1) % nodes.length];
    const dom = PROGRAM_DATA.domains.find(d => d.id === n.domain) || { name: '' };
    const dir = prDir(n.pct, n.diff);
    const majors = n.major.map(m => '<li><span class="pr-m-name">' + escapeHtml(m.n) + '</span>' + (m.a ? '<span class="pr-m-amt">' + escapeHtml(m.a.replace(/→/g, ' → ')) + '</span>' : '') + '</li>').join('');
    const diffConv = prPct(n.pct, n.diff);
    let transferHtml = '';
    if (n.transfer) {
      transferHtml = '<div class="pr-fc-transfer"><span class="pr-fc-tr-ico" aria-hidden="true">↗</span><span><b>미래기금으로 ' + prJo(n.transfer) + ' 이관</b><span class="pr-fc-tr-sub">' + escapeHtml(n.transferText || '') + '</span></span></div>';
    }
    let resOutHtml = '';
    if (n.id === RES_TRANSFER.from) {
      resOutHtml = '<div class="pr-fc-transfer pr-fc-transfer-res"><span class="pr-fc-tr-ico" aria-hidden="true">↗</span><span><b>자원안보기금으로 ' + RES_TRANSFER.total + '억 이관</b><span class="pr-fc-tr-sub">' + escapeHtml(RES_TRANSFER.note) + ' — ' + RES_TRANSFER.items.map(it => escapeHtml(it.n) + ' ' + escapeHtml(it.a)).join(' · ') + '</span></span></div>';
    }
    let receivedHtml = '';
    if (n.id === 'future') {
      const trs = nodes.filter(x => x.transfer);
      const share = Math.round(PROGRAM_DATA.transferTotal / n.b27 * 1000) / 10;
      receivedHtml = '<div class="pr-fc-sec"><div class="pr-fc-sec-t">미래기금 유입 <span class="pr-fc-sec-sub2">(고용창출·직업능력개발 → 미래기금)</span></div><ul class="pr-fc-transfers">'
        + trs.map(t => '<li><span class="pr-dot" style="--c1:' + t.c1 + ';--c2:' + t.c2 + '"></span><span class="pr-tr-n">' + escapeHtml(t.tname) + '</span><b>' + prJo(t.transfer) + '</b></li>').join('')
        + '<li class="pr-tr-sum"><span>미래기금 이관 합계</span><b>' + prJo(PROGRAM_DATA.transferTotal) + '</b><span class="pr-tr-share">\'27 ' + escapeHtml(n.tname) + ' ' + prJo(n.b27) + ' 중 ' + share.toFixed(1) + '%</span></li></ul></div>'
        + '<div class="pr-fc-sec pr-fc-sec-res"><div class="pr-fc-sec-t">자원안보기금 유입 <span class="pr-fc-sec-sub2">(구 에특회계 진폐 3개 사업)</span></div><ul class="pr-fc-transfers pr-fc-transfers-res">'
        + RES_TRANSFER.items.map(it => '<li><span class="pr-dot"></span><span class="pr-tr-n">' + escapeHtml(it.n) + ' <span class="pr-fc-sec-sub2">' + escapeHtml(it.code) + '</span></span><b>' + escapeHtml(it.a) + '</b></li>').join('')
        + '<li class="pr-tr-sum"><span>진폐 3개 사업 합계</span><b>' + RES_TRANSFER.total + '억</b><span class="pr-tr-share">' + escapeHtml(RES_TRANSFER.note) + ' · 미래기금 이관과 별도</span></li></ul>'
        + '<div class="pr-fc-note">※ 원문 「미래기금, 자원안보기금」 ' + prJo(n.b27) + '에는 자체 신규 사업과 위 미래기금·자원안보기금 이관이 모두 포함됩니다.</div></div>';
    }
    return '<div class="pr-fc" style="--c1:' + n.c1 + ';--c2:' + n.c2 + '">'
      + '<div class="pr-fc-top"><span class="pr-fc-domain"><span class="pr-dot"></span>' + escapeHtml(dom.name) + '</span><span class="pr-fc-rank">\'27 비중 ' + n.share.toFixed(1) + '% · 8개 중 ' + n.rank + '위</span></div>'
      + '<h3 class="pr-fc-title">' + escapeHtml(n.name) + '</h3>'
      + (n.origName && n.origName.replace(/\s+/g, ' ').trim() !== n.name ? '<div class="pr-fc-orig">원문 표기: ' + escapeHtml(n.origName) + '</div>' : '')
      + '<div class="pr-fc-kpis">'
      + '<div class="pr-fc-kpi"><span class="lab">\'26년</span><span class="valrow"><b class="val">' + (n.b26 === null ? '—' : prJoWonHtml(n.b26)) + '</b></span></div>'
      + '<div class="pr-fc-kpi pr-fc-cur"><span class="lab">\'27년</span><span class="valrow"><b class="val">' + prJoWonHtml(n.b27) + '</b></span></div>'
      + '<div class="pr-fc-kpi"><span class="lab">증감</span><span class="valrow"><b class="val pr-dir-' + dir + '">' + prJoWonHtml(n.diff, prSignCh(n.diff)) + '</b></span><span class="conv">' + escapeHtml(diffConv) + '</span></div>'
      + '<div class="pr-fc-kpi"><span class="lab">비중</span><span class="valrow"><b class="val">' + n.share.toFixed(1) + '</b><span class="u">%</span></span><span class="conv">\'27 합계 ' + prJo(T.b27) + ' 중 · ' + n.rank + '위</span></div>'
      + '</div>'
      + '<div class="pr-fc-share" aria-hidden="true"><span style="width:' + Math.max(n.share, 1.5).toFixed(1) + '%"></span></div>'
      + '<div class="pr-fc-sec"><div class="pr-fc-sec-t">주요사업 심의결과</div><ul class="pr-fc-majors">' + majors + '</ul></div>'
      + transferHtml + resOutHtml + receivedHtml
      + '<div class="pr-fc-nav"><button type="button" class="pr-navbtn" data-pr-pick="' + prev.id + '"><span aria-hidden="true">‹</span> ' + escapeHtml(prev.tname) + '</button><button type="button" class="pr-navbtn pr-navbtn-all" data-pr-all-btn>전체 보기</button><button type="button" class="pr-navbtn" data-pr-pick="' + next.id + '">' + escapeHtml(next.tname) + ' <span aria-hidden="true">›</span></button></div>'
      + '</div>';
  }

  function prFootHtml() {
    return VISUAL.PR_FOOT_HTML || '';
  }

  // ---------------------------------------------------------------- '27년 예산 정책대상·테마별 현황 — 독립 박스 2개(대상별 5 · 테마별 4) + 둥근 사각형 블록 (v1.4.25)
  // 대상별 5개: 원문 참고 5 「정책 대상별 예산현황」(HWPX) 정본 + 엑셀 로우데이터 세부사업
  // 테마별 4개: 의무지출·산재예방·AI 첨단·정보화 — 의무지출·정보화는 원문 참고 12 HWPX 표 그대로, 산재예방·AI 첨단은 엑셀 로우데이터
  const TARGET_DATA = VISUAL.TARGET_DATA || { unit: '억원', src: '', groups: [], items: [], foreign: {}, note: '', src2: '' };
  let tgSel = null;
  const TG_MOSAIC = {
    target: [['parents', 7], ['youth', 5], ['disabled', 5], ['midage', 4], ['nonstd', 3]],
    theme: ['duty', 'safety', 'ai', 'info'],
  };
  // 그룹별 독립 스케일 — 대상별 최대(일하는 부모) = 100%, 테마별 최대(의무지출) = 100%
  const TG_GROUP_MAX = {};
  TARGET_DATA.groups.forEach(g => {
    TG_GROUP_MAX[g.id] = Math.max.apply(null, TARGET_DATA.items.filter(x => x.group === g.id).map(x => x.b27));
  });
  const TG_BAR_MIN = { target: 6, theme: 3.5 };
  function tgItem(id) { return TARGET_DATA.items.find(x => x.id === id); }
  function tgGroup(id) { return TARGET_DATA.groups.find(g => g.id === id) || { id: id, label: '' }; }
  function tgGroupMax(id) { return TG_GROUP_MAX[id] || 1; }
  function tgFmt(v) {
    const n = Math.round(Number(v) * 10) / 10;
    return n.toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }
  function tgSigned(v) {
    const n = Math.round(Number(v) * 10) / 10;
    return n > 0 ? '+' + tgFmt(n) : (n < 0 ? '△' + tgFmt(Math.abs(n)) : '0.0');
  }
  function tgSumPct(x) {
    if (!x.sum26) return '—';
    const r = x.sumDiff / x.sum26 * 100;
    return (r > 0 ? '+' : (r < 0 ? '△' : '')) + Math.abs(r).toFixed(1) + '%';
  }
  // v1.4.27: 금액 표기 통일 — 0조 0,000억원 / 0,000억원 (1조 미만은 억원만)
  function tgWon(v) {
    const n = Math.round(Number(v) || 0);
    const a = Math.abs(n);
    const jo = Math.floor(a / 10000), rest = a % 10000;
    const sign = n < 0 ? '△' : '';
    if (jo > 0) return sign + jo + '조' + (rest ? ' ' + prNum(rest) + '억원' : '원');
    return sign + prNum(a) + '억원';
  }
  function tgAmtHtml(v) {
    const n = Math.round(Number(v) || 0);
    const a = Math.abs(n);
    const jo = Math.floor(a / 10000), rest = a % 10000;
    const sign = n < 0 ? '△' : '';
    if (jo > 0) return sign + jo + '<i>조</i>' + (rest ? ' ' + prNum(rest) + '<i>억원</i>' : '<i>원</i>');
    return sign + prNum(a) + '<i>억원</i>';
  }

  function tgBlocksHtml() {
    return TARGET_DATA.groups.map(g => {
      const isTheme = g.id === 'theme';
      const cells = (TG_MOSAIC[g.id] || []).map(pair => {
        const id = isTheme ? pair : pair[0], span = isTheme ? 0 : pair[1];
        const x = tgItem(id);
        if (!x) return '';
        const dir = prDir(x.pct, x.diff);
        const w = Math.max(TG_BAR_MIN[g.id] || 4, Math.round(x.b27 / tgGroupMax(g.id) * 1000) / 10);
        return '<button type="button" class="tg-block' + (span ? ' tg-span-' + span : '') + '" data-tg-pick="' + x.id + '" aria-pressed="false" style="--c1:' + x.c1 + ';--c2:' + x.c2 + '" aria-label="' + escapeHtml(x.name) + " · '27년 " + tgWon(x.b27) + ' · ' + prPct(x.pct, x.diff) + '">'
          + '<span class="tg-b-name">' + escapeHtml(x.name) + '</span>'
          + '<span class="tg-b-amt">' + tgAmtHtml(x.b27) + '</span>'
          + '<span class="tg-b-foot"><span class="tg-b-pct pr-dir-' + dir + '">' + prPct(x.pct, x.diff) + '</span><span class="tg-b-meta">\'26 ' + tgWon(x.b26) + '</span></span>'
          + '<span class="tg-b-bar" aria-hidden="true"><i style="width:' + w.toFixed(1) + '%"></i></span>'
          + '</button>';
      }).join('');
      const n = (TG_MOSAIC[g.id] || []).length;
      return '<section class="tg-group tg-group-' + g.id + '" aria-label="' + escapeHtml(g.label.replace('❖ ', '')) + ' 박스">'
        + '<div class="tg-group-head"><span class="tg-group-t">' + escapeHtml(g.label) + '</span><span class="tg-group-n">' + n + '개</span><span class="tg-group-d">' + escapeHtml(g.desc || '') + '</span></div>'
        + '<div class="tg-grid' + (isTheme ? ' tg-grid-theme' : ' tg-grid-target') + '">' + cells + '</div>'
        + '</section>';
    }).join('');
  }

  function tgFocusHtml(id) {
    const items = TARGET_DATA.items;
    const x = tgItem(id);
    if (!x) return '';
    const idx = items.findIndex(i => i.id === id);
    const prev = items[(idx + items.length - 1) % items.length];
    const next = items[(idx + 1) % items.length];
    const g = tgGroup(x.group);
    const dir = prDir(x.pct, x.diff);
    const inGroup = items.filter(i => i.group === x.group);
    const gRank = inGroup.findIndex(i => i.id === id) + 1;
    const rowsHtml = x.rows.map(r => {
      const d = prDir(r.pct, r.diff);
      return '<tr><td class="pr-t-name tg-r-name">' + (r.acct ? '<span class="tg-r-acct" title="' + escapeHtml(r.acct) + '">' + escapeHtml(accountAbbr(r.acct)) + '</span>' : (r.code ? '<span class="tg-r-code">' + escapeHtml(r.code) + '</span>' : '')) + escapeHtml(r.n) + '</td>'
        + '<td class="pr-t-amt">' + tgFmt(r.v26) + '</td>'
        + '<td class="pr-t-amt pr-t-cur">' + tgFmt(r.v27) + '</td>'
        + '<td class="pr-t-diff pr-dir-' + d + '">' + tgSigned(r.diff) + '</td>'
        + '<td class="pr-t-pct pr-dir-' + d + '">' + prPct(r.pct, r.diff) + '</td></tr>';
    }).join('');
    const sdir = x.sumDiff > 0 ? 'up' : (x.sumDiff < 0 ? 'down' : 'flat');
    const sumRow = '<tr class="pr-total"><th scope="row">' + (x.src === 'hwpx' ? '합계' : '합계 (엑셀)') + '</th><td class="pr-t-amt">' + tgFmt(x.sum26) + '</td><td class="pr-t-amt pr-t-cur">' + tgFmt(x.sum27) + '</td><td class="pr-t-diff pr-dir-' + sdir + '">' + tgSigned(x.sumDiff) + '</td><td class="pr-t-pct pr-dir-' + sdir + '">' + tgSumPct(x) + '</td></tr>';
    const gTop = inGroup.slice().sort((a, b) => b.b27 - a.b27)[0];
    const sharePct = Math.min(100, Math.round(x.b27 / gTop.b27 * 1000) / 10);
    return '<div class="pr-fc tg-fc" style="--c1:' + x.c1 + ';--c2:' + x.c2 + '">'
      + '<div class="pr-fc-top"><span class="pr-fc-domain"><span class="pr-dot"></span>' + escapeHtml(g.label.replace('❖ ', '')) + ' 블록</span><span class="pr-fc-rank">' + escapeHtml(g.label) + ' ' + inGroup.length + '개 중 ' + gRank + '번째</span></div>'
      + '<h3 class="pr-fc-title">' + escapeHtml(x.name) + '</h3>'
      + '<div class="pr-fc-kpis">'
      + '<div class="pr-fc-kpi"><span class="lab">\'26년</span><span class="valrow"><b class="val">' + prJoWonHtml(x.b26) + '</b></span></div>'
      + '<div class="pr-fc-kpi pr-fc-cur"><span class="lab">\'27년</span><span class="valrow"><b class="val">' + prJoWonHtml(x.b27) + '</b></span></div>'
      + '<div class="pr-fc-kpi"><span class="lab">증감</span><span class="valrow"><b class="val pr-dir-' + dir + '">' + prJoWonHtml(x.diff, prSignCh(x.diff)) + '</b></span><span class="conv">' + prPct(x.pct, x.diff) + '</span></div>'
      + '<div class="pr-fc-kpi"><span class="lab">\'27 규모</span><span class="valrow"><b class="val">' + sharePct.toFixed(1) + '</b><span class="u">%</span></span><span class="conv">' + (x.group === 'theme' ? '테마별' : '대상별') + ' 최대(' + escapeHtml(gTop.name) + ') 대비</span></div>'
      + '</div>'
      + '<div class="pr-fc-share" aria-hidden="true"><span style="width:' + Math.max(sharePct, 1.5).toFixed(1) + '%"></span></div>'
      + '<div class="pr-fc-sec"><div class="pr-fc-sec-t">' + (x.src === 'hwpx' ? '구성 사업 ' : '세부사업 ') + x.rows.length + '개 <span class="tg-sec-sub">(단위: 억원)</span></div>'
      + '<div class="pr-tablebox tg-tblbox"><table class="pr-table tg-table" aria-label="' + escapeHtml(x.name) + ' ' + (x.src === 'hwpx' ? '구성 사업' : '세부사업') + ' 목록 (단위: 억원)">'
      + '<colgroup><col class="pr-c-name"><col class="pr-c-amt"><col class="pr-c-amt"><col class="pr-c-diff"><col class="pr-c-pct"></colgroup>'
      + '<thead><tr><th class="pr-h-name" scope="col">' + (x.src === 'hwpx' ? '사업명 · 회계/기금' : '세부사업') + '</th><th scope="col">\'26</th><th scope="col">\'27</th><th scope="col">증감</th><th scope="col">증감률</th></tr></thead>'
      + '<tbody>' + rowsHtml + sumRow + '</tbody></table></div>'
      + '</div>'
      + '<div class="pr-fc-nav"><button type="button" class="pr-navbtn" data-tg-pick="' + prev.id + '"><span aria-hidden="true">‹</span> ' + escapeHtml(prev.name) + '</button><button type="button" class="pr-navbtn pr-navbtn-all" data-tg-all-btn>전체 보기</button><button type="button" class="pr-navbtn" data-tg-pick="' + next.id + '">' + escapeHtml(next.name) + ' <span aria-hidden="true">›</span></button></div>'
      + '</div>';
  }

  function tgInnerHtml() {
    return '<div class="pr-bar"><button type="button" class="pr-chip" id="tgAllChip" aria-pressed="true">↺ 전체 보기</button><span class="pr-sel" id="tgSelTxt" aria-live="polite"></span></div>'
      + '<div class="tg-stage"><div class="tg-mosaic" id="tgMosaic">' + tgBlocksHtml() + '</div></div>'
      + '<div id="tgDetail" class="pr-detail" hidden><div class="pr-focus" data-tg-focus hidden></div></div>';
  }

  function tgApplySelection(id, opts) {
    const body = document.getElementById('programBody');
    if (!body) return;
    const panel = body.querySelector('#targetPanel');
    if (!panel) return;
    if (id && !tgItem(id)) id = null;
    tgSel = id;
    const mosaic = panel.querySelector('#tgMosaic');
    if (mosaic) {
      mosaic.classList.toggle('has-sel', !!id);
      Array.from(mosaic.querySelectorAll('.tg-block')).forEach(b => {
        const on = !!id && b.dataset.tgPick === id;
        b.classList.toggle('is-sel', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    const det = panel.querySelector('#tgDetail');
    const foc = panel.querySelector('[data-tg-focus]');
    const chip = panel.querySelector('#tgAllChip');
    const selTxt = panel.querySelector('#tgSelTxt');
    const x = id ? tgItem(id) : null;
    if (id) {
      if (det) det.hidden = false;
      if (foc) { foc.hidden = false; foc.innerHTML = tgFocusHtml(id); }
      if (chip) chip.setAttribute('aria-pressed', 'false');
      if (selTxt) selTxt.textContent = '선택: ' + x.name;
    } else {
      if (foc) { foc.hidden = true; foc.innerHTML = ''; }
      if (det) det.hidden = true;
      if (chip) chip.setAttribute('aria-pressed', 'true');
      if (selTxt) selTxt.textContent = '';
    }
    if (opts && opts.scroll) {
      const target = id ? foc : panel.querySelector('.tg-stage');
      if (target && target.scrollIntoView) {
        try { target.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) {}
      }
    }
    if (id && opts && opts.reveal && foc) {
      const sb = body.closest ? body.closest('.sheet-body') : null;
      if (sb && foc.getBoundingClientRect) {
        const fr = foc.getBoundingClientRect(), sr = sb.getBoundingClientRect();
        if (fr.top > sr.bottom - 70) {
          try { sb.scrollTo({ top: sb.scrollTop + (fr.top - sr.top) - 10, behavior: 'smooth' }); }
          catch (e) { try { foc.scrollIntoView({ block: 'start' }); } catch (e2) {} }
        }
      }
    }
  }

  function prSetTab(tab) {
    const name = tab === 'target' ? 'target' : (tab === 'program' ? 'program' : 'structure');
    const overlay = document.getElementById('programOverlay');
    if (!overlay) return;
    const ts = overlay.querySelector('#prTabStructure'), tp = overlay.querySelector('#prTabProgram'), tt = overlay.querySelector('#prTabTarget');
    const ps = overlay.querySelector('#structurePanel'), pp = overlay.querySelector('#programPanel'), pt = overlay.querySelector('#targetPanel');
    if (ts) { ts.setAttribute('aria-selected', name === 'structure' ? 'true' : 'false'); ts.tabIndex = name === 'structure' ? 0 : -1; }
    if (tp) { tp.setAttribute('aria-selected', name === 'program' ? 'true' : 'false'); tp.tabIndex = name === 'program' ? 0 : -1; }
    if (tt) { tt.setAttribute('aria-selected', name === 'target' ? 'true' : 'false'); tt.tabIndex = name === 'target' ? 0 : -1; }
    if (ps) ps.hidden = name !== 'structure';
    if (pp) pp.hidden = name !== 'program';
    if (pt) pt.hidden = name !== 'target';
    const title = overlay.querySelector('#programTitle'), sub = overlay.querySelector('.pr-sub');
    if (title) title.textContent = name === 'structure' ? "📊 '27년 고용노동부 예산구조" : (name === 'target' ? "👥 '27년 예산 정책대상·테마별 현황" : "📊 '27년 예산 프로그램별 현황");
    if (sub) {
      const subTxt = name === 'structure' ? "'27년 국회확정 정본" : '';
      sub.textContent = subTxt;
      if (subTxt) sub.removeAttribute('hidden'); else sub.setAttribute('hidden', '');
    }
    const body = document.getElementById('programBody');
    if (body) body.scrollTop = 0;
  }

  function prApplySelection(id, opts) {
    const body = document.getElementById('programBody');
    if (!body) return;
    if (id && !prNode(id)) id = null;
    prSel = id;
    const svg = body.querySelector('#vennSvg');
    if (svg) {
      svg.classList.toggle('has-sel', !!id);
      const nodesG = svg.querySelector('.vn-nodes');
      if (nodesG) {
        // 원래 순서(작은 원이 위에 오는 순서)대로 다시 붙인 뒤, 선택된 원만 맨 끝으로 올린다
        Array.from(nodesG.querySelectorAll('.venn-node')).sort((a, b) => Number(a.dataset.ord) - Number(b.dataset.ord)).forEach(g => {
          const on = !!id && g.dataset.prog === id;
          g.classList.toggle('is-sel', on);
          g.setAttribute('aria-pressed', on ? 'true' : 'false');
          nodesG.appendChild(g);
        });
        if (id) {
          const selG = nodesG.querySelector('.venn-node[data-prog="' + id + '"]');
          if (selG) nodesG.appendChild(selG);
        }
      }
    }
    const all = body.querySelector('[data-pr-all]');
    const foc = body.querySelector('[data-pr-focus]');
    const chip = body.querySelector('#prAllChip');
    const selTxt = body.querySelector('#prSelTxt');
    const n = id ? prNode(id) : null;
    if (id) {
      if (all) all.hidden = true;
      if (foc) { foc.hidden = false; foc.innerHTML = prFocusHtml(id); }
      if (chip) chip.setAttribute('aria-pressed', 'false');
      if (selTxt) selTxt.textContent = '선택: ' + n.tname;
    } else {
      if (all) all.hidden = false;
      if (foc) { foc.hidden = true; foc.innerHTML = ''; }
      if (chip) chip.setAttribute('aria-pressed', 'true');
      if (selTxt) selTxt.textContent = '';
    }
    if (opts && opts.scroll) {
      const target = id ? foc : all;
      if (target && target.scrollIntoView) {
        try { target.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) {}
      }
    }
    // 원을 눌렀을 때 집중 카드가 화면 아래쪽에 아예 안 보이면(넓은 화면) 시트 본문을 부드럽게 그 위치로 옮긴다.
    // 모바일처럼 카드 윗부분이 이미 보이면 스크롤하지 않아 선택된 원이 그대로 보인다.
    if (id && opts && opts.reveal && foc) {
      const sb = body.closest ? body.closest('.sheet-body') : null;
      if (sb && foc.getBoundingClientRect) {
        const fr = foc.getBoundingClientRect(), sr = sb.getBoundingClientRect();
        if (fr.top > sr.bottom - 70) {
          try { sb.scrollTo({ top: sb.scrollTop + (fr.top - sr.top) - 10, behavior: 'smooth' }); }
          catch (e) { try { foc.scrollIntoView({ block: 'start' }); } catch (e2) {} }
        }
      }
    }
  }

  function prEnsureBuilt() {
    if (prBuilt) return;
    const body = document.getElementById('programBody');
    if (!body) return;
    const legend = PROGRAM_DATA.domains.map(d => '<span class="pr-lg vn-d-' + d.id + '"><i class="pr-lg-dot"></i>' + escapeHtml(d.name) + '</span>').join('')
      + (VISUAL.PR_LEGEND_FLOWS || '');
    body.innerHTML = '<div class="pr-panel" id="structurePanel" role="tabpanel" aria-labelledby="prTabStructure"><div class="bs-wrap">' + bsInnerHtml() + '</div></div>'
      + '<div class="pr-panel" id="programPanel" role="tabpanel" aria-labelledby="prTabProgram" hidden><div class="pr-wrap">'
      + '<div class="pr-bar"><button type="button" class="pr-chip" id="prAllChip" aria-pressed="true">↺ 전체 보기</button><span class="pr-sel" id="prSelTxt" aria-live="polite"></span></div>'
      + '<div class="pr-stage">' + vennSvgHtml() + '<div class="pr-legend" aria-hidden="true">' + legend + '</div>'
      + '</div>'
      + '<div id="vennDetail" class="pr-detail"><div class="pr-all" data-pr-all>' + prAllHtml() + '</div><div class="pr-focus" data-pr-focus hidden></div></div>'
      + '</div></div>'
      + '<div class="pr-panel" id="targetPanel" role="tabpanel" aria-labelledby="prTabTarget" hidden><div class="tg-wrap">' + tgInnerHtml() + '</div></div>';
    prBuilt = true;
    body.addEventListener('click', e => {
      if (e.target.closest('#prAllChip') || e.target.closest('[data-pr-all-btn]')) { prApplySelection(null); return; }
      const pick = e.target.closest('[data-pr-pick]');
      if (pick) { prApplySelection(pick.dataset.prPick, { scroll: true }); return; }
      const row = e.target.closest('tr[data-pr-row]');
      if (row) { prApplySelection(row.dataset.prRow, { scroll: true }); return; }
      if (e.target.closest('#tgAllChip') || e.target.closest('[data-tg-all-btn]')) { tgApplySelection(null, { scroll: true }); return; }
      const tpick = e.target.closest('[data-tg-pick]');
      if (tpick) {
        const tid = tpick.dataset.tgPick;
        if (tpick.classList.contains('tg-block')) tgApplySelection(tgSel === tid ? null : tid, { reveal: true });
        else tgApplySelection(tid, { scroll: true });
        return;
      }
      const bcard = e.target.closest('.bs-card, .bs-cc, .bsf-node');
      if (bcard) {
        const aid = bcard.dataset.bsAcct;
        bsApplySelection(bsSel === aid ? null : aid, { scroll: true });
        return;
      }
      if (e.target.closest('#bsDetailClose')) { bsApplySelection(null); return; }
    });
    body.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const bnode = e.target.closest ? e.target.closest('.bsf-node') : null;
      if (!bnode) return;
      e.preventDefault();
      const aid = bnode.dataset.bsAcct;
      bsApplySelection(bsSel === aid ? null : aid, { scroll: true });
    });
    const prTabs = document.querySelector('#programOverlay .pr-tabs');
    if (prTabs && !prTabs.dataset.bound) {
      prTabs.dataset.bound = '1';
      prTabs.addEventListener('click', e => {
        const b = e.target.closest('.pr-tab');
        if (b) prSetTab(b.dataset.prTab);
      });
      prTabs.addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        const b = e.target.closest('.pr-tab');
        if (!b) return;
        e.preventDefault();
        const order = ['structure', 'program', 'target'];
        const cur = order.indexOf(b.dataset.prTab);
        const next = order[(cur + (e.key === 'ArrowRight' ? 1 : order.length - 1)) % order.length];
        prSetTab(next);
        const nb = prTabs.querySelector('.pr-tab[aria-selected="true"]');
        if (nb) nb.focus();
      });
    }
    const svg = body.querySelector('#vennSvg');
    if (svg) {
      svg.addEventListener('click', e => {
        const g = e.target.closest('.venn-node');
        if (!g) return;
        const id = g.dataset.prog;
        prApplySelection(prSel === id ? null : id, { reveal: true });
      });
      svg.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const g = e.target.closest('.venn-node');
        if (!g) return;
        e.preventDefault();
        const id = g.dataset.prog;
        prApplySelection(prSel === id ? null : id, { reveal: true });
      });
    }
  }

  function rawCloseProgram() { if (els.programBackdrop) els.programBackdrop.classList.remove('open'); }
  function closeProgram() { requestCloseOverlay('program', rawCloseProgram); }
  if (els.closeProgramBtn) els.closeProgramBtn.addEventListener('click', closeProgram);
  if (els.programBackdrop) els.programBackdrop.addEventListener('click', e => {
    if (e.target === els.programBackdrop) closeProgram();
  });
  function openProgramModal(opts) {
    if (!els.programBackdrop) return;
    prEnsureBuilt();
    els.programBackdrop.classList.add('open');
    prApplySelection(null);
    tgApplySelection(null);
    bsApplySelection(null);
    prSetTab('structure');
    if (!(opts && opts.noHistory)) pushOverlay('program');
  }
  if (els.openProgramBtn) els.openProgramBtn.addEventListener('click', openProgramModal);

  // ---------------------------------------------------------------- 출연·보조·민간위탁 비교 (추가참고 12 · v1.4.20)
  function rawCloseOutsource() { if (els.outsourceBackdrop) els.outsourceBackdrop.classList.remove('open'); }
  function closeOutsource() { requestCloseOverlay('outsource', rawCloseOutsource); }
  if (els.closeOutsourceBtn) els.closeOutsourceBtn.addEventListener('click', closeOutsource);
  if (els.outsourceBackdrop) els.outsourceBackdrop.addEventListener('click', e => {
    if (e.target === els.outsourceBackdrop) closeOutsource();
  });
  function openOutsourceModal(opts) {
    if (!els.outsourceBackdrop) return;
    els.outsourceBackdrop.classList.add('open');
    syncExtraXScroll();
    if (!(opts && opts.noHistory)) pushOverlay('outsource');
  }

  // ---------------------------------------------------------------- '27년 청년 공공일자리 예산 반영 현황 (추가참고 13 · v1.4.40)
  // 원본: 노동부_청년_공공일자리_예산_반영_현황_정리본.hwpx — 22개 사업(노동부 자체 3 · 산하기관 19)
  // 전체 표는 인원·기간·'27 확정 금액이 중심이고, 각 사업 행을 누르면 그 아래에
  // 당초 요구내용 / '27 본예산(확정 기준) 세부 내역이 펼쳐진다(재클릭 시 접힘).
  const YOUTH_JOBS = (window.BudgetFunds && window.BudgetFunds.YOUTH_JOBS) || { title: '', rows: [] };
  const YJ_SCOPES = [
    { id: 'all', label: '전체' },
    { id: 'self', label: '노동부 자체' },
    { id: 'agency', label: '산하기관' },
  ];
  let yjScope = 'all';
  const yjOpenSet = {};
  function yjFmt(n) {
    const v = Math.round(Number(n) * 100) / 100;
    const parts = String(Math.abs(v)).split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (v < 0 ? '-' : '') + parts.join('.');
  }
  function yjDelta(n) {
    const v = Math.round(Number(n) * 100) / 100;
    return v === 0 ? '±0' : (v > 0 ? '+' : '△') + yjFmt(Math.abs(v));
  }
  function yjPct(req, fin) {
    if (!req) return '';
    const p = (fin - req) / req * 100;
    return (p > 0 ? '+' : p < 0 ? '-' : '') + Math.abs(p).toFixed(1) + '%';
  }
  function yjBadgeCls(b) { return b === '감축' ? 'cut' : (b === '조정' ? 'adj' : 'keep'); }
  function yjItemsHtml(side) {
    return (side.items || []).map(it => {
      const f = (it.formula && it.formula.length) ? String(it.formula[0]).replace(/^\(/, '').replace(/\)$/, '') : '';
      const subs = (it.subs || []).map(s => `<div class="yj-item-sub">${escapeHtml(s)}</div>`).join('');
      const extra = it.extra ? ` <span class="yj-item-x">${escapeHtml(it.extra)}</span>` : '';
      return `<div class="yj-item"><div class="yj-item-top"><span class="yj-item-l">${escapeHtml(it.label)}</span><span class="yj-item-v">${escapeHtml(it.amt)}${extra}</span></div>${f ? `<div class="yj-item-f">${escapeHtml(f)}</div>` : ''}${subs}</div>`;
    }).join('');
  }
  function yjNotesHtml(notes) {
    if (!notes || !notes.length) return '';
    return `<div class="yj-notes">${notes.map(n => {
      const t = String(n);
      const c = t.charAt(0) === '→' ? ' yj-note-arrow' : (t.charAt(0) === '·' ? ' yj-note-dot' : '');
      return `<div class="yj-note${c}">${escapeHtml(t)}</div>`;
    }).join('')}</div>`;
  }
  function yjDetailHtml(r) {
    const d = r.fin - r.req;
    return `<div class="yj-det">
      <section class="yj-dcol yj-dreq">
        <div class="yj-dtop"><span class="yj-dtag">당초 요구내용</span><span class="yj-damt">${yjFmt(r.reqD.amount)}<em>백만원</em></span></div>
        <div class="yj-ditems">${yjItemsHtml(r.reqD)}</div>
      </section>
      <section class="yj-dcol yj-dfin">
        <div class="yj-dtop"><span class="yj-dtag">'27 본예산 (확정 기준)</span><span class="yj-damt">${yjFmt(r.finD.amount)}<em>백만원</em></span>${d !== 0 ? `<span class="yj-ddelta">요구 대비 ${yjDelta(d)}</span>` : '<span class="yj-ddelta flat">요구와 동일</span>'}</div>
        <div class="yj-ditems">${yjItemsHtml(r.finD)}</div>
        ${yjNotesHtml(r.finD.notes)}
      </section>
    </div>`;
  }
  function yjRowHtml(r) {
    const d = r.fin - r.req;
    const open = !!yjOpenSet[r.id];
    const owner = escapeHtml(r.ownerShort || r.owner) + (r.ownerSub ? `<span class="yj-osub">${escapeHtml(r.ownerSub)}</span>` : '');
    return `<tr class="yj-row${open ? ' open' : ''}" data-yj-id="${r.id}" tabindex="0" role="button" aria-expanded="${open ? 'true' : 'false'}" aria-controls="yjDet${r.id}">
      <td class="yj-t-owner"><span class="yj-owner">${owner}</span></td>
      <td class="yj-t-name"><span class="yj-caret" aria-hidden="true">▸</span><span class="yj-name">${escapeHtml(r.name)}</span></td>
      <td class="yj-t-num"><b>${yjFmt(r.people)}</b>${r.peopleSub ? `<span class="yj-sub">${escapeHtml(r.peopleSub)}</span>` : ''}</td>
      <td class="yj-t-mon"><b>${r.months ? escapeHtml(r.months) : '—'}</b>${r.monthsSub ? `<span class="yj-sub">${escapeHtml(r.monthsSub)}</span>` : ''}</td>
      <td class="yj-t-fin"><b>${yjFmt(r.fin)}</b><span class="yj-finb"><span class="yj-badge yj-b-${yjBadgeCls(r.badge)}">${escapeHtml(r.badge)}</span>${d !== 0 ? `<span class="yj-delta">${yjDelta(d)}</span>` : ''}</span></td>
    </tr>
    <tr class="yj-det-row" id="yjDet${r.id}" data-yj-for="${r.id}"${open ? '' : ' hidden'}><td colspan="5">${yjDetailHtml(r)}</td></tr>`;
  }
  function yjToggleRow(row) {
    const id = row.dataset.yjId;
    const det = document.getElementById('yjDet' + id);
    if (!det) return;
    const willOpen = det.hidden;
    det.hidden = !willOpen;
    row.classList.toggle('open', willOpen);
    row.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    if (willOpen) yjOpenSet[id] = true; else delete yjOpenSet[id];
  }
  function renderYouthJobs() {
    const body = els.youthJobsBody;
    if (!body || !YOUTH_JOBS || !Array.isArray(YOUTH_JOBS.rows)) return;
    const all = YOUTH_JOBS.rows;
    const scoped = all.filter(r => yjScope === 'all' || r.scope === yjScope);
    const sum = (arr, k) => arr.reduce((s, r) => s + Number(r[k] || 0), 0);
    const people = sum(scoped, 'people'), reqPeople = sum(scoped, 'reqPeople'), req = sum(scoped, 'req'), fin = sum(scoped, 'fin');
    const delta = fin - req;
    const pDelta = people - reqPeople;
    const nOf = sc => all.filter(r => r.scope === sc);
    const nSelf = nOf('self').length, nAgency = nOf('agency').length;
    const bCount = b => all.filter(r => r.badge === b).length;
    const chips = YJ_SCOPES.map(s => {
      const n = s.id === 'all' ? all.length : (s.id === 'self' ? nSelf : nAgency);
      return `<button type="button" class="yj-chip" data-yj-scope="${s.id}" aria-pressed="${yjScope === s.id ? 'true' : 'false'}">${s.label}<i>${n}</i></button>`;
    }).join('');
    const kpis = `<div class="yj-kpis">
      <div class="yj-kpi"><div class="yj-kpi-l">총 사업 수</div><div class="yj-kpi-v"><em>${scoped.length}</em><span>개</span></div><div class="yj-kpi-s">노동부 자체 ${nSelf} · 산하기관 ${nAgency}</div></div>
      <div class="yj-kpi"><div class="yj-kpi-l">'27 확정 총 인원</div><div class="yj-kpi-v"><em>${yjFmt(people)}</em><span>명</span></div><div class="yj-kpi-s">당초 요구 ${yjFmt(reqPeople)}명 대비 <b class="${pDelta < 0 ? 'dn' : 'flat'}">${pDelta === 0 ? '±0' : (pDelta < 0 ? '△' : '+') + yjFmt(Math.abs(pDelta))}명</b></div></div>
      <div class="yj-kpi"><div class="yj-kpi-l">'27 확정 총액</div><div class="yj-kpi-v"><em>${yjFmt(fin)}</em><span>백만원</span></div><div class="yj-kpi-s">당초 요구 ${yjFmt(req)}백만원 대비 <b class="${delta < 0 ? 'dn' : 'flat'}">${yjDelta(delta)}</b> (${yjPct(req, fin)})</div></div>
    </div>`;
    const groupMeta = sc => {
      const rs = nOf(sc);
      return `${rs.length}개 사업 · ${yjFmt(sum(rs, 'people'))}명 · ${yjFmt(sum(rs, 'fin'))}백만원`;
    };
    let tbody = '';
    [['self', '노동부 자체'], ['agency', '산하기관']].forEach(g => {
      if (yjScope !== 'all' && yjScope !== g[0]) return;
      tbody += `<tr class="yj-grow"><td colspan="5"><div class="yj-grow-in"><span class="yj-gname">${g[1]}</span><span class="yj-gmeta">${groupMeta(g[0])}</span></div></td></tr>`;
      nOf(g[0]).forEach(r => { tbody += yjRowHtml(r); });
    });
    tbody += `<tr class="yj-total"><td colspan="2" class="yj-t-tl">합계 · ${scoped.length}개 사업</td><td class="yj-t-num"><b>${yjFmt(people)}</b></td><td class="yj-t-mon"><b>—</b></td><td class="yj-t-fin"><b>${yjFmt(fin)}</b>${delta !== 0 ? `<span class="yj-sub">${yjDelta(delta)}</span>` : ''}</td></tr>`;
    body.innerHTML = `<div class="yj-wrap">
      ${kpis}
      <div class="yj-bar"><div class="yj-chips" role="group" aria-label="구분 필터">${chips}</div><div class="yj-ccount">표시 <b>${scoped.length}</b> / ${all.length}개 사업</div></div>
      <div class="yj-tablewrap"><table class="yj-table" aria-label="'27년 청년 공공일자리 예산 반영 현황 표">
        <colgroup><col class="yj-c-owner"><col class="yj-c-name"><col class="yj-c-num"><col class="yj-c-mon"><col class="yj-c-fin"></colgroup>
        <thead><tr>
          <th scope="col" class="yj-h-owner">채용 주체</th>
          <th scope="col" class="yj-h-name">사업명</th>
          <th scope="col" class="yj-h-num">인원<small>(명)</small></th>
          <th scope="col" class="yj-h-mon">기간<small>(개월)</small></th>
          <th scope="col" class="yj-h-fin">'27 확정<small>(백만원)</small></th>
        </tr></thead>
        <tbody>${tbody}</tbody>
      </table></div>
    </div>`;
  }
  function rawCloseYouthJobs() { if (els.youthJobsBackdrop) els.youthJobsBackdrop.classList.remove('open'); }
  function closeYouthJobs() { requestCloseOverlay('youthjobs', rawCloseYouthJobs); }
  if (els.closeYouthJobsBtn) els.closeYouthJobsBtn.addEventListener('click', closeYouthJobs);
  if (els.youthJobsBackdrop) els.youthJobsBackdrop.addEventListener('click', e => {
    if (e.target === els.youthJobsBackdrop) closeYouthJobs();
  });
  function openYouthJobsModal(opts) {
    if (!els.youthJobsBackdrop) return;
    yjScope = 'all';
    Object.keys(yjOpenSet).forEach(k => { delete yjOpenSet[k]; });
    renderYouthJobs();
    els.youthJobsBackdrop.classList.add('open');
    const sb = els.youthJobsBody ? els.youthJobsBody.closest('.sheet-body') : null;
    if (sb) sb.scrollTop = 0;
    if (!(opts && opts.noHistory)) pushOverlay('youthjobs');
  }
  if (els.youthJobsBody) {
    els.youthJobsBody.addEventListener('click', e => {
      const chip = e.target.closest('.yj-chip[data-yj-scope]');
      if (chip) { yjScope = chip.dataset.yjScope; renderYouthJobs(); return; }
      const row = e.target.closest('.yj-row[data-yj-id]');
      if (row) yjToggleRow(row);
    });
    els.youthJobsBody.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const row = e.target && e.target.closest ? e.target.closest('.yj-row[data-yj-id]') : null;
      if (!row) return;
      e.preventDefault();
      yjToggleRow(row);
    });
  }


  // ---- 추가참고 와이드 표: 가로 스크롤 안내·오른쪽 페이드·마우스 드래그 (v1.4.18) ----
  function syncExtraXScroll() {
    document.querySelectorAll('#loanOverlay .xt-box, #yetaOverlay .xt-box, #agendaOverlay .xt-box, #totalCostOverlay .xt-box, #outsourceOverlay .xt-box').forEach(box => {
      const sc = box.querySelector('.ln-tablewrap, .yt-tablewrap, .ag-tablewrap, .tc-tablewrap, .os-tablewrap');
      const stage = box.querySelector('.xt-stage');
      const hint = box.querySelector('.xt-hint');
      if (!sc || !stage) return;
      const max = sc.scrollWidth - sc.clientWidth;
      const over = sc.clientWidth > 0 && max > 2;
      if (hint) hint.classList.toggle('is-on', over);
      stage.classList.toggle('show-r', over && sc.scrollLeft < max - 2);
    });
    // 총사업비 표: 2단 헤더의 둘째 줄 sticky top 오프셋 = 첫째 줄 높이 (v1.4.19)
    document.querySelectorAll('#totalCostOverlay .tc-tablewrap').forEach(w => {
      const tr = w.querySelector('.tc-table thead tr');
      if (!tr) return;
      const h = tr.getBoundingClientRect().height;
      if (h > 0) {
        const v = h.toFixed(2) + 'px';
        if (w.style.getPropertyValue('--tc-h1') !== v) w.style.setProperty('--tc-h1', v);
      }
    });
    // 예타 현황 표: 왼쪽 고정 3열(신청연도·신청구분·사업명) left 오프셋 = 실제 열 폭 (v1.4.50)
    document.querySelectorAll('#yetaOverlay .yt-tablewrap').forEach(w => {
      const ths = w.querySelectorAll('.yt-table thead th');
      if (ths.length < 3) return;
      const wy = ths[0].getBoundingClientRect().width;
      const wg = ths[1].getBoundingClientRect().width;
      if (wy <= 0 || wg <= 0) return;
      const s1 = wy.toFixed(2) + 'px', s2 = wg.toFixed(2) + 'px';
      if (w.style.getPropertyValue('--yt-w-year') !== s1) w.style.setProperty('--yt-w-year', s1);
      if (w.style.getPropertyValue('--yt-w-gub') !== s2) w.style.setProperty('--yt-w-gub', s2);
    });
  }
  (function initExtraXScroll() {
    const scs = document.querySelectorAll('#loanOverlay .ln-tablewrap, #yetaOverlay .yt-tablewrap, #agendaOverlay .ag-tablewrap, #totalCostOverlay .tc-tablewrap, #outsourceOverlay .os-tablewrap');
    scs.forEach(sc => {
      sc.addEventListener('scroll', syncExtraXScroll, { passive: true });
      let down = false, sx = 0, sl = 0, moved = false;
      sc.addEventListener('pointerdown', e => {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        if (sc.scrollWidth <= sc.clientWidth + 2) return;
        down = true; moved = false; sx = e.clientX; sl = sc.scrollLeft;
      });
      window.addEventListener('pointermove', e => {
        if (!down) return;
        const dx = e.clientX - sx;
        if (!moved && Math.abs(dx) < 5) return;
        moved = true; sc.classList.add('is-dragging');
        sc.scrollLeft = sl - dx;
        e.preventDefault();
      }, { passive: false });
      window.addEventListener('pointerup', () => { if (!down) return; down = false; sc.classList.remove('is-dragging'); });
      sc.addEventListener('click', e => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
    });
    window.addEventListener('resize', syncExtraXScroll);
  })();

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

  // 메모 백업·복원 바는 메모 탭(편성 칩 '메모', activeFilter === 'noted')을 선택했을 때만 보여 준다
  function syncMemoBackupBar() {
    const bar = document.getElementById('memoBackupBar');
    if (!bar) return;
    bar.hidden = normalizeFilter(activeFilter) !== 'noted';
  }

  function buildMemoUi() {
    // 1) 메인 카드 유틸 바: 필터 칩 바로 아래 (메모 탭에서만 표시)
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
    syncMemoBackupBar();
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

  // v1.4.31: 회계·기금 / 실·국 / 규모순 <select>를 손가락·마우스로 누르면 브라우저(특히 안드로이드 WebView·미니앱)가
  // 포커스된 select를 화면 가운데로 끌어오려고 창을 아래로 스크롤해 위쪽 히어로가 잘리던 문제 방지.
  // 누른 순간의 스크롤 위치를 기억했다가 포커스·선택·닫힘 직후 잠깐 동안 되돌린다(키보드 Tab 포커스는 건드리지 않는다).
  function initSelectScrollGuard() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const getY = () => (window.scrollY !== undefined ? window.scrollY : (window.pageYOffset || 0));
    let pressedY = null;
    let pressedTimer = 0;
    let selY = null;
    let lock = null;
    const remember = e => {
      const t = e.target;
      const sel = t && t.closest ? t.closest('select') : null;
      if (!sel) return;
      pressedY = getY();
      if (pressedTimer) clearTimeout(pressedTimer);
      pressedTimer = setTimeout(() => { pressedY = null; pressedTimer = 0; }, 1500);
    };
    document.addEventListener('pointerdown', remember, true);
    document.addEventListener('touchstart', remember, { capture: true, passive: true });
    document.addEventListener('keydown', () => { pressedY = null; if (pressedTimer) { clearTimeout(pressedTimer); pressedTimer = 0; } }, true);
    const restore = y => {
      if (Math.abs(getY() - y) > 0.5) { try { window.scrollTo(0, y); } catch (_) {} }
    };
    const openLock = (y, ms) => {
      if (lock) lock.dead = true;
      const my = { y: y, dead: false, until: Date.now() + ms };
      lock = my;
      [0, 40, 90, 160, 260, 400, 600].forEach(t => setTimeout(() => { if (!my.dead) restore(y); }, t));
      setTimeout(() => { if (lock === my) { my.dead = true; lock = null; } }, ms + 80);
    };
    document.addEventListener('focusin', e => {
      const t = e.target;
      if (!t || t.tagName !== 'SELECT' || pressedY === null) return;
      const y = pressedY;
      pressedY = null;
      if (pressedTimer) { clearTimeout(pressedTimer); pressedTimer = 0; }
      selY = y;
      openLock(y, 900);
    }, true);
    window.addEventListener('scroll', () => {
      if (lock && !lock.dead && Date.now() < lock.until) restore(lock.y);
    }, { passive: true });
    const holdAfter = e => {
      const t = e.target;
      if (!t || t.tagName !== 'SELECT') return;
      const y = (lock && !lock.dead) ? lock.y : selY;
      if (y === null || y === undefined) return;
      const my = { y: y, dead: false, until: Date.now() + 400 };
      if (lock) lock.dead = true;
      lock = my;
      [0, 50, 150, 300].forEach(ms => setTimeout(() => { if (!my.dead) restore(y); }, ms));
      setTimeout(() => { if (lock === my) { my.dead = true; lock = null; selY = null; } }, 460);
    };
    document.addEventListener('change', holdAfter, true);
    document.addEventListener('focusout', holdAfter, true);
  }

  // v1.4.49: 이관 칩 클릭 → 카드 펼치고 '26년 내역(이관 전 내역)으로 스크롤 / 원사업 상세 보기 → 원사업 상세로 전환
  document.addEventListener('click', (e) => {
    const chip = e.target.closest ? e.target.closest('[data-tr-chip]') : null;
    if (chip) {
      e.preventDefault(); e.stopPropagation();
      const card = chip.closest('details.gov-card');
      if (card) {
        if (!card.open) card.open = true;
        const more = card.querySelector('details.gc-more');
        if (more) more.open = true;
        const box = card.querySelector('.gc-tr-box');
        setTimeout(() => { if (box && box.scrollIntoView) { try { box.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {} } }, 80);
        card.classList.add('tr-flash');
        setTimeout(() => card.classList.remove('tr-flash'), 1100);
      }
      return;
    }
    const srcBtn = e.target.closest ? e.target.closest('[data-tr-open]') : null;
    if (srcBtn) {
      e.preventDefault(); e.stopPropagation();
      const code = srcBtn.getAttribute('data-tr-open');
      if (code && typeof openProject === 'function') openProject(code, '', '', { noHistory: true });
      return;
    }
  });
  initSelectScrollGuard();
  initHistoryGuard();
  initCodeCounts();
  initNoteSet();
  initMemoModule();
  renderHero();
  renderExtraRefMenu();
  renderDeptChips();
  renderList();
  loadExtrasAndRender();
  loadNewProjectsAndRender();
})();
