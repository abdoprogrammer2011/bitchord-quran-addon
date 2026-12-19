export function landingHtml() {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#0b1020">
  <meta name="description" content="ترتيل — إضافة تلاوات القرآن الكريم لـ BitChord بواسطة MP3Quran v4.">
  <title>Tartil — ترتيل للقرآن الكريم</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Noto+Naskh+Arabic:wght@400;500;600;700&family=Noto+Sans+Arabic:wght@300;400;500;700&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg: #0b1020;
      --surface: rgba(17, 24, 39, .78);
      --surface-strong: #111827;
      --text: #f8fafc;
      --muted: #b8c1d1;
      --border: rgba(148, 163, 184, .16);
      --primary: #16a34a;
      --primary-bright: #22c55e;
      --accent: #d4a853;
      --danger: #ef4444;
      --ring: rgba(34, 197, 94, .28);
      --max: 1180px;
    }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      margin: 0;
      min-width: 320px;
      background:
        radial-gradient(circle at 82% 10%, rgba(22,163,74,.10), transparent 28rem),
        radial-gradient(circle at 12% 46%, rgba(212,168,83,.06), transparent 24rem),
        var(--bg);
      color: var(--text);
      font-family: "Noto Sans Arabic", system-ui, sans-serif;
      line-height: 1.7;
    }
    body[dir="ltr"] { text-align: left; }
    a { color: inherit; }
    button, a { -webkit-tap-highlight-color: transparent; }
    .skip {
      position: fixed; inset-inline-start: 16px; top: -60px;
      z-index: 100; padding: 10px 16px; border-radius: 8px;
      background: #fff; color: #111827; transition: top .2s;
    }
    .skip:focus { top: 16px; }
    .shell { width: min(calc(100% - 32px), var(--max)); margin-inline: auto; }
    .nav {
      height: 72px; display:flex; align-items:center; justify-content:space-between;
      border-bottom: 1px solid var(--border);
    }
    .brand { display:flex; align-items:center; gap:12px; text-decoration:none; font-weight:700; }
    .brand-mark {
      width:42px; height:42px; display:grid; place-items:center;
      border-radius:12px; border:1px solid rgba(34,197,94,.32);
      background:linear-gradient(145deg, rgba(34,197,94,.16), rgba(212,168,83,.08));
      color:var(--primary-bright);
    }
    .brand-mark svg { width:24px; height:24px; }
    .brand span { font-family:"Noto Naskh Arabic", serif; font-size:1.25rem; }
    .nav-actions { display:flex; align-items:center; gap:8px; }
    .nav-link, .lang-button {
      min-height:44px; display:inline-flex; align-items:center; justify-content:center;
      gap:8px; padding:0 12px; border-radius:10px; text-decoration:none;
      color:var(--muted); border:1px solid transparent; background:transparent;
      font:500 .875rem "Noto Sans Arabic", sans-serif; cursor:pointer;
    }
    .nav-link:hover, .lang-button:hover { color:var(--text); border-color:var(--border); }
    .hero {
      min-height:620px; display:grid; grid-template-columns:minmax(0,1.05fr) minmax(320px,.95fr);
      align-items:center; gap:48px; padding-block:72px;
    }
    .eyebrow {
      display:inline-flex; align-items:center; gap:8px; min-height:32px;
      padding:5px 10px; border-radius:999px; border:1px solid rgba(34,197,94,.24);
      background:rgba(34,197,94,.08); color:#86efac; font-size:.82rem;
    }
    .status-dot { width:7px; height:7px; border-radius:50%; background:#22c55e; box-shadow:0 0 16px #22c55e; }
    h1, h2, h3 { margin:0; line-height:1.25; }
    h1 {
      margin-top:18px; max-width:820px; font-family:"Noto Naskh Arabic", serif;
      font-size:clamp(2.5rem, 6vw, 5.25rem); letter-spacing:-.035em;
    }
    .hero-copy { max-width:680px; color:var(--muted); font-size:clamp(1rem,1.5vw,1.15rem); }
    .install-box {
      margin-top:28px; max-width:680px; display:flex; align-items:center; gap:10px;
      padding:10px; border:1px solid var(--border); border-radius:14px;
      background:rgba(17,24,39,.72); backdrop-filter:blur(12px);
    }
    .manifest-url {
      min-width:0; flex:1; direction:ltr; text-align:start; overflow:hidden;
      text-overflow:ellipsis; white-space:nowrap; color:#dbe7e0; font-size:.875rem;
      padding-inline:6px;
    }
    .copy-button {
      min-height:44px; min-width:118px; border:0; border-radius:10px;
      background:var(--primary); color:#06110a; font-weight:700;
      display:inline-flex; align-items:center; justify-content:center; gap:8px;
      cursor:pointer; transition:background .18s, transform .18s;
    }
    .copy-button:hover { background:var(--primary-bright); transform:translateY(-1px); }
    .copy-button:focus-visible, .nav-link:focus-visible, .lang-button:focus-visible,
    details summary:focus-visible, a:focus-visible {
      outline:3px solid var(--ring); outline-offset:3px;
    }
    .copy-button svg { width:18px; height:18px; }
    .steps { display:flex; flex-wrap:wrap; gap:10px 18px; margin-top:18px; color:var(--muted); font-size:.9rem; }
    .steps span { display:inline-flex; align-items:center; gap:7px; }
    .step-num {
      width:22px; height:22px; border-radius:50%; display:grid; place-items:center;
      background:rgba(34,197,94,.12); color:#86efac; border:1px solid rgba(34,197,94,.24);
      font-size:.72rem;
    }
    .status-panel {
      position:relative; border:1px solid var(--border); border-radius:24px;
      background:linear-gradient(145deg, rgba(17,24,39,.92), rgba(11,16,32,.82));
      box-shadow:0 24px 80px rgba(0,0,0,.22); overflow:hidden;
    }
    .panel-top {
      display:flex; justify-content:space-between; align-items:center;
      padding:20px 22px; border-bottom:1px solid var(--border);
    }
    .panel-title { display:flex; align-items:center; gap:10px; font-weight:700; }
    .live-pill {
      display:inline-flex; align-items:center; gap:8px; color:#86efac;
      font-size:.78rem;
    }
    .metrics { display:grid; grid-template-columns:repeat(3,1fr); }
    .metric { min-width:0; padding:22px 18px; border-inline-end:1px solid var(--border); }
    .metric:last-child { border-inline-end:0; }
    .metric-value { display:block; font-family:"Noto Naskh Arabic",serif; font-size:clamp(1.5rem,4vw,2.25rem); line-height:1; }
    .metric-label { display:block; margin-top:10px; color:var(--muted); font-size:.76rem; }
    .manifest-status { padding:20px 22px 22px; }
    .status-row { display:flex; justify-content:space-between; gap:16px; padding:10px 0; border-bottom:1px solid rgba(148,163,184,.08); }
    .status-row:last-child { border:0; }
    .status-row span:first-child { color:var(--muted); }
    .status-row strong { direction:ltr; text-align:end; }
    .ok { color:#86efac; }
    section { scroll-margin-top:24px; }
    .section { padding-block:72px; border-top:1px solid var(--border); }
    .section-heading { display:flex; justify-content:space-between; align-items:end; gap:24px; margin-bottom:28px; }
    .section-heading h2 { font-family:"Noto Naskh Arabic",serif; font-size:clamp(2rem,4vw,3rem); }
    .section-heading p { max-width:560px; color:var(--muted); margin:8px 0 0; }
    .grid-3 { display:grid; grid-template-columns:repeat(3,1fr); gap:16px; }
    .grid-2 { display:grid; grid-template-columns:repeat(2,1fr); gap:16px; }
    .card {
      border:1px solid var(--border); border-radius:16px; background:var(--surface);
      backdrop-filter:blur(10px); padding:22px; transition:border-color .2s, transform .2s;
    }
    .card:hover { border-color:rgba(34,197,94,.28); transform:translateY(-2px); }
    .card-icon {
      width:42px; height:42px; display:grid; place-items:center; border-radius:12px;
      background:rgba(34,197,94,.10); color:#86efac; margin-bottom:16px;
    }
    .card-icon svg { width:22px; height:22px; }
    .card h3 { font-size:1.05rem; margin-bottom:8px; }
    .card p { margin:0; color:var(--muted); font-size:.92rem; }
    .quality-row { display:grid; grid-template-columns:repeat(3,1fr); gap:12px; }
    .quality {
      border:1px solid var(--border); border-radius:14px; padding:18px;
      background:rgba(17,24,39,.52);
    }
    .quality strong { display:block; direction:ltr; font-family:ui-monospace,monospace; color:#f5d58a; }
    .quality span { color:var(--muted); font-size:.85rem; }
    .table-wrap { overflow-x:auto; border:1px solid var(--border); border-radius:16px; }
    table { width:100%; border-collapse:collapse; min-width:680px; }
    th, td { padding:16px; border-bottom:1px solid var(--border); text-align:start; }
    th { color:var(--muted); font-size:.82rem; font-weight:600; background:rgba(17,24,39,.72); }
    tbody tr:last-child td { border-bottom:0; }
    td:first-child { font-weight:600; }
    .allowed { color:#86efac; }
    .blocked { color:#fca5a5; }
    details {
      border:1px solid var(--border); border-radius:14px; background:rgba(17,24,39,.58);
      padding:0 18px;
    }
    details + details { margin-top:10px; }
    summary { min-height:58px; display:flex; align-items:center; justify-content:space-between; cursor:pointer; font-weight:700; }
    summary::-webkit-details-marker { display:none; }
    details p { margin:0; padding:0 0 18px; color:var(--muted); }
    .footer { border-top:1px solid var(--border); padding-block:28px; color:var(--muted); }
    .footer-inner { display:flex; justify-content:space-between; align-items:center; gap:16px; }
    .footer a { text-underline-offset:4px; }
    [dir="ltr"] .nav, [dir="ltr"] .footer-inner { direction:ltr; }
    @media (max-width:900px) {
      .hero { grid-template-columns:1fr; padding-block:48px; min-height:auto; }
      .status-panel { max-width:620px; width:100%; }
      .grid-3 { grid-template-columns:1fr 1fr; }
    }
    @media (max-width:640px) {
      .shell { width:min(calc(100% - 24px), var(--max)); }
      .nav { height:64px; }
      .nav-link.repo { display:none; }
      .hero { gap:30px; padding-block:38px; }
      h1 { font-size:clamp(2.25rem,14vw,3.4rem); }
      .install-box { align-items:stretch; }
      .manifest-url { font-size:.78rem; }
      .copy-button { min-width:46px; width:46px; }
      .copy-button span { display:none; }
      .metrics { grid-template-columns:1fr; }
      .metric { border-inline-end:0; border-bottom:1px solid var(--border); }
      .metric:last-child { border-bottom:0; }
      .grid-3, .grid-2, .quality-row { grid-template-columns:1fr; }
      .section { padding-block:48px; }
      .section-heading { align-items:flex-start; flex-direction:column; }
      .footer-inner { align-items:flex-start; flex-direction:column; }
    }
    @media (prefers-reduced-motion:no-preference) {
      .hero-copy, .status-panel { animation:enter .55s ease-out both; }
      .status-panel { animation-delay:.08s; }
      @keyframes enter { from { opacity:0; transform:translateY(12px); } to { opacity:1; transform:none; } }
    }
  </style>
</head>
<body>
  <a class="skip" href="#main">تجاوز إلى المحتوى</a>
  <header class="shell">
    <nav class="nav" aria-label="التنقل الرئيسي">
      <a class="brand" href="/" aria-label="Tartil home">
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v18M5 7.5h14M7.5 12h9M9 16.5h6"/></svg>
        </span>
        <span>Tartil</span>
      </a>
      <div class="nav-actions">
        <button class="lang-button" id="langToggle" type="button" aria-label="Toggle language">EN</button>
        <a class="nav-link" href="#compatibility">التوافق</a>
        <a class="nav-link repo" href="https://github.com/abdoprogrammer2011/bitchord-quran-addon" target="_blank" rel="noreferrer">GitHub</a>
      </div>
    </nav>
  </header>

  <main id="main">
    <div class="shell hero">
      <div>
        <span class="eyebrow"><span class="status-dot"></span><span id="eyebrowText">Addon متاح ومحمِي</span></span>
        <h1 id="heroTitle">القرآن الكريم<br>بصوت كلٍّ من القراء</h1>
        <p class="hero-copy" id="heroCopy">رتّل الآن داخل BitChord. 114 سورة، قراءات وطرق رواية متعددة، وبث مباشر مع BitChord Addon Auth.</p>
        <div class="install-box">
          <code class="manifest-url" id="manifestUrl">https://bitchord-quran.vercel.app/manifest.json</code>
          <button class="copy-button" id="copyManifest" type="button">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>
            <span id="copyText">نسخ الرابط</span>
          </button>
        </div>
        <div class="steps" aria-label="خطوات التثبيت">
          <span><b class="step-num">1</b><span id="step1">افتح Settings</span></span>
          <span><b class="step-num">2</b><span id="step2">اختر Sources</span></span>
          <span><b class="step-num">3</b><span id="step3">Add an addon والصق الرابط</span></span>
        </div>
      </div>

      <aside class="status-panel" aria-label="حالة الـ addon">
        <div class="panel-top">
          <div class="panel-title">
            <span class="status-dot"></span>
            <span id="statusTitle">حالة ترتيل</span>
          </div>
          <span class="live-pill"><span id="liveText">Live</span></span>
        </div>
        <div class="metrics">
          <div class="metric"><strong class="metric-value" id="manifestCount">—</strong><span class="metric-label" id="manifestLabel">Manifest fetches</span></div>
          <div class="metric"><strong class="metric-value" id="installCount">—</strong><span class="metric-label" id="installLabel">Verified installs</span></div>
          <div class="metric"><strong class="metric-value" id="copyCount">—</strong><span class="metric-label" id="copyLabel">Copy clicks</span></div>
        </div>
        <div class="manifest-status">
          <div class="status-row"><span id="versionLabel">الإصدار</span><strong id="addonVersion">—</strong></div>
          <div class="status-row"><span>BitChord Auth</span><strong class="ok" id="authStatus">—</strong></div>
          <div class="status-row"><span id="mpLabel">مصدر التلاوات</span><strong>MP3Quran v4</strong></div>
        </div>
      </aside>
    </div>

    <section class="section" id="features">
      <div class="shell">
        <div class="section-heading">
          <div>
            <h2 id="featuresTitle">مكتبة واحدة، قراءات كثيرة</h2>
            <p id="featuresCopy">بحث موحد للسور والقراء وطرق الرواية مع نتائج مدروسة ومدد حقيقية.</p>
          </div>
        </div>
        <div class="grid-3">
          <article class="card">
            <div class="card-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v18M7 7h10M5 12h14M8 17h8"/></svg></div>
            <h3 id="feature1Title">القراءة بطابعها</h3>
            <p id="feature1Copy">يُعامل كل قارئ كفنان مستقل مع روايته وأسلوبه ومجموع السور المتاحة له.</p>
          </article>
          <article class="card">
            <div class="card-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 12h3l2-5 4 10 2-5h5"/></svg></div>
            <h3 id="feature2Title">114 سورة</h3>
            <p id="feature2Copy">الفهرس كامل بالعربية والاسم اللاتيني ورقم السورة وتهجئات البحث الشائعة.</p>
          </article>
          <article class="card">
            <div class="card-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></div>
            <h3 id="feature3Title">مدة حقيقية</h3>
            <p id="feature3Copy">كل track يحمل مدة المقطع بالثواني لمطابقة أفضل عند تبديل المصدر.</p>
          </article>
        </div>
      </div>
    </section>

    <section class="section" id="quality">
      <div class="shell">
        <div class="section-heading">
          <div><h2 id="qualityTitle">الجودة والروابط</h2><p id="qualityCopy">أفضل جودة متاحة تظهر أولًا، والباقي روافد احتياطية آمنة.</p></div>
        </div>
        <div class="quality-row">
          <article class="quality"><strong>original</strong><span id="qOriginal">أعلى جودة يوفّرها القارئ</span></article>
          <article class="quality"><strong>mp3_64</strong><span id="q64">MP3 بحوالي 64 kbps</span></article>
          <article class="quality"><strong>opus_48</strong><span id="q48">Opus بحوالي 48 kbps</span></article>
        </div>
      </div>
    </section>

    <section class="section" id="compatibility">
      <div class="shell">
        <div class="section-heading">
          <div><h2 id="compatTitle">مصفوفة التوافق</h2><p id="compatCopy">Addon Auth محمي ويثبت طلبات BitChord الأصلية دون الاعتماد على User-Agent وحده.</p></div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th id="clientHead">العميل</th><th id="resultHead">النتيجة</th><th id="reasonHead">السبب</th></tr></thead>
            <tbody>
              <tr><td>BitChord Android الرسمي</td><td class="allowed" id="officialResult">مسموح</td><td id="officialReason">Hardware-backed proof صالح</td></tr>
              <tr><td>Forks / Scripts / curl</td><td class="blocked">401</td><td>لا توجد توقيع ومنصة أصلية صالحة</td></tr>
              <tr><td>Rooted / Unlocked Bootloader</td><td class="blocked" id="rootResult">مرفوض من auth service</td><td>OS غير موثّق أو bootloader غير مقفل</td></tr>
              <tr><td>Desktop / Web</td><td class="blocked" id="desktopResult">محجوب عند enforce</td><td>لا يمكن إثبات حمل جهاز Android أصلي</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section class="section" id="faq">
      <div class="shell">
        <div class="section-heading"><div><h2 id="faqTitle">أسئلة شائعة</h2></div></div>
        <div class="grid-2">
          <div>
            <details open><summary id="faq1">لماذا يظهر Outdated addon؟</summary><p id="faq1Copy">لأن الـ manifest لا يعلن <code>bitchordAuth: true</code> أو الملف غير متاح للشبكة.</p></details>
            <details><summary id="faq2">ماذا يعني invalid_proof؟</summary><p id="faq2Copy">غالبًا أن hosts غير مطابق للنطاق العام الذي أضافه المستخدم أو أن التوقيع لا يناسب الجهاز.</p></details>
          </div>
          <div>
            <details><summary id="faq3">هل يجمع الموقع بيانات شخصية؟</summary><p id="faq3Copy">لا. الإحصاء لا يخزن IP أو UA خامًا. نحفظ hash قصير المدى للفصل والإحصاء وhash للـ hardware <code>sub</code> فقط.</p></details>
            <details><summary id="faq4">هل روابط البث دائمة؟</summary><p id="faq4Copy">روابط MP3 الخارجية توجه مباشرة، ولا يتطلب تشغيلها هيدرات BitChord الإضافية.</p></details>
          </div>
        </div>
      </div>
    </section>
  </main>

  <footer class="footer">
    <div class="shell footer-inner">
      <span>صُنع بواسطة <a href="https://github.com/abdoprogrammer2011/" target="_blank" rel="noreferrer">abdoprogrammer2011</a></span>
      <a href="https://github.com/abdoprogrammer2011/bitchord-quran-addon" target="_blank" rel="noreferrer">Source repository</a>
    </div>
  </footer>

  <div id="toast" role="status" aria-live="polite" hidden></div>
  <script>
    const manifestUrl = document.getElementById('manifestUrl').textContent.trim();
    const copyButton = document.getElementById('copyManifest');
    const copyText = document.getElementById('copyText');
    copyButton.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(manifestUrl);
        copyText.textContent = document.documentElement.dir === 'rtl' ? 'تم النسخ' : 'Copied';
        fetch('/api/stats/copy', { method:'POST', headers:{'content-type':'application/json'} }).catch(() => {});
        setTimeout(() => copyText.textContent = document.documentElement.dir === 'rtl' ? 'نسخ الرابط' : 'Copy URL', 1800);
      } catch (_) {
        copyText.textContent = document.documentElement.dir === 'rtl' ? 'انسخ يدويًا' : 'Copy manually';
      }
    });

    async function loadStatus() {
      try {
        const [manifestResult, statsResult] = await Promise.all([
          fetch('/manifest.json', {cache:'no-store'}),
          fetch('/api/stats', {cache:'no-store'})
        ]);
        if (manifestResult.ok) {
          const manifest = await manifestResult.json();
          document.getElementById('addonVersion').textContent = manifest.version || '—';
          document.getElementById('authStatus').textContent = manifest.bitchordAuth ? 'Enabled' : 'Disabled';
        } else {
          document.getElementById('addonVersion').textContent = 'Unavailable';
          document.getElementById('authStatus').textContent = 'Unknown';
        }
        if (statsResult.ok) {
          const stats = await statsResult.json();
          document.getElementById('manifestCount').textContent = stats.manifestFetches.toLocaleString();
          document.getElementById('installCount').textContent = stats.verifiedInstalls.toLocaleString();
          document.getElementById('copyCount').textContent = stats.copyClicks.toLocaleString();
        }
      } catch (_) {
        document.getElementById('addonVersion').textContent = 'Unavailable';
        document.getElementById('authStatus').textContent = 'Unknown';
      }
    }

    document.getElementById('langToggle').addEventListener('click', () => {
      const ltr = document.documentElement.dir === 'rtl';
      document.documentElement.dir = ltr ? 'ltr' : 'rtl';
      document.documentElement.lang = ltr ? 'en' : 'ar';
      document.getElementById('langToggle').textContent = ltr ? 'AR' : 'EN';
      document.getElementById('heroTitle').innerHTML = ltr ? 'Tartil<br>for every recitation' : 'القرآن الكريم<br>بصوت كلٍّ من القراء';
      document.getElementById('copyText').textContent = ltr ? 'Copy URL' : 'نسخ الرابط';
      document.getElementById('heroCopy').textContent = ltr
        ? 'Add it to BitChord for Quran recitations from MP3Quran v4.'
        : 'رتّل الآن داخل BitChord. 114 سورة، قراءات وطرق رواية متعددة، وبث مباشر مع BitChord Addon Auth.';
      document.getElementById('statusTitle').textContent = ltr ? 'Tartil status' : 'حالة ترتيل';
    });
    loadStatus();
  </script>
</body>
</html>`;
}
