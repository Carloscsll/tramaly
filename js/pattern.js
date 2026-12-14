/* Motor de plantillas: imagen -> cuadrícula de cuentas, materiales, pasos y dibujo. */
(function () {
  "use strict";

  const EMPTY = 255; // posición sin cuenta

  // Medidas aproximadas en mm (diámetro x largo) y cuentas por gramo (aproximado)
  const BEADS = {
    delica: { label: "Delica 11/0 (cilíndrica)", d: 1.6, l: 1.3, perGram: 190 },
    rocalla: { label: "Rocalla 11/0 (redonda)", d: 2.0, l: 2.0, perGram: 110 },
  };

  const TECHS = {
    brickv: { label: "Brick girado", desc: "Como tu guía: columnas desfasadas.", offset: "cols", startDefault: "top" },
    loom: { label: "Telar", desc: "Filas rectas, todas en el mismo sentido.", offset: null, startDefault: "bottom" },
    square: { label: "Punto cuadrado", desc: "Cuadrícula recta, filas de ida y vuelta.", offset: null, startDefault: "top" },
    brick: { label: "Brick stitch", desc: "Filas desfasadas media cuenta.", offset: "rows", startDefault: "top" },
    peyote: { label: "Peyote", desc: "Columnas desfasadas media cuenta (par).", offset: "cols", startDefault: "top" },
  };

  const SYMBOLS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789".split("");

  // Tamaño de la celda (ancho, alto) en mm según técnica y cuenta
  function cellMM(tech, bead) {
    const b = BEADS[bead];
    return tech === "brick" || tech === "brickv" ? [b.l, b.d] : [b.d, b.l];
  }
  const widthForCm = (cm, tech, bead) => Math.round((cm * 10) / cellMM(tech, bead)[0]);
  const cmForWidth = (w, tech, bead) => (w * cellMM(tech, bead)[0]) / 10;

  // ---------- Color ----------
  function srgb2lin(c) {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function rgb2lab(r, g, b) {
    const R = srgb2lin(r), G = srgb2lin(g), B = srgb2lin(b);
    let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
    let y = R * 0.2126 + G * 0.7152 + B * 0.0722;
    let z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    x = f(x); y = f(y); z = f(z);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  function d2(a, b) {
    const l = a[0] - b[0], x = a[1] - b[1], y = a[2] - b[2];
    return l * l + x * x + y * y;
  }
  // como d2, pero evita que un tono suave (piel, rosa claro) se vuelva blanco o gris
  function d2tone(src, pal) {
    if (src[0] < 25) { // en lo muy oscuro importa que siga oscuro, no el matiz
      const l = src[0] - pal[0], a = src[1] - pal[1], b = src[2] - pal[2];
      return 3 * l * l + 0.35 * (a * a + b * b);
    }
    const lost = Math.max(0, Math.hypot(src[1], src[2]) - Math.hypot(pal[1], pal[2]) - 7);
    return d2(src, pal) + lost * lost * 1.5;
  }
  function textColorFor(hex) {
    const [r, g, b] = hex2rgb(hex);
    return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#111" : "#fff";
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function nextSymbol(colors) {
    const used = new Set(colors.map((c) => c.symbol));
    return SYMBOLS.find((s) => !used.has(s)) || "?";
  }

  /**
   * Limpieza para diseños sencillos: quita cuentas sueltas de color parecido al de
   * alrededor (las muy contrastadas, como un ojo, se respetan) y los trocitos separados.
   */
  function tidy(grid, W, H, cols) {
    const around = (i) => {
      const x = i % W, y = (i / W) | 0, out = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if ((dx || dy) && nx >= 0 && ny >= 0 && nx < W && ny < H) out.push(ny * W + nx);
      }
      return out;
    };
    const groups = (same) => {
      const seen = new Uint8Array(W * H), out = [];
      for (let i = 0; i < W * H; i++) {
        if (seen[i] || grid[i] === EMPTY) continue;
        const g = [i]; seen[i] = 1;
        for (let k = 0; k < g.length; k++) for (const n of around(g[k])) {
          if (!seen[n] && grid[n] !== EMPTY && same(grid[n], grid[i])) { seen[n] = 1; g.push(n); }
        }
        out.push(g);
      }
      return out;
    };
    for (let pass = 0; pass < 2; pass++) {
      for (const g of groups((a, b) => a === b)) {
        if (g.length > 2) continue;
        const v = grid[g[0]], tally = new Map();
        for (const i of g) for (const n of around(i)) if (grid[n] !== EMPTY && grid[n] !== v) tally.set(grid[n], (tally.get(grid[n]) || 0) + 1);
        const best = [...tally].sort((a, b) => b[1] - a[1])[0];
        // sueltas: solo se respetan las muy oscuras o muy claras (ojos y brillos)
        const L = cols[v].lab[0];
        if (best && ((L > 25 && L < 92) || d2(cols[v].lab, cols[best[0]].lab) < 1600)) for (const i of g) grid[i] = best[0];
      }
    }
    const pieces = groups(() => true);
    if (pieces.some((g) => g.length > 2)) pieces.forEach((g) => { if (g.length <= 2) g.forEach((i) => (grid[i] = EMPTY)); });
  }

  /**
   * Reconoce un dibujo "pixel art" (cuadros grandes, parejos) y devuelve su tamaño
   * en cuadros, o null. Busca cada cuántos píxeles se repiten los cambios de color.
   */
  function pixelGrid(img) {
    const w = img.width, h = img.height;
    const data = img.getContext("2d").getImageData(0, 0, w, h).data;
    const ex = new Float64Array(w), ey = new Float64Array(h);
    const diff = (i, j) => Math.abs(data[i] - data[j]) + Math.abs(data[i + 1] - data[j + 1]) + Math.abs(data[i + 2] - data[j + 2]) + Math.abs(data[i + 3] - data[j + 3]);
    for (let y = 1; y < h; y++) for (let x = 1; x < w; x++) {
      const i = (y * w + x) * 4;
      const a = diff(i, i - 4), b = diff(i, i - w * 4);
      if (a > 40) ex[x] += a;
      if (b > 40) ey[y] += b;
    }
    const total = (e) => e.reduce((n, v) => n + v, 0);
    const sx = total(ex), sy = total(ey);
    if (!sx || !sy) return null;
    const match = (e, sum, p) => {
      let re = 0, im = 0;
      for (let i = 0; i < e.length; i++) if (e[i]) { const t = (2 * Math.PI * i) / p; re += e[i] * Math.cos(t); im += e[i] * Math.sin(t); }
      return Math.hypot(re, im) / sum;
    };
    const lo = Math.max(5, Math.max(w, h) / 150), hi = Math.min(w, h) / 8;
    const scores = [];
    for (let p = lo; p <= hi; p *= 1.002) {
      const a = match(ex, sx, p), b = match(ey, sy, p);
      scores.push([p, Math.min(a, b)]); // debe cumplirse a lo ancho y a lo alto
    }
    const best = Math.max(...scores.map((s) => s[1]), 0);
    if (best < 0.55) return null;
    let p = 0;
    for (let i = 1; i < scores.length - 1; i++) {
      const s = scores[i][1];
      if (s >= best * 0.75 && s >= scores[i - 1][1] && s >= scores[i + 1][1]) p = scores[i][0];
    }
    if (!p) return null;
    const cols = Math.round(w / p), rows = Math.round(h / p);
    // pocas líneas de cambio = formas geométricas (una bandera), no una cuadrícula
    const lines = (e, sum) => { let n = 0; for (let i = 1; i < e.length; i++) if (e[i] > sum * 0.004 && e[i - 1] <= sum * 0.004) n++; return n; };
    if (cols < 8 || cols > 120 || rows < 8 || rows > 200 || lines(ex, sx) < 7 || lines(ey, sy) < 7) return null;
    return { cols, rows };
  }

  /**
   * Genera la plantilla maestra (sin recortar).
   * opts: {img, width, tech, bead, maxColors, dither, mirror, brightness,
   *        contrast, saturation, palette:[{id,code,name,hex}], bg:"none"|"#rrggbb", simple, rows (pixel art)}
   */
  /**
   * Busca manchas oscuras pequeñas y redondeadas sobre zona clara (ojos, nariz, boca)
   * en la imagen de trabajo. Devuelve la lista de píxeles de cada una.
   */
  function findFeatures(labs, empty, SW, SH, S) {
    const seen = new Uint8Array(SW * SH), out = [];
    const dark = (i) => !empty[i] && labs[i][0] < 42;
    for (let start = 0; start < SW * SH; start++) {
      if (seen[start] || !dark(start)) continue;
      const blob = [start];
      seen[start] = 1;
      let x0 = SW, x1 = 0, y0 = SH, y1 = 0, sumL = 0;
      for (let k = 0; k < blob.length; k++) {
        const i = blob[k], x = i % SW, y = (i - x) / SW;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        sumL += labs[i][0];
        for (const j of [x > 0 ? i - 1 : -1, x < SW - 1 ? i + 1 : -1, i - SW, i + SW]) {
          if (j >= 0 && j < SW * SH && !seen[j] && dark(j)) { seen[j] = 1; blob.push(j); }
        }
      }
      const w = x1 - x0 + 1, h = y1 - y0 + 1;
      // ni ruido, ni contornos largos, ni zonas grandes
      if (blob.length < S * S * 0.12 || blob.length > S * S * 3.5 || w > S * 3.5 || h > S * 2 || Math.min(w, h) < S * 0.3 || blob.length < w * h * 0.4) continue;
      // tiene que resaltar: lo de alrededor mucho más claro
      let light = 0, around = 0;
      const m = Math.max(2, Math.round(S * 0.6));
      for (let y = y0 - m; y <= y1 + m; y++) for (let x = x0 - m; x <= x1 + m; x++) {
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) continue;
        around++;
        if (x >= 0 && y >= 0 && x < SW && y < SH && !empty[y * SW + x] && labs[y * SW + x][0] > Math.max(58, sumL / blob.length + 25)) light++;
      }
      if (light > around * 0.6) out.push(blob);
    }
    return out;
  }

  /** Cuentas que de verdad se pueden tejer juntas con la de (x, y), según la técnica. */
  function neighbors(tech, W, H, i) {
    const off = TECHS[tech].offset, x = i % W, y = (i - x) / W;
    let list;
    if (off === "rows") { // brick: cada cuenta se apoya en dos de la fila vecina
      const a = y % 2 === 1 ? 0 : -1;
      list = [[-1, 0], [1, 0], [a, -1], [a + 1, -1], [a, 1], [a + 1, 1]];
    } else if (off === "cols") { // peyote: igual, pero entre columnas
      const a = x % 2 === 1 ? 0 : -1;
      list = [[0, -1], [0, 1], [-1, a], [-1, a + 1], [1, a], [1, a + 1]];
    } else list = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    const out = [];
    for (const [dx, dy] of list) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < W && ny < H) out.push(ny * W + nx);
    }
    return out;
  }

  /** Grupos de cuentas unidas entre sí, del más grande al más chico. */
  function pieces(grid, W, H, tech) {
    const seen = new Uint8Array(W * H), out = [];
    for (let s = 0; s < W * H; s++) {
      if (seen[s] || grid[s] === EMPTY) continue;
      const group = [s];
      seen[s] = 1;
      for (let k = 0; k < group.length; k++) {
        for (const j of neighbors(tech, W, H, group[k])) if (!seen[j] && grid[j] !== EMPTY) { seen[j] = 1; group.push(j); }
      }
      out.push(group);
    }
    return out.sort((a, b) => b.length - a.length);
  }

  /**
   * Una pieza tejida no puede tener partes flotando: cada parte suelta se une por el
   * camino más corto (con su propio color); las motas lejanas se quitan.
   */
  function connect(grid, W, H, tech) {
    for (;;) { // cada vuelta une o quita un grupo, así que siempre termina
      const groups = pieces(grid, W, H, tech);
      if (groups.length < 2) return;
      const main = groups[0], from = new Int32Array(W * H).fill(-1), queue = main.slice();
      main.forEach((i) => { from[i] = i; });
      let found = -1;
      for (let k = 0; k < queue.length && found < 0; k++) {
        for (const j of neighbors(tech, W, H, queue[k])) {
          if (from[j] >= 0) continue;
          from[j] = queue[k];
          if (grid[j] !== EMPTY) { found = j; break; }
          queue.push(j);
        }
      }
      if (found < 0) return;
      const path = [];
      for (let i = from[found]; grid[i] === EMPTY; i = from[i]) path.push(i);
      const group = groups.find((g) => g.includes(found));
      const speck = (group.length <= 2 && path.length > 3) || (group.length < main.length * 0.03 && path.length > 5);
      if (speck) group.forEach((i) => { grid[i] = EMPTY; });
      else path.forEach((i) => { grid[i] = grid[found]; });
    }
  }

  /**
   * Píxeles de líneas oscuras delgadas (contornos del dibujo): son más finas que una
   * cuenta, así que no deben votar. Las manchas gruesas (ojos, zonas negras) se quedan.
   */
  function thinLines(labs, empty, SW, SH, r) {
    const N = SW * SH, dark = new Uint8Array(N);
    for (let i = 0; i < N; i++) dark[i] = !empty[i] && labs[i][0] < 38 ? 1 : 0;
    // apertura: se encoge y se vuelve a crecer; lo que no regresa era línea
    const pass = (src, all) => {
      let cur = src;
      for (const step of [1, SW]) {
        const next = new Uint8Array(N);
        for (let i = 0; i < N; i++) {
          let v = all ? 1 : 0;
          for (let k = -r; k <= r; k++) {
            const j = i + k * step;
            const inside = j >= 0 && j < N && (step !== 1 || Math.floor(j / SW) === Math.floor(i / SW));
            const b = inside ? cur[j] : 0;
            v = all ? v & b : v | b;
          }
          next[i] = v;
        }
        cur = next;
      }
      return cur;
    };
    const open = pass(pass(dark, true), false);
    return dark.map((v, i) => (v && !open[i] ? 1 : 0));
  }

  /**
   * Líneas finas del dibujo (plumas, alas, pliegues): se buscan a buena resolución y se
   * marcan con un tono más oscuro del mismo color, solo donde de otro modo no se verían.
   */
  function detailLines(src, mirror, grid, W, H, tech, subset, palette, eyes) {
    const T = Math.max(6, Math.min(20, Math.round(900 / Math.max(W, H))));
    const BW = W * T, BH = H * T;
    const cv = document.createElement("canvas");
    cv.width = BW; cv.height = BH;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    if (mirror) { ctx.translate(BW, 0); ctx.scale(-1, 1); }
    ctx.drawImage(src, 0, 0, BW, BH);
    const data = ctx.getImageData(0, 0, BW, BH).data;
    const L = new Float32Array(BW * BH);
    for (let i = 0; i < L.length; i++) L[i] = data[i * 4 + 3] < 128 ? -1 : 0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2];
    const d = Math.ceil(T * 0.35), line = new Uint8Array(BW * BH);
    const steps = [d, d * BW, d * BW + d, d * BW - d];
    for (let y = d; y < BH - d; y++) for (let x = d; x < BW - d; x++) {
      const i = y * BW + x, v = L[i];
      if (v < 0 || v > 120) continue; // solo trazos oscuros
      if (steps.some((k) => L[i - k] - v > 32 && L[i + k] - v > 32)) line[i] = 1;
    }

    const filled = (c) => grid[c] !== EMPTY;
    const near = (c) => neighbors(tech, W, H, c);
    const inner = (c) => filled(c) && near(c).filter(filled).length >= (TECHS[tech].offset ? 5 : 4);
    const mark = new Uint8Array(W * H), lo = Math.floor(T * 0.15), hi = Math.ceil(T * 0.85);
    for (let c = 0; c < W * H; c++) {
      if (!inner(c)) continue;
      const cx = c % W, cy = (c - cx) / W;
      let x0 = T, x1 = -1, y0 = T, y1 = -1, n = 0;
      for (let v = lo; v < hi; v++) for (let u = lo; u < hi; u++) {
        if (!line[(cy * T + v) * BW + cx * T + u]) continue;
        n++; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
      }
      if (n >= T * 0.6 && Math.max(x1 - x0, y1 - y0) >= T * 0.45) mark[c] = 1;
    }

    // alrededor de ojos y boca no se rayan cuentas, para que se distingan
    const clear = new Set(eyes);
    for (let ring = 0; ring < 2; ring++) for (const c of [...clear]) near(c).forEach((j) => clear.add(j));
    clear.forEach((c) => (mark[c] = 0));

    // cierra huecos de una cuenta para que el trazo se vea seguido y no punteado
    const raw = Uint8Array.from(mark);
    for (let c = 0; c < W * H; c++) {
      if (raw[c] || clear.has(c) || !inner(c) || subset[grid[c]].lab[0] > 85) continue; // en blanco uniría trazos distintos
      const on = near(c).filter((j) => raw[j]);
      if (on.some((a) => on.some((b) => a < b && !near(a).includes(b)))) mark[c] = 1;
    }

    // solo trazos seguidos (3 cuentas o más), primero los más largos
    const seen = new Uint8Array(W * H), runs = [];
    for (let s = 0; s < W * H; s++) {
      if (!mark[s] || seen[s]) continue;
      const group = [s];
      seen[s] = 1;
      for (let k = 0; k < group.length; k++) for (const j of near(group[k])) if (mark[j] && !seen[j]) { seen[j] = 1; group.push(j); }
      // sobre blanco, un trazo corto (bigote, boca) ya se distingue
      if (group.length >= (group.some((c) => subset[grid[c]].lab[0] > 85) ? 2 : 3)) runs.push(group);
    }
    runs.sort((a, b) => b.length - a.length);
    let budget = Math.round(grid.filter((v) => v !== EMPTY).length * 0.24);
    const before = Uint8Array.from(grid);
    const shade = new Map();
    const darker = (k) => {
      if (shade.has(k)) return shade.get(k);
      const base = subset[k].lab;
      let pick = null, score = Infinity;
      const chroma = Math.hypot(base[1], base[2]), angle = Math.atan2(base[2], base[1]);
      palette.forEach((p) => {
        const drop = base[0] - p.lab[0], c = Math.hypot(p.lab[1], p.lab[2]);
        if (p.shine || drop < 18) return;
        let turn = Math.abs(Math.atan2(p.lab[2], p.lab[1]) - angle);
        if (turn > Math.PI) turn = Math.PI * 2 - turn;
        // mismo tono pero claramente más oscuro, para que la línea se note
        if (chroma > 12 && (turn > 0.75 || c < chroma * 0.35)) return;
        if (base[1] > -3 && p.lab[1] < -3) return; // nada verdoso sobre cremas o cafés
        // sobre blanco, negro como el dibujo; sobre cremas, café y no mostaza
        const target = base[0] > 85 && chroma <= 12 ? 85 : base[0] > 80 && chroma <= 28 ? 42 : 28;
        const s = (chroma > 12 ? turn * 30 : c) + Math.abs(drop - target);
        if (s < score) { score = s; pick = p; }
      });
      let out = k;
      if (pick) {
        out = subset.findIndex((p) => p.hex === pick.hex);
        if (out < 0) out = subset.push(pick) - 1;
      }
      shade.set(k, out);
      return out;
    };
    for (const run of runs) {
      for (const c of run) {
        if (budget <= 0) return;
        const tally = new Map();
        let total = 0;
        near(c).forEach((j) => { if (filled(j) && !mark[j]) { tally.set(before[j], (tally.get(before[j]) || 0) + 1); total++; } });
        if (!total) continue;
        const [base, n] = [...tally].sort((a, b) => b[1] - a[1])[0];
        if (n / total < 0.7) continue; // entre dos colores distintos la línea ya se nota
        const k = darker(base);
        if (k !== base) { grid[c] = k; budget--; }
      }
    }
  }

  /**
   * Contorno grueso (caricaturas de línea marcada): es parte del dibujo, así que la
   * orilla completa va oscura. Los contornos finos no, para no tapar los colores.
   */
  function boldOutline(grid, W, H, tech, S, labs, empty, subset) {
    let ink = 0;
    for (let k = 1; k < subset.length; k++) if (subset[k].lab[0] < subset[ink].lab[0]) ink = k;
    if (subset[ink].lab[0] > 32) return;
    const full = TECHS[tech].offset ? 6 : 4, SW = W * S, edge = [];
    for (let c = 0; c < W * H; c++) {
      if (grid[c] === EMPTY || neighbors(tech, W, H, c).filter((j) => grid[j] !== EMPTY).length >= full) continue;
      const x = c % W, y = (c - x) / W;
      let dark = 0, solid = 0;
      for (let v = 0; v < S; v++) for (let u = 0; u < S; u++) {
        const i = (y * S + v) * SW + x * S + u;
        if (empty[i]) continue;
        solid++;
        if (labs[i][0] < 35) dark++;
      }
      edge.push([c, solid ? dark / solid : 0]);
    }
    if (edge.filter((e) => e[1] >= 0.4).length < edge.length * 0.6) return;
    edge.forEach(([c, share]) => { if (share >= 0.2) grid[c] = ink; });
  }

  function generate(opts) {
    const { img, tech, bead, maxColors } = opts;
    const pixel = opts.rows > 0, simple = pixel || opts.simple;
    const dither = opts.dither && !simple;
    const W = Math.max(4, Math.min(150, Math.round(opts.width)));
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const [cw, ch] = cellMM(tech, bead);
    const H = pixel ? opts.rows : Math.max(2, Math.round(W * (ih / iw) * (cw / ch)));
    if (H > 400) throw new Error("tall");

    // en modo sencillo cada cuenta se decide por el color que más se repite en su zona
    const S = simple ? Math.max(3, Math.min(8, Math.round(480 / Math.max(W, H)))) : 1;
    const SW = W * S, SH = H * S;
    const cv = document.createElement("canvas");
    cv.width = SW; cv.height = SH;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    const useEmpty = opts.bg === "none"; // fondo quitado = sin cuenta
    if (!useEmpty) { ctx.fillStyle = opts.bg; ctx.fillRect(0, 0, SW, SH); }
    // reducción por pasos para mejor calidad
    let src = img, sw = iw, sh = ih;
    while (sw / 2 > SW * 2 && sh / 2 > SH * 2) {
      const t = document.createElement("canvas");
      t.width = Math.round(sw / 2); t.height = Math.round(sh / 2);
      const tc = t.getContext("2d");
      tc.imageSmoothingQuality = "high";
      tc.drawImage(src, 0, 0, t.width, t.height);
      src = t; sw = t.width; sh = t.height;
    }
    ctx.imageSmoothingQuality = "high";
    if (opts.mirror) { ctx.translate(SW, 0); ctx.scale(-1, 1); }
    ctx.drawImage(src, 0, 0, SW, SH);
    const data = ctx.getImageData(0, 0, SW, SH).data;
    const N = SW * SH;

    const br = (opts.brightness || 0) * 2.55;
    const ct = 1 + (opts.contrast || 0) / 100;
    const sa = 1 + (opts.saturation || 0) / 100;
    const px = new Float32Array(N * 3);
    const empty = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      if (useEmpty && data[i * 4 + 3] < 128) empty[i] = 1;
      let r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = gray + (r - gray) * sa; g = gray + (g - gray) * sa; b = gray + (b - gray) * sa;
      r = (r - 128) * ct + 128 + br; g = (g - 128) * ct + 128 + br; b = (b - 128) * ct + 128 + br;
      px[i * 3] = Math.min(255, Math.max(0, r));
      px[i * 3 + 1] = Math.min(255, Math.max(0, g));
      px[i * 3 + 2] = Math.min(255, Math.max(0, b));
    }

    const palette = opts.palette.map((p) => Object.assign({ lab: rgb2lab(...hex2rgb(p.hex)), shine: /met[aá]lic/i.test(p.name) ? 120 : 0 }, p));

    // k-means en Lab sobre una muestra de píxeles
    const labs = new Array(N);
    for (let i = 0; i < N; i++) labs[i] = rgb2lab(px[i * 3], px[i * 3 + 1], px[i * 3 + 2]);
    const rnd = mulberry32(12345);
    const idx = [];
    for (let i = 0; i < labs.length; i++) if (!empty[i]) idx.push(i);
    if (!idx.length) throw new Error("empty");
    let pool = idx;
    if (simple) { // elegir colores de zonas lisas, sin orillas ni brillos sueltos
      const flat = idx.filter((i) => i % SW < SW - 2 && i + SW * 2 < N && !empty[i + 2] && !empty[i + SW * 2] &&
        d2(labs[i], labs[i + 2]) < 80 && d2(labs[i], labs[i + SW * 2]) < 80);
      if (flat.length > 200) pool = flat;
    }
    const sample = [];
    const stride = Math.max(1, Math.floor(pool.length / 8000));
    for (let k = 0; k < pool.length; k += stride) sample.push(labs[pool[k]]);
    const K = Math.min(maxColors, palette.length, sample.length);
    const cent = [sample[Math.floor(rnd() * sample.length)].slice()];
    while (cent.length < K) {
      const dist = sample.map((s) => Math.min(...cent.map((c) => d2(s, c))));
      const sum = dist.reduce((a, b) => a + b, 0);
      if (sum === 0) break;
      let t = rnd() * sum, k = 0;
      for (; k < dist.length - 1; k++) { t -= dist[k]; if (t <= 0) break; }
      cent.push(sample[k].slice());
    }
    for (let it = 0; it < 8; it++) {
      const acc = cent.map(() => [0, 0, 0, 0]);
      for (const s of sample) {
        let bi = 0, bd = Infinity;
        for (let c = 0; c < cent.length; c++) { const d = d2(s, cent[c]); if (d < bd) { bd = d; bi = c; } }
        acc[bi][0] += s[0]; acc[bi][1] += s[1]; acc[bi][2] += s[2]; acc[bi][3]++;
      }
      acc.forEach((a, c) => { if (a[3]) cent[c] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; });
    }

    // Cada centroide -> color de paleta más cercano (sin repetir)
    const chosen = [];
    if (simple) { // primero los más usados, para fundir tonos casi iguales en uno solo
      const n = cent.map(() => 0);
      for (const s of sample) { let bi = 0; for (let c = 1; c < cent.length; c++) if (d2(s, cent[c]) < d2(s, cent[bi])) bi = c; n[bi]++; }
      cent.splice(0, cent.length, ...cent.map((c, i) => [c, n[i]]).sort((a, b) => b[1] - a[1]).map((a) => a[0]));
    }
    for (const c of cent) {
      const ranked = palette.map((p, i) => [i, simple ? d2tone(c, p.lab) + p.shine : d2(c, p.lab)]).sort((a, b) => a[1] - b[1]);
      const pick = ranked.find((r) => !chosen.includes(r[0])) || ranked[0];
      if (simple) {
        const near = ranked[0][0];
        if (!chosen.some((i) => d2(palette[near].lab, palette[i].lab) < 196)) chosen.push(near);
      } else if (!chosen.includes(pick[0])) chosen.push(pick[0]);
    }
    if (simple) {
      // rescatar colores de detalle (filos, ojos) que casi no aparecen en zonas lisas
      const share = new Map(), memo = new Map();
      const step = Math.max(1, Math.floor(idx.length / 12000));
      let total = 0;
      for (let k = 0; k < idx.length; k += step) {
        const i0 = idx[k], far = S;
        // las orillas mezclan el color con el fondo: no cuentan como detalle
        if (empty[i0 - far] || empty[i0 + far] || empty[i0 - far * SW] || empty[i0 + far * SW]) continue;
        const l = labs[i0], key = (l[0] >> 2) + "," + (l[1] >> 2) + "," + (l[2] >> 2);
        let hit = memo.get(key);
        if (hit === undefined) {
          let bi = 0, bd = Infinity;
          for (let i = 0; i < palette.length; i++) { const d = d2tone(l, palette[i].lab) + palette[i].shine; if (d < bd) { bd = d; bi = i; } }
          hit = chosen.every((i) => d2(palette[bi].lab, palette[i].lab) > 500) && bd < 250 ? bi : -1;
          memo.set(key, hit);
        }
        total++;
        if (hit >= 0) share.set(hit, (share.get(hit) || 0) + 1);
      }
      [...share].sort((a, b) => b[1] - a[1]).forEach(([i, n]) => {
        if (n / total >= (pixel ? 0.0008 : 0.006) && chosen.length < maxColors && chosen.every((j) => d2(palette[i].lab, palette[j].lab) > 500)) chosen.push(i);
      });
      // ojos y contornos necesitan un tono realmente oscuro
      const darks = idx.filter((i) => labs[i][0] < 18);
      if (darks.length > idx.length * 0.012 && chosen.every((i) => palette[i].lab[0] > 18)) {
        const mean = [0, 1, 2].map((c) => darks.reduce((n, i) => n + labs[i][c], 0) / darks.length);
        chosen.push(palette.map((p, i) => [i, d2(mean, p.lab) + p.shine]).sort((a, b) => a[1] - b[1])[0][0]);
      }
    }
    if (simple && !pixel) {
      const area = new Array(palette.length).fill(0), memo = new Map();
      let total = 0;
      for (let k = 0; k < pool.length; k += Math.max(1, Math.floor(pool.length / 12000))) {
        const l = labs[pool[k]], key = (l[0] >> 2) + "," + (l[1] >> 2) + "," + (l[2] >> 2);
        let hit = memo.get(key);
        if (hit === undefined) {
          let bd = Infinity;
          for (let i = 0; i < palette.length; i++) { const d = d2tone(l, palette[i].lab) + palette[i].shine; if (d < bd) { bd = d; hit = i; } }
          memo.set(key, hit);
        }
        area[hit]++; total++;
      }
      area.map((n, i) => [i, n / total]).sort((a, b) => b[1] - a[1]).forEach(([i, share]) => {
        const p = palette[i];
        if (share >= 0.025 && chosen.length < 10 && Math.hypot(p.lab[1], p.lab[2]) > 40 &&
            chosen.every((j) => d2(p.lab, palette[j].lab) > 250)) chosen.push(i);
      });
    }
    const features = simple && !pixel ? findFeatures(labs, empty, SW, SH, S) : [];
    if (features.length && chosen.every((i) => palette[i].lab[0] > 32)) {
      chosen.push(palette.map((p, i) => [i, p.lab[0] + p.shine]).sort((a, b) => a[1] - b[1])[0][0]);
    }
    const subset = chosen.map((i) => palette[i]);
    const subRGB = subset.map((p) => hex2rgb(p.hex));
    function nearest(lab) {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < subset.length; i++) { const d = (simple ? d2tone : d2)(lab, subset[i].lab); if (d < bd) { bd = d; bi = i; } }
      return bi;
    }

    const grid = new Uint8Array(W * H);
    if (dither) {
      const buf = Float32Array.from(px);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          if (empty[i]) { grid[i] = EMPTY; continue; }
          const r = Math.min(255, Math.max(0, buf[i * 3])), g = Math.min(255, Math.max(0, buf[i * 3 + 1])), b = Math.min(255, Math.max(0, buf[i * 3 + 2]));
          const k = nearest(rgb2lab(r, g, b));
          grid[i] = k;
          const er = (r - subRGB[k][0]) * 0.8, eg = (g - subRGB[k][1]) * 0.8, eb = (b - subRGB[k][2]) * 0.8;
          const push = (dx, dy, f) => {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || nx >= W || ny >= H) return;
            const j = (ny * W + nx) * 3;
            buf[j] += er * f; buf[j + 1] += eg * f; buf[j + 2] += eb * f;
          };
          push(1, 0, 7 / 16); push(-1, 1, 3 / 16); push(0, 1, 5 / 16); push(1, 1, 1 / 16);
        }
      }
    } else if (simple) {
      const tally = new Float32Array(subset.length);
      let yellow = 0, filled = 0;
      for (let i = 0; i < N; i++) if (!empty[i]) { filled++; if (labs[i][0] > 70 && labs[i][2] > 48) yellow++; }
      const trim = yellow < filled * 0.08 ? 2.8 : 1;
      // bloques de color limpios, como una pieza tejida: las líneas del dibujo no votan
      const line = pixel ? null : thinLines(labs, empty, SW, SH, Math.max(1, Math.round(S * 0.3)));
      const skip = pixel ? Math.floor(S / 4) : 0; // en pixel art manda el centro del cuadro
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        tally.fill(0);
        let solid = 0, painted = 0;
        for (let v = skip; v < S - skip; v++) for (let u = skip; u < S - skip; u++) {
          const i = (y * S + v) * SW + x * S + u;
          if (empty[i]) continue;
          solid++;
          if (line && line[i]) continue;
          painted++;
          // ojos, contornos y filos de color vivo pesan más para que no se pierdan
          const L = labs[i];
          tally[nearest(L)] += pixel ? 1 : L[0] < 28 ? 1.35 : L[0] > 70 && L[2] > 48 ? trim : 1; // filos amarillos o dorados
        }
        if (!painted) { // cuenta que solo cae sobre la línea (un pico, un hilo)
          for (let v = skip; v < S - skip; v++) for (let u = skip; u < S - skip; u++) {
            const i = (y * S + v) * SW + x * S + u;
            if (!empty[i]) tally[nearest(labs[i])]++;
          }
        }
        let best = 0;
        for (let k = 1; k < tally.length; k++) if (tally[k] > tally[best]) best = k;
        grid[y * W + x] = solid < (S - skip * 2) * (S - skip * 2) * 0.4 ? EMPTY : best;
      }
      if (!pixel) tidy(grid, W, H, subset); // en pixel art cada cuadro es intencional
      // fuera las motas oscuras sueltas (restos de líneas); los ojos se vuelven a poner abajo
      if (!pixel) {
        const before = Uint8Array.from(grid);
        for (let c = 0; c < W * H; c++) {
          if (before[c] === EMPTY || subset[before[c]].lab[0] >= 25) continue;
          const near = neighbors(tech, W, H, c).map((j) => before[j]).filter((v) => v !== EMPTY);
          if (near.length < 4 || near.includes(before[c])) continue;
          const n = new Map();
          near.forEach((v) => n.set(v, (n.get(v) || 0) + 1));
          grid[c] = [...n].sort((a, b) => b[1] - a[1])[0][0];
        }
      }
      if (!pixel) detailLines(src, opts.mirror, grid, W, H, tech, subset, palette,
        features.filter((blob) => { // solo manchas redondas (ojos, nariz), no trozos de línea
          const xs = blob.map((i) => i % SW), ys = blob.map((i) => Math.floor(i / SW));
          const w = Math.max(...xs) - Math.min(...xs) + 1, h = Math.max(...ys) - Math.min(...ys) + 1;
          return w < h * 1.8 && h < w * 1.8 && blob.length >= w * h * 0.55;
        }).flatMap((blob) => blob.map((i) => Math.floor(Math.floor(i / SW) / S) * W + Math.floor((i % SW) / S))));
      if (!pixel) boldOutline(grid, W, H, tech, S, labs, empty, subset);
      // ojos y boca: se marcan al final para que la limpieza no los borre
      let ink = 0;
      for (let k = 1; k < subset.length; k++) if (subset[k].lab[0] < subset[ink].lab[0]) ink = k;
      for (const blob of features) {
        const cells = new Map();
        for (const i of blob) {
          const x = i % SW, cell = Math.floor((i - x) / SW / S) * W + Math.floor(x / S);
          cells.set(cell, (cells.get(cell) || 0) + 1);
        }
        const best = Math.max(...cells.values());
        // al menos una cuenta; más solo si la mancha de verdad cubre otra
        for (const [cell, n] of cells) if (grid[cell] !== EMPTY && (n === best || n >= S * S * 0.25)) grid[cell] = ink;
      }
      if (grid.every((v) => v === EMPTY)) throw new Error("empty");
    } else {
      for (let i = 0; i < W * H; i++) grid[i] = empty[i] ? EMPTY : nearest(labs[i]);
    }

    connect(grid, W, H, tech);

    // ordenar por uso y asignar letras (quedan fijas aunque se edite)
    const counts = new Array(subset.length).fill(0);
    for (let i = 0; i < grid.length; i++) if (grid[i] !== EMPTY) counts[grid[i]]++;
    const order = counts.map((c, i) => i).filter((i) => counts[i] > 0).sort((a, b) => counts[b] - counts[a]);
    const remap = new Map(order.map((old, n) => [old, n]));
    for (let i = 0; i < grid.length; i++) if (grid[i] !== EMPTY) grid[i] = remap.get(grid[i]);
    const colors = order.map((old, n) => {
      const c = subset[old];
      return { id: c.id, code: c.code, name: c.name, hex: c.hex, symbol: SYMBOLS[n] };
    });
    return { W, H, grid, colors, tech, bead };
  }

  /**
   * Vista de trabajo a partir de la maestra: cuenta SOLO las cuentas presentes
   * y (si crop) recorta los márgenes vacíos.
   */
  function finalize(m, crop) {
    const off = TECHS[m.tech].offset;
    let x0 = 0, y0 = 0, x1 = m.W - 1, y1 = m.H - 1;
    if (crop) {
      let a = m.W, b = -1, c = m.H, d = -1;
      for (let y = 0; y < m.H; y++) for (let x = 0; x < m.W; x++) {
        if (m.grid[y * m.W + x] !== EMPTY) { if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y; }
      }
      if (b >= 0) {
        x0 = a; x1 = b; y0 = c; y1 = d;
        // conservar la paridad del desfase para no deformar la figura
        if (off === "cols") x0 -= x0 % 2;
        if (off === "rows") y0 -= y0 % 2;
      }
    }
    const W = x1 - x0 + 1, H = y1 - y0 + 1;
    const counts = new Array(m.colors.length).fill(0);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = m.grid[(y + y0) * m.W + (x + x0)];
      if (v !== EMPTY) counts[v]++;
    }
    const remap = new Array(m.colors.length).fill(EMPTY);
    const colors = [];
    m.colors.forEach((c, i) => {
      if (!counts[i]) return;
      remap[i] = colors.length;
      colors.push(Object.assign({}, c, { m: i, count: counts[i], text: textColorFor(c.hex) }));
    });
    const grid = new Uint8Array(W * H);
    let beadCount = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = m.grid[(y + y0) * m.W + (x + x0)];
      grid[y * W + x] = v === EMPTY ? EMPTY : remap[v];
      if (v !== EMPTY) beadCount++;
    }
    return { W, H, grid, colors, tech: m.tech, bead: m.bead, cellMM: cellMM(m.tech, m.bead), beadCount, emptyCount: W * H - beadCount, x0, y0 };
  }

  /** Lista de compra: solo las cuentas usadas, más margen. */
  function materials(pat, o) {
    const perGram = o.perGram > 0 ? o.perGram : BEADS[pat.bead].perGram;
    const pack = o.pack > 0 ? o.pack : 5;
    const extra = o.extra >= 0 ? o.extra : 10;
    const price = o.price > 0 ? o.price : 0;
    const rows = pat.colors.map((c) => {
      const buy = Math.ceil((c.count * (100 + extra)) / 100 - 1e-9);
      const grams = buy / perGram;
      const packs = Math.ceil(grams / pack);
      return Object.assign({}, c, { buy, grams, packs, cost: packs * price });
    });
    const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
    return { rows, total: pat.beadCount, buy: sum("buy"), grams: sum("grams"), packs: sum("packs"), cost: sum("cost"), perGram, pack, extra, price };
  }

  // ---------- Pasos de trabajo ----------
  function runs(seq) {
    const out = [];
    for (const c of seq) {
      if (out.length && out[out.length - 1].c === c) out[out.length - 1].n++;
      else out.push({ c, n: 1 });
    }
    return out;
  }

  function buildSteps(pat, start) {
    const { W, H, grid, tech } = pat;
    const at = (x, y) => grid[y * W + x];
    let steps = [];
    const L2R = "De izquierda a derecha", R2L = "De derecha a izquierda";
    const T2B = "De arriba hacia abajo", B2T = "De abajo hacia arriba";
    const ys = [...Array(H).keys()];
    if (start === "bottom") ys.reverse();

    if (tech === "peyote") {
      const fwd = start === "bottom" ? B2T : T2B, back = start === "bottom" ? T2B : B2T;
      const aF = start === "bottom" ? "↑" : "↓", aB = start === "bottom" ? "↓" : "↑";
      const seq = [];
      for (const y of ys) { seq.push(at(0, y)); if (W > 1) seq.push(at(1, y)); }
      steps.push({
        title: W > 1 ? "Columnas 1 y 2 (inicio)" : "Columna 1", dir: fwd, arrow: aF, seq,
        cells: ys.flatMap((y) => (W > 1 ? [[0, y], [1, y]] : [[0, y]])),
        note: W > 1 ? "Van alternadas: una cuenta de la columna 1, una de la columna 2, y así hasta el final." : "",
      });
      for (let x = 2; x < W; x++) {
        const first = (x - 2) % 2 === 0;
        const yy = first ? [...ys].reverse() : ys;
        steps.push({
          title: "Columna " + (x + 1), dir: first ? back : fwd, arrow: first ? aB : aF,
          seq: yy.map((y) => at(x, y)), cells: yy.map((y) => [x, y]),
        });
      }
    } else if (tech === "brickv") { // brick tejido de lado: se avanza columna por columna
      for (let x = 0; x < W; x++) {
        const down = (x % 2 === 0) !== (start === "bottom");
        const yy = [...Array(H).keys()];
        if (!down) yy.reverse();
        steps.push({
          title: "Columna " + (x + 1), dir: down ? T2B : B2T, arrow: down ? "↓" : "↑",
          seq: yy.map((y) => at(x, y)), cells: yy.map((y) => [x, y]),
        });
      }
    } else {
      ys.forEach((y, n) => {
        const ltr = tech === "loom" ? true : n % 2 === 0;
        const xs = [...Array(W).keys()];
        if (!ltr) xs.reverse();
        steps.push({
          title: "Fila " + (n + 1), dir: ltr ? L2R : R2L, arrow: ltr ? "→" : "←",
          seq: xs.map((x) => at(x, y)), cells: xs.map((x) => [x, y]),
        });
      });
    }
    steps = steps.filter((s) => s.seq.some((c) => c !== EMPTY));
    steps.forEach((s, i) => { s.runs = runs(s.seq); s.kind = i === 0 ? "start" : "next"; });
    return steps;
  }

  // ---------- Dibujo ----------
  const MARGIN = 26;
  const PAD = 2; // posiciones vacías alrededor cuando se muestra la cuadrícula de guía
  function layout(pat, cell, region, grid) {
    const b = BEADS[pat.bead];
    const [mw, mh] = pat.cellMM;
    const cw = cell, ch = cell * (mh / mw);
    const off = TECHS[pat.tech].offset;
    const pad = grid ? PAD : 0;
    const r = region || { x0: -pad, y0: -pad, w: pat.W + pad * 2, h: pat.H + pad * 2 };
    const width = MARGIN * 2 + r.w * cw + (off === "rows" ? cw / 2 : 0);
    const height = MARGIN * 2 + r.h * ch + (off === "cols" ? ch / 2 : 0);
    return { cw, ch, off, r, width: Math.ceil(width), height: Math.ceil(height), round: b.d === b.l };
  }
  function beadPos(L, x, y) {
    return [
      MARGIN + (x - L.r.x0) * L.cw + (L.off === "rows" && y & 1 ? L.cw / 2 : 0),
      MARGIN + (y - L.r.y0) * L.ch + (L.off === "cols" && x & 1 ? L.ch / 2 : 0),
    ];
  }
  /** Celda bajo un punto (px, py en coordenadas CSS del dibujo completo). */
  function hit(pat, cell, px, py, grid) {
    const L = layout(pat, cell, null, grid);
    px -= L.r.x0 * -L.cw; py -= L.r.y0 * -L.ch;
    let x, y;
    if (L.off === "cols") {
      x = Math.floor((px - MARGIN) / L.cw);
      y = Math.floor((py - MARGIN - (x % 2 === 1 ? L.ch / 2 : 0)) / L.ch);
    } else {
      y = Math.floor((py - MARGIN) / L.ch);
      x = Math.floor((px - MARGIN - (L.off === "rows" && y % 2 === 1 ? L.cw / 2 : 0)) / L.cw);
    }
    return x >= 0 && y >= 0 && x < pat.W && y < pat.H ? { x, y } : null;
  }
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /** view: {cell, symbols, highlight, step, start, footer, dpr, region, showEmpty} */
  function draw(canvas, pat, view) {
    const L = layout(pat, view.cell, view.region, view.grid);
    const footerH = view.footer ? 22 : 0;
    // Safari/iOS limita el área del canvas (~16 M px): reducimos la resolución si hace falta
    const dpr = Math.min(view.dpr || 1, Math.sqrt(12e6 / (L.width * (L.height + footerH))));
    canvas.width = L.width * dpr;
    canvas.height = (L.height + footerH) * dpr;
    canvas.style.width = L.width + "px";
    canvas.style.height = L.height + footerH + "px";
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.fillStyle = "#fffdf8";
    ctx.fillRect(0, 0, L.width, L.height + footerH);

    const inStep = view.step ? new Set(view.step.cells.map((c) => c[1] * pat.W + c[0])) : null;
    const gap = Math.max(0.6, view.cell * 0.06);
    const fs = Math.max(8, Math.min(L.cw, L.ch) * 0.6);
    const radius = L.round ? Math.min(L.cw, L.ch) / 2 - gap : Math.min(L.cw, L.ch) * 0.28;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = "600 " + fs + "px system-ui, sans-serif";
    const { x0, y0, w, h } = L.r;
    if (view.grid) { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, L.width, L.height); }

    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const inside = x >= 0 && y >= 0 && x < pat.W && y < pat.H;
        const ci = inside ? pat.grid[y * pat.W + x] : EMPTY;
        const [bx, by] = beadPos(L, x, y);
        if (ci === EMPTY) {
          if (view.grid) { // como en las guías impresas: cada posición se ve
            const lw = Math.max(0.8, L.cw * 0.11);
            ctx.globalAlpha = 1; ctx.fillStyle = "#fdfefe"; ctx.strokeStyle = "#85a5b3"; ctx.lineWidth = lw;
            ctx.fillRect(bx, by, L.cw, L.ch);
            ctx.strokeRect(bx + lw / 2, by + lw / 2, L.cw - lw, L.ch - lw);
          }
          if (view.showEmpty) { // al editar: un punto marca la posición vacía (no es una cuenta)
            ctx.globalAlpha = 1; ctx.fillStyle = "#cfc4b2";
            ctx.beginPath(); ctx.arc(bx + L.cw / 2, by + L.ch / 2, Math.max(1, view.cell * 0.09), 0, 7); ctx.fill();
          }
          continue;
        }
        const col = pat.colors[ci];
        let dim = false;
        if (view.highlight != null && view.highlight !== ci) dim = true;
        if (inStep && !inStep.has(y * pat.W + x)) dim = true;
        ctx.globalAlpha = dim ? 0.28 : 1;
        ctx.fillStyle = col.hex;
        rr(ctx, bx + gap, by + gap, L.cw - gap * 2, L.ch - gap * 2, radius);
        ctx.fill();
        // contorno para que los colores claros se distingan del fondo
        const pale = col.text === "#111";
        ctx.strokeStyle = pale ? "rgba(0,0,0,.45)" : "rgba(0,0,0,.22)"; ctx.lineWidth = pale ? 1 : 0.7; ctx.stroke();
        if (view.grid) { // brillo y sombra, para que se vea como cuenta
          const g = ctx.createLinearGradient(0, by, 0, by + L.ch);
          g.addColorStop(0, "rgba(0,0,0,.12)"); g.addColorStop(0.28, "rgba(255,255,255,.38)");
          g.addColorStop(0.55, "rgba(255,255,255,0)"); g.addColorStop(1, "rgba(0,0,0,.32)");
          ctx.fillStyle = g; ctx.fill();
        }
        if (view.symbols && view.cell >= 9) {
          ctx.fillStyle = col.text;
          ctx.fillText(col.symbol, bx + L.cw / 2, by + L.ch / 2 + 0.5);
        }
      }
    }
    ctx.globalAlpha = 1;

    ctx.fillStyle = "#8a7f72";
    ctx.font = "500 10px system-ui, sans-serif";
    const every = view.cell < 14 ? 10 : 5;
    for (let x = Math.max(0, x0); !view.grid && x < Math.min(pat.W, x0 + w); x++) {
      if ((x + 1) % every === 0 || x === Math.max(0, x0)) ctx.fillText(String(x + 1), MARGIN + (x - x0) * L.cw + L.cw / 2, MARGIN / 2);
    }
    for (let y = Math.max(0, y0); !view.grid && y < Math.min(pat.H, y0 + h); y++) {
      const n = view.start === "bottom" ? pat.H - y : y + 1;
      if (n % every === 0 || y === Math.max(0, y0)) ctx.fillText(String(n), MARGIN / 2, MARGIN + (y - y0) * L.ch + L.ch / 2);
    }
    if (view.footer) {
      ctx.fillStyle = "#a49a8c";
      ctx.font = "400 11px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(view.footer, 8, L.height + 12);
    }
  }

  window.Pattern = { EMPTY, BEADS, TECHS, SYMBOLS, cellMM, widthForCm, cmForWidth, pixelGrid, generate, pieces, finalize, materials, buildSteps, draw, layout, hit, nextSymbol, hex2rgb, textColorFor };
})();
