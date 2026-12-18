var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// node_modules/qrcode/lib/core/utils.js
var require_utils = __commonJS({
  "node_modules/qrcode/lib/core/utils.js"(exports2) {
    var toSJISFunction;
    var CODEWORDS_COUNT = [
      0,
      // Not used
      26,
      44,
      70,
      100,
      134,
      172,
      196,
      242,
      292,
      346,
      404,
      466,
      532,
      581,
      655,
      733,
      815,
      901,
      991,
      1085,
      1156,
      1258,
      1364,
      1474,
      1588,
      1706,
      1828,
      1921,
      2051,
      2185,
      2323,
      2465,
      2611,
      2761,
      2876,
      3034,
      3196,
      3362,
      3532,
      3706
    ];
    exports2.getSymbolSize = function getSymbolSize(version) {
      if (!version) throw new Error('"version" cannot be null or undefined');
      if (version < 1 || version > 40) throw new Error('"version" should be in range from 1 to 40');
      return version * 4 + 17;
    };
    exports2.getSymbolTotalCodewords = function getSymbolTotalCodewords(version) {
      return CODEWORDS_COUNT[version];
    };
    exports2.getBCHDigit = function(data) {
      let digit = 0;
      while (data !== 0) {
        digit++;
        data >>>= 1;
      }
      return digit;
    };
    exports2.setToSJISFunction = function setToSJISFunction(f) {
      if (typeof f !== "function") {
        throw new Error('"toSJISFunc" is not a valid function.');
      }
      toSJISFunction = f;
    };
    exports2.isKanjiModeEnabled = function() {
      return typeof toSJISFunction !== "undefined";
    };
    exports2.toSJIS = function toSJIS(kanji) {
      return toSJISFunction(kanji);
    };
  }
});

// node_modules/qrcode/lib/core/error-correction-level.js
var require_error_correction_level = __commonJS({
  "node_modules/qrcode/lib/core/error-correction-level.js"(exports2) {
    exports2.L = { bit: 1 };
    exports2.M = { bit: 0 };
    exports2.Q = { bit: 3 };
    exports2.H = { bit: 2 };
    function fromString(string) {
      if (typeof string !== "string") {
        throw new Error("Param is not a string");
      }
      const lcStr = string.toLowerCase();
      switch (lcStr) {
        case "l":
        case "low":
          return exports2.L;
        case "m":
        case "medium":
          return exports2.M;
        case "q":
        case "quartile":
          return exports2.Q;
        case "h":
        case "high":
          return exports2.H;
        default:
          throw new Error("Unknown EC Level: " + string);
      }
    }
    exports2.isValid = function isValid(level) {
      return level && typeof level.bit !== "undefined" && level.bit >= 0 && level.bit < 4;
    };
    exports2.from = function from(value, defaultValue) {
      if (exports2.isValid(value)) {
        return value;
      }
      try {
        return fromString(value);
      } catch (e) {
        return defaultValue;
      }
    };
  }
});

// node_modules/qrcode/lib/core/bit-buffer.js
var require_bit_buffer = __commonJS({
  "node_modules/qrcode/lib/core/bit-buffer.js"(exports2, module2) {
    function BitBuffer() {
      this.buffer = [];
      this.length = 0;
    }
    BitBuffer.prototype = {
      get: function(index) {
        const bufIndex = Math.floor(index / 8);
        return (this.buffer[bufIndex] >>> 7 - index % 8 & 1) === 1;
      },
      put: function(num, length) {
        for (let i = 0; i < length; i++) {
          this.putBit((num >>> length - i - 1 & 1) === 1);
        }
      },
      getLengthInBits: function() {
        return this.length;
      },
      putBit: function(bit) {
        const bufIndex = Math.floor(this.length / 8);
        if (this.buffer.length <= bufIndex) {
          this.buffer.push(0);
        }
        if (bit) {
          this.buffer[bufIndex] |= 128 >>> this.length % 8;
        }
        this.length++;
      }
    };
    module2.exports = BitBuffer;
  }
});

// node_modules/qrcode/lib/core/bit-matrix.js
var require_bit_matrix = __commonJS({
  "node_modules/qrcode/lib/core/bit-matrix.js"(exports2, module2) {
    function BitMatrix(size) {
      if (!size || size < 1) {
        throw new Error("BitMatrix size must be defined and greater than 0");
      }
      this.size = size;
      this.data = new Uint8Array(size * size);
      this.reservedBit = new Uint8Array(size * size);
    }
    BitMatrix.prototype.set = function(row, col, value, reserved) {
      const index = row * this.size + col;
      this.data[index] = value;
      if (reserved) this.reservedBit[index] = true;
    };
    BitMatrix.prototype.get = function(row, col) {
      return this.data[row * this.size + col];
    };
    BitMatrix.prototype.xor = function(row, col, value) {
      this.data[row * this.size + col] ^= value;
    };
    BitMatrix.prototype.isReserved = function(row, col) {
      return this.reservedBit[row * this.size + col];
    };
    module2.exports = BitMatrix;
  }
});

// node_modules/qrcode/lib/core/alignment-pattern.js
var require_alignment_pattern = __commonJS({
  "node_modules/qrcode/lib/core/alignment-pattern.js"(exports2) {
    var getSymbolSize = require_utils().getSymbolSize;
    exports2.getRowColCoords = function getRowColCoords(version) {
      if (version === 1) return [];
      const posCount = Math.floor(version / 7) + 2;
      const size = getSymbolSize(version);
      const intervals = size === 145 ? 26 : Math.ceil((size - 13) / (2 * posCount - 2)) * 2;
      const positions = [size - 7];
      for (let i = 1; i < posCount - 1; i++) {
        positions[i] = positions[i - 1] - intervals;
      }
      positions.push(6);
      return positions.reverse();
    };
    exports2.getPositions = function getPositions(version) {
      const coords = [];
      const pos = exports2.getRowColCoords(version);
      const posLength = pos.length;
      for (let i = 0; i < posLength; i++) {
        for (let j = 0; j < posLength; j++) {
          if (i === 0 && j === 0 || // top-left
          i === 0 && j === posLength - 1 || // bottom-left
          i === posLength - 1 && j === 0) {
            continue;
          }
          coords.push([pos[i], pos[j]]);
        }
      }
      return coords;
    };
  }
});

// node_modules/qrcode/lib/core/finder-pattern.js
var require_finder_pattern = __commonJS({
  "node_modules/qrcode/lib/core/finder-pattern.js"(exports2) {
    var getSymbolSize = require_utils().getSymbolSize;
    var FINDER_PATTERN_SIZE = 7;
    exports2.getPositions = function getPositions(version) {
      const size = getSymbolSize(version);
      return [
        // top-left
        [0, 0],
        // top-right
        [size - FINDER_PATTERN_SIZE, 0],
        // bottom-left
        [0, size - FINDER_PATTERN_SIZE]
      ];
    };
  }
});

// node_modules/qrcode/lib/core/mask-pattern.js
var require_mask_pattern = __commonJS({
  "node_modules/qrcode/lib/core/mask-pattern.js"(exports2) {
    exports2.Patterns = {
      PATTERN000: 0,
      PATTERN001: 1,
      PATTERN010: 2,
      PATTERN011: 3,
      PATTERN100: 4,
      PATTERN101: 5,
      PATTERN110: 6,
      PATTERN111: 7
    };
    var PenaltyScores = {
      N1: 3,
      N2: 3,
      N3: 40,
      N4: 10
    };
    exports2.isValid = function isValid(mask) {
      return mask != null && mask !== "" && !isNaN(mask) && mask >= 0 && mask <= 7;
    };
    exports2.from = function from(value) {
      return exports2.isValid(value) ? parseInt(value, 10) : void 0;
    };
    exports2.getPenaltyN1 = function getPenaltyN1(data) {
      const size = data.size;
      let points = 0;
      let sameCountCol = 0;
      let sameCountRow = 0;
      let lastCol = null;
      let lastRow = null;
      for (let row = 0; row < size; row++) {
        sameCountCol = sameCountRow = 0;
        lastCol = lastRow = null;
        for (let col = 0; col < size; col++) {
          let module3 = data.get(row, col);
          if (module3 === lastCol) {
            sameCountCol++;
          } else {
            if (sameCountCol >= 5) points += PenaltyScores.N1 + (sameCountCol - 5);
            lastCol = module3;
            sameCountCol = 1;
          }
          module3 = data.get(col, row);
          if (module3 === lastRow) {
            sameCountRow++;
          } else {
            if (sameCountRow >= 5) points += PenaltyScores.N1 + (sameCountRow - 5);
            lastRow = module3;
            sameCountRow = 1;
          }
        }
        if (sameCountCol >= 5) points += PenaltyScores.N1 + (sameCountCol - 5);
        if (sameCountRow >= 5) points += PenaltyScores.N1 + (sameCountRow - 5);
      }
      return points;
    };
    exports2.getPenaltyN2 = function getPenaltyN2(data) {
      const size = data.size;
      let points = 0;
      for (let row = 0; row < size - 1; row++) {
        for (let col = 0; col < size - 1; col++) {
          const last = data.get(row, col) + data.get(row, col + 1) + data.get(row + 1, col) + data.get(row + 1, col + 1);
          if (last === 4 || last === 0) points++;
        }
      }
      return points * PenaltyScores.N2;
    };
    exports2.getPenaltyN3 = function getPenaltyN3(data) {
      const size = data.size;
      let points = 0;
      let bitsCol = 0;
      let bitsRow = 0;
      for (let row = 0; row < size; row++) {
        bitsCol = bitsRow = 0;
        for (let col = 0; col < size; col++) {
          bitsCol = bitsCol << 1 & 2047 | data.get(row, col);
          if (col >= 10 && (bitsCol === 1488 || bitsCol === 93)) points++;
          bitsRow = bitsRow << 1 & 2047 | data.get(col, row);
          if (col >= 10 && (bitsRow === 1488 || bitsRow === 93)) points++;
        }
      }
      return points * PenaltyScores.N3;
    };
    exports2.getPenaltyN4 = function getPenaltyN4(data) {
      let darkCount = 0;
      const modulesCount = data.data.length;
      for (let i = 0; i < modulesCount; i++) darkCount += data.data[i];
      const k = Math.abs(Math.ceil(darkCount * 100 / modulesCount / 5) - 10);
      return k * PenaltyScores.N4;
    };
    function getMaskAt(maskPattern, i, j) {
      switch (maskPattern) {
        case exports2.Patterns.PATTERN000:
          return (i + j) % 2 === 0;
        case exports2.Patterns.PATTERN001:
          return i % 2 === 0;
        case exports2.Patterns.PATTERN010:
          return j % 3 === 0;
        case exports2.Patterns.PATTERN011:
          return (i + j) % 3 === 0;
        case exports2.Patterns.PATTERN100:
          return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0;
        case exports2.Patterns.PATTERN101:
          return i * j % 2 + i * j % 3 === 0;
        case exports2.Patterns.PATTERN110:
          return (i * j % 2 + i * j % 3) % 2 === 0;
        case exports2.Patterns.PATTERN111:
          return (i * j % 3 + (i + j) % 2) % 2 === 0;
        default:
          throw new Error("bad maskPattern:" + maskPattern);
      }
    }
    exports2.applyMask = function applyMask(pattern, data) {
      const size = data.size;
      for (let col = 0; col < size; col++) {
        for (let row = 0; row < size; row++) {
          if (data.isReserved(row, col)) continue;
          data.xor(row, col, getMaskAt(pattern, row, col));
        }
      }
    };
    exports2.getBestMask = function getBestMask(data, setupFormatFunc) {
      const numPatterns = Object.keys(exports2.Patterns).length;
      let bestPattern = 0;
      let lowerPenalty = Infinity;
      for (let p = 0; p < numPatterns; p++) {
        setupFormatFunc(p);
        exports2.applyMask(p, data);
        const penalty = exports2.getPenaltyN1(data) + exports2.getPenaltyN2(data) + exports2.getPenaltyN3(data) + exports2.getPenaltyN4(data);
        exports2.applyMask(p, data);
        if (penalty < lowerPenalty) {
          lowerPenalty = penalty;
          bestPattern = p;
        }
      }
      return bestPattern;
    };
  }
});

