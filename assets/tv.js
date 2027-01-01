/* Jogos na TV — motor leve compartilhado: voz pt-BR, sons sintetizados,
   navegação por setas + OK e o funcionamento de cada jogo.
   Sem bibliotecas e sem arquivos de áudio: tudo é gerado no navegador. */
(function () {
  "use strict";
  var params = new URLSearchParams(location.search);
  var vozLigada = params.get("voz") !== "0";
  var somLigado = params.get("som") !== "0";
  var interagiu = false;
  var falaPendente = null;
  var suprimirFalaFoco = false;
  var timers = [];

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function depois(fn, ms) { var id = setTimeout(fn, ms); timers.push(id); return id; }
  function limparTimers() { timers.forEach(clearTimeout); timers = []; }
  function embaralhar(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ---------------- voz (speechSynthesis pt-BR) ----------------
     Nem toda TV tem voz em português: na LG testada, os sons tocam,
     mas o speechSynthesis não fala nada. Por isso, quando há um
     celular conectado como controle e a TV NÃO tem voz pt
     (getVoices() sem nenhuma voz pt), a fala vai para o celular,
     que fala com a voz dele (mensagem {tipo:"fala"} no PeerJS).
     Se a TV tem voz pt, ela fala sozinha e nada vai para o celular,
     para não duplicar. Sem celular e sem voz pt, a TV tenta falar
     com a voz padrão mesmo, como antes. */
  var vozPt = null;
  var timerMusicaFalaCelular = null;
  function escolherVoz() {
    try {
      var vs = window.speechSynthesis.getVoices() || [];
      vozPt = vs.filter(function (v) { return /^pt[-_]BR/i.test(v.lang); })[0] ||
              vs.filter(function (v) { return /^pt/i.test(v.lang); })[0] || null;
    } catch (e) { vozPt = null; }
  }
  if ("speechSynthesis" in window) {
    escolherVoz();
    if (window.speechSynthesis.onvoiceschanged !== undefined)
      window.speechSynthesis.onvoiceschanged = escolherVoz;
  }
  function tvTemVozPt() {
    if (!vozPt) escolherVoz(); /* as vozes podem carregar depois da página */
    return !!vozPt;
  }
  function falar(texto) {
    if (!vozLigada || !texto) return; /* voz desligada: nem na TV, nem no celular */
    if (!interagiu) { falaPendente = texto; return; }
    if (!tvTemVozPt() && enviarFalaParaCelular(texto)) {
      /* o celular virou a voz do jogo: abaixa a musiquinha da TV
         por um tempo estimado da fala, para dar para ouvir */
      abaixarMusica(true);
      if (timerMusicaFalaCelular) clearTimeout(timerMusicaFalaCelular);
      timerMusicaFalaCelular = setTimeout(function () {
        timerMusicaFalaCelular = null;
        abaixarMusica(false);
      }, Math.min(9000, 900 + String(texto).length * 75));
      return;
    }
    if (!("speechSynthesis" in window)) return; /* TV sem voz: segue só com texto */
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(String(texto));
      u.lang = "pt-BR"; u.rate = 0.96; u.pitch = 1.12;
      if (vozPt) u.voice = vozPt;
      u.onstart = function () { abaixarMusica(true); };
      u.onend = u.onerror = function () { abaixarMusica(false); };
      window.speechSynthesis.speak(u);
    } catch (e) { /* sem voz, sem travar */ }
  }
  function pararFala() {
    falaPendente = null;
    if (timerMusicaFalaCelular) {
      clearTimeout(timerMusicaFalaCelular);
      timerMusicaFalaCelular = null;
      abaixarMusica(false);
    }
    enviarPararFalaParaCelular();
    try { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); } catch (e) {}
  }

  /* ---------------- sons e musiquinha (Web Audio) ---------------- */
  var AC = null, master = null, musicaGain = null;
  function audio() {
    if (!somLigado) return null;
    try {
      if (!AC) {
        var Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        AC = new Ctx();
        master = AC.createGain(); master.gain.value = 0.9; master.connect(AC.destination);
        musicaGain = AC.createGain(); musicaGain.gain.value = 0.5; musicaGain.connect(master);
      }
      if (AC.state === "suspended") AC.resume();
      return AC;
    } catch (e) { return null; }
  }
  function tom(freq, dur, tipo, vol, atraso, destino, deslizaPara) {
    var ac = audio(); if (!ac) return;
    var t = ac.currentTime + (atraso || 0);
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = tipo || "sine"; o.frequency.setValueAtTime(freq, t);
    if (deslizaPara) o.frequency.exponentialRampToValueAtTime(Math.max(30, deslizaPara), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.18, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(destino || master);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function ruido(dur, vol, atraso, filtroFreq) {
    var ac = audio(); if (!ac) return;
    var t = ac.currentTime + (atraso || 0);
    var len = Math.max(1, Math.floor(ac.sampleRate * dur));
    var buf = ac.createBuffer(1, len, ac.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = ac.createBufferSource(); src.buffer = buf;
    var f = ac.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = filtroFreq || 1600; f.Q.value = 0.8;
    var g = ac.createGain(); g.gain.value = vol || 0.25;
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t);
  }
  var SFX = {
    mover: function () { tom(660, 0.09, "sine", 0.10); },
    confirmar: function () { [523, 659, 784].forEach(function (f, i) { tom(f, 0.22, "triangle", 0.20, i * 0.09); }); },
    voltar: function () { tom(520, 0.14, "triangle", 0.14, 0, null, 340); },
    fanfarra: function () {
      [523, 523, 523, 659, 784, 1047].forEach(function (f, i) {
        tom(f, i === 5 ? 0.55 : 0.20, "triangle", 0.22, i * 0.13);
      });
      ruido(0.4, 0.05, 0.65, 5200);
    },
    errou: function () { tom(330, 0.28, "triangle", 0.16, 0, null, 247); },
    bip: function () { tom(880, 0.14, "sine", 0.20); },
    bipFinal: function () { tom(1320, 0.42, "sine", 0.24); },
    palma: function (atraso) { ruido(0.09, 0.34, atraso || 0, 1900); ruido(0.07, 0.22, (atraso || 0) + 0.03, 2600); },
    tambor: function (atraso) { tom(150, 0.30, "sine", 0.42, atraso || 0, null, 62); ruido(0.06, 0.12, atraso || 0, 700); },
    pop: function () { tom(420, 0.13, "sine", 0.22, 0, null, 900); }
  };
  /* musiquinha alegre original, em loop, bem baixinha */
  var MELODIA = [523, 659, 784, 659, 880, 784, 659, 587, 523, 659, 784, 1047, 880, 784, 659, 0,
                 587, 659, 698, 659, 587, 523, 587, 440, 523, 587, 659, 587, 523, 0, 392, 0];
  var BAIXO = [131, 0, 196, 0, 175, 0, 196, 0, 131, 0, 196, 0, 175, 0, 196, 0,
               147, 0, 196, 0, 131, 0, 165, 0, 175, 0, 196, 0, 131, 0, 131, 0];
  var musica = { timer: null, passo: 0, modo: null };
  function tocarMusica(modo) {
    if (!somLigado || !interagiu) { musica.modo = modo; return; }
    if (musica.modo === modo && musica.timer) return;
    pararMusica(); musica.modo = modo;
    var intervalo = modo === "danca" ? 205 : 265;
    var volMel = modo === "danca" ? 0.16 : 0.075;
    musica.timer = setInterval(function () {
      if (!somLigado) return;
      var i = musica.passo % MELODIA.length;
      if (MELODIA[i]) tom(MELODIA[i], 0.24, "triangle", volMel, 0, musicaGain);
      if (BAIXO[i]) tom(BAIXO[i], 0.30, "sine", volMel * 0.9, 0, musicaGain);
      if (modo === "danca" && i % 2 === 0) ruido(0.05, 0.05, 0, 6000);
      musica.passo++;
    }, intervalo);
  }
  function pararMusica() {
    if (musica.timer) clearInterval(musica.timer);
    musica.timer = null; musica.modo = null;
  }
  function abaixarMusica(sim) {
    if (musicaGain && AC) {
      try { musicaGain.gain.setTargetAtTime(sim ? 0.16 : 0.5, AC.currentTime, 0.08); } catch (e) {}
    }
  }

  /* ---------------- botões voz / som ---------------- */
  function atualizarToggles() {
    $$("[data-toggle]").forEach(function (b) {
      var tipo = b.getAttribute("data-toggle");
      var ligado = tipo === "voz" ? vozLigada : somLigado;
      b.setAttribute("aria-pressed", ligado ? "true" : "false");
      var curto = window.innerWidth < 560;
      var estado = tipo === "voz" ? (ligado ? "ligada" : "desligada") : (ligado ? "ligado" : "desligado");
      b.innerHTML = curto
        ? (tipo === "voz" ? "🗣️ Voz " : "🎵 Som ") + (ligado ? "✓" : "✕")
        : (tipo === "voz" ? "🗣️ Voz: " : "🎵 Som: ") + estado;
      b.setAttribute("data-fala", (tipo === "voz" ? "Voz " : "Som ") + estado);
    });
    /* leva a escolha para os outros arquivos HTML pelo endereço */
    $$("a[data-leva-config]").forEach(function (a) {
      var base = a.getAttribute("data-leva-config");
      a.href = base + "?voz=" + (vozLigada ? 1 : 0) + "&som=" + (somLigado ? 1 : 0);
    });
  }
  $$("[data-toggle]").forEach(function (b) {
    b.addEventListener("click", function () {
      var tipo = b.getAttribute("data-toggle");
      if (tipo === "voz") { vozLigada = !vozLigada; if (!vozLigada) pararFala(); }
      else {
        somLigado = !somLigado;
        if (!somLigado) pararMusica();
        else if (document.body.getAttribute("data-pagina") === "menu") tocarMusica("menu");
      }
      atualizarToggles();
      if (vozLigada) falar(tipo === "voz" ? "Voz ligada!" : "Som " + (somLigado ? "ligado" : "desligado"));
      if (somLigado) SFX.confirmar();
    });
  });

  /* ---------------- navegação por setas (controle remoto) ---------------- */
  function focaveis() {
    return $$("a[href],button:not([disabled])").filter(function (el) {
      var r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
    });
  }
  function focar(el, silencioso) {
    if (!el) return;
    suprimirFalaFoco = !!silencioso;
    el.focus({ preventScroll: true });
    suprimirFalaFoco = false;
  }
  document.addEventListener("focusin", function (e) {
    var el = e.target;
    if (el && el.getAttribute && el.getAttribute("data-fala") && !suprimirFalaFoco && interagiu) {
      falar(el.getAttribute("data-fala"));
    }
  });
  function moverFoco(dir) {
    var atual = document.activeElement;
    var lista = focaveis();
    if (!lista.length) return false;
    if (!atual || lista.indexOf(atual) === -1) { focar(lista[0]); return true; }
    var r = atual.getBoundingClientRect();
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var melhor = null, melhorNota = Infinity;
    lista.forEach(function (el) {
      if (el === atual) return;
      var q = el.getBoundingClientRect();
      var qx = q.left + q.width / 2, qy = q.top + q.height / 2;
      var dx = qx - cx, dy = qy - cy, primaria, secundaria;
      if (dir === "right") { if (dx < 12) return; primaria = dx; secundaria = Math.abs(dy); }
      else if (dir === "left") { if (dx > -12) return; primaria = -dx; secundaria = Math.abs(dy); }
      else if (dir === "down") { if (dy < 12) return; primaria = dy; secundaria = Math.abs(dx); }
      else { if (dy > -12) return; primaria = -dy; secundaria = Math.abs(dx); }
      var nota = primaria + secundaria * 2.6;
      if (nota < melhorNota) { melhorNota = nota; melhor = el; }
    });
    if (melhor) { SFX.mover(); focar(melhor); return true; }
    return false;
  }
  function voltar() {
    var menu = $("[data-voltar-menu]");
    if (menu) { SFX.voltar(); pararFala(); location.href = menu.href; return true; }
    return false;
  }
  document.addEventListener("keydown", function (e) {
    var primeira = !interagiu;
    interagiu = true; audio();
    var k = e.key;
    var dir = { ArrowRight: "right", ArrowLeft: "left", ArrowDown: "down", ArrowUp: "up" }[k];
    if (dir) {
      e.preventDefault();
      falaPendente = null; /* o nome do jogo focado é falado no lugar da saudação */
      if (window.__menuAresta && window.__menuAresta(dir)) return;
      var moveu = moverFoco(dir);
      if (!moveu && window.__menuPagina) window.__menuPagina(dir);
      return;
    }
    if (k === "Escape" || k === "BrowserBack" || k === "GoBack" || e.keyCode === 461 || e.keyCode === 10009) {
      e.preventDefault(); voltar(); return;
    }
    if ((k === "Enter" || k === " ") && primeira && falaPendente &&
        document.body.getAttribute("data-pagina") !== "jogo") {
      var f2 = falaPendente; falaPendente = null; falar(f2);
    }
  });
  document.addEventListener("pointerdown", function () { interagiu = true; audio(); }, true);

  /* ================================================================
     CONTROLE PELO CELULAR (PeerJS, sem servidor próprio)
     A TV vira uma "sala" com código de 4 caracteres; o celular abre
     controle.html, conecta nesse código e manda setas/OK/Voltar e
     movimentos de mouse. No caminho de volta, se a TV não tiver voz
     em português, ela manda as falas do jogo para o celular falar.
     O código fica no sessionStorage, então a
     conexão se refaz sozinha ao trocar de página (menu <-> jogo).
     Sem internet ou sem o PeerJS, nada trava: segue só no controle
     remoto da TV.
     ================================================================ */
  var codigoSala = null;
  try { codigoSala = sessionStorage.getItem("jogosnatv-sala") || null; } catch (e) {}
  var peerTV = null, conexoesCelular = [], celularConectado = false;
  var carregandoPeer = false, filaPeer = [], timerRetryPeer = null;
  var peerIncompativel = false;
  var cursorEl = null, indicadorEl = null, timerCursor = null;
  var cursorX = window.innerWidth / 2, cursorY = window.innerHeight / 2;

  function gerarCodigoSala() {
    var letras = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", codigo = "";
    for (var i = 0; i < 4; i++)
      codigo += letras.charAt(Math.floor(Math.random() * letras.length));
    return codigo;
  }
  function avisarPagina(nome) {
    try { document.dispatchEvent(new CustomEvent(nome)); } catch (e) {}
  }
  function carregarPeerJS(pronto) {
    if (window.Peer) { pronto(true); return; }
    filaPeer.push(pronto);
    if (carregandoPeer) return;
    carregandoPeer = true;
    var script = document.createElement("script");
    script.src = "https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js";
    script.async = true;
    script.onload = function () {
      carregandoPeer = false;
      var fila = filaPeer; filaPeer = [];
      fila.forEach(function (fn) { fn(!!window.Peer); });
    };
    script.onerror = function () {
      carregandoPeer = false;
      if (script.parentNode) script.parentNode.removeChild(script);
      var fila = filaPeer; filaPeer = [];
      fila.forEach(function (fn) { fn(false); });
    };
    document.head.appendChild(script);
  }
  function agendarRetryPeer(ms) {
    if (timerRetryPeer || peerIncompativel) return;
    timerRetryPeer = setTimeout(function () {
      timerRetryPeer = null;
      if (codigoSala) iniciarControleCelular(codigoSala);
    }, ms);
  }
  function destruirPeerTV() {
    if (peerTV) { try { peerTV.destroy(); } catch (e) {} }
    peerTV = null;
    conexoesCelular = [];
    if (celularConectado) {
      celularConectado = false;
      mostrarIndicadorCelular(false);
      avisarPagina("celular-desconectado");
    }
  }
  function iniciarControleCelular(codigo) {
    if (codigo) codigoSala = String(codigo).toUpperCase();
    if (!codigoSala) codigoSala = gerarCodigoSala();
    try { sessionStorage.setItem("jogosnatv-sala", codigoSala); } catch (e) {}
    if (peerTV || peerIncompativel) return codigoSala;
    carregarPeerJS(function (ok) {
      if (!ok) { avisarPagina("celular-erro"); agendarRetryPeer(12000); return; }
      criarPeerTV();
    });
    return codigoSala;
  }
  function criarPeerTV() {
    if (peerTV || !window.Peer) return;
    try {
      peerTV = new window.Peer("jogosnatv-" + codigoSala, { debug: 0 });
    } catch (e) {
      peerTV = null;
      avisarPagina("celular-erro");
      agendarRetryPeer(8000);
      return;
    }
    peerTV.on("connection", function (conn) {
      conexoesCelular.push(conn);
      conn.on("open", function () { aoConectarCelular(); });
      conn.on("data", function (msg) { tratarMensagemCelular(msg, conn); });
      conn.on("close", function () { aoDesconectarCelular(conn); });
      conn.on("error", function () { aoDesconectarCelular(conn); });
    });
    peerTV.on("disconnected", function () {
      try { peerTV.reconnect(); }
      catch (e) { destruirPeerTV(); agendarRetryPeer(4000); }
    });
    peerTV.on("error", function (err) {
      var tipo = err && err.type;
      if (tipo === "browser-incompatible") {
        peerIncompativel = true;
        destruirPeerTV();
        avisarPagina("celular-erro");
      } else if (tipo === "unavailable-id") {
        /* a página anterior ainda está soltando o código: tenta de novo já já */
        destruirPeerTV();
        agendarRetryPeer(1500);
      } else {
        destruirPeerTV();
        avisarPagina("celular-erro");
        agendarRetryPeer(6000);
      }
    });
  }
  function aoConectarCelular() {
    var primeiraVez = !celularConectado;
    celularConectado = true;
    mostrarIndicadorCelular(true);
    avisarPagina("celular-conectado");
    var anunciado = false;
    try { anunciado = sessionStorage.getItem("jogosnatv-celular-anunciado") === "1"; } catch (e) {}
    if (primeiraVez && !anunciado) {
      try { sessionStorage.setItem("jogosnatv-celular-anunciado", "1"); } catch (e) {}
      interagiu = true; audio();
      SFX.confirmar();
      falar("Celular conectado!");
    }
  }
  function aoDesconectarCelular(conn) {
    conexoesCelular = conexoesCelular.filter(function (c) { return c !== conn; });
    var algumaAberta = conexoesCelular.some(function (c) { return c.open; });
    if (!algumaAberta && celularConectado) {
      celularConectado = false;
      mostrarIndicadorCelular(false);
      avisarPagina("celular-desconectado");
    }
  }
  function mostrarIndicadorCelular(mostrar) {
    if (!indicadorEl) {
      indicadorEl = document.createElement("div");
      indicadorEl.id = "celular-indicador";
      indicadorEl.textContent = "📱 Celular conectado";
      indicadorEl.setAttribute("aria-hidden", "true");
      document.body.appendChild(indicadorEl);
    }
    indicadorEl.classList.toggle("on", !!mostrar);
  }
  function enviarTeclaCelular(tecla) {
    interagiu = true; audio();
    if (tecla === "Enter" || tecla === " ") {
      var el = document.activeElement;
      if (el && el !== document.body &&
          (el.tagName === "BUTTON" || el.tagName === "A")) {
        el.click();
        return;
      }
    }
    var alvo = document.activeElement && document.activeElement !== document.body
      ? document.activeElement : document.body;
    alvo.dispatchEvent(new KeyboardEvent("keydown", {
      key: tecla, bubbles: true, cancelable: true
    }));
  }
  function garantirCursor() {
    if (!cursorEl) {
      cursorEl = document.createElement("div");
      cursorEl.id = "cursor-celular";
      cursorEl.setAttribute("aria-hidden", "true");
      document.body.appendChild(cursorEl);
    }
    cursorX = Math.max(0, Math.min(window.innerWidth - 1, cursorX));
    cursorY = Math.max(0, Math.min(window.innerHeight - 1, cursorY));
    cursorEl.style.left = cursorX + "px";
    cursorEl.style.top = cursorY + "px";
    cursorEl.classList.add("on");
    if (timerCursor) clearTimeout(timerCursor);
    timerCursor = setTimeout(function () {
      if (cursorEl) cursorEl.classList.remove("on");
    }, 5000);
    return cursorEl;
  }
  function moverCursorCelular(dx, dy) {
    interagiu = true;
    var escala = Math.max(1.6, window.innerWidth / 640);
    cursorX += (Number(dx) || 0) * escala;
    cursorY += (Number(dy) || 0) * escala;
    garantirCursor();
  }
  function clicarCursorCelular() {
    interagiu = true; audio();
    var cursor = garantirCursor();
    cursor.classList.remove("clicou");
    void cursor.offsetWidth; /* reinicia a animação do clique */
    cursor.classList.add("clicou");
    var el = document.elementFromPoint(cursorX, cursorY);
    if (!el) return;
    var clicavel = el.closest ? el.closest("a[href],button:not([disabled])") : null;
    if (clicavel) {
      focar(clicavel, true);
      clicavel.click();
    } else {
      el.dispatchEvent(new MouseEvent("click", {
        bubbles: true, cancelable: true, clientX: cursorX, clientY: cursorY
      }));
    }
  }
  /* voz pelo celular: quando a TV não tem voz pt, falar() manda o
     texto para cá e o controle.html fala com a voz do celular.
     Devolve true só se algum celular conectado recebeu. */
  function enviarFalaParaCelular(texto) {
    if (!celularConectado || !conexoesCelular.length) return false;
    var enviou = false;
    conexoesCelular.forEach(function (conn) {
      if (conn && conn.open) {
        try { conn.send({ tipo: "fala", texto: String(texto) }); enviou = true; }
        catch (e) {}
      }
    });
    return enviou;
  }
  function enviarPararFalaParaCelular() {
    if (!conexoesCelular.length) return;
    conexoesCelular.forEach(function (conn) {
      if (conn && conn.open) {
        try { conn.send({ tipo: "parar-fala" }); } catch (e) {}
      }
    });
  }
  function tratarMensagemCelular(msg, conn) {
    if (!msg || typeof msg !== "object") return;
    if (msg.tipo === "tecla") {
      var permitidas = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Escape"];
      if (permitidas.indexOf(msg.tecla) !== -1) enviarTeclaCelular(msg.tecla);
    } else if (msg.tipo === "mouse") {
      moverCursorCelular(msg.dx, msg.dy);
    } else if (msg.tipo === "clique") {
      clicarCursorCelular();
    } else if (msg.tipo === "menu") {
      if (!voltar() && document.body.getAttribute("data-pagina") === "jogo")
        location.href = "../";
    } else if (msg.tipo === "toggle" && (msg.qual === "voz" || msg.qual === "som")) {
      var botao = $("[data-toggle='" + msg.qual + "']");
      if (botao) botao.click();
    } else if (msg.tipo === "ping") {
      try { conn.send({ tipo: "pong" }); } catch (e) {}
    }
  }
  window.ControleCelular = {
    iniciar: iniciarControleCelular,
    codigo: function () { return codigoSala; },
    conectado: function () { return celularConectado; },
    falar: falar
  };
  /* ao trocar de página, solta o código para a próxima página pegar de volta */
  window.addEventListener("pagehide", function () {
    if (timerRetryPeer) { clearTimeout(timerRetryPeer); timerRetryPeer = null; }
    destruirPeerTV();
  });
  window.addEventListener("pageshow", function () {
    if (codigoSala && !peerTV) iniciarControleCelular(codigoSala);
  });
  /* já tinha código nesta aba: reconecta sozinho, sem mostrar nada */
  if (codigoSala) iniciarControleCelular(codigoSala);

  /* ---------------- mascote animado (SVG) ----------------
     O boneco tem braços articulados (ombro + cotovelo), pernas com
     joelho e cabeça que inclina, para DEMONSTRAR cada comando:
     cada item do jogo pode trazer "pose" e o mascote faz aquela
     posição (mão no joelho, cotovelo no nariz, pose de sapo...).
     Ângulos das poses: direção do membro em graus, com 0 = para a
     direita, 90 = para baixo, -90 = para cima, 180 = para a esquerda.
     be/bd = [braço, antebraço], pe/pd = [coxa, canela],
     cima = [inclinar, achatar, descer] do tronco a partir do quadril. */
  var POSES = {
    /* --- desafio do corpo --- */
    "mao-joelho-contrario": { cima: [-18, .78, 14], bd: [118, 128], be: [-150, -130], pe: [-50, 70] },
    "cotovelo-nariz": { bd: [-124, -35], be: [160, 170], cabeca: 6 },
    "mao-orelha-girando": { be: [-105, -78], bd: [20, 10], cabeca: -6, mov: "girar" },
    "mao-orelha": { bd: [-78, -108], be: [150, 140], cabeca: 8, prop: "notas" },
    "maos-costas-pulando": { be: [112, 88], bd: [68, 92], mov: "pular" },
    "dedo-queixo-lingua": { bd: [150, -112], be: [150, 140], cabeca: -5, boca: "lingua" },
    "mao-pe-contrario": { cima: [24, .7, 20], be: [55, 65], bd: [-60, -75], pd: [50, -65] },
    "bracos-cruzados-um-pe": { be: [35, 22], bd: [145, 158], pd: [-38, 55], mov: "balancar" },
    "mao-testa-ceu": { bd: [-108, -145], be: [165, 175], cabeca: -12, olhos: "cima" },
    "aviao-agachado": { be: [176, 182], bd: [4, -2], cima: [0, .86, 16], pe: [-18, 30], pd: [18, -30], mov: "balancar" },
    "ombro-amigo": { amigo: 1, bd: [12, 2], be: [80, 95], cima: [4, .95, 4] },
    "sentado-pes": { cima: [0, .85, 26], be: [78, 92], bd: [102, 88], pe: [-58, 62], pd: [58, -62] },
    "deitado-pedalando": { corpo: "translate(100 148) rotate(-76) scale(.8) translate(-100 -148)", be: [150, 160], bd: [30, 20], mov: "pedalar" },
    "ponta-pes-ceu": { be: [-118, -102], bd: [-62, -78], corpo: "translate(100 214) scale(1 1.05) translate(-100 -222)", mov: "flutuar" },
    "mao-coracao": { be: [12, 28], bd: [55, 70], cabeca: 5, prop: "coracao" },
    "costas": { amigo: 1, corpo: "rotate(-7 100 200)", be: [170, 178], bd: [10, 2] },
    "ponte": { corpo: "translate(100 214) scale(1 .76) translate(-100 -214)", be: [-155, -92], bd: [-25, -88], cabeca: 14, mov: "tremer" },
    /* --- imite o animal --- */
    "sapo": { cima: [0, .8, 20], be: [95, 80], bd: [85, 100], pe: [-45, 70], pd: [45, -70], mov: "pular" },
    "elefante": { bd: [-30, 55], be: [120, 115], cabeca: 4, mov: "balancar" },
    "cachorro": { cima: [10, .88, 14], be: [95, 90], bd: [85, 90], cabeca: 10, boca: "lingua", mov: "balancar" },
    "gato": { be: [-120, -105], bd: [-60, -75], olhos: "fechados", mov: "flutuar" },
    "macaco": { be: [-110, -70], bd: [35, 20], cabeca: -8, mov: "pular" },
    "pato": { be: [150, 165], bd: [30, 15], boca: "o", mov: "balancar" },
    "cavalo": { be: [60, 30], bd: [120, 150], mov: "correr" },
    "galinha": { be: [165, 95], bd: [15, 85], mov: "balancar" },
    "leao": { be: [-130, -95], bd: [-50, -85], boca: "o", mov: "tremer" },
    "peixe": { be: [60, 20], bd: [120, 160], boca: "o", prop: "bolhas", mov: "nadar" },
    "passarinho": { be: [178, 185], bd: [2, -5], prop: "asas", mov: "voar" },
    "coelho": { be: [-105, -92], bd: [-75, -88], mov: "pular" },
    "vaca": { cima: [8, .92, 8], be: [110, 105], bd: [70, 75], cabeca: 12, boca: "o", mov: "balancar" },
    "caranguejo": { be: [170, 120], bd: [10, 60], pe: [-25, 10], pd: [25, -10], mov: "lado" },
    "borboleta": { be: [172, 178], bd: [8, 2], prop: "asas", mov: "voar" },
    "urso": { be: [155, 140], bd: [25, 40], mov: "balancar" },
    /* --- espelho, espelho meu --- */
    "arvore": { be: [-118, -104], bd: [-62, -76], mov: "flutuar" },
    "careta-peixe": { be: [35, 10], bd: [145, 170], boca: "o", olhos: "surpresa" },
    "coruja": { be: [120, 110], bd: [60, 70], mov: "cabeca" },
    "asas": { be: [176, 182], bd: [4, -2], mov: "voar" },
    "sorriso-sono": { be: [100, 90], bd: [80, 90], olhos: "fechados", cabeca: 10, mov: "balancar" },
    "palmeira": { be: [-115, -100], bd: [-65, -80], mov: "balancar-forte" },
    "ombros-orelhas": { be: [95, 60], bd: [85, 120], mov: "ombros" },
    "circulo-ar": { bd: [-70, -20], be: [130, 120], mov: "circulo" },
    "ponta-pes": { be: [-140, -125], bd: [-40, -55], corpo: "translate(100 214) scale(1 1.04) translate(-100 -220)", mov: "flutuar" },
    "surpresa-bochechas": { be: [-98, -72], bd: [-82, -108], olhos: "surpresa", boca: "o" },
    "nadar-devagar": { be: [40, 10], bd: [140, 170], mov: "nadar" },
    "flor": { be: [-130, -90], bd: [-50, -90], prop: "flor", mov: "flutuar" },
    /* --- comandos gerais --- */
    "pular": { be: [-140, -120], bd: [-40, -60], mov: "pular" },
    "girar": { be: [175, 180], bd: [5, 0], mov: "girar" },
    "girar-devagar": { be: [175, 180], bd: [5, 0], mov: "girar-lento" },
    "agachar": { cima: [0, .78, 22], be: [80, 95], bd: [100, 85], pe: [-20, 35], pd: [20, -35], mov: "agachar" },
    "agachado": { cima: [0, .78, 22], be: [80, 95], bd: [100, 85], pe: [-20, 35], pd: [20, -35] },
    "palmas": { be: [-60, -25], bd: [-120, -155], mov: "palmas" },
    "palmas-pular": { be: [-60, -25], bd: [-120, -155], mov: "pular" },
    "palmas-pe": { be: [-60, -25], bd: [-120, -155], pd: [-18, 8], mov: "bater-pe" },
    "marchar": { be: [70, 40], bd: [110, 140], mov: "marchar" },
    "tocar-chao": { cima: [0, .7, 20], be: [85, 90], bd: [95, 90] },
    "bracos-ceu": { be: [-118, -102], bd: [-62, -78], mov: "flutuar" },
    "um-pe": { be: [170, 178], bd: [10, 2], pd: [-42, 60], mov: "balancar" },
    "um-pe-pular": { be: [170, 178], bd: [10, 2], pd: [-42, 60], mov: "pular" },
    "dancar-pose": { be: [-130, -95], bd: [35, 15], mov: "dancar" },
    "sentar": { cima: [0, .85, 26], be: [110, 100], bd: [70, 80], pe: [-58, 62], pd: [58, -62] },
    "levantar": { be: [-118, -102], bd: [-62, -78], mov: "pular" },
    "piscar": { be: [120, 110], bd: [60, 70], olhos: "fechados", mov: "balancar" },
    "abracar": { amigo: 1, be: [25, 5], bd: [-5, -25], cima: [6, .97, 2] },
    "robo": { be: [180, 90], bd: [0, 90], olhos: "surpresa", mov: "robo" },
    "pular-lado": { be: [-140, -120], bd: [-40, -60], mov: "lado-pular" },
    "mao-cabeca": { be: [-100, -65], bd: [55, 65] },
    "bater-pe": { be: [130, 120], bd: [50, 60], pd: [-18, 8], mov: "bater-pe" },
    "careta": { be: [35, 10], bd: [145, 170], boca: "lingua", olhos: "surpresa", cabeca: -8 },
    "congelar": { be: [-150, -130], bd: [-30, -50], prop: "gelo", mov: "tremer" },
    "congelar-batata": { be: [-150, -130], bd: [-30, -50], prop: "batata", mov: "tremer" },
    "em-pe": { be: [125, 118], bd: [55, 62], prop: "estrela" },
    "maos-joelhos": { cima: [0, .85, 10], be: [80, 90], bd: [100, 90] },
    "mao-nariz": { bd: [-112, -128], be: [155, 165] },
    "nadar": { be: [40, 10], bd: [140, 170], mov: "nadar" },
    "balancar-ombros": { be: [95, 60], bd: [85, 120], mov: "ombros" },
    "balancar-bracos": { be: [150, 140], bd: [30, 40], mov: "balancar-forte" },
    "ponta-pes-andar": { be: [-140, -125], bd: [-40, -55], mov: "marchar" },
    "sentar-levantar": { cima: [0, .85, 26], be: [110, 100], bd: [70, 80], pe: [-58, 62], pd: [58, -62], mov: "agachar" },
    "comemorar": { be: [-125, -105], bd: [-55, -75], prop: "estrela", mov: "pular" },
    /* --- poses de cada brincadeira (instruções e telas do jogo) --- */
    "pensar": { bd: [150, -112], be: [95, 60], cabeca: 7, olhos: "cima", prop: "interrogacao" },
    "ler": { be: [55, 15], bd: [125, 165], cabeca: 14, prop: "livro" },
    "segurar-sacola": { be: [105, 95], bd: [75, 85], prop: "sacola", mov: "balancar" },
    "apontar": { bd: [8, -2], be: [130, 120], cabeca: -4 },
    "apontar-cores": { bd: [8, -2], be: [130, 120], cabeca: -4, prop: "bolas" },
    "contar": { bd: [-60, -30], be: [90, 70], prop: "balao", mov: "balancar" },
    "cantar": { bd: [-70, -115], be: [140, 120], boca: "o", prop: "notas", mov: "balancar" },
    "rimar": { bd: [-60, -30], be: [90, 70], boca: "o", prop: "balao-notas", mov: "balancar" },
    "mimica": { be: [-98, -72], bd: [40, 15], boca: "o", olhos: "surpresa", prop: "balao-x" },
    "atuar": { be: [-130, -90], bd: [20, 0], boca: "o", mov: "dancar" },
    "passar-batata": { be: [55, 25], bd: [125, 155], prop: "batata", mov: "lado" },
    "mestre": { bd: [8, -2], be: [130, 120], cabeca: -4, prop: "coroa", semBone: true },
    "procurar": { bd: [-95, -130], be: [120, 110], prop: "lupa", mov: "procurar" },
    "contar-dedos": { be: [-70, -95], bd: [60, 75], prop: "numeros", mov: "balancar" },
    "pedra": { cima: [0, .75, 24], be: [45, 70], bd: [135, 110], cabeca: 16, pe: [-30, 45], pd: [30, -45] },
    "papel": { be: [176, 182], bd: [4, -2], pe: [-16, 6], pd: [16, -6], mov: "flutuar" },
    "tesoura": { be: [30, -40], bd: [150, -150], pe: [18, -10], pd: [-18, 10] },
    "ppt-preparar": { be: [95, 70], bd: [85, 110], mov: "pular" }
  };
  /* animação das instruções -> pose + adereço que demonstra a brincadeira */
  var ANIM_POSE = {
    escutar: "mao-orelha", pergunta: "pensar", livro: "ler", sacola: "segurar-sacola",
    cores: "apontar-cores", contar: "contar", rimar: "rimar", mimica: "mimica",
    atuar: "atuar", batata: "passar-batata", mestre: "mestre", ppt: "tesoura",
    numero: "contar-dedos", procurar: "procurar", cantar: "cantar",
    desafio: "mao-joelho-contrario", animal: "sapo", comemorar: "comemorar"
  };
  var PROP_NOTAS = '<g class="prop prop-flutua"><text x="152" y="56" font-size="36" font-weight="800" fill="#ff5d8f">♪</text>' +
    '<text x="172" y="92" font-size="27" font-weight="800" fill="#2ec4e6">♫</text></g>';
  function propSVG(nome) {
    if (nome === "notas") return PROP_NOTAS;
    if (nome === "interrogacao") return '<g class="prop prop-pulsa"><circle cx="164" cy="42" r="25" fill="#fff" stroke="#1d1850" stroke-width="5"/>' +
      '<path d="M150 60 L142 78 L162 64z" fill="#fff" stroke="#1d1850" stroke-width="4"/>' +
      '<text x="164" y="56" font-size="38" font-weight="800" fill="#c2185b" text-anchor="middle">?</text></g>';
    if (nome === "balao" || nome === "balao-notas" || nome === "balao-x") {
      var dentro = nome === "balao-notas"
        ? '<text x="165" y="50" font-size="34" font-weight="800" fill="#ff5d8f" text-anchor="middle">♪</text>'
        : nome === "balao-x"
          ? '<circle cx="165" cy="38" r="15" fill="none" stroke="#e63946" stroke-width="6"/><path d="M154 27 L176 49" stroke="#e63946" stroke-width="6" stroke-linecap="round"/>'
          : '<circle cx="150" cy="38" r="5" fill="#1d1850"/><circle cx="165" cy="38" r="5" fill="#1d1850"/><circle cx="180" cy="38" r="5" fill="#1d1850"/>';
      return '<g class="prop prop-pulsa"><rect x="136" y="14" width="58" height="48" rx="16" fill="#fff" stroke="#1d1850" stroke-width="5"/>' +
        '<path d="M146 60 L138 80 L160 62z" fill="#fff" stroke="#1d1850" stroke-width="4"/>' + dentro + "</g>";
    }
    if (nome === "livro") return '<g class="prop"><path d="M52 166 Q76 154 100 166 Q124 154 148 166 L148 204 Q124 192 100 204 Q76 192 52 204z" fill="#4361ee"/>' +
      '<path d="M58 164 Q79 153 100 164 Q121 153 142 164 L142 198 Q121 187 100 198 Q79 187 58 198z" fill="#fffdf5" stroke="#1d1850" stroke-width="4"/>' +
      '<path d="M100 164 L100 198" stroke="#1d1850" stroke-width="4"/>' +
      '<path d="M121 168 L121 188 M112 175 L130 175" stroke="#ff9f1c" stroke-width="6" stroke-linecap="round"/>' +
      '<path d="M68 172 Q82 166 92 171 M68 184 Q82 178 92 183" stroke="#9b5de5" stroke-width="4" fill="none" stroke-linecap="round"/></g>';
    if (nome === "sacola") return '<g class="prop"><circle cx="24" cy="146" r="11" fill="#ff4d4d"/><circle cx="44" cy="142" r="10" fill="#ffb703"/>' +
      '<path d="M8 152 L58 152 L52 208 L14 208z" fill="#2fbf71" stroke="#147a44" stroke-width="4"/>' +
      '<path d="M20 152 a13 13 0 0 1 26 0" fill="none" stroke="#147a44" stroke-width="6"/></g>';
    if (nome === "bolas") return '<g class="prop">' +
      '<circle class="prop-pulsa" cx="42" cy="34" r="14" fill="#ff4d4d" stroke="#fff" stroke-width="4"/>' +
      '<circle class="prop-pulsa" style="animation-delay:.18s" cx="80" cy="18" r="14" fill="#ffb703" stroke="#fff" stroke-width="4"/>' +
      '<circle class="prop-pulsa" style="animation-delay:.36s" cx="118" cy="18" r="14" fill="#2fbf71" stroke="#fff" stroke-width="4"/>' +
      '<circle class="prop-pulsa" style="animation-delay:.54s" cx="156" cy="34" r="14" fill="#4361ee" stroke="#fff" stroke-width="4"/></g>';
    if (nome === "lupa") return '<g class="prop prop-flutua"><circle cx="160" cy="98" r="25" fill="#bde0fe" fill-opacity=".55" stroke="#1d1850" stroke-width="7"/>' +
      '<path d="M178 118 L196 140" stroke="#ff9f1c" stroke-width="11" stroke-linecap="round"/></g>';
    if (nome === "batata") return '<g class="prop"><path d="M84 118 q4-10 0-18 M104 116 q4-10 0-18" stroke="#9b5de5" stroke-width="5" fill="none" stroke-linecap="round"/>' +
      '<ellipse cx="100" cy="152" rx="32" ry="24" fill="#b07a45" stroke="#7a4a21" stroke-width="5"/>' +
      '<circle cx="86" cy="146" r="4" fill="#7a4a21"/><circle cx="112" cy="158" r="4" fill="#7a4a21"/><circle cx="104" cy="140" r="3" fill="#7a4a21"/></g>';
    if (nome === "coroa") return '<g class="prop"><path d="M68 26 L76 4 L92 20 L100 0 L108 20 L124 4 L132 26 L128 38 L72 38z" fill="#ffd60a" stroke="#ff9f1c" stroke-width="4"/>' +
      '<circle cx="86" cy="29" r="4" fill="#ff5d8f"/><circle cx="100" cy="27" r="4" fill="#2ec4e6"/><circle cx="114" cy="29" r="4" fill="#ff5d8f"/></g>';
    if (nome === "numeros") return '<g class="prop prop-flutua" font-weight="800">' +
      '<text x="148" y="44" font-size="36" fill="#ff5d8f">1</text>' +
      '<text x="170" y="80" font-size="36" fill="#2ec4e6">2</text>' +
      '<text x="146" y="114" font-size="36" fill="#2fbf71">3</text></g>';
    if (nome === "coracao") return '<path class="prop prop-pulsa" d="M98 140 c-14-12-20-20-20-28 a10 10 0 0 1 20-4 a10 10 0 0 1 20 4 c0 8-6 16-20 28z" fill="#ff4d6d" stroke="#c2185b" stroke-width="3"/>';
    if (nome === "estrela") return '<g class="prop" fill="#ffd60a" stroke="#ff9f1c" stroke-width="3">' +
      '<path class="prop-pulsa" d="M34 22 l4 9 10 1-7 7 2 10-9-5-9 5 2-10-7-7 10-1z"/>' +
      '<path class="prop-pulsa" style="animation-delay:.3s" d="M166 14 l4 9 10 1-7 7 2 10-9-5-9 5 2-10-7-7 10-1z"/></g>';
    if (nome === "bolhas") return '<g class="prop prop-flutua" fill="#bde0fe" fill-opacity=".7" stroke="#2ec4e6" stroke-width="3">' +
      '<circle cx="160" cy="72" r="8"/><circle cx="176" cy="48" r="6"/><circle cx="150" cy="36" r="5"/></g>';
    if (nome === "asas") return '<g class="prop" fill="#bde0fe" fill-opacity=".92">' +
      '<ellipse cx="36" cy="104" rx="36" ry="16" transform="rotate(-32 36 104)"/>' +
      '<ellipse cx="164" cy="104" rx="36" ry="16" transform="rotate(32 164 104)"/>' +
      '<ellipse cx="44" cy="132" rx="27" ry="12" transform="rotate(24 44 132)"/>' +
      '<ellipse cx="156" cy="132" rx="27" ry="12" transform="rotate(-24 156 132)"/></g>';
    if (nome === "flor") return '<g class="prop prop-pulsa" fill="#ff8fab">' +
      '<circle cx="100" cy="4" r="9"/><circle cx="84" cy="12" r="9"/><circle cx="116" cy="12" r="9"/>' +
      '<circle cx="88" cy="26" r="9"/><circle cx="112" cy="26" r="9"/><circle cx="100" cy="16" r="8" fill="#ffd60a"/></g>';
    if (nome === "gelo") return '<g class="prop prop-pulsa" stroke="#2ec4e6" stroke-width="5" stroke-linecap="round">' +
      '<path d="M166 18 L166 58 M148 28 L184 48 M184 28 L148 48"/></g>';
    return "";
  }
  function amigoSVG() {
    /* amiguinho ao lado, para poses em dupla (abraço, costas, ombro) */
    return '<g class="amigo" transform="translate(56 12) scale(.93)">' +
      '<rect x="76" y="150" width="18" height="58" rx="9" fill="#3a2bb0"/><rect x="106" y="150" width="18" height="58" rx="9" fill="#3a2bb0"/>' +
      '<ellipse cx="82" cy="214" rx="17" ry="9" fill="#2ec4e6"/><ellipse cx="118" cy="214" rx="17" ry="9" fill="#2ec4e6"/>' +
      '<rect x="60" y="96" width="80" height="70" rx="26" fill="#9b5de5"/>' +
      '<path d="M66 110 L38 146 M134 110 L162 146" stroke="#c68b59" stroke-width="17" stroke-linecap="round" fill="none"/>' +
      '<circle cx="100" cy="60" r="43" fill="#c68b59"/>' +
      '<path d="M57 58a43 43 0 0 1 86 0l0-8a43 34 0 0 0-86 0z" fill="#26204d"/>' +
      '<circle cx="84" cy="66" r="5" fill="#26204d"/><circle cx="116" cy="66" r="5" fill="#26204d"/>' +
      '<circle cx="72" cy="80" r="7" fill="#ff8fab" opacity=".85"/><circle cx="128" cy="80" r="7" fill="#ff8fab" opacity=".85"/>' +
      '<path d="M86 82q14 13 28 0" stroke="#26204d" stroke-width="5" stroke-linecap="round" fill="none"/></g>';
  }
  function mascote(anim, cor, pose, classe) {
    var p = pose ? POSES[pose] : (ANIM_POSE[anim] ? POSES[ANIM_POSE[anim]] : null);
    var classeAnim = p ? "mov-" + (p.mov || "respirar") : "anim-" + (anim || "pular");
    p = p || {};
    var be = p.be || [135, 125], bd = p.bd || [45, 55];
    var pe = p.pe || [0, 0], pd = p.pd || [0, 0];
    var cima = p.cima || [0, 1, 0];
    function braco(lado, ang) {
      var ombro = lado === "e" ? [66, 110, 135, 125] : [134, 110, 45, 55];
      var cotovelo = lado === "e" ? [46, 130] : [154, 130];
      var mao = lado === "e" ? [32, 150] : [168, 150];
      var rotOmbro = ang[0] - ombro[2];
      var rotCotovelo = ang[1] - ombro[3] - rotOmbro;
      return '<g transform="rotate(' + rotOmbro + " " + ombro[0] + " " + ombro[1] + ')">' +
        '<g class="braco braco-' + lado + '">' +
        '<path d="M' + ombro[0] + " " + ombro[1] + " L" + cotovelo[0] + " " + cotovelo[1] +
        '" stroke="#ffd9b3" stroke-width="17" stroke-linecap="round" fill="none"/>' +
        '<g transform="rotate(' + rotCotovelo + " " + cotovelo[0] + " " + cotovelo[1] + ')">' +
        '<g class="antebraco antebraco-' + lado + '">' +
        '<path d="M' + cotovelo[0] + " " + cotovelo[1] + " L" + mao[0] + " " + mao[1] +
        '" stroke="#ffd9b3" stroke-width="15" stroke-linecap="round" fill="none"/>' +
        '<circle cx="' + mao[0] + '" cy="' + mao[1] + '" r="9" fill="#ffd9b3"/></g></g>' +
        '<circle cx="' + (lado === "e" ? 64 : 136) + '" cy="108" r="15" fill="' + cor + '"/></g></g>';
    }
    function perna(lado, ang) {
      var x = lado === "e" ? 76 : 106, cx = lado === "e" ? 85 : 115;
      return '<g transform="rotate(' + ang[0] + " " + cx + ' 158)">' +
        '<g class="perna perna-' + lado + '">' +
        '<rect x="' + x + '" y="150" width="18" height="40" rx="9" fill="#2b3a8f"/>' +
        '<g transform="rotate(' + ang[1] + " " + cx + ' 186)">' +
        '<g class="canela canela-' + lado + '">' +
        '<rect x="' + x + '" y="182" width="18" height="28" rx="9" fill="#2b3a8f"/>' +
        '<ellipse cx="' + (lado === "e" ? 82 : 118) + '" cy="214" rx="17" ry="9" fill="#ff5d8f"/></g></g></g></g>';
    }
    var olhos = p.olhos === "fechados"
      ? '<path d="M76 66 q8 7 16 0 M108 66 q8 7 16 0" stroke="#26204d" stroke-width="5" stroke-linecap="round" fill="none"/>'
      : p.olhos === "surpresa"
        ? '<circle cx="84" cy="66" r="8" fill="#fff"/><circle cx="116" cy="66" r="8" fill="#fff"/>' +
          '<circle cx="84" cy="67" r="4" fill="#26204d"/><circle cx="116" cy="67" r="4" fill="#26204d"/>'
        : '<circle cx="84" cy="' + (p.olhos === "cima" ? 61 : 66) + '" r="5" fill="#26204d"/>' +
          '<circle cx="116" cy="' + (p.olhos === "cima" ? 61 : 66) + '" r="5" fill="#26204d"/>';
    var boca = p.boca === "o"
      ? '<ellipse cx="100" cy="86" rx="8" ry="10" fill="#8a3b12"/>'
      : p.boca === "lingua"
        ? '<path d="M86 82q14 13 28 0" stroke="#26204d" stroke-width="5" stroke-linecap="round" fill="none"/>' +
          '<path d="M92 90 q8 16 16 0z" fill="#ff8fab" stroke="#c2185b" stroke-width="3"/>'
        : '<path d="M86 82q14 13 28 0" stroke="#26204d" stroke-width="5" stroke-linecap="round" fill="none"/>';
    var cimaTransform = (cima[0] || cima[1] !== 1 || cima[2])
      ? ' transform="translate(0 ' + cima[2] + ') translate(100 160) rotate(' + cima[0] +
        ") scale(1 " + cima[1] + ') translate(-100 -160)"'
      : "";
    var propTras = p.prop === "asas" ? propSVG("asas") : "";
    var propFrente = p.prop && p.prop !== "asas" ? propSVG(p.prop) : "";
    return '<svg class="mascote ' + classeAnim + (classe ? " " + classe : "") +
      '" viewBox="0 0 200 244" role="img" aria-label="Personagem demonstrando a brincadeira" style="--c:' + cor + '">' +
      (p.amigo ? amigoSVG() : "") + propTras +
      '<g' + (p.corpo ? ' transform="' + p.corpo + '"' : "") + '><g class="corpo-todo">' +
      perna("e", pe) + perna("d", pd) +
      '<g class="cima-pos"' + cimaTransform + ">" +
      '<rect x="60" y="96" width="80" height="70" rx="26" fill="' + cor + '"/>' +
      '<circle cx="100" cy="128" r="13" fill="#ffd60a"/><path d="M100 117l3.4 7 7.6 1-5.5 5.3 1.3 7.6L100 134l-6.8 3.9 1.3-7.6L89 125l7.6-1z" fill="#fff"/>' +
      '<g class="cabeca-pos"' + (p.cabeca ? ' transform="rotate(' + p.cabeca + ' 100 100)"' : "") + '><g class="cabeca">' +
      '<circle cx="100" cy="60" r="43" fill="#ffd9b3"/>' +
      '<path d="M57 58a43 43 0 0 1 86 0l0-6a43 34 0 0 0-86 0z" fill="#5b3a1e"/>' +
      (p.semBone ? "" : '<path d="M55 44a45 45 0 0 1 90 0z" fill="#ff9f1c"/><rect x="48" y="40" width="104" height="11" rx="5.5" fill="#ff7b00"/>') +
      olhos +
      '<circle cx="72" cy="80" r="7" fill="#ffb3c6" opacity=".85"/><circle cx="128" cy="80" r="7" fill="#ffb3c6" opacity=".85"/>' +
      boca + "</g></g>" +
      braco("e", be) + braco("d", bd) +
      "</g>" + propFrente + "</g></g></svg>";
  }

  /* ================================================================
     MENU
     ================================================================ */
  if (document.body.getAttribute("data-pagina") === "menu") {
    var paginas = $$(".pagina");
    var atual = 0;
    function mostrarPagina(n, focoIdx) {
      atual = Math.max(0, Math.min(paginas.length - 1, n));
      paginas.forEach(function (p, i) { p.classList.toggle("ativa", i === atual); });
      $$(".pontos i").forEach(function (d, i) { d.classList.toggle("on", i === atual); });
      var rotulo = $("#rotulo-pagina");
      if (rotulo) rotulo.textContent = "Página " + (atual + 1) + " de " + paginas.length;
      var cartoes = $$(".cartao", paginas[atual]);
      if (cartoes.length) focar(cartoes[Math.min(focoIdx || 0, cartoes.length - 1)]);
    }
    /* na borda da grade, a seta vira a página em vez de pular para os botões do topo/rodapé */
    window.__menuAresta = function (dir) {
      var cols = window.innerWidth >= window.innerHeight ? 3 : 2;
      var cartoes = $$(".cartao", paginas[atual]);
      var idx = cartoes.indexOf(document.activeElement);
      if (idx === -1) return false;
      var linha = Math.floor(idx / cols);
      if (dir === "right" && idx % cols === cols - 1 && atual < paginas.length - 1) {
        SFX.mover(); mostrarPagina(atual + 1, linha * cols);
        falar("Mais jogos! Página " + (atual + 1));
        return true;
      }
      if (dir === "left" && idx % cols === 0 && atual > 0) {
        SFX.mover(); mostrarPagina(atual - 1, linha * cols + cols - 1);
        falar("Página " + (atual + 1));
        return true;
      }
      return false;
    };
    window.__menuPagina = function (dir) {
      var cols = window.innerWidth >= window.innerHeight ? 3 : 2;
      var cartoes = $$(".cartao", paginas[atual]);
      var idx = cartoes.indexOf(document.activeElement);
      if (dir === "right" && atual < paginas.length - 1) {
        SFX.mover(); mostrarPagina(atual + 1, idx >= 0 ? idx % cols : 0);
        falar("Mais jogos! Página " + (atual + 1));
      } else if (dir === "left" && atual > 0) {
        SFX.mover(); mostrarPagina(atual - 1, idx >= 0 ? (Math.floor(idx / cols) * cols + cols - 1) : 0);
        falar("Página " + (atual + 1));
      }
    };
    var btnAnt = $("#btn-anterior"), btnProx = $("#btn-proxima");
    if (btnAnt) btnAnt.addEventListener("click", function () {
      if (atual > 0) { mostrarPagina(atual - 1, 0); falar("Página " + (atual + 1)); }
    });
    if (btnProx) btnProx.addEventListener("click", function () {
      if (atual < paginas.length - 1) { mostrarPagina(atual + 1, 0); falar("Mais jogos! Página " + (atual + 1)); }
    });
    /* escolher um jogo: anuncia com voz, mostra a tela de escolha e só então abre o arquivo dele */
    $$(".cartao").forEach(function (cartao) {
      cartao.addEventListener("click", function (e) {
        e.preventDefault();
        interagiu = true; audio(); SFX.confirmar();
        var nome = cartao.getAttribute("data-nome");
        var tela = $("#escolheu");
        if (tela) {
          tela.style.setProperty("--c", cartao.style.getPropertyValue("--c") || "#ffd60a");
          $("#escolheu-icone").innerHTML = $(".icone", cartao).innerHTML;
          $("#escolheu-nome").textContent = nome;
          tela.classList.add("on");
        }
        falar("Você escolheu " + nome + "!");
        var destino = cartao.href;
        setTimeout(function () { location.href = destino; }, vozLigada ? 1650 : 750);
      });
    });
    atualizarToggles();
    mostrarPagina(0, 0);
    falar("Escolha um jogo com as setas do controle e aperte OK!");
    document.addEventListener("keydown", function () { tocarMusica("menu"); }, { once: true });
  }

  /* ================================================================
     PÁGINA DE UM JOGO
     ================================================================ */
  var G = window.GAME;
  if (document.body.getAttribute("data-pagina") === "jogo" && G) {
    var palco = $("#palco"), controles = $("#controles");
    var rodada = 0, estrelas = 0, ultimaFala = "";
    document.title = G.nome + " — Jogos na TV";
    var titulo = $("#titulo-jogo"); if (titulo) titulo.textContent = G.nome;
    document.documentElement.style.setProperty("--c", G.cor);

    function cabecalho() {
      return '<div class="estrela" aria-hidden="true">' + (estrelas ? "⭐ " + estrelas : "") + '</div>' +
             (rodada ? '<div class="rodada">Rodada ' + rodada + "</div>" : "");
    }
    function mostrar(html, fala) {
      palco.classList.remove("cor-cheia");
      palco.style.background = "";
      palco.innerHTML = cabecalho() + html;
      if (fala) { ultimaFala = fala; falar(fala); }
    }
    function botao(rotulo, classe, fala, acao) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "btn " + (classe || "");
      b.innerHTML = rotulo;
      b.setAttribute("data-fala", fala || rotulo.replace(/<[^>]+>/g, ""));
      b.addEventListener("click", function () { interagiu = true; audio(); acao.call(b); });
      return b;
    }
    function porControles(lista, focoIdx) {
      controles.innerHTML = "";
      lista.forEach(function (b) { controles.appendChild(b); });
      focar(lista[focoIdx || 0], true);
    }
    function btnOuvir() {
      return botao("🔊 Ouvir de novo", "fantasma", "Ouvir de novo", function () { falar(ultimaFala); });
    }
    function ganharEstrela() { estrelas++; }

    /* ----- tela de instruções, falada e animada ----- */
    window.__naInstrucao = true;
    function instrucoes() {
      limparTimers(); rodada = 0;
      var passos = G.passos.map(function (p, i) {
        return "<li><b>" + (i + 1) + "</b><span>" + esc(p) + "</span></li>";
      }).join("");
      mostrar(
        '<div class="instrucoes">' + mascote(G.anim || "pular", G.cor) +
        '<ol class="passos">' + passos + "</ol></div>",
        "Você escolheu " + G.nome + "! " + G.passos.join(" ")
      );
      /* se a voz ainda não pôde falar (o navegador exige uma tecla antes),
         o primeiro OK fala as instruções e o botão vira Começar */
      var btnComecar = botao(
        falaPendente ? "🔊 Ouvir como funciona" : "▶ Começar!",
        "primario",
        falaPendente ? "Ouvir como funciona" : "Começar",
        function () {
          if (falaPendente) {
            var f = falaPendente; falaPendente = null; falar(f);
            btnComecar.innerHTML = "▶ Começar!";
            btnComecar.setAttribute("data-fala", "Começar");
            return;
          }
          window.__naInstrucao = false; SFX.confirmar(); pararFala(); comecar();
        });
      porControles([btnComecar], 0);
    }

    function comecar() {
      tocarMusica("jogo");
      var tipo = G.tipo;
      if (tipo === "quiz") jogoQuiz();
      else if (tipo === "vf") jogoVF();
      else if (tipo === "cor") jogoCor();
      else if (tipo === "memoria") jogoMemoria();
      else if (tipo === "danca") jogoDanca();
      else if (tipo === "ppt") jogoPPT();
      else if (tipo === "som") jogoSom();
      else if (tipo === "ritmo") jogoRitmo();
      else if (tipo === "caca") jogoCaca();
      else if (tipo === "auto") jogoAuto();
      else if (tipo === "feira") jogoFeira();
      else if (tipo === "numero") jogoNumero();
      else if (tipo === "mimica") jogoMimica();
      else if (tipo === "mestre") jogoMestre();
      else if (tipo === "revelar") jogoRevelar();
      else jogoDeck();
    }

    /* ----- baralho de comandos / perguntas ----- */
    function baralho(itens) {
      var fila = embaralhar(itens), i = 0;
      return function () {
        if (i >= fila.length) { fila = embaralhar(itens); i = 0; }
        return fila[i++];
      };
    }
    function jogoDeck() {
      var proximoItem = baralho(G.itens);
      function rodadaDeck() {
        limparTimers(); rodada++;
        var item = proximoItem();
        if (typeof item === "string") item = { t: item };
        mostrar(
          mascote(G.anim || "pular", G.cor, item.pose) +
          '<p class="prompt medio">' + esc(item.t) + "</p>" +
          (item.sub ? '<p class="apoio">' + esc(item.sub) + "</p>" : ""),
          item.fala || item.t
        );
        /* mascote menor no palco do comando */
        var m = $(".mascote", palco); if (m) m.style.width = "clamp(90px,20vmin,200px)";
        porControles([
          botao("Próximo ➜", "primario", "Próximo", function () { SFX.pop(); rodadaDeck(); }),
          btnOuvir()
        ], 0);
      }
      rodadaDeck();
    }
    function jogoRevelar() {
      var proximoItem = baralho(G.itens);
      function rodadaRev() {
        limparTimers(); rodada++;
        var item = proximoItem();
        mostrar(
          mascote(G.anim || "cantar", G.cor, null, "mascote-menor") +
          '<p class="prompt medio">' + esc(item.t) + "</p>" +
          (item.sub ? '<p class="apoio">' + esc(item.sub) + "</p>" : ""),
          item.fala || item.t
        );
        porControles([
          botao("👀 Mostrar a resposta", "primario", "Mostrar a resposta", function () {
            SFX.fanfarra(); ganharEstrela();
            mostrar(
              mascote(null, G.cor, "comemorar", "mascote-menor") +
              '<p class="prompt pequeno">' + esc(item.t) + "</p>" +
              '<p class="resposta">' + esc(item.resposta) + "</p>",
              item.falaResposta || item.resposta
            );
            porControles([
              botao("Próximo ➜", "primario", "Próximo", function () { SFX.pop(); rodadaRev(); }),
              btnOuvir()
            ], 0);
          }),
          btnOuvir()
        ], 0);
      }
      rodadaRev();
    }
    /* ----- o mestre mandou (com pegadinha) ----- */
    function jogoMestre() {
      var proximoItem = baralho(G.itens);
      function rodadaM() {
        limparTimers(); rodada++;
        var comando = proximoItem();
        if (typeof comando === "string") comando = { t: comando };
        var vale = Math.random() < 0.68;
        var texto = vale ? "O mestre mandou " + comando.t
                         : comando.t.charAt(0).toUpperCase() + comando.t.slice(1) + "!";
        mostrar(mascote(null, G.cor, comando.pose, "mascote-menor") +
                '<p class="prompt medio">' + esc(texto) + "</p>" +
                '<p class="apoio">Só pode fazer se o mestre mandou!</p>', texto);
        porControles([
          botao("🤔 Valia ou era pegadinha?", "primario", "Valia ou era pegadinha", function () {
            if (vale) {
              SFX.fanfarra(); ganharEstrela();
              mostrar(mascote(null, G.cor, "comemorar", "mascote-menor") + '<p class="resposta">Valia! ✅</p><p class="apoio">O mestre mandou mesmo. Quem fez, acertou!</p>',
                      "Valia! O mestre mandou mesmo. Quem fez, acertou!");
            } else {
              SFX.errou();
              mostrar(mascote(null, G.cor, "careta", "mascote-menor") + '<p class="resposta errada">Era pegadinha! 🙈</p><p class="apoio">O mestre NÃO mandou. Quem fez paga uma prenda: uma careta bem engraçada!</p>',
                      "Era pegadinha! O mestre não mandou. Quem fez paga uma prenda: uma careta bem engraçada!");
            }
            porControles([
              botao("Próximo comando ➜", "primario", "Próximo comando", function () { SFX.pop(); rodadaM(); }),
              btnOuvir()
            ], 0);
          }),
          btnOuvir()
        ], 0);
      }
      rodadaM();
    }
    /* ----- quiz oral ----- */
    function jogoQuiz() {
      var proxima = baralho(G.itens);
      function rodadaQ() {
        limparTimers(); rodada++;
        var q = proxima();
        var letras = ["A", "B", "C"];
        var opcoes = q.opcoes.map(function (op, i) {
          return '<button type="button" class="opcao ' + "abc"[i] + '" data-i="' + i +
                 '" data-fala="' + esc(letras[i] + ": " + op) + '">' + letras[i] + ") " + esc(op) + "</button>";
        }).join("");
        mostrar(mascote(G.anim || "pergunta", G.cor, null, "mascote-menor") +
                '<p class="prompt medio">' + esc(q.q) + '</p><div class="opcoes">' + opcoes + "</div>",
                q.q + " " + q.opcoes.map(function (op, i) { return letras[i] + ": " + op; }).join(". "));
        porControles([btnOuvir()], 0);
        var botoes = $$(".opcao", palco);
        botoes.forEach(function (b) {
          b.addEventListener("click", function () {
            interagiu = true; audio();
            var i = Number(b.getAttribute("data-i"));
            botoes.forEach(function (x, xi) {
              x.disabled = true;
              if (xi === q.certa) x.classList.add("certa");
              else if (xi === i) x.classList.add("errada");
            });
            if (i === q.certa) {
              SFX.fanfarra(); ganharEstrela();
              falar("Acertou! " + (q.explica || ""));
              ultimaFala = "Acertou! " + (q.explica || "");
            } else {
              SFX.errou();
              falar("Quase! A resposta certa é: " + q.opcoes[q.certa] + ". " + (q.explica || ""));
              ultimaFala = "A resposta certa é: " + q.opcoes[q.certa] + ". " + (q.explica || "");
            }
            var cab = $(".estrela", palco); if (cab) cab.textContent = estrelas ? "⭐ " + estrelas : "";
            porControles([
              botao("Próxima pergunta ➜", "primario", "Próxima pergunta", function () { SFX.pop(); rodadaQ(); }),
              btnOuvir()
            ], 0);
          });
        });
        focar(botoes[0], true);
      }
      rodadaQ();
    }
    /* ----- verdadeiro ou falso corporal ----- */
    function jogoVF() {
      var proxima = baralho(G.itens);
      function rodadaVF() {
        limparTimers(); rodada++;
        var item = proxima();
        mostrar(mascote("vf", G.cor, null, "mascote-menor") +
          '<p class="prompt medio">' + esc(item.t) + "</p>" +
          '<p class="apoio">Verdadeiro? Pulem! Falso? Agachem!</p>' +
          '<div class="opcoes">' +
          '<button type="button" class="opcao a" data-v="1" data-fala="Verdadeiro, pular">✅ VERDADEIRO<small>pulem!</small></button>' +
          '<button type="button" class="opcao b" data-v="0" data-fala="Falso, agachar">❌ FALSO<small>agachem!</small></button></div>',
          item.t + " Verdadeiro, pulem! Falso, agachem!");
        porControles([btnOuvir()], 0);
        $$(".opcao", palco).forEach(function (b) {
          b.addEventListener("click", function () {
            interagiu = true; audio();
            var escolha = b.getAttribute("data-v") === "1";
            var acertou = escolha === item.v;
            if (acertou) { SFX.fanfarra(); ganharEstrela(); } else SFX.errou();
            mostrar(
              mascote(null, G.cor, acertou ? "comemorar" : "careta", "mascote-menor") +
              '<p class="resposta' + (acertou ? "" : " errada") + '">' +
              (item.v ? "É VERDADEIRO! ✅" : "É FALSO! ❌") + "</p>" +
              '<p class="apoio">' + esc(item.explica || "") + "</p>",
              (item.v ? "É verdadeiro! " : "É falso! ") + (item.explica || "")
            );
            porControles([
              botao("Próxima ➜", "primario", "Próxima", function () { SFX.pop(); rodadaVF(); }),
              btnOuvir()
            ], 0);
          });
        });
        var primeira = $(".opcao", palco); if (primeira) focar(primeira, true);
      }
      rodadaVF();
    }
    /* ----- pega a cor ----- */
    function jogoCor() {
      var proxima = baralho(G.itens);
      function rodadaCor() {
        limparTimers(); rodada++;
        var cor = proxima();
        palco.innerHTML = cabecalho() +
          '<p class="prompt">Toque em algo<br>' + esc(cor.nome) + "!</p>" +
          '<div class="tempo"><i id="barra"></i></div>' +
          '<p class="apoio" style="color:#fff;opacity:.95">Corram e toquem! Quem achar primeiro grita: achei!</p>';
        palco.classList.add("cor-cheia");
        palco.style.background = "linear-gradient(160deg," + cor.hex + "," + cor.hex2 + ")";
        ultimaFala = "Toque em algo " + cor.nome.toLowerCase() + "!";
        falar(ultimaFala);
        var total = 9, resta = total;
        var barra = $("#barra", palco);
        (function tick() {
          if (barra) barra.style.width = (resta / total * 100) + "%";
          if (resta <= 3 && resta > 0) SFX.bip();
          if (resta <= 0) {
            SFX.bipFinal(); falar("Tempo! Quem achou a cor " + cor.nome.toLowerCase() + "?");
            ultimaFala = "Tempo! Quem achou?";
            return;
          }
          resta--; depois(tick, 1000);
        })();
        porControles([
          botao("Próxima cor ➜", "primario", "Próxima cor", function () { SFX.pop(); rodadaCor(); }),
          btnOuvir()
        ], 0);
      }
      rodadaCor();
    }
    /* ----- memória das cores ----- */
    function jogoMemoria() {
      var cores = [
        { nome: "vermelho", hex: "#ff4d4d", freq: 392 },
        { nome: "azul", hex: "#4361ee", freq: 494 },
        { nome: "amarelo", hex: "#ffb703", freq: 587 },
        { nome: "verde", hex: "#2fbf71", freq: 698 }
      ];
      var seq = [], nivel = 3;
      function novaSeq() {
        seq = [];
        for (var i = 0; i < nivel; i++) seq.push(Math.floor(Math.random() * 4));
      }
      function desenhar(msg) {
        mostrar('<p class="prompt pequeno">' + esc(msg) + '</p><div class="pads">' +
          cores.map(function (c, i) {
            return '<button type="button" class="pad" data-i="' + i + '" style="background:' + c.hex +
                   ";color:#fff\" data-fala=\"" + c.nome + '">' + c.nome.toUpperCase() + "</button>";
          }).join("") + "</div>");
        $$(".pad", palco).forEach(function (p) {
          p.addEventListener("click", function () {
            interagiu = true; audio();
            var c = cores[Number(p.getAttribute("data-i"))];
            tom(c.freq, 0.35, "sine", 0.22); falar(c.nome);
          });
        });
      }
      function mostrarSeq() {
        limparTimers(); rodada = nivel - 2;
        desenhar("Olhem e guardem na cabeça…");
        falar("Prestem atenção na sequência de " + nivel + " cores!");
        var pads = $$(".pad", palco);
        seq.forEach(function (ci, i) {
          depois(function () {
            pads.forEach(function (p) { p.classList.remove("aceso"); });
            pads[ci].classList.add("aceso");
            tom(cores[ci].freq, 0.45, "sine", 0.24);
            depois(function () { pads[ci].classList.remove("aceso"); }, 520);
          }, 900 + i * 820);
        });
        depois(function () {
          desenhar("Agora gritem as cores na ordem!");
          falar("Agora gritem as cores na ordem certa!");
          ultimaFala = "Gritem as cores na ordem certa!";
          porControles([
            botao("✅ Acertaram!", "verde", "Acertaram", function () {
              SFX.fanfarra(); ganharEstrela(); nivel = Math.min(9, nivel + 1);
              falar("Muito bem! Agora vai ficar mais difícil: " + nivel + " cores!");
              novaSeq(); depois(mostrarSeq, 1400);
            }),
            botao("👀 Mostrar de novo", "azul", "Mostrar de novo", function () { mostrarSeq(); }),
            botao("🔁 Recomeçar", "fantasma", "Recomeçar", function () { nivel = 3; novaSeq(); mostrarSeq(); })
          ], 0);
        }, 900 + seq.length * 820 + 300);
        porControles([btnOuvir()], 0);
      }
      novaSeq(); mostrarSeq();
    }
    /* ----- estátua musical / batata quente ----- */
    function jogoDanca() {
      var prendas = G.prendas || ["faça uma careta bem engraçada!"];
      var proximaPrenda = baralho(prendas);
      function dancar() {
        limparTimers(); rodada++;
        mostrar(mascote(G.modo === "batata" ? "batata" : "dancar", G.cor) +
          '<p class="prompt">' + esc(G.textoDanca) + "</p>" +
          '<p class="apoio">' + esc(G.apoioDanca) + "</p>",
          G.textoDanca + " " + G.apoioDanca);
        var m = $(".mascote", palco); if (m) m.style.width = "clamp(110px,26vmin,260px)";
        tocarMusica("danca");
        porControles([
          botao("⏸ Parar agora", "rosa", "Parar agora", parar),
          btnOuvir()
        ], 0);
        depois(parar, 6500 + Math.random() * 7500);
      }
      function parar() {
        limparTimers(); pararMusica(); SFX.bipFinal();
        if (G.modo === "batata") {
          var prenda = proximaPrenda();
          mostrar(mascote(null, G.cor, "congelar-batata") +
            '<p class="prompt">PAROU! 🥔</p>' +
            '<p class="apoio">Quem está com a almofada ' + esc(prenda) + "</p>",
            "Parou! Quem está com a almofada " + prenda);
        } else {
          mostrar(mascote(null, G.cor, "congelar") +
            '<p class="prompt">CONGELA! 🧊</p>' +
            '<p class="apoio">Estátua! Quem se mexer paga uma prenda: uma careta engraçada!</p>',
            "Congela! Estátua! Ninguém se mexe!");
        }
        var m = $(".mascote", palco); if (m) m.style.width = "clamp(110px,26vmin,260px)";
        porControles([
          botao("▶ " + (G.modo === "batata" ? "Passar de novo" : "Dançar de novo"), "primario",
            G.modo === "batata" ? "Passar de novo" : "Dançar de novo",
            function () { SFX.confirmar(); dancar(); }),
          btnOuvir()
        ], 0);
      }
      dancar();
    }
    /* ----- pedra, papel e tesoura gigante ----- */
    function jogoPPT() {
      var opcoes = [
        { nome: "PEDRA", simbolo: "✊", pose: "pedra", corpo: "Agachem abraçando os joelhos, igual a uma pedrinha!" },
        { nome: "PAPEL", simbolo: "✋", pose: "papel", corpo: "Em pé, braços bem abertos, igual a uma folha gigante!" },
        { nome: "TESOURA", simbolo: "✌️", pose: "tesoura", corpo: "Pernas cruzadas e braços em X, igual a uma tesoura!" }
      ];
      var pontosCriancas = 0, pontosTV = 0;
      function placar() {
        return '<div class="placar"><span>🧒 Crianças: ' + pontosCriancas + "</span><span>📺 TV: " + pontosTV + "</span></div>";
      }
      function preparar() {
        limparTimers(); rodada++;
        mostrar(placar() + mascote(null, G.cor, "ppt-preparar", "mascote-menor") +
          '<p class="prompt medio">Preparem o corpo…</p>' +
          '<p class="apoio">Pedra: agacha. Papel: braços abertos. Tesoura: braços em X.</p>',
          "Preparem o corpo! Pedra agacha, papel braços abertos, tesoura braços em X.");
        porControles([
          botao("▶ Jogar!", "primario", "Jogar", contar),
          btnOuvir()
        ], 0);
      }
      function contar() {
        var n = 3;
        (function passo() {
          if (n > 0) {
            mostrar('<p class="contagem">' + n + "</p>", String(n));
            SFX.bip(); n--; depois(passo, 850);
          } else {
            var escolha = opcoes[Math.floor(Math.random() * 3)];
            SFX.bipFinal();
            mostrar(placar() + mascote(null, G.cor, escolha.pose, "mascote-menor") +
              '<p class="prompt medio">A TV fez ' + escolha.nome + "! " + escolha.simbolo + "</p>" +
              '<p class="apoio">Pedra ganha da tesoura, tesoura corta o papel, papel embrulha a pedra. Quem ganhou?</p>',
              "Já! A TV fez " + escolha.nome.toLowerCase() + "! Quem ganhou?");
            porControles([
              botao("🧒 Crianças ganharam!", "verde", "Crianças ganharam", function () {
                pontosCriancas++; ganharEstrela(); SFX.fanfarra(); falar("Ponto para as crianças!"); depois(preparar, 1100);
              }),
              botao("📺 A TV ganhou", "rosa", "A TV ganhou", function () {
                pontosTV++; SFX.errou(); falar("Ponto para a TV! Na próxima vocês ganham!"); depois(preparar, 1100);
              }),
              botao("🤝 Empate", "azul", "Empate", function () {
                SFX.pop(); falar("Empate! Todo mundo fez igual!"); depois(preparar, 1100);
              })
            ], 0);
          }
        })();
        porControles([btnOuvir()], 0);
      }
      preparar();
    }
    /* ----- adivinhe o som ----- */
    function tocarSom(tipo) {
      if (tipo === "campainha") { tom(988, 0.5, "sine", 0.24); tom(740, 0.8, "sine", 0.24, 0.45); }
      else if (tipo === "sino") { [1568, 2093, 2637].forEach(function (f, i) { tom(f, 1.6 - i * 0.3, "sine", 0.16 - i * 0.04); }); depois(function(){ [1568,2093].forEach(function(f,i){ tom(f,1.2,"sine",0.13-i*0.04); }); }, 700); }
      else if (tipo === "apito") { for (var i = 0; i < 6; i++) tom(i % 2 ? 2350 : 2150, 0.11, "square", 0.07, i * 0.11); }
      else if (tipo === "tambor") { SFX.tambor(0); SFX.tambor(0.42); SFX.tambor(0.84); SFX.tambor(1.05); }
      else if (tipo === "telefone") { for (var j = 0; j < 14; j++) tom(j % 2 ? 1250 : 950, 0.07, "square", 0.08, j * 0.075); }
      else if (tipo === "passarinho") { [0, 0.28, 0.56].forEach(function (a) { tom(2800, 0.2, "sine", 0.16, a, null, 3600); }); }
      else if (tipo === "buzina") { tom(370, 0.7, "sawtooth", 0.13); tom(466, 0.7, "sawtooth", 0.13); depois(function(){ tom(370,0.5,"sawtooth",0.13); tom(466,0.5,"sawtooth",0.13); }, 850); }
      else if (tipo === "chuva") { ruido(1.8, 0.20, 0, 900); ruido(1.8, 0.12, 0.1, 2400); }
      else if (tipo === "trem") { [0, 0.35, 0.7, 1.05].forEach(function (a) { ruido(0.16, 0.26, a, 500); }); tom(622, 0.7, "triangle", 0.16, 1.5); tom(466, 0.7, "triangle", 0.16, 1.5); }
      else if (tipo === "relogio") { for (var k = 0; k < 6; k++) tom(k % 2 ? 1500 : 1100, 0.06, "square", 0.10, k * 0.32); }
      else if (tipo === "gato") { tom(620, 0.55, "sine", 0.22, 0, null, 980); depois(function(){ tom(980,0.4,"sine",0.18,0,null,560); }, 420); }
      else if (tipo === "cachorro") { [0, 0.32].forEach(function (a) { tom(320, 0.16, "sawtooth", 0.20, a, null, 150); ruido(0.08, 0.12, a, 900); }); }
      else if (tipo === "vaca") { tom(196, 1.0, "sawtooth", 0.16, 0, null, 147); tom(98, 1.0, "triangle", 0.20); }
      else if (tipo === "galo") { [0, 0.22, 0.44].forEach(function (a, i) { tom(900 + i * 220, 0.2, "sawtooth", 0.10, a, null, 1400 + i * 200); }); tom(1500, 0.45, "sawtooth", 0.10, 0.7, null, 800); }
      else if (tipo === "palmas") { SFX.palma(0); SFX.palma(0.4); SFX.palma(0.8); }
    }
    function jogoSom() {
      var proximoItem = baralho(G.itens);
      function rodadaS() {
        limparTimers(); rodada++;
        var item = proximoItem();
        mostrar(mascote("escutar", G.cor) +
          '<p class="prompt medio">Que som é esse? 👂</p>' +
          '<p class="apoio">Escutem bem e gritem o palpite!</p>',
          "Que som é esse? Escutem bem!");
        var m = $(".mascote", palco); if (m) m.style.width = "clamp(90px,20vmin,200px)";
        depois(function () { tocarSom(item.som); }, 900);
        porControles([
          botao("🔊 Ouvir o som", "azul", "Ouvir o som", function () { tocarSom(item.som); }),
          botao("👀 Revelar", "primario", "Revelar", function () {
            SFX.fanfarra(); ganharEstrela();
            mostrar(mascote(null, G.cor, "comemorar", "mascote-menor") +
              '<p class="resposta">' + esc(item.nome) + "</p>" +
              '<p class="apoio">' + esc(item.dica || "") + "</p>",
              "Era " + item.nome.toLowerCase() + "! " + (item.dica || ""));
            tocarSom(item.som);
            porControles([
              botao("Próximo som ➜", "primario", "Próximo som", function () { SFX.pop(); rodadaS(); }),
              btnOuvir()
            ], 0);
          })
        ], 1);
      }
      rodadaS();
    }
    /* ----- siga o ritmo e as palmas ----- */
    function jogoRitmo() {
      var proximoItem = baralho(G.itens);
      function rodadaR() {
        limparTimers(); rodada++;
        var item = proximoItem();
        if (item.beats) {
          var pontos = item.beats.map(function (b, i) {
            return '<i data-i="' + i + '">' + (b ? "👏" : "·") + "</i>";
          }).join("");
          mostrar(mascote("palmas", G.cor, null, "mascote-menor") +
            '<p class="prompt pequeno">' + esc(item.t) + '</p><div class="pontos-ritmo">' + pontos + "</div>" +
            '<p class="apoio">Escutem… depois repitam igualzinho!</p>',
            item.t + " Escutem, depois repitam igualzinho!");
          tocarRitmo(item);
          porControles([
            botao("🔊 Ouvir o ritmo", "azul", "Ouvir o ritmo", function () { tocarRitmo(item); }),
            botao("Próximo ritmo ➜", "primario", "Próximo ritmo", function () { SFX.pop(); rodadaR(); })
          ], 1);
        } else {
          mostrar(mascote("palmas", G.cor, item.pose) + '<p class="prompt medio">' + esc(item.t) + "</p>",
            item.fala || item.t);
          var m = $(".mascote", palco); if (m) m.style.width = "clamp(90px,20vmin,200px)";
          porControles([
            botao("Próximo ➜", "primario", "Próximo", function () { SFX.pop(); rodadaR(); }),
            btnOuvir()
          ], 0);
        }
      }
      function tocarRitmo(item) {
        limparTimers();
        var els = $$(".pontos-ritmo i", palco);
        item.beats.forEach(function (b, i) {
          depois(function () {
            els.forEach(function (el) { el.classList.remove("on"); });
            if (els[i]) els[i].classList.add("on");
            if (b === 2) SFX.tambor(0); else if (b === 1) SFX.palma(0);
            depois(function () { if (els[i]) els[i].classList.remove("on"); }, 330);
          }, 500 + i * 480);
        });
        depois(function () { falar("Agora vocês! Repitam o ritmo!"); }, 500 + item.beats.length * 480 + 250);
      }
      rodadaR();
    }
    /* ----- caça ao tesouro ----- */
    function jogoCaca() {
      var proxima = baralho(G.itens);
      function rodadaC() {
        limparTimers(); rodada++;
        var missao = proxima();
        var total = 45, resta = total, acabou = false;
        mostrar(mascote("procurar", G.cor, null, "mascote-menor") +
          '<p class="prompt medio">' + esc(missao) + '</p><div class="tempo"><i id="barra"></i></div>' +
          '<p class="apoio" id="relogio">Valendo! Quem achar primeiro grita: achei!</p>',
          missao + " Valendo!");
        var barra = $("#barra", palco), relogio = $("#relogio", palco);
        (function tick() {
          if (acabou) return;
          if (barra) barra.style.width = (resta / total * 100) + "%";
          if (relogio && resta <= 10) relogio.textContent = "Faltam " + resta + " segundos…";
          if (resta <= 5 && resta > 0) SFX.bip();
          if (resta <= 0) {
            acabou = true; SFX.bipFinal();
            falar("Tempo! Quem achou o tesouro?");
            if (relogio) relogio.textContent = "Tempo! Quem achou o tesouro?";
            return;
          }
          resta--; depois(tick, 1000);
        })();
        porControles([
          botao("🎉 Acharam! Próxima missão", "verde", "Acharam, próxima missão", function () {
            acabou = true; SFX.fanfarra(); ganharEstrela(); falar("Muito bem, caçadores de tesouro!"); depois(rodadaC, 1200);
          }),
          botao("⏱ Mais tempo", "azul", "Mais tempo", function () { resta += 20; total += 20; acabou = false; falar("Mais tempo! Continuem procurando!"); }),
          btnOuvir()
        ], 0);
      }
      rodadaC();
    }
    /* ----- comandos automáticos (corrida, seta, em pé/agachado) ----- */
    function jogoAuto() {
      var proximoItem = baralho(G.itens);
      var intervalo = G.intervalo || 3600, pausado = false, timerAuto = null;
      function mostrarComando() {
        limparTimers(); rodada++;
        var item = proximoItem();
        if (typeof item === "string") item = { t: item };
        if (item.seta) {
          mostrar('<p class="seta-grande" aria-hidden="true">' + esc(item.seta) + "</p>" +
            '<p class="prompt medio">' + esc(item.t) + "</p>", item.fala || item.t);
        } else {
          mostrar(mascote(G.anim || "pular", G.cor, item.pose) + '<p class="prompt">' + esc(item.t) + "</p>",
            item.fala || item.t);
          var m = $(".mascote", palco); if (m) m.style.width = "clamp(90px,20vmin,200px)";
        }
        SFX.pop();
        intervalo = Math.max(G.minimo || 1700, intervalo - 120);
        agendar();
      }
      function agendar() {
        if (timerAuto) clearTimeout(timerAuto);
        if (!pausado) timerAuto = setTimeout(mostrarComando, intervalo);
        timers.push(timerAuto);
      }
      porControles([
        botao("⏸ Pausar", "rosa", "Pausar", function () {
          pausado = !pausado;
          this.innerHTML = pausado ? "▶ Continuar" : "⏸ Pausar";
          this.setAttribute("data-fala", pausado ? "Continuar" : "Pausar");
          if (pausado) { if (timerAuto) clearTimeout(timerAuto); falar("Pausado! Respirem…"); }
          else { falar("Valendo de novo!"); agendar(); }
        }),
        botao("Próximo agora ➜", "primario", "Próximo agora", function () { mostrarComando(); }),
        btnOuvir()
      ], 1);
      mostrarComando();
      /* mantém os controles (o mostrarComando não os apaga) */
    }
    /* ----- fui à feira ----- */
    function jogoFeira() {
      var itens = embaralhar(G.itens), comprados = [];
      function rodadaF() {
        limparTimers(); rodada = comprados.length + 1;
        if (comprados.length >= itens.length) {
          SFX.fanfarra();
          mostrar(mascote(null, G.cor, "comemorar", "mascote-menor") +
            '<p class="resposta">Vocês lembraram de tudo! 🎉</p>' +
            '<p class="lista-feira">' + comprados.map(esc).join(", ") + "</p>",
            "Vocês lembraram de tudo! Parabéns!");
          porControles([botao("🔁 Jogar de novo", "primario", "Jogar de novo", function () { jogoFeira(); })], 0);
          return;
        }
        var novo = itens[comprados.length];
        comprados.push(novo);
        var lista = comprados.map(function (c, i) {
          return i === comprados.length - 1 ? '<span class="novo">' + esc(c) + "</span>" : esc(c);
        }).join(", ");
        mostrar(mascote("sacola", G.cor, null, "mascote-menor") +
          '<p class="prompt pequeno">Fui à feira e comprei…</p>' +
          '<p class="lista-feira">' + lista + "</p>" +
          '<p class="apoio">Agora repitam a lista inteirinha, sem esquecer nada!</p>',
          "Fui à feira e comprei " + comprados.join(", ") + ". Agora repitam a lista inteirinha!");
        porControles([
          botao("🛒 Comprar mais um", "primario", "Comprar mais um", function () { SFX.pop(); rodadaF(); }),
          btnOuvir()
        ], 0);
      }
      rodadaF();
    }
    /* ----- número maluco ----- */
    function jogoNumero() {
      var acoes = G.itens;
      function rodadaN() {
        limparTimers(); rodada++;
        var acao = acoes[Math.floor(Math.random() * acoes.length)];
        if (typeof acao === "string") acao = { t: acao };
        var n = 2 + Math.floor(Math.random() * 9);
        mostrar(mascote(null, G.cor, acao.pose, "mascote-menor") +
          '<p class="contagem">' + n + '</p><p class="prompt medio">' + esc(acao.t) + " " + n + " vezes!</p>",
          acao.t + " " + n + " vezes! Contem bem alto!");
        porControles([
          botao("🔢 Contar junto", "azul", "Contar junto", function () {
            limparTimers();
            for (var i = 1; i <= n; i++) {
              (function (i) {
                depois(function () {
                  var c = $(".contagem", palco); if (c) c.textContent = i;
                  SFX.bip(); falar(String(i));
                  if (i === n) depois(function () { SFX.fanfarra(); falar("Muito bem!"); }, 650);
                }, i * 750);
              })(i);
            }
          }),
          botao("Próximo número ➜", "primario", "Próximo número", function () { SFX.pop(); rodadaN(); })
        ], 1);
      }
      rodadaN();
    }
    /* ----- mímica ----- */
    function jogoMimica() {
      var proxima = baralho(G.itens);
      function rodadaMim() {
        limparTimers(); rodada++;
        var palavra = proxima();
        mostrar(mascote("mimica", G.cor) +
          '<p class="prompt medio">Quem vai imitar, olhe para a TV!</p>' +
          '<p class="apoio">Os outros: fechem os olhos, sem espiar! 🙈</p>',
          "Quem vai imitar, olhe para a TV. Os outros fechem os olhos, sem espiar!");
        var m = $(".mascote", palco); if (m) m.style.width = "clamp(90px,20vmin,200px)";
        porControles([
          botao("👀 Mostrar a palavra secreta", "primario", "Mostrar a palavra secreta", function () {
            mostrar('<p class="apoio">Imite isto, sem falar nada:</p><p class="prompt">' + esc(palavra) + "</p>" +
              '<div class="tempo"><i id="barra"></i></div>',
              null);
            ultimaFala = "Palavra secreta mostrada. Agora é só imitar!";
            var barra = $("#barra", palco), resta = 6;
            (function tick() {
              if (barra) barra.style.width = (resta / 6 * 100) + "%";
              if (resta <= 0) { imitar(); return; }
              resta--; depois(tick, 1000);
            })();
            porControles([botao("▶ Já vi! Começar a imitar", "verde", "Começar a imitar", function () { limparTimers(); imitar(); })], 0);
          }),
          btnOuvir()
        ], 0);
        function imitar() {
          mostrar(mascote("atuar", G.cor) +
            '<p class="prompt medio">Agora imite, sem falar! 🤫</p>' +
            '<p class="apoio">Quem adivinhar grita a resposta!</p>',
            "Agora imite, sem falar! Quem adivinhar grita a resposta!");
          var m2 = $(".mascote", palco); if (m2) m2.style.width = "clamp(90px,20vmin,200px)";
          porControles([
            botao("🎉 Acertaram! Próxima", "verde", "Acertaram, próxima", function () {
              SFX.fanfarra(); ganharEstrela(); falar("Acertaram! Era " + palavra + "!"); depois(rodadaMim, 1300);
            }),
            botao("👀 Espiar a palavra", "azul", "Espiar a palavra", function () {
              mostrar('<p class="prompt">' + esc(palavra) + "</p>", null);
              depois(imitar, 3500);
            })
          ], 0);
        }
      }
      rodadaMim();
    }

    atualizarToggles();
    instrucoes();
    /* música baixinha do jogo depois da primeira tecla */
    document.addEventListener("keydown", function () {
      if (musica.modo === "jogo" && !musica.timer) tocarMusica("jogo");
    });
  }
})();
