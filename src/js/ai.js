/* Oholio Design — AI Image: make pictures for your designs with OpenAI's GPT Image 2.5, the model behind ChatGPT's
   pictures. It uses your own API key (kept on this Mac by the desktop app) and costs a few cents a picture.
   Reference images work like attaching pictures in ChatGPT: they go along with the description as examples
   of a style, a subject, a logo or a layout. */
'use strict';

const AI_SIZES = [['artboard', 'Match the artboard'], ['square', 'Square'], ['portrait', 'Portrait'], ['landscape', 'Landscape']];
const AI_OPENAI_MODELS = [['gpt-image-2.5-flare', 'Flare · fast (recommended)'], ['gpt-image-2.5-sunburst', 'Sunburst · more precise, slower']];
// the text model that writes the detailed picture prompts
const AI_TEXT_MODELS = [['gpt-6-sol', 'GPT-6 Sol (recommended)'], ['gpt-6-luna', 'GPT-6 Luna · cheapest'], ['gpt-5.6-terra', 'GPT-5.6 Terra']];
// OpenAI's price for one 1024 × 1024 picture at each quality (September 2026); bigger pictures cost more
const AI_QUALITY = [['low', 'Draft', 0.006], ['medium', 'Standard', 0.013], ['high', 'High', 0.053], ['max', 'Best', 0.211]];
const AI_REF_MAX = 8;           // reference images per picture
const AI_REF_SIDE = 1280;       // references are scaled down to this before sending (plenty for style and detail)
const AI_REF_COST = 0.01;       // roughly what one reference image adds (it's read as image input)
const money = (v) => (v < 0.995 ? `${Math.max(1, Math.round(v * 100))}¢` : `$${v.toFixed(2)}`);
/* Like ChatGPT, a text model first turns the description (and the reference images, and what was asked just
   before) into a detailed prompt for GPT Image: subject, setting, framing, light, colors, mood. */
const AI_PROMPT_SYSTEM = 'You write the prompt for OpenAI\'s GPT Image model, the way ChatGPT does before it draws a picture: you turn a short request into a vivid, specific description an art director would hand to a photographer or illustrator. The picture goes into a graphic design (a social media post, a slide, a flyer) for a church, ministry or small organization. Answer with one JSON object: {"prompt": "..."}';
function aiPromptRequest({ desc, w, h, transparent, refs, history }) {
  const a = w / h, shape = a > 1.15 ? 'landscape' : a < 0.87 ? 'portrait' : 'square';
  const past = history.length ? `Earlier in this session (oldest first):\n${history.map((x, i) => `${i + 1}. They asked: «${x.desc}»\n   Prompt used: «${x.prompt}»`).join('\n')}\nIf the new request asks to change the last picture ("make it warmer", "take out the tree", "same but at night"), write the full prompt for the changed picture: the last prompt with the change made. If it asks for something new, ignore the earlier ones.\n\n` : '';
  return `The request, in the person's words: «${desc}»
Picture: ${w} × ${h} px, ${shape}${transparent ? ', with a transparent background' : ''}.
${refs ? `Attached: ${refs} reference image${refs === 1 ? '' : 's'}, numbered 1 to ${refs} in order. Say in the prompt exactly how to use each one the way the request means it (for example "Use image 1 only as the style reference", "Keep the person from image 2 exactly as they look").\n` : ''}
${past}Write one prompt of 60 to 180 words that:
- keeps everything the person asked for, word for word where it matters: any exact words to show in the picture (in quotes, spelled exactly), names, and anything they said to leave out;
- adds what a skilled art director would decide and the request leaves open: the subject in detail, the setting, composition and framing for a ${shape} picture, camera and lens or the art style, lighting, color palette and mood;
- doesn't put words, letters, logos or watermarks in the picture unless the request asks for text;
${transparent ? '- describes one isolated subject with clean edges and no background, floor or shadow;\n' : ''}- if the request is already a detailed prompt, keeps it and only sharpens what's vague.`;
}

