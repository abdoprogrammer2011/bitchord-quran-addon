export function landingHtml() {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#081a1c">
  <meta name="description" id="pageDescription" content="ترتيل — إضافة تلاوات القرآن الكريم لـ BitChord بواسطة MP3Quran v4.">
  <title>Tartil — ترتيل للقرآن الكريم</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Reem+Kufi:wght@400;500;600;700&family=Noto+Naskh+Arabic:wght@400;500;600;700&family=Noto+Sans+Arabic:wght@300;400;500;700&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg: #081a1c;
      --surface: #0d2427;
      --raised: #123033;
      --text: #f3ecd9;
      --muted: #a3b5ae;
      --border: rgba(217, 180, 95, .18);
      --gold: #d9b45f;
      --gold-soft: #ecd08e;
      --jade: #4cc29b;
      --danger: #f08a7e;
      --ring: rgba(236, 208, 142, .55);
      --max: 1120px;
      --display: "Reem Kufi", "Noto Naskh Arabic", serif;
    }
    html[lang="en"] { --display: Georgia, "Times New Roman", serif; }
    * { box-sizing: border-box; }
    @media (prefers-reduced-motion: no-preference) { html { scroll-behavior: smooth; } }
    body {
      margin: 0; position: relative; overflow-x: hidden;
      background: var(--bg); color: var(--text);
      font-family: "Noto Sans Arabic", system-ui, sans-serif; line-height: 1.75;
    }
    html[lang="en"] body { font-family: Inter, ui-sans-serif, system-ui, sans-serif; }
    body::before {
      content: ""; position: absolute; inset: 0 0 auto 0; height: 800px; pointer-events: none;
      background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='72' height='72' viewBox='0 0 72 72' fill='none' stroke='%23d9b45f' stroke-opacity='.13'%3E%3Crect x='20' y='20' width='32' height='32'/%3E%3Crect x='20' y='20' width='32' height='32' transform='rotate(45 36 36)'/%3E%3C/svg%3E");
      -webkit-mask-image: linear-gradient(to bottom, #000 5%, transparent 95%);
      mask-image: linear-gradient(to bottom, #000 5%, transparent 95%);
    }
    header, main, footer { position: relative; }
    a { color: inherit; }
    button, a { -webkit-tap-highlight-color: transparent; }
    code { font-family: ui-monospace, monospace; color: var(--gold-soft); direction: ltr; unicode-bidi: isolate; }
    .skip {
      position: fixed; inset-inline-start: 16px; top: -60px; z-index: 100;
      padding: 10px 16px; border-radius: 8px; background: var(--gold); color: #1a1405; transition: top .2s;
    }
    .skip:focus { top: 16px; }
    .shell { width: min(calc(100% - 32px), var(--max)); margin-inline: auto; }

    .nav { height: 68px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--border); }
    .brand { display: flex; align-items: center; gap: 12px; text-decoration: none; }
    .brand span:last-child { font-family: var(--display); font-size: 1.4rem; font-weight: 700; }
    .brand-mark {
      width: 40px; height: 40px; display: grid; place-items: center;
      border: 1px solid var(--gold); border-radius: 8px; color: var(--gold);
    }
    .brand-mark svg { width: 22px; height: 22px; }
    .nav-actions { display: flex; align-items: center; gap: 6px; }
    .nav-link, .lang-button {
      min-height: 44px; display: inline-flex; align-items: center; justify-content: center; gap: 8px;
      padding: 0 14px; border-radius: 8px; border: 1px solid transparent; background: transparent;
      color: var(--muted); text-decoration: none; font: 500 .9rem "Noto Sans Arabic", sans-serif; cursor: pointer;
    }
    .nav-link:hover, .lang-button:hover { color: var(--text); border-color: var(--border); }
    .lang-button { border-color: var(--border); }
    .copy-button:focus-visible, .nav-link:focus-visible, .lang-button:focus-visible,
    summary:focus-visible, a:focus-visible { outline: 3px solid var(--ring); outline-offset: 3px; }

    .hero {
      min-height: 600px; display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(300px, .85fr);
      align-items: center; gap: 56px; padding-block: 80px;
    }
    .hero > * { min-width: 0; }
    .eyebrow { display: inline-flex; align-items: center; gap: 10px; color: var(--gold-soft); font-size: .92rem; font-weight: 500; }
    .status-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--jade); box-shadow: 0 0 0 4px rgba(76,194,155,.16); }
    h1, h2, h3 { margin: 0; font-family: var(--display); line-height: 1.35; }
    h1 { margin-top: 18px; font-size: clamp(2.4rem, 6.4vw, 5rem); font-weight: 700; }
    .hero-copy { max-width: 34em; margin: 20px 0 0; color: var(--muted); font-size: clamp(1rem, 1.5vw, 1.15rem); }
    .install-box {
      margin-top: 32px; max-width: 640px; display: flex; align-items: center; gap: 10px; padding: 8px;
      border: 1px solid var(--gold); border-radius: 10px; background: var(--surface);
    }
    .manifest-url {
      min-width: 0; flex: 1; direction: ltr; text-align: start; overflow: hidden; text-overflow: ellipsis;
      white-space: nowrap; color: var(--text); font-size: .875rem; padding-inline: 8px; font-family: ui-monospace, monospace;
    }
    .copy-button {
      min-height: 44px; min-width: 120px; border: 0; border-radius: 7px; background: var(--gold); color: #1a1405;
      font: 700 .95rem "Noto Sans Arabic", sans-serif; display: inline-flex; align-items: center; justify-content: center;
      gap: 8px; cursor: pointer; transition: background .15s;
    }
    .copy-button:hover { background: var(--gold-soft); }
    .copy-button svg { width: 18px; height: 18px; }
    .steps { display: flex; flex-wrap: wrap; gap: 10px 22px; margin-top: 20px; color: var(--muted); font-size: .9rem; }
    .steps > span { display: inline-flex; align-items: center; gap: 8px; }
    .step-num {
      width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center;
      border: 1px solid var(--gold); color: var(--gold-soft); font-size: .74rem; font-weight: 500;
    }

    .status-panel { min-width: 0; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); overflow: hidden; }
    .panel-top { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; border-bottom: 1px solid var(--border); background: var(--raised); }
    .panel-title { display: flex; align-items: center; gap: 10px; font-weight: 700; }
    .live-pill { color: var(--jade); font-size: .8rem; font-weight: 500; }
    .metrics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); border-bottom: 1px solid var(--border); }
    .metric { min-width: 0; padding: 22px 20px; border-inline-end: 1px solid var(--border); }
    .metric:last-child { border-inline-end: 0; }
    .metric-value { display: block; font-family: var(--display); font-weight: 700; font-size: clamp(1.7rem, 4vw, 2.5rem); line-height: 1.2; color: var(--gold-soft); }
    .metric-label { display: block; margin-top: 6px; color: var(--muted); font-size: .82rem; line-height: 1.5; overflow-wrap: anywhere; }
    .manifest-status { padding: 8px 20px 12px; }
    .status-row { display: flex; justify-content: space-between; gap: 16px; padding: 12px 0; border-bottom: 1px solid var(--border); font-size: .92rem; }
    .status-row:last-child { border: 0; }
    .status-row span:first-child { color: var(--muted); }
    .status-row strong { direction: ltr; text-align: end; font-weight: 500; }
    .ok { color: var(--jade); }

    section { scroll-margin-top: 24px; }
    .section { padding-block: 80px; border-top: 1px solid var(--border); }
    .section-heading { display: flex; justify-content: space-between; align-items: end; gap: 24px; margin-bottom: 32px; }
    .section-heading h2 { font-size: clamp(1.8rem, 3.6vw, 2.6rem); font-weight: 700; }
    .section-heading p { max-width: 52ch; color: var(--muted); margin: 8px 0 0; }

    .grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
    .grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px; align-items: start; }
    .card { border: 1px solid var(--border); border-radius: 10px; background: var(--surface); padding: 26px; }
    .card-icon { width: 30px; height: 30px; color: var(--gold); margin-bottom: 18px; }
    .card-icon svg { width: 30px; height: 30px; }
    .card h3 { font-size: 1.2rem; margin-bottom: 8px; }
    .card p { margin: 0; color: var(--muted); font-size: .94rem; }

    .quality-row { display: grid; grid-template-columns: repeat(3, 1fr); border: 1px solid var(--border); border-radius: 10px; background: var(--surface); }
    .quality { padding: 22px; border-inline-end: 1px solid var(--border); }
    .quality:last-child { border-inline-end: 0; }
    .quality strong { display: block; direction: ltr; text-align: start; font-size: 1.1rem; color: var(--gold-soft); }
    .quality span { color: var(--muted); font-size: .88rem; }

    .service-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
    .service-card { min-width: 0; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); padding: 24px; }
    .service-card-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
    .service-card h3 { font-size: 1.15rem; }
    .service-card > p { margin: 8px 0 0; color: var(--muted); font-size: .92rem; }
    .service-state {
      display: inline-flex; align-items: center; gap: 7px; flex: none; padding: 4px 10px;
      border: 1px solid var(--border); border-radius: 999px; color: var(--muted); font-size: .8rem; font-weight: 500;
    }
    .service-state::before { width: 7px; height: 7px; border-radius: 50%; background: currentColor; content: ""; }
    .service-state[data-status="operational"] { color: var(--jade); border-color: rgba(76,194,155,.4); }
    .service-state[data-status="degraded"] { color: var(--gold-soft); border-color: rgba(217,180,95,.5); }
    .service-state[data-status="unavailable"] { color: var(--danger); border-color: rgba(240,138,126,.45); }
    .service-details { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin: 18px 0 0; }
    .service-details div { min-width: 0; padding-top: 12px; border-top: 1px solid var(--border); }
    .service-details dt { color: var(--muted); font-size: .82rem; }
    .service-details dd { margin: 4px 0 0; font-size: .92rem; font-weight: 500; overflow-wrap: anywhere; }
    .service-details time { display: block; }

    .updates-grid { display: grid; margin-inline-start: 5px; border-inline-start: 1px solid var(--border); }
    .update-card { position: relative; padding: 0 32px 36px; }
    .update-card:last-child { padding-bottom: 0; }
    .update-card::before {
      content: ""; position: absolute; inset-inline-start: -5px; top: .6em; width: 9px; height: 9px;
      border-radius: 50%; background: var(--gold); box-shadow: 0 0 0 4px var(--bg);
    }
    .update-meta { display: flex; align-items: center; gap: 14px; color: var(--muted); font-size: .85rem; }
    .update-version { color: var(--gold-soft); font-weight: 700; direction: ltr; }
    .update-card h3 { margin-top: 6px; font-size: 1.25rem; }
    .update-card p { margin: 6px 0 0; max-width: 60ch; color: var(--muted); font-size: .94rem; }

    .table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); }
    table { width: 100%; border-collapse: collapse; min-width: 680px; }
    th, td { padding: 16px 18px; border-bottom: 1px solid var(--border); text-align: start; }
    th { color: var(--muted); font-size: .82rem; font-weight: 500; background: var(--raised); }
    tbody tr:last-child td { border-bottom: 0; }
    td:first-child { font-weight: 700; }
    .allowed { color: var(--jade); }
    .blocked { color: var(--danger); }

    details { border: 1px solid var(--border); border-radius: 10px; background: var(--surface); padding: 0 20px; }
    details + details { margin-top: 12px; }
    summary { min-height: 60px; display: flex; align-items: center; justify-content: space-between; gap: 16px; cursor: pointer; font-weight: 700; list-style: none; }
    summary::-webkit-details-marker { display: none; }
    summary::after { content: "+"; color: var(--gold); font-size: 1.5rem; font-weight: 400; line-height: 1; }
    details[open] summary::after { content: "\\2212"; }
    details p { margin: 0; padding: 0 0 20px; color: var(--muted); max-width: 60ch; }

    .footer { border-top: 1px solid var(--border); padding-block: 28px; color: var(--muted); }
    .footer-inner { display: flex; justify-content: space-between; align-items: center; gap: 16px; }
    .footer a { text-underline-offset: 4px; }
    [dir="ltr"] .nav, [dir="ltr"] .footer-inner { direction: ltr; }

    @media (max-width: 900px) {
      .hero { grid-template-columns: minmax(0, 1fr); padding-block: 48px; min-height: auto; gap: 40px; }
      .status-panel { max-width: 620px; width: 100%; }
      .grid-3 { grid-template-columns: 1fr 1fr; }
    }
    @media (max-width: 640px) {
      .shell { width: min(calc(100% - 24px), var(--max)); }
      .nav { height: 64px; }
      .nav-link.repo { display: none; }
      .hero { gap: 32px; padding-block: 36px; }
      h1 { font-size: clamp(2.2rem, 13vw, 3.4rem); }
      .install-box { align-items: stretch; }
      .manifest-url { font-size: .78rem; }
      .copy-button { min-width: 46px; width: 46px; }
      .copy-button span { display: none; }
      .metric { padding: 18px 14px; }
      .grid-3, .grid-2, .service-grid, .service-details { grid-template-columns: 1fr; }
      .quality-row { grid-template-columns: 1fr; }
      .quality { border-inline-end: 0; border-bottom: 1px solid var(--border); }
      .quality:last-child { border-bottom: 0; }
      .update-card { padding-inline: 22px; }
      .section { padding-block: 52px; }
      .section-heading { align-items: flex-start; flex-direction: column; }
      .footer-inner { align-items: flex-start; flex-direction: column; }
      .table-wrap { overflow: visible; border: 0; border-radius: 0; background: none; }
      table { display: block; min-width: 0; }
      thead { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
      tbody { display: grid; gap: 12px; }
      tbody tr { display: block; overflow: hidden; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); }
      tbody td { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding: 12px 14px; text-align: end; }
      tbody td::before { content: attr(data-label); flex: 0 0 36%; color: var(--muted); font-size: .8rem; font-weight: 500; text-align: start; }
      tbody tr:last-child td { border-bottom: 0; }
    }
  </style>
