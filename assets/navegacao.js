/* ================================================================
   NAVEGAÇÃO — Jogos do Tio Lucas (TV)
   ================================================================
   Este arquivo define COMO se navega com o controle remoto:
   quais teclas movem o foco amarelo, qual confirma, qual volta
   e qual retorna ao menu. Para mudar uma tecla, mexa só no mapa
   TECLAS aqui embaixo — o resto do arquivo obedece ao mapa.

   Carrega ANTES do assets/tv.js (o motor). O motor chama
   Navegacao.iniciar(...) passando voz, sons e estado; daqui
   saem focar() e voltar(), que o motor usa no menu e nos jogos.
   ================================================================ */

/* ---------------- MAPA DE TECLAS (mexa aqui) ----------------
   Cada ação aceita o nome da tecla (e.key, TVs novas) e/ou o
   código numérico (keyCode, TVs antigas que não mandam o nome).
   Direções: setas do controle E números (na LG testada as setas
   só movem o cursor do navegador, por isso os números):
     2 = cima    4 = esquerda    6 = direita    8 = baixo
   Confirmar: OK/Enter, espaço e o número 5.
   Voltar: botão voltar do controle (461 na LG, 10009 em outras),
   Escape e Backspace.
   Menu: número 0 volta ao menu de jogos (no menu, não faz nada). */
var TECLAS = {
  direcoes: {           /* nome da tecla -> direção */
    ArrowRight: "right", Right: "right",
    ArrowLeft: "left", Left: "left",
    ArrowDown: "down", Down: "down",
    ArrowUp: "up", Up: "up",
    "4": "left", "2": "up", "8": "down", "6": "right"
  },
  direcoesCodigo: {     /* código da tecla -> direção */
    39: "right", 37: "left", 40: "down", 38: "up",
    52: "left", 100: "left",   /* 4 e 4 do teclado numérico */
    50: "up", 98: "up",        /* 2 */
    56: "down", 104: "down",   /* 8 */
    54: "right", 102: "right"  /* 6 */
  },
  confirmar: {          /* OK do controle */
    teclas: ["Enter", " ", "Spacebar", "5"],
    codigos: [13, 32, 53, 101]
  },
  voltar: {             /* botão voltar do controle */
    teclas: ["Escape", "BrowserBack", "GoBack"],
    codigos: [461, 10009, 27, 8]
  },
  menu: {               /* volta ao menu de jogos */
    teclas: ["0"],
    codigos: [48, 96]
  }
};

/* Sem cursor do navegador da TV: quem navega é o foco amarelo
   dos botões (o clique continua funcionando, só não aparece). */
(function esconderCursor() {
  var estilo = document.createElement("style");
  estilo.type = "text/css";
  estilo.appendChild(document.createTextNode(
    "html,body,a,button{cursor:none}"));
  (document.head || document.documentElement).appendChild(estilo);
})();