// node_modules/qrcode/lib/core/error-correction-code.js
var require_error_correction_code = __commonJS({
  "node_modules/qrcode/lib/core/error-correction-code.js"(exports2) {
    var ECLevel = require_error_correction_level();
    var EC_BLOCKS_TABLE = [
      // L  M  Q  H
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      2,
      2,
      1,
      2,
      2,
      4,
      1,
      2,
      4,
      4,
      2,
      4,
      4,
      4,
      2,
      4,
      6,
      5,
      2,
      4,
      6,
      6,
      2,
      5,
      8,
      8,
      4,
      5,
      8,
      8,
      4,
      5,
      8,
      11,
      4,
      8,
      10,
      11,
      4,
      9,
      12,
      16,
      4,
      9,
      16,
      16,
      6,
      10,
      12,
      18,
      6,
      10,
      17,
      16,
      6,
      11,
      16,
      19,
      6,
      13,
      18,
      21,
      7,
      14,
      21,
      25,
      8,
      16,
      20,
      25,
      8,
      17,
      23,
      25,
      9,
      17,
      23,
      34,
      9,
      18,
      25,
      30,
      10,
      20,
      27,
      32,
      12,
      21,
      29,
      35,
      12,
      23,
      34,
      37,
      12,
      25,
      34,
      40,
      13,
      26,
      35,
      42,
      14,
      28,
      38,
      45,
      15,
      29,
      40,
      48,
      16,
      31,
      43,
      51,
      17,
      33,
      45,
      54,
      18,
      35,
      48,
      57,
      19,
      37,
      51,
      60,
      19,
      38,
      53,
      63,
      20,
      40,
      56,
      66,
      21,
      43,
      59,
      70,
      22,
      45,
      62,
      74,
      24,
      47,
      65,
      77,
      25,
      49,
      68,
      81
    ];
    var EC_CODEWORDS_TABLE = [
      // L  M  Q  H
      7,
      10,
      13,
      17,
      10,
      16,
      22,
      28,
      15,
      26,
      36,
      44,
      20,
      36,
      52,
      64,
      26,
      48,
      72,
      88,
      36,
      64,
      96,
      112,
      40,
      72,
      108,
      130,
      48,
      88,
      132,
      156,
      60,
      110,
      160,
      192,
      72,
      130,
      192,
      224,
      80,
      150,
      224,
      264,
      96,
      176,
      260,
      308,
      104,
      198,
      288,
      352,
      120,
      216,
      320,
      384,
      132,
      240,
      360,
      432,
      144,
      280,
      408,
      480,
      168,
      308,
      448,
      532,
      180,
      338,
      504,
      588,
      196,
      364,
      546,
      650,
      224,
      416,
      600,
      700,
      224,
      442,
      644,
      750,
      252,
      476,
      690,
      816,
      270,
      504,
      750,
      900,
      300,
      560,
      810,
      960,
      312,
      588,
      870,
      1050,
      336,
      644,
      952,
      1110,
      360,
      700,
      1020,
      1200,
      390,
      728,
      1050,
      1260,
      420,
      784,
      1140,
      1350,
      450,
      812,
      1200,
      1440,
      480,
      868,
      1290,
      1530,
      510,
      924,
      1350,
      1620,
      540,
      980,
      1440,
      1710,
      570,
      1036,
      1530,
      1800,
      570,
      1064,
      1590,
      1890,
      600,
      1120,
      1680,
      1980,
      630,
      1204,
      1770,
      2100,
      660,
      1260,
      1860,
      2220,
      720,
      1316,
      1950,
      2310,
      750,
      1372,
      2040,
      2430
    ];
    exports2.getBlocksCount = function getBlocksCount(version, errorCorrectionLevel) {
      switch (errorCorrectionLevel) {
        case ECLevel.L:
          return EC_BLOCKS_TABLE[(version - 1) * 4 + 0];
        case ECLevel.M:
          return EC_BLOCKS_TABLE[(version - 1) * 4 + 1];
        case ECLevel.Q:
          return EC_BLOCKS_TABLE[(version - 1) * 4 + 2];
        case ECLevel.H:
          return EC_BLOCKS_TABLE[(version - 1) * 4 + 3];
        default:
          return void 0;
      }
    };
    exports2.getTotalCodewordsCount = function getTotalCodewordsCount(version, errorCorrectionLevel) {
      switch (errorCorrectionLevel) {
        case ECLevel.L:
          return EC_CODEWORDS_TABLE[(version - 1) * 4 + 0];
        case ECLevel.M:
          return EC_CODEWORDS_TABLE[(version - 1) * 4 + 1];
        case ECLevel.Q:
          return EC_CODEWORDS_TABLE[(version - 1) * 4 + 2];
        case ECLevel.H:
          return EC_CODEWORDS_TABLE[(version - 1) * 4 + 3];
        default:
          return void 0;
      }
    };
  }
});

// node_modules/qrcode/lib/core/galois-field.js
var require_galois_field = __commonJS({
  "node_modules/qrcode/lib/core/galois-field.js"(exports2) {
    var EXP_TABLE = new Uint8Array(512);
    var LOG_TABLE = new Uint8Array(256);
    (function initTables() {
      let x = 1;
      for (let i = 0; i < 255; i++) {
        EXP_TABLE[i] = x;
        LOG_TABLE[x] = i;
        x <<= 1;
        if (x & 256) {
          x ^= 285;
        }
      }
      for (let i = 255; i < 512; i++) {
        EXP_TABLE[i] = EXP_TABLE[i - 255];
      }
    })();
    exports2.log = function log(n) {
      if (n < 1) throw new Error("log(" + n + ")");
      return LOG_TABLE[n];
    };
    exports2.exp = function exp(n) {
      return EXP_TABLE[n];
    };
    exports2.mul = function mul(x, y) {
      if (x === 0 || y === 0) return 0;
      return EXP_TABLE[LOG_TABLE[x] + LOG_TABLE[y]];
    };
  }
});

// node_modules/qrcode/lib/core/polynomial.js
var require_polynomial = __commonJS({
  "node_modules/qrcode/lib/core/polynomial.js"(exports2) {
    var GF = require_galois_field();
    exports2.mul = function mul(p1, p2) {
      const coeff = new Uint8Array(p1.length + p2.length - 1);
      for (let i = 0; i < p1.length; i++) {
        for (let j = 0; j < p2.length; j++) {
          coeff[i + j] ^= GF.mul(p1[i], p2[j]);
        }
      }
      return coeff;
    };
    exports2.mod = function mod(divident, divisor) {
      let result = new Uint8Array(divident);
      while (result.length - divisor.length >= 0) {
        const coeff = result[0];
        for (let i = 0; i < divisor.length; i++) {
          result[i] ^= GF.mul(divisor[i], coeff);
        }
        let offset = 0;
        while (offset < result.length && result[offset] === 0) offset++;
        result = result.slice(offset);
      }
      return result;
    };
    exports2.generateECPolynomial = function generateECPolynomial(degree) {
      let poly = new Uint8Array([1]);
      for (let i = 0; i < degree; i++) {
        poly = exports2.mul(poly, new Uint8Array([1, GF.exp(i)]));
      }
      return poly;
    };
  }
});

// node_modules/qrcode/lib/core/reed-solomon-encoder.js
var require_reed_solomon_encoder = __commonJS({
  "node_modules/qrcode/lib/core/reed-solomon-encoder.js"(exports2, module2) {
    var Polynomial = require_polynomial();
    function ReedSolomonEncoder(degree) {
      this.genPoly = void 0;
      this.degree = degree;
      if (this.degree) this.initialize(this.degree);
    }
    ReedSolomonEncoder.prototype.initialize = function initialize(degree) {
      this.degree = degree;
      this.genPoly = Polynomial.generateECPolynomial(this.degree);
    };
    ReedSolomonEncoder.prototype.encode = function encode(data) {
      if (!this.genPoly) {
        throw new Error("Encoder not initialized");
      }
      const paddedData = new Uint8Array(data.length + this.degree);
      paddedData.set(data);
      const remainder = Polynomial.mod(paddedData, this.genPoly);
      const start2 = this.degree - remainder.length;
      if (start2 > 0) {
        const buff = new Uint8Array(this.degree);
        buff.set(remainder, start2);
        return buff;
      }
      return remainder;
    };
    module2.exports = ReedSolomonEncoder;
  }
});

// node_modules/qrcode/lib/core/version-check.js
var require_version_check = __commonJS({
  "node_modules/qrcode/lib/core/version-check.js"(exports2) {
    exports2.isValid = function isValid(version) {
      return !isNaN(version) && version >= 1 && version <= 40;
    };
  }
});

// node_modules/qrcode/lib/core/regex.js
var require_regex = __commonJS({
  "node_modules/qrcode/lib/core/regex.js"(exports2) {
    var numeric = "[0-9]+";
    var alphanumeric = "[A-Z $%*+\\-./:]+";
    var kanji = "(?:[u3000-u303F]|[u3040-u309F]|[u30A0-u30FF]|[uFF00-uFFEF]|[u4E00-u9FAF]|[u2605-u2606]|[u2190-u2195]|u203B|[u2010u2015u2018u2019u2025u2026u201Cu201Du2225u2260]|[u0391-u0451]|[u00A7u00A8u00B1u00B4u00D7u00F7])+";
    kanji = kanji.replace(/u/g, "\\u");
    var byte = "(?:(?![A-Z0-9 $%*+\\-./:]|" + kanji + ")(?:.|[\r\n]))+";
    exports2.KANJI = new RegExp(kanji, "g");
    exports2.BYTE_KANJI = new RegExp("[^A-Z0-9 $%*+\\-./:]+", "g");
    exports2.BYTE = new RegExp(byte, "g");
    exports2.NUMERIC = new RegExp(numeric, "g");
    exports2.ALPHANUMERIC = new RegExp(alphanumeric, "g");
    var TEST_KANJI = new RegExp("^" + kanji + "$");
    var TEST_NUMERIC = new RegExp("^" + numeric + "$");
    var TEST_ALPHANUMERIC = new RegExp("^[A-Z0-9 $%*+\\-./:]+$");
    exports2.testKanji = function testKanji(str) {
      return TEST_KANJI.test(str);
    };
    exports2.testNumeric = function testNumeric(str) {
      return TEST_NUMERIC.test(str);
    };
    exports2.testAlphanumeric = function testAlphanumeric(str) {
      return TEST_ALPHANUMERIC.test(str);
    };
  }
});

// node_modules/qrcode/lib/core/mode.js
var require_mode = __commonJS({
  "node_modules/qrcode/lib/core/mode.js"(exports2) {
    var VersionCheck = require_version_check();
    var Regex = require_regex();
    exports2.NUMERIC = {
      id: "Numeric",
      bit: 1 << 0,
      ccBits: [10, 12, 14]
    };
    exports2.ALPHANUMERIC = {
      id: "Alphanumeric",
      bit: 1 << 1,
      ccBits: [9, 11, 13]
    };
    exports2.BYTE = {
      id: "Byte",
      bit: 1 << 2,
      ccBits: [8, 16, 16]
    };
    exports2.KANJI = {
      id: "Kanji",
      bit: 1 << 3,
      ccBits: [8, 10, 12]
    };
    exports2.MIXED = {
      bit: -1
    };
    exports2.getCharCountIndicator = function getCharCountIndicator(mode, version) {
      if (!mode.ccBits) throw new Error("Invalid mode: " + mode);
      if (!VersionCheck.isValid(version)) {
        throw new Error("Invalid version: " + version);
      }
      if (version >= 1 && version < 10) return mode.ccBits[0];
      else if (version < 27) return mode.ccBits[1];
      return mode.ccBits[2];
    };
    exports2.getBestModeForData = function getBestModeForData(dataStr) {
      if (Regex.testNumeric(dataStr)) return exports2.NUMERIC;
      else if (Regex.testAlphanumeric(dataStr)) return exports2.ALPHANUMERIC;
      else if (Regex.testKanji(dataStr)) return exports2.KANJI;
      else return exports2.BYTE;
    };
    exports2.toString = function toString(mode) {
      if (mode && mode.id) return mode.id;
      throw new Error("Invalid mode");
    };
    exports2.isValid = function isValid(mode) {
      return mode && mode.bit && mode.ccBits;
    };
    function fromString(string) {
      if (typeof string !== "string") {
        throw new Error("Param is not a string");
      }
      const lcStr = string.toLowerCase();
      switch (lcStr) {
        case "numeric":
          return exports2.NUMERIC;
        case "alphanumeric":
          return exports2.ALPHANUMERIC;
        case "kanji":
          return exports2.KANJI;
        case "byte":
          return exports2.BYTE;
        default:
          throw new Error("Unknown mode: " + string);
      }
    }
    exports2.from = function from(value, defaultValue) {
      if (exports2.isValid(value)) {
        return value;
      }
      try {
        return fromString(value);
      } catch (e) {
        return defaultValue;
      }
    };
  }
});

