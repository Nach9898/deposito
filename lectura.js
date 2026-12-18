// Lee los Excel de Chess que carga Nacho (depósito buen estado, mal estado y duplicados, y equipos instalados).
// Sin librerías: abre el .xlsx con lo que ya trae el navegador. Copia del lector de la app Trade.
'use strict';
const Lectura = (() => {
  const COLS = ['Numero de Activo', 'Numero de Serie', 'Descripcion Articulo', 'Logo', 'Modelo', 'Unidad de Negocio', 'Articulo'];
  const normal = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  const limpio = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const texto = (s) => s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (t, c) =>
    c[0] === '#' ? String.fromCodePoint(c[1] === 'x' || c[1] === 'X' ? parseInt(c.slice(2), 16) : +c.slice(1)) : (ENT[c] ?? t));

  // ---------- El .xlsx es un zip ----------
  async function abrir(archivo) {
    const cola = new DataView(await archivo.slice(Math.max(0, archivo.size - 66000)).arrayBuffer());
    let i = cola.byteLength - 22;
    while (i >= 0 && cola.getUint32(i, true) !== 0x06054b50) i--;
    if (i < 0) throw new Error('El archivo no es un Excel (.xlsx) o está dañado.');
    const tam = cola.getUint32(i + 12, true), ini = cola.getUint32(i + 16, true), n = cola.getUint16(i + 10, true);
    const d = new DataView(await archivo.slice(ini, ini + tam).arrayBuffer()), partes = {}, td = new TextDecoder();
    for (let p = 0, k = 0; k < n; k++) {
      const ln = d.getUint16(p + 28, true), nombre = td.decode(new Uint8Array(d.buffer, p + 46, ln));
      partes[nombre] = { metodo: d.getUint16(p + 10, true), tam: d.getUint32(p + 20, true), pos: d.getUint32(p + 42, true) };
      p += 46 + ln + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
    }
    const flujo = async (nombre) => {
      const e = partes[nombre], h = new DataView(await archivo.slice(e.pos, e.pos + 30).arrayBuffer());
      const desde = e.pos + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      let s = archivo.slice(desde, desde + e.tam).stream();
      if (e.metodo === 8) s = s.pipeThrough(new DecompressionStream('deflate-raw'));
      return s.pipeThrough(new TextDecoderStream());
    };
    const todo = async (nombre) => { let t = ''; const r = (await flujo(nombre)).getReader(); for (;;) { const x = await r.read(); if (x.done) return t; t += x.value; } };
    return { partes, flujo, todo };
  }

  const columna = (ref) => { let n = 0; for (let i = 0; i < ref.length; i++) { const c = ref.charCodeAt(i); if (c < 65) break; n = n * 26 + c - 64; } return n - 1; };

  // Recorre una hoja de a pedazos, sin tenerla entera en memoria. alFila(celdas) devuelve false para cortar.
  async function recorrer(zip, hoja, compartidos, alFila) {
    const reCelda = /<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g, r = (await zip.flujo(hoja)).getReader();
    let resto = '';
    const fila = (xml) => {
      const f = []; let m, sig = 0; reCelda.lastIndex = 0;
      while ((m = reCelda.exec(xml))) {
        const at = m[1] || '', ref = /\sr="([A-Z]+)/.exec(at), tipo = /\st="(\w+)"/.exec(at), col = ref ? columna(ref[1]) : sig;
        sig = col + 1;
        if (!m[2]) continue;
        if (tipo && tipo[1] === 'inlineStr') { let t = ''; m[2].replace(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g, (_, x) => { t += x; }); f[col] = texto(t); continue; }
        const v = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(m[2]);
        if (!v) continue;
        const t = tipo ? tipo[1] : 'n';
        f[col] = t === 's' ? compartidos[+v[1]] : t === 'b' ? v[1] === '1' : t === 'n' ? +v[1] : texto(v[1]);
      }
      return f;
    };
    for (;;) {
      const x = await r.read();
      if (x.done) return;
      resto += x.value;
      let desde = 0, m; const fin = /<\/(?:\w+:)?row>/g;
      while ((m = fin.exec(resto))) {
        if (alFila(fila(resto.slice(desde, m.index))) === false) { r.cancel(); return; }
        desde = fin.lastIndex;
      }
      resto = resto.slice(desde);
    }
  }

  async function hojas(zip) { // en el orden en que se ven en el Excel
    const todas = Object.keys(zip.partes).filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort();
    if (!zip.partes['xl/workbook.xml'] || !zip.partes['xl/_rels/workbook.xml.rels']) return todas;
    const rel = {}; for (const m of (await zip.todo('xl/_rels/workbook.xml.rels')).matchAll(/<(?:\w+:)?Relationship\s[^>]*>/g)) rel[/\sId="([^"]+)"/.exec(m[0])?.[1]] = /\sTarget="([^"]+)"/.exec(m[0])?.[1];
    const l = [...(await zip.todo('xl/workbook.xml')).matchAll(/<(?:\w+:)?sheet\s[^>]*>/g)].map((m) => rel[/\sr:id="([^"]+)"/.exec(m[0])?.[1]]).filter(Boolean).map((t) => t[0] === '/' ? t.slice(1) : 'xl/' + t);
    return [...new Set([...l.filter((n) => todas.includes(n)), ...todas])];
  }

  async function compartidos(zip) {
    if (!zip.partes['xl/sharedStrings.xml']) return [];
    const t = await zip.todo('xl/sharedStrings.xml');
    return Array.from(t.matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>|<(?:\w+:)?si\/>/g), (m) => {
      let s = ''; (m[1] || '').replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, '').replace(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g, (_, x) => { s += x; });
      return texto(s);
    });
  }

  /** Filas del depósito: [activo, serie, descripción, logo, modelo, unidad, artículo]. Busca el encabezado en las primeras filas. */
  // Chess trae la serie dos veces: la primera como número (pierde dígitos si es larga) y la última como texto con «_x0002_». Manda la de texto.
  const serieTexto = (f, i1, i2) => i2 > i1 && f[i2] != null ? limpio(String(f[i2]).replace(/_x0002_/gi, '')) : '';
  async function deposito(archivo) {
    if (!/\.xlsx$/i.test(archivo.name)) throw new Error('«' + archivo.name + '» no es un Excel (.xlsx). Bajalo de Chess como Excel.');
    const zip = await abrir(archivo), comp = await compartidos(zip), filas = [];
    for (const hoja of await hojas(zip)) {
      let cols = null, serie2 = -1, k = 0;
      await recorrer(zip, hoja, comp, (f) => {
        k++;
        if (!cols) {
          const c = COLS.map((t) => f.findIndex((e) => normal(e) === normal(t)));
          if (c[0] >= 0 && c[1] >= 0) { cols = c; serie2 = f.findLastIndex((e) => normal(e) === normal('Numero de Serie')); }
          return k >= 10 && !cols ? false : undefined;
        }
        const x = cols.map((i) => i < 0 || f[i] == null ? '' : limpio(f[i]));
        x[1] = serieTexto(f, cols[1], serie2) || x[1];
        if (x[0] || x[1]) filas.push(x);
      });
      if (cols) return filas;
    }
    throw new Error('«' + archivo.name + '» no parece un listado de Chess: no encuentro las columnas «Numero de Activo» y «Numero de Serie».');
  }
  /** Todos los equipos (archivo de activos fijos de Chess): instalados, en stock y de baja.
   *  Filas: [activo, serie, descripción, cliente, razón social, fecha de colocación AAAA-MM-DD, estado I / S / B]. */
  const ESTADO = { INSTALADO: 'I', 'EN STOCK': 'S', 'DE BAJA': 'B' };
  const COLS_INST = ['Numero de Activo', 'Numero de Serie', 'Descripcion Articulo', 'Cliente', 'Razon Social', 'Fecha colocacion', 'Estado'];
  const dia = (v) => {
    if (typeof v === 'number' && v > 20000) return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(v ?? '').trim()); // Chess: M/D/AAAA
    return m ? m[3] + '-' + m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0') : '';
  };
  async function instalados(archivo) {
    if (!/\.xlsx$/i.test(archivo.name)) throw new Error('«' + archivo.name + '» no es un Excel (.xlsx). Bajalo de Chess como Excel.');
    const zip = await abrir(archivo), comp = await compartidos(zip), filas = [];
    for (const hoja of await hojas(zip)) {
      let cols = null, serie2 = -1, k = 0;
      await recorrer(zip, hoja, comp, (f) => {
        k++;
        if (!cols) {
          const c = COLS_INST.map((t) => f.findIndex((e) => normal(e) === normal(t)));
          if (c[0] >= 0 && c[1] >= 0 && c[3] >= 0 && c[6] >= 0) { cols = c; serie2 = f.findLastIndex((e) => normal(e) === normal('Numero de Serie')); }
          return k >= 10 && !cols ? false : undefined;
        }
        const v = (i) => i < 0 || f[i] == null ? '' : f[i];
        const est = ESTADO[normal(v(cols[6]))];
        if (!est) return;
        const x = [limpio(v(cols[0])), serieTexto(f, cols[1], serie2) || limpio(v(cols[1])), limpio(v(cols[2])), limpio(v(cols[3])), limpio(v(cols[4])), dia(v(cols[5])), est];
        if ((x[0] || x[1]) && (x[3] || est !== 'I')) filas.push(x);
      });
      if (cols) {
        if (!filas.some((x) => x[6] === 'I')) throw new Error('«' + archivo.name + '» no tiene equipos con Estado INSTALADO.');
        return filas;
      }
    }
    throw new Error('«' + archivo.name + '» no parece el archivo de activos fijos de Chess: no encuentro las columnas «Numero de Activo», «Numero de Serie», «Cliente» y «Estado».');
  }
  return { deposito, instalados };
})();