</head>
<body>
  <a class="skip" href="#main" data-i18n="skipLink">تجاوز إلى المحتوى</a>
  <header class="shell">
    <nav class="nav" aria-label="التنقل الرئيسي" data-i18n-aria="mainNavigation">
      <a class="brand" href="/" aria-label="Tartil home" data-i18n-aria="home">
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v18M5 7.5h14M7.5 12h9M9 16.5h6"/></svg>
        </span>
        <span>Tartil</span>
      </a>
      <div class="nav-actions">
        <button class="lang-button" id="langToggle" type="button" aria-label="Switch to English" data-i18n-aria="switchToEnglish">EN</button>
        <a class="nav-link" href="#compatibility" data-i18n="navCompatibility">التوافق</a>
        <a class="nav-link repo" href="https://github.com/abdoprogrammer2011/bitchord-quran-addon" target="_blank" rel="noreferrer">GitHub</a>
      </div>
    </nav>
  </header>

  <main id="main">
    <div class="shell hero">
      <div>
        <span class="eyebrow"><span class="status-dot"></span><span id="eyebrowText" data-i18n="eyebrow">Addon متاح ومحمِي</span></span>
        <h1 id="heroTitle" data-i18n-html="heroTitle">القرآن الكريم<br>بصوت كلٍّ من القراء</h1>
        <p class="hero-copy" id="heroCopy" data-i18n="heroCopy">رتّل الآن داخل BitChord. 114 سورة، قراءات وطرق رواية متعددة، وبث مباشر مع BitChord Addon Auth.</p>
        <div class="install-box">
          <code class="manifest-url" id="manifestUrl">https://bitchord-quran.vercel.app/manifest.json</code>
          <button class="copy-button" id="copyManifest" type="button" aria-label="نسخ رابط الإضافة" data-i18n-aria="copyButtonAria">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>
            <span id="copyText" data-i18n="copyButton">نسخ الرابط</span>
          </button>
        </div>
        <div class="steps" aria-label="خطوات التثبيت" data-i18n-aria="installSteps">
          <span><b class="step-num">1</b><span id="step1" data-i18n="step1">افتح Settings</span></span>
          <span><b class="step-num">2</b><span id="step2" data-i18n="step2">اختر Sources</span></span>
          <span><b class="step-num">3</b><span id="step3" data-i18n="step3">Add an addon والصق الرابط</span></span>
        </div>
      </div>

      <aside class="status-panel" aria-label="حالة الـ addon" data-i18n-aria="statusPanel">
        <div class="panel-top">
          <div class="panel-title">
            <span class="status-dot"></span>
            <span id="statusTitle" data-i18n="statusTitle">حالة ترتيل</span>
          </div>
          <span class="live-pill"><span id="liveText" data-i18n="live">مباشر</span></span>
        </div>
        <div class="metrics">
          <div class="metric"><strong class="metric-value" id="manifestCount">—</strong><span class="metric-label" id="manifestLabel" data-i18n="manifestLabel">مرات جلب الـ Manifest</span></div>
          <div class="metric"><strong class="metric-value" id="copyCount">—</strong><span class="metric-label" id="copyLabel" data-i18n="copyLabel">مرات نسخ الرابط</span></div>
        </div>
        <div class="manifest-status">
          <div class="status-row"><span id="versionLabel" data-i18n="versionLabel">الإصدار</span><strong id="addonVersion">—</strong></div>
          <div class="status-row"><span data-i18n="authLabel">BitChord Auth</span><strong class="ok" id="authStatus">—</strong></div>
          <div class="status-row"><span id="mpLabel" data-i18n="sourceLabel">مصدر التلاوات</span><strong>MP3Quran v4</strong></div>
        </div>
      </aside>
    </div>

    <section class="section" id="services" aria-labelledby="servicesTitle">
      <div class="shell">
        <div class="section-heading">
          <div>
            <h2 id="servicesTitle" data-i18n="servicesTitle">حالة الخدمات</h2>
            <p data-i18n="servicesCopy">فحص مباشر لخادم الإضافة وواجهة MP3Quran، يتحدث تلقائيًا كل دقيقة.</p>
          </div>
        </div>
        <div class="service-grid">
          <article class="service-card">
            <div class="service-card-top">
              <h3 data-i18n="addonServiceTitle">خادم Tartil</h3>
              <span class="service-state" id="addonServiceState" data-status="checking" role="status" aria-atomic="true">جارٍ الفحص</span>
            </div>
            <p data-i18n="addonServiceCopy">زمن الذهاب والإياب من هذا المتصفح إلى نقطة فحص الحالة.</p>
            <dl class="service-details">
              <div><dt data-i18n="serviceLatency">زمن الاستجابة</dt><dd id="addonLatency">—</dd></div>
              <div><dt data-i18n="lastChecked">آخر فحص</dt><dd><time id="addonChecked">—</time></dd></div>
            </dl>
          </article>
          <article class="service-card">
            <div class="service-card-top">
              <h3 data-i18n="mp3ServiceTitle">واجهة MP3Quran v4</h3>
              <span class="service-state" id="mp3ServiceState" data-status="checking" role="status" aria-atomic="true">جارٍ الفحص</span>
            </div>
            <p data-i18n="mp3ServiceCopy">فحص نقطة الصحة الرسمية للواجهة.</p>
            <dl class="service-details">
              <div><dt data-i18n="serviceLatency">زمن الاستجابة</dt><dd id="mp3Latency">—</dd></div>
              <div><dt data-i18n="lastChecked">آخر فحص</dt><dd><time id="mp3Checked">—</time></dd></div>
            </dl>
          </article>
        </div>
      </div>
    </section>

    <section class="section" id="features">
      <div class="shell">
        <div class="section-heading">
          <div>
            <h2 id="featuresTitle" data-i18n="featuresTitle">مكتبة واحدة، قراءات كثيرة</h2>
            <p id="featuresCopy" data-i18n="featuresCopy">بحث موحد للسور والقراء وطرق الرواية مع نتائج مدروسة ومدد حقيقية.</p>
          </div>
        </div>
        <div class="grid-3">
          <article class="card">
            <div class="card-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v18M7 7h10M5 12h14M8 17h8"/></svg></div>
            <h3 id="feature1Title" data-i18n="feature1Title">القراءة بطابعها</h3>
            <p id="feature1Copy" data-i18n="feature1Copy">يُعامل كل قارئ كفنان مستقل مع روايته وأسلوبه ومجموع السور المتاحة له.</p>
          </article>
          <article class="card">
            <div class="card-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 12h3l2-5 4 10 2-5h5"/></svg></div>
            <h3 id="feature2Title" data-i18n="feature2Title">114 سورة</h3>
            <p id="feature2Copy" data-i18n="feature2Copy">الفهرس كامل بالعربية والاسم اللاتيني ورقم السورة وتهجئات البحث الشائعة.</p>
          </article>
          <article class="card">
            <div class="card-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></div>
            <h3 id="feature3Title" data-i18n="feature3Title">مدة حقيقية</h3>
            <p id="feature3Copy" data-i18n="feature3Copy">كل track يحمل مدة المقطع بالثواني لمطابقة أفضل عند تبديل المصدر.</p>
          </article>
        </div>
      </div>
    </section>

    <section class="section" id="quality">
      <div class="shell">
        <div class="section-heading">
          <div><h2 id="qualityTitle" data-i18n="qualityTitle">الجودة والروابط</h2><p id="qualityCopy" data-i18n="qualityCopy">أفضل جودة متاحة تظهر أولًا، والباقي روافد احتياطية آمنة.</p></div>
        </div>
        <div class="quality-row">
          <article class="quality"><strong>original</strong><span id="qOriginal" data-i18n="qOriginal">أعلى جودة يوفّرها القارئ</span></article>
          <article class="quality"><strong>mp3_64</strong><span id="q64" data-i18n="q64">MP3 بحوالي 64 kbps</span></article>
          <article class="quality"><strong>opus_48</strong><span id="q48" data-i18n="q48">Opus بحوالي 48 kbps</span></article>
        </div>
      </div>
    </section>

    <section class="section" id="updates" aria-labelledby="updatesTitle">
      <div class="shell">
        <div class="section-heading">
          <div>
            <h2 id="updatesTitle" data-i18n="updatesTitle">آخر التحديثات</h2>
            <p data-i18n="updatesCopy">أحدث ثلاثة إصدارات من الإضافة.</p>
          </div>
        </div>
        <div class="updates-grid">
          <article class="update-card">
            <div class="update-meta"><span class="update-version">v1.10.5</span><time datetime="2026-12-20" data-i18n="updateDate105">20 ديسمبر 2026</time></div>
            <h3 data-i18n="update105Title">جودات الصوت ومزامنة الآيات</h3>
            <p data-i18n="update105Copy">إظهار الجودات المتاحة فعليًا وبيانات الملفات، مع دعم توقيت الآيات والكلمات والحروف.</p>
          </article>
          <article class="update-card">
            <div class="update-meta"><span class="update-version">v1.10.4</span><time datetime="2026-12-20" data-i18n="updateDate104">20 ديسمبر 2026</time></div>
            <h3 data-i18n="update104Title">المجموعات والتصدير</h3>
            <p data-i18n="update104Copy">صفحات الفنانين والألبومات وقوائم التشغيل والفهرس، مع أداة لتصدير القوائم.</p>
          </article>
          <article class="update-card">
            <div class="update-meta"><span class="update-version">v1.10.3</span><time datetime="2026-12-20" data-i18n="updateDate103">20 ديسمبر 2026</time></div>
            <h3 data-i18n="update103Title">بحث أسرع واسترجاع مرن</h3>
            <p data-i18n="update103Copy">كاش مشترك وفهرسة أسرع مع مهلة قصيرة للـ API ومطابقة أفضل للتلاوات النادرة.</p>
          </article>
        </div>
      </div>
    </section>

    <section class="section" id="compatibility">
      <div class="shell">
        <div class="section-heading">
          <div><h2 id="compatTitle" data-i18n="compatTitle">مصفوفة التوافق</h2><p id="compatCopy" data-i18n="compatCopy">Addon Auth محمي ويثبت طلبات BitChord الأصلية دون الاعتماد على User-Agent وحده.</p></div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th id="clientHead" scope="col" data-i18n="clientHead">العميل</th><th id="resultHead" scope="col" data-i18n="resultHead">النتيجة</th><th id="reasonHead" scope="col" data-i18n="reasonHead">السبب</th></tr></thead>
            <tbody>
              <tr><td data-i18n="clientOfficial">BitChord Android الرسمي</td><td class="allowed" id="officialResult" data-i18n="officialResult">مسموح</td><td id="officialReason" data-i18n="officialReason">Hardware-backed proof صالح</td></tr>
              <tr><td data-i18n="clientPc">BitChord PC الرسمي</td><td class="allowed">مسموح</td><td data-i18n="pcReason">تحقق BitChord الرسمي صالح</td></tr>
              <tr><td data-i18n="clientScripts">Forks / Scripts / curl</td><td class="blocked">401</td><td data-i18n="scriptsReason">لا توجد توقيع ومنصة أصلية صالحة</td></tr>
              <tr><td data-i18n="clientRooted">Rooted / Unlocked Bootloader</td><td class="blocked" id="rootResult" data-i18n="rootResult">مرفوض من auth service</td><td data-i18n="rootReason">OS غير موثّق أو bootloader غير مقفل</td></tr>
              <tr><td data-i18n="clientDesktop">متصفحات أو عملاء غير رسميين</td><td class="blocked" id="desktopResult" data-i18n="desktopResult">محجوب عند فرض التحقق</td><td data-i18n="desktopReason">لا يقدّم العميل إثبات BitChord صالحًا</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section class="section" id="faq">
      <div class="shell">
        <div class="section-heading"><div><h2 id="faqTitle" data-i18n="faqTitle">أسئلة شائعة</h2></div></div>
        <div class="grid-2">
          <div>
            <details open><summary id="faq1" data-i18n="faq1">لماذا يظهر Outdated addon؟</summary><p id="faq1Copy" data-i18n-html="faq1Copy">لأن الـ manifest لا يعلن <code>bitchordAuth: true</code> أو الملف غير متاح للشبكة.</p></details>
            <details><summary id="faq2" data-i18n="faq2">ماذا يعني invalid_proof؟</summary><p id="faq2Copy" data-i18n="faq2Copy">غالبًا أن hosts غير مطابق للنطاق العام الذي أضافه المستخدم أو أن التوقيع لا يناسب الجهاز.</p></details>
          </div>
          <div>
            <details><summary id="faq3" data-i18n="faq3">هل يجمع الموقع بيانات شخصية؟</summary><p id="faq3Copy" data-i18n="faq3Copy">لا. الإحصاء لا يخزن IP أو UA خامًا. نحفظ hash قصير المدى للفصل والإحصاء وhash للـ hardware <code>sub</code> فقط.</p></details>
            <details><summary id="faq4" data-i18n="faq4">هل روابط البث دائمة؟</summary><p id="faq4Copy" data-i18n="faq4Copy">روابط MP3 الخارجية توجه مباشرة، ولا يتطلب تشغيلها هيدرات BitChord الإضافية.</p></details>
          </div>
        </div>
      </div>
    </section>
  </main>

  <footer class="footer">
    <div class="shell footer-inner">
      <span><span data-i18n="madeBy">صُنع بواسطة</span> <a href="https://github.com/abdoprogrammer2011/" target="_blank" rel="noreferrer">abdoprogrammer2011</a></span>
      <a href="https://github.com/abdoprogrammer2011/bitchord-quran-addon" target="_blank" rel="noreferrer">Source repository</a>
    </div>
  </footer>

  <div id="toast" role="status" aria-live="polite" hidden></div>
  <script>
    const translations = {
      ar: {
        skipLink:'تجاوز إلى المحتوى', mainNavigation:'التنقل الرئيسي', home:'الصفحة الرئيسية لـ Tartil',
        switchToEnglish:'التبديل إلى الإنجليزية', switchToArabic:'التبديل إلى العربية',
        navCompatibility:'التوافق', eyebrow:'الإضافة متاحة ومحمية',
        heroTitle:'القرآن الكريم<br>بصوت كلّ القراء',
        heroCopy:'استمع إلى تلاوات القرآن داخل BitChord. 114 سورة، وقراء وروايات متعددة، وبث مباشر مع حماية BitChord Addon Auth.',
        copyButton:'نسخ الرابط', copyButtonAria:'نسخ رابط الإضافة', copied:'تم النسخ', copyFailed:'انسخ الرابط يدويًا',
        installSteps:'خطوات التثبيت', step1:'افتح الإعدادات', step2:'اختر المصادر', step3:'أضف إضافة والصق الرابط',
        statusPanel:'حالة الإضافة', statusTitle:'حالة ترتيل', live:'مباشر',
        manifestLabel:'مرات جلب الـ Manifest', copyLabel:'مرات نسخ الرابط',
        servicesTitle:'حالة الخدمات', servicesCopy:'فحص مباشر لخادم الإضافة وواجهة MP3Quran، يتحدث تلقائيًا كل دقيقة.',
        addonServiceTitle:'خادم Tartil', addonServiceCopy:'زمن الذهاب والإياب من هذا المتصفح إلى نقطة فحص الحالة.',
        mp3ServiceTitle:'واجهة MP3Quran v4', mp3ServiceCopy:'فحص نقطة الصحة الرسمية للواجهة.',
        serviceLatency:'زمن الاستجابة', lastChecked:'آخر فحص',
        serviceChecking:'جارٍ الفحص', serviceOperational:'يعمل', serviceDegraded:'أداء متأثر',
        serviceUnavailable:'غير متاح',
        versionLabel:'الإصدار', authLabel:'BitChord Auth', sourceLabel:'مصدر التلاوات',
        authEnabled:'مفعّل', authDisabled:'غير مفعّل', statusUnavailable:'غير متاح', statusUnknown:'غير معروف',
        featuresTitle:'مكتبة واحدة، قراءات كثيرة',
        featuresCopy:'ابحث عن السور والقراء والروايات، مع نتائج دقيقة ومدد حقيقية.',
        feature1Title:'لكل قارئ هويته', feature1Copy:'يظهر كل قارئ كفنان مستقل مع روايته وأسلوبه والسور المتاحة له.',
        feature2Title:'114 سورة', feature2Copy:'فهرس كامل بأسماء السور العربية واللاتينية وأرقامها وتهجئات البحث الشائعة.',
        feature3Title:'مدد دقيقة', feature3Copy:'تتضمن كل مقطوعة مدتها بالثواني لتحسين مطابقة الصوت عند تبديل المصدر.',
        qualityTitle:'الجودة وروابط البث', qualityCopy:'تُعرض أفضل جودة متاحة أولًا، مع خيارات احتياطية عند توفرها.',
        qOriginal:'أفضل جودة يوفرها القارئ', q64:'MP3 بمعدل يقارب 64 كيلوبت/ثانية',
        q48:'Opus بمعدل يقارب 48 كيلوبت/ثانية',
        updatesTitle:'آخر التحديثات', updatesCopy:'أحدث ثلاثة إصدارات من الإضافة.',
        updateDate:'19 ديسمبر 2026',
        updateDate105:'20 ديسمبر 2026',
        update105Title:'جودات الصوت ومزامنة الآيات',
        update105Copy:'إظهار الجودات المتاحة فعليًا وبيانات الملفات، مع دعم توقيت الآيات والكلمات والحروف.',
        updateDate104:'21 ديسمبر 2026',
        updateDate103:'20 ديسمبر 2026',
        update104Title:'المجموعات والتصدير',
        update104Copy:'صفحات الفنانين والألبومات وقوائم التشغيل والفهرس، مع أداة لتصدير القوائم.',
        update103Title:'بحث أسرع واسترجاع مرن',
        update103Copy:'كاش مشترك وفهرسة أسرع مع مهلة قصيرة للـ API ومطابقة أفضل للتلاوات النادرة.',
        update102Title:'مطابقة وجودة أدق',
        update102Copy:'تحسين البحث العربي ومدد السور واختيار الجودة الفعلية دون ادعاء lossless.',
        update101Title:'تعزيز حماية BitChord',
        update101Copy:'إزالة وضع المصادقة المرن وفرض التحقق على كل طلبات البحث والبث.',
        compatTitle:'التوافق', compatCopy:'تحمي BitChord Addon Auth الطلبات وتتحقق من عميل BitChord الرسمي، لا من User-Agent وحده.',
        clientHead:'العميل', resultHead:'النتيجة', reasonHead:'التفاصيل',
        clientOfficial:'تطبيق BitChord الرسمي على Android', officialResult:'مسموح',
        officialReason:'إثبات موثوق ومدعوم من الجهاز',
        clientPc:'تطبيق BitChord الرسمي على الكمبيوتر', pcReason:'اجتاز تحقق BitChord الرسمي',
        clientScripts:'نسخ معدّلة / سكربتات / curl', scriptsReason:'لا يتوفر إثبات توقيع وعميل رسمي صالح',
        clientRooted:'جهاز بصلاحيات root أو bootloader مفتوح',
        rootResult:'مرفوض من خدمة التحقق', rootReason:'النظام غير موثّق أو bootloader غير مقفل',
        clientDesktop:'متصفحات أو عملاء غير رسميين', desktopResult:'محجوب عند فرض التحقق',
        desktopReason:'لا يقدّم العميل إثبات BitChord صالحًا',
        faqTitle:'الأسئلة الشائعة',
        faq1:'لماذا تظهر رسالة Outdated addon؟',
        faq1Copy:'تأكد من أن ملف Manifest يعلن <code>bitchordAuth: true</code> وأنه متاح عبر الإنترنت.',
        faq2:'ماذا تعني invalid_proof؟',
        faq2Copy:'قد لا يطابق اسم المضيف المُعدّ النطاق العام للإضافة، أو قد يكون إثبات الجهاز غير صالح.',
        faq3:'هل يجمع الموقع بيانات شخصية؟',
        faq3Copy:'لا نخزن عناوين IP أو بيانات User-Agent الخام. نستخدم بصمات مشفّرة لأغراض العدّ ومنع التكرار فقط.',
        faq4:'هل روابط البث دائمة؟',
        faq4Copy:'روابط الصوت تُوجّه مباشرة إلى MP3Quran وقد تتغير أو تنتهي صلاحيتها. لا تحتاج مشغلات الصوت إلى ترويسات BitChord.',
        madeBy:'صُنع بواسطة', pageTitle:'Tartil — تلاوات القرآن الكريم لـ BitChord',
        pageDescription:'Tartil هو إضافة تلاوات القرآن الكريم لـ BitChord، مدعومًا بواجهة MP3Quran v4.'
      },
      en: {
        skipLink:'Skip to content', mainNavigation:'Main navigation', home:'Tartil home',
        switchToEnglish:'Switch to English', switchToArabic:'Switch to Arabic',
        navCompatibility:'Compatibility', eyebrow:'Addon available and protected',
        heroTitle:'The Holy Quran<br>in the voices of many reciters',
        heroCopy:'Listen to Quran recitations in BitChord. Explore all 114 surahs, reciters and riwayahs, with direct streaming protected by BitChord Addon Auth.',
        copyButton:'Copy URL', copyButtonAria:'Copy addon URL', copied:'Copied', copyFailed:'Copy the URL manually',
        installSteps:'Installation steps', step1:'Open Settings', step2:'Choose Sources', step3:'Add an addon and paste the URL',
        statusPanel:'Addon status', statusTitle:'Tartil status', live:'Live',
        manifestLabel:'Manifest fetches', copyLabel:'Copy clicks',
        servicesTitle:'Service status', servicesCopy:'Live checks for the addon server and MP3Quran, refreshed every minute.',
        addonServiceTitle:'Tartil addon server', addonServiceCopy:'Browser round-trip time to the status endpoint.',
        mp3ServiceTitle:'MP3Quran v4 API', mp3ServiceCopy:'Checks the API’s official health endpoint.',
        serviceLatency:'Response time', lastChecked:'Last checked',
        serviceChecking:'Checking', serviceOperational:'Operational', serviceDegraded:'Degraded',
        serviceUnavailable:'Unavailable',
        versionLabel:'Version', authLabel:'BitChord Auth', sourceLabel:'Recitation source',
        authEnabled:'Enabled', authDisabled:'Disabled', statusUnavailable:'Unavailable', statusUnknown:'Unknown',
        featuresTitle:'One library, many recitations',
        featuresCopy:'Search surahs, reciters and riwayahs with relevant results and accurate track durations.',
        feature1Title:'Every reciter has an identity', feature1Copy:'Each reciter appears as an artist, with their riwayah, style and available surahs.',
        feature2Title:'114 surahs', feature2Copy:'A complete index with Arabic and transliterated names, surah numbers and common search spellings.',
        feature3Title:'Accurate durations', feature3Copy:'Every track includes its duration in seconds to improve audio matching when switching sources.',
        qualityTitle:'Audio quality and stream links', qualityCopy:'The best available quality is offered first, with fallback options when available.',
        qOriginal:'The best quality provided by the reciter', q64:'MP3 at approximately 64 kbps',
        q48:'Opus at approximately 48 kbps',
        updatesTitle:'Latest updates', updatesCopy:'The three most recent addon releases.',
        updateDate:'December 19, 2026',
        updateDate105:'December 20, 2026',
        update105Title:'Audio tiers and Quran timings',
        update105Copy:'Show the tiers and file metadata actually available, with ayah, word, and letter timing support.',
        updateDate104:'December 21, 2026',
        updateDate103:'December 20, 2026',
        update104Title:'Collections and export',
        update104Copy:'Artist, album, playlist and catalog endpoints, plus a playlist export tool.',
        update103Title:'Faster search and resilient caching',
        update103Copy:'Shared caches, strict API timeouts, and better matching for rare recitations.',
        update102Title:'More accurate matching and quality',
        update102Copy:'Improved Arabic reciter matching, surah durations and real audio-tier selection without false lossless claims.',
        update101Title:'Stronger BitChord protection',
        update101Copy:'Removed the permissive auth mode and require verification for every search and stream request.',
        compatTitle:'Compatibility', compatCopy:'BitChord Addon Auth verifies genuine BitChord requests instead of relying on the User-Agent alone.',
        clientHead:'Client', resultHead:'Result', reasonHead:'Details',
        clientOfficial:'Official BitChord for Android', officialResult:'Allowed',
        officialReason:'Valid hardware-backed proof',
        clientPc:'Official BitChord for PC', pcReason:'Passed official BitChord verification',
        clientScripts:'Forks / scripts / curl', scriptsReason:'No valid signature or official client proof',
        clientRooted:'Rooted device / unlocked bootloader',
        rootResult:'Rejected by the auth service', rootReason:'The OS is not trusted or the bootloader is unlocked',
        clientDesktop:'Unverified browsers or clients', desktopResult:'Blocked when enforcement is enabled',
        desktopReason:'The client does not provide valid BitChord proof',
        faqTitle:'Frequently asked questions',
        faq1:'Why does “Outdated addon” appear?',
        faq1Copy:'Make sure the manifest declares <code>bitchordAuth: true</code> and is publicly reachable.',
        faq2:'What does invalid_proof mean?',
        faq2Copy:'The configured host may not match the addon’s public hostname, or the device proof may be invalid.',
        faq3:'Does the site collect personal data?',
        faq3Copy:'We do not store raw IP addresses or User-Agent data. Hashed identifiers are used only for counting and deduplication.',
        faq4:'Are stream links permanent?',
        faq4Copy:'Audio links point directly to MP3Quran and may change or expire. Audio playback does not require BitChord headers.',
        madeBy:'Made by', pageTitle:'Tartil — Quran recitations for BitChord',
        pageDescription:'Tartil is a Quran recitation addon for BitChord, powered by the MP3Quran v4 API.'
      }
    };

    let cachedManifest = null;
    let cachedStats = null;
    let manifestUnavailable = false;
    let serviceStatus = null;
    let serviceStatusLoading = false;

    function renderStatus() {
      if (cachedManifest) {
        document.getElementById('addonVersion').textContent = cachedManifest.version || '—';
        document.getElementById('authStatus').textContent = cachedManifest.bitchordAuth
          ? currentText().authEnabled
          : currentText().authDisabled;
      } else if (manifestUnavailable) {
        document.getElementById('addonVersion').textContent = currentText().statusUnavailable;
        document.getElementById('authStatus').textContent = currentText().statusUnknown;
      }
      if (cachedStats) {
        const locale = document.documentElement.lang === 'ar' ? 'ar' : 'en';
        document.getElementById('manifestCount').textContent = cachedStats.manifestFetches.toLocaleString(locale);
        document.getElementById('copyCount').textContent = cachedStats.copyClicks.toLocaleString(locale);
      }
    }

    function renderServiceStatus() {
      const text = currentText();
      const locale = document.documentElement.lang === 'ar' ? 'ar' : 'en';
      const stateKeys = {
        checking:'serviceChecking',
        operational:'serviceOperational',
        degraded:'serviceDegraded',
        unavailable:'serviceUnavailable'
      };
      const renderState = (id, status) => {
        const element = document.getElementById(id);
        const safeStatus = Object.hasOwn(stateKeys, status) ? status : 'unavailable';
        element.dataset.status = safeStatus;
        const label = text[stateKeys[safeStatus]];
        if (element.textContent !== label) element.textContent = label;
      };
      const renderTime = (id, value) => {
        const element = document.getElementById(id);
        const date = value ? new Date(value) : null;
        if (!date || Number.isNaN(date.valueOf())) {
          element.removeAttribute('datetime');
          element.textContent = '—';
          return;
        }
        element.dateTime = date.toISOString();
        element.textContent = date.toLocaleString(locale, {
          year:'numeric',
          month:'short',
          day:'numeric',
          hour:'numeric',
          minute:'2-digit',
          second:'2-digit'
        });
      };
      const renderLatency = (id, value) => {
        document.getElementById(id).textContent = Number.isFinite(value)
          ? Math.round(value).toLocaleString(locale) + ' ms'
          : '—';
      };

      renderState('addonServiceState', serviceStatus?.addon.status || 'checking');
      renderState('mp3ServiceState', serviceStatus?.mp3quran.status || 'checking');
      renderLatency('addonLatency', serviceStatus?.addon.latencyMs);
      renderLatency('mp3Latency', serviceStatus?.mp3quran.latencyMs);
      renderTime('addonChecked', serviceStatus?.addon.checkedAt);
      renderTime('mp3Checked', serviceStatus?.mp3quran.checkedAt);
    }

    function updateTableLabels() {
      const headers = [...document.querySelectorAll('#compatibility thead th')];
      document.querySelectorAll('#compatibility tbody td').forEach((cell) => {
        cell.dataset.label = headers[cell.cellIndex]?.textContent || '';
      });
    }

    function setLanguage(language) {
      const text = translations[language];
      document.documentElement.lang = language;
      document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
      document.title = text.pageTitle;
      document.getElementById('pageDescription').content = text.pageDescription;
      document.querySelectorAll('[data-i18n]').forEach((element) => {
        element.textContent = text[element.dataset.i18n];
      });
      document.querySelectorAll('[data-i18n-html]').forEach((element) => {
        element.innerHTML = text[element.dataset.i18nHtml];
      });
      document.querySelectorAll('[data-i18n-aria]').forEach((element) => {
        element.setAttribute('aria-label', text[element.dataset.i18nAria]);
      });
      updateTableLabels();
      const toggle = document.getElementById('langToggle');
      toggle.textContent = language === 'ar' ? 'EN' : 'AR';
      toggle.setAttribute('aria-label', text[language === 'ar' ? 'switchToEnglish' : 'switchToArabic']);
      renderStatus();
      renderServiceStatus();
    }

    const manifestUrl = document.getElementById('manifestUrl').textContent.trim();
    const copyButton = document.getElementById('copyManifest');
    const copyText = document.getElementById('copyText');
    const currentText = () => translations[document.documentElement.lang];
    copyButton.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(manifestUrl);
        copyText.textContent = currentText().copied;
        fetch('/api/stats/copy', { method:'POST', headers:{'content-type':'application/json'} }).catch(() => {});
        setTimeout(() => copyText.textContent = currentText().copyButton, 1800);
      } catch (_) {
        copyText.textContent = currentText().copyFailed;
      }
    });

    async function loadStatus() {
      try {
        const [manifestResult, statsResult] = await Promise.all([
          fetch('/manifest.json', {cache:'no-store'}),
          fetch('/api/stats', {cache:'no-store'})
        ]);
        if (manifestResult.ok) {
          cachedManifest = await manifestResult.json();
        } else {
          manifestUnavailable = true;
        }
        if (statsResult.ok) {
          cachedStats = await statsResult.json();
        }
        renderStatus();
      } catch (_) {
        manifestUnavailable = true;
        renderStatus();
      }
    }

    async function loadServiceStatus() {
      if (serviceStatusLoading) return;
      serviceStatusLoading = true;
      const startedAt = performance.now();
      try {
        const response = await fetch('/api/status', {cache:'no-store'});
        if (!response.ok) throw new Error('Service status returned ' + response.status);
        const result = await response.json();
        const mp3quran = result?.mp3quran;
        if (
          !Number.isFinite(Date.parse(result?.checkedAt)) ||
          !mp3quran ||
          !['operational', 'degraded', 'unavailable'].includes(mp3quran.status) ||
          !Number.isFinite(mp3quran.latencyMs) ||
          !Number.isFinite(Date.parse(mp3quran.checkedAt))
        ) {
          throw new Error('Invalid service status response');
        }
        serviceStatus = {
          addon: {
            status:'operational',
            latencyMs:performance.now() - startedAt,
            checkedAt:new Date().toISOString()
          },
          mp3quran
        };
      } catch (error) {
        console.warn('Unable to load service status', error);
        const checkedAt = new Date().toISOString();
        serviceStatus = {
          addon:{ status:'unavailable', latencyMs:null, checkedAt },
          mp3quran:{ status:'unavailable', latencyMs:null, checkedAt }
        };
      } finally {
        serviceStatusLoading = false;
        renderServiceStatus();
      }
    }

    document.getElementById('langToggle').addEventListener('click', () => {
      setLanguage(document.documentElement.lang === 'ar' ? 'en' : 'ar');
    });
    updateTableLabels();
    loadStatus();
    loadServiceStatus();
    window.setInterval(loadServiceStatus, 60_000);
  </script>
</body>
</html>`;
}