// node_modules/qrcode/lib/core/version.js
var require_version = __commonJS({
  "node_modules/qrcode/lib/core/version.js"(exports2) {
    var Utils = require_utils();
    var ECCode = require_error_correction_code();
    var ECLevel = require_error_correction_level();
    var Mode = require_mode();
    var VersionCheck = require_version_check();
    var G18 = 1 << 12 | 1 << 11 | 1 << 10 | 1 << 9 | 1 << 8 | 1 << 5 | 1 << 2 | 1 << 0;
    var G18_BCH = Utils.getBCHDigit(G18);
    function getBestVersionForDataLength(mode, length, errorCorrectionLevel) {
      for (let currentVersion = 1; currentVersion <= 40; currentVersion++) {
        if (length <= exports2.getCapacity(currentVersion, errorCorrectionLevel, mode)) {
          return currentVersion;
        }
      }
      return void 0;
    }
    function getReservedBitsCount(mode, version) {
      return Mode.getCharCountIndicator(mode, version) + 4;
    }
    function getTotalBitsFromDataArray(segments, version) {
      let totalBits = 0;
      segments.forEach(function(data) {
        const reservedBits = getReservedBitsCount(data.mode, version);
        totalBits += reservedBits + data.getBitsLength();
      });
      return totalBits;
    }
    function getBestVersionForMixedData(segments, errorCorrectionLevel) {
      for (let currentVersion = 1; currentVersion <= 40; currentVersion++) {
        const length = getTotalBitsFromDataArray(segments, currentVersion);
        if (length <= exports2.getCapacity(currentVersion, errorCorrectionLevel, Mode.MIXED)) {
          return currentVersion;
        }
      }
      return void 0;
    }
    exports2.from = function from(value, defaultValue) {
      if (VersionCheck.isValid(value)) {
        return parseInt(value, 10);
      }
      return defaultValue;
    };
    exports2.getCapacity = function getCapacity(version, errorCorrectionLevel, mode) {
      if (!VersionCheck.isValid(version)) {
        throw new Error("Invalid QR Code version");
      }
      if (typeof mode === "undefined") mode = Mode.BYTE;
      const totalCodewords = Utils.getSymbolTotalCodewords(version);
      const ecTotalCodewords = ECCode.getTotalCodewordsCount(version, errorCorrectionLevel);
      const dataTotalCodewordsBits = (totalCodewords - ecTotalCodewords) * 8;
      if (mode === Mode.MIXED) return dataTotalCodewordsBits;
      const usableBits = dataTotalCodewordsBits - getReservedBitsCount(mode, version);
      switch (mode) {
        case Mode.NUMERIC:
          return Math.floor(usableBits / 10 * 3);
        case Mode.ALPHANUMERIC:
          return Math.floor(usableBits / 11 * 2);
        case Mode.KANJI:
          return Math.floor(usableBits / 13);
        case Mode.BYTE:
        default:
          return Math.floor(usableBits / 8);
      }
    };
    exports2.getBestVersionForData = function getBestVersionForData(data, errorCorrectionLevel) {
      let seg;
      const ecl = ECLevel.from(errorCorrectionLevel, ECLevel.M);
      if (Array.isArray(data)) {
        if (data.length > 1) {
          return getBestVersionForMixedData(data, ecl);
        }
        if (data.length === 0) {
          return 1;
        }
        seg = data[0];
      } else {
        seg = data;
      }
      return getBestVersionForDataLength(seg.mode, seg.getLength(), ecl);
    };
    exports2.getEncodedBits = function getEncodedBits(version) {
      if (!VersionCheck.isValid(version) || version < 7) {
        throw new Error("Invalid QR Code version");
      }
      let d = version << 12;
      while (Utils.getBCHDigit(d) - G18_BCH >= 0) {
        d ^= G18 << Utils.getBCHDigit(d) - G18_BCH;
      }
      return version << 12 | d;
    };
  }
});

// node_modules/qrcode/lib/core/format-info.js
var require_format_info = __commonJS({
  "node_modules/qrcode/lib/core/format-info.js"(exports2) {
    var Utils = require_utils();
    var G15 = 1 << 10 | 1 << 8 | 1 << 5 | 1 << 4 | 1 << 2 | 1 << 1 | 1 << 0;
    var G15_MASK = 1 << 14 | 1 << 12 | 1 << 10 | 1 << 4 | 1 << 1;
    var G15_BCH = Utils.getBCHDigit(G15);
    exports2.getEncodedBits = function getEncodedBits(errorCorrectionLevel, mask) {
      const data = errorCorrectionLevel.bit << 3 | mask;
      let d = data << 10;
      while (Utils.getBCHDigit(d) - G15_BCH >= 0) {
        d ^= G15 << Utils.getBCHDigit(d) - G15_BCH;
      }
      return (data << 10 | d) ^ G15_MASK;
    };
  }
});

// node_modules/qrcode/lib/core/numeric-data.js
var require_numeric_data = __commonJS({
  "node_modules/qrcode/lib/core/numeric-data.js"(exports2, module2) {
    var Mode = require_mode();
    function NumericData(data) {
      this.mode = Mode.NUMERIC;
      this.data = data.toString();
    }
    NumericData.getBitsLength = function getBitsLength(length) {
      return 10 * Math.floor(length / 3) + (length % 3 ? length % 3 * 3 + 1 : 0);
    };
    NumericData.prototype.getLength = function getLength() {
      return this.data.length;
    };
    NumericData.prototype.getBitsLength = function getBitsLength() {
      return NumericData.getBitsLength(this.data.length);
    };
    NumericData.prototype.write = function write(bitBuffer) {
      let i, group, value;
      for (i = 0; i + 3 <= this.data.length; i += 3) {
        group = this.data.substr(i, 3);
        value = parseInt(group, 10);
        bitBuffer.put(value, 10);
      }
      const remainingNum = this.data.length - i;
      if (remainingNum > 0) {
        group = this.data.substr(i);
        value = parseInt(group, 10);
        bitBuffer.put(value, remainingNum * 3 + 1);
      }
    };
    module2.exports = NumericData;
  }
});

// node_modules/qrcode/lib/core/alphanumeric-data.js
var require_alphanumeric_data = __commonJS({
  "node_modules/qrcode/lib/core/alphanumeric-data.js"(exports2, module2) {
    var Mode = require_mode();
    var ALPHA_NUM_CHARS = [
      "0",
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "A",
      "B",
      "C",
      "D",
      "E",
      "F",
      "G",
      "H",
      "I",
      "J",
      "K",
      "L",
      "M",
      "N",
      "O",
      "P",
      "Q",
      "R",
      "S",
      "T",
      "U",
      "V",
      "W",
      "X",
      "Y",
      "Z",
      " ",
      "$",
      "%",
      "*",
      "+",
      "-",
      ".",
      "/",
      ":"
    ];
    function AlphanumericData(data) {
      this.mode = Mode.ALPHANUMERIC;
      this.data = data;
    }
    AlphanumericData.getBitsLength = function getBitsLength(length) {
      return 11 * Math.floor(length / 2) + 6 * (length % 2);
    };
    AlphanumericData.prototype.getLength = function getLength() {
      return this.data.length;
    };
    AlphanumericData.prototype.getBitsLength = function getBitsLength() {
      return AlphanumericData.getBitsLength(this.data.length);
    };
    AlphanumericData.prototype.write = function write(bitBuffer) {
      let i;
      for (i = 0; i + 2 <= this.data.length; i += 2) {
        let value = ALPHA_NUM_CHARS.indexOf(this.data[i]) * 45;
        value += ALPHA_NUM_CHARS.indexOf(this.data[i + 1]);
        bitBuffer.put(value, 11);
      }
      if (this.data.length % 2) {
        bitBuffer.put(ALPHA_NUM_CHARS.indexOf(this.data[i]), 6);
      }
    };
    module2.exports = AlphanumericData;
  }
});

// node_modules/qrcode/lib/core/byte-data.js
var require_byte_data = __commonJS({
  "node_modules/qrcode/lib/core/byte-data.js"(exports2, module2) {
    var Mode = require_mode();
    function ByteData(data) {
      this.mode = Mode.BYTE;
      if (typeof data === "string") {
        this.data = new TextEncoder().encode(data);
      } else {
        this.data = new Uint8Array(data);
      }
    }
    ByteData.getBitsLength = function getBitsLength(length) {
      return length * 8;
    };
    ByteData.prototype.getLength = function getLength() {
      return this.data.length;
    };
    ByteData.prototype.getBitsLength = function getBitsLength() {
      return ByteData.getBitsLength(this.data.length);
    };
    ByteData.prototype.write = function(bitBuffer) {
      for (let i = 0, l = this.data.length; i < l; i++) {
        bitBuffer.put(this.data[i], 8);
      }
    };
    module2.exports = ByteData;
  }
});

// node_modules/qrcode/lib/core/kanji-data.js
var require_kanji_data = __commonJS({
  "node_modules/qrcode/lib/core/kanji-data.js"(exports2, module2) {
    var Mode = require_mode();
    var Utils = require_utils();
    function KanjiData(data) {
      this.mode = Mode.KANJI;
      this.data = data;
    }
    KanjiData.getBitsLength = function getBitsLength(length) {
      return length * 13;
    };
    KanjiData.prototype.getLength = function getLength() {
      return this.data.length;
    };
    KanjiData.prototype.getBitsLength = function getBitsLength() {
      return KanjiData.getBitsLength(this.data.length);
    };
    KanjiData.prototype.write = function(bitBuffer) {
      let i;
      for (i = 0; i < this.data.length; i++) {
        let value = Utils.toSJIS(this.data[i]);
        if (value >= 33088 && value <= 40956) {
          value -= 33088;
        } else if (value >= 57408 && value <= 60351) {
          value -= 49472;
        } else {
          throw new Error(
            "Invalid SJIS character: " + this.data[i] + "\nMake sure your charset is UTF-8"
          );
        }
        value = (value >>> 8 & 255) * 192 + (value & 255);
        bitBuffer.put(value, 13);
      }
    };
    module2.exports = KanjiData;
  }
});

