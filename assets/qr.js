/* Jogos na TV — gerador de QR Code pequeno, sem biblioteca externa.
   Modo byte, correção de erro nível M, versões 1 a 7 (até ~122 caracteres),
   suficiente para o endereço do controle com o código da sala.
   Uso: window.gerarQRCode(canvas, texto) -> true se desenhou. */
(function () {
  "use strict";

  /* versão: total de codewords, ECC por bloco, tamanhos dos blocos de dados,
     centros dos padrões de alinhamento e bits restantes */
  var TABELA = [null,
    { total: 26,  ecc: 10, blocos: [16],          alinhamento: [],          resto: 0 },
    { total: 44,  ecc: 16, blocos: [28],          alinhamento: [6, 18],     resto: 7 },
    { total: 70,  ecc: 26, blocos: [44],          alinhamento: [6, 22],     resto: 7 },
    { total: 100, ecc: 18, blocos: [32, 32],      alinhamento: [6, 26],     resto: 7 },
    { total: 134, ecc: 24, blocos: [43, 43],      alinhamento: [6, 30],     resto: 7 },
    { total: 172, ecc: 16, blocos: [27, 27, 27, 27], alinhamento: [6, 34],  resto: 7 },
    { total: 196, ecc: 18, blocos: [31, 31, 31, 31], alinhamento: [6, 22, 38], resto: 0 }
  ];
  var MASCARA = 4;

  /* ---- corpo de Galois GF(256), polinômio primitivo 0x11d ---- */
  var EXP = [], LOG = [];
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      EXP[i] = x; LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();
  function gfMul(a, b) {
    return (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]];
  }
  function divisorRS(grau) {
    var resultado = [];
    for (var i = 0; i < grau - 1; i++) resultado.push(0);
    resultado.push(1);
    var raiz = 1;
    for (var k = 0; k < grau; k++) {
      for (var j = 0; j < resultado.length; j++) {
        resultado[j] = gfMul(resultado[j], raiz);
        if (j + 1 < resultado.length) resultado[j] ^= resultado[j + 1];
      }
      raiz = gfMul(raiz, 0x02);
    }
    return resultado;
  }
  function restoRS(dados, divisor) {
    var resultado = divisor.map(function () { return 0; });
    dados.forEach(function (b) {
      var fator = b ^ resultado.shift();
      resultado.push(0);
      divisor.forEach(function (coef, i) {
        resultado[i] ^= gfMul(coef, fator);
      });
    });
    return resultado;
  }

  function bytesUTF8(texto) {
    var s = unescape(encodeURIComponent(String(texto)));
    var bytes = [];
    for (var i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i) & 0xff);
    return bytes;
  }

  /* monta os bits finais (dados + ECC intercalados) ou null se não couber */
  function montarBits(texto) {
    var bytes = bytesUTF8(texto);
    var versao = 0, info = null, dadosCw = 0;
    for (var v = 1; v < TABELA.length; v++) {
      var soma = TABELA[v].blocos.reduce(function (a, b) { return a + b; }, 0);
      if (4 + 8 + bytes.length * 8 <= soma * 8) {
        versao = v; info = TABELA[v]; dadosCw = soma; break;
      }
    }
    if (!versao) return null;

    var bits = [];
    function porBits(valor, n) {
      for (var i = n - 1; i >= 0; i--) bits.push((valor >>> i) & 1);
    }
    porBits(0x4, 4);                 /* modo byte */
    porBits(bytes.length, 8);        /* tamanho (versões 1–9) */
    bytes.forEach(function (b) { porBits(b, 8); });
    var capacidade = dadosCw * 8;
    var terminador = Math.min(4, capacidade - bits.length);
    for (var t = 0; t < terminador; t++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    var preenchimento = [0xec, 0x11], pi = 0;
    while (bits.length < capacidade) { porBits(preenchimento[pi++ % 2], 8); }

    var codewords = [];
    for (var i = 0; i < bits.length; i += 8) {
      var cw = 0;
      for (var j = 0; j < 8; j++) cw = (cw << 1) | bits[i + j];
      codewords.push(cw);
    }

    var divisor = divisorRS(info.ecc);
    var blocosDados = [], blocosEcc = [], pos = 0;
    info.blocos.forEach(function (tam) {
      var bloco = codewords.slice(pos, pos + tam);
      pos += tam;
      blocosDados.push(bloco);
      blocosEcc.push(restoRS(bloco, divisor));
    });

    var finais = [];
    var maior = Math.max.apply(null, info.blocos);
    for (var c = 0; c < maior; c++)
      blocosDados.forEach(function (b) { if (c < b.length) finais.push(b[c]); });
    for (var e = 0; e < info.ecc; e++)
      blocosEcc.forEach(function (b) { finais.push(b[e]); });

    var bitsFinais = [];
    finais.forEach(function (cw) {
      for (var k = 7; k >= 0; k--) bitsFinais.push((cw >>> k) & 1);
    });
    for (var r = 0; r < info.resto; r++) bitsFinais.push(0);
    return { versao: versao, info: info, bits: bitsFinais };
  }

  function bitDe(valor, i) { return ((valor >>> i) & 1) !== 0; }

  function montarMatriz(texto) {
    var montado = montarBits(texto);
    if (!montado) return null;
    var versao = montado.versao, info = montado.info;
    var tamanho = versao * 4 + 17;
    var modulos = [], funcao = [];
    for (var y = 0; y < tamanho; y++) {
      modulos.push(new Array(tamanho).fill(null));
      funcao.push(new Array(tamanho).fill(false));
    }
    function porFuncao(x, yy, escuro) {
      if (x >= 0 && x < tamanho && yy >= 0 && yy < tamanho) {
        modulos[yy][x] = !!escuro;
        funcao[yy][x] = true;
      }
    }
    /* linhas de tempo */
    for (var i = 0; i < tamanho; i++) {
      porFuncao(6, i, i % 2 === 0);
      porFuncao(i, 6, i % 2 === 0);
    }
    /* olhos dos cantos */
    [[3, 3], [tamanho - 4, 3], [3, tamanho - 4]].forEach(function (centro) {
      for (var dy = -4; dy <= 4; dy++)
        for (var dx = -4; dx <= 4; dx++) {
          var dist = Math.max(Math.abs(dx), Math.abs(dy));
          porFuncao(centro[0] + dx, centro[1] + dy, dist !== 2 && dist !== 4);
        }
    });
    /* padrões de alinhamento */
    var centros = info.alinhamento;
    centros.forEach(function (cy, iy) {
      centros.forEach(function (cx, ix) {
        var canto = (ix === 0 && iy === 0) ||
                    (ix === 0 && iy === centros.length - 1) ||
                    (ix === centros.length - 1 && iy === 0);
        if (canto) return;
        for (var dy = -2; dy <= 2; dy++)
          for (var dx = -2; dx <= 2; dx++)
            porFuncao(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      });
    });
    function desenharFormato(mascara) {
      var dados = (0 << 3) | mascara; /* nível M = 0 */
      var resto = dados;
      for (var i = 0; i < 10; i++)
        resto = (resto << 1) ^ (((resto >>> 9) & 1) * 0x537);
      var bits = ((dados << 10) | resto) ^ 0x5412;
      for (var a = 0; a <= 5; a++) porFuncao(8, a, bitDe(bits, a));
      porFuncao(8, 7, bitDe(bits, 6));
      porFuncao(8, 8, bitDe(bits, 7));
      porFuncao(7, 8, bitDe(bits, 8));
      for (var b = 9; b < 15; b++) porFuncao(14 - b, 8, bitDe(bits, b));
      for (var c = 0; c < 8; c++) porFuncao(tamanho - 1 - c, 8, bitDe(bits, c));
      for (var d = 8; d < 15; d++) porFuncao(8, tamanho - 15 + d, bitDe(bits, d));
      porFuncao(8, tamanho - 8, true); /* módulo escuro */
    }
    function desenharVersao() {
      var resto = versao;
      for (var i = 0; i < 12; i++)
        resto = (resto << 1) ^ (((resto >>> 11) & 1) * 0x1f25);
      var bits = (versao << 12) | resto;
      for (var j = 0; j < 18; j++) {
        var escuro = bitDe(bits, j);
        porFuncao(tamanho - 11 + (j % 3), Math.floor(j / 3), escuro);
        porFuncao(Math.floor(j / 3), tamanho - 11 + (j % 3), escuro);
      }
    }
    desenharFormato(0); /* reserva os módulos de formato */
    if (versao >= 7) desenharVersao();

    /* dados em zigue-zague, de baixo para cima, em pares de colunas */
    var indice = 0, bits = montado.bits;
    for (var direita = tamanho - 1; direita >= 1; direita -= 2) {
      if (direita === 6) direita = 5;
      for (var vert = 0; vert < tamanho; vert++) {
        for (var j = 0; j < 2; j++) {
          var x = direita - j;
          var subindo = ((direita + 1) & 2) === 0;
          var yy = subindo ? tamanho - 1 - vert : vert;
          if (!funcao[yy][x]) {
            var bit = indice < bits.length ? bits[indice] : 0;
            indice++;
            if ((Math.floor(yy / 2) + Math.floor(x / 3)) % 2 === 0) bit ^= 1; /* máscara 4 */
            modulos[yy][x] = bit === 1;
          }
        }
      }
    }
    desenharFormato(MASCARA);
    return modulos;
  }

  window.gerarQRCode = function (canvas, texto) {
    try {
      var matriz = montarMatriz(texto);
      if (!matriz || !canvas || !canvas.getContext) return false;
      var tamanho = matriz.length, margem = 4;
      var escala = Math.max(2, Math.floor(360 / (tamanho + margem * 2)));
      var lado = (tamanho + margem * 2) * escala;
      canvas.width = lado;
      canvas.height = lado;
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, lado, lado);
      ctx.fillStyle = "#17124f";
      for (var y = 0; y < tamanho; y++)
        for (var x = 0; x < tamanho; x++)
          if (matriz[y][x])
            ctx.fillRect((x + margem) * escala, (y + margem) * escala, escala, escala);
      return true;
    } catch (e) {
      return false;
    }
  };
  /* exposto para conferência automática */
  window.__qrMatriz = montarMatriz;
})();