window.Navegacao = {
  TECLAS: TECLAS,
  /* deps: $, $$, falar, pararFala, SFX, audio, tocarMusica,
     musica e estado {interagiu, marcarInteracao, falaPendente,
     limparFalaPendente} — tudo do motor (assets/tv.js). */
  iniciar: function (deps) {
    "use strict";
    var estado = deps.estado;
  /* ---------------- navegação por setas (controle remoto) ---------------- */
  /* ultimo botao/cartao focado: se o clique do navegador da TV
     roubar o foco (cursor do webOS), devolvemos para ele */
  var ultimoFocado = null;
  var suprimirFalaFoco = false;
  function modalPareamento() {
    var m = deps.$(".pareamento.on");
    return (m && !m.hidden) ? m : null;
  }
  function focaveis() {
    var modal = modalPareamento();
    return deps.$$("a[href],button:not([disabled])").filter(function (el) {
      if (modal && !modal.contains(el)) return false;
      var r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
    });
  }
  function marcarFocado(el) {
    deps.$$(".focado").forEach(function (x) { if (x !== el) x.classList.remove("focado"); });
    if (el && el.classList) { el.classList.add("focado"); ultimoFocado = el; }
  }
  /* fala do foco na hora em que ele pousa, sem fila: o focar()
     fala direto (nao espera o focusin, que na TV lenta pode vir
     depois) e a trava abaixo evita falar duas vezes pelo mesmo
     pouso quando o focusin chega em seguida */
  var ultimoFalaFocoEl = null, ultimoFalaFocoHora = 0;
  function falarFoco(el) {
    if (!el || !estado.interagiu() || !el.getAttribute) return;
    var texto = el.getAttribute("data-fala");
    if (!texto) return;
    var agora = Date.now();
    if (el === ultimoFalaFocoEl && agora - ultimoFalaFocoHora < 400) return;
    ultimoFalaFocoEl = el;
    ultimoFalaFocoHora = agora;
    deps.falar(texto); /* corta a fala anterior e toca esta */
  }
  function focar(el, silencioso) {
    if (!el) return;
    marcarFocado(el);
    suprimirFalaFoco = !!silencioso;
    try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
    suprimirFalaFoco = false;
    if (!silencioso) falarFoco(el);
  }
  document.addEventListener("focusin", function (e) {
    var el = e.target;
    if (el && (el.tagName === "A" || el.tagName === "BUTTON")) marcarFocado(el);
    if (!suprimirFalaFoco) falarFoco(el);
  });
  /* foco inicial num botao ao carregar (menu e jogos ja focam na
     inicializacao; isto cobre o navegador largar o foco no body) */
  window.addEventListener("load", function () {
    var atual = document.activeElement;
    if (!atual || atual === document.body || focaveis().indexOf(atual) === -1) {
      var lista = focaveis();
      if (lista.length) focar(ultimoFocado && lista.indexOf(ultimoFocado) !== -1
        ? ultimoFocado : lista[0], true);
    }
  });
  /* clicou dentro da pagina: quem manda sao os botoes. Clique num
     botao/cartao foca ele; clique fora nao rouba o foco do botao. */
  function cliqueNosBotoes(e) {
    var alvo = e.target;
    var clicavel = null;
    while (alvo && alvo !== document.body) {
      if (alvo.tagName === "A" || alvo.tagName === "BUTTON") { clicavel = alvo; break; }
      alvo = alvo.parentNode;
    }
    if (clicavel) { focar(clicavel, true); return; }
    setTimeout(function () {
      var atual = document.activeElement;
      var lista = focaveis();
      if ((!atual || atual === document.body || lista.indexOf(atual) === -1) &&
          ultimoFocado && lista.indexOf(ultimoFocado) !== -1) {
        focar(ultimoFocado, true);
      }
    }, 0);
  }
  document.addEventListener("mousedown", cliqueNosBotoes, true);
  document.addEventListener("click", cliqueNosBotoes, true);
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
    if (melhor) { deps.SFX.mover(); focar(melhor); return true; }
    return false;
  }
  function voltar() {
    var menu = deps.$("[data-voltar-menu]");
    if (menu) { deps.SFX.voltar(); deps.pararFala(); location.href = menu.href; return true; }
    return false;
  }
  /* Teclas do controle em fase de CAPTURA na window, antes de
     qualquer outro handler: no navegador da LG (webOS) o handler
     comum no document perdia para a navegacao espacial do
     navegador, que movia o cursor em vez do foco amarelo.
     Aceita e.key novo ("ArrowRight"), antigo ("Right") e so
     keyCode/which (webOS velho as vezes nao manda e.key). */
  window.addEventListener("keydown", function (e) {
    var codigo = e.keyCode || e.which || 0;
    var k = e.key || "";
    /* numeros do controle tambem navegam (pedido do usuario: na LG
       dele as setas so movem o cursor do navegador): 4 esquerda,
       2 cima, 8 baixo, 6 direita, 5 confirma igual ao OK */
    var dir = TECLAS.direcoes[k] || TECLAS.direcoesCodigo[codigo];
    var ehOk = TECLAS.confirmar.teclas.indexOf(k) !== -1 ||
               TECLAS.confirmar.codigos.indexOf(codigo) !== -1;
    var ehVoltar = TECLAS.voltar.teclas.indexOf(k) !== -1 ||
                   TECLAS.voltar.codigos.indexOf(codigo) !== -1;
    /* numero 0 volta ao menu de jogos (pedido do usuario);
       no menu nao faz nada, porque la nao ha [data-voltar-menu] */
    var ehMenu = TECLAS.menu.teclas.indexOf(k) !== -1 ||
                 TECLAS.menu.codigos.indexOf(codigo) !== -1;
    if (!dir && !ehOk && !ehVoltar && !ehMenu) {
      /* qualquer tecla destrava o audio: instrucoes pendentes
         tocam ja, sem precisar de botao "Ouvir" */
      if (!estado.interagiu()) {
        estado.marcarInteracao(); deps.audio();
        if (estado.falaPendente() &&
            document.body.getAttribute("data-pagina") === "jogo") {
          var fp = estado.falaPendente(); estado.limparFalaPendente(); deps.falar(fp);
        }
      }
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    var primeira = !estado.interagiu();
    estado.marcarInteracao(); deps.audio();
    /* musiquinha comeca na primeira tecla (antes era outro
       listener de keydown, que a captura agora intercepta) */
    if (document.body.getAttribute("data-pagina") === "menu") deps.tocarMusica("menu");
    else if (deps.musica.modo === "jogo" && !deps.musica.timer) deps.tocarMusica("jogo");
    /* tela "Voce escolheu!": espera abrir o jogo, tecla nenhuma mexe */
    if (deps.$(".escolheu.on")) return;
    var modal = modalPareamento();
    if (modal) {
      if (ehVoltar && !e.repeat) {
        var fechar = deps.$("#btn-fechar-pareamento", modal);
        if (fechar) fechar.click();
      } else if (ehOk && !e.repeat) {
        var atualM = document.activeElement;
        if (atualM && modal.contains(atualM) &&
            (atualM.tagName === "BUTTON" || atualM.tagName === "A")) atualM.click();
        else { var listaM = focaveis(); if (listaM.length) focar(listaM[0], true); }
      }
      return; /* setas nao mexem nos jogos atras do modal */
    }
    if (dir) {
      /* na tela de instrucoes, a primeira seta destrava e toca as
         instrucoes pendentes; no menu, o nome do jogo focado e
         falado no lugar da saudacao */
      var pendenteJogo = (estado.falaPendente() && window.__naInstrucao &&
        document.body.getAttribute("data-pagina") === "jogo") ? estado.falaPendente() : null;
      estado.limparFalaPendente();
      if (!(window.__menuAresta && window.__menuAresta(dir))) {
        var moveu = moverFoco(dir);
        if (!moveu && window.__menuPagina) window.__menuPagina(dir);
      }
      if (pendenteJogo) deps.falar(pendenteJogo);
      return;
    }
    if (ehMenu) { if (!e.repeat) voltar(); return; }
    if (ehVoltar) { if (!e.repeat) voltar(); return; }
    if (ehOk) {
      if (primeira && estado.falaPendente() &&
          document.body.getAttribute("data-pagina") !== "jogo") {
        var f2 = estado.falaPendente(); estado.limparFalaPendente(); deps.falar(f2);
      }
      if (e.repeat) return;
      var atual = document.activeElement;
      if (atual && focaveis().indexOf(atual) !== -1) atual.click();
      else { var lista = focaveis(); if (lista.length) focar(lista[0]); }
    }
  }, true);
  function gestoDestravaFala(e) {
    estado.marcarInteracao(); deps.audio();
    if (estado.falaPendente() && window.__naInstrucao &&
        document.body.getAttribute("data-pagina") === "jogo" &&
        !(e.target && e.target.textContent &&
          e.target.textContent.indexOf("Começar") !== -1)) {
      var f = estado.falaPendente(); estado.limparFalaPendente(); deps.falar(f);
    }
  }
  document.addEventListener("pointerdown", gestoDestravaFala, true);
  document.addEventListener("mousedown", gestoDestravaFala, true);
  document.addEventListener("touchstart", gestoDestravaFala, true);

    return {
      focar: focar,
      voltar: voltar,
      focaveis: focaveis,
      moverFoco: moverFoco,
      marcarFocado: marcarFocado
    };
  }
};