// node_modules/dijkstrajs/dijkstra.js
var require_dijkstra = __commonJS({
  "node_modules/dijkstrajs/dijkstra.js"(exports2, module2) {
    "use strict";
    var dijkstra = {
      single_source_shortest_paths: function(graph, s, d) {
        var predecessors = {};
        var costs = {};
        costs[s] = 0;
        var open = dijkstra.PriorityQueue.make();
        open.push(s, 0);
        var closest, u, v, cost_of_s_to_u, adjacent_nodes, cost_of_e, cost_of_s_to_u_plus_cost_of_e, cost_of_s_to_v, first_visit;
        while (!open.empty()) {
          closest = open.pop();
          u = closest.value;
          cost_of_s_to_u = closest.cost;
          adjacent_nodes = graph[u] || {};
          for (v in adjacent_nodes) {
            if (adjacent_nodes.hasOwnProperty(v)) {
              cost_of_e = adjacent_nodes[v];
              cost_of_s_to_u_plus_cost_of_e = cost_of_s_to_u + cost_of_e;
              cost_of_s_to_v = costs[v];
              first_visit = typeof costs[v] === "undefined";
              if (first_visit || cost_of_s_to_v > cost_of_s_to_u_plus_cost_of_e) {
                costs[v] = cost_of_s_to_u_plus_cost_of_e;
                open.push(v, cost_of_s_to_u_plus_cost_of_e);
                predecessors[v] = u;
              }
            }
          }
        }
        if (typeof d !== "undefined" && typeof costs[d] === "undefined") {
          var msg = ["Could not find a path from ", s, " to ", d, "."].join("");
          throw new Error(msg);
        }
        return predecessors;
      },
      extract_shortest_path_from_predecessor_list: function(predecessors, d) {
        var nodes = [];
        var u = d;
        var predecessor;
        while (u) {
          nodes.push(u);
          predecessor = predecessors[u];
          u = predecessors[u];
        }
        nodes.reverse();
        return nodes;
      },
      find_path: function(graph, s, d) {
        var predecessors = dijkstra.single_source_shortest_paths(graph, s, d);
        return dijkstra.extract_shortest_path_from_predecessor_list(
          predecessors,
          d
        );
      },
      /**
       * A very naive priority queue implementation.
       */
      PriorityQueue: {
        make: function(opts) {
          var T = dijkstra.PriorityQueue, t = {}, key;
          opts = opts || {};
          for (key in T) {
            if (T.hasOwnProperty(key)) {
              t[key] = T[key];
            }
          }
          t.queue = [];
          t.sorter = opts.sorter || T.default_sorter;
          return t;
        },
        default_sorter: function(a, b) {
          return a.cost - b.cost;
        },
        /**
         * Add a new item to the queue and ensure the highest priority element
         * is at the front of the queue.
         */
        push: function(value, cost) {
          var item = { value, cost };
          this.queue.push(item);
          this.queue.sort(this.sorter);
        },
        /**
         * Return the highest priority element in the queue.
         */
        pop: function() {
          return this.queue.shift();
        },
        empty: function() {
          return this.queue.length === 0;
        }
      }
    };
    if (typeof module2 !== "undefined") {
      module2.exports = dijkstra;
    }
  }
});

// node_modules/qrcode/lib/core/segments.js
var require_segments = __commonJS({
  "node_modules/qrcode/lib/core/segments.js"(exports2) {
    var Mode = require_mode();
    var NumericData = require_numeric_data();
    var AlphanumericData = require_alphanumeric_data();
    var ByteData = require_byte_data();
    var KanjiData = require_kanji_data();
    var Regex = require_regex();
    var Utils = require_utils();
    var dijkstra = require_dijkstra();
    function getStringByteLength(str) {
      return unescape(encodeURIComponent(str)).length;
    }
    function getSegments(regex, mode, str) {
      const segments = [];
      let result;
      while ((result = regex.exec(str)) !== null) {
        segments.push({
          data: result[0],
          index: result.index,
          mode,
          length: result[0].length
        });
      }
      return segments;
    }
    function getSegmentsFromString(dataStr) {
      const numSegs = getSegments(Regex.NUMERIC, Mode.NUMERIC, dataStr);
      const alphaNumSegs = getSegments(Regex.ALPHANUMERIC, Mode.ALPHANUMERIC, dataStr);
      let byteSegs;
      let kanjiSegs;
      if (Utils.isKanjiModeEnabled()) {
        byteSegs = getSegments(Regex.BYTE, Mode.BYTE, dataStr);
        kanjiSegs = getSegments(Regex.KANJI, Mode.KANJI, dataStr);
      } else {
        byteSegs = getSegments(Regex.BYTE_KANJI, Mode.BYTE, dataStr);
        kanjiSegs = [];
      }
      const segs = numSegs.concat(alphaNumSegs, byteSegs, kanjiSegs);
      return segs.sort(function(s1, s2) {
        return s1.index - s2.index;
      }).map(function(obj) {
        return {
          data: obj.data,
          mode: obj.mode,
          length: obj.length
        };
      });
    }
    function getSegmentBitsLength(length, mode) {
      switch (mode) {
        case Mode.NUMERIC:
          return NumericData.getBitsLength(length);
        case Mode.ALPHANUMERIC:
          return AlphanumericData.getBitsLength(length);
        case Mode.KANJI:
          return KanjiData.getBitsLength(length);
        case Mode.BYTE:
          return ByteData.getBitsLength(length);
      }
    }
    function mergeSegments(segs) {
      return segs.reduce(function(acc, curr) {
        const prevSeg = acc.length - 1 >= 0 ? acc[acc.length - 1] : null;
        if (prevSeg && prevSeg.mode === curr.mode) {
          acc[acc.length - 1].data += curr.data;
          return acc;
        }
        acc.push(curr);
        return acc;
      }, []);
    }
    function buildNodes(segs) {
      const nodes = [];
      for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        switch (seg.mode) {
          case Mode.NUMERIC:
            nodes.push([
              seg,
              { data: seg.data, mode: Mode.ALPHANUMERIC, length: seg.length },
              { data: seg.data, mode: Mode.BYTE, length: seg.length }
            ]);
            break;
          case Mode.ALPHANUMERIC:
            nodes.push([
              seg,
              { data: seg.data, mode: Mode.BYTE, length: seg.length }
            ]);
            break;
          case Mode.KANJI:
            nodes.push([
              seg,
              { data: seg.data, mode: Mode.BYTE, length: getStringByteLength(seg.data) }
            ]);
            break;
          case Mode.BYTE:
            nodes.push([
              { data: seg.data, mode: Mode.BYTE, length: getStringByteLength(seg.data) }
            ]);
        }
      }
      return nodes;
    }
    function buildGraph(nodes, version) {
      const table = {};
      const graph = { start: {} };
      let prevNodeIds = ["start"];
      for (let i = 0; i < nodes.length; i++) {
        const nodeGroup = nodes[i];
        const currentNodeIds = [];
        for (let j = 0; j < nodeGroup.length; j++) {
          const node = nodeGroup[j];
          const key = "" + i + j;
          currentNodeIds.push(key);
          table[key] = { node, lastCount: 0 };
          graph[key] = {};
          for (let n = 0; n < prevNodeIds.length; n++) {
            const prevNodeId = prevNodeIds[n];
            if (table[prevNodeId] && table[prevNodeId].node.mode === node.mode) {
              graph[prevNodeId][key] = getSegmentBitsLength(table[prevNodeId].lastCount + node.length, node.mode) - getSegmentBitsLength(table[prevNodeId].lastCount, node.mode);
              table[prevNodeId].lastCount += node.length;
            } else {
              if (table[prevNodeId]) table[prevNodeId].lastCount = node.length;
              graph[prevNodeId][key] = getSegmentBitsLength(node.length, node.mode) + 4 + Mode.getCharCountIndicator(node.mode, version);
            }
          }
        }
        prevNodeIds = currentNodeIds;
      }
      for (let n = 0; n < prevNodeIds.length; n++) {
        graph[prevNodeIds[n]].end = 0;
      }
      return { map: graph, table };
    }
    function buildSingleSegment(data, modesHint) {
      let mode;
      const bestMode = Mode.getBestModeForData(data);
      mode = Mode.from(modesHint, bestMode);
      if (mode !== Mode.BYTE && mode.bit < bestMode.bit) {
        throw new Error('"' + data + '" cannot be encoded with mode ' + Mode.toString(mode) + ".\n Suggested mode is: " + Mode.toString(bestMode));
      }
      if (mode === Mode.KANJI && !Utils.isKanjiModeEnabled()) {
        mode = Mode.BYTE;
      }
      switch (mode) {
        case Mode.NUMERIC:
          return new NumericData(data);
        case Mode.ALPHANUMERIC:
          return new AlphanumericData(data);
        case Mode.KANJI:
          return new KanjiData(data);
        case Mode.BYTE:
          return new ByteData(data);
      }
    }
    exports2.fromArray = function fromArray(array) {
      return array.reduce(function(acc, seg) {
        if (typeof seg === "string") {
          acc.push(buildSingleSegment(seg, null));
        } else if (seg.data) {
          acc.push(buildSingleSegment(seg.data, seg.mode));
        }
        return acc;
      }, []);
    };
    exports2.fromString = function fromString(data, version) {
      const segs = getSegmentsFromString(data, Utils.isKanjiModeEnabled());
      const nodes = buildNodes(segs);
      const graph = buildGraph(nodes, version);
      const path = dijkstra.find_path(graph.map, "start", "end");
      const optimizedSegs = [];
      for (let i = 1; i < path.length - 1; i++) {
        optimizedSegs.push(graph.table[path[i]].node);
      }
      return exports2.fromArray(mergeSegments(optimizedSegs));
    };
    exports2.rawSplit = function rawSplit(data) {
      return exports2.fromArray(
        getSegmentsFromString(data, Utils.isKanjiModeEnabled())
      );
    };
  }
});

