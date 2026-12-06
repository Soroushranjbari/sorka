// FormaDock — Unified Single-Mode Website Support Chat Widget.
// Loaded on shop/index.html, shop/checkout.html, and shop/account.html.
// One seamless chat: AI answers general questions instantly; if human help is
// needed (or already active for this visitor), the same chat connects directly
// to a support specialist without tabs or mode switching.
(function () {
  'use strict';
  if (window.__FD_SUPPORT_LOADED) return;
  window.__FD_SUPPORT_LOADED = true;

  var T = {
    en: {
      btn: 'Support',
      title: 'FormaDock Support',
      sub: 'Typically replies in seconds',
      welcome: 'Hi! How can we help you today?',
      chipsHome: [
        'Solo Coach vs. Gym & Club — which plan fits me?',
        'Is the 14-day Free Trial really free without a card?',
        'How much do I save on 3, 6, or 12-month plans?',
        'How do athletes join & use Camera Form Check?'
      ],
      chipsCheckout: [
        'How do I activate my code after payment?',
        'Can I switch between EUR € / USD $ or 3, 6 & 12 months?',
        'Is the 14-day Free Trial really free without a card?',
        'I need help with a payment or invoice'
      ],
      ph: 'Write a message...',
      send: 'Send',
      handoffBtn: 'Need personal help? Connect to a specialist',
      handoffTitle: 'Leave your email so our team can reply right here:',
      namePh: 'Your name',
      emailPh: 'Your email',
      connectBtn: 'Connect',
      cancelBtn: 'Cancel',
      connectedNote: 'Connected to a support specialist. Just keep chatting here — replies appear in this conversation.',
      badEmail: 'Please enter a valid email address.'
    },
    es: {
      btn: 'Soporte',
      title: 'Soporte FormaDock',
      sub: 'Respuestas en segundos',
      welcome: '¡Hola! ¿En qué podemos ayudarte hoy?',
      chipsHome: [
        '¿Solo Coach o Gimnasio — qué plan me conviene?',
        '¿La prueba de 14 días es gratis y sin tarjeta?',
        '¿Cuánto ahorro en planes de 3, 6 o 12 meses?',
        '¿Cómo se conectan mis atletas y funciona la cámara?'
      ],
      chipsCheckout: [
        '¿Cómo canjeo mi código después de pagar?',
        '¿Puedo cambiar entre EUR € / USD $ o 3, 6 y 12 meses?',
        '¿La prueba de 14 días es gratis y sin tarjeta?',
        'Necesito ayuda con un pago o factura'
      ],
      ph: 'Escribe un mensaje...',
      send: 'Enviar',
      handoffBtn: '¿Necesitas ayuda personal? Hablar con un especialista',
      handoffTitle: 'Deja tu correo para responderte aquí mismo:',
      namePh: 'Tu nombre',
      emailPh: 'Correo electrónico',
      connectBtn: 'Conectar',
      cancelBtn: 'Cancelar',
      connectedNote: 'Conectado con soporte humano. Sigue escribiendo aquí y verás las respuestas en este mismo chat.',
      badEmail: 'Ingresa un correo válido.'
    },
    de: {
      btn: 'Support',
      title: 'FormaDock Support',
      sub: 'Antwortet meist in Sekunden',
      welcome: 'Hallo! Wie können wir dir heute helfen?',
      chipsHome: [
        'Solo Coach vs. Studio & Club — welcher Tarif passt zu mir?',
        'Ist die 14-tägige Testphase wirklich ohne Kreditkarte kostenlos?',
        'Wie viel spare ich bei 3-, 6- oder 12-Monats-Plänen?',
        'Wie verbinden sich Athleten & wie funktioniert der Kamera-Check?'
      ],
      chipsCheckout: [
        'Wie löse ich meinen Code nach der Zahlung ein?',
        'Kann ich zwischen EUR € / USD $ oder 3, 6 & 12 Monaten wechseln?',
        'Ist die 14-tägige Testphase wirklich ohne Kreditkarte kostenlos?',
        'Ich brauche Hilfe bei einer Zahlung oder Rechnung'
      ],
      ph: 'Nachricht schreiben...',
      send: 'Senden',
      handoffBtn: 'Persönliche Hilfe benötigt? Mit Spezialist verbinden',
      handoffTitle: 'Hinterlasse deine E-Mail, damit unser Team hier antworten kann:',
      namePh: 'Dein Name',
      emailPh: 'Deine E-Mail',
      connectBtn: 'Verbinden',
      cancelBtn: 'Abbrechen',
      connectedNote: 'Mit einem Support-Spezialisten verbunden. Schreibe einfach hier weiter — Antworten erscheinen in diesem Chat.',
      badEmail: 'Bitte gib eine gültige E-Mail-Adresse ein.'
    },
    fr: {
      btn: 'Support',
      title: 'Support FormaDock',
      sub: 'Répond généralement en quelques secondes',
      welcome: 'Bonjour ! Comment pouvons-nous vous aider aujourd’hui ?',
      chipsHome: [
        'Solo Coach vs. Salle & Club — quel forfait me convient ?',
        'L’essai gratuit de 14 jours est-il sans carte bancaire ?',
        'Combien économise-t-on sur 3, 6 ou 12 mois ?',
        'Comment les athlètes se connectent & utilisent l’analyse caméra ?'
      ],
      chipsCheckout: [
        'Comment activer mon code après le paiement ?',
        'Puis-je passer entre EUR € / USD $ ou 3, 6 et 12 mois ?',
        'L’essai gratuit de 14 jours est-il sans carte bancaire ?',
        'J’ai besoin d’aide pour un paiement ou une facture'
      ],
      ph: 'Écrire un message...',
      send: 'Envoyer',
      handoffBtn: 'Besoin d’aide personnalisée ? Parler à un spécialiste',
      handoffTitle: 'Laissez votre e-mail pour que notre équipe vous réponde ici :',
      namePh: 'Votre nom',
      emailPh: 'Votre e-mail',
      connectBtn: 'Connecter',
      cancelBtn: 'Annuler',
      connectedNote: 'Connecté à un spécialiste support. Continuez à écrire ici — les réponses apparaîtront dans cette conversation.',
      badEmail: 'Veuillez saisir une adresse e-mail valide.'
    }
  };

  function getLang() {
    var l = (document.documentElement.lang || '').toLowerCase();
    return l === 'es' || l === 'de' || l === 'fr' ? l : 'en';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function authToken() {
    try { return localStorage.getItem('co-auth') || localStorage.getItem('coach-os-shop-token') || ''; } catch (e) { return ''; }
  }
  function readGuest() {
    try {
      var arr = JSON.parse(localStorage.getItem('fd-guest-tickets') || '[]') || [];
      return arr[0] || null;
    } catch (e) { return null; }
  }
  function saveGuest(code, token) {
    try {
      var arr = (JSON.parse(localStorage.getItem('fd-guest-tickets') || '[]') || []).filter(function (x) { return x.code !== code; });
      arr.unshift({ code: code, token: token });
      localStorage.setItem('fd-guest-tickets', JSON.stringify(arr.slice(0, 8)));
    } catch (e) {}
  }

  var style = document.createElement('style');
  style.textContent = [
    '.fds-fab{position:fixed;right:20px;bottom:20px;z-index:84;display:inline-flex;align-items:center;gap:8px;padding:11px 16px;border-radius:99px;background:#c6f14e;color:#090b0f;font:700 13px/1 system-ui,sans-serif;border:1px solid rgba(255,255,255,.25);box-shadow:0 12px 32px rgba(0,0,0,.45);cursor:pointer;transition:transform .15s}',
    '.fds-fab:hover{transform:translateY(-2px)}',
    '.fds-dot{width:8px;height:8px;border-radius:50%;background:#10b981;box-shadow:0 0 0 3px rgba(16,185,129,.25)}',
    '.fds-panel{position:fixed;right:20px;bottom:74px;z-index:86;width:min(380px,calc(100vw - 24px));max-height:min(540px,calc(100vh - 104px));background:#11151d;color:#eef2f7;border:1px solid rgba(255,255,255,.14);border-radius:18px;box-shadow:0 24px 60px rgba(0,0,0,.65);display:none;flex-direction:column;overflow:hidden;font-family:system-ui,-apple-system,sans-serif}',
    '.fds-panel.open{display:flex}',
    '.fds-hd{padding:14px 16px;background:#0c0f15;border-bottom:1px solid rgba(255,255,255,.08);display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.fds-hd b{font-size:14px;display:block}.fds-hd span{font-size:11px;color:#9aa5b5;display:block}',
    '.fds-body{padding:14px;overflow-y:auto;flex:1;display:flex;flex-direction:column;gap:9px}',
    '.fds-chips{display:flex;flex-direction:column;gap:6px}',
    '.fds-chip{text-align:left;padding:8px 10px;border-radius:10px;border:1px solid rgba(255,255,255,.1);background:#181e29;color:#d6deea;font-size:12px;cursor:pointer}',
    '.fds-chip:hover{border-color:rgba(198,241,78,.5);color:#fff}',
    '.fds-msg{max-width:88%;padding:9px 12px;border-radius:12px;font-size:12.5px;line-height:1.45;white-space:pre-wrap}',
    '.fds-msg.u{align-self:flex-end;background:#c6f14e;color:#090b0f;font-weight:600}',
    '.fds-msg.a{align-self:flex-start;background:#1b2230;border:1px solid rgba(255,255,255,.08)}',
    '.fds-msg.h{align-self:flex-start;background:rgba(96,165,250,.14);border:1px solid rgba(96,165,250,.32)}',
    '.fds-card{padding:11px;border-radius:12px;background:#161c27;border:1px solid rgba(198,241,78,.28);display:flex;flex-direction:column;gap:7px;font-size:12px}',
    '.fds-ft{padding:10px 12px;border-top:1px solid rgba(255,255,255,.08);background:#0c0f15;display:flex;gap:6px;align-items:center}',
    '.fds-inp{width:100%;padding:8px 10px;border-radius:9px;border:1px solid rgba(255,255,255,.14);background:#090b0f;color:#eef2f7;font:400 12.5px/1.4 system-ui,sans-serif;outline:none}',
    '.fds-inp:focus{border-color:#c6f14e}',
    '.fds-btn{padding:8px 13px;border-radius:9px;border:0;background:#c6f14e;color:#090b0f;font:700 12px/1.2 system-ui,sans-serif;cursor:pointer;white-space:nowrap}',
    '.fds-lnk{padding:5px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#eef2f7;font:600 11px/1.2 system-ui,sans-serif;text-decoration:none;cursor:pointer}',
    '@media(max-width:480px){.fds-fab{right:14px;bottom:14px;padding:10px 14px;font-size:12px}.fds-panel{right:12px;bottom:64px}}'
  ].join('');
  document.head.appendChild(style);

  var state = {
    open: false,
    waiting: false,
    chat: [],
    offerHuman: false,
    askContact: false,
    pendingText: '',
    contactErr: '',
    ticket: null,
    guestToken: ''
  };

  var fab = document.createElement('button');
  fab.type = 'button';
  fab.className = 'fds-fab';
  fab.setAttribute('aria-label', 'Support');
  fab.innerHTML = '<span class="fds-dot"></span><span id="fds-fab-lbl">Support</span>';

  var panel = document.createElement('div');
  panel.className = 'fds-panel';
  panel.setAttribute('data-no-translate', 'true');

  document.body.appendChild(fab);
  document.body.appendChild(panel);

  function syncActiveTicket() {
    var tok = authToken();
    if (tok) {
      fetch('/api/support/my-tickets', { headers: { authorization: 'Bearer ' + tok } })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && d.ok && d.tickets && d.tickets.length) {
            var openTk = d.tickets.find(function (t) { return t.status !== 'closed'; }) || d.tickets[0];
            if (openTk) { state.ticket = openTk; render(); }
          }
        })
        .catch(function () {});
      return;
    }
    var g = readGuest();
    if (!g || !g.code || !g.token) return;
    fetch('/api/support/my-tickets?code=' + encodeURIComponent(g.code) + '&token=' + encodeURIComponent(g.token))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.ok && d.tickets && d.tickets[0]) {
          state.ticket = d.tickets[0];
          state.guestToken = g.token;
          render();
        }
      })
      .catch(function () {});
  }

  function createHumanTicket(name, email, message) {
    var L = T[getLang()] || T.en;
    var headers = { 'content-type': 'application/json' };
    var tok = authToken();
    if (tok) headers.authorization = 'Bearer ' + tok;
    var lastUser = state.chat.filter(function (m) { return m.role === 'user'; }).slice(-1)[0];
    var cleanMsg = String(message || '').trim() || (lastUser && lastUser.content) || 'Support request from website';
    var cleanSubj = cleanMsg.slice(0, 72);
    fetch('/api/support/ticket', {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({
        name: name,
        email: email,
        subject: cleanSubj.length >= 3 ? cleanSubj : 'Website Support Chat',
        message: cleanMsg,
        lang: getLang(),
        origin: 'shop',
        pageUrl: location.pathname,
        aiHistory: state.chat.slice(-12)
      })
    })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || !d.ok) {
          state.contactErr = (d && d.error === 'bad-email') ? L.badEmail : ((d && d.error) || L.badEmail);
          render();
          return;
        }
        if (d.trackingToken) {
          saveGuest(d.ticket.code, d.trackingToken);
          state.guestToken = d.trackingToken;
        }
        state.ticket = d.ticket;
        state.askContact = false;
        state.offerHuman = false;
        state.contactErr = '';
        state.pendingText = '';
        render();
      })
      .catch(function () {
        state.contactErr = 'Network error';
        render();
      });
  }

  function sendMessage(q, att) {
    var text = String(q || '').trim();
    if ((!text && !att) || state.waiting) return;

    // If already connected to a human ticket, continue seamlessly in that thread
    if (state.ticket) {
      state.waiting = true;
      render();
      var headers = { 'content-type': 'application/json' };
      var tok = authToken();
      if (tok) headers.authorization = 'Bearer ' + tok;
      fetch('/api/support/reply', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({
          id: state.ticket.id,
          code: state.ticket.code,
          token: state.guestToken,
          message: text,
          attachment: att || undefined
        })
      })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          state.waiting = false;
          if (d && d.ok && d.ticket) state.ticket = d.ticket;
          render();
        })
        .catch(function () {
          state.waiting = false;
          render();
        });
      return;
    }

    // Otherwise answer seamlessly with Grounded AI + KB
    state.chat.push({ role: 'user', content: text });
    state.waiting = true;
    render();
    var h = { 'content-type': 'application/json' };
    var t = authToken();
    if (t) h.authorization = 'Bearer ' + t;
    fetch('/api/support/ask', {
      method: 'POST',
      headers: h,
      body: JSON.stringify({ question: text, lang: getLang(), history: state.chat.slice(-6) })
    })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        state.waiting = false;
        if (d && d.ok && d.answer) {
          state.chat.push({ role: 'assistant', content: d.answer });
          if (d.escalateRecommended) state.offerHuman = true;
        } else {
          state.offerHuman = true;
          state.askContact = true;
          state.pendingText = text;
        }
        render();
      })
      .catch(function () {
        state.waiting = false;
        state.offerHuman = true;
        state.askContact = true;
        state.pendingText = text;
        render();
      });
  }

  function render() {
    var l = getLang();
    var L = T[l] || T.en;
    var fabLbl = document.getElementById('fds-fab-lbl');
    if (fabLbl) fabLbl.textContent = L.btn;
    panel.classList.toggle('open', state.open);
    if (!state.open) return;

    var isCheckout = /checkout|account/i.test(location.pathname || '');
    var chips = isCheckout ? (L.chipsCheckout || L.chipsHome) : L.chipsHome;
    var msgsHtml = '<div class="fds-msg a">' + esc(L.welcome) + '</div>';
    if (!state.chat.length && !state.ticket) {
      msgsHtml += '<div class="fds-chips">' + chips.map(function (c) {
        return '<button type="button" class="fds-chip" data-fds-ask="' + esc(c) + '">' + esc(c) + '</button>';
      }).join('') + '</div>';
    }

    msgsHtml += state.chat.map(function (m) {
      return '<div class="fds-msg ' + (m.role === 'user' ? 'u' : 'a') + '">' + esc(m.content) + '</div>';
    }).join('');

    if (state.ticket) {
      msgsHtml += '<div class="fds-msg a" style="font-size:11.5px;color:#c6f14e">' + esc(L.connectedNote) + ' (' + esc(state.ticket.code) + ')</div>';
      msgsHtml += (state.ticket.messages || []).map(function (m) {
        var cls = m.authorType === 'customer' ? 'u' : 'h';
        var who = m.authorType === 'customer' ? '' : '<div style="font-size:10.5px;opacity:.75;margin-bottom:2px;font-weight:700">' + esc(m.authorName) + '</div>';
        var img = (m.attachment && m.attachment.dataUrl) ? '<img src="' + esc(m.attachment.dataUrl) + '" style="max-width:190px;max-height:140px;border-radius:8px;margin-top:5px;display:block;border:1px solid rgba(255,255,255,.15)" alt="screenshot">' : '';
        return '<div class="fds-msg ' + cls + '">' + who + esc(m.body) + img + '</div>';
      }).join('');
    } else if (state.askContact) {
      var preEmail = '';
      if (authToken()) { try { preEmail = localStorage.getItem('coach-os-email') || ''; } catch (e) {} }
      msgsHtml +=
        '<div class="fds-card">' +
        '<div>' + esc(L.handoffTitle) + '</div>' +
        '<input class="fds-inp" id="fds-c-name" placeholder="' + esc(L.namePh) + '">' +
        '<input class="fds-inp" id="fds-c-email" type="email" value="' + esc(preEmail) + '" placeholder="' + esc(L.emailPh) + '">' +
        (state.contactErr ? '<div style="color:#f87171">' + esc(state.contactErr) + '</div>' : '') +
        '<div style="display:flex;gap:6px"><button type="button" class="fds-btn" id="fds-c-go">' + esc(L.connectBtn) + '</button><button type="button" class="fds-lnk" id="fds-c-cancel">' + esc(L.cancelBtn) + '</button></div>' +
        '</div>';
    } else if (state.chat.length || state.offerHuman) {
      msgsHtml += '<button type="button" class="fds-lnk" style="align-self:flex-start" id="fds-handoff">' + esc(L.handoffBtn) + '</button>';
    }

    if (state.waiting) msgsHtml += '<div class="fds-msg a">…</div>';

    panel.innerHTML =
      '<div class="fds-hd"><div><b>' + esc(L.title) + '</b><span>' + esc(L.sub) + '</span></div>' +
      '<button type="button" class="fds-lnk" id="fds-close">✕</button></div>' +
      '<div class="fds-body" id="fds-body">' + msgsHtml + '</div>' +
      '<div class="fds-ft">' +
      (state.ticket ? '<input type="file" id="fds-file" accept="image/*" style="display:none"><button type="button" class="fds-lnk" id="fds-att" title="Attach screenshot" style="padding:6px">📎</button>' : '') +
      '<input class="fds-inp" id="fds-inp" placeholder="' + esc(L.ph) + '"><button type="button" class="fds-btn" id="fds-send">' + esc(L.send) + '</button></div>';

    var b = document.getElementById('fds-body');
    if (b) b.scrollTop = b.scrollHeight;
  }

  fab.addEventListener('click', function () {
    state.open = !state.open;
    if (state.open) syncActiveTicket();
    render();
  });

  panel.addEventListener('click', function (e) {
    var t = e.target;
    if (t.id === 'fds-close') { state.open = false; render(); return; }
    var ask = t.getAttribute('data-fds-ask');
    if (ask) { sendMessage(ask); return; }
    if (t.id === 'fds-send') {
      var inp = document.getElementById('fds-inp');
      sendMessage(inp && inp.value);
      return;
    }
    if (t.id === 'fds-handoff') {
      state.askContact = true;
      state.contactErr = '';
      render();
      return;
    }
    if (t.id === 'fds-c-cancel') {
      state.askContact = false;
      state.contactErr = '';
      render();
      return;
    }
    if (t.id === 'fds-att') {
      var fi = document.getElementById('fds-file');
      if (fi) fi.click();
      return;
    }
    if (t.id === 'fds-c-go') {
      var name = (document.getElementById('fds-c-name') || {}).value || '';
      var email = (document.getElementById('fds-c-email') || {}).value || '';
      createHumanTicket(name, email, state.pendingText);
    }
  });

  panel.addEventListener('change', function (e) {
    if (!e.target || e.target.id !== 'fds-file') return;
    var f = e.target.files && e.target.files[0];
    if (!f || !f.type || f.type.indexOf('image/') !== 0) return;
    var r = new FileReader();
    r.onload = function () {
      var img = new Image();
      img.onload = function () {
        var maxD = 900, w = img.width, h = img.height;
        if (w > maxD || h > maxD) {
          if (w >= h) { h = Math.round(h * maxD / w); w = maxD; }
          else { w = Math.round(w * maxD / h); h = maxD; }
        }
        var cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        var dataUrl = cv.toDataURL('image/jpeg', 0.75);
        sendMessage((document.getElementById('fds-inp') || {}).value || '', { name: f.name || 'screenshot.jpg', dataUrl: dataUrl });
      };
      img.src = r.result;
    };
    r.readAsDataURL(f);
  });

  panel.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target && e.target.id === 'fds-inp') {
      sendMessage(e.target.value);
    }
  });

  render();
})();