const AI = {
  cfg: { size: 'artboard', count: 1, big: false, autoAdd: true, oaModel: AI_OPENAI_MODELS[0][0], oaQuality: 'high', transparent: false, textModel: AI_TEXT_MODELS[0][0], enhance: true, ...(store.getRaw('ai', null) || {}) },
  status: null, checking: false, busy: false, job: null, progress: null, started: 0, results: [], refs: [], error: null, prompt: '', listening: false, keyForm: false,
  lastPrompt: null, history: [],
  available() { return isNative() && typeof window.oholiNative.ai === 'function'; },
  save() { const { engine, url, model, autoOpen, style, ...keep } = this.cfg; store.setRaw('ai', keep); },
  listen() {
    if (this.listening || !this.available()) return;
    this.listening = true;
    window.oholiNative.onAIProgress((m) => { if (m.job === this.job) { this.progress = { ...this.progress, ...m }; this.paintProgress(); } });
  },
  call(req) { return window.oholiNative.ai({ engine: 'openai', ...req }); },
  async check(quiet = false) {
    if (!this.available()) return;
    this.listen();
    this.checking = true; if (!quiet) this.refresh();
    this.status = await this.call({ op: 'status' });
    this.checking = false;
    this.refresh();
  },
  async saveKey(key) {
    const r = await this.call({ op: 'setKey', key });
    if (!r.ok) return r;            // the form stays as it is and shows why
    this.error = null; this.keyForm = false;
    if (r.hasKey) { this.status = r; toast('OpenAI key saved. You’re ready to generate.', 'ok'); }
    else { this.status = { ok: false, needsKey: true }; toast('OpenAI key removed', 'ok'); }
    this.refresh();
    return r;
  },
  /* what OpenAI spent this month, kept on this Mac (OpenAI's own dashboard has the official numbers) */
  spend() {
    const m = new Date().toISOString().slice(0, 7);
    const s = store.getRaw('aiSpend', null);
    return s && s.month === m ? s : { month: m, usd: 0, count: 0 };
  },
  /* roughly what writing one detailed prompt costs with the chosen model */
  textCost() {
    const k = { 'gpt-6-sol': 1, 'gpt-6-luna': 0.08, 'gpt-5.6-terra': 1.4 }[this.cfg.textModel] ?? 1;
    return 0.01 * k;
  },
  addSpend(usd, pictures = 1) { const s = this.spend(); s.usd = Math.round((s.usd + (usd || 0)) * 10000) / 10000; s.count += pictures; store.setRaw('aiSpend', s); },
  /* v0.12: pictures default to High quality (Standard looks noticeably flatter than ChatGPT); move an old Standard setting up once */
  upgradeDefaults() {
    if (this.cfg.q12) return;
    if (this.cfg.oaQuality === 'medium' || this.cfg.oaQuality === 'low') this.cfg.oaQuality = 'high';
    this.cfg.q12 = true; this.save();
  },
  /* the detailed prompt, written by the text model; { error } when it couldn't be written (the description is used then) */
  async writePrompt(desc, refs, width, height) {
    this.job = uid('aip');
    const images = (refs || []).slice(0, 6).map((f) => ({ bytes: f.bytes, type: f.type }));
    const r = await this.call({ op: 'chat', job: this.job, model: this.cfg.textModel, system: AI_PROMPT_SYSTEM, maxTokens: 6000, images,
      prompt: aiPromptRequest({ desc, w: width, h: height, transparent: !!this.cfg.transparent, refs: images.length, history: this.history.slice(-2) }) });
    if (!r.ok) return { error: r.error };
    if (r.cost) this.addSpend(r.cost, 0);
    const text = String(r.json?.prompt || '').replace(/\s+/g, ' ').trim();
    return text.length >= 12 ? { prompt: text.slice(0, 4000), cost: r.cost || 0 } : { error: 'the prompt came back empty' };
  },
  estimate() {
    const q = AI_QUALITY.find((x) => x[0] === this.cfg.oaQuality) || AI_QUALITY[1];
    const { width, height } = this.dims();
    return q[2] * Math.max(1, (width * height) / (1024 * 1024)) + this.refs.length * AI_REF_COST;
  },
  /* OpenAI takes any size in multiples of 16 with a shape between 1:3 and 3:1 */
  dims() {
    const big = this.cfg.big ? 2048 : 1536;
    let a = 1;
    if (this.cfg.size === 'artboard' && App.doc) a = AB().w / AB().h;
    else if (this.cfg.size === 'portrait') a = 4 / 5;
    else if (this.cfg.size === 'landscape') a = 16 / 9;
    a = clamp(a, 1 / 3, 3);
    const w = a >= 1 ? big : big * a, h = a >= 1 ? big / a : big;
    const r16 = (v) => Math.max(512, Math.round(v / 16) * 16);
    return { width: r16(w), height: r16(h) };
  },
  fullPrompt() { return this.prompt.trim(); },

  /* ---------- reference images ---------- */
  addRef(canvas, name = 'Image') {
    if (!canvas) return false;
    if (this.refs.length >= AI_REF_MAX) { toast(`Up to ${AI_REF_MAX} reference images. Remove one to add another.`, 'info'); return false; }
    const k = Math.min(1, AI_REF_SIDE / Math.max(canvas.width, canvas.height));
    const c = newCanvas(Math.max(1, Math.round(canvas.width * k)), Math.max(1, Math.round(canvas.height * k)));
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(canvas, 0, 0, c.width, c.height);
    c.__hasAlpha = canvas.__hasAlpha ?? hasTransparency(c);
    this.refs.push({ id: uid('ref'), canvas: c, name: String(name || 'Image').replace(/\.[a-z0-9]+$/i, '') });
    return true;
  },
  async addRefFiles(files) {
    let added = 0;
    for (const f of [...files]) {
      if (!/^image\//.test(f.type) && !/\.(heic|heif|png|jpe?g|webp|gif|bmp|tiff?|avif)$/i.test(f.name)) continue;
      let c = null;
      try { c = await blobToCanvas(f); } catch (_) {
        if (isNative() && typeof window.oholiNative.convertImage === 'function') {
          try { c = await blobToCanvas(new Blob([await window.oholiNative.convertImage(await f.arrayBuffer(), f.name)], { type: 'image/png' })); } catch (_) { /* not an image */ }
        }
      }
      if (!c) { toast(`Couldn’t open “${f.name}”. Try a PNG, JPG or HEIC photo.`, 'error'); continue; }
      if (!this.addRef(c, f.name)) break;
      added++;
    }
    if (added) this.refresh();
  },
  refFromSelection() {
    const Ls = selectedLayers();
    if (!App.doc || !Ls.length) { toast('Select a layer on the canvas first.', 'info'); return; }
    const c = Ls.length === 1 ? renderToCanvas(1, { layerId: Ls[0].id, maxSide: AI_REF_SIDE }) : renderToCanvas(1, { abId: AB().id, maxSide: AI_REF_SIDE });
    c.__hasAlpha = Ls.length === 1 ? hasTransparency(c) : false;
    if (this.addRef(c, Ls.length === 1 ? Ls[0].name : AB().name)) this.refresh();
  },
  refFromArtboard() {
    if (!App.doc) return;
    const c = renderToCanvas(1, { abId: AB().id, maxSide: AI_REF_SIDE });
    c.__hasAlpha = false;
    if (this.addRef(c, AB().name)) this.refresh();
  },
  removeRef(id) { this.refs = this.refs.filter((r) => r.id !== id); this.refresh(); },
  async refPayload() {
    const out = [];
    for (const r of this.refs) {
      const alpha = !!r.canvas.__hasAlpha;
      const blob = await canvasToBlob(r.canvas, alpha ? 'image/png' : 'image/jpeg', 0.92);
      out.push({ bytes: new Uint8Array(await blob.arrayBuffer()), type: alpha ? 'image/png' : 'image/jpeg', name: `${safeName(r.name)}.${alpha ? 'png' : 'jpg'}` });
    }
    return out;
  },

  async generate() {
    if (this.busy) return;
    if (!this.prompt.trim()) { toast(this.refs.length ? 'Say what to make with your reference images.' : 'Describe the picture you want first.', 'info'); $('#aiPrompt')?.focus(); return; }
    this.listen();
    this.busy = true; this.error = null; this.started = Date.now();
    const { width, height } = this.dims();
    const n = clamp(this.cfg.count | 0, 1, 4);
    const made = [];
    this.refresh();
    const ticker = setInterval(() => this.paintProgress(), 500);
    try {
      const refs = this.refs.length ? await this.refPayload() : null;
      const desc = this.fullPrompt();
      let prompt = desc;
      if (this.cfg.enhance !== false) {
        this.progress = { phase: 'prompt' }; this.paintProgress();
        const w = await this.writePrompt(desc, refs, width, height);
        if (!this.busy) return;
        if (w.prompt) {
          prompt = w.prompt;
          this.lastPrompt = { desc, prompt };
          this.history = [...this.history, { desc, prompt }].slice(-4);
        } else {
          this.lastPrompt = null;
          console.warn('AI Image: prompt writer', w.error);
          toast('Couldn’t write a detailed prompt this time, so your description was used as it is.', 'info', 4500);
        }
      }
      for (let i = 0; i < n && this.busy; i++) {
        this.job = uid('ai'); this.progress = { index: i + 1, of: n };
        this.paintProgress();
        const r = await this.call({ op: 'generate', job: this.job, model: this.cfg.oaModel, quality: this.cfg.oaQuality, transparent: !!this.cfg.transparent, prompt, width, height, refs });
        if (!r.ok) {
          if (r.error !== 'Stopped.') this.error = r.error;
          if (r.code === 'bad-key') this.status = { ok: false, hasKey: true, error: r.error, code: r.code, keyHint: this.status?.keyHint };
          break;
        }
        if (r.cost == null) r.cost = Math.round(this.estimate() * 10000) / 10000;   // no token counts: use the estimate
        this.addSpend(r.cost);
        const c = await blobToCanvas(new Blob([Uint8Array.from(atob(r.image), (ch) => ch.charCodeAt(0))], { type: 'image/png' }));
        const alpha = !!this.cfg.transparent;
        c.__hasAlpha = alpha;
        const res = { id: uid('r'), canvas: c, prompt: desc, used: prompt, w: c.width, h: c.height, alpha, cost: r.cost };
        this.results.unshift(res);
        this.results = this.results.slice(0, 24);
        made.push(res);
        // show it right away: the first picture of each Generate goes straight into the design
        if (made.length === 1 && this.cfg.autoAdd !== false && App.doc) { this.use(res); res.added = true; }
        this.refresh();
      }
    } catch (err) { this.error = err?.message || String(err); }
    finally { clearInterval(ticker); this.busy = false; this.job = null; this.progress = null; this.refresh(); }
    if (made.length) {
      const more = made.length > 1;
      toast(made[0].added ? (more ? 'Your picture is in the design. The others are in AI Image › Your pictures.' : 'Your picture is in the design.') : 'Your picture is ready in AI Image › Your pictures.', 'ok', 5000);
      setTimeout(() => $('.ai-results')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60);
    } else if (this.error) {
      toast(this.error, 'error', 9000);
      setTimeout(() => $('.ai-error')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60);
    }
  },
  async stop() { if (this.job) await this.call({ op: 'cancel', job: this.job }); this.busy = false; this.refresh(); },
  /* put a result into the design */
  use(r, mode = 'add') {
    if (!App.doc) return;
    const c = cloneCanvas(r.canvas); c.__hasAlpha = !!r.alpha;
    const name = 'AI · ' + (r.prompt.length > 28 ? r.prompt.slice(0, 28) + '…' : r.prompt);
    if (mode === 'background') { placeImageAsBackground(c, name, 'Add AI background'); return; }
    IO.addImageLayer(c, name);
  },
  refresh() { if (UI.drawer === 'ai') UI.refreshDrawer(); },
  paintProgress() {
    const box = $('#aiProgress'); if (!box) return;
    const pr = this.progress || {};
    const secs = Math.round((Date.now() - this.started) / 1000);
    box.querySelector('.ai-bar span').style.width = Math.min(92, 6 + secs * 1.4) + '%';
    const what = pr.phase === 'prompt' ? 'Writing a detailed prompt'
      : this.refs.length ? `Creating your picture from ${this.refs.length} reference${this.refs.length === 1 ? '' : 's'}` : 'Creating your picture';
    box.querySelector('.ai-ptext').textContent = `${pr.of > 1 ? `Picture ${pr.index} of ${pr.of} · ` : ''}${what} · ${secs}s`;
    const hint = box.querySelector('.ai-phint');
    if (hint) hint.textContent = secs > 30 ? 'High and Best quality, Sunburst and reference images can take a minute or two.' : '';
  },
};

/* ============ the panel ============ */
function openaiSteps(open) {
  const link = (href, t) => el('a', { href, target: '_blank', rel: 'noopener' }, t);
  const step = (n, title, body) => el('li', { class: 'ai-step' }, el('span', { class: 'ai-step-n' }, String(n)), el('div', {}, el('b', {}, title), el('p', {}, ...body)));
  return el('details', { class: 'ai-guide', open },
    el('summary', {}, 'How to get an OpenAI API key'),
    el('ol', { class: 'ai-steps' },
      step(1, 'Sign in to the OpenAI platform', ['Go to ', link('https://platform.openai.com', 'platform.openai.com'), ' and sign in with your ChatGPT account. Pictures made here are billed to the API, separately from your ChatGPT plan.']),
      step(2, 'Add a little credit', ['Under ', el('b', {}, 'Settings › Billing'), ', add a card and buy $5–10 of credit. Leave auto-recharge off, so it can never spend more than that.']),
      step(3, 'Verify your organization', ['Under ', el('b', {}, 'Settings › Organization › General'), ', click ', el('b', {}, 'Verify Organization'), ' (a quick ID check). OpenAI requires it for its image models.']),
      step(4, 'Create a key', ['Open ', link('https://platform.openai.com/api-keys', 'API keys'), ', click ', el('b', {}, 'Create new secret key'), ', name it “Oholio Design”, then copy it and paste it here.'])));
}
function openaiCard(body) {
  const st = AI.status;
  const showForm = !st?.hasKey || AI.keyForm;
  const dot = el('span', { class: 'ai-dot ' + (AI.checking ? 'wait' : st?.ok ? 'ok' : st?.needsKey ? 'idle' : 'off') });
  const statusText = AI.checking ? 'Checking…' : st?.ok ? `Connected · ${st.keyHint}` : st?.needsKey ? 'Add your API key to start' : st ? st.error : 'Not checked yet';
  const btn = st?.hasKey ? textButton(AI.keyForm ? 'Cancel' : 'Change key', () => { AI.keyForm = !AI.keyForm; AI.refresh(); }, 'btn-small') : null;
  const card = el('div', { class: 'ai-card' },
    el('div', { class: 'ai-row' }, dot, el('div', { class: 'ai-status' }, el('b', {}, 'OpenAI key'), el('span', {}, statusText)), btn));
  if (showForm) {
    const inp = el('input', { type: 'password', class: 'text-input ai-key', placeholder: 'sk-…', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'OpenAI API key' });
    const msg = el('p', { class: 'ai-key-msg' });
    const save = textButton('Save key', async () => {
      if (!inp.value.trim()) { msg.textContent = 'Paste your key first.'; msg.className = 'ai-key-msg bad'; return; }
      save.disabled = true; msg.textContent = 'Checking the key with OpenAI…'; msg.className = 'ai-key-msg';
      const r = await AI.saveKey(inp.value);
      if (!r.ok) { msg.textContent = r.error; msg.className = 'ai-key-msg bad'; save.disabled = false; }
    }, 'btn-small btn-primary');
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save.click(); } });
    card.append(...[el('label', { class: 'ctl-top ai-key-l' }, 'OpenAI API key'), el('div', { class: 'ai-keyrow' }, inp, save), msg,
      st?.hasKey ? el('button', { class: 'btn btn-link ai-key-remove', onclick: async () => { if (await confirmBox('Remove your OpenAI key?', 'AI Image will stop working until you add a key again.', 'Remove', true)) AI.saveKey(''); } }, 'Remove key') : null,
      el('p', { class: 'ai-key-note' }, 'Your key stays on this Mac. Each picture is billed to your OpenAI account.')].filter(Boolean));
    setTimeout(() => inp.focus(), 30);
  }
  const sp = AI.spend();
  if (st?.hasKey) card.append(el('p', { class: 'ai-spend' }, `This month: $${sp.usd.toFixed(2)} · ${sp.count} picture${sp.count === 1 ? '' : 's'} · `, el('a', { href: 'https://platform.openai.com/usage', target: '_blank', rel: 'noopener' }, 'OpenAI usage')));
  body.append(card);
  if (!st?.hasKey) body.append(openaiSteps(false));
}
/* the reference images strip: thumbnails, add from a file, a layer or the artboard, or drop files on it */
function aiRefsBlock() {
  const file = el('input', { type: 'file', accept: 'image/*,.heic,.heif', multiple: true, hidden: true });
  file.addEventListener('change', () => { AI.addRefFiles(file.files); file.value = ''; });
  const strip = el('div', { class: 'ai-refs' + (AI.refs.length ? '' : ' empty'), 'data-own-drop': '' });
  AI.refs.forEach((r, i) => {
    const t = el('canvas', { class: 'ai-ref-img' });
    const k = Math.min(1, 132 / Math.max(r.canvas.width, r.canvas.height)); t.width = Math.round(r.canvas.width * k); t.height = Math.round(r.canvas.height * k);
    t.getContext('2d').drawImage(r.canvas, 0, 0, t.width, t.height);
    strip.append(el('div', { class: 'ai-ref', title: r.name }, t, el('span', { class: 'ai-ref-n' }, `Image ${i + 1}`),
      el('button', { class: 'ai-ref-x', title: 'Remove', 'aria-label': `Remove image ${i + 1}`, html: icon('close', 12), onclick: () => AI.removeRef(r.id) })));
  });
  if (AI.refs.length < AI_REF_MAX) {
    strip.append(el('button', { class: 'ai-ref-add', title: 'Add reference images', onclick: () => file.click() }, el('span', { html: icon('plus', 18) }), el('span', {}, AI.refs.length ? 'Add' : 'Add images')));
  }
  strip.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); strip.classList.add('drop-on'); } });
  strip.addEventListener('dragleave', () => strip.classList.remove('drop-on'));
  strip.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault(); strip.classList.remove('drop-on');
    AI.addRefFiles(e.dataTransfer.files);
  });
  const hasSel = !!(App.doc && App.sel.length);
  return el('div', { class: 'ai-refs-wrap' },
    el('div', { class: 'ai-refs-head' }, sub('Reference images'), el('span', { class: 'ai-refs-opt' }, 'optional')),
    strip, file,
    el('div', { class: 'ai-refs-from' },
      el('span', {}, 'Add from your design:'),
      el('button', { class: 'btn btn-link', disabled: !hasSel, title: hasSel ? 'Use the selected layer' : 'Select a layer first', onclick: () => AI.refFromSelection() }, 'Selection'),
      el('button', { class: 'btn btn-link', onclick: () => AI.refFromArtboard() }, 'Artboard')),
    AI.refs.length ? el('p', { class: 'drawer-note ai-refs-tip' }, 'Say how to use them, like “in the style of image 1” or “put the logo from image 2 on a banner”.') : null);
}
function drawerAI(body) {
  if (!AI.available()) {
    body.append(el('div', { class: 'ai-card ai-card-info' }, el('span', { class: 'ai-ic', html: icon('sparkle', 22) }),
      el('div', {}, el('b', {}, 'AI Image works in the Mac app'), el('p', {}, 'In the desktop app, Oholio Design makes pictures with OpenAI’s GPT Image 2.5, the model behind ChatGPT, using your own API key. It isn’t available in the web preview.'))));
    return;
  }
  AI.upgradeDefaults();
  if (!AI.status && !AI.checking) setTimeout(() => AI.check(true), 0);
  const st = AI.status;

  // prompt + options
  const ta = el('textarea', { class: 'text-input ai-prompt', id: 'aiPrompt', rows: 4, placeholder: AI.refs.length ? 'e.g. A sermon series graphic in the style of image 1, titled “Rooted”' : 'e.g. Sunrise over a misty mountain lake, warm golden light, peaceful', 'aria-label': 'Describe your picture' });
  ta.value = AI.prompt;
  ta.addEventListener('input', () => { AI.prompt = ta.value; });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); AI.generate(); } });
  // paste an image straight into the description box to use it as a reference
  ta.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.items || [])].filter((it) => it.kind === 'file' && it.type.startsWith('image/')).map((it) => it.getAsFile()).filter(Boolean);
    if (files.length) { e.preventDefault(); e.stopPropagation(); AI.addRefFiles(files); }
  });
  const size = el('select', { class: 'select select-small', 'aria-label': 'Picture shape' });
  for (const [v, t] of AI_SIZES) size.append(el('option', { value: v }, t));
  size.value = AI.cfg.size;
  size.addEventListener('change', () => { AI.cfg.size = size.value; AI.save(); AI.refresh(); });
  const count = el('select', { class: 'select select-small', 'aria-label': 'How many' });
  for (const n of [1, 2, 3, 4]) count.append(el('option', { value: n }, `${n} picture${n > 1 ? 's' : ''}`));
  count.value = String(AI.cfg.count);
  count.addEventListener('change', () => { AI.cfg.count = +count.value; AI.save(); AI.refresh(); });
  const big = el('input', { type: 'checkbox', checked: !!AI.cfg.big });
  big.addEventListener('change', () => { AI.cfg.big = big.checked; AI.save(); AI.refresh(); });
  const { width, height } = AI.dims();
  const bigDims = (() => { const keep = AI.cfg.big; AI.cfg.big = true; const d = AI.dims(); AI.cfg.big = keep; return d; })();
  const autoAdd = el('input', { type: 'checkbox', checked: AI.cfg.autoAdd !== false });
  autoAdd.addEventListener('change', () => { AI.cfg.autoAdd = autoAdd.checked; AI.save(); });
  const model = el('select', { class: 'select select-small', 'aria-label': 'OpenAI model' });
  for (const [v, t] of AI_OPENAI_MODELS) model.append(el('option', { value: v }, t));
  model.value = AI.cfg.oaModel;
  model.addEventListener('change', () => { AI.cfg.oaModel = model.value; AI.save(); });
  const qual = el('select', { class: 'select select-small', 'aria-label': 'Quality' });
  const area = Math.max(1, (width * height) / (1024 * 1024));
  for (const [v, t, p] of AI_QUALITY) qual.append(el('option', { value: v }, `${t} · about ${money(p * area)}`));
  qual.value = AI.cfg.oaQuality;
  qual.addEventListener('change', () => { AI.cfg.oaQuality = qual.value; AI.save(); AI.refresh(); });
  const tmodel = el('select', { class: 'select select-small', 'aria-label': 'Design model' });
  for (const [v, t] of AI_TEXT_MODELS) tmodel.append(el('option', { value: v }, t));
  tmodel.value = AI_TEXT_MODELS.some(([v]) => v === AI.cfg.textModel) ? AI.cfg.textModel : AI_TEXT_MODELS[0][0];
  tmodel.addEventListener('change', () => { AI.cfg.textModel = tmodel.value; AI.save(); });
  const tr = el('input', { type: 'checkbox', checked: !!AI.cfg.transparent });
  tr.addEventListener('change', () => { AI.cfg.transparent = tr.checked; AI.save(); });
  const enh = el('input', { type: 'checkbox', checked: AI.cfg.enhance !== false });
  enh.addEventListener('change', () => { AI.cfg.enhance = enh.checked; AI.save(); AI.refresh(); });
  body.append(sub('Describe your picture'), ta, aiRefsBlock(),
    el('div', { class: 'row ai-opts' }, size, count),
    el('label', { class: 'opt-check ai-enhance' }, enh, el('span', {}, el('b', {}, 'Write a detailed prompt first'), ', like ChatGPT does: lighting, framing, colors and mood worked out from your description')));
  if (AI.busy) {
    body.append(el('div', { class: 'ai-progress', id: 'aiProgress' }, el('div', { class: 'ai-bar' }, el('span', {})), el('span', { class: 'ai-ptext' }, ''), el('span', { class: 'ai-phint' }, '')),
      textButton('Stop', () => AI.stop(), 'btn-small btn-block'));
    setTimeout(() => AI.paintProgress(), 0);
  } else {
    const go = textButton('Generate', () => AI.generate(), 'btn-primary btn-block ai-go', 'sparkle');
    if (!st?.ok) { go.disabled = true; go.title = 'Add your OpenAI API key first'; }
    const each = AI.estimate();
    const q = AI_QUALITY.find((x) => x[0] === AI.cfg.oaQuality) || AI_QUALITY[1];
    body.append(go, el('p', { class: 'drawer-note' },
      st && !st.hasKey && !AI.checking ? 'Add your OpenAI API key in Settings at the bottom of this panel to start.'
        : `Makes ${width} × ${height} pictures at ${q[1]} quality, about ${money(each)} each${AI.cfg.count > 1 ? ` (${money(each * AI.cfg.count)} for ${AI.cfg.count})` : ''}${AI.refs.length ? `, including ${AI.refs.length} reference image${AI.refs.length === 1 ? '' : 's'}` : ''}${AI.cfg.enhance !== false ? `, plus about ${money(AI.textCost())} to write the prompt` : ''}. ${MOD}↵ also generates.`));
  }
  if (AI.error) body.append(el('div', { class: 'ai-error', role: 'alert' }, AI.error));
  // the prompt it wrote for the last picture: read it, or take it as the description to change by hand
  if (AI.lastPrompt && !AI.busy) {
    const lp = AI.lastPrompt;
    body.append(el('details', { class: 'ai-wrote' },
      el('summary', {}, el('span', { class: 'ai-set-ic', html: icon('sparkle', 14) }), el('b', {}, 'The prompt Oholio Design wrote'), el('span', { class: 'ai-set-chev', html: icon('chevDown', 15) })),
      el('p', { class: 'ai-wrote-text' }, lp.prompt),
      el('div', { class: 'ai-wrote-actions' },
        textButton('Edit it as my description', () => { AI.prompt = lp.prompt; AI.cfg.enhance = false; AI.save(); AI.refresh(); setTimeout(() => { const t = $('#aiPrompt'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, 40); toast('The written prompt is now your description, and “Write a detailed prompt first” is off, so it’s used exactly as you edit it.', 'info', 6000); }, 'btn-small'),
        textButton('Copy', () => { navigator.clipboard?.writeText(lp.prompt).then(() => toast('Prompt copied', 'ok', 1600)).catch(() => {}); }, 'btn-small btn-ghost'))));
  }

  // results
  if (AI.results.length) {
    body.append(sub('Your pictures'));
    const g = el('div', { class: 'ai-results' });
    for (const r of AI.results) {
      const t = el('canvas', { class: 'ai-thumb' + (r.alpha ? ' ai-thumb-clear' : '') });
      const k = Math.min(1, 300 / Math.max(r.w, r.h)); t.width = Math.round(r.w * k); t.height = Math.round(r.h * k);
      t.getContext('2d').drawImage(r.canvas, 0, 0, t.width, t.height);
      const card = el('div', { class: 'ai-result' },
        el('button', { class: 'ai-result-main', title: 'Add to the design', onclick: () => AI.use(r) }, t),
        el('div', { class: 'ai-result-actions' },
          textButton('Add', () => AI.use(r), 'btn-small'),
          textButton('Background', () => AI.use(r, 'background'), 'btn-small'),
          el('button', { class: 'btn btn-small ai-as-ref', title: 'Use this picture as a reference, to change it or make more like it', onclick: () => { if (AI.addRef(r.canvas, 'AI picture')) { AI.refresh(); $('#aiPrompt')?.focus(); } } }, 'Refine')));
      g.append(card);
    }
    body.append(g, el('p', { class: 'drawer-note' }, 'Pictures stay here until you close Oholio Design. Refine adds a picture to the reference images, so you can ask for changes like in ChatGPT.'));
  }

  // settings and the API key live at the bottom, folded away once everything works
  const needsKey = !!st && !st.hasKey;
  const set = el('details', { class: 'ai-settings', open: needsKey || AI.keyForm || AI.cfg.settingsOpen ? true : null });
  set.addEventListener('toggle', () => { if (!needsKey) { AI.cfg.settingsOpen = set.open; AI.save(); } });
  const keyHint = st?.ok ? `key ${st.keyHint}` : needsKey ? 'add your API key' : '';
  set.append(el('summary', {}, el('span', { class: 'ai-set-ic', html: icon('settings', 16) }), el('b', {}, 'Settings & API key'), keyHint ? el('span', { class: 'ai-set-hint' + (needsKey ? ' warn' : '') }, keyHint) : el('span', { class: 'flex1' }), el('span', { class: 'ai-set-chev', html: icon('chevDown', 15) })),
    el('div', { class: 'ai-set-body' },
      el('label', { class: 'ctl' }, el('span', { class: 'ctl-top' }, 'Model'), model),
      el('label', { class: 'ctl' }, el('span', { class: 'ctl-top' }, 'Quality'), qual),
      el('label', { class: 'ctl' }, el('span', { class: 'ctl-top' }, 'Writing model'), tmodel),
      el('p', { class: 'drawer-note ai-set-note' }, 'Writes the detailed prompt before each picture.'),
      el('label', { class: 'opt-check' }, tr, el('span', {}, 'Transparent background (for graphics and cut-outs)')),
      el('label', { class: 'opt-check' }, big, el('span', {}, `Larger pictures (${bigDims.width} × ${bigDims.height}, costs more)`)),
      el('label', { class: 'opt-check' }, autoAdd, el('span', {}, 'Put each new picture in my design'))));
  const keyBox = el('div', { class: 'ai-set-key' });
  openaiCard(keyBox);
  set.querySelector('.ai-set-body').append(keyBox);
  body.append(set);
}