// node_modules/qrcode/lib/core/qrcode.js
var require_qrcode = __commonJS({
  "node_modules/qrcode/lib/core/qrcode.js"(exports2) {
    var Utils = require_utils();
    var ECLevel = require_error_correction_level();
    var BitBuffer = require_bit_buffer();
    var BitMatrix = require_bit_matrix();
    var AlignmentPattern = require_alignment_pattern();
    var FinderPattern = require_finder_pattern();
    var MaskPattern = require_mask_pattern();
    var ECCode = require_error_correction_code();
    var ReedSolomonEncoder = require_reed_solomon_encoder();
    var Version = require_version();
    var FormatInfo = require_format_info();
    var Mode = require_mode();
    var Segments = require_segments();
    function setupFinderPattern(matrix, version) {
      const size = matrix.size;
      const pos = FinderPattern.getPositions(version);
      for (let i = 0; i < pos.length; i++) {
        const row = pos[i][0];
        const col = pos[i][1];
        for (let r = -1; r <= 7; r++) {
          if (row + r <= -1 || size <= row + r) continue;
          for (let c = -1; c <= 7; c++) {
            if (col + c <= -1 || size <= col + c) continue;
            if (r >= 0 && r <= 6 && (c === 0 || c === 6) || c >= 0 && c <= 6 && (r === 0 || r === 6) || r >= 2 && r <= 4 && c >= 2 && c <= 4) {
              matrix.set(row + r, col + c, true, true);
            } else {
              matrix.set(row + r, col + c, false, true);
            }
          }
        }
      }
    }
    function setupTimingPattern(matrix) {
      const size = matrix.size;
      for (let r = 8; r < size - 8; r++) {
        const value = r % 2 === 0;
        matrix.set(r, 6, value, true);
        matrix.set(6, r, value, true);
      }
    }
    function setupAlignmentPattern(matrix, version) {
      const pos = AlignmentPattern.getPositions(version);
      for (let i = 0; i < pos.length; i++) {
        const row = pos[i][0];
        const col = pos[i][1];
        for (let r = -2; r <= 2; r++) {
          for (let c = -2; c <= 2; c++) {
            if (r === -2 || r === 2 || c === -2 || c === 2 || r === 0 && c === 0) {
              matrix.set(row + r, col + c, true, true);
            } else {
              matrix.set(row + r, col + c, false, true);
            }
          }
        }
      }
    }
    function setupVersionInfo(matrix, version) {
      const size = matrix.size;
      const bits = Version.getEncodedBits(version);
      let row, col, mod;
      for (let i = 0; i < 18; i++) {
        row = Math.floor(i / 3);
        col = i % 3 + size - 8 - 3;
        mod = (bits >> i & 1) === 1;
        matrix.set(row, col, mod, true);
        matrix.set(col, row, mod, true);
      }
    }
    function setupFormatInfo(matrix, errorCorrectionLevel, maskPattern) {
      const size = matrix.size;
      const bits = FormatInfo.getEncodedBits(errorCorrectionLevel, maskPattern);
      let i, mod;
      for (i = 0; i < 15; i++) {
        mod = (bits >> i & 1) === 1;
        if (i < 6) {
          matrix.set(i, 8, mod, true);
        } else if (i < 8) {
          matrix.set(i + 1, 8, mod, true);
        } else {
          matrix.set(size - 15 + i, 8, mod, true);
        }
        if (i < 8) {
          matrix.set(8, size - i - 1, mod, true);
        } else if (i < 9) {
          matrix.set(8, 15 - i - 1 + 1, mod, true);
        } else {
          matrix.set(8, 15 - i - 1, mod, true);
        }
      }
      matrix.set(size - 8, 8, 1, true);
    }
    function setupData(matrix, data) {
      const size = matrix.size;
      let inc = -1;
      let row = size - 1;
      let bitIndex = 7;
      let byteIndex = 0;
      for (let col = size - 1; col > 0; col -= 2) {
        if (col === 6) col--;
        while (true) {
          for (let c = 0; c < 2; c++) {
            if (!matrix.isReserved(row, col - c)) {
              let dark = false;
              if (byteIndex < data.length) {
                dark = (data[byteIndex] >>> bitIndex & 1) === 1;
              }
              matrix.set(row, col - c, dark);
              bitIndex--;
              if (bitIndex === -1) {
                byteIndex++;
                bitIndex = 7;
              }
            }
          }
          row += inc;
          if (row < 0 || size <= row) {
            row -= inc;
            inc = -inc;
            break;
          }
        }
      }
    }
    function createData(version, errorCorrectionLevel, segments) {
      const buffer = new BitBuffer();
      segments.forEach(function(data) {
        buffer.put(data.mode.bit, 4);
        buffer.put(data.getLength(), Mode.getCharCountIndicator(data.mode, version));
        data.write(buffer);
      });
      const totalCodewords = Utils.getSymbolTotalCodewords(version);
      const ecTotalCodewords = ECCode.getTotalCodewordsCount(version, errorCorrectionLevel);
      const dataTotalCodewordsBits = (totalCodewords - ecTotalCodewords) * 8;
      if (buffer.getLengthInBits() + 4 <= dataTotalCodewordsBits) {
        buffer.put(0, 4);
      }
      while (buffer.getLengthInBits() % 8 !== 0) {
        buffer.putBit(0);
      }
      const remainingByte = (dataTotalCodewordsBits - buffer.getLengthInBits()) / 8;
      for (let i = 0; i < remainingByte; i++) {
        buffer.put(i % 2 ? 17 : 236, 8);
      }
      return createCodewords(buffer, version, errorCorrectionLevel);
    }
    function createCodewords(bitBuffer, version, errorCorrectionLevel) {
      const totalCodewords = Utils.getSymbolTotalCodewords(version);
      const ecTotalCodewords = ECCode.getTotalCodewordsCount(version, errorCorrectionLevel);
      const dataTotalCodewords = totalCodewords - ecTotalCodewords;
      const ecTotalBlocks = ECCode.getBlocksCount(version, errorCorrectionLevel);
      const blocksInGroup2 = totalCodewords % ecTotalBlocks;
      const blocksInGroup1 = ecTotalBlocks - blocksInGroup2;
      const totalCodewordsInGroup1 = Math.floor(totalCodewords / ecTotalBlocks);
      const dataCodewordsInGroup1 = Math.floor(dataTotalCodewords / ecTotalBlocks);
      const dataCodewordsInGroup2 = dataCodewordsInGroup1 + 1;
      const ecCount = totalCodewordsInGroup1 - dataCodewordsInGroup1;
      const rs = new ReedSolomonEncoder(ecCount);
      let offset = 0;
      const dcData = new Array(ecTotalBlocks);
      const ecData = new Array(ecTotalBlocks);
      let maxDataSize = 0;
      const buffer = new Uint8Array(bitBuffer.buffer);
      for (let b = 0; b < ecTotalBlocks; b++) {
        const dataSize = b < blocksInGroup1 ? dataCodewordsInGroup1 : dataCodewordsInGroup2;
        dcData[b] = buffer.slice(offset, offset + dataSize);
        ecData[b] = rs.encode(dcData[b]);
        offset += dataSize;
        maxDataSize = Math.max(maxDataSize, dataSize);
      }
      const data = new Uint8Array(totalCodewords);
      let index = 0;
      let i, r;
      for (i = 0; i < maxDataSize; i++) {
        for (r = 0; r < ecTotalBlocks; r++) {
          if (i < dcData[r].length) {
            data[index++] = dcData[r][i];
          }
        }
      }
      for (i = 0; i < ecCount; i++) {
        for (r = 0; r < ecTotalBlocks; r++) {
          data[index++] = ecData[r][i];
        }
      }
      return data;
    }
    function createSymbol(data, version, errorCorrectionLevel, maskPattern) {
      let segments;
      if (Array.isArray(data)) {
        segments = Segments.fromArray(data);
      } else if (typeof data === "string") {
        let estimatedVersion = version;
        if (!estimatedVersion) {
          const rawSegments = Segments.rawSplit(data);
          estimatedVersion = Version.getBestVersionForData(rawSegments, errorCorrectionLevel);
        }
        segments = Segments.fromString(data, estimatedVersion || 40);
      } else {
        throw new Error("Invalid data");
      }
      const bestVersion = Version.getBestVersionForData(segments, errorCorrectionLevel);
      if (!bestVersion) {
        throw new Error("The amount of data is too big to be stored in a QR Code");
      }
      if (!version) {
        version = bestVersion;
      } else if (version < bestVersion) {
        throw new Error(
          "\nThe chosen QR Code version cannot contain this amount of data.\nMinimum version required to store current data is: " + bestVersion + ".\n"
        );
      }
      const dataBits = createData(version, errorCorrectionLevel, segments);
      const moduleCount = Utils.getSymbolSize(version);
      const modules = new BitMatrix(moduleCount);
      setupFinderPattern(modules, version);
      setupTimingPattern(modules);
      setupAlignmentPattern(modules, version);
      setupFormatInfo(modules, errorCorrectionLevel, 0);
      if (version >= 7) {
        setupVersionInfo(modules, version);
      }
      setupData(modules, dataBits);
      if (isNaN(maskPattern)) {
        maskPattern = MaskPattern.getBestMask(
          modules,
          setupFormatInfo.bind(null, modules, errorCorrectionLevel)
        );
      }
      MaskPattern.applyMask(maskPattern, modules);
      setupFormatInfo(modules, errorCorrectionLevel, maskPattern);
      return {
        modules,
        version,
        errorCorrectionLevel,
        maskPattern,
        segments
      };
    }
    exports2.create = function create(data, options) {
      if (typeof data === "undefined" || data === "") {
        throw new Error("No input text");
      }
      let errorCorrectionLevel = ECLevel.M;
      let version;
      let mask;
      if (typeof options !== "undefined") {
        errorCorrectionLevel = ECLevel.from(options.errorCorrectionLevel, ECLevel.M);
        version = Version.from(options.version);
        mask = MaskPattern.from(options.maskPattern);
        if (options.toSJISFunc) {
          Utils.setToSJISFunction(options.toSJISFunc);
        }
      }
      return createSymbol(data, version, errorCorrectionLevel, mask);
    };
  }
});

// local.js
var local_exports = {};
__export(local_exports, {
  database: () => database,
  start: () => start
});
module.exports = __toCommonJS(local_exports);
var import_node_sqlite = require("node:sqlite");
var import_node_http = require("node:http");
var import_node_os = require("node:os");

// app.js
var import_qrcode = __toESM(require_qrcode(), 1);

