// 纯 JS 哈希实现：MD5 / SHA-1 / SHA-256 / SHA-512。
// 不依赖 crypto.subtle（自定义 scheme 非 secure context，subtle 往往不可用），
// 全部按字节数组手算，同步返回小写 hex。挂到 globalThis.DevHash，浏览器/Node 通用。
(function (root) {
  'use strict';

  function utf8(str) {
    return new TextEncoder().encode(str);
  }
  function rotl(x, c) { return ((x << c) | (x >>> (32 - c))) >>> 0; }
  function rotr(x, c) { return ((x >>> c) | (x << (32 - c))) >>> 0; }
  function beHex(x) { return (x >>> 0).toString(16).padStart(8, '0'); }
  function leHex(x) {
    x >>>= 0;
    return [x & 0xff, (x >>> 8) & 0xff, (x >>> 16) & 0xff, (x >>> 24) & 0xff]
      .map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }
  function setBE(m, o, v) {
    m[o] = (v >>> 24) & 0xff; m[o + 1] = (v >>> 16) & 0xff;
    m[o + 2] = (v >>> 8) & 0xff; m[o + 3] = v & 0xff;
  }

  // ---------------- MD5 ----------------
  var MD5_K = [];
  for (var i = 0; i < 64; i++) MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
  var MD5_S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
  ];
  function md5(str) {
    var msg = utf8(str), len = msg.length, bitLen = len * 8;
    var total = (((len + 8) >>> 6) + 1) << 6;
    var m = new Uint8Array(total);
    m.set(msg); m[len] = 0x80;
    var lo = bitLen >>> 0, hi = Math.floor(bitLen / 4294967296) >>> 0;
    m[total - 8] = lo & 0xff; m[total - 7] = (lo >>> 8) & 0xff;
    m[total - 6] = (lo >>> 16) & 0xff; m[total - 5] = (lo >>> 24) & 0xff;
    m[total - 4] = hi & 0xff; m[total - 3] = (hi >>> 8) & 0xff;
    m[total - 2] = (hi >>> 16) & 0xff; m[total - 1] = (hi >>> 24) & 0xff;

    var a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    var W = new Array(16);
    for (var off = 0; off < total; off += 64) {
      for (var j = 0; j < 16; j++) {
        W[j] = (m[off + j * 4]) | (m[off + j * 4 + 1] << 8) |
               (m[off + j * 4 + 2] << 16) | (m[off + j * 4 + 3] << 24);
      }
      var A = a0, B = b0, C = c0, D = d0;
      for (var k = 0; k < 64; k++) {
        var F, g;
        if (k < 16) { F = (B & C) | (~B & D); g = k; }
        else if (k < 32) { F = (D & B) | (~D & C); g = (5 * k + 1) & 15; }
        else if (k < 48) { F = B ^ C ^ D; g = (3 * k + 5) & 15; }
        else { F = C ^ (B | ~D); g = (7 * k) & 15; }
        F = (F + A + MD5_K[k] + W[g]) >>> 0;
        A = D; D = C; C = B;
        B = (B + rotl(F, MD5_S[k])) >>> 0;
      }
      a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0;
      c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
    }
    return leHex(a0) + leHex(b0) + leHex(c0) + leHex(d0);
  }

  // ---------------- SHA-1 ----------------
  function sha1(str) {
    var msg = utf8(str), len = msg.length, bitLen = len * 8;
    var total = (((len + 8) >>> 6) + 1) << 6;
    var m = new Uint8Array(total);
    m.set(msg); m[len] = 0x80;
    setBE(m, total - 8, Math.floor(bitLen / 4294967296) >>> 0);
    setBE(m, total - 4, bitLen >>> 0);

    var h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
    var w = new Array(80);
    for (var off = 0; off < total; off += 64) {
      for (var j = 0; j < 16; j++) {
        w[j] = ((m[off + j * 4] << 24) | (m[off + j * 4 + 1] << 16) |
                (m[off + j * 4 + 2] << 8) | m[off + j * 4 + 3]) >>> 0;
      }
      for (var t = 16; t < 80; t++) w[t] = rotl(w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16], 1);
      var a = h0, b = h1, c = h2, d = h3, e = h4;
      for (var i2 = 0; i2 < 80; i2++) {
        var f, kk;
        if (i2 < 20) { f = (b & c) | (~b & d); kk = 0x5A827999; }
        else if (i2 < 40) { f = b ^ c ^ d; kk = 0x6ED9EBA1; }
        else if (i2 < 60) { f = (b & c) | (b & d) | (c & d); kk = 0x8F1BBCDC; }
        else { f = b ^ c ^ d; kk = 0xCA62C1D6; }
        var tmp = (rotl(a, 5) + f + e + kk + w[i2]) >>> 0;
        e = d; d = c; c = rotl(b, 30); b = a; a = tmp;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0;
      h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
    }
    return beHex(h0) + beHex(h1) + beHex(h2) + beHex(h3) + beHex(h4);
  }

  // ---------------- SHA-256 ----------------
  var K256 = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  function sha256(str) {
    var msg = utf8(str), len = msg.length, bitLen = len * 8;
    var total = (((len + 8) >>> 6) + 1) << 6;
    var m = new Uint8Array(total);
    m.set(msg); m[len] = 0x80;
    setBE(m, total - 8, Math.floor(bitLen / 4294967296) >>> 0);
    setBE(m, total - 4, bitLen >>> 0);

    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var w = new Array(64);
    for (var off = 0; off < total; off += 64) {
      for (var j = 0; j < 16; j++) {
        w[j] = ((m[off + j * 4] << 24) | (m[off + j * 4 + 1] << 16) |
                (m[off + j * 4 + 2] << 8) | m[off + j * 4 + 3]) >>> 0;
      }
      for (var t = 16; t < 64; t++) {
        var x15 = w[t - 15], x2 = w[t - 2];
        var s0 = (rotr(x15, 7) ^ rotr(x15, 18) ^ (x15 >>> 3)) >>> 0;
        var s1 = (rotr(x2, 17) ^ rotr(x2, 19) ^ (x2 >>> 10)) >>> 0;
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (var i2 = 0; i2 < 64; i2++) {
        var S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
        var ch = (e & f) ^ (~e & g);
        var t1 = (h + S1 + ch + K256[i2] + w[i2]) >>> 0;
        var S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return H.map(beHex).join('');
  }

  // ---------------- SHA-512 (BigInt) ----------------
  var MASK64 = (1n << 64n) - 1n;
  var K512 = [
    '428a2f98d728ae22', '7137449123ef65cd', 'b5c0fbcfec4d3b2f', 'e9b5dba58189dbbc',
    '3956c25bf348b538', '59f111f1b605d019', '923f82a4af194f9b', 'ab1c5ed5da6d8118',
    'd807aa98a3030242', '12835b0145706fbe', '243185be4ee4b28c', '550c7dc3d5ffb4e2',
    '72be5d74f27b896f', '80deb1fe3b1696b1', '9bdc06a725c71235', 'c19bf174cf692694',
    'e49b69c19ef14ad2', 'efbe4786384f25e3', '0fc19dc68b8cd5b5', '240ca1cc77ac9c65',
    '2de92c6f592b0275', '4a7484aa6ea6e483', '5cb0a9dcbd41fbd4', '76f988da831153b5',
    '983e5152ee66dfab', 'a831c66d2db43210', 'b00327c898fb213f', 'bf597fc7beef0ee4',
    'c6e00bf33da88fc2', 'd5a79147930aa725', '06ca6351e003826f', '142929670a0e6e70',
    '27b70a8546d22ffc', '2e1b21385c26c926', '4d2c6dfc5ac42aed', '53380d139d95b3df',
    '650a73548baf63de', '766a0abb3c77b2a8', '81c2c92e47edaee6', '92722c851482353b',
    'a2bfe8a14cf10364', 'a81a664bbc423001', 'c24b8b70d0f89791', 'c76c51a30654be30',
    'd192e819d6ef5218', 'd69906245565a910', 'f40e35855771202a', '106aa07032bbd1b8',
    '19a4c116b8d2d0c8', '1e376c085141ab53', '2748774cdf8eeb99', '34b0bcb5e19b48a8',
    '391c0cb3c5c95a63', '4ed8aa4ae3418acb', '5b9cca4f7763e373', '682e6ff3d6b2b8a3',
    '748f82ee5defb2fc', '78a5636f43172f60', '84c87814a1f0ab72', '8cc702081a6439ec',
    '90befffa23631e28', 'a4506cebde82bde9', 'bef9a3f7b2c67915', 'c67178f2e372532b',
    'ca273eceea26619c', 'd186b8c721c0c207', 'eada7dd6cde0eb1e', 'f57d4f7fee6ed178',
    '06f067aa72176fba', '0a637dc5a2c898a6', '113f9804bef90dae', '1b710b35131c471b',
    '28db77f523047d84', '32caab7b40c72493', '3c9ebe0a15c9bebc', '431d67c49c100d4c',
    '4cc5d4becb3e42b6', '597f299cfc657e2a', '5fcb6fab3ad6faec', '6c44198c4a475817'
  ].map(function (s) { return BigInt('0x' + s); });
  var H512_INIT = [
    '6a09e667f3bcc908', 'bb67ae8584caa73b', '3c6ef372fe94f82b', 'a54ff53a5f1d36f1',
    '510e527fade682d1', '9b05688c2b3e6c1f', '1f83d9abfb41bd6b', '5be0cd19137e2179'
  ].map(function (s) { return BigInt('0x' + s); });
  function rotr64(x, n) { return ((x >> n) | (x << (64n - n))) & MASK64; }
  function sha512(str) {
    var msg = utf8(str), len = msg.length;
    var bitLen = BigInt(len) * 8n;
    var total = (((len + 16) >>> 7) + 1) << 7;
    var m = new Uint8Array(total);
    m.set(msg); m[len] = 0x80;
    for (var i = 0; i < 16; i++) m[total - 1 - i] = Number((bitLen >> BigInt(8 * i)) & 0xffn);

    var H = H512_INIT.slice();
    var w = new Array(80);
    for (var off = 0; off < total; off += 128) {
      for (var j = 0; j < 16; j++) {
        var v = 0n;
        for (var b2 = 0; b2 < 8; b2++) v = (v << 8n) | BigInt(m[off + j * 8 + b2]);
        w[j] = v;
      }
      for (var t = 16; t < 80; t++) {
        var a15 = w[t - 15], a2 = w[t - 2];
        var s0 = rotr64(a15, 1n) ^ rotr64(a15, 8n) ^ (a15 >> 7n);
        var s1 = rotr64(a2, 19n) ^ rotr64(a2, 61n) ^ (a2 >> 6n);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) & MASK64;
      }
      var A = H[0], B = H[1], C = H[2], D = H[3], E = H[4], F = H[5], G = H[6], Hh = H[7];
      for (var i3 = 0; i3 < 80; i3++) {
        var bigS1 = rotr64(E, 14n) ^ rotr64(E, 18n) ^ rotr64(E, 41n);
        var ch = (E & F) ^ ((~E & MASK64) & G);
        var t1 = (Hh + bigS1 + ch + K512[i3] + w[i3]) & MASK64;
        var bigS0 = rotr64(A, 28n) ^ rotr64(A, 34n) ^ rotr64(A, 39n);
        var maj = (A & B) ^ (A & C) ^ (B & C);
        var t2 = (bigS0 + maj) & MASK64;
        Hh = G; G = F; F = E; E = (D + t1) & MASK64; D = C; C = B; B = A; A = (t1 + t2) & MASK64;
      }
      H[0] = (H[0] + A) & MASK64; H[1] = (H[1] + B) & MASK64; H[2] = (H[2] + C) & MASK64; H[3] = (H[3] + D) & MASK64;
      H[4] = (H[4] + E) & MASK64; H[5] = (H[5] + F) & MASK64; H[6] = (H[6] + G) & MASK64; H[7] = (H[7] + Hh) & MASK64;
    }
    return H.map(function (x) { return x.toString(16).padStart(16, '0'); }).join('');
  }

  var DevHash = { md5: md5, sha1: sha1, sha256: sha256, sha512: sha512 };
  root.DevHash = DevHash;
  if (typeof module !== 'undefined' && module.exports) module.exports = DevHash;
})(typeof globalThis !== 'undefined' ? globalThis : this);
