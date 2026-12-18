/* 零外部依赖轻量级二维码生成器（ISO/IEC 18004, Byte 模式, ECC Level L, Version 1-6） */
(function(root){
  "use strict";

  /* GF(256) 乘法与 Reed-Solomon 纠错码 */
  var EXP = new Array(512), LOG = new Array(256);
  (function(){
    var x = 1;
    for(var i = 0; i < 255; i++){
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if(x & 256) x ^= 0x11d;
    }
    for(var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();

  function gfMul(a, b){ return (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]]; }
  function rsPoly(deg){
    var p = [1];
    for(var i = 0; i < deg; i++){
      var next = new Array(p.length + 1);
      for(var k = 0; k < next.length; k++) next[k] = 0;
      for(var j = 0; j < p.length; j++){
        next[j] ^= p[j];
        next[j + 1] ^= gfMul(p[j], EXP[i]);
      }
      p = next;
    }
    return p;
  }
  function rsEncode(data, ecLen){
    var gen = rsPoly(ecLen);
    var msg = data.slice();
    for(var i = 0; i < ecLen; i++) msg.push(0);
    for(var j = 0; j < data.length; j++){
      var coef = msg[j];
      if(coef !== 0){
        for(var k = 0; k < gen.length; k++){
          msg[j + k] ^= gfMul(gen[k], coef);
        }
      }
    }
    return msg.slice(data.length);
  }

  /* Version 1-6, ECC Level L 参数表: [totalDataBytes, ecBytesPerBlock, numBlocks, alignPos] */
  var VER_TABLE = [
    null,
    {data: 19,  ec: 7,  blocks: 1, align: []},
    {data: 34,  ec: 10, blocks: 1, align: [6, 18]},
    {data: 55,  ec: 15, blocks: 1, align: [6, 22]},
    {data: 80,  ec: 20, blocks: 1, align: [6, 26]},
    {data: 108, ec: 26, blocks: 1, align: [6, 30]},
    {data: 136, ec: 18, blocks: 2, align: [6, 34]}
  ];

  function toUtf8Bytes(str){
    var s = encodeURIComponent(String(str || ""));
    var out = [];
    for(var i = 0; i < s.length; i++){
      if(s[i] === "%"){
        out.push(parseInt(s.slice(i + 1, i + 3), 16));
        i += 2;
      }else{
        out.push(s.charCodeAt(i));
      }
    }
    return out;
  }

  function makeMatrix(text){
    var bytes = toUtf8Bytes(text);
    var ver = 1;
    while(ver <= 6 && (bytes.length + 2) > VER_TABLE[ver].data) ver++;
    if(ver > 6){
      bytes = bytes.slice(0, 134);
      ver = 6;
    }
    var spec = VER_TABLE[ver];
    var size = ver * 4 + 17;

    /* 构造数据位流（Byte 模式 0100 + 8 位长度 + 数据 + 终止符 + 填充字节） */
    var bits = [];
    function pushBits(val, len){
      for(var i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    }
    pushBits(4, 4);
    pushBits(bytes.length, 8);
    for(var b = 0; b < bytes.length; b++) pushBits(bytes[b], 8);
    var capBits = spec.data * 8;
    for(var t = 0; t < 4 && bits.length < capBits; t++) bits.push(0);
    while(bits.length % 8 !== 0) bits.push(0);
    var padBytes = [0xec, 0x11], pi = 0;
    while(bits.length < capBits){ pushBits(padBytes[pi++ & 1], 8); }

    var dataCodewords = [];
    for(var bi = 0; bi < bits.length; bi += 8){
      var val = 0;
      for(var k = 0; k < 8; k++) val = (val << 1) | bits[bi + k];
      dataCodewords.push(val);
    }

    /* 分块与 RS 纠错交织 */
    var blockLen = Math.floor(spec.data / spec.blocks);
    var dBlocks = [], eBlocks = [];
    for(var bl = 0; bl < spec.blocks; bl++){
      var chunk = dataCodewords.slice(bl * blockLen, (bl + 1) * blockLen);
      dBlocks.push(chunk);
      eBlocks.push(rsEncode(chunk, spec.ec));
    }
    var finalCodewords = [];
    for(var di = 0; di < blockLen; di++){
      for(var db = 0; db < spec.blocks; db++) finalCodewords.push(dBlocks[db][di]);
    }
    for(var ei = 0; ei < spec.ec; ei++){
      for(var eb = 0; eb < spec.blocks; eb++) finalCodewords.push(eBlocks[eb][ei]);
    }

    /* 初始化矩阵与功能区标记 */
    var mat = [], isFunc = [];
    for(var r = 0; r < size; r++){
      mat.push(new Array(size));
      isFunc.push(new Array(size));
      for(var c = 0; c < size; c++){ mat[r][c] = 0; isFunc[r][c] = false; }
    }
    function setMod(r, c, v){
      if(r >= 0 && r < size && c >= 0 && c < size){ mat[r][c] = v ? 1 : 0; isFunc[r][c] = true; }
    }
    function drawFinder(tr, tc){
      for(var dr = -1; dr <= 7; dr++){
        for(var dc = -1; dc <= 7; dc++){
          var rr = tr + dr, cc = tc + dc;
          if(rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
          var inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          var dark = inBox && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setMod(rr, cc, dark);
        }
      }
    }
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    /* 定位辅助图形 */
    if(spec.align.length){
      for(var ai = 0; ai < spec.align.length; ai++){
        for(var aj = 0; aj < spec.align.length; aj++){
          var ar = spec.align[ai], ac = spec.align[aj];
          if((ar === 6 && ac === 6) || (ar === 6 && ac === size - 7) || (ar === size - 7 && ac === 6)) continue;
          for(var dr = -2; dr <= 2; dr++){
            for(var dc = -2; dc <= 2; dc++){
              setMod(ar + dr, ac + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
            }
          }
        }
      }
    }

    /* 定时线与暗模块 */
    for(var ti = 8; ti < size - 8; ti++){
      if(!isFunc[6][ti]) setMod(6, ti, ti % 2 === 0);
      if(!isFunc[ti][6]) setMod(ti, 6, ti % 2 === 0);
    }
    setMod(size - 8, 8, 1);

    /* 预留格式信息位（ECC L + Mask 0 => 01000 => BCH 格式串 111011111000100） */
    var fmt = 0x77c4;
    for(var fi = 0; fi < 15; fi++){
      var fbit = (fmt >> (14 - fi)) & 1;
      if(fi < 6) setMod(8, fi, fbit);
      else if(fi === 6) setMod(8, 7, fbit);
      else if(fi === 7) setMod(8, 8, fbit);
      else if(fi === 8) setMod(7, 8, fbit);
      else setMod(14 - fi, 8, fbit);

      if(fi < 8) setMod(size - 1 - fi, 8, fbit);
      else setMod(8, size - 15 + fi, fbit);
    }

    /* 蛇形填充数据并应用 Mask 0: (r + c) % 2 === 0 */
    var allBits = [];
    for(var ci = 0; ci < finalCodewords.length; ci++){
      for(var cb = 7; cb >= 0; cb--) allBits.push((finalCodewords[ci] >> cb) & 1);
    }
    var bitIdx = 0, dir = -1;
    for(var col = size - 1; col > 0; col -= 2){
      if(col === 6) col--;
      for(var step = 0; step < size; step++){
        var row = dir === -1 ? (size - 1 - step) : step;
        for(var dx = 0; dx < 2; dx++){
          var cc = col - dx;
          if(!isFunc[row][cc]){
            var bit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
            if((row + cc) % 2 === 0) bit ^= 1;
            mat[row][cc] = bit;
          }
        }
      }
      dir = -dir;
    }
    return {size: size, matrix: mat};
  }

  function renderQrSvg(text, pxSize){
    var qr = makeMatrix(text);
    var quiet = 3;
    var total = qr.size + quiet * 2;
    var px = pxSize || 180;
    var cmds = [];
    for(var r = 0; r < qr.size; r++){
      var c = 0;
      while(c < qr.size){
        if(!qr.matrix[r][c]){ c++; continue; }
        var start = c;
        while(c < qr.size && qr.matrix[r][c]) c++;
        cmds.push("M" + (start + quiet) + " " + (r + quiet) + "h" + (c - start) + "v1h-" + (c - start) + "z");
      }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + total + ' ' + total + '" width="' + px + '" height="' + px + '" role="img" aria-label="课堂扫码二维码" style="display:block;background:#ffffff;border-radius:12px;border:1px solid #e2e8f0;">' +
      '<rect width="' + total + '" height="' + total + '" fill="#ffffff"/>' +
      '<path d="' + cmds.join("") + '" fill="#0f172a"/>' +
    '</svg>';
  }

  root.ClassFlowQR = {
    makeMatrix: makeMatrix,
    renderQrSvg: renderQrSvg
  };
})(typeof window !== "undefined" ? window : globalThis);