// client.js
function client() {
  const $ = (id2) => document.getElementById(id2), esc = (v) => String(v ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const date = (t) => new Date(t).toLocaleString("zh-CN", { hour12: false }), clock = (t) => date(t).split(" ").pop();
  const random = () => Array.from(
    crypto.getRandomValues(new Uint8Array(18)),
    (x) => x.toString(16).padStart(2, "0")
  ).join("");
  const join = new URLSearchParams(location.search).get("join"), teacher = !join;
  let id = join, auth = {}, data, tab = teacher ? "考勤" : "答题", timer, previous = "", pending = false, toast, delay = 3e3;
  function say(x) {
    $("msg").textContent = x;
    clearTimeout(toast);
    toast = setTimeout(() => $("msg").textContent = "", 4e3);
  }
  async function api(op, args = {}) {
    const r = await fetch("/v3/" + op + "?r=" + random(), {
      cache: "no-store",
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...auth, ...args }),
      signal: AbortSignal.timeout(12e3)
    });
    const v = await r.json();
    if (!r.ok) throw Error(v);
    return v;
  }
  const hero = (a, b) => `<div class=hero><svg viewBox="0 0 360 180"><circle cx="200" cy="100" r="132" fill="#ffffff0b"/><circle cx="200" cy="100" r="100" stroke="#ffffff25" fill="none"/><g transform="translate(35,4) rotate(-9 160 90)"><path d="M80 82V124Q158 175 236 124V82" fill="#92b1ff"/><path d="M30 73L158 19L290 73L158 130Z" fill="#edf4ff"/><path d="M158 73L262 90V133" stroke="#febf54" stroke-width="6" fill="none"/><circle cx="262" cy="135" r="9" fill="#ffca67"/></g><path d="M65 12v28m-14-14h28M325 95v22m-11-11h22" stroke="#92e8ff" stroke-width="4"/></svg><h1>${esc(a)}</h1><p>${esc(b)}</p></div>`;
  function parse() {
    const lines = $("people").value.replace(/^\uFEFF/, "").split(/\r?\n/), seen = /* @__PURE__ */ new Set(), result = [];
    lines.forEach((s, i) => {
      if (!s.trim()) return;
      const [num, name, ...rest] = s.trim().split(/\s*[,，\t]\s*|\s+/);
      if (!result.length && num === "学号" && name === "姓名") return;
      if (rest.length || !/^\w[\w-]{0,31}$/.test(num) || !name || name.length > 32 || seen.has(num.toUpperCase()))
        throw Error("名单第 " + (i + 1) + " 行格式错误或学号重复");
      seen.add(num.toUpperCase());
      result.push({ num, name });
    });
    if (result.length > 500) throw Error("最多 500 人");
    return result;
  }
  async function home() {
    id = null;
    clearTimeout(timer);
    $("room").hidden = true;
    $("home").hidden = false;
    $("home").innerHTML = hero("我的课堂", "发起签到，和学生一起进入互动课堂。") + `<div class=grid><section class=card><div class=row><h2>课堂记录</h2><small id=total></small></div><div id=list>正在同步…</div></section><section class=card><h2>新建课堂</h2><form id=create><label>课程名称<input required maxlength=50 id=course placeholder="例如：信息系统分析与设计"></label><label>扫码签到时长<select id=duration>${[2, 5, 10, 15, 30, 60].map((x) => "<option " + (x === 10 ? "selected" : "") + " value=" + x + ">" + x + " 分钟</option>").join("")}</select></label><details><summary>导入学生名单（可选）</summary><small>仅限名单内学生签到。支持 UTF-8 CSV 或粘贴两列。</small><input type=file accept=".csv,.txt" id=file><textarea id=people rows=4 placeholder="学号,姓名&#10;001,张同学"></textarea><small id=preview></small></details><button class="blue wide">创建并发起签到</button></form><p style="margin-top:18px">持有管理链接即可查看名单。请保密并隐藏地址栏。局域网 HTTP 仅限可信网络与模拟数据。</p><button id=save>复制管理链接</button></section></div>`;
    $("save").onclick = () => copy(location.href);
    $("people").oninput = () => {
      try {
        $("preview").textContent = "有效名单 " + parse().length + " 人";
      } catch (e) {
        $("preview").textContent = e.message;
      }
    };
    $("file").onchange = async () => {
      if ($("file").files[0]) {
        $("people").value = await $("file").files[0].text();
        $("people").oninput();
      }
    };
    $("create").onsubmit = async (e) => {
      e.preventDefault();
      const btn = e.submitter;
      btn.disabled = true;
      try {
        const r = await api("create", {
          title: $("course").value,
          minutes: +$("duration").value,
          roster: parse()
        });
        enter(r.id);
      } catch (e2) {
        say(e2.message);
      } finally {
        btn.disabled = false;
      }
    };
    const courses = await api("courses");
    if (!$("list")) return;
    $("total").textContent = courses.length + " 次课堂";
    $("list").innerHTML = courses.map(
      (c) => `<button class=course data-room="${c.id}"><div>${esc(c.title)}<br><small>${date(c.started)}</small></div><span class=pill>${c.finished ? "已结束" : c.ends > Date.now() ? "签到中" : "查看课堂"}</span></button>`
    ).join("") || "<div class=empty>还没有课堂记录<br><small>创建第一堂课后，学生即可扫码加入</small></div>";
  }
  async function student() {
    $("role").textContent = "学生端";
    $("back").hidden = $("finish").hidden = true;
    $("home").className = "mobile";
    $("room").className = "mobile";
    const saved = localStorage["class-" + id];
    if (saved) {
      auth = JSON.parse(saved);
      enter(id);
      return;
    }
    try {
      const info = await api("info");
      $("home").innerHTML = hero(info.title, "学生签到") + `<form class=card id=enroll><label>姓名<input required maxlength=32 id=nameBox></label><label>学号<input required id=num maxlength=32></label><p>教师可查看姓名、学号、作答与发言。签到后请留在当前浏览器参与课堂。</p><button class="blue wide">签到并进入课堂</button></form>`;
      $("enroll").onsubmit = async (e) => {
        e.preventDefault();
        e.submitter.disabled = true;
        try {
          auth = { num: $("num").value.trim(), token: random() };
          await api("join", { name: $("nameBox").value.trim() });
          localStorage["class-" + id] = JSON.stringify(auth);
          say("签到成功");
          enter(id);
        } catch (err) {
          say(err.message);
          e.submitter.disabled = false;
        }
      };
    } catch (e) {
      $("home").innerHTML = "<section class=card>" + esc(e.message) + "</section>";
    }
  }
  function enter(room) {
    id = room;
    data = null;
    previous = "";
    tab = teacher ? "考勤" : "答题";
    delete $("formArea").dataset.template;
    $("home").hidden = true;
    $("room").hidden = false;
    for (const x of ["title", "stats", "notice", "panel", "tabs", "formArea"])
      $(x).innerHTML = "";
    poll();
  }
  async function poll() {
    clearTimeout(timer);
    const room = id;
    if (!room) return;
    try {
      const d = await api("state");
      if (room !== id) return;
      data = d;
      delay = 3e3;
      $("status").textContent = (teacher ? "" : "已签到 · ") + (d.finished ? "课堂已结束" : "同步于 " + clock(Date.now()));
      $("title").textContent = d.title;
      $("finish").hidden = !teacher || !!d.finished;
      if (!teacher && d.finished) {
        $("room").innerHTML = hero(d.title, "课堂已结束，感谢参与。");
        return;
      }
      const sig = JSON.stringify({ ...d, now: 0, qr: null }) + tab + (d.ends > d.now);
      if (previous !== sig) {
        render();
        previous = sig;
      }
    } catch (e) {
      delay = Math.min(3e4, delay * 2);
      $("status").textContent = "同步失败，正在重试 · " + e.message;
    }
    if (id === room) timer = setTimeout(poll, delay);
  }
  function draw(el) {
    const n = data.size;
    el.width = el.height = (n + 8) * 8;
    const ctx = el.getContext("2d");
    ctx.fillStyle = "#102240";
    data.qr.forEach((v, i) => {
      if (v) ctx.fillRect((i % n + 4) * 8, (Math.floor(i / n) + 4) * 8, 8, 8);
    });
  }
  function remaining() {
    if (!$("timer")) return;
    const t = Math.max(
      0,
      Math.ceil((data.ends - data.now - (Date.now() - sync)) / 1e3)
    );
    $("timer").textContent = "剩余 " + Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0");
  }
  let sync = 0;
  setInterval(remaining, 500);
  const card = (title, body) => "<section class=card><h2>" + title + "</h2>" + body + "</section>";
  const empty = (s) => "<div class=empty>" + s + "</div>";
  const stat = (a, b) => "<div><small>" + a + "</small><b class=num>" + b + "</b></div>";
  const abc = "ABCDEF";
  const action = (op, text, cls = "") => `<button class="${cls}" data-op="${op}">${text}</button>`;
  function render() {
    const d = data, { rows, roster, quizzes, calls, finished } = d;
    const last = quizzes.at(-1), open = last && !last.closed;
    $("notice").innerHTML = d.called ? card(
      "轮到你了",
      "老师在 " + clock(d.called) + " 点到了你，请准备回答。"
    ) : "";
    if (teacher)
      $("stats").innerHTML = '<div class="card row">' + stat("已签到", rows.length) + stat("未签到", roster.length ? roster.length - rows.length : "—") + stat("随堂题", quizzes.length) + stat("点名次数", calls.length) + "</div>";
    $("tabs").innerHTML = (teacher ? ["考勤", "答题", "点名", "讨论", "报告"] : ["答题", "讨论"]).map(
      (x) => `<button data-tab="${x}" class="${tab === x ? "active" : ""}">${x}${open && x === "答题" ? " · 进行中" : ""}</button>`
    ).join("");
    let panel = "", form = "";
    const label = (n) => esc(rows.find((r) => r.num === n)?.name) + " · " + esc(n);
    if (tab === "考勤") {
      const active = d.ends > d.now && !finished;
      const absent = roster.filter((r) => !rows.some((x) => x.num === r.num));
      panel = "<div class=grid>" + card(
        "签到名单",
        rows.map(
          (r) => `<div class="record row">${label(r.num)}<small>${clock(r.ts)}</small></div>`
        ).join("") || empty("等待学生扫码签到")
      ) + "<div>" + card(
        active ? "扫码加入" : "签到已关闭",
        active ? `<div class=center><canvas id=qr></canvas><div id=timer></div><p>${d.link.startsWith("http:") ? "手机连接同一局域网，在系统浏览器打开" : "使用手机相机扫码加入"}</p><p style="overflow-wrap:anywhere"><b>${esc(d.shortLink)}</b></p></div><div class=row>${action("screen", "全屏投码", "blue")}${action("copy", "学生链接")}${action("close", "停止签到")}</div>` : "<p>已签到学生可继续参与，直到教师结束课堂。</p>"
      ) + (absent.length ? card(
        "未签到",
        absent.map((r) => esc(r.name) + " · " + esc(r.num)).join("<br>")
      ) : "") + "</div></div>";
    }
    if (tab === "点名")
      panel = card(
        "公平点名",
        "<p>优先从已签到且被点次数最少的同学中随机抽取。</p><div class=center><h1>" + (calls.length ? label(calls.at(-1).num) : "等待抽取") + "</h1>" + (!finished ? action("call", "随机点名", "blue") : "") + "</div>"
      ) + card(
        "点名记录",
        calls.slice().reverse().map(
          (c) => '<div class="record row">' + label(c.num) + "<small>" + clock(c.ts) + " · 候选 " + c.val.pool.length + " 人 · 种子 " + c.val.seed + "</small></div>"
        ).join("") || empty("暂无记录")
      );
    if (tab === "答题") {
      if (teacher && !finished && !open)
        form = `<form class=card id=quiz><h2>发布单选题</h2><input required id=question maxlength=300 placeholder="输入题干"><label>选项（每行一个，2 至 6 项）<textarea required id=options rows=3 placeholder="选项一&#10;选项二"></textarea></label><label>正确答案<select id=correct>${[...abc].map((x, i) => "<option value=" + i + ">" + x + "</option>").join("")}</select></label><button class=blue>发布题目</button></form>`;
      panel = quizzes.slice().reverse().map((q) => {
        const total = q.answers?.length;
        return card(
          esc(q.question),
          "<p>" + (q.closed ? "已收题" : "作答中") + (teacher ? " · " + (total ? total + " 人已答 · 正确率 " + percent(
            q.answers.filter((a) => a.choice === q.correct).length,
            total
          ) : "暂无作答") : "") + "</p>" + q.options.map((x, i) => {
            const count = q.answers?.filter(
              (a) => a.choice === i
            ).length;
            const txt = abc[i] + "　" + esc(x);
            if (teacher)
              return "<div class=row><span>" + txt + (i === q.correct ? " ✓" : "") + "</span><b>" + count + " 人 · " + percent(count, total) + ' </b></div><div class=bar><div style="width:' + 100 * count / (total || 1) + '%"></div></div>';
            return `<button data-choice="${i}" data-uid="${q.uid}" class="wide ${i === q.correct ? "correct" : i === q.mine ? "active" : ""}" ${q.closed || q.mine != null ? "disabled" : ""}>${txt}</button>`;
          }).join("") + (teacher ? q.closed ? "" : action("stop", "收题并公布答案", "blue") : `<p>${q.mine != null ? "已提交 " + abc[q.mine] : "未作答"} ${q.closed ? " · 正确答案 " + abc[q.correct] : ""}</p>`)
        );
      }).join("") || (!teacher ? card("随堂答题", empty("已签到，等待老师发布题目")) : "");
    }
    if (tab === "答题" && teacher && quizzes.length)
      panel = action("quizCSV", "导出逐题统计 CSV", "wide") + panel;
    if (tab === "讨论") {
      if (!finished)
        form = '<form class=card id=chat><input id=message required maxlength=160 placeholder="发送课堂提问或讨论"><button class=blue>发送</button></form>';
      panel = card(
        "课堂讨论",
        d.chat.slice().reverse().map(
          (x) => "<div class=record><small>" + esc(x.by) + " · " + clock(x.ts) + "</small><div>" + esc(x.text) + "</div></div>"
        ).join("") || empty("还没有发言")
      );
    }
    if (tab === "报告") {
      const a = summary();
      panel = card(
        "学情概览",
        "<div class=row>" + stat(
          "签到率",
          roster.length ? Math.round(rows.length / roster.length * 100) + "%" : "—"
        ) + stat("作答数", a.answers) + stat("答对数", a.correct) + stat(
          "正确率",
          a.answers ? Math.round(a.correct / a.answers * 100) + "%" : "—"
        ) + "</div><p>正确率按已提交答案计算。完整名单仅供教师保存。</p><div class=row>" + action("csv", "导出成绩 CSV", "blue") + action("json", "导出课堂详情") + action("archive", "下载脱敏归档数据") + "</div>"
      ) + card(
        "个人表现",
        results().map(
          (r) => '<div class="record row">' + esc(r[1]) + " · " + esc(r[0]) + "<small>" + r[2] + " · 答对 " + r[4] + "/" + r[3] + " · 点名 " + r[5] + "</small></div>"
        ).join("") || empty("暂无记录")
      );
    }
    if ($("formArea").dataset.template !== form) {
      $("formArea").innerHTML = form;
      $("formArea").dataset.template = form;
    }
    $("panel").innerHTML = panel;
    if ($("qr")) {
      draw($("qr"));
      sync = Date.now();
      remaining();
    } else document.querySelector("dialog").close?.();
  }
  function percent(n, d) {
    return d ? (100 * n / d).toFixed(1) + "%" : "—";
  }
  function results() {
    return (data.roster.length ? data.roster : data.rows).map((r) => {
      const answers = data.quizzes.filter(
        (q) => q.answers.some((a) => a.num === r.num)
      );
      const mark = data.rows.find((x) => x.num === r.num);
      return [
        r.num,
        r.name,
        mark ? "已签到" : "未签到",
        answers.length,
        answers.filter(
          (q) => q.answers.some((a) => a.num === r.num && a.choice === q.correct)
        ).length,
        data.calls.filter((c) => c.num === r.num).length,
        mark ? date(mark.ts) : ""
      ];
    });
  }
  function summary() {
    const a = results();
    return {
      started: data.started,
      registered: data.roster.length,
      attendance: data.rows.length,
      questions: data.quizzes.length,
      answers: a.reduce((s, r) => s + r[3], 0),
      correct: a.reduce((s, r) => s + r[4], 0),
      calls: data.calls.length,
      discussion: data.chat.length,
      counts: data.quizzes.map(
        (q) => q.options.map((_, i) => q.answers.filter((a2) => a2.choice === i).length)
      )
    };
  }
  function download(name, body) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body]));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2e3);
  }
  async function copy(x) {
    try {
      await navigator.clipboard.writeText(x);
      say("已复制");
    } catch {
      prompt("复制链接", x);
    }
  }
  async function send(op, args = {}) {
    if (pending) return;
    pending = true;
    try {
      await api(op, args);
      if (op === "chat" && $("message")) $("message").value = "";
      await poll();
    } catch (e) {
      say(e.message);
    } finally {
      pending = false;
    }
  }
  document.addEventListener("submit", (e) => {
    if (e.target.id === "quiz") {
      e.preventDefault();
      send("quiz", {
        question: $("question").value.trim(),
        options: $("options").value.split("\n").map((x) => x.trim()).filter(Boolean),
        correct: +$("correct").value
      });
    }
    if (e.target.id === "chat") {
      e.preventDefault();
      send("chat", { message: $("message").value.trim() });
    }
  });
  $("finish").onclick = () => {
    if (confirm("结束课堂将停止签到、作答和讨论，确定结束？")) send("finish");
  };
  $("back").onclick = () => home().catch((e) => say(e.message));
  document.querySelector("dialog").onclose = () => {
    if (document.fullscreenElement) document.exitFullscreen();
  };
  $("dismiss").onclick = () => document.querySelector("dialog").close();
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const { room, choice, uid, op, tab: t } = btn.dataset;
    if (room) return enter(room);
    if (t) {
      tab = t;
      previous = "";
      render();
      return;
    }
    if (choice != null) return send("answer", { uid, choice: +choice });
    if (!op) return;
    if (op === "copy") return copy(data.link);
    if (op === "screen") {
      draw($("large"));
      $("help").textContent = data.link.startsWith("http:") ? "连接同一 Wi-Fi，用系统相机扫码或在浏览器输入" : "扫码或打开学生链接";
      $("short").textContent = data.shortLink;
      const dlg = document.querySelector("dialog");
      dlg.showModal();
      dlg.requestFullscreen?.().catch(() => say("请隐藏地址栏后投屏"));
      return;
    }
    if (op === "quizCSV") {
      const lines = [["题号", "选项", "人数", "占比", "作答人数", "正确率"]];
      data.quizzes.forEach((q, index) => {
        const n = q.answers.length;
        q.options.forEach(
          (_, i) => lines.push([
            index + 1,
            abc[i],
            q.answers.filter((a) => a.choice === i).length,
            percent(q.answers.filter((a) => a.choice === i).length, n),
            n,
            percent(q.answers.filter((a) => a.choice === q.correct).length, n)
          ])
        );
      });
      return download(
        "逐题统计.csv",
        "\uFEFF" + lines.map((x) => x.join(",")).join("\r\n")
      );
    }
    if (op === "csv")
      return download(
        "课堂成绩.csv",
        "\uFEFF" + [
          ["学号", "姓名", "状态", "作答", "答对", "点名", "签到时间"],
          ...results()
        ].map(
          (row) => row.map(
            (x, i) => '"' + (typeof x === "string" && (i === 0 || /^\s*[=+@-]/.test(x)) ? "'" : "") + String(x).replaceAll('"', '""') + '"'
          ).join(",")
        ).join("\r\n")
      );
    if (op === "archive")
      return download("summary.json", JSON.stringify(summary(), null, 2));
    if (op === "json") {
      const { rows, roster, quizzes, calls, chat, title, started } = data;
      return download(
        "课堂详情.json",
        JSON.stringify(
          { title, started, rows, roster, quizzes, calls, chat },
          null,
          2
        )
      );
    }
    if (op === "close" && !confirm("停止新学生签到？已签到学生仍可互动。"))
      return;
    send(op, { uid: data.quizzes.at(-1)?.uid });
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && id && data) poll();
  });
  if (teacher) {
    auth.key = location.hash.slice(1) || localStorage.teacher || random();
    localStorage.teacher = auth.key;
    location.hash = auth.key;
    home().catch((e) => say(e.message));
  } else student();
}

// page.js
var page_default = `<!doctype html><html lang="zh-CN"><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><title>ClassFlow 云课堂</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f6fb;color:#152544;font:15px/1.6 system-ui,"Microsoft YaHei",sans-serif}header{background:white;border-bottom:1px solid #e4e8f2}nav,main{max-width:1140px;margin:auto;padding:0 24px}nav,.row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}nav{height:74px}strong{font-size:21px;letter-spacing:-.5px}em{font-style:normal;color:#315be8}svg{vertical-align:middle}main{padding-top:32px;padding-bottom:50px}h1,h2,h3,p{margin:0 0 12px;overflow-wrap:anywhere}h1{font-size:30px;letter-spacing:-1px}h2{font-size:19px}small,p,label{color:#63728b}small{font-size:13px}button,input,select,textarea{font:inherit;padding:10px 15px;border:1px solid #dae0ee;border-radius:10px;color:inherit;background:white;max-width:100%}input,select,textarea{width:100%;margin:6px 0 15px;outline-color:#3e64ef}button{font-weight:600;cursor:pointer;color:#3054c8}button:hover{background:#edf2ff}button:disabled{cursor:default;opacity:.65}button.blue,.active{background:#2e57dd;color:white;border-color:transparent}button.blue:hover{background:#1b44c9}.wide{width:100%;margin-top:8px}.grid{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(300px,1fr);gap:20px}.card{background:white;border:1px solid #e2e7f1;border-radius:19px;padding:24px;margin-bottom:18px;box-shadow:0 4px 14px #1e346604;min-width:0}.hero{position:relative;background:linear-gradient(110deg,#162e70,#345ad6);border-radius:22px;padding:36px;color:white;margin-bottom:24px;overflow:hidden}.hero p{color:#d5e2ff;margin:0}.hero svg{position:absolute;right:2%;top:0;height:100%;width:40%}.hero h1,.hero p{position:relative;max-width:66%}.pill{border-radius:25px;background:#e7f7f2;color:#08755f;padding:4px 12px;font-size:13px}.course{display:flex;text-align:left;align-items:center;justify-content:space-between;width:100%;padding:17px 0;border:0;border-bottom:1px solid #edf0f6;border-radius:0;color:#172749;overflow-wrap:anywhere}.course small{font-weight:400}.course span{flex-shrink:0}.empty{text-align:center;padding:40px 10px;color:#7887a0}.center{text-align:center}canvas{width:100%;max-width:250px;image-rendering:pixelated}b{color:#315be8}#timer{font-size:24px;font-variant-numeric:tabular-nums}.tabs{display:flex;gap:8px;overflow:auto;margin:18px 0}.tabs button{white-space:nowrap;flex:1}.num{font-size:28px;display:block}.record{border-bottom:1px solid #eef1f6;padding:12px 0;overflow-wrap:anywhere}.record:last-child{border:none}#msg{position:fixed;z-index:5;top:8px;left:50%;transform:translateX(-50%);background:#152544;color:white;padding:10px 20px;border-radius:12px}#msg:empty{display:none}.warn{color:#b43738}details{margin:10px 0}summary{cursor:pointer;color:#43557a}.bar{background:#ebeff9;border-radius:5px;margin:6px 0 12px}.bar div{height:8px;background:#476bf4;border-radius:5px}.correct{background:#e4f9ef;color:#08755f}#chatlog{max-height:360px;overflow:auto}.mobile{max-width:550px;margin:auto}#draft{margin-bottom:16px}#status{font-size:13px;color:#65728b}dialog{border:none;border-radius:20px;width:min(90%,700px)}dialog::backdrop{background:#112142b5}dialog canvas{max-width:55vh}#formArea:empty{display:none}[hidden]{display:none!important}
@media(max-width:760px){.grid{display:block}main,nav{padding:14px}.card,.hero{padding:18px}.hero h1,h1{font-size:23px}.hero p{font-size:13px}.hero svg{right:-3%}.tabs button{padding:9px 12px}.row{gap:8px}button{padding:9px 12px}strong{font-size:18px}}
</style>
<header><nav><strong><svg width="38" height="38" viewBox="0 0 40 40"><rect width="38" height="38" rx="12" fill="#315be8"/><path d="M8 15L19 9L31 15L19 21Z M11 21L19 26L28 21" stroke="white" stroke-width="2.6" fill="none" stroke-linejoin="round"/></svg> Class<em>Flow</em> 云课堂</strong><span id=role class=pill>教师工作台</span></nav></header>
<div id=msg role=alert></div><main><div id=home></div><div id=room hidden><div class=row><button id=back>全部课堂</button><span id=status></span><button id=finish class=warn>结束课堂</button></div><h1 id=title style="margin-top:18px"></h1><div id=notice></div><div id=stats></div><div class=tabs id=tabs></div><div id=formArea></div><div id=panel></div></div></main>
<dialog class=center><h2>手机扫码加入课堂</h2><canvas id=large></canvas><p><span id=help></span><br><b id=short></b></p><button id=dismiss>关闭投屏</button></dialog>
<script>(${client.toString()})()</script></html>`;

// app.js
var headers = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY"
};
var hash = async (x) => Array.from(
  new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(x))
  )
).join("-");
var schema = [
  "lessons(id TEXT PRIMARY KEY,owner TEXT,title TEXT,ends INTEGER,started INTEGER)",
  "marks(id TEXT,num TEXT,name TEXT,ts INTEGER,PRIMARY KEY(id,num))",
  "rooms(id TEXT PRIMARY KEY, roster TEXT, finished INTEGER DEFAULT 0)",
  "tickets(id TEXT,num TEXT,secret TEXT,PRIMARY KEY(id,num))",
  "events(id TEXT,kind TEXT,uid TEXT,num TEXT,val TEXT,ts INTEGER,PRIMARY KEY(id,kind,uid,num))"
];
var initialized;
var valid = (x, n) => typeof x === "string" && x.trim() && x.length <= n;
var number = (x) => typeof x === "string" && /^\w[\w-]{0,31}$/.test(x);
var app_default = {
  async fetch(req, { DB }) {
    const u = new URL(req.url), op = u.pathname.slice(1).replace(/^v3[/]/, "");
    if (req.method === "GET")
      return new Response(page_default, {
        headers: { ...headers, "Content-Type": "text/html;charset=utf-8" }
      });
    const out = (x, status = 200) => Response.json(x, { status, headers });
    const bad = (msg = "请求无效", s = 400) => out(msg, s);
    if (req.method !== "POST" || req.headers.get("content-type") !== "application/json")
      return bad();
    const raw = await req.text();
    if (raw.length > 7e4) return bad();
    let b;
    try {
      b = JSON.parse(raw) || {};
    } catch {
      return bad();
    }
    const {
      key,
      id,
      title,
      minutes,
      name,
      token,
      roster = [],
      question,
      options,
      correct,
      uid,
      choice,
      message
    } = b;
    const num = typeof b.num === "string" ? b.num.toUpperCase() : "";
    const sql = (s, ...p) => DB.prepare(s).bind(...p);
    const all = async (...a) => (await sql(...a).all()).results;
    const run = async (...a) => (await sql(...a).run()).meta.changes;
    if (initialized !== DB) {
      for (const s of schema)
        await DB.prepare("CREATE TABLE IF NOT EXISTS " + s).run();
      initialized = DB;
    }
    const now = Date.now();
    const owner = typeof key === "string" && /^[a-f0-9-]{36}$/.test(key) ? await hash(key) : "";
    if (op === "create") {
      if (!owner) return bad("需要教师凭据", 403);
      if (!valid(title, 50) || ![2, 5, 10, 15, 30, 60].includes(minutes) || !Array.isArray(roster) || roster.length > 500)
        return bad("请检查课程名称、时长与名单人数");
      const seen = /* @__PURE__ */ new Set();
      for (const r of roster) {
        if (!number(r?.num) || !valid(r.name, 32) || seen.has(r.num.toUpperCase()))
          return bad("名单存在重复学号或无效字段");
        r.num = r.num.toUpperCase();
        seen.add(r.num);
      }
      const rid = "cf-" + crypto.randomUUID();
      await DB.batch([
        sql(
          "INSERT INTO rooms(id,roster) VALUES(?,?)",
          rid,
          JSON.stringify(roster.map(({ num: num2, name: name2 }) => ({ num: num2, name: name2 })))
        ),
        sql(
          "INSERT INTO lessons VALUES(?,?,?,?,?)",
          rid,
          owner,
          title.trim(),
          now + minutes * 6e4,
          now
        )
      ]);
      return out({ id: rid });
    }
    if (op === "courses" && owner)
      return out(
        await all(
          "SELECT l.id,title,started,ends,r.finished FROM lessons l LEFT JOIN rooms r ON l.id=r.id WHERE owner=? ORDER BY started DESC",
          owner
        )
      );
    if (typeof id !== "string") return bad();
    const l = await sql(
      "SELECT l.*,r.id AS roomId,COALESCE(r.roster,'[]') roster,COALESCE(r.finished,0) finished FROM lessons l LEFT JOIN rooms r ON r.id=l.id WHERE l.id=?",
      id
    ).first();
    if (!l || id.startsWith("cf-") && !l.roomId)
      return bad("课堂不存在", 404);
    const people = JSON.parse(l.roster), teacher = owner === l.owner;
    const info = { title: l.title, ends: l.ends, now, finished: l.finished };
    if (op === "join" || op === "info") {
      if (l.ends <= now || l.finished) return bad("签到已结束", 410);
      if (op === "info") return out(info);
      if (!valid(name, 32) || !number(num) || !valid(token, 80) || token.length < 32)
        return bad("请检查姓名和学号");
      if (people.length && !people.some((r) => r.num === num && r.name === name.trim()))
        return bad("与教师名单不符", 403);
      const secret = await hash(token);
      const stamp = Date.now();
      const [, inserted] = await DB.batch([
        sql(
          "INSERT OR IGNORE INTO tickets SELECT id,?,? FROM lessons WHERE id=? AND ends>? AND NOT EXISTS (SELECT 1 FROM marks WHERE id=? AND num=?)",
          num,
          secret,
          id,
          stamp,
          id,
          num
        ),
        sql(
          "INSERT OR IGNORE INTO marks SELECT id,?,?,? FROM lessons WHERE id=? AND ends>?",
          num,
          name.trim(),
          now,
          id,
          stamp
        )
      ]);
      if (!inserted.meta.changes)
        return bad("该学号已签到，请用原设备进入", 409);
      return out({ ts: now });
    }
    const student = !teacher && number(num) && valid(token, 80) && await sql(
      "SELECT 1 FROM tickets WHERE id=? AND num=? AND secret=?",
      id,
      num,
      await hash(token)
    ).first();
    if (!teacher && !student) return bad("请用原设备或管理链接进入", 403);
    if (op === "state" && student && l.finished) return out(info);
    if (op !== "state" && l.finished) return bad("课堂已结束", 410);
    const events = async () => (await all(
      "SELECT kind,uid,num,val,ts FROM events WHERE id=? ORDER BY rowid",
      id
    )).map((e) => ({ ...e, val: JSON.parse(e.val) }));
    const add = (kind, value, n = "", q = crypto.randomUUID()) => run(
      "INSERT OR IGNORE INTO events VALUES(?,?,?,?,?,?)",
      id,
      kind,
      q,
      n,
      JSON.stringify(value),
      now
    );
    if (op === "chat" && valid(message, 160)) {
      if (await sql(
        "SELECT 1 FROM events WHERE id=? AND kind='chat' AND num=? AND ts>?",
        id,
        teacher ? "" : num,
        now - 2e3
      ).first())
        return bad("请稍后再发");
      await add("chat", message.trim(), teacher ? "" : num);
      return out(true);
    }
    if (teacher && op === "close") {
      await run("UPDATE lessons SET ends=min(ends,?) WHERE id=?", now, id);
      return out(true);
    }
    if (teacher && op === "finish") {
      await run("UPDATE lessons SET ends=min(ends,?) WHERE id=?", now, id);
      await run(
        "INSERT INTO rooms VALUES(?,'[]',1) ON CONFLICT(id) DO UPDATE SET finished=1",
        id
      );
      return out(true);
    }
    const es = await events(), questions = es.filter((e) => e.kind === "quiz"), last = questions.at(-1);
    const open = last && !l.finished && !es.some((e) => e.kind === "stop" && e.uid === last.uid);
    if (op === "answer" && student) {
      if (!open || uid !== last.uid || !Number.isInteger(choice) || !last.val.options[choice])
        return bad("题目已关闭或选项无效");
      return await add("answer", choice, num, uid) ? out(true) : bad("已作答", 409);
    }
    if (teacher && op === "quiz") {
      if (open || !valid(question, 300) || !Array.isArray(options) || options.length < 2 || options.length > 6 || !options.every((x) => valid(x, 100)) || !Number.isInteger(correct) || !options[correct] || new Set(options).size !== options.length)
        return bad("请先收题，并填写 2 至 6 个不同选项和正确答案");
      await add("quiz", { question, options, correct });
      return out(true);
    }
    if (teacher && op === "stop" && open && last.uid === uid) {
      await add("stop", true, "", uid);
      return out(true);
    }
    const rows = teacher ? await all(
      "SELECT num,name,ts FROM marks WHERE id=? ORDER BY ts DESC",
      id
    ) : [];
    const calls = es.filter((e) => e.kind === "call");
    if (teacher && op === "call") {
      if (!rows.length) return bad("暂无已签到学生");
      const counts = rows.map(
        (r) => calls.filter((c) => c.num === r.num).length
      );
      const pool = rows.filter((r, i) => counts[i] === Math.min(...counts)).map((r) => r.num).sort();
      const seed = crypto.getRandomValues(new Uint32Array(1))[0], chosen = pool[Math.floor(seed / 4294967296 * pool.length)];
      await add("call", { seed, pool }, chosen);
      return out(true);
    }
    if (op !== "state") return bad();
    const quizzes = questions.map((q) => {
      const closed = !open || q.uid !== last.uid;
      const responses = es.filter(
        (e) => e.kind === "answer" && e.uid === q.uid
      );
      return {
        uid: q.uid,
        question: q.val.question,
        options: q.val.options,
        closed,
        correct: teacher || closed ? q.val.correct : null,
        ...teacher ? {
          answers: responses.map((e) => ({
            num: e.num,
            choice: e.val,
            ts: e.ts
          }))
        } : { mine: responses.find((e) => e.num === num)?.val }
      };
    });
    const chat = es.filter((e) => e.kind === "chat").slice(-80).map((e) => ({
      text: e.val,
      ts: e.ts,
      by: !e.num ? "教师" : teacher ? rows.find((r) => r.num === e.num)?.name : e.num === num ? "我" : "同学"
    }));
    if (!teacher)
      return out({
        ...info,
        chat,
        quizzes,
        called: calls.at(-1)?.num === num ? calls.at(-1).ts : 0
      });
    const link = u.origin + "/?join=" + id, m = import_qrcode.default.create(link).modules;
    return out({
      ...info,
      chat,
      quizzes,
      calls,
      rows,
      roster: people,
      link,
      shortLink: u.protocol === "http:" && id.startsWith("cf-") ? u.origin + "/s/" + id.replaceAll("-", "").slice(2, 12) : link,
      qr: Array.from(m.data),
      size: m.size,
      started: l.started
    });
  }
};

// local.js
var import_node_child_process = require("node:child_process");
function database(path) {
  const db = new import_node_sqlite.DatabaseSync(path);
  return {
    batch(statements) {
      db.exec("BEGIN");
      try {
        const results = statements.map((x) => x.run());
        db.exec("COMMIT");
        return results;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    prepare(s) {
      const q = db.prepare(s);
      const bind = (...p) => ({
        first: () => q.get(...p),
        all: () => ({ results: q.all(...p) }),
        run: () => ({ meta: q.run(...p) })
      });
      return { ...bind(), bind };
    }
  };
}
async function start() {
  const DB = database("attendance.sqlite");
  let port = Number(process.env.PORT || 3e3);
  const ips = Object.entries((0, import_node_os.networkInterfaces)()).flatMap(
    ([name, list]) => list.filter((i) => i.family === "IPv4" && !i.internal).map((i) => ({ name, address: i.address }))
  );
  let ip = process.env.LAN_IP;
  const score = ({ name, address }) => (/virtual|vmnet|docker|veth|vpn|tun|bridge|wsl|tailscale/i.test(name) ? -80 : 0) + (/^192\.168\.137\./.test(address) ? 50 : 0) + (/^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(address) ? 15 : 0) + (/wi-?fi|wlan|无线|en0|wlp/i.test(name) ? 10 : 0);
  ips.sort((a, b) => score(b) - score(a));
  if (ips.length > 1)
    console.log(
      "自动选用",
      ip || ips[0].address,
      "，可用 LAN_IP 指定其他本机地址。"
    );
  ip = ip || ips[0]?.address || "127.0.0.1";
  if (ip !== "127.0.0.1" && !ips.some((i) => i.address === ip))
    throw Error("该地址不属于本机网卡");
  let origin = process.env.PUBLIC_URL ? new URL(process.env.PUBLIC_URL).origin : "http://" + ip + ":" + port;
  let teacher = "http://127.0.0.1:" + port;
  if (ip === "127.0.0.1")
    console.warn("仅能在本机测试。请先连接 Wi-Fi 或打开热点，再重新运行。");
  const server = (0, import_node_http.createServer)(async (req, res) => {
    try {
      const url = new URL(req.url, origin);
      if (url.origin !== origin) throw Error();
      const match = url.pathname.match(/^\/s\/([a-f0-9]{10})$/i);
      if (match && req.method === "GET") {
        const found = DB.prepare(
          "SELECT id FROM lessons WHERE substr(replace(id,'-',''),3,10)=? AND ends>? LIMIT 2"
        ).bind(match[1].toLowerCase(), Date.now()).all().results;
        if (found.length !== 1) {
          res.writeHead(410, { "Content-Type": "text/plain;charset=utf-8" });
          res.end("签到已结束或短地址无效，请重新扫码");
          return;
        }
        res.writeHead(302, {
          Location: "/?join=" + found[0].id,
          "Cache-Control": "no-store"
        });
        res.end();
        return;
      }
      req.setEncoding("utf8");
      let body = "";
      for await (const part of req) {
        body += part;
        if (body.length > 7e4) throw Error();
      }
      const r = await app_default.fetch(
        new Request(url, {
          method: req.method,
          headers: req.headers,
          body: body || void 0
        }),
        { DB }
      );
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(await r.text());
    } catch {
      res.writeHead(400);
      res.end("Invalid request");
    }
  });
  server.on("error", (e) => {
    if (e.code === "EADDRINUSE" && !process.env.PORT && !process.env.PUBLIC_URL && port < 3010) {
      port++;
      origin = "http://" + ip + ":" + port;
      teacher = "http://127.0.0.1:" + port;
      server.listen(port, "0.0.0.0");
      return;
    }
    console.error(
      e.code === "EADDRINUSE" ? "端口已被占用，请关闭旧窗口或设置 PORT" : e.message
    );
    process.exitCode = 1;
  });
  server.listen(port, "0.0.0.0", () => {
    console.log(
      "教师工作台",
      teacher,
      "\n学生网络",
      origin,
      "\n使用虚构数据。学生连接同一可信 Wi-Fi，关闭窗口将停止服务。"
    );
    if (process.env.OPEN_BROWSER === "1") {
      const [bin, ...args] = process.platform === "win32" ? ["rundll32.exe", "url.dll,FileProtocolHandler", teacher] : [process.platform === "darwin" ? "open" : "xdg-open", teacher];
      (0, import_node_child_process.spawn)(bin, args, { stdio: "ignore" }).on(
        "error",
        () => console.warn("请手动打开教师网址")
      );
    }
  });
  return server;
}
if (true) start();
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  database,
  start
});
